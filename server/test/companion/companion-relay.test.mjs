// The cloud end of the link to a companion (server/cloud/companion-relay.mjs),
// over real HTTP with a companion written by hand. Ports are 0 (picked by the OS).
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { createCompanionRelay, MAX_CHANNELS, MAX_QUEUED_EVENTS, MAX_WAITING, LINK_KEEP_MS } from "../../cloud/companion-relay.mjs";
import { randomSecret, sha256Hex } from "../../cloud/crypto.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, what) {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await sleep(5);
  }
}

/** A relay on a free port; `device(kind)` adds a paired device and gives its id and token. */
async function startRelay(t, options = {}) {
  const devices = new Map(); // token hash -> device
  const store = { deviceByToken: async (hash) => devices.get(hash) ?? null };
  const lines = [];
  const relay = createCompanionRelay({ store, pollHoldMs: 150, offlineMs: 3000, log: (line) => lines.push(line), ...options });
  const server = http.createServer(async (req, res) => {
    if (!(await relay.handle(req, res, new URL(req.url, "http://x").pathname))) { res.statusCode = 404; res.end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    relay.close();
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const device = (kind = "companion") => {
    const token = randomSecret("rbp");
    const id = `device-${devices.size + 1}`;
    devices.set(sha256Hex(token), { id, user_id: "u1", name: "PC", kind });
    return { id, token, revoke: () => devices.delete(sha256Hex(token)) };
  };
  return { relay, base, device, store, lines };
}

/** The companion's side of the wire. It acks what it received, unless a test says otherwise. */
function companion(base, token, boot = "boot-1") {
  const post = async (path, body, init = {}) => {
    const res = await fetch(base + path, {
      method: "POST", headers: { "x-mcp-token": token, "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body), ...init,
    });
    return { status: res.status, body: await res.json() };
  };
  let batches = 0;
  const me = {
    ack: 0,
    polls: 0,
    post,
    /** A poll whose answer arrives. */
    async poll(over = {}, init) {
      const r = await post("/companion/poll", { boot, poll: ++me.polls, ack: me.ack, version: "9.0.0", ...over }, init);
      for (const e of r.body.events ?? []) me.ack = Math.max(me.ack, e.seq);
      return r;
    },
    /** A poll whose answer gets lost: the relay wrote it, the companion never learns of it. */
    async lostPoll() {
      const before = me.ack;
      const r = await me.poll();
      me.ack = before;
      return r;
    },
    say: (items, batch = `batch-${++batches}`) => post("/companion/messages", { boot, batch, items }),
  };
  return me;
}

/** An open, started channel that records what it hears. */
async function openChannel(relay, deviceId, session = "s1") {
  const ch = relay.open(deviceId, { session, server: "roblox", client: "Claude" });
  const heard = [];
  const seen = { closes: 0, errors: [] };
  ch.onmessage = (m) => heard.push(m);
  ch.onclose = () => { seen.closes++; };
  ch.onerror = (e) => seen.errors.push(e);
  await ch.start();
  return { ch, heard, seen };
}

const call = (id, name = "studio") => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name } });
const answer = (id, text = "ok") => ({ jsonrpc: "2.0", id, result: { text } });
const item = (message, session = "s1") => ({ session, server: "roblox", message });
const codes = (heard) => heard.map((m) => [m.id, m.error?.data?.code ?? "answer"]);
const types = (r) => r.body.events.map((e) => (e.type === "message" ? e.message.id ?? e.message.method : e.type));

/** A channel whose "open" has reached the companion. */
async function connected(t, options) {
  const env = await startRelay(t, options);
  const dev = env.device();
  const pc = companion(env.base, dev.token);
  const c = await openChannel(env.relay, dev.id);
  assert.deepEqual(types(await pc.poll()), ["open"]);
  return { ...env, dev, pc, ...c };
}

// ── the way there and back ──

test("events arrive once and in order, and the answer comes back", async (t) => {
  const { relay, base, device } = await startRelay(t);
  const dev = device();
  const pc = companion(base, dev.token);
  const { ch, heard, seen } = await openChannel(relay, dev.id);
  await ch.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  const first = await pc.poll();
  assert.equal(first.status, 200);
  assert.equal(typeof first.body.relay, "string");
  const [open, note] = first.body.events;
  assert.deepEqual(open, { seq: open.seq, session: "s1", server: "roblox", type: "open", client: "Claude" });
  assert.deepEqual(note, { seq: note.seq, session: "s1", server: "roblox", type: "message", message: { jsonrpc: "2.0", method: "notifications/initialized" } });

  await ch.send(call(1));
  await ch.send(call(2));
  const second = await pc.poll();
  assert.deepEqual(types(second), [1, 2]);
  assert.equal(second.body.relay, first.body.relay);
  const seqs = [open, note, ...second.body.events].map((e) => e.seq);
  assert.deepEqual(seqs, [...new Set(seqs)].sort((a, b) => a - b));

  assert.deepEqual(await pc.say([item(answer(1)), item(answer(2))]), { status: 200, body: { ok: true } });
  assert.deepEqual(heard, [answer(1), answer(2)]);
  assert.deepEqual((await pc.poll()).body.events, [], "held, then empty");

  await ch.close();
  assert.equal(seen.closes, 1);
  assert.deepEqual(types(await pc.poll()), ["close"]);
  await assert.rejects(ch.send(call(3)), /closed/);
});

test("a parked poll gets an event at once", async (t) => {
  const { pc, ch } = await connected(t, { pollHoldMs: 4000 });
  const parked = pc.poll();
  await sleep(50);
  await ch.send(call(1));
  assert.deepEqual(types(await parked), [1]);
});

test("an SDK client talks through a channel and sees the error codes", async (t) => {
  const { relay, base, device } = await startRelay(t);
  const dev = device();
  const pc = companion(base, dev.token);
  await pc.poll();
  const client = new Client({ name: "test", version: "1" });
  const connecting = client.connect(relay.open(dev.id, { session: "s1", server: "roblox", client: "Claude" }));
  const { body } = await pc.poll();
  const init = body.events.find((e) => e.type === "message").message;
  await pc.say([item({ jsonrpc: "2.0", id: init.id, result: { protocolVersion: init.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "child", version: "1" } } })]);
  await connecting;
  await pc.poll();
  const lost = client.callTool({ name: "studio", arguments: {} });
  const failed = assert.rejects(lost, (e) => e.code === -32000 && e.data.code === "NOT_DELIVERED");
  await pc.lostPoll();
  await pc.poll();
  await failed;
  await client.close();
});

