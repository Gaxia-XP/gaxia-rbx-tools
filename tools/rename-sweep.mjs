// Renames "roblox-mcp" / "Roblox MCP" / "RobloxMCP" to gaxia-rbx-tools (v8.0.0) in tracked text files.
// Run from the repo root: `node tools/rename-sweep.mjs [paths...]` (default: every tracked file).
// It skips the records that keep the old name on purpose; see
// docs/superpowers/specs/2026-12-08-gaxia-rbx-tools-rename-design.md ("Keep unchanged").
// Safe to re-run: a second pass changes nothing. Use it on branches that still use the old names.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const TEXT = /\.(md|mjs|js|json|lua|luau|py|ps1|yml|yaml|toml|txt|html|css|sh)$|(^|\/)\.gitignore$/;
const SKIP = [
  /^docs\/superpowers\//, // dated specs, plans and notes
  /^docs\/launch\//, // the v7.0.0 launch post
  /^docs\/BUGREPORT-/,
  /^skills\/roblox-dev\/LESSONS\.md$/, // dated lessons with [roblox-mcp] project tags
  /^tools\/rename-sweep\.mjs$/,
  /(^|\/)node_modules\//,
];

// Applied in order. Old-name strings that must survive are swapped for placeholders first.
const KEEP = [
  /(?<!Gaxia-XP\/)Roblox-MCP(?=[\\/"'])/g, // %LOCALAPPDATA%\Roblox-MCP data dir (token, refs board, luau-lsp cache)
  /RobloxMCPPanel/g, // internal panel frame name
  /Roblox-MCP 7\.13 plugin/g, // dated test note
  /^.*rename-sweep: keep\b(?!-).*$/gm, // a line that names the old files on purpose (cleanup of old installs)
  /"roblox-mcp": "gaxia-rbx-tools"/g, // marketplace.json renames map
];
const RULES = [
  [/Gaxia-XP\/Roblox-MCP/g, "Gaxia-XP/gaxia-rbx-tools"],
  [/blender-roblox-mcp-server/g, "gaxia-rbx-tools-blender-server"],
  [/roblox-mcp-design\/7/g, "gaxia-rbx-tools-design/8"],
  [/roblox-mcp/g, "gaxia-rbx-tools"],
  [/Roblox MCP/g, "Gaxia RBX Tools"],
  [/RobloxMCP_PT_panel|ROBLOXMCP_PT_panel/g, "GAXIARBX_PT_panel"],
  [/RobloxMCP/g, "GaxiaRbxTools"],
];

/**
 * Spans left alone: README.th.md's version entries (first "### v" heading to the next "## " heading) are records,
 * and any text between "rename-sweep: keep-start" and "rename-sweep: keep-end" (the migration notes).
 */
function protectedRanges(path, text) {
  const ranges = [];
  if (path === "README.th.md") {
    const start = text.search(/^### v/m);
    const rest = start < 0 ? -1 : text.slice(start).search(/^## /m);
    if (start >= 0) ranges.push([start, rest < 0 ? text.length : start + rest]);
  }
  for (const m of text.matchAll(/rename-sweep: keep-start[\s\S]*?rename-sweep: keep-end/g)) ranges.push([m.index, m.index + m[0].length]);
  // Merge overlaps (a marked span inside README.th.md's version entries), or text would be emitted twice.
  const merged = [];
  for (const r of ranges.sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

function sweep(text, path) {
  const ranges = protectedRanges(path, text);
  const parts = [];
  let at = 0;
  for (const [a, b] of ranges) {
    parts.push([text.slice(at, a), true], [text.slice(a, b), false]);
    at = b;
  }
  parts.push([text.slice(at), true]);
  return parts
    .map(([chunk, change]) => {
      if (!change) return chunk;
      const held = [];
      for (const re of KEEP) chunk = chunk.replace(re, (m) => `\u0000${held.push(m) - 1}\u0000`);
      for (const [re, to] of RULES) chunk = chunk.replace(re, to);
      return chunk.replace(/\u0000(\d+)\u0000/g, (_, i) => held[Number(i)]);
    })
    .join("");
}

const args = process.argv.slice(2);
const files = (args.length ? args : execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n"))
  .map((f) => f.trim().replace(/\\/g, "/"))
  .filter((f) => f && TEXT.test(f) && !SKIP.some((re) => re.test(f)));

let changed = 0;
for (const f of files) {
  const before = readFileSync(f, "utf8");
  const after = sweep(before, f);
  if (after !== before) {
    writeFileSync(f, after);
    changed++;
    console.log(`renamed in ${f}`);
  }
}
console.log(`${changed} file(s) changed`);
