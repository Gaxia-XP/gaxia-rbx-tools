/**
 * server/test/broker/shared-studio.e2e.test.mjs
 * Shared Studio end to end (spec 2026-11-09): a real broker (registry +
 * broker-core on a real port, as broker.mjs builds it), two real front ends
 * (broker-client ensureBroker, STEP B connect) in ONE working folder told apart
 * only by CLAUDE_CODE_SESSION_ID, and a fake Studio plugin that long-polls
 * /studio/poll + /studio/control-poll over HTTP with the plugin's headers and
 * answers /studio/result/<id>. Tool calls go through the real front-end path:
 * actions.translate -> dispatch-routing.routeCall -> broker-client.
 *
 * Isolation: LOCALAPPDATA points at a temp dir before broker-client is
 * imported, so persisted session ids never touch the real per-user dir.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, mkdirSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { freePort } from "../helpers/free-port.mjs";

const SANDBOX = mkdtempSync(join(tmpdir(), "rbxmcp-e2e-"));
const savedEnv = {
  LOCALAPPDATA: process.env.LOCALAPPDATA,
  CLAUDE_CODE_SESSION_ID: process.env.CLAUDE_CODE_SESSION_ID,
  CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR,
};
process.env.LOCALAPPDATA = SANDBOX;
// Session titles are read from here, not from the real ~/.claude.
const CLAUDE_DIR = join(SANDBOX, "claude");
process.env.CLAUDE_CONFIG_DIR = CLAUDE_DIR;
delete process.env.ROBLOX_MCP_TOKEN;
delete process.env.ROBLOX_MCP_TARGET;
delete process.env.ROBLOX_MCP_SESSION_NAME;
delete process.env.ROBLOX_MCP_REQUIRE_EXPLICIT_PAIR;

const { ensureBroker, HANDLES, appendNotices } = await import("../../lib/broker/broker-client.mjs");
const { createRegistry } = await import("../../lib/broker/registry.mjs");
const { createBrokerCore } = await import("../../lib/broker/broker-core.mjs");
const { translate } = await import("../../lib/actions.mjs");
const { routeCall } = await import("../../lib/broker/dispatch-routing.mjs");

after(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try { rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

const TOKEN = "e2e-machine-token";
const STUDIO_ID = "5a5a5a5a0000400080000000000000e2";
const STUDIO_LABEL = "Game";
const FOLDER = basename(process.cwd());
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond, what, timeoutMs = 5_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await cond();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await delay(15);
  }
}

// The handle defaultLabel picks for a Claude Code session id.
const handleOf = (csId) => HANDLES[createHash("sha256").update(csId).digest().readUInt32BE(0) % HANDLES.length];
// Two Claude Code session ids with different handles, or the same handle.
function csPair(sameHandle) {
  const a = "cs-e2e-a-" + Math.random().toString(16).slice(2);
  for (let i = 0; ; i++) {
    const b = `cs-e2e-b-${i}`;
    if ((handleOf(a) === handleOf(b)) === sameHandle) return [a, b];
  }
}

// ── fake Studio plugin ──────────────────────────────────────────────────────
function fakePlugin(port) {
  const received = [];      // command-loop commands, in delivery order
  const control = [];       // control-loop commands
  const polls = [];         // x-studio-play header of each command poll
  const open = new Set();
  let stopped = false;
  let playing = false;
  let placeId = 0;          // game.PlaceId: 0 until the place is saved to the cloud
  let holdNext = null;      // { gate } : the next command waits for gate before answering
  let autoStop = true;      // false: a __stop_play leaves the test running (Studio still tearing it down)

  function request(method, path, headers, body) {
    return new Promise((resolve, reject) => {
      const r = http.request({
        host: "127.0.0.1", port, method, path, agent: false,
        headers: { "x-mcp-token": TOKEN, "x-studio-id": STUDIO_ID, "Content-Type": "application/json", ...headers },
      }, (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => { open.delete(r); resolve({ status: res.statusCode, json: data ? JSON.parse(data) : null }); });
      });
      open.add(r);
      r.on("error", (e) => { open.delete(r); reject(e); });
      if (body !== undefined) r.write(JSON.stringify(body));
      r.end();
    });
  }

  function answer(cmd) {
    if (cmd.type === "start_stop_play") {
      const mode = cmd.payload && cmd.payload.mode;
      if (mode === "stop") { playing = false; return { result: "Stop signal sent" }; }
      if (playing) return { result: "Already in play mode (or failed to start)" };
      playing = true;
      return { result: "Play mode started" };
    }
    return { ok: true, handled: cmd.type };
  }

  async function loop(isControl) {
    while (!stopped) {
      const headers = isControl ? {} : { "x-studio-label": STUDIO_LABEL, "x-studio-place-id": String(placeId), "x-studio-play": playing ? "1" : "0" };
      if (!isControl) polls.push(headers["x-studio-play"]);
      let r;
      try { r = await request("GET", isControl ? "/studio/control-poll" : "/studio/poll", headers); }
      catch { if (stopped) return; await delay(20); continue; }
      const cmd = r.json;
      if (!cmd || !cmd.id) continue;
      if (isControl) {
        control.push(cmd);
        if (cmd.type === "__stop_play" && autoStop) playing = false;
        continue;
      }
      received.push(cmd);
      if (holdNext) { const h = holdNext; holdNext = null; h.taken(); await h.gate; }
      try { await request("POST", `/studio/result/${cmd.id}`, {}, answer(cmd)); } catch { /* stopped */ }
    }
  }

  loop(false);
  loop(true);
  return {
    received, control, polls,
    get playing() { return playing; },
    set playing(v) { playing = v; },
    set placeId(v) { placeId = v; },
    set autoStop(v) { autoStop = v; },
    // The next command is held (Studio busy) until the returned release() runs.
    hold() {
      let release, taken;
      const gate = new Promise((r) => (release = r));
      const wasTaken = new Promise((r) => (taken = r));
      holdNext = { gate, taken };
      return { release, taken: wasTaken };
    },
    stop() { stopped = true; for (const r of open) r.destroy(); },
  };
}