test("two channels may use the same request id", async (t) => {
  const { relay, dev, pc, ch, heard } = await connected(t);
  const other = await openChannel(relay, dev.id, "s2");
  await ch.send(call(1));
  await other.ch.send(call(1));
  await pc.poll();
  await pc.say([item(answer(1, "two"), "s2")]);
  assert.deepEqual(heard, []);
  assert.deepEqual(other.heard, [answer(1, "two")]);
  await pc.say([item(answer(1, "one"))]);
  assert.deepEqual(heard, [answer(1, "one")]);
});

test("the child's own requests and notifications get through", async (t) => {
  const { pc, ch, heard } = await connected(t);
  const ask = { jsonrpc: "2.0", id: 0, method: "elicitation/create", params: {} };
  const note = { jsonrpc: "2.0", method: "notifications/tools/list_changed" };
  await pc.say([item(ask), item(note)]);
  assert.deepEqual(heard, [ask, note]);
  await ch.send({ jsonrpc: "2.0", id: 0, result: { action: "accept" } });
  assert.equal((await pc.lostPoll()).body.events.length, 1);
  await pc.poll();
  assert.equal(heard.length, 2, "a lost response is forgotten, not reported");
});

test("text outside ASCII survives a body sent in pieces", async (t) => {
  const { base, dev, pc, ch, heard } = await connected(t);
  await ch.send(call(1));
  await pc.poll();
  const body = Buffer.from(JSON.stringify({ boot: "boot-1", batch: "b", items: [item(answer(1, "ก"))] }));
  const cut = body.indexOf(Buffer.from("ก")) + 1;
  await new Promise((resolve, reject) => {
    const req = http.request(`${base}/companion/messages`, { method: "POST", headers: { "x-mcp-token": dev.token } }, (res) => res.resume().on("end", resolve));
    req.on("error", reject);
    req.write(body.subarray(0, cut));
    setTimeout(() => req.end(body.subarray(cut)), 50);
  });
  assert.deepEqual(heard, [answer(1, "ก")]);
});

