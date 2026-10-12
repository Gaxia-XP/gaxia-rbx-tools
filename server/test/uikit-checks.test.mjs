// Kit-only checks: rules Studio's lint can't see (it lints one ScreenGui at a time), judged on the build's compiled roots.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTheme } from "../lib/uikit/theme.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { compile } from "../lib/uikit/compile.mjs";
import { checkScreenRoots, SCREENS } from "../lib/uikit/verify.mjs";
import { runUikit, resetSession } from "../lib/uikit/index.mjs";
import { FakeStudio } from "./uikit-fake-studio.mjs";
import { BENCH, H05_target1_b0, H05_target1_b1, H11_target1_b0, H11_target1_b1, H11_target1_b2, H12_target2_b0, H12_target2_b2 } from "./uikit-heldout-specs.mjs";

const rootsOf = ({ theme, spec }) => {
  const th = loadTheme(theme);
  const v = validate(spec, th);
  assert.deepEqual(v.errors, []);
  return compile(v.nodes, th).roots;
};
const run = (studio, a) => runUikit("build", a, { send: studio.send, log: () => {} });

// H11 (held-out, fix round 3): an "Actions" window was built over the pet grid and the reply said PASS.
test("two Panels of one build whose windows cover each other report window_overlap on every screen", () => {
  const roots = rootsOf(H11_target1_b2).map((r) => {
    // Both windows centred, as every Panel was before side panels: the overlap this check exists for.
    if (r.kind !== "screen" || r.name === "HUD") return r;
    const nodes = r.nodes.map((n) => (n.attrs.GaxiaKit === "Panel/Panel" ? { ...n, props: { ...n.props, AnchorPoint: [0.5, 0.5], Position: [0.5, 0, 0.5, 0] } } : n));
    return { ...r, nodes };
  });
  const found = checkScreenRoots(roots);
  assert.equal(found.length, 1, JSON.stringify(found));
  const [f] = found;
  assert.equal(f.code, "window_overlap");
  assert.equal(f.path, "StarterGui.Actions");
  assert.match(f.detail, /StarterGui\.Inventory/);
  assert.deepEqual(f.screens, SCREENS.map((s) => s.name));
});

// Step 1 made this build NEEDS (the Actions window covered the grid); since step 2 the second Panel is a side panel.
test("the H11 build whose windows overlapped now PASSes with the two windows side by side", async () => {
  const studio = new FakeStudio({ theme: "candy-night" });
  const r = await run(studio, { spec: H11_target1_b2.spec, theme: "candy-night" });
  // Studio (the fake) lints each ScreenGui alone: it saw nothing wrong either way.
  const live = await studio.send("kit_check", { paths: r.made });
  assert.deepEqual(live.screen, []);
  assert.deepEqual(r.made, ["StarterGui.Inventory", "StarterGui.Actions"]);
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.deepEqual(checkScreenRoots([...studio.built.entries()].map(([path, x]) => ({ kind: "screen", path, nodes: x.nodes }))), []);
});

test("a Panel over the HUD is not an overlap", () => {
  const roots = rootsOf({ theme: "candy-night", spec: [
    { use: "Panel", name: "Menu", title: "Paused", size: "large", content: [{ use: "Text", text: "Take a break" }] },
    { use: "Bar", label: "HP", kind: "health", value: 0.8, zone: "top-left" },
    { use: "Text", text: "Wave 3", role: "title", zone: "top-center" },
  ] });
  assert.deepEqual(roots.map((r) => r.name), ["Menu", "HUD"]);
  assert.deepEqual(checkScreenRoots(roots), []);
});

// Fix round 3, step 6: a world GUI that doesn't show from 40 studs is a finding of uikit check too.
test("uikit check on a world GUI with MaxDistance 10 replies NEEDS world_hidden", async () => {
  const tag = { path: "Workspace.Guard.Head.Tag", class: "BillboardGui", kind: "Nameplate", anchor: [0, 7, 0], studs: [3, 1], sizeOffset: [0, 0], maxDistance: 10, far: 10, alwaysOnTop: false, texts: [], input: { has: false } };
  const studio = new FakeStudio({ others: [tag] });
  const r = await runUikit("check", { path: "Workspace.Guard.Head.Tag" }, { send: studio.send });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["world_hidden", "Workspace.Guard.Head.Tag"]]);
  assert.match(r.issues[0].next, /MaxDistance to at least 40/);
});

