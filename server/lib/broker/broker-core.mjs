/**
 * server/lib/broker/broker-core.mjs
 * The Broker's own HTTP server: §4 endpoints on 127.0.0.1, assembled from the
 * extracted http-bridge helpers around an injected (Task 2) registry + a
 * per-studio command/control CommandQueue + a broker-global inFlight Map.
 * Pure node builtins + lib helpers; NO MCP SDK. The /studio/* contract mirrors
 * the legacy /poll,/result wire shape ({ id, type, payload }).
 *
 * Consumes from server/lib/broker/http-bridge.mjs (Task 1):
 *   - hostAllowed(hostHeader, hosts)  (NOTE: takes the Host *string*, not req)
 *   - makeHostSet(host, port)
 *   - redactHeaders(headers)
 *   - readBody(req, res, onComplete, { maxBodyBytes, bodyTimeoutMs })
 *   - attachClientError(httpServer)
 *   - createCommandQueue({ onDeliver }) -> { pending, waiters, deliverOrQueue, removePending, parkWaiter, take, delivered }
 * The injected registry (Task 2) owns ALL pairing/claim/resolution logic.
 */
import http from "node:http";
import { randomUUID } from "node:crypto";
import {
  hostAllowed,
  makeHostSet,
  redactHeaders,
  readBody,
  attachClientError,
  createCommandQueue,
} from "./http-bridge.mjs";
import { classify } from "./effects.mjs";
import { NO_PLAY_COPY, PLAY_REQUIRED, PLAY_SIDE, TEST_LOG_WAIT_MS, VIA_SERVER, WHILE_PLAYING, asEditLog, editFallback, isPlaySide, sideFrom } from "./play-route.mjs";

// ── Constants (spec §3.6 authoritative table) ──
const QUEUE_GRACE_MS = 120_000; // queue-wait budget on top of the call's own timeout (Shared Studio D6)
const LATE_RESULT_MS = 35_000;  // a delivered command that timed out is kept this long for its late result
const SWEEP_MS = 5_000;         // registry tick while listening (the in-proc broker has no reaper loop)
const JOURNAL_CAP = 200;
const NOTICE_LINES = 5;
const PLUGIN_STALE_MS = 12_000;
const DRAIN_CEILING_MS = 60_000;
const POLL_TIMEOUT_MS = 10_000;
const CONTROL_POLL_TIMEOUT_MS = 10_000;
const CONTESTED_WINDOW_MS = 3_000; // two distinct connIds within this → contested
const REASSIGN_COOLDOWN_MS = 30_000; // contested self-heal: one reassign per episode (§5)
const PROTO = 1;
const FEATURES = Object.freeze(["shared-studio"]);
const LEGACY_STUDIO_ID = "legacy:default";
const LEGACY_SESSION_ID = "session:legacy";
const ID_RE = /^[0-9a-fA-F:\-]{8,64}$/;

// Whether a local process still runs (EPERM: it runs under another user).
function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

