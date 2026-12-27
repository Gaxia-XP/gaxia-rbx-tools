// Who owns what asset upload and animation publish make: the group of the open place, else the configured creator.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createBrokerCore } from "../../lib/broker/broker-core.mjs";
import { createRegistry } from "../../lib/broker/registry.mjs";
import { freePort } from "../helpers/free-port.mjs";

const SERVER = fileURLToPath(new URL("../../server.mjs", import.meta.url));
const TOKEN = "test-token";
const USER = { creator_type: "Enum.CreatorType.User", creator_id: 8 };
const group = (id) => ({ creator_type: "Enum.CreatorType.Group", creator_id: id });

// A server with a user as its configured creator, on a broker of its own (or inline).
// Roblox is faked inside the server's process: nothing leaves this PC.
async function start(t, { inline = false, autoPair = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "oc-owner-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = join(dir, "creators.jsonl");
  writeFileSync(seen, "");
  const fake = join(dir, "fake-roblox.mjs");
  writeFileSync(fake, `
    import { appendFileSync } from "node:fs";
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).startsWith("http://127.0.0.1:")) return real(url, init);
      if (String(url).includes("/operations/")) return Response.json({ done: true, response: { assetId: "991" } });
      const { creator } = JSON.parse(init.body.get("request")).creationContext;
      appendFileSync(${JSON.stringify(seen)}, JSON.stringify(creator) + "\\n");
      return creator.groupId === "66" ? new Response("no permission", { status: 403 }) : Response.json({ operationId: "op1" });
    };`);
  const file = join(dir, "icon.png");
  writeFileSync(file, "png");
  const port = await freePort();
  if (!inline) {
    const broker = createBrokerCore({ registry: createRegistry({ now: Date.now, thresholds: {}, requireExplicitPair: !autoPair }), now: Date.now, authToken: TOKEN, brandPrefix: "[test]", logRequests: false });
    await new Promise((r) => broker.httpServer.listen(port, "127.0.0.1", r));
    t.after(() => { broker.httpServer.close(); broker.httpServer.closeAllConnections(); });
  }
  const client = new Client({ name: "test", version: "1.0.0" });
  const env = Object.fromEntries(["PATH", "SystemRoot", "TEMP", "USERPROFILE", "HOME"].filter((n) => process.env[n]).map((n) => [n, process.env[n]]));
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ["--import", pathToFileURL(fake).href, SERVER], stderr: "ignore",
    env: {
      ...env, LOCALAPPDATA: dir, ROBLOX_MCP_TOKEN: TOKEN, ROBLOX_MCP_PORT: String(port), CLAUDE_CODE_SESSION_ID: "oc-owner-test",
      ...(inline ? { ROBLOX_MCP_MODE: "inline" } : {}),
      ROBLOX_OPEN_CLOUD_API_KEY: "test-oc-key", ROBLOX_OPEN_CLOUD_CREATOR_ID: "7", ROBLOX_OPEN_CLOUD_CREATOR_TYPE: "User",
    },
  }));
  t.after(() => client.close());
  const call = async (name, args) => (await client.callTool({ name, arguments: args }, undefined, { timeout: 50_000 })).content[0].text;

  // A Studio plugin as the broker sees it; `studio.place` is what it says about the open place.
  async function openStudio(id, place) {
    const studio = { place };
    const stop = new AbortController();
    const headers = { "x-mcp-token": TOKEN, "x-studio-id": id, "x-studio-label": id.slice(0, 8), "x-studio-play": "0", "Content-Type": "application/json" };
    const loop = (async () => {
      while (!stop.signal.aborted) {
        const cmd = await fetch(`http://127.0.0.1:${port}/studio/poll`, { headers, signal: stop.signal }).then((r) => r.text()).then((s) => (s ? JSON.parse(s) : {}));
        if (!cmd.id) continue;
        const answer = {
          plugin_info: { version: "test", place_id: 5, ...studio.place },
          resolve_image_id: { image_id: 992 },
          anim_serialize: { base64: Buffer.from("rbxm").toString("base64"), name: "Walk" },
        }[cmd.type] ?? { error: `unexpected ${cmd.type}` };
        await fetch(`http://127.0.0.1:${port}/studio/result/${cmd.id}`, { method: "POST", headers, body: JSON.stringify(answer) });
      }
    })().catch(() => {});
    t.after(async () => { stop.abort(); await loop; });
    while (!(await call("studio", { action: "list" })).includes(id)) await new Promise((r) => setTimeout(r, 50));
    return studio;
  }
  return {
    openStudio,
    upload: (args) => call("asset", { action: "upload", file, ...args }),
    publish: () => call("animation", { action: "publish", animation: "game.ServerStorage.Walk" }),
    creators: () => readFileSync(seen, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)),
  };
}

const ID1 = "11111111-2222-4333-8444-555555555555";
const ID2 = "22222222-2222-4333-8444-555555555555";

for (const action of ["upload", "publish"]) {
  test(`${action}: the open place's group owns the file, and the result names the owner`, { timeout: 60_000 }, async (t) => {
    const s = await start(t);
    const studio = await s.openStudio(ID1, group(55));
    const out = JSON.parse(await s[action]());
    assert.deepEqual(s.creators(), [{ groupId: "55" }]);
    assert.equal(out.asset_id, "991");
    assert.deepEqual(out.owner, { type: "Group", id: "55" });
    if (action === "upload") assert.equal(out.image, "rbxassetid://992");

    studio.place = USER;
    assert.deepEqual(JSON.parse(await s[action]()).owner, { type: "User", id: "7" });
    assert.deepEqual(s.creators()[1], { userId: "7" });

    studio.place = group(66);
    assert.match(await s[action](), /HTTP 403.*belongs to group 66.*must be allowed to create assets/);

    const before = s.creators().length;
    studio.place = {}; // a plugin from before 7.14
    assert.match(await s[action](), /Nothing was uploaded: the Studio plugin is too old/);
    studio.place = { error: "busy" };
    assert.match(await s[action](), /Nothing was uploaded.*busy/);
    assert.equal(s.creators().length, before);
  });
}

for (const inline of [false, true]) {
  test(`upload with no Studio connected${inline ? " (inline mode)" : ""}: the configured creator owns it, and the result says why`, { timeout: 60_000 }, async (t) => {
    const s = await start(t, { inline });
    const out = JSON.parse(await s.upload());
    assert.deepEqual(s.creators(), [{ userId: "7" }]);
    assert.equal(out.decal_id, "991");
    assert.deepEqual(out.owner, { type: "User", id: "7" });
    assert.match(out.note, /No Studio is connected.*configured creator/);
  });
}

test("upload with Studios open but none chosen: nothing goes up until the call says which", { timeout: 60_000 }, async (t) => {
  const s = await start(t, { autoPair: false });
  await s.openStudio(ID1, USER);
  await s.openStudio(ID2, group(55));
  assert.match(await s.upload(), /Nothing was uploaded.*NO_TARGET/);
  assert.match(await s.upload({ studio_target: "no such place" }), /Nothing was uploaded.*UNKNOWN_TARGET/);
  assert.deepEqual(s.creators(), []);
  assert.deepEqual(JSON.parse(await s.upload({ studio_target: ID2 })).owner, { type: "Group", id: "55" });
});
