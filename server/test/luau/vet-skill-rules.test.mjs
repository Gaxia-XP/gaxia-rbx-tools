// The asset-vetting skill cites the judge's rule ids (security-01): every id it
// cites must exist in lib/luau/vet.mjs, so a renamed or dropped rule can't leave the
// skill pointing at nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { RULE_IDS } from "../../lib/luau/vet.mjs";
import { SECTIONS } from "../../lib/assets/kit-audit.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const skill = readFileSync(join(root, "skills/asset-vetting/SKILL.md"), "utf8").replace(/\r\n/g, "\n");
const ids = new Set(RULE_IDS);
const ticked = (text) => [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
const sectionAfter = (start, end) => {
  const i = skill.indexOf(start);
  assert.ok(i >= 0, `"${start}" not found in the skill`);
  const j = skill.indexOf(end, i + start.length);
  return skill.slice(i, j < 0 ? undefined : j);
};

test("every rule id in the skill's red flags exists", () => {
  const flags = sectionAfter("Red flags, by the rule ids", "\n## ");
  const cited = ticked(flags.slice(flags.indexOf("\n"))); // the list under the heading line
  assert.ok(cited.length >= 30, `only ${cited.length} ids in the red flags`);
  assert.deepEqual(cited.filter((t) => !ids.has(t)), []);
});

test("every rule Gate E acts on exists", () => {
  const gate = sectionAfter("Act on each finding that is left, by its `rule`", "\n2. ");
  const bullets = [...gate.matchAll(/^ {3}- (.*)$/gm)].map((m) => m[1]);
  assert.ok(bullets.length >= 8);
  // the ids each bullet starts with, up to its first ":"
  const cited = bullets.flatMap((b) => ticked(b.split(": ")[0]).filter((t) => !/^[A-Z]/.test(t)));
  assert.ok(cited.length >= 15, `only ${cited.length} ids in Gate E`);
  assert.deepEqual(cited.filter((t) => !ids.has(t)), []);
});

test("no snake_case name in the skill is a mistyped rule id", () => {
  // Fields and params the skill names that are not rules, and asset kit_audit's sections.
  const fields = new Set(["next_page", "script_id", "allow_live", "asset_id", "page_verdict", "kit_audit", ...SECTIONS]);
  const unknown = ticked(skill).filter((t) => /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(t) && !ids.has(t) && !fields.has(t));
  assert.deepEqual(unknown, []);
});
