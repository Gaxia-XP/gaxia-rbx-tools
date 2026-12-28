/**
 * server/cloud/companion-relay.mjs
 * The cloud end of the link to a companion, the program on the PC that runs the
 * local MCP servers. A cloud session opens a channel (an MCP SDK Transport) to one
 * server on the PC; the companion long-polls POST /companion/poll for the events
 * of all its channels and posts what its servers say to POST /companion/messages,
 * with its device token in x-mcp-token. Everything is in memory.
 *   poll      { boot, poll, ack, version, back? } -> { relay, events }
 *   messages  { boot, batch, items } -> { ok: true }
 *   unpair    (no body) -> { ok: true }: the device revokes itself
 *   place     { session, name } -> the bytes of a place file that session uploaded, or 404
 *
 * At most once. An event leaves the queue when it is written to a poll, whatever
 * happens to that response, and no message is written again. A request waits for
 * its answer and gets exactly one, the child's or a JSON-RPC error:
 *   queued  -> COMPANION_OFFLINE  nobody polls (on send, and when polling stops), or too much waits
 *           -> NOT_DELIVERED      its channel closed first
 *   written -> NOT_DELIVERED      the first poll after it acks less: nothing ran
 *           -> OUTCOME_UNKNOWN    another boot polls, polling stops, or the channel closes
 * One its caller cancels gets nothing, and isn't written if it was still queued.
 * Whatever comes for it later is dropped. Notifications, and responses to the
 * child's own requests, wait for nothing: a lost one is forgotten.
 *
 * When an "open" is lost its channel closes, and opening another is the session's
 * job. A lost "close" is told again, ahead of any later "open" of that name. So the
 * two ends can't disagree for good.
 *
 * What this needs from the companion:
 *   - `poll` is 1 for a boot's first poll and one higher for each next one. A number
 *     not above the highest seen gets 409 OLD_POLL and changes nothing, so a poll that
 *     a proxy delivers late can't undo a newer one
 *   - it runs nothing from the answer of a poll it gave up on, since the next poll's
 *     lower ack has told the caller that nothing ran
 *   - `ack` is the highest `seq` received from this `relay`, 0 for a new one. Only a
 *     seq its last poll was sent moves it; any other value is no news
 *   - a "close" for a session it doesn't have is ignored, and after a "close" it
 *     posts nothing more from that child: a new channel may have the same name
 */
import { randomUUID } from "node:crypto";
import { createCommandQueue, readBody } from "../lib/broker/http-bridge.mjs";
import { PLUGIN_TOKEN_RE, sha256Hex } from "./crypto.mjs";
import { sendJson } from "./relay.mjs";

// What one device can make the server hold.
export const MAX_CHANNELS = 32;
export const MAX_QUEUED_EVENTS = 500;
export const MAX_QUEUED_BYTES = 8 * 1024 * 1024;
export const MAX_WAITING = 200; // requests without an answer, per channel
const MAX_BATCHES = 1000; // batch ids remembered; the companion keeps at most 100 waiting
const MAX_OLD_BOOTS = 20;

const BODY_TIMEOUT_MS = 30_000;
const TOKEN_CACHE_MS = 60_000;
// By then the companion has ended its idle children itself: an untold "close" doesn't matter.
export const LINK_KEEP_MS = 30 * 60_000;

const ERROR_TEXT = {
  COMPANION_OFFLINE: "the companion on the PC is not connected; nothing ran",
  TOO_MUCH_WAITING: "too many messages are waiting for the companion on the PC; this one was not sent and nothing ran",
  NOT_DELIVERED: "the message did not reach the PC; nothing ran",
  OUTCOME_UNKNOWN: "the PC went away after it got the message; it may have run",
};

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isName = (v) => typeof v === "string" && v.length > 0 && v.length <= 128;
const isPollBody = (b) => isObject(b) && isName(b.boot) && Number.isSafeInteger(b.poll) && b.poll >= 1 &&
  Number.isSafeInteger(b.ack) && b.ack >= 0 && isName(b.version);
