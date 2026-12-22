#!/usr/bin/env node
/**
 * blender/server.mjs
 * MCP server for Blender. Mirrors server/server.mjs: stdio MCP <-> Claude,
 * HTTP long-poll on 127.0.0.1:8766 <-> GaxiaRbxTools_Blender.py add-on. The
 * port is shared (blender/lib/bridge.mjs): the first server holds it, the
 * others forward their commands to it and take it over when it ends. With no
 * add-on there, the holder starts a Blender without a window (lib/headless.mjs).
 * Each call is validated here, then forwarded as { type: <tool>, payload: args };
 * the add-on dispatches on payload.action. blender_scene status is answered
 * locally, and image results come back as MCP image blocks.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { loadOrMintMachineToken } from "../server/lib/broker-client.mjs";
import { versionHint } from "../server/lib/version.mjs";
import { modelName, modelFile, modelProblem, hideFolder } from "../server/lib/cloud-models.mjs";
import { rmSync } from "node:fs";
import { BLENDER_TOOLS, validateBlenderCall, blenderTimeoutMs } from "./tools.mjs";
import { toContent, addonIgnored } from "./lib/result.mjs";
import { shareBlenderBridge, bridgeMessage } from "./lib/bridge.mjs";
import { createHeadless, headlessFromEnv } from "./lib/headless.mjs";

const SERVER_VERSION = "8.10.0";
// An add-on that doesn't know a command or an option predates it.
const ADDON_OUTDATED_HINT = versionHint("addon", undefined, SERVER_VERSION);

const HTTP_PORT = (() => {
  const p = Number(process.env.BLENDER_MCP_PORT);
  return Number.isInteger(p) && p > 0 && p < 65536 ? p : 8766;
})();

const addonToken = (process.env.BLENDER_MCP_TOKEN || "").trim();
const cloud = process.env.ROBLOX_MCP_SESSION_KIND === "cloud";
const headlessCommand = cloud ? null : headlessFromEnv();

const bridge = shareBlenderBridge({
  port: HTTP_PORT,
  addonToken,
  machineToken: loadOrMintMachineToken(),
  cloud,
  headless: headlessCommand && createHeadless({ command: headlessCommand, port: HTTP_PORT, addonToken }),
});
const submit = (type, payload, timeoutMs) => bridge.submit(type, payload, timeoutMs);

const server = new Server({ name: "blender", version: SERVER_VERSION }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: BLENDER_TOOLS }));

async function status() {
  const s = await bridge.status();
  const out = {
    addonConnected: s.pluginConnected, ready: s.ready, msSinceLastPoll: s.msSinceLastPoll,
    queued: s.queued, inFlight: s.inFlight, serverVersion: SERVER_VERSION, bridge: s.bridge,
    headless: s.headless, addonMode: s.addonMode,
  };
  if (s.bridge.role === "taken") out.hint = bridgeMessage("BRIDGE_TAKEN", HTTP_PORT, s.bridge.errno).error;
  if (s.bridge.role === "not_shared") out.hint = bridgeMessage("BRIDGE_NOT_SHARED", HTTP_PORT).error;
  if (s.pluginConnected && s.ready) {
    const info = await submit("__info", {}, 8_000);
    if (info && !info.error) {
      out.addon = info;
      const hint = versionHint("addon", info.version, SERVER_VERSION);
      if (hint) out.hint = hint;
    } else if (info && /^unknown command/.test(String(info.error))) {
      out.hint = ADDON_OUTDATED_HINT;
    }
  }
  return out;
}

// A cloud session names the model; the file is this PC's choice, and stays out of the answer.
async function exportForCloud(args, timeoutMs) {
  const name = modelName(args.path);
  if (name === null) return { ok: false, error: "`path` must be a plain model name, not a path." };
  const file = modelFile(name);
  let result;
  try {
    rmSync(file, { force: true }); // an old one must not pass for this one
    result = await submit("blender_export", { ...args, path: file, format: "glb" }, timeoutMs);
  } catch (e) {
    result = { ok: false, error: e.message };
  }
  const problem = result?.ok ? modelProblem(file) : null;
  if (problem) return { ok: false, error: `Blender answered that it exported, but on this side the file ${problem}. If a Claude session on the PC started this Blender, close it and export again.` };
  const shown = JSON.parse(hideFolder(JSON.stringify(result ?? null)));
  return shown?.ok ? { ...shown, path: name } : shown;
}

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  const problem = validateBlenderCall(name, args);
  if (problem) return { content: [{ type: "text", text: problem }], isError: true };
  try {
    if (name === "blender_scene" && args.action === "status") {
      return { content: [{ type: "text", text: JSON.stringify(await status()) }] };
    }
    const timeoutMs = blenderTimeoutMs(name, args.action);
    let result = cloud && name === "blender_export" && args.action === "export"
      ? await exportForCloud(args, timeoutMs)
      : await submit(name, args, timeoutMs);
    if ((typeof result?.error === "string" && /^unknown command/.test(result.error)) || addonIgnored(name, args, result)) {
      result = { ...result, hint: ADDON_OUTDATED_HINT };
    }
    return toContent(result);
  } catch (err) {
    return { content: [{ type: "text", text: `${name} failed: ${err && err.message ? err.message : String(err)}` }], isError: true };
  }
});

const transport = new StdioServerTransport();
// The host is gone: free the port for the next server and end the windowless Blender.
process.stdin.once("end", () => { bridge.close().finally(() => process.exit(0)); });
await server.connect(transport);
