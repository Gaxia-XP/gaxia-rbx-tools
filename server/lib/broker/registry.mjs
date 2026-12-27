/**
 * server/lib/broker/registry.mjs
 * Pure pairing + claim state machine for the Gaxia RBX Tools broker.
 * No I/O, no sockets, no real clock — time is injected via now(). Imports only
 * node:crypto. broker-core.mjs wires HTTP endpoints around this; the registry
 * holds ALL pairing/claim/resolution logic. See design spec §5–§6.
 * Shared Studio (2026-11-09 spec §2a, §3): members, leases, play ownership,
 * notices and the write gate.
 */
import { randomUUID } from "node:crypto";
import { classify, splitPath, isPrefix } from "./effects.mjs";
import { isPlaySide, pickPlayCopy, testAround } from "./play-route.mjs";

// ── Thresholds (spec §3.6 authoritative table) ──
export const DEFAULT_THRESHOLDS = Object.freeze({
  PLUGIN_STALE_MS: 12_000,
  STUDIO_STALE_GATE_MS: 30_000, // the gate refuses calls (STUDIO_STALE) only after this long without a poll
  STUDIO_DROP_MS: 120_000,
  SESSION_STALE_MS: 90_000,
  SESSION_DROP_MS: 300_000,
  CLAIM_TTL_DEFAULT_MS: 60_000,
  CLAIM_TTL_MIN_MS: 5_000,
  CLAIM_TTL_MAX_MS: 600_000,
  LEASE_IDLE_MS: 600_000,     // env ROBLOX_MCP_LEASE_IDLE_MS (thresholdsFromEnv)
  SHARED_LINGER_MS: 600_000,  // a studio counts as shared this long after the last 2-session moment
  PLAY_CLEAR_MS: 3_000,       // an x-studio-play: 0 poll this long after play.since clears it
  PLAY_BACKSTOP_MS: 900_000,  // old plugin (no play header): play clears this long after since
  PLAY_STOP_GRACE_MS: 5_000,  // after a session's stop, x-studio-play: 1 is ignored this long (or until a 0)
});

/** Thresholds a broker takes from its environment: ROBLOX_MCP_LEASE_IDLE_MS (a positive integer). */
export function thresholdsFromEnv(env = process.env) {
  const v = Number(env.ROBLOX_MCP_LEASE_IDLE_MS);
  return Number.isInteger(v) && v > 0 ? { LEASE_IDLE_MS: v } : {};
}

const ID_RE = /^[0-9a-fA-F:\-]{8,64}$/;
const NOTICE_CAP = 20;
const LEASE_MAX = 32;
const NAME_MAX = 40;

// ── Label hygiene (spec §2.8): strip control chars, truncate to 80 ──
function cleanLabel(raw, fallback = "Studio") {
  if (typeof raw !== "string" || raw.length === 0) return fallback;
  // eslint-disable-next-line no-control-regex
  const stripped = raw.replace(/[\x00-\x1F\x7F]/g, "");
  return (stripped.length === 0 ? fallback : stripped).slice(0, 80);
}

function err(code, message, extra = {}) {
  return { error: code, code, message, ...extra };
}

/** Short display tag of a session: first 6 chars of its id, dashes removed (spec §2a.2). */
export function tagOf(sessionId) {
  return String(sessionId ?? "").replace(/-/g, "").slice(0, 6).toLowerCase();
}

/** "label #tag" for messages. */
export function nameOf(who) {
  return who ? `${who.label} #${who.tag}` : "(unknown)";
}

const sameSegs = (a, b) => a.length === b.length && isPrefix(a, b);

