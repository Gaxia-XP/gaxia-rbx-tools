// The cloud server (server/cloud): sign-in, pairing, OAuth for MCP clients, the
// MCP endpoint and the plugin relay, over real HTTP with a memory store and a
// stand-in for Roblox's sign-in. No Studio, Supabase or Render here.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createCloudApp, safeReturn } from "../../cloud/app.mjs";
import { createMemoryStore } from "../../cloud/store-memory.mjs";
import { createOAuth } from "../../cloud/roblox-login.mjs";
import { cloudTools, CLOUD_HIDDEN_ACTIONS } from "../../cloud/cloud-tools.mjs";
import { createSigner, normalizePairCode, pairCode, redirectAllowed, sha256Hex } from "../../cloud/crypto.mjs";
import { TOOLS } from "../../tools.mjs";
import { encodePng } from "../../lib/studio/png.mjs";
import { startFakeRoblox, FAKE_CLIENT } from "./cloud-fake-roblox.mjs";

const OWNER = "1001";
const CLIENT = { client_id: "rbx-test-client", secret: "rbc_test-secret-value", redirect: "https://claude.ai/api/mcp/auth_callback" };

// ── pieces ──

test("cloud crypto: pairing codes, signed values, loopback redirects", () => {
  for (let i = 0; i < 50; i++) {
    const c = pairCode();
    assert.equal(normalizePairCode(c.toLowerCase().slice(0, 4) + "-" + c.slice(4)), c);
  }
  assert.equal(normalizePairCode("ABCD-EF0O"), ""); // 0 and O aren't in the alphabet
  assert.equal(normalizePairCode("short"), "");
  const s = createSigner("x".repeat(32));
  const v = s.sign({ a: 1 }, 2000);
  assert.deepEqual(s.verify(v, 1000), { a: 1 });
  assert.equal(s.verify(v, 3000), null, "expired");
  assert.equal(s.verify(v.slice(0, -2) + "AA", 1000), null, "forged");
  assert.throws(() => createSigner("short"));
  assert.ok(redirectAllowed(["http://localhost/callback"], "http://localhost:51234/callback"));
  assert.ok(!redirectAllowed(["http://localhost/callback"], "http://evil.example/callback"));
  assert.ok(!redirectAllowed(["https://claude.ai/api/mcp/auth_callback"], "https://claude.ai/api/mcp/auth_callback/x"));
});

test("cloud safeReturn keeps only local paths", () => {
  assert.equal(safeReturn("/pair?code=X"), "/pair?code=X");
  for (const bad of ["//evil.example", "/\\evil.example", "https://evil.example", "", null]) assert.equal(safeReturn(bad), "/");
});

test("cloud tools leave out what needs the PC and stay Gemini-safe", () => {
  const tools = cloudTools();
  const names = new Set(tools.map((t) => t.name));
  assert.ok(!names.has("design"));
  assert.equal(tools.length, TOOLS.length - 1);
  for (const t of tools) {
    const actions = t.inputSchema.properties.action?.enum ?? [];
    for (const hidden of CLOUD_HIDDEN_ACTIONS[t.name] ?? []) assert.ok(!actions.includes(hidden), `${t.name} ${hidden} is hidden`);
    const banned = JSON.stringify(t.inputSchema).match(/"(oneOf|anyOf|allOf|\$ref|\$defs)"/);
    assert.equal(banned, null, `${t.name} schema`);
  }
  assert.ok(!tools.find((t) => t.name === "ui").inputSchema.properties.action.enum.includes("convert"), "its page is a file on the PC");
  assert.ok(tools.find((t) => t.name === "studio").inputSchema.properties.action.enum.includes("attach"));
});

// ── over HTTP ──

