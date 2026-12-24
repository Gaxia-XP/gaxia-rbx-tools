#!/usr/bin/env node
// Runs the standing probe (F18: does a long frame drop a body that runs off an edge?) on the scratch place
// PF-Bench, through this branch's server and its dev plugin (server/bench/install-dev-plugin.ps1), and prints
// one line per try: three steps in a row with the frame before each.
//
//   node docs/superpowers/notes/pathfinding-probes/standprobe.mjs '<ARGS as JSON>' [--port 8791]
//
// One `playtest run` of gapjump-track.luau + standprobe.luau with ARGS (see standprobe.luau), e.g.
// '{"cases":[{},{"hitchAt":-0.3,"hitch":60},{"hitchAt":-0.3,"hitch":60,"T":0,"how":"prop"}],"tries":3}'
// A try takes about 2 s and the client has 100 s; the report is cut at 2,000 characters: keep cases x tries
// under about 18.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "../../../../server/bench/bench-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const portAt = argv.indexOf("--port");
const port = portAt >= 0 ? Number(argv[portAt + 1]) : 8791;
const spec = JSON.parse(argv.find((a) => a.trim().startsWith("{")) || "{}");
if (!Array.isArray(spec.cases) || spec.cases.length === 0) throw new Error("usage: node standprobe.mjs '{\"cases\":[{}]}'");

const lua = (v) => {
  if (Array.isArray(v)) return `{ ${v.map(lua).join(", ")} }`;
  if (v && typeof v === "object") return `{ ${Object.entries(v).map(([k, x]) => `${k} = ${lua(x)}`).join(", ")} }`;
  return typeof v === "string" ? JSON.stringify(v) : String(v);
};
const withArgs = (path, args) => {
  const text = readFileSync(path, "utf8");
  const line = /^local ARGS[^\n]*$/m;
  if (!line.test(text)) throw new Error(`${path}: no ARGS line`);
  return text.replace(line, () => `local ARGS: { [string]: any } = ${lua(args)}`);
};
const label = (c) =>
  `walk ${c.walk ?? 16}${c.hitchAt === undefined ? ", no long frame" : `, ${c.hitch ?? 60} ms burnt at ${c.hitchAt}`}${c.T === undefined ? ", no jump" : `, jump (${c.how === "prop" ? "Jump = true" : "ChangeState"}) standing at ${c.T} or more`}`;
const step = (r, at) => {
  const [ms, off, stand, state, feet, vy] = r.slice(at, at + 6);
  return ms === -99 && off === -99 ? "(none)" : `${String(ms).padStart(3)} ms -> ${off} ${stand ? "STANDS" : "air   "} ${state} feet ${feet} vy ${vy}`;
};

const bench = await connect({ port, env: { ROBLOX_MCP_BENCH: "1" }, name: "stand-probe" });
let code = 0;
try {
  const studio = await bench.attach("PF-Bench");
  console.log(`attached to ${studio.label}`);
  // the track has no far floor: every case is a take-off floor only
  const track = { cases: spec.cases.map((c) => ({ run: c.run ?? 8 })) };
  const res = await bench.call(
    "playtest",
    {
      action: "run",
      code: withArgs(join(here, "gapjump-track.luau"), track),
      client_code: withArgs(join(here, "standprobe.luau"), spec),
      timeout: 130,
      client_timeout_s: 100,
    },
    260_000,
  );
  const raw = res?.client?.value ?? res?.client?.result ?? res?.client;
  let out = null;
  try {
    out = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    out = null;
  }
  if (!out || !Array.isArray(out.cases)) {
    console.log("no report: " + JSON.stringify(res).slice(0, 1800));
    code = 1;
  } else {
    console.log(`lift ${out.lift}`);
    out.cases.forEach((list, i) => {
      console.log(`[${i + 1}] ${label(spec.cases[i])}`);
      for (const r of list) {
        const n = r.length;
        console.log(`     before: ${step(r, 1)} | THE STEP: ${step(r, 7)} | after: ${step(r, 13)} | stood to ${r[n - 2]}${r[n - 1] === -9 ? "" : `, rose ${r[n - 1]}`}`);
      }
    });
  }
} catch (err) {
  console.log("ERR " + (err && err.message ? err.message : String(err)));
  code = 1;
} finally {
  await bench.close();
}
process.exit(code);
