import { test } from "node:test";
import assert from "node:assert/strict";
import { runUikit, ROUNDS, resetSession } from "../lib/uikit/index.mjs";
import { MAX_ISSUES } from "../lib/uikit/report.mjs";
import { FakeStudio } from "./uikit-fake-studio.mjs";

const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const npc = (name, x) => ({ path: `Workspace.${name}`, found: true, class: "Model", isPart: false, attach: `Workspace.${name}.Head`, pos: [x, 4.5, 0], rot: I, size: [2, 1, 1], top: 5, parts: ["Head"] });
const TARGETS = {
  "Workspace.Guard": npc("Guard", 0),
  "Workspace.Board": { path: "Workspace.Board", found: true, class: "Part", isPart: true, attach: "Workspace.Board", pos: [30, 2, 0], rot: I, size: [8, 4, 1], top: 4 },
};
const SHOP = { use: "Panel", name: "Shop", title: "Armory", content: [{ use: "ItemGrid", items: [{ name: "Iron Sword", price: 120, currency: "Coins" }, { name: "Shield", price: 80, currency: "Coins" }, { name: "Bow", price: 95, currency: "Coins" }] }] };
const LIVE = {
  "Workspace.KitGuard": { path: "Workspace.KitGuard", found: true, class: "Model", isPart: false, attach: "Workspace.KitGuard.Head", pos: [0, 4.5, -10], rot: I, size: [2, 1, 1], top: 5, parts: ["HumanoidRootPart", "Head"] },
  "Workspace.KitCrate": { path: "Workspace.KitCrate", found: true, class: "Model", isPart: false, attach: "Workspace.KitCrate.Big", pos: [-12, 1.5, -10], rot: I, size: [3, 3, 3], top: 3, parts: ["Small", "Big"] },
  "Workspace.KitBoard": { path: "Workspace.KitBoard", found: true, class: "Part", isPart: true, attach: "Workspace.KitBoard", pos: [12, 2, -10], rot: I, size: [8, 4, 1], top: 4, parts: [] },
};
const LIVE_SPEC = [
  { use: "Panel", name: "Shop", title: "Armory", content: [
    { use: "Text", text: "Pick your gear", role: "body" },
    { use: "ItemGrid", items: [{ name: "Iron Sword", price: 120, currency: "Coins", badge: "New" }, { name: "Shield", price: 80, currency: "Coins" }, { name: "Bow", price: 95, currency: "Coins" }, { name: "Potion", price: 15, currency: "Coins" }] }] },
  { use: "Panel", name: "Menu", title: "Paused", size: "small", content: [
    { use: "Text", text: "Take a break", role: "caption" },
    { use: "Group", direction: "column", content: [{ use: "Button", label: "Resume", style: "primary" }, { use: "Button", label: "Quit", style: "secondary" }] }] },
  { use: "Bar", label: "HP", kind: "health", value: 0.8 },
  { use: "Button", label: "Shop", zone: "right" },
  { use: "Nameplate", adornee: "Workspace.KitGuard", title: "Guard" },
  { use: "Marker", adornee: "Workspace.KitCrate", label: "Loot" },
  { use: "Sign", adornee: "Workspace.KitBoard", title: "Rules", lines: ["Be kind", "No spawn camping"] },
];
const run = (studio, action, a) => runUikit(action, a, { send: studio.send, log: () => {} });
const cmds = (studio) => studio.calls.map((c) => c.cmd);

test("build: probe, build, check, then PASS with what was made and one sentence for the user", async () => {
  const studio = new FakeStudio({ theme: "after-hours", targets: TARGETS });
  const spec = [SHOP, { use: "Bar", label: "HP", kind: "health", value: 0.8 }, { use: "Nameplate", adornee: "Workspace.Guard", title: "Guard" }, { use: "Sign", adornee: "Workspace.Board", title: "Rules" }];
  const r = await run(studio, "build", { spec });
  assert.deepEqual(cmds(studio), ["kit_probe", "kit_build", "kit_check"]);
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.deepEqual(r.made, ["StarterGui.Shop", "StarterGui.HUD", "Workspace.Guard.Head.Nameplate", "Workspace.Board.Sign"]);
  assert.deepEqual([r.left_out, r.issues], [[], []]);
  assert.equal(r.tell_user, "Built Shop, HUD, Nameplate and Sign.");
  assert.deepEqual(studio.calls[0].p, { adornees: ["Workspace.Guard", "Workspace.Board"] });
  assert.equal(studio.calls[1].p.theme, "after-hours");
});

