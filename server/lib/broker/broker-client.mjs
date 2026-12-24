/**
 * server/lib/broker/broker-client.mjs
 * Front-end (FE) side of the multi-session broker. Zero external deps —
 * node builtins + the extracted http-bridge helper (redactHeaders) +
 * broker-core / registry only. The MCP SDK never enters this file.
 *
 *  ensureBroker() runs the §3.2 direct-bind election:
 *    STEP A  try to BECOME the broker — build a registry + broker-core in-proc
 *            and bind it ourselves (we own .listen so EADDRINUSE is non-fatal).
 *    STEP B  EADDRINUSE -> connect to the running broker (validate GET /health,
 *            §3.3 tolerant older/stranger discrimination); while none answers,
 *            bind again (both racers can lose the bind, see elect()).
 *    STEP C  port held by a half-bound/dying broker -> spawn a detached broker
 *            (§3.4 env ALLOWLIST) and connect-or-throw.
 *
 *  Reconciliation with the REAL upstream (Tasks 1–3, post-merge):
 *    - createBrokerCore's signature is { registry, now, authToken, brandPrefix,
 *      idleReapMs, ... } — it takes an INJECTED registry (Task 2) and returns an
 *      UN-LISTENED httpServer; there is NO in-proc `core.submitFromSession`. So
 *      the session plane is HTTP-only, and the in-proc leader talks to its OWN
 *      bound loopback exactly like a remote client (tagged role:"inproc"). This
 *      keeps submit()'s result byte-identical to createBridge().submit while
 *      reusing the real, tested session-plane endpoints.
 *    - The machine token is loaded/minted by loadOrMintMachineToken() here, the
 *      single source of truth that broker.mjs delegates to (C4) — so the detached
 *      child and the in-proc leader always agree on one token.
 */
import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, readdirSync, readSync, closeSync, fstatSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
// redactHeaders is imported to keep the Task-1 lib in this file's dependency
// graph (parity with the broker's logging surface); the FE client logs nothing
// secret itself, so it is re-exported for callers that need it.
import { redactHeaders, watchdogBudget } from "./http-bridge.mjs";
import { createRegistry, thresholdsFromEnv } from "./registry.mjs";
import { createBrokerCore } from "./broker-core.mjs";

export { redactHeaders };


// ── Paths (stable per-user dir, NOT os.tmpdir()) ──
function appDataRoot() {
  return (
    process.env.LOCALAPPDATA ||
    (process.env.USERPROFILE
      ? join(process.env.USERPROFILE, "AppData", "Local")
      : join(process.env.HOME || ".", ".local", "share"))
  );
}
const ROOT_DIR = join(appDataRoot(), "Roblox-MCP");
export const SESSION_DIR = join(ROOT_DIR, "sessions");
export const BROKER_TOKEN_PATH = join(ROOT_DIR, "broker-token");
const SPAWN_LOG_PATH = join(ROOT_DIR, "broker-spawn.log");

// ── Election / connect tuning (§3.2) ──
const CONNECT_RETRIES = 20;        // STEP B: 20 × 50ms ≈ 1s covers the winner's listen-attach gap
const CONNECT_BACKOFF_MS = 50;
const SPAWN_CONNECT_RETRIES = 40;  // STEP C: 40 × 50ms ≈ 2s for a detached child to come up
const SPAWN_BACKOFF_MS = 50;
const CLOUD_CONNECT_MS = 30_000;   // a cloud child waits this long for the companion's broker
const CLOUD_BACKOFF_MS = 100;
const HEALTH_TIMEOUT_MS = 1_500;
const FE_HEARTBEAT_MS = 10_000;    // §3.6 free-running cadence
const REELECT_JITTER_MS = 250;     // random 0–250ms before a re-election, so orphans don't stampede
const BROKER_GONE = new Set(["ECONNREFUSED", "ECONNRESET"]); // the broker died, not just slow
const HTTP_TIMEOUT = "HTTP_TIMEOUT";
const NOTICE_CAP = 20;
const SWEEP_TICK_MS = 5_000;       // the in-proc broker's sweep, as broker.mjs's reaper tick
const REPLAY_WAIT_MS = 60_000;     // a replay waits this long for its studio to poll again
const REPLAY_WAIT_CODES = new Set(["UNKNOWN_TARGET", "NO_TARGET", "STUDIO_STALE"]); // the studio is not back yet
// While a replay waits, these errors mean "not restored yet", not "gone".
const REPLAY_HINT_CODES = new Set([...REPLAY_WAIT_CODES, "JOIN_TARGET_GONE"]);
const REPLAY_HINT = "the broker just restarted; your role and leases are restored when Studio reconnects (up to 60 s)";
// Notices that mean another session works in this session's studio.
const SHARED_NOTICES = new Set(["MEMBER_JOINED", "MEMBER_LEFT", "PAIR_TAKEN", "PAIR_GIVEN", "LEASE_REVOKED", "LEASE_BROKEN"]);
const SHARED_STUDIO = "shared-studio"; // GET /health features: the broker has Shared Studio
const OUTDATED_HINT = "an older gaxia-rbx-tools broker holds the port; close the old sessions or restart Claude Code";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// HTTP budget for a command: queue wait + delivery + slack (spec §6.3).
export const submitHttpTimeout = (timeoutMs) => 2 * timeoutMs + 130_000;

// A failed command round-trip. A client-side timeout may still run in Studio,
// so it never says "rerun".
function submitFailure(err) {
  if (err && err.maybeDelivered) {
    return {
      error: "the broker connection broke after the command was sent; it may have run in Studio",
      code: "BROKER_RESTARTED", delivered: "unknown", hint: "check studio who / explore before retrying",
    };
  }
  if (err && err.code === HTTP_TIMEOUT) {
    return {
      error: "the broker did not answer in time; the command may still be running in Studio",
      code: "BROKER_TIMEOUT", delivered: "unknown", hint: "check studio who before retrying",
    };
  }
  return { error: "broker connection lost; check studio status before retrying", code: "NO_BROKER" };
}

// ── Notices (spec §6.2) ──
const noticeText = (n) => {
  if (typeof n === "string") return n;
  if (!n || typeof n !== "object") return String(n);
  return n.message ? `${n.code}: ${n.message}` : String(n.code);
};

/**
 * Append buffered notices to an MCP tool result: a JSON-object text result gets
 * a `notices` key (concat + dedupe with an existing one), anything else gets a
 * trailing text block. Returns the result unchanged when there are none.
 */
export function appendNotices(result, notices) {
  if (!notices || notices.length === 0 || !result) return result;
  const lines = notices.map(noticeText);
  const content = Array.isArray(result.content) ? result.content : [];
  const first = content[0];
  if (first && first.type === "text") {
    let v = null;
    try { v = JSON.parse(first.text); } catch { v = null; }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const prev = v.notices === undefined ? [] : Array.isArray(v.notices) ? v.notices.map(noticeText) : [noticeText(v.notices)];
      v.notices = [...new Set([...prev, ...lines])];
      return { ...result, content: [{ ...first, text: JSON.stringify(v) }, ...content.slice(1)] };
    }
  }
  return { ...result, content: [...content, { type: "text", text: JSON.stringify({ notices: [...new Set(lines)] }) }] };
}

