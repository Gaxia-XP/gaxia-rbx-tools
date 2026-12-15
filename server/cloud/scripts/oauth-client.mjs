#!/usr/bin/env node
// Makes an OAuth client for a Claude connector to the cloud server (see ../README.md).
// Prints the client ID and secret to enter in Claude's "Add custom connector" dialog
// (Advanced settings), and the SQL that registers the client. Only the secret's sha256
// goes into the SQL; the secret itself is shown once, here. Run it on your own PC.
//
// Usage: node scripts/oauth-client.mjs [--name "Claude"] [--claude-code] [--redirect <uri>]... [--json]
//   --claude-code  also accept Claude Code's loopback redirects (any port)
//   --redirect     add a redirect URI; the default is Claude's https://claude.ai/api/mcp/auth_callback
//   --json         also print the client as JSON for BOOTSTRAP_OAUTH_CLIENT (memory store trial only)
import crypto from "node:crypto";

const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const args = process.argv.slice(2);
const opts = { name: "Claude", redirects: [], claudeCode: false, json: false };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const next = () => {
    if (i + 1 >= args.length) throw new Error(`${a} needs a value`);
    return args[++i];
  };
  if (a === "--name") opts.name = next();
  else if (a === "--redirect") opts.redirects.push(next());
  else if (a === "--claude-code") opts.claudeCode = true;
  else if (a === "--json") opts.json = true;
  else throw new Error(`unknown option ${a}`);
}
if (!opts.redirects.length) opts.redirects.push(CLAUDE_CALLBACK);
if (opts.claudeCode) opts.redirects.push("http://localhost/callback", "http://127.0.0.1/callback");
for (const r of opts.redirects) {
  const u = new URL(r);
  const loopback = u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !loopback) throw new Error(`redirect URI must be https or loopback http: ${r}`);
  if (u.hash) throw new Error(`redirect URI must not have a fragment: ${r}`);
}
if (!/^[^\x00-\x1F\x7F]{1,60}$/.test(opts.name)) throw new Error("name: 1-60 printable characters");

const clientId = `rbx-${crypto.randomBytes(12).toString("base64url")}`;
const secret = `rbc_${crypto.randomBytes(32).toString("base64url")}`;
const hash = crypto.createHash("sha256").update(secret).digest("hex");
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

console.log(`Client ID:     ${clientId}`);
console.log(`Client secret: ${secret}`);
console.log("Enter both in Claude: Add custom connector > Advanced settings. Do not paste the secret into a chat.\n");
console.log("Register the client (Supabase SQL editor):\n");
console.log(`insert into rbx_cloud.oauth_clients (client_id, secret_hash, name, redirect_uris)
values (${q(clientId)}, ${q(hash)}, ${q(opts.name)}, array[${opts.redirects.map(q).join(", ")}]::text[]);\n`);
console.log("Revoke later (also ends every token it was given):\n");
console.log(`update rbx_cloud.oauth_clients set revoked_at = now() where client_id = ${q(clientId)};
update rbx_cloud.oauth_tokens set revoked_at = now() where client_id = ${q(clientId)} and revoked_at is null;`);
if (opts.json) {
  console.log("\nBOOTSTRAP_OAUTH_CLIENT (memory store trial only):\n");
  console.log(JSON.stringify({ client_id: clientId, secret_hash: hash, name: opts.name, redirect_uris: opts.redirects }));
}