test("build: the first build in a place needs a theme; an invalid spec changes nothing", async () => {
  resetSession(); // no theme remembered from an earlier build in this process (fix round 3, step 17)
  const studio = new FakeStudio();
  const r = await run(studio, "build", { spec: SHOP });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["no_theme", "theme"]]);
  assert.match(r.issues[0].next, /^pass theme: after-hours or candy-night/);
  const bad = await run(studio, "build", { spec: { use: "Panel", name: "Shop", title: "x".repeat(30) }, theme: "after-hours" });
  assert.equal(bad.status, "NEEDS");
  assert.deepEqual(bad.issues.map((i) => [i.code, i.path]), [["spec_error", "spec.title"]]);
  assert.ok(bad.issues[0].example && bad.issues[0].next);
  assert.ok(!cmds(studio).includes("kit_build"));
});

test("build: items past 48 are left out and named, in the reply and in the sentence", async () => {
  resetSession(); // a new place: no "Shop" from an earlier test's build (fix round 3, step 18)
  const items = Array.from({ length: 51 }, (_, i) => ({ name: `Item ${i + 1}` })); // round 2, step 6: 48 kept (was 24)
  const r = await run(new FakeStudio({ theme: "candy-night" }), "build", { spec: { use: "Panel", name: "Shop", title: "Shop", content: [{ use: "ItemGrid", items }] } });
  assert.equal(r.status, "PASS");
  assert.deepEqual(r.left_out, [{ what: "items 49-51 (Item 49, Item 50, Item 51)", why: "an ItemGrid holds at most 48 items" }]);
  assert.equal(r.tell_user, "Built Shop; left out items 49-51 (Item 49, Item 50, Item 51).");
});

test("build: a sleeping display answers WAIT_SCREEN, not PASS and not a failure", async () => {
  const r = await run(new FakeStudio({ theme: "after-hours", asleep: true }), "build", { spec: SHOP });
  assert.equal(r.status, "WAIT_SCREEN");
  assert.deepEqual(r.made, ["StarterGui.Shop"]);
  assert.equal(r.tell_user, null);
  assert.match(r.next, /asleep/);
});

test("build: Studio's text_overflow on a card takes one ItemGrid column off and rebuilds in place", async () => {
  const overflow = [{ code: "text_overflow", path: "StarterGui.Shop.Screen.Panel.Body.ItemGrid.IronSword.Title", screens: ["phone_small"], detail: '"Iron Sword" doesn\'t fit 100x14 px' }];
  const studio = new FakeStudio({ theme: "gacha-gold", inject: [overflow] }); // After Hours' shop is a 0.9 panel since round 2
  const r = await run(studio, "build", { spec: SHOP });
  assert.deepEqual(cmds(studio), ["kit_probe", "kit_build", "kit_check", "kit_build", "kit_check"]);
  assert.equal(studio.calls[3].p.roots[0].replace, true);
  assert.equal(r.status, "PASS");
  assert.deepEqual(r.fixed, ["ItemGrid: 2 columns so every card's text fits"]);
  const grid = studio.built.get("StarterGui.Shop").nodes.find((n) => n.class === "UIGridLayout");
  assert.ok(grid.props.CellSize[0] > 0.4);
});

test("build: when repairs run out, NEEDS says exactly what to shorten", async () => {
  const on = (name) => [{ code: "text_overflow", path: `StarterGui.Shop.Screen.Panel.Body.ItemGrid.${name}.Title`, screens: ["phone_small"], detail: "doesn't fit" }];
  // Gacha Gold: the column repairs run on cards (After Hours' shop is a ledger since round 2, step 4).
  const studio = new FakeStudio({ theme: "gacha-gold", inject: [on("IronSword"), on("IronSword"), on("IronSword"), on("IronSword")] });
  const r = await run(studio, "build", { spec: SHOP });
  assert.equal(cmds(studio).filter((c) => c === "kit_build").length, ROUNDS + 1);
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => i.next), ['shorten spec.content[0].items[0].name ("Iron Sword") to at most 8 characters']);
  assert.equal(r.tell_user, null);
});