// ── front end: the server.mjs path (translate -> routeCall -> broker-client) ─
async function tool(client, name, args, timeoutMs = 5_000) {
  const t = translate(name, args);
  if (t.kind === "error") throw new Error(t.error);
  if (t.kind === "local") {
    const a = t.args;
    switch (t.op) {
      case "list_studios": return client.listStudios();
      case "studio_join": return client.joinStudio(a.target);
      case "studio_name": return client.renameSession(a.name);
      case "studio_lease": return client.leasePaths(a.paths, a.note);
      case "studio_release": return client.releaseLeases(a.paths, a.force);
      case "studio_who": return client.who();
      case "attach_studio": return client.attachStudio(a.target, a.claim);
      case "detach_studio": return client.detachStudio(a.target);
      default: throw new Error(`local op ${t.op} not wired in this test`);
    }
  }
  const route = routeCall({ name: t.command, args: { ...t.payload, studio_target: args.studio_target }, sessionTarget: null });
  switch (route.kind) {
    case "stop_control": return client.submitControl(route.target, "__stop_play", {}, timeoutMs);
    case "submit_to": {
      const sel = await client.resolveSessionTarget(route.target);
      if (sel && sel.error) return sel;
      return client.submitTo(sel.studioId, t.command, t.payload, timeoutMs);
    }
    default: return client.submit(t.command, t.payload, timeoutMs);
  }
}
const setItem = (path) => ({ action: "set", items: [{ path, properties: { Anchored: true } }] });

