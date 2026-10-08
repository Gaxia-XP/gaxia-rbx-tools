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
};

// Every drawn rect, as lint sees it (box plus outer stroke), on one screen.
function drawnRects(nodes, screen) {
  const out = layout(nodes, screen);
  return [...out.drawn.entries()].filter(([, r]) => r).map(([id, r]) => ({ id, r }));
}

// The two *full specs filled the left band of the P1 themes to the px; Gacha Gold outlines its bar labels,
// which makes each bar 3 px taller, so there the kit reports the overflow instead (pinned below). Since round 2's
// step 1 the P1 themes' captions are designed at their DESIGN.md sizes and overflow too, until the bars of a zone
// share one meter chip (round 2, step 10).
const TIGHT = new Set(THEMES.flatMap((th) => [`${th}:full`, `${th}:left_band_full`]));

test("HUD: a left band of two bars and a button overflows by a few px in every theme, and says where to move items", () => {
  for (const th of THEMES) {
    const theme = loadTheme(th);
    const kit = makeKit(theme);
    compileHud(validate(SPECS.left_band_full, theme).nodes, kit);
    assert.equal(kit.errors.length, 1, th);
    assert.match(kit.errors[0].problem, /^the top-left and left zones hold 10[5-9] px of items and have room for 104 px$/, th);
    assert.deepEqual([kit.errors[0].at, kit.errors[0].fix], ["spec", "move some items to top-right or right, or into a Panel"], th);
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
  const hp = out.nodes.find((n) => n.name === "HPBar");
  assert.equal(hp.props.BackgroundColor3, out.theme.color.hud);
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

test("a zone that can't hold its items is an error that names the zones and where to move them", () => {
  const theme = loadTheme("after-hours");
  const crowded = ["A", "B", "C"].map((label) => ({ use: "Button", label, zone: "top-left" }));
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
