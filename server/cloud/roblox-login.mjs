import { createHash, randomBytes } from "node:crypto";
// Control characters out of a one-line display name.
const cleanLine = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ");

/**
 * server/cloud/roblox-login.mjs (from gaxia-crew server/oauth.mjs)
 * Sign in with Roblox: the authorization-code flow with PKCE S256, asking
 * for `openid profile` only. start() gives the URL the browser goes to; finish() trades the code that comes back for
 * the Roblox user id and display name. We keep nothing else: the tokens are revoked before finish() returns.
 * A pending sign-in lives in memory for 10 minutes and works once.
 */
export const ROBLOX_DISCOVERY = "https://apis.roblox.com/oauth/.well-known/openid-configuration";
const ENDPOINTS = ["authorization_endpoint", "token_endpoint", "userinfo_endpoint", "revocation_endpoint"];
const DISCOVERY_MS = 3_600_000;
const NAME_MAX = 50;
const CODE_MAX = 4096;
const FORM = { "content-type": "application/x-www-form-urlencoded" };

/**
 * code: "bad_state" (unknown, used or expired sign-in), "bad_code", or "provider" (Roblox failed or sent nonsense).
 * returnTo: where the sign-in started, once its state was found; null for a bad state.
 */
export class SignInError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.returnTo = null;
  }
}

// At most `max` UTF-16 units, never half a character.
function clip(text, max) {
  let out = "";
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

function nameOf(info) {
  for (const value of [info.name, info.preferred_username]) {
    if (typeof value !== "string") continue;
    const name = clip(cleanLine(value).trim(), NAME_MAX).trim();
    if (name !== "") return name;
  }
  return "Roblox user";
}

export function createOAuth({
  clientId,
  clientSecret,
  redirectUri,
  discoveryUrl = ROBLOX_DISCOVERY,
  fetch = globalThis.fetch,
  now = Date.now,
  ttlMs = 10 * 60_000,
  maxPending = 1000,
  timeoutMs = 10_000,
  log = () => {},
}) {
  const pending = new Map();
  let discovery = null;

  // The errors name the endpoint and the status only: never Roblox's own text, a token or the client's secret.
  async function ask(what, url, init = {}) {
    let res;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new SignInError("provider", `${what} did not answer`);
    }
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      throw new SignInError("provider", `${what} answered ${res.status}`);
    }
    try {
      return await res.json();
    } catch {
      throw new SignInError("provider", `${what} sent no JSON`);
    }
  }

  // The client's secret goes only to the discovery document's own origin.
  async function endpoints() {
    if (discovery && now() - discovery.at < DISCOVERY_MS) return discovery.urls;
    const doc = await ask("the discovery document", discoveryUrl);
    const origin = new URL(discoveryUrl).origin;
    const urls = {};
    for (const name of ENDPOINTS) {
      const url = URL.canParse(doc?.[name]) ? new URL(doc[name]) : null;
      if (url?.origin !== origin) throw new SignInError("provider", `the discovery document's ${name} is not on ${origin}`);
      urls[name] = url.href;
    }
    discovery = { at: now(), urls };
    return urls;
  }

  async function revoke(url, token) {
    try {
      const body = new URLSearchParams({ token, client_id: clientId, client_secret: clientSecret });
      const res = await fetch(url, { method: "POST", headers: FORM, body: body.toString(), signal: AbortSignal.timeout(timeoutMs) });
      res.body?.cancel().catch(() => {});
      if (!res.ok) log(`sign-in: the revoke endpoint answered ${res.status}`);
    } catch {
      log("sign-in: the revoke endpoint did not answer");
    }
  }

  return {
    pendingCount: () => pending.size,

    async start({ returnTo }) {
      const urls = await endpoints();
      for (const [state, entry] of pending) if (now() - entry.at > ttlMs) pending.delete(state);
      while (pending.size >= maxPending) pending.delete(pending.keys().next().value);
      const verifier = randomBytes(32).toString("base64url");
      const state = randomBytes(16).toString("base64url");
      pending.set(state, { verifier, returnTo, at: now() });
      const url = new URL(urls.authorization_endpoint);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: "openid profile",
        response_type: "code",
        state,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
      }).toString();
      return { url: url.href, state };
    },

    async finish({ state, code }) {
      const entry = typeof state === "string" ? pending.get(state) : undefined;
      if (entry) pending.delete(state);
      if (!entry || now() - entry.at > ttlMs) throw new SignInError("bad_state", "unknown or expired sign-in");
      try {
        if (typeof code !== "string" || code === "" || code.length > CODE_MAX) throw new SignInError("bad_code", "the code is not valid");
        const urls = await endpoints();
        const form = new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: entry.verifier, redirect_uri: redirectUri });
        const tokens = await ask("the token endpoint", urls.token_endpoint, {
          method: "POST",
          headers: { ...FORM, authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}` },
          body: form.toString(),
        });
        if (typeof tokens?.access_token !== "string") throw new SignInError("provider", "the token endpoint sent no access token");
        let info;
        try {
          info = await ask("the userinfo endpoint", urls.userinfo_endpoint, { headers: { authorization: `Bearer ${tokens.access_token}` } });
        } finally {
          await revoke(urls.revocation_endpoint, typeof tokens.refresh_token === "string" ? tokens.refresh_token : tokens.access_token);
        }
        if (typeof info?.sub !== "string" || !/^[0-9]{1,20}$/.test(info.sub)) throw new SignInError("provider", "the userinfo endpoint sent no user id");
        return { robloxUserId: info.sub, displayName: nameOf(info), returnTo: entry.returnTo };
      } catch (err) {
        if (err instanceof SignInError) err.returnTo = entry.returnTo;
        throw err;
      }
    },
  };
}
