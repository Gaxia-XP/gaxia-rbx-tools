/**
 * server/test/cloud/cloud-kind.test.mjs
 * Cloud sessions in the local broker: their own kind, no effect on what a local
 * session gets, joining the only Studio by themselves; and holdBroker, which
 * keeps a broker up without a session of its own.
 * Ports come from free-port.mjs; LOCALAPPDATA is a sandbox, set before the import.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort } from "../helpers/free-port.mjs";
import { createRegistry, DEFAULT_THRESHOLDS } from "../../lib/broker/registry.mjs";
import { createBrokerCore } from "../../lib/broker/broker-core.mjs";

const SANDBOX = mkdtempSync(join(tmpdir(), "rbxmcp-ck-"));
process.env.LOCALAPPDATA = SANDBOX;
process.env.ROBLOX_MCP_ALLOW_TOKENLESS = "1";
for (const k of ["ROBLOX_MCP_TOKEN", "ROBLOX_MCP_TARGET", "ROBLOX_MCP_SESSION_KIND", "ROBLOX_MCP_SESSION_NAME", "CLAUDE_CODE_SESSION_ID"]) delete process.env[k];
const { ensureBroker, holdBroker } = await import("../../lib/broker/broker-client.mjs");
after(() => rmSync(SANDBOX, { recursive: true, force: true }));

const L = "aaaaaaaa-1111-4000-8000-000000000001";
const L2 = "bbbbbbbb-2222-4000-8000-000000000002";
const C = "cccccccc-3333-4000-8000-000000000003";
const S1 = "5a5a0001", S2 = "5a5a0002";

function setup(opts = {}) {
  let t = 1_000_000;
  const reg = createRegistry({ now: () => t, thresholds: {}, ...opts });
  return {
    reg,
    adv: (ms) => { t += ms; },
    cloud: () => reg.upsertSession({ sessionId: C, kind: "cloud", label: "Cloud" }),
    local: (id = L) => reg.upsertSession({ sessionId: id, kind: "roblox", label: `Local ${id[0]}` }),
    studio: (id = S1, extra = {}) => reg.upsertStudio({ studioId: id, label: `Game ${id}`, connId: 1, ...extra }),
  };
}
const canWrite = (reg, id) => reg.gate(id, S1, "create_instance", { parent: "Workspace", class_name: "Part" }).ok === true;

// ── local sessions don't notice it ──
test("a cloud session doesn't stop a local one from auto-pairing", () => {
  const { reg, cloud, local, studio } = setup();
  cloud(); local(); studio();
  assert.equal(reg.maybeAutoPair().sessionId, L);
  assert.equal(reg.roleIn(L, S1), "owner");
});

test("a cloud session alone is never auto-paired", () => {
  const { reg, cloud, studio } = setup();
  cloud(); studio();
  assert.equal(reg.maybeAutoPair(), null);
});

// Every way a local session gets a Studio gives it ownership, as if no cloud session owned it.
for (const [how, take] of [
  ["auto-pair", (reg) => reg.maybeAutoPair()],
  ["studio attach", (reg) => reg.attach(L, S1)],
  ["studio join", (reg) => reg.join(L, S1)],
  ["the Studio panel", (reg) => reg.pairStudioToSession(S1, L)],
]) {
  test(`a cloud owner makes way for a local session: ${how}`, () => {
    const { reg, cloud, local, studio } = setup();
    cloud(); studio();
    assert.equal(reg.resolveTarget(C).ok, true);
    assert.equal(reg.acquireLeases(C, S1, ["Workspace.Map"], "map").ok, true);
    local();
    take(reg);
    assert.equal(reg.roleIn(L, S1), "owner");
    assert.equal(reg.roleIn(C, S1), "member");
    assert.equal(reg.leasesOfSession(C).length, 1);
    const told = reg.drainNotices(C).find((n) => n.code === "PAIR_TAKEN");
    assert.ok(told);
    assert.doesNotMatch(told.message, /not responding|broker restart/);
    assert.equal(reg.resolveTarget(C).via, "join");
  });
}

test("the owner leaves: a local member is promoted before a cloud one that joined earlier", () => {
  const { reg, adv, cloud, local, studio } = setup();
  local(); studio(); reg.maybeAutoPair();
  cloud(); reg.resolveTarget(C);
  adv(1000);
  local(L2); reg.join(L2, S1);
  reg.detach(L);
  assert.equal(reg.roleIn(L2, S1), "owner");
  assert.equal(reg.roleIn(C, S1), "member");
});

test("a cloud session's replay doesn't take the Studio from a local owner", () => {
  const { reg, cloud, local, studio } = setup();
  cloud(); local(); studio(); reg.maybeAutoPair();
  assert.equal(reg.attach(C, S1, undefined, undefined, { replay: true }).error, "STUDIO_BUSY");
  assert.equal(reg.roleIn(L, S1), "owner");
});

test("a local session never joins by itself", () => {
  const { reg, local, studio } = setup();
  local(); local(L2); studio();
  assert.equal(reg.resolveTarget(L).error, "NO_TARGET");
});

test("a cloud owner's exclusive claim ends when it makes way; its lease and playtest stay", () => {
  const { reg, cloud, local, studio } = setup();
  cloud(); studio();
  assert.equal(reg.attach(C, S1, { mode: "exclusive", ttlMs: 600_000 }).ok, true);
  reg.acquireLeases(C, S1, ["Workspace.Map"], "map");
  reg.gate(C, S1, "start_stop_play", { mode: "start_play" });
  const play = reg.getStudio(S1).play;
  local(); reg.maybeAutoPair();
  assert.equal(reg.getActiveClaim(S1), null);
  assert.equal(canWrite(reg, L), true);
  assert.equal(reg.leasesOfSession(C).length, 1);
  assert.equal(reg.getStudio(S1).play, play);
});

test("a session that registers again with another kind gets it; without one it keeps its kind", () => {
  const { reg, cloud } = setup();
  reg.upsertSession({ sessionId: C, kind: "roblox", label: "x" });
  cloud();
  assert.equal(reg.getSession(C).kind, "cloud");
  reg.upsertSession({ sessionId: C, label: "x" });
  assert.equal(reg.getSession(C).kind, "cloud");
});

// ── the automatic join ──
test("a cloud session joins the only Studio", () => {
  const { reg, cloud, local, studio } = setup();
  local(); studio(); reg.maybeAutoPair();
  cloud();
  assert.deepEqual(reg.resolveTarget(C), { ok: true, studioId: S1, via: "join" });
  assert.equal(reg.roleIn(L, S1), "owner");
  assert.equal(reg.roleIn(C, S1), "member");
  assert.equal(canWrite(reg, C), true);
});

test("with no owner the cloud session becomes it, and can write", () => {
  const { reg, cloud, studio } = setup();
  cloud(); studio();
  assert.equal(reg.resolveTarget(C).via, "join");
  assert.equal(reg.roleIn(C, S1), "owner");
  assert.equal(canWrite(reg, C), true);
});

test("a play-test copy is neither joined nor counted", () => {
  const { reg, cloud, studio } = setup();
  cloud(); studio(S2, { side: "play_server", parentId: S1 });
  assert.equal(reg.resolveTarget(C).error, "NO_TARGET");
  studio();
  assert.equal(reg.resolveTarget(C).studioId, S1);
});

test("with two Studios it must pick", () => {
  const { reg, cloud, studio } = setup();
  cloud(); studio(S1); studio(S2);
  const r = reg.resolveTarget(C);
  assert.equal(r.error, "NO_TARGET");
  assert.equal(r.candidates.length, 2);
});

test("an explicit target joins nothing", () => {
  const { reg, cloud, studio } = setup();
  cloud(); studio();
  assert.equal(reg.resolveTarget(C, S1).via, "explicit");
  assert.equal(reg.roleIn(C, S1), null);
});

// ── its Studio comes back under a new id (a plugin reload mints one) ──
// `id` works in S1, then S1 is dropped; the test adds what is open now.
function studioGone({ place = 77, id = C, owner = false, opts } = {}) {
  const ctx = setup(opts);
  const { reg, adv, cloud, local, studio } = ctx;
  const all = () => { cloud(); local(); local(L2); };
  all();
  studio(S1); // not saved to the cloud yet: the place id comes with a later poll
  if (!owner) reg.join(L2, S1);
  reg.join(id, S1);
  assert.equal(reg.roleIn(id, S1), owner ? "owner" : "member");
  studio(S1, { placeId: place });
  adv(DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1);
  all();
  reg.tick();
  assert.equal(reg.getStudio(S1), null);
  return ctx;
}

for (const owner of [true, false]) {
  const role = owner ? "owned" : "joined", gone = owner ? "PAIR_TARGET_GONE" : "JOIN_TARGET_GONE";
  test(`the Studio it ${role} is back with the same place: it returns and can write`, () => {
    const { reg, studio } = studioGone({ owner });
    studio(S2, { placeId: 77 });
    assert.deepEqual(reg.resolveTarget(C), { ok: true, studioId: S2, via: "join" });
    assert.equal(reg.roleIn(C, S2), "owner");
    assert.equal(reg.gate(C, S2, "create_instance", { parent: "Workspace", class_name: "Part" }).ok, true);
    assert.equal(reg.resolveTarget(C).studioId, S2);
  });

  test(`the Studio it ${role} is gone and another place is open: the error stays`, () => {
    const { reg, studio } = studioGone({ owner });
    studio(S2, { placeId: 78 });
    assert.equal(reg.resolveTarget(C).error, gone);
    assert.equal(reg.roleIn(C, S2), null);
  });
}

test("place id 0 says nothing about which place it is: the error stays", () => {
  const { reg, studio } = studioGone({ place: 0 });
  studio(S2, { placeId: 0 });
  assert.equal(reg.resolveTarget(C).error, "JOIN_TARGET_GONE");
});

test("two live Studios of its place: the error stays; another place open beside its own doesn't stop it; a play-test copy doesn't count", () => {
  const { reg, studio } = studioGone();
  studio(S2, { placeId: 77 }); studio("5a5a0003", { placeId: 77 });
  const r = reg.resolveTarget(C);
  assert.equal(r.error, "JOIN_TARGET_GONE");
  assert.equal(r.candidates.length, 2);
  const other = studioGone();
  other.studio(S2, { placeId: 77 }); other.studio("5a5a0003", { placeId: 78 });
  assert.deepEqual(other.reg.resolveTarget(C), { ok: true, studioId: S2, via: "join" });
  assert.equal(other.reg.roleIn(C, "5a5a0003"), null);
  const one = studioGone();
  one.studio("5a5a0003", { placeId: 77, side: "play_server", parentId: S2 });
  assert.equal(one.reg.resolveTarget(C).error, "JOIN_TARGET_GONE");
  one.studio(S2, { placeId: 77 });
  assert.equal(one.reg.resolveTarget(C).studioId, S2);
});

test("coming back respects the panel's Disconnect and the explicit-pair switch", () => {
  const { reg, studio } = studioGone();
  studio(S2, { placeId: 77 });
  reg.unpairStudio(S2, undefined, C);
  assert.equal(reg.resolveTarget(C).error, "PANEL_DISCONNECTED");
  const off = studioGone({ opts: { requireExplicitPair: true } });
  off.studio(S2, { placeId: 77 });
  assert.equal(off.reg.resolveTarget(C).error, "JOIN_TARGET_GONE");
});

test("a local session whose Studio is back under a new id gets the error as before", () => {
  const { reg, studio } = studioGone({ id: L });
  studio(S2, { placeId: 77 });
  assert.equal(reg.resolveTarget(L).error, "JOIN_TARGET_GONE");
  assert.equal(reg.roleIn(L, S2), null);
});

test("after the user disconnects it, it stays out", () => {
  const { reg, cloud, local, studio } = setup();
  local(); studio(); reg.maybeAutoPair();
  cloud(); reg.resolveTarget(C);
  reg.unpairStudio(S1, undefined, C);
  assert.equal(reg.resolveTarget(C).error, "PANEL_DISCONNECTED");
  assert.equal(reg.roleIn(C, S1), null);
});

test("with auto-pairing switched off it doesn't join by itself either", () => {
  const { reg, cloud, studio } = setup({ requireExplicitPair: true });
  cloud(); studio();
  assert.equal(reg.resolveTarget(C).error, "NO_TARGET");
});

test("a Disconnect outlives a plugin reload, until the user connects it in a panel", () => {
  const { reg, adv, cloud, studio } = setup();
  cloud(); studio(S1, { placeId: 77 }); reg.resolveTarget(C);
  reg.unpairStudio(S1, undefined, C);
  adv(DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1);
  cloud(); reg.tick(); studio(S2, { placeId: 77 });
  assert.equal(reg.resolveTarget(C).error, "PANEL_DISCONNECTED");
  assert.equal(reg.roleIn(C, S2), null);
  reg.pairStudioToSession(S2, C);
  assert.equal(reg.resolveTarget(C).via, "pair");
  // Connected again: the automatic return works again too.
  adv(DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1);
  cloud(); reg.tick(); studio("5a5a0003", { placeId: 77 });
  assert.equal(reg.resolveTarget(C).studioId, "5a5a0003");
});

for (const how of ["join", "attach"]) {
  test(`after a Disconnect its own studio ${how} works where it isn't blocked, and ends the block on automatic joins`, () => {
    const { reg, adv, cloud, studio } = setup();
    cloud(); studio(S1, { placeId: 77 }); reg.resolveTarget(C);
    reg.unpairStudio(S1, undefined, C);
    assert.equal(reg[how](C, S1).error, "PANEL_DISCONNECTED");
    assert.equal(reg.resolveTarget(C).error, "PANEL_DISCONNECTED");
    studio(S2, { placeId: 78 });
    assert.equal(reg[how](C, S2).ok, true);
    adv(DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1);
    cloud(); reg.tick(); studio("5a5a0003", { placeId: 78 });
    assert.equal(reg.resolveTarget(C).studioId, "5a5a0003");
  });
}

// ── its Studio went silent and came back under a new id while the old id lingers ──
// (sleep/wake: both windows re-register with new ids; the old ones drop only after
// STUDIO_DROP_MS). Place A = 77 (S1, `id` works in it), place B = 78 (S2) stays open.
const S3 = "5a5a0003", S4 = "5a5a0004";
const write = (reg, id, sid) => reg.gate(id, sid, "create_instance", { parent: "Workspace", class_name: "Part" });
function reloaded({ id = C, opts, owner = null, silentFor = DEFAULT_THRESHOLDS.STUDIO_STALE_GATE_MS + 1 } = {}) {
  const ctx = setup(opts);
  const { reg, adv, studio } = ctx;
  const all = () => { ctx.cloud(); ctx.local(); ctx.local(L2); };
  all();
  studio(S1, { placeId: 77 }); studio(S2, { placeId: 78 });
  if (owner) reg.join(owner, S1);
  reg.join(id, S1);
  adv(silentFor);
  all(); studio(S2, { placeId: 78 }); // B polls on, A is silent
  return ctx;
}

for (const owner of [null, L2]) {
  test(`its window of place A is back under a new id while B stays open: it moves there and the next call works (${owner ? "member" : "owner"})`, () => {
    const { reg, studio } = reloaded({ owner });
    assert.equal(write(reg, C, S1).error, "STUDIO_STALE"); // what the owner's PC saw
    studio(S3, { placeId: 77 });
    assert.deepEqual(reg.resolveTarget(C), { ok: true, studioId: S3, via: "join" });
    assert.equal(reg.roleIn(C, S3), "owner");
    assert.equal(reg.roleIn(C, S1), null);
    assert.equal(reg.roleIn(C, S2), null);
    assert.equal(write(reg, C, S3).ok, true);
    assert.equal(reg.resolveTarget(C).via, "pair");
  });
}

test("a move found by any call (studio who, lease, resolve-target: all resolve the target) leaves one STUDIO_MOVED notice in its queue", () => {
  const { reg, studio } = reloaded();
  reg.acquireLeases(C, S1, ["Workspace/Map"], "");
  reg.drainNotices(C);
  studio(S3, { placeId: 77 });
  assert.equal(reg.resolveTarget(C).studioId, S3); // what /session/who runs first
  assert.equal(reg.resolveTarget(C).studioId, S3); // no second move, no second notice
  const moved = reg.drainNotices(C).filter((n) => n.code === "STUDIO_MOVED");
  assert.equal(moved.length, 1);
  assert.match(moved[0].message, /Game 5a5a0003.*leases, claim and playtest on the old id were released/);
  assert.equal(reg.leasesOfSession(C).length, 0);
});

test("the new window of place A has a local owner: it joins as a member, the owner stays", () => {
  const { reg, studio } = reloaded();
  studio(S3, { placeId: 77 });
  reg.attach(L, S3);
  assert.equal(reg.resolveTarget(C).studioId, S3);
  assert.equal(reg.roleIn(L, S3), "owner");
  assert.equal(reg.roleIn(C, S3), "member");
  assert.equal(write(reg, C, S3).ok, true);
});

test("a window only busy keeps it: under the gate, or a command in flight", () => {
  const busy = reloaded({ silentFor: DEFAULT_THRESHOLDS.STUDIO_STALE_GATE_MS - 1 });
  busy.studio(S3, { placeId: 77 });
  assert.equal(busy.reg.resolveTarget(C).studioId, S1);
  const running = reloaded();
  running.studio(S3, { placeId: 77 });
  assert.equal(running.reg.resolveTarget(C, undefined, undefined, { hasInFlight: (sid) => sid === S1 }).studioId, S1);
  assert.equal(running.reg.roleIn(C, S3), null);
  // and not while the front end still restores its studio after a broker restart
  assert.equal(running.reg.resolveTarget(C, undefined, undefined, { autoJoin: false }).studioId, S1);
});

test("no other live window of place A, or two of them: it stays and the gate says STUDIO_STALE", () => {
  const none = reloaded();
  none.studio(S3, { placeId: 79 });
  assert.equal(none.reg.resolveTarget(C).studioId, S1);
  assert.equal(write(none.reg, C, S1).error, "STUDIO_STALE");
  const two = reloaded();
  two.studio(S3, { placeId: 77 }); two.studio(S4, { placeId: 77 });
  assert.equal(two.reg.resolveTarget(C).studioId, S1);
  assert.equal(two.reg.roleIn(C, S3), null);
  assert.equal(two.reg.roleIn(C, S4), null);
});

test("place id 0 doesn't move it", () => {
  const ctx = setup();
  ctx.cloud(); ctx.studio(S1, { placeId: 0 }); ctx.reg.join(C, S1);
  ctx.adv(DEFAULT_THRESHOLDS.STUDIO_STALE_GATE_MS + 1);
  ctx.cloud(); ctx.studio(S3, { placeId: 0 });
  assert.equal(ctx.reg.resolveTarget(C).studioId, S1);
});

test("a panel Disconnect and the explicit-pair switch still stop the move", () => {
  const out = reloaded();
  out.reg.unpairStudio(S2, undefined, C); // the user disconnected it in a panel
  out.studio(S3, { placeId: 77 });
  assert.equal(out.reg.resolveTarget(C).studioId, S1);
  assert.equal(out.reg.roleIn(C, S3), null);
  const off = reloaded({ opts: { requireExplicitPair: true } });
  off.studio(S3, { placeId: 77 });
  assert.equal(off.reg.resolveTarget(C).studioId, S1);
  assert.equal(off.reg.roleIn(C, S3), null);
});

test("a local session in the silent window is unchanged", () => {
  const { reg, studio } = reloaded({ id: L });
  studio(S3, { placeId: 77 });
  assert.deepEqual(reg.resolveTarget(L), { ok: true, studioId: S1, via: "pair", studioState: "live" });
  assert.equal(reg.roleIn(L, S3), null);
});

// ── broker-client ──
async function plainBroker(port) {
  const registry = createRegistry({ now: Date.now, thresholds: {} });
  const core = createBrokerCore({ registry, now: Date.now, brandPrefix: "[t-broker]" });
  await new Promise((r) => core.httpServer.listen(port, "127.0.0.1", r));
  return {
    registry,
    close: () => new Promise((r) => { core.httpServer.close(r); core.httpServer.closeAllConnections(); }),
  };
}
function get(port, path, { agent = false, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path, agent, headers }, (res) => {
      let d = "";
      res.on("data", (c) => (d += c));
      res.on("end", () => resolve(JSON.parse(d)));
    }).on("error", reject);
  });
}
async function until(cond, ms) {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  return cond();
}

test("ROBLOX_MCP_SESSION_KIND=cloud registers a cloud session; any other value a normal one", async () => {
  const port = await freePort();
  const broker = await plainBroker(port);
  try {
    for (const [value, id, kind] of [["cloud", C, "cloud"], ["other", L, "roblox"], [undefined, L2, "roblox"]]) {
      if (value === undefined) delete process.env.ROBLOX_MCP_SESSION_KIND;
      else process.env.ROBLOX_MCP_SESSION_KIND = value;
      const fe = await ensureBroker({ port, sessionId: id });
      await fe.register();
      fe.stopHeartbeat();
      assert.equal(broker.registry.getSession(id).kind, kind);
    }
  } finally {
    delete process.env.ROBLOX_MCP_SESSION_KIND;
    await broker.close();
  }
});

test("studio list from a cloud session shows other sessions by tag and a neutral label, with no cwd or pid", async () => {
  const port = await freePort();
  const broker = await plainBroker(port);
  const reg = broker.registry;
  try {
    reg.upsertSession({ sessionId: L, kind: "roblox", label: "secret project title", pid: 424242424, cwd: "C:\\Users\\me\\work\\other" });
    reg.upsertStudio({ studioId: S1, label: "Game", connId: 1 });
    reg.attach(L, S1);
    reg.upsertSession({ sessionId: C, kind: "cloud", label: "Cloud - Claude", pid: 99, cwd: "C:\\companion" });
    const list = (sid) => get(port, "/session/list", { headers: { "x-session-id": sid, "x-session-token": reg.mintSessionToken(sid, sid === C ? 99 : 424242424) } });
    const seen = await list(C);
    const text = JSON.stringify(seen);
    // The pid is too long to turn up in a timestamp by chance.
    for (const leak of ["secret project title", "work", "424242424"]) assert.ok(!text.includes(leak), `${leak} shown to a cloud session: ${text}`);
    const other = seen.sessions.find((s) => s.tag === reg.getSession(L).tag);
    assert.equal(other.label, "Local session");
    assert.equal(other.live, true);
    assert.equal("cwd" in other || "pid" in other, false);
    assert.equal(seen.studios[0].owner.label, "Local session");
    const own = seen.sessions.find((s) => s.sessionId === C);
    assert.equal(own.label, "Cloud - Claude");
    // a local session still sees everything
    const local = await list(L);
    assert.equal(local.sessions.find((s) => s.sessionId === L).cwd, "C:\\Users\\me\\work\\other");
    assert.equal(local.studios[0].owner.label, "secret project title");
  } finally { await broker.close(); }
});

test("holdBroker takes the port over", async () => {
  const port = await freePort();
  const first = await plainBroker(port);
  const hold = holdBroker({ port, retryMs: 50 });
  try {
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(hold.holding, false);
    await first.close();
    assert.equal(await until(() => hold.holding, 2_000), true);
    const r = await get(port, "/studio/sessions");
    assert.equal(r.ok, true);
    assert.deepEqual(r.sessions, []);
  } finally { await hold.stop(); }
});

test("holdBroker takes a freed port back at once, not at its next retry", async () => {
  const port = await freePort();
  const first = await plainBroker(port);
  const hold = holdBroker({ port, retryMs: 60_000 });
  try {
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(hold.holding, false);
    await first.close();
    assert.equal(await until(() => hold.holding, 2_000), true);
  } finally { await hold.stop(); }
});

test("a cloud session's election never binds the port: it waits for a broker and connects", async () => {
  const port = await freePort();
  process.env.ROBLOX_MCP_SESSION_KIND = "cloud";
  let hold = null;
  try {
    const electing = ensureBroker({ port });
    await new Promise((r) => setTimeout(r, 400));
    const free = await new Promise((resolve) => { // the port is still free: the cloud session didn't take it
      const probe = http.createServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
    assert.equal(free, true, "the cloud session bound the broker port");
    hold = holdBroker({ port, retryMs: 50 });
    const client = await electing;
    assert.equal(client.role, "client");
    assert.equal(client.httpServer, null);
    assert.equal(hold.holding, true);
    client.stopHeartbeat();
  } finally {
    delete process.env.ROBLOX_MCP_SESSION_KIND;
    await hold?.stop();
  }
});

test("holdBroker.stop frees the port at once, with a kept-alive connection and a parked poll open", async () => {
  const port = await freePort();
  const hold = holdBroker({ port });
  assert.equal(await until(() => hold.holding, 2_000), true);
  const agent = new http.Agent({ keepAlive: true });
  await get(port, "/health", { agent });
  const poll = get(port, "/studio/poll", { headers: { "x-studio-id": S1 } }).then(() => "answered", () => "cut");
  await until(() => false, 100);
  const t0 = Date.now();
  await hold.stop();
  assert.ok(Date.now() - t0 < 1_000);
  assert.equal(hold.holding, false);
  assert.equal(await poll, "cut");
  agent.destroy();
  await (await plainBroker(port)).close();
});

test("holdBroker.stop ends the retries, also when called while it binds", async () => {
  const port = await freePort();
  const first = await plainBroker(port);
  const waiting = holdBroker({ port, retryMs: 20 });
  await new Promise((r) => setTimeout(r, 100));
  await waiting.stop();
  await first.close();
  const binding = holdBroker({ port });
  await binding.stop();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(waiting.holding, false);
  assert.equal(binding.holding, false);
  await (await plainBroker(port)).close();
});

test("holdBroker says once why it can't bind, and an invalid port is no unhandled rejection", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  try {
    const lines = () => logged.mock.calls.map((c) => String(c.arguments[0])).filter((l) => l.includes("cannot bind"));
    const away = holdBroker({ port: await freePort(), host: "192.0.2.1", retryMs: 20 }); // not an address of this PC
    await new Promise((r) => setTimeout(r, 200));
    await away.stop();
    assert.equal(lines().length, 1);
    assert.match(lines()[0], /EADDRNOTAVAIL/);
    const bad = holdBroker({ port: 99_999, retryMs: 20 });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(bad.holding, false);
    await bad.stop();
    assert.equal(lines().length, 2);
    assert.match(lines()[1], /ERR_SOCKET_BAD_PORT/);
    assert.deepEqual(unhandled, []);
  } finally { process.removeListener("unhandledRejection", onUnhandled); }
});

test("a second holdBroker.stop waits for the first", async () => {
  const port = await freePort();
  const hold = holdBroker({ port });
  assert.equal(await until(() => hold.holding, 2_000), true);
  let freed = false;
  const one = hold.stop().then(() => { freed = true; });
  await hold.stop();
  assert.equal(freed, true);
  await one;
});

// ── a broker restart ──
// A cloud front end on a real broker; restart() ends that broker and starts an
// empty one on the same port, as when the session hosting it exits.
// olderBroker: the first broker's heartbeats carry no place_id.
async function cloudFrontEnd({ olderBroker = false } = {}) {
  const port = await freePort();
  const ctx = { port, broker: await plainBroker(port) };
  if (olderBroker) ctx.broker.registry.placeOf = () => undefined;
  process.env.ROBLOX_MCP_SESSION_KIND = "cloud";
  try { ctx.fe = await ensureBroker({ port, sessionId: C }); } finally { delete process.env.ROBLOX_MCP_SESSION_KIND; }
  ctx.studio = (studioId, placeId) => ctx.broker.registry.upsertStudio({ studioId, placeId, label: `Game ${studioId}`, connId: 1 });
  ctx.restart = async () => { await ctx.broker.close(); ctx.broker = await plainBroker(port); };
  ctx.role = (studioId) => ctx.broker.registry.roleIn(C, studioId);
  ctx.end = async () => { ctx.fe.stopHeartbeat(); await ctx.broker.close(); };
  return ctx;
}

test("after a broker restart it waits for its own game, also once the replay gives up", async (t) => {
  const ctx = await cloudFrontEnd();
  try {
    ctx.studio(S1, 77);
    assert.equal((await ctx.fe.resolveSessionTarget()).via, "join");
    await ctx.restart();
    ctx.studio(S2, 88); // the other game reconnects first
    const waiting = await ctx.fe.resolveSessionTarget();
    assert.equal(waiting.error, "NO_TARGET");
    assert.match(waiting.hint, /just restarted/);
    // While the replay waits, not even the same place under another id.
    ctx.broker.registry.upsertStudio({ studioId: S2, placeId: 77 });
    assert.equal((await ctx.fe.resolveSessionTarget()).error, "NO_TARGET");
    ctx.broker.registry.upsertStudio({ studioId: S2, placeId: 88 });

    const real = Date.now;
    t.mock.method(Date, "now", () => real() + 61_000);
    ctx.studio(S2, 88);
    await ctx.fe.heartbeat(); // the replay gives up
    assert.ok(ctx.fe.drainNotices().some((n) => /could not restore/.test(n.message)));
    const after = await ctx.fe.resolveSessionTarget();
    assert.equal(after.error, "NO_TARGET");
    assert.doesNotMatch(after.hint, /just restarted/);
    assert.equal(ctx.role(S2), null);
    // Its game under a new id, the only one open: it returns.
    ctx.broker.registry.upsertStudio({ studioId: S2, placeId: 77 });
    assert.equal((await ctx.fe.resolveSessionTarget()).studioId, S2);
  } finally { await ctx.end(); }
});

test("after a broker restart its own Studio is restored when it reconnects second", async () => {
  const ctx = await cloudFrontEnd();
  try {
    ctx.studio(S1, 77);
    await ctx.fe.joinStudio(S1);
    await ctx.restart();
    ctx.studio(S2, 88);
    await ctx.fe.resolveSessionTarget();
    ctx.studio(S1, 77);
    await ctx.fe.heartbeat();
    assert.equal(ctx.role(S1), "owner");
    assert.equal((await ctx.fe.resolveSessionTarget()).studioId, S1);
  } finally { await ctx.end(); }
});

test("the broker goes away during its very first command: the next one doesn't go to another game", async () => {
  const ctx = await cloudFrontEnd();
  try {
    ctx.studio(S1, 77);
    const first = ctx.fe.submit("ping", {}, 5_000);
    const cmd = await get(ctx.port, "/studio/poll", { headers: { "x-studio-id": S1, "x-studio-place-id": "77" } });
    assert.equal(cmd.type, "ping");
    await ctx.restart();
    ctx.studio(S2, 88);
    assert.equal((await first).code, "BROKER_RESTARTED");
    assert.equal((await ctx.fe.submit("ping", {}, 500)).error, "NO_TARGET");
    assert.equal(ctx.role(S2), null);
  } finally { await ctx.end(); }
});

for (const learns of ["heartbeat", "refused call"]) {
  test(`a Disconnect outlives a broker restart (known from a ${learns})`, async () => {
    const ctx = await cloudFrontEnd();
    try {
      ctx.studio(S1, 77);
      await ctx.fe.resolveSessionTarget();
      ctx.broker.registry.unpairStudio(S1, undefined, C);
      if (learns === "heartbeat") await ctx.fe.heartbeat();
      else assert.equal((await ctx.fe.submit("ping", {}, 500)).error, "PANEL_DISCONNECTED");
      await ctx.restart();
      ctx.studio(S1, 77);
      assert.equal((await ctx.fe.resolveSessionTarget()).error, "PANEL_DISCONNECTED");
      assert.equal(ctx.role(S1), null);
    } finally { await ctx.end(); }
  });
}

for (const [how, work] of [
  ["its first call", (fe) => fe.resolveSessionTarget()],
  ["studio join", (fe) => fe.joinStudio(S1)],
  ["studio attach", (fe) => fe.attachStudio(S1)],
  ["studio who", (fe) => fe.who()],
  ["studio lease", (fe) => fe.leasePaths(["Workspace.Map"], "map")],
]) {
  test(`an older broker never told it its place (${how}): after a restart it joins no other game`, async (t) => {
    const ctx = await cloudFrontEnd({ olderBroker: true });
    try {
      ctx.studio(S1, 77);
      assert.equal((await work(ctx.fe)).error, undefined);
      assert.equal(ctx.role(S1), "owner");
      await ctx.restart();
      ctx.studio(S2, 88);
      const waiting = await ctx.fe.resolveSessionTarget();
      assert.equal(waiting.error, "NO_TARGET");
      assert.match(waiting.hint, /just restarted/);

      const real = Date.now;
      t.mock.method(Date, "now", () => real() + 61_000);
      ctx.studio(S2, 88);
      await ctx.fe.heartbeat(); // the replay gives up
      const after = await ctx.fe.resolveSessionTarget();
      assert.equal(after.error, "NO_TARGET");
      assert.doesNotMatch(after.hint, /just restarted/);
      assert.equal(ctx.role(S2), null);
    } finally { await ctx.end(); }
  });
}

test("the Studio closed before an older broker went away: it still joins no other game", async () => {
  const ctx = await cloudFrontEnd({ olderBroker: true });
  try {
    ctx.studio(S1, 77);
    await ctx.fe.resolveSessionTarget();
    ctx.broker.registry.tick(Date.now() + DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1, {});
    ctx.broker.registry.touchSession(C);
    await ctx.fe.heartbeat(); // no role any more, so nothing to replay
    await ctx.restart();
    ctx.studio(S2, 88);
    assert.equal((await ctx.fe.resolveSessionTarget()).error, "NO_TARGET");
  } finally { await ctx.end(); }
});

test("a cloud session that never had a Studio joins the only one after a broker restart", async () => {
  const ctx = await cloudFrontEnd({ olderBroker: true });
  try {
    assert.equal((await ctx.fe.resolveSessionTarget()).error, "NO_TARGET");
    await ctx.fe.heartbeat();
    await ctx.restart();
    ctx.studio(S2, 88);
    assert.equal((await ctx.fe.resolveSessionTarget()).studioId, S2);
  } finally { await ctx.end(); }
});

test("a place known from a current broker doesn't outlive work in another Studio through an older one", async () => {
  const ctx = await cloudFrontEnd();
  try {
    ctx.studio(S1, 77);
    await ctx.fe.joinStudio(S1);
    await ctx.restart();
    ctx.broker.registry.placeOf = () => undefined;
    ctx.studio(S2, 88);
    await ctx.fe.joinStudio(S2);
    await ctx.fe.heartbeat();
    await ctx.fe.detachStudio(); // nothing to replay: only the place decides
    await ctx.restart();
    ctx.studio(S1, 77);
    assert.equal((await ctx.fe.resolveSessionTarget()).error, "NO_TARGET");
  } finally { await ctx.end(); }
});
