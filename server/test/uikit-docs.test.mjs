// The prompt side of the UI kit: the ui-kit skill is what a weak model reads, so its
// examples must be specs the kit accepts, and every doc that lists the tools must list uikit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { TOOLS } from "../tools.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { loadTheme, listThemes } from "../lib/uikit/theme.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");

test("the ui-kit skill fits 2,500 bytes, has numbered gates, and its examples are valid specs in every theme", () => {
  const skill = read("skills/ui-kit/SKILL.md");
  assert.ok(Buffer.byteLength(skill) <= 2500, `${Buffer.byteLength(skill)} bytes`);
  assert.match(skill, /^---\nname: ui-kit\ndescription: .+\n/);
  assert.ok((skill.match(/^\d+\. \*\*/gm) ?? []).length >= 5, "at least five numbered gates");
  const examples = [...skill.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));
  assert.ok(examples.length >= 1, "at least one example spec");
  for (const name of listThemes()) {
    for (const spec of examples) assert.deepEqual(validate(spec, loadTheme(name)).errors, [], name);
  }
});

test("the roblox-ui agent can call uikit and preloads the ui-kit skill", () => {
  const agent = read("agents/roblox-ui.md");
  const front = agent.slice(0, agent.indexOf("\n---", 4));
  assert.match(front, /mcp__plugin_roblox-mcp_roblox__uikit\b/);
  assert.match(front, /\n {2}- ui-kit(\n|$)/);
});

test("every tool table lists every roblox tool, and the manifests count them", () => {
  for (const p of ["README.md", "README.th.md", "skills/orchestrator/references/tools.md", "skills/studio-tools/SKILL.md"]) {
    const doc = read(p);
    const missing = TOOLS.map((t) => t.name).filter((n) => !new RegExp(`^\\| \`${n}\`[ |(]`, "m").test(doc));
    assert.deepEqual(missing, [], p);
  }
  const count = new RegExp(`^${TOOLS.length} action-based Roblox Studio tools`);
  assert.match(JSON.parse(read(".claude-plugin/plugin.json")).description, count);
  assert.match(JSON.parse(read(".claude-plugin/marketplace.json")).plugins.find((p) => p.name === "roblox-mcp").description, count);
});
