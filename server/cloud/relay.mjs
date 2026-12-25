/**
 * server/cloud/relay.mjs
 * The plugin side of the cloud server. A Studio window polls here the way it
 * polls the local server (GET /poll, POST /result/<id>, GET /studio/control-poll,
 * GET /studio/sessions), with its device token in x-mcp-token instead of the
 * local shared secret. Commands wait in one queue per (device, Studio window),
 * in memory: a restart drops queued commands, and their callers get an error.
 */
import { randomUUID } from "node:crypto";
import { createCommandQueue, readBody, watchdogBudget } from "../lib/broker/http-bridge.mjs";
import { PLUGIN_TOKEN_RE, sha256Hex } from "./crypto.mjs";
import { PLAY_REQUIRED, VIA_SERVER, WHILE_PLAYING, PLAY_SIDE, NO_PLAY_COPY, isPlaySide, pickPlayCopy, sideFrom, testAround } from "../lib/broker/play-route.mjs";

const STUDIO_ID_RE = /^[0-9a-fA-F:-]{8,64}$/;

export function sendJson(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(text);
}

function labelFrom(req) {
  let raw = String(req.headers["x-studio-label"] || "").slice(0, 160);
  const hex = String(req.headers["x-studio-label-hex"] || "").slice(0, 640);
  if (/^(?:[0-9a-fA-F]{2})+$/.test(hex)) raw = Buffer.from(hex, "hex").toString("utf8").replace(/�/g, "");
  return raw.replace(/[\x00-\x1F\x7F]/g, "").slice(0, 80);
}

