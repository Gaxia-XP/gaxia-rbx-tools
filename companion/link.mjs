/**
 * companion/link.mjs
 * The PC end of the link to the cloud; server/cloud/companion-relay.mjs is the other
 * end, and its header describes the wire. One long poll brings the events of all cloud
 * sessions. Each session gets a local MCP server of its own (child.mjs), and what that
 * says goes back in numbered batches.
 *
 * It is also the gate: whatever the cloud sends, a child gets only the methods in
 * PASSED and only the calls that checkCall allows.
 *
 * Nothing runs twice. Events are run only from the answer of the poll that is open now;
 * one given up (too slow, or the PC slept) is never looked at again, and the next poll's
 * ack tells the cloud so. A batch is posted until the cloud takes it, under one id.
 */
import { randomUUID } from "node:crypto";
import { checkCall } from "../server/lib/companion-policy.mjs";
import { startChild } from "./child.mjs";

const HELD_MS = 2_000; // a poll open this long means the cloud is there
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;
const TICK_MS = 1_000;
const SLEPT_MS = 10_000; // ticks further apart than this: the PC slept
const MAX_WAITING = 100; // messages not yet taken by the cloud
const BATCH_BYTES = 1024 * 1024; // a batch grows to about this
const MAX_MESSAGE_BYTES = 15 * 1024 * 1024; // the cloud reads 16 MiB

const SESSION_RE = /^[A-Za-z0-9_-]{8,80}$/;
// Besides tools/call, which is checked, and responses to the child's own requests.
const PASSED = new Set(["initialize", "notifications/initialized", "notifications/cancelled", "ping", "tools/list"]);

const REFUSED = {
  SERVER_OFF: "Cloud sessions can't use this server.",
  TOO_MANY_SESSIONS: "This PC already runs as many cloud sessions as it can, and all are busy. Try again when one is done.",
};

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v) => typeof v === "string" || Number.isSafeInteger(v);
const isPollAnswer = (a) => isObject(a) && typeof a.relay === "string" && Array.isArray(a.events);
const errorFor = (id, code, message, data) => ({ jsonrpc: "2.0", id, error: { code, message, ...(data && { data }) } });

function checkParams(server, params) {
  try { return checkCall(server, params?.name, params?.arguments); } catch { // a name or action that has no text
    return { ok: false, code: "ACTION_UNKNOWN", message: "This is not a known action." };
  }
}

/**
 * One link, started once. onState gets "connecting", "connected", "offline" or
 * "revoked"; after "revoked" the link has stopped by itself. `now` and `pollTimeoutMs`
 * are for tests.
 */