/**
 * The broker_notice lines of every plugin result one tool call gets (a composite
 * call sends several commands; the broker advances the D8 cursor on each).
 * wrap(fn) wraps a bridge submit function; run(fn) runs one tool call and
 * resolves [result, lines].
 */
export function createNoticeCollector() {
  const store = new AsyncLocalStorage();
  return {
    run: async (fn) => {
      const lines = [];
      const result = await store.run(lines, fn);
      return [result, lines];
    },
    wrap: (fn) => async (...args) => {
      const r = await fn(...args);
      const lines = store.getStore();
      if (lines && r && Array.isArray(r.broker_notice)) lines.push(...r.broker_notice);
      return r;
    },
  };
}

/**
 * Merge broker_notice lines into an MCP tool result: a JSON-object text result
 * gets them in its `broker_notice` (deduped with the lines already there),
 * anything else a trailing text block. Unchanged when there are none.
 */
export function mergeBrokerNotice(result, lines) {
  if (!lines || lines.length === 0 || !result) return result;
  const content = Array.isArray(result.content) ? result.content : [];
  const first = content[0];
  if (first && first.type === "text") {
    let v = null;
    try { v = JSON.parse(first.text); } catch { v = null; }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const prev = Array.isArray(v.broker_notice) ? v.broker_notice : [];
      v.broker_notice = [...new Set([...lines, ...prev])];
      return { ...result, content: [{ ...first, text: JSON.stringify(v) }, ...content.slice(1)] };
    }
  }
  return { ...result, content: [...content, { type: "text", text: JSON.stringify({ broker_notice: [...new Set(lines)] }) }] };
}

// ── Persisted session_id ──
// Keyed by the Claude Code session when CLAUDE_CODE_SESSION_ID is set
// (session-cs-<sha256(id).16>.json), so two sessions in one folder differ;
// otherwise per cwd (session-<sha256(cwd).16>.json).
const sha16 = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const claudeSessionId = (v = process.env.CLAUDE_CODE_SESSION_ID) => (typeof v === "string" ? v.trim() : "");
function sessionFileFor(cwd, csId) {
  const id = claudeSessionId(csId);
  return join(SESSION_DIR, id ? `session-cs-${sha16(id)}.json` : `session-${sha16(cwd)}.json`);
}

// The Claude Code session's title (the name its app or /rename shows), or "".
// Claude Code appends {"type":"custom-title","customTitle":...} lines to the
// session's transcript, <config>/projects/<project>/<session id>.jsonl; the
// last one in the file's tail is the current title. The format is Claude
// Code's own, so anything unexpected reads as "no title". `cache` keeps the
// transcript's path and the last title found, for a tail that holds none.
const TITLE_TAIL_BYTES = 1024 * 1024;
const titleCache = new Map(); // Claude session id -> { file, title }
export function sessionTitle({ csId = claudeSessionId(), configDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), cache = titleCache } = {}) {
  const id = claudeSessionId(csId);
  if (!/^[A-Za-z0-9_-]{8,}$/.test(id)) return "";
  const key = `${configDir}|${id}`;
  const known = cache.get(key) || { file: null, title: "" };
  try {
    if (!known.file || !existsSync(known.file)) {
      known.file = null;
      const projects = join(configDir, "projects");
      for (const d of readdirSync(projects, { withFileTypes: true })) {
        const file = join(projects, d.name, `${id}.jsonl`);
        if (d.isDirectory() && existsSync(file)) { known.file = file; break; }
      }
    }
    if (known.file) {
      const fd = openSync(known.file, "r");
      try {
        const size = fstatSync(fd).size, len = Math.min(size, TITLE_TAIL_BYTES);
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, size - len);
        const lines = buf.toString("utf8").split("\n");
        for (let i = lines.length - 1; i >= 0; i--) {
          if (!lines[i].includes('"custom-title"')) continue;
          let j = null;
          try { j = JSON.parse(lines[i]); } catch { /* a line cut by the tail */ }
          if (j && j.type === "custom-title" && typeof j.customTitle === "string" && j.customTitle.trim()) {
            known.title = j.customTitle.trim();
            break;
          }
        }
      } finally { closeSync(fd); }
    }
  } catch { /* unreadable: keep the last title */ }
  cache.set(key, known);
  return known.title;
}

// Default session label: the Claude Code session's title when it has one,
// else "<folder> · <Handle>", the handle hashed from the Claude Code session
// id (else the broker session id).
export const HANDLES = [
  "Otter", "Badger", "Falcon", "Heron", "Lynx", "Marten", "Panda", "Raven",
  "Seal", "Tiger", "Walrus", "Yak", "Zebra", "Bison", "Camel", "Dingo",
  "Eagle", "Ferret", "Gecko", "Hare", "Ibis", "Jackal", "Koala", "Lemur",
  "Moose", "Newt", "Ocelot", "Puffin", "Quail", "Robin", "Shrew", "Toucan",
  "Viper", "Wombat", "Fox", "Owl", "Crane", "Swan", "Wolf", "Bear",
  "Hawk", "Mole", "Mink", "Orca", "Puma", "Kiwi", "Llama", "Gull",
  "Finch", "Stork", "Tapir", "Okapi", "Egret", "Dove", "Lark", "Wren",
  "Crow", "Frog", "Toad", "Crab", "Squid", "Eel", "Moth", "Bee",
];
export function defaultLabel({ cwd = process.cwd(), csId = claudeSessionId(), sessionId = "", name = process.env.ROBLOX_MCP_SESSION_NAME, title = sessionTitle({ csId }) } = {}) {
  if (typeof name === "string" && name.trim()) return name.trim();
  if (typeof title === "string" && title.trim()) return title.trim();
  const seed = claudeSessionId(csId) || sessionId;
  const handle = HANDLES[createHash("sha256").update(seed).digest().readUInt32BE(0) % HANDLES.length];
  return `${basename(cwd) || cwd} · ${handle}`;
}

export function loadOrMintSessionId(cwd = process.cwd(), csId = claudeSessionId()) {
  if (!existsSync(SESSION_DIR)) mkdirSync(SESSION_DIR, { recursive: true });
  const file = sessionFileFor(cwd, csId);
  if (existsSync(file)) {
    try {
      const j = JSON.parse(readFileSync(file, "utf8"));
      if (j && typeof j.session_id === "string" && j.session_id) return j.session_id;
    } catch { /* fall through to mint */ }
  }
  const session_id = randomUUID();
  try {
    writeFileSync(file, JSON.stringify({ session_id, created: new Date().toISOString(), cwd }), { mode: 0o600 });
  } catch { /* best-effort persist */ }
  return session_id;
}

/** Delete the persisted id of the Claude Code session `csId` (never a folder's). Says whether one was deleted. */
export function forgetSessionId(csId) {
  if (!claudeSessionId(csId)) return false;
  try { unlinkSync(sessionFileFor("", csId)); return true; } catch { return false; }
}

