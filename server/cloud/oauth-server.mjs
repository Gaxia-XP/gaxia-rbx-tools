/**
 * server/cloud/oauth-server.mjs
 * The cloud server's own OAuth 2.1 authorization server for MCP clients
 * (Claude, Claude Code): authorization code + PKCE S256, rotating refresh
 * tokens, confidential clients made by scripts/oauth-client.mjs (no dynamic
 * client registration). Ported from the smem (agent-memory) server.
 * Who signs in is decided by app.mjs (Roblox sign-in + a consent page); this
 * file only checks requests and issues codes and tokens.
 */
import { randomUUID } from "node:crypto";
import {
  ACCESS_RE, CHALLENGE_RE, VERIFIER_RE, constantTimeEqual, parseBasicAuth, pkceChallenge,
  randomSecret, redirectAllowed, sha256Hex, withParams,
} from "./crypto.mjs";

export const SCOPE = "studio";
export const ACCESS_TTL_MS = 60 * 60_000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;
export const CODE_TTL_MS = 5 * 60_000;
const MAX_FORM_BYTES = 16 * 1024;
export const NO_STORE = { "cache-control": "no-store", pragma: "no-cache" };

const trimSlash = (s) => String(s).replace(/\/+$/, "");
export const mcpUrl = (base) => `${trimSlash(base)}/mcp`;

// RFC 9728. `resource` is the URL pasted into Claude: <base>/mcp.
export function protectedResourceMetadata(base) {
  return {
    resource: mcpUrl(base),
    authorization_servers: [trimSlash(base)],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Gaxia RBX Tools (cloud)",
  };
}