// ── fixture: broker + plugin + session A (owner) + session B (joined) ───────
async function connectAs(port, csId) {
  process.env.CLAUDE_CODE_SESSION_ID = csId;
  try {
    const c = await ensureBroker({ port, authToken: TOKEN, brandPrefix: "[e2e]" });
    await c.register(); // the label is computed from CLAUDE_CODE_SESSION_ID at register time
    return c;
  } finally {
    if (savedEnv.CLAUDE_CODE_SESSION_ID === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = savedEnv.CLAUDE_CODE_SESSION_ID;
  }
}

async function setup({ join = true, sameHandle = false } = {}) {
  const port = await freePort();
  const registry = createRegistry({ now: Date.now, thresholds: {} });
  const core = createBrokerCore({ registry, now: Date.now, authToken: TOKEN, brandPrefix: "[e2e-broker]" });
  await new Promise((r) => core.httpServer.listen(port, "127.0.0.1", r));
  const plugin = fakePlugin(port);
  await waitFor(() => registry.getStudio(STUDIO_ID), "the plugin's first poll");
  const [csA, csB] = csPair(sameHandle);
  const A = await connectAs(port, csA);
  const B = await connectAs(port, csB);
  if (join) {
    const j = await tool(B, "studio", { action: "join", studio: STUDIO_LABEL });
    assert.equal(j.ok, true, `B joins: ${JSON.stringify(j)}`);
  }
  const ctx = {
    port, registry, core, plugin, A, B, csA, csB,
    pending: () => core._internals.cmdQueue(STUDIO_ID).pending.length,
    close() {
      A.stopHeartbeat(); B.stopHeartbeat();
      plugin.stop();
      core.httpServer.closeAllConnections?.();
      core.httpServer.close();
    },
  };
  return ctx;
}
const nameOf = (c) => `${c.label} #${c.tag}`;

// ── scenarios ───────────────────────────────────────────────────────────────

test("two sessions in one folder get distinct 'folder · Handle' labels and tags", async () => {
  const ctx = await setup({ join: false });
  try {
    const { A, B } = ctx;
    assert.notEqual(A.sessionId, B.sessionId, "CLAUDE_CODE_SESSION_ID keys the persisted id");
    assert.equal(A.label, `${FOLDER} · ${handleOf(ctx.csA)}`);
    assert.equal(B.label, `${FOLDER} · ${handleOf(ctx.csB)}`);
    assert.notEqual(A.label, B.label);
    assert.equal(A.tag, A.sessionId.replace(/-/g, "").slice(0, 6));
    assert.equal(B.tag, B.sessionId.replace(/-/g, "").slice(0, 6));
    assert.notEqual(A.tag, B.tag);
    // The plugin's dock panel sees both, with label and tag.
    const r = await new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: ctx.port, path: "/studio/sessions", agent: false, headers: { "x-mcp-token": TOKEN, "x-studio-id": STUDIO_ID } }, (res) => {
        let d = ""; res.on("data", (c) => (d += c)); res.on("end", () => resolve(JSON.parse(d)));
      }).on("error", reject);
    });
    const rows = new Map(r.sessions.map((s) => [s.session_id, s]));
    assert.equal(rows.get(A.sessionId).label, A.label);
    assert.equal(rows.get(A.sessionId).tag, A.tag);
    assert.equal(rows.get(B.sessionId).label, B.label);
    assert.equal(rows.get(B.sessionId).tag, B.tag);
  } finally { ctx.close(); }
});

test("studio list shows the place id, also when the place is saved to the cloud after the window registered", async () => {
  const ctx = await setup({ join: false });
  try {
    const { A, plugin } = ctx;
    const listed = async () => (await tool(A, "studio", { action: "list" })).studios.find((s) => s.studioId === STUDIO_ID).placeId;
    assert.equal(await listed(), 0);
    plugin.placeId = 91450160319739;
    // a command ends the parked poll; the next one carries the new id
    await tool(A, "instance", setItem("Workspace.A"));
    await waitFor(async () => (await listed()) === 91450160319739, "the saved place's id in studio list", 2_000);
  } finally { ctx.close(); }
});

