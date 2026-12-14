// Copies the luau-code-search and roblox-project-setup skills from Gaxia-XP/luau-code-search
// (their source, also used by other agents) into skills/, and fits them to this plugin.
//   node tools/update-luau-code-search.mjs            the latest commit on main
//   node tools/update-luau-code-search.mjs <commit>   that commit
// Edit the skills in their own repo, then run this. It stops when a text it has to
// change is no longer there: update EDITS below to match.
import { mkdirSync, writeFileSync } from "node:fs";

const REPO = "Gaxia-XP/luau-code-search";
const SKILLS = new URL("../skills/", import.meta.url);

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

// [from, to, how many times it must occur]. A string replaces every occurrence, a RegExp the first.
const EDITS = {
  "SKILL.md": ["luau-code-search/SKILL.md", [
    ["use the **roblox-project-setup** skill (`~/.agents/skills/luau-code-search/roblox-project-setup/SKILL.md`)", "use the **roblox-project-setup** skill", 1],
    [/\| `update available: .*\n/, "", 1],
    [/(\| `\.\.\. too old for the server` \| ).*\n/, "$1Searching won't work until the gaxia-rbx-tools plugin is updated. Tell the user. |\n", 1],
  ]],
  "scripts/code-search.mjs": ["luau-code-search/scripts/code-search.mjs", [
    [/\/\/ {3}node code-search\.mjs update .*\n/, "", 1],
    [/\/\/ Updates: [\s\S]*?(?=import )/, "// Updates: this copy comes with the gaxia-rbx-tools plugin and updates with it.\n", 1],
    [/\/\/ Started before the real work[\s\S]*?(?=const run = )/, "", 1],
    [/const UPDATE_STATE = .*\nconst DAY_MS = .*\n/, "", 1],
    ["path.join(SKILL_DIR, 'roblox-project-setup', 'SKILL.md')", "path.resolve(SKILL_DIR, '..', 'roblox-project-setup', 'SKILL.md')", 2],
    [/Ask the user, then run: ` \+\n *`node \$\{path\.join\(SKILL_DIR, 'scripts', 'code-search\.mjs'\)\} update`/, "Update the gaxia-rbx-tools plugin.`", 1],
    [" | version | update'", " | version'", 1],
    [/const notice = .*\n/, "", 1],
    ["is available, run: update`", "is available; it comes with a gaxia-rbx-tools update`", 1],
    [/ {2}\} else if \(cmd === 'update'\) \{\n {4}update\(\)\n/, "", 1],
    [/const line = await notice\nif \(line\) console\.error\(line\)\n/, "", 1],
  ]],
  "templates/existing-place.project.json": ["luau-code-search/templates/existing-place.project.json", []],
  "roblox-project-setup/SKILL.md": ["roblox-project-setup/SKILL.md", [
    [/`<lcs>` below is .*\n/, "`<lcs>` below is the `luau-code-search` folder next to this skill's folder. Use its full path.\n", 1],
    ["see `<lcs>/INSTALL.md`; it needs a `gx-` key from the user", "comes with this plugin; it needs a `gx-` key from the user: `node <lcs>/scripts/code-search.mjs config <key>`", 1],
    ["Gaxia roblox-mcp (syncs", "gaxia-rbx-tools (syncs", 1],
    ["Gaxia roblox-mcp `script`", "gaxia-rbx-tools `script`", 1],
    ["with roblox-mcp script sync", "with gaxia-rbx-tools script sync", 1],
    ["the roblox-mcp plugin", "the gaxia-rbx-tools plugin", 1],
    ["`roblox-mcp:", "`gaxia-rbx-tools:", 2],
  ]],
};

const commit = process.argv[2] ?? JSON.parse(await get(`https://api.github.com/repos/${REPO}/commits/main`)).sha;
const out = [];
for (const [from, [to, edits]] of Object.entries(EDITS)) {
  let text = (await get(`https://raw.githubusercontent.com/${REPO}/${commit}/${from}`)).replaceAll("\r\n", "\n");
  for (const [find, put, count] of edits) {
    const found = typeof find === "string" ? text.split(find).length - 1 : (text.match(new RegExp(find, "g")) ?? []).length;
    if (found !== count) throw new Error(`${from}: found ${found} of ${find}, not ${count}`);
    text = typeof find === "string" ? text.replaceAll(find, () => put) : text.replace(find, put);
  }
  if (to.endsWith("SKILL.md")) text = text.replace(/^(---\n[\s\S]*?\n---\n)/, `$1\n<!-- Copied from github.com/${REPO} at ${commit.slice(0, 7)} by tools/update-luau-code-search.mjs. Edit it there. -->\n`);
  out.push([to, text]);
}
for (const [to, text] of out) {
  const file = new URL(to, SKILLS);
  mkdirSync(new URL("./", file), { recursive: true });
  writeFileSync(file, text);
}
console.log(`luau-code-search at ${commit.slice(0, 7)}`);
