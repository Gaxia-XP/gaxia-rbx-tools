#!/usr/bin/env node
// The Studio bench for followed runs (M2a; design 8): `playtest walk` with the real player character.
//
//   node server/bench/walk-bench.mjs --place PF-Bench --out docs/superpowers/notes/pathfinding-bench/m2a-follow.md
//        [--runs 5] [--only a,b] [--no-old] [--port 8791]
//
// Needs the dev copy of this branch's plugin in Studio (server/bench/install-dev-plugin.ps1) and the scratch
// place open. It starts this branch's server with ROBLOX_MCP_BENCH=1 (so `playtest walk` takes several runs in
// one Play test and a course's numbers), builds the proving-ground courses, and for each one: plans it
// (`explore route`), then
//   - a reachable plan: `runs` followed runs, each from the course's start with the course's numbers;
//   - gap_105 and the _110 courses ("try anyway"): the same, with the plan made at WalkSpeed x 1.25 while the
//     character keeps its own numbers, so the follower attempts a jump the real limit forbids;
//   - the old walk (`engine: "npc"`) once, where the course has a start and a goal point.
// Gates (exit 1 when one is missed):
//   A  every course whose hardest move is at or under 90 % reaches the goal in at least 4 of 5 runs, and at
//      least 95 % of all those runs do;
//   B  try anyway: at most 1 of 5 at 105 %, none at 110 %;
//   C  the WalkSpeed, JumpHeight, JumpPower and gravity variants agree with the plan (A's rule for the
//      reachable ones, B's for the _110 ones);
//   old  every course the old walk clears, the follower clears (4 of 5). Only courses the proving ground expects
//        to be reachable count: the NPC walks over a kill brick or through a laser, which is no pass;
//   D  (M2b) each course with an `m2b` record, followed whatever its plan says: one that should reach its goal
//      matches every field given in at least 4 of 5 runs, one that should not in all 5;
//   leftovers  nothing added to or removed from Workspace.
// The m2b courses count only for gate D.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCourses, connect, gitHead, repo } from "./bench-lib.mjs";

const RUN_TIMEOUT_S = 40;

function parseArgs(argv) {
  const out = { place: "PF-Bench", port: 8791, out: null, runs: 5, only: null, old: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--place") out.place = argv[++i];
    else if (a === "--out") out.out = argv[++i];
    else if (a === "--port") out.port = Number(argv[++i]);
    else if (a === "--runs") out.runs = Number(argv[++i]);
    else if (a === "--only") out.only = new Set(String(argv[++i]).split(",").map((s) => s.trim()).filter(Boolean));
    else if (a === "--no-old") out.old = false;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!out.out) throw new Error("usage: node server/bench/walk-bench.mjs --place PF-Bench --out <file.md> [--runs 5] [--only a,b] [--no-old] [--port 8791]");
  if (!Number.isInteger(out.port) || out.port <= 0 || out.port === 8765) throw new Error("--port must be the dev plugin's port, never the shared broker's 8765");
  if (!Number.isInteger(out.runs) || out.runs < 1 || out.runs > 10) throw new Error("--runs is 1 to 10");
  return out;
}

