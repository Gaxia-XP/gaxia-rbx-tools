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
 *
 * Nor can the cloud wear the PC out: what it makes the link hold or start has a limit
 * each, and a failure over one message closes that session only.
 */
import { randomUUID } from "node:crypto";
import { forgetSessionId } from "../server/lib/broker/broker-client.mjs";
import { checkCall } from "../server/lib/cloud/companion-policy.mjs";
import { steadyClock } from "./clock.mjs";
import { cloudSessionId, startChild } from "./child.mjs";

const HELD_MS = 2_000; // a poll open this long means the cloud is there
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;
const TICK_MS = 1_000;
const SLEPT_MS = 10_000; // ticks further apart than this: the PC slept
const MAX_ANSWERS = 100; // messages not yet taken by the cloud
const MAX_CLOSES = 1000; // and closes; a real cloud has 32 sessions at most
const MAX_OUTBOX_BYTES = 64 * 1024 * 1024;
const BATCH_BYTES = 1024 * 1024; // a batch grows to about this
const MAX_MESSAGE_BYTES = 15 * 1024 * 1024; // the cloud reads 16 MiB
const MAX_CLOUD_ANSWER_BYTES = 16 * 1024 * 1024;
const MAX_HELD_CHARS = 1024 * 1024; // for one session that waits for room
const MAX_REQUESTS = 200; // without an answer, per session: as many as the cloud allows
const MAX_REFUSED = 32; // refused sessions remembered
const MAX_ID_CHARS = 200;
const MAX_CLIENT_CHARS = 200;
const MAX_REFUSAL_CHARS = 300; // checkCall's message repeats the cloud's words

const SESSION_RE = /^[A-Za-z0-9_-]{8,80}$/;
// Besides tools/call, which is checked, and responses to the child's own requests.
const PASSED = new Set(["initialize", "notifications/initialized", "notifications/cancelled", "ping", "tools/list"]);

const SERVERS = new Set(["roblox", "blender", "shell", "windows", "files"]);
const REFUSED = {
  TOO_MANY_SESSIONS: "This PC already runs as many cloud sessions as it can, and all are busy. Try again when one is done.",
};

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isId = (v) => (typeof v === "string" ? v.length <= MAX_ID_CHARS : Number.isFinite(v));
const isPollAnswer = (a) => isObject(a) && typeof a.relay === "string" && Array.isArray(a.events);
const errorFor = (id, code, message, data) => ({ jsonrpc: "2.0", id, error: { code, message, ...(data && { data }) } });

function checkParams(server, params) {
  try { return checkCall(server, params?.name, params?.arguments); } catch { // a name or action that has no text
    return { ok: false, code: "ACTION_UNKNOWN", message: "This is not a known action." };
  }
}

