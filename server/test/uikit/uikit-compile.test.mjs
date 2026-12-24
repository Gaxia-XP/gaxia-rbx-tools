import { test } from "node:test";
import assert from "node:assert/strict";
import { compile, mergeHud, buildOps } from "../../lib/uikit/compile.mjs";
import { loadTheme } from "../../lib/uikit/theme.mjs";
import { validate } from "../../lib/uikit/validate.mjs";
import { checkScreenRoot } from "../../lib/uikit/verify.mjs";
import { checkWorld } from "../../lib/uikit/world.mjs";
import { itemName } from "../../lib/uikit/components/hud.mjs";

const AH = loadTheme("after-hours");
const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const TARGETS = new Map([
  ["Workspace.Guard", { path: "Workspace.Guard", found: true, class: "Model", isPart: false, attach: "Workspace.Guard.Head", pos: [0, 4.5, 0], rot: I, size: [2, 1, 1], top: 5, parts: ["Head", "Torso"] }],
  ["Workspace.Board", { path: "Workspace.Board", found: true, class: "Part", isPart: true, attach: "Workspace.Board", pos: [20, 2, 0], rot: I, size: [8, 4, 1], top: 4 }],
  ["Workspace.Shop", { path: "Workspace.Shop", found: true, class: "Model", isPart: false, attach: "Workspace.Shop.Counter", pos: [-20, 1, 0], rot: I, size: [6, 2, 2], top: 6, parts: ["Counter"] }],
  ["Workspace.Gaurd", { path: "Workspace.Gaurd", found: false, near: ["Guard", "Gate"] }],
]);
const valid = (spec) => {
  const v = validate(spec, AH);
  assert.deepEqual(v.errors, []);
  return v.nodes;
};

const MIXED = [
  { use: "Panel", name: "Shop", title: "Armory", content: [{ use: "ItemGrid", items: [{ name: "Iron Sword", price: 120, currency: "Coins" }] }] },
  { use: "Bar", label: "HP", kind: "health", value: 0.8, zone: "top-left" },
  { use: "Text", text: "Wave 3", role: "title", zone: "top-center" },
  { use: "Nameplate", adornee: "Workspace.Guard", title: "Guard", subtitle: "Lv 12", health: 0.75 },
  { use: "Marker", adornee: "Workspace.Shop", label: "SHOP", icon: "!" },
  { use: "Sign", adornee: "Workspace.Board", title: "Rules", lines: ["No running", "Be kind"] },
];

test("a mixed spec makes a Panel ScreenGui, the HUD, and world GUIs in the parts kit_probe chose", () => {
  const { roots, kit } = compile(valid(MIXED), AH, { targets: TARGETS });
  assert.deepEqual(kit.errors, []);
  assert.deepEqual(roots.map((r) => r.path), ["StarterGui.Shop", "StarterGui.HUD", "Workspace.Guard.Head.Nameplate", "Workspace.Shop.Counter.Marker", "Workspace.Board.Sign"]);
  assert.deepEqual(roots.map((r) => r.replace), [false, "if-unedited", false, false, false]);
  for (const r of roots.filter((x) => x.kind === "screen")) assert.deepEqual(checkScreenRoot(r.nodes), [], r.path);
  assert.deepEqual(checkWorld(roots.filter((x) => x.world).map((x) => x.world)), []);
});

test("buildOps sends each root's container, name, replace mode and literal nodes, plus the theme", () => {
  const { roots } = compile(valid(MIXED.slice(0, 2)), AH, { targets: TARGETS, replace: true });
  const ops = buildOps(roots, AH);
  assert.equal(ops.theme, "after-hours");
  assert.deepEqual(ops.roots.map((r) => [r.container, r.name, r.replace]), [["StarterGui", "Shop", true], ["StarterGui", "HUD", true]]);
  const n = ops.roots[0].nodes[0];
  assert.deepEqual(Object.keys(n), ["id", "parent", "class", "name", "props", "attrs"]);
  assert.equal(n.parent, null);
  assert.ok(JSON.stringify(ops).length < 200000);
});