test("same folder and same handle: the second label gets ' 2', tags still differ", async () => {
  const ctx = await setup({ join: false, sameHandle: true });
  try {
    const { A, B } = ctx;
    assert.equal(A.label, `${FOLDER} · ${handleOf(ctx.csA)}`);
    assert.equal(B.label, `${A.label} 2`);
    assert.notEqual(A.tag, B.tag);
  } finally { ctx.close(); }
});

test("A owns (auto-pair), B joins; A is told; status/who show both with label and tag", async () => {
  const ctx = await setup();
  try {
    const { A, B } = ctx;
    const sa = await A.getStatus();
    assert.equal(sa.origin, "paired");
    assert.deepEqual(sa.you, { label: A.label, tag: A.tag, role: "owner" });
    const sb = await B.getStatus();
    assert.equal(sb.origin, "joined");
    assert.equal(sb.you.role, "member");
    assert.equal(sb.shared, true);
    assert.equal(sb.studio_id, STUDIO_ID);

    await A.heartbeat();
    const notices = A.drainNotices();
    const joined = notices.find((n) => n.code === "MEMBER_JOINED");
    assert.ok(joined, `MEMBER_JOINED in ${JSON.stringify(notices)}`);
    assert.ok(joined.message.includes(nameOf(B)), joined.message);
    // server.mjs appends drained notices to the next tool result.
    const shown = appendNotices({ content: [{ type: "text", text: JSON.stringify({ ok: true }) }] }, notices);
    assert.ok(JSON.parse(shown.content[0].text).notices[0].startsWith("MEMBER_JOINED"));

    const w = await tool(B, "studio", { action: "who" });
    assert.deepEqual(w.owner, { label: A.label, tag: A.tag });
    assert.equal(w.members.length, 1);
    assert.equal(w.members[0].label, B.label);
    assert.equal(w.members[0].tag, B.tag);
    assert.equal(w.you.role, "member");
  } finally { ctx.close(); }
});

test("the command envelope carries session {id,label,tag,shared:true}", async () => {
  const ctx = await setup();
  try {
    const { A, B, plugin } = ctx;
    const ra = await tool(A, "instance", setItem("Workspace.Hud"));
    assert.equal(ra.ok, true, JSON.stringify(ra));
    const rb = await tool(B, "explore", { action: "tree", path: "Workspace" });
    assert.equal(rb.ok, true, JSON.stringify(rb));
    const [ca, cb] = plugin.received;
    assert.equal(ca.type, "instance_set");
    assert.deepEqual(ca.session, { id: A.sessionId, label: A.label, tag: A.tag, shared: true });
    assert.equal(cb.type, "get_tree");
    assert.deepEqual(cb.session, { id: B.sessionId, label: B.label, tag: B.tag, shared: true });
  } finally { ctx.close(); }
});

test("lease: B's write inside A's lease is LEASED naming A; B's write elsewhere passes", async () => {
  const ctx = await setup();
  try {
    const { A, B, plugin } = ctx;
    const l = await tool(A, "studio", { action: "lease", paths: ["Workspace.Map"], note: "building the map" });
    assert.equal(l.ok, true, JSON.stringify(l));

    const blocked = await tool(B, "instance", setItem("Workspace.Map.Wall"));
    assert.equal(blocked.code, "LEASED", JSON.stringify(blocked));
    assert.deepEqual(blocked.held_by, { label: A.label, tag: A.tag });
    assert.equal(blocked.lease_path, "Workspace.Map");
    assert.equal(blocked.note, "building the map");
    assert.ok(blocked.message.includes(nameOf(A)), blocked.message);
    assert.equal(plugin.received.length, 0, "a refused write never reaches Studio");

    const ok = await tool(B, "instance", setItem("Workspace.Lobby.Sign"));
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.equal(plugin.received.at(-1).payload.items[0].path, "Workspace.Lobby.Sign");
    assert.ok((ok.broker_notice || []).some((n) => n.startsWith("UNLEASED_WRITE")), JSON.stringify(ok.broker_notice));

    // A's own write inside its lease passes.
    const own = await tool(A, "instance", setItem("Workspace.Map.Wall"));
    assert.equal(own.ok, true, JSON.stringify(own));
  } finally { ctx.close(); }
});