test("build: a finding Studio still reports on the last round reaches the reply, even when a repair is left", async () => {
  const on = (name) => [{ code: "text_overflow", path: `StarterGui.Shop.Screen.Panel.Body.ItemGrid.${name}.Title`, screens: ["phone_small"], detail: "doesn't fit" }];
  const big = { ...SHOP, size: "large", content: [{ use: "ItemGrid", items: [...SHOP.content[0].items, { name: "Potion", price: 15, currency: "Coins" }] }] };
  // Gacha Gold: After Hours' shop is a 0.9 panel with a footer since round 2, where these cards have no room.
  const studio = new FakeStudio({ theme: "gacha-gold", inject: [on("IronSword"), on("IronSword"), on("IronSword")] });
  const r = await run(studio, "build", { spec: big });
  assert.equal(cmds(studio).filter((c) => c === "kit_build").length, ROUNDS + 1);
  assert.equal(r.status, "NEEDS", JSON.stringify(r));
  assert.deepEqual(r.issues.map((i) => i.next), ['shorten spec.content[0].items[0].name ("Iron Sword") to at most 8 characters']);
  const crowded = [{ code: "crowded", path: "StarterGui.Shop.Screen.Panel.Header", screens: ["phone_small"], detail: "3 px from Rule as drawn; keep 4 px" }];
  const mixed = await run(new FakeStudio({ theme: "gacha-gold", inject: [crowded, on("IronSword"), crowded] }), "build", { spec: SHOP });
  assert.equal(mixed.status, "NEEDS", JSON.stringify(mixed));
  assert.deepEqual(mixed.issues.map((i) => i.code), ["kit_bug"]);
});

test("build: two nameplates side by side: the later one is raised before anything is built", async () => {
  const studio = new FakeStudio({ theme: "candy-night", targets: { "Workspace.A": npc("A", 0), "Workspace.B": npc("B", 3) } });
  const spec = [{ use: "Nameplate", adornee: "Workspace.A", title: "Alice" }, { use: "Nameplate", adornee: "Workspace.B", title: "Bob" }];
  const r = await run(studio, "build", { spec });
  assert.equal(cmds(studio).filter((c) => c === "kit_build").length, 1);
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.deepEqual(r.fixed, ["Workspace.B.Head.Nameplate: raised above Workspace.A.Head.Nameplate so they don't cover each other"]);
  assert.ok(studio.built.get("Workspace.B.Head.Nameplate").nodes[0].props.SizeOffset[1] > 1);
});

// A nameplate in studs draws small from far away, so the sign doesn't cover it (P1: the marker was raised over it and
// the sign's range shortened to 35). Since round 2, step 11 the marker is in studs too (bigger near, out to 200) and the
// nameplate shows to 80, so from one camera by the sign the marker meets the nameplate: it is raised once, by the cameras
// around all three (the nameplate keeps its range). Raises are pinned by the side-by-side tests.
// Fix round 3, step 2: the Shop is a side panel beside the Menu, narrower, so its grid starts at 2 columns (it used to
// drop from 3).
test("build: the live check's spec: the shop and the menu side by side, and the marker is raised over the nameplate", async () => {
  const studio = new FakeStudio({ targets: LIVE });
  const r = await run(studio, "build", { spec: LIVE_SPEC, theme: "gacha-gold" });
  assert.deepEqual(cmds(studio), ["kit_probe", "kit_build", "kit_check"]);
  // Fix round 3, step 2: the Shop and the Menu are side panels (step 1 found the Menu centred over the Shop).
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.deepEqual(r.made, ["StarterGui.Shop", "StarterGui.Menu", "StarterGui.HUD", "Workspace.KitGuard.Head.Nameplate", "Workspace.KitCrate.Big.Marker", "Workspace.KitBoard.Sign"]);
  assert.deepEqual(r.fixed, [
    "Workspace.KitCrate.Big.Marker: raised above Workspace.KitGuard.Head.Nameplate so they don't cover each other",
  ]);
  assert.equal(studio.built.get("Workspace.KitGuard.Head.Nameplate").nodes[0].props.MaxDistance, 80);
  assert.equal(r.tell_user, "Built Shop, Menu, HUD, Nameplate, Marker and Sign.");
});