/** The JSON of a response, null when it isn't any. Throws when it is cut off or too large. */
async function readAnswer(res) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of res.body ?? []) {
    bytes += chunk.length;
    if (bytes > MAX_CLOUD_ANSWER_BYTES) throw new Error("the answer is too large");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return null; }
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
  forgetSession = (identity) => forgetSessionId(cloudSessionId(identity)), // its broker session file
  maxSessions = 6, // cloud sessions with children, however many channels (servers) each has
  idleMs = 30 * 60_000,
  onState = () => {},
  onLost = () => {}, // once per loss: no contact with the cloud for lostMs, time asleep included
  lostMs = 120_000,
  now = Date.now,
  pollTimeoutMs = 40_000,
}) {
  let running = false;
  let state = null;
  let ticker = null;
  let lastTick = 0;
  let wakes = 0; // times the PC woke up
  const clock = steadyClock(now);
  let contactAt = clock(); // when the cloud last answered a poll
  let cut = false; // the last poll got no answer: ask for the next one's at once, which counts as contact
  let lost = false;
  const cuts = new Set(); // each ends one request or wait at once
  const stopping = new Map(); // promise of a child that is ending -> its identity: processes still
  const stoppingIds = new Map(); // identity -> the promise of its Studio child that is ending (it holds the broker session)
  const ended = new Set(); // identities the cloud ended, forgotten once their child is gone

  let boot, polls, relay, ack;
  let failures = 0; // polls failed in a row
  const sessions = new Map(); // `${session}/${server}` -> session

  let outbox = []; // { key, json, bytes, closes, batch }: batch is null until it is first posted
  let batches = 0;
  let posting = false;

  function setState(next) {
    if (next === state) return;
    state = next;
    try { onState(next); } catch (e) { console.error(`[companion] onState failed: ${e?.message}`); }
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
      const answer = await readAnswer(res);
      checkClock();
      giveUp.signal.throwIfAborted();
      return { status: res.status, answer };
    } finally {
      clearTimeout(timer);
      cuts.delete(cut);
    }
  }

  // ── to the cloud ──

  /** Tell of a loss, on each tick and before an answered poll counts as contact again. */
  function checkContact() {
    if (lost || clock() - contactAt <= lostMs) return;
    lost = true;
    try { onLost(); } catch (e) { console.error(`[companion] onLost failed: ${e?.message}`); }
  }

  const withoutKey = (key) => outbox.filter((entry) => entry.key !== key);

  function say(s, body) {
    const json = JSON.stringify({ session: s.session, server: s.server, ...body });
    const bytes = Buffer.byteLength(json);
    if (bytes > MAX_MESSAGE_BYTES) {
      const { id, method } = body.message;
      if (method === undefined && isId(id)) answerError(s, id, "ANSWER_TOO_LARGE", "The answer is too large to send. The command ran.");
      return;
    }
    outbox.push({ key: s.key, json, bytes, closes: body.closed === true, batch: null });
    trim();
    flush();
  }

  // Full: the session of the oldest message ends. Its callers hear of that; of an answer
  // that is only dropped they never would. So a close is never dropped by itself. Too many
  // of those can't come from a real cloud, and a new boot tells it of all at once.
  function trim() {
    const closes = outbox.filter((entry) => entry.closes).length;
    if (closes > MAX_CLOSES) return restart();
    const bytes = outbox.reduce((sum, entry) => sum + entry.bytes, 0);
    if (outbox.length - closes <= MAX_ANSWERS && bytes <= MAX_OUTBOX_BYTES) return;
    const { key } = outbox.find((entry) => !entry.closes);
    if (sessions.has(key)) return abandon(key); // trims again
    outbox = outbox.filter((entry) => entry.key !== key || entry.closes);
    trim();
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

  const wanting = () => [...sessions.values()].filter((s) => !s.refused); // a child, or waiting for room
  const identities = (list) => new Set(list.map((s) => s.identity));

  /** The channels of the cloud session idle longest, none of them waiting for an answer; null when none is idle. */
  function idlest() {
    let found = null;
    for (const identity of identities(wanting())) {
      const channels = wanting().filter((s) => s.identity === identity);
      if (channels.some((s) => s.waiting.size > 0)) continue;
      const usedAt = Math.max(...channels.map((s) => s.usedAt));
      if (!found || usedAt < found.usedAt) found = { channels, usedAt };
    }
    return found?.channels ?? null;
  }

  function drop(s) {
    sessions.delete(s.key);
    if (!s.child) return forgetIfEnded(s.identity);
    const gone = (async () => s.child.stop())().catch(() => {}).then(() => {
      stopping.delete(gone);
      if (stoppingIds.get(s.identity) === gone) stoppingIds.delete(s.identity);
      forgetIfEnded(s.identity);
      fill();
    });
    stopping.set(gone, s.identity);
    if (s.server === "roblox") stoppingIds.set(s.identity, gone);
  }

  /** Forget an ended cloud session's broker session once no channel of it is left and no Studio child of it still ends. */
  function forgetIfEnded(identity) {
    if (!ended.has(identity) || stoppingIds.has(identity)) return;
    if ([...sessions.values()].some((s) => s.identity === identity)) return;
    ended.delete(identity);
    try { forgetSession(identity); } catch {}
  }

  /** Run what one message asks for. Its failure ends that session and goes no further. */
  function guard(s, run) {
    try { run(); } catch {
      if (sessions.get(s.key) === s) end(s);
    }
  }

  /**
   * Start children for the channels that wait for room: those of at most maxSessions
   * cloud sessions run or still end at once (a cloud session counts once, whatever its channels).
   */
  function fill() {
    for (const s of wanting()) {
      // the loop runs over a snapshot: a session ended while an earlier one started gets no child
      // a Studio child of the same cloud session still ending would hold its broker session
      if (s.child || sessions.get(s.key) !== s || (s.server === "roblox" && stoppingIds.has(s.identity))) continue;
      const running = new Set([...identities(wanting().filter((other) => other.child)), ...stopping.values()]);
      if (!running.has(s.identity) && running.size >= maxSessions) continue;
      guard(s, () => begin(s));
    }
  }

  function begin(s) {
    s.child = spawnChild({
      server: s.server, session: s.session, identity: s.identity, client: s.client,
      onMessage: (message) => guard(s, () => fromChild(s, message)),
      onExit: () => childDied(s),
    });
    for (const message of s.held) s.child.send(message);
    s.held = [];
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

  function opened(key, { session, server: name, client, identity }) {
    closed(key);
    const s = {
      key, session, server: name, child: null, refused: null, usedAt: now(),
      identity: typeof identity === "string" && SESSION_RE.test(identity) ? identity : session,
      client: typeof client === "string" && client.length <= MAX_CLIENT_CHARS ? client : undefined,
      held: [], heldChars: 0, // messages for a child that waits for room
      waiting: new Set(), // ids of the cloud's requests without an answer
      asked: new Set(), // ids of the child's own requests without one
    };
    ended.delete(s.identity); // opened again: alive
    if (!identities(wanting()).has(s.identity) && identities(wanting()).size >= maxSessions) {
      const idle = idlest();
      if (idle) {
        const before = boot;
        for (const other of idle) {
          end(other);
          if (boot !== before) return;
        }
      } else s.refused = "TOO_MANY_SESSIONS";
    }
    if (s.refused && sessions.size - wanting().length >= MAX_REFUSED) return say(s, { closed: true });
    sessions.set(key, s);
    fill();
  }

  function childDied(s) {
    if (sessions.get(s.key) !== s) return;
    sessions.delete(s.key);
    for (const id of s.waiting) answerError(s, id, "OUTCOME_UNKNOWN", "The local server stopped.");
    say(s, { closed: true });
    forgetIfEnded(s.identity);
    fill();
  }

  function fromChild(s, message) {
    if (sessions.get(s.key) !== s) return; // it is ending
    if (message.method === undefined) {
      if (s.waiting.delete(message.id)) s.usedAt = now();
    } else if (isId(message.id)) {
      s.asked.add(message.id);
      s.usedAt = now();
    } else if (message.method === "notifications/cancelled") s.asked.delete(message.params?.requestId);
    say(s, { message });
  }

  function toChild(s, message) {
    if (s.child) return s.child.send(message);
    s.heldChars += JSON.stringify(message).length;
    if (s.heldChars > MAX_HELD_CHARS) throw new Error("too much waits for room");
    s.held.push(message);
  }

  // The gate: nothing else calls toChild.
  function fromCloud(s, message) {
    if (!isObject(message)) return; // a batch is none either
    const { id, method } = message;
    if (id !== undefined && !isId(id)) return;
    if (method === undefined) {
      if (!s.asked.delete(id)) return;
      s.usedAt = now();
      return toChild(s, message);
    }
    const isRequest = id !== undefined;
    if (isRequest) s.usedAt = now();
    if (s.refused) {
      if (isRequest) answerError(s, id, s.refused, REFUSED[s.refused]);
      return;
    }
    if (method === "tools/call") {
      const verdict = checkParams(s.server, message.params);
      if (!verdict.ok) {
        const text = JSON.stringify({ error: verdict.message.slice(0, MAX_REFUSAL_CHARS), code: verdict.code });
        if (isRequest) say(s, { message: { jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text }] } } });
        return;
      }
    } else if (!PASSED.has(method)) {
      if (isRequest) say(s, { message: errorFor(id, -32601, "Method not found") });
      return;
    }
    if (method === "notifications/cancelled") {
      const cancelled = message.params?.requestId;
      s.waiting.delete(cancelled);
      const index = s.held.findIndex((held) => held.id !== undefined && held.id === cancelled);
      if (index !== -1) return void s.held.splice(index, 1); // it hasn't reached the child, and won't
    }
    if (isRequest) {
      if (s.waiting.size >= MAX_REQUESTS) throw new Error("too many requests wait");
      s.waiting.add(id);
    }
    toChild(s, message);
  }

  // ── polls ──

  function newBoot() {
    boot = randomUUID();
    polls = 0;
    relay = null;
    ack = 0;
  }

  /** Forget everything here; the cloud does the same when it hears of another boot. */
  function restart() {
    dropAll();
    newBoot();
  }

  function take(answer) {
    if (answer.relay !== relay) { // the cloud restarted: it knows none of these sessions
      dropAll();
      relay = answer.relay;
      ack = 0;
    }
    const before = boot;
    for (const event of answer.events) {
      if (boot !== before) return; // restarted: the rest was for sessions that are gone
      if (!isObject(event) || !(Number.isSafeInteger(event.seq) && event.seq > ack)) continue;
      ack = event.seq;
      if (typeof event.session !== "string" || !SESSION_RE.test(event.session) || !SERVERS.has(event.server)) continue;
      const key = `${event.session}/${event.server}`;
      if (event.type === "end") { // the cloud session ended: its identity is the session name
        ended.add(event.session);
        forgetIfEnded(event.session);
      } else if (event.type === "open") opened(key, event);
      else if (event.type === "close") closed(key);
      else if (event.type === "message" && sessions.has(key)) {
        const s = sessions.get(key);
        guard(s, () => fromCloud(s, event.message));
      }
    }
  }

  /** One poll. Returns whether it was answered. */
  async function poll() {
    const body = JSON.stringify({ boot, poll: ++polls, ack, version, ...(cut && { back: true }) });
    const held = setTimeout(() => setState("connected"), HELD_MS);
    const { status, answer } = await post("/companion/poll", body).catch(() => ({ status: 0 }));
    clearTimeout(held);
    if (!running) return false;
    if (status === 0 || status >= 500) cut = true;
    if (status === 401) revoke();
    if (status === 409 && answer?.code === "OLD_POLL") restart(); // another poll took this boot's place
    if (status !== 200 || !isPollAnswer(answer)) return false;
    checkContact();
    contactAt = clock();
    lost = cut = false;
    setState("connected");
    if (!running) return false; // onState stopped it
    // Not for a boot's first: after an OLD_POLL the wait must grow when the next boot goes the same way.
    if (polls > 1) failures = 0;
    take(answer);
    return true;
  }

  async function pollOn() {
    while (running) {
      const before = wakes;
      const answered = await poll().catch((e) => console.error(`[companion] poll failed: ${e?.message}`));
      if (answered || !running || before !== wakes) continue;
      setState("offline");
      if (!running) return;
      await pause(retryDelay(failures++));
    }
  }

  function tick() {
    checkClock();
    checkContact();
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
      contactAt = clock();
      ticker = setInterval(tick, TICK_MS);
      setState("connecting");
      pollOn();
    },

    /** Resolves when the children are gone. */
    async stop() {
      halt();
      await Promise.all(stopping.keys());
    },
  };
}
