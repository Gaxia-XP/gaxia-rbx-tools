#!/usr/bin/env node
// The Studio proving ground for `explore route` (M1, plan only; spec section 9).
//
//   node server/bench/route-bench.mjs --place PF-Bench --out docs/superpowers/notes/pathfinding-bench/m1-route.md [--port 8791]
//
// Needs the dev copy of this branch's plugin in Studio (server/bench/install-dev-plugin.ps1), and the scratch
// place open in a Studio window. It starts this branch's server on its own port with the token the dev copy
// was installed with (read back from the installed copy; --token overrides), in a fresh temp folder so the
// server mints a session file of its own, and talks to it over stdio with the MCP SDK. It attaches to the
// place, builds the courses (plugin/test/proving-ground/courses.luau, then big.luau), snapshots Workspace, runs
// `explore route` and the baseline `explore pathfind` on each course, checks with `explore diff` that the
// routes left nothing behind, and writes a Markdown table. Exits 1 on any mismatch. On exit it stops the
// server and deletes the session file the server minted.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SESSION_DIR } from "../lib/broker-client.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..");
const DEV_PLUGIN = join(process.env.LOCALAPPDATA || "", "Roblox", "Plugins", "RobloxMCP_PFDev.lua");
const ROUTE_TIMEOUT_MS = 120_000; // the tool's own wall clock is 75 s
const STUDIO_WAIT_MS = 60_000;

function parseArgs(argv) {
  const out = { place: "PF-Bench", port: 8791, out: null, token: null, big: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--place") out.place = argv[++i];
    else if (a === "--out") out.out = argv[++i];
    else if (a === "--port") out.port = Number(argv[++i]);
    else if (a === "--token") out.token = argv[++i];
    else if (a === "--no-big") out.big = false;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!out.out) throw new Error("usage: node server/bench/route-bench.mjs --place PF-Bench --out <file.md> [--port 8791] [--token <t>] [--no-big]");
  if (!Number.isInteger(out.port) || out.port <= 0 || out.port === 8765) throw new Error("--port must be the dev plugin's port, never the shared broker's 8765");
  return out;
}

// The token the dev plugin was installed with: the server must use the same one for the plugin to connect.
function devToken(port) {
  if (!existsSync(DEV_PLUGIN)) throw new Error(`no dev plugin at ${DEV_PLUGIN}: run server/bench/install-dev-plugin.ps1 -Port ${port} first`);
  const src = readFileSync(DEV_PLUGIN, "utf8");
  const url = /local SERVER_URL = "http:\/\/127\.0\.0\.1:(\d+)"/.exec(src);
  if (!url || Number(url[1]) !== port) throw new Error(`the dev plugin talks to port ${url ? url[1] : "?"}, not ${port}: reinstall it with -Port ${port}`);
  const tok = /local AUTH_TOKEN = "([^"]*)"/.exec(src);
  if (!tok || !tok[1]) throw new Error("the dev plugin has no AUTH_TOKEN: reinstall it with install-dev-plugin.ps1");
  return tok[1];
}

// Session files are named by the server's cwd; delete the ones this run's temp folder minted.
function removeSessionFiles(cwd) {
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (x) => (typeof x === "number" ? Math.round(x) : x);

function gitHead() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  } catch {
    return "?";
  }
}

// What a route answered, in the expected column's words.
function gotOf(r) {
  if (!r || r.error) return "error";
  if (!r.reachable) return "impossible";
  return (r.off_course || []).length > 0 ? "off_course" : "reachable";
}

// Compare one route result with its course record: the reasons it fails (empty: it passes).
export function judge(c, r) {
  const fails = [];
  if (!r || r.error) return [`error: ${r ? r.error : "no result"}`];
  const got = gotOf(r);
  if (got !== c.expect) fails.push(`got ${got}`);
  if (c.band && (!r.hardest || r.hardest.band !== c.band)) fails.push(`band ${r.hardest ? r.hardest.band : "none"}`);
  const text = `${r.summary || ""} ${r.blocker ? r.blocker.reason || "" : ""}`;
  for (const word of String(c.blocker || "").split(",").map((s) => s.trim()).filter(Boolean)) {
    if (!text.includes(word)) fails.push(`no "${word}"`);
  }
  if (c.unjudged && !(r.unjudged || []).some((u) => String(u).toLowerCase().includes(String(c.unjudged).toLowerCase()))) {
    fails.push(`unjudged has no "${c.unjudged}"`);
  }
  const ms = r.stats && r.stats.ms;
  if (typeof ms !== "number") fails.push("no stats.ms");
  else if (ms > c.max_ms) fails.push(`${round(ms)} ms > ${c.max_ms}`);
  return fails;
}