export function createLink({
  server, token, version,
  fetch = globalThis.fetch,
  spawnChild = startChild,
  maxSessions = 6,
  idleMs = 30 * 60_000,
  onState = () => {},
  now = Date.now,
  pollTimeoutMs = 40_000,
}) {
  let running = false;
  let state = null;
  let ticker = null;
  let lastTick = 0;
  let wakes = 0; // times the PC woke up
  const cuts = new Set(); // each ends one request or wait at once
  const stopping = new Set(); // promises of children that are ending

  let boot, polls, relay, ack;
  let failures = 0; // polls failed in a row
  const sessions = new Map(); // `${session}/${server}` -> session

  let outbox = []; // { key, json, batch }: batch is null until it is first posted
  let batches = 0;
  let posting = false;

  function setState(next) {
    if (next === state) return;
    state = next;
    onState(next);
  }

  // ── requests, waits and sleep ──

  function cutAll() {
    for (const cut of [...cuts]) cut();
  }

  // Timers stand still or fire late around a sleep, so the clock tells. What was open
  // across it is given up, and nothing waits any longer.
  function checkClock() {
    const slept = now() - lastTick > SLEPT_MS;
    lastTick = now();
    if (!slept) return;
    wakes++;
    failures = 0;
    cutAll();
  }

  function pause(ms) {
    return new Promise((resolve) => {
      const cut = () => {
        clearTimeout(timer);
        cuts.delete(cut);
        resolve();
      };
      const timer = setTimeout(cut, ms);
      cuts.add(cut);
    });
  }

  const retryDelay = (failed) => Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** failed);

  /** POST to the cloud. Throws when no whole answer came in time. */
  async function post(path, body) {
    const giveUp = new AbortController();
    const cut = () => giveUp.abort();
    const timer = setTimeout(cut, pollTimeoutMs);
    cuts.add(cut);
    try {
      const res = await fetch(new URL(path, server), {
        method: "POST", body, signal: giveUp.signal,
        redirect: "error", // the token goes nowhere else
        headers: { "x-mcp-token": token, "content-type": "application/json" },
      });
      const answer = await res.json().catch(() => null);
      checkClock();
      giveUp.signal.throwIfAborted();
      return { status: res.status, answer };
    } finally {
      clearTimeout(timer);
      cuts.delete(cut);
    }
  }

  // ── to the cloud ──

  const withoutKey = (key) => outbox.filter((entry) => entry.key !== key);

  function say(s, body) {
    const json = JSON.stringify({ session: s.session, server: s.server, ...body });
    if (Buffer.byteLength(json) > MAX_MESSAGE_BYTES) {
      const { id, method } = body.message;
      if (method === undefined) answerError(s, id, "ANSWER_TOO_LARGE", "The answer is too large to send. The command ran.");
      return;
    }
    outbox.push({ key: s.key, json, batch: null });
    while (outbox.length > MAX_WAITING) {
      // Its callers hear of the session's end; they would never hear of a dropped answer.
      const { key } = outbox[0];
      if (sessions.has(key)) abandon(key);
      else outbox.shift();
    }
    flush();
  }

  function answerError(s, id, code, message) {
    say(s, { message: errorFor(id, -32000, message, { code }) });
  }

  /** The entries to post now: those posted before, else as many as fit a new batch. */
  function nextBatch() {
    if (outbox[0].batch === null) {
      batches++;
      let bytes = 0;
      for (const entry of outbox) {
        bytes += entry.json.length;
        if (bytes > BATCH_BYTES && entry !== outbox[0]) break;
        entry.batch = batches;
      }
    }
    return outbox.filter((entry) => entry.batch === outbox[0].batch);
  }

  async function flush() {
    if (posting) return;
    posting = true;
    await null; // what is said in one go travels together
    let failed = 0;
    while (running && outbox.length > 0) {
      const entries = nextBatch();
      const { batch } = entries[0];
      const before = wakes;
      const body = `{"boot":"${boot}","batch":${batch},"items":[${entries.map((entry) => entry.json).join(",")}]}`;
      const { status, answer } = await post("/companion/messages", body).catch(() => ({ status: 0 }));
      if (!running) break;
      if (status === 401) revoke();
      else if (status === 200 && answer?.ok === true) {
        outbox = outbox.filter((entry) => entry.batch !== batch);
        failed = 0;
      } else if (status === 400 || status === 413) { // it never will take these
        outbox = outbox.filter((entry) => entry.batch !== batch);
        for (const { key } of entries) if (sessions.has(key)) abandon(key);
      } else if (before === wakes) await pause(retryDelay(failed++));
    }
    posting = false;
  }

  // ── sessions ──

  const withChild = () => [...sessions.values()].filter((s) => s.child);

  function drop(s) {
    sessions.delete(s.key);
    if (!s.child) return;
    const gone = Promise.resolve(s.child.stop()).finally(() => stopping.delete(gone));
    stopping.add(gone);
  }

  /** End a session from this side. */
  function end(s) {
    drop(s);
    say(s, { closed: true });
  }

  /** End a session whose messages can't be delivered. */
  function abandon(key) {
    outbox = withoutKey(key);
    end(sessions.get(key));
  }

  function dropAll() {
    outbox = [];
    for (const s of [...sessions.values()]) drop(s);
  }

  /** The cloud closed it: nothing more is posted for that name. */
  function closed(key) {
    outbox = withoutKey(key);
    if (sessions.has(key)) drop(sessions.get(key));
  }

  function opened(key, { session, server: name, client }) {
    closed(key);
    const s = {
      key, session, server: name, child: null, refused: null, usedAt: now(),
      waiting: new Set(), // ids of the cloud's requests without an answer
      asked: new Set(), // ids of the child's own requests without one
    };
    if (name !== "roblox") s.refused = "SERVER_OFF";
    else if (withChild().length >= maxSessions) {
      const [idle] = withChild().filter((other) => other.waiting.size === 0).sort((a, b) => a.usedAt - b.usedAt);
      if (idle) end(idle);
      else s.refused = "TOO_MANY_SESSIONS";
    }
    sessions.set(key, s);
    if (s.refused) return;
    s.child = spawnChild({
      server: name, session, client,
      onMessage: (message) => fromChild(s, message),
      onExit: () => childDied(s),
    });
  }

  function childDied(s) {
    if (sessions.get(s.key) !== s) return;
    sessions.delete(s.key);
    for (const id of s.waiting) answerError(s, id, "OUTCOME_UNKNOWN", "The local server stopped.");
    say(s, { closed: true });
  }

  function fromChild(s, message) {
    if (sessions.get(s.key) !== s) return; // it is ending
    s.usedAt = now();
    if (message.method === undefined) s.waiting.delete(message.id);
    else if (isId(message.id)) s.asked.add(message.id);
    else if (message.method === "notifications/cancelled") s.asked.delete(message.params?.requestId);
    say(s, { message });
  }

  // The gate: s.child.send is called here and nowhere else.
  function fromCloud(s, message) {
    if (!isObject(message)) return; // a batch is none either
    s.usedAt = now();
    const { id, method } = message;
    if (method === undefined) {
      if (s.asked.delete(id)) s.child.send(message);
      return;
    }
    const isRequest = isId(id);
    if (s.refused) {
      if (isRequest) answerError(s, id, s.refused, REFUSED[s.refused]);
      return;
    }
    if (method === "tools/call") {
      const verdict = checkParams(s.server, message.params);
      if (!verdict.ok) {
        const text = JSON.stringify({ error: verdict.message, code: verdict.code });
        if (isRequest) say(s, { message: { jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text }] } } });
        return;
      }
    } else if (!PASSED.has(method)) {
      if (isRequest) say(s, { message: errorFor(id, -32601, "Method not found") });
      return;
    }
    if (method === "notifications/cancelled") s.waiting.delete(message.params?.requestId);
    if (isRequest) s.waiting.add(id);
    s.child.send(message);
  }

  // ── polls ──

  function newBoot() {
    boot = randomUUID();
    polls = 0;
    relay = null;
    ack = 0;
  }

  function take(answer) {
    if (answer.relay !== relay) { // the cloud restarted: it knows none of these sessions
      dropAll();
      relay = answer.relay;
      ack = 0;
    }
    for (const event of answer.events) {
      if (!isObject(event) || !(Number.isSafeInteger(event.seq) && event.seq > ack)) continue;
      ack = event.seq;
      if (typeof event.session !== "string" || !SESSION_RE.test(event.session) || typeof event.server !== "string") continue;
      const key = `${event.session}/${event.server}`;
      if (event.type === "open") opened(key, event);
      else if (event.type === "close") closed(key);
      else if (event.type === "message" && sessions.has(key)) fromCloud(sessions.get(key), event.message);
    }
  }

  /** One poll. Returns whether it was answered. */
  async function poll() {
    const body = JSON.stringify({ boot, poll: ++polls, ack, version });
    const held = setTimeout(() => setState("connected"), HELD_MS);
    const { status, answer } = await post("/companion/poll", body).catch(() => ({ status: 0 }));
    clearTimeout(held);
    if (!running) return false;
    if (status === 401) revoke();
    if (status === 409 && answer?.code === "OLD_POLL") { // another poll took this boot's place
      dropAll();
      newBoot();
    }
    if (status !== 200 || !isPollAnswer(answer)) return false;
    setState("connected");
    // Not for a boot's first: after an OLD_POLL the wait must grow when the next boot goes the same way.
    if (polls > 1) failures = 0;
    take(answer);
    return true;
  }

  async function pollOn() {
    while (running) {
      const before = wakes;
      if (await poll() || !running || before !== wakes) continue;
      setState("offline");
      await pause(retryDelay(failures++));
    }
  }

  function tick() {
    checkClock();
    for (const s of [...sessions.values()]) {
      if (s.waiting.size === 0 && now() - s.usedAt > idleMs) end(s);
    }
  }

  function halt() {
    running = false;
    clearInterval(ticker);
    dropAll();
    cutAll();
  }

  function revoke() {
    halt();
    setState("revoked");
  }

  return {
    start() {
      running = true;
      newBoot();
      lastTick = now();
      ticker = setInterval(tick, TICK_MS);
      setState("connecting");
      pollOn();
    },

    /** Resolves when the children are gone. */
    async stop() {
      halt();
      await Promise.all(stopping);
    },
  };
}
