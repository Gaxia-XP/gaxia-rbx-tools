/**
 * server/cloud/app.mjs
 * The cloud server's HTTP handler: web pages (Roblox sign-in, pairing, paired
 * Studios), the OAuth authorization server for MCP clients, the MCP endpoint
 * (Streamable HTTP at /mcp), the plugin relay and the companion's. main.mjs reads
 * the environment and starts it; tests build it with a memory store.
 */
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema, isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import {
  constantTimeEqual, createSigner, normalizePairCode, pairCode, parseCookies, randomSecret, sha256Hex, PLUGIN_TOKEN_RE,
} from "./crypto.mjs";
import { createRelay, sendJson } from "./relay.mjs";
import { createCompanionRelay } from "./companion-relay.mjs";
import { companionTools, createCompanionSession } from "./companion-session.mjs";
import { withUniqueIds } from "./request-ids.mjs";
import { createPcPicker, withPc } from "./pc-picker.mjs";
import { cloudTools, createCloudRunner, SERVER_VERSION } from "./cloud-tools.mjs";
import { authServerMetadata, createOAuthServer, mcpUrl, NO_STORE, protectedResourceMetadata } from "./oauth-server.mjs";
import { SignInError } from "./roblox-login.mjs";
import { TOOLS } from "../tools.mjs";
import { BLENDER_TOOLS } from "../../blender/tools.mjs";
import { SHELL_TOOLS } from "../shell-tool.mjs";
import { FILE_TOOLS } from "../files-tool.mjs";
import { PCS_ACTION, UPLOAD_ACTION, WINDOW_ACTIONS } from "../studio-windows-tool.mjs";
import { createPlaceShelf } from "./place-shelf.mjs";
import { consentPage, homePage, messagePage, pairDonePage, pairPage } from "./pages.mjs";

const COOKIE = "rbx_s";
const SESSION_MS = 7 * 24 * 60 * 60_000;
const PAIR_TTL_MS = 10 * 60_000;
const CONSENT_MS = 10 * 60_000;
const MCP_IDLE_MS = 60 * 60_000;
const TOUCH_MS = 5 * 60_000;
const MAX_FORM = 8 * 1024;
const MAX_MCP_BODY = 1024 * 1024;
const UPLOAD_MS = 5 * 60_000; // for a whole place file
const UPLOAD_IDLE_MS = 20_000; // one stalled upload holds up the others

const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  // same-origin, not no-referrer: with no-referrer browsers send "Origin: null" on our own
  // form POSTs, and readForm refuses them. same-origin still sends nothing to other sites.
  "referrer-policy": "same-origin",
};
const META_HEADERS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "cache-control": "public, max-age=300" };

/** A fixed-window counter per key: allow(key) is false once `limit` calls fell in the last `windowMs`. */
export function createRateLimiter({ limit, windowMs, now = Date.now }) {
  const hits = new Map();
  return {
    allow(key) {
      const t = now();
      let h = hits.get(key);
      if (!h || h.resetAt <= t) {
        if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
        h = { count: 0, resetAt: t + windowMs };
        hits.set(key, h);
      }
      h.count++;
      return h.count <= limit;
    },
  };
}

/**
 * Burst GIFs (view screenshot with frames), kept in memory for an hour at an
 * unguessable id, so the person can open or share the animation. At most 40 and
 * 64 MiB in all: the oldest go first.
 */
export function createGifShelf({ now = Date.now, maxCount = 40, maxBytes = 64 * 1024 * 1024, keepMs = 60 * 60_000 } = {}) {
  const gifs = new Map(); // id -> { buf, exp }, oldest first
  let bytes = 0;
  const drop = (id) => {
    bytes -= gifs.get(id).buf.length;
    gifs.delete(id);
  };
  return {
    put(buf) {
      const t = now();
      for (const [id, gif] of gifs) if (gif.exp <= t) drop(id);
      while (gifs.size >= maxCount || (gifs.size > 0 && bytes + buf.length > maxBytes)) drop(gifs.keys().next().value);
      const id = randomBytes(16).toString("base64url");
      gifs.set(id, { buf, exp: t + keepMs });
      bytes += buf.length;
      return id;
    },
    get(id) {
      const gif = gifs.get(id);
      return gif && gif.exp > now() ? gif.buf : null;
    },
  };
}

