#!/usr/bin/env node
// Runs one probe pair on the scratch place PF-Bench, through this branch's server and its dev plugin
// (server/bench/install-dev-plugin.ps1), and prints what the client returned, one line per case.
//
//   node docs/superpowers/notes/pathfinding-probes/probe.mjs <name> '<ARGS as JSON>' [--port 8791]
//
// One `playtest run` of <name>-track.luau as `code` and <name>.luau as client_code, with the ARGS line of both
// replaced by ARGS (see <name>.luau). The client has 100 s and its report is cut at 2,000 characters.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "../../../../server/bench/bench-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const portAt = argv.indexOf("--port");
const port = portAt >= 0 ? Number(argv[portAt + 1]) : 8791;
const name = argv[0];
const spec = JSON.parse(argv.find((a) => a.trim().startsWith("{")) || "{}");
if (!name || !Array.isArray(spec.cases) || spec.cases.length === 0) throw new Error("usage: node probe.mjs <name> '{\"cases\":[{}]}'");

const lua = (v) => {
  if (Array.isArray(v)) return `{ ${v.map(lua).join(", ")} }`;
  if (v && typeof v === "object") return `{ ${Object.entries(v).map(([k, x]) => `${k} = ${lua(x)}`).join(", ")} }`;
  return typeof v === "string" ? JSON.stringify(v) : String(v);
};
const withArgs = (file) => {
  const text = readFileSync(join(here, file), "utf8");
  const line = /^local ARGS[^\n]*$/m;
  if (!line.test(text)) throw new Error(`${file}: no ARGS line`);
  return text.replace(line, () => `local ARGS: { [string]: any } = ${lua(spec)}`);
};

const bench = await connect({ port, env: { ROBLOX_MCP_BENCH: "1" }, name: `${name}-probe` });
let code = 0;
try {
  const studio = await bench.attach("PF-Bench");
  console.log(`attached to ${studio.label}`);
  const res = await bench.call(
    "playtest",
    { action: "run", code: withArgs(`${name}-track.luau`), client_code: withArgs(`${name}.luau`), timeout: 130, client_timeout_s: 100 },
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
    const { cases, ...head } = out;
    console.log(JSON.stringify(head));
    cases.forEach((list, i) => {
      console.log(`[${i + 1}] ${JSON.stringify(spec.cases[i])}`);
      for (const r of list) console.log("     " + JSON.stringify(r));
    });
  }
} catch (err) {
  console.log("ERR " + (err && err.message ? err.message : String(err)));
  code = 1;
} finally {
  await bench.close();
}
process.exit(code);