test("D8: A's next result names B's change (A has sent a command before)", async () => {
  const ctx = await setup();
  try {
    const { A, B } = ctx;
    assert.equal((await tool(A, "explore", { action: "tree", path: "Workspace" })).ok, true);
    assert.equal((await tool(A, "studio", { action: "lease", paths: ["Workspace.Map"] })).ok, true);
    assert.equal((await tool(B, "instance", setItem("Workspace.Lobby.Sign"))).ok, true);
    const next = await tool(A, "instance", setItem("Workspace.Map.Floor"));
    assert.equal(next.ok, true, JSON.stringify(next));
    const lines = next.broker_notice || [];
    assert.ok(lines.some((n) => n.includes(nameOf(B)) && n.includes("instance_set") && n.includes("Workspace.Lobby.Sign")),
      `broker_notice ${JSON.stringify(lines)}`);
    // Seen once: the cursor moved.
    const again = await tool(A, "instance", setItem("Workspace.Map.Floor"));
    assert.ok(!(again.broker_notice || []).some((n) => n.includes(nameOf(B))), JSON.stringify(again.broker_notice));
  } finally { ctx.close(); }
});

test("D8: A leases, B writes elsewhere, A's next result names B's change (A's first command)", async () => {
  const ctx = await setup();
  try {
    const { A, B } = ctx;
    assert.equal((await tool(A, "studio", { action: "lease", paths: ["Workspace.Map"] })).ok, true);
    assert.equal((await tool(B, "instance", setItem("Workspace.Lobby.Sign"))).ok, true);
    const next = await tool(A, "instance", setItem("Workspace.Map.Floor"));
    assert.equal(next.ok, true, JSON.stringify(next));
    const lines = next.broker_notice || [];
    assert.ok(lines.some((n) => n.includes(nameOf(B)) && n.includes("Workspace.Lobby.Sign")), `broker_notice ${JSON.stringify(lines)}`);
  } finally { ctx.close(); }
});

test("round-robin: queued commands of A and B alternate, each session's order kept", async () => {
  const ctx = await setup();
  try {
    const { A, B, plugin } = ctx;
    // Studio is busy with one of A's commands while both queue three more.
    const h = plugin.hold();
    const first = tool(A, "explore", { action: "tree", path: "Workspace.Busy" });
    await h.taken;
    const calls = [];
    const order = [[A, "A1"], [A, "A2"], [A, "A3"], [B, "B1"], [B, "B2"], [B, "B3"]];
    for (const [c, tag] of order) {
      calls.push(tool(c, "explore", { action: "tree", path: `Workspace.${tag}` }));
      const want = calls.length;
      await waitFor(() => ctx.pending() === want, `${tag} queued`);
    }
    h.release();
    const results = await Promise.all([first, ...calls]);
    for (const r of results) assert.equal(r.ok, true, JSON.stringify(r));
    const delivered = plugin.received.slice(1).map((c) => c.payload.path.split(".")[1]);
    assert.deepEqual(delivered, ["B1", "A1", "B2", "A2", "B3", "A3"]);
  } finally { ctx.close(); }
});

