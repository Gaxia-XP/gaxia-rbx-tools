// The PC end of the link (companion/link.mjs), its child servers (companion/child.mjs)
// and its settings file (companion/settings.mjs). The cloud end is the real relay over
// HTTP, or a scripted one where the wire itself is the subject. Ports are 0 or from
// freePort, files are in a temporary folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { createCompanionRelay } from "../cloud/companion-relay.mjs";
import { randomSecret, sha256Hex } from "../cloud/crypto.mjs";
import { startChild } from "../../companion/child.mjs";
import { createLink } from "../../companion/link.mjs";
import { DEFAULT_SERVER, openSettings } from "../../companion/settings.mjs";
import { freePort } from "./free-port.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, what, ms = 8000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await sleep(5);
  }
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "companion-link-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

// ── the two ends ──

const TOKEN = randomSecret("rbp");
const S = "session-1";

/** The real relay for the one device of TOKEN. `gate(path)` may give a status to answer instead. */
async function startCloud(t, { port = 0, gate = () => 0, ...options } = {}) {
  const device = { id: "pc", user_id: "u1", name: "PC", kind: "companion" };
  const cloud = { paired: true, polls: 0 };
  const store = { deviceByToken: async (hash) => (cloud.paired && hash === sha256Hex(TOKEN) ? device : null) };
  const relay = createCompanionRelay({ store, pollHoldMs: 150, log: () => {}, ...options });
  const server = http.createServer(async (req, res) => {
    if (req.url === "/companion/poll") cloud.polls++;
    const status = gate(req.url);
    if (status) {
      req.resume();
      res.statusCode = status;
      return res.end("{}");
    }
    await relay.handle(req, res, req.url);
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  cloud.relay = relay;
  cloud.port = server.address().port;
  cloud.url = `http://127.0.0.1:${cloud.port}`;
  cloud.close = async () => {
    relay.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  };
  t.after(cloud.close);
  return cloud;
}

/** Children that answer every request with its method, unless `quiet`. */
function fakeChildren() {
  const all = [];
  const spawnChild = ({ server, session, client, onMessage, onExit }) => {
    const child = {
      server, session, client, got: [], stopped: false, quiet: false,
      say: onMessage,
      die: () => onExit({ code: 1, signal: null, stderr: "" }),
      send(message) {
        child.got.push(message);
        if (!child.quiet && message.method !== undefined && message.id !== undefined) {
          onMessage({ jsonrpc: "2.0", id: message.id, result: { did: message.method } });
        }
      },
      async stop() { child.stopped = true; },
    };
    all.push(child);
    return child;
  };
  return { all, spawnChild };
}

function startLink(t, url, options = {}) {
  const states = [];
  const children = fakeChildren();
  const link = createLink({ server: url, token: TOKEN, version: "9.0.0", spawnChild: children.spawnChild, onState: (s) => states.push(s), ...options });
  t.after(() => link.stop());
  link.start();
  return { link, states, children: children.all };
}

/** A real relay and a link that polls it. */
async function linked(t, options = {}, cloudOptions = {}) {
  const cloud = await startCloud(t, cloudOptions);
  const pc = startLink(t, cloud.url, options);
  await until(() => cloud.relay.online("pc"), "the first poll");
  return { cloud, ...pc };
}

/** An open channel of the real relay that records what it hears. */
async function openChannel(cloud, session, { server = "roblox", client = "Claude" } = {}) {
  const ch = cloud.relay.open("pc", { session, server, client });
  const heard = [];
  const seen = { closed: false };
  ch.onmessage = (m) => heard.push(m);
  ch.onclose = () => { seen.closed = true; };
  await ch.start();
  return { ch, heard, seen };
}

const call = (id, args = { action: "status" }, name = "studio") => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
const answered = (c, id) => c.heard.find((m) => m.id === id && m.method === undefined);
const refusal = (message) => {
  assert.equal(message.result?.isError, true, JSON.stringify(message));
  return JSON.parse(message.result.content[0].text);
};

/** A cloud written by hand: `onPoll(body, reply, n)` answers the nth poll, or leaves it open. */
async function scriptedCloud(t, onPoll, onMessages = (_body, reply) => reply(200, { ok: true })) {
  const polls = [];
  const posts = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const reply = (status, answer) => { res.statusCode = status; res.end(JSON.stringify(answer)); };
      if (req.url === "/companion/poll") onPoll(body, reply, polls.push({ ...body, at: Date.now() }));
      else onMessages(body, reply, posts.push(body));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${server.address().port}`, polls, posts };
}

const open = (seq, session = S) => ({ seq, session, server: "roblox", type: "open", client: "Claude" });
const message = (seq, body, session = S) => ({ seq, session, server: "roblox", type: "message", message: body });
const close = (seq, session = S) => ({ seq, session, server: "roblox", type: "close" });

// ── the gate ──

test("a request goes to the child and its answer back", async (t) => {
  const { cloud, children, states } = await linked(t);
  const c = await openChannel(cloud, S);
  await c.ch.send(call(1));
  await until(() => answered(c, 1), "the answer");
  assert.deepEqual(c.heard, [{ jsonrpc: "2.0", id: 1, result: { did: "tools/call" } }]);
  assert.equal(children.length, 1);
  assert.deepEqual([children[0].server, children[0].session, children[0].client], ["roblox", S, "Claude"]);
  assert.deepEqual(children[0].got, [call(1)]);
  assert.deepEqual(states, ["connecting", "connected"]);
  await c.ch.close();
  await until(() => children[0].stopped, "the child's end");
});

test("a refused call is answered by the link and never reaches the child", async (t) => {
  const { cloud, children } = await linked(t);
  const c = await openChannel(cloud, S);
  const refused = [
    [call(1, { action: "sync" }, "script"), "FILES_OFF"],
    [call(2, { action: "create" }, "monetize"), "ACTION_OFF"],
    [call(3, { action: "nope" }), "ACTION_UNKNOWN"],
    [call("4", null), "ACTION_UNKNOWN"],
    [{ jsonrpc: "2.0", id: 5, method: "tools/call" }, "ACTION_UNKNOWN"],
    [{ jsonrpc: "2.0", id: 6, method: "tools/call", params: "studio" }, "ACTION_UNKNOWN"],
    [{ jsonrpc: "2.0", id: 7, method: "tools/call", params: null }, "ACTION_UNKNOWN"],
    // These two make the check itself throw.
    [call(8, { action: { toString: 1 } }), "ACTION_UNKNOWN"],
    [call(9, { action: "status" }, { toString: 1, valueOf: 1 }), "ACTION_UNKNOWN"],
  ];
  for (const [m] of refused) await c.ch.send(m);
  await c.ch.send(call(10));
  await until(() => answered(c, 10), "the allowed call");
  for (const [m, code] of refused) assert.equal(refusal(answered(c, m.id)).code, code, JSON.stringify(m));
  assert.match(refusal(answered(c, 1)).error, /files on the PC/);
  assert.deepEqual(children[0].got, [call(10)]);
});

test("what isn't a known method or a due response is refused or dropped", async (t) => {
  const answers = [];
  const sync = { name: "script", arguments: { action: "sync" } };
  const bad = [
    [call(1)], // a batch
    "tools/call", null, 7,
    { jsonrpc: "2.0", method: "tools/call", params: sync }, // no id
    { jsonrpc: "2.0", id: {}, method: "tools/call", params: sync },
    { jsonrpc: "2.0", method: "notifications/whatever" },
    { jsonrpc: "2.0", method: null },
    { jsonrpc: "2.0", id: 99, result: {} }, // the child asked nothing
    { jsonrpc: "2.0", id: 1, method: "resources/read", params: {} },
    { jsonrpc: "2.0", id: 2, method: ["tools/call"], params: sync },
  ];
  const good = [
    { jsonrpc: "2.0", id: 3, method: "initialize", params: {} },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 4, method: "ping" },
    { jsonrpc: "2.0", id: 5, method: "tools/list" },
    { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 5 } },
  ];
  const cloud = await scriptedCloud(t, (_body, reply, n) => {
    if (n === 1) reply(200, { relay: "r1", events: [open(1), ...[...bad, ...good].map((m, i) => message(i + 2, m))] });
  }, (body, reply) => { answers.push(...body.items); reply(200, { ok: true }); });
  const { children } = startLink(t, cloud.url);
  await until(() => answers.length >= 5, "the answers");
  assert.deepEqual(children[0].got, good);
  const errors = answers.filter((i) => i.message.error).map((i) => [i.message.id, i.message.error.code]);
  assert.deepEqual(errors, [[1, -32601], [2, -32601]]);
});

test("the child's own requests get their response once", async (t) => {
  const { cloud, children } = await linked(t);
  const c = await openChannel(cloud, S);
  await until(() => children.length === 1, "the child");
  const ask = { jsonrpc: "2.0", id: 0, method: "elicitation/create", params: { message: "ลบแมพ?" } };
  children[0].say(ask);
  await until(() => c.heard.length === 1, "the question");
  assert.deepEqual(c.heard[0], ask);
  const reply = { jsonrpc: "2.0", id: 0, result: { action: "accept" } };
  await c.ch.send(reply);
  await c.ch.send(reply);
  await c.ch.send(call(1));
  await until(() => answered(c, 1), "a later call");
  assert.deepEqual(children[0].got, [reply, call(1)]);
});

test("blender is refused at open, and a session id that isn't one is ignored", async (t) => {
  const { cloud, children } = await linked(t);
  const odd = await openChannel(cloud, "../../evil");
  await odd.ch.send(call(1));
  const blender = await openChannel(cloud, S, { server: "blender" });
  await blender.ch.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  await until(() => answered(blender, 1), "the refusal");
  assert.equal(answered(blender, 1).error.data.code, "SERVER_OFF");
  assert.deepEqual(odd.heard, []);
  assert.equal(children.length, 0);
});

// ── how many, how long ──

test("a seventh session ends the one idle longest; with six busy it gets TOO_MANY_SESSIONS", async (t) => {
  const { cloud, children } = await linked(t);
  const sessions = [];
  for (let i = 1; i <= 6; i++) {
    sessions.push(await openChannel(cloud, `session-${i}`));
    await until(() => children.length === i, `child ${i}`);
  }
  // 1 is busy, and 2 is used after the others: 3 is the one idle longest.
  children[0].quiet = true;
  await sessions[0].ch.send(call(1));
  for (const i of [3, 4, 5, 6, 2]) {
    await sleep(5);
    await sessions[i - 1].ch.send(call(1));
    await until(() => answered(sessions[i - 1], 1), `the answer of ${i}`);
  }
  sessions.push(await openChannel(cloud, "session-7"));
  await until(() => children.length === 7, "the seventh child");
  assert.deepEqual(children.map((c) => c.stopped), [false, false, true, false, false, false, false]);
  await until(() => sessions[2].seen.closed, "the close of 3 on the cloud");

  for (const child of children) child.quiet = true;
  for (const i of [2, 4, 5, 6, 7]) await sessions[i - 1].ch.send(call(2));
  await until(() => [1, 3, 4, 5, 6].every((k) => children[k].got.at(-1)?.id === 2), "six busy children");
  const eighth = await openChannel(cloud, "session-8");
  await eighth.ch.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  await until(() => answered(eighth, 1), "the refusal");
  assert.equal(answered(eighth, 1).error.data.code, "TOO_MANY_SESSIONS");
  assert.equal(children.length, 7);
  assert.equal(children.filter((c) => c.stopped).length, 1);
});

test("a child ends when idle, but not while a request waits", async (t) => {
  const { cloud, children } = await linked(t, { idleMs: 300 });
  const idle = await openChannel(cloud, "session-idle");
  const busy = await openChannel(cloud, "session-busy");
  await busy.ch.send(call(1));
  await until(() => answered(busy, 1), "an answer");
  children[1].quiet = true;
  await busy.ch.send(call(2));
  await until(() => idle.seen.closed, "the idle one's end");
  assert.equal(children[0].stopped, true);
  await sleep(1200);
  assert.equal(children[1].stopped, false);
  assert.equal(busy.seen.closed, false);
});

// ── things that go wrong ──

test("a child that dies: what waits gets OUTCOME_UNKNOWN and the session closes", async (t) => {
  const { cloud, children } = await linked(t);
  const c = await openChannel(cloud, S);
  await until(() => children.length === 1, "the child");
  children[0].quiet = true;
  await c.ch.send(call(1));
  await until(() => children[0].got.length === 1, "the call");
  children[0].die();
  await until(() => c.seen.closed, "the close");
  assert.deepEqual(c.heard, [{ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "The local server stopped.", data: { code: "OUTCOME_UNKNOWN" } } }]);
  const again = await openChannel(cloud, S);
  await again.ch.send(call(1));
  await until(() => answered(again, 1), "the answer of a new child");
});

test("the cloud restarts: the old children stop and a new session works", async (t) => {
  const { cloud, children, states } = await linked(t);
  await openChannel(cloud, "session-old");
  await until(() => children.length === 1, "the child");
  await cloud.close();
  await until(() => states.at(-1) === "offline", "offline");
  const next = await startCloud(t, { port: cloud.port });
  await until(() => next.relay.online("pc"), "a poll of the new relay");
  const c = await openChannel(next, "session-new");
  await c.ch.send(call(1));
  await until(() => answered(c, 1), "the answer");
  assert.deepEqual(children.map((child) => [child.session, child.stopped]), [["session-old", true], ["session-new", false]]);
  assert.equal(states.at(-1), "connected");
});

test("messages fails twice with 503: the answer arrives once", async (t) => {
  let failures = 0;
  const { cloud } = await linked(t, {}, { gate: (path) => (path === "/companion/messages" && failures < 2 ? (failures++, 503) : 0) });
  const c = await openChannel(cloud, S);
  await c.ch.send(call(1));
  await until(() => answered(c, 1), "the answer");
  await sleep(300);
  assert.equal(failures, 2);
  assert.equal(c.heard.length, 1);
});

test("a post whose answer was lost is sent again with the same batch", async (t) => {
  const cloud = await scriptedCloud(t, (_body, reply, n) => {
    if (n === 1) reply(200, { relay: "r1", events: [open(1), message(2, call(1))] });
  }, (_body, reply, n) => reply(n === 1 ? 502 : 200, { ok: true }));
  startLink(t, cloud.url);
  await until(() => cloud.posts.length === 2, "the second post");
  assert.deepEqual(cloud.posts[1], cloud.posts[0]);
});

test("after a close nothing more is posted for that session, retries included", async (t) => {
  const cloud = await scriptedCloud(t, (_body, reply, n) => {
    if (n === 1) reply(200, { relay: "r1", events: [open(1), message(2, call(1)), open(3, "session-2"), message(4, call(1), "session-2")] });
    if (n === 2) setTimeout(() => reply(200, { relay: "r1", events: [close(5)] }), 300);
  }, (_body, reply, n) => reply(n === 1 ? 503 : 200, { ok: true }));
  const { children } = startLink(t, cloud.url);
  await until(() => cloud.posts.length === 2, "the second post");
  assert.equal(children[0].stopped, true);
  children[0].say({ jsonrpc: "2.0", method: "notifications/progress" });
  await sleep(200);
  assert.deepEqual(cloud.posts.map((p) => p.items.map((i) => i.session)), [[S, "session-2"], ["session-2"]]);
  assert.equal(cloud.posts[1].batch, cloud.posts[0].batch);
});

test("more than 100 answers waiting end a session rather than lose one in silence", async (t) => {
  let up = false;
  const cloud = await scriptedCloud(t, (_body, reply, n) => {
    if (n === 1) reply(200, { relay: "r1", events: [open(1), open(2, "session-2")] });
  }, (_body, reply) => reply(up ? 200 : 503, { ok: true }));
  const { children } = startLink(t, cloud.url);
  await until(() => children.length === 2, "the children");
  for (let i = 0; i < 99; i++) children[0].say({ jsonrpc: "2.0", id: i, result: {} });
  children[1].say({ jsonrpc: "2.0", id: 0, result: {} });
  await sleep(50);
  assert.equal(children[0].stopped, false);
  children[1].say({ jsonrpc: "2.0", id: 1, result: {} });
  assert.deepEqual(children.map((c) => c.stopped), [true, false]);
  up = true;
  await until(() => cloud.posts.at(-1)?.items.some((i) => i.closed), "the close");
  assert.deepEqual(cloud.posts.at(-1).items.filter((i) => i.session === S), [{ session: S, server: "roblox", closed: true }]);
});

test("an answer too large for the cloud becomes an error, and the rest goes on", async (t) => {
  const { cloud, children } = await linked(t);
  const c = await openChannel(cloud, S);
  await until(() => children.length === 1, "the child");
  children[0].quiet = true;
  await c.ch.send(call(1));
  await until(() => children[0].got.length === 1, "the call");
  children[0].say({ jsonrpc: "2.0", id: 1, result: { text: "ก".repeat(6 * 1024 * 1024) } });
  await until(() => answered(c, 1), "the error");
  assert.equal(answered(c, 1).error.data.code, "ANSWER_TOO_LARGE");
  children[0].quiet = false;
  await c.ch.send(call(2));
  await until(() => answered(c, 2), "the next answer");
});

test("a batch the cloud can't read is not posted for ever", async (t) => {
  const cloud = await scriptedCloud(t, (_body, reply, n) => {
    if (n === 1) reply(200, { relay: "r1", events: [open(1), message(2, call(1))] });
  }, (_body, reply, n) => reply(n === 1 ? 400 : 200, { ok: true }));
  const { children } = startLink(t, cloud.url);
  await until(() => cloud.posts.length === 2, "the close");
  assert.deepEqual(cloud.posts[1].items, [{ session: S, server: "roblox", closed: true }]);
  assert.equal(children[0].stopped, true);
});

test("401: revoked, the children stop and polling ends", async (t) => {
  const { cloud, children, states } = await linked(t);
  await openChannel(cloud, S);
  await until(() => children.length === 1, "the child");
  cloud.paired = false;
  cloud.relay.forgetDevice("pc");
  await until(() => states.at(-1) === "revoked", "revoked");
  assert.equal(children[0].stopped, true);
  const before = cloud.polls;
  await sleep(1200);
  assert.equal(cloud.polls, before);
  assert.equal(states.at(-1), "revoked");
});

// ── polls ──

test("polls count from 1, failed ones too, and ack what came from this relay", async (t) => {
  const cloud = await scriptedCloud(t, (_body, reply, n) => {
    if (n === 1) reply(200, { relay: "r1", events: [open(41), message(42, { jsonrpc: "2.0", method: "notifications/initialized" })] });
    if (n === 2) reply(502, {});
    if (n === 3) reply(200, { relay: "r1", events: [] });
    if (n === 4) reply(200, { relay: "r2", events: [] });
  });
  const { children } = startLink(t, cloud.url);
  await until(() => cloud.polls.length === 5, "five polls");
  assert.deepEqual(cloud.polls.map((p) => [p.poll, p.ack]), [[1, 0], [2, 42], [3, 42], [4, 42], [5, 0]]);
  assert.equal(new Set(cloud.polls.map((p) => p.boot)).size, 1);
  assert.equal(cloud.polls[0].version, "9.0.0");
  assert.equal(children[0].stopped, true, "a changed relay ends the children");
});

test("failures back off, and an answer that isn't the relay's is one", async (t) => {
  const cloud = await scriptedCloud(t, (_body, reply, n) => { if (n < 3) reply(200, { hello: "from a hotel's sign-in page" }); });
  const { states } = startLink(t, cloud.url);
  await until(() => cloud.polls.length === 3, "three polls");
  const [a, b, c] = cloud.polls.map((p) => p.at);
  assert.ok(b - a >= 950, `first wait ${b - a}`);
  assert.ok(c - b >= 1950, `second wait ${c - b}`);
  assert.deepEqual(states, ["connecting", "offline"]);
  await until(() => states.at(-1) === "connected", "connected by a poll that is held");
  assert.ok(Date.now() - c >= 1900);
});

test("a poll given up runs nothing when its answer comes late", async (t) => {
  let late;
  const cloud = await scriptedCloud(t, (_body, reply, n) => { if (n === 1) late = reply; });
  const { children } = startLink(t, cloud.url, { pollTimeoutMs: 200 });
  await until(() => cloud.polls.length === 2, "the next poll");
  late(200, { relay: "r1", events: [open(1)] });
  await sleep(100);
  assert.equal(children.length, 0);
  assert.deepEqual(cloud.polls.slice(0, 2).map((p) => [p.poll, p.ack]), [[1, 0], [2, 0]]);
});

test("OLD_POLL: the children stop and a new boot starts at poll 1, waiting longer each time", async (t) => {
  const cloud = await scriptedCloud(t, (body, reply, n) => {
    if (n === 5) return; // held
    if (body.poll === 1) reply(200, { relay: "r1", events: [open(1)] });
    else reply(409, { error: "old", code: "OLD_POLL" });
  });
  const { children, states } = startLink(t, cloud.url);
  await until(() => cloud.polls.length === 5, "the third boot");
  assert.deepEqual(cloud.polls.map((p) => [p.poll, p.ack]), [[1, 0], [2, 1], [1, 0], [2, 1], [1, 0]]);
  assert.equal(new Set(cloud.polls.map((p) => p.boot)).size, 3);
  const waits = [cloud.polls[2].at - cloud.polls[1].at, cloud.polls[4].at - cloud.polls[3].at];
  assert.ok(waits[0] >= 950 && waits[1] >= 1950, `waits ${waits}`);
  assert.deepEqual(children.map((c) => c.stopped), [true, true]);
  assert.ok(states.includes("offline"));
});

test("the PC slept: the open poll is abandoned, its answer not run, and a new one sent at once", async (t) => {
  let late;
  let skipped = 0;
  const cloud = await scriptedCloud(t, (_body, reply, n) => {
    if (n === 1) reply(200, { relay: "r1", events: [open(1)] });
    if (n === 2) late = reply;
  });
  const { children, states } = startLink(t, cloud.url, { now: () => Date.now() + skipped });
  await until(() => late, "the poll that sleeps");
  skipped = 10 * 60_000;
  late(200, { relay: "r1", events: [message(2, call(1))] });
  await until(() => cloud.polls.length === 3, "a new poll");
  assert.deepEqual([cloud.polls[2].poll, cloud.polls[2].ack, cloud.polls[2].boot], [3, 1, cloud.polls[0].boot]);
  assert.deepEqual(children[0].got, []);
  assert.equal(children[0].stopped, false);

  // This time nothing arrives to notice it by: the clock alone does.
  skipped *= 2;
  await until(() => cloud.polls.length === 4, "a new poll after the second sleep");
  assert.equal(states.includes("offline"), false, "no failure, so no back-off");
});

test("the PC slept during a back-off: it ends at once", async (t) => {
  let skipped = 0;
  const cloud = await scriptedCloud(t, (_body, reply, n) => { if (n <= 3) reply(503, {}); });
  startLink(t, cloud.url, { now: () => Date.now() + skipped });
  await until(() => cloud.polls.length === 3, "the third failure"); // 4 s to wait now
  await sleep(50);
  skipped = 60_000;
  await until(() => cloud.polls.length === 4, "a new poll", 3000);
});

test("stop() ends polling and the children", async (t) => {
  const { cloud, link, children } = await linked(t);
  await openChannel(cloud, S);
  await until(() => children.length === 1, "the child");
  await link.stop();
  assert.equal(children[0].stopped, true);
  await sleep(200); // a poll sent just before may still arrive
  const before = cloud.polls;
  await sleep(500); // the relay answers each after 150 ms
  assert.equal(cloud.polls, before);
});

// ── a real child ──

// A stdio server without the SDK, so that it can be odd on purpose.
const ODD_SERVER = `
let rest = "";
process.stdin.setEncoding("utf8").on("data", (text) => {
  const lines = (rest + text).split("\\n");
  rest = lines.pop();
  for (const line of lines) handle(JSON.parse(line));
});
function handle({ id, method, params }) {
  const answer = JSON.stringify({ jsonrpc: "2.0", id, result: { env: process.env, echo: params } }) + "\\n";
  if (method === "ping") process.stdout.write("a stray line\\n[1]\\n\\n" + answer);
  if (method === "tools/list") { // a character in two parts, with time between them
    const bytes = Buffer.from(answer);
    const cut = bytes.indexOf(Buffer.from("\\u0e01")) + 1;
    process.stdout.write(bytes.subarray(0, cut));
    setTimeout(() => process.stdout.write(bytes.subarray(cut)), 50);
  }
  if (method === "tools/call") { process.stderr.write("x".repeat(5000) + "the end"); setTimeout(() => process.exit(3), 50); }
  if (method === "notifications/cancelled") setInterval(() => {}, 1000); // stays when stdin ends
}
`;

function oddChild(t, over = {}) {
  const script = join(tempDir(t), "odd server ไทย.mjs");
  writeFileSync(script, ODD_SERVER);
  const heard = [];
  const exits = [];
  const child = startChild({ server: "roblox", session: S, client: "Claude", script, onMessage: (m) => heard.push(m), onExit: (e) => exits.push(e), ...over });
  t.after(() => child.stop());
  return { child, heard, exits };
}

test("startChild: whole messages both ways, a split character and stray lines included", async (t) => {
  const { child, heard, exits } = oddChild(t);
  const params = { text: "กขค\u2028\n🎮" };
  child.send({ jsonrpc: "2.0", id: 1, method: "ping", params });
  await until(() => heard.length === 1, "the first answer");
  child.send({ jsonrpc: "2.0", id: 2, method: "tools/list", params });
  await until(() => heard.length === 2, "the second answer");
  assert.deepEqual(heard.map((m) => [m.id, m.result.echo]), [[1, params], [2, params]]);
  await child.stop();
  child.send({ jsonrpc: "2.0", id: 3, method: "ping" });
  assert.deepEqual(exits, [], "it was asked to end");
});

test("startChild: the environment is the fixed list, with a clean name", async (t) => {
  process.env.COMPANION_TEST_SECRET = TOKEN;
  t.after(() => { delete process.env.COMPANION_TEST_SECRET; });
  const names = [
    ["Claude", "Cloud - Claude"],
    ["  <b>My.app-2</b>\n\"$(x)  ", "Cloud - bMy.app-2bx"],
    ["a".repeat(50), `Cloud - ${"a".repeat(30)}`],
    ["\u0000🎮", "Cloud - Claude"],
    [{ name: "x" }, "Cloud - Claude"],
    [undefined, "Cloud - Claude"],
  ];
  const allowed = ["PATH", "SYSTEMROOT", "TEMP", "LOCALAPPDATA", "USERPROFILE", "APPDATA", "PROGRAMFILES",
    "CLAUDE_CODE_SESSION_ID", "ROBLOX_MCP_SESSION_KIND", "ROBLOX_MCP_SESSION_NAME",
    // What the system gives every process by itself.
    "SYSTEMDRIVE", "WINDIR", "USERNAME", "USERDOMAIN", "HOMEDRIVE", "HOMEPATH", "LOGONSERVER", "__CF_USER_TEXT_ENCODING"];
  await Promise.all(names.map(async ([client, label]) => {
    const { child, heard } = oddChild(t, { client });
    child.send({ jsonrpc: "2.0", id: 1, method: "ping" });
    await until(() => heard.length === 1, "the environment");
    const { env } = heard[0].result;
    assert.equal(env.ROBLOX_MCP_SESSION_NAME, label);
    assert.equal(env.ROBLOX_MCP_SESSION_KIND, "cloud");
    assert.equal(env.CLAUDE_CODE_SESSION_ID, `cloud-${S}`);
    assert.equal(Object.values(env).some((v) => v.includes(TOKEN)), false);
    assert.deepEqual(Object.keys(env).filter((k) => !allowed.includes(k.toUpperCase())), []);
    await child.stop();
  }));
});

test("startChild: one that ends by itself tells its code and the end of its stderr", async (t) => {
  const { child, exits } = oddChild(t);
  child.send({ jsonrpc: "2.0", id: 1, method: "tools/call" });
  await until(() => exits.length === 1, "the exit");
  assert.equal(exits[0].code, 3);
  assert.equal(exits[0].stderr.length, 2048);
  assert.ok(exits[0].stderr.endsWith("xxthe end"));
  await child.stop();
  assert.equal(exits.length, 1);
});

test("startChild: one that stays after its stdin ended is killed after 3 s", async (t) => {
  const { child, heard, exits } = oddChild(t);
  child.send({ jsonrpc: "2.0", method: "notifications/cancelled" });
  child.send({ jsonrpc: "2.0", id: 1, method: "ping" });
  await until(() => heard.length === 1, "the child");
  const at = Date.now();
  await child.stop();
  const took = Date.now() - at;
  assert.ok(took >= 2900 && took < 6000, `took ${took} ms`);
  assert.deepEqual(exits, []);
});

test("through the whole link: an MCP client talks to the real server.mjs", { timeout: 60_000 }, async (t) => {
  const dir = tempDir(t);
  const port = await freePort();
  const { cloud, link } = await linked(t, {
    spawnChild: (o) => startChild({ ...o, env: { ROBLOX_MCP_PORT: String(port), LOCALAPPDATA: dir } }),
  });
  const client = new Client({ name: "companion-link-test", version: "0" }, { capabilities: {} });
  await client.connect(cloud.relay.open("pc", { session: S, server: "roblox", client: "Claude" }));
  const { tools } = await client.listTools();
  assert.ok(tools.some((tool) => tool.name === "studio"));
  const list = await client.callTool({ name: "studio", arguments: { action: "list" } });
  assert.notEqual(list.isError, true, JSON.stringify(list));
  const refused = await client.callTool({ name: "script", arguments: { action: "sync" } });
  assert.equal(refusal({ result: refused }).code, "FILES_OFF");
  const health = () => fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
  assert.equal((await health()).role, "broker", "the child serves the port it was given");
  await link.stop();
  await assert.rejects(health, "no process is left on it");
});

// ── settings ──

test("settings: a default address, kept changes, and a pairing that can be cleared", (t) => {
  const dir = tempDir(t);
  const file = join(dir, "Roblox-MCP", "companion.json");
  const settings = openSettings(file);
  assert.equal(DEFAULT_SERVER, "https://rbx.gaxia-studio.com");
  assert.deepEqual(settings.get(), { server: DEFAULT_SERVER });
  settings.set({ server: "http://localhost:1" });
  settings.set({ token: "t", device: { id: "d", name: "ห้องทำงาน" } });
  assert.deepEqual(openSettings(file).get(), { server: "http://localhost:1", token: "t", device: { id: "d", name: "ห้องทำงาน" } });
  assert.deepEqual(readdirSync(join(dir, "Roblox-MCP")), ["companion.json"], "no temporary file is left");
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  settings.clearPairing();
  assert.deepEqual(settings.get(), { server: "http://localhost:1" });
  assert.equal(readFileSync(file, "utf8").includes("token"), false);
});

test("settings: a file that can't be parsed counts as empty", (t) => {
  const file = join(tempDir(t), "companion.json");
  for (const text of ["", "{", "[1]", "null", "7"]) {
    writeFileSync(file, text);
    assert.deepEqual(openSettings(file).get(), { server: DEFAULT_SERVER }, JSON.stringify(text));
  }
  openSettings(file).set({ token: "t" });
  assert.deepEqual(openSettings(file).get(), { server: DEFAULT_SERVER, token: "t" });
});
