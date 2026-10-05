import { test } from "node:test";
import assert from "node:assert/strict";
import { listThemes, loadTheme, checkTheme, REQUIRED_ROLES, PAIRS, TEXT_ROLES, CORNER_PARTS } from "../lib/uikit/theme.mjs";
import { contrast } from "../lib/uikit/geometry.mjs";
import { FONTS } from "../lib/uikit/metrics.mjs";

test("M1 ships two themes", () => {
  assert.deepEqual(listThemes(), ["after-hours", "candy-night"]);
});

test("both themes load clean: every role, font, text role and contrast pair holds", () => {
  for (const name of listThemes()) {
    const t = loadTheme(name);
    assert.equal(t.name, name);
    for (const role of REQUIRED_ROLES) assert.match(t.color[role], /^#[0-9A-F]{6}$/, `${name} ${role}`);
    for (const role of TEXT_ROLES) {
      assert.ok(FONTS.includes(t.font[role]), `${name} font ${role}`);
      const r = t.text[role];
      assert.ok(r.min >= 11 && r.max > r.min && r.limit > 0, `${name} text ${role}`);
    }
    for (const [fg, bg, need] of PAIRS) assert.ok(contrast(t.color[fg], t.color[bg]) >= need, `${name} ${fg} on ${bg}`);
  }
});

test("a theme names its DESIGN.md source, its licence, and every deviation", () => {
  for (const name of listThemes()) {
    const t = loadTheme(name);
    assert.match(t.source.design, /^gaxia-ui\/design\/presets\/[a-z-]+\/DESIGN\.md$/);
    assert.ok(t.source.license.length > 10);
    assert.ok(Array.isArray(t.deviations) && t.deviations.length > 0);
  }
});

test("After Hours keeps its card's seven colours and three fonts", () => {
  const t = loadTheme("after-hours");
  assert.deepEqual(Object.values(t.colors).sort(), ["#050C0A", "#0C1412", "#6D7774", "#939C9A", "#BAC4C1", "#E2EDEA", "#FF2A2A"].sort());
  assert.deepEqual([...new Set(Object.values(t.font))].sort(), ["RobotoMono", "SourceSans", "SourceSansBold"]);
  assert.equal(t.button.brackets, true);
  assert.equal(t.text.button.upper, true);
  assert.equal(t.primaryPerScreen, 1);
});

test("Candy Night uses FredokaOne and BuilderSansBold, corners, a panel rim and outlined titles", () => {
  const t = loadTheme("candy-night");
  assert.deepEqual([...new Set(Object.values(t.font))].sort(), ["BuilderSansBold", "FredokaOne"]);
  assert.equal(t.corner.chip, "pill");
  assert.ok(t.stroke.panel.px > 0);
  assert.deepEqual(t.textStroke.roles, ["title"]);
});

test("checkTheme lists every problem: a missing role, an unknown font, a failing pair, a bad corner, no deviations", () => {
  const raw = structuredClone(loadTheme("after-hours").raw);
  delete raw.roles.track;
  raw.fonts.body = "Comic";
  raw.roles.textDim = "rule"; // rule on panel is 4.04 < 4.5
  raw.corner.card = "round";
  raw.deviations = [];
  const problems = checkTheme(raw);
  assert.ok(problems.includes("role track is missing"), problems.join("\n"));
  assert.ok(problems.some((p) => /font body: Comic/.test(p)));
  assert.ok(problems.some((p) => /textDim on surface: 4\.0\d < 4\.5/.test(p)));
  assert.ok(problems.some((p) => /corner card: round/.test(p)));
  assert.ok(problems.includes("deviations: list every change from the source"));
  assert.equal(CORNER_PARTS.includes("card"), true);
});

test("loadTheme refuses an unknown theme and names the known ones", () => {
  assert.throws(() => loadTheme("neon"), /unknown theme "neon" \(after-hours, candy-night\)/);
});
