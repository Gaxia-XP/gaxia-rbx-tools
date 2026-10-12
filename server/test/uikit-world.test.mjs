import { test } from "node:test";
import assert from "node:assert/strict";
import { checkWorld, screenRect, WORLD } from "../lib/uikit/world.mjs";
import { compileNameplate } from "../lib/uikit/components/nameplate.mjs";
import { compileMarker } from "../lib/uikit/components/marker.mjs";
import { compileSign, faceGeometry, studsFor } from "../lib/uikit/components/sign.mjs";
import { makeKit } from "../lib/uikit/components/kit.mjs";
import { loadTheme, listThemes } from "../lib/uikit/theme.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { checkView } from "../lib/uikit/verify.mjs";
import { layout, isGuiObject } from "../lib/uikit/layout.mjs";
import { textPx } from "../lib/uikit/geometry.mjs";
import { COMPONENTS } from "../lib/uikit/catalog.mjs";
import { sampleCameras } from "../lib/uikit/geometry.mjs";
import { compile as compileAll } from "../lib/uikit/compile.mjs";
import { repair, MAX_RAISE } from "../lib/uikit/fix.mjs";
import { runUikit } from "../lib/uikit/index.mjs";
import { FakeStudio } from "./uikit-fake-studio.mjs";
import { BENCH, H02_target1_b0, H02_target2_b0, H08_target1_b0, H12_target1_b0, H12_target2_b0 } from "./uikit-heldout-specs.mjs";

const THEMES = listThemes();
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
// kit_probe answers: an R15-like NPC (head top at y 5) and a board part.
const npc = (x, name = "Guard") => ({ path: `Workspace.${name}`, class: "Model", attach: `Workspace.${name}.Head`, pos: [x, 4.5, 0], rot: I, size: [2, 1, 1], top: 5 });
const board = (size = [8, 4, 1], rot = I) => ({ path: "Workspace.Board", class: "Part", attach: "Workspace.Board", pos: [10, 2, 0], rot, size, top: 4 });

function compile(fn, spec, target, th) {
  const theme = loadTheme(th);
  const v = validate(spec, theme);
  assert.deepEqual(v.errors, [], JSON.stringify(v.errors));
  const kit = makeKit(theme);
  return { ...fn(v.nodes[0], target, kit), kit, theme };
}

// Lint's layout checks inside one world GUI (its own px: 4 px gaps and insets).
function inside(out) {
  const root = out.nodes[0];
  const px = root.class === "BillboardGui" && !out.world.canvas;
  const canvas = px ? { w: root.props.Size[1], h: root.props.Size[3] } : { w: out.world.canvas[0], h: out.world.canvas[1] };
  const lay = layout(out.nodes, px ? null : canvas);
  return checkView(out.nodes, lay, canvas, { world: true, minGap: WORLD.gap, touch: 4 }).map((i) => `${i.code} ${i.id} ${i.detail}`);
}

test("world_text_small: text studs at the far distance on 640x360; 0.75 studs reads 12 px from 16 studs", () => {
  assert.ok(Math.abs(studsFor(12, 16) - 0.747) < 0.001);
  assert.ok(Math.abs(textPx(studsFor(12, 16), 16, 360) - 12) < 1e-9);
  const sign = (studs) => ({ path: "W.S", class: "SurfaceGui", kind: "Sign", anchor: [0, 0, -0.5], normal: [0, 0, -1], corners: [[-4, -2, -0.5], [4, -2, -0.5], [4, 2, -0.5], [-4, 2, -0.5]], maxDistance: 64, far: 16, texts: [{ path: "W.S.T", studs }] });
  assert.deepEqual(checkWorld([sign(0.5)]).map((i) => i.code), ["world_text_small"]);
  assert.deepEqual(checkWorld([sign(0.75)]), []);
});

test("world_no_limit, world_input and world_footprint", () => {
  const bb = (o) => ({ path: "W.B", class: "BillboardGui", anchor: [0, 5, 0], px: [100, 40], maxDistance: 60, far: 60, alwaysOnTop: false, texts: [], ...o });
  assert.deepEqual(checkWorld([bb({ maxDistance: Infinity })]).map((i) => i.code), ["world_no_limit"]);
  assert.deepEqual(checkWorld([bb({ input: { has: true, underPlayerGui: false, adornee: true } })]).map((i) => i.code), ["world_input"]);
  assert.deepEqual(checkWorld([bb({ input: { has: true, underPlayerGui: true, adornee: true } })]), []);
  assert.deepEqual(checkWorld([bb({ input: { has: true, underPlayerGui: true, adornee: false } })]).map((i) => i.code), ["world_input"]);
  assert.deepEqual(checkWorld([bb({ px: [100, 60] })]).map((i) => i.code), ["world_footprint"]); // over 15% of 360
  assert.deepEqual(checkWorld([bb({ texts: [{ path: "W.B.T", px: 11 }] })]).map((i) => i.code), ["world_text_small"]);
  assert.deepEqual(checkWorld([bb({ px: [230, 40] })]).map((i) => i.code), ["world_footprint"]); // over 35% of 640
  assert.deepEqual(checkWorld([bb({ px: [130, 40], alwaysOnTop: true, maxDistance: 200, far: 200 })]).map((i) => i.code), ["world_footprint"]); // a marker: over 20%
});

test("world_overlap: two nameplates on neighbours overlap from some camera; far apart they don't", () => {
  const plate = (x, name) => ({ path: `W.${name}`, class: "BillboardGui", kind: "Nameplate", anchor: [x, 6.5, 0], px: [120, 40], maxDistance: 60, far: 60, alwaysOnTop: false, texts: [] });
  const close = checkWorld([plate(0, "A"), plate(3, "B")]);
  assert.deepEqual(close.map((i) => `${i.code} ${i.path}`), ["world_overlap W.A"]);
  assert.match(close[0].detail, /W\.B seen from \d+ studs away; keep 4 px$/);
  assert.deepEqual(checkWorld([plate(0, "A"), plate(150, "B")]), []);
  assert.deepEqual(checkWorld([plate(0, "A"), plate(20, "B")]), []); // farther than 16 studs: not neighbours
});

test("world_overlap: a near miss between neighbours counts; one behind the other is ordinary depth", () => {
  const plate = (x, name) => ({ path: `W.${name}`, class: "BillboardGui", kind: "Nameplate", anchor: [x, 6.5, 0], px: [120, 40], maxDistance: 60, far: 60, alwaysOnTop: false, texts: [] });
  // A near miss counts: 2 px apart from the closest camera that sees both (they show out to 25 studs; that short a range
  // is world_hidden too since fix round 3, step 6, so only the overlaps are compared here).
  const overlaps = (guis) => checkWorld(guis).filter((i) => i.code === "world_overlap");
  const nearMiss = overlaps([{ ...plate(0, "A"), maxDistance: 25 }, { ...plate(9.5, "B"), maxDistance: 25 }]);
  assert.deepEqual(nearMiss.map((i) => i.code), ["world_overlap"]);
  assert.match(nearMiss[0].detail, /is 2\.1 px from W\.B/);
  // One behind the other is ordinary depth: neighbours 12 studs apart line up only from cameras along that line.
  assert.deepEqual(overlaps([{ ...plate(0, "A"), maxDistance: 30 }, { ...plate(12, "B"), maxDistance: 30 }]), []);
});

