// The library rule is told in one place (skills/gaxia-packages/SKILL.md, "The two
// rules"); every other skill and agent that plans or writes a game's code points
// there and says nothing against it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const HOME = "skills/gaxia-packages/SKILL.md";
const HOW = "skills/gaxia-packages/references/add-to-gaxia.md";

// What a session may load on its way to a game's first script: planning, routing, building.
const ON_THE_WAY = [
  "skills/orchestrator/SKILL.md", "skills/scripting/SKILL.md", "skills/roblox-dev/SKILL.md",
  "skills/roblox-dev/references/production-flow.md", "skills/roblox-dev/references/routes/systems.md",
  "skills/roblox-dev/references/routes/game-design.md", "skills/roblox-dev/references/working-rules.md",
  "skills/roblox-game-builder/SKILL.md", "skills/roblox-game-builder/templates/GDD.md",
  "skills/studio-tools/SKILL.md", "agents/roblox-designer.md", "agents/roblox-scripter.md",
];

test("the full text says both rules, that a plan is no exception, and what the tools do", () => {
  const text = read(HOME);
  const rules = text.slice(text.indexOf("## The two rules"), text.indexOf("## 1."));
  assert.match(rules, /Rule 1\. Gaxia Packages is the main library of every game/);
  assert.match(rules, /Rule 2\. What Gaxia lacks is added to Gaxia/);
  assert.match(rules, /A plan is not an exception/);
  assert.match(rules, /Only the user's own words turn it off/);
  assert.match(rules, /GAXIA_MISSING/);
  assert.match(rules, /references\/add-to-gaxia\.md/);
  assert.ok(existsSync(join(ROOT, HOW)));
});

test("every place a game's plan or code passes points to the rules", () => {
  for (const path of ON_THE_WAY) assert.match(read(path), /gaxia-packages/, path);
  for (const path of ["skills/orchestrator/SKILL.md", "skills/scripting/SKILL.md", "skills/roblox-dev/SKILL.md", "skills/studio-tools/SKILL.md", "agents/roblox-scripter.md", "skills/roblox-dev/references/routes/game-design.md"]) {
    assert.match(read(path), /The two rules/, path);
  }
  assert.match(read("agents/roblox-designer.md"), /## Libraries \(Gaxia Packages: mandatory/, "the plan's format has a line for it");
});

test("agents that write scripts preload the rules", () => {
  for (const file of readdirSync(join(ROOT, "agents"))) {
    const text = read(`agents/${file}`);
    const head = text.slice(0, text.indexOf("\n---", 4));
    if (/__script\b/.test(head) && !/roblox-builder|roblox-visual-reviewer/.test(file)) assert.match(head, /- gaxia-packages/, file);
  }
});

test("nothing tells an agent to skip Gaxia for a job it covers, or calls rule 2 optional", () => {
  const against = [
    /open-source libraries rather than hand-rolled/i,
    /or the project's own framework replaces it/i,
    /It is a wish list/i,
    /separate task in `gaxia-packages`, with the owner's OK/i,
    /data schema: ProfileStore/i,
  ];
  const files = readdirSync(join(ROOT, "skills"), { recursive: true }).map((f) => join("skills", String(f)))
    .concat(readdirSync(join(ROOT, "agents")).map((f) => join("agents", f)))
    .filter((f) => f.endsWith(".md") && !f.endsWith("LESSONS.md"));
  for (const f of files) {
    const text = read(f);
    for (const re of against) assert.doesNotMatch(text, re, relative(ROOT, join(ROOT, f)));
  }
});

test("the links to the rules lead somewhere", () => {
  for (const [from, to] of [["agents", "../skills/gaxia-packages/SKILL.md"], ["agents", "../skills/gaxia-packages/playbooks/api/INDEX.md"], ["skills/gaxia-packages", "references/add-to-gaxia.md"]]) {
    assert.ok(existsSync(join(ROOT, from, to)), `${from} → ${to}`);
  }
});