/** Rewrite the persisted id (used when the broker hands back a `suggested` id on 409). */
export function rewriteSessionId(cwd, session_id, csId = claudeSessionId()) {
  if (!existsSync(SESSION_DIR)) mkdirSync(SESSION_DIR, { recursive: true });
  const file = sessionFileFor(cwd, csId);
  try {
    writeFileSync(file, JSON.stringify({ session_id, created: new Date().toISOString(), cwd }), { mode: 0o600 });
  } catch { /* best-effort */ }
  return session_id;
}

// ── C4: single machine-token implementation (broker.mjs delegates to this) ──
// Load the persisted broker token, or mint + persist one with a restrictive ACL.
// Returns "" ONLY when tokenless is explicitly opted in (env or arg) and no
// explicit token / file is present. Keeping ONE implementation + ONE path here
// guarantees the in-proc leader and the detached child agree on the same token.
export function loadOrMintMachineToken({
  explicit = (process.env.ROBLOX_MCP_TOKEN || "").trim(),
  allowTokenless = process.env.ROBLOX_MCP_ALLOW_TOKENLESS === "1",
  tokenPath = BROKER_TOKEN_PATH,
} = {}) {
  if (explicit) return explicit;                  // operator override wins
  if (allowTokenless) return "";                  // explicit opt-out (no mint, no read)
  try {
    if (existsSync(tokenPath)) {
      const t = readFileSync(tokenPath, "utf8").trim();
      if (t) return t;
    }
  } catch { /* fall through */ }
  try {
    mkdirSync(dirname(tokenPath), { recursive: true });
    const tok = randomBytes(24).toString("hex");
    writeFileSync(tokenPath, tok, { mode: 0o600 });
    return tok;
  } catch {
    // Can't persist a machine token → fall back to tokenless (no worse than today).
    return "";
  }
}

// ── HTTP transport (zero-dep) ──
function httpJson({ port, host, method = "GET", path, headers = {}, body, timeoutMs = 30_000 }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body));
    const req = http.request(
      { host, port, method, path, headers: { Host: `${host}:${port}`, "Content-Type": "application/json", ...headers } },
      (res) => {
        let data = "";
        res.setEncoding("utf8"); // a chunk can stop in the middle of a character
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          let json = null;
          try { json = data ? JSON.parse(data) : {}; } catch { json = null; }
          resolve({ status: res.statusCode, json, raw: data });
        });
      }
    );
    const t = setTimeout(() => {
      const e = new Error("http timeout");
      e.code = HTTP_TIMEOUT;
      req.destroy(e);
    }, timeoutMs);
    req.on("close", () => clearTimeout(t));
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

/** Validate GET /health and classify the port holder (§3.3 tolerant detection). */
async function probeHealth({ port, host }) {
  let r;
  try { r = await httpJson({ port, host, path: "/health", timeoutMs: HEALTH_TIMEOUT_MS }); }
  catch { return { kind: "unreachable" }; }
  // 403 = the just-bound winner hasn't populated its Host allowlist yet (the
  // listen→attach gap), or a momentary refusal — RETRY rather than declaring a
  // terminal stranger (a real stranger keeps 403-ing and still FATALs after the
  // retry window).
  if (r.status === 403) return { kind: "unreachable" };
  if (r.status !== 200 || !r.json) return { kind: "stranger" };
  // A real broker: { ok:true, role:"broker", proto:1, brokerId }.
  if (r.json.ok === true && r.json.role === "broker" && r.json.proto === 1) {
    const features = Array.isArray(r.json.features) ? r.json.features : [];
    return { kind: "broker", brokerId: r.json.brokerId, sharedStudio: features.includes(SHARED_STUDIO) };
  }
  // An OLDER same-family inline bridge: { ok:true, queued, inFlight } — no role/proto.
  if (r.json.ok === true && r.json.role === undefined && r.json.proto === undefined
      && ("queued" in r.json || "inFlight" in r.json)) {
    return { kind: "older" };
  }
  return { kind: "stranger" };
}

/** STEP B/C connect: returns a CLIENT connection, an {__stranger} sentinel, or null. */
async function connect({ port, host, brandPrefix }) {
  const probe = await probeHealth({ port, host });
  if (probe.kind === "broker") return { role: "client", port, httpServer: null, brokerId: probe.brokerId, sharedStudio: probe.sharedStudio };
  if (probe.kind === "older") throw new Error(`${brandPrefix} an older/incompatible MCP server holds ${host}:${port} — restart it to upgrade`);
  if (probe.kind === "stranger") return { __stranger: true }; // caller decides fatal after retry window
  return null; // unreachable — retry
}

// ── buildSpawnEnv (§3.4 allowlist) ──
// Pure function: returns only the explicitly-allowlisted env keys needed by the
// detached broker child. NEVER spreads or copies process.env — Open-Cloud creds
// and any *_KEY / *_TOKEN (besides ROBLOX_MCP_TOKEN) are never forwarded.
export function buildSpawnEnv({ port, host, authToken, idleMs } = {}) {
  return {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    MCP_BROKER_PORT: String(port),
    MCP_BROKER_HOST: host,
    MCP_BROKER_ROLE: "spawned",
    ROBLOX_MCP_TOKEN: authToken || "",
    ROBLOX_MCP_BROKER_IDLE_MS: idleMs !== undefined ? String(idleMs) : (process.env.ROBLOX_MCP_BROKER_IDLE_MS ?? ""),
    ROBLOX_MCP_LEASE_IDLE_MS: process.env.ROBLOX_MCP_LEASE_IDLE_MS ?? "",
  };
}

// ── Detached spawn (§3.4) — ALLOWLIST env, explicit cwd, first-spawn log ──
function spawnDetachedBroker({ port, host, authToken }) {
  if (!existsSync(ROOT_DIR)) mkdirSync(ROOT_DIR, { recursive: true });
  let logFd = "ignore";
  try { logFd = openSync(SPAWN_LOG_PATH, "a"); } catch { logFd = "ignore"; }
  const brokerPath = fileURLToPath(new URL("../../broker.mjs", import.meta.url));
  const child = spawn(process.execPath, [brokerPath], {
    detached: true,
    cwd: dirname(brokerPath),               // broker.mjs's dir, NOT the inherited (Drive-junction) cwd
    stdio: ["ignore", "ignore", logFd],     // capture stderr to broker-spawn.log for the startup window
    windowsHide: true,
    env: buildSpawnEnv({ port, host, authToken }), // ALLOWLIST — never {...process.env}
  });
  child.unref();
}