test("world_text_small: a pixel billboard's text is judged at any distance, even with no MaxDistance (round 0 crash)", () => {
  const g = { path: "W.B", class: "BillboardGui", anchor: [0, 5, 0], px: [100, 40], texts: [{ path: "W.B.T", px: 8 }] };
  const issues = checkWorld([g]);
  assert.deepEqual(issues.map((i) => i.code), ["world_no_limit", "world_text_small"]);
  assert.match(issues[1].detail, /^8\.0 px at any distance/);
});

test("world_text_small: a billboard in studs reads at an eighth of its MaxDistance (round 2, step 11: was a quarter)", () => {
  const g = (studs) => ({ path: "W.B", class: "BillboardGui", anchor: [0, 5, 0], studs: [4, 2], maxDistance: 120, far: 120, texts: [{ path: "W.B.T", studs }] });
  assert.deepEqual(checkWorld([g(studsFor(12, 15))]), []);
  assert.deepEqual(checkWorld([g(studsFor(11, 15))]).map((i) => i.detail), ["11.0 px at 15 studs on 640x360; world text needs 12 px"]);
});

test("screenRect: a pixel billboard keeps its size at any distance; SizeOffset moves it by its own size", () => {
  const g = { class: "BillboardGui", anchor: [0, 0, 0], px: [100, 40], maxDistance: 60 };
  const cam = (d) => ({ pos: [0, 0, d], look: [0, 0, 0], fov: 70, w: 640, h: 360 });
  const near = screenRect(g, cam(10)), far = screenRect(g, cam(50));
  assert.deepEqual([near.r - near.l, near.b - near.t], [100, 40]);
  assert.deepEqual([far.r - far.l, far.b - far.t], [100, 40]);
  assert.equal(screenRect(g, cam(61)), null);
  const up = screenRect({ ...g, sizeOffset: [0, 1] }, cam(10));
  assert.equal(up.t, near.t - 40);
  // A SurfaceGui shows on its own side only.
  const sign = { class: "SurfaceGui", anchor: [0, 0, -0.5], normal: [0, 0, -1], corners: [[-4, -2, -0.5], [4, -2, -0.5], [4, 2, -0.5], [-4, 2, -0.5]], maxDistance: 64 };
  assert.ok(screenRect(sign, cam(-10)));
  assert.equal(screenRect(sign, cam(10)), null);
});

for (const th of THEMES) {
  test(`${th} Nameplate: a BillboardGui in studs 1.5 studs over the head, every property set, clean inside and in the world`, () => {
    const out = compile(compileNameplate, COMPONENTS.Nameplate.example, npc(0), th);
    assert.deepEqual(out.kit.errors, []);
    const root = out.nodes[0];
    assert.equal(out.parent, "Workspace.Guard.Head");
    assert.deepEqual([root.class, root.name, root.props.AlwaysOnTop, root.props.MaxDistance, root.props.LightInfluence, root.props.ResetOnSpawn, root.props.ZIndexBehavior],
      ["BillboardGui", "Nameplate", false, 80, 0, false, "Sibling"]); // 80 studs (round 2: 40), an eighth of it is its read distance, 10
    // On a character's head its bottom sits 2.2 studs over the head top (5), clear of Roblox's name label (round 2, step 11).
    assert.ok(Math.abs(root.props.StudsOffsetWorldSpace[1] - (5 + 2.2 + out.world.studs[1] / 2 - 4.5)) < 1e-4);
    // Sized in studs (round 0: a pixel plate was 94 px wide on a 1080p screen 12 studs away); on 640x360 it is
    // out.world.canvas px at its read distance, an eighth of its range, and fits the footprint there.
    assert.ok(root.props.Size[0] > 0 && root.props.Size[2] > 0 && root.props.Size[1] === 0 && root.props.Size[3] === 0);
    const [w, h] = out.world.canvas;
    assert.ok(w <= 0.35 * 640 && h <= 0.15 * 360);
    assert.ok(Math.abs(root.props.Size[0] - studsFor(w, 10)) < 0.01, `${root.props.Size[0]} studs for ${w} px at 10 studs`);
    assert.deepEqual(out.nodes.filter((n) => n.parent && isGuiObject(n) && n.attrs.GaxiaKit?.startsWith("Nameplate/")).map((n) => n.name), ["Plate", "Title", "Subtitle", "Health", "Label", "Meter", "Track", "Fill", "Value"]);
    assert.deepEqual(out.nodes.find((n) => n.name === "Fill").props.Size, [0.75, 0, 1, 0]); // health 0.75
    assert.deepEqual(inside(out), []);
    assert.deepEqual(checkWorld([out.world]), []);
    assert.ok(root.attrs.GaxiaKit_Spec && root.attrs.GaxiaKit_Theme === th);
  });

  test(`${th} Marker: on top, through walls, out to 200 studs, within 20% x 20%`, () => {
    const out = compile(compileMarker, COMPONENTS.Marker.example, { ...board(), path: "Workspace.Shop", attach: "Workspace.Shop" }, th);
    assert.deepEqual(out.kit.errors, []);
    const root = out.nodes[0];
    assert.deepEqual([root.props.AlwaysOnTop, root.props.MaxDistance], [true, 200]);
    // Round 2, step 11: in studs, its bottom 0.5 studs over the top (4); 128 x 72 px at its read distance at most.
    assert.ok(Math.abs(root.props.StudsOffsetWorldSpace[1] - (4 + 0.5 + out.world.studs[1] / 2 - 2)) < 1e-4);
    assert.ok(out.world.canvas[0] <= 128 && out.world.canvas[1] <= 72);
    assert.deepEqual(inside(out), []);
    assert.deepEqual(checkWorld([out.world]), []);
    // A Marker of only an icon is a spec error where the theme uses words (round 2, step 13).
    const words = loadTheme(th).layout?.icons === false;
    for (const spec of [{ use: "Marker", adornee: "Workspace.Shop", icon: "!" }, { use: "Marker", adornee: "Workspace.Shop", label: "EXIT" }].filter((x) => x.label || !words)) {
      const one = compile(compileMarker, spec, { ...board(), attach: "Workspace.Shop" }, th);
      assert.deepEqual([one.kit.errors, inside(one)], [[], []]);
    }
  });

  test(`${th} Sign: a SurfaceGui sized to the face, text legible from read_distance, visible to 4x`, () => {
    const out = compile(compileSign, COMPONENTS.Sign.example, board(), th);
    assert.deepEqual(out.kit.errors, []);
    const root = out.nodes[0];
    assert.deepEqual([root.class, root.props.Face, root.props.SizingMode, root.props.PixelsPerStud, root.props.MaxDistance], ["SurfaceGui", "Front", "PixelsPerStud", 50, 64]);
    assert.deepEqual(out.world.canvas, [400, 200]);
    const line = out.nodes.find((n) => n.name === "Line1");
    assert.ok(line.props.TextSize >= studsFor(12, 16) * 50 && line.props.TextScaled === false);
    // Lines at the smallest whole size that reads 12 px from 16 studs, plus 1 (38 + 1); the title 1.35 times that.
    assert.deepEqual([line.props.TextSize, out.nodes.find((n) => n.name === "Title").props.TextSize], [39, 53]);
    assert.ok(out.nodes.find((n) => n.name === "Title").props.TextSize > line.props.TextSize);
    assert.deepEqual(inside(out), []);
    assert.deepEqual(checkWorld([out.world]), []);
  });
}