// ── what a waiting request gets ──

test("COMPANION_OFFLINE: nobody polls when the request is sent", async (t) => {
  const { relay, device } = await startRelay(t);
  const dev = device();
  assert.equal(relay.online(dev.id), null);
  const { ch, heard, seen } = await openChannel(relay, dev.id);
  await ch.send(call(1));
  assert.equal(heard.length, 1);
  const { error, ...rest } = heard[0];
  assert.deepEqual(rest, { jsonrpc: "2.0", id: 1 });
  assert.equal(error.code, -32000);
  assert.deepEqual(error.data, { code: "COMPANION_OFFLINE" });
  assert.equal(typeof error.message, "string");
  assert.equal(seen.closes, 0);
});

test("online tells the version while the companion polls", async (t) => {
  const { relay, dev } = await connected(t, { offlineMs: 400 });
  assert.deepEqual(relay.online(dev.id), { version: "9.0.0" });
  await until(() => relay.online(dev.id) === null, "offline");
});

test("a poll of a PC that had lost the cloud is answered at once", async (t) => {
  const { pc } = await connected(t, { pollHoldMs: 60_000 });
  const back = await pc.poll({ back: true });
  assert.deepEqual([back.status, back.body.events], [200, []]);
});

test("a parked poll counts as polling, however long it is held", async (t) => {
  const { relay, dev, pc, ch } = await connected(t, { offlineMs: 60, pollHoldMs: 4000 });
  const parked = pc.poll();
  await sleep(200);
  assert.ok(relay.online(dev.id));
  await ch.send(call(1));
  assert.deepEqual(types(await parked), [1]);
});

test("NOT_DELIVERED: the next poll acks less than was written", async (t) => {
  const { pc, ch, heard, seen } = await connected(t);
  await ch.send(call(1));
  assert.deepEqual(types(await pc.lostPoll()), [1]);
  assert.deepEqual(heard, [], "not before the next poll");
  assert.deepEqual((await pc.poll()).body.events, [], "not written again");
  assert.deepEqual(codes(heard), [[1, "NOT_DELIVERED"]]);
  await pc.say([item(answer(1))]);
  assert.equal(heard.length, 1, "an answer after the error is dropped");
  assert.equal(seen.closes, 0);
  await ch.send(call(2));
  assert.deepEqual(types(await pc.poll()), [2]);
});

test("OUTCOME_UNKNOWN: another boot polls after the request was delivered", async (t) => {
  const { relay, base, dev, pc, ch, heard, seen } = await connected(t);
  await ch.send(call(1));
  await pc.poll();
  await ch.send(call(2));
  const fresh = await openChannel(relay, dev.id, "s2"); // its open has not been written yet
  const next = companion(base, dev.token, "boot-2");
  assert.deepEqual(types(await next.poll()), ["open"], "only what the new boot can use");
  assert.deepEqual(codes(heard), [[1, "OUTCOME_UNKNOWN"], [2, "NOT_DELIVERED"]]);
  assert.equal(seen.closes, 1);
  assert.equal(fresh.seen.closes, 0);

  // What is left of the old boot changes nothing.
  const old = await pc.poll();
  assert.deepEqual([old.status, old.body.code], [409, "OLD_POLL"]);
  assert.equal((await pc.say([{ session: "s2", server: "roblox", closed: true }])).status, 200);
  assert.equal(fresh.seen.closes, 0);
});