// RFC 8414, and the same fields under openid-configuration for clients that look there.
export function authServerMetadata(base, oidc) {
  const b = trimSlash(base);
  const meta = {
    issuer: b,
    authorization_endpoint: `${b}/oauth/authorize`,
    token_endpoint: `${b}/oauth/token`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
    scopes_supported: [SCOPE],
    authorization_response_iss_parameter_supported: true,
  };
  if (oidc) Object.assign(meta, { jwks_uri: `${b}/oauth/jwks`, subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"] });
  return meta;
}

export function sameResource(asked, base) {
  const a = trimSlash(asked);
  return a === trimSlash(base) || a === trimSlash(mcpUrl(base));
}

class GrantError extends Error {}

export function createOAuthServer({ store, base, now = Date.now, log = (line) => console.error(line) }) {
  const issuer = trimSlash(base);

  const tokenError = (error, description, basicChallenge = false) => ({
    status: error === "invalid_client" ? 401 : 400,
    headers: { ...NO_STORE, ...(basicChallenge ? { "www-authenticate": 'Basic realm="oauth"' } : {}) },
    body: { error, error_description: description },
  });

  async function issueTokens(clientId, userId, familyId) {
    const access = randomSecret("rba");
    const refresh = randomSecret("rbr");
    const family = familyId ?? randomUUID();
    const t = now();
    await store.putTokens([
      { token_hash: sha256Hex(access), kind: "access", client_id: clientId, user_id: userId, family_id: family, expires_at: t + ACCESS_TTL_MS },
      { token_hash: sha256Hex(refresh), kind: "refresh", client_id: clientId, user_id: userId, family_id: family, expires_at: t + REFRESH_TTL_MS },
    ]);
    return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_MS / 1000, refresh_token: refresh, scope: SCOPE };
  }

  return {
    /**
     * Check an /oauth/authorize request. Returns one of:
     *   { kind: "show", status, text }            - can't go back to the client safely
     *   { kind: "redirect", location }            - an error sent back to the client
     *   { kind: "ok", request }                   - ask the user; `request` goes to approve()
     */
    async checkAuthorize(params) {
      const clientId = params.get("client_id") ?? "";
      const redirectUri = params.get("redirect_uri") ?? "";
      const client = clientId ? await store.getClient(clientId) : null;
      if (!client) return { kind: "show", status: 400, text: "Unknown or revoked client_id. Make a client with server/cloud/scripts/oauth-client.mjs (see server/cloud/README.md)." };
      if (!redirectUri || !redirectAllowed(client.redirect_uris, redirectUri)) {
        return { kind: "show", status: 400, text: "redirect_uri is not registered for this client." };
      }
      const state = params.get("state") ?? undefined;
      const fail = (error, error_description) =>
        ({ kind: "redirect", location: withParams(redirectUri, { error, error_description, state, iss: issuer }) });
      if (params.get("response_type") !== "code") return fail("unsupported_response_type", "only response_type=code is supported");
      const challenge = params.get("code_challenge") ?? "";
      if (params.get("code_challenge_method") !== "S256" || !CHALLENGE_RE.test(challenge)) {
        return fail("invalid_request", "PKCE with code_challenge_method=S256 is required");
      }
      const resource = params.get("resource");
      if (resource !== null && !sameResource(resource, issuer)) return fail("invalid_target", "unknown resource");
      return { kind: "ok", request: { client_id: client.client_id, client_name: client.name, redirect_uri: redirectUri, code_challenge: challenge, state } };
    },

    /** The user said yes: a code for `userId`, and where to send the browser. */
    async approve(request, userId) {
      const code = randomSecret("rbo");
      await store.putCode({
        code_hash: sha256Hex(code), client_id: request.client_id, user_id: userId,
        redirect_uri: request.redirect_uri, code_challenge: request.code_challenge, expires_at: now() + CODE_TTL_MS,
      });
      return withParams(request.redirect_uri, { code, state: request.state, iss: issuer });
    },

    deny(request) {
      return withParams(request.redirect_uri, { error: "access_denied", error_description: "the user said no", state: request.state, iss: issuer });
    },

    /** POST /oauth/token. `raw` is the form body, `headers` the request headers. Returns { status, headers, body }. */
    async token(raw, headers) {
      if (!/^application\/x-www-form-urlencoded\b/i.test(headers["content-type"] ?? "")) {
        return tokenError("invalid_request", "use Content-Type: application/x-www-form-urlencoded");
      }
      if (raw.length > MAX_FORM_BYTES) return tokenError("invalid_request", "request body too large");
      const form = new URLSearchParams(raw);
      const basic = parseBasicAuth(headers.authorization);
      const postId = form.get("client_id");
      const postSecret = form.get("client_secret");
      if (basic && postSecret !== null) return tokenError("invalid_request", "use one client authentication method");
      if (basic && postId !== null && postId !== basic.id) return tokenError("invalid_request", "client_id mismatch");
      const creds = basic ?? (postId !== null && postSecret !== null ? { id: postId, secret: postSecret } : null);
      if (!creds) return tokenError("invalid_client", "client authentication required", true);
      const client = await store.getClient(creds.id);
      if (!client || !constantTimeEqual(sha256Hex(creds.secret), client.secret_hash)) {
        return tokenError("invalid_client", "client authentication failed", !!basic);
      }
      store.cleanup(now()).catch((e) => log(`[cloud] cleanup failed: ${e.message}`));

      const grant = form.get("grant_type");
      try {
        if (grant === "authorization_code") {
          const verifier = form.get("code_verifier") ?? "";
          if (!VERIFIER_RE.test(verifier)) return tokenError("invalid_grant", "a valid code_verifier is required");
          const row = await store.takeCode(sha256Hex(form.get("code") ?? ""), now());
          if (!row || !row.live || row.client_id !== client.client_id) throw new GrantError("invalid or expired code");
          if (form.get("redirect_uri") !== row.redirect_uri) throw new GrantError("redirect_uri does not match");
          if (!constantTimeEqual(pkceChallenge(verifier), row.code_challenge)) throw new GrantError("PKCE verification failed");
          return { status: 200, headers: NO_STORE, body: await issueTokens(client.client_id, row.user_id, null) };
        }
        if (grant === "refresh_token") {
          const r = await store.useRefresh(sha256Hex(form.get("refresh_token") ?? ""), client.client_id, now());
          if (r.status === "replay") {
            log(`[cloud] refresh token replayed; family revoked (client ${client.client_id})`);
            return tokenError("invalid_grant", "refresh token already used");
          }
          if (r.status !== "ok") return tokenError("invalid_grant", "invalid or expired refresh token");
          return { status: 200, headers: NO_STORE, body: await issueTokens(client.client_id, r.user_id, r.family_id) };
        }
        return tokenError("unsupported_grant_type", "use authorization_code or refresh_token");
      } catch (e) {
        if (e instanceof GrantError) return tokenError("invalid_grant", e.message);
        log(`[cloud] token failed: ${e && e.message}`);
        return { status: 500, headers: NO_STORE, body: { error: "server_error" } };
      }
    },

    /** A bearer access token -> { user_id, client_id } or null. */
    async verifyAccess(token) {
      if (!ACCESS_RE.test(token ?? "")) return null;
      return store.getAccess(sha256Hex(token), now());
    },
  };
}
