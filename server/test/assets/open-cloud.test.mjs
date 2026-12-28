import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { uploadAsset, pollOperation } from "../../lib/assets/open-cloud.mjs";

// Mock apis.roblox.com: POST /assets/v1/assets -> operation; GET /assets/v1/operations/:id -> done.
function mockCloud() {
  let sawApiKey = null, sawMultipart = false;
  const srv = http.createServer((req, res) => {
    sawApiKey = req.headers["x-api-key"] || sawApiKey;
    if (req.method === "POST" && req.url === "/assets/v1/assets") {
      let n = 0; req.on("data", (c) => (n += c.length));
      req.on("end", () => {
        sawMultipart = (req.headers["content-type"] || "").startsWith("multipart/form-data") && n > 0;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ path: "operations/op123", operationId: "op123" }));
      });
    } else if (req.method === "GET" && req.url === "/assets/v1/operations/op123") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ path: "operations/op123", done: true, response: { assetId: "55501", path: "assets/55501" } }));
    } else {
      res.writeHead(404); res.end();
    }
  });
  return new Promise((resolve) => srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port, get sawApiKey() { return sawApiKey; }, get sawMultipart() { return sawMultipart; } })));
}

test("uploadAsset sends multipart + x-api-key and returns operationId", async () => {
  const m = await mockCloud();
  // A folder of its own: two suites running at once (two worktrees) must not
  // share, or delete, each other's file.
  const dir = mkdtempSync(join(tmpdir(), "mcp-open-cloud-"));
  const f = join(dir, "mcp-test.glb");
  writeFileSync(f, Buffer.from([0x67, 0x6c, 0x54, 0x46])); // 'glTF' bytes
  try {
    const out = await uploadAsset({ apiKey: "KEY", creatorId: "2973404790", filePath: f, displayName: "T", baseUrl: `http://127.0.0.1:${m.port}` });
    assert.equal(out.operationId, "op123");
    assert.equal(m.sawApiKey, "KEY");
    assert.equal(m.sawMultipart, true);
  } finally {
    m.srv.close(); rmSync(dir, { recursive: true, force: true });
  }
});

test("an upload error says whether the file can have been sent", async (t) => {
  const upload = (baseUrl) => uploadAsset({ apiKey: "KEY", creatorId: "1", filePath: "a.png", bytes: Buffer.from("x"), baseUrl }).then(() => assert.fail("it went up"), (error) => error);
  const { fetch } = globalThis;
  t.after(() => { globalThis.fetch = fetch; });
  // No TLS on the other side, and one that answers.
  let [status, body] = [500, "no"];
  const srv = http.createServer((req, res) => { req.resume(); res.writeHead(status).end(body); });
  await new Promise((ready) => srv.listen(0, "127.0.0.1", ready));
  t.after(() => { srv.close(); srv.closeAllConnections(); });
  const at = `127.0.0.1:${srv.address().port}`;
  const tls = await upload(`https://${at}`);
  assert.equal(tls.unanswered, undefined, tls.cause?.code);
  for (status of [500, 502, 504]) assert.equal((await upload(`http://${at}`)).unanswered, true, String(status));
  for (status of [400, 401, 403, 429]) assert.equal((await upload(`http://${at}`)).unanswered, undefined, String(status));
  // A yes that names no operation.
  [status, body] = [200, "{}"];
  assert.equal((await upload(`http://${at}`)).unanswered, true);

  const failed = async (cause) => {
    globalThis.fetch = async () => { throw new TypeError("fetch failed", { cause: Object.assign(new Error("made up"), cause) }); };
    return (await upload("http://127.0.0.1:1")).unanswered === true;
  };
  for (const cause of [
    { code: "CERT_HAS_EXPIRED" }, { code: "DEPTH_ZERO_SELF_SIGNED_CERT" }, { code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" }, { code: "ERR_TLS_CERT_ALTNAME_INVALID" },
    { code: "ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE" }, { code: "ECONNRESET", message: "Client network socket disconnected before secure TLS connection was established" },
    { code: "ETIMEDOUT", syscall: "connect" }, { code: "ETIMEDOUT", errors: [{ code: "ETIMEDOUT", syscall: "connect" }, { code: "ENETUNREACH", syscall: "connect" }] },
    { code: "UND_ERR_CONNECT_TIMEOUT" }, { code: "ECONNREFUSED" },
  ]) assert.equal(await failed(cause), false, JSON.stringify(cause));
  for (const cause of [
    { code: "ECONNRESET", syscall: "read" }, { code: "ETIMEDOUT", syscall: "read" }, { code: "UND_ERR_SOCKET" }, { code: "UND_ERR_HEADERS_TIMEOUT" }, { code: "ERR_SSL_DECRYPTION_FAILED_OR_BAD_RECORD_MAC" }, {},
  ]) assert.equal(await failed(cause), true, JSON.stringify(cause));
});

test("pollOperation returns assetId once done:true", async () => {
  const m = await mockCloud();
  try {
    const out = await pollOperation({ apiKey: "KEY", operationId: "op123", baseUrl: `http://127.0.0.1:${m.port}`, initialDelayMs: 1 });
    assert.equal(out.assetId, "55501");
  } finally {
    m.srv.close();
  }
});

test("pollOperation honors 429 Retry-After then succeeds", async () => {
  let polls = 0;
  const srv = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/assets/v1/operations/op429") {
      polls++;
      if (polls === 1) { res.writeHead(429, { "retry-after": "1" }); res.end(); return; }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ done: true, response: { assetId: "777" } }));
    } else { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    const out = await pollOperation({ apiKey: "K", operationId: "op429", baseUrl: `http://127.0.0.1:${port}`, initialDelayMs: 1 });
    assert.equal(out.assetId, "777");
    assert.ok(polls >= 2);
  } finally { srv.close(); }
});

test("pollOperation throws when the operation finishes with an error", async () => {
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ done: true, error: { code: 3, message: "bad asset" } }));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    await assert.rejects(
      pollOperation({ apiKey: "K", operationId: "opErr", baseUrl: `http://127.0.0.1:${port}`, initialDelayMs: 1 }),
      /operation failed/
    );
  } finally { srv.close(); }
});

test("inferAssetType maps file extensions and honours an explicit type", async () => {
  const { inferAssetType } = await import("../../lib/assets/open-cloud.mjs");
  const type = (f, t) => inferAssetType(f, t).assetType;
  assert.equal(type("a.png"), "Decal");
  assert.equal(type("a.JPG"), "Decal");
  assert.equal(type("a.mp3"), "Audio");
  assert.equal(type("a.ogg"), "Audio");
  assert.equal(type("a.glb"), "Model");
  assert.equal(type("a.fbx"), "Model");
  assert.equal(type("a.rbxm", "Animation"), "Animation");
  assert.equal(inferAssetType("a.glb").contentType, "model/gltf-binary");
  assert.throws(() => inferAssetType("a.exe"), /unsupported file type/);
  assert.throws(() => inferAssetType("a.glb", "Animation"), /must be a .rbxm/);
  assert.throws(() => inferAssetType("a.png", "Plugin"), /unknown asset_type/);
});