test("Sign: a far read_distance lowers PixelsPerStud so text stays within TextSize 100", () => {
  const out = compile(compileSign, { use: "Sign", adornee: "Workspace.Board", title: "Exit", read_distance: 64 }, board([20, 12, 1]), "after-hours");
  assert.deepEqual(out.kit.errors, []);
  const root = out.nodes[0];
  assert.ok(root.props.PixelsPerStud < 50);
  assert.ok(out.nodes.find((n) => n.name === "Title").props.TextSize <= 100);
  assert.deepEqual(checkWorld([out.world]), []);
});

test("Sign: the face's canvas follows Studio's axes; a turned part turns the face", () => {
  const top = compile(compileSign, { use: "Sign", adornee: "Workspace.Board", face: "Top", title: "Pad" }, board([8, 1, 4]), "candy-night");
  assert.deepEqual(top.world.canvas, [200, 400]); // Z x X
  const right = compile(compileSign, { use: "Sign", adornee: "Workspace.Board", face: "Right", title: "Exit" }, board([1, 4, 8]), "after-hours");
  assert.deepEqual(right.world.canvas, [400, 200]); // Z x Y
  const turned = faceGeometry(board([8, 4, 1], [0, 0, 1, 0, 1, 0, -1, 0, 0]), "Front"); // 90 degrees about Y
  assert.deepEqual(turned.normal.map((x) => Math.round(x)), [-1, 0, 0]);
});

test("errors: a nameplate wider than 35% of the screen, a sign whose text won't fit its face", () => {
  // The longest title validate allows fits; the guard still holds when a theme allows more.
  const ok = compile(compileNameplate, { use: "Nameplate", adornee: "Workspace.Guard", title: "WWWWWWWWWWWWWWWWWW", subtitle: "WWWWWWWWWWWWWWWWWWWWWWWW", health: 1 }, npc(0), "after-hours");
  assert.deepEqual(ok.kit.errors, []);
  const kit = makeKit(loadTheme("after-hours"));
  compileNameplate({ use: "Nameplate", adornee: "Workspace.Guard", title: "W".repeat(30), at: "spec" }, npc(0), kit);
  assert.equal(kit.errors[0]?.at, "spec.title");
  assert.match(kit.errors[0].fix, /shorten/);
  // A sign reads from nearer, down to 4 studs and in two columns; lines that still don't fit are left out and named
  // (fix round 3, step 13: they were an error, "use fewer lines"). Only a title that doesn't fit alone is an error.
  const crowded = compile(compileSign, { use: "Sign", adornee: "Workspace.Board", title: "Rules", lines: ["No running", "No pushing", "No food", "Be kind"] }, board([8, 1, 1]), "after-hours");
  assert.deepEqual(crowded.kit.errors, []);
  assert.deepEqual(crowded.kit.leftOut, [{ what: 'lines "No running", "No pushing", "No food", "Be kind"', why: "they don't fit the Front face" }]);
  assert.deepEqual(crowded.kit.fixed, ["Sign: reads from 8.5 studs so the rest fits the Front face"]);
  const narrow = makeKit(loadTheme("after-hours"));
  compileSign({ use: "Sign", adornee: "Workspace.Board", face: "Front", title: "Welcome travellers", lines: [], read_distance: 16, at: "spec" }, board([2, 4, 1]), narrow);
  assert.equal(narrow.errors.length, 1);
  assert.deepEqual([narrow.errors[0].at, narrow.errors[0].problem], ["spec.title", '"Welcome travellers" is too wide for the Front face (2 studs) read from 4 studs']);
  assert.match(narrow.errors[0].fix, /^shorten it to at most \d+ characters$/);
});

test("the footprint guards a theme with bigger world text would reach", () => {
  const AH = loadTheme("after-hours");
  const bigger = (world) => makeKit({ ...AH, world: { ...AH.world, ...world } });
  // Round 2, step 10: a title too big for the footprint steps down (the height counts too), so a bigger subtitle trips it.
  let kit = bigger({ title: 40, subtitle: 20 });
  compileNameplate({ use: "Nameplate", adornee: "Workspace.Guard", title: "Guard", subtitle: "Lv 12", health: 0.5, at: "spec" }, npc(0), kit);
  assert.deepEqual(kit.errors, [{ at: "spec", problem: "the nameplate is 66 px tall and may cover 54 px of a 640x360 screen", fix: "drop the subtitle or the health bar" }]);
  kit = bigger({ label: 40 });
  const stepped = compileMarker({ use: "Marker", adornee: "Workspace.Board", label: "TREASURE", at: "spec" }, board(), kit);
  assert.deepEqual([kit.errors, kit.fixed], [[], ["Marker: label at 30 px so the marker fits a phone screen"]]);
  assert.ok(stepped.world.canvas[0] <= 128);
  // After Hours leaves icons out since round 2, step 13, so the glyph case uses a theme with icons.
  const GG = loadTheme("gacha-gold");
  kit = makeKit({ ...GG, world: { ...GG.world, glyph: 80 } });
  compileMarker({ use: "Marker", adornee: "Workspace.Board", icon: "!", at: "spec" }, board(), kit);
  assert.deepEqual(kit.errors, [{ at: "spec", problem: "the marker is 91x91 px and may cover 128x72 px of a 640x360 screen", fix: "shorten the label, or drop the icon" }]);
});

test("a long Candy title steps down to fit the phone screen, and says so", () => {
  const out = compile(compileNameplate, { use: "Nameplate", adornee: "Workspace.Guard", title: "WWWWWWWWWWWWWWWWWWWW", subtitle: "Lv 99" }, npc(0), "candy-night");
  assert.deepEqual(out.kit.errors, []);
  assert.match(out.kit.fixed[0] ?? "", /^Nameplate: title at 1[24] px so the nameplate fits a phone screen$/);
  assert.ok(out.nodes[0].props.Size[1] <= 224);
  assert.deepEqual(checkWorld([out.world]), []);
  assert.deepEqual(inside(out), []);
});

// Round 2, step 11: a marker is sized in studs, so its text is 22 px (label) and 36 px (glyph) at its read distance and
// bigger nearer (it was those px at any distance).
test("a marker's label is 22 px and its glyph 36 px at its read distance (round 0: EXIT was 33 px wide on 1080p)", () => {
  for (const th of THEMES) {
    const words = loadTheme(th).layout?.icons === false; // no icons there (round 2, step 13)
    for (const [spec, text, px] of [[{ label: "EXIT" }, "EXIT", 22], [{ icon: "!" }, "!", 36]].filter(([x]) => x.label || !words)) {
      const out = compile(compileMarker, { use: "Marker", adornee: "Workspace.Shop", ...spec }, { ...board(), attach: "Workspace.Shop" }, th);
      const node = out.nodes.find((n) => n.props.Text === text);
      const t = out.world.texts.find((x) => x.path.endsWith(node.id.slice(node.id.indexOf("."))));
      assert.ok(Math.abs(textPx(t.studs, out.world.far * WORLD.read, 360) - px) < 1e-6, th);
    }
  }
});