test("a new boot starts its polls and acks again, below those of the boot before", async (t) => {
  const { base, dev, pc } = await connected(t);
  await pc.poll();
  const next = companion(base, dev.token, "boot-2");
  for (let i = 0; i < 3; i++) assert.equal((await next.poll()).status, 200);
});

test("OUTCOME_UNKNOWN: the PC sleeps; nothing is repeated on wake and the late answer is dropped", async (t) => {
  const { relay, dev, pc, ch, heard, seen } = await connected(t, { offlineMs: 200, pollHoldMs: 500 });
  // The poll is parked before the send, so a slow machine can't make the link look offline.
  const deliver = async (id) => {
    const parked = pc.poll();
    await sleep(50);
    await ch.send(call(id));
    assert.deepEqual(types(await parked), [id]);
  };
  await deliver(1);
  await until(() => heard.length > 0, "the error");
  assert.deepEqual(codes(heard), [[1, "OUTCOME_UNKNOWN"]]);
  assert.equal(relay.online(dev.id), null);
  assert.deepEqual((await pc.poll()).body.events, []);
  await pc.say([item(answer(1))]);
  assert.equal(heard.length, 1);
  assert.equal(seen.closes, 0, "the same boot still has the child");
  await deliver(2);
  await pc.say([item(answer(2))]);
  assert.deepEqual(heard[1], answer(2));
});

test("a request still queued when the companion goes quiet fails and never runs", async (t) => {
  const { pc, ch, heard } = await connected(t, { offlineMs: 200 });
  await ch.send(call(1));
  await until(() => heard.length > 0, "the error");
  assert.deepEqual(codes(heard), [[1, "COMPANION_OFFLINE"]]);
  assert.deepEqual((await pc.poll()).body.events, []);
});

test("a request cancelled before it was written never runs", async (t) => {
  const { pc, ch, heard } = await connected(t);
  const cancel = (requestId) => ({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId } });
  await ch.send(call(1));
  await ch.send(cancel(1));
  await ch.send(call(2));
  assert.deepEqual(types(await pc.poll()), [2]);
  await ch.send(cancel(2));
  assert.deepEqual(types(await pc.poll()), ["notifications/cancelled"], "the child has this one");
  await ch.close();
  assert.deepEqual(heard, [], "the caller gave up on both");
});

test("sweep settles by the given clock", async (t) => {
  let at = 1_000_000;
  const { relay, pc, ch, heard } = await connected(t, { now: () => at });
  await ch.send(call(1));
  await pc.poll();
  relay.sweep();
  assert.deepEqual(heard, []);
  at += 3000;
  relay.sweep();
  assert.deepEqual(codes(heard), [[1, "OUTCOME_UNKNOWN"]]);
});

// ── polls that overlap or get lost ──

test("a newer poll answers the parked one empty and gets the events", async (t) => {
  const { pc, ch } = await connected(t, { pollHoldMs: 4000 });
  const old = pc.poll();
  await sleep(50);
  const newer = pc.poll();
  assert.deepEqual((await old).body.events, []);
  await ch.send(call(1));
  assert.deepEqual(types(await newer), [1]);
});

test("a poll that was given up takes no event with it", async (t) => {
  const { pc, ch, heard } = await connected(t, { pollHoldMs: 4000 });
  const giveUp = new AbortController();
  const gone = assert.rejects(pc.poll({}, { signal: giveUp.signal }));
  await sleep(50);
  giveUp.abort();
  await gone;
  await sleep(50);
  await ch.send(call(1));
  assert.deepEqual(types(await pc.poll()), [1]);
  await pc.say([item(answer(1))]);
  assert.deepEqual(heard, [answer(1)]);
});

