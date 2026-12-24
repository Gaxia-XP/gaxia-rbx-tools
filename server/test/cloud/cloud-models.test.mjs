// The files a cloud session can make and use, and the key that asset import alone gets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { modelFile, modelName, readModel } from "../../lib/cloud/cloud-models.mjs";
import { createBrokerCore } from "../../lib/broker/broker-core.mjs";
import { createRegistry } from "../../lib/broker/registry.mjs";
import { credsForPlace, importCredsEnv, takeImportCreds, uploadAsset } from "../../lib/assets/open-cloud.mjs";
import { freePort } from "../helpers/free-port.mjs";
import { makeTriangleGlb } from "../helpers/make-glb.mjs";

const SERVER = fileURLToPath(new URL("../../server.mjs", import.meta.url));

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "cloud-models-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return dir;
}

test("modelName keeps plain names only", () => {
  assert.equal(modelName("chest.GLB"), "chest");
  assert.equal(modelName("Big chest-2"), "Big chest-2");
  for (const bad of ["../chest", "C:chest", "chest.", "aux", "ด่าน", undefined]) assert.equal(modelName(bad), null, String(bad));
});

test("readModel: only a whole .glb that is a file of its own", (t) => {
  const dir = tempDir(t);
  const file = (name, bytes) => { writeFileSync(join(dir, name), bytes); return join(dir, name); };
  const good = file("good.glb", makeTriangleGlb());
  assert.deepEqual(readModel(good), { bytes: makeTriangleGlb() });
  assert.equal(readModel(file("text.glb", "a secret of the PC's owner")).problem, "is not a whole .glb file");
  assert.equal(readModel(file("cut.glb", makeTriangleGlb().subarray(0, 100))).problem, "is not a whole .glb file");
  assert.equal(readModel(file("empty.glb", "")).problem, "is not a whole .glb file");
  assert.equal(readModel(join(dir, "none.glb")).problem, "doesn't exist");
  assert.equal(readModel(dir).problem, "is not a file");
  try { symlinkSync(good, join(dir, "link.glb")); } catch { return t.diagnostic("no link made: Windows lets few users make one"); }
  assert.equal(readModel(join(dir, "link.glb")).problem, "is not a file");
});

test("a key that isn't one line is refused before any request, and never quoted", async () => {
  for (const apiKey of ["SECRET1\r\nSECRET2", "SECRET1 SECRET2", "SECRETé"]) {
    await assert.rejects(uploadAsset({ apiKey, creatorId: "7", filePath: "x.glb", bytes: makeTriangleGlb(), baseUrl: "http://127.0.0.1:1" }),
      (e) => /ROBLOX_OPEN_CLOUD_API_KEY has spaces/.test(e.message) && !e.message.includes("SECRET"));
  }
});

test("the import credentials: under their own names, and gone from the environment once taken", () => {
  assert.deepEqual(importCredsEnv({ ROBLOX_OPEN_CLOUD_API_KEY: "k" }), {});
  const env = { PATH: "x", ...importCredsEnv({ ROBLOX_OPEN_CLOUD_API_KEY: " k ", ROBLOX_OPEN_CLOUD_CREATOR_ID: "7", ROBLOX_OPEN_CLOUD_CREATOR_TYPE: "Group" }) };
  assert.deepEqual(takeImportCreds(env), { apiKey: "k", creatorId: "7", creatorType: "Group" });
  assert.deepEqual(env, { PATH: "x" });
  assert.equal(takeImportCreds(env), null);
});

test("credsForPlace: a group's place takes the group, any other keeps the configured creator", () => {
  const creds = { apiKey: "k", creatorId: "7", creatorType: "User" };
  assert.deepEqual(credsForPlace(creds, { creator_type: "Enum.CreatorType.Group", creator_id: 55 }), { apiKey: "k", creatorId: "55", creatorType: "Group" });
  for (const place of [{ creator_type: "Enum.CreatorType.User", creator_id: 8 }, { creator_type: "Enum.CreatorType.Group", creator_id: 0 }]) {
    assert.equal(credsForPlace(creds, place), creds);
  }
});

