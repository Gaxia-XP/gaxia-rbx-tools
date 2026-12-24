#!/usr/bin/env node
/**
 * server/cloud/main.mjs
 * Starts the Gaxia RBX Tools cloud server. Settings come from the
 * environment (see README.md); nothing secret is printed.
 *
 *   PUBLIC_URL               https://<name>.onrender.com (no path)
 *   PORT                     set by Render (default 8787)
 *   ROBLOX_CLIENT_ID         the Roblox OAuth app's client id
 *   ROBLOX_CLIENT_SECRET     its secret
 *   ALLOWED_ROBLOX_USER_IDS  comma-separated Roblox user ids that may sign in
 *   COOKIE_SECRET            32+ random characters
 *   DATABASE_URL             Postgres (Supabase) URL; without it a memory store is used (test only)
 *   TRUST_PROXY=1            behind Render's proxy: read the client address from x-forwarded-for
 *   ROBLOX_OPEN_CLOUD_API_KEY / ROBLOX_UNIVERSE_ID (optional) for monetize, as on the local server
 */
import http from "node:http";
import { createCloudApp } from "./app.mjs";
import { createMemoryStore } from "./store-memory.mjs";
import { createOAuth } from "./roblox-login.mjs";
import { SERVER_VERSION } from "./cloud-tools.mjs";

const log = (line) => console.error(line);

function need(name) {
  const v = (process.env[name] ?? "").trim();
  if (!v) {
    log(`[cloud] missing ${name} (see server/cloud/README.md)`);
    process.exit(1);
  }
  return v;
}

const publicUrl = need("PUBLIC_URL").replace(/\/+$/, "");
const allowed = new Set(need("ALLOWED_ROBLOX_USER_IDS").split(",").map((s) => s.trim()).filter((s) => /^[0-9]{1,20}$/.test(s)));
if (allowed.size === 0) { log("[cloud] ALLOWED_ROBLOX_USER_IDS has no valid Roblox user id"); process.exit(1); }
const cookieSecret = need("COOKIE_SECRET");
if (cookieSecret.length < 32) { log("[cloud] COOKIE_SECRET must be at least 32 characters"); process.exit(1); }

let store;
if (process.env.DATABASE_URL) {
  const { createPostgresStore } = await import("./store-postgres.mjs");
  store = await createPostgresStore(process.env.DATABASE_URL);
} else {
  log("[cloud] no DATABASE_URL: using the memory store. Everything (pairings, sign-ins, OAuth clients) is lost on restart.");
  store = createMemoryStore();
  // For a trial run only: one OAuth client from the environment, as printed by scripts/oauth-client.mjs --json.
  if (process.env.BOOTSTRAP_OAUTH_CLIENT) {
    const c = JSON.parse(process.env.BOOTSTRAP_OAUTH_CLIENT);
    await store.addClient(c, Date.now());
  }
}

const roblox = createOAuth({
  clientId: need("ROBLOX_CLIENT_ID"),
  clientSecret: need("ROBLOX_CLIENT_SECRET"),
  redirectUri: `${publicUrl}/auth/roblox/callback`,
  log,
});

const app = createCloudApp({
  store, publicUrl, cookieSecret, roblox, allowedUserIds: allowed,
  trustProxy: process.env.TRUST_PROXY === "1", log,
});

const server = http.createServer((req, res) => { app.handle(req, res); });
server.requestTimeout = 0; // long polls and MCP streams stay open; bodies have their own timeouts
server.headersTimeout = 30_000;
server.keepAliveTimeout = 65_000;
const sweeper = setInterval(() => { app.sweep().catch((e) => log(`[cloud] sweep failed: ${e.message}`)); }, 60_000);
sweeper.unref();

const port = Number(process.env.PORT || 8787);
server.listen(port, () => log(`[cloud] Gaxia RBX Tools cloud ${SERVER_VERSION} on :${port} (${publicUrl}), store ${store.kind}`));

async function shutdown() {
  clearInterval(sweeper);
  await app.close();
  server.close();
  await store.close().catch(() => {});
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
