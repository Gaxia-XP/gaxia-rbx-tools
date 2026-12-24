// Copied from Gaxia-XP/gaxia-crew server/test/fake-roblox.mjs for the cloud server's tests.
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";

/**
 * A stand-in for Roblox's sign-in over real HTTP, for main's test and the browser tests: the discovery document, a
 * consent page that says yes at once (or no, with `deny`), and the token, userinfo and revoke endpoints. It checks
 * what Roblox checks: the client's id and secret, the redirect address, and the PKCE verifier against the challenge
 * the browser carried. `user` is who signs in next. server/test/oauth.test.mjs covers the client's own rules with a
 * stand-in fetch.
 */
export const FAKE_CLIENT = Object.freeze({ id: "test-client-id-0001", secret: "test-client-secret-0001" });
export const FAKE_KEYS = `ROBLOX_OAUTH_CLIENT_ID=${FAKE_CLIENT.id}\nROBLOX_OAUTH_CLIENT_SECRET=${FAKE_CLIENT.secret}\n`;

export async function startFakeRoblox(t, { user = { sub: "1001", name: "Maker", preferred_username: "maker_dev" } } = {}) {
  const codes = new Map();
  const tokens = new Map();
  const fake = { user, deny: false, calls: [], base: "", discoveryUrl: "" };
  const json = (res, status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  const form = async (req) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    return new URLSearchParams(text);
  };
  const basic = `Basic ${Buffer.from(`${FAKE_CLIENT.id}:${FAKE_CLIENT.secret}`).toString("base64")}`;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, fake.base);
    fake.calls.push(`${req.method} ${url.pathname}`);
    if (url.pathname === "/.well-known/openid-configuration") {
      json(res, 200, {
        authorization_endpoint: `${fake.base}/authorize`,
        token_endpoint: `${fake.base}/token`,
        userinfo_endpoint: `${fake.base}/userinfo`,
        revocation_endpoint: `${fake.base}/revoke`,
      });
      return;
    }
    if (url.pathname === "/authorize") {
      const q = url.searchParams;
      if (q.get("client_id") !== FAKE_CLIENT.id || q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256") {
        json(res, 400, { error: "invalid_request" });
        return;
      }
      const back = new URL(q.get("redirect_uri"));
      back.searchParams.set("state", q.get("state"));
      if (fake.deny) {
        back.searchParams.set("error", "access_denied");
      } else {
        const code = randomBytes(12).toString("base64url");
        codes.set(code, { challenge: q.get("code_challenge"), redirectUri: q.get("redirect_uri"), user: fake.user });
        back.searchParams.set("code", code);
      }
      res.writeHead(302, { location: back.href }).end();
      return;
    }
    if (url.pathname === "/token" && req.method === "POST") {
      const body = await form(req);
      const grant = codes.get(body.get("code"));
      codes.delete(body.get("code"));
      const challenge = createHash("sha256").update(body.get("code_verifier") ?? "").digest("base64url");
      if (req.headers.authorization !== basic || !grant || challenge !== grant.challenge || body.get("redirect_uri") !== grant.redirectUri) {
        json(res, 400, { error: "invalid_grant" });
        return;
      }
      const access = randomBytes(12).toString("base64url");
      tokens.set(access, grant.user);
      json(res, 200, { access_token: access, token_type: "Bearer", expires_in: 899 });
      return;
    }
    if (url.pathname === "/userinfo") {
      const who = tokens.get(String(req.headers.authorization ?? "").slice("Bearer ".length));
      json(res, who ? 200 : 401, who ?? {});
      return;
    }
    if (url.pathname === "/revoke" && req.method === "POST") {
      tokens.delete((await form(req)).get("token"));
      json(res, 200, {});
      return;
    }
    json(res, 404, {});
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  fake.base = `http://127.0.0.1:${server.address().port}`;
  fake.discoveryUrl = `${fake.base}/.well-known/openid-configuration`;
  /** How many access tokens still work: 0 once the server has revoked what it was given. */
  fake.liveTokens = () => tokens.size;
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return fake;
}