// Fix round 3, step 11 (blind spot "content cut by a scroll window"): H09's hidden REVIVE, H01's 2 of 8, H03's 28 of 30 and
// H11's 6 of 8 all passed: nothing under a ScrollingFrame's window was judged. Hand-built trees, laid out at 1920x1080.
import { checkScrollWindows } from "../lib/uikit/verify.mjs";
import { predict } from "../lib/uikit/index.mjs";
import { reply } from "../lib/uikit/report.mjs";

const HD = SCREENS.find((s) => s.name === "desktop_hd");
/**
 * A ScreenGui whose body is a ScrollingFrame window 595 px tall from y 319 at 1080p; kids: [name, class, top px, height px,
 * tag?, parent?]. Frames are clear but a grid card (a filled box); the rest are drawn.
 */
function shape(kids) {
  const node = (id, parent, cls, props, tag) => ({ id, parent, class: cls, name: id.split(".").at(-1), props, attrs: tag ? { GaxiaKit: tag } : {} });
  const nodes = [
    node("Shape", null, "ScreenGui", {}),
    node("Shape.Screen", "Shape", "Frame", { Size: [1, 0, 1, 0], BackgroundTransparency: 1 }),
    node("Shape.Screen.Body", "Shape.Screen", "ScrollingFrame", { Position: [0, 660, 0, 319], Size: [0, 600, 0, 595], CanvasSize: [0, 0, 0, 1200], AutomaticCanvasSize: "None", BackgroundTransparency: 1 }),
  ];
  for (const [name, cls, top, h, tag, parent = "Shape.Screen.Body"] of kids) {
    const y = parent === "Shape.Screen.Body" ? top - 319 : 0;
    nodes.push(node(`${parent}.${name}`, parent, cls, { Position: [0, 0, 0, y], Size: [0, 600, 0, h], BackgroundTransparency: cls === "Frame" && tag !== "ItemGrid/Card" ? 1 : 0, ...(cls === "Frame" ? {} : { Text: name }) }, tag));
  }
  return [{ kind: "screen", container: "StarterGui", path: "StarterGui.Shape", name: "Shape", nodes }];
}
const found = (roots) => checkScrollWindows(roots, [HD]).map((i) => [i.code, i.path]).sort();

test("a TextButton under a ScrollingFrame, wholly or partly below the window at scroll 0, and not part of a repeated item (ItemGrid card, ledger row, ListRow), is scroll_hidden", () => {
  const roots = shape([
    ["Stats", "TextLabel", 330, 120],
    ["Spectate", "TextButton", 500, 120], // whole in the window (319-914)
    ["Lobby", "TextButton", 848, 132], // cut by the window's bottom
    ["Revive", "TextButton", 1015, 132], // wholly under it
    ["Quest", "Frame", 1200, 60, "ListRow/Row"], // a ListRow's action: a repeated item, it scrolls by design
    ["Claim", "TextButton", 0, 44, "ListRow/Action", "Shape.Screen.Body.Quest"],
  ]);
  assert.deepEqual(found(roots), [["scroll_hidden", "StarterGui.Shape.Screen.Body.Lobby"], ["scroll_hidden", "StarterGui.Shape.Screen.Body.Revive"]]);
  // A window of Buttons only is a menu that scrolls: its Buttons are its items.
  assert.deepEqual(found(shape([["Play", "TextButton", 330, 120], ["Options", "TextButton", 848, 132], ["Quit", "TextButton", 1015, 132]])), []);
});

test("a grid card or ledger row cut by the window's edge (part shown) is cut_item; one wholly below is fine (it scrolls)", () => {
  const roots = shape([
    ["CardA", "Frame", 700, 150, "ItemGrid/Card"], // whole
    ["CardB", "Frame", 860, 150, "ItemGrid/Card"], // cut
    ["CardC", "Frame", 1030, 150, "ItemGrid/Card"], // wholly under the window
    ["RowA", "Frame", 890, 50, "ItemGrid/Row"], // cut: its tape shows in part
    ["Buy", "TextButton", 0, 50, "ItemGrid/Buy", "Shape.Screen.Body.RowA"],
    ["RowB", "Frame", 905, 50, "ItemGrid/Row"], // cut, but what shows is a clear sliver: its text sits lower
    ["Name", "TextLabel", 0, 30, "ItemGrid/Name", "Shape.Screen.Body.RowB"],
  ]);
  const name = roots[0].nodes.find((n) => n.name === "Name");
  Object.assign(name.props, { Position: [0, 0, 0, 15], BackgroundTransparency: 1 });
  assert.deepEqual(found(roots), [["cut_item", "StarterGui.Shape.Screen.Body.CardB"], ["cut_item", "StarterGui.Shape.Screen.Body.RowA"]]);
  // A window that fills a page (A2 §2: After Hours' ledger well) takes the rest: its part row is the scroll cue.
  const body = roots[0].nodes.find((n) => n.name === "Body");
  roots[0].nodes.push({ id: "Shape.Screen.Body.Flex", parent: body.id, class: "UIFlexItem", name: "Flex", props: { FlexMode: "Fill" }, attrs: {} });
  assert.deepEqual(found(roots), []);
});