export function createBrokerCore({
  registry,
  now = Date.now,
  authToken = "",
  brandPrefix = "[gaxia-rbx-tools]",
  idleReapMs = 90_000,
  maxBodyBytes = 8 * 1024 * 1024,
  bodyTimeoutMs = 30_000,
  pidAlive = processAlive,
  queueGraceMs = QUEUE_GRACE_MS,
  lateResultMs = LATE_RESULT_MS,
  testLogWaitMs = TEST_LOG_WAIT_MS,
  sweepMs = SWEEP_MS,
  logRequests = true, // a line per request (not /health); the companion's broker keeps quiet
} = {}) {
  if (!registry) throw new TypeError("createBrokerCore requires a registry");
  const brokerId = randomUUID();
  let draining = false;
  let drainSince = 0;
  let idleSince = 0;
  let connSeq = 0;

  // broker-global in-flight: id -> { resolve, timeout, studioId, sessionId, type,
  // effect, paths, enqueuedAt, deliveredAt, timeoutMs, playSet, orphaned, timedOut }.
  // Queued commands are in it too (deliveredAt null). A delivered command that
  // timed out stays (timedOut) until its late result or lateResultMs.
  const inFlight = new Map();
  // per-studio command + control queues, keyed by studioId
  const cmdQueues = new Map();
  const ctrlQueues = new Map();
  // recent connIds per studioId, for contested detection: id -> Map<connId, ts>
  const recentConns = new Map();
  // contested self-heal: last auto-__assign_studio_id per studioId (cooldown guard)
  const reassignAt = new Map();
  // the local port each studio's command and control loops polled from last: id -> { command, control }.
  // The companion finds the window's process by it.
  const pollPorts = new Map();
  // what sessions did in each studio: id -> { sessions: Set of those that sent a command, changed }
  const usage = new Map();
  // per-studio journal of finished non-read commands: id -> { entries[] } (D8).
  // seq is broker-wide and never reset, so cursors stay valid when a journal is dropped.
  const journals = new Map();
  let journalSeq = 0;

  function cmdQueue(studioId) {
    let q = cmdQueues.get(studioId);
    if (!q) { q = createCommandQueue({ onDeliver: onDelivered }); cmdQueues.set(studioId, q); }
    return q;
  }
  function ctrlQueue(studioId) {
    let q = ctrlQueues.get(studioId);
    if (!q) { q = createCommandQueue(); ctrlQueues.set(studioId, q); }
    return q;
  }
  // Delivered commands only: a queued one does not keep a studio alive.
  function countInFlight(studioId) {
    let n = 0;
    for (const v of inFlight.values()) if (v.studioId === studioId && v.deliveredAt != null) n++;
    return n;
  }
  function hasInFlight(studioId) { return countInFlight(studioId) > 0; }

  // The queue-wait timer gives way to the call's own timeout once the plugin has the command.
  function onDelivered(cmd) {
    const e = inFlight.get(cmd.id);
    if (!e || e.deliveredAt != null) return;
    clearTimeout(e.timeout);
    e.deliveredAt = now();
    e.timeout = setTimeout(() => {
      if (inFlight.get(cmd.id) !== e) return;
      // The plugin may still finish it: keep the entry (who shows it, the studio
      // stays live) until the late result, else journal it as outcome unknown.
      e.timedOut = true;
      e.timeout = setTimeout(() => {
        if (inFlight.get(cmd.id) !== e) return;
        inFlight.delete(cmd.id);
        record(e, null);
      }, lateResultMs);
      e.timeout.unref?.();
      if (e.playSet) registry.settlePlay(e.studioId, cmd.id, "timeout", now());
      e.resolve({
        error: `timeout after ${e.timeoutMs}ms: ${e.type} reached Studio and may still finish; check studio who / explore before retrying`,
        code: "TIMEOUT", delivered: true,
      });
    }, e.timeoutMs);
  }

  // The oldest delivered command of a studio, for QUEUE_TIMEOUT and who.
  function runningOn(studioId, t) {
    const out = [];
    for (const e of inFlight.values()) {
      if (e.studioId !== studioId || e.deliveredAt == null) continue;
      out.push({ type: e.type, session: e.sessionId ? registry.who(e.sessionId) : null, running_ms: t - e.deliveredAt, ...(e.timedOut ? { timed_out: true } : {}) });
    }
    return out.sort((a, b) => b.running_ms - a.running_ms);
  }

  // ── journal + D8 notices ──
  // ok: true, false, or null (timed out and no result came: outcome unknown).
  function record(e, ok) {
    if (!e.sessionId || !e.effect || e.effect === "read") return;
    syncCursors(); // a role gained since the last entry starts before this one
    let j = journals.get(e.studioId);
    if (!j) { j = { entries: [] }; journals.set(e.studioId, j); }
    const w = registry.who(e.sessionId);
    j.entries.push({ seq: ++journalSeq, t: now(), session: { id: e.sessionId, label: w.label, tag: w.tag }, type: e.type, effect: e.effect, paths: e.paths, ok });
    if (j.entries.length > JOURNAL_CAP) j.entries.shift();
  }
  const journalHead = () => journalSeq;
  function ensureCursor(sessionId, studioId) {
    const s = registry.getSession(sessionId);
    if (s && s.cursor && !s.cursor.has(studioId)) s.cursor.set(studioId, journalHead());
  }
  // A session's cursor in a studio starts when it gains a role there (pair,
  // attach, auto-pair, panel pair, join). Roles change only inside the registry
  // and the journal grows only in record(), so seeding missing cursors right
  // before each entry is the same as seeding them at the role change.
  function syncCursors() {
    for (const { sessionId, studioId } of registry.roleHolders()) ensureCursor(sessionId, studioId);
  }
  const othersSince = (sessionId, studioId, seq) =>
    (journals.get(studioId)?.entries || []).filter((x) => x.seq > seq && x.session.id !== sessionId);
  const outcomeNote = (ok) => (ok === null ? " (outcome unknown)" : ok ? "" : " (failed)");
  const journalLine = (x) =>
    `${x.session.label} #${x.session.tag} ${x.type}${x.paths.length ? ` ${x.paths.slice(0, 3).join(", ")}` : ""}${outcomeNote(x.ok)}`;
  // What other sessions finished since this session's cursor; advances the cursor.
  function journalNotices(sessionId, studioId, t) {
    const s = registry.getSession(sessionId);
    if (!s || !s.cursor) return [];
    const cur = s.cursor.get(studioId);
    s.cursor.set(studioId, journalHead());
    if (cur === undefined || !registry.isShared(studioId, t)) return [];
    const fresh = othersSince(sessionId, studioId, cur);
    const lines = fresh.slice(-NOTICE_LINES).map(journalLine);
    if (fresh.length > NOTICE_LINES) lines.push(`and ${fresh.length - NOTICE_LINES} more (studio who)`);
    return lines;
  }
  // Gate notes + D8 lines go on a plain-object result as broker_notice.
  function decorate(result, sessionId, studioId, notes) {
    const lines = [...notes, ...(sessionId ? journalNotices(sessionId, studioId, now()) : [])];
    if (lines.length && result && typeof result === "object" && !Array.isArray(result) && !("broker_notice" in result))
      result.broker_notice = lines;
    return result;
  }
  function sessionEnvelope(sessionId, studioId, t) {
    const w = registry.who(sessionId);
    return { id: sessionId, label: w.label, tag: w.tag, shared: registry.isShared(studioId, t) };
  }
  // "Already in play mode (or failed to start)" is a start that did not take.
  function playFailed(r) {
    if (!r || typeof r !== "object") return true;
    if (r.error) return true;
    const text = typeof r.result === "string" ? r.result : typeof r.text === "string" ? r.text : "";
    return /^Already in (play|run server) mode/.test(text);
  }

  // ── logging / responses (§2.8: redactHeaders on EVERY new endpoint's log) ──
  function logLine(req) {
    console.error(`${brandPrefix} ${req.method} ${req.url} ${JSON.stringify(redactHeaders(req.headers))}`);
  }
  function sendJson(res, code, obj) {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  }
  function readJson(req, res, cb) {
    readBody(req, res, (body) => {
      let parsed;
      try { parsed = JSON.parse(body || "{}"); }
      catch { return sendJson(res, 400, { error: "bad request", code: "BAD_REQUEST" }); }
      cb(parsed);
    }, { maxBodyBytes, bodyTimeoutMs });
  }

  // ── broker token gate (§2.7): everything except /health is guarded ──
  // NOTE: Task 1's exported tokenGuarded() covers only the LEGACY set
  // (/poll,/submit,/result/*). The broker guards the full §4 surface, so the
  // gate is implemented here: /studio/*, /session/*, /fe/*, and the legacy
  // aliases /poll + /result/* are guarded; /health is always open.
  function brokerTokenGuarded(p) {
    if (p === "/health") return false;
    return (
      p.startsWith("/studio/") ||
      p.startsWith("/companion/") ||
      p.startsWith("/session/") ||
      p.startsWith("/fe/") ||
      p === "/poll" ||
      p.startsWith("/result/")
    );
  }

  // ── companion mailbox: its last report, and the panel's requests waiting for it ──
  const COMPANION_STATES = new Set(["unpaired", "pairing", "connecting", "connected", "revoked", "offline"]);
  const COMPANION_ACTIONS = new Set(["pair", "cancel", "unpair"]);
  const COMPANION_FRESH_MS = 10_000;
  const COMPANION_MAX_REQUESTS = 10;
  const COMPANION_TEXT_MAX = 300;
  let companionReport = null;
  let companionSeenAt = 0;
  let companionRequests = [];
  const companionRunning = () => companionReport !== null && now() - companionSeenAt < COMPANION_FRESH_MS;
  // A companion POST comes from the Studio plugin or the companion, never a web page:
  // Roblox HttpService and Node send no Origin, and both send application/json. A
  // browser can't send that content type cross-site without a preflight, which this
  // server never answers. Checked whether or not a token is set (a tokenless broker
  // would otherwise let any page pair the companion with its own server).
  function fromWebPage(req) {
    if (req.headers.origin !== undefined) return true;
    const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    return type !== "application/json";
  }

  // ── the companion's questions about the open Studios (companion/windows.mjs) ──
  function companionStudios(t) {
    for (const kept of [pollPorts, usage]) for (const id of kept.keys()) if (!registry.getStudio(id)) kept.delete(id);
    const { studios, sessions, pairs } = registry.snapshot(t);
    const live = new Set(sessions.filter((s) => s.live).map((s) => s.sessionId));
    const roles = registry.roleHolders();
    // An idle session is paired with the only Studio by itself: that isn't working in it.
    const onlyPaired = (sessionId, studioId) => !usage.get(studioId)?.sessions.has(sessionId)
      && pairs.some((p) => p.sessionId === sessionId && p.studioId === studioId && p.origin === "auto");
    return studios.filter((s) => !isPlaySide(registry.getStudio(s.studioId).side)).map((s) => ({
      studio_id: s.studioId, label: s.label, place_id: s.placeId, live: s.live,
      ports: Object.values(pollPorts.get(s.studioId) ?? {}),
      sessions: roles.filter((r) => r.studioId === s.studioId && live.has(r.sessionId) && !onlyPaired(r.sessionId, s.studioId))
        .map((r) => ({ session_id: r.sessionId, ...registry.who(r.sessionId) })),
    }));
  }

  // Anything to undo, or a script open in an editor tab (typing there may have no undo step).
  const UNSAVED_CODE = `local open = false
for _, document in game:GetService("ScriptEditorService"):GetScriptDocuments() do
	if not document:IsCommandBar() then open = true end
end
local undo = game:GetService("ChangeHistoryService"):GetCanUndo()
return open or undo`;
  const UNSAVED_WAIT_MS = 8_000;

  /** Whether the window may hold unsaved work; null when it doesn't say. */
  async function mayBeUnsaved(studioId) {
    if (usage.get(studioId)?.changed) return true; // a write can run without an undo step
    const answer = await enqueueToStudio({ id: studioId, queue: cmdQueue(studioId) }, "run_luau", { code: UNSAVED_CODE }, UNSAVED_WAIT_MS, { effect: "read", noGrace: true });
    return answer?.ok === true && typeof answer.return_value === "boolean" ? answer.return_value : null;
  }

  // ── long-poll parking built from Task 1's parkWaiter + a manual timer ──
  // (Task 1's createCommandQueue exposes parkWaiter, not a high-level park().)
  // onSettle (optional) runs exactly once when the poll resolves (delivery,
  // timeout, or client drop) — used to release a command-poll's active connId.
  function parkPoll(queue, req, res, timeoutMs, onSettle) {
    let sent = false;
    let unpark;
    const settle = () => { if (onSettle) { const f = onSettle; onSettle = null; f(); } };
    const timer = setTimeout(() => {
      if (sent) return;
      sent = true;
      if (unpark) unpark();
      settle();
      sendJson(res, 200, {});
    }, timeoutMs);
    const waiter = (cmd) => {
      if (sent) return false;
      sent = true;
      clearTimeout(timer);
      settle();
      sendJson(res, 200, cmd);
      return true;
    };
    // parkWaiter's onAbandon fires on client drop: clear the timer AND settle.
    unpark = queue.parkWaiter(waiter, req, () => { clearTimeout(timer); settle(); });
  }

  // ── connId / contested bookkeeping (§2.6) ──
  // Concurrency detection by OVERLAPPING command-poll timing, not socket identity
  // (spec §2.6 + edges #8/#9/#13). A connId is "active" only while its command
  // poll is currently parked/in-flight; two distinct connIds whose command polls
  // overlap → contested. A reopened window (sequential, prior poll already
  // returned) never overlaps → NOT contested. A stale entry past the window is
  // swept so a wedged poll cannot pin `contested` forever.
  function recomputeContested(studioId) {
    const m = recentConns.get(studioId);
    const t = now();
    if (m) for (const [c, ts] of m) if (t - ts > CONTESTED_WINDOW_MS) m.delete(c);
    const contested = !!m && m.size >= 2;
    // Task 2's registry has no markContested(); the studio record carries a
    // `contested` field — set it directly through getStudio().
    const st = registry.getStudio(studioId);
    if (st) st.contested = contested;
    return contested;
  }
  // Register connId as an active command poll; returns contested state now.
  function noteConn(studioId, connId) {
    let m = recentConns.get(studioId);
    if (!m) { m = new Map(); recentConns.set(studioId, m); }
    m.set(connId, now());
    return recomputeContested(studioId);
  }
  // Release a command poll's connId when it settles; re-evaluates contested.
  function releaseConn(studioId, connId) {
    const m = recentConns.get(studioId);
    if (m) m.delete(connId);
    recomputeContested(studioId);
  }

  // §5 of BUGREPORT-multistudio-concurrent-routing: contention was detected but
  // never RESOLVED — __assign_studio_id existed only in tests. The plugin's
  // control loop already handles it (validate → re-register under a fresh id),
  // so the broker hands ONE window a fresh id; it re-appears as a separate
  // studio and the pair auto-pairs. Guards: (1) once per episode via cooldown,
  // (2) fresh 32-hex id passes ID_RE + plugin validation, (3) legacy id exempt
  // (header-less polls carry no per-window identity to reassign).
  function maybeReassign(studioId, t) {
    if (studioId === LEGACY_STUDIO_ID) return null;
    const last = reassignAt.get(studioId) || 0;
    if (t - last < REASSIGN_COOLDOWN_MS) return null;
    reassignAt.set(studioId, t);
    const fresh = randomUUID().replace(/-/g, "");
    enqueueControl(studioId, "__assign_studio_id", { studio_id: fresh });
    registry.resetStudio(studioId, t);
    journals.delete(studioId);
    return fresh;
  }

  // ── enqueue (§4.3; Shared Studio §4) ──
  // Two timers: queue wait (timeoutMs + queueGraceMs) -> QUEUE_TIMEOUT delivered:false,
  // then from delivery timeoutMs -> TIMEOUT delivered:true (see onDelivered).
  // meta: { id, sessionId, effect, paths, playSet, noGrace }. Returns { id, promise }.
  function enqueue(studio, type, payload, timeoutMs, meta = {}) {
    const id = meta.id || randomUUID();
    const t = now();
    const cmd = { id, type, payload };
    if (meta.sessionId) {
      cmd.session = sessionEnvelope(meta.sessionId, studio.id, t);
      const used = usage.get(studio.id) ?? { sessions: new Set(), changed: false };
      used.sessions.add(meta.sessionId);
      if (meta.effect !== "read") used.changed = true;
      usage.set(studio.id, used);
    }
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    const e = {
      resolve, timeout: null, studioId: studio.id, sessionId: meta.sessionId || null, type,
      effect: meta.effect || null, paths: meta.paths || [], enqueuedAt: t, deliveredAt: null,
      timeoutMs, playSet: !!meta.playSet,
    };
    // The queue grace is for a live Studio busy with others' commands; one that
    // does not poll gets only the call's own timeout.
    const st = registry.getStudio(studio.id);
    const live = !!st && (t - st.lastPollAt < PLUGIN_STALE_MS || hasInFlight(studio.id));
    const grace = live && !meta.noGrace ? queueGraceMs : 0;
    e.timeout = setTimeout(() => {
      if (inFlight.get(id) !== e) return;
      inFlight.delete(id);
      studio.queue.removePending(id);
      if (e.playSet) registry.settlePlay(studio.id, id, "fail", now());
      const busy = runningOn(studio.id, now())[0] || null;
      resolve({
        error: `${type} waited ${timeoutMs + grace}ms in the queue of studio ${studio.id} and never reached Studio`
          + (busy ? `; Studio is busy with ${busy.type}${busy.session ? ` from ${busy.session.label} #${busy.session.tag}` : ""} (${busy.running_ms}ms)` : "; is the plugin connected?")
          + ". Nothing ran, so it is safe to retry.",
        code: "QUEUE_TIMEOUT", delivered: false, busy_with: busy,
      });
    }, timeoutMs + grace);
    inFlight.set(id, e);
    studio.queue.deliverOrQueue(cmd);
    return { id, promise };
  }
  function enqueueToStudio(studio, type, payload, timeoutMs, meta) {
    return enqueue(studio, type, payload, timeoutMs, meta).promise;
  }
  function enqueueControl(studioId, type, payload, sessionId) {
    const id = randomUUID();
    const cmd = { id, type, payload };
    if (sessionId) cmd.session = sessionEnvelope(sessionId, studioId, now());
    ctrlQueue(studioId).deliverOrQueue(cmd);
    return id;
  }

  // ── fan-out (§6.5): target:"all" → Promise.all per live studio, never throws ──
  function liveStudioIds(t) {
    return registry.snapshot(t).studios
      .filter((s) => s.live || hasInFlight(s.studioId))
      .map((s) => s.studioId);
  }
  async function fanoutSubmit(type, payload, timeoutMs, t, sessionId) {
    const effect = classify(type, payload).effect;
    if ((effect.startsWith("play_") && effect !== "play_act") || effect === "undo")
      return { error: "FANOUT_NOT_ALLOWED", code: "FANOUT_NOT_ALLOWED", message: `${type} cannot go to every studio at once; pass one studio_target` };
    const ids = liveStudioIds(t);
    const results = await Promise.all(ids.map(async (sid) => {
      const st = registry.getStudio(sid);
      // §6.2: an exclusive claim rejects a non-holder's data command "incl. via
      // per-call target" — and target:"all" IS a per-call target. Apply the SAME
      // gate the non-fanout path runs (claim, leases, play); a studio it refuses
      // is reported (e.g. STUDIO_LOCKED, LEASED) and NOT enqueued.
      const id = randomUUID();
      const gate = registry.gate(sessionId, sid, type, payload, t, { hasInFlight, fanout: true, cmdId: id });
      if (gate && gate.error) return { studioId: sid, label: st ? st.label : null, result: gate };
      const studio = { id: sid, queue: cmdQueue(sid) };
      if (sessionId) ensureCursor(sessionId, sid);
      let result;
      try {
        result = await enqueueToStudio(studio, type, payload, timeoutMs,
          { id, sessionId, effect: gate.effect, paths: gate.paths, playSet: gate.playSet });
        result = decorate(result, sessionId, sid, gate.notices);
      } catch (e) { result = { error: String(e && e.message || e), code: "FANOUT_ERROR" }; }
      return { studioId: sid, label: st ? st.label : null, result };
    }));
    const failed = results.filter((r) => r.result && r.result.error).length;
    return { fanout: true, results, ok: results.length - failed, failed };
  }

  // ── status (§4.3.1: five legacy fields + additive pairing) ──
  function getStudioStatus(studioId, t) {
    const st = registry.getStudio(studioId);
    if (!st) {
      return { pluginConnected: false, msSinceLastPoll: null, queued: 0, inFlight: 0, ready: false, paired: false };
    }
    const q = cmdQueue(studioId);
    const since = st.lastPollAt ? t - st.lastPollAt : null;
    const inflight = countInFlight(studioId);
    const pluginConnected = (st.lastPollAt && since < PLUGIN_STALE_MS) || inflight > 0;
    return {
      pluginConnected,
      msSinceLastPoll: since,
      queued: q.pending.length,
      inFlight: inflight,
      ready: pluginConnected && q.pending.length === 0 && inflight === 0,
      paired: !!st.pairedSessionId,
      studio_id: studioId,
      studio_label: st.label,
    };
  }

  // GET /session/who: who works in the studio and what is going on; advances the caller's cursor.
  function whoView(sessionId, studioId, t) {
    const view = registry.studioView(studioId, sessionId, t);
    if (!view) return { error: "UNKNOWN_TARGET", code: "UNKNOWN_TARGET", message: `no studio ${studioId}` };
    const bySession = new Map();
    for (const cmd of cmdQueue(studioId).pending) {
      const key = cmd.session ? cmd.session.id : "";
      const row = bySession.get(key) || { label: cmd.session ? cmd.session.label : "(no session)", tag: cmd.session ? cmd.session.tag : "", pending: 0 };
      row.pending++;
      bySession.set(key, row);
    }
    ensureCursor(sessionId, studioId);
    const s = registry.getSession(sessionId);
    const cur = s && s.cursor ? s.cursor.get(studioId) ?? 0 : 0;
    const unseen = othersSince(sessionId, studioId, cur).length;
    if (s && s.cursor) s.cursor.set(studioId, journalHead());
    const recent = (journals.get(studioId)?.entries || []).slice(-10)
      .map((x) => ({ seq: x.seq, t: x.t, session: { label: x.session.label, tag: x.session.tag }, type: x.type, effect: x.effect, paths: x.paths, ok: x.ok }));
    return {
      ...view,
      leases: view.leases.map(({ path, held_by, note, idle_ms, live }) => ({ path, held_by, note, idle_ms, live })),
      queue: { by_session: [...bySession.values()] },
      in_flight: runningOn(studioId, t),
      recent, unseen,
    };
  }

  function getSnapshot() {
    return { brokerId, draining, ...registry.snapshot(now()) };
  }

  // ── sweep / idle (§3.6) ──
  // registry.tick plus forgetting the per-studio maps of dropped studios.
  function runTick(t) {
    const out = registry.tick(t, { hasInFlight });
    for (const id of out.droppedStudios) {
      cmdQueues.delete(id); ctrlQueues.delete(id); recentConns.delete(id); reassignAt.delete(id); journals.delete(id);
    }
    return out;
  }
  function sweep(t) {
    // Pass the in-flight keepalive so an in-flight studio is never dropped (§3.6).
    runTick(t);
    const snap = registry.snapshot(t);
    const liveStudios = snap.studios.filter((s) => s.live || hasInFlight(s.studioId));
    const liveSessions = snap.sessions.filter((s) => s.live);
    const idle = liveSessions.length === 0 && liveStudios.length === 0 && inFlight.size === 0;
    if (idle) { if (!idleSince) idleSince = t; }
    else idleSince = 0;
    const shouldReap = idle && !!idleSince && t - idleSince >= idleReapMs;
    return { idle, shouldReap };
  }

  function beginShutdown() {
    if (draining) return;
    draining = true;
    drainSince = now();
  }
  function drainExpired(t) { return draining && t - drainSince >= DRAIN_CEILING_MS; }

  // ── studio-plane helpers ──
  function studioIdFrom(req) {
    const raw = (req.headers["x-studio-id"] || "").toString();
    return ID_RE.test(raw) ? raw : LEGACY_STUDIO_ID;
  }
  function studioLabelFrom(req) {
    // x-studio-label capped 160 bytes pre-parse (§2.8); strip control chars,
    // truncate to 80. NOTE: written with proper escape sequences (never raw bytes).
    // Studio's HttpService rejects header values with non-ASCII bytes or "%", so
    // the plugin sends such a place name as hex UTF-8 in x-studio-label-hex. 640
    // hex chars (320 bytes) always hold the 80 kept chars; a sequence cut at the
    // cap decodes to U+FFFD, which is dropped.
    let raw = (req.headers["x-studio-label"] || "").toString().slice(0, 160);
    const hex = (req.headers["x-studio-label-hex"] || "").toString().slice(0, 640);
    if (/^(?:[0-9a-fA-F]{2})+$/.test(hex)) raw = Buffer.from(hex, "hex").toString("utf8").replace(/\uFFFD/g, "");
    return raw ? raw.replace(/[\x00-\x1F]/g, "").slice(0, 80) : undefined;
  }
  // x-studio-side / x-studio-parent (plugin 8.4+): which copy of the plugin polls, and its Edit window.
  function studioSideFrom(req) {
    const raw = req.headers["x-studio-side"];
    return raw === undefined ? undefined : sideFrom(raw);
  }
  function studioParentFrom(req) {
    const raw = (req.headers["x-studio-parent"] || "").toString();
    return ID_RE.test(raw) ? raw : undefined;
  }
  function studioPlaceIdFrom(req) {
    // game.PlaceId on command polls (0 = not saved to the cloud); absent = a control poll or an old plugin.
    const raw = (req.headers["x-studio-place-id"] || "").toString();
    const id = Number(raw);
    return /^\d+$/.test(raw) && Number.isSafeInteger(id) ? id : undefined;
  }

  function handleStudioPoll(req, res, isControl) {
    const t = now();
    const studioId = studioIdFrom(req);
    const connId = ++connSeq;
    const legacy = studioId === LEGACY_STUDIO_ID;
    registry.upsertStudio({ studioId, label: studioLabelFrom(req), placeId: studioPlaceIdFrom(req), connId, legacy,
      side: studioSideFrom(req), parentId: studioParentFrom(req) }, t);
    registry.touchStudio(studioId, t, connId);
    pollPorts.set(studioId, { ...pollPorts.get(studioId), [isControl ? "control" : "command"]: req.socket.remotePort });
    runTick(t);
    registry.maybeAutoPair(t);

    if (isControl) {
      // Control loop is never blocked by command handlers, and is NOT held by
      // contested/draining — it is the channel that delivers __assign_studio_id.
      // It also does NOT participate in contested detection (a single window
      // runs both a command loop AND a control loop; counting the control poll
      // would falsely mark every single-window studio contested).
      const cq = ctrlQueue(studioId);
      if (cq.pending.length > 0) { const cmd = cq.take(); sendJson(res, 200, cmd); cq.delivered(cmd); return; }
      return parkPoll(cq, req, res, CONTROL_POLL_TIMEOUT_MS);
    }

    // Play reconciliation (Shared Studio §3.3): x-studio-play rides command polls.
    const playHeader = req.headers["x-studio-play"];
    if (playHeader !== undefined) registry.reconcilePlay(studioId, String(playHeader).trim(), t);

    // Command poll: this connId is active for the life of the poll.
    const contested = noteConn(studioId, connId);

    if (contested) {
      // §2.6: hold while contested + §5 self-heal: hand one window a fresh id.
      maybeReassign(studioId, t);
      releaseConn(studioId, connId);
      return sendJson(res, 200, {});
    }
    if (draining) { releaseConn(studioId, connId); return sendJson(res, 200, {}); }   // §3.6: stop new dequeues

    const q = cmdQueue(studioId);
    if (q.pending.length > 0) {
      releaseConn(studioId, connId);
      const cmd = q.take();
      sendJson(res, 200, cmd);
      q.delivered(cmd);
      return;
    }
    return parkPoll(q, req, res, POLL_TIMEOUT_MS, () => releaseConn(studioId, connId));
  }

  function handleStudioResult(req, res, id) {
    readBody(req, res, (body) => {
      let parsed;
      try { parsed = JSON.parse(body || "{}"); }
      catch { parsed = { error: "invalid JSON from plugin" }; }
      const handler = inFlight.get(id);
      if (handler) {
        // owner-check: reject ONLY when this id maps to a DIFFERENT still-live
        // studio's command (a re-keyed/reassigned id whose studioId was updated
        // matches fine — §2.5/§4.3).
        const claimedBy = (req.headers["x-studio-id"] || "").toString();
        if (claimedBy && ID_RE.test(claimedBy) &&
            handler.studioId && claimedBy !== handler.studioId &&
            registry.getStudio(claimedBy)) {
          return sendJson(res, 200, { ok: true }); // not your command; ignore quietly
        }
        clearTimeout(handler.timeout);
        inFlight.delete(id);
        // A timed-out command's late result: its caller already has TIMEOUT; only the journal learns the outcome.
        if (handler.timedOut) console.error(`late result for ${id}, op completed plugin-side after its timeout`);
        const failed = !parsed || typeof parsed !== "object" || !!parsed.error || parsed.ok === false;
        // The plugin's own watchdog gave up on it (code TIMEOUT / timed_out): it may still have run.
        const unknown = !!parsed && typeof parsed === "object" && (parsed.timed_out === true || parsed.code === "TIMEOUT");
        if (handler.playSet) registry.settlePlay(handler.studioId, id, playFailed(parsed) ? "fail" : "ok", now());
        record(handler, unknown ? null : !failed);
        handler.resolve(parsed);
        return sendJson(res, 200, { ok: true });
      }
      // C1 late-result log preserved verbatim (verified http-bridge.mjs:157).
      console.error(`late result for ${id}, op may have completed plugin-side`);
      return sendJson(res, 200, { ok: true });
    }, { maxBodyBytes, bodyTimeoutMs });
  }

  // ── session-plane (§2.7 token gate before resolveTarget) ──
  function sessionTokenOk(req, sessionId) {
    return registry.validateSessionToken(sessionId, (req.headers["x-session-token"] || "").toString());
  }
  // A session's studio id while that studio exists (a gone one stays on the session for resolveTarget).
  const existingStudio = (id) => (id && registry.getStudio(id) ? id : null);

  // A cloud front end says so while its replay after a broker restart is not finished.
  const autoJoin = (req) => ({ autoJoin: req.headers["x-replay-pending"] !== "1", hasInFlight });

  // What a cloud session's `studio list` shows: the PC's other sessions by tag and kind,
  // a local one as "Local session", with no folder or process (labels default to the
  // local conversation's title, and the cloud sees Studio, not the PC).
  function cloudView(snap, sid) {
    const byTag = new Map(snap.sessions.map((s) => [s.tag, s]));
    const shown = (s) => s?.sessionId === sid || s?.kind === "cloud";
    const relabel = (w) => (w && !shown(byTag.get(w.tag)) ? { ...w, label: "Local session" } : w);
    return {
      ...snap,
      studios: snap.studios.map((st) => ({
        ...st,
        owner: relabel(st.owner),
        members: st.members.map(relabel),
        leases: st.leases.map((l) => ({ ...l, held_by: relabel(l.held_by) })),
      })),
      sessions: snap.sessions.map((s) => {
        if (s.sessionId === sid) return s;
        const { pid, cwd, ...rest } = s;
        return shown(s) ? rest : { ...rest, label: "Local session" };
      }),
    };
  }

  function handleSessionPlane(req, res, url, p) {
    const t = now();

    if (req.method === "POST" && p === "/fe/register") {
      readJson(req, res, (b) => {
        if (draining) return sendJson(res, 503, { error: "broker draining" });
        // Sessions in one folder share the persisted id. Minting a token for a
        // second live process would lock the first one out, so give it a new id.
        const held = registry.getSession(b.session_id);
        if (held && held.state !== "dropped" && Number.isInteger(held.pid) && held.pid > 0
          && Number.isInteger(b.pid) && b.pid !== held.pid && pidAlive(held.pid)) {
          return sendJson(res, 409, { error: "session id in use by another process", suggested: registry.freeSessionId(t) });
        }
        // Its tag (first 6 id chars) is another live session's: re-mint (spec §2a.2).
        if (registry.tagTaken(b.session_id, t)) {
          return sendJson(res, 409, { error: "session tag in use by another live session", suggested: registry.freeSessionId(t) });
        }
        // created: this broker had no record of the session (new broker, or it was dropped).
        const created = !registry.getSession(b.session_id);
        registry.upsertSession({
          sessionId: b.session_id, kind: b.kind, label: b.label, pid: b.pid, cwd: b.cwd,
          placeId: b.place_id, panelOut: b.panel_out,
        }, t);
        const token = registry.mintSessionToken(b.session_id, b.pid);
        if (b.target && !registry.getSession(b.session_id).panelOut) registry.attach(b.session_id, b.target, undefined, t);
        registry.maybeAutoPair(t);
        const sess = registry.getSession(b.session_id);
        idleSince = 0;
        sendJson(res, 200, {
          ok: true, brokerId, session_token: token,
          paired_studio_id: existingStudio(sess?.pairedStudioId),
          origin: null, label: sess?.label, tag: sess?.tag,
          ...(created ? { created: true } : {}),
        });
      });
      return true;
    }

    if (req.method === "POST" && p === "/fe/heartbeat") {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        registry.touchSession(b.session_id, t);
        idleSince = 0;
        const sess = registry.getSession(b.session_id);
        // The front end mirrors these (C3/C4): its roles and leases on this broker.
        sendJson(res, 200, {
          ok: true, brokerId, paired_studio_id: existingStudio(sess?.pairedStudioId), origin: null,
          joined_studio_id: existingStudio(sess?.joinedStudioId),
          my_leases: registry.leasesOfSession(b.session_id, t),
          // A cloud session's, for its next register on a new broker.
          ...(sess?.kind === "cloud" ? { place_id: registry.placeOf(b.session_id), panel_out: sess.panelOut } : {}),
          notices: registry.drainNotices(b.session_id),
        });
      });
      return true;
    }

    if (req.method === "POST" && p === "/fe/deregister") {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        registry.detach(b.session_id, t);
        sendJson(res, 200, { ok: true });
      });
      return true;
    }

    // C5.1: token-gated resolve-target — returns the registry envelope verbatim.
    if (req.method === "POST" && p === "/session/resolve-target") {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        sendJson(res, 200, registry.resolveTarget(b.session_id, b.target, t, autoJoin(req)));
      });
      return true;
    }

    if (req.method === "POST" && p === "/session/submit") {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        if (!b.type) return sendJson(res, 400, { error: "bad request", code: "BAD_REQUEST" });
        registry.touchSession(b.session_id, t);

        // C5.3: target:"all" → fan out to all live studios (§6.5).
        // The per-studio exclusive-claim gate (§6.2) is applied INSIDE fanoutSubmit
        // (a studio locked by another session is reported, not enqueued), so the
        // session id must be threaded through.
        if (b.target === "all") {
          fanoutSubmit(b.type, b.payload, b.timeout_ms || 30_000, t, b.session_id).then((r) => sendJson(res, 200, r));
          return;
        }

        const sel = registry.resolveTarget(b.session_id, b.target, t, autoJoin(req));
        if (sel.error) return sendJson(res, 200, sel); // typed error as a normal tool result
        const studioId = sel.studioId;
        const preNotes = sel.notice ? [sel.notice] : [];

        // Shared Studio gate (§3.3), after the exclusive-claim gate it runs first.
        // Runs for control:true too (a __stop_play from a non-holder is refused).
        const id = randomUUID();
        const gate = registry.gate(b.session_id, studioId, b.type, b.payload, t, { hasInFlight, cmdId: b.control === true ? null : id, control: b.control === true });
        if (gate.error) return sendJson(res, 200, gate);
        const notes = [...preNotes, ...gate.notices];

        // C5.2: control:true → route onto the control queue (non-blocking).
        if (b.control === true) {
          enqueueControl(studioId, b.type, b.payload, b.session_id);
          return sendJson(res, 200, { ok: true, control: true, studio_id: studioId, ...(notes.length ? { broker_notice: notes } : {}) });
        }

        // In-test commands (player, move, input, ...) run in the test's own copy of
        // the plugin; the gate above still checks the session against its Edit window.
        let runOn = studioId;
        const side = PLAY_SIDE[b.type];
        const testLog = WHILE_PLAYING.has(b.type) && registry.hasTestAround(studioId, t);
        if (side) {
          const copy = registry.playCopyOf(studioId, side, t, WHILE_PLAYING.has(b.type))
            ?? (side === "client" && VIA_SERVER.has(b.type) ? registry.playCopyOf(studioId, "server", t) : null);
          if (copy) runOn = copy;
          else if (PLAY_REQUIRED.has(b.type)) {
            return sendJson(res, 200, { error: `${b.type} ${NO_PLAY_COPY}`, code: "NO_PLAY_TEST" });
          }
        }
        ensureCursor(b.session_id, runOn);
        const studio = { id: runOn, queue: cmdQueue(runOn) };
        const timeoutMs = b.timeout_ms || 30_000;
        const brief = testLog && runOn !== studioId;
        const { promise } = enqueue(studio, b.type, b.payload, brief ? Math.min(timeoutMs, testLogWaitMs) : timeoutMs,
          { id, sessionId: b.session_id, effect: gate.effect, paths: gate.paths, playSet: gate.playSet, noGrace: brief });
        // The caller hung up: a queued command is withdrawn (it never runs); a
        // delivered one is left to finish (orphaned).
        let answered = false, gone = false;
        res.on("close", () => {
          if (answered) return;
          gone = true;
          const e = inFlight.get(id);
          if (!e) return;
          if (e.deliveredAt == null) {
            clearTimeout(e.timeout);
            inFlight.delete(id);
            studio.queue.removePending(id);
            if (e.playSet) registry.settlePlay(studioId, id, "fail", now());
          } else e.orphaned = true;
        });
        // A screenshot the test's client can't take, or a log its server doesn't send, comes from the Edit window instead.
        let answeredBy = runOn;
        const retried = (r) => runOn !== studioId && !gone && editFallback(b.type, b.payload) && r && r.error
          ? enqueue({ id: answeredBy = studioId, queue: cmdQueue(studioId) }, b.type, b.payload, timeoutMs,
            { id: randomUUID(), sessionId: b.session_id, effect: gate.effect, paths: gate.paths }).promise
          : r;
        promise.then(retried).then((r) => (testLog && answeredBy === studioId ? asEditLog(r) : r)).then((r) => { answered = true; sendJson(res, 200, decorate(r, b.session_id, studioId, notes)); });
      });
      return true;
    }

    if (req.method === "GET" && /^\/session\/[^/]+\/status$/.test(p)) {
      const sid = decodeURIComponent(p.split("/")[2]);
      if (!sessionTokenOk(req, sid)) { sendJson(res, 401, { error: "unauthorized" }); return true; }
      const sess = registry.getSession(sid);
      // The studio resolveTarget would pick without a target: pair, then join. No notices drained.
      let targetId = null, origin = "unpaired";
      const extra = {};
      if (existingStudio(sess?.pairedStudioId)) { targetId = sess.pairedStudioId; origin = "paired"; }
      else if (existingStudio(sess?.joinedStudioId)) { targetId = sess.joinedStudioId; origin = "joined"; }
      else {
        if (sess?.pairedStudioId || sess?.joinedStudioId) extra.note = `the studio you ${sess.pairedStudioId ? "owned" : "joined"} is gone (its Studio closed)`;
        // No role: show the Studio a second session would share, so it can tell it is there.
        const live = registry.snapshot(t).studios.filter((s) => s.live);
        if (live.length === 1) {
          targetId = live[0].studioId;
          extra.hint = `studio join studio:"${live[0].label}"`;
        } else if (live.length > 1) {
          extra.candidates = live.map((s) => ({ studio_id: s.studioId, label: s.label, owner: s.owner, members: s.members.map(({ label, tag }) => ({ label, tag })) }));
          extra.hint = 'studio join studio:"<label>" (or studio attach for one nobody owns)';
        }
      }
      const base = targetId
        ? getStudioStatus(targetId, t)
        : { pluginConnected: false, msSinceLastPoll: null, queued: 0, inFlight: 0, ready: false, paired: false };
      const view = targetId ? registry.studioView(targetId, sid, t) : null;
      const you = view ? view.you : { ...registry.who(sid), role: null };
      sendJson(res, 200, {
        ...base, session_id: sid, session_label: sess?.label, origin, you,
        ...(view ? { owner: view.owner } : {}),
        members: view ? view.members : [],
        my_leases: view ? view.leases.filter((l) => l.mine) : [],
        play: view ? view.play : null,
        shared: view ? view.shared : false,
        ...extra,
      });
      return true;
    }

    if (req.method === "GET" && p === "/session/list") {
      const sid = (req.headers["x-session-id"] || "").toString();
      if (!sessionTokenOk(req, sid)) { sendJson(res, 401, { error: "unauthorized" }); return true; }
      const you = registry.getSession(sid);
      const snap = you?.kind === "cloud" ? cloudView(registry.snapshot(t), sid) : registry.snapshot(t);
      sendJson(res, 200, {
        studios: snap.studios, sessions: snap.sessions, pairs: snap.pairs,
        you: { session_id: sid, paired_studio_id: you?.pairedStudioId || null, joined_studio_id: you?.joinedStudioId || null, label: you?.label, tag: you?.tag },
      });
      return true;
    }

    // ── Shared Studio (spec §5) ──
    if (req.method === "POST" && p === "/session/join") {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        // replay / was_shared (K2): a front end restoring its role after a broker restart.
        const r = registry.join(b.session_id, b.target, t, { replay: b.replay === true, wasShared: b.was_shared === true });
        if (r.ok) ensureCursor(b.session_id, r.studio_id);
        sendJson(res, 200, r);
      });
      return true;
    }

    if (req.method === "POST" && p === "/session/rename") {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        sendJson(res, 200, registry.renameSession(b.session_id, b.label, t));
      });
      return true;
    }

    if (req.method === "POST" && (p === "/session/lease" || p === "/session/release")) {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        const sel = registry.resolveTarget(b.session_id, b.target, t, autoJoin(req));
        if (sel.error) return sendJson(res, 200, sel);
        if (p === "/session/lease") ensureCursor(b.session_id, sel.studioId);
        sendJson(res, 200, p === "/session/lease"
          ? registry.acquireLeases(b.session_id, sel.studioId, b.paths, b.note, t)
          : registry.releaseLeases(b.session_id, sel.studioId, b.paths, b.force === true, t));
      });
      return true;
    }

    if (req.method === "GET" && p === "/session/who") {
      const sid = (req.headers["x-session-id"] || "").toString();
      if (!sessionTokenOk(req, sid)) { sendJson(res, 401, { error: "unauthorized" }); return true; }
      const sel = registry.resolveTarget(sid, url.searchParams.get("target") || undefined, t, autoJoin(req));
      if (sel.error) { sendJson(res, 200, sel); return true; }
      sendJson(res, 200, whoView(sid, sel.studioId, t));
      return true;
    }

    if (req.method === "POST" && (p === "/session/pair" || p === "/session/attach")) {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        sendJson(res, 200, registry.attach(b.session_id, b.target, b.claim, t, { replay: b.replay === true, wasShared: b.was_shared === true }));
      });
      return true;
    }

    if (req.method === "POST" && p === "/session/unpair") {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        sendJson(res, 200, registry.unpair(b.session_id, b.target, t));
      });
      return true;
    }

    if (req.method === "POST" && p === "/session/detach-studio") {
      readJson(req, res, (b) => {
        if (!sessionTokenOk(req, b.session_id)) return sendJson(res, 401, { error: "unauthorized" });
        // Admin steal: detachStudio(callerSessionId, targetStudioId, now).
        sendJson(res, 200, registry.detachStudio(b.session_id, b.studio_id, t));
      });
      return true;
    }

    return false;
  }

  // ── HTTP dispatch ──
  function dispatch(req, res, url, p) {
    // plugin plane + legacy aliases
    if (req.method === "GET" && (p === "/studio/poll" || p === "/poll")) return handleStudioPoll(req, res, false);
    if (req.method === "GET" && p === "/studio/control-poll") return handleStudioPoll(req, res, true);
    if (req.method === "POST" && p.startsWith("/studio/result/")) return handleStudioResult(req, res, p.slice("/studio/result/".length));
    if (req.method === "POST" && p.startsWith("/result/")) return handleStudioResult(req, res, p.slice("/result/".length));
    if (req.method === "POST" && p === "/studio/register") {
      return readJson(req, res, (b) => {
        const studioId = (b.studio_id && ID_RE.test(b.studio_id)) ? b.studio_id : LEGACY_STUDIO_ID;
        registry.upsertStudio({ studioId, label: b.studio_label, connId: ++connSeq, legacy: studioId === LEGACY_STUDIO_ID }, now());
        registry.touchStudio(studioId, now());
        registry.maybeAutoPair(now());
        const st = registry.getStudio(studioId);
        sendJson(res, 200, { ok: true, paired_session: st?.pairedSessionId || null });
      });
    }
    if (req.method === "GET" && p === "/studio/sessions") {
      const studioId = studioIdFrom(req);
      const snap = registry.snapshot(now());
      const you = registry.getStudio(studioId);
      sendJson(res, 200, {
        ok: true,
        you: { studio_id: studioId, paired_session_id: you?.pairedSessionId ?? null },
        sessions: snap.sessions
          .filter((s) => s.live)
          .map((s) => ({
            session_id: s.sessionId, label: s.label, tag: s.tag, cwd: s.cwd || null,
            paired_studio_id: s.pairedStudioId ?? null, live: s.live,
            role: registry.roleIn(s.sessionId, studioId),
          })),
        members: you ? [...you.members.keys()].map((id) => ({ session_id: id, ...registry.who(id) })) : [],
      });
      return;
    }
    if (req.method === "POST" && p === "/studio/pair") {
      return readJson(req, res, (b) => {
        const studioId = studioIdFrom(req);
        if (b.session_id === null) return sendJson(res, 200, registry.unpairStudio(studioId, now()));
        if (b.leave === true) return sendJson(res, 200, registry.unpairStudio(studioId, now(), String(b.session_id)));
        sendJson(res, 200, registry.pairStudioToSession(studioId, b.session_id, now()));
      });
    }
    if (req.method === "POST" && (p.startsWith("/companion/") || p === "/studio/companion") && fromWebPage(req)) {
      return sendJson(res, 403, { error: "refused: companion requests must be application/json without an Origin", code: "FORBIDDEN_ORIGIN" });
    }
    if (req.method === "POST" && p === "/companion/report") {
      return readJson(req, res, (b) => {
        if (!b || !COMPANION_STATES.has(b.state)) return sendJson(res, 400, { error: "bad state", code: "BAD_REQUEST" });
        const r = { state: b.state };
        for (const k of ["version", "server", "device", "code", "pair_url", "message"]) {
          if (typeof b[k] === "string") r[k] = b[k].slice(0, COMPANION_TEXT_MAX);
        }
        if (typeof b.expires_at === "number") r.expires_at = b.expires_at;
        if (!companionRunning()) companionRequests = []; // queued for a companion that has since gone quiet
        companionReport = r;
        companionSeenAt = now();
        const requests = companionRequests;
        companionRequests = [];
        sendJson(res, 200, { ok: true, requests });
      });
    }
    if (req.method === "POST" && p === "/companion/studios") {
      return readJson(req, res, () => sendJson(res, 200, { ok: true, studios: companionStudios(now()) }));
    }
    if (req.method === "POST" && p === "/companion/unsaved") {
      return readJson(req, res, async (b) => {
        if (!registry.getStudio(b?.studio_id)) return sendJson(res, 404, { error: "no such studio", code: "UNKNOWN_TARGET" });
        sendJson(res, 200, { ok: true, unsaved: await mayBeUnsaved(b.studio_id) });
      });
    }
    if (req.method === "GET" && p === "/studio/companion") {
      return sendJson(res, 200, companionRunning() ? { ok: true, running: true, ...companionReport } : { ok: true, running: false });
    }
    if (req.method === "POST" && p === "/studio/companion") {
      return readJson(req, res, (b) => {
        if (!b || !COMPANION_ACTIONS.has(b.action)) return sendJson(res, 400, { error: "bad action", code: "BAD_REQUEST" });
        if (!companionRunning()) return sendJson(res, 409, { error: "the companion is not running", code: "COMPANION_NOT_RUNNING" });
        const r = { action: b.action };
        if (typeof b.server === "string") r.server = b.server.slice(0, COMPANION_TEXT_MAX);
        companionRequests.push(r);
        if (companionRequests.length > COMPANION_MAX_REQUESTS) companionRequests.shift();
        sendJson(res, 200, { ok: true });
      });
    }

    // session plane
    if (handleSessionPlane(req, res, url, p)) return;

    sendJson(res, 404, { error: "not found" });
  }

  const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;

    if (!hostAllowed(req.headers.host, httpServer.__hosts || new Set())) {
      return sendJson(res, 403, { error: "forbidden host" });
    }

    if (logRequests && p !== "/health") logLine(req);

    if (authToken && brokerTokenGuarded(p) && req.headers["x-mcp-token"] !== authToken) {
      return sendJson(res, 401, { error: "unauthorized" });
    }

    if (req.method === "GET" && p === "/health") {
      // §4.1: unauthenticated, NO topology counts (no reconnaissance). features: what
      // this broker build supports beyond proto (a client of an older broker warns).
      return sendJson(res, 200, { ok: true, role: "broker", proto: PROTO, brokerId, features: FEATURES });
    }

    return dispatch(req, res, url, p);
  });

  // host allowlist rebuilt on listen (port 0 → ephemeral). Until then, the
  // server hasn't accepted connections, so __hosts is populated before any req.
  httpServer.__hosts = null;
  // Drops (studios, sessions) need a tick even when no plugin polls; broker.mjs
  // also sweeps for its idle reap, the in-proc broker only has this.
  let sweepTimer = null;
  httpServer.on("listening", () => {
    const real = httpServer.address().port;
    httpServer.__hosts = makeHostSet("127.0.0.1", real);
    if (!sweepTimer && sweepMs > 0) {
      sweepTimer = setInterval(() => runTick(now()), sweepMs);
      sweepTimer.unref?.();
    }
  });
  httpServer.on("close", () => { clearInterval(sweepTimer); sweepTimer = null; });
  attachClientError(httpServer);

  return {
    httpServer, inFlight, brokerId,
    enqueueToStudio, enqueueControl, beginShutdown, sweep,
    getSnapshot, getStudioStatus,
    // exposed for the entry / tests:
    _internals: { cmdQueue, ctrlQueue, noteConn, maybeReassign, countInFlight, hasInFlight, drainExpired, isDraining: () => draining, fanoutSubmit, journals, cmdQueues, runTick },
    LEGACY_STUDIO_ID, LEGACY_SESSION_ID,
  };
}