test("playtest: B can't start or stop (control path) A's test; B's write passes with a notice", async () => {
  const ctx = await setup();
  try {
    const { A, B, plugin } = ctx;
    const start = await tool(A, "playtest", { action: "start" });
    assert.equal(start.result, "Play mode started", JSON.stringify(start));
    await waitFor(() => plugin.polls.at(-1) === "1", "a poll with x-studio-play: 1");
    const w0 = await tool(B, "studio", { action: "who" });
    assert.deepEqual(w0.play && w0.play.held_by, { label: A.label, tag: A.tag });

    const bStart = await tool(B, "playtest", { action: "start" });
    assert.equal(bStart.code, "PLAYTEST_OWNED", JSON.stringify(bStart));
    assert.deepEqual(bStart.held_by, { label: A.label, tag: A.tag });
    assert.ok(bStart.message.includes(nameOf(A)), bStart.message);

    const bStop = await tool(B, "playtest", { action: "stop" });
    assert.equal(bStop.code, "PLAYTEST_OWNED", JSON.stringify(bStop));
    assert.deepEqual(bStop.held_by, { label: A.label, tag: A.tag });
    await delay(100);
    assert.equal(plugin.control.filter((c) => c.type === "__stop_play").length, 0, "the stop never reached Studio");
    assert.equal(plugin.playing, true);

    const edit = await tool(B, "instance", setItem("Workspace.Lobby.Sign"));
    assert.equal(edit.ok, true, JSON.stringify(edit));
    assert.ok((edit.broker_notice || []).some((n) => n.startsWith("PLAYTEST_RUNNING") && n.includes(nameOf(A))), JSON.stringify(edit.broker_notice));

    // The holder stops it through the control path; the stop carries A's envelope.
    const aStop = await tool(A, "playtest", { action: "stop" });
    assert.equal(aStop.ok, true, JSON.stringify(aStop));
    assert.equal(aStop.control, true);
    await waitFor(() => plugin.control.some((c) => c.type === "__stop_play"), "__stop_play on the control loop");
    const stopCmd = plugin.control.find((c) => c.type === "__stop_play");
    assert.deepEqual(stopCmd.session, { id: A.sessionId, label: A.label, tag: A.tag, shared: true });
  } finally { ctx.close(); }
});

test("playtest: after A stops, a poll still saying 1 must not leave B's next test unprotected", async () => {
  const ctx = await setup();
  try {
    const { A, B, plugin } = ctx;
    plugin.autoStop = false; // Studio takes a moment to end the test after the stop signal
    assert.equal((await tool(A, "playtest", { action: "start" })).result, "Play mode started");
    await waitFor(() => plugin.polls.at(-1) === "1", "a poll with x-studio-play: 1");
    const aStop = await tool(A, "playtest", { action: "stop" });
    assert.equal(aStop.ok, true, JSON.stringify(aStop));
    await waitFor(() => plugin.control.some((c) => c.type === "__stop_play"), "__stop_play on the control loop");
    // The plugin's next command poll still reports the test (it is ending).
    const polled = plugin.polls.length;
    assert.equal((await tool(B, "explore", { action: "tree", path: "Workspace" })).ok, true);
    await waitFor(() => plugin.polls.length > polled, "the next command poll");
    plugin.playing = false; // now it has ended
    const bStart = await tool(B, "playtest", { action: "start" });
    assert.equal(bStart.result, "Play mode started", JSON.stringify(bStart));
    const w = await tool(A, "studio", { action: "who" });
    assert.deepEqual(w.play && w.play.held_by, { label: B.label, tag: B.tag }, `play ${JSON.stringify(w.play)}`);
    const aStop2 = await tool(A, "playtest", { action: "stop" });
    assert.equal(aStop2.code, "PLAYTEST_OWNED", `A stopped B's test: ${JSON.stringify(aStop2)}`);
  } finally { ctx.close(); }
});