async function startCloud(t, { user } = {}) {
  const fake = await startFakeRoblox(t, user ? { user } : undefined);
  const store = createMemoryStore();
  await store.addClient({ client_id: CLIENT.client_id, secret_hash: sha256Hex(CLIENT.secret), name: "Claude", redirect_uris: [CLIENT.redirect, "http://localhost/callback"] }, Date.now());
  const server = http.createServer((req, res) => app.handle(req, res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const roblox = createOAuth({ clientId: FAKE_CLIENT.id, clientSecret: FAKE_CLIENT.secret, redirectUri: `${base}/auth/roblox/callback`, discoveryUrl: fake.discoveryUrl });
  const app = createCloudApp({
    store, publicUrl: base, cookieSecret: "c".repeat(40), roblox, allowedUserIds: new Set([OWNER]),
    log: () => {}, relayOptions: { pollHoldMs: 300, controlHoldMs: 300 },
  });
  t.after(async () => {
    await app.close();
    server.closeAllConnections();
    server.close();
  });
  return { base, app, store, fake };
}

// A browser with one cookie and no automatic redirects.
function browser(base) {
  let cookie = "";
  async function go(path, init = {}) {
    const res = await fetch(new URL(path, base), { redirect: "manual", ...init, headers: { ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) } });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    return res;
  }
  return {
    go,
    get cookie() { return cookie; },
    async signIn(returnTo = "/") {
      let res = await go(`/login?return=${encodeURIComponent(returnTo)}`);
      assert.equal(res.status, 302);
      res = await fetch(res.headers.get("location"), { redirect: "manual" }); // fake Roblox says yes
      const back = new URL(res.headers.get("location"));
      return go(back.pathname + back.search);
    },
    async post(path, fields, headers = {}) {
      return go(path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: base, ...headers }, body: new URLSearchParams(fields).toString() });
    },
  };
}
const csrfIn = (page) => /name="csrf" value="([^"]+)"/.exec(page)?.[1];

async function pairPlugin(base, b) {
  const start = await (await fetch(`${base}/studio/pair/start`, { method: "POST", body: JSON.stringify({ label: "My PC" }) })).json();
  assert.match(start.code, /^[A-Z2-9]{8}$/);
  assert.match(start.token, /^rbp_/);
  assert.equal(start.pair_url, `${base}/pair?code=${start.code}`);
  const status = (tok) => fetch(`${base}/studio/pair/status`, { headers: { "x-mcp-token": tok } }).then((r) => r.json());
  assert.equal((await status(start.token)).status, "pending");
  const page = await (await b.go(`/pair?code=${start.code}`)).text();
  assert.ok(page.includes(`value="${start.code}"`), "the code is filled in from the link");
  const done = await b.post("/pair", { csrf: csrfIn(page), code: start.code.toLowerCase(), name: "Home PC" });
  assert.equal(done.status, 200);
  assert.deepEqual(await status(start.token), { status: "paired", device: { name: "Home PC" } });
  return start.token;
}

