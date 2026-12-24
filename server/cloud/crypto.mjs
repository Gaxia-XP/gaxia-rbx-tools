/**
 * server/cloud/crypto.mjs
 * Small crypto helpers for the cloud server: random secrets, hashes, PKCE and
 * signed cookies. Only node builtins.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// 32 random bytes -> 43 base64url characters after the prefix.
//   rbc_ OAuth client secret   rba_ access token   rbr_ refresh token
//   rbo_ authorization code    rbp_ plugin (device) token
export function randomSecret(prefix) {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

export const ACCESS_RE = /^rba_[A-Za-z0-9_-]{43}$/;
export const PLUGIN_TOKEN_RE = /^rbp_[A-Za-z0-9_-]{43}$/;
export const CLIENT_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
export const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
export const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

export const sha256Hex = (text) => createHash("sha256").update(String(text)).digest("hex");
export const pkceChallenge = (verifier) => createHash("sha256").update(verifier).digest("base64url");

export function constantTimeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// Pairing codes: 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L).
const PAIR_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function pairCode() {
  const bytes = randomBytes(8);
  let out = "";
  for (const b of bytes) out += PAIR_ALPHABET[b % PAIR_ALPHABET.length];
  return out;
}
// What the user typed -> the canonical code (upper case, no spaces or dashes), or "" when it can't be one.
export function normalizePairCode(text) {
  const code = String(text ?? "").toUpperCase().replace(/[\s-]/g, "");
  return code.length === 8 && [...code].every((c) => PAIR_ALPHABET.includes(c)) ? code : "";
}

/**
 * Signed, expiring values for cookies: base64url(JSON) + "." + HMAC-SHA256.
 * Nothing secret goes inside; the signature only stops forgery.
 */
export function createSigner(secret) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("COOKIE_SECRET must be at least 32 characters");
  const mac = (data) => createHmac("sha256", secret).update(data).digest("base64url");
  return {
    sign(value, expiresAtMs) {
      const data = Buffer.from(JSON.stringify({ v: value, e: expiresAtMs })).toString("base64url");
      return `${data}.${mac(data)}`;
    },
    verify(token, nowMs) {
      if (typeof token !== "string") return null;
      const i = token.lastIndexOf(".");
      if (i <= 0) return null;
      const data = token.slice(0, i);
      if (!constantTimeEqual(token.slice(i + 1), mac(data))) return null;
      try {
        const { v, e } = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
        return typeof e === "number" && e > nowMs ? v : null;
      } catch {
        return null;
      }
    },
  };
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (name && !(name in out)) out[name] = part.slice(i + 1).trim();
  }
  return out;
}

// RFC 6749 2.3.1: client_secret_basic is base64("urlencode(id):urlencode(secret)").
export function parseBasicAuth(header) {
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(header ?? "");
  if (!m) return null;
  const decoded = Buffer.from(m[1], "base64").toString("utf8");
  const i = decoded.indexOf(":");
  if (i < 0) return null;
  try {
    const dec = (s) => decodeURIComponent(s.replace(/\+/g, " "));
    return { id: dec(decoded.slice(0, i)), secret: dec(decoded.slice(i + 1)) };
  } catch {
    return null;
  }
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Exact match against a registered redirect URI, except loopback http URIs
// (Claude Code), which match on any port when the registered one has none (RFC 8252 7.3).
export function redirectAllowed(registered, requested) {
  if (registered.includes(requested)) return true;
  let req;
  try { req = new URL(requested); } catch { return false; }
  if (req.protocol !== "http:" || !LOOPBACK.has(req.hostname) || req.username || req.password || req.hash) return false;
  return registered.some((r) => {
    try {
      const reg = new URL(r);
      return reg.protocol === "http:" && LOOPBACK.has(reg.hostname) && reg.port === "" &&
        reg.hostname === req.hostname && reg.pathname === req.pathname && reg.search === req.search;
    } catch {
      return false;
    }
  });
}

export function withParams(uri, params) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}