test("a poll that arrives after a newer one is refused and reports nothing as lost", async (t) => {
  const { pc, ch, heard } = await connected(t);
  const { ack } = pc;
  const held = ++pc.polls; // poll A: given up, still on its way
  await ch.send(call(1));
  assert.deepEqual(types(await pc.poll()), [1]); // poll B, with the same ack
  for (const poll of [held, pc.polls]) {
    const late = await pc.poll({ poll, ack });
    assert.deepEqual([late.status, late.body.code], [409, "OLD_POLL"]);
  }
  await pc.poll();
  assert.deepEqual(heard, []);
  await pc.say([item(answer(1))]);
  assert.deepEqual(heard, [answer(1)]);
});

test("a refused poll leaves the parked one alone and doesn't count as polling", async (t) => {
  const { relay, dev, pc, ch } = await connected(t, { pollHoldMs: 1000, offlineMs: 400 });
  const parked = pc.poll();
  await sleep(50);
  assert.equal((await pc.poll({ poll: 1 })).status, 409);
  await ch.send(call(1));
  assert.deepEqual(types(await parked), [1]);
  const deadline = Date.now() + 5000;
  while (relay.online(dev.id)) {
    assert.ok(Date.now() < deadline, "late polls kept it online");
    assert.equal((await pc.poll({ poll: 1 })).status, 409);
    await sleep(20);
  }
});

test("after a cloud restart a lost first answer is noticed, whatever other devices do", async (t) => {
  const before = await connected(t);
  for (let id = 1; id <= 5; id++) await before.ch.send(call(id));
  await before.pc.poll();
  const stale = before.pc.ack;

  const { relay, base, device } = await startRelay(t);
  const dev = device();
  const pc = companion(base, dev.token);
  const { ch, heard, seen } = await openChannel(relay, dev.id);
  await ch.send({ jsonrpc: "2.0", method: "notifications/initialized" });
  await pc.poll({ ack: stale });
  pc.ack = stale; // that answer was lost: the companion knows nothing of this relay yet
  const otherDev = device();
  const other = companion(base, otherDev.token);
  const busy = await openChannel(relay, otherDev.id);
  for (let id = 1; id <= 10; id++) await busy.ch.send({ jsonrpc: "2.0", method: "notifications/progress" });
  await other.poll();
  await ch.send(call(1));
  assert.deepEqual(types(await pc.poll()), ["close"]);
  assert.deepEqual(codes(heard), [[1, "NOT_DELIVERED"]]);
  assert.equal(seen.closes, 1);
  pc.ack = 0; // now it knows the new relay
  assert.equal((await pc.poll()).status, 200);
});

test("an ack the link was never sent counts as no news, never as an error", async (t) => {
  const { relay, base, device, pc, ch, heard } = await connected(t);
  const otherDev = device();
  const other = companion(base, otherDev.token);
  await openChannel(relay, otherDev.id);
  for (const [id, foreign] of [[1, () => 0], [2, () => other.ack], [3, () => Number.MAX_SAFE_INTEGER]]) {
    await ch.send(call(id));
    await pc.lostPoll();
    await other.poll();
    assert.equal((await pc.poll({ ack: foreign() })).status, 200);
    assert.deepEqual(codes(heard).at(-1), [id, "NOT_DELIVERED"]);
  }
});

test("a lost open closes the channel, and its requests never ran", async (t) => {
  const { relay, base, device } = await startRelay(t);
  const dev = device();
  const pc = companion(base, dev.token);
  await pc.poll();
  const { ch, heard, seen } = await openChannel(relay, dev.id);
  await ch.send(call(1));
  assert.deepEqual(types(await pc.lostPoll()), ["open", 1]);
  await ch.send(call(2));
  assert.deepEqual(types(await pc.poll()), ["close"]);
  assert.deepEqual(codes(heard), [[1, "NOT_DELIVERED"], [2, "NOT_DELIVERED"]]);
  assert.equal(seen.closes, 1);
  await openChannel(relay, dev.id);
  assert.deepEqual(types(await pc.poll()), ["open"]);
});

