// What the Studio benches share (route-bench.mjs: plan only; walk-bench.mjs: followed runs): the dev plugin's
// token, this branch's server on the dev plugin's port with a session file of its own, the scratch place's
// studio, and the proving-ground courses.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SESSION_DIR } from "../lib/broker/broker-client.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const repo = resolve(here, "..", "..");
const DEV_PLUGIN = join(process.env.LOCALAPPDATA || "", "Roblox", "Plugins", "GaxiaRbxTools_PFDev.lua");
const STUDIO_WAIT_MS = 60_000;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The token the dev plugin was installed with: the server must use the same one for the plugin to connect.
export function devToken(port) {
  if (!existsSync(DEV_PLUGIN)) throw new Error(`no dev plugin at ${DEV_PLUGIN}: run server/bench/install-dev-plugin.ps1 -Port ${port} first`);
  const src = readFileSync(DEV_PLUGIN, "utf8");
  const url = /local SERVER_URL = "http:\/\/localhost:(\d+)"/.exec(src);
  if (!url || Number(url[1]) !== port) throw new Error(`the dev plugin talks to port ${url ? url[1] : "?"}, not ${port}: reinstall it with -Port ${port}`);
  const tok = /local AUTH_TOKEN = "([^"]*)"/.exec(src);
  if (!tok || !tok[1]) throw new Error("the dev plugin has no AUTH_TOKEN: reinstall it with install-dev-plugin.ps1");
  return tok[1];
}

// Session files are named by the server's cwd; delete the ones this run's temp folder minted.
export function removeSessionFiles(cwd) {
  const removed = [];
  const named = join(SESSION_DIR, `session-${createHash("sha256").update(cwd).digest("hex").slice(0, 16)}.json`);
  if (!existsSync(SESSION_DIR)) return removed;
  for (const name of readdirSync(SESSION_DIR)) {
    if (!/^session-[0-9a-f]+\.json$/.test(name)) continue;
    const file = join(SESSION_DIR, name);
    let mine = file === named;
    if (!mine) {
      try {
        const j = JSON.parse(readFileSync(file, "utf8"));
        mine = typeof j.cwd === "string" && resolve(j.cwd).toLowerCase() === resolve(cwd).toLowerCase();
      } catch { /* not ours */ }
    }
    if (mine) {
      rmSync(file, { force: true });
      removed.push(name);
    }
  }
  return removed;
}

export function gitHead() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  } catch {
    return "?";
  }
}

// This branch's server over stdio, on `port` with the dev plugin's token, in a fresh temp folder (so it mints
// a session file of its own). `env` adds to the server's environment. Returns { call, runLuau, attach, close,
// serverLog }: call(tool, args, timeoutMs) answers the tool's JSON (or { error }); attach(place) pairs with the
// one live studio whose label contains `place`; close() stops the server and removes its session files.
export async function connect({ port, token, env = {}, name = "bench" }) {
  const tmp = mkdtempSync(join(tmpdir(), "pf-bench-"));
  const serverEnv = { ...process.env, ROBLOX_MCP_PORT: String(port), ROBLOX_MCP_TOKEN: token || devToken(port), ...env };
  delete serverEnv.ROBLOX_MCP_TOOLSETS; // every tool
  delete serverEnv.ROBLOX_MCP_TARGET; // calls name the studio themselves
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(repo, "server", "server.mjs")], cwd: tmp, env: serverEnv, stderr: "pipe" });
  const log = { text: "" };
  transport.stderr?.on("data", (d) => {
    log.text = (log.text + d.toString()).slice(-20_000);
  });
  const client = new Client({ name, version: "1.0.0" });
  let target = null;
  const call = async (tool, a, timeout = 60_000) => {
    const res = await client.callTool({ name: tool, arguments: target ? { ...a, studio_target: target } : a }, undefined, { timeout });
    const text = (res.content || []).map((x) => x.text || "").join("");
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { error: text };
    }
    if (res.isError && !json.error) json.error = text;
    return json;
  };
  const runLuau = async (code, timeout = 90_000) => {
    const r = await call("script", { action: "run", code }, timeout);
    if (r.error || !r.ok) throw new Error(`script run failed: ${r.error || JSON.stringify(r).slice(0, 400)}`);
    return r.return_value;
  };
  const attach = async (place) => {
    const deadline = Date.now() + STUDIO_WAIT_MS;
    let studio = null;
    while (!studio) {
      const list = await call("studio", { action: "list" });
      const hits = (list.studios || []).filter((s) => s.live !== false && String(s.label || "").toLowerCase().includes(place.toLowerCase()));
      if (hits.length > 1) throw new Error(`more than one studio matches "${place}": ${hits.map((s) => s.label).join(", ")}`);
      if (hits.length === 1) studio = hits[0];
      else if (Date.now() > deadline) throw new Error(`no studio matching "${place}" within ${STUDIO_WAIT_MS / 1000} s (is the dev plugin loaded and the place open?)`);
      else await sleep(1000);
    }
    const attached = await call("studio", { action: "attach", studio: studio.studioId });
    if (attached.error) throw new Error(`studio attach failed: ${attached.error}`);
    target = studio.studioId;
    return studio;
  };
  const close = async () => {
    try {
      await client.close();
    } catch { /* already closed */ }
    await sleep(500);
    const removed = removeSessionFiles(tmp);
    rmSync(tmp, { recursive: true, force: true });
    return removed;
  };
  await client.connect(transport);
  return { call, runLuau, attach, close, serverLog: log };
}

// Builds the proving-ground courses in the attached place; returns their records and the place's numbers.
export async function buildCourses(runLuau, { big = false } = {}) {
  const courses = JSON.parse(await runLuau(readFileSync(join(repo, "plugin", "test", "proving-ground", "courses.luau"), "utf8")));
  if (big) courses.push(...JSON.parse(await runLuau(readFileSync(join(repo, "plugin", "test", "proving-ground", "big.luau"), "utf8"))));
  const numbers = await runLuau('return workspace.PF_Bench:GetAttribute("Numbers")');
  return { courses, numbers };
}