test("buildOps writes each root's node list on it (GaxiaKit_Nodes), so a kit instance deleted by hand can be found", () => {
  const { roots } = compile(valid(MIXED), AH, { targets: TARGETS });
  const ops = buildOps(roots, AH);
  ops.roots.forEach((r, i) => {
    const rels = roots[i].nodes.slice(1).map((n) => n.id.slice(r.name.length + 1));
    assert.equal(r.nodes[0].attrs.GaxiaKit_Nodes, rels.join("\n"), r.name);
    assert.ok(r.nodes.slice(1).every((n) => n.attrs.GaxiaKit_Nodes === undefined), r.name);
  });
});

test("HUD items merge with the HUD already built: the same name replaces in place, new ones go last", () => {
  const existing = valid([{ use: "Bar", label: "HP", kind: "health", value: 1 }, { use: "Text", text: "Coins 0", zone: "top-right" }]);
  const added = valid([{ use: "Bar", label: "HP", kind: "health", value: 0.5 }, { use: "Button", label: "Shop", zone: "right" }]);
  const merged = mergeHud(existing, added);
  assert.deepEqual(merged.map(itemName), ["HPBar", "Coins0Label", "ShopButton"]);
  assert.equal(merged[0].value, 0.5);
  const { roots, kit } = compile(added, AH, { hud: existing });
  assert.deepEqual(kit.errors, []);
  assert.deepEqual(JSON.parse(roots[0].nodes[0].attrs.GaxiaKit_Spec).map((s) => s.use), ["Bar", "Text", "Button"]);
});

test("errors: a missing adornee names what is near, a Sign on a model names its parts, nothing is made twice", () => {
  const missing = compile(valid([{ use: "Nameplate", adornee: "Workspace.Gaurd", title: "Guard" }]), AH, { targets: TARGETS });
  assert.deepEqual(missing.kit.errors, [{ at: "spec[0].adornee", problem: "Workspace.Gaurd doesn't exist", fix: "use one of: Guard, Gate" }]);
  assert.equal(missing.roots.length, 0);
  const model = compile(valid([{ use: "Sign", adornee: "Workspace.Guard", title: "Hi" }]), AH, { targets: TARGETS });
  assert.equal(model.kit.errors[0].fix, "use one of its parts: Workspace.Guard.Head, Workspace.Guard.Torso");
  const twice = compile(valid([{ use: "Panel", name: "Shop", title: "A" }, { use: "Panel", name: "Shop", title: "B" }]), AH);
  assert.match(twice.kit.errors[0]?.problem ?? "", /^StarterGui\.Shop would be made twice \(also by spec\[0\]\)$/);
  const hudTwice = compile(valid([{ use: "Button", label: "Go" }, { use: "Button", label: "Go", zone: "right" }]), AH);
  assert.match(hudTwice.kit.errors[0]?.problem ?? "", /^two HUD items are named GoButton/);
});

test("a Model with no parts is an error that says so and how to fix it", () => {
  const targets = new Map([["Workspace.Statue", { path: "Workspace.Statue", found: true, class: "Model", isPart: false, parts: [] }]]);
  const { kit, roots } = compile(valid([{ use: "Nameplate", adornee: "Workspace.Statue", title: "Statue" }]), AH, { targets });
  assert.equal(roots.length, 0);
  assert.deepEqual(kit.errors, [{ at: "spec[0].adornee", problem: "Workspace.Statue is a Model with no parts", fix: "add a part to it (a Head for a character), or use another Model or part" }]);
});

test("an adornee that is neither a Model nor a part is an error naming its class", () => {
  const targets = new Map([["Workspace.Props", { path: "Workspace.Props", found: true, class: "Folder", isPart: false, parts: [] }]]);
  const { kit, roots } = compile(valid([{ use: "Marker", adornee: "Workspace.Props", label: "HERE" }]), AH, { targets });
  assert.equal(roots.length, 0);
  assert.deepEqual(kit.errors, [{ at: "spec[0].adornee", problem: "Workspace.Props is a Folder; world GUIs go on a Model or a part", fix: "use a Model or a part inside Workspace.Props" }]);
});
