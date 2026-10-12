import { test } from "node:test";
import assert from "node:assert/strict";
import { compileHud, THUMB, JUMP } from "../lib/uikit/components/hud.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { loadTheme, listThemes } from "../lib/uikit/theme.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkScreenRoot, SCREENS } from "../lib/uikit/verify.mjs";
import { layout } from "../lib/uikit/layout.mjs";
import { COMPONENTS } from "../lib/uikit/catalog.mjs";
import { KIT_VERSION } from "../lib/uikit/nodes.mjs";
import { lintNotes } from "./uikit-helpers.mjs";

const THEMES = listThemes();

function build(spec, themeName) {
  const theme = loadTheme(themeName);
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(theme);
  return { ...compileHud(v.nodes, kit), kit, theme, items: v.nodes };
}

const SPECS = {
  catalog: [COMPONENTS.Bar.example, COMPONENTS.Button.example, COMPONENTS.Text.example],
  full: [
    { use: "Bar", label: "HP", kind: "health", value: 0.8, zone: "top-left" },
    { use: "Bar", label: "Energy", kind: "energy", value: 0.4, zone: "top-left" },
    { use: "Text", text: "Wave 3", role: "title", zone: "top-center" },
    { use: "Text", text: "1,250", role: "number", zone: "top-right" },
    { use: "Button", label: "Shop", style: "primary", zone: "top-right" },
    { use: "Button", label: "Inventory", zone: "right" },
    { use: "Button", label: "Quests", zone: "left" },
    { use: "Text", text: "Press E to open the door", role: "caption", zone: "bottom-center" },
  ],
  left_band_full: [
    { use: "Bar", label: "HP", kind: "health", zone: "top-left" },
    { use: "Bar", label: "XP", kind: "xp", value: 0.1, zone: "top-left" },
    { use: "Button", label: "Pets", zone: "left" },
  ],
  right_stack: [
    { use: "Button", label: "Shop", zone: "right" },
    { use: "Button", label: "Pets", zone: "right" },
    { use: "Button", label: "Codes", zone: "right" },
  ],
  right_band: [
    { use: "Text", text: "Coins 120", zone: "top-right" },
    { use: "Text", text: "Gems 4", zone: "top-right" },
    { use: "Button", label: "Shop", zone: "right" },
    { use: "Button", label: "Rebirth", style: "primary", zone: "right" },
  ],
  wide_bottom: [{ use: "Button", label: "Sprint Mode", style: "danger", zone: "bottom-center" }, { use: "Bar", label: "Stamina", kind: "energy", zone: "bottom-center" }],
  defaults: [{ use: "Bar", label: "HP" }, { use: "Button", label: "Menu" }, { use: "Text", text: "Round 1" }],
  // Fix round 3, step 12: zones that flow into columns (three Buttons; H05's seven items, widening to the right band's edge).
  columns_top_left: ["A", "B", "C"].map((label) => ({ use: "Button", label, zone: "top-left" })),
  columns_right: [{ use: "Text", text: "Coins 120", zone: "top-right" }, ...["Bag", "Map", "Pet", "Gem"].map((label) => ({ use: "Button", label, zone: "right" }))],
  h05_top_left: H05_target1_b0.spec,
};

// Every drawn rect, as lint sees it (box plus outer stroke), on one screen.
function drawnRects(nodes, screen) {
  const out = layout(nodes, screen);
  return [...out.drawn.entries()].filter(([, r]) => r).map(([id, r]) => ({ id, r }));
}

// Round 2, step 10: the bars of a zone share one meter chip, so the *full specs fit the left band again in every theme
// (step 1 had moved them here: the P1 themes' DESIGN.md caption sizes made each bar its own taller chip).
const TIGHT = new Set();

// Since round 2, step 10 two bars and a button fit the left band; a text and three buttons don't.
test("HUD: a left band of a text and three buttons overflows in every theme, and says where to move items", () => {
  const spec = [{ use: "Text", text: "Wave 3", zone: "top-left" }, ...["Shop", "Pets", "Quests"].map((label) => ({ use: "Button", label, zone: "left" }))];
  for (const th of THEMES) {
    const theme = loadTheme(th);
    const kit = makeKit(theme);
    compileHud(validate(spec, theme).nodes, kit);
    assert.equal(kit.errors.length, 1, th);
    assert.match(kit.errors[0].problem, /^the top-left and left zones hold \d+ px of items and have room for 104 px$/, th);
    assert.deepEqual([kit.errors[0].at, kit.errors[0].fix], ["spec", "move some items to top-center, or to top-right or right, or into a Panel"], th);
  }
});