test("build: Studio's crowded on a kit GUI: one spacing step more per round, two at most, then kit_bug", async () => {
  const hit = [{ code: "crowded", path: "StarterGui.Shop.Screen.Panel.Header", screens: ["phone_small"], detail: "3 px from Rule as drawn; keep 4 px" }];
  // Gacha Gold: two spacing steps still leave its medium shop a row of cards (After Hours and Candy Night cards are
  // taller at their DESIGN.md text sizes since round 2, so there the second step ends in a spec error).
  const studio = new FakeStudio({ theme: "gacha-gold", inject: [hit, hit, hit] });
  const logs = [];
  const r = await runUikit("build", { spec: SHOP }, { send: studio.send, log: (m) => logs.push(m) });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.fixed, ["Shop: one spacing step more (crowded at StarterGui.Shop.Screen.Panel.Header)", "Shop: one spacing step more (crowded at StarterGui.Shop.Screen.Panel.Header)"]);
  assert.deepEqual(r.issues.map((i) => i.code), ["kit_bug"]);
  assert.equal(logs.length, 1);
});

test("build: overlaps between world GUIs this build didn't make don't stop its PASS", async () => {
  const tag = (x, name) => ({ path: `Workspace.${name}.Head.Tag`, class: "BillboardGui", kind: "Nameplate", anchor: [x, 6.5, 100], px: [120, 40], maxDistance: 60, far: 60, alwaysOnTop: false, texts: [] });
  const studio = new FakeStudio({ theme: "after-hours", targets: TARGETS, others: [tag(0, "A"), tag(3, "B")] });
  const r = await run(studio, "build", { spec: [{ use: "Nameplate", adornee: "Workspace.Guard", title: "Guard" }] });
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.equal((await run(studio, "check", {})).status, "NEEDS"); // check itself reports them
});

test("build: a nameplate beside a world GUI the kit didn't make is raised above it, whichever name sorts first", async () => {
  for (const other of ["Archer", "Zed"]) {
    // A tag in studs, as most games make them (a 120x40 px tag draws over 3 heights of a studs plate from 40 studs).
    const tag = { path: `Workspace.${other}.Head.Tag`, class: "BillboardGui", kind: "Nameplate", anchor: [3, 6.5, 0], studs: [3, 1], sizeOffset: [0, 0], maxDistance: 60, far: 60, alwaysOnTop: false, texts: [] };
    const studio = new FakeStudio({ theme: "after-hours", targets: TARGETS, others: [tag] });
    const r = await run(studio, "build", { spec: { use: "Nameplate", adornee: "Workspace.Guard", title: "Guard" } });
    assert.equal(r.status, "PASS", `${other}: ${JSON.stringify(r)}`);
    assert.deepEqual(r.fixed, [`Workspace.Guard.Head.Nameplate: raised above Workspace.${other}.Head.Tag so they don't cover each other`]);
    assert.ok(studio.built.get("Workspace.Guard.Head.Nameplate").nodes[0].props.SizeOffset[1] > 1);
  }
});

test("build: a theme passed wins over the place's, and becomes the place's", async () => {
  const studio = new FakeStudio({ theme: "after-hours" });
  await run(studio, "build", { spec: SHOP, theme: "candy-night" });
  const sent = studio.calls.find((c) => c.cmd === "kit_build").p;
  assert.equal(sent.theme, "candy-night");
  assert.equal(sent.roots[0].nodes[0].attrs.GaxiaKit_Theme, "candy-night");
});

test("build: a root that exists needs replace; its hand edits are named", async () => {
  const studio = new FakeStudio({ theme: "after-hours", existing: { "StarterGui.Shop": [{ path: "StarterGui.Shop.Screen.Panel", prop: "BackgroundColor3", kit: "#0C1412", now: "#202020" }] } });
  const r = await run(studio, "build", { spec: SHOP });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["exists", "StarterGui.Shop"]]);
  assert.match(r.issues[0].say, /lose 1 edit made by hand \(StarterGui\.Shop\.Screen\.Panel\.BackgroundColor3\)/);
  assert.match(r.issues[0].next, /ask the user/);
  const again = await run(studio, "build", { spec: SHOP, replace: true });
  assert.equal(again.status, "PASS");
});