test("a build whose tree has H09's shape replies NEEDS with scroll_hidden", () => {
  // As 23780c3 laid H09 out at 1080p: the body window 319-914 px, LOBBY 848-980 (cut), REVIVE 1015-1147 (hidden).
  const roots = shape([["NightReached", "TextLabel", 319, 120], ["Lobby", "TextButton", 848, 132], ["Revive", "TextButton", 1015, 132]]);
  const kitOnly = predict(roots).filter((i) => ["scroll_hidden", "cut_item"].includes(i.code));
  assert.deepEqual(kitOnly.map((i) => i.path).sort(), ["StarterGui.Shape.Screen.Body.Lobby", "StarterGui.Shape.Screen.Body.Revive"]);
  assert.ok(kitOnly.every((i) => i.screens.includes("desktop_hd")), JSON.stringify(kitOnly));
  const r = reply({ made: ["StarterGui.Shape"], issues: kitOnly });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => i.code), ["scroll_hidden", "scroll_hidden"]);
  assert.match(r.issues[0].next, /out of the scrolling content/);
});

test("a build whose Button the scrolling body's window cuts in half (Studio's lint is clean) replies NEEDS with scroll_hidden", async () => {
  const rows = (k, from) => Array.from({ length: k }, (_, i) => ({ use: "ListRow", title: `Quest ${from + i}`, value: "0/5" }));
  const spec = [{ use: "Panel", name: "Quests", title: "Quests", content: [...rows(4, 1), { use: "Button", label: "Claim all" }, ...rows(1, 5)] }];
  const studio = new FakeStudio({ theme: "candy-night" });
  const r = await run(studio, { spec, theme: "candy-night" });
  const live = await studio.send("kit_check", { paths: r.made });
  assert.deepEqual(live.screen, []);
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["scroll_hidden", "StarterGui.Quests.Screen.Panel.Body.ClaimAllButton"]]);
  assert.match(r.issues[0].say, /cut by Body's window/);
  assert.deepEqual(r.issues[0].screens, SCREENS.map((s) => s.name));
});

test("no catalog example, and no held-out build that compiles, earns scroll_hidden or cut_item in any theme", async () => {
  const { describeCatalog } = await import("../lib/uikit/catalog.mjs");
  const H = await import("./uikit-heldout-specs.mjs");
  for (const th of ["after-hours", "candy-night", "gacha-gold"]) {
    const theme = loadTheme(th);
    const specs = Object.fromEntries(describeCatalog(theme).components.map((c) => [c.use, [c.example]]));
    for (const [k, x] of Object.entries(H)) if (x.spec) specs[k] = x.spec;
    for (const [k, spec] of Object.entries(specs)) {
      const v = validate(spec, theme);
      if (v.errors.length) continue;
      const { roots, kit } = compile(v.nodes, theme, { targets: new Map(Object.entries(H.BENCH)) });
      if (kit.errors.length) continue;
      assert.deepEqual(checkScrollWindows(roots).map((i) => `${i.code} ${i.path} [${i.screens}]`), [], `${th} ${k}`);
    }
  }
});

// Fix round 3, step 18 (blind spot "the request overridden silently"): H12's rules dropped, H05's items moved out of
// top-left and H11's lost Sell all reached the user as success. The reply now names what a rebuild dropped or moved since
// the last build of the same root in this server process (refused builds included).
const DROPPED = "dropped since the last build";