// Round 0: the kit asked models to shorten sign text ("Staff Notice" became "STAFF") and allowed 4 lines, so a
// 7-item price list lost 3. Now a sign reads from nearer, down to 6 studs, and in two columns, before anything is cut.
const NOTICE = { use: "Sign", adornee: "Workspace.Board", title: "Staff Notice", lines: ["Lock the back door", "Check cameras at 2 AM", "Never open crate 9", "Report all noises"] };
const PRICES = { use: "Sign", adornee: "Workspace.Board", title: "Candy Shop", lines: ["Lollipop 5", "Gummy Bear 8", "Taffy 10", "Jawbreaker 12", "Cotton Candy 15", "Fudge 20", "Rock Candy 25"] };
// The texts as written: a ledger's row indexes left out, a price list's name and price joined (round 2, step 12).
const textsOf = (out) => out.nodes.filter((n) => n.props.Text !== undefined && n.attrs?.GaxiaKit !== "Sign/Index").reduce((all, n) => {
  if (n.attrs?.GaxiaKit === "Sign/Price") all[all.length - 1] += ` ${n.props.Text}`;
  else all.push(n.props.Text);
  return all;
}, []);

test("Sign: text too wide for the face at read_distance reads from nearer, down to 6 studs, and says so", () => {
  for (const th of THEMES) {
    const out = compile(compileSign, NOTICE, board([6, 4, 0.5]), th);
    assert.deepEqual(out.kit.errors, [], th);
    assert.match(out.kit.fixed.join(), /^Sign: reads from \d+(\.5)? studs so every line fits the Front face$/, th);
    // 6b: the range is 4 x the read distance, and at least 60 studs.
    assert.ok(out.world.far < 16 && out.world.far >= 6 && out.world.maxDistance === Math.max(4 * out.world.far, 60), th);
    const up = (s) => (loadTheme(th).text.title.upper ? s.toUpperCase() : s);
    assert.deepEqual(textsOf(out), [up(NOTICE.title), ...NOTICE.lines], th);
    assert.deepEqual([inside(out), checkWorld([out.world])], [[], []], th);
  }
});

test("Sign: up to 8 lines, in two columns when that keeps them bigger", () => {
  for (const th of THEMES) {
    const out = compile(compileSign, PRICES, board([6, 3, 2]), th);
    assert.deepEqual(out.kit.errors, [], th);
    // Round 2, step 12: a board may also drop its price pills to fit (a second note).
    assert.match(out.kit.fixed[0], /^Sign: reads from \d+(\.5)? studs in two columns so every line fits the Front face$/, th);
    assert.deepEqual(out.nodes.filter((n) => /^Column\d$/.test(n.name)).map((n) => n.name), ["Column1", "Column2"], th);
    assert.deepEqual(textsOf(out).slice(1), PRICES.lines, th);
    assert.deepEqual([inside(out), checkWorld([out.world])], [[], []], th);
  }
});

test("Sign: its lines are in the text colour, as its title is (round 0: dim lines)", () => {
  const t = loadTheme("candy-night");
  const out = compile(compileSign, NOTICE, board([6, 4, 0.5]), "candy-night");
  assert.equal(out.nodes.find((n) => n.props.Text === NOTICE.lines[0]).props.TextColor3, t.color.signText);
});

// Round 2, step 10 (dev-r1 D05): a nameplate's health showed no label and no level.
test("a nameplate with health shows HEALTH, a track, a fill at the value and the percent, and stays within 35% x 15%", () => {
  for (const th of THEMES) {
    const out = compile(compileNameplate, { use: "Nameplate", adornee: "Workspace.Guard", title: "Guard", subtitle: "Lv 12", health: 0.6 }, npc(0), th);
    assert.deepEqual(out.kit.errors, [], th);
    const tag = (t) => out.nodes.find((n) => n.attrs?.GaxiaKit === t);
    assert.equal(tag("Nameplate/HealthLabel")?.props.Text, "HEALTH", th);
    assert.ok(tag("Nameplate/Track"), th);
    assert.deepEqual(tag("Nameplate/Fill").props.Size, [0.6, 0, 1, 0], th);
    assert.equal(tag("Nameplate/HealthValue")?.props.Text, "60%", th);
    const [w, h] = out.world.canvas;
    assert.ok(w <= 0.35 * 640 && h <= 0.15 * 360, `${th}: ${w}x${h}`);
    assert.deepEqual(inside(out), [], th);
    assert.deepEqual(checkWorld([out.world]), [], th);
  }
});

// Round 2, step 11 (dev-r1 cause 5): a pixel marker was a speck from afar and floated 3 studs over its target; a nameplate
// vanished at 40 studs; a nameplate on a character covered Roblox's own name label. (A sign's longer range is blocked: the
// plugin judges a sign's text at a quarter of its MaxDistance; see round2-tests.log, step 11.)
const shopAt = { ...board(), path: "Workspace.Shop", attach: "Workspace.Shop" };
const camAt = (g, d) => ({ pos: [g.anchor[0], g.anchor[1], g.anchor[2] - d], look: g.anchor, w: 640, h: 360 });

test("a Marker is sized in studs: from 12 studs it is at least 150 px wide on 640x360 and from 40 studs at least 40 px; its bottom is within 1 stud of the target's top", () => {
  for (const th of THEMES) {
    const out = compile(compileMarker, COMPONENTS.Marker.example, shopAt, th);
    assert.deepEqual(out.kit.errors, [], th);
    const root = out.nodes[0];
    assert.ok(root.props.Size[0] > 0 && root.props.Size[2] > 0 && root.props.Size[1] === 0 && root.props.Size[3] === 0, `${th}: sized in studs`);
    const w = (d) => { const r = screenRect(out.world, camAt(out.world, d)); return r.r - r.l; };
    // Where the theme uses words the example's icon is left out (round 2, step 13): the label alone is about 3/4 as wide.
    const k = loadTheme(th).layout?.icons === false ? 0.75 : 1;
    assert.ok(w(12) >= 150 * k && w(40) >= 40 * k, `${th}: ${w(12).toFixed(0)} px at 12 studs, ${w(40).toFixed(0)} px at 40`);
    const bottom = out.world.anchor[1] - out.world.studs[1] / 2;
    assert.ok(bottom >= 4 && bottom - 4 <= 1, `${th}: its bottom is ${(bottom - 4).toFixed(2)} studs over the top`);
    assert.ok(Math.abs(root.props.StudsOffsetWorldSpace[1] - (out.world.anchor[1] - 2)) < 1e-3, th);
    assert.deepEqual([root.props.AlwaysOnTop, root.props.MaxDistance], [true, 200], th);
    assert.deepEqual([inside(out), checkWorld([out.world])], [[], []], th);
  }
});

test("a nameplate shows from 80 studs and still reads at 10 (world_text_small passes; its studs size is unchanged)", () => {
  for (const th of THEMES) {
    const out = compile(compileNameplate, COMPONENTS.Nameplate.example, npc(0), th);
    assert.equal(out.nodes[0].props.MaxDistance, 80, th);
    assert.equal(out.world.far * WORLD.read, 10, th);
    assert.ok(Math.abs(out.nodes[0].props.Size[0] - studsFor(out.world.canvas[0], 10)) < 0.01, th);
    assert.ok(screenRect(out.world, camAt(out.world, 70)), `${th}: shows at 70 studs`);
    assert.deepEqual(checkWorld([out.world]), [], th);
  }
});