test("build: HUD items join the HUD already built, which rebuilds without replace while nobody edited it", async () => {
  const hud = JSON.stringify([{ use: "Bar", label: "HP", kind: "health", value: 1, zone: "top-left" }]);
  const studio = new FakeStudio({ theme: "after-hours", hud, existing: { "StarterGui.HUD": [] } });
  const r = await run(studio, "build", { spec: { use: "Button", label: "Shop", zone: "right" } });
  assert.equal(r.status, "PASS");
  const names = studio.built.get("StarterGui.HUD").nodes.filter((n) => ["Bar/Bar", "Button/Button"].includes(n.attrs.GaxiaKit)).map((n) => n.name);
  assert.deepEqual(names, ["HPBar", "ShopButton"]);
});

test("build: a HUD item the build's theme refuses stops the build, and says how to replace it", async () => {
  const hud = JSON.stringify([{ use: "Text", text: "Welcome to the Pit!", role: "title", zone: "top-center" }]);
  const studio = new FakeStudio({ theme: "candy-night", hud, existing: { "StarterGui.HUD": [] } });
  const r = await run(studio, "build", { spec: { use: "Button", label: "Shop", zone: "right" }, theme: "after-hours" });
  assert.equal(r.status, "NEEDS", JSON.stringify(r));
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["spec_error", "StarterGui.HUD"]]);
  assert.match(r.issues[0].say, /holds Text "Welcome to the Pit!"; its text is 19 characters; the limit is 18 in after-hours$/);
  assert.match(r.issues[0].next, /"name": "WelcomeToThePitLabel"/);
  assert.ok(!cmds(studio).includes("kit_build"));
  // A Panel build leaves the HUD alone, so the HUD's items don't matter to it.
  assert.equal((await run(studio, "build", { spec: SHOP, theme: "after-hours" })).status, "PASS");
  // Replacing that item in the same build (same name) goes through, in its place.
  const spec = [{ use: "Button", label: "Shop", zone: "right" }, { use: "Text", name: "WelcomeToThePitLabel", text: "Welcome!", role: "title", zone: "top-center" }];
  const again = await run(studio, "build", { spec, theme: "after-hours" });
  assert.equal(again.status, "PASS", JSON.stringify(again));
  const stored = JSON.parse(studio.built.get("StarterGui.HUD").nodes[0].attrs.GaxiaKit_Spec);
  assert.deepEqual(stored.map((i) => i.text ?? i.label), ["Welcome!", "Shop"]);
});

test("build: an unreadable HUD spec stops a HUD build; only replace: true starts the HUD afresh", async () => {
  const studio = new FakeStudio({ theme: "after-hours", hud: "{not json", existing: { "StarterGui.HUD": [] } });
  const button = { use: "Button", label: "Shop", zone: "right" };
  const r = await run(studio, "build", { spec: button });
  assert.equal(r.status, "NEEDS", JSON.stringify(r));
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["exists", "StarterGui.HUD"]]);
  assert.match(r.issues[0].next, /^ask the user .* replace: true$/);
  assert.ok(!cmds(studio).includes("kit_build"));
  const again = await run(studio, "build", { spec: button, replace: true });
  assert.equal(again.status, "PASS", JSON.stringify(again));
  assert.deepEqual(JSON.parse(studio.built.get("StarterGui.HUD").nodes[0].attrs.GaxiaKit_Spec).map((i) => i.label), ["Shop"]);
});

test("build: a kit instance deleted by hand is a hand edit: the HUD isn't rebuilt unasked, and the reply names it", async () => {
  const hud = JSON.stringify([{ use: "Bar", label: "HP", kind: "health", value: 1, zone: "top-left" }]);
  const removed = { path: "StarterGui.HUD.Screen.TopLeft.HPBar", prop: "(removed)" };
  const studio = new FakeStudio({ theme: "after-hours", hud, existing: { "StarterGui.HUD": [removed] } });
  const r = await run(studio, "build", { spec: { use: "Button", label: "Shop", zone: "right" } });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["exists", "StarterGui.HUD"]]);
  assert.match(r.issues[0].say, /lose 1 edit made by hand \(StarterGui\.HUD\.Screen\.TopLeft\.HPBar removed\)$/);
  assert.match(r.issues[0].next, /^ask the user/);
});