test("a lost close is told again, before a later open of the same name", async (t) => {
  const { relay, dev, pc, ch } = await connected(t);
  await ch.close();
  assert.deepEqual(types(await pc.lostPoll()), ["close"]);
  await openChannel(relay, dev.id);
  assert.deepEqual(types(await pc.poll()), ["close", "open"]);
});

test("a channel closed before its open was written leaves no trace", async (t) => {
  const { relay, base, device } = await startRelay(t);
  const dev = device();
  const pc = companion(base, dev.token);
  await pc.poll();
  const { ch, heard, seen } = await openChannel(relay, dev.id);
  await ch.send(call(1));
  await ch.close();
  assert.deepEqual(codes(heard), [[1, "NOT_DELIVERED"]]);
  assert.equal(seen.closes, 1);
  assert.deepEqual((await pc.poll()).body.events, []);
});

// ── answers ──

test("a repeated batch reaches onmessage once", async (t) => {
  const { pc, heard } = await connected(t);
  const note = { jsonrpc: "2.0", method: "notifications/progress" };
  for (let i = 0; i < 3; i++) assert.deepEqual(await pc.say([item(note)], "same"), { status: 200, body: { ok: true } });
  assert.deepEqual(heard, [note]);
  await pc.say([item(note)], "other");
  assert.equal(heard.length, 2);
});

test("a message for another device's session is ignored", async (t) => {
  const { base, device, pc, ch, heard, seen } = await connected(t);
  await ch.send(call(1));
  await pc.poll();
  const stranger = companion(base, device().token);
  await stranger.poll();
  assert.deepEqual(await stranger.say([item(answer(1)), { session: "s1", server: "roblox", closed: true }]), { status: 200, body: { ok: true } });
  assert.deepEqual(heard, []);
  assert.equal(seen.closes, 0);
});

test("the companion closes a channel: waiting requests learn it, onclose fires once", async (t) => {
  const { pc, ch, heard, seen } = await connected(t);
  await ch.send(call(1));
  await ch.send(call(2));
  await pc.poll();
  const gone = { session: "s1", server: "roblox", closed: true };
  await pc.say([item(answer(1)), gone, gone, item(answer(2))]);
  assert.deepEqual(codes(heard), [[1, "answer"], [2, "OUTCOME_UNKNOWN"]]);
  assert.equal(seen.closes, 1);
  await ch.close();
  assert.equal(seen.closes, 1);
});

test("a channel closed, or a callback that throws, inside onmessage", async (t) => {
  const { relay, dev, pc, ch, heard, seen } = await connected(t);
  const other = await openChannel(relay, dev.id, "s2");
  await ch.send(call(1));
  await ch.send(call(2));
  await pc.poll();
  ch.onmessage = (m) => { heard.push(m); ch.close(); };
  other.ch.onmessage = () => { throw new Error("boom"); };
  const note = { jsonrpc: "2.0", method: "notifications/progress" };
  assert.equal((await pc.say([item(note, "s2"), item(answer(1)), item(answer(2))])).status, 200);
  assert.deepEqual(codes(heard), [[1, "answer"], [2, "OUTCOME_UNKNOWN"]]);
  assert.equal(seen.closes, 1);
  assert.match(other.seen.errors[0].message, /boom/);
});

// ── who may talk, and what ──

test("a Studio token gets 403 on both routes, a bad one 401, other paths are not ours", async (t) => {
  const { base, device } = await startRelay(t);
  const studio = companion(base, device("studio").token);
  const unknown = companion(base, randomSecret("rbp"));
  const junk = companion(base, "nope");
  for (const path of ["/companion/poll", "/companion/messages"]) {
    assert.equal((await studio.post(path, {})).status, 403);
    assert.equal((await unknown.post(path, {})).status, 401);
    assert.equal((await junk.post(path, {})).status, 401);
    assert.equal((await fetch(base + path)).status, 404);
  }
});