// ── Remote client (role:"client") — every method is an HTTP round-trip ──
// Also serves the in-proc leader, which points it at its own bound loopback port
// (there is no in-proc session API on the real broker-core).
// port / httpServer / role / brokerId change when a re-election moves this
// session to a new broker (or makes it the leader).
function makeRemoteClient({ port, host, authToken, sessionId, brokerId, httpServer = null, role = "client", reelect = null, sharedStudio = true }) {
  let sessionToken = "";
  let currentBrokerId = brokerId;
  let stopped = false;   // set by stopHeartbeat(): a session in teardown must not re-elect
  let generation = 0;    // bumped per re-election, so a late failure doesn't elect twice
  let recovering = null; // the in-flight re-election, shared by concurrent callers
  const cwd = process.cwd();
  const cloud = process.env.ROBLOX_MCP_SESSION_KIND === "cloud";
  const csId = claudeSessionId(); // fixed for this client's life: its labels follow this Claude Code session
  // Shared-Studio state, replayed on a new broker or after the broker dropped
  // this session (§6.3). Heartbeats mirror the broker's truth into it.
  let registeredBrokerId = null; // broker of the last successful register
  let myLabel = null, myTag = null;
  let chosenName = null;         // from studio name
  let autoLabel = null;          // the default label last sent; a heartbeat renames when the session's title changes
  let owned = null;              // studio id this session is paired to (owns)
  let joined = null;             // { target } from studio join
  let leases = [];               // [{ path, note, studio }] from studio lease
  // Cloud sessions only: what decides their automatic join (registry joinOnlyStudio).
  let place = null;              // place id of the studio it works in, or worked in last; null = none yet, 0 = unsaved or unknown
  let panelOut = false;          // the user disconnected it in a Studio panel
  let epoch = 0;                 // bumped by each local change: an older heartbeat answer doesn't overwrite it
  let pending = null;            // the replay still to finish (its studio may not be back yet)
  let replaying = null;          // the in-flight replay attempt; public calls wait for it
  let reregistering = null;      // the in-flight re-register after a 401, shared by concurrent calls
  // studio id -> { label, shared }: the last label and shared flag a status,
  // join, who or heartbeat result (or a notice) showed. A replay sends
  // was_shared from it, so the broker keeps the shared linger (K2).
  const seenStudios = new Map();
  const noteStudio = (id, label, shared) => {
    if (typeof id !== "string" || !id) return;
    const s = seenStudios.get(id) || { label: null, shared: false };
    if (typeof label === "string" && label) s.label = label;
    if (typeof shared === "boolean") s.shared = shared;
    seenStudios.set(id, s);
  };
  const wasShared = (id) => !!(id && seenStudios.get(id)?.shared);
  const studioName = (id) => seenStudios.get(id)?.label || id;
  // It has a role, but maybe no place_id yet (an older broker never sends one):
  // 0 keeps it from joining another game by itself on the next broker.
  const hadRole = () => { if (cloud && place === null) place = 0; };
  const myStudio = () => owned || (joined && joined.target) || null;
  const notices = [];
  const pushNotices = (list) => {
    for (const n of list) {
      notices.push(n);
      if (n && SHARED_NOTICES.has(n.code)) noteStudio(myStudio(), null, true);
    }
    if (notices.length > NOTICE_CAP) notices.splice(0, notices.length - NOTICE_CAP);
  };
  const baseHeaders = () => {
    const h = {};
    if (authToken) h["x-mcp-token"] = authToken;
    h["x-session-id"] = sessionId;
    if (sessionToken) h["x-session-token"] = sessionToken;
    if (cloud && pending) h["x-replay-pending"] = "1"; // no automatic join meanwhile
    return h;
  };

  async function register() {
    const r = await httpJson({
      port, host, method: "POST", path: "/fe/register", headers: baseHeaders(),
      body: {
        session_id: sessionId, kind: cloud ? "cloud" : "roblox",
        label: chosenName || (autoLabel = defaultLabel({ cwd, csId, sessionId })), pid: process.pid, cwd,
        target: process.env.ROBLOX_MCP_TARGET || undefined,
        ...(cloud ? { place_id: place ?? undefined, panel_out: panelOut || undefined } : {}),
      },
    });
    if (r.status === 409 && r.json && r.json.suggested) {
      sessionId = rewriteSessionId(cwd, r.json.suggested);
      return register();
    }
    if (r.status === 401) throw new Error("broker token mismatch; restart broker or align ROBLOX_MCP_TOKEN");
    if (r.status === 503) throw new Error("broker draining");
    if (!r.json || r.json.ok !== true) throw new Error(`register failed: ${r.status} ${r.raw}`);
    sessionToken = r.json.session_token || "";
    currentBrokerId = r.json.brokerId || currentBrokerId;
    if (typeof r.json.label === "string") myLabel = r.json.label;
    if (typeof r.json.tag === "string") myTag = r.json.tag;
    // A new broker, or this one after it dropped the session (created:true),
    // lost our pair, join and leases: restore them before the next call. The
    // name rode this register's label.
    const restarted = !!registeredBrokerId && currentBrokerId !== registeredBrokerId;
    const dropped = !restarted && !!registeredBrokerId && r.json.created === true && !!(owned || joined || leases.length || pending);
    if (restarted || dropped) startReplay(restarted ? "restarted" : "dropped", r.json.paired_studio_id || null);
    else if (r.json.paired_studio_id) owned = r.json.paired_studio_id;
    if (r.json.paired_studio_id) hadRole();
    registeredBrokerId = currentBrokerId;
    return r.json;
  }

  // Replay order: owned studio (attach), joined studio, leases. A studio the
  // broker doesn't know yet (its plugin hasn't polled) keeps the replay
  // pending; each heartbeat retries it, for up to REPLAY_WAIT_MS.
  function startReplay(reason, pairedNow) {
    // Another restart mid-replay starts over from everything the last one wanted.
    const base = pending
      ? { owned: pending.owned || pending.restoredOwned, joined: pending.joined || pending.restoredJoined, leases: [...pending.kept, ...pending.leases] }
      : { owned, joined: joined && joined.target, leases: leases.slice() };
    pending = {
      since: Date.now(), reason, pairedNow, epoch,
      owned: base.owned, joined: base.joined, leases: base.leases,
      want: { owned: base.owned, joined: base.joined, leases: base.leases.length },
      restoredOwned: null, restoredJoined: null, kept: [], done: [], lost: [], leaseLost: [], announced: false,
    };
    kickReplay();
  }
  // The first attempt found the studio not back yet: say so now, not in 60 s.
  function announceWait() {
    const p = pending;
    if (!p || p.announced) return;
    p.announced = true;
    const { owned: o, joined: m, leases: n } = p.want;
    const what = [];
    if (o) what.push(`owner of ${studioName(o)}`);
    if (m && m !== o) what.push(`member of ${studioName(m)}`);
    if (n) what.push(`${n} lease(s)`);
    const message = (p.reason === "restarted" ? "the Studio broker restarted" : "the Studio broker had dropped this session") +
      `; restoring: ${what.join(", ") || "your session"}; waiting for Studio to reconnect`;
    pushNotices([{ t: Date.now(), code: "BROKER_RESTARTED", message }]);
  }
  // A result that says the studio is missing while a replay waits gets the reason.
  function replayHint(j) {
    if (!pending || !j || typeof j !== "object" || !REPLAY_HINT_CODES.has(j.code)) return j;
    return { ...j, hint: typeof j.hint === "string" && j.hint ? `${j.hint}; ${REPLAY_HINT}` : REPLAY_HINT };
  }
  // An explicit join, attach or detach while a replay waits wins over it.
  function dropPendingRole() {
    if (pending) pending.owned = pending.joined = null;
  }
  function kickReplay() {
    if (replaying || !pending) return replaying;
    const p = replay().then(announceWait).catch(() => {}).finally(() => { if (replaying === p) replaying = null; });
    replaying = p;
    return p;
  }

  async function replay() {
    const p = pending;
    const expired = Date.now() - p.since >= REPLAY_WAIT_MS;
    const send = (path, body) => call(() => ({ method: "POST", path, headers: baseHeaders(), body: { session_id: sessionId, ...body } }), { internal: true })
      .then((r) => r.json, () => null);
    const notBack = (j) => !expired && !!j && REPLAY_WAIT_CODES.has(j.code);
    const why = (j) => (j && j.code) || "no answer";
    // replay:true: a replayed join never takes an owner-less studio, so the
    // former owner's attach (sent first) gets it back (K2). was_shared keeps
    // the 10-minute shared linger the old broker had.
    const role = (target) => ({ target, replay: true, was_shared: wasShared(target) });
    if (p.owned) {
      const j = p.pairedNow === p.owned && !wasShared(p.owned) ? { ok: true } : await send("/session/attach", role(p.owned));
      if (notBack(j)) return;
      if (j && j.ok) {
        p.done.push(`pair ${p.owned}`);
        p.restoredOwned = p.owned;
      } else {
        p.lost.push(`pair ${p.owned} (${why(j)})`);
        // Another session owns it now: keep working there as a member.
        if (j && j.code === "STUDIO_BUSY" && !p.joined) p.joined = p.owned;
      }
      p.owned = null;
    }
    if (p.joined) {
      const j = await send("/session/join", role(p.joined));
      if (notBack(j)) return;
      if (j && j.ok) {
        const studio = j.studio_id || p.joined;
        p.done.push(`join ${studio}`);
        if (j.role === "owner") p.restoredOwned = studio;
        else p.restoredJoined = studio;
      } else p.lost.push(`join ${p.joined} (${why(j)})`);
      p.joined = null;
    }
    const waiting = [];
    for (const l of p.leases) {
      const j = await send("/session/lease", { target: l.studio || undefined, paths: [l.path], note: l.note });
      if (notBack(j)) { waiting.push(l); continue; }
      if (j && j.ok) { p.kept.push(l); continue; }
      const c = j && Array.isArray(j.conflicts) ? j.conflicts[0] : null;
      const held = c && c.held_by ? `${c.held_by.label} #${c.held_by.tag}` : why(j);
      p.leaseLost.push({ t: Date.now(), code: "LEASE_LOST", path: l.path, held_by: c ? c.held_by : null, message: `${l.path} (now ${held})` });
    }
    p.leases = waiting;
    if (waiting.length) return;
    // Done: the restored state is this session's now, unless a call changed it
    // meanwhile (the next heartbeat mirrors the broker then).
    if (pending === p) pending = null;
    if (p.epoch === epoch) {
      owned = p.restoredOwned;
      joined = p.restoredJoined ? { target: p.restoredJoined } : null;
      leases = p.kept;
    }
    epoch++;
    const done = [...(chosenName ? [`name "${myLabel || chosenName}"`] : []), ...p.done];
    if (p.kept.length) done.push(`${p.kept.length} lease(s)`);
    const message = (p.reason === "restarted" ? "the Studio broker restarted" : "the Studio broker had dropped this session") +
      (done.length ? `; restored ${done.join(", ")}` : "") +
      (p.lost.length ? `; could not restore ${p.lost.join(", ")}` : "") +
      (p.reason === "restarted" ? "; playtest ownership and other sessions' state were reset; undo protection (undo only your own steps) resumes once the sessions rejoin" : "");
    pushNotices([{ t: Date.now(), code: "BROKER_RESTARTED", message }, ...p.leaseLost]);
  }

  // Lazily register before the first token-gated call so callers can `submit`
  // straight away without an explicit register() (parity with createBridge).
  async function ensureRegistered() {
    if (!sessionToken) await register();
  }

  // ── Re-election ──
  // The broker we talk to can die under us: an in-proc leader dies with its
  // session. Re-run the election (bind and lead, or connect to whoever won),
  // then register again under the same session id. The random jitter spreads
  // out orphaned sessions; the OS bind picks exactly one leader regardless.
  function recover(seenGeneration) {
    if (recovering) return recovering;
    if (seenGeneration !== generation) return Promise.resolve(); // already re-elected since that call started
    if (stopped || !reelect) return Promise.reject(new Error("broker connection lost"));
    recovering = (async () => {
      await delay(Math.floor(Math.random() * REELECT_JITTER_MS));
      const next = await reelect();
      ({ port, httpServer, role } = next);
      currentBrokerId = next.brokerId;
      sharedStudio = next.sharedStudio !== false;
      sessionToken = "";
      generation++;
      await register();
    })().finally(() => { recovering = null; });
    return recovering;
  }

  // One session-plane round-trip. `build` returns the request options and is
  // called per attempt, so a retry carries the new port, token, and session id.
  // A broker that is gone (refused or reset) triggers one re-election + retry.
  // `internal` (the replay itself) skips waiting for a replay in progress.
  // `once` (a command): after a reset the broker may already have it, so it is
  // never resent; only a refused connection (never sent) is retried.
  // A 401 means this broker does not know the session (another process took
  // the port, or it dropped us): register once (that starts the replay on a
  // new broker), then resend. Safe for `once`: 401 is answered before queueing.
  // While a replay waits, a "studio missing" error says why (REPLAY_HINT).
  async function call(build, { internal = false, once = false } = {}) {
    const seen = generation;
    const send = async () => {
      try { return await httpJson({ port, host, ...build() }); }
      catch (err) {
        if (once && err && err.code === "ECONNRESET") err.maybeDelivered = true;
        throw err;
      }
    };
    const attempt = async () => {
      const r = await send();
      if (r.status !== 401) return r;
      try { await reregister(); } catch { return r; }
      if (!internal && replaying) await replaying;
      return send();
    };
    let r;
    try {
      if (!internal && replaying) await replaying;
      await ensureRegistered();
      r = await attempt();
    } catch (err) {
      if (!BROKER_GONE.has(err && err.code)) throw err;
      if (err.maybeDelivered) { await recover(seen).catch(() => {}); throw err; }
      await recover(seen);
      if (!internal && replaying) await replaying;
      r = await attempt();
    }
    // The broker took this session out of its studio (panel Disconnect): don't restore it there.
    if (cloud && r.json?.no_auto_join) { epoch++; panelOut = true; owned = null; joined = null; leases = []; }
    return internal ? r : { ...r, json: replayHint(r.json) };
  }
  function reregister() {
    if (!reregistering) reregistering = register().finally(() => { reregistering = null; });
    return reregistering;
  }

  // Mirror the broker's truth (C3/C4): a heartbeat names this session's owned
  // and joined studio and all its leases.
  function mirror(j) {
    if ("paired_studio_id" in j) owned = j.paired_studio_id || null;
    if ("joined_studio_id" in j) joined = j.joined_studio_id ? { target: j.joined_studio_id } : null;
    if (cloud && myStudio() && !("place_id" in j)) place = 0; // an older broker: the place is unknown, not the last one known
    // Only live leases (K1): a lapsed one no longer blocks anyone and is not replayed.
    if (Array.isArray(j.my_leases)) leases = j.my_leases.filter((l) => l.live !== false).map((l) => ({ path: l.path, note: l.note, studio: l.studio_id || null }));
    if (typeof j.shared === "boolean") noteStudio(myStudio(), null, j.shared);
  }

  // The session was titled or retitled since its label was sent: rename it,
  // unless studio name chose the label.
  async function followTitle() {
    if (chosenName || !sharedStudio) return;
    const want = defaultLabel({ cwd, csId, sessionId });
    if (want === autoLabel) return;
    const r = await post("/session/rename", { label: want });
    if (!r.ok || chosenName) return;
    autoLabel = want;
    if (typeof r.label === "string") myLabel = r.label;
    if (typeof r.tag === "string") myTag = r.tag;
  }

  async function heartbeat() {
    const seenEpoch = epoch;
    // call() re-registers on a 401 (the broker dropped this session) and resends.
    const r = await call(() => ({ method: "POST", path: "/fe/heartbeat", headers: baseHeaders(), body: { session_id: sessionId } }));
    const j = r.json;
    if (j && Array.isArray(j.notices)) pushNotices(j.notices);
    if (cloud && j && j.ok && seenEpoch === epoch && "place_id" in j) { place = j.place_id; panelOut = j.panel_out === true; }
    if (j && j.brokerId && j.brokerId !== currentBrokerId) await register();
    else if (pending) await kickReplay();
    else if (j && j.ok && !replaying && seenEpoch === epoch) mirror(j);
    if (j && j.ok) await followTitle();
    return j || { ok: false };
  }

  // One command round-trip to /session/submit (submit, submitTo, submitControl).
  async function submitBody(body, timeoutMs) {
    // A cloud session may join by itself on this call: learn where first, so a
    // broker that dies during the command doesn't leave it free to join another game.
    if (cloud && !body.target && !pending && !myStudio()) await resolveSessionTarget();
    try {
      const r = await call(() => ({
        method: "POST", path: "/session/submit", headers: baseHeaders(),
        body: { session_id: sessionId, ...body, timeout_ms: timeoutMs },
        timeoutMs: submitHttpTimeout(timeoutMs),
      }), { once: true });
      return r.json == null ? submitFailure(null) : r.json;
    } catch (err) {
      return submitFailure(err);
    }
  }

  async function submitTo(studioId, type, payload, timeoutMs = 30_000) {
    payload = watchdogBudget(payload, timeoutMs); // anti-wedge (see http-bridge.watchdogBudget)
    return submitBody({ type, payload, target: studioId }, timeoutMs);
  }

  async function submit(type, payload, timeoutMs = 30_000) {
    payload = watchdogBudget(payload, timeoutMs); // anti-wedge (see http-bridge.watchdogBudget)
    return submitBody({ type, payload }, timeoutMs);
  }

  // ── Control queue (C3) — start_stop_play{stop} → __stop_play, non-blocking ──
  // Routes onto the target studio's CONTROL queue so it reaches a plugin whose
  // COMMAND loop is yielded inside a play test. `control:true` makes broker-core
  // enqueue + return immediately ({ ok:true, control:true, ... }) rather than
  // blocking on a plugin result. `target` may be null → broker resolves the
  // paired/auto studio (returns a typed {error,code} on an unresolved target).
  // NOTE: submitControl is deliberately NOT watchdog-budgeted — control-queue
  // commands (__stop_play/__assign_studio_id) run in the plugin's control loop,
  // whose handlers are non-yielding one-liners and are never watched.
  async function submitControl(target, type, payload, timeoutMs = 30_000) {
    return submitBody({ type, payload, target: target || undefined, control: true }, timeoutMs);
  }

  // ── Fan-out (target:"all") — broker-core resolves { fanout, results, ok, failed } ──
  async function fanoutSubmit(type, payload, timeoutMs = 30_000) {
    payload = watchdogBudget(payload, timeoutMs); // anti-wedge (see http-bridge.watchdogBudget)
    const r = await submitBody({ type, payload, target: "all" }, timeoutMs);
    if (r.code === "NO_BROKER" || r.code === "BROKER_TIMEOUT" || r.code === "BROKER_RESTARTED") return { fanout: true, results: [], ok: 0, failed: 0, ...r };
    return r;
  }

  // ── Resolve one studio for the caller (used to PIN a composite mesh build) ──
  // Returns the registry envelope verbatim: { ok, studioId, via } | { error, code, ... }.
  async function resolveSessionTarget(explicitTarget) {
    const r = await call(() => ({
      method: "POST", path: "/session/resolve-target", headers: baseHeaders(),
      body: { session_id: sessionId, target: explicitTarget || undefined },
    })).catch(() => ({ json: null }));
    if (r.json == null) return { error: "broker connection lost", code: "NO_BROKER" };
    if (!explicitTarget && r.json.ok && !myStudio()) await learnPlace();
    return r.json;
  }
  // A cloud session got a studio: mirror it and its place now, not at the next beat.
  const learnPlace = async () => {
    if (!cloud) return;
    hadRole();
    await heartbeat().catch(() => {});
  };

  async function sessionStatus() {
    const r = await call(() => ({
      path: `/session/${encodeURIComponent(sessionId)}/status`, headers: baseHeaders(),
    })).catch(() => ({ json: null }));
    if (r.json == null) {
      return { pluginConnected: false, msSinceLastPoll: null, queued: 0, inFlight: 0, ready: false, paired: false, error: "broker connection lost", code: "NO_BROKER" };
    }
    noteStudio(r.json.studio_id, r.json.studio_label, r.json.shared);
    return r.json;
  }
  // studio status: a broker without Shared Studio says so.
  async function getStatus() {
    const r = await sessionStatus();
    return sharedStudio ? r : { ...r, warning: `${OUTDATED_HINT} (it has no Shared Studio: studio join, name, lease, release and who are unavailable)` };
  }
  const outdated = () => ({ error: "the broker on this port predates Shared Studio", code: "BROKER_OUTDATED", hint: OUTDATED_HINT });

  async function deregister() {
    if (!sessionToken) return { ok: true };
    const r = await httpJson({
      port, host, method: "POST", path: "/fe/deregister", headers: baseHeaders(),
      body: { session_id: sessionId }, timeoutMs: 500,
    }).catch(() => ({ json: { ok: false } }));
    return r.json || { ok: false };
  }

  const listStudios = async () => {
    return (await call(() => ({ path: "/session/list", headers: baseHeaders() })).catch(() => ({ json: {} }))).json || {};
  };
  const attachStudio = async (target, claim) => {
    const r = (await call(() => ({ method: "POST", path: "/session/attach", headers: baseHeaders(), body: { session_id: sessionId, target, claim } }))).json;
    if (r && r.ok && r.studio_id) {
      epoch++;
      dropPendingRole();
      owned = r.studio_id;
      noteStudio(r.studio_id, r.label, r.shared);
      // Pairing a different studio leaves the joined one (and its leases).
      if (joined && r.studio_id !== joined.target) {
        joined = null;
        leases = leases.filter((l) => l.studio === r.studio_id);
      }
      await learnPlace();
    }
    return r;
  };

  // ── Shared Studio (spec §6.1): join, name, lease, release, who ──
  const post = async (path, body) => {
    const r = await call(() => ({ method: "POST", path, headers: baseHeaders(), body: { session_id: sessionId, ...body } }))
      .catch(() => ({ json: null }));
    return r.json == null ? { error: "broker connection lost", code: "NO_BROKER" } : r.json;
  };
  const joinStudio = async (target) => {
    if (!sharedStudio) return outdated();
    const r = await post("/session/join", { target });
    if (r.ok) {
      epoch++;
      dropPendingRole();
      const studio = r.studio_id || target;
      noteStudio(studio, r.label, r.shared);
      if (!joined || joined.target !== studio) leases = leases.filter((l) => l.studio === studio);
      // Joining an owner-less studio makes this session its owner.
      if (r.role === "owner") { owned = studio; joined = null; }
      else {
        joined = { target: studio };
        if (owned && owned !== studio) owned = null;
      }
      await learnPlace();
    }
    return r;
  };
  const renameSession = async (name) => {
    if (!sharedStudio) return outdated();
    const r = await post("/session/rename", { label: name });
    if (r.ok) {
      chosenName = name;
      if (typeof r.label === "string") myLabel = r.label;
      if (typeof r.tag === "string") myTag = r.tag;
    }
    return r;
  };
  const leasePaths = async (paths, note, target) => {
    if (!sharedStudio) return outdated();
    const r = await post("/session/lease", { target: target || undefined, paths, note });
    if (r.ok) {
      epoch++;
      const studio = r.studio_id || target || (joined && joined.target) || null;
      for (const path of paths) {
        leases = leases.filter((l) => !(l.path === path && l.studio === studio));
        leases.push({ path, note, studio });
      }
      if (!myStudio()) await learnPlace(); // only a session with a role gets a lease
    }
    return r;
  };
  const releaseLeases = async (paths, force, target) => {
    if (!sharedStudio) return outdated();
    const r = await post("/session/release", { target: target || undefined, paths, force: force || undefined });
    if (r.ok) {
      epoch++;
      if (Array.isArray(r.released)) leases = leases.filter((l) => !r.released.includes(l.path));
      else if (!paths) leases = [];
    }
    return r;
  };
  const who = async (target) => {
    if (!sharedStudio) return outdated();
    const q = target ? `?target=${encodeURIComponent(target)}` : "";
    const r = await call(() => ({ path: `/session/who${q}`, headers: baseHeaders() })).catch(() => ({ json: null }));
    if (r.json) noteStudio(r.json.studio_id, r.json.label, r.json.shared);
    if (!target && r.json?.studio_id && !myStudio()) await learnPlace();
    return r.json == null ? { error: "broker connection lost", code: "NO_BROKER" } : r.json;
  };
  // Notices buffered from heartbeats and replays; the caller shows them once.
  const drainNotices = () => notices.splice(0, notices.length);
  // detach_studio: documented two-form semantics.
  //   no target  → self-unpair (drop THIS session's own pair) via /session/unpair.
  //   has target → admin steal: force-free the named studio even if it is paired
  //                to ANOTHER session, via /session/detach-studio. The registry's
  //                detachStudio() keys on a resolved studioId (not a label), so we
  //                resolve the same id/label forms attach_studio accepts (§5.6)
  //                first, then POST the concrete studio_id.
  const detachStudio = async (target) => {
    const t = typeof target === "string" ? target.trim() : "";
    if (!t) {
      // Self-detach also leaves a joined studio (the broker does a full leave).
      const r = (await call(() => ({ method: "POST", path: "/session/unpair", headers: baseHeaders(), body: { session_id: sessionId } }))).json;
      if (r && r.ok) { epoch++; pending = null; owned = null; joined = null; leases = []; }
      return r;
    }
    const resolved = await resolveSessionTarget(t);
    if (resolved && resolved.error) return resolved; // surface UNKNOWN/AMBIGUOUS_TARGET verbatim
    const studioId = resolved && resolved.studioId;
    if (!studioId) return { error: "UNKNOWN_TARGET", code: "UNKNOWN_TARGET", message: `no studio matches '${t}'` };
    return (await call(() => ({
      method: "POST", path: "/session/detach-studio", headers: baseHeaders(),
      body: { session_id: sessionId, studio_id: studioId },
    }))).json;
  };

  // Free-running heartbeat timer (§3.6.1) — independent of the MCP request cycle.
  const hbTimer = setInterval(() => { heartbeat().catch(() => {}); }, FE_HEARTBEAT_MS);
  hbTimer.unref?.();

  return {
    // Getters: a re-election can change all three (see recover()).
    get role() { return role; }, get brokerId() { return currentBrokerId; }, get httpServer() { return httpServer; },
    get sessionId() { return sessionId; }, get label() { return myLabel; }, get tag() { return myTag; },
    submit, submitTo, submitControl, fanoutSubmit, resolveSessionTarget,
    getStatus, register, heartbeat, deregister,
    listStudios, attachStudio, detachStudio, sessionStatus,
    joinStudio, renameSession, leasePaths, releaseLeases, who, drainNotices,
    // Session teardown: stop heartbeating and never re-elect again, so a
    // closing session can't bind a fresh in-proc broker on its way out.
    stopHeartbeat: () => { stopped = true; clearInterval(hbTimer); },
  };
}