test("a nameplate on a character Model's Head keeps its bottom 2.2 studs above the head; on a plain part it stays 1.5 studs above", () => {
  for (const th of THEMES) {
    const head = compile(compileNameplate, COMPONENTS.Nameplate.example, npc(0), th);
    const bottom = head.world.anchor[1] - head.world.studs[1] / 2;
    assert.ok(Math.abs(bottom - (5 + 2.2)) < 1e-3, `${th}: its bottom is at ${bottom}`);
    assert.ok(Math.abs(head.nodes[0].props.StudsOffsetWorldSpace[1] - (head.world.anchor[1] - 4.5)) < 1e-3, th);
    const part = compile(compileNameplate, { ...COMPONENTS.Nameplate.example, adornee: "Workspace.Board" }, board(), th);
    assert.ok(Math.abs(part.world.anchor[1] - (4 + 1.5)) < 1e-3, `${th}: ${part.world.anchor[1]}`);
    assert.deepEqual(part.nodes[0].props.StudsOffsetWorldSpace, [0, 3.5, 0], th); // top (4) + 1.5 - centre (2)
  }
});

// Round 2, step 12 (dev-r1 cause 1d): every sign was the same plain board and a price list read as sentences. A sign takes
// its preset's look (After Hours: a notice ledger; Candy Night: a board in its panel look), and when every line ends in a
// number it draws each name and its price apart.
const tag = (out, t) => out.nodes.filter((n) => n.attrs?.GaxiaKit === t);
const canvasOf = (out) => layout(out.nodes, { w: out.world.canvas[0], h: out.world.canvas[1] }).rects;
const RULES = { use: "Sign", adornee: "Workspace.Board", title: "Staff Rules", subtitle: "UNIT 07 / NIGHT", lines: ["Lock the back door", "Report all noises"] };
const MENU = { use: "Sign", adornee: "Workspace.Board", title: "Candy Shop", lines: ["Lollipop 5", "Gummy Bear 8 Gems", "Taffy 10"] };

test("an After Hours sign is a ledger: title left, subtitle in the mono dim font, a tube, each line with a two-digit index and a rule after it", () => {
  const out = compile(compileSign, RULES, board([8, 4, 0.5]), "after-hours");
  const t = out.theme;
  assert.deepEqual(out.kit.errors, []);
  const [title] = tag(out, "Sign/Title"), [sub] = tag(out, "Sign/Subtitle"), [tube] = tag(out, "Sign/Tube");
  assert.deepEqual([title.props.Text, title.props.TextXAlignment], ["STAFF RULES", "Left"]);
  assert.deepEqual([sub.props.Text, sub.props.Font, sub.props.TextColor3], ["UNIT 07 / NIGHT", t.font.number, t.color.signTextDim]);
  assert.equal(tube.props.BackgroundColor3, t.colors.paper);
  assert.deepEqual(tag(out, "Sign/Index").map((n) => [n.props.Text, n.props.Font, n.props.TextColor3]), [["01", t.font.number, t.color.signTextDim], ["02", t.font.number, t.color.signTextDim]]);
  const lines = tag(out, "Sign/Line"), rules = tag(out, "Sign/Rule");
  assert.deepEqual(lines.map((n) => [n.props.Text, n.props.TextXAlignment]), [["Lock the back door", "Left"], ["Report all noises", "Left"]]);
  assert.deepEqual(rules.map((n) => n.props.BackgroundColor3), [t.colors.rule, t.colors.rule]);
  const r = canvasOf(out);
  assert.ok(r.get(title.id).b <= r.get(sub.id).t && r.get(sub.id).b <= r.get(tube.id).t && r.get(tube.id).b <= r.get(lines[0].id).t, "title, subtitle, tube, rows");
  lines.forEach((l, i) => assert.ok(r.get(l.id).b <= r.get(rules[i].id).t && (i === 0 || r.get(rules[i - 1].id).b <= r.get(l.id).t), `row ${i + 1}: its rule below it`));
  assert.ok(r.get(tag(out, "Sign/Index")[0].id).r <= r.get(lines[0].id).l, "the index left of its line");
  assert.deepEqual([inside(out), checkWorld([out.world])], [[], []]);
});

// Live look, round 2: an After Hours sign that is only a title ("EXIT") drew as a ledger with nothing in it: the title
// at the left over a tube, on an empty face. With no subtitle and no lines it is centred and has no tube.
test("an After Hours sign that is only a title is centred, with no tube", () => {
  const out = compile(compileSign, { use: "Sign", adornee: "Workspace.Board", title: "Exit" }, board([4, 7, 0.5]), "after-hours");
  assert.deepEqual(out.kit.errors, []);
  const [title] = tag(out, "Sign/Title");
  assert.deepEqual([title.props.Text, title.props.TextXAlignment], ["EXIT", "Center"]);
  assert.deepEqual(tag(out, "Sign/Tube"), []);
  assert.deepEqual([inside(out), checkWorld([out.world])], [[], []]);
});

// Dev round 2, D08-target-1: seven price lines that each began with an emoji didn't fit a 6 x 3 counter, the kit said
// "use fewer lines", and the model packed the items into emoji-only lines, losing their names. A sign that doesn't fit
// first drops the emoji at the start of its lines (and says so); the names stay.
test("a sign that doesn't fit drops the emoji at the start of its lines before it asks for fewer lines", () => {
  const lines = ["Lollipop 5", "Gummy Bear 8", "Taffy 10", "Jawbreaker 12", "Cotton Candy 15", "Fudge 20", "Rock Candy 25"];
  const emoji = ["🍭", "🍬", "🍫", "💎", "☁️", "🍮", "💍"];
  const spec = { use: "Sign", adornee: "Workspace.Board", face: "Front", title: "Price List", lines: lines.map((l, i) => `${emoji[i]} ${l}`) };
  const out = compile(compileSign, spec, board([6, 3, 2]), "candy-night");
  assert.deepEqual(out.kit.errors, []);
  assert.deepEqual(tag(out, "Sign/Line").map((n) => n.props.Text), ["Lollipop", "Gummy Bear", "Taffy", "Jawbreaker", "Cotton Candy", "Fudge", "Rock Candy"]);
  assert.ok(out.kit.fixed.some((f) => /emoji/.test(f)), JSON.stringify(out.kit.fixed));
  assert.deepEqual([inside(out), checkWorld([out.world])], [[], []]);
});

test("a Candy sign has a rim stroke and its title on a header pill", () => {
  const out = compile(compileSign, COMPONENTS.Sign.example, board(), "candy-night");
  const t = out.theme;
  assert.deepEqual(out.kit.errors, []);
  const [b] = tag(out, "Sign/Board");
  const stroke = out.nodes.find((n) => n.parent === b.id && n.class === "UIStroke");
  assert.deepEqual([stroke?.props.BorderStrokePosition, stroke?.props.Color], ["Inner", t.colors.rim]);
  assert.ok(out.nodes.some((n) => n.parent === b.id && n.class === "UIGradient"), "lit from above");
  const [pill] = tag(out, "Sign/TitlePill"), [title] = tag(out, "Sign/Title");
  assert.equal(pill?.props.BackgroundColor3, t.color.header);
  assert.deepEqual(out.nodes.find((n) => n.parent === pill.id && n.class === "UICorner")?.props.CornerRadius, [0.5, 0]);
  assert.equal(title.parent, pill.id);
  assert.deepEqual([title.props.Font, title.props.TextColor3], [t.font.display, t.color.text]);
  const r = canvasOf(out), p = r.get(pill.id);
  assert.ok(Math.abs((p.l + p.r) / 2 - out.world.canvas[0] / 2) < 0.5, "the pill is centred");
  assert.ok(tag(out, "Sign/Line").every((l) => r.get(l.id).t >= p.b), "the pill is at the top");
  assert.deepEqual([inside(out), checkWorld([out.world])], [[], []]);
});