const cell = (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const isVariant = (c) => c.agent != null || /^(walk|jump|power|gravity)\d/.test(c.name);
const tryAnyway = (c) => c.name === "gap_105" || /_110$/.test(c.name);
const allowed = (c) => (c.name === "gap_105" ? 1 : 0);
// gate D: the fields of a course's `m2b` record that a run's report does not show
export function m2bMisses(r, m) {
  if (!r) return ["no report"];
  const miss = [];
  const has = (list, test) => (Array.isArray(list) ? list : []).some(test);
  if (m.reached !== undefined && (r.reached === true) !== m.reached) miss.push(`reached ${r.reached === true}`);
  if (m.clean !== undefined && r.clean !== m.clean) miss.push(`clean ${r.clean}`);
  if (m.replan && !has(r.replans, (p) => String(p.reason).includes(m.replan))) miss.push(`no re-plan "${m.replan}"`);
  if (m.deaths !== undefined && (r.deaths || []).length !== m.deaths) miss.push(`deaths ${(r.deaths || []).length}`);
  if (m.learned && !has(r.learned, (l) => l.part === m.learned || String(l.part).endsWith(`.${m.learned}`))) miss.push(`${m.learned} not learned`);
  const tries = Math.max(0, ...(r.retries || []).map((t) => t.tries || 0));
  if (m.tries !== undefined && tries !== m.tries) miss.push(`tries ${tries}`);
  const goals = (r.goals || []).filter((g) => g.reached).length;
  if (m.goals !== undefined && goals !== m.goals) miss.push(`goals ${goals}`);
  for (const w of m.says ? m.says.split(",") : []) if (!String(r.summary || "").includes(w.trim())) miss.push(`summary without "${w.trim()}"`);
  return miss;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const bench = await connect({ port: args.port, env: { ROBLOX_MCP_BENCH: "1" }, name: "walk-bench" });
  const { call, runLuau } = bench;
  let exitCode = 1;
  let pendingTeardown = null;
  try {
    const studio = await bench.attach(args.place);
    console.log(`attached to ${studio.label} (${studio.studioId})`);
    const built = await buildCourses(runLuau);
    const courses = built.courses.filter((c) => !args.only || args.only.has(c.name));
    console.log(`${courses.length} courses; ${built.numbers}`);
    const snap = await call("explore", { action: "snapshot", root: "Workspace", snapshot: "pf-walk-pre" });
    if (snap.error) throw new Error(`explore snapshot failed: ${snap.error}`);

    const rows = [];
    for (const c of courses) {
      if (c.skip) {
        rows.push({ c, skipped: c.skip });
        console.log(`${c.name}: skipped (${c.skip})`);
        continue;
      }
      const row = { c, plan: null, mode: "none", reports: [], reached: 0, old: null, error: null };
      try {
        if (c.setup) {
          const old = await runLuau(c.setup);
          pendingTeardown = c.teardown.replace("$OLD", String(old));
        }
        const base = { goal: c.goal, start: c.start, ...(c.course ? { course: c.course } : {}) };
        row.plan = await call("explore", { action: "route", ...base, ...(c.agent ? { agent: c.agent } : {}) }, 120_000);
        const plan = row.plan;
        let extra = null;
        // c.play: a course Edit mode can't judge (a door behind a prompt). A followed run is made whatever the
        // Edit plan said: it should reach the goal ("reachable", gated as a followed course) or not ("impossible")
        if (c.m2b && plan && !plan.error) row.mode = "m2b";
        else if (plan && (plan.reachable || (!plan.error && c.play === "reachable"))) row.mode = "follow";
        else if (plan && !plan.error && c.play === "impossible") row.mode = "try";
        else if (plan && !plan.error && tryAnyway(c)) {
          row.mode = "try";
          extra = { plan_agent: { ...(c.agent || {}), walk_speed: (plan.mover?.walk_speed ?? 16) * 1.25 } };
        }
        if (row.mode !== "none") {
          const m2b = c.m2b ? { ...(c.goals ? { goal: c.goals } : {}), ...(c.set_at ? { set_at: c.set_at } : {}), ...(c.respawn ? { respawn: c.respawn } : {}), ...(c.plan_agent ? { plan_agent: c.plan_agent } : {}) } : {};
          const one = { ...base, timeout: c.timeout || RUN_TIMEOUT_S, agent: c.agent || {}, ...(extra || {}), ...m2b };
          const runs = Array.from({ length: args.runs }, () => one);
          const res = await call("playtest", { action: "walk", goal: c.goals || c.goal, runs }, (args.runs * ((c.timeout || RUN_TIMEOUT_S) + 45) + 80) * 1000);
          if (res.error || !Array.isArray(res.runs)) row.error = res.error || "no runs in the answer";
          else {
            row.reports = res.runs;
            row.reached = res.runs.filter((r) => r && r.reached === true).length;
          }
        }
        if (args.old && !c.m2b && c.start_pos && c.goal_pos) {
          const old = await call("playtest", { action: "walk", engine: "npc", start: c.start_pos, goal: c.goal_pos, timeout: 30 }, 90_000);
          row.old = old.error ? `error: ${String(old.error).slice(0, 80)}` : old.reached === true;
        }
      } catch (err) {
        row.error = err && err.message ? err.message : String(err);
      } finally {
        if (pendingTeardown) {
          await runLuau(pendingTeardown);
          pendingTeardown = null;
        }
      }
      rows.push(row);
      const pct = row.plan?.hardest?.percent;
      console.log(`${c.name}: plan ${row.plan?.reachable ? "reachable" : "not reachable"}${pct !== undefined ? ` ${pct}%` : ""}; ${row.mode} ${row.mode === "none" ? "" : `${row.reached}/${args.runs}`}${row.old !== null ? `; old walk ${row.old}` : ""}${row.error ? `; ERROR ${row.error}` : ""}`);
    }

    const diff = await call("explore", { action: "diff", root: "Workspace", snapshot: "pf-walk-pre" });
    const left = diff.error ? null : diff.counts || { added: (diff.added || []).length, removed: (diff.removed || []).length };
    const leftoversOk = left !== null && left.added === 0 && left.removed === 0;

    // the gates
    const need = Math.ceil(args.runs * 0.8);
    const ran = rows.filter((x) => !x.skipped);
    const followed = ran.filter((x) => x.mode === "follow");
    const gated = followed.filter((x) => (x.plan?.hardest?.percent ?? 0) <= 90);
    const aFails = gated.filter((x) => x.error || x.reached < need).map((x) => `${x.c.name} ${x.reached}/${args.runs}`);
    const aRuns = gated.length * args.runs;
    const aReached = gated.reduce((n, x) => n + x.reached, 0);
    if (aRuns > 0 && aReached / aRuns < 0.95) aFails.push(`all gated runs ${aReached}/${aRuns}, under 95 %`);
    const tried = ran.filter((x) => x.mode === "try");
    const bFails = tried.filter((x) => x.error || x.reached > allowed(x.c)).map((x) => `${x.c.name} ${x.reached}/${args.runs}`);
    const variants = ran.filter((x) => isVariant(x.c));
    const cFails = variants
      .filter((x) => x.error || (x.mode === "follow" && (x.plan?.hardest?.percent ?? 0) <= 90 && x.reached < need) || (x.mode === "try" && x.reached > allowed(x.c)))
      .map((x) => `${x.c.name} ${x.reached}/${args.runs}`);
    const oldCleared = ran.filter((x) => x.old === true);
    const oldFalse = oldCleared.filter((x) => x.c.expect === "impossible");
    const oldFails = oldCleared.filter((x) => x.c.expect !== "impossible" && (x.mode !== "follow" || x.reached < need)).map((x) => `${x.c.name} ${x.mode} ${x.reached}/${args.runs}`);
    const cleared = ran.filter((x) => x.mode === "follow" && x.reached >= need);
    const m2bRows = ran.filter((x) => x.c.m2b);
    for (const x of m2bRows) x.misses = x.reports.map((r) => m2bMisses(r, x.c.m2b));
    const dFails = m2bRows
      .filter((x) => x.error || x.mode !== "m2b" || x.misses.filter((m) => m.length === 0).length < (x.c.m2b.reached ? need : args.runs))
      .map((x) => `${x.c.name} ${x.misses.filter((m) => m.length === 0).length}/${args.runs}${x.error ? ` error: ${x.error}` : ""}`);

    const lines = [];
    lines.push("# Studio bench: `playtest walk` (followed runs)", "");
    lines.push(`- Run ${new Date().toISOString()} at ${gitHead()}: this branch's server and its plugin as the dev copy RobloxMCP_PFDev (port ${args.port}), in the scratch place ${studio.label}. ${args.runs} runs a course, ${RUN_TIMEOUT_S} s each at most.`);
    lines.push(`- The place's numbers: ${built.numbers}.`);
    lines.push(`- Command: \`node server/bench/walk-bench.mjs --place ${args.place} --out ${args.out}${args.runs !== 5 ? ` --runs ${args.runs}` : ""}${args.only ? ` --only ${[...args.only].join(",")}` : ""}${args.old ? "" : " --no-old"}\`.`);
    lines.push("- follow: the plan is reachable and the character followed it. try: the plan was made at WalkSpeed x 1.25 so the character attempts a jump over the real limit. old walk: `engine: \"npc\"` (a PathfindingService NPC), once.", "");
    lines.push("| course | plan | hardest | mode | reached | old walk | first run that didn't reach |", "|---|---|---|---|---|---|---|");
    for (const x of rows) {
      if (x.skipped) {
        lines.push(`| ${x.c.name} | skipped: ${cell(x.skipped)} | - | - | - | - | - |`);
        continue;
      }
      const plan = x.plan || {};
      const hardest = plan.hardest ? `${plan.hardest.percent}% ${plan.hardest.band}` : "-";
      const miss = x.error ? `error: ${x.error}` : (x.reports.find((r) => !r || r.reached !== true) || {}).summary || "";
      const old = x.old === null ? "-" : x.old === true ? "reached" : x.old === false ? "no" : x.old;
      lines.push(`| ${x.c.name} | ${plan.error ? "error" : plan.reachable ? ((plan.off_course || []).length ? "off course" : "reachable") : "not reachable"} | ${hardest} | ${x.mode} | ${x.mode === "none" ? "-" : `${x.reached}/${args.runs}`} | ${cell(old)} | ${cell(miss)} |`);
    }
    lines.push("");
    const gate = (name, fails, what) => {
      const text = `gate ${name} ${fails.length ? `FAIL: ${fails.join("; ")}` : "pass"}`;
      lines.push(`- **${text}** (${what})`);
      console.log(text);
    };
    gate("A", aFails, `${gated.length} courses at or under 90 %: each at least ${need} of ${args.runs}; ${aReached} of ${aRuns} runs reached`);
    gate("B", bFails, `${tried.length} courses tried over the limit: at most 1 of ${args.runs} at 105 %, none at 110 %`);
    gate("C", cFails, `${variants.length} courses with other numbers agree with the plan`);
    gate("D", dFails, `${m2bRows.length} M2b courses: a goal to reach at least ${need} of ${args.runs} runs with every field, one not to reach all ${args.runs}`);
    const overNinety = followed.filter((x) => (x.plan?.hardest?.percent ?? 0) > 90);
    lines.push(`- Over 90 %, not gated: ${overNinety.map((x) => `${x.c.name} ${x.reached}/${args.runs}`).join(", ") || "none"}.`);
    const oldText = `old walk: ${oldCleared.length} cleared${oldFalse.length ? ` (${oldFalse.length} of them courses that can't be finished: ${oldFalse.map((x) => x.c.name).join(", ")})` : ""}, follower: ${cleared.length} cleared${oldFails.length ? `; FAIL: the old walk cleared and the follower didn't: ${oldFails.join("; ")}` : ""}`;
    lines.push(`- **${oldText}**`);
    console.log(oldText);
    const leftText = `leftovers ${leftoversOk ? "none" : JSON.stringify(left ?? diff.error)}`;
    lines.push(`- **${leftText}** (\`explore diff\` against the snapshot taken before the first run)`, "");
    console.log(leftText);
    lines.push("## Runs", "");
    for (const x of rows.filter((r) => !r.skipped && r.mode !== "none")) {
      lines.push(`- **${x.c.name}** (${x.mode}): ${x.reports.map((r) => (r && r.summary) || "no report").map((s) => `"${s}"`).join(" ") || x.error || "no runs"}`);
      // each run's jumps: take-off offset past the edge / speed / distance from the planned landing, and the frames it ran at
      const jumps = x.reports.map((r) => {
        const list = ((r && r.moves) || []).filter((m) => m.kind !== "walk").map((m) => `${m.result} ${m.takeoff ?? "-"}/${m.takeoff_speed ?? "-"}/${m.miss ?? "-"}`);
        const fr = r && r.frame_ms ? ` [${r.frame_ms.min}-${r.frame_ms.max} ms]` : "";
        return `${list.join(", ") || "no jumps"}${fr}`;
      });
      lines.push(`  - take-off offset / speed / miss: ${jumps.join(" | ")}`);
      if (x.misses) {
        lines.push(`  - m2b ${JSON.stringify(x.c.m2b)}: ${x.misses.map((m) => m.join(", ") || "ok").join(" | ")}`);
        lines.push(`  - run fields: ${x.reports.map((r) => JSON.stringify(r ? { deaths: r.deaths, replans: r.replans, learned: r.learned, retries: r.retries, time_s: r.time_s } : null)).join(" | ")}`);
      }
    }
    lines.push("");
    const outPath = resolve(repo, args.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, lines.join("\n"));
    console.log(`wrote ${outPath}`);
    exitCode = aFails.length + bFails.length + cFails.length + dFails.length + oldFails.length === 0 && leftoversOk ? 0 : 1;
  } catch (err) {
    console.error(`walk-bench: ${err && err.stack ? err.stack : err}`);
    if (bench.serverLog.text) console.error(`--- server stderr (tail) ---\n${bench.serverLog.text.slice(-4000)}`);
    if (pendingTeardown) {
      try {
        await runLuau(pendingTeardown);
      } catch (e) {
        console.error(`walk-bench: the teardown failed too; run it by hand: ${pendingTeardown} (${e.message})`);
      }
    }
  } finally {
    const removed = await bench.close();
    console.log(`server stopped; session file${removed.length === 1 ? "" : "s"} removed: ${removed.join(", ") || "none"}`);
  }
  process.exit(exitCode);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