test("check: a path that doesn't exist is an issue to fix, never a PASS", async () => {
  const r = await run(new FakeStudio(), "check", { path: "StarterGui.Shopp" });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path, i.say]), [["spec_error", "path", "StarterGui.Shopp doesn't exist"]]);
  assert.match(r.issues[0].next, /explore/);
});

test("build: a GUI with a kit root's name that the kit didn't make is never replaced unasked", async () => {
  const studio = new FakeStudio({ theme: "after-hours", existing: { "StarterGui.Shop": [{ path: "StarterGui.Shop", prop: "(added)", now: "ScreenGui" }] } });
  const r = await run(studio, "build", { spec: SHOP });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.say]), [["exists", "StarterGui.Shop already exists and wasn't made by the kit"]]);
  assert.match(r.issues[0].next, /^ask the user .*another name/);
});

test("build: a theme the kit doesn't have changes nothing and lists the themes", async () => {
  const studio = new FakeStudio();
  const r = await run(studio, "build", { spec: SHOP, theme: "candy" });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["spec_error", "theme"]]);
  assert.match(r.issues[0].next, /after-hours, candy-night/);
  assert.ok(!cmds(studio).includes("kit_build"));
});

test("check: a path scopes the answer: world GUIs elsewhere in the place don't stop its PASS", async () => {
  const glow = { path: "Workspace.Lamp.Glow", class: "BillboardGui", kind: "Marker", anchor: [50, 5, 50], px: [40, 40], sizeOffset: [0, 0], alwaysOnTop: true, texts: [] };
  const tag = (x, name) => ({ path: `Workspace.${name}.Head.Tag`, class: "BillboardGui", kind: "Nameplate", anchor: [x, 6.5, 100], px: [120, 40], maxDistance: 60, far: 60, alwaysOnTop: false, texts: [] });
  const studio = new FakeStudio({ theme: "after-hours", others: [glow, tag(0, "A"), tag(3, "B")] });
  assert.equal((await run(studio, "build", { spec: SHOP })).status, "PASS");
  const shop = await run(studio, "check", { path: "StarterGui.Shop" });
  assert.equal(shop.status, "PASS", JSON.stringify(shop.issues));
  assert.equal(shop.tell_user, `Checked ${studio.built.get("StarterGui.Shop").nodes.length} GUI objects: nothing to fix.`);
  const a = await run(studio, "check", { path: "Workspace.A" });
  assert.deepEqual(a.issues.map((i) => [i.code, i.path]), [["world_overlap", "Workspace.A.Head.Tag"]]);
  assert.deepEqual((await run(studio, "check", {})).issues.map((i) => i.code).sort(), ["world_no_limit", "world_overlap"]);
});

test("check: a path inside a ScreenGui is checked there; a path with no GUI is never a PASS", async () => {
  const back = { code: "small_target", path: "StarterGui.Shop.Screen.Panel.Header.Back", screens: ["phone_small"], detail: "30x30 px; touch targets need 44 px" };
  const play = { code: "small_target", path: "StarterGui.Shop.Screen.Play", screens: ["phone_small"], detail: "30x30 px; touch targets need 44 px" };
  const studio = new FakeStudio({ theme: "after-hours", inject: [[], [back, play]] });
  assert.equal((await run(studio, "build", { spec: SHOP })).status, "PASS");
  const flagged = await run(studio, "check", { path: "StarterGui.Shop.Screen.Panel" });
  assert.deepEqual(flagged.issues.map((i) => i.path), ["StarterGui.Shop.Screen.Panel.Header.Back"]);
  const panel = "StarterGui.Shop.Screen.Panel";
  const under = studio.built.get("StarterGui.Shop").nodes.map((n) => `StarterGui.${n.id}`).filter((p) => p === panel || p.startsWith(`${panel}.`)).length;
  const clean = await run(studio, "check", { path: panel });
  assert.deepEqual([clean.status, clean.tell_user], ["PASS", `Checked ${under} GUI objects: nothing to fix.`]);
  const none = await run(studio, "check", { path: "Workspace" });
  assert.equal(none.status, "NEEDS", JSON.stringify(none));
  assert.deepEqual(none.issues.map((i) => [i.code, i.path]), [["spec_error", "path"]]);
  assert.match(none.issues[0].say, /^Workspace has no GUI/);
});