const isItem = (i) => isObject(i) && isName(i.session) && isName(i.server) && (i.closed === true || isObject(i.message));
const isMessagesBody = (b) => isObject(b) && isName(b.boot) && (isName(b.batch) || Number.isSafeInteger(b.batch)) &&
  Array.isArray(b.items) && b.items.every(isItem);

const keyOf = ({ session, server }) => `${session}/${server}`;

/** Remember `value` in `set`, forgetting the oldest above `max`. */
function remember(set, value, max) {
  set.add(value);
  if (set.size > max) set.delete(set.values().next().value);
}

export function createCompanionRelay({
  store,
  now = Date.now,
  pollHoldMs = 20_000,
  offlineMs = 45_000,
  maxBodyBytes = 16 * 1024 * 1024,
  log = (line) => console.error(line),
  onUnpaired = () => {}, // (device) after a companion revoked itself
  placeFor = () => null, // (deviceId, session, name) -> { bytes, sha256 } of an uploaded place file
} = {}) {
  const relayId = randomUUID();
  const links = new Map(); // device id -> link
  const tokenCache = new Map(); // token hash -> { device, at }
  let forgets = 0; // counts forgetDevice calls
  // One counter for all devices, above every seq of a relay before this one: an ack left
  // from that one can't pass for an ack of this one.
  let seq = Date.now() * 1000;
  let closed = false;

  // ── devices ──

  async function deviceFor(req) {
    const token = String(req.headers["x-mcp-token"] || "");
    if (!PLUGIN_TOKEN_RE.test(token)) return null;
    const hash = sha256Hex(token);
    const hit = tokenCache.get(hash);
    if (hit && now() - hit.at < TOKEN_CACHE_MS) return hit.device;
    for (;;) {
      const before = forgets;
      const device = await store.deviceByToken(hash);
      if (before !== forgets) continue; // it may be the device that was just forgotten
      if (device) tokenCache.set(hash, { device, at: now() });
      else tokenCache.delete(hash);
      return device;
    }
  }

  /** The caller's device when it is a companion; else null, with the request answered. */
  async function companionFor(req, res) {
    let device;
    try { device = await deviceFor(req); } catch (e) {
      log(`[cloud] companion token lookup failed: ${e.message}`);
      sendJson(res, 503, { error: "try again later" });
      return null;
    }
    if (!device) {
      sendJson(res, 401, { error: "unauthorized: this companion is not paired (or was disconnected)" });
      return null;
    }
    if (device.kind !== "companion") {
      sendJson(res, 403, { error: "forbidden: this token is not a companion's" });
      return null;
    }
    return device;
  }

  // ── links: one per device ──

  function linkFor(deviceId) {
    let link = links.get(deviceId);
    if (!link) {
      link = {
        deviceId, boot: null, polls: 0, oldBoots: new Set(), batches: new Set(), version: null,
        channels: new Map(), // `${session}/${server}` -> channel
        queue: createCommandQueue(), // of { type, channel, body, size, request? }
        written: [], // what the last poll got: { seq, type, channel, request }
        acked: 0, parked: null, lastPollAt: -Infinity, timer: null,
      };
      links.set(deviceId, link);
    }
    return link;
  }

  const isOnline = (link) => link.parked !== null || now() - link.lastPollAt < offlineMs;

  /** A poll came or ended: the companion is offline when none comes for offlineMs. */
  function polled(link) {
    link.lastPollAt = now();
    watch(link);
  }

  function watch(link) {
    clearTimeout(link.timer);
    link.timer = setTimeout(() => {
      if (!isOnline(link)) wentQuiet(link);
      else if (!link.parked) watch(link); // the timer ran a little ahead of the clock
    }, Math.max(1, link.lastPollAt + offlineMs - now()));
  }

  // The channels stay: the same boot may come back with its children alive.
  function wentQuiet(link) {
    for (const ch of [...link.channels.values()]) {
      for (const request of [...ch.waiting.values()]) {
        if (!request.written) unqueue(link, (entry) => entry.request === request);
        fail(ch, request, request.written ? "OUTCOME_UNKNOWN" : "COMPANION_OFFLINE");
      }
    }
  }

  function unqueue(link, matches) {
    const { pending } = link.queue;
    pending.splice(0, pending.length, ...pending.filter((entry) => !matches(entry)));
  }

  function dropLink(link, status, body) {
    links.delete(link.deviceId);
    if (link.parked) link.parked(status, body);
    clearTimeout(link.timer);
    for (const ch of [...link.channels.values()]) endChannel(ch, false);
  }

  // ── channels ──

  function report(ch, error) {
    try {
      if (ch.transport.onerror) ch.transport.onerror(error);
      else log(`[cloud] companion channel: ${error.message}`);
    } catch (e) { log(`[cloud] companion channel: ${e.message}`); }
  }

  function hear(ch, message) {
    try { ch.transport.onmessage?.(message); } catch (e) { report(ch, e); }
  }

  function hearError(ch, id, code, text = ERROR_TEXT[code]) {
    hear(ch, { jsonrpc: "2.0", id, error: { code: -32000, message: text, data: { code } } });
  }

  function fail(ch, request, code) {
    if (ch.waiting.get(request.id) !== request) return; // answered already
    ch.waiting.delete(request.id);
    hearError(ch, request.id, code);
  }

  const closeEntry = (ch) => ({ type: "close", channel: ch, body: {}, size: 0 });

  /** Close a channel from either side. `tell`: the companion may still have a child for it. */
  function endChannel(ch, tell) {
    if (ch.closed) return;
    ch.closed = true;
    const { link } = ch;
    link.channels.delete(ch.key);
    unqueue(link, (entry) => entry.channel === ch);
    if (tell && ch.opened) link.queue.deliverOrQueue(closeEntry(ch));
    for (const request of [...ch.waiting.values()]) fail(ch, request, request.written ? "OUTCOME_UNKNOWN" : "NOT_DELIVERED");
    try { ch.transport.onclose?.(); } catch (e) { report(ch, e); }
  }

  function send(ch, message) {
    if (!ch.started || ch.closed) throw new Error(`the channel is ${ch.closed ? "closed" : "not started"}`);
    const { link } = ch;
    if (message.method === "notifications/cancelled") {
      // The caller gave up: no answer is due any more, and one still queued must not run later.
      const request = ch.waiting.get(message.params?.requestId);
      if (request) ch.waiting.delete(request.id);
      if (request && !request.written) return unqueue(link, (queued) => queued.request === request);
    }
    const isRequest = message.method !== undefined && message.id !== undefined;
    const size = Buffer.byteLength(JSON.stringify(message));
    const { pending } = link.queue;
    const full = pending.length >= MAX_QUEUED_EVENTS || pending.reduce((sum, entry) => sum + entry.size, size) > MAX_QUEUED_BYTES ||
      (isRequest && ch.waiting.size >= MAX_WAITING);
    if (full || (isRequest && !isOnline(link))) {
      const code = "COMPANION_OFFLINE";
      const text = isOnline(link) ? ERROR_TEXT.TOO_MUCH_WAITING : ERROR_TEXT[code];
      if (isRequest) return hearError(ch, message.id, code, text);
      throw Object.assign(new Error(text), { code });
    }
    const entry = { type: "message", channel: ch, body: { message }, size };
    if (isRequest) {
      entry.request = { id: message.id, written: false };
      ch.waiting.set(message.id, entry.request);
    }
    link.queue.deliverOrQueue(entry);
  }

  /**
   * `identity` stays the same for every channel of one cloud MCP session (its id), while
   * `session` names one channel: the PC keys the child's broker session on the identity.
   */
  function open(deviceId, { session, server, client, identity }) {
    if (closed) throw new Error("the cloud server is shutting down");
    const link = linkFor(deviceId);
    const key = keyOf({ session, server });
    if (link.channels.has(key)) throw new Error(`a channel to ${key} is already open`);
    if (link.channels.size >= MAX_CHANNELS) {
      throw Object.assign(new Error(`this PC already has ${MAX_CHANNELS} cloud sessions`), { code: "TOO_MANY_SESSIONS" });
    }
    const ch = {
      link, key, session, server,
      started: false, opened: false, closed: false, // opened: its "open" was written to a poll
      waiting: new Map(), // request id -> { id, written }
      transport: {
        async start() {
          if (ch.started || ch.closed) throw new Error("the channel was started or closed before");
          ch.started = true;
          link.queue.deliverOrQueue({ type: "open", channel: ch, body: { client, ...(identity && { identity }) }, size: 0 });
        },
        async send(message) { send(ch, message); },
        async close() { endChannel(ch, true); },
      },
    };
    link.channels.set(key, ch);
    return ch.transport;
  }

  // ── POST /companion/poll ──

  function write(link, res, entries) {
    link.written = entries.map(({ type, channel, request }) => ({ seq: ++seq, type, channel, request }));
    const events = entries.map(({ type, channel, body }, i) => (
      { seq: link.written[i].seq, session: channel.session, server: channel.server, type, ...body }
    ));
    for (const { type, channel, request } of entries) {
      if (type === "open") channel.opened = true;
      if (request) request.written = true;
    }
    sendJson(res, 200, { relay: relayId, events });
  }

  function park(link, res) {
    const leave = () => {
      clearTimeout(hold);
      unpark();
      link.parked = null;
      polled(link);
    };
    const reply = (status, body) => {
      leave();
      sendJson(res, status, body);
    };
    const hold = setTimeout(() => reply(200, { relay: relayId, events: [] }), pollHoldMs);
    // res, not req: once its body is read, a request emits "close" even with the socket still open.
    const unpark = link.queue.parkWaiter((entry) => {
      if (res.destroyed) return false;
      leave();
      write(link, res, [entry]);
      return true;
    }, res, leave);
    link.parked = reply;
  }

  // The companion started again: the children of the boot before are gone.
  function changeBoot(link, boot) {
    if (link.boot !== null) remember(link.oldBoots, link.boot, MAX_OLD_BOOTS);
    link.boot = boot;
    link.acked = 0;
    link.batches.clear();
    link.written = [];
    unqueue(link, (entry) => entry.type === "close");
    for (const ch of [...link.channels.values()]) if (ch.opened) endChannel(ch, false);
  }

  function settleWritten(link, ack) {
    if (link.written.some((event) => event.seq === ack)) link.acked = ack;
    const lost = link.written.filter((event) => event.seq > link.acked);
    link.written = [];
    // Requests first: one lost together with its channel's "open" never ran.
    for (const { channel, request } of lost) if (request) fail(channel, request, "NOT_DELIVERED");
    for (const { type, channel } of lost) {
      if (type === "open") endChannel(channel, true);
      if (type === "close") link.queue.pending.unshift(closeEntry(channel));
    }
  }

  function poll(device, body, res) {
    if (res.destroyed) return; // given up while its body was read
    const link = linkFor(device.id);
    if (link.oldBoots.has(body.boot) || (body.boot === link.boot && body.poll <= link.polls)) {
      return sendJson(res, 409, { error: "a newer poll took this one's place", code: "OLD_POLL" });
    }
    if (link.parked) link.parked(200, { relay: relayId, events: [] });
    if (!isOnline(link)) wentQuiet(link); // its timer may be late
    link.version = body.version;
    polled(link);
    if (body.boot === link.boot) settleWritten(link, body.ack);
    else changeBoot(link, body.boot);
    link.polls = body.poll;
    const entries = link.queue.pending.splice(0);
    // `back`: the PC had lost us, and ends its shell commands unless it hears from us soon.
    if (entries.length > 0 || body.back === true) write(link, res, entries);
    else park(link, res);
  }

  // ── POST /companion/messages ──

  function messages(device, body, res) {
    const link = links.get(device.id);
    if (link && link.boot === body.boot && !link.batches.has(body.batch)) {
      remember(link.batches, body.batch, MAX_BATCHES);
      for (const item of body.items) receive(link, item);
    }
    sendJson(res, 200, { ok: true });
  }

  function receive(link, item) {
    const ch = link.channels.get(keyOf(item));
    if (!ch || !ch.opened) return; // from a child of an earlier channel with this name
    if (item.closed === true) return endChannel(ch, true);
    const { message } = item;
    if (message.method === undefined) {
      const request = ch.waiting.get(message.id);
      if (!request || !request.written) return; // it got its error already
      ch.waiting.delete(message.id);
    }
    hear(ch, message);
  }

  // ── POST /companion/place ──

  function place(device, { session, name }, res) {
    const file = placeFor(device.id, session, name);
    if (!file) return sendJson(res, 404, { error: "no such file" });
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": file.bytes.length, "x-sha256": file.sha256, "cache-control": "no-store" });
    res.end(file.bytes);
  }

  // ── POST /companion/unpair ──

  async function unpair(device, _body, res) {
    try { await store.revokeDevice(device.user_id, device.id, now()); } catch (e) {
      log(`[cloud] companion unpair failed: ${e.message}`);
      return sendJson(res, 503, { error: "try again later" });
    }
    forgetDevice(device.id);
    onUnpaired(device);
    sendJson(res, 200, { ok: true });
  }

  /** Forget a revoked device at once: its cached token, its poll and its channels. */
  function forgetDevice(deviceId) {
    forgets++;
    for (const [hash, hit] of tokenCache) if (hit.device.id === deviceId) tokenCache.delete(hash);
    const link = links.get(deviceId);
    if (link) dropLink(link, 401, { error: "unauthorized: this companion was disconnected" });
  }

  return {
    links,
    /** The companion's routes. Returns false when `path` isn't one. */
    async handle(req, res, path) {
      const routes = {
        "/companion/poll": [isPollBody, poll],
        "/companion/messages": [isMessagesBody, messages],
        "/companion/unpair": [() => true, unpair],
        "/companion/place": [(b) => isObject(b) && isName(b.session) && isName(b.name), place],
      };
      if (req.method !== "POST" || !Object.hasOwn(routes, path)) return false;
      const [isValid, run] = routes[path];
      if (!(await companionFor(req, res))) {
        req.resume();
        return true;
      }
      readBody(req, res, async (text) => {
        let body;
        try { body = JSON.parse(text); } catch {}
        if (!isValid(body)) return sendJson(res, 400, { error: "bad request" });
        const device = await companionFor(req, res); // again: it may have been revoked meanwhile
        if (!device) return;
        if (closed) return sendJson(res, 503, { error: "the cloud server is shutting down" });
        run(device, body, res);
      }, { maxBodyBytes, bodyTimeoutMs: BODY_TIMEOUT_MS });
      return true;
    },

    /** { version } of the device's companion while it polls, else null. */
    online(deviceId) {
      const link = links.get(deviceId);
      return link && isOnline(link) ? { version: link.version } : null;
    },

    /** A channel (MCP SDK Transport) to `server` on the PC, for the cloud session `session`. */
    open,

    /**
     * The cloud MCP session `identity` has ended: the PC may forget what it kept for it
     * (the broker session file). Told once, after its channels' closes; a lost one isn't
     * told again, and nothing is told to a device with no link.
     */
    endSession(deviceId, identity) {
      const link = links.get(deviceId);
      if (closed || !link) return;
      link.queue.deliverOrQueue({ type: "end", channel: { session: identity, server: "roblox" }, body: {}, size: 0 });
    },

    forgetDevice,

    /** Settle what waits for companions that went quiet, and drop links long offline without a channel. */
    sweep() {
      for (const link of [...links.values()]) {
        if (isOnline(link)) continue;
        wentQuiet(link);
        if (link.channels.size === 0 && now() - link.lastPollAt > LINK_KEEP_MS) dropLink(link);
      }
    },

    close() {
      closed = true;
      for (const link of [...links.values()]) dropLink(link, 503, { error: "the cloud server is shutting down" });
    },
  };
}
