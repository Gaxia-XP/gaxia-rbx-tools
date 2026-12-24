/**
 * server/test/broker/registry.test.mjs
 * TDD suite for the pure pairing + claim state machine.
 * Runs under `node --test server/test/broker/registry.test.mjs` with NO node_modules.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRegistry, DEFAULT_THRESHOLDS, thresholdsFromEnv } from "../../lib/broker/registry.mjs";

// A controllable clock: tests advance `clock.t` and pass clock.now to the registry.
function makeClock(start = 1_000_000) {
  const c = { t: start, now: () => c.t };
  return c;
}

test("upsertSession/Studio create records; tokens mint and validate by (sessionId,pid)", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });

  const s = reg.upsertSession({ sessionId: "sess-1", kind: "mcp", label: "repo", cwd: "/r", pid: 100 }, clk.now());
  assert.equal(s.sessionId, "sess-1");
  assert.equal(s.pairedStudioId, null);
  assert.equal(s.state, "live");

  const st = reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  assert.equal(st.studioId, "stud-1");
  assert.equal(st.pairedSessionId, null);
  assert.equal(st.legacy, false);

  const tok = reg.mintSessionToken("sess-1", 100);
  assert.equal(typeof tok, "string");
  assert.ok(tok.length >= 16);
  assert.equal(reg.validateSessionToken("sess-1", tok), true);
  assert.equal(reg.validateSessionToken("sess-1", "wrong"), false);
  assert.equal(reg.validateSessionToken("sess-2", tok), false); // bound to sess-1
  // Re-mint after pid change rotates the token (rebinds (sessionId,pid)).
  const tok2 = reg.mintSessionToken("sess-1", 999);
  assert.notEqual(tok2, tok);
  assert.equal(reg.validateSessionToken("sess-1", tok), false);
  assert.equal(reg.validateSessionToken("sess-1", tok2), true);
});

test("maybeAutoPair fires exactly 1×1, stops the instant a 2nd of either side appears", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  reg.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());

  const p = reg.maybeAutoPair(clk.now());
  assert.ok(p, "auto-pair fires for the lone 1×1 topology");
  assert.equal(p.origin, "auto");
  assert.equal(p.sessionId, "sess-1");
  assert.equal(p.studioId, "stud-1");
  // idempotent: already paired => no new pair
  assert.equal(reg.maybeAutoPair(clk.now()), null);

  // A 2nd unpaired session + a 2nd unpaired studio must NOT auto-pair.
  reg.upsertSession({ sessionId: "sess-2", pid: 2 }, clk.now());
  reg.upsertStudio({ studioId: "stud-2", connId: 2 }, clk.now());
  assert.equal(reg.maybeAutoPair(clk.now()), null, "ambiguous 2×2 never auto-pairs");
});

test("resolveTarget precedence: explicit > bound pair > auto > NO_TARGET", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  reg.upsertStudio({ studioId: "stud-1", label: "Alpha", connId: 1 }, clk.now());
  reg.upsertStudio({ studioId: "stud-2", label: "Beta", connId: 2 }, clk.now());

  // No pair yet and 2 studios => targetless is NO_TARGET (auto can't pick 1×2).
  const none = reg.resolveTarget("sess-1", undefined, clk.now());
  assert.equal(none.code, "NO_TARGET");
  assert.ok(Array.isArray(none.candidates));

  // Explicit by label resolves regardless of pairing.
  const ex = reg.resolveTarget("sess-1", "Beta", clk.now());
  assert.equal(ex.ok, true);
  assert.equal(ex.studioId, "stud-2");
  assert.equal(ex.via, "explicit");

  // Bind a pair, then targetless resolves via that pair.
  reg.pair("sess-1", "Alpha", clk.now());
  const viaPair = reg.resolveTarget("sess-1", undefined, clk.now());
  assert.equal(viaPair.ok, true);
  assert.equal(viaPair.studioId, "stud-1");
  assert.equal(viaPair.via, "pair");

  // Explicit STILL overrides the bound pair (mode-2 escape hatch).
  const override = reg.resolveTarget("sess-1", "Beta", clk.now());
  assert.equal(override.studioId, "stud-2");
  assert.equal(override.via, "explicit");
});

test("resolveStudioRef: AMBIGUOUS on duplicate substring, UNKNOWN on no match, id beats label", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "aaaaaaaa-1111", label: "Forest", connId: 1 }, clk.now());
  reg.upsertStudio({ studioId: "bbbbbbbb-2222", label: "Forest Annex", connId: 2 }, clk.now());

  // "fore" ci-substring matches both => AMBIGUOUS.
  const amb = reg.resolveStudioRef("fore");
  assert.equal(amb.code, "AMBIGUOUS_TARGET");
  // exact id wins even though it could be read as a label substring of nothing.
  const byId = reg.resolveStudioRef("aaaaaaaa-1111");
  assert.equal(byId.ok, true);
  assert.equal(byId.studioId, "aaaaaaaa-1111");
  // exact (case-sensitive) label is unique => resolves.
  const exact = reg.resolveStudioRef("Forest Annex");
  assert.equal(exact.studioId, "bbbbbbbb-2222");
  // no match => UNKNOWN with candidate list.
  const unk = reg.resolveStudioRef("Desert");
  assert.equal(unk.code, "UNKNOWN_TARGET");
});

test("soft claim is advisory; 2nd soft claimant gets warning CLAIM_HELD", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());

  const c1 = reg.acquireClaim("sess-1", "stud-1", { mode: "soft", label: "A" }, clk.now());
  assert.equal(c1.ok, true);
  assert.equal(c1.claim.mode, "soft");
  assert.equal(c1.warning, undefined);

  const c2 = reg.acquireClaim("sess-2", "stud-1", { mode: "soft", label: "B" }, clk.now());
  assert.equal(c2.ok, true);
  assert.equal(c2.warning, "CLAIM_HELD");

  // enqueueGate never blocks under a soft claim, even for a different session.
  assert.equal(reg.enqueueGate("sess-2", "stud-1", clk.now()).ok, true);
});

test("exclusive claim: enqueueGate rejects a different session with STUDIO_LOCKED", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());

  const c1 = reg.acquireClaim("sess-1", "stud-1", { mode: "exclusive", ttlMs: 60_000 }, clk.now());
  assert.equal(c1.ok, true);
  // Owner passes the gate.
  assert.equal(reg.enqueueGate("sess-1", "stud-1", clk.now()).ok, true);
  // Other session is blocked.
  const blocked = reg.enqueueGate("sess-2", "stud-1", clk.now());
  assert.equal(blocked.code, "STUDIO_LOCKED");
  assert.equal(blocked.heldBy, "sess-1");
  // Racing acquire by a 2nd session is rejected too.
  const c2 = reg.acquireClaim("sess-2", "stud-1", { mode: "exclusive" }, clk.now());
  assert.equal(c2.code, "STUDIO_LOCKED");
});

test("claim TTL expires lazily on read; a crashed holder never wedges a studio", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());
  reg.acquireClaim("sess-1", "stud-1", { mode: "exclusive", ttlMs: 5_000 }, clk.now());

  assert.ok(reg.getActiveClaim("stud-1", clk.now())); // live now
  clk.t += 5_001;                                      // TTL elapses
  assert.equal(reg.getActiveClaim("stud-1", clk.now()), null); // lazily expired
  // Gate now open; a NEW session can claim.
  assert.equal(reg.enqueueGate("sess-2", "stud-1", clk.now()).ok, true);
  const c2 = reg.acquireClaim("sess-2", "stud-1", { mode: "exclusive" }, clk.now());
  assert.equal(c2.ok, true);

  // ttl is clamped to [5_000, 600_000].
  const clamped = reg.acquireClaim("sess-2", "stud-1", { mode: "soft", ttlMs: 999_999 }, clk.now());
  assert.equal(clamped.claim.ttlMs, 600_000);
});

test("rekeyStudio atomically moves queue, pair, contested, and label to the real id", () => {
  const clk = makeClock();
  let built = 0;
  const reg = createRegistry({ now: clk.now, queueFactory: () => ({ qid: ++built, pending: [] }) });
  // legacy studio with a pair and a queued command
  const st = reg.upsertStudio({ studioId: "legacy:default", label: "Studio (legacy)", connId: 1, legacy: true }, clk.now());
  st.queue.pending.push({ id: "cmd-1" });
  reg.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  reg.pair("sess-1", "legacy:default", clk.now());

  const r = reg.rekeyStudio("legacy:default", "aaaaaaaa-bbbb-cccc", clk.now());
  assert.equal(r.ok, true);
  assert.equal(reg.getStudio("legacy:default"), null, "old key removed");
  const real = reg.getStudio("aaaaaaaa-bbbb-cccc");
  assert.ok(real, "real key present");
  assert.equal(real.legacy, false);
  assert.equal(real.queue.pending[0].id, "cmd-1", "same queue object moved (command preserved)");
  assert.equal(real.pairedSessionId, "sess-1", "pair moved");
  assert.equal(reg.getSession("sess-1").pairedStudioId, "aaaaaaaa-bbbb-cccc", "session's cache re-pointed");
});

test("tick drops a stale studio but NOT one with an in-flight command; unpairs on drop", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  reg.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());
  reg.pair("sess-1", "stud-1", clk.now());

  // advance past STUDIO_DROP_MS but pretend a command is in flight -> NOT dropped.
  clk.t += DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1;
  let out = reg.tick(clk.now(), { hasInFlight: (id) => id === "stud-1" });
  assert.deepEqual(out.droppedStudios, [], "in-flight studio is never dropped");
  assert.ok(reg.getStudio("stud-1"), "studio still present");
  assert.equal(reg.getSession("sess-1").pairedStudioId, "stud-1", "pair survives");

  // now no in-flight -> it drops and the pair dissolves; the session keeps the
  // gone id so resolveTarget can say PAIR_TARGET_GONE (B4).
  out = reg.tick(clk.now(), { hasInFlight: () => false });
  assert.deepEqual(out.droppedStudios, ["stud-1"]);
  assert.equal(reg.getStudio("stud-1"), null, "dropped");
  assert.deepEqual(reg.snapshot(clk.now()).pairs, [], "the pair is gone");
  assert.equal(reg.getSession("sess-1").pairedStudioId, "stud-1", "the session still points at it");
  assert.equal(reg.resolveTarget("sess-1", undefined, clk.now()).code, "PAIR_TARGET_GONE");
});

test("B4: a gone studio gives PAIR_/JOIN_TARGET_GONE with candidates until the next join/attach/detach", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: "owner-1", label: "Own", pid: 1 }, clk.now());
  reg.upsertSession({ sessionId: "member-1", label: "Mem", pid: 2 }, clk.now());
  assert.equal(reg.pair("owner-1", "stud-1", clk.now()).ok, true);
  assert.equal(reg.join("member-1", "stud-1", clk.now()).role, "member");

  clk.t += DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1;
  reg.touchSession("owner-1", clk.now()); reg.touchSession("member-1", clk.now());
  reg.upsertStudio({ studioId: "stud-2", label: "Other", connId: 2 }, clk.now());
  reg.tick(clk.now());
  assert.equal(reg.getStudio("stud-1"), null);

  const p = reg.resolveTarget("owner-1", undefined, clk.now());
  assert.equal(p.code, "PAIR_TARGET_GONE");
  assert.deepEqual(p.candidates.map((c) => c.studioId), ["stud-2"]);
  const j = reg.resolveTarget("member-1", undefined, clk.now());
  assert.equal(j.code, "JOIN_TARGET_GONE");
  assert.deepEqual(j.candidates.map((c) => c.studioId), ["stud-2"]);

  // the next join / detach clears it (no detached_from for a gone studio)
  const r = reg.join("member-1", "Other", clk.now());
  assert.equal(r.ok, true);
  assert.equal(r.detached_from, undefined);
  assert.equal(reg.getSession("member-1").joinedStudioId, null, "join of an unowned studio made it the owner");
  assert.equal(reg.getSession("member-1").pairedStudioId, "stud-2");
  assert.equal(reg.detach("owner-1", clk.now()).detached, true);
  assert.equal(reg.getSession("owner-1").pairedStudioId, null);
  assert.equal(reg.resolveTarget("owner-1", undefined, clk.now()).code, "NO_TARGET");
});

test("B4: the same studio id coming back restores the roles of sessions that still point at it", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: "owner-1", label: "Own", pid: 1 }, clk.now());
  reg.upsertSession({ sessionId: "member-1", label: "Mem", pid: 2 }, clk.now());
  reg.pair("owner-1", "stud-1", clk.now());
  reg.join("member-1", "stud-1", clk.now());
  clk.t += DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1;
  reg.touchSession("owner-1", clk.now()); reg.touchSession("member-1", clk.now());
  reg.tick(clk.now());
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 3 }, clk.now()); // the paused window polls again
  const st = reg.getStudio("stud-1");
  assert.equal(st.pairedSessionId, "owner-1");
  assert.equal(st.members.get("member-1").origin, "restored");
  assert.equal(reg.resolveTarget("owner-1", undefined, clk.now()).via, "pair");
  assert.equal(reg.resolveTarget("member-1", undefined, clk.now()).via, "join");
});

test("B4: a solo session whose studio is gone auto-pairs with the next lone studio", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  assert.ok(reg.maybeAutoPair(clk.now()));
  clk.t += DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1;
  reg.touchSession("sess-1", clk.now());
  reg.tick(clk.now());
  reg.upsertStudio({ studioId: "stud-2", connId: 2 }, clk.now()); // Studio restarted: a fresh id
  const sel = reg.resolveTarget("sess-1", undefined, clk.now());
  assert.equal(sel.ok, true);
  assert.equal(sel.studioId, "stud-2");
  assert.equal(reg.getSession("sess-1").pairedStudioId, "stud-2");
});

test("B1: thresholdsFromEnv reads ROBLOX_MCP_LEASE_IDLE_MS (a positive integer) and the registry applies it", () => {
  assert.deepEqual(thresholdsFromEnv({ ROBLOX_MCP_LEASE_IDLE_MS: "120000" }), { LEASE_IDLE_MS: 120_000 });
  for (const v of [undefined, "", "0", "-5", "1.5", "abc"]) assert.deepEqual(thresholdsFromEnv({ ROBLOX_MCP_LEASE_IDLE_MS: v }), {}, String(v));
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now, thresholds: thresholdsFromEnv({ ROBLOX_MCP_LEASE_IDLE_MS: "1000" }) });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: "aaaaaaaa-1", pid: 1 }, clk.now());
  reg.upsertSession({ sessionId: "bbbbbbbb-2", pid: 2 }, clk.now());
  reg.pair("aaaaaaaa-1", "stud-1", clk.now());
  reg.join("bbbbbbbb-2", "stud-1", clk.now());
  reg.acquireLeases("aaaaaaaa-1", "stud-1", ["Workspace.Map"], "", clk.now());
  const w = ["instance_set", { items: [{ path: "Workspace.Map.Wall", properties: { Anchored: true } }] }];
  assert.equal(reg.gate("bbbbbbbb-2", "stud-1", ...w, clk.now()).code, "LEASED");
  clk.t += 1_001;
  reg.touchStudio("stud-1", clk.now()); reg.touchSession("aaaaaaaa-1", clk.now());
  assert.equal(reg.gate("bbbbbbbb-2", "stud-1", ...w, clk.now()).ok, true, "idle past 1 s: the lease no longer blocks");
});

// ── C6: requireExplicitPair option ──
test("requireExplicitPair:true prevents auto-1:1; default false still auto-pairs", () => {
  const clk = makeClock();

  // With requireExplicitPair:true — lone 1×1 must NOT auto-pair.
  const regExplicit = createRegistry({ now: clk.now, requireExplicitPair: true });
  regExplicit.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  regExplicit.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());
  assert.equal(regExplicit.maybeAutoPair(clk.now()), null,
    "requireExplicitPair:true must suppress auto-pair even for clean 1×1");

  // Default (requireExplicitPair:false) — lone 1×1 auto-pairs normally.
  const regAuto = createRegistry({ now: clk.now, requireExplicitPair: false });
  regAuto.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  regAuto.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());
  const p = regAuto.maybeAutoPair(clk.now());
  assert.ok(p, "default registry still auto-pairs 1×1");
  assert.equal(p.origin, "auto");
});

test("pairStudioToSession binds studio to session (origin 'studio'); a second pick joins beside it", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  reg.upsertSession({ sessionId: "sess-2", pid: 2 }, clk.now());
  reg.upsertStudio({ studioId: "stud-1", label: "Win1", connId: 1 }, clk.now());

  const r = reg.pairStudioToSession("stud-1", "sess-1", clk.now());
  assert.equal(r.ok, true);
  assert.equal(r.pair.origin, "studio");
  assert.equal(r.pair.sessionId, "sess-1");
  assert.equal(r.pair.studioId, "stud-1");
  assert.equal(reg.getStudio("stud-1").pairedSessionId, "sess-1");
  assert.equal(reg.getSession("sess-1").pairedStudioId, "stud-1");

  // Connect sess-2 too: sess-1 stays the owner, sess-2 is a member.
  const r2 = reg.pairStudioToSession("stud-1", "sess-2", clk.now());
  assert.equal(r2.ok, true);
  assert.equal(r2.role, "member");
  assert.equal(reg.getStudio("stud-1").pairedSessionId, "sess-1");
  assert.equal(reg.getSession("sess-2").joinedStudioId, "stud-1");
  assert.equal(reg.getSession("sess-1").pairedStudioId, "stud-1");
  assert.equal(r2.detached_from, undefined); // sess-2 had no prior studio
});

test("pairStudioToSession steals a session held by another studio; reports detached_from", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  reg.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());
  reg.upsertStudio({ studioId: "stud-2", connId: 2 }, clk.now());
  reg.pairStudioToSession("stud-1", "sess-1", clk.now());

  const r = reg.pairStudioToSession("stud-2", "sess-1", clk.now()); // steal
  assert.equal(r.ok, true);
  assert.equal(r.detached_from, "stud-1"); // session sess-1's prior studio
  assert.equal(reg.getStudio("stud-2").pairedSessionId, "sess-1");
  assert.equal(reg.getStudio("stud-1").pairedSessionId, null);
  assert.equal(reg.getSession("sess-1").pairedStudioId, "stud-2");
});

test("pairStudioToSession errors on unknown studio / session", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());
  assert.equal(reg.pairStudioToSession("ghost", "sess-1", clk.now()).code, "UNKNOWN_TARGET");
  assert.equal(reg.pairStudioToSession("stud-1", "ghost", clk.now()).code, "UNKNOWN_SESSION");
  assert.equal(reg.unpairStudio("ghost", clk.now()).code, "UNKNOWN_TARGET");
});

test("unpairStudio drops the studio's pairing on both sides", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertSession({ sessionId: "sess-1", pid: 1 }, clk.now());
  reg.upsertStudio({ studioId: "stud-1", connId: 1 }, clk.now());
  reg.pairStudioToSession("stud-1", "sess-1", clk.now());

  const u = reg.unpairStudio("stud-1", clk.now());
  assert.equal(u.detached, true);
  assert.equal(u.former_session_id, "sess-1");
  assert.equal(reg.getStudio("stud-1").pairedSessionId, null);
  assert.equal(reg.getSession("sess-1").pairedStudioId, null);

  const u2 = reg.unpairStudio("stud-1", clk.now()); // idempotent
  assert.equal(u2.detached, false);
  assert.equal(u2.former_session_id, null);
});

// ── Shared Studio (2026-11-09 spec §2a, §3) ──
const A = "aaaaaaaa-1111-4000-8000-000000000001";
const B = "bbbbbbbb-2222-4000-8000-000000000002";
const C = "cccccccc-3333-4000-8000-000000000003";

// Studio "Game" owned by A ("HUD UI"), B ("Map") joined; all live at clk.t.
function sharedStudio() {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: A, label: "HUD UI", pid: 1 }, clk.now());
  reg.upsertSession({ sessionId: B, label: "Map", pid: 2 }, clk.now());
  assert.equal(reg.pair(A, "stud-1", clk.now()).ok, true);
  assert.equal(reg.join(B, "stud-1", clk.now()).role, "member");
  reg.drainNotices(A); reg.drainNotices(B);
  // advance the clock keeping the studio and both sessions alive
  clk.adv = (ms) => { clk.t += ms; reg.touchStudio("stud-1", clk.t); reg.touchSession(A, clk.t); reg.touchSession(B, clk.t); };
  return { clk, reg };
}
const codes = (reg, sid) => reg.drainNotices(sid).map((n) => n.code);
const write = (path) => ["instance_set", { items: [{ path, properties: { Anchored: true } }] }];
const del = (path) => ["instance_delete", { paths: [path] }];

test("identity: tag is the first 6 id chars; live labels stay unique; rename cleans, cuts to 40, re-uniques", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  const a = reg.upsertSession({ sessionId: A, label: "gaxia-rbx-tools · Otter", pid: 1 }, clk.now());
  assert.equal(a.tag, "aaaaaa");
  const b = reg.upsertSession({ sessionId: B, label: "gaxia-rbx-tools · Otter", pid: 2 }, clk.now());
  assert.equal(b.label, "gaxia-rbx-tools · Otter 2");
  const c = reg.upsertSession({ sessionId: C, label: "gaxia-rbx-tools · Otter", pid: 3 }, clk.now());
  assert.equal(c.label, "gaxia-rbx-tools · Otter 3");
  // re-registering with its own label keeps it
  assert.equal(reg.upsertSession({ sessionId: A, label: "gaxia-rbx-tools · Otter" }, clk.now()).label, "gaxia-rbx-tools · Otter");

  const r = reg.renameSession(B, "  HUD\x07 UI  ", clk.now());
  assert.deepEqual(r, { ok: true, label: "HUD UI", tag: "bbbbbb" });
  assert.equal(reg.renameSession(C, "HUD UI", clk.now()).label, "HUD UI 2");
  assert.equal(reg.renameSession(C, "x".repeat(60), clk.now()).label, "x".repeat(40));
  assert.equal(reg.renameSession(C, " \x01 ", clk.now()).code, "BAD_REQUEST");
  assert.equal(reg.renameSession("ghost", "n", clk.now()).code, "UNKNOWN_SESSION");

  // a label held only by a session that went stale is free again
  clk.t += DEFAULT_THRESHOLDS.SESSION_STALE_MS + 1;
  reg.touchSession(C, clk.now());
  assert.equal(reg.renameSession(C, "HUD UI", clk.now()).label, "HUD UI");

  // tag collision among live sessions -> a fresh id with a free tag
  assert.equal(reg.tagTaken("cccccc00-9999", clk.now()), true);
  assert.equal(reg.tagTaken(A, clk.now()), false); // stale A never blocks, and self never does
  const fresh = reg.freeSessionId(clk.now());
  assert.equal(reg.tagTaken(fresh, clk.now()), false);
});

test("join: owner-less studio makes you owner; else member + MEMBER_JOINED; your own studio stays owner", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: A, label: "HUD UI", pid: 1 }, clk.now());
  reg.upsertSession({ sessionId: B, label: "Map", pid: 2 }, clk.now());

  const first = reg.join(A, "Game", clk.now());
  assert.equal(first.role, "owner");
  assert.equal(reg.getStudio("stud-1").pairedSessionId, A);

  const second = reg.join(B, "Game", clk.now());
  assert.equal(second.ok, true);
  assert.equal(second.role, "member");
  assert.deepEqual(second.you, { label: "Map", tag: "bbbbbb" });
  assert.deepEqual(second.owner, { label: "HUD UI", tag: "aaaaaa" });
  assert.equal(second.members.length, 1);
  assert.equal(second.shared, true);
  assert.equal(reg.getSession(B).joinedStudioId, "stud-1");
  assert.deepEqual(codes(reg, A), ["MEMBER_JOINED"]);
  assert.equal(reg.isShared("stud-1", clk.now()), true);

  assert.equal(reg.join(A, "stud-1", clk.now()).role, "owner");
  assert.equal(reg.join(B, "nope", clk.now()).code, "UNKNOWN_TARGET");

  // targetless calls of the member resolve to the joined studio
  const sel = reg.resolveTarget(B, undefined, clk.now());
  assert.equal(sel.studioId, "stud-1");
  assert.equal(sel.via, "join");
});

test("join elsewhere dissolves your pair there (full leave: leases, play, claim; MEMBER_LEFT)", () => {
  const { clk, reg } = sharedStudio();
  reg.upsertStudio({ studioId: "stud-2", label: "Other", connId: 2 }, clk.now());
  reg.upsertSession({ sessionId: C, label: "Third", pid: 3 }, clk.now());
  reg.pair(C, "stud-2", clk.now());
  assert.equal(reg.acquireLeases(A, "stud-1", ["Workspace.UI"], "", clk.now()).ok, true);
  reg.acquireClaim(A, "stud-1", { mode: "soft" }, clk.now());

  const r = reg.join(A, "Other", clk.now());
  assert.equal(r.role, "member");
  assert.equal(r.detached_from, "stud-1");
  const st1 = reg.getStudio("stud-1");
  assert.equal(st1.pairedSessionId, B, "the member left behind owns it now");
  assert.equal(st1.members.has(B), false);
  assert.equal(st1.leases.size, 0);
  assert.equal(st1.claim, null);
  assert.deepEqual(codes(reg, B), ["MEMBER_LEFT", "PAIR_GIVEN"]);
  assert.equal(reg.getSession(A).joinedStudioId, "stud-2");
});

test("G5/G13: a panel pick connects without replacing: the picked session joins beside the owner (PAIR_GIVEN); Disconnect removes one session", () => {
  const { clk, reg } = sharedStudio();
  reg.upsertSession({ sessionId: C, label: "Third", pid: 3 }, clk.now());
  reg.acquireLeases(A, "stud-1", ["Workspace.UI"], "hud", clk.now());
  reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c1" });

  const r = reg.pairStudioToSession("stud-1", C, clk.now());
  assert.equal(r.ok, true);
  assert.equal(r.role, "member");
  const st = reg.getStudio("stud-1");
  assert.equal(st.pairedSessionId, A, "the owner is not replaced");
  assert.equal(st.members.has(C), true);
  assert.equal(st.members.has(B), true);
  assert.equal(reg.getSession(C).joinedStudioId, "stud-1");
  assert.equal(st.leases.size, 1, "the owner keeps its lease");
  assert.notEqual(st.play, null, "and its playtest");
  assert.equal(codes(reg, A).includes("PAIR_TAKEN"), false);
  const given = reg.drainNotices(C).filter((n) => n.code === "PAIR_GIVEN");
  assert.deepEqual(given.map((n) => n.message), ["you now work in Game beside HUD UI #aaaaaa, added in the Studio panel"]);
  assert.equal(reg.resolveTarget(C, undefined, clk.now()).studioId, "stud-1", "C drives the window by default");

  // picking a connected session again changes nothing and tells nobody
  reg.drainNotices(A); reg.drainNotices(B);
  reg.pairStudioToSession("stud-1", C, clk.now());
  reg.pairStudioToSession("stud-1", A, clk.now());
  assert.equal(st.pairedSessionId, A);
  assert.deepEqual(codes(reg, C), []);
  assert.deepEqual(codes(reg, A), []);

  // a window with no owner: the first pick owns it, the second joins
  const clk2 = makeClock();
  const solo = createRegistry({ now: clk2.now });
  solo.upsertStudio({ studioId: "s", label: "S", connId: 1 }, clk2.now());
  solo.upsertSession({ sessionId: A, pid: 1 }, clk2.now());
  solo.upsertSession({ sessionId: B, pid: 2 }, clk2.now());
  assert.equal(solo.pairStudioToSession("s", A, clk2.now()).pair.origin, "studio");
  assert.deepEqual(codes(solo, A), ["PAIR_GIVEN"]);
  solo.pairStudioToSession("s", B, clk2.now());
  assert.equal(solo.getStudio("s").pairedSessionId, A);
  assert.equal(solo.getStudio("s").members.has(B), true);
  assert.equal(solo.isShared("s", clk2.now()), true);

  // Disconnect on a member's row: that session leaves fully, the others stay
  reg.acquireLeases(C, "stud-1", ["Workspace.Map"], "", clk.now());
  codes(reg, C);
  const off = reg.unpairStudio("stud-1", clk.now(), C);
  assert.equal(off.detached, true);
  assert.equal(off.former_session_id, C);
  assert.equal(st.members.has(C), false);
  assert.equal(reg.getSession(C).joinedStudioId, null);
  assert.equal([...st.leases.values()].some((l) => l.sessionId === C), false);
  assert.deepEqual(codes(reg, C), ["PAIR_FREED"]);
  assert.equal(st.pairedSessionId, A);
  assert.equal(st.members.has(B), true);
  assert.equal(reg.unpairStudio("stud-1", clk.now(), C).detached, false, "a session that is not connected");

  // Disconnect on the owner's row (or no session named): a full leave (B6)
  codes(reg, B);
  reg.unpairStudio("stud-1", clk.now(), A);
  assert.equal(st.members.has(A), false);
  assert.equal(reg.getSession(A).pairedStudioId, null);
  assert.equal([...st.leases.values()].some((l) => l.sessionId === A), false);
  assert.equal(st.play, null);
  assert.ok(codes(reg, A).includes("PAIR_FREED"));
  assert.equal(reg.resolveTarget(A, undefined, clk.now()).code, "NO_TARGET");
  // the member who joined first takes the owner's place
  assert.equal(st.pairedSessionId, B);
  assert.equal(st.members.has(B), false);
  assert.equal(reg.getSession(B).pairedStudioId, "stud-1");
  assert.equal(reg.getSession(B).joinedStudioId, null);
  assert.deepEqual(codes(reg, B), ["MEMBER_LEFT", "PAIR_GIVEN"]);
});

test("a session the panel disconnected stays out until the panel connects it again", () => {
  const { clk, reg } = sharedStudio();
  reg.unpairStudio("stud-1", clk.now(), B);
  const st = reg.getStudio("stud-1");
  assert.equal(st.members.has(B), false);
  for (const r of [
    reg.resolveTarget(B, "stud-1", clk.now()),
    reg.resolveTarget(B, "Game", clk.now()),
    reg.join(B, "stud-1", clk.now()),
    reg.pair(B, "stud-1", clk.now()),
    reg.attach(B, "stud-1", undefined, clk.now()),
  ]) {
    assert.equal(r.code, "PANEL_DISCONNECTED", JSON.stringify(r));
    assert.match(r.hint, /click Connect/);
  }
  assert.equal(reg.roleIn(B, "stud-1"), null);
  assert.equal(reg.resolveTarget(A, undefined, clk.now()).studioId, "stud-1", "the others are not affected");

  // alone with the window, it is still not auto-paired back
  reg.unpairStudio("stud-1", clk.now(), A);
  clk.t += 60 * 60_000; // A is long gone
  reg.touchStudio("stud-1", clk.t); reg.touchSession(B, clk.t);
  reg.tick(clk.t);
  assert.ok(!reg.getSession(A), "A was dropped");
  assert.equal(reg.maybeAutoPair(clk.t), null);
  assert.equal(reg.resolveTarget(B, undefined, clk.t).code, "NO_TARGET");

  // the user's Connect lets it back in
  assert.equal(reg.pairStudioToSession("stud-1", B, clk.t).ok, true);
  assert.equal(st.pairedSessionId, B);
  assert.equal(reg.resolveTarget(B, undefined, clk.t).studioId, "stud-1");

  // disconnecting a session that is only targeting the window blocks it too
  reg.upsertSession({ sessionId: C, label: "Third", pid: 3 }, clk.t);
  assert.equal(reg.resolveTarget(C, "stud-1", clk.t).ok, true);
  assert.equal(reg.unpairStudio("stud-1", clk.t, C).detached, false);
  assert.equal(reg.resolveTarget(C, "stud-1", clk.t).code, "PANEL_DISCONNECTED");
});

test("the owner leaves on its own: the first live member is promoted; a takeover promotes nobody", () => {
  const { clk, reg } = sharedStudio();
  reg.upsertSession({ sessionId: C, label: "Third", pid: 3 }, clk.now());
  clk.adv(1000);
  reg.touchSession(C, clk.now());
  reg.join(C, "stud-1", clk.now());
  const st = reg.getStudio("stud-1");
  codes(reg, B); codes(reg, C);

  reg.detach(A, clk.now());
  assert.equal(st.pairedSessionId, B, "B joined before C");
  assert.equal(st.members.has(C), true);
  assert.ok(codes(reg, B).includes("PAIR_GIVEN"));
  assert.equal(codes(reg, C).includes("PAIR_GIVEN"), false);
  assert.equal(reg.snapshot(clk.now()).pairs.find((p) => p.sessionId === B).origin, "promoted");

  // the last one out leaves the window with no owner
  reg.detach(B, clk.now());
  assert.equal(st.pairedSessionId, C);
  reg.detach(C, clk.now());
  assert.equal(st.pairedSessionId, null);
  assert.equal(st.members.size, 0);
});

test("pair to a studio whose owner is gone replaces it; a live owner still gets STUDIO_BUSY with the join hint", () => {
  const { clk, reg } = sharedStudio();
  reg.upsertSession({ sessionId: C, label: "Third", pid: 3 }, clk.now());
  const busy = reg.pair(C, "stud-1", clk.now());
  assert.equal(busy.code, "STUDIO_BUSY");
  assert.match(busy.hint, /studio join/);
  assert.equal(busy.occupiedBy.tag, "aaaaaa");

  clk.t += DEFAULT_THRESHOLDS.SESSION_STALE_MS + 1; // A stops heartbeating
  reg.touchSession(C, clk.now()); reg.touchStudio("stud-1", clk.now());
  assert.equal(reg.attach(C, "stud-1", undefined, clk.now()).ok, true);
  assert.equal(reg.getStudio("stud-1").pairedSessionId, C);
  assert.equal(reg.getStudio("stud-1").members.get(A).origin, "demoted");
  // G13: the demoted owner learns who took it and how
  const taken = reg.drainNotices(A).find((n) => n.code === "PAIR_TAKEN");
  assert.match(taken.message, /^Third #cccccc now owns Game \(studio attach while you were not responding\); you stay in it as a member$/);
});

test("detach / deregister is a full leave: leases, play, claim, membership; others get MEMBER_LEFT", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(B, "stud-1", ["Workspace.Map"], "", clk.now());
  reg.gate(B, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c1" });
  reg.acquireClaim(B, "stud-1", { mode: "soft" }, clk.now());

  const r = reg.detach(B, clk.now());
  assert.equal(r.detached, true);
  assert.equal(r.released_claim, true);
  assert.equal(r.studio_id, "stud-1");
  const st = reg.getStudio("stud-1");
  assert.equal(st.members.size, 0);
  assert.equal(st.leases.size, 0);
  assert.equal(st.play, null);
  assert.equal(reg.getSession(B).joinedStudioId, null);
  assert.deepEqual(codes(reg, A), ["MEMBER_LEFT"]);
  assert.equal(reg.resolveTarget(B, undefined, clk.now()).code, "NO_TARGET");
});

test("force free (detachStudio) kicks the owner, clears leases and play, tells members PAIR_FREED", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(A, "stud-1", ["Workspace.UI"], "", clk.now());
  reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c1" });
  reg.upsertSession({ sessionId: C, label: "Admin", pid: 3 }, clk.now());
  const r = reg.detachStudio(C, "stud-1", clk.now());
  assert.equal(r.freed.former_session_id, A);
  const st = reg.getStudio("stud-1");
  assert.equal(st.pairedSessionId, null);
  assert.equal(st.leases.size, 0);
  assert.equal(st.play, null);
  assert.deepEqual(codes(reg, A), ["PAIR_FREED"]);
  assert.deepEqual(codes(reg, B), ["PAIR_FREED"]);
  assert.equal(reg.join(B, "stud-1", clk.now()).role, "owner"); // the next join takes the free slot
});

test("studio drop: owner and members get STUDIO_GONE and lose the role; session drop releases its claim", () => {
  const { clk, reg } = sharedStudio();
  clk.t += DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1;
  reg.touchSession(A, clk.now()); reg.touchSession(B, clk.now());
  const out = reg.tick(clk.now());
  assert.deepEqual(out.droppedStudios, ["stud-1"]);
  assert.deepEqual(codes(reg, A), ["STUDIO_GONE"]);
  assert.deepEqual(codes(reg, B), ["STUDIO_GONE"]);
  assert.equal(reg.resolveTarget(A, undefined, clk.now()).code, "PAIR_TARGET_GONE");
  assert.equal(reg.resolveTarget(B, undefined, clk.now()).code, "JOIN_TARGET_GONE");

  // leaked-claim bug: a dropped session's claim used to outlive it
  reg.upsertStudio({ studioId: "stud-2", label: "Two", connId: 2 }, clk.now());
  reg.acquireClaim(B, "stud-2", { mode: "exclusive" }, clk.now());
  clk.t += DEFAULT_THRESHOLDS.SESSION_DROP_MS + 1;
  reg.touchStudio("stud-2", clk.now()); reg.touchSession(A, clk.now());
  reg.tick(clk.now());
  assert.equal(reg.getSession(B), null);
  assert.equal(reg.getStudio("stud-2").claim, null);
});

test("JOIN_TARGET_GONE when the joined record is missing; NO_TARGET lists owners/members and hints studio join", () => {
  const { clk, reg } = sharedStudio();
  reg.getSession(B).joinedStudioId = "gone-studio";
  assert.equal(reg.resolveTarget(B, undefined, clk.now()).code, "JOIN_TARGET_GONE");
  reg.getSession(B).joinedStudioId = "stud-1";

  reg.upsertStudio({ studioId: "stud-2", label: "Empty", connId: 2 }, clk.now());
  reg.upsertSession({ sessionId: C, label: "Third", pid: 3 }, clk.now());
  const none = reg.resolveTarget(C, undefined, clk.now());
  assert.equal(none.code, "NO_TARGET");
  assert.equal(none.hint, 'studio join studio:"Game"');
  const game = none.candidates.find((c) => c.studioId === "stud-1");
  assert.deepEqual(game.owner, { label: "HUD UI", tag: "aaaaaa" });
  assert.deepEqual(game.members, [{ label: "Map", tag: "bbbbbb" }]);

  // explicit target into a shared studio you are not part of: a notice, not an error
  const ex = reg.resolveTarget(C, "Game", clk.now());
  assert.equal(ex.ok, true);
  assert.match(ex.notice, /^TARGETING_SHARED_STUDIO/);
  assert.equal(reg.resolveTarget(A, "Game", clk.now()).notice, undefined);
});

test("lease matrix: prefix blocks, sibling passes, ancestor passes unless destructive, whole place blocks all", () => {
  const { clk, reg } = sharedStudio();
  assert.equal(reg.acquireLeases(A, "stud-1", ["game.Workspace.Map"], "building the map", clk.now()).ok, true);
  const g = (sid, [type, payload]) => reg.gate(sid, "stud-1", type, payload, clk.now());

  const blocked = g(B, write("Workspace.Map.Tower"));
  assert.equal(blocked.code, "LEASED");
  assert.deepEqual(blocked.held_by, { label: "HUD UI", tag: "aaaaaa" });
  assert.equal(blocked.lease_path, "game.Workspace.Map");
  assert.equal(blocked.note, "building the map");
  assert.match(blocked.hint, /release force:true/);
  assert.equal(g(B, write("Workspace.Mapping")).ok, true);              // sibling: segments, not strings
  assert.equal(g(B, write("Workspace")).ok, true);                      // ancestor, not destructive
  assert.equal(g(B, del("Workspace")).code, "LEASED");                  // ancestor, destructive
  assert.equal(g(B, ["get_tree", { path: "Workspace.Map" }]).ok, true); // reads never blocked
  assert.equal(g(A, write("Workspace.Map.Tower")).ok, true);            // the holder writes freely
  assert.equal(g(B, ["run_luau", { code: "print(1)" }]).ok, true);      // code passes a path lease...

  assert.equal(reg.acquireLeases(B, "stud-1", ["game"], "", clk.now()).code, "LEASE_CONFLICT");
  assert.deepEqual(reg.releaseLeases(A, "stud-1", undefined, false, clk.now()).released, ["game.Workspace.Map"]);
  assert.equal(reg.acquireLeases(B, "stud-1", ["game"], "", clk.now()).ok, true);
  assert.equal(g(A, write("ServerStorage.X")).code, "LEASED");          // whole place blocks every write
  assert.equal(g(A, ["run_luau", { code: "print(1)" }]).code, "LEASED"); // ...code too
  assert.equal(g(A, ["undo", {}]).code, "LEASED");
});

test("leases: conflict, membership, limit, idle expiry, revoke of an idle holder, force release", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(A, "stud-1", ["Workspace.Map"], "", clk.now());
  const conflict = reg.acquireLeases(B, "stud-1", ["Workspace.Map.Tower", "Lighting"], "", clk.now());
  assert.equal(conflict.code, "LEASE_CONFLICT");
  assert.equal(conflict.conflicts.length, 1);
  assert.equal(conflict.conflicts[0].lease_path, "Workspace.Map");
  assert.equal(reg.getStudio("stud-1").leases.size, 1); // all-or-nothing: Lighting not granted

  reg.upsertSession({ sessionId: C, label: "Third", pid: 3 }, clk.now());
  const nm = reg.acquireLeases(C, "stud-1", ["Lighting"], "", clk.now());
  assert.equal(nm.code, "NOT_A_MEMBER");
  assert.equal(nm.hint, 'studio join studio:"Game"');
  assert.equal(reg.acquireLeases(B, "stud-1", [], "", clk.now()).code, "BAD_REQUEST");
  const many = Array.from({ length: 33 }, (_, i) => `ServerStorage.P${i}`);
  assert.equal(reg.acquireLeases(B, "stud-1", many, "", clk.now()).code, "LEASE_LIMIT");
  // re-leasing your own path refreshes it (no duplicate)
  assert.equal(reg.acquireLeases(A, "stud-1", ["game.Workspace.Map"], "again", clk.now()).leases.length, 1);

  // a write under your lease keeps it alive; idle past LEASE_IDLE_MS it stops blocking
  clk.adv(DEFAULT_THRESHOLDS.LEASE_IDLE_MS - 1_000);
  reg.gate(A, "stud-1", ...write("Workspace.Map.Wall"), clk.now());
  clk.adv(5_000);
  assert.equal(reg.gate(B, "stud-1", ...write("Workspace.Map.Wall"), clk.now()).code, "LEASED");
  clk.adv(DEFAULT_THRESHOLDS.LEASE_IDLE_MS);
  assert.equal(reg.gate(B, "stud-1", ...write("Workspace.Map.Wall"), clk.now()).ok, true);
  // ...and an overlapping acquire revokes it
  assert.equal(reg.acquireLeases(B, "stud-1", ["Workspace"], "", clk.now()).ok, true);
  assert.deepEqual(codes(reg, A), ["LEASE_REVOKED"]);

  // force release of another session's lease, exact path only
  assert.deepEqual(reg.releaseLeases(A, "stud-1", ["Workspace"], false, clk.now()).released, []);
  assert.deepEqual(reg.releaseLeases(A, "stud-1", ["Workspace"], true, clk.now()).released, ["Workspace"]);
  assert.deepEqual(codes(reg, B), ["LEASE_BROKEN"]);
});

test("a lease of a holder that went stale is not live", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(A, "stud-1", ["Workspace.Map"], "", clk.now());
  clk.t += DEFAULT_THRESHOLDS.SESSION_STALE_MS + 1;
  reg.touchStudio("stud-1", clk.now()); reg.touchSession(B, clk.now());
  assert.equal(reg.gate(B, "stud-1", ...write("Workspace.Map.Wall"), clk.now()).ok, true);
});

test("gate notices: UNLEASED_WRITE once per area, FOREIGN_LEASES for code; none when not shared", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(A, "stud-1", ["Workspace.UI"], "", clk.now());
  const first = reg.gate(B, "stud-1", ...write("Workspace.Map.A"), clk.now());
  assert.match(first.notices[0], /^UNLEASED_WRITE: Workspace.Map.A/);
  assert.deepEqual(reg.gate(B, "stud-1", ...write("Workspace.Map.B"), clk.now()).notices, []);
  assert.equal(reg.gate(B, "stud-1", ...write("Workspace.Props.C"), clk.now()).notices.length, 1);
  const code = reg.gate(B, "stud-1", "run_luau", { code: "x" }, clk.now());
  assert.match(code.notices[0], /^FOREIGN_LEASES: Workspace.UI \(HUD UI #aaaaaa\)/);

  // solo (never shared): no notices
  const clk2 = makeClock();
  const solo = createRegistry({ now: clk2.now });
  solo.upsertStudio({ studioId: "s", label: "S", connId: 1 }, clk2.now());
  solo.upsertSession({ sessionId: A, pid: 1 }, clk2.now());
  solo.pair(A, "s", clk2.now());
  assert.deepEqual(solo.gate(A, "s", ...write("Workspace.X"), clk2.now()).notices, []);
  assert.equal(solo.isShared("s", clk2.now()), false);
});

test("isShared lingers 10 min after the last two-session moment", () => {
  const { clk, reg } = sharedStudio();
  reg.detach(B, clk.now());
  assert.equal(reg.isShared("stud-1", clk.now()), true);
  clk.adv(DEFAULT_THRESHOLDS.SHARED_LINGER_MS);
  assert.equal(reg.isShared("stud-1", clk.now()), false);
});

test("gate: STUDIO_STALE for a write or a read to a studio that stopped polling (unless a command is delivered)", () => {
  const { clk, reg } = sharedStudio();
  // G6/K5: a short Studio hitch (15 s) passes; its own threshold, not PLUGIN_STALE_MS
  assert.equal(DEFAULT_THRESHOLDS.STUDIO_STALE_GATE_MS, 30_000);
  clk.t += 15_000;
  assert.equal(reg.gate(A, "stud-1", ...write("Workspace.X"), clk.now()).ok, true);
  clk.t += DEFAULT_THRESHOLDS.STUDIO_STALE_GATE_MS - 15_000;
  // a control-plane stop is never STUDIO_STALE
  assert.equal(reg.gate(A, "stud-1", "__stop_play", {}, clk.now(), { control: true }).ok, true);
  assert.equal(reg.gate(A, "stud-1", ...write("Workspace.X"), clk.now()).code, "STUDIO_STALE");
  assert.equal(reg.gate(A, "stud-1", ...write("Workspace.X"), clk.now(), { hasInFlight: () => true }).ok, true);
  // B5: reads too, so a solo session does not wait out timeout + 120 s
  assert.equal(reg.gate(A, "stud-1", "get_tree", {}, clk.now()).code, "STUDIO_STALE");
  assert.equal(reg.gate(A, "stud-1", "get_tree", {}, clk.now(), { hasInFlight: () => true }).ok, true);
});

test("C5: after a session's stop, x-studio-play: 1 is ignored until a 0 or 5 s; ownerless play is taken by the next starter", () => {
  const { clk, reg } = sharedStudio();
  const st = reg.getStudio("stud-1");
  reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c1" });
  reg.settlePlay("stud-1", "c1", "ok", clk.now());
  assert.equal(reg.gate(A, "stud-1", "__stop_play", {}, clk.now()).ok, true);
  assert.equal(st.play, null);
  reg.reconcilePlay("stud-1", "1", clk.now() + 1_000); // Studio still tearing the test down
  assert.equal(st.play, null, "a late 1 does not re-create an ownerless play");
  const b = reg.gate(B, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now() + 1_500, { cmdId: "c2" });
  assert.equal(b.playSet, true);
  assert.equal(st.play.sessionId, B);
  assert.equal(reg.gate(A, "stud-1", "__stop_play", {}, clk.now() + 1_600).code, "PLAYTEST_OWNED");

  // a 0 ends the grace; 5 s end it too
  reg.gate(B, "stud-1", "__stop_play", {}, clk.now() + 2_000);
  reg.reconcilePlay("stud-1", "0", clk.now() + 2_100);
  reg.reconcilePlay("stud-1", "1", clk.now() + 2_200);
  assert.equal(st.play.sessionId, null, "after a 0, a 1 is a new (user) test");
  st.play = null;
  reg.gate(B, "stud-1", "__stop_play", {}, clk.now() + 3_000);
  reg.reconcilePlay("stud-1", "1", clk.now() + 3_000 + DEFAULT_THRESHOLDS.PLAY_STOP_GRACE_MS);
  assert.equal(st.play.sessionId, null, "5 s after the stop a 1 counts again");

  // ownerless play (the user pressed Play): the next session's start/run takes it
  const run = reg.gate(A, "stud-1", "run_script_in_play_mode", {}, clk.now() + 9_000, { cmdId: "c3" });
  assert.equal(run.playSet, true);
  assert.equal(st.play.sessionId, A);
  reg.settlePlay("stud-1", "c3", "fail", clk.now() + 9_100);
  assert.equal(st.play.sessionId, null, "a failed take restores the ownerless play");
});

test("B7: a lease below blocks mesh restore force/no paths and ui theme writes", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(A, "stud-1", ["Workspace.House"], "", clk.now());
  assert.equal(reg.gate(B, "stud-1", "mesh_restore", { force: true }, clk.now()).code, "LEASED");
  assert.equal(reg.gate(B, "stud-1", "mesh_restore", {}, clk.now()).code, "LEASED");
  assert.equal(reg.gate(B, "stud-1", "mesh_restore", { paths: ["Workspace.Rock"] }, clk.now()).ok, true);
  reg.acquireLeases(A, "stud-1", ["StarterGui.HUD"], "", clk.now());
  assert.equal(reg.gate(B, "stud-1", "ui_theme", { theme: { Primary: "#ff0000" } }, clk.now()).code, "LEASED");
  assert.equal(reg.gate(B, "stud-1", "ui_theme", {}, clk.now()).ok, true, "reading the theme is not blocked");
});

test("play: one owner; another's start/run/stop refused; holder's stop clears; others' writes get PLAYTEST_RUNNING", () => {
  const { clk, reg } = sharedStudio();
  const start = reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c1" });
  assert.equal(start.playSet, true);
  reg.settlePlay("stud-1", "c1", "ok", clk.now());

  for (const [type, payload] of [["start_stop_play", { mode: "start_play" }], ["run_script_in_play_mode", {}],
    ["start_stop_play", { mode: "stop" }], ["__stop_play", {}]]) {
    const r = reg.gate(B, "stud-1", type, payload, clk.now());
    assert.equal(r.code, "PLAYTEST_OWNED", type);
    assert.deepEqual(r.held_by, { label: "HUD UI", tag: "aaaaaa" });
  }
  const w = reg.gate(B, "stud-1", ...write("Workspace.Map"), clk.now());
  assert.ok(w.notices.some((n) => n.startsWith("PLAYTEST_RUNNING: HUD UI #aaaaaa")));

  assert.equal(reg.gate(A, "stud-1", "__stop_play", {}, clk.now()).ok, true); // control-path stop by the holder
  assert.equal(reg.getStudio("stud-1").play, null);
  assert.equal(reg.gate(B, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c2" }).playSet, true);
});

test("play rollback: a failed start restores the previous state; a run clears on its result; delivered timeout keeps it", () => {
  const { clk, reg } = sharedStudio();
  reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c1" });
  reg.settlePlay("stud-1", "c1", "fail", clk.now());
  assert.equal(reg.getStudio("stud-1").play, null);

  reg.gate(A, "stud-1", "run_script_in_play_mode", {}, clk.now(), { cmdId: "c2" });
  assert.equal(reg.getStudio("stud-1").play.kind, "run");
  reg.settlePlay("stud-1", "c2", "ok", clk.now());
  assert.equal(reg.getStudio("stud-1").play, null);

  reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c3" });
  reg.settlePlay("stud-1", "c3", "timeout", clk.now());
  assert.equal(reg.getStudio("stud-1").play.sessionId, A);
  clk.adv(3_001);
  reg.reconcilePlay("stud-1", "0", clk.now());
  assert.equal(reg.getStudio("stud-1").play, null);

  // fan-out never carries play or undo
  assert.equal(reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { fanout: true }).code, "FANOUT_NOT_ALLOWED");
  assert.equal(reg.gate(A, "stud-1", "undo", {}, clk.now(), { fanout: true }).code, "FANOUT_NOT_ALLOWED");
});

test("play reconciliation: header 1 records a user test; 0 clears after 3 s, not while a start is pending; 15 min backstop without header", () => {
  const { clk, reg } = sharedStudio();
  const st = reg.getStudio("stud-1");
  reg.reconcilePlay("stud-1", "1", clk.now());
  assert.equal(st.play.sessionId, null);
  // owner unknown: nobody gets PLAYTEST_OWNED
  assert.equal(reg.gate(B, "stud-1", "run_script_in_play_mode", {}, clk.now()).ok, true);
  reg.reconcilePlay("stud-1", "0", clk.now() + 1_000);
  assert.ok(st.play, "within 3 s of since");
  reg.reconcilePlay("stud-1", "0", clk.now() + 3_001);
  assert.equal(st.play, null);

  reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c1" });
  reg.reconcilePlay("stud-1", "0", clk.now() + 10_000); // the start is still queued
  assert.equal(st.play.sessionId, A);

  const clk2 = makeClock();
  const old = createRegistry({ now: clk2.now });
  old.upsertStudio({ studioId: "s", label: "S", connId: 1 }, clk2.now());
  old.upsertSession({ sessionId: A, pid: 1 }, clk2.now());
  old.pair(A, "s", clk2.now());
  old.gate(A, "s", "start_stop_play", { mode: "start_play" }, clk2.now(), { cmdId: "c1" });
  old.settlePlay("s", "c1", "ok", clk2.now());
  assert.equal(old.snapshot(clk2.now()).studios[0].play.held_by.tag, "aaaaaa");
  clk2.t += DEFAULT_THRESHOLDS.PLAY_BACKSTOP_MS;
  assert.equal(old.snapshot(clk2.now()).studios[0].play, null);
});

test("snapshot carries owner, members, leases, play, shared and session tag/joinedStudioId", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(B, "stud-1", ["Workspace.Map"], "map", clk.now());
  const snap = reg.snapshot(clk.now());
  const st = snap.studios[0];
  assert.deepEqual(st.owner, { label: "HUD UI", tag: "aaaaaa" });
  assert.equal(st.members[0].label, "Map");
  assert.equal(st.leases[0].path, "Workspace.Map");
  assert.equal(st.shared, true);
  assert.equal(st.play, null);
  const b = snap.sessions.find((s) => s.sessionId === B);
  assert.equal(b.tag, "bbbbbb");
  assert.equal(b.joinedStudioId, "stud-1");
});

test("G3: a returning studio id restores roles only for live sessions; auto-pair treats a non-live owner as none", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: A, label: "Old", pid: 1 }, clk.now());
  assert.ok(reg.maybeAutoPair(clk.now()));
  clk.t += DEFAULT_THRESHOLDS.STUDIO_DROP_MS + 1; // A's session dies with Studio closed
  reg.tick(clk.now());
  assert.equal(reg.getStudio("stud-1"), null);
  assert.equal(reg.getSession(A).state, "stale");
  reg.upsertSession({ sessionId: B, label: "New", pid: 2 }, clk.now());
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 2 }, clk.now()); // Studio is back
  const st = reg.getStudio("stud-1");
  assert.notEqual(st.pairedSessionId, A, "the dead session gets no pair back");
  const p = reg.maybeAutoPair(clk.now());
  assert.equal(p && p.sessionId, B, "1x1 auto-pair is not blocked");

  // an owner that went non-live while its studio stayed: the lone live session auto-pairs, the old one leaves
  const clk2 = makeClock();
  const r2 = createRegistry({ now: clk2.now });
  r2.upsertStudio({ studioId: "s", label: "S", connId: 1 }, clk2.now());
  r2.upsertSession({ sessionId: A, label: "Old", pid: 1 }, clk2.now());
  r2.maybeAutoPair(clk2.now());
  clk2.t += DEFAULT_THRESHOLDS.SESSION_STALE_MS + 1;
  r2.touchStudio("s", clk2.now());
  r2.upsertSession({ sessionId: B, label: "New", pid: 2 }, clk2.now());
  assert.equal(r2.maybeAutoPair(clk2.now()).sessionId, B);
  assert.equal(r2.getStudio("s").members.has(A), false);
  assert.equal(r2.getSession(A).pairedStudioId, null);
  assert.match(r2.drainNotices(A).find((n) => n.code === "PAIR_TAKEN").message, /New #bbbbbb now owns S \(auto-paired/);
});

test("G2/K2: a replayed join never becomes owner; the former owner's replayed attach takes the slot", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: B, label: "Map", pid: 2 }, clk.now()); // the member is back first
  const j = reg.join(B, "stud-1", clk.now(), { replay: true });
  assert.equal(j.role, "member");
  assert.equal(j.owner, null);
  const st = reg.getStudio("stud-1");
  assert.equal(st.pairedSessionId, null, "the owner slot stays empty");
  assert.equal(reg.getSession(B).joinedStudioId, "stud-1");
  assert.equal(reg.maybeAutoPair(clk.now()), null, "auto-pair waits for the former owner too");
  assert.equal(reg.resolveTarget(B, undefined, clk.now()).via, "join");
  reg.upsertSession({ sessionId: A, label: "HUD UI", pid: 1 }, clk.now());
  assert.equal(reg.attach(A, "stud-1", undefined, clk.now(), { replay: true }).ok, true);
  assert.equal(st.pairedSessionId, A);
  assert.equal(st.members.has(B), true);
  // a plain join of an owner-less studio still makes you the owner
  reg.upsertStudio({ studioId: "stud-2", label: "Other", connId: 2 }, clk.now());
  assert.equal(reg.join(C, "stud-2", clk.now()).role, "owner");
});

test("G2/K2: the member gives up an auto-pair the new broker made at its register; a replayed attach takes back an auto-pair", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: B, label: "Map", pid: 2 }, clk.now());
  assert.equal(reg.maybeAutoPair(clk.now()).sessionId, B); // register on the new broker auto-pairs it
  const j = reg.join(B, "stud-1", clk.now(), { replay: true });
  assert.equal(j.role, "member");
  assert.equal(reg.getStudio("stud-1").pairedSessionId, null);
  assert.equal(reg.getSession(B).pairedStudioId, null);
  assert.equal(reg.maybeAutoPair(clk.now()), null);

  // a session auto-paired with nothing to replay does not keep the former owner
  // from its replayed attach
  const clk2 = makeClock();
  const r2 = createRegistry({ now: clk2.now });
  r2.upsertStudio({ studioId: "s", label: "S", connId: 1 }, clk2.now());
  r2.upsertSession({ sessionId: B, label: "Map", pid: 2 }, clk2.now());
  r2.maybeAutoPair(clk2.now());
  r2.upsertSession({ sessionId: A, label: "HUD UI", pid: 1 }, clk2.now());
  assert.equal(r2.attach(A, "s", undefined, clk2.now()).code, "STUDIO_BUSY", "a plain attach still respects a live owner");
  assert.equal(r2.attach(A, "s", undefined, clk2.now(), { replay: true }).ok, true);
  assert.equal(r2.getStudio("s").pairedSessionId, A);
  assert.equal(r2.getStudio("s").members.get(B).origin, "demoted");
  assert.match(r2.drainNotices(B).find((n) => n.code === "PAIR_TAKEN").message,
    /^HUD UI #aaaaaa now owns S \(studio attach, restoring its Studio after a broker restart\); you stay in it as a member$/);
  // a manual (non-auto) owner is never taken by a replay
  r2.upsertSession({ sessionId: C, label: "Third", pid: 3 }, clk2.now());
  assert.equal(r2.attach(C, "s", undefined, clk2.now(), { replay: true }).code, "STUDIO_BUSY");
});

test("G9/K2: was_shared on a replayed join or attach keeps the shared linger", () => {
  const clk = makeClock();
  const reg = createRegistry({ now: clk.now });
  reg.upsertStudio({ studioId: "stud-1", label: "Game", connId: 1 }, clk.now());
  reg.upsertSession({ sessionId: A, label: "HUD UI", pid: 1 }, clk.now());
  reg.upsertSession({ sessionId: B, label: "Map", pid: 2 }, clk.now());
  assert.equal(reg.attach(A, "stud-1", undefined, clk.now(), { replay: true, wasShared: true }).ok, true);
  assert.equal(reg.isShared("stud-1", clk.now()), true, "alone, but it was shared before the restart");
  clk.t += DEFAULT_THRESHOLDS.SHARED_LINGER_MS - 1;
  reg.touchStudio("stud-1", clk.now()); reg.touchSession(A, clk.now()); reg.touchSession(B, clk.now());
  assert.equal(reg.isShared("stud-1", clk.now()), true);
  clk.t += 1;
  assert.equal(reg.isShared("stud-1", clk.now()), false);

  reg.upsertStudio({ studioId: "stud-2", label: "Other", connId: 2 }, clk.now());
  reg.upsertStudio({ studioId: "stud-3", label: "Third", connId: 3 }, clk.now());
  assert.equal(reg.join(B, "stud-2", clk.now(), { replay: true }).shared, false, "no was_shared: no linger");
  assert.equal(reg.join(B, "stud-3", clk.now(), { replay: true, wasShared: true }).shared, true);
});

test("G4/K1: leasesOfSession marks each lease live (holder live and not idle)", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(B, "stud-1", ["Workspace.Map"], "map", clk.now());
  assert.deepEqual(reg.leasesOfSession(B, clk.now()), [{ studio_id: "stud-1", path: "Workspace.Map", note: "map", live: true }]);
  clk.adv(DEFAULT_THRESHOLDS.LEASE_IDLE_MS);
  assert.deepEqual(reg.leasesOfSession(B, clk.now()), [{ studio_id: "stud-1", path: "Workspace.Map", note: "map", live: false }]);
});

test("G12/K3: play_act (give_tool, fire_remote, humanoid_move, console clear) is refused for a non-holder, passes otherwise with no notice", () => {
  const { clk, reg } = sharedStudio();
  reg.acquireLeases(A, "stud-1", ["game"], "", clk.now()); // a whole-place lease never blocks a play act
  const acts = [["give_tool", { tool: "ServerStorage.Sword" }], ["fire_remote", { remote: "ReplicatedStorage.Buy" }],
    ["humanoid_move", { direction: [1, 0, 0] }], ["get_console_output", { clear: true }]];
  for (const [type, payload] of acts) {
    const r = reg.gate(B, "stud-1", type, payload, clk.now());
    assert.equal(r.ok, true, type);
    assert.equal(r.effect, "play_act", type);
    assert.deepEqual(r.notices, [], type);
  }
  reg.gate(A, "stud-1", "start_stop_play", { mode: "start_play" }, clk.now(), { cmdId: "c1" });
  reg.settlePlay("stud-1", "c1", "ok", clk.now());
  for (const [type, payload] of acts) {
    assert.equal(reg.gate(B, "stud-1", type, payload, clk.now()).code, "PLAYTEST_OWNED", type);
    const own = reg.gate(A, "stud-1", type, payload, clk.now());
    assert.equal(own.ok, true, type);
    assert.deepEqual(own.notices, [], type);
  }
  // reads stay reads
  assert.equal(reg.gate(B, "stud-1", "get_console_output", {}, clk.now()).effect, "read");
  assert.equal(reg.gate(B, "stud-1", "get_player_info", {}, clk.now()).effect, "read");
  // not refused for fan-out
  assert.notEqual(reg.gate(A, "stud-1", "give_tool", {}, clk.now(), { fanout: true }).code, "FANOUT_NOT_ALLOWED");
});