test("check: findings on GUIs the kit didn't make get one exact next each; at most 10 are listed", async () => {
  const mine = [{ code: "small_target", path: "StarterGui.Menu.Play", screens: ["phone_small"], detail: "30x30 px; touch targets need 44 px" }];
  const r = await run(new FakeStudio({ inject: [mine] }), "check", {});
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues, [{ code: "small_target", path: "StarterGui.Menu.Play", screens: ["phone_small"], say: "30x30 px; touch targets need 44 px", next: "give StarterGui.Menu.Play a UISizeConstraint with MinSize 44,44, or set its Size to at least 44x44 px" }]);
  const many = Array.from({ length: 13 }, (_, i) => ({ code: "crowded", path: `StarterGui.Menu.B${i}`, detail: "3 px from B; keep 12 px" }));
  const r2 = await run(new FakeStudio({ inject: [many] }), "check", {});
  assert.equal(r2.issues.length, MAX_ISSUES);
  assert.equal(r2.more_issues, 3);
  assert.equal(r2.issues[0].next, "move StarterGui.Menu.B0 9 px further from its neighbour, or give their parent a UIListLayout with Padding");
  const clean = await run(new FakeStudio(), "check", {});
  assert.deepEqual([clean.status, clean.tell_user], ["PASS", "Checked 0 GUI objects: nothing to fix."]);
});

test("retheme: a spec the new theme's limits refuse changes nothing and names the limit", async () => {
  const studio = new FakeStudio({ theme: "candy-night", specs: { "StarterGui.Shop": JSON.stringify({ use: "Panel", name: "Shop", title: "W".repeat(19) }) } });
  const r = await run(studio, "retheme", { path: "StarterGui.Shop", theme: "after-hours" });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["spec_error", "spec.title"]]);
  assert.match(r.issues[0].next, /in a new build; after-hours is stricter here$/);
  assert.ok(!cmds(studio).includes("kit_retheme"));
});

