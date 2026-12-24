#!/usr/bin/env node
// Runs the gap-jump probe (F17) on the scratch place PF-Bench, through this branch's server and its dev plugin
// (server/bench/install-dev-plugin.ps1), and prints one line per case.
//
//   node docs/superpowers/notes/pathfinding-probes/gapjump.mjs '<ARGS as JSON>' [--port 8791]
//
// One `playtest run` of gapjump-track.luau + gapjump.luau with ARGS (see gapjump.luau), e.g.
//   '{"cases":[{"T":0.3},{"T":0.3,"gap":10.2},{"walk":24,"T":1.2,"gap":15.8}],"tries":3}'
// A try takes about 2.6 s and the client has 100 s: keep cases x tries under about 36.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "../../../../server/bench/bench-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const portAt = argv.indexOf("--port");
const port = portAt >= 0 ? Number(argv[portAt + 1]) : 8791;
const spec = JSON.parse(argv.find((a) => a.trim().startsWith("{")) || "{}");
if (!Array.isArray(spec.cases) || spec.cases.length === 0) throw new Error("usage: node gapjump.mjs '{\"cases\":[{\"T\":0.3,\"gap\":10.2}]}'");

// a JSON value as a Luau literal
const lua = (v) => {
  if (Array.isArray(v)) return `{ ${v.map(lua).join(", ")} }`;
  if (v && typeof v === "object") return `{ ${Object.entries(v).map(([k, x]) => `${k} = ${lua(x)}`).join(", ")} }`;
  return typeof v === "string" ? JSON.stringify(v) : String(v);
};
const withArgs = (file, args) => {
  const text = readFileSync(join(here, file), "utf8");
  const line = /^local ARGS[^\n]*$/m;
  if (!line.test(text)) throw new Error(`${file}: no ARGS line`);
  return text.replace(line, () => `local ARGS: { [string]: any } = ${lua(args)}`);
};
const label = (c) =>
  `walk ${c.walk ?? 16} ${c.T === undefined ? "no jump" : `T ${c.T}`}${c.jumpHeight !== undefined ? ` jump height ${c.jumpHeight}` : ""}${c.pre !== undefined ? ` pre ${c.pre}` : ""}${c.gap !== undefined ? ` gap ${c.gap} ${c.th === 0 ? "solid" : `slab ${c.th ?? 1}`}` : ""}`;

const bench = await connect({ port, env: { ROBLOX_MCP_BENCH: "1" }, name: "gapjump-probe" });
let code = 0;
try {
  const studio = await bench.attach("PF-Bench");
  console.log(`attached to ${studio.label}`);
  const res = await bench.call(
    "playtest",
    { action: "run", code: withArgs("gapjump-track.luau", spec), client_code: withArgs("gapjump.luau", spec), timeout: 130, client_timeout_s: 100 },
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
    console.log("no report: " + JSON.stringify(res).slice(0, 1500));
    code = 1;
  } else {
    const { cases, ...head } = out;
    console.log(JSON.stringify(head));
    cases.forEach((r, i) => {
      const c = spec.cases[i];
      const [ok, n, offLo, offHi, vLo, rise, arrLo, arrHi, stand, airJumps, last] = r;
      const jump = c.T === undefined ? "" : `; jumped at ${offLo}..${offHi}, slowest ${vLo}, lowest rise ${rise}${airJumps ? `, ${airJumps} ${c.air ? "commanded when no longer standing" : "void (no longer standing)"}` : ""}`;
      const far = c.gap === undefined ? "" : `; ${ok}/${n} landed; feet ${arrLo}..${arrHi} against the far floor 1.5 before its face; ${last}`;
      console.log(`${label(c)}: stood to ${stand}${jump}${far}`);
    });
  }
} catch (err) {
  console.log("ERR " + (err && err.message ? err.message : String(err)));
  code = 1;
} finally {
  await bench.close();
}
process.exit(code);