export function createRegistry({
  now,
  thresholds = {},
  queueFactory = () => null,
  requireExplicitPair = false,
} = {}) {
  if (typeof now !== "function") throw new TypeError("createRegistry requires now()");
  const TH = { ...DEFAULT_THRESHOLDS, ...thresholds };

  /** @type {Map<string, any>} */ const sessions = new Map();
  /** @type {Map<string, any>} */ const studios = new Map();
  /** @type {Map<string, any>} */ const pairs = new Map();      // key = sessionId
  /** @type {Map<string, string>} */ const tokens = new Map();  // sessionId -> token
  /** @type {Map<string, number>} */ const tokenPids = new Map(); // sessionId -> pid

  // ── Sessions / studios ──
  // Live labels stay unique (spec §2a.4): a label another live session has gets " 2", " 3", ...
  function uniqueLabel(base, sessionId, t) {
    const taken = new Set();
    for (const o of sessions.values()) if (o.sessionId !== sessionId && sessionLive(o, t)) taken.add(o.label);
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
  }

  // placeId, panelOut: what a cloud session's front end still knows of them (see
  // joinOnlyStudio); they count only for a session this broker has no record of.
  function upsertSession({ sessionId, kind, label, cwd = "", pid = 0, placeId, panelOut }, t = now()) {
    let s = sessions.get(sessionId);
    if (!s) {
      s = {
        sessionId, sessionToken: null, label: uniqueLabel(cleanLabel(label, "Session"), sessionId, t), cwd, pid,
        kind: kind ?? "mcp", firstSeenAt: t, lastSeenAt: t, pairedStudioId: null, state: "live",
        tag: tagOf(sessionId), joinedStudioId: null, notices: [], cursor: new Map(), unleasedSeen: new Set(),
        placeId: Number.isSafeInteger(placeId) && placeId >= 0 ? placeId : null, // of the studio it worked in last; null = never in one
        panelOut: panelOut === true, // the user disconnected it in a panel: no automatic join
      };
      sessions.set(sessionId, s);
    } else {
      s.lastSeenAt = t; s.state = "live";
      if (kind) s.kind = kind;
      if (label !== undefined) s.label = uniqueLabel(cleanLabel(label, "Session"), sessionId, t);
      if (pid) s.pid = pid;
    }
    return s;
  }

  // Tag collision with another live session (1 in 16M): register answers 409 + a fresh id.
  function tagTaken(sessionId, t = now()) {
    const tag = tagOf(sessionId);
    for (const o of sessions.values()) if (o.sessionId !== sessionId && o.tag === tag && sessionLive(o, t)) return true;
    return false;
  }
  function freeSessionId(t = now()) {
    for (;;) { const id = randomUUID(); if (!tagTaken(id, t)) return id; }
  }

  // studio name: cleaned, at most 40 chars (the start kept), unique among live sessions.
  function renameSession(sessionId, label, t = now()) {
    const s = sessions.get(sessionId);
    if (!s) return err("UNKNOWN_SESSION", `no session ${sessionId}`);
    // eslint-disable-next-line no-control-regex
    const base = typeof label === "string" ? label.replace(/[\x00-\x1F\x7F]/g, "").trim().slice(0, NAME_MAX).trim() : "";
    if (!base) return err("BAD_REQUEST", "name must be a non-empty string");
    touchSession(sessionId, t);
    s.label = uniqueLabel(base, sessionId, t);
    return { ok: true, label: s.label, tag: s.tag };
  }

  function upsertStudio({ studioId, label, placeId, connId, legacy = false, side, parentId }, t = now()) {
    let st = studios.get(studioId);
    if (!st) {
      st = {
        studioId, label: cleanLabel(label, "Studio"), placeId: placeId ?? 0,
        connIds: new Set(connId == null ? [] : [connId]),
        lastPollAt: t, pairedSessionId: null, legacy, contested: false,
        claim: null, state: "live", queue: queueFactory(studioId),
        members: new Map(), leases: new Map(), play: null, lastSharedAt: -Infinity,
        blocked: new Set(), // sessions the user disconnected in this window's panel
        playHeaderSeen: false, playSeen: false, playStoppedAt: null,
        side: side ?? "", parentId: parentId ?? null, firstSeenAt: t,
      };
      studios.set(studioId, st);
      // The same id is back (a paused window, the legacy id): live sessions whose
      // studio went away still point at it, so they get their role back.
      for (const s of sessions.values()) {
        if (!sessionLive(s, t)) continue;
        if (s.pairedStudioId === studioId && !st.pairedSessionId) {
          st.pairedSessionId = s.sessionId;
          pairs.set(s.sessionId, { sessionId: s.sessionId, studioId, boundAt: t, origin: "restored" });
        } else if (s.joinedStudioId === studioId) st.members.set(s.sessionId, { sessionId: s.sessionId, joinedAt: t, origin: "restored" });
      }
    } else {
      st.lastPollAt = t; st.state = "live";
      if (label !== undefined) st.label = cleanLabel(label, "Studio");
      if (placeId !== undefined) st.placeId = placeId;
      if (connId != null) st.connIds.add(connId);
      if (legacy === false) st.legacy = false;
      if (side !== undefined) st.side = side;
      if (parentId) st.parentId = parentId;
    }
    return st;
  }

  // A play test's own copy of the plugin (plugin 8.4+ says so in x-studio-side).
  const isPlayCopy = (st) => isPlaySide(st.side);

  /** The id of `studioId`'s play-test copy on side `want` ("server" | "client"), or null. `whilePlaying`: see WHILE_PLAYING. */
  function playCopyOf(studioId, want, t = now(), whilePlaying = false) {
    const st = studios.get(studioId);
    if (!st || isPlayCopy(st)) return null;
    return pickPlayCopy(editView(st, t), liveCopies(t), want, whilePlaying);
  }
  const editView = (st, t) => ({ id: st.studioId, place: st.placeId, playing: !!currentPlay(st, t) });
  const liveCopies = (t) => [...studios.values()]
    .filter((c) => isPlayCopy(c) && studioLive(c, t, () => false))
    .map((c) => ({ id: c.studioId, side: c.side, parent: c.parentId, place: c.placeId, seenAt: c.firstSeenAt }));

  /** testAround for the Edit window `studioId`; false for a play copy. */
  function hasTestAround(studioId, t = now()) {
    const st = studios.get(studioId);
    return !!st && !isPlayCopy(st) && testAround(editView(st, t), liveCopies(t));
  }

  function touchSession(sessionId, t = now()) {
    const s = sessions.get(sessionId);
    if (s) { s.lastSeenAt = t; s.state = "live"; }
  }

  function touchStudio(studioId, t = now(), connId) {
    const st = studios.get(studioId);
    if (st) { st.lastPollAt = t; st.state = "live"; if (connId != null) st.connIds.add(connId); }
  }

  function mintSessionToken(sessionId, pid) {
    const token = randomUUID().replace(/-/g, "");
    tokens.set(sessionId, token);
    tokenPids.set(sessionId, pid);
    const s = sessions.get(sessionId);
    if (s) { s.sessionToken = token; s.pid = pid; }
    return token;
  }

  function validateSessionToken(sessionId, token) {
    const expected = tokens.get(sessionId);
    return !!expected && typeof token === "string" && token === expected;
  }

  // ── Liveness helpers (computed on the fly; tick only DROPs) ──
  function sessionLive(s, t) {
    return s.state !== "dropped" && (t - s.lastSeenAt) < TH.SESSION_STALE_MS;
  }

  function studioLive(st, t, hasInFlight) {
    if (hasInFlight(st.studioId)) return true; // in-flight is absolute keepalive (§3.6)
    return st.state !== "dropped" && (t - st.lastPollAt) < TH.PLUGIN_STALE_MS;
  }

  // ── Pair bookkeeping (strict 1:1 invariant) ──
  function bindPair(sessionId, studioId, t, origin) {
    const s = sessions.get(sessionId), st = studios.get(studioId);
    let detached_from = null;
    // break any prior pair on the session side
    if (s.pairedStudioId && s.pairedStudioId !== studioId) {
      const old = studios.get(s.pairedStudioId);
      if (old) old.pairedSessionId = null;
      pairs.delete(sessionId);
      detached_from = s.pairedStudioId;
    }
    // break any prior pair on the studio side
    if (st.pairedSessionId && st.pairedSessionId !== sessionId) {
      const otherSess = sessions.get(st.pairedSessionId);
      if (otherSess) otherSess.pairedStudioId = null;
      pairs.delete(st.pairedSessionId);
    }
    s.pairedStudioId = studioId;
    st.pairedSessionId = sessionId;
    const pr = { sessionId, studioId, boundAt: t, origin };
    pairs.set(sessionId, pr);
    return { pr, detached_from };
  }

  function dissolvePair(sessionId) {
    const s = sessions.get(sessionId);
    if (!s || !s.pairedStudioId) return null;
    const studioId = s.pairedStudioId;
    const st = studios.get(studioId);
    if (st) st.pairedSessionId = null;
    s.pairedStudioId = null;
    pairs.delete(sessionId);
    return studioId;
  }

  // ── Shared Studio roles (spec §3.1): owner = the pair, members = joiners ──
  function who(sessionId) {
    const s = sessions.get(sessionId);
    return s ? { label: s.label, tag: s.tag } : { label: "(gone)", tag: tagOf(sessionId) };
  }
  const liveSession = (sessionId, t) => { const s = sessions.get(sessionId); return !!s && sessionLive(s, t); };
  // Cloud sessions (kind "cloud") never change what a local session gets: one that
  // owns a studio makes way for a local session, as if the studio had no owner.
  const isCloud = (sessionId) => sessions.get(sessionId)?.kind === "cloud";
  /** The owner sessionId has to respect in st, or null. */
  function ownerFor(sessionId, st) {
    const owner = st.pairedSessionId;
    return owner && owner !== sessionId && isCloud(owner) && !isCloud(sessionId) ? null : owner;
  }
  function roleIn(sessionId, st) {
    if (!st) return null;
    if (st.pairedSessionId === sessionId) return "owner";
    return st.members.has(sessionId) ? "member" : null;
  }
  const roleIds = (st) => [...(st.pairedSessionId ? [st.pairedSessionId] : []), ...st.members.keys()];

  // owner + live members >= 2, or that was true less than SHARED_LINGER_MS ago.
  function isShared(studio, t = now()) {
    const st = typeof studio === "string" ? studios.get(studio) : studio;
    if (!st) return false;
    const n = roleIds(st).filter((id) => liveSession(id, t)).length;
    if (n >= 2) { st.lastSharedAt = t; return true; }
    return t - st.lastSharedAt < TH.SHARED_LINGER_MS;
  }

  function notify(sessionId, code, message, t) {
    const s = sessions.get(sessionId);
    if (!s) return;
    s.notices.push({ t, code, message });
    if (s.notices.length > NOTICE_CAP) s.notices.splice(0, s.notices.length - NOTICE_CAP);
  }
  function notifyStudio(st, exceptId, code, message, t) {
    for (const id of roleIds(st)) if (id !== exceptId) notify(id, code, message, t);
  }
  function drainNotices(sessionId) {
    const s = sessions.get(sessionId);
    return s ? s.notices.splice(0) : [];
  }

  // Every role transition goes through here so nothing dangles. reason:
  //   "leave"  full leave: leases, play, claim, pair/membership; MEMBER_LEFT to the others
  //   "demote" owner -> member (keeps leases and play); PAIR_TAKEN to it (message names the new owner)
  //   "kick"   owner loses the pair (force free); PAIR_FREED to it
  //   "gone"   the studio is gone; STUDIO_GONE to it. The session keeps pointing
  //            at it (resolveTarget: PAIR_/JOIN_TARGET_GONE) until its next join/attach/detach.
  function endRole(sessionId, studioId, reason, t, message) {
    const s = sessions.get(sessionId), st = studios.get(studioId);
    if (!st) {
      if (s && s.joinedStudioId === studioId) s.joinedStudioId = null;
      if (s && s.pairedStudioId === studioId) dissolvePair(sessionId);
      return false;
    }
    const role = roleIn(sessionId, st);
    if (s && role) s.placeId = st.placeId;
    if (reason === "demote") {
      if (role !== "owner") return false;
      dissolvePair(sessionId);
      st.members.set(sessionId, { sessionId, joinedAt: t, origin: "demoted" });
      if (s) s.joinedStudioId = studioId;
      notify(sessionId, "PAIR_TAKEN", message || `another session now owns ${st.label}; you stay in it as a member`, t);
      return true;
    }
    if (reason === "kick") {
      if (role !== "owner") return false;
      dissolvePair(sessionId);
      notify(sessionId, "PAIR_FREED", message || `${st.label} was freed; you are no longer its owner`, t);
      return true;
    }
    if (s) { s.cursor.delete(studioId); if (reason !== "gone" && s.joinedStudioId === studioId) s.joinedStudioId = null; }
    if (reason === "gone") {
      if (st.pairedSessionId === sessionId) { st.pairedSessionId = null; pairs.delete(sessionId); }
      st.members.delete(sessionId);
      if (role) notify(sessionId, "STUDIO_GONE", message || `Studio ${st.label} is gone`, t);
      return role !== null;
    }
    // full leave
    for (const [id, l] of st.leases) if (l.sessionId === sessionId) st.leases.delete(id);
    if (st.play && st.play.sessionId === sessionId) st.play = null;
    releaseClaim(sessionId, studioId, t);
    if (st.pairedSessionId === sessionId) dissolvePair(sessionId);
    st.members.delete(sessionId);
    if (role) notifyStudio(st, sessionId, "MEMBER_LEFT", `${nameOf(who(sessionId))} left ${st.label}`, t);
    return role !== null;
  }

  // The owner left and members remain: the member who joined first (and is live)
  // becomes the owner, so the window is never left with members and no owner.
  // A cloud member only when no local one is live.
  function promoteMember(st, t) {
    if (!st || st.pairedSessionId) return null;
    let next = null;
    for (const m of st.members.values()) {
      if (!liveSession(m.sessionId, t)) continue;
      const cloud = isCloud(m.sessionId), nextCloud = !!next && isCloud(next.sessionId);
      if (!next || (cloud === nextCloud ? m.joinedAt < next.joinedAt : nextCloud)) next = m;
    }
    if (!next) return null;
    st.members.delete(next.sessionId);
    const s = sessions.get(next.sessionId);
    if (s.joinedStudioId === st.studioId) s.joinedStudioId = null;
    bindPair(next.sessionId, st.studioId, t, "promoted");
    notify(next.sessionId, "PAIR_GIVEN", `you now own ${st.label}: its owner left`, t);
    return next.sessionId;
  }

  // The user disconnected this session in the window's panel: it stays out until
  // they click Connect on it there. No tool call of its own lets it back in.
  function panelBlocked(sessionId, st) {
    if (!st || !st.blocked.has(sessionId)) return null;
    return err("PANEL_DISCONNECTED", `the user disconnected this session from ${st.label} in its Studio panel`,
      { studio_id: st.studioId, hint: "ask the user to click Connect on this session in that Studio's Gaxia RBX Tools panel" });
  }

  // Make sessionId the owner of studioId: leave its other studio. A former owner is
  // demoted to member by a session's attach (origin "manual", it was not live); an
  // auto-pair hands the studio over: the former owner leaves fully. (A panel pick
  // never reaches here with a local former owner: pairStudioToSession joins instead.)
  // A cloud owner that makes way (ownerFor) always stays on as a member,
  // without its claim: an exclusive one would lock the local session out.
  function takeOwnership(sessionId, studioId, t, origin) {
    const s = sessions.get(sessionId), st = studios.get(studioId);
    let detached_from = null;
    const hadRole = roleIn(sessionId, st) !== null;
    if (s.pairedStudioId && s.pairedStudioId !== studioId) {
      const old = studios.get(s.pairedStudioId);
      if (old) detached_from = s.pairedStudioId;
      endRole(sessionId, s.pairedStudioId, "leave", t);
      promoteMember(old, t);
    }
    if (s.joinedStudioId && s.joinedStudioId !== studioId) endRole(sessionId, s.joinedStudioId, "leave", t);
    const former = st.pairedSessionId && st.pairedSessionId !== sessionId ? st.pairedSessionId : null;
    if (former) {
      if (isCloud(former)) releaseClaim(former, studioId, t);
      const how = origin === "studio" ? "picked in the Studio panel"
        : isCloud(former) ? "a session on this PC goes before a cloud one"
        : origin === "auto" ? "auto-paired while you were not responding"
        : liveSession(former, t) ? "studio attach, restoring its Studio after a broker restart" : "studio attach while you were not responding";
      const msg = `${nameOf(who(sessionId))} now owns ${st.label} (${how})`;
      if (origin === "manual" || isCloud(former)) endRole(former, studioId, "demote", t, `${msg}; you stay in it as a member`);
      else {
        endRole(former, studioId, "leave", t);
        notify(former, "PAIR_TAKEN", `${msg}; you no longer work in it`, t);
      }
    }
    st.members.delete(sessionId);
    if (s.joinedStudioId === studioId) s.joinedStudioId = null;
    const { pr } = bindPair(sessionId, studioId, t, origin);
    if (!hadRole) notifyStudio(st, sessionId, "MEMBER_JOINED", `${nameOf(who(sessionId))} now owns ${st.label}`, t);
    isShared(st, t);
    return { pr, detached_from };
  }

  function memberList(st, t) {
    return [...st.members.values()].map((m) => ({ ...who(m.sessionId), origin: m.origin, live: liveSession(m.sessionId, t) }));
  }

  // ── Target resolution (spec §5.6): id > exact label > ci-substring ──
  function liveStudioList(t) {
    const out = [];
    for (const st of studios.values()) if (!isPlayCopy(st) && studioLive(st, t, () => false)) out.push(st);
    return out;
  }

  function candidateList(t) {
    return liveStudioList(t).map((st) => ({
      studioId: st.studioId, label: st.label,
      owner: st.pairedSessionId ? who(st.pairedSessionId) : null,
      members: [...st.members.keys()].map(who),
    }));
  }

  function resolveStudioRef(ref, t = now()) {
    if (typeof ref !== "string" || ref.length === 0)
      return err("UNKNOWN_TARGET", "no target given", { candidates: candidateList(t) });
    if (ref === "all") return err("TARGET_ALL_NOT_ALLOWED", "'all' is not valid here");
    // 1. exact id
    if (studios.has(ref)) return { ok: true, studioId: ref };
    // 2. exact, case-sensitive label
    const exact = [...studios.values()].filter((st) => st.label === ref);
    if (exact.length === 1) return { ok: true, studioId: exact[0].studioId };
    if (exact.length > 1)
      return err("AMBIGUOUS_TARGET", `label '${ref}' matches ${exact.length} studios`,
        { candidates: exact.map((st) => ({ studioId: st.studioId, label: st.label })) });
    // 3. case-insensitive substring
    const lc = ref.toLowerCase();
    const subs = [...studios.values()].filter((st) => st.label.toLowerCase().includes(lc));
    if (subs.length === 1) return { ok: true, studioId: subs[0].studioId };
    if (subs.length > 1)
      return err("AMBIGUOUS_TARGET", `'${ref}' matches ${subs.length} studios`,
        { candidates: subs.map((st) => ({ studioId: st.studioId, label: st.label })) });
    // 4. literal "auto"
    if (ref === "auto") {
      const ap = maybeAutoPair(t);
      if (ap) return { ok: true, studioId: ap.studioId };
      return err("AMBIGUOUS_TARGET", "no unambiguous auto target", { candidates: candidateList(t) });
    }
    return err("UNKNOWN_TARGET", `no studio matches '${ref}'`, { candidates: candidateList(t) });
  }

  // ── Auto 1:1 (spec §5.3) — C6: kill-switch via requireExplicitPair ──
  // Fires ONLY when the global headcount is exactly 1 live session and 1 live studio
  // (both unpaired). Any additional registered entity — even an already-paired one —
  // puts the topology above 1×1 and suppresses auto-pairing. Cloud sessions don't count.
  function maybeAutoPair(t = now()) {
    if (requireExplicitPair) return null; // C6: admin has disabled auto-pairing
    const liveS = [...sessions.values()].filter((s) => s.kind !== "cloud" && sessionLive(s, t));
    const liveT = [...studios.values()].filter((st) => !isPlayCopy(st) && studioLive(st, t, () => false));
    // Global headcount must be exactly 1×1 (regardless of paired state).
    if (liveS.length !== 1 || liveT.length !== 1) return null;
    const S = liveS[0], T = liveT[0];
    // Already paired to each other — idempotent.
    if (S.pairedStudioId === T.studioId && T.pairedSessionId === S.sessionId)
      return null;
    // A replayed member waits for the former owner's own replay (K2).
    if (T.members.get(S.sessionId)?.origin === "replay") return null;
    if (T.blocked.has(S.sessionId)) return null; // the user disconnected it in the panel
    // Not paired yet (the only 1×1 case that matters); a pair to a gone studio
    // counts as none, and so does an owner that is not live or a cloud session.
    if ((S.pairedStudioId === null || !studios.has(S.pairedStudioId))
      && (ownerFor(S.sessionId, T) === null || !liveSession(T.pairedSessionId, t)) && !T.contested) {
      const { pr } = takeOwnership(S.sessionId, T.studioId, t, "auto");
      return pr;
    }
    return null;
  }

  // ── pair / attach / unpair / detach ──
  // replay: the front end restores what it owned before a broker restart; it takes
  // the studio back from a session the new broker auto-paired in the meantime
  // (a cloud session doesn't: it owned the studio only while no local one wanted it).
  function pair(sessionId, target, t = now(), { replay = false } = {}) {
    if (!sessions.get(sessionId)) upsertSession({ sessionId }, t);
    touchSession(sessionId, t);
    const r = resolveStudioRef(target, t);
    if (r.error) return r;
    const st = studios.get(r.studioId);
    const blockedPair = panelBlocked(sessionId, st);
    if (blockedPair) return blockedPair;
    // A live owner keeps it; an owner that is gone is replaced (demoted to member).
    const owner = ownerFor(sessionId, st);
    if (owner && owner !== sessionId && liveSession(owner, t)
      && !(replay && !isCloud(sessionId) && pairs.get(st.pairedSessionId)?.origin === "auto")) {
      const occ = sessions.get(st.pairedSessionId);
      return err("STUDIO_BUSY", `studio ${st.studioId} is paired to another session`,
        { occupiedBy: { sessionId: st.pairedSessionId, label: occ ? occ.label : null, tag: occ ? occ.tag : null },
          hint: "use studio join to work in it alongside the owner" });
    }
    const { pr, detached_from } = takeOwnership(sessionId, r.studioId, t, "manual");
    if (!replay) sessions.get(sessionId).panelOut = false;
    return { ok: true, pair: pr, ...(detached_from ? { detached_from } : {}) };
  }

  // Work in a studio next to its owner (spec §3.1). No owner -> become it.
  // replay (K2, a front end restoring its membership after a broker restart) never
  // becomes the owner: it joins as a member and leaves the slot to the former
  // owner's own replay, giving up an auto-pair the new broker made meanwhile.
  // wasShared: the studio was shared before the restart (keeps the linger).
  function join(sessionId, target, t = now(), { replay = false, wasShared = false } = {}) {
    if (!sessions.get(sessionId)) upsertSession({ sessionId }, t);
    touchSession(sessionId, t);
    const r = resolveStudioRef(target, t);
    if (r.error) return r;
    const st = studios.get(r.studioId), s = sessions.get(sessionId);
    const blockedJoin = panelBlocked(sessionId, st);
    if (blockedJoin) return blockedJoin;
    let detached_from = null;
    if (replay && st.pairedSessionId === sessionId && pairs.get(sessionId)?.origin === "auto") dissolvePair(sessionId);
    if (!ownerFor(sessionId, st) && !replay) {
      const p = pair(sessionId, st.studioId, t);
      if (p.error) return p;
      detached_from = p.detached_from ?? null;
    } else if (st.pairedSessionId !== sessionId) {
      if (s.pairedStudioId && s.pairedStudioId !== st.studioId) {
        const old = studios.get(s.pairedStudioId);
        if (old) detached_from = s.pairedStudioId;
        endRole(sessionId, s.pairedStudioId, "leave", t);
        promoteMember(old, t);
      }
      if (s.joinedStudioId && s.joinedStudioId !== st.studioId) endRole(sessionId, s.joinedStudioId, "leave", t);
      if (!st.members.has(sessionId)) {
        st.members.set(sessionId, { sessionId, joinedAt: t, origin: replay ? "replay" : "join" });
        notifyStudio(st, sessionId, "MEMBER_JOINED", `${nameOf(who(sessionId))} joined ${st.label}`, t);
      }
      s.joinedStudioId = st.studioId;
    }
    if (!replay) s.panelOut = false;
    if (wasShared) st.lastSharedAt = t;
    const shared = isShared(st, t);
    return {
      ok: true, studio_id: st.studioId, label: st.label, role: roleIn(sessionId, st), shared,
      you: who(sessionId), owner: st.pairedSessionId ? who(st.pairedSessionId) : null,
      members: memberList(st, t), ...(detached_from ? { detached_from } : {}),
    };
  }

  // ── Claims (spec §6.2): at most one active claim per studio; lazy TTL expiry ──
  function getActiveClaim(studioId, t = now()) {
    const st = studios.get(studioId);
    if (!st || !st.claim) return null;
    if (t > st.claim.expiresAt) { st.claim = null; return null; } // lazy expiry
    return st.claim;
  }

  function acquireClaim(sessionId, studioId, spec = {}, t = now()) {
    const st = studios.get(studioId);
    if (!st) return err("UNKNOWN_TARGET", `no studio ${studioId}`);
    const mode = spec.mode === "exclusive" ? "exclusive" : "soft";
    const ttlMs = Math.min(TH.CLAIM_TTL_MAX_MS,
      Math.max(TH.CLAIM_TTL_MIN_MS, Number(spec.ttlMs) || TH.CLAIM_TTL_DEFAULT_MS));
    const active = getActiveClaim(studioId, t); // expires stale first
    if (active && active.sessionId !== sessionId) {
      if (active.mode === "exclusive")
        return err("STUDIO_LOCKED", `studio ${studioId} is exclusively claimed`,
          { heldBy: active.sessionId, expiresAt: active.expiresAt });
      // active soft, different session: new soft is allowed but warned;
      // new exclusive over a soft held by another is rejected
      if (mode === "exclusive")
        return err("STUDIO_LOCKED", `studio ${studioId} has a soft claim by another session`,
          { heldBy: active.sessionId, expiresAt: active.expiresAt });
      // keep the first soft claim record but tell the 2nd it's held
      return { ok: true, claim: active, warning: "CLAIM_HELD" };
    }
    // free, or owned by this session (renew)
    const claim = {
      studioId, sessionId, label: cleanLabel(spec.label, "claim"),
      mode, ttlMs, acquiredAt: t, expiresAt: t + ttlMs,
    };
    st.claim = claim;
    return { ok: true, claim };
  }

  function releaseClaim(sessionId, studioId, t = now()) {
    if (!studioId) return { ok: true, released: false };
    const st = studios.get(studioId);
    const active = getActiveClaim(studioId, t);
    if (st && active && active.sessionId === sessionId) {
      st.claim = null;
      return { ok: true, released: true };
    }
    return { ok: true, released: false };
  }

  // ── Enqueue gate (spec §6.2): exclusive claim enforced before enqueue ──
  function enqueueGate(sessionId, studioId, t = now()) {
    const active = getActiveClaim(studioId, t);
    if (active && active.mode === "exclusive" && active.sessionId !== sessionId)
      return err("STUDIO_LOCKED", `studio ${studioId} is exclusively claimed`,
        { heldBy: active.sessionId, expiresAt: active.expiresAt });
    return { ok: true };
  }

  // replay / wasShared: as in pair() and join() (K2).
  function attach(sessionId, target, claimSpec, t = now(), { replay = false, wasShared = false } = {}) {
    const p = pair(sessionId, target, t, { replay });
    if (p.error) return p;
    const st = studios.get(p.pair.studioId);
    if (wasShared) st.lastSharedAt = t;
    const out = { ok: true, studio_id: st.studioId, label: st.label };
    if (claimSpec && claimSpec.mode) {
      const c = acquireClaim(sessionId, st.studioId, claimSpec, t);
      if (c.error) return c;
      out.claim = c.claim;
      if (c.warning) out.warning = c.warning;
    }
    return out;
  }

  // Full leave of the caller's studio (owned or joined). target is advisory.
  function unpair(sessionId, target, t = now()) {
    const s = sessions.get(sessionId);
    const ids = [s?.pairedStudioId, s?.joinedStudioId].filter(Boolean);
    let released = false;
    for (const id of ids) {
      if (releaseClaim(sessionId, id, t).released) released = true;
      endRole(sessionId, id, "leave", t);
      promoteMember(studios.get(id), t);
    }
    return { ok: true, detached: ids.length > 0, released_claim: released, studio_id: ids[0] ?? null };
  }

  function detach(sessionId, t = now()) { return unpair(sessionId, undefined, t); }

  // Force free (admin): the owner is kicked, leases and play are cleared, members told.
  function detachStudio(sessionId, studioId, t = now()) {
    const st = studios.get(studioId);
    if (!st) return err("UNKNOWN_TARGET", `no studio ${studioId}`);
    const former = st.pairedSessionId;
    const msg = `${st.label} was freed by ${nameOf(who(sessionId))}`;
    if (former) endRole(former, studioId, "kick", t, msg);
    if (st.claim) st.claim = null; // admin steal frees the claim too
    st.leases.clear();
    st.play = null;
    for (const id of st.members.keys()) if (id !== sessionId) notify(id, "PAIR_FREED", msg, t);
    return { ok: true, freed: { studio_id: studioId, former_session_id: former || null } };
  }

  // ── Studio-initiated pairing (plugin dock panel) ──
  // The plugin (a studio) chooses its session. Unlike pair() — session-initiated,
  // refuses a busy studio with STUDIO_BUSY — picking from the panel always connects:
  // the first session picked owns the window, each later one is added beside it
  // as a member (as studio join), and the picked session is told (PAIR_GIVEN).
  // Nobody is replaced; the panel's Disconnect removes one session. A session
  // working in another window leaves that one (it falls back to its picker). origin "studio"
  // surfaces in list_studios pairs alongside "auto"/"manual".
  function pairStudioToSession(studioId, sessionId, t = now()) {
    const st = studios.get(studioId);
    if (!st) return err("UNKNOWN_TARGET", `no studio ${studioId}`);
    if (!sessions.get(sessionId)) return err("UNKNOWN_SESSION", `no session ${sessionId}`);
    touchSession(sessionId, t);
    st.blocked.delete(sessionId);
    sessions.get(sessionId).panelOut = false;
    // The window already has an owner: the picked session is added beside it.
    const owner = ownerFor(sessionId, st);
    if (owner && owner !== sessionId) {
      const had = st.members.has(sessionId);
      const r = join(sessionId, studioId, t);
      if (r.error) return r;
      if (!had) notify(sessionId, "PAIR_GIVEN", `you now work in ${st.label} beside ${nameOf(who(owner))}, added in the Studio panel`, t);
      return { ok: true, role: "member", ...(r.detached_from ? { detached_from: r.detached_from } : {}) };
    }
    const given = st.pairedSessionId !== sessionId;
    const { pr, detached_from } = takeOwnership(sessionId, studioId, t, "studio");
    if (given) notify(sessionId, "PAIR_GIVEN", `you now own ${st.label}, picked in the Studio panel`, t);
    return { ok: true, pair: pr, ...(detached_from ? { detached_from } : {}) };
  }

  // Panel "disconnect": that session (the owner when none is named) leaves the
  // studio fully (leases, play, claim). The others stay.
  function unpairStudio(studioId, t = now(), sessionId = null) {
    const st = studios.get(studioId);
    if (!st) return err("UNKNOWN_TARGET", `no studio ${studioId}`);
    const former = sessionId === null ? st.pairedSessionId : (roleIn(sessionId, st) ? sessionId : null);
    // Named or not, the session stays out until the user connects it again:
    // without this, auto-pair or its own studio_target would bring it straight back.
    const kept = former || (sessionId !== null && sessions.has(sessionId) ? sessionId : null);
    if (kept) st.blocked.add(kept);
    if (kept && isCloud(kept)) sessions.get(kept).panelOut = true; // `blocked` goes with this studio id, this doesn't
    if (former) {
      endRole(former, studioId, "leave", t);
      notify(former, "PAIR_FREED", `the Studio panel of ${st.label} disconnected you; you no longer work in it until the user connects you there again`, t);
      promoteMember(st, t);
    }
    return { ok: true, detached: former !== null, former_session_id: former || null };
  }

  // The place a session works in (kept current), or worked in last; null = none yet.
  function placeOf(sessionId) {
    const s = sessions.get(sessionId);
    const st = s && (studios.get(s.pairedStudioId) || studios.get(s.joinedStudioId));
    return st ? st.placeId : s ? s.placeId : null;
  }

  // Nobody is at the PC to connect a cloud session: one that never worked in a
  // place joins the only Studio by itself. One that has joins the only live Studio
  // of that place (other places may be open), under whatever studio id it has now
  // (every plugin reload mints one): another game must never get its writes.
  // Place 0 = not saved, so it can't be told apart. null = no join.
  function joinOnlyStudio(sessionId, t) {
    const s = sessions.get(sessionId);
    if (s?.kind !== "cloud" || requireExplicitPair) return null;
    if (s.panelOut) return err("PANEL_DISCONNECTED", "the user disconnected this session in a Studio panel, so it joins no Studio by itself",
      { no_auto_join: true, candidates: candidateList(t), hint: "ask the user to click Connect on this session in a Studio's Gaxia RBX Tools panel" });
    if (s.placeId === 0) return null;
    const live = liveStudioList(t).filter((st) => s.placeId === null || st.placeId === s.placeId);
    if (live.length !== 1) return null;
    const j = join(sessionId, live[0].studioId, t);
    return j.error ? j : { ok: true, studioId: j.studio_id, via: "join" };
  }

  // A cloud session's Studio has missed polls past the gate (STUDIO_STALE) while
  // exactly one other live Studio has its non-zero place: the window came back
  // under a new id (sleep/wake, plugin reload) and the old id lingers until
  // STUDIO_DROP_MS. It follows that window instead of failing until then. A window
  // only busy (under the gate, or a command in flight) keeps it. null = stay.
  function followPlace(sessionId, st, t, hasInFlight) {
    const s = sessions.get(sessionId);
    if (s?.kind !== "cloud" || requireExplicitPair || s.panelOut || !st.placeId) return null;
    if (t - st.lastPollAt < TH.STUDIO_STALE_GATE_MS || hasInFlight(st.studioId)) return null;
    const same = liveStudioList(t).filter((o) => o.studioId !== st.studioId && o.placeId === st.placeId);
    if (same.length !== 1) return null;
    const j = join(sessionId, same[0].studioId, t);
    if (j.error) return null;
    // Through the session's notice queue (heartbeat), so every path that resolves a
    // target tells it once: submit, who, lease, release, resolve-target.
    notify(sessionId, "STUDIO_MOVED", `${st.label} stopped polling; you now work in ${j.label}, the same place under a new studio id. `
      + `Your leases, claim and playtest on the old id were released`, t);
    return { ok: true, studioId: j.studio_id, via: "join" };
  }

  // ── resolveTarget (spec §5.4): explicit > pair > joined > auto > (cloud) join > NO_TARGET ──
  // autoJoin: false while the front end still restores the session's studio after a broker restart.
  // hasInFlight: the broker's; a Studio running a command is busy, not gone (followPlace).
  function resolveTarget(sessionId, explicitTarget, t = now(), { autoJoin = true, hasInFlight = () => false } = {}) {
    touchSession(sessionId, t);
    if (explicitTarget != null && explicitTarget !== "") {
      const r = resolveStudioRef(explicitTarget, t);
      if (r.error) return r;
      const st = studios.get(r.studioId);
      const blockedTarget = panelBlocked(sessionId, st);
      if (blockedTarget) return blockedTarget;
      const out = { ok: true, studioId: r.studioId, via: "explicit", warnIfOwnedByOther: true };
      if (roleIn(sessionId, st) === null && isShared(st, t))
        out.notice = `TARGETING_SHARED_STUDIO: ${st.label} is shared by other sessions and you have not joined it (studio who shows them)`;
      return out;
    }
    const sess = sessions.get(sessionId);
    // A gone studio: the 1x1 auto-pair still applies, else a typed error with the candidates.
    const goneRetry = () => {
      const a = maybeAutoPair(t);
      if (a && a.sessionId === sessionId) return { ok: true, studioId: a.studioId, via: "auto" };
      return autoJoin ? joinOnlyStudio(sessionId, t) : null;
    };
    if (sess && sess.pairedStudioId) {
      const st = studios.get(sess.pairedStudioId);
      if (st) return (autoJoin && followPlace(sessionId, st, t, hasInFlight)) || { ok: true, studioId: st.studioId, via: "pair", studioState: st.state };
      return goneRetry() || err("PAIR_TARGET_GONE", "your paired studio is gone (its Studio closed)",
        { candidates: candidateList(t), hint: "studio attach or studio join another studio, or studio detach" });
    }
    if (sess && sess.joinedStudioId) {
      const st = studios.get(sess.joinedStudioId);
      if (st) return (autoJoin && followPlace(sessionId, st, t, hasInFlight)) || { ok: true, studioId: st.studioId, via: "join", studioState: st.state };
      return goneRetry() || err("JOIN_TARGET_GONE", "the studio you joined is gone (its Studio closed)",
        { candidates: candidateList(t), hint: "studio join another studio, or studio detach" });
    }
    const auto = maybeAutoPair(t);
    if (auto && auto.sessionId === sessionId) return { ok: true, studioId: auto.studioId, via: "auto" };
    const joined = autoJoin ? joinOnlyStudio(sessionId, t) : null;
    if (joined) return joined;
    const candidates = candidateList(t);
    const owned = candidates.filter((c) => c.owner);
    return err("NO_TARGET", "no studio is paired and auto-pair is ambiguous", {
      candidates,
      hint: owned.length === 1
        ? `studio join studio:"${owned[0].label}"`
        : "use studio attach (or studio join for a studio another session owns), or pass studio_target",
    });
  }

  // ── Leases (spec §3.2) ──
  function leaseLive(l, t) {
    return liveSession(l.sessionId, t) && t - l.lastUsedAt < TH.LEASE_IDLE_MS;
  }
  const leaseView = (l, t) => ({ path: l.path, held_by: who(l.sessionId), note: l.note, idle_ms: t - l.lastUsedAt });
  const leasesOf = (sessionId, st) => [...st.leases.values()].filter((l) => l.sessionId === sessionId);
  const cleanNote = (n) => (typeof n === "string" ? cleanLabel(n, "").slice(0, 120) : "");

  function acquireLeases(sessionId, studioId, paths, note, t = now()) {
    const st = studios.get(studioId);
    if (!st) return err("UNKNOWN_TARGET", `no studio ${studioId}`);
    if (roleIn(sessionId, st) === null)
      return err("NOT_A_MEMBER", `you are not the owner or a member of ${st.label}`, { hint: `studio join studio:"${st.label}"` });
    if (!Array.isArray(paths) || paths.length === 0 || !paths.every((p) => typeof p === "string" && p.trim() !== ""))
      return err("BAD_REQUEST", "paths must be a non-empty list of instance paths");
    const wanted = [];
    for (const p of paths) {
      const segs = splitPath(p);
      if (!wanted.some((w) => sameSegs(w.segs, segs))) wanted.push({ path: p.trim(), segs });
    }
    const conflicts = [], stale = new Set();
    for (const w of wanted) for (const l of st.leases.values()) {
      if (l.sessionId === sessionId || !(isPrefix(l.segs, w.segs) || isPrefix(w.segs, l.segs))) continue;
      if (leaseLive(l, t)) conflicts.push({ path: w.path, held_by: who(l.sessionId), lease_path: l.path, note: l.note, idle_ms: t - l.lastUsedAt });
      else stale.add(l);
    }
    if (conflicts.length)
      return err("LEASE_CONFLICT", `${conflicts.length} path(s) overlap another session's lease`, { conflicts });
    const mine = leasesOf(sessionId, st);
    const added = wanted.filter((w) => !mine.some((l) => sameSegs(l.segs, w.segs)));
    if (mine.length + added.length > LEASE_MAX)
      return err("LEASE_LIMIT", `at most ${LEASE_MAX} leases per session in one studio; release some first`);
    for (const l of stale) {
      st.leases.delete(l.leaseId);
      notify(l.sessionId, "LEASE_REVOKED", `your idle lease on ${l.path} in ${st.label} went to ${nameOf(who(sessionId))}`, t);
    }
    for (const l of mine) if (wanted.some((w) => sameSegs(l.segs, w.segs))) {
      l.lastUsedAt = t;
      if (note !== undefined) l.note = cleanNote(note);
    }
    for (const w of added) {
      const leaseId = randomUUID();
      st.leases.set(leaseId, { leaseId, sessionId, path: w.path, segs: w.segs, note: cleanNote(note), acquiredAt: t, lastUsedAt: t });
    }
    return { ok: true, studio_id: st.studioId, label: st.label, leases: leasesOf(sessionId, st).map((l) => leaseView(l, t)) };
  }

  // No paths: all of yours. force: also another session's lease on exactly those paths.
  function releaseLeases(sessionId, studioId, paths, force = false, t = now()) {
    const st = studios.get(studioId);
    if (!st) return err("UNKNOWN_TARGET", `no studio ${studioId}`);
    const only = Array.isArray(paths) && paths.length > 0 ? paths.map(splitPath) : null;
    const released = [];
    for (const l of [...st.leases.values()]) {
      if (only && !only.some((segs) => sameSegs(segs, l.segs))) continue;
      if (l.sessionId !== sessionId) {
        if (!(force === true && only)) continue;
        notify(l.sessionId, "LEASE_BROKEN", `${nameOf(who(sessionId))} released your lease on ${l.path} in ${st.label}`, t);
      }
      st.leases.delete(l.leaseId);
      released.push(l.path);
    }
    return { ok: true, released };
  }

  // ── Play ownership (spec §3.3) ──
  function currentPlay(st, t) {
    if (st.play && !st.playHeaderSeen && t - st.play.since >= TH.PLAY_BACKSTOP_MS) st.play = null;
    return st.play;
  }
  const playView = (p, t) => (p ? { held_by: p.sessionId ? who(p.sessionId) : null, kind: p.kind, since: p.since, running_ms: t - p.since } : null);

  // x-studio-play on a command poll: "1" = a test runs, "0" = none. Absent = old plugin.
  function reconcilePlay(studioId, header, t = now()) {
    const st = studios.get(studioId);
    if (!st || (header !== "0" && header !== "1")) return;
    st.playHeaderSeen = true;
    // A session just stopped the test: a 1 is Studio still tearing it down, not a new test.
    if (header === "0") st.playStoppedAt = null;
    else if (!st.play && st.playStoppedAt != null && t - st.playStoppedAt < TH.PLAY_STOP_GRACE_MS) return;
    st.playSeen = header === "1";
    if (header === "1" && !st.play) st.play = { sessionId: null, kind: "start", since: t, prev: null, cmdId: null };
    else if (header === "0" && st.play && !st.play.cmdId && t - st.play.since > TH.PLAY_CLEAR_MS) st.play = null;
  }

  // The play command cmdId finished. outcome: "fail" (error, "Already in ... mode",
  // queue timeout, client abort) restores the previous play; "ok"; "timeout" (delivered).
  function settlePlay(studioId, cmdId, outcome, t = now()) {
    const st = studios.get(studioId);
    if (!st || !st.play || !cmdId || st.play.cmdId !== cmdId) return;
    if (outcome === "fail") { st.play = st.play.prev || null; return; }
    if (outcome === "ok" && st.play.kind === "run" && !st.playSeen) { st.play = null; return; }
    st.play.cmdId = null;
    st.play.prev = null;
    if (outcome === "ok") st.play.since = t;
  }

  // ── The gate (spec §3.3): runs before every enqueue (normal, control, fan-out) ──
  // Returns an error envelope, or { ok, effect, paths, notices[], playSet }.
  // control: a control-plane submission (its own poll loop): never STUDIO_STALE.
  function gate(sessionId, studioId, type, payload, t = now(), { hasInFlight = () => false, fanout = false, cmdId = null, control = false } = {}) {
    const g = enqueueGate(sessionId, studioId, t);
    if (g.error) return g;
    const st = studios.get(studioId);
    if (!st) return err("UNKNOWN_TARGET", `no studio ${studioId}`);
    const c = classify(type, payload);
    const out = { ok: true, effect: c.effect, paths: c.paths, notices: [], playSet: false };
    if (fanout && ((c.effect.startsWith("play_") && c.effect !== "play_act") || c.effect === "undo"))
      return err("FANOUT_NOT_ALLOWED", `${type} cannot go to every studio at once; pass one studio_target`);
    // Reads too: a command to a Studio that does not poll would only wait out its queue budget.
    // Its own threshold (K5): a short Studio hitch queues the call instead.
    const idle = t - st.lastPollAt;
    if (!control && idle >= TH.STUDIO_STALE_GATE_MS && !hasInFlight(studioId))
      return err("STUDIO_STALE", `${st.label} has not polled for ${Math.round(idle / 1000)} s: its Studio plugin is not running (window closed, paused, or busy)`,
        { studio_id: studioId, label: st.label, ms_since_last_poll: idle });
    if (c.effect === "read") return out;

    const play = currentPlay(st, t);
    const playHolder = play && play.sessionId && play.sessionId !== sessionId && liveSession(play.sessionId, t) ? play.sessionId : null;
    const owned = () => err("PLAYTEST_OWNED", `${nameOf(who(playHolder))} is running a playtest in ${st.label}`,
      { held_by: who(playHolder), since: play.since });
    // Acts on the running test (K3): only its holder's, no lease check, no notice.
    if (c.effect === "play_act") return playHolder ? owned() : out;
    if (c.effect === "play_start" || c.effect === "play_run") {
      if (playHolder) return owned();
      // Free, ownerless (started in Studio), or held by a session that is gone:
      // take it (prev restores it on failure).
      if (!play || play.sessionId !== sessionId) {
        st.play = { sessionId, kind: c.effect === "play_run" ? "run" : "start", since: t, prev: play, cmdId };
        out.playSet = true;
      }
      return out;
    }
    if (c.effect === "play_stop") {
      if (playHolder) return owned();
      st.play = null; // control commands have no result: clear at enqueue
      st.playStoppedAt = t;
      return out;
    }

    // write / undo: a live foreign lease at or above a path blocks it (destructive: also below).
    const targets = c.paths.map((p) => ({ path: p, segs: splitPath(p) }));
    for (const l of st.leases.values()) {
      if (l.sessionId === sessionId || !leaseLive(l, t)) continue;
      const hit = l.segs.length === 0 ? { path: targets[0]?.path ?? "game" }
        : targets.find((w) => isPrefix(l.segs, w.segs) || (c.destructive && isPrefix(w.segs, l.segs)));
      if (hit) return err("LEASED", `${hit.path} is leased by ${nameOf(who(l.sessionId))} (${l.path})`, {
        path: hit.path, held_by: who(l.sessionId), lease_path: l.path, note: l.note, idle_ms: t - l.lastUsedAt,
        hint: "work elsewhere, or ask the user to free it (studio release force:true)",
      });
    }
    const shared = isShared(st, t);
    const s = sessions.get(sessionId);
    for (const w of targets) {
      let covered = false;
      for (const l of st.leases.values()) if (l.sessionId === sessionId && isPrefix(l.segs, w.segs)) { l.lastUsedAt = t; covered = true; }
      if (covered || !shared || !s) continue;
      const key = `${studioId}|${w.segs.slice(0, 2).join(".")}`;
      if (s.unleasedSeen.has(key)) continue;
      s.unleasedSeen.add(key);
      out.notices.push(`UNLEASED_WRITE: ${w.path} is not under a lease of yours; lease what you change in a shared Studio (studio lease)`);
    }
    if (c.code && shared) {
      const foreign = [...st.leases.values()].filter((l) => l.sessionId !== sessionId && leaseLive(l, t));
      if (foreign.length) out.notices.push(`FOREIGN_LEASES: ${foreign.map((l) => `${l.path} (${nameOf(who(l.sessionId))})`).join(", ")}; leave them alone`);
    }
    if (c.effect === "write" && playHolder)
      out.notices.push(`PLAYTEST_RUNNING: ${nameOf(who(playHolder))} is running a playtest; this edit went to the Edit place`);
    return out;
  }

  // Owner, members, leases, play of one studio, from sessionId's point of view.
  function studioView(studioId, sessionId, t = now()) {
    const st = studios.get(studioId);
    if (!st) return null;
    return {
      studio_id: st.studioId, label: st.label, shared: isShared(st, t),
      you: { ...who(sessionId), role: roleIn(sessionId, st) },
      owner: st.pairedSessionId ? who(st.pairedSessionId) : null,
      members: memberList(st, t),
      leases: [...st.leases.values()].map((l) => ({ ...leaseView(l, t), live: leaseLive(l, t), mine: l.sessionId === sessionId })),
      play: playView(currentPlay(st, t), t),
    };
  }

  // Contested studio got split (__assign_studio_id): roles other than the owner,
  // leases and play no longer mean anything there.
  function resetStudio(studioId, t = now()) {
    const st = studios.get(studioId);
    if (!st) return;
    const msg = `Studio ${st.label} was split in two (two windows shared its id); check studio status`;
    if (st.pairedSessionId) notify(st.pairedSessionId, "STUDIO_GONE", msg, t);
    for (const id of [...st.members.keys()]) {
      endRole(id, studioId, "gone", t, msg);
      const m = sessions.get(id);
      if (m && m.joinedStudioId === studioId) m.joinedStudioId = null; // the studio is still there
    }
    st.leases.clear();
    st.play = null;
  }

  // ── Atomic legacy→real upgrade (spec §2.5) ──
  function rekeyStudio(oldId, newId, t = now()) {
    const st = studios.get(oldId);
    if (!st) return { ok: false };
    if (studios.has(newId)) {
      // real id already exists (rare): merge pending into the existing real studio, drop the shell.
      const real = studios.get(newId);
      if (st.queue && real.queue && Array.isArray(st.queue.pending) && Array.isArray(real.queue.pending))
        real.queue.pending.unshift(...st.queue.pending);
      studios.delete(oldId);
      return { ok: true, studio: real };
    }
    // move the SAME record under the new key (queue/connIds/claim travel with it).
    studios.delete(oldId);
    st.studioId = newId;
    st.legacy = false;
    studios.set(newId, st);
    // re-point the pair caches on both sides.
    if (st.pairedSessionId) {
      const s = sessions.get(st.pairedSessionId);
      if (s) s.pairedStudioId = newId;
      const pr = pairs.get(st.pairedSessionId);
      if (pr) pr.studioId = newId;
    }
    if (st.claim) st.claim.studioId = newId;
    for (const id of st.members.keys()) {
      const m = sessions.get(id);
      if (m) m.joinedStudioId = newId;
    }
    return { ok: true, studio: st };
  }

  // ── Sweep: only DROP happens here; live/stale is computed on the fly elsewhere (§3.6 note) ──
  function tick(t = now(), { hasInFlight = () => false } = {}) {
    const droppedStudios = [], droppedSessions = [];
    for (const st of [...studios.values()]) {
      if (hasInFlight(st.studioId)) {
        // In-flight is an absolute keepalive: skip the drop check entirely.
        // We intentionally do NOT reset lastPollAt — the idle clock keeps ticking
        // so that once the command completes (hasInFlight returns false), the studio
        // drops on the very next tick if it hasn't polled since.
        st.state = "live";
        continue;
      }
      const idle = t - st.lastPollAt;
      if (idle >= TH.STUDIO_DROP_MS) {
        for (const id of roleIds(st)) endRole(id, st.studioId, "gone", t);
        studios.delete(st.studioId);
        droppedStudios.push(st.studioId);
      } else if (idle >= TH.PLUGIN_STALE_MS) {
        st.state = "stale";
      }
    }
    for (const s of [...sessions.values()]) {
      const idle = t - s.lastSeenAt;
      if (idle >= TH.SESSION_DROP_MS) {
        // full leave everywhere: roles, leases, play, claims (also on studios it only targeted)
        for (const st of studios.values()) {
          endRole(s.sessionId, st.studioId, "leave", t);
          st.blocked.delete(s.sessionId);
          promoteMember(st, t);
        }
        dissolvePair(s.sessionId);
        sessions.delete(s.sessionId);
        tokens.delete(s.sessionId);
        tokenPids.delete(s.sessionId);
        droppedSessions.push(s.sessionId);
      } else if (idle >= TH.SESSION_STALE_MS) {
        s.state = "stale";
      }
    }
    return { droppedStudios, droppedSessions };
  }

  function snapshot(t = now()) {
    return {
      studios: [...studios.values()].map((st) => ({
        studioId: st.studioId, label: st.label, placeId: st.placeId,
        legacy: st.legacy, contested: st.contested,
        pairedSessionId: st.pairedSessionId, state: st.state,
        live: studioLive(st, t, () => false),
        claim: getActiveClaim(st.studioId, t),
        owner: st.pairedSessionId ? who(st.pairedSessionId) : null,
        members: memberList(st, t),
        leases: [...st.leases.values()].map((l) => leaseView(l, t)),
        play: playView(currentPlay(st, t), t),
        shared: isShared(st, t),
      })),
      sessions: [...sessions.values()].map((s) => ({
        sessionId: s.sessionId, label: s.label, tag: s.tag, pid: s.pid, kind: s.kind, cwd: s.cwd,
        pairedStudioId: s.pairedStudioId, joinedStudioId: s.joinedStudioId, state: s.state, live: sessionLive(s, t),
      })),
      pairs: [...pairs.values()].map((p) => ({ ...p })),
      claims: [...studios.values()].map((st) => getActiveClaim(st.studioId, t)).filter(Boolean),
    };
  }

  // Every (session, studio) role of studios that exist (broker-core seeds D8 cursors from it).
  function roleHolders() {
    const out = [];
    for (const st of studios.values()) for (const sessionId of roleIds(st)) out.push({ sessionId, studioId: st.studioId });
    return out;
  }

  // All leases a session holds in every studio (the heartbeat's my_leases); live:
  // still blocking others (K1: the front end mirrors and replays only those).
  function leasesOfSession(sessionId, t = now()) {
    const out = [];
    for (const st of studios.values()) for (const l of leasesOf(sessionId, st)) out.push({ studio_id: st.studioId, path: l.path, note: l.note, live: leaseLive(l, t) });
    return out;
  }

  return {
    // accessors
    getSession: (id) => sessions.get(id) || null,
    getStudio: (id) => studios.get(id) || null,
    roleHolders, leasesOfSession,
    // lifecycle
    upsertSession, upsertStudio, touchSession, touchStudio,
    mintSessionToken, validateSessionToken,
    // identity
    renameSession, tagTaken, freeSessionId, who,
    // resolution
    resolveStudioRef, resolveTarget, maybeAutoPair, placeOf,
    // pairing
    pair, unpair, attach, detach, detachStudio, pairStudioToSession, unpairStudio,
    // shared studio
    join, isShared, roleIn: (sessionId, studioId) => roleIn(sessionId, studios.get(studioId)),
    drainNotices, acquireLeases, releaseLeases, gate, reconcilePlay, settlePlay, studioView, resetStudio, playCopyOf, hasTestAround,
    // claims
    acquireClaim, releaseClaim, getActiveClaim, enqueueGate,
    // advanced
    rekeyStudio, tick, snapshot,
  };
}
