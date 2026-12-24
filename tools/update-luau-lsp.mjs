// Updates the bundled luau-lsp in luau-lsp/ to a release of JohnnyMorganz/luau-lsp.
//   node tools/update-luau-lsp.mjs            the latest release; does nothing when already on it
//   node tools/update-luau-lsp.mjs 1.71.0     that release, written again
// Writes the Windows server, the Roblox types, the API docs, the licence, and
// pins.json: the version and SHA-256s that server/lib/luau/luau-typecheck.mjs, CI
// and .github/workflows/update-luau-lsp.yml read.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { unzipEntry } from "../server/lib/luau/luau-typecheck.mjs";

const REPO = "JohnnyMorganz/luau-lsp";
const DIR = new URL("../luau-lsp/", import.meta.url);
const PINS = new URL("pins.json", DIR);
const ZIPS = {
  "win32": "luau-lsp-win64.zip",
  "linux-x64": "luau-lsp-linux-x86_64.zip",
  "linux-arm64": "luau-lsp-linux-arm64.zip",
  "darwin": "luau-lsp-macos.zip",
};

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
async function get(url, headers) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

const want = process.argv[2];
const current = existsSync(PINS) ? JSON.parse(readFileSync(PINS, "utf8")).version : null;
const token = process.env.GH_TOKEN;
const release = JSON.parse(await get(`https://api.github.com/repos/${REPO}/releases/${want ? `tags/${want}` : "latest"}`, token ? { authorization: `Bearer ${token}` } : {}));
const version = release.tag_name;
if (!want && version === current) {
  console.log(`luau-lsp ${version} is the latest`);
  process.exit(0);
}

const files = {};
for (const [key, file] of Object.entries(ZIPS)) {
  const digest = release.assets.find((a) => a.name === file)?.digest;
  if (!/^sha256:[0-9a-f]{64}$/.test(digest ?? "")) throw new Error(`release ${version} has no SHA-256 for ${file}`);
  files[key] = { file, sha256: digest.slice(7) };
}

const zip = await get(`https://github.com/${REPO}/releases/download/${version}/${ZIPS.win32}`);
if (sha256(zip) !== files.win32.sha256) throw new Error(`${ZIPS.win32}: SHA-256 isn't the release's`);
const exe = unzipEntry(zip, (name) => name === "luau-lsp.exe");
if (!exe) throw new Error(`${ZIPS.win32} has no luau-lsp.exe`);

const raw = `https://raw.githubusercontent.com/${REPO}/${version}`;
const docs = "https://luau-lsp.pages.dev/api-docs";
const bundle = {
  "luau-lsp.exe": exe,
  "globalTypes.None.d.luau": await get(`${raw}/scripts/globalTypes.None.d.luau`), // script typecheck
  "globalTypes.RobloxScriptSecurity.d.luau": await get(`${raw}/scripts/globalTypes.RobloxScriptSecurity.d.luau`), // server/lsp.mjs
  "api-docs.json": await get(`${docs}/en-us.json`),
  "luau-docs.json": await get(`${docs}/luau-en-us.json`),
  "LICENSE.md": await get(`${raw}/LICENSE.md`),
};
files.defs = { file: "globalTypes.None.d.luau", sha256: sha256(bundle["globalTypes.None.d.luau"]) };

mkdirSync(DIR, { recursive: true });
for (const [name, buf] of Object.entries(bundle)) writeFileSync(new URL(name, DIR), buf);
const sums = Object.fromEntries(Object.entries(bundle).map(([name, buf]) => [name, sha256(buf)]));
writeFileSync(PINS, `${JSON.stringify({ version, files, bundle: sums }, null, 2)}\n`);
console.log(`luau-lsp ${current ?? "none"} -> ${version}`);