test("retheme: rebuilds a kit GUI in the new theme and reports the hand edits it kept", async () => {
  const studio = new FakeStudio({ theme: "after-hours", specs: { "StarterGui.Shop": JSON.stringify(SHOP) }, existing: { "StarterGui.Shop": [{ path: "StarterGui.Shop.Screen.Panel.Header.Title", prop: "Text", now: "ARMOURY" }] } });
  const r = await run(studio, "retheme", { path: "StarterGui.Shop", theme: "candy-night" });
  assert.equal(r.status, "PASS");
  assert.deepEqual(r.kept, [{ path: "StarterGui.Shop.Screen.Panel.Header.Title", prop: "Text", now: "ARMOURY" }]);
  const sent = studio.calls.find((c) => c.cmd === "kit_retheme").p;
  assert.equal(sent.theme, "candy-night");
  assert.ok(sent.root.nodes.some((n) => n.class === "UIGradient"), "Candy buttons carry gradients");
  const missing = await run(studio, "retheme", { path: "StarterGui.Nope", theme: "candy-night" });
  assert.match(missing.issues[0].say, /wasn't built by the kit/);
});

test("retheme: hand edits the new theme has no place for are listed as lost and named in the sentence", async () => {
  const close = { path: "StarterGui.Shop.Screen.Panel.Header.Back", prop: "Text", kit: "[ BACK ]", now: "[ EXIT ]" };
  const studio = new FakeStudio({ theme: "after-hours", specs: { "StarterGui.Shop": JSON.stringify(SHOP) }, existing: { "StarterGui.Shop": [] }, lost: { "StarterGui.Shop": [close] } });
  const r = await run(studio, "retheme", { path: "StarterGui.Shop", theme: "candy-night" });
  assert.equal(r.status, "PASS");
  assert.deepEqual([r.kept, r.lost], [[], [close]]);
  assert.equal(r.tell_user, "Built Shop; dropped 1 hand edit candy-night has no place for (StarterGui.Shop.Screen.Panel.Header.Back.Text).");
  const clean = await run(new FakeStudio({ theme: "after-hours", specs: { "StarterGui.Shop": JSON.stringify(SHOP) } }), "retheme", { path: "StarterGui.Shop", theme: "candy-night" });
  assert.equal(clean.lost, undefined);
  assert.equal(clean.tell_user, "Built Shop.");
});

test("retheme to a theme without rarity colours names the rarity it leaves out, as a build does", async () => {
  const rare = { ...SHOP, content: [{ use: "ItemGrid", items: SHOP.content[0].items.map((it, i) => ({ ...it, rarity: ["common", "rare", "epic"][i] })) }] };
  const studio = new FakeStudio({ theme: "gacha-gold", specs: { "StarterGui.Shop": JSON.stringify(rare) } });
  const r = await run(studio, "retheme", { path: "StarterGui.Shop", theme: "after-hours" });
  assert.equal(r.status, "PASS");
  assert.deepEqual(r.left_out, [{ what: 'the rarity of "Iron Sword", "Shield", "Bow"', why: "After Hours has no rarity colours" }]);
});

test("catalog: every component, or one in full, with the theme's limits", async () => {
  const all = await run(new FakeStudio(), "catalog", {});
  assert.deepEqual(all.components.map((c) => c.use), ["Panel", "Button", "Bar", "ItemGrid", "ListRow", "Tabs", "Group", "Text", "Nameplate", "Marker", "Sign"]);
  assert.equal(all.limits_for, "after-hours");
  const one = await run(new FakeStudio(), "catalog", { component: "itemgrid", theme: "candy-night" });
  assert.equal(one.use, "ItemGrid");
  assert.equal(one.limits_for, "candy-night");
  assert.match((await run(new FakeStudio(), "catalog", { component: "Slider" })).error, /no component Slider/);
});

// Fix round 3, step 17 (H05, H12, held-out): H05-target-1's first build validated with a theme but failed at compile, so
// the place stored no theme, the model left `theme` out of the retry and spent two calls on no_theme.
const NARROW = { "Workspace.Post": { path: "Workspace.Post", found: true, class: "Part", isPart: true, attach: "Workspace.Post", pos: [0, 2, 0], rot: I, size: [2, 4, 1], top: 4 } };
const TOO_WIDE = { use: "Sign", adornee: "Workspace.Post", title: "Welcome travellers" };

test("a build that validates with theme after-hours but fails at compile, then a build with no theme: the second uses after-hours (no no_theme) and fixed says 'theme after-hours, from the last build'", async () => {
  resetSession();
  const studio = new FakeStudio({ targets: NARROW });
  const first = await run(studio, "build", { spec: TOO_WIDE, theme: "after-hours" });
  assert.deepEqual(first.issues.map((i) => [i.code, i.path]), [["spec_error", "spec.title"]]);
  assert.ok(!cmds(studio).includes("kit_build"));
  const second = await run(studio, "build", { spec: SHOP });
  assert.equal(second.status, "PASS", JSON.stringify(second.issues));
  assert.equal(studio.calls.find((c) => c.cmd === "kit_build").p.theme, "after-hours");
  assert.ok(second.fixed.includes("theme after-hours, from the last build"), JSON.stringify(second.fixed));
});

test("a theme passed again wins; a theme stored in the place (probe.theme) wins over the remembered one", async () => {
  resetSession();
  await run(new FakeStudio({ targets: NARROW }), "build", { spec: TOO_WIDE, theme: "after-hours" });
  const again = new FakeStudio();
  const r = await run(again, "build", { spec: SHOP, theme: "candy-night" });
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.equal(again.calls.find((c) => c.cmd === "kit_build").p.theme, "candy-night");
  assert.ok(!r.fixed.some((f) => /from the last build/.test(f)), JSON.stringify(r.fixed));
  const stored = new FakeStudio({ theme: "gacha-gold" });
  const s = await run(stored, "build", { spec: SHOP });
  assert.equal(s.status, "PASS", JSON.stringify(s.issues));
  assert.equal(stored.calls.find((c) => c.cmd === "kit_build").p.theme, "gacha-gold");
  assert.ok(!s.fixed.some((f) => /from the last build/.test(f)), JSON.stringify(s.fixed));
});