// A local path to come back to after sign-in; anything else becomes "/".
export function safeReturn(p) {
  return typeof p === "string" && p.startsWith("/") && !p.startsWith("//") && !p.startsWith("/\\") && p.length < 4000 ? p : "/";
}

const cleanName = (s) => String(s ?? "").normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40).trim();

// A call as the audit names it: only words of our own, whatever the client sent.
function callName({ name, arguments: args }) {
  const tool = TOOLS.find((t) => t.name === name) ?? BLENDER_TOOLS.find((t) => t.name === name) ?? SHELL_TOOLS.find((t) => t.name === name) ?? FILE_TOOLS.find((t) => t.name === name);
  if (!tool) return "unknown";
  const known = tool.inputSchema.properties.action?.enum?.includes(args?.action)
    || (name === "studio" && [...WINDOW_ACTIONS, UPLOAD_ACTION, PCS_ACTION].includes(args?.action));
  return (known ? `${name} ${args.action}` : name).slice(0, 60);
}

// The request body as text, or undefined after answering 413/408 itself.
const readText = async (req, res, max, timeoutMs) => (await readBytes(req, res, max, timeoutMs))?.toString("utf8");

/** `idleMs`: the longest wait for the next part. */
function readBytes(req, res, max, timeoutMs = 30_000, idleMs = timeoutMs) {
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0;
    let done = false;
    const end = (value, status) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(idle);
      chunks.length = 0; // a refused sender may keep its connection open
      if (status) {
        try { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify({ error: status === 413 ? "payload too large" : "request timeout" })); } catch {}
        req.resume();
      }
      resolve(value);
    };
    const timer = setTimeout(() => end(undefined, 408), timeoutMs);
    const idle = setTimeout(() => end(undefined, 408), idleMs);
    req.on("data", (c) => {
      if (done) return;
      idle.refresh();
      bytes += c.length;
      if (bytes > max) end(undefined, 413);
      else chunks.push(c);
    });
    req.on("end", () => { if (!done) end(Buffer.concat(chunks)); });
    req.on("error", () => end(undefined));
    req.on("close", () => end(undefined)); // cut off: after "end" this changes nothing
  });
}