test("playtest: play clears when the plugin reports x-studio-play: 0 (stopped in Studio)", async () => {
  const ctx = await setup();
  try {
    const { A, B, plugin } = ctx;
    const start = await tool(A, "playtest", { action: "start" });
    assert.equal(start.result, "Play mode started", JSON.stringify(start));
    await waitFor(() => plugin.polls.at(-1) === "1", "a poll with x-studio-play: 1");
    // The user presses Stop in Studio; the plugin's later polls say 0. The
    // broker clears play only for a 0 more than 3 s after the test started.
    plugin.playing = false;
    await delay(3_200);
    const polled = plugin.polls.length;
    assert.equal((await tool(B, "explore", { action: "tree", path: "Workspace" })).ok, true); // wakes the parked poll
    await waitFor(() => plugin.polls.length > polled && plugin.polls.at(-1) === "0", "a poll with x-studio-play: 0");
    const w = await waitFor(async () => { const v = await tool(B, "studio", { action: "who" }); return v.play === null ? v : null; }, "play cleared");
    assert.equal(w.play, null);
    const bStart = await tool(B, "playtest", { action: "start" });
    assert.equal(bStart.result, "Play mode started", JSON.stringify(bStart));
  } finally { ctx.close(); }
});

test("A closes (deregister): its leases are released, B is told and can lease and write there", async () => {
  const ctx = await setup();
  try {
    const { A, B, plugin } = ctx;
    assert.equal((await tool(A, "studio", { action: "lease", paths: ["Workspace.Map"] })).ok, true);
    assert.equal((await tool(B, "instance", setItem("Workspace.Map.Wall"))).code, "LEASED");
    await B.heartbeat(); B.drainNotices();

    A.stopHeartbeat();
    assert.equal((await A.deregister()).ok, true);

    const w = await tool(B, "studio", { action: "who" });
    assert.deepEqual(w.leases, [], JSON.stringify(w.leases));
    assert.equal(w.owner.tag, B.tag, "the remaining member owns the Studio now");
    await B.heartbeat();
    const left = B.drainNotices().find((n) => n.code === "MEMBER_LEFT");
    assert.ok(left && left.message.includes(nameOf(A)), JSON.stringify(left));

    const write = await tool(B, "instance", setItem("Workspace.Map.Wall"));
    assert.equal(write.ok, true, JSON.stringify(write));
    assert.equal(plugin.received.at(-1).session.id, B.sessionId);
    const l = await tool(B, "studio", { action: "lease", paths: ["Workspace.Map"] });
    assert.equal(l.ok, true, JSON.stringify(l));
  } finally { ctx.close(); }
});

// Claude Code appends a custom-title line to the session's transcript when the session is titled.
function setTitle(csId, title) {
  const dir = join(CLAUDE_DIR, "projects", "C--some-project");
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, `${csId}.jsonl`), JSON.stringify({ type: "custom-title", customTitle: title, sessionId: csId }) + String.fromCharCode(10));
}

test("a session's label follows its Claude Code title; studio name wins over it", async () => {
  const ctx = await setup({ join: false });
  try {
    const { A, B } = ctx;
    const folderLabel = A.label;
    setTitle(ctx.csA, "HUD rework");
    await A.heartbeat();
    assert.equal(A.label, "HUD rework", "titled after register: the next heartbeat renames");
    assert.equal(ctx.registry.who(A.sessionId).label, "HUD rework");
    assert.notEqual(A.label, folderLabel);
    await B.heartbeat();
    assert.match(B.label, / \u00b7 /, "an untitled session keeps folder + handle");

    setTitle(ctx.csA, "Shop UI");
    await A.heartbeat();
    assert.equal(A.label, "Shop UI", "retitled: the label follows");

    const named = await tool(A, "studio", { action: "name", name: "Builder" });
    assert.equal(named.label, "Builder");
    setTitle(ctx.csA, "Something else");
    await A.heartbeat();
    assert.equal(A.label, "Builder", "studio name is not overwritten by a later title");

    // A session that already has a title registers with it.
    const csC = "cs-e2e-c-" + Math.random().toString(16).slice(2);
    setTitle(csC, "Map lighting");
    const C = await connectAs(ctx.port, csC);
    try { assert.equal(C.label, "Map lighting"); } finally { C.stopHeartbeat(); }
  } finally { ctx.close(); }
});
