// Request ids inside the cloud server (server/cloud/request-ids.mjs), on the SDK's real
// transport. Calls through /mcp are in test/companion/companion-session.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { withUniqueIds } from "../../cloud/request-ids.mjs";

const ACCEPT = "application/json, text/event-stream";
const cancel = { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } };
const CANCELLED = /^data: \{.*"id":1,"error":\{"code":-32000,"message":"cancelled; it may have run already[^"]*"\}\}$/m;
const callOf = (name, id = 1) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: {} } });

async function until(check, what) {
  const end = Date.now() + 4000;
  while (!check()) {
    if (Date.now() > end) assert.fail(`waited too long for ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** An MCP server whose calls run until `finish(name)` or a cancel. */
async function start(t) {
  const server = new Server({ name: "s", version: "1" }, { capabilities: { tools: {} } });
  const running = new Map(), stopped = [], sent = [];
  server.setRequestHandler(CallToolRequestSchema, ({ params: { name } }, { signal }) => new Promise((resolve) => {
    const finish = (text = name) => { running.delete(name); resolve({ content: [{ type: "text", text }] }); };
    const stop = () => { stopped.push(name); finish(); };
    running.set(name, finish);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop);
  }));
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => "s1" });
  const plainSend = transport.send;
  transport.send = function (message, options) { sent.push(message); return plainSend.call(this, message, options); };
  const inbound = withUniqueIds(transport);
  await server.connect(transport);
  const web = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    await transport.handleRequest(req, res, inbound(JSON.parse(raw)));
  });
  await new Promise((r) => web.listen(0, "127.0.0.1", r));
  t.after(async () => { await server.close(); web.closeAllConnections(); web.close(); });
  const post = (body, { accept = ACCEPT, signal = AbortSignal.timeout(5000), session = "s1" } = {}) => fetch(`http://127.0.0.1:${web.address().port}`, {
    method: "POST", signal, body: JSON.stringify(body),
    headers: { "content-type": "application/json", accept, "mcp-protocol-version": "2025-03-26", ...(session && { "mcp-session-id": session }) },
  });
  const hello = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "c", version: "1" } } }, { session: null });
  assert.match(await hello.text(), /"id":1[,}]/);
  return { post, running, stopped, sent };
}

test("a cancel that the transport refused doesn't use up the call", async (t) => {
  const { post, running, stopped } = await start(t);
  post(callOf("a")).catch(() => {});
  await until(() => running.has("a"), "the call");
  assert.equal((await post(cancel, { accept: "application/json" })).status, 406);
  assert.equal((await post(cancel)).status, 202);
  await until(() => stopped.length, "the stop");
  assert.deepEqual(stopped, ["a"]);
});

test("a call and its cancel in one batch: the call is stopped", async (t) => {
  const { post, stopped } = await start(t);
  assert.match(await (await post([callOf("a"), cancel])).text(), CANCELLED);
  assert.deepEqual(stopped, ["a"]);
});

test("a late cancel that stops another chat's call: that chat hears of it, and the transport forgets the call", async (t) => {
  const { post, running, stopped, sent } = await start(t);
  const mine = post(callOf("a"));
  const other = post(callOf("b"));
  await until(() => running.size === 2, "both calls");
  running.get("b")();
  await (await other).text();
  await post(cancel); // b's, too late
  assert.match(await (await mine).text(), CANCELLED);
  assert.deepEqual([stopped, sent.length], [["a"], 3], "one answer each");
});

test("an id that JSON-RPC doesn't allow is refused, as the transport does", async (t) => {
  const { post } = await start(t);
  for (const id of [1.5, null, {}]) assert.equal((await post(callOf("a", id))).status, 400, JSON.stringify(id));
});

test("a string id and a number id that look alike are two calls", async (t) => {
  const { post, running, stopped } = await start(t);
  const text = post(callOf("text", "1"));
  post(callOf("number", 1)).catch(() => {});
  await until(() => running.size === 2, "both calls");
  await post(cancel);
  await until(() => stopped.length, "the stop");
  assert.deepEqual(stopped, ["number"]);
  running.get("text")();
  assert.match(await (await text).text(), /"id":"1"/);
});

test("an answer nobody waits for isn't kept: the transport holds on to the message it couldn't send", async (t) => {
  const { post, running, sent } = await start(t);
  const gone = new AbortController();
  const response = await post(callOf("a"), { signal: gone.signal });
  await until(() => running.has("a"), "the call");
  gone.abort();
  await response.text().catch(() => {});
  await new Promise((r) => setTimeout(r, 50));
  running.get("a")("x".repeat(100_000));
  await until(() => sent.length === 2, "the answer");
  await until(() => JSON.stringify(sent[1]).length < 200, "the answer's text to go");
});