/**
 * Try to BECOME the broker (STEP A): build a registry + broker-core and bind it
 * ourselves so EADDRINUSE is recoverable. Resolves { won, httpServer, core,
 * brokerId } or { won:false, errno }.
 */
function tryListenBroker({ port, host, authToken, brandPrefix, logRequests = true }) {
  return new Promise((resolve) => {
    // C6: the broker is the consumer that supplies requireExplicitPair from env.
    const requireExplicitPair = process.env.ROBLOX_MCP_REQUIRE_EXPLICIT_PAIR === "1";
    const idleReapMs = (() => {
      const v = Number(process.env.ROBLOX_MCP_BROKER_IDLE_MS);
      return Number.isInteger(v) && v >= 0 ? v : 90_000;
    })();
    const registry = createRegistry({ now: Date.now, thresholds: thresholdsFromEnv(), requireExplicitPair });
    const core = createBrokerCore({ registry, now: Date.now, authToken, brandPrefix, idleReapMs, logRequests });
    const { httpServer } = core;
    const onError = (err) => {
      httpServer.removeListener("listening", onListen);
      resolve({ won: false, errno: err.code, httpServer: null, core: null });
    };
    const onListen = () => {
      httpServer.removeListener("error", onError);
      // Studio polls tick the registry too, but nothing else would expire a
      // stale studio or a gone session while no plugin polls. No reaping:
      // the in-proc broker closes with its session.
      const sweeper = setInterval(() => { try { core.sweep(Date.now()); } catch { /* next tick */ } }, SWEEP_TICK_MS);
      sweeper.unref?.();
      httpServer.once("close", () => clearInterval(sweeper));
      resolve({ won: true, httpServer, core, brokerId: core.brokerId });
    };
    httpServer.once("error", onError);
    httpServer.once("listening", onListen);
    httpServer.listen(port, host);
  });
}

