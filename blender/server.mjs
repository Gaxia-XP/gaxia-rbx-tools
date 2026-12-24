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
import { loadOrMintMachineToken } from "../server/lib/broker/broker-client.mjs";
import { versionHint } from "../server/lib/version.mjs";
import { modelName, modelFile, modelFolder, readModel } from "../server/lib/cloud/cloud-models.mjs";
import { randomUUID } from "node:crypto";
import { readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { BLENDER_TOOLS, validateBlenderCall, blenderTimeoutMs } from "./tools.mjs";
import { toContent, addonIgnored } from "./lib/result.mjs";
import { shareBlenderBridge, bridgeMessage } from "./lib/bridge.mjs";
import { createHeadless, headlessFromEnv } from "./lib/headless.mjs";

const SERVER_VERSION = "8.15.1";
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

// A PC path, or the traceback of Blender's exporter, which is full of them.
const PC_DETAILS = /\\|[A-Za-z]:\/|~\/|Traceback/;
const LEFTOVER_MS = 60 * 60_000;

/** A failed export as the cloud may see it: no PC path, and what became of the model. */
function exportFailure(result) {
  const shown = { ...result, note: "No new model was exported. A model already exported under this name is unchanged, so an import would bring in that one." };
  if (PC_DETAILS.test(result?.error)) {
    shown.error = result.code === "BLENDER_START_FAILED"
      ? "Blender couldn't start on the PC. Ask the user to open Blender with the Gaxia RBX Tools add-on on."
      : "Blender failed or ended while writing the model file; the PC's disk may be full or the old file in use. The details stay on the PC.";
  }
  return shown;
}

/** What exports that ended after their time limit left behind. */
function sweepLeftovers() {
  try {
    for (const name of readdirSync(modelFolder())) {
      const file = join(modelFolder(), name);
      if (name.startsWith(".") && Date.now() - statSync(file).mtimeMs > LEFTOVER_MS) rmSync(file, { force: true });
    }
  } catch {}
}

// A cloud session names the model; the file is this PC's choice, and stays out of the answer.
// Blender writes beside it first, so a failed export leaves the model of that name as it was.
async function exportForCloud(args, timeoutMs) {
  const name = modelName(args.path);
  if (name === null) return { ok: false, error: "`path` must be a plain model name, not a path." };
  sweepLeftovers();
  const written = join(modelFolder(), `.${randomUUID()}.glb`); // no name a session can give
  try {
    const result = await submit("blender_export", { ...args, path: written, format: "glb" }, timeoutMs);
    if (!result?.ok) return exportFailure(result);
    const { problem } = readModel(written);
    if (problem) return exportFailure({ ok: false, error: `Blender answered that it exported, but on this side the file ${problem}.${problem === "doesn't exist" ? " If a Claude session on the PC started this Blender, close it and export again." : ""}` });
    renameSync(written, modelFile(name));
    return { ...result, path: name };
  } catch (e) {
    return exportFailure({ ok: false, error: e.message });
  } finally {
    try { rmSync(written, { force: true }); } catch {}
  }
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
