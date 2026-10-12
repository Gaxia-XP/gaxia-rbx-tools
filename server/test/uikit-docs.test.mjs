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
import { COMPONENTS, describeCatalog } from "../lib/uikit/catalog.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { compilePanel } from "../lib/uikit/components/panel.mjs";
import { checkScreenRoot } from "../lib/uikit/verify.mjs";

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

test("the ui-kit skill asks for one ItemGrid per shop, one primary Button and display text for big titles", () => {
  const skill = read("skills/ui-kit/SKILL.md");
  assert.match(skill, /one ItemGrid/);
  assert.match(skill, /`primary` Button/);
  assert.match(skill, /role `display`/);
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

// P1b (A1): the prompt side keeps up with the catalog and the themes.
test("the uikit tool names every component and every theme", () => {
  const uikit = TOOLS.find((t) => t.name === "uikit");
  for (const use of Object.keys(COMPONENTS)) assert.match(uikit.description, new RegExp(`\\b${use}\\b`), use);
  for (const name of listThemes()) {
    assert.ok(uikit.description.includes(name), `description: ${name}`);
    assert.ok(uikit.inputSchema.properties.theme.description.includes(name), `theme slot: ${name}`);
  }
});

test("the ui-kit skill names every theme, full pages and dialogs", () => {
  const skill = read("skills/ui-kit/SKILL.md");
  for (const name of listThemes()) assert.ok(skill.includes(`\`${name}\``), name);
  assert.match(skill, /"size": "full"/);
  assert.match(skill, /dialog/i);
});

test("the roblox-ui agent's kit-first list names list rows, tabs and dialogs", () => {
  const line = read("agents/roblox-ui.md").split("\n").find((l) => l.startsWith("0. **Kit first.**"));
  assert.match(line, /list rows, tabs, dialogs/);
});

test("the catalog shows an item's rarity and state", () => {
  const grid = describeCatalog(loadTheme("after-hours")).components.find((c) => c.use === "ItemGrid");
  assert.equal(grid.slots.items, "list of {name, price, currency, icon, badge, rarity: common | uncommon | rare | epic | legendary | mythic, state: owned | equipped | locked}; past 48 are left out, required");
  assert.match(grid.about, /rarity/);
  assert.match(grid.about, /owned, equipped or locked/);
});

test("every catalog example that makes a Panel compiles clean in every theme", () => {
  for (const name of listThemes()) {
    const theme = loadTheme(name);
    for (const [use, def] of Object.entries(COMPONENTS)) {
      if (def.example.use !== "Panel") continue;
      const v = validate(def.example, theme);
      assert.deepEqual(v.errors, [], `${name} ${use}`);
      const kit = makeKit(theme);
      const out = compilePanel(v.nodes[0], kit);
      assert.deepEqual(kit.errors, [], `${name} ${use}`);
      assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id}`), [], `${name} ${use}`);
    }
  }
});

// Tuning (P2 round 0): letter tiles read as placeholders, so the skill asks for an emoji icon per item.
test("the ui-kit skill asks for an emoji icon on each item, and its example item has one", () => {
  const skill = read("skills/ui-kit/SKILL.md");
  assert.match(skill, /`icon`[^\n]*emoji/);
  const example = JSON.parse(skill.match(/```json\n([\s\S]*?)```/)[1]);
  const items = example[0].content[0].items;
  assert.ok(items.every((it) => /\p{Extended_Pictographic}/u.test(it.icon ?? "")), JSON.stringify(items));
});

// Round 2, step 1: a display role for big text; Panel titles use it.
test("the catalog offers role display for Text and gives Panel titles the display role", () => {
  assert.ok(COMPONENTS.Text.slots.role.values.includes("display"));
  assert.equal(COMPONENTS.Panel.slots.title.role, "display");
  const text = describeCatalog(loadTheme("after-hours")).components.find((c) => c.use === "Text");
  assert.match(text.slots.role, /\bdisplay\b/);
  assert.match(text.about, /display/);
});

// Fix round 3, step 15 (H10, H02 target-1, H09 target-1, held-out): "FREE" and "?" came as navy Nameplate plates, the "!"
// over a quest giver as a second Nameplate, and a Panel's last Buttons as loose Buttons the body scrolled away.
test("the Marker's about names a symbol or word floating over an object (!, ?, FREE, EXIT); the Nameplate's says it is a character's name tag", () => {
  assert.match(COMPONENTS.Marker.about, /symbol or short word floating over an object/);
  for (const w of ["!", "?", "FREE", "EXIT"]) assert.ok(COMPONENTS.Marker.about.includes(w), w);
  assert.match(COMPONENTS.Nameplate.about, /^A character's name tag/);
});

test("the Group's about says the Buttons that end a window go in one row Group, last", () => {
  assert.match(COMPONENTS.Group.about, /The Buttons that end a window go in one row Group, last\./);
});

test("the ItemGrid's about names `each` for inventories, and the Button's about names `color` only when the user names it", () => {
  assert.match(COMPONENTS.ItemGrid.about, /each: true .*inventory/);
  assert.match(COMPONENTS.Button.about, /Set color only when the user names/);
});