/**
 * Keep a broker up without a session of its own (the companion): bind it, and
 * while another process has the port, try again every retryMs. stop() cuts the
 * open connections, so the port is free once it resolves. Any other bind error is
 * logged, once per code; one that retrying can't fix (a bad port) isn't retried.
 * logRequests: false keeps the broker from logging a line per request.
 */
export function holdBroker({ port, host = "127.0.0.1", authToken = "", brandPrefix = "[gaxia-rbx-tools]", retryMs = 5_000, logRequests = true } = {}) {
  if (!authToken) authToken = loadOrMintMachineToken(); // the same token as ensureBroker
  let held = null, timer = null, stopped = false, binding = null, stopping = null;
  const logged = new Set(["EADDRINUSE"]);
  let watch = null;
  const retry = () => {
    clearTimeout(timer);
    watch?.destroy();
    watch = null;
    if (!stopped) binding = bind();
  };
  const bind = async () => {
    const b = await tryListenBroker({ port, host, authToken, brandPrefix, logRequests }).catch((err) => ({ won: false, errno: err.code || err.message, invalid: true }));
    if (b.won) { held = b; return; }
    if (!logged.has(b.errno)) {
      logged.add(b.errno);
      console.error(`${brandPrefix} cannot bind ${host}:${port}: ${b.errno}`);
    }
    if (stopped || b.invalid) return;
    timer = setTimeout(retry, retryMs);
    // While someone holds the port, keep a bare connection to it: it closes when the
    // holder does, so the port is taken back at once, not at the next retry.
    if (b.errno === "EADDRINUSE") {
      const socket = net.connect({ port, host });
      let connected = false; // one that never connected waits for the timer: no tight loop
      socket.on("connect", () => { connected = true; });
      socket.on("error", () => {});
      socket.on("close", () => { if (watch === socket && connected) setTimeout(() => { if (watch === socket) retry(); }, 50); });
      watch = socket;
    }
  };
  binding = bind();
  return {
    get holding() { return held !== null; },
    stop() {
      stopping ??= (async () => {
        stopped = true;
        clearTimeout(timer);
        watch?.destroy();
        watch = null;
        await binding;
        if (!held) return;
        const { httpServer, core } = held;
        held = null;
        for (const e of core.inFlight.values()) clearTimeout(e.timeout); // their callers are cut off below
        await new Promise((resolve) => { httpServer.close(resolve); httpServer.closeAllConnections(); });
      })();
      return stopping;
    },
  };
}

