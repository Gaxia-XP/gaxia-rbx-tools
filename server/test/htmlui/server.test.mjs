// ui convert through the real server.mjs. Roblox is faked inside its process, and Studio here: nothing leaves this PC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { findBrowser } from "../../lib/htmlui/browser.mjs";
import { freePort } from "../helpers/free-port.mjs";
import { FakeStudio } from "../uikit/uikit-fake-studio.mjs";
import { fixture, pageWith, skip } from "./page.mjs";

const SERVER = fileURLToPath(new URL("../../server.mjs", import.meta.url));

/** A server of its own with a made-up key, `key`; `convert` calls the action. */
async function start(t, key) {
  const dir = mkdtempSync(join(tmpdir(), "htmlui-server-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  // Studio's fonts, for loadFamilies.
  const studio = join(dir, "studio.exe");
  writeFileSync(studio, "");
  cpSync(fixture("families"), join(dir, "content", "fonts", "families"), { recursive: true });
  const fake = join(dir, "fake-roblox.mjs");
  writeFileSync(fake, `globalThis.fetch = async (url) => Response.json(String(url).includes("/operations/") ? { done: true, response: { assetId: "991" } } : { operationId: "op1" });`);
  const port = await freePort();
  const client = new Client({ name: "test", version: "1.0.0" });
  const env = Object.fromEntries(["PATH", "SystemRoot", "TEMP", "USERPROFILE", "HOME"].filter((n) => process.env[n]).map((n) => [n, process.env[n]]));
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ["--import", pathToFileURL(fake).href, SERVER], stderr: "ignore",
    env: {
      ...env, LOCALAPPDATA: dir, ROBLOX_STUDIO_PATH: studio, ...(findBrowser() && { CHROME: findBrowser() }), ROBLOX_MCP_MODE: "inline", ROBLOX_MCP_TOKEN: "test-token", ROBLOX_MCP_PORT: String(port),
      ROBLOX_OPEN_CLOUD_API_KEY: key, ROBLOX_OPEN_CLOUD_CREATOR_ID: "7", ROBLOX_OPEN_CLOUD_CREATOR_TYPE: "User",
    },
  }));
  t.after(() => client.close());
  const convert = async (args) => {
    const { content: [text, ...more] } = await client.callTool({ name: "ui", arguments: { action: "convert", ...args } }, undefined, { timeout: 150_000 });
    return { ...JSON.parse(text.text), more };
  };
  return { port, convert };
}

test("ui convert with no Studio and no such file: what the runner says", { timeout: 60_000 }, async (t) => {
  const { convert } = await start(t, "");
  const page = join(tmpdir(), "no-such-page.html");
  assert.deepEqual(await convert({ page }), { ok: false, error: `\`page\`: there is no file ${page}: check the path`, more: [] });
});

test("ui convert plans, asks for the upload, uploads for the open place's group and builds", { skip, timeout: 240_000 }, async (t) => {
  const { port, convert } = await start(t, "made-up-key");
  const studio = new FakeStudio();
  const stop = new AbortController();
  const headers = { "x-mcp-token": "test-token", "Content-Type": "application/json" };
  const loop = (async () => {
    while (!stop.signal.aborted) {
      const { id, type, payload } = await (await fetch(`http://127.0.0.1:${port}/poll`, { headers, signal: stop.signal })).json();
      if (!id) continue;
      const answer = { plugin_info: { creator_type: "Enum.CreatorType.Group", creator_id: 55 }, resolve_image_id: { image_id: 992 } }[type] ?? await studio.send(type, payload);
      await fetch(`http://127.0.0.1:${port}/result/${id}`, { method: "POST", headers, body: JSON.stringify(answer) });
    }
  })().catch(() => {});
  t.after(async () => {
    stop.abort();
    await loop;
  });
  const page = pageWith('<svg data-ui="Coin" width="24" height="24" style="left:200px;top:40px"><circle cx="12" cy="12" r="11" fill="#2E7DD7"/></svg>');
  assert.equal((await convert({ page, name: "Hud" })).pictures, 1);
  assert.match((await convert({ page, name: "Hud", apply: true })).error, /1 picture .*Group 55.*Coin$/);
  const built = await convert({ page, name: "Hud", apply: true, upload: true });
  assert.deepEqual([built.ok, built.made, built.uploaded], [true, ["StarterGui.Hud"], 1]);
  // The pictures come after the text.
  assert.deepEqual(built.more.map(({ type, mimeType, data }) => [type, mimeType, Buffer.from(data, "base64").equals(readFileSync(built.pictures[0]))]), [["image", "image/png", true]]);
  assert.ok(JSON.stringify(studio.calls.find(({ cmd }) => cmd === "kit_build").p.roots).includes('"Image":"rbxassetid://992"'));
});