test("a cloud session's server uploads with the key for asset import, and has none for anything else", { timeout: 60_000 }, async (t) => {
  const dir = tempDir(t);
  const seen = join(dir, "requests.jsonl");
  writeFileSync(seen, "");
  // Roblox, faked inside the server's process: nothing leaves this PC.
  const fake = join(dir, "fake-roblox.mjs");
  writeFileSync(fake, `
    import { appendFileSync } from "node:fs";
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).startsWith("http://127.0.0.1:")) return real(url, init);
      const request = typeof init.body?.get === "function" ? JSON.parse(init.body.get("request")) : null;
      appendFileSync(${JSON.stringify(seen)}, JSON.stringify({ url: String(url), key: init.headers?.["x-api-key"] ?? null, request }) + "\\n");
      if (request?.creationContext.creator.groupId === "66") return new Response("no permission", { status: 403 });
      return Response.json(String(url).includes("/operations/") ? { done: true, response: { assetId: "991" } } : { operationId: "op1" });
    };`);
  const file = modelFile("chest", { LOCALAPPDATA: dir });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, makeTriangleGlb());
  // A cloud child never holds the port, so a broker must be there.
  const port = await freePort();
  const broker = createBrokerCore({ registry: createRegistry({ now: Date.now, thresholds: {} }), now: Date.now, authToken: "test-token", brandPrefix: "[test]", logRequests: false });
  await new Promise((r) => broker.httpServer.listen(port, "127.0.0.1", r));
  t.after(() => { broker.httpServer.close(); broker.httpServer.closeAllConnections(); });
  const client = new Client({ name: "test", version: "1.0.0" });
  const env = Object.fromEntries(["PATH", "SystemRoot", "TEMP", "USERPROFILE", "HOME"].filter((n) => process.env[n]).map((n) => [n, process.env[n]]));
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ["--import", pathToFileURL(fake).href, SERVER], stderr: "ignore",
    env: {
      ...env, LOCALAPPDATA: dir, ROBLOX_MCP_TOKEN: "test-token", ROBLOX_MCP_PORT: String(port), CLAUDE_CODE_SESSION_ID: "cloud-key-test",
      ROBLOX_MCP_SESSION_KIND: "cloud", ...importCredsEnv({ ROBLOX_OPEN_CLOUD_API_KEY: "test-oc-key", ROBLOX_OPEN_CLOUD_CREATOR_ID: "7" }),
    },
  }));
  t.after(() => client.close());
  const call = async (name, args) => (await client.callTool({ name, arguments: args }, undefined, { timeout: 50_000 })).content[0].text;
  const requests = () => readFileSync(seen, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));

  assert.match(await call("asset", { action: "import", file: join(dir, "..", "x.glb") }), /not a plain model name/);
  assert.match(await call("asset", { action: "upload", file }), /Open Cloud isn't configured/);
  assert.match(await call("monetize", { action: "list", universe: 1 }), /a cloud session gets none for it/);
  assert.doesNotMatch(await call("animation", { action: "publish", animation: "game.Workspace.A" }), /asset_id/);
  assert.deepEqual(requests(), []);

  // No Studio, so nobody says who must own the asset.
  assert.equal(JSON.parse(await call("asset", { action: "import", file: "chest" })).ok, false);
  assert.deepEqual(requests(), []);

  // A Studio plugin as the broker sees it.
  let place = { creator_type: "Enum.CreatorType.User", creator_id: 8 };
  const got = [];
  const stop = new AbortController();
  const headers = { "x-mcp-token": "test-token", "x-studio-id": "11111111-2222-4333-8444-555555555555", "x-studio-label": "Test", "x-studio-play": "0", "Content-Type": "application/json" };
  const studio = (async () => {
    while (!stop.signal.aborted) {
      const cmd = await fetch(`http://127.0.0.1:${port}/studio/poll`, { headers, signal: stop.signal }).then((r) => r.text()).then((s) => (s ? JSON.parse(s) : {}));
      if (!cmd.id) continue;
      got.push(cmd.type);
      const answer = cmd.type === "plugin_info" ? (place.error ? place : { version: "test", place_id: 5, ...place }) : { error: "no asset here", placed: "none" };
      await fetch(`http://127.0.0.1:${port}/studio/result/${cmd.id}`, { method: "POST", headers, body: JSON.stringify(answer) });
    }
  })().catch(() => {});
  t.after(async () => { stop.abort(); await studio; });
  while (!(await call("studio", { action: "list" })).includes("11111111-")) await new Promise((r) => setTimeout(r, 50));

  const imported = await call("asset", { action: "import", file: "chest" });
  const [upload, poll] = requests();
  assert.equal(upload.key, "test-oc-key");
  assert.equal(upload.request.displayName, "chest");
  assert.deepEqual(upload.request.creationContext, { creator: { userId: "7" } });
  assert.match(poll.url, /operations\/op1$/);
  assert.equal(JSON.parse(imported).asset_id, "991");
  assert.deepEqual(got.slice(0, 2), ["plugin_info", "asset_insert"]);
  assert.ok(!imported.includes("test-oc-key"));

  place = { creator_type: "Enum.CreatorType.Group", creator_id: 55 };
  await call("asset", { action: "import", file: "chest" });
  assert.deepEqual(requests()[2].request.creationContext, { creator: { groupId: "55" } });
  place = { creator_type: "Enum.CreatorType.Group", creator_id: 66 };
  assert.match(await call("asset", { action: "import", file: "chest" }), /HTTP 403.*belongs to group 66/);
  const before = requests().length;
  place = {}; // a plugin from before 7.14
  assert.match(await call("asset", { action: "import", file: "chest" }), /Nothing was uploaded: the Studio plugin is too old/);
  place = { error: "busy" };
  assert.match(await call("asset", { action: "import", file: "chest" }), /Nothing was uploaded/);
  assert.equal(requests().length, before);
});
