#!/usr/bin/env node
// Runs the ledge probe (F15) on the scratch place PF-Bench, through this branch's server and its dev plugin
// (server/bench/install-dev-plugin.ps1), and prints one line per case.
//
//   node docs/superpowers/notes/pathfinding-probes/ledge.mjs '<ARGS as JSON>' [--follow] [--port 8791]
//
// Without --follow: one `playtest run` of ledge-track.luau + ledge.luau with ARGS (see ledge.luau), e.g.
//   '{"cases":[{"gap":1,"th":1,"h":10},{"gap":1,"th":0,"h":9,"under":true}],"tries":2}'
// With --follow: the real follower on the same ledges. The ledges are built in Edit under Workspace.PF_Ledge
// (each case a folder with a Start and a Goal pad), `playtest walk` runs every case `runs` times (default 3)
// with the plan made at JumpPower `plan_power` (default 65: the planner then allows ledges to 14 studs; 0: the
// planner's own numbers) while the character keeps its own numbers, and the folder is removed again.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "../../../../server/bench/bench-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const follow = argv.includes("--follow");
const portAt = argv.indexOf("--port");
const port = portAt >= 0 ? Number(argv[portAt + 1]) : 8791;
const spec = JSON.parse(argv.find((a) => a.trim().startsWith("{")) || "{}");
if (!Array.isArray(spec.cases) || spec.cases.length === 0) throw new Error("usage: node ledge.mjs '{\"cases\":[{\"gap\":1,\"th\":1,\"h\":10}]}' [--follow]");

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
const label = (c) => `gap ${c.gap} ${c.th > 0 ? `slab ${c.th}` : "solid"}${c.air !== undefined ? ` air ${c.air}` : ""}${c.under ? " over the floor" : ""} h ${c.h}`;

const FOLLOW_BUILD = `
local ARGS = __ARGS__
local TOP = 600
local old = workspace:FindFirstChild("PF_Ledge")
if old then old:Destroy() end
local root = Instance.new("Folder")
root.Name = "PF_Ledge"
local function part(parent, name, center, size, pad)
	local p = Instance.new("Part")
	p.Name = name
	p.Anchored = true
	p.Size = size
	p.Position = center
	p.Material = Enum.Material.SmoothPlastic
	if pad then
		p.CanCollide, p.CanQuery, p.CanTouch, p.Transparency = false, false, false, 0.3
	end
	p.Parent = parent
	return p
end
for i, c in ARGS.cases do
	local z = (i - 1) * 14
	local f = Instance.new("Folder")
	f.Name = "L" .. i
	f.Parent = root
	if c.under then
		part(f, "A", Vector3.new(3, TOP - 0.5, z), Vector3.new(30, 1, 8))
	else
		part(f, "A", Vector3.new(-6, TOP - 0.5, z), Vector3.new(12, 1, 8))
	end
	local thick = if c.th > 0 then c.th else c.h + 4
	part(f, "B", Vector3.new(c.gap + 5, TOP + c.h - thick / 2, z), Vector3.new(10, thick, 8))
	if c.air then
		local tall = c.h - thick - c.air + 4
		part(f, "U", Vector3.new(c.gap + 5, TOP - 4 + tall / 2, z), Vector3.new(10, tall, 8))
	end
	part(f, "Start", Vector3.new(-4, TOP + 0.1, z), Vector3.new(4, 0.2, 4), true)
	part(f, "Goal", Vector3.new(c.gap + 5, TOP + c.h + 0.1, z), Vector3.new(4, 0.2, 4), true)
end
root.Parent = workspace
return "built " .. #ARGS.cases
`;

const bench = await connect({ port, env: { ROBLOX_MCP_BENCH: "1" }, name: "ledge-probe" });
let code = 0;
try {
  const studio = await bench.attach("PF-Bench");
  console.log(`attached to ${studio.label}`);
  if (!follow) {
    const res = await bench.call(
      "playtest",
      { action: "run", code: withArgs("ledge-track.luau", spec), client_code: withArgs("ledge.luau", spec), timeout: 130, client_timeout_s: 100 },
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
        const [h, ok, n, lo, hi, d, top, last] = r;
        const climb = lo < 0 ? "no climb" : `climb from ${lo}${hi !== lo ? ".." + hi : ""} (top ${(h - hi).toFixed(2)}..${(h - lo).toFixed(2)} over the feet), ${d} before the face`;
        console.log(`${label(spec.cases[i])}: ${ok}/${n}; ${climb}; highest ${top}; ended ${last}`);
      });
    }
  } else {
    const runs = spec.runs ?? 3;
    const power = spec.plan_power ?? 65;
    console.log(await bench.runLuau(FOLLOW_BUILD.replace("__ARGS__", () => lua({ cases: spec.cases }))));
    try {
      const list = [];
      spec.cases.forEach((c, i) => {
        const base = `Workspace.PF_Ledge.L${i + 1}`;
        for (let k = 0; k < runs; k++) list.push({ goal: `${base}.Goal`, start: `${base}.Start`, course: base, timeout: 12, agent: {}, ...(power > 0 ? { plan_agent: { jump_power: power } } : {}) });
      });
      const res = await bench.call("playtest", { action: "walk", goal: list[0].goal, runs: list }, (list.length * 60 + 80) * 1000);
      if (res.error || !Array.isArray(res.runs)) {
        console.log("walk failed: " + JSON.stringify(res).slice(0, 1500));
        code = 1;
      } else {
        spec.cases.forEach((c, i) => {
          const mine = res.runs.slice(i * runs, (i + 1) * runs);
          const reached = mine.filter((r) => r && r.reached === true).length;
          const miss = mine.find((r) => !r || r.reached !== true);
          console.log(`${label(c)}: follower ${reached}/${runs}${miss ? "; " + String(miss.summary).slice(0, 170) + (miss.failed?.detail ? " [" + miss.failed.detail + "]" : "") : ""}`);
        });
      }
    } finally {
      console.log(await bench.runLuau('local f = workspace:FindFirstChild("PF_Ledge") if f then f:Destroy() end return "removed"'));
    }
  }
} catch (err) {
  console.log("ERR " + (err && err.message ? err.message : String(err)));
  code = 1;
} finally {
  await bench.close();
}
process.exit(code);