test("malformed bodies get 400, oversized ones 413, and nothing is half done", async (t) => {
  const { pc, heard } = await connected(t, { maxBodyBytes: 2000 });
  const note = item({ jsonrpc: "2.0", method: "notifications/progress" });
  const poll = { boot: "boot-1", poll: 50, ack: 0, version: "9" };
  const say = { boot: "boot-1", batch: "b", items: [] };
  for (const body of ["", "{", "null", "[]", "7", { ...poll, boot: undefined }, { ...poll, boot: {} }, { ...poll, poll: undefined }, { ...poll, poll: 0 }, { ...poll, poll: 1.5 }, { ...poll, poll: "2" }, { ...poll, ack: -1 }, { ...poll, ack: "1" }, { ...poll, version: 9 }]) {
    assert.equal((await pc.post("/companion/poll", body)).status, 400, JSON.stringify(body));
  }
  for (const body of ["", "null", { ...say, boot: 1 }, { ...say, batch: null }, { ...say, items: {} }, { ...say, items: [note, null] },
    { ...say, items: [note, { session: "s1" }] }, { ...say, items: [note, { session: "s1", server: "roblox", message: [] }] }]) {
    assert.equal((await pc.post("/companion/messages", body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(heard, []);
  assert.equal((await pc.post("/companion/poll", { ...poll, pad: "x".repeat(3000) })).status, 413);
  assert.equal((await pc.post("/companion/messages", { ...say, pad: "x".repeat(3000) })).status, 413);
  assert.equal((await pc.post("/companion/messages", { ...say, pad: "ก".repeat(900) })).status, 413, "bytes, not characters");
  await pc.say([note]);
  assert.equal(heard.length, 1);
});

test("a store that fails answers 503, not 401", async (t) => {
  const { base, device, store, lines } = await startRelay(t);
  const pc = companion(base, device().token);
  store.deviceByToken = async () => { throw new Error("db down"); };
  assert.equal((await pc.poll()).status, 503);
  assert.match(lines.join("\n"), /db down/);
});

// ── the end of a device or of the relay ──

test("forgetDevice ends a parked poll with 401 and closes the channels", async (t) => {
  const { relay, dev, pc, ch, heard, seen } = await connected(t, { pollHoldMs: 4000 });
  await ch.send(call(1));
  await pc.poll();
  const parked = pc.poll();
  await sleep(50);
  dev.revoke();
  relay.forgetDevice(dev.id);
  assert.equal((await parked).status, 401);
  assert.deepEqual(codes(heard), [[1, "OUTCOME_UNKNOWN"]]);
  assert.equal(seen.closes, 1);
  assert.equal(relay.online(dev.id), null);
  assert.equal((await pc.poll()).status, 401);
});

test("a token looked up while its device is forgotten is not kept", async (t) => {
  const { relay, base, device, store } = await startRelay(t);
  const dev = device();
  const pc = companion(base, dev.token);
  const lookup = store.deviceByToken;
  let release;
  let asked = false;
  store.deviceByToken = async (hash) => {
    const found = await lookup(hash);
    if (!asked) { asked = true; await new Promise((r) => { release = r; }); }
    return found;
  };
  const poll = pc.poll();
  await until(() => release, "the lookup");
  dev.revoke();
  relay.forgetDevice(dev.id);
  release();
  assert.equal((await poll).status, 401);
});

test("close ends parked polls and channels, and takes no new ones", async (t) => {
  const { relay, dev, pc, seen } = await connected(t, { pollHoldMs: 4000 });
  const parked = pc.poll();
  await sleep(50);
  relay.close();
  assert.equal((await parked).status, 503);
  assert.equal(seen.closes, 1);
  assert.equal((await pc.poll()).status, 503);
  assert.throws(() => relay.open(dev.id, { session: "s9", server: "roblox", client: "Claude" }));
});

// ── limits ──

test("a full queue fails the send", async (t) => {
  const { pc, ch, heard } = await connected(t);
  const note = { jsonrpc: "2.0", method: "notifications/progress" };
  for (let i = 0; i < MAX_QUEUED_EVENTS; i++) await ch.send(note);
  await ch.send(call(1));
  assert.deepEqual(codes(heard), [[1, "COMPANION_OFFLINE"]]);
  assert.doesNotMatch(heard[0].error.message, /not connected/, "it is polling");
  await assert.rejects(ch.send(note), (e) => e.code === "COMPANION_OFFLINE" && !/not connected/.test(e.message));
  assert.equal((await pc.poll()).body.events.length, MAX_QUEUED_EVENTS);
  await ch.send(call(2));
  assert.deepEqual(types(await pc.poll()), [2]);
});

test("a queued request can be cancelled while the queue is full", async (t) => {
  const { pc, ch, heard } = await connected(t);
  await ch.send(call(1));
  for (let i = 1; i < MAX_QUEUED_EVENTS; i++) await ch.send({ jsonrpc: "2.0", method: "notifications/progress" });
  await ch.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } });
  assert.ok(!types(await pc.poll()).includes(1));
  assert.deepEqual(heard, []);
});

test("requests waiting for an answer are limited per channel", async (t) => {
  const { relay, dev, pc, ch, heard } = await connected(t);
  const other = await openChannel(relay, dev.id, "s2");
  for (let id = 1; id <= MAX_WAITING; id++) await ch.send(call(id));
  await pc.poll();
  await ch.send(call("more"));
  assert.deepEqual(codes(heard), [["more", "COMPANION_OFFLINE"]]);
  assert.doesNotMatch(heard[0].error.message, /not connected/);
  await other.ch.send(call(1));
  assert.deepEqual(other.heard, []);
  await pc.say([item(answer(1))]);
  await ch.send(call("again"));
  assert.deepEqual(codes(heard).slice(1), [[1, "answer"]]);
});

test("sweep drops a link without channels in the end, even with a last write never acked", async (t) => {
  let at = 1_000_000;
  const { relay, dev, pc, ch } = await connected(t, { now: () => at });
  const keeps = () => relay.links.has(dev.id);
  at += LINK_KEEP_MS + 1;
  relay.sweep();
  assert.ok(keeps(), "it has a channel");
  await pc.poll();
  await ch.close();
  assert.deepEqual(types(await pc.lostPoll()), ["close"]);
  at += LINK_KEEP_MS;
  relay.sweep();
  assert.ok(keeps(), "the companion may still come back");
  at += 1;
  relay.sweep();
  assert.ok(!keeps());
  assert.deepEqual((await pc.poll()).body.events, [], "and it may come back later still");
});

test("queued bytes are limited too", async (t) => {
  const { pc, ch, heard } = await connected(t);
  const big = (id) => ({ ...call(id), pad: "x".repeat(1024 * 1024) });
  for (let id = 1; id <= 8; id++) await ch.send(big(id));
  assert.deepEqual(codes(heard), [[8, "COMPANION_OFFLINE"]]);
  assert.equal((await pc.poll()).body.events.length, 7);
});

test("one device has a limited number of channels, each name once", async (t) => {
  const { relay, device } = await startRelay(t);
  const dev = device();
  const channels = [];
  for (let i = 0; i < MAX_CHANNELS; i++) channels.push((await openChannel(relay, dev.id, `s${i}`)).ch);
  const more = (session) => () => relay.open(dev.id, { session, server: "roblox", client: "Claude" });
  assert.throws(more("more"), (e) => e.code === "TOO_MANY_SESSIONS");
  await channels[1].close();
  assert.throws(more("s0"), /already open/);
  more("s1")();
});