function cell(s) {
  return String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const token = args.token || devToken(args.port);
  const tmp = mkdtempSync(join(tmpdir(), "pf-bench-"));
  const env = { ...process.env, ROBLOX_MCP_PORT: String(args.port), ROBLOX_MCP_TOKEN: token };
  delete env.ROBLOX_MCP_TOOLSETS; // every tool
  delete env.ROBLOX_MCP_TARGET; // calls name the studio themselves
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(repo, "server", "server.mjs")],
    cwd: tmp,
    env,
    stderr: "pipe",
  });
  let serverLog = "";
  transport.stderr?.on("data", (d) => {
    serverLog = (serverLog + d.toString()).slice(-20_000);
  });
  const client = new Client({ name: "route-bench", version: "1.0.0" });
  let target = null;
  let pendingTeardown = null;
  let exitCode = 1;

  const call = async (name, a, timeout = 60_000) => {
    const res = await client.callTool({ name, arguments: target ? { ...a, studio_target: target } : a }, undefined, { timeout });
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

  try {
    await client.connect(transport);

    // the place's studio, by its label
    const deadline = Date.now() + STUDIO_WAIT_MS;
    let studio = null;
    while (!studio) {
      const list = await call("studio", { action: "list" });
      const hits = (list.studios || []).filter((s) => s.live !== false && String(s.label || "").toLowerCase().includes(args.place.toLowerCase()));
      if (hits.length > 1) throw new Error(`more than one studio matches "${args.place}": ${hits.map((s) => s.label).join(", ")}`);
      if (hits.length === 1) studio = hits[0];
      else if (Date.now() > deadline) throw new Error(`no studio matching "${args.place}" within ${STUDIO_WAIT_MS / 1000} s (is the dev plugin loaded and the place open?)`);
      else await sleep(1000);
    }
    const attached = await call("studio", { action: "attach", studio: studio.studioId });
    if (attached.error) throw new Error(`studio attach failed: ${attached.error}`);
    target = studio.studioId;
    console.log(`attached to ${studio.label} (${studio.studioId})`);

    // the courses
    const courses = JSON.parse(await runLuau(readFileSync(join(repo, "plugin", "test", "proving-ground", "courses.luau"), "utf8")));
    if (args.big) courses.push(...JSON.parse(await runLuau(readFileSync(join(repo, "plugin", "test", "proving-ground", "big.luau"), "utf8"))));
    const numbers = await runLuau('return workspace.PF_Bench:GetAttribute("Numbers")');
    console.log(`${courses.length} courses built; ${numbers}`);
    const snap = await call("explore", { action: "snapshot", root: "Workspace", snapshot: "pf-pre" });
    if (snap.error) throw new Error(`explore snapshot failed: ${snap.error}`);

    const rows = [];
    for (const c of courses) {
      if (c.skip) {
        rows.push({ c, skipped: c.skip });
        console.log(`${c.name}: skipped (${c.skip})`);
        continue;
      }
      let r;
      let wall = null;
      let pf = null;
      try {
        if (c.setup) {
          const old = await runLuau(c.setup);
          pendingTeardown = c.teardown.replace("$OLD", String(old));
        }
        const t0 = performance.now();
        r = await call("explore", {
          action: "route",
          goal: c.goal,
          start: c.start,
          ...(c.course ? { course: c.course } : {}),
          ...(c.agent ? { agent: c.agent } : {}),
        }, ROUTE_TIMEOUT_MS);
        wall = performance.now() - t0;
        if (c.start_pos && c.goal_pos) pf = await call("explore", { action: "pathfind", start: c.start_pos, goal: c.goal_pos }, 60_000);
      } catch (err) {
        r = { error: err && err.message ? err.message : String(err) };
      } finally {
        if (pendingTeardown) {
          await runLuau(pendingTeardown);
          pendingTeardown = null;
        }
      }
      const fails = judge(c, r);
      rows.push({ c, r, wall, pf, fails });
      console.log(`${c.name}: ${gotOf(r)} ${fails.length ? `FAIL (${fails.join("; ")})` : "pass"} ${round(r.stats && r.stats.ms)} ms`);
    }

    const diff = await call("explore", { action: "diff", root: "Workspace", snapshot: "pf-pre" });
    const left = diff.error ? null : diff.counts || { added: (diff.added || []).length, removed: (diff.removed || []).length };
    const leftoversOk = left !== null && left.added === 0 && left.removed === 0;

    // the report
    const ran = rows.filter((x) => !x.skipped);
    const passed = ran.filter((x) => x.fails.length === 0);
    const pfRight = ran.filter((x) => x.pf && !x.pf.error && (x.pf.success === true) === (x.c.expect !== "impossible")).length;
    const pfRan = ran.filter((x) => x.pf && !x.pf.error).length;
    const smallMs = ran.filter((x) => x.c.max_ms <= 2000 && x.r && x.r.stats).map((x) => x.r.stats.ms);
    const bigRows = ran.filter((x) => x.c.max_ms > 2000 && x.r && x.r.stats);
    const lines = [];
    lines.push("# M1 Studio bench: `explore route` (plan only)", "");
    lines.push(`- Run ${new Date().toISOString()} on branch \`feat/super-pathfinding\` at ${gitHead()}: this branch's server and its plugin as the dev copy RobloxMCP_PFDev (port ${args.port}), in the scratch place ${studio.label}.`);
    lines.push(`- The place's numbers: ${numbers}.`);
    lines.push(`- Command: \`node server/bench/route-bench.mjs --place ${args.place} --out ${args.out}\`. Courses: \`plugin/test/proving-ground/courses.luau\`${args.big ? " and `big.luau`" : ""}.`);
    lines.push("- ms is the plan's own clock (`stats.ms`); the end-to-end call time is in the list below. pathfind is the baseline `explore pathfind` (PathfindingService, its default agent) from the Start pad to the Goal.", "");
    lines.push("| course | expected | got | pass | ms | pathfind |", "|---|---|---|---|---|---|");
    for (const x of rows) {
      const exp = x.c.expect + (x.c.band ? `, ${x.c.band}` : "");
      if (x.skipped) {
        lines.push(`| ${x.c.name} | ${exp} | skipped | - | - | - |`);
        continue;
      }
      const r = x.r || {};
      let got = gotOf(r);
      if (r.hardest && got !== "error") got += `, ${r.hardest.band} ${r.hardest.percent}%`;
      else if (r.blocker && r.blocker.percent !== undefined) got += ` (${r.blocker.percent}%)`;
      const pass = x.fails.length ? `**no**: ${x.fails.join("; ")}` : "yes";
      const pfText = x.pf ? (x.pf.error ? "error" : x.pf.status) : "-";
      lines.push(`| ${x.c.name} | ${cell(exp)} | ${cell(got)} | ${cell(pass)} | ${round(r.stats && r.stats.ms) ?? "-"} | ${cell(pfText)} |`);
    }
    lines.push("");
    lines.push(`**Totals:** ${rows.length} courses: ${passed.length} pass, ${ran.length - passed.length} fail, ${rows.length - ran.length} skipped. Plan answers right: \`explore route\` ${passed.length} of ${ran.length}; \`explore pathfind\` ${pfRight} of ${pfRan} (Success read as reachable).`);
    if (smallMs.length) lines.push(`Course plan times: slowest ${round(Math.max(...smallMs))} ms (limit 2,000), median ${round(smallMs.sort((a, b) => a - b)[Math.floor(smallMs.length / 2)])} ms.${bigRows.map((x) => ` ${x.c.name}: ${round(x.r.stats.ms)} ms (limit ${x.c.max_ms.toLocaleString("en-US")}).`).join("")}`);
    lines.push("");
    lines.push(left === null
      ? `**Leftovers:** \`explore diff\` failed: ${diff.error}`
      : `**Leftovers:** \`explore diff\` against \`pf-pre\` after the last route: ${left.added} added, ${left.removed} removed.`);
    lines.push("", "## Courses", "");
    for (const x of rows) {
      const r = x.r || {};
      const parts = [`**${x.c.name}**`];
      if (x.c.note) parts.push(`(${x.c.note})`);
      if (x.skipped) parts.push(`skipped: ${x.skipped}`);
      else {
        parts.push(r.error ? `error: ${r.error}` : `"${r.summary}"`);
        if (x.wall !== null) parts.push(`call ${round(x.wall)} ms; spots ${r.stats ? r.stats.spots : "?"}, regions ${r.stats ? r.stats.regions : "?"}, checked ${r.stats ? r.stats.checked : "?"}`);
        if ((r.unjudged || []).length) parts.push(`unjudged: ${r.unjudged.join("; ")}`);
        if (x.pf && !x.pf.error) parts.push(`pathfind ${x.pf.status} (${x.pf.count} waypoints)`);
        else if (x.pf) parts.push(`pathfind error: ${x.pf.error}`);
      }
      lines.push(`- ${parts.join(" ")}`);
    }
    lines.push("");
    const outPath = resolve(repo, args.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, lines.join("\n"));
    console.log(`wrote ${outPath}`);
    console.log(`${passed.length} of ${ran.length} pass, ${rows.length - ran.length} skipped; leftovers ${leftoversOk ? "none" : JSON.stringify(left ?? diff.error)}`);
    exitCode = passed.length === ran.length && leftoversOk ? 0 : 1;
  } catch (err) {
    console.error(`route-bench: ${err && err.stack ? err.stack : err}`);
    if (serverLog) console.error(`--- server stderr (tail) ---\n${serverLog.slice(-4000)}`);
    if (pendingTeardown) {
      try {
        await runLuau(pendingTeardown);
      } catch (e) {
        console.error(`route-bench: the teardown failed too; run it by hand: ${pendingTeardown} (${e.message})`);
      }
    }
  } finally {
    try {
      await client.close();
    } catch { /* already closed */ }
    await sleep(500);
    const removed = removeSessionFiles(tmp);
    rmSync(tmp, { recursive: true, force: true });
    console.log(`server stopped; session file${removed.length === 1 ? "" : "s"} removed: ${removed.join(", ") || "none"}`);
  }
  process.exit(exitCode);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