test("H12: a 10-line build, then a 5-line build: left_out names the 5 lines dropped since the last build; a refused 13-line build counts too", async () => {
  resetSession();
  const studio = new FakeStudio({ targets: BENCH });
  const ten = await run(studio, { spec: H12_target2_b0.spec, theme: "after-hours" });
  assert.equal(ten.status, "PASS", JSON.stringify(ten.issues));
  const five = await run(studio, { spec: H12_target2_b2.spec, replace: true });
  assert.equal(five.status, "PASS", JSON.stringify(five.issues));
  const gone = H12_target2_b0.spec[0].lines.filter((s) => !H12_target2_b2.spec[0].lines.includes(s));
  assert.equal(gone.length, 5);
  assert.deepEqual(five.left_out, [{ what: `lines ${gone.map((s) => `"${s}"`).join(", ")} from Sign on Workspace.Bench.NoticeBoard`, why: DROPPED }]);
  assert.match(five.tell_user, /left out lines "Count the mannequins"/);
  resetSession();
  const thirteen = { ...H12_target2_b0.spec[0], lines: [...H12_target2_b0.spec[0].lines, "Sign the night log", "Wake the next guard", "Lock up at dawn"] };
  const refused = await run(studio, { spec: [thirteen], theme: "after-hours" });
  assert.deepEqual(refused.issues.map((i) => i.code), ["spec_error"]);
  const after = await run(studio, { spec: H12_target2_b2.spec, replace: true });
  assert.equal(after.left_out.length, 1);
  assert.match(after.left_out[0].what, /^lines "Count the mannequins", .*"Lock up at dawn" from Sign/);
});

test("H05: an item moved from top-left to top-right since the last build is named in fixed", async () => {
  resetSession();
  const studio = new FakeStudio();
  await run(studio, { spec: H05_target1_b0.spec, theme: "after-hours" });
  const r = await run(studio, { spec: H05_target1_b1.spec, theme: "after-hours" });
  for (const what of ['Text "02:14 AM"', 'Text "KEYS 2 / 5"', 'Button "MAP"']) {
    assert.ok(r.fixed.includes(`${what} moved from top-left to top-right since the last build`), `${what}: ${JSON.stringify(r.fixed)}`);
  }
  assert.ok(!r.fixed.some((f) => /HEALTH/.test(f)), JSON.stringify(r.fixed));
});

test("an item removed from an ItemGrid since the last build is in left_out; a build with nothing removed adds nothing", async () => {
  resetSession();
  const shop = (items) => ({ use: "Panel", name: "Shop", title: "Armory", content: [{ use: "ItemGrid", items: items.map((name) => ({ name, price: 10, currency: "Coins" })) }, { use: "Group", content: [{ use: "Button", label: "Sell All", style: "danger" }] }] });
  const studio = new FakeStudio({ theme: "candy-night" });
  await run(studio, { spec: shop(["Sword", "Shield", "Bow"]) });
  const same = await run(studio, { spec: shop(["Sword", "Shield", "Bow"]), replace: true });
  assert.equal(same.status, "PASS", JSON.stringify(same.issues));
  assert.deepEqual(same.left_out, []);
  assert.ok(!same.fixed.some((f) => /since the last build/.test(f)), JSON.stringify(same.fixed));
  const less = await run(studio, { spec: { ...shop(["Sword", "Bow"]), content: [shop(["Sword", "Bow"]).content[0]] }, replace: true });
  assert.equal(less.status, "PASS", JSON.stringify(less.issues));
  assert.deepEqual(less.left_out, [{ what: 'items "Shield" from Shop', why: DROPPED }, { what: 'buttons "Sell All" from Shop', why: DROPPED }]);
});

test("H11: Buttons moved to a second Panel since the last build are named in fixed, not left out; a refused build in between keeps the last built spec as the baseline, and moves are named only once something is built", async () => {
  resetSession();
  const studio = new FakeStudio({ targets: BENCH });
  const first = await run(studio, { spec: H11_target1_b0.spec, theme: "candy-night" });
  assert.equal(first.status, "PASS", JSON.stringify(first.issues));
  const refused = await run(studio, { spec: H11_target1_b1.spec, theme: "candy-night", replace: true });
  assert.deepEqual(refused.issues.map((i) => i.code), ["spec_error"]);
  assert.ok(!refused.fixed.some((f) => /since the last build/.test(f)), JSON.stringify(refused.fixed));
  const r = await run(studio, { spec: H11_target1_b2.spec, theme: "candy-night", replace: true });
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  for (const b of ["Equip Best", "Sell All"]) assert.ok(r.fixed.includes(`Button "${b}" moved from Inventory to Actions since the last build`), JSON.stringify(r.fixed));
  assert.ok(!r.left_out.some((l) => /since the last build/.test(l.why)), JSON.stringify(r.left_out));
});