test("a sign whose every line ends in a number draws each name and its price apart (Candy: a gold pill; After Hours: a mono value right-aligned); one line without a number keeps every line as written", () => {
  for (const th of ["candy-night", "after-hours"]) {
    const out = compile(compileSign, MENU, board([8, 4, 0.5]), th);
    const t = out.theme;
    assert.deepEqual(out.kit.errors, [], th);
    const names = tag(out, "Sign/Line"), prices = tag(out, "Sign/Price");
    assert.deepEqual(names.map((n) => n.props.Text), ["Lollipop", "Gummy Bear", "Taffy"], th);
    assert.deepEqual(prices.map((n) => n.props.Text), ["5", "8 Gems", "10"], th);
    const r = canvasOf(out);
    const box = (p) => r.get(th === "candy-night" ? p.parent : p.id);
    names.forEach((n, i) => assert.ok(r.get(n.id).r <= box(prices[i]).l, `${th}: name ${i + 1} left of its price`));
    assert.ok(Math.max(...prices.map((p) => box(p).r)) - Math.min(...prices.map((p) => box(p).r)) < 0.05, `${th}: the prices line up on the right`);
    if (th === "candy-night") {
      const pills = prices.map((p) => out.nodes.find((n) => n.id === p.parent));
      assert.deepEqual(pills.map((p) => [p.attrs.GaxiaKit, p.props.BackgroundColor3]), Array(3).fill(["Sign/PricePill", t.color.chip]), th);
      assert.deepEqual(prices.map((p) => p.props.TextColor3), Array(3).fill(t.color.chipText), th);
    } else {
      assert.deepEqual(prices.map((p) => [p.props.Font, p.props.TextXAlignment]), Array(3).fill([t.font.number, "Right"]), th);
    }
    assert.deepEqual([inside(out), checkWorld([out.world])], [[], []], th);
    const mixed = compile(compileSign, { ...MENU, lines: [...MENU.lines, "Ask for samples"] }, board([8, 4, 0.5]), th);
    assert.deepEqual(tag(mixed, "Sign/Price"), [], th);
    assert.deepEqual(tag(mixed, "Sign/Line").map((n) => n.props.Text), [...MENU.lines, "Ask for samples"], th);
  }
});

test("a Candy nameplate has a rim stroke and is lit from above", () => {
  const out = compile(compileNameplate, COMPONENTS.Nameplate.example, npc(0), "candy-night");
  const [plate] = tag(out, "Nameplate/Plate");
  const stroke = out.nodes.find((n) => n.parent === plate.id && n.class === "UIStroke");
  assert.deepEqual([stroke?.props.BorderStrokePosition, stroke?.props.Color], ["Inner", out.theme.colors.rim]);
  assert.ok(out.nodes.some((n) => n.parent === plate.id && n.class === "UIGradient"), "lit from above");
  assert.deepEqual([inside(out), checkWorld([out.world])], [[], []]);
});

test("8 price lines still fit a counter face in every theme (two columns, read from nearer), every check clean", () => {
  const EIGHT = { ...PRICES, lines: [...PRICES.lines, "Toffee 30"] };
  for (const th of THEMES) {
    const out = compile(compileSign, EIGHT, board([6, 3, 2]), th);
    assert.deepEqual(out.kit.errors, [], th);
    assert.equal(tag(out, "Sign/Price").length, 8, th);
    assert.equal(tag(out, "Sign/Column").length, 2, th);
    assert.deepEqual([inside(out), checkWorld([out.world])], [[], []], th);
  }
});

// Fix round 3, step 5 (H02, held-out): the kit's own repairs ended with "shows out to 10 studs", so the villagers' tags were
// gone from the 12-stud camera and the plate shrank with its range; the "!" over Mayor Gumdrop was raised over VillagerA's tag
// but not over its own adornee's tag. Billboards on one adornee now stack, no repair sets a range under 40 studs, and a
// plate keeps its studs size whatever its range.
const bench = (theme, spec) => {
  const th = loadTheme(theme), v = validate(spec, th);
  assert.deepEqual(v.errors, []);
  return compileAll(v.nodes, th, { targets: new Map(Object.entries(BENCH)) });
};
const shows = (g, d) => {
  const r = screenRect(g, { pos: [g.anchor[0], g.anchor[1], g.anchor[2] + d], look: g.anchor, fov: 70, w: 640, h: 360 });
  return !!r && r.r > 0 && r.l < 640 && r.b > 0 && r.t < 360;
};

for (const [name, h] of [["H02 target-2 (two Nameplates and a Marker '!' on VillagerB, 3 studs apart)", H02_target2_b0], ["H02 target-1 (the '!' is a second Nameplate on VillagerB)", H02_target1_b0]]) {
  test(`${name}: after the kit's own repairs no range is under 40, every GUI shows from 12 and 40 studs, and checkWorld is clean`, async () => {
    const studio = new FakeStudio({ targets: BENCH });
    const r = await runUikit("build", { spec: h.spec, theme: h.theme }, { send: studio.send, log: () => {} });
    assert.equal(r.status, "PASS", JSON.stringify(r));
    assert.ok(!r.fixed.some((f) => /shows out to/.test(f)), JSON.stringify(r.fixed));
    const live = (await studio.send("kit_check", { paths: r.made })).world;
    assert.equal(live.length, 3);
    for (const g of live) {
      assert.ok(g.maxDistance >= 40, `${g.path}: MaxDistance ${g.maxDistance}`);
      assert.ok(shows(g, 12) && shows(g, 40), `${g.path} shows from 12 and 40 studs`);
    }
    // A Marker's scaled text, measured against its billboard up close, is held small by its chip's cap (step 14): the kit
    // judges that text by its own prediction, so it is left out here too.
    assert.deepEqual(checkWorld(live).filter((i) => !(i.code === "world_text_small" && /\.Marker\./.test(i.path))), []);
  });
}

test("a Marker or a second Nameplate on an adornee that already has a Nameplate sits above it: its bottom is at least WORLD.gap px over the plate's top from every sample camera", () => {
  for (const h of [H02_target2_b0, H02_target1_b0]) {
    const { roots, kit } = bench(h.theme, h.spec);
    assert.deepEqual(kit.errors, []);
    const onB = roots.filter((x) => x.container === "Workspace.Bench.VillagerB.Head").map((x) => x.world);
    assert.equal(onB.length, 2);
    const [plate, over] = onB;
    for (const at of [plate.anchor, over.anchor]) {
      for (const c of sampleCameras(at)) {
        const cam = { ...c, fov: 70, w: 640, h: 360 };
        const a = screenRect(plate, cam), b = screenRect(over, cam);
        if (!a || !b) continue;
        assert.ok(b.b + WORLD.gap <= a.t + 1e-6, `${over.path}: bottom ${b.b.toFixed(1)}, plate top ${a.t.toFixed(1)} from ${JSON.stringify(c.pos.map((x) => +x.toFixed(1)))}`);
      }
    }
  }
});