test("cloud sign-in: allowlisted Roblox user gets a session, others are refused", async (t) => {
  const { base } = await startCloud(t);
  const b = browser(base);
  const res = await b.signIn("/pair");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/pair");
  assert.match(res.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
  const homeRes = await b.go("/");
  // no-referrer would make browsers send "Origin: null" on our form POSTs
  assert.equal(homeRes.headers.get("referrer-policy"), "same-origin");
  const home = await homeRes.text();
  assert.ok(home.includes("Maker"));
  assert.ok(home.includes(`${base}/mcp`));

  const other = await startCloud(t, { user: { sub: "2002", name: "Stranger" } });
  const s = browser(other.base);
  const refused = await s.signIn();
  assert.equal(refused.status, 403);
  assert.equal(s.cookie, "");
});

test("cloud pairing: code from the plugin, approved on the web; wrong code, CSRF and origin are refused", async (t) => {
  const { base, store } = await startCloud(t);
  const b = browser(base);
  // Not signed in: /pair sends to sign-in and back.
  const r = await b.go("/pair?code=ABCDEFGH");
  assert.equal(r.status, 302);
  assert.match(r.headers.get("location"), /^\/login\?return=%2Fpair%3Fcode%3DABCDEFGH$/);
  await b.signIn();
  const csrf = csrfIn(await (await b.go("/pair")).text());
  assert.equal((await b.post("/pair", { csrf, code: "ABCDEFGH", name: "X" })).status, 400, "unknown code");
  assert.equal((await b.post("/pair", { csrf: "nope", code: "ABCDEFGH", name: "X" })).status, 403, "bad csrf");
  assert.equal((await b.post("/pair", { csrf, code: "ABCDEFGH", name: "X" }, { origin: "https://evil.example" })).status, 403, "foreign origin");
  assert.equal((await b.post("/pair", { csrf, code: "ABCDEFGH", name: "X" }, { origin: "null" })).status, 403, "opaque origin");
  const token = await pairPlugin(base, b);
  assert.equal((await store.listDevices(OWNER)).length, 1);
  // The code works once.
  assert.equal((await b.post("/pair", { csrf, code: "ABCDEFGH", name: "Y" })).status, 400);
  // The plugin's poll now gets through; an unknown token doesn't.
  const poll = await fetch(`${base}/poll`, { headers: { "x-mcp-token": token, "x-studio-id": "aaaaaaaa-1111" } });
  assert.equal(poll.status, 200);
  const bad = await fetch(`${base}/poll`, { headers: { "x-mcp-token": "rbp_" + "A".repeat(43) } });
  assert.equal(bad.status, 401);
});

async function oauthTokens(base, b) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({ client_id: CLIENT.client_id, redirect_uri: CLIENT.redirect, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "st8", resource: `${base}/mcp` });
  const page = await b.go(`/oauth/authorize?${q}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes("Claude") && html.includes("อนุญาต"));
  const blob = /name="request" value="([^"]+)"/.exec(html)[1];
  const yes = await b.post("/oauth/authorize", { csrf: csrfIn(html), request: blob, decision: "approve" });
  assert.equal(yes.status, 302);
  const back = new URL(yes.headers.get("location"));
  assert.equal(back.origin + back.pathname, CLIENT.redirect);
  assert.equal(back.searchParams.get("state"), "st8");
  assert.equal(back.searchParams.get("iss"), base);
  const form = (fields) => fetch(`${base}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  const code = back.searchParams.get("code");
  const res = await form({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: CLIENT.redirect, client_id: CLIENT.client_id, client_secret: CLIENT.secret });
  assert.equal(res.status, 200);
  const pair = await res.json();
  assert.match(pair.access_token, /^rba_/);
  // The code is single use.
  const again = await form({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: CLIENT.redirect, client_id: CLIENT.client_id, client_secret: CLIENT.secret });
  assert.equal(again.status, 400);
  return { pair, form };
}

test("cloud OAuth: metadata, consent, code + PKCE, refresh rotation and replay", async (t) => {
  const { base } = await startCloud(t);
  const meta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
  assert.equal(meta.resource, `${base}/mcp`);
  const as = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
  assert.equal(as.token_endpoint, `${base}/oauth/token`);

  const b = browser(base);
  // Unknown client: shown, not redirected.
  assert.equal((await b.go("/oauth/authorize?client_id=nope&redirect_uri=x")).status, 400);
  // Signed out: sign in first, then back to the consent page.
  const q = new URLSearchParams({ client_id: CLIENT.client_id, redirect_uri: CLIENT.redirect, response_type: "code", code_challenge: "a".repeat(43), code_challenge_method: "S256" });
  const r = await b.go(`/oauth/authorize?${q}`);
  assert.equal(r.status, 302);
  assert.ok(r.headers.get("location").startsWith("/login?return=%2Foauth%2Fauthorize"));
  await b.signIn();

  // Deny goes back with access_denied.
  const html = await (await b.go(`/oauth/authorize?${q}`)).text();
  const no = await b.post("/oauth/authorize", { csrf: csrfIn(html), request: /name="request" value="([^"]+)"/.exec(html)[1], decision: "deny" });
  assert.equal(new URL(no.headers.get("location")).searchParams.get("error"), "access_denied");

  const { pair, form } = await oauthTokens(base, b);
  const refresh = (rt) => form({ grant_type: "refresh_token", refresh_token: rt, client_id: CLIENT.client_id, client_secret: CLIENT.secret });
  const next = await (await refresh(pair.refresh_token)).json();
  assert.match(next.access_token, /^rba_/);
  // Replaying the old refresh token ends the whole family, the new one included.
  assert.equal((await refresh(pair.refresh_token)).status, 400);
  assert.equal((await refresh(next.refresh_token)).status, 400);
  // Wrong secret.
  const wrong = await form({ grant_type: "refresh_token", refresh_token: "x", client_id: CLIENT.client_id, client_secret: "rbc_wrong" });
  assert.equal(wrong.status, 401);
});

// A fake Studio window: polls like the plugin and answers what it gets.
function fakeStudio(base, token, studioId, { label = "Arrow Game", answer = (cmd) => ({ ok: true, echo: cmd.type }) } = {}) {
  let stop = false;
  const seen = [];
  (async () => {
    while (!stop) {
      let cmd;
      try {
        const res = await fetch(`${base}/poll`, { headers: { "x-mcp-token": token, "x-studio-id": studioId, "x-studio-label": label, "x-studio-place-id": "123" } });
        if (res.status !== 200) { await res.body?.cancel(); stop = true; seen.push({ status: res.status }); break; }
        cmd = await res.json();
      } catch { break; }
      if (!cmd.id) continue;
      seen.push(cmd);
      await fetch(`${base}/result/${cmd.id}`, { method: "POST", headers: { "x-mcp-token": token, "x-studio-id": studioId }, body: JSON.stringify(answer(cmd)) });
    }
  })();
  return { seen, stop: () => { stop = true; } };
}

test("cloud MCP: bearer auth, tools without PC-only ones, calls reach the paired Studio, revoke ends it", async (t) => {
  const { base, app } = await startCloud(t);
  const noAuth = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.headers.get("www-authenticate"), `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`);

  const b = browser(base);
  await b.signIn();
  const token = await pairPlugin(base, b);
  const studio = fakeStudio(base, token, "abcdef12-0000-4000-8000-000000000001", {
    answer: (cmd) => {
      if (cmd.type === "plugin_info") return { version: "8.3.0", name: "Gaxia RBX Tools" };
      if (cmd.type === "capture_viewport") {
        // 2x1 frames: a PNG for screenshot, raw RGBA for diff (the second frame's right pixel changes).
        if ((cmd.payload?.frames ?? 1) > 2) {
          const px = encodePng(2, 1, new Uint8Array([0, 0, 0, 255, 90, 0, 0, 255])).toString("base64");
          return { ok: true, format: "png", frames: Array.from({ length: cmd.payload.frames }, (_, i) => ({ width: 2, height: 1, t: i * 0.25, data: px })) };
        }
        if (cmd.payload?.format === "rgba") {
          const f = (r) => ({ width: 2, height: 1, data: Buffer.from([0, 0, 0, 255, r, 0, 0, 255]).toString("base64") });
          return { ok: true, format: "rgba", frames: [f(0), f(200)], studio_label: "Arrow Game #abcd" };
        }
        return { ok: true, format: "png", frames: [{ width: 2, height: 1, data: "iVBORw0KGgo=" }], source_width: 2, source_height: 1, place: "Arrow Game" };
      }
      return { ok: true, echo: cmd.type };
    },
  });
  t.after(() => studio.stop());
  const { pair } = await oauthTokens(base, b);

  const client = new Client({ name: "test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${pair.access_token}` } } });
  await client.connect(transport);
  t.after(() => client.close().catch(() => {}));
  const { tools } = await client.listTools();
  assert.ok(!tools.some((x) => x.name === "design"));

  // Wait for the window to show up, then ask for status through it.
  for (let i = 0; i < 50 && app.relay.listWindows(OWNER).length === 0; i++) await new Promise((r) => setTimeout(r, 20));
  const list = JSON.parse((await client.callTool({ name: "studio", arguments: { action: "list" } })).content[0].text);
  assert.equal(list.studios.length, 1);
  assert.equal(list.studios[0].device, "Home PC");
  assert.equal(list.studios[0].label, "Arrow Game");
  const status = JSON.parse((await client.callTool({ name: "studio", arguments: { action: "status" } })).content[0].text);
  assert.equal(status.mode, "cloud");
  assert.equal(status.plugin.version, "8.3.0");
  assert.ok(studio.seen.some((c) => c.type === "plugin_info"));

  // view screenshot / diff come from the plugin's own capture of the paired Studio.
  const viewTool = tools.find((x) => x.name === "view");
  assert.ok(viewTool.inputSchema.properties.action.enum.includes("screenshot"));
  assert.ok(viewTool.inputSchema.properties.action.enum.includes("diff"));
  const shot = await client.callTool({ name: "view", arguments: { action: "screenshot" } });
  assert.ok(!shot.isError, JSON.stringify(shot));
  assert.equal(shot.content[1].type, "image");
  assert.equal(shot.content[1].mimeType, "image/png");
  assert.equal(JSON.parse(shot.content[0].text).source, "plugin");
  const sent = studio.seen.find((c) => c.type === "capture_viewport");
  assert.equal(sent.payload.format, "png");
  const diff = await client.callTool({ name: "view", arguments: { action: "diff", delay_seconds: 0 } });
  assert.ok(!diff.isError, JSON.stringify(diff));
  assert.match(diff.content[0].text, /Diff: 50% of 2 pixels changed/);
  assert.equal(diff.content.filter((c) => c.type === "image").length, 2);
  // a burst: a contact sheet for the agent, a GIF with an hour-long link for the person
  const burst = await client.callTool({ name: "view", arguments: { action: "screenshot", frames: 3 } });
  assert.ok(!burst.isError, JSON.stringify(burst));
  assert.deepEqual(burst.content.slice(1).map((c) => c.mimeType), ["image/png", "image/gif"]);
  const gifUrl = JSON.parse(burst.content[0].text).gif.url;
  assert.match(gifUrl, /\/burst\/[A-Za-z0-9_-]{22}\.gif$/);
  const gifRes = await fetch(gifUrl);
  assert.equal(gifRes.status, 200);
  assert.equal(gifRes.headers.get("content-type"), "image/gif");
  assert.equal((await fetch(gifUrl.replace(/\/burst\/.{4}/, "/burst/zzzz"))).status, 404);
  const win = await client.callTool({ name: "view", arguments: { action: "screenshot", source: "window" } });
  assert.ok(win.isError);
  assert.match(win.content[0].text, /not available on the cloud server/);
  // input goes to the test's client copy, so with no play test it says so
  const noTest = await client.callTool({ name: "playtest", arguments: { action: "input", actions: [{ type: "key_press", key: "W" }] } });
  assert.ok(noTest.isError);
  assert.match(noTest.content[0].text, /needs a running play test/);

  // the console: the Edit window's log says so while a test runs, with no copy of it or with one that fails to answer
  const readConsole = async () => JSON.parse((await client.callTool({ name: "playtest", arguments: { action: "console" } })).content[0].text);
  assert.equal((await readConsole()).note, undefined, "no test");
  const [editWin] = app.relay.windows.values();
  Object.defineProperty(editWin, "play", { get: () => true, set() {} });
  assert.match((await readConsole()).note, /Edit window's log/);
  const answers = [{ ok: true, from: "play server" }, { error: "no poll came", code: "TIMEOUT" }];
  app.relay.windows.set(`${editWin.deviceId}/s1`, {
    ...editWin, key: `${editWin.deviceId}/s1`, studioId: "s1", play: false, playCopy: true, side: "play_server", parent: editWin.studioId, lastPollAt: Date.now(),
    queue: { pending: [], waiters: [], removePending() {}, deliverOrQueue: (cmd) => setImmediate(() => app.relay.inFlight.get(cmd.id).resolve(answers.shift())) },
  });
  const own = await readConsole();
  assert.equal(own.from, "play server");
  assert.equal(own.note, undefined);
  assert.match((await readConsole()).note, /Edit window's log/, "the copy failed: the Edit window answered");
  assert.equal(answers.length, 0);
  app.relay.windows.delete(`${editWin.deviceId}/s1`);

  // Revoke everything: the plugin's token and the access token stop working.
  const home = await (await b.go("/")).text();
  const out = await b.post("/devices/revoke-all", { csrf: csrfIn(home) });
  assert.equal(out.status, 302);
  const after = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${pair.access_token}` }, body: "{}" });
  assert.equal(after.status, 401);
  for (let i = 0; i < 100 && !studio.seen.some((c) => c.status === 401); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(studio.seen.some((c) => c.status === 401), "the plugin is told it is no longer paired");
});

test("cloud relay: a result only counts from the device the command went to", async (t) => {
  const { base, app, store } = await startCloud(t);
  const b = browser(base);
  await b.signIn();
  const tokenA = await pairPlugin(base, b);
  const tokenB = await pairPlugin(base, b);
  // Window A polls once so it exists; the command waits in its queue.
  const sid = "abcdef12-0000-4000-8000-00000000000a";
  await (await fetch(`${base}/poll`, { headers: { "x-mcp-token": tokenA, "x-studio-id": sid } })).json();
  const [w] = app.relay.listWindows(OWNER);
  const pending = app.relay.submit(w.key, "ping", {}, 2000);
  const cmd = await (await fetch(`${base}/poll`, { headers: { "x-mcp-token": tokenA, "x-studio-id": sid } })).json();
  assert.equal(cmd.type, "ping");
  // Device B answers A's command: ignored.
  await fetch(`${base}/result/${cmd.id}`, { method: "POST", headers: { "x-mcp-token": tokenB }, body: JSON.stringify({ forged: true }) });
  await fetch(`${base}/result/${cmd.id}`, { method: "POST", headers: { "x-mcp-token": tokenA }, body: JSON.stringify({ real: true }) });
  assert.deepEqual(await pending, { real: true });
  assert.equal((await store.listDevices(OWNER)).length, 2);
});

test("cloud pairing start is rate limited per address", async (t) => {
  const { base } = await startCloud(t);
  let last;
  for (let i = 0; i < 11; i++) last = await fetch(`${base}/studio/pair/start`, { method: "POST", body: "{}" });
  assert.equal(last.status, 429);
});

// ── device kinds: a companion is paired like a Studio; an account's companions each have a name of their own ──

async function startPair(base, kind) {
  return (await fetch(`${base}/studio/pair/start`, { method: "POST", body: JSON.stringify({ label: "My PC", ...(kind ? { kind } : {}) }) })).json();
}
async function approve(b, base, start, name, extra = {}) {
  const csrf = csrfIn(await (await b.go(`/pair?code=${start.code}`)).text());
  return b.post("/pair", { csrf, code: start.code, name, ...extra });
}

test("cloud devices: a companion pairing is kept as kind companion, a Studio one stays studio", async (t) => {
  const { base, store } = await startCloud(t);
  const b = browser(base);
  await b.signIn();
  const c = await startPair(base, "companion");
  const s = await startPair(base, "whatever");
  const plain = await startPair(base);
  assert.equal((await store.pendingByToken(sha256Hex(c.token), Date.now())).kind, "companion");
  assert.equal((await store.pendingByCode(sha256Hex(c.code), Date.now())).kind, "companion");
  assert.equal((await store.pendingByCode(sha256Hex(s.code), Date.now())).kind, "studio");
  assert.equal((await approve(b, base, c, "Home PC")).status, 200);
  assert.equal((await approve(b, base, s, "Studio A")).status, 200);
  assert.equal((await approve(b, base, plain, "Studio B")).status, 200, "a second Studio needs no confirmation");
  assert.equal((await store.deviceByToken(sha256Hex(c.token))).kind, "companion");
  assert.equal((await store.deviceByToken(sha256Hex(s.token))).kind, "studio");
  assert.deepEqual(await store.companionsOf(OWNER), [{ id: (await store.deviceByToken(sha256Hex(c.token))).id, name: "Home PC" }]);
  assert.deepEqual((await store.listDevices(OWNER)).map((d) => d.kind).sort(), ["companion", "studio", "studio"]);
  const status = await (await fetch(`${base}/studio/pair/status`, { headers: { "x-mcp-token": c.token } })).json();
  assert.deepEqual(status, { status: "paired", device: { name: "Home PC" } });
});

test("cloud devices: a second PC pairs next to the first, which keeps working", async (t) => {
  const { base, store } = await startCloud(t);
  const b = browser(base);
  await b.signIn();
  const first = await startPair(base, "companion");
  const alone = await (await approve(b, base, first, "Home PC")).text();
  const second = await startPair(base, "companion");
  const res = await approve(b, base, second, "Notebook");
  assert.equal(res.status, 200);
  const hint = "มีคอมที่จับคู่ไว้ 2 เครื่อง";
  const done = await res.text();
  assert.ok(done.includes(hint), "the page says that a chat picks its PC");
  assert.ok(done.includes("ลบชื่อเดิมได้ที่หน้าแรก"), "and what to do with this PC's older pairing");
  assert.ok(!alone.includes("มีคอมที่จับคู่ไว้"));
  assert.deepEqual((await store.companionsOf(OWNER)).map((d) => d.name), ["Home PC", "Notebook"]);
  for (const { token } of [first, second]) assert.ok(await store.deviceByToken(sha256Hex(token)));
  assert.ok(!store.audit.some((row) => row.kind === "revoke_device"));
  const other = await store.companionsOf("someone else");
  assert.deepEqual(other, []);
});

test("cloud devices: a name in use asks first; the code stays usable; replace swaps only that PC", async (t) => {
  const { base, store } = await startCloud(t);
  const b = browser(base);
  await b.signIn();
  const first = await startPair(base, "companion");
  assert.equal((await approve(b, base, first, "Old <PC>")).status, 200);
  const notebook = await startPair(base, "companion");
  assert.equal((await approve(b, base, notebook, "Notebook")).status, 200);
  const second = await startPair(base, "companion");
  const refused = await approve(b, base, second, "OLD\u200b\u00a0 <pc>");
  assert.equal(refused.status, 400);
  const page = await refused.text();
  assert.ok(page.includes("มีคอมชื่อ &quot;Old &lt;PC&gt;&quot; จับคู่อยู่แล้ว"), "the old name is escaped");
  const [oldPc, notebookPc] = await store.companionsOf(OWNER);
  assert.ok(page.includes(`name="replace" value="${oldPc.id}"`));
  assert.ok(page.includes(`value="${second.code}"`) && page.includes('value="OLD &lt;pc&gt;"'), "the typed code and name come back");
  assert.equal((await store.deviceByToken(sha256Hex(first.token))).name, "Old <PC>", "the first one still works");
  assert.equal((await store.deviceByToken(sha256Hex(second.token))), null);
  assert.equal((await store.pendingByCode(sha256Hex(second.code), Date.now())).kind, "companion", "the code was not used up");
  const renamed = await approve(b, base, second, "Notebook", { replace: oldPc.id });
  assert.equal(renamed.status, 400, "the box was about the other PC");
  assert.ok((await renamed.text()).includes(`name="replace" value="${notebookPc.id}"`));
  assert.equal((await store.companionsOf(OWNER)).length, 2);
  const ok = await approve(b, base, second, "OLD <pc>", { replace: oldPc.id });
  assert.equal(ok.status, 200);
  assert.equal((await store.deviceByToken(sha256Hex(first.token))), null);
  assert.deepEqual((await store.companionsOf(OWNER)).map((d) => d.name), ["Notebook", "OLD <pc>"]);
  assert.ok(await store.deviceByToken(sha256Hex(notebook.token)));
  const old = await fetch(`${base}/poll`, { headers: { "x-mcp-token": first.token, "x-studio-id": "aaaaaaaa-1111" } });
  assert.equal(old.status, 401);
  const now = await fetch(`${base}/poll`, { headers: { "x-mcp-token": second.token, "x-studio-id": "bbbbbbbb-2222" } });
  assert.equal(now.status, 200);
});

test("cloud devices: replace with a new name changes nothing; a wrong code answers the same for any kind", async (t) => {
  const { base, store } = await startCloud(t);
  const b = browser(base);
  await b.signIn();
  const first = await startPair(base, "companion");
  assert.equal((await approve(b, base, first, "PC", { replace: "1" })).status, 200);
  assert.equal((await approve(b, base, await startPair(base, "companion"), "PC 2", { replace: "1" })).status, 200);
  assert.equal((await store.listDevices(OWNER)).length, 2);
  const csrf = csrfIn(await (await b.go("/pair")).text());
  const wrong = await b.post("/pair", { csrf, code: "ABCDEFGH", name: "X", replace: "1" });
  const studioWrong = await b.post("/pair", { csrf, code: "ABCDEFGH", name: "X" });
  assert.equal(wrong.status, 400);
  assert.equal(await wrong.text(), await studioWrong.text());
  assert.ok(!(await (await b.go("/pair?code=ABCDEFGH")).text()).includes("คอมเครื่องนี้"), "an unknown code shows the plain page");
});

test("cloud devices: the pair page and the home page say which kind it is; both kinds can be revoked", async (t) => {
  const { base, store } = await startCloud(t);
  const b = browser(base);
  await b.signIn();
  const c = await startPair(base, "companion");
  const s = await startPair(base);
  assert.ok((await (await b.go(`/pair?code=${c.code}`)).text()).includes("จับคู่คอมเครื่องนี้"));
  assert.ok(!(await (await b.go(`/pair?code=${s.code}`)).text()).includes("จับคู่คอมเครื่องนี้"));
  // the steps name the island's real button
  assert.ok((await (await b.go(`/pair?code=${c.code}`)).text()).includes("กด <b>Connect</b> ที่แถว <b>Cloud</b> แล้วกด <b>Get a pairing code</b>"));
  const done = await (await approve(b, base, c, "Home PC")).text();
  assert.ok(done.includes("Home PC") && done.includes("คอมเครื่องนี้"));
  await approve(b, base, s, "Studio A");
  const home = await (await b.go("/")).text();
  assert.equal(home.split("ตัวกลางบนคอม").length - 1, 1, "one row is the companion");
  const [dev] = await store.companionsOf(OWNER);
  const res = await b.post("/devices/revoke", { csrf: csrfIn(home), id: dev.id });
  assert.equal(res.status, 302);
  assert.deepEqual(await store.companionsOf(OWNER), []);
  assert.equal((await store.listDevices(OWNER)).length, 1);
});
