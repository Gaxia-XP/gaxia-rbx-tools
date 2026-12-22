#!/usr/bin/env node
/**
 * blender/server.mjs
 * MCP server for Blender. Mirrors server/server.mjs: stdio MCP <-> Claude,
 * HTTP long-poll on 127.0.0.1:8766 <-> GaxiaRbxTools_Blender.py add-on. Composes the
 * shared http-bridge lib so all hardening is identical to the Roblox bridge.
 * Each call is validated here, then forwarded as { type: <tool>, payload: args };
 * the add-on dispatches on payload.action. blender_scene status is answered
 * locally, and image results come back as MCP image blocks.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createBridge } from "../server/lib/http-bridge.mjs";
import { versionHint } from "../server/lib/version.mjs";
import { BLENDER_TOOLS, validateBlenderCall, blenderTimeoutMs } from "./tools.mjs";
import { toContent } from "./lib/result.mjs";

const SERVER_VERSION = "8.8.0";
// An add-on that doesn't know a command predates it.
const ADDON_OUTDATED_HINT = versionHint("addon", undefined, SERVER_VERSION);

const HTTP_PORT = (() => {
  const p = Number(process.env.BLENDER_MCP_PORT);
  return Number.isInteger(p) && p > 0 && p < 65536 ? p : 8766;
})();

const { submit, getStatus } = createBridge({
  port: HTTP_PORT,
  authToken: (process.env.BLENDER_MCP_TOKEN || "").trim(),
  brandPrefix: "[blender-mcp]",
});

const server = new Server({ name: "blender", version: SERVER_VERSION }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: BLENDER_TOOLS }));

async function status() {
  const s = getStatus();
  const out = {
    addonConnected: s.pluginConnected, ready: s.ready, msSinceLastPoll: s.msSinceLastPoll,
    queued: s.queued, inFlight: s.inFlight, serverVersion: SERVER_VERSION,
  };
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

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  const problem = validateBlenderCall(name, args);
  if (problem) return { content: [{ type: "text", text: problem }], isError: true };
  try {
    if (name === "blender_scene" && args.action === "status") {
      return { content: [{ type: "text", text: JSON.stringify(await status()) }] };
    }
    let result = await submit(name, args, blenderTimeoutMs(name, args.action));
    if (result && typeof result.error === "string" && /^unknown command/.test(result.error)) {
      result = { ...result, hint: ADDON_OUTDATED_HINT };
    }
    return toContent(result);
  } catch (err) {
    return { content: [{ type: "text", text: `${name} failed: ${err && err.message ? err.message : String(err)}` }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