test("repair never sets MaxDistance under 40: an overlap seen only from 10 studs ends as an issue whose next names a spec change, not a range", () => {
  const spec = [
    { use: "Nameplate", adornee: "Workspace.Bench.VillagerA", title: "Baker Bun", subtitle: "Sells Cupcakes and Pies" },
    { use: "Nameplate", adornee: "Workspace.Bench.VillagerB", title: "Mayor Gumdrop", subtitle: "Gives Quests Every Day" },
  ];
  const { roots, kit } = bench("candy-night", spec);
  const [a, b] = roots;
  const finding = { code: "world_overlap", path: a.path, other: b.path, distance: 10, around: a.world.anchor, detail: "overlaps" };
  // B was already raised as far as it goes: the range is the only repair left, and 10 - 5 studs is under the floor.
  const r = repair([finding], roots, kit, { raise: { [b.at]: MAX_RAISE } });
  assert.ok(Object.values(r.opts.range).every((x) => x >= 40), JSON.stringify(r.opts.range));
  assert.equal(r.changed, false);
  assert.deepEqual(r.needs.map((i) => [i.code, i.next]), [["world_overlap", "drop the subtitle of spec[0], or shorten its title"]]);
  // A GUI with no subtitle: remove it.
  const bare = bench("candy-night", [{ ...spec[0], subtitle: undefined }, spec[1]].map((x) => JSON.parse(JSON.stringify(x))));
  const r2 = repair([{ ...finding, path: bare.roots[0].path, other: bare.roots[1].path }], bare.roots, bare.kit, { raise: { [bare.roots[1].at]: MAX_RAISE } });
  assert.deepEqual(r2.needs.map((i) => i.next), ["shorten the title of spec[0], or remove it"]);
  // Seen from 50 studs, the range repair still applies, at 45 studs.
  const far = repair([{ ...finding, distance: 50 }], roots, kit, { raise: { [b.at]: MAX_RAISE } });
  assert.deepEqual(Object.values(far.opts.range), [45]);
});

test("a nameplate and a marker keep their studs size when a repair shortens their range", () => {
  for (const [fn, spec] of [[compileNameplate, COMPONENTS.Nameplate.example], [compileMarker, { use: "Marker", adornee: "Workspace.Shop", label: "EXIT" }]]) {
    const theme = loadTheme("candy-night");
    const n = validate(spec, theme).nodes[0];
    const target = fn === compileNameplate ? npc(0) : shopAt;
    const plain = fn(n, target, makeKit(theme)), cut = fn(n, target, makeKit(theme, { range: { [n.at]: 40 } }));
    assert.equal(cut.nodes[0].props.MaxDistance, 40);
    assert.deepEqual(cut.nodes[0].props.Size, plain.nodes[0].props.Size);
  }
});

// Fix round 3, step 6 (H02, blind spot "world GUIs visible at 12 and 40 studs"): checkWorld judged only what is drawn, so a
// tag cut to 10 studs passed. A billboard must show from 12 and from 40 studs. (A sign's range stays 4 x its read distance:
// the plugin judges a sign's text at a quarter of its MaxDistance, so a longer one needs a plugin change.)
test("checkWorld: a Nameplate with MaxDistance 30 is world_hidden ('not shown from 40 studs'); at 40 it is clean", () => {
  const plate = (maxDistance) => ({ path: "W.A.Tag", class: "BillboardGui", kind: "Nameplate", anchor: [0, 6.5, 0], studs: [3, 1], sizeOffset: [0, 0], maxDistance, far: maxDistance, alwaysOnTop: false, texts: [] });
  const hidden = checkWorld([plate(30)]);
  assert.deepEqual(hidden.map((i) => [i.code, i.path]), [["world_hidden", "W.A.Tag"]]);
  assert.match(hidden[0].detail, /^not shown from 40 studs \(MaxDistance 30\)/);
  assert.deepEqual(checkWorld([plate(40)]), []);
});

test("checkWorld: a billboard raised so far it is off the top of a 640x360 screen from a 12-stud camera aimed at its target is world_hidden", () => {
  const plate = (sy) => ({ path: "W.A.Tag", class: "BillboardGui", kind: "Nameplate", anchor: [0, 6.5, 0], studs: [3, 1], sizeOffset: [0, sy], maxDistance: 80, far: 80, alwaysOnTop: false, texts: [] });
  assert.deepEqual(checkWorld([plate(3)]), []);
  const off = checkWorld([plate(12)]);
  assert.deepEqual(off.map((i) => i.code), ["world_hidden"]);
  assert.match(off[0].detail, /off the screen from 12 studs/);
});

// Fix round 3, step 13 (H12, held-out): a sign took 8 lines and read from 6 studs at the nearest, so ten night rules were
// refused ("use fewer lines") and the models cut five of them or split them over Front and Back, with left_out empty.
// Signs take 12 lines and read from 4 studs at the nearest; lines that still don't fit are left out and named.
const RULES12 = ["Lock the front gate", "Keep every lamp on", "Never run in halls", "Ignore all knocking", "Count the mannequins", "Stay out of Room 9", "Keep your eyes down", "Never answer phones", "Do not feed the dogs", "Leave before 6 AM", "Sign the night log", "Wake the next guard"];

test("H12 (ten rules, after-hours, NoticeBoard 6 x 4 studs, Front): every line is drawn, in two columns, read from 4 studs or more, and checkView is clean", () => {
  const spec = H12_target2_b0.spec[0];
  const out = compile(compileSign, spec, BENCH["Workspace.Bench.NoticeBoard"], H12_target2_b0.theme);
  assert.deepEqual([out.kit.errors, out.kit.leftOut], [[], []]);
  assert.deepEqual(tag(out, "Sign/Line").map((n) => n.props.Text), spec.lines);
  assert.equal(tag(out, "Sign/Column").length, 2);
  assert.ok(out.world.far >= 4, `read from ${out.world.far}`);
  assert.deepEqual([inside(out), checkWorld([out.world])], [[], []]);
});

test("12 lines validate; 13 is an error naming 12", () => {
  const AH = loadTheme("after-hours");
  const sign = (n) => ({ use: "Sign", adornee: "Workspace.Board", title: "Rules", lines: Array.from({ length: n }, (_, i) => `Rule ${i + 1}`) });
  assert.deepEqual(validate([sign(12)], AH).errors, []);
  const errs = validate([sign(13)], AH).errors;
  assert.equal(errs.length, 1);
  assert.match(`${errs[0].problem} ${errs[0].fix}`, /the most is 12.*at most 12 lines/);
});

test("lines that don't fit even from 4 studs in two columns: the first that fit are drawn, the rest are in left_out by their text, and the build has no error", () => {
  for (const th of THEMES) {
    const out = compile(compileSign, { use: "Sign", adornee: "Workspace.Board", title: "Night Rules", lines: RULES12 }, board([6, 2, 0.5]), th);
    assert.deepEqual(out.kit.errors, [], th);
    const drawn = tag(out, "Sign/Line").map((n) => n.props.Text);
    assert.ok(drawn.length >= 1 && drawn.length < RULES12.length, `${th}: ${drawn.length} drawn`);
    assert.deepEqual(drawn, RULES12.slice(0, drawn.length), th);
    const dropped = RULES12.slice(drawn.length);
    assert.deepEqual(out.kit.leftOut, [{ what: `lines ${dropped.map((s) => `"${s}"`).join(", ")}`, why: "they don't fit the Front face" }], th);
    assert.ok(out.world.far >= 4 && out.world.far < 6, `${th}: read from ${out.world.far}`);
    assert.deepEqual([inside(out), checkWorld([out.world])], [[], []], th);
  }
});

