// Kit-only checks: rules Studio's lint can't see (it lints one ScreenGui at a time), judged on the build's compiled roots.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTheme } from "../lib/uikit/theme.mjs";
import { validate } from "../lib/uikit/validate.mjs";
import { compile } from "../lib/uikit/compile.mjs";
import { checkScreenRoots, SCREENS } from "../lib/uikit/verify.mjs";
import { runUikit } from "../lib/uikit/index.mjs";
import { FakeStudio } from "./uikit-fake-studio.mjs";
import { H11_target1_b2 } from "./uikit-heldout-specs.mjs";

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