for (const th of THEMES) {
  for (const [name, spec] of Object.entries(SPECS)) {
    if (TIGHT.has(`${th}:${name}`)) continue;
    test(`${th} HUD ${name}: no errors, no lint issue on any screen, clear of the thumbstick and jump button`, () => {
      const out = build(spec, th);
      assert.deepEqual(out.kit.errors, []);
      assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
      assert.deepEqual(lintNotes(out.nodes), []);
      for (const s of SCREENS) {
        for (const { id, r } of drawnRects(out.nodes, s)) {
          const inThumb = r.l < THUMB.r * s.w && r.b > THUMB.t * s.h;
          const inJump = r.r > JUMP.l * s.w && r.b > JUMP.t * s.h;
          assert.ok(!inThumb && !inJump, `${s.name}: ${id} reaches the ${inThumb ? "thumbstick" : "jump button"} area`);
        }
      }
    });
  }
}

test("the HUD is one ScreenGui under the panels, with the item specs, version and theme", () => {
  const out = build(SPECS.full, "candy-night");
  const root = out.nodes[0];
  assert.deepEqual([root.class, root.name, root.props.DisplayOrder, root.props.ResetOnSpawn, root.props.ScreenInsets], ["ScreenGui", "HUD", 0, false, "CoreUISafeInsets"]);
  assert.equal(JSON.parse(root.attrs.GaxiaKit_Spec).length, SPECS.full.length);
  assert.deepEqual([root.attrs.GaxiaKit_Version, root.attrs.GaxiaKit_Theme], [KIT_VERSION, "candy-night"]);
  const zones = out.nodes.filter((n) => n.attrs.GaxiaKit === "HUD/Zone").map((n) => n.name);
  assert.deepEqual(zones, ["TopLeft", "Left", "TopCenter", "TopRight", "Right", "BottomCenter"]);
});

test("zones grow like pictures: at most 1.6x, and the HUD's Texts and Bars sit on hud chips", () => {
  const out = build(SPECS.full, "after-hours");
  const ref = layout(out.nodes, SCREENS[0]).rects.get("HUD.Screen.TopLeft");
  const big = layout(out.nodes, SCREENS.find((s) => s.name === "desktop_hd")).rects.get("HUD.Screen.TopLeft");
  assert.ok(Math.abs((big.r - big.l) / (ref.r - ref.l) - 1.6) < 1e-3);
  const meters = out.nodes.find((n) => n.attrs?.GaxiaKit === "HUD/Meters"); // round 2, step 10: the bars share one chip
  assert.equal(meters.props.BackgroundColor3, out.theme.color.hud);
  assert.equal(out.nodes.find((n) => n.name === "HPBar").parent, meters.id);
  const wave = out.nodes.find((n) => n.name === "Wave3Label");
  assert.deepEqual([wave.props.BackgroundColor3, wave.props.TextColor3], [out.theme.color.hud, out.theme.color.hudText]);
});

test("a wide bottom-center zone moves right of the thumbstick's area; a narrow one stays centred", () => {
  const wide = build(SPECS.wide_bottom, "after-hours");
  const zone = wide.nodes.find((n) => n.name === "BottomCenter");
  assert.ok(zone.props.Position[0] > 0.5);
  const narrow = build([{ use: "Button", label: "Go", zone: "bottom-center" }], "after-hours");
  assert.equal(narrow.nodes.find((n) => n.name === "BottomCenter").props.Position[0], 0.5);
});

// Fix round 3, step 12: three short Buttons in top-left flow into two columns; three wide ones in left can't.
const WIDE_LEFT = ["Inventory Bag", "Quest Book", "Trade Hub"].map((label) => ({ use: "Button", label, zone: "left" }));

test("a zone that can't hold its items is an error that names the zones and where to move them", () => {
  const theme = loadTheme("after-hours");
  const short = build(["A", "B", "C"].map((label) => ({ use: "Button", label, zone: "top-left" })), "after-hours");
  assert.deepEqual(short.kit.errors, []);
  assert.equal(short.nodes.filter((n) => n.attrs?.GaxiaKit === "HUD/Column").length, 2);
  const crowded = WIDE_LEFT;
  const kit = makeKit(theme);
  compileHud(validate(crowded, theme).nodes, kit);
  assert.equal(kit.errors.length, 1);
  assert.equal(kit.errors[0].at, "spec");
  assert.match(kit.errors[0].problem, /^the top-left and left zones hold \d+ px of items and have room for \d+ px$/);
  assert.match(kit.errors[0].fix, /top-right or right/);
  // The bottom-center zone holds what fits between the thumbstick and the jump button.
  const wide = makeKit(theme);
  compileHud(validate([{ use: "Text", text: "W".repeat(26), zone: "bottom-center" }], theme).nodes, wide);
  assert.match(wide.errors[0]?.problem ?? "", /is too wide for the bottom-center zone/);
});