export function createCloudApp({
  store,
  publicUrl,
  cookieSecret,
  roblox,                       // createOAuth(...) from roblox-login.mjs
  allowedUserIds,               // Set of Roblox user ids (strings) that may sign in
  now = Date.now,
  trustProxy = false,
  env = process.env,
  log = (line) => console.error(line),
  relayOptions = {},
  companionOptions = {},
  uploadIdleMs = UPLOAD_IDLE_MS,
  limits = {},
}) {
  if (!(allowedUserIds instanceof Set) || allowedUserIds.size === 0) throw new Error("allowedUserIds must name at least one Roblox user id");
  const base = new URL(publicUrl).origin;
  const secure = base.startsWith("https:");
  const signer = createSigner(cookieSecret);
  const csrfFor = (sid) => createHmac("sha256", cookieSecret).update(`csrf:${sid}`).digest("base64url");
  const relay = createRelay({ store, now, log, ...relayOptions });
  const places = createPlaceShelf({ now });
  const companionRelay = createCompanionRelay({
    store, now, log, placeFor: places.get, ...companionOptions,
    onUnpaired(device) {
      forgetDevice(device.id);
      audit(device.user_id, "revoke_device", { by: "companion" }, device.id);
    },
  });
  const touchedAt = new Map(); // companion's device id -> last store touch
  const oauth = createOAuthServer({ store, base, now, log });
  const tools = cloudTools();
  const companionList = withPc(companionTools);
  const sessions = new Map(); // MCP session id -> { transport, server, userId, lastAt }

  const rl = {
    pairStart: createRateLimiter({ limit: limits.pairStart ?? 10, windowMs: 10 * 60_000, now }),
    pairStatus: createRateLimiter({ limit: limits.pairStatus ?? 300, windowMs: 10 * 60_000, now }),
    pairForm: createRateLimiter({ limit: limits.pairForm ?? 20, windowMs: 10 * 60_000, now }),
    token: createRateLimiter({ limit: limits.token ?? 60, windowMs: 60_000, now }),
    login: createRateLimiter({ limit: limits.login ?? 30, windowMs: 10 * 60_000, now }),
    upload: createRateLimiter({ limit: limits.upload ?? 60, windowMs: 10 * 60_000, now }),
    mcp: createRateLimiter({ limit: limits.mcp ?? 240, windowMs: 60_000, now }),
  };

  function clientIp(req) {
    if (trustProxy) {
      // The proxy appends the address it saw; earlier entries come from the client and can be forged.
      const parts = String(req.headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
    }
    return req.socket.remoteAddress ?? "?";
  }

  const html = (res, status, body, extra = {}) => { res.writeHead(status, { ...HTML_HEADERS, ...extra }); res.end(body); };
  const redirect = (res, location, extra = {}) => { res.writeHead(302, { location, "cache-control": "no-store", "referrer-policy": "no-referrer", ...extra }); res.end(); };
  const text = (res, status, body) => { res.writeHead(status, { "content-type": "text/plain; charset=utf-8", ...NO_STORE }); res.end(body); };

  function cookieHeader(value, maxAgeS) {
    return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}${secure ? "; Secure" : ""}`;
  }

  // The signed-in user from the cookie, or null. Someone taken off the allowlist is signed out.
  function currentUser(req) {
    const v = signer.verify(parseCookies(req.headers.cookie)[COOKIE], now());
    if (!v || v.t !== "s" || !allowedUserIds.has(v.uid)) return null;
    return { id: v.uid, name: v.name, sid: v.sid };
  }

  // A form POST from one of our own pages: same origin and a matching CSRF field.
  async function readForm(req, res, user) {
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== base) { req.resume(); html(res, 403, messagePage("ไม่อนุญาต", "คำขอนี้ไม่ได้มาจากหน้าเว็บนี้", { error: true })); return null; }
    const raw = await readText(req, res, MAX_FORM);
    if (raw === undefined) return null;
    const form = new URLSearchParams(raw);
    if (!user || !constantTimeEqual(form.get("csrf") ?? "", csrfFor(user.sid))) {
      html(res, 403, messagePage("หมดเวลา", "หน้านี้เก่าไปแล้ว ลองเปิดใหม่อีกครั้ง", { error: true }));
      return null;
    }
    return form;
  }

  function audit(userId, kind, detail, deviceId = null) {
    store.addAudit({ user_id: userId, device_id: deviceId, kind, detail }).catch((e) => log(`[cloud] audit failed: ${e.message}`));
  }

  function forgetDevice(deviceId) {
    relay.forgetDevice(deviceId);
    companionRelay.forgetDevice(deviceId);
    touchedAt.delete(deviceId);
  }

  async function closeUserSessions(userId) {
    for (const [sid, s] of sessions) {
      if (s.userId !== userId) continue;
      sessions.delete(sid);
      await s.transport.close().catch(() => {});
    }
  }

  // ── web pages ──
  async function routePages(req, res, url) {
    const path = url.pathname;
    if (req.method === "GET" && path === "/") {
      const user = currentUser(req);
      const devices = user ? await store.listDevices(user.id) : [];
      const flash = url.searchParams.get("done") === "revoked" ? "ตัดการเชื่อมต่อแล้ว" : "";
      return html(res, 200, homePage({ user, devices, mcpUrl: mcpUrl(base), csrf: user ? csrfFor(user.sid) : "", flash })), true;
    }
    if (req.method === "GET" && path === "/login") {
      if (!rl.login.allow(clientIp(req))) return text(res, 429, "Too many sign-ins. Wait a few minutes."), true;
      const { url: to } = await roblox.start({ returnTo: safeReturn(url.searchParams.get("return")) });
      return redirect(res, to), true;
    }
    if (req.method === "GET" && path === "/auth/roblox/callback") {
      if (url.searchParams.get("error")) return html(res, 400, messagePage("ล็อกอินไม่สำเร็จ", "Roblox ไม่ได้ให้ล็อกอิน ลองใหม่จากหน้าแรก", { error: true })), true;
      let who;
      try {
        who = await roblox.finish({ state: url.searchParams.get("state"), code: url.searchParams.get("code") });
      } catch (e) {
        if (!(e instanceof SignInError)) throw e;
        log(`[cloud] sign-in failed: ${e.code}: ${e.message}`);
        return html(res, 400, messagePage("ล็อกอินไม่สำเร็จ", "ล็อกอินไม่สำเร็จหรือหมดเวลา ลองใหม่จากหน้าแรก", { error: true })), true;
      }
      if (!allowedUserIds.has(who.robloxUserId)) {
        log(`[cloud] sign-in refused for Roblox user ${who.robloxUserId} (not in ALLOWED_ROBLOX_USER_IDS)`);
        return html(res, 403, messagePage("ไม่มีสิทธิ์", "บัญชี Roblox นี้ไม่ได้รับอนุญาตให้ใช้เซิร์ฟเวอร์นี้", { error: true })), true;
      }
      await store.upsertUser({ id: who.robloxUserId, name: who.displayName }, now());
      audit(who.robloxUserId, "login", {});
      const value = signer.sign({ t: "s", uid: who.robloxUserId, name: who.displayName, sid: randomUUID() }, now() + SESSION_MS);
      return redirect(res, safeReturn(who.returnTo), { "set-cookie": cookieHeader(value, SESSION_MS / 1000) }), true;
    }
    if (req.method === "POST" && path === "/logout") {
      const user = currentUser(req);
      const form = await readForm(req, res, user);
      if (!form) return true;
      return redirect(res, "/", { "set-cookie": cookieHeader("", 0) }), true;
    }
    if (req.method === "GET" && path.startsWith("/burst/")) {
      const m = /^\/burst\/([A-Za-z0-9_-]{22})\.gif$/.exec(path);
      const gif = m && burstGifs.get(m[1]);
      if (!gif) return sendJson(res, 404, { error: "not found or expired" }), true;
      res.writeHead(200, { "content-type": "image/gif", "content-length": gif.length, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" });
      res.end(gif);
      return true;
    }
    if (path === "/pair" && (req.method === "GET" || req.method === "POST")) {
      const user = currentUser(req);
      if (!user) {
        req.resume();
        return redirect(res, `/login?return=${encodeURIComponent(path + url.search)}`), true;
      }
      if (req.method === "GET") {
        // The kind of a live code tells the page what to say; a wrong one gets the plain page.
        const linked = url.searchParams.get("code") ?? "";
        const live = normalizePairCode(linked);
        const pend = live && rl.pairForm.allow(user.id) ? await store.pendingByCode(sha256Hex(live), now()) : null;
        return html(res, 200, pairPage({ user, csrf: csrfFor(user.sid), code: linked, kind: pend?.kind })), true;
      }
      const form = await readForm(req, res, user);
      if (!form) return true;
      const typed = form.get("code") ?? "";
      const name = cleanName(form.get("name"));
      if (!rl.pairForm.allow(user.id)) return html(res, 429, pairPage({ user, csrf: csrfFor(user.sid), code: typed, name, error: "ลองบ่อยเกินไป รอสักครู่แล้วลองใหม่" })), true;
      const code = normalizePairCode(typed);
      const pend = code ? await store.pendingByCode(sha256Hex(code), now()) : null;
      const again = (error, conflict) => html(res, 400, pairPage({ user, csrf: csrfFor(user.sid), code: typed, name, kind: pend?.kind, conflict, error }));
      if (!code) return again("รหัสต้องเป็นตัวอักษร 8 ตัวจากแถว Cloud ใน Studio"), true;
      if (!name) return again("ตั้งชื่อเครื่องก่อน"), true;
      const device = await store.approvePending(sha256Hex(code), user.id, name, now(), { replace: form.get("replace") });
      if (!device) return again("รหัสไม่ถูกหรือหมดอายุแล้ว ขอรหัสใหม่ใน Studio"), true;
      if (device.conflict) return again("", device.conflict), true;
      if (device.replaced) {
        forgetDevice(device.replaced);
        audit(user.id, "revoke_device", { replaced_by: device.id }, device.replaced);
      }
      audit(user.id, "pair", { name, kind: device.kind }, device.id);
      const pcs = device.kind === "companion" ? await store.companionsOf(user.id).catch(() => []) : [];
      return html(res, 200, pairDonePage({ name, kind: device.kind, pcs: pcs.length })), true;
    }
    if (req.method === "POST" && (path === "/devices/revoke" || path === "/devices/revoke-all")) {
      const user = currentUser(req);
      const form = await readForm(req, res, user);
      if (!form) return true;
      if (path === "/devices/revoke") {
        const id = form.get("id") ?? "";
        if (await store.revokeDevice(user.id, id, now())) {
          forgetDevice(id);
          audit(user.id, "revoke_device", {}, id);
        }
      } else {
        for (const id of await store.revokeAllDevices(user.id, now())) forgetDevice(id);
        await store.revokeUserTokens(user.id, now());
        await closeUserSessions(user.id);
        audit(user.id, "revoke_all", {});
      }
      return redirect(res, "/?done=revoked"), true;
    }
    return false;
  }

  // ── plugin pairing (no sign-in: the plugin has nothing yet) ──
  async function routePairing(req, res, path) {
    if (req.method === "POST" && path === "/studio/pair/start") {
      if (!rl.pairStart.allow(clientIp(req))) { req.resume(); return sendJson(res, 429, { error: "too many pairing requests; wait a few minutes" }), true; }
      const raw = await readText(req, res, 4096);
      if (raw === undefined) return true;
      let label = "";
      let kind = "studio";
      try {
        const body = JSON.parse(raw || "{}");
        label = cleanName(body.label);
        if (body.kind === "companion") kind = "companion";
      } catch {}
      const token = randomSecret("rbp");
      const code = pairCode();
      await store.putPending({ token_hash: sha256Hex(token), code_hash: sha256Hex(code), label, kind, expires_at: now() + PAIR_TTL_MS });
      return sendJson(res, 200, { code, token, expires_in: PAIR_TTL_MS / 1000, pair_url: `${base}/pair?code=${code}` }), true;
    }
    if (req.method === "GET" && path === "/studio/pair/status") {
      req.resume();
      if (!rl.pairStatus.allow(clientIp(req))) return sendJson(res, 429, { error: "too many requests" }), true;
      const token = String(req.headers["x-mcp-token"] ?? "");
      if (!PLUGIN_TOKEN_RE.test(token)) return sendJson(res, 400, { error: "missing token" }), true;
      const hash = sha256Hex(token);
      const device = await store.deviceByToken(hash);
      if (device) return sendJson(res, 200, { status: "paired", device: { name: device.name } }), true;
      const p = await store.pendingByToken(hash, now());
      if (p) return sendJson(res, 200, { status: "pending", expires_in: Math.max(0, Math.round((p.expires_at - now()) / 1000)) }), true;
      return sendJson(res, 200, { status: "expired" }), true;
    }
    return false;
  }

  // ── OAuth for MCP clients ──
  async function routeOAuth(req, res, url) {
    const path = url.pathname;
    if (req.method === "OPTIONS" && path.startsWith("/.well-known/")) { res.writeHead(204, META_HEADERS); res.end(); return true; }
    if (req.method === "GET") {
      if (path === "/.well-known/oauth-protected-resource" || path.startsWith("/.well-known/oauth-protected-resource/")) {
        return sendJson(res, 200, protectedResourceMetadata(base), META_HEADERS), true;
      }
      if (path === "/.well-known/oauth-authorization-server") return sendJson(res, 200, authServerMetadata(base, false), META_HEADERS), true;
      if (path === "/.well-known/openid-configuration") return sendJson(res, 200, authServerMetadata(base, true), META_HEADERS), true;
      if (path === "/oauth/jwks") return sendJson(res, 200, { keys: [] }, META_HEADERS), true;
    }
    if (req.method === "GET" && path === "/oauth/authorize") {
      const check = await oauth.checkAuthorize(url.searchParams);
      if (check.kind === "show") return text(res, check.status, check.text), true;
      if (check.kind === "redirect") return redirect(res, check.location), true;
      const user = currentUser(req);
      if (!user) return redirect(res, `/login?return=${encodeURIComponent(path + url.search)}`), true;
      const blob = signer.sign({ t: "a", uid: user.id, r: check.request }, now() + CONSENT_MS);
      return html(res, 200, consentPage({ user, clientName: check.request.client_name, requestBlob: blob, csrf: csrfFor(user.sid) })), true;
    }
    if (req.method === "POST" && path === "/oauth/authorize") {
      const user = currentUser(req);
      const form = await readForm(req, res, user);
      if (!form) return true;
      const v = signer.verify(form.get("request") ?? "", now());
      if (!v || v.t !== "a" || v.uid !== user.id) return html(res, 400, messagePage("หมดเวลา", "คำขอนี้หมดเวลาแล้ว ลองเชื่อมต่อใหม่จากแอป", { error: true })), true;
      if (form.get("decision") !== "approve") return redirect(res, oauth.deny(v.r)), true;
      audit(user.id, "consent", { client_id: v.r.client_id });
      return redirect(res, await oauth.approve(v.r, user.id)), true;
    }
    if (req.method === "POST" && path === "/oauth/token") {
      if (!rl.token.allow(clientIp(req))) { req.resume(); return sendJson(res, 429, { error: "slow_down" }, NO_STORE), true; }
      const raw = await readText(req, res, 16 * 1024);
      if (raw === undefined) return true;
      const r = await oauth.token(raw, req.headers);
      return sendJson(res, r.status, r.body, r.headers), true;
    }
    return false;
  }

  // ── MCP over Streamable HTTP ──
  function unauthorized(res, description) {
    sendJson(res, 401, { error: "invalid_token", error_description: description }, {
      "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
    });
  }

  const burstGifs = createGifShelf({ now });
  function saveBurstGif(buf) {
    return { url: `${base}/burst/${burstGifs.put(buf)}.gif`, expires_in_min: 60 };
  }

  async function newSession(userId) {
    const u = (await store.getUser(userId)) ?? { id: userId, name: "Roblox user" };
    const server = new Server({ name: "roblox-studio", version: SERVER_VERSION }, { capabilities: { tools: { listChanged: true } } });
    const runner = createCloudRunner({ relay, user: { id: u.id, name: u.name }, server, store, env, log, saveGif: saveBurstGif });
    const id = randomUUID();
    const pcs = createPcPicker({
      relay: companionRelay,
      companions: () => store.companionsOf(userId).catch((e) => {
        log(`[cloud] companion lookup failed: ${e.message}`);
        throw new Error("the server can't look up this account's devices now; nothing ran, try again");
      }),
      openSession: (device) => createCompanionSession({ relay: companionRelay, deviceId: device.id, deviceName: device.name, server, session: id, log, saveGif: saveBurstGif,
        uploadLink(name) {
          const token = places.link({ userId, deviceId: device.id, session: id, name });
          return token && `${base}/upload/${token}`;
        },
      }),
    });
    let lastPath = null;

    // The companions' tools or the paired Studios': told on the stream of the request that
    // finds another one, since a client may have no other stream open.
    async function onPath(path, extra) {
      if (extra.signal.aborted) return; // its stream is closed: the next request tells
      const changed = lastPath !== null && lastPath !== path;
      lastPath = path;
      if (changed) await extra.sendNotification({ method: "notifications/tools/list_changed" }).catch(() => {});
    }

    server.setRequestHandler(ListToolsRequestSchema, async (_req, extra) => {
      const through = await pcs.any();
      await onPath(through ? "companion" : "studio", extra);
      return { tools: through ? companionList : tools };
    });
    server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
      const through = await pcs.pick(req);
      await onPath(through?.companion ? "companion" : "studio", extra);
      if (!through) return runner.callTool(req);
      const result = await through.run({ signal: extra.signal });
      audit(userId, "command", { type: callName(req.params), ok: !result.isError }, through.pc?.id);
      return result;
    });
    const entry = { server, userId, lastAt: now(), transport: null, inbound: null };
    entry.transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => id,
      onsessioninitialized: (sid) => { sessions.set(sid, entry); },
    });
    entry.inbound = withUniqueIds(entry.transport);
    entry.transport.onclose = () => {
      if (entry.transport.sessionId) sessions.delete(entry.transport.sessionId);
      pcs.close();
    };
    await server.connect(entry.transport);
    return entry;
  }

  async function routeMcp(req, res, url) {
    if (url.pathname !== "/mcp") return false;
    const auth = String(req.headers.authorization ?? "");
    const m = /^Bearer\s+(\S+)$/i.exec(auth);
    const grant = m ? await oauth.verifyAccess(m[1]) : null;
    if (!grant || !allowedUserIds.has(grant.user_id)) { req.resume(); return unauthorized(res, m ? "invalid or expired token" : "sign-in required"), true; }
    if (!rl.mcp.allow(grant.user_id)) { req.resume(); return sendJson(res, 429, { error: "too many requests" }), true; }

    const sid = req.headers["mcp-session-id"];
    let body;
    if (req.method === "POST") {
      const raw = await readText(req, res, MAX_MCP_BODY);
      if (raw === undefined) return true;
      try { body = JSON.parse(raw); } catch { return sendJson(res, 400, { jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }), true; }
    } else {
      req.resume();
    }
    let entry = typeof sid === "string" ? sessions.get(sid) : undefined;
    if (entry && entry.userId !== grant.user_id) entry = undefined; // someone else's session id: treat as unknown
    if (!entry) {
      if (req.method !== "POST" || sid !== undefined || !isInitializeRequest(body)) {
        return sendJson(res, sid !== undefined ? 404 : 400, { jsonrpc: "2.0", error: { code: -32000, message: sid !== undefined ? "Session not found" : "Bad Request: no session (send initialize first)" }, id: null }), true;
      }
      entry = await newSession(grant.user_id);
    }
    entry.lastAt = now();
    await entry.transport.handleRequest(req, res, entry.inbound(body));
    return true;
  }

  /** PUT /upload/<token>: a place file from a cloud session, which a studio upload link takes once. */
  async function routeUpload(req, res, path) {
    const m = /^\/upload\/([A-Za-z0-9_-]{32})$/.exec(path);
    if (!m || req.method !== "PUT") return false;
    const refuse = (status, error) => { req.resume(); sendJson(res, status, { error }, NO_STORE); return true; };
    if (!rl.upload.allow(clientIp(req))) return refuse(429, "too many requests");
    if (Number(req.headers["content-length"]) > places.fileBytes) return refuse(413, `a place file is ${places.fileBytes / 1024 / 1024} MB at most`);
    const taken = places.take(m[1]);
    if (taken.error) return refuse(taken.status, taken.error);
    try {
      const bytes = await readBytes(req, res, places.fileBytes, UPLOAD_MS, uploadIdleMs);
      if (bytes === undefined) return true;
      const { status, ...answer } = taken.receive(bytes);
      sendJson(res, status, answer.error ? answer : { ok: true, ...answer }, NO_STORE);
    } finally { taken.done(); }
    return true;
  }

  async function handle(req, res) {
    let url;
    try { url = new URL(req.url, base); } catch { req.resume(); return text(res, 400, "bad url"); }
    try {
      if (req.method === "GET" && url.pathname === "/health") return sendJson(res, 200, { ok: true, version: SERVER_VERSION });
      if (await relay.handle(req, res, url.pathname)) return;
      if (await companionRelay.handle(req, res, url.pathname)) return;
      if (await routeUpload(req, res, url.pathname)) return;
      if (await routePairing(req, res, url.pathname)) return;
      if (await routeMcp(req, res, url)) return;
      if (await routeOAuth(req, res, url)) return;
      if (await routePages(req, res, url)) return;
      req.resume();
      text(res, 404, "not found");
    } catch (e) {
      log(`[cloud] ${req.method} ${url.pathname} failed: ${e && e.stack ? e.stack : e}`);
      if (!res.headersSent) text(res, 500, "internal error");
      else try { res.end(); } catch {}
    }
  }

  // "Last seen" of the companions that poll.
  function touchCompanions() {
    for (const id of companionRelay.links.keys()) {
      if (!companionRelay.online(id) || now() - (touchedAt.get(id) ?? 0) <= TOUCH_MS) continue;
      touchedAt.set(id, now());
      store.touchDevice(id, now()).catch((e) => log(`[cloud] touchDevice failed: ${e.message}`));
    }
  }

  async function sweep() {
    relay.sweep();
    companionRelay.sweep();
    places.sweep();
    touchCompanions();
    for (const [sid, s] of sessions) {
      if (now() - s.lastAt > MCP_IDLE_MS) {
        sessions.delete(sid);
        await s.transport.close().catch(() => {});
      }
    }
    await store.cleanup(now()).catch((e) => log(`[cloud] cleanup failed: ${e.message}`));
  }

  async function close() {
    relay.close();
    companionRelay.close();
    for (const s of sessions.values()) await s.transport.close().catch(() => {});
    sessions.clear();
  }

  return { handle, relay, companionRelay, oauth, sessions, sweep, close, base };
}