export function createRelay({
  store,
  now = Date.now,
  pollHoldMs = 20_000,
  controlHoldMs = 15_000,
  windowStaleMs = 45_000,
  maxBodyBytes = 8 * 1024 * 1024,
  bodyTimeoutMs = 30_000,
  tokenCacheMs = 60_000,
  log = (line) => console.error(line),
} = {}) {
  const windows = new Map(); // `${deviceId}/${studioId}` -> window
  const inFlight = new Map(); // command id -> { resolve, timeout, key }
  const tokenCache = new Map(); // token hash -> { device, at }
  const touchedAt = new Map(); // device id -> last store touch

  async function deviceFor(req) {
    const token = String(req.headers["x-mcp-token"] || "");
    if (!PLUGIN_TOKEN_RE.test(token)) return null;
    const hash = sha256Hex(token);
    const hit = tokenCache.get(hash);
    if (hit && now() - hit.at < tokenCacheMs) return hit.device;
    const device = await store.deviceByToken(hash);
    if (device) tokenCache.set(hash, { device, at: now() });
    else tokenCache.delete(hash);
    return device;
  }

  // Forget a revoked device at once: its cached token, its windows and their queued commands.
  function forgetDevice(deviceId) {
    for (const [hash, hit] of tokenCache) if (hit.device.id === deviceId) tokenCache.delete(hash);
    for (const [key, w] of windows) {
      if (w.deviceId !== deviceId) continue;
      windows.delete(key);
      failQueued(w, "this Studio was disconnected from the cloud server");
    }
  }

  function failQueued(w, why) {
    for (const q of [w.queue, w.ctrl]) {
      for (const cmd of q.pending.splice(0)) finish(cmd.id, { error: why, code: "STUDIO_GONE" });
    }
  }

  function finish(id, result) {
    const h = inFlight.get(id);
    if (!h) return false;
    clearTimeout(h.timeout);
    inFlight.delete(id);
    h.resolve(result);
    return true;
  }

  function windowFor(device, req, isControl) {
    const raw = String(req.headers["x-studio-id"] || "");
    const studioId = STUDIO_ID_RE.test(raw) ? raw.toLowerCase() : "legacy";
    const key = `${device.id}/${studioId}`;
    let w = windows.get(key);
    const play = String(req.headers["x-studio-play"] || "") === "1";
    // Plugins since 8.4 always send x-studio-side ("edit" in an Edit window); older ones never do.
    const sideRaw = req.headers["x-studio-side"];
    const side = sideFrom(sideRaw);
    const knowsSide = sideRaw !== undefined;
    if (!w) {
      w = {
        key, studioId, deviceId: device.id, userId: device.user_id, deviceName: device.name,
        label: "", placeId: null, play, playCopy: knowsSide ? isPlaySide(side) : !isControl && play, side, parent: null,
        firstSeenAt: now(), lastPollAt: 0,
        queue: createCommandQueue(), ctrl: createCommandQueue(),
      };
      windows.set(key, w);
    }
    if (knowsSide) {
      w.side = side;
      w.playCopy = isPlaySide(side);
    }
    const parent = String(req.headers["x-studio-parent"] || "");
    if (STUDIO_ID_RE.test(parent)) w.parent = parent.toLowerCase();
    if (!isControl) {
      const label = labelFrom(req);
      if (label) w.label = label;
      const place = String(req.headers["x-studio-place-id"] || "");
      if (/^\d+$/.test(place)) w.placeId = Number(place);
      // after a stop, the polls that still say 1 are ignored for 5 s or until a 0, as the local broker does
      if (!play) w.stoppedAt = null;
      w.play = play && !(w.stoppedAt != null && now() - w.stoppedAt < 5_000);
    }
    w.lastPollAt = now();
    const last = touchedAt.get(device.id) ?? 0;
    if (now() - last > 5 * 60_000) {
      touchedAt.set(device.id, now());
      store.touchDevice(device.id, now()).catch((e) => log(`[cloud] touchDevice failed: ${e.message}`));
    }
    return w;
  }

  function parkPoll(queue, req, res, holdMs) {
    if (queue.pending.length > 0) {
      const cmd = queue.take();
      sendJson(res, 200, cmd);
      queue.delivered(cmd);
      return;
    }
    let sent = false;
    let unpark;
    const timer = setTimeout(() => {
      if (sent) return;
      sent = true;
      if (unpark) unpark();
      sendJson(res, 200, {});
    }, holdMs);
    const waiter = (cmd) => {
      if (sent) return false;
      sent = true;
      clearTimeout(timer);
      sendJson(res, 200, cmd);
      return true;
    };
    // res, not req: once its (empty) body is read, a request emits "close" even with the socket still open.
    unpark = queue.parkWaiter(waiter, res, () => clearTimeout(timer));
  }

  const live = (w) => now() - w.lastPollAt < windowStaleMs;

  /** The user's live Studio windows (play-test copies left out), oldest device first. */
  function listWindows(userId) {
    return [...windows.values()]
      .filter((w) => w.userId === userId && live(w) && !w.playCopy)
      .map((w) => ({
        key: w.key,
        target: w.studioId.slice(0, 8),
        device: w.deviceName,
        label: w.label || "(unnamed place)",
        place_id: w.placeId,
        playing: w.play,
        seconds_since_poll: Math.round((now() - w.lastPollAt) / 1000),
        ...playCopiesOf(w),
      }));
  }

  /** { play_copies } for an Edit window with live play-test copies on its device, else {}. */
  function playCopiesOf(edit) {
    const copies = [...windows.values()]
      .filter((c) => c.deviceId === edit.deviceId && c.playCopy && live(c))
      .filter((c) => !c.parent || c.parent === edit.studioId)
      .map((c) => ({ side: c.side || "unknown", linked: c.parent === edit.studioId }));
    return copies.length ? { play_copies: copies } : {};
  }

  /**
   * The window a call goes to. `target` (studio_target) may be a target id from
   * `studio list`, a device name or a place label; without one, the session's
   * attached window, else the only live one.
   */
  function resolveTarget(userId, target, pinnedKey) {
    const all = listWindows(userId);
    const t = typeof target === "string" ? target.trim() : "";
    if (t) {
      const low = t.toLowerCase();
      const hits = all.filter((w) => w.key === t || w.target === low || (low.length >= 4 && w.key.split("/")[1].startsWith(low)) ||
        w.device.toLowerCase() === low || w.label.toLowerCase() === low);
      if (hits.length === 1) return { key: hits[0].key, window: hits[0] };
      if (hits.length === 0) return { error: `no connected Studio matches "${t}"`, code: "NO_STUDIO", studios: all.map(pub) };
      return { error: `"${t}" matches ${hits.length} Studio windows - use the target id from studio list`, code: "AMBIGUOUS_STUDIO", studios: hits.map(pub) };
    }
    if (pinnedKey) {
      const pinned = all.find((w) => w.key === pinnedKey);
      if (pinned) return { key: pinned.key, window: pinned };
    }
    if (all.length === 1) return { key: all[0].key, window: all[0] };
    if (all.length === 0) {
      return {
        error: "No Studio is connected to the cloud server. Open Roblox Studio with the Gaxia RBX Tools plugin paired to this account (plugin panel: the Cloud row's Connect).",
        code: "NO_STUDIO",
      };
    }
    return {
      error: `${all.length} Studio windows are connected - pick one with studio attach (or pass studio_target).`,
      code: "AMBIGUOUS_STUDIO",
      studios: all.map(pub),
    };
  }
  const pub = (w) => ({ target: w.target, device: w.device, label: w.label, playing: w.playing });

  /** The key of `editKey`'s play-test copy on side `want` ("server" | "client"), or null. */
  function playCopyFor(editKey, want, whilePlaying = false) {
    const edit = windows.get(editKey);
    if (!edit || edit.playCopy) return null;
    const id = pickPlayCopy(editView(edit), liveCopies(edit), want, whilePlaying);
    return id ? `${edit.deviceId}/${id}` : null;
  }
  const editView = (edit) => ({ id: edit.studioId, place: edit.placeId, playing: edit.play });
  const liveCopies = (edit) => [...windows.values()]
    .filter((w) => w.deviceId === edit.deviceId && w.playCopy && live(w))
    .map((w) => ({ id: w.studioId, side: w.side, parent: w.parent, place: w.placeId, seenAt: w.firstSeenAt }));

  /** testAround for the Edit window `key`; false for a play copy. */
  function hasTestAround(key) {
    const edit = windows.get(key);
    return !!edit && !edit.playCopy && testAround(editView(edit), liveCopies(edit));
  }

  /** Where `command` for the window `key` goes: its play copy for in-test commands. */
  function routeKey(key, command) {
    const want = PLAY_SIDE[command];
    if (!want) return { key };
    const copy = playCopyFor(key, want, WHILE_PLAYING.has(command));
    if (copy) return { key: copy, play: want };
    const relay = want === "client" && VIA_SERVER.has(command) ? playCopyFor(key, "server") : null;
    if (relay) return { key: relay, play: "server" };
    if (PLAY_REQUIRED.has(command)) return { error: `${command} ${NO_PLAY_COPY}`, code: "NO_PLAY_TEST" };
    return { key };
  }

  function enqueue(key, control, type, payload, timeoutMs) {
    return new Promise((resolve) => {
      const w = windows.get(key);
      if (!w) return resolve({ error: "that Studio is no longer connected", code: "STUDIO_GONE" });
      const id = randomUUID();
      const cmd = { id, type, payload };
      const timeout = setTimeout(() => {
        inFlight.delete(id);
        w.queue.removePending(id);
        w.ctrl.removePending(id);
        resolve({ error: `timeout after ${timeoutMs}ms - is the Studio still connected? (cloud)`, code: "TIMEOUT" });
      }, timeoutMs);
      inFlight.set(id, { resolve, timeout, key });
      (control ? w.ctrl : w.queue).deliverOrQueue(cmd);
    });
  }

  return {
    windows,
    inFlight,
    listWindows,
    resolveTarget,
    playCopyFor,
    hasTestAround,
    routeKey,
    forgetDevice,
    deviceFor,
    /** Send a command to a window's command loop, with the plugin's watchdog budget. */
    submit(key, type, payload, timeoutMs = 30_000) {
      return enqueue(key, false, type, watchdogBudget(payload, timeoutMs), timeoutMs);
    },
    /** The control loop (start_stop_play stop): it reaches a plugin busy in a play test. */
    submitControl(key, type, payload, timeoutMs = 30_000) {
      const w = windows.get(key);
      if (w && type === "__stop_play") Object.assign(w, { play: false, stoppedAt: now() });
      return enqueue(key, true, type, payload, timeoutMs);
    },

    /** Plugin routes. Returns false when `path` isn't one. */
    async handle(req, res, path) {
      const isPoll = req.method === "GET" && (path === "/poll" || path === "/studio/poll");
      const isControl = req.method === "GET" && path === "/studio/control-poll";
      const isResult = req.method === "POST" && (path.startsWith("/result/") || path.startsWith("/studio/result/"));
      const isInfo = req.method === "GET" && path === "/studio/sessions";
      const isNoop = req.method === "POST" && (path === "/studio/pair" || path === "/studio/register");
      if (!isPoll && !isControl && !isResult && !isInfo && !isNoop) return false;

      const device = await deviceFor(req);
      if (!device) {
        req.resume();
        sendJson(res, 401, { error: "unauthorized: this plugin is not paired (or was disconnected). Pair it again from the plugin panel's Cloud row." });
        return true;
      }
      if (isResult) {
        const id = path.slice(path.lastIndexOf("/") + 1);
        readBody(req, res, (body) => {
          let parsed;
          try { parsed = JSON.parse(body || "{}"); } catch { parsed = { error: "invalid JSON from plugin" }; }
          const h = inFlight.get(id);
          // Only a window of the device the command went to may answer it.
          if (h && h.key.startsWith(`${device.id}/`)) finish(id, parsed);
          sendJson(res, 200, { ok: true });
        }, { maxBodyBytes, bodyTimeoutMs });
        return true;
      }
      req.resume();
      const w = windowFor(device, req, isControl);
      if (isInfo) {
        sendJson(res, 200, {
          ok: true, cloud: true,
          device: { id: device.id, name: device.name },
          you: { studio_id: w.studioId, paired_session_id: null },
          sessions: [], members: [],
        });
        return true;
      }
      if (isNoop) {
        sendJson(res, 200, { ok: true, cloud: true, paired_session: null });
        return true;
      }
      parkPoll(isControl ? w.ctrl : w.queue, req, res, isControl ? controlHoldMs : pollHoldMs);
      return true;
    },

    /** Drop windows that stopped polling long ago, failing what still waits for them. */
    sweep() {
      for (const [key, w] of windows) {
        if (now() - w.lastPollAt > 10 * 60_000) {
          windows.delete(key);
          failQueued(w, "that Studio stopped polling");
        }
      }
    },

    close() {
      for (const id of [...inFlight.keys()]) finish(id, { error: "the cloud server is shutting down", code: "SHUTDOWN" });
    },
  };
}