test("one primary button on the HUD", () => {
  const out = build([{ use: "Button", label: "Play", style: "primary", zone: "right" }, { use: "Button", label: "Shop", style: "primary", zone: "top-right" }], "after-hours");
  assert.deepEqual(out.kit.fixed, ['HUD: "Shop" is secondary (one primary button per screen)']);
});

// Round 2, step 1: a display Text is the HUD's big title (a wave or night).
test("a HUD Text with role display is at least 1.6x the box height of a title Text, in the same zone", () => {
  for (const th of ["after-hours", "candy-night"]) {
    const out = build([{ use: "Text", text: "Night 3", role: "display", zone: "top-center" }, { use: "Text", text: "Wave", role: "title", zone: "top-center" }], th);
    assert.deepEqual(out.kit.errors, [], th);
    const rects = layout(out.nodes, SCREENS[0]).rects;
    const h = (name) => { const r = rects.get(out.nodes.find((n) => n.name === name).id); return r.b - r.t; };
    assert.ok(h("Night3Label") >= 1.6 * h("WaveLabel"), `${th}: ${h("Night3Label")} vs ${h("WaveLabel")}`);
    assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id}`), [], th);
  }
});

// Round 2, step 10 (dev-r1 cause 4): D03's four stats split across the screen (four bar chips overflowed the top-left
// band) and no meter showed its level. The Bars of a zone share one meter chip, and each meter shows its track, its fill
// and the value as a percent.
const FOUR = ["health", "energy", "xp", "custom"].map((kind, i) => ({ use: "Bar", label: ["HP", "Stamina", "XP", "Hunger"][i], kind, value: [0.6, 1, 0.05, 0.35][i], zone: "top-left" }));

test("four Bars in top-left share one chip and fit the top-left band in every theme (no error)", () => {
  for (const th of THEMES) {
    const out = build(FOUR, th);
    assert.deepEqual(out.kit.errors, [], th);
    const chips = out.nodes.filter((n) => n.attrs?.GaxiaKit === "HUD/Meters");
    assert.equal(chips.length, 1, th);
    assert.equal(chips[0].props.BackgroundColor3, out.theme.color.hud, th);
    assert.deepEqual(out.nodes.filter((n) => n.attrs?.GaxiaKit === "Bar/Bar").map((n) => n.parent), Array(4).fill(chips[0].id), th);
    assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), [], th);
    assert.deepEqual(lintNotes(out.nodes), [], th);
  }
});

test("each HUD meter shows a track, a fill whose width is the value, and the value as a percent", () => {
  for (const th of THEMES) {
    const out = build(FOUR, th);
    for (const [i, bar] of FOUR.entries()) {
      const row = out.nodes.find((n) => n.attrs?.GaxiaKit === "Bar/Bar" && n.name === `${bar.label}Bar`);
      const part = (tag) => out.nodes.find((n) => n.id.startsWith(`${row.id}.`) && n.attrs?.GaxiaKit === tag);
      assert.ok(part("Bar/Track"), `${th} ${bar.label}: a track`);
      assert.deepEqual(part("Bar/Fill").props.Size, [bar.value, 0, 1, 0], `${th} ${bar.label}`);
      assert.equal(part("Bar/Value").props.Text, `${Math.round(bar.value * 100)}%`, `${th} ${bar.label}`);
      assert.equal(part("Bar/Value").props.TextColor3, out.theme.color.hudText, `${th} ${bar.label}`);
      if (i === 0) {
        const hd = layout(out.nodes, SCREENS.find((s) => s.w === 1920));
        const [l, m, v] = ["Bar/Label", "Bar/Meter", "Bar/Value"].map((tag) => hd.rects.get(part(tag).id));
        assert.ok(l.r <= m.l && m.r <= v.l, `${th}: label, meter, value left to right`);
      }
    }
  }
});

test("an After Hours meter is a paper fill on a rule track; Candy's track has a rim stroke", () => {
  const ah = build(FOUR, "after-hours");
  const kinds = (out, tag) => out.nodes.filter((n) => n.attrs?.GaxiaKit === tag).map((n) => n.props.BackgroundColor3);
  assert.deepEqual(kinds(ah, "Bar/Fill"), Array(4).fill(ah.theme.colors.paper));
  assert.deepEqual(kinds(ah, "Bar/Track"), Array(4).fill(ah.theme.colors.rule));
  const cn = build(FOUR, "candy-night");
  const track = cn.nodes.find((n) => n.attrs?.GaxiaKit === "Bar/Track");
  const stroke = cn.nodes.find((n) => n.parent === track.id && n.class === "UIStroke");
  assert.deepEqual([stroke?.props.BorderStrokePosition, stroke?.props.Color], ["Inner", cn.theme.colors.rim]);
});

test("a theme whose track matches its hud chip is refused", async () => {
  const { themeOf } = await import("../lib/uikit/theme.mjs");
  const raw = structuredClone(loadTheme("candy-night").raw);
  delete raw.stroke.bar;
  assert.throws(() => themeOf(raw), /track on hud: 1\.11 < 3/);
});

test("a band that can't hold its items names a zone with room on the same top edge first, then the other side", () => {
  const theme = loadTheme("after-hours");
  const kit = makeKit(theme);
  compileHud(validate(WIDE_LEFT, theme).nodes, kit);
  assert.deepEqual(kit.errors.map((e) => e.fix), ["move some items to top-center, or to top-right or right, or into a Panel"]);
  // With the top-center band full, only the other side is named.
  const full = makeKit(theme);
  compileHud(validate([...WIDE_LEFT, ...["D", "E"].map((label) => ({ use: "Button", label, zone: "top-center" }))], theme).nodes, full);
  assert.deepEqual(full.errors.map((e) => e.fix), ["move some items to top-right or right, or into a Panel"]);
});

// Fix round 3, step 12 (H05 cause 4): a zone stacked its items in one column, so H05's seven top-left items needed 225 px
// of a 104 px band and the error sent half of them to top-right. A zone now flows into columns inside its band, and a
// top-left or top-right zone may widen to the other side's band edge while top-center holds nothing.
import { H05_target1_b0 } from "./uikit-heldout-specs.mjs";

test("H05 (three Bars, NIGHT 3, 02:14 AM, KEYS 2/5, a MAP Button, all top-left): no error; every item lies left of 0.66 of the screen and above 1/3 of its height, clear of the thumbstick and jump areas, on every screen", () => {
  const out = build(H05_target1_b0.spec, "after-hours");
  assert.deepEqual(out.kit.errors, []);
  assert.deepEqual(out.nodes.filter((n) => n.attrs?.GaxiaKit === "HUD/Zone").map((n) => n.name), ["TopLeft"]);
  for (const s of SCREENS) {
    for (const { id, r } of drawnRects(out.nodes, s)) {
      assert.ok(r.r <= 0.66 * s.w + 1e-6 && r.b <= s.h / 3 + 1e-6, `${s.name}: ${id} at ${JSON.stringify(r)}`);
      assert.ok(!(r.l < THUMB.r * s.w && r.b > THUMB.t * s.h) && !(r.r > JUMP.l * s.w && r.b > JUMP.t * s.h), `${s.name}: ${id}`);
    }
  }
  assert.deepEqual(checkScreenRoot(out.nodes).map((i) => `${i.code} ${i.id} [${i.screens}] ${i.detail}`), []);
  assert.deepEqual(lintNotes(out.nodes), []);
});

test("with an item in top-center, the top-left band keeps its 0.34 width and an overflow still errors, naming top-left first", () => {
  const theme = loadTheme("after-hours");
  const kit = makeKit(theme);
  compileHud(validate([...H05_target1_b0.spec, { use: "Text", text: "WAVE 1", zone: "top-center" }], theme).nodes, kit);
  assert.equal(kit.errors.length, 1, JSON.stringify(kit.errors));
  assert.match(kit.errors[0].problem, /^the top-left and left zones hold \d+ px of items and have room for 104 px$/);
});

test("a zone that fits in one column is built as today (no Column frames)", () => {
  for (const th of THEMES) {
    for (const spec of [SPECS.full, SPECS.right_band, FOUR]) {
      const out = build(spec, th);
      assert.deepEqual(out.nodes.filter((n) => n.attrs?.GaxiaKit === "HUD/Column").map((n) => n.id), [], th);
      for (const z of out.nodes.filter((n) => n.attrs?.GaxiaKit === "HUD/Zone")) {
        assert.equal(out.nodes.find((n) => n.parent === z.id && n.class === "UIListLayout").props.FillDirection, "Vertical", `${th} ${z.name}`);
      }
    }
  }
});
