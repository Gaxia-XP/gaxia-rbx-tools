/**
 * server/test/broker/shared-studio.test.mjs
 * Shared Studio (2026-11-09 spec §4, §5) on the broker's HTTP surface: the
 * command envelope, the gate on submit, two-phase timeouts, client abort,
 * round-robin, journal + broker_notice, and the /session/* endpoints.
 * Ephemeral ports only; the registry and broker share a clock the tests hold
 * still, so studios stay live while real timers run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRegistry } from "../../lib/broker/registry.mjs";
import { createBrokerCore } from "../../lib/broker/broker-core.mjs";

const A = "aaaaaaaa-1111-4000-8000-000000000001";
const B = "bbbbbbbb-2222-4000-8000-000000000002";
const STUDIO = "5a5a0001";

function startCore(opts = {}) {
  let t = 1_000_000;
  const clock = { read: () => t, adv: (d) => (t += d) };
  const registry = createRegistry({ now: clock.read, thresholds: {} });
  const core = createBrokerCore({ registry, now: clock.read, brandPrefix: "[shared]", queueGraceMs: opts.queueGraceMs ?? 120_000, lateResultMs: opts.lateResultMs ?? 35_000, testLogWaitMs: opts.testLogWaitMs });
  return new Promise((resolve) => {
    core.httpServer.listen(0, "127.0.0.1", () => {
      resolve({ port: core.httpServer.address().port, core, registry, clock, close: () => core.httpServer.close() });
    });
  });
}

function req(port, { method = "GET", path, headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, method, path, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, json: data ? JSON.parse(data) : null }));
    });
    r.on("error", reject);
    if (body !== undefined) r.write(typeof body === "string" ? body : JSON.stringify(body));
    r.end();
  });
}

async function waitFor(cond, timeoutMs = 5_000) {
  const end = Date.now() + timeoutMs;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
}

// A broker with studio "Game": A ("HUD UI") registers first and auto-pairs, B ("Map") joins.
async function sharedBroker(opts) {
  const ctx = await startCore(opts);
  ctx.registry.upsertStudio({ studioId: STUDIO, label: "Game", connId: 1 }, ctx.clock.read());
  const tokens = {};
  const register = async (sid, label, pid) => {
    const r = await req(ctx.port, { method: "POST", path: "/fe/register", body: { session_id: sid, kind: "roblox", label, pid, cwd: "C:\\p" } });
    tokens[sid] = r.json.session_token;
    return r;
  };
  ctx.register = register;
  ctx.post = (sid, path, body) => req(ctx.port, { method: "POST", path, headers: { "x-session-token": tokens[sid] }, body: { session_id: sid, ...body } });
  ctx.get = (sid, path) => req(ctx.port, { path, headers: { "x-session-token": tokens[sid], "x-session-id": sid } });
  ctx.submit = (sid, type, payload, extra = {}) => ctx.post(sid, "/session/submit", { type, payload, timeout_ms: 5_000, ...extra });
  ctx.poll = (headers = {}) => req(ctx.port, { path: "/studio/poll", headers: { "x-studio-id": STUDIO, ...headers } });
  ctx.result = (id, body) => req(ctx.port, { method: "POST", path: `/studio/result/${id}`, headers: { "x-studio-id": STUDIO }, body });
  ctx.pending = () => ctx.core._internals.cmdQueue(STUDIO).pending;
  // Submit, let the plugin take it and answer `answer`; resolves to the submit's result.
  ctx.roundTrip = async (sid, type, payload, answer = { ok: true }, pollHeaders) => {
    const p = ctx.submit(sid, type, payload);
    await waitFor(() => ctx.pending().length > 0);
    const cmd = (await ctx.poll(pollHeaders)).json;
    await ctx.result(cmd.id, answer);
    return { cmd, res: (await p).json };
  };
  await register(A, "HUD UI", 101);
  await register(B, "Map", 102);
  return ctx;
}
const setPart = (path) => ({ items: [{ path, properties: { Anchored: true } }] });

test("register echoes the unique label and tag; a tag collision gets 409 + a fresh id", async () => {
  const ctx = await sharedBroker();
  try {
    const dup = await ctx.register("aaaaaa99-0000-4000-8000-000000000009", "Third", 103);
    assert.equal(dup.status, 409);
    assert.notEqual(dup.json.suggested.replace(/-/g, "").slice(0, 6), "aaaaaa");
    const same = await ctx.register("cccccccc-0000-4000-8000-000000000003", "HUD UI", 104);
    assert.equal(same.status, 200);
    assert.equal(same.json.label, "HUD UI 2");
    assert.equal(same.json.tag, "cccccc");
  } finally { ctx.close(); }
});

test("join, rename, heartbeat notices, status (does not drain), list, studio sessions", async () => {
  const ctx = await sharedBroker();
  try {
    assert.equal(ctx.registry.getStudio(STUDIO).pairedSessionId, A); // auto-paired at register
    const j = await ctx.post(B, "/session/join", { target: "Game" });
    assert.equal(j.json.role, "member");
    assert.deepEqual(j.json.owner, { label: "HUD UI", tag: "aaaaaa" });

    const rn = await ctx.post(B, "/session/rename", { label: "Map builder" });
    assert.deepEqual(rn.json, { ok: true, label: "Map builder", tag: "bbbbbb" });

    // status of A: computed, notices left for the heartbeat
    const st = await ctx.get(A, `/session/${A}/status`);
    assert.equal(st.json.origin, "paired");
    assert.deepEqual(st.json.you, { label: "HUD UI", tag: "aaaaaa", role: "owner" });
    assert.equal(st.json.members[0].label, "Map builder");
    assert.equal(st.json.shared, true);
    const sb = await ctx.get(B, `/session/${B}/status`);
    assert.equal(sb.json.origin, "joined");
    assert.equal(sb.json.you.role, "member");
    assert.equal(sb.json.studio_id, STUDIO);

    const hb = await ctx.post(A, "/fe/heartbeat", {});
    assert.deepEqual(hb.json.notices.map((n) => n.code), ["MEMBER_JOINED"]);
    assert.deepEqual((await ctx.post(A, "/fe/heartbeat", {})).json.notices, []);

    const list = await ctx.get(A, "/session/list");
    const s = list.json.studios[0];
    assert.deepEqual(s.owner, { label: "HUD UI", tag: "aaaaaa" });
    assert.equal(s.members.length, 1);
    assert.equal(s.shared, true);
    assert.equal(list.json.sessions.find((x) => x.sessionId === B).joinedStudioId, STUDIO);

    const ss = await req(ctx.port, { path: "/studio/sessions", headers: { "x-studio-id": STUDIO } });
    assert.equal(ss.json.sessions.find((x) => x.session_id === A).role, "owner");
    assert.equal(ss.json.sessions.find((x) => x.session_id === B).role, "member");
    assert.equal(ss.json.sessions.find((x) => x.session_id === B).tag, "bbbbbb");
    assert.deepEqual(ss.json.members, [{ session_id: B, label: "Map builder", tag: "bbbbbb" }]);
  } finally { ctx.close(); }
});

test("envelope carries session {id,label,tag,shared}; inFlight entry records effect and paths", async () => {
  const ctx = await sharedBroker();
  try {
    const p = ctx.submit(A, "instance_set", setPart("Workspace.Hud"));
    await waitFor(() => ctx.pending().length > 0);
    assert.equal(ctx.core._internals.countInFlight(STUDIO), 0, "queued is not in flight (keepalive)");
    const solo = (await ctx.poll()).json;
    assert.deepEqual(solo.session, { id: A, label: "HUD UI", tag: "aaaaaa", shared: false });
    const e = ctx.core.inFlight.get(solo.id);
    assert.equal(e.effect, "write");
    assert.deepEqual(e.paths, ["Workspace.Hud"]);
    assert.equal(typeof e.deliveredAt, "number");
    assert.equal(ctx.core._internals.countInFlight(STUDIO), 1);
    await ctx.result(solo.id, { ok: true });
    await p;

    await ctx.post(B, "/session/join", { target: "Game" });
    const { cmd } = await ctx.roundTrip(B, "get_tree", { path: "Workspace" });
    assert.deepEqual(cmd.session, { id: B, label: "Map", tag: "bbbbbb", shared: true });
  } finally { ctx.close(); }
});

test("submit runs the gate: LEASED never enqueues; gate notes come back as broker_notice", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    const lease = await ctx.post(A, "/session/lease", { paths: ["Workspace.Hud"], note: "hud" });
    assert.equal(lease.json.ok, true);
    assert.equal(lease.json.leases[0].path, "Workspace.Hud");

    const blocked = await ctx.submit(B, "instance_set", setPart("Workspace.Hud.Bar"));
    assert.equal(blocked.json.code, "LEASED");
    assert.deepEqual(blocked.json.held_by, { label: "HUD UI", tag: "aaaaaa" });
    assert.equal(ctx.pending().length, 0);

    const { res } = await ctx.roundTrip(B, "instance_set", setPart("Workspace.Map.Tree"));
    assert.equal(res.ok, true);
    assert.match(res.broker_notice[0], /^UNLEASED_WRITE/);

    // a result that already has broker_notice keeps its own
    const { res: own } = await ctx.roundTrip(B, "instance_set", setPart("Lighting.X"), { ok: true, broker_notice: "plugin's" });
    assert.equal(own.broker_notice, "plugin's");

    const rel = await ctx.post(A, "/session/release", {});
    assert.deepEqual(rel.json.released, ["Workspace.Hud"]);
    const notMember = await ctx.post(B, "/session/lease", { target: "nope", paths: ["X"] });
    assert.equal(notMember.json.code, "UNKNOWN_TARGET");
  } finally { ctx.close(); }
});

test("journal + D8: another session's finished writes come back once as broker_notice; who shows recent and unseen", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    await ctx.roundTrip(A, "get_tree", {}); // A's cursor starts here
    await ctx.roundTrip(B, "instance_set", setPart("Workspace.Map.Tree"));
    await ctx.roundTrip(B, "instance_delete", { paths: ["Workspace.Map.Old"] }, { error: "not found" });
    await ctx.roundTrip(B, "get_tree", {}); // reads are not journaled

    const who = await ctx.get(A, "/session/who");
    assert.equal(who.json.unseen, 2);
    assert.equal(who.json.recent.length, 2);
    assert.deepEqual(who.json.recent[0].session, { label: "Map", tag: "bbbbbb" });
    assert.equal(who.json.recent[1].ok, false);
    assert.deepEqual(who.json.you, { label: "HUD UI", tag: "aaaaaa", role: "owner" });
    assert.equal(who.json.shared, true);
    assert.deepEqual(who.json.queue.by_session, []);
    assert.deepEqual(who.json.in_flight, []);
    assert.equal((await ctx.get(A, "/session/who")).json.unseen, 0, "who advanced the cursor");

    await ctx.roundTrip(B, "instance_set", setPart("Workspace.Map.Rock"));
    const { res } = await ctx.roundTrip(A, "get_tree", {});
    assert.deepEqual(res.broker_notice, ["Map #bbbbbb instance_set Workspace.Map.Rock"]);
    const again = await ctx.roundTrip(A, "get_tree", {});
    assert.equal(again.res.broker_notice, undefined, "the cursor advanced");
    // your own writes never come back to you
    const mine = await ctx.roundTrip(B, "get_tree", {});
    assert.equal(mine.res.broker_notice, undefined);

    for (let i = 0; i < 7; i++) await ctx.roundTrip(B, "instance_set", setPart(`Workspace.P${i}`));
    const { res: many } = await ctx.roundTrip(A, "get_tree", {});
    assert.equal(many.broker_notice.length, 6);
    assert.equal(many.broker_notice[5], "and 2 more (studio who)");
  } finally { ctx.close(); }
});

test("round-robin: one session's burst does not starve another", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    const ps = [];
    for (let i = 0; i < 3; i++) { ps.push(ctx.submit(A, "get_tree", { n: `a${i}` })); await waitFor(() => ctx.pending().length === i + 1); }
    ps.push(ctx.submit(B, "get_tree", { n: "b0" }));
    await waitFor(() => ctx.pending().length === 4);
    const order = [];
    for (let i = 0; i < 4; i++) {
      const cmd = (await ctx.poll()).json;
      order.push(cmd.payload.n);
      await ctx.result(cmd.id, { ok: true });
    }
    await Promise.all(ps);
    assert.deepEqual(order, ["a0", "b0", "a1", "a2"]);
  } finally { ctx.close(); }
});

test("timeouts: QUEUE_TIMEOUT (never delivered) and delivered TIMEOUT (delivered:true, kept until its late result)", async () => {
  const ctx = await sharedBroker({ queueGraceMs: 50 });
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    const q =await ctx.submit(A, "instance_set", setPart("Workspace.A"), { timeout_ms: 50 });
    assert.equal(q.json.code, "QUEUE_TIMEOUT");
    assert.equal(q.json.delivered, false);
    assert.equal(q.json.busy_with, null);
    assert.equal(ctx.pending().length, 0);
    assert.equal(ctx.core.inFlight.size, 0);

    const p = ctx.submit(A, "instance_set", setPart("Workspace.B"), { timeout_ms: 1_000 });
    await waitFor(() => ctx.pending().length > 0);
    const late = (await ctx.poll()).json; // delivered, not answered in time
    // queued behind it, a second command times out in the queue and names the busy one
    const q2 = await ctx.submit(B, "get_tree", {}, { timeout_ms: 20 });
    assert.equal(q2.json.code, "QUEUE_TIMEOUT");
    assert.equal(q2.json.busy_with.type, "instance_set");
    assert.deepEqual(q2.json.busy_with.session, { label: "HUD UI", tag: "aaaaaa" });
    const d = (await p).json;
    assert.equal(d.code, "TIMEOUT");
    assert.equal(d.delivered, true);
    assert.match(d.error, /reached Studio and may still finish/);
    // B3: the plugin may still finish it: kept, shown in who, counted for liveness, not journaled yet
    assert.equal(ctx.core.inFlight.get(late.id).timedOut, true);
    assert.equal(ctx.core._internals.countInFlight(STUDIO), 1);
    const who = await ctx.get(B, "/session/who");
    assert.equal(who.json.in_flight[0].type, "instance_set");
    assert.equal(who.json.in_flight[0].timed_out, true);
    assert.equal(ctx.core._internals.journals.get(STUDIO), undefined);
    // the late result journals the real outcome
    await ctx.result(late.id, { ok: true });
    assert.equal(ctx.core.inFlight.size, 0);
    const entries = ctx.core._internals.journals.get(STUDIO).entries;
    assert.equal(entries.at(-1).ok, true);
    assert.deepEqual(entries.at(-1).paths, ["Workspace.B"]);
  } finally { ctx.close(); }
});

test("B3: a timed-out command with no late result is journaled as outcome unknown", async () => {
  const ctx = await sharedBroker({ lateResultMs: 50 });
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    await ctx.roundTrip(A, "get_tree", {}); // A's cursor
    const p = ctx.submit(B, "instance_set", setPart("Workspace.Map.Wall"), { timeout_ms: 50 });
    await waitFor(() => ctx.pending().length > 0);
    const cmd = (await ctx.poll()).json;
    assert.equal((await p).json.code, "TIMEOUT");
    await waitFor(() => ctx.core.inFlight.size === 0);
    assert.equal(ctx.core.inFlight.size, 0);
    const entries = ctx.core._internals.journals.get(STUDIO).entries;
    assert.equal(entries.at(-1).ok, null);
    const who = await ctx.get(A, "/session/who");
    assert.equal(who.json.recent.at(-1).ok, null);
    await ctx.roundTrip(B, "instance_set", setPart("Workspace.Map.Door"));
    const { res } = await ctx.roundTrip(A, "get_tree", {});
    assert.deepEqual(res.broker_notice, ["Map #bbbbbb instance_set Workspace.Map.Door"]);
    // an unknown outcome reads as such in a D8 line
    const p2 = ctx.submit(B, "instance_set", setPart("Workspace.Map.Roof"), { timeout_ms: 50 });
    await waitFor(() => ctx.pending().length > 0);
    await ctx.poll();
    await p2;
    await waitFor(() => ctx.core.inFlight.size === 0);
    const { res: r2 } = await ctx.roundTrip(A, "get_tree", {});
    assert.deepEqual(r2.broker_notice, ["Map #bbbbbb instance_set Workspace.Map.Roof (outcome unknown)"]);
    // a result after the expiry is only logged
    await ctx.result(cmd.id, { ok: true });
  } finally { ctx.close(); }
});

test("client abort while queued withdraws the command (never delivered); after delivery it is left to finish", async () => {
  const ctx = await sharedBroker();
  try {
    // A submit we can hang up on.
    const tok = ctx.registry.getSession(A).sessionToken;
    const rawSubmit = (path) => {
      const r = http.request({
        host: "127.0.0.1", port: ctx.port, method: "POST", path: "/session/submit",
        headers: { Host: `127.0.0.1:${ctx.port}`, "x-session-token": tok, "content-type": "application/json" },
      });
      r.on("error", () => {});
      r.end(JSON.stringify({ session_id: A, type: "instance_set", payload: setPart(path), timeout_ms: 5_000 }));
      return r;
    };
    const sock = rawSubmit("Workspace.Gone");
    await waitFor(() => ctx.pending().length > 0);
    sock.destroy();
    await waitFor(() => ctx.core.inFlight.size === 0);
    assert.equal(ctx.core.inFlight.size, 0);
    assert.equal(ctx.pending().length, 0);

    const sock2 = rawSubmit("Workspace.Stays");
    await waitFor(() => ctx.pending().length > 0);
    const cmd = (await ctx.poll()).json;
    sock2.destroy();
    await waitFor(() => ctx.core.inFlight.get(cmd.id)?.orphaned === true);
    assert.equal(ctx.core.inFlight.get(cmd.id).orphaned, true);
    await ctx.result(cmd.id, { ok: true });
    assert.equal(ctx.core.inFlight.size, 0);
  } finally { ctx.close(); }
});

test("play over HTTP: 'Already in play mode' rolls back; x-studio-play reconciles; control stop by a non-holder is refused", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    const st = ctx.registry.getStudio(STUDIO);
    await ctx.roundTrip(A, "start_stop_play", { mode: "start_play" }, { result: "Already in play mode (or failed to start)" });
    assert.equal(st.play, null);

    await ctx.roundTrip(A, "start_stop_play", { mode: "start_play" }, { result: "Play mode started" });
    assert.equal(st.play.sessionId, A);
    const refused = await ctx.submit(B, "start_stop_play", { mode: "start_play" });
    assert.equal(refused.json.code, "PLAYTEST_OWNED");
    const ctlNo = await ctx.submit(B, "__stop_play", {}, { control: true });
    assert.equal(ctlNo.json.code, "PLAYTEST_OWNED");
    assert.equal(ctx.core._internals.ctrlQueue(STUDIO).pending.length, 0);
    const ctlYes = await ctx.submit(A, "__stop_play", {}, { control: true });
    assert.equal(ctlYes.json.ok, true);
    assert.equal(st.play, null);
    assert.equal(ctx.core._internals.ctrlQueue(STUDIO).pending[0].session.id, A);

    // right after A's stop a 1 is Studio still ending A's test (C5): ignored
    await ctx.roundTrip(B, "get_tree", {}, { ok: true }, { "x-studio-play": "1" });
    assert.equal(st.play, null);
    // later the plugin says a test runs (the user pressed Play): owner unknown
    ctx.clock.adv(5_001);
    ctx.registry.touchStudio(STUDIO, ctx.clock.read());
    await ctx.roundTrip(B, "get_tree", {}, { ok: true }, { "x-studio-play": "1" });
    assert.equal(st.play.sessionId, null);
    ctx.clock.adv(3_001);
    ctx.registry.touchStudio(STUDIO, ctx.clock.read());
    await ctx.roundTrip(B, "get_tree", {}, { ok: true }, { "x-studio-play": "0" });
    assert.equal(st.play, null);

    const fan = await ctx.submit(A, "start_stop_play", { mode: "start_play" }, { target: "all" });
    assert.equal(fan.json.code, "FANOUT_NOT_ALLOWED");
  } finally { ctx.close(); }
});

test("STUDIO_STALE answers at once; sweep forgets the per-studio maps of a dropped studio", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.roundTrip(A, "instance_set", setPart("Workspace.A"));
    assert.ok(ctx.core._internals.journals.has(STUDIO));
    ctx.clock.adv(30_000);
    const stale = await ctx.submit(A, "instance_set", setPart("Workspace.B"));
    assert.equal(stale.json.code, "STUDIO_STALE");
    assert.equal(ctx.pending().length, 0);

    ctx.clock.adv(120_000);
    ctx.core.sweep(ctx.clock.read());
    assert.equal(ctx.registry.getStudio(STUDIO), null);
    assert.equal(ctx.core._internals.journals.has(STUDIO), false);
    assert.equal(ctx.core._internals.cmdQueues.has(STUDIO), false);
  } finally { ctx.close(); }
});

test("B2: status of a session with no role shows the one live Studio (owner, members, join hint), or the candidates", async () => {
  const ctx = await sharedBroker();
  try {
    const sb = await ctx.get(B, `/session/${B}/status`);
    assert.equal(sb.json.origin, "unpaired");
    assert.equal(sb.json.studio_id, STUDIO);
    assert.equal(sb.json.studio_label, "Game");
    assert.equal(sb.json.pluginConnected, true);
    assert.deepEqual(sb.json.owner, { label: "HUD UI", tag: "aaaaaa" });
    assert.deepEqual(sb.json.members, []);
    assert.equal(sb.json.shared, false);
    assert.deepEqual(sb.json.you, { label: "Map", tag: "bbbbbb", role: null });
    assert.equal(sb.json.hint, 'studio join studio:"Game"');

    ctx.registry.upsertStudio({ studioId: "5a5a0002", label: "Other", connId: 2 }, ctx.clock.read());
    const two = await ctx.get(B, `/session/${B}/status`);
    assert.equal(two.json.origin, "unpaired");
    assert.equal(two.json.pluginConnected, false);
    assert.equal(two.json.studio_id, undefined);
    assert.deepEqual(two.json.candidates.map((c) => [c.studio_id, c.label]), [[STUDIO, "Game"], ["5a5a0002", "Other"]]);
    assert.deepEqual(two.json.candidates[0].owner, { label: "HUD UI", tag: "aaaaaa" });
    assert.deepEqual(two.json.candidates[0].members, []);
    assert.equal(two.json.candidates[1].owner, null);
  } finally { ctx.close(); }
});

test("C3: register says created:true for a new record; heartbeat returns paired/joined studio and all my leases", async () => {
  const ctx = await sharedBroker();
  try {
    const C = "cccccccc-3333-4000-8000-000000000003";
    const first = await ctx.register(C, "Third", 103);
    assert.equal(first.json.created, true);
    const again = await ctx.register(C, "Third", 103);
    assert.equal(again.json.created, undefined, "the broker already knew it");

    await ctx.post(B, "/session/join", { target: "Game" });
    await ctx.post(B, "/session/lease", { paths: ["Workspace.Map"], note: "map" });
    const hb = await ctx.post(B, "/fe/heartbeat", {});
    assert.equal(hb.json.paired_studio_id, null);
    assert.equal(hb.json.joined_studio_id, STUDIO);
    assert.deepEqual(hb.json.my_leases, [{ studio_id: STUDIO, path: "Workspace.Map", note: "map", live: true }]);
    const ha = await ctx.post(A, "/fe/heartbeat", {});
    assert.equal(ha.json.paired_studio_id, STUDIO);
    assert.equal(ha.json.joined_studio_id, null);
    assert.deepEqual(ha.json.my_leases, []);
  } finally { ctx.close(); }
});

test("B5: a read to a Studio that stopped polling answers STUDIO_STALE at once; a non-live studio gets no queue grace", async () => {
  const ctx = await sharedBroker();
  try {
    ctx.clock.adv(30_000);
    const r = await ctx.submit(A, "get_tree", { path: "Workspace" });
    assert.equal(r.json.code, "STUDIO_STALE");
    assert.equal(ctx.pending().length, 0);
    // enqueued anyway (no gate): only the call's own timeout, not + 120 s
    const t0 = Date.now();
    const q = await ctx.core.enqueueToStudio({ id: STUDIO, queue: ctx.core._internals.cmdQueue(STUDIO) }, "get_tree", {}, 30);
    assert.equal(q.code, "QUEUE_TIMEOUT");
    assert.match(q.error, /waited 30ms/);
    assert.ok(Date.now() - t0 < 5_000);
  } finally { ctx.close(); }
});

test("B5: the broker ticks on its own while listening, so a closed Studio drops with no poll", async () => {
  let t = 1_000_000;
  const registry = createRegistry({ now: () => t, thresholds: {} });
  const core = createBrokerCore({ registry, now: () => t, brandPrefix: "[shared]", sweepMs: 20 });
  await new Promise((r) => core.httpServer.listen(0, "127.0.0.1", r));
  try {
    registry.upsertStudio({ studioId: STUDIO, label: "Game", connId: 1 }, t);
    t += 121_000;
    await waitFor(() => registry.getStudio(STUDIO) === null);
    assert.equal(registry.getStudio(STUDIO), null);
  } finally { core.httpServer.close(); }
});

test("B9: journal seq is broker-wide, so a cursor survives a studio's journal being reset", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    for (let i = 0; i < 3; i++) await ctx.roundTrip(B, "instance_set", setPart(`Workspace.P${i}`));
    await ctx.roundTrip(A, "get_tree", {}); // A's cursor: at the head
    const before = ctx.core._internals.journals.get(STUDIO).entries.at(-1).seq;
    ctx.core._internals.maybeReassign(STUDIO, ctx.clock.read()); // contested split: journal dropped, B loses its role
    assert.equal(ctx.core._internals.journals.has(STUDIO), false);
    await ctx.post(B, "/session/join", { target: "Game" });
    await ctx.roundTrip(B, "instance_set", setPart("Workspace.After"));
    assert.ok(ctx.core._internals.journals.get(STUDIO).entries[0].seq > before, "never reset");
    const { res } = await ctx.roundTrip(A, "get_tree", {});
    assert.deepEqual(res.broker_notice, ["Map #bbbbbb instance_set Workspace.After"]);
  } finally { ctx.close(); }
});

test("E1: the D8 cursor starts when a session gets its role, not at its first command", async () => {
  const ctx = await sharedBroker();
  try {
    // A was auto-paired at register and has sent nothing yet.
    await ctx.post(B, "/session/join", { target: "Game" });
    await ctx.roundTrip(B, "instance_set", setPart("Workspace.Lobby.Sign"));
    const { res } = await ctx.roundTrip(A, "instance_set", setPart("Workspace.Map.Floor"));
    assert.deepEqual((res.broker_notice || []).filter((n) => n.startsWith("Map #")), ["Map #bbbbbb instance_set Workspace.Lobby.Sign"]);
    // who: a missing cursor starts at the head (nothing unseen yet)
    const C = "cccccccc-3333-4000-8000-000000000003";
    await ctx.register(C, "Third", 103);
    assert.equal((await ctx.get(C, "/session/who?target=Game")).json.unseen, 0);
  } finally { ctx.close(); }
});

test("B6: the panel's Disconnect is a full leave (leases, membership); the session gets PAIR_FREED", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    await ctx.post(A, "/session/lease", { paths: ["Workspace.Hud"] });
    const r = await req(ctx.port, { method: "POST", path: "/studio/pair", headers: { "x-studio-id": STUDIO }, body: { session_id: null } });
    assert.equal(r.json.former_session_id, A);
    const st = ctx.registry.getStudio(STUDIO);
    assert.equal(st.pairedSessionId, B, "the member who stayed owns the window now");
    assert.equal(st.members.has(A), false);
    assert.equal(st.leases.size, 0);
    const hb = await ctx.post(A, "/fe/heartbeat", {});
    assert.ok(hb.json.notices.some((n) => n.code === "PAIR_FREED"), JSON.stringify(hb.json.notices));
    assert.equal(hb.json.paired_studio_id, null);
    assert.equal(hb.json.joined_studio_id, null);
    const s = await ctx.get(A, `/session/${A}/status`);
    assert.equal(s.json.origin, "unpaired");
  } finally { ctx.close(); }
});

test("G1: a plugin result its own watchdog cut (code TIMEOUT or timed_out:true) is journaled as outcome unknown", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    const a = await ctx.roundTrip(B, "instance_set", setPart("Workspace.Map.A"), { error: "timed out after 30s", code: "TIMEOUT" });
    assert.equal(a.res.code, "TIMEOUT");
    await ctx.roundTrip(B, "instance_set", setPart("Workspace.Map.B"), { ok: true, timed_out: true });
    await ctx.roundTrip(B, "instance_set", setPart("Workspace.Map.C"), { error: "boom" });
    const entries = ctx.core._internals.journals.get(STUDIO).entries;
    assert.deepEqual(entries.slice(-3).map((x) => x.ok), [null, null, false]);
  } finally { ctx.close(); }
});

test("G6/K5: a call 15 s after the last poll is queued, not refused; a control stop is never STUDIO_STALE", async () => {
  const ctx = await sharedBroker();
  try {
    ctx.clock.adv(15_000);
    const p = ctx.submit(A, "get_tree", {});
    await waitFor(() => ctx.pending().length > 0);
    assert.equal(ctx.pending().length, 1, "queued for the Studio to pick up when it polls again");
    const cmd = (await ctx.poll()).json;
    await ctx.result(cmd.id, { ok: true, tree: [] });
    assert.equal((await p).json.ok, true);

    ctx.clock.adv(60_000); // long gone quiet
    assert.equal((await ctx.submit(A, "get_tree", {})).json.code, "STUDIO_STALE");
    const stop = await ctx.submit(A, "__stop_play", {}, { control: true });
    assert.equal(stop.json.ok, true);
    assert.equal(stop.json.control, true);
    assert.equal(ctx.core._internals.ctrlQueue(STUDIO).pending.at(-1).type, "__stop_play");
  } finally { ctx.close(); }
});

test("G10/K4: status names the owner for every origin; play carries kind; heartbeat my_leases say live (K1)", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    await ctx.roundTrip(A, "start_stop_play", { mode: "start_play" }, { result: "Play mode started" });
    const sb = await ctx.get(B, `/session/${B}/status`);
    assert.equal(sb.json.origin, "joined");
    assert.deepEqual(sb.json.owner, { label: "HUD UI", tag: "aaaaaa" });
    assert.equal(sb.json.play.kind, "start");
    assert.deepEqual(sb.json.play.held_by, { label: "HUD UI", tag: "aaaaaa" });
    const sa = await ctx.get(A, `/session/${A}/status`);
    assert.equal(sa.json.origin, "paired");
    assert.deepEqual(sa.json.owner, { label: "HUD UI", tag: "aaaaaa" });

    await ctx.post(B, "/session/lease", { paths: ["Workspace.Map"], note: "map" });
    ctx.clock.adv(600_000);
    ctx.registry.touchStudio(STUDIO, ctx.clock.read());
    const hb = await ctx.post(B, "/fe/heartbeat", {});
    assert.deepEqual(hb.json.my_leases, [{ studio_id: STUDIO, path: "Workspace.Map", note: "map", live: false }]);
  } finally { ctx.close(); }
});

test("G2/G9/K2: /session/join and /session/attach take replay and was_shared", async () => {
  const ctx = await startCore();
  try {
    ctx.registry.upsertStudio({ studioId: STUDIO, label: "Game", connId: 1 }, ctx.clock.read());
    const tokens = {};
    for (const [sid, label, pid] of [[B, "Map", 102], [A, "HUD UI", 101]]) {
      const r = await req(ctx.port, { method: "POST", path: "/fe/register", body: { session_id: sid, kind: "roblox", label, pid, cwd: "C:\\p" } });
      tokens[sid] = r.json.session_token;
    }
    const post = (sid, path, body) => req(ctx.port, { method: "POST", path, headers: { "x-session-token": tokens[sid] }, body: { session_id: sid, ...body } });
    // B registered first: the new broker auto-paired it; its replayed join gives that up
    const j = await post(B, "/session/join", { target: STUDIO, replay: true, was_shared: true });
    assert.equal(j.json.role, "member");
    assert.equal(j.json.owner, null);
    assert.equal(j.json.shared, true, "was_shared keeps the linger");
    const a = await post(A, "/session/attach", { target: STUDIO, replay: true, was_shared: true });
    assert.equal(a.json.ok, true);
    assert.equal(ctx.registry.getStudio(STUDIO).pairedSessionId, A);
    assert.equal(ctx.registry.roleIn(B, STUDIO), "member");
  } finally { ctx.close(); }
});

test("G12/K3: give_tool by a non-holder is refused with PLAYTEST_OWNED; console clear too; a plain console read passes", async () => {
  const ctx = await sharedBroker();
  try {
    await ctx.post(B, "/session/join", { target: "Game" });
    await ctx.roundTrip(A, "start_stop_play", { mode: "start_play" }, { result: "Play mode started" });
    assert.equal((await ctx.submit(B, "give_tool", { tool: "ServerStorage.Sword" })).json.code, "PLAYTEST_OWNED");
    assert.equal((await ctx.submit(B, "get_console_output", { clear: true })).json.code, "PLAYTEST_OWNED");
    const { res } = await ctx.roundTrip(B, "get_console_output", { lines: 5 }, { ok: true, lines: [] });
    assert.equal(res.ok, true);
    const own = await ctx.roundTrip(A, "give_tool", { tool: "ServerStorage.Sword" }, { ok: true });
    assert.equal(own.res.broker_notice, undefined);
  } finally { ctx.close(); }
});

// ── the console during a test: the test's own log, or the Edit window's with a note ──
const COPY = "eeeeeeee-0000-4000-8000-000000000005";
async function brokerInTest(opts) {
  const ctx = await sharedBroker(opts);
  await ctx.roundTrip(A, "start_stop_play", { mode: "start_play" }, { result: "Play mode started" });
  ctx.addCopy = () => ctx.registry.upsertStudio({ studioId: COPY, label: "Game", side: "play_server", parentId: STUDIO }, ctx.clock.read());
  ctx.copyQueue = () => ctx.core._internals.cmdQueue(COPY).pending;
  return ctx;
}

test("console in a test: a copy that hasn't polled for a few seconds still gets it", async () => {
  const ctx = await brokerInTest();
  try {
    ctx.addCopy();
    ctx.clock.adv(4_000); // commands in a real test take 1-4 s, so polls are this far apart
    ctx.registry.touchStudio(STUDIO, ctx.clock.read());
    const p = ctx.submit(A, "get_console_output", { lines: 5 });
    await waitFor(() => ctx.copyQueue().length + ctx.pending().length > 0);
    assert.equal(ctx.pending().length, 0, "not sent to the Edit window");
    const cmd = (await req(ctx.port, { path: "/studio/poll", headers: { "x-studio-id": COPY, "x-studio-side": "play_server", "x-studio-parent": STUDIO } })).json;
    await req(ctx.port, { method: "POST", path: `/studio/result/${cmd.id}`, headers: { "x-studio-id": COPY }, body: { messages: [], from: "play server" } });
    const r = (await p).json;
    assert.equal(r.from, "play server");
    assert.equal(r.note, undefined);
  } finally { ctx.close(); }
});

test("console in a test: a copy that never answers gives way to the Edit window's log, and the result says so", async () => {
  for (const takes of [false, true]) {
    const ctx = await brokerInTest({ testLogWaitMs: 60 });
    try {
      ctx.addCopy();
      const p = ctx.submit(A, "get_console_output", { lines: 5 });
      await waitFor(() => ctx.copyQueue().length > 0);
      if (takes) await req(ctx.port, { path: "/studio/poll", headers: { "x-studio-id": COPY, "x-studio-side": "play_server", "x-studio-parent": STUDIO } });
      await waitFor(() => ctx.pending().length > 0);
      assert.equal(ctx.copyQueue().length, 0, "withdrawn from the copy");
      const cmd = (await ctx.poll()).json;
      assert.equal(cmd.type, "get_console_output");
      await ctx.result(cmd.id, { messages: [] });
      assert.match((await p).json.note, /Edit window's log/);
    } finally { ctx.close(); }
  }
});

test("console clear in a test: a copy that doesn't answer is an error; the Edit window's log is left alone", async () => {
  const ctx = await brokerInTest({ testLogWaitMs: 60 });
  try {
    ctx.addCopy();
    const r = (await ctx.submit(A, "get_console_output", { clear: true })).json;
    assert.equal(r.code, "QUEUE_TIMEOUT");
    assert.equal(ctx.pending().length, 0);
  } finally { ctx.close(); }
});

test("console: a test the Edit window hasn't reported yet is noted; the test's own copy, named as target, is not", async () => {
  const ctx = await sharedBroker();
  try {
    // the user pressed Play while the Edit window's poll (x-studio-play 0) was parked: only the copy polls
    ctx.registry.upsertStudio({ studioId: COPY, label: "Game", side: "play_server", parentId: null }, ctx.clock.read());
    assert.match((await ctx.roundTrip(A, "get_console_output", {}, { messages: [] })).res.note, /Edit window's log/);
    ctx.registry.reconcilePlay(COPY, "1", ctx.clock.read());
    const p = ctx.submit(A, "get_console_output", {}, { target: COPY });
    await waitFor(() => ctx.core._internals.cmdQueue(COPY).pending.length > 0);
    const cmd = (await req(ctx.port, { path: "/studio/poll", headers: { "x-studio-id": COPY, "x-studio-side": "play_server" } })).json;
    await req(ctx.port, { method: "POST", path: `/studio/result/${cmd.id}`, headers: { "x-studio-id": COPY }, body: { messages: [], from: "play server" } });
    const r = (await p).json;
    assert.equal(r.from, "play server");
    assert.equal(r.note, undefined);
  } finally { ctx.close(); }
});

test("console: with a test but no copy yet the result says it is the Edit window's log; with no test it says nothing", async () => {
  const ctx = await brokerInTest();
  try {
    assert.match((await ctx.roundTrip(A, "get_console_output", {}, { messages: [] })).res.note, /Edit window's log/);
  } finally { ctx.close(); }
  const idle = await sharedBroker();
  try {
    assert.equal((await idle.roundTrip(A, "get_console_output", {}, { messages: [] })).res.note, undefined);
  } finally { idle.close(); }
});