// No in-proc session API exists on broker-core; the leader drives its OWN
// loopback port like a client, tagged role:"inproc" + exposing httpServer.
function inprocConnection(won) {
  return { role: "inproc", port: won.httpServer.address().port, httpServer: won.httpServer, brokerId: won.brokerId, sharedStudio: true };
}

/**
 * The §3.2 election, STEP A → B → C. Resolves a connection
 * { role, port, httpServer, brokerId } — role "inproc" when we won the bind —
 * or throws. Runs at startup and again whenever a client finds its broker gone.
 */
async function elect({ port, host, authToken, brandPrefix }) {
  // A cloud session's child (started by the companion) never leads: the broker it would
  // hold dies with it, and its env lacks the admin's broker settings. It only connects,
  // waiting while the companion's holdBroker takes a freed port.
  if (process.env.ROBLOX_MCP_SESSION_KIND === "cloud") {
    const deadline = Date.now() + CLOUD_CONNECT_MS;
    for (;;) {
      const c = await connect({ port, host, brandPrefix }); // may throw on "older"
      if (c && !c.__stranger) return c;
      if (Date.now() >= deadline) {
        throw new Error(`${brandPrefix} FATAL: no broker answers on ${host}:${port}${c ? " (held by a non-broker process)" : ""}`);
      }
      await delay(CLOUD_BACKOFF_MS);
    }
  }
  // STEP A — try to become the in-proc leader (direct bind of the real server).
  const a = await tryListenBroker({ port, host, authToken, brandPrefix });
  if (a.won) return inprocConnection(a);
  if (a.errno && a.errno !== "EADDRINUSE") {
    throw new Error(`${brandPrefix} FATAL: cannot bind ${host}:${port}: ${a.errno}`);
  }

  // STEP B — lost the bind: connect to whoever holds the port. While no broker
  // answers, bind again: losing the bind does not mean anyone kept the port.
  // The holder may have gone, and on Linux two FEs binding at once can BOTH
  // lose (libuv sets SO_REUSEADDR, so both bind() calls pass, and the kernel
  // can then refuse both listen() calls). The random backoff stops two such
  // losers from colliding again on every retry.
  for (let i = 0; i < CONNECT_RETRIES; i++) {
    const c = await connect({ port, host, brandPrefix }); // may throw on "older"
    if (c && !c.__stranger) return c;
    if (c && c.__stranger && i >= CONNECT_RETRIES - 1) {
      throw new Error(`${brandPrefix} FATAL: ${host}:${port} is held by a non-broker process`);
    }
    const again = await tryListenBroker({ port, host, authToken, brandPrefix });
    if (again.won) return inprocConnection(again);
    await delay(CONNECT_BACKOFF_MS / 2 + Math.random() * CONNECT_BACKOFF_MS);
  }

  // STEP C — port held by a half-bound/dying broker that never answered: spawn
  // a detached broker, then connect-or-throw.
  spawnDetachedBroker({ port, host, authToken });
  for (let i = 0; i < SPAWN_CONNECT_RETRIES; i++) {
    const c = await connect({ port, host, brandPrefix });
    if (c && !c.__stranger) return c;
    await delay(SPAWN_BACKOFF_MS);
  }
  throw new Error(`${brandPrefix} FATAL: cannot reach or start broker on ${host}:${port}`);
}

export async function ensureBroker({ port, host = "127.0.0.1", authToken = "", brandPrefix = "[gaxia-rbx-tools]", sessionId } = {}) {
  if (!sessionId) sessionId = loadOrMintSessionId();
  // Resolve the machine token once (C4): same source the detached child will use.
  if (!authToken) authToken = loadOrMintMachineToken();
  const reelect = () => elect({ port, host, authToken, brandPrefix });
  const conn = await reelect();
  return makeRemoteClient({ ...conn, host, authToken, sessionId, reelect });
}