// Fix round 3, step 14 (H08, H02, held-out): a Marker is sized in studs for a 25-stud read and grew without limit nearer:
// H08's EXIT was 364 x 218 px from 12 studs on 1920x1080, H02's "!" about 330 px wide. Its Chip now stops at 3 x its
// 640x360 read size in px (1080 / 360: on 1080p never bigger than at its read distance).
const HD = { w: 1920, h: 1080 };
const camHD = (g, d) => ({ pos: [g.anchor[0], g.anchor[1], g.anchor[2] + d], look: g.anchor, fov: 70, ...HD });

test("a Marker's Chip is centred in the billboard and stops at 3 x its 640x360 read size in px (UISizeConstraint)", () => {
  for (const th of THEMES) {
    const out = compile(compileMarker, COMPONENTS.Marker.example, shopAt, th);
    const [W, H] = out.world.canvas;
    const chip = out.nodes.find((n) => n.attrs?.GaxiaKit === "Marker/Chip");
    assert.deepEqual([chip.props.AnchorPoint, chip.props.Position, chip.props.Size], [[0.5, 0.5], [0.5, 0, 0.5, 0], [1, 0, 1, 0]], th);
    const cap = out.nodes.find((n) => n.parent === chip.id && n.class === "UISizeConstraint");
    assert.deepEqual(cap?.props.MaxSize, [3 * W, 3 * H], th);
    assert.deepEqual(out.world.capPx, [3 * W, 3 * H], th);
    assert.deepEqual([inside(out), checkWorld([out.world])], [[], []], th);
  }
});

test("H08's EXIT marker (Portal, after-hours) seen from 12 studs on 1920x1080 is within 20% x 20% of the screen, and no bigger than from its 25-stud read distance", () => {
  const th = loadTheme(H08_target1_b0.theme), v = validate(H08_target1_b0.spec, th);
  assert.deepEqual(v.errors, []);
  const { roots, kit } = compileAll(v.nodes, th, { targets: new Map(Object.entries(BENCH)) });
  assert.deepEqual(kit.errors, []);
  const exit = roots.find((r) => r.world?.path.startsWith("Workspace.Bench.Portal")).world;
  const r = screenRect(exit, camHD(exit, 12));
  assert.ok(r.r - r.l <= 0.2 * HD.w && r.b - r.t <= 0.2 * HD.h, `${(r.r - r.l).toFixed(0)} x ${(r.b - r.t).toFixed(0)} px`);
  // On the kit's HEAD before this step it was 281 x 206 px from 12 studs (the held-out run's kit: 364 x 218), 135 x 99 from 25.
  const far = screenRect(exit, camHD(exit, WORLD.range.Marker * WORLD.read));
  assert.ok(r.r - r.l <= far.r - far.l + 1e-6 && r.b - r.t <= far.b - far.t + 1e-6, `${(r.r - r.l).toFixed(0)} x ${(r.b - r.t).toFixed(0)} px from 12 studs, ${(far.r - far.l).toFixed(0)} x ${(far.b - far.t).toFixed(0)} from 25`);
  assert.deepEqual(checkWorld(roots.map((x) => x.world), { close: true }), []);
});

test("checkWorld: a studs Marker without a cap is world_close from 12 studs on 1920x1080; with the cap it is clean", () => {
  // H02's "!" (candy-night): 294 x 294 px from 12 studs on 1920x1080 without the cap.
  const out = compile(compileMarker, { use: "Marker", adornee: "Workspace.Shop", icon: "!" }, shopAt, "candy-night");
  const { capPx, ...bare } = out.world;
  assert.ok(capPx);
  const found = checkWorld([bare], { close: true });
  assert.deepEqual(found.map((i) => i.code), ["world_close"]);
  assert.match(found[0].detail, /from 12 studs on 1920x1080/);
  assert.deepEqual(checkWorld([out.world], { close: true }), []);
  // Studio's descriptors don't report the cap, so live checks leave the rule out.
  assert.deepEqual(checkWorld([bare]), []);
});

// Fix round 3, step 6b (owner 2026-10-12: plugin fix approved): a sign showed out to 4 x its read distance only, because the
// plugin judged a SurfaceGui's text at a quarter of its MaxDistance, so H12's notice board (read from 4-8 studs) was gone
// at 16-32 studs. The kit now writes the read distance on the sign (GaxiaKit_ReadDistance), the plugin judges the text
// there, and a sign shows out to at least 60 studs; world_hidden holds signs to 40 studs as it does billboards.
const NOTICE_BOARD = BENCH["Workspace.Bench.NoticeBoard"];

test("6b: a sign writes GaxiaKit_ReadDistance (the distance its text reads at) and shows out to at least 60 studs (H12: was 16-32)", () => {
  for (const h of [H12_target2_b0, H12_target1_b0]) {
    const out = compile(compileSign, h.spec[0], NOTICE_BOARD, h.theme);
    assert.deepEqual(out.kit.errors, []);
    const root = out.nodes[0];
    assert.equal(root.attrs.GaxiaKit_ReadDistance, out.world.far);
    assert.ok(out.world.far <= 8, `reads from ${out.world.far}`);
    assert.equal(root.props.MaxDistance, 60);
    assert.equal(out.world.maxDistance, 60);
  }
  // A far read keeps 4 x its read distance when that is more (the catalog example reads from 16 studs: 64).
  const far = compile(compileSign, { use: "Sign", adornee: "Workspace.Board", title: "Exit", read_distance: 20 }, board(), "after-hours");
  assert.deepEqual([far.nodes[0].props.MaxDistance, far.nodes[0].attrs.GaxiaKit_ReadDistance], [80, 20]);
});

test("6b: world_hidden holds signs too: MaxDistance 24 is 'not shown from 40 studs'; 40 and 0 (no limit) are clean", () => {
  const sign = (maxDistance) => ({ path: "W.S", class: "SurfaceGui", kind: "Sign", anchor: [0, 0, -0.5], normal: [0, 0, -1], corners: [[-4, -2, -0.5], [4, -2, -0.5], [4, 2, -0.5], [-4, 2, -0.5]], maxDistance, far: 6, texts: [] });
  const hidden = checkWorld([sign(24)]);
  assert.deepEqual(hidden.map((i) => [i.code, i.path]), [["world_hidden", "W.S"]]);
  assert.match(hidden[0].detail, /^not shown from 40 studs \(MaxDistance 24\)/);
  assert.deepEqual(checkWorld([sign(40)]), []);
  assert.deepEqual(checkWorld([sign(0)]), []);
});

test("6b: H12 built through a Studio that judges a sign's text at its GaxiaKit_ReadDistance PASSes; Studio reports MaxDistance 60 and far = the read distance, and checkWorld is clean", async () => {
  for (const h of [H12_target2_b0, H12_target1_b0]) {
    const studio = new FakeStudio({ targets: BENCH });
    const r = await runUikit("build", { spec: h.spec, theme: h.theme }, { send: studio.send, log: () => {} });
    assert.equal(r.status, "PASS", JSON.stringify(r));
    const live = (await studio.send("kit_check", { paths: r.made })).world;
    assert.equal(live.length, 1);
    assert.equal(live[0].maxDistance, 60);
    assert.ok(live[0].far <= 8, `far ${live[0].far}`);
    assert.deepEqual(checkWorld(live), []);
  }
});
