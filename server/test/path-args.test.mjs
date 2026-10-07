// studio-infra-02: uikit path arguments holding a session id (#id) or a
// positional name (Name[n]) are resolved by the plugin's resolve_paths before
// the uikit runs, so lib/uikit sees the canonical dotted path. The plugin is
// the uikit tests' FakeStudio plus a resolve_paths answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalPaths, needsResolving, resolveUikitPaths, runUikitResolved } from "../lib/path-args.mjs";
import { FakeStudio } from "./uikit-fake-studio.mjs";

const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const SHOP = { use: "Panel", name: "Shop", title: "Armory", content: [{ use: "Text", text: "Pick your gear", role: "body" }] };
const GUARD = { path: "Workspace.Guard", found: true, class: "Model", isPart: false, attach: "Workspace.Guard.Head", pos: [0, 4.5, 0], rot: I, size: [2, 1, 1], top: 5, parts: ["Head"] };

// The FakeStudio, answering resolve_paths from `known` ({given: answer}).
function plugin(studio, known) {
  const asked = [];
  const send = async (cmd, p, ms) => {
    if (cmd !== "resolve_paths") return studio.send(cmd, p, ms);
    asked.push(p.paths);
    return { resolved: p.paths.map((q) => known[q] ?? { path: q, error: "not found", code: "not_found" }) };
  };
  return { send, asked };
}
const run = (send, action, a) => runUikitResolved(action, a, { send, log: () => {} });
const cmds = (studio) => studio.calls.map((c) => c.cmd);

test("which path arguments go to resolve_paths: a #id or a [n], nothing else", () => {
  for (const p of ["#i3k-3fa9c1", "#i3k-3fa9c1.Panel", "StarterGui.Shop[2]", 'Workspace["a.b"][1]']) assert.equal(needsResolving(p), true, p);
  for (const p of ["StarterGui.Shop", 'Workspace["a.b"]', "", null, undefined, 12]) assert.equal(needsResolving(p), false, String(p));
});

test("uikit check with #id: resolved to the canonical path, then checked there", async () => {
  const studio = new FakeStudio({ theme: "after-hours" });
  const { send, asked } = plugin(studio, { "#i7-3fa9c1": { path: "StarterGui.Shop", id: "i7-3fa9c1" } });
  const built = await run(send, "build", { spec: SHOP });
  assert.equal(built.status, "PASS", JSON.stringify(built.issues));
  assert.deepEqual(asked, [], "a build without #id or [n] asks nothing");
  studio.calls.length = 0;
  const r = await run(send, "check", { path: "#i7-3fa9c1" });
  assert.deepEqual(asked, [["#i7-3fa9c1"]]);
  assert.deepEqual(cmds(studio), ["kit_check"]);
  assert.deepEqual(studio.calls[0].p.paths, ["StarterGui.Shop"]);
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.match(r.tell_user, /^Checked \d+ GUI objects: nothing to fix\.$/);
});

test("uikit retheme with #id: the kit reads and rebuilds the GUI at the canonical path", async () => {
  const studio = new FakeStudio({ theme: "after-hours", specs: { "StarterGui.Shop": JSON.stringify(SHOP) } });
  const { send, asked } = plugin(studio, { "#i7-3fa9c1": { path: "StarterGui.Shop", id: "i7-3fa9c1" } });
  const a = { path: "#i7-3fa9c1", theme: "candy-night" };
  const r = await run(send, "retheme", a);
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.deepEqual(asked, [["#i7-3fa9c1"]]);
  assert.deepEqual(studio.calls.find((c) => c.cmd === "kit_probe").p.specs, ["StarterGui.Shop"]);
  assert.deepEqual(r.made, ["StarterGui.Shop"]);
  assert.equal(a.path, "#i7-3fa9c1", "the caller's arguments are not changed");
});

test("a build's world adornee given as Name[n] is resolved before kit_probe", async () => {
  const studio = new FakeStudio({ theme: "after-hours", targets: { "Workspace.Guard": GUARD } });
  const { send, asked } = plugin(studio, { "Workspace.Guard[1]": { path: "Workspace.Guard", id: "i2-3fa9c1" } });
  const spec = [SHOP, { use: "Nameplate", adornee: "Workspace.Guard[1]", title: "Guard" }];
  const r = await run(send, "build", { spec });
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.deepEqual(asked, [["Workspace.Guard[1]"]]);
  assert.deepEqual(studio.calls[0].p.adornees, ["Workspace.Guard"]);
  assert.equal(spec[1].adornee, "Workspace.Guard[1]", "the caller's spec is not changed");
});

test("an id that doesn't resolve stops the flow before any kit op, with the plugin's code", async () => {
  const studio = new FakeStudio({ theme: "after-hours" });
  const { send } = plugin(studio, {
    "#i1-abcdef": { path: "#i1-abcdef", error: "the id is from another plugin load or from play mode", code: "stale_id" },
    "#i4-3fa9c1": { path: "#i4-3fa9c1", error: "that instance was deleted or is no longer in the place", code: "id_detached" },
  });
  const stale = await run(send, "check", { path: "#i1-abcdef" });
  assert.equal(stale.status, "NEEDS");
  assert.deepEqual(stale.issues.map((i) => [i.code, i.path]), [["spec_error", "path"]]);
  assert.match(stale.issues[0].say, /^#i1-abcdef: stale_id: /);
  const gone = await run(send, "retheme", { path: "#i4-3fa9c1", theme: "candy-night" });
  assert.match(gone.issues[0].say, /id_detached/);
  const missing = await run(send, "check", { path: "StarterGui.Shop[3]" });
  assert.match(missing.issues[0].say, /^StarterGui\.Shop\[3\]: not_found: not found$/);
  assert.deepEqual(cmds(studio), []);
});

test("an ambiguous adornee names the spec node and carries the candidates", async () => {
  const studio = new FakeStudio({ theme: "after-hours" });
  const candidates = [{ path: "Workspace.M.Guard[1]", id: "i5-3fa9c1", class: "Model" }, { path: "Workspace.M.Guard[2]", id: "i6-3fa9c1", class: "Model" }];
  const { send } = plugin(studio, { "#i9-3fa9c1.Guard": { path: "#i9-3fa9c1.Guard", error: "#i9-3fa9c1.Guard matches 2 instances", code: "ambiguous_path", candidates } });
  const r = await run(send, "build", { spec: { use: "Nameplate", adornee: "#i9-3fa9c1.Guard", title: "Guard" } });
  assert.equal(r.status, "NEEDS");
  assert.equal(r.issues[0].path, "spec.adornee");
  assert.match(r.issues[0].say, /ambiguous_path/);
  assert.deepEqual(r.candidates, candidates);
  assert.deepEqual(cmds(studio), []);
});

test("a plugin without resolve_paths: a studio issue, nothing run", async () => {
  const studio = new FakeStudio({ theme: "after-hours" });
  const r = await run(studio.send, "check", { path: "#i7-3fa9c1" });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["studio", "resolve_paths"]]);
  assert.deepEqual(cmds(studio), ["resolve_paths"]);
});

test("plain paths and catalog go straight to the uikit", async () => {
  let sent = 0;
  const send = async () => {
    sent++;
    return {};
  };
  assert.deepEqual(await resolveUikitPaths("check", { path: "StarterGui.Shop" }, send), { args: { path: "StarterGui.Shop" } });
  assert.deepEqual(await resolveUikitPaths("check", {}, send), { args: {} });
  const cat = await runUikitResolved("catalog", { component: "Panel" }, {});
  assert.equal(cat.use, "Panel");
  assert.equal(sent, 0);
});

// A plugin with two ScreenGuis named Shop: kit_check lints what the path names
// and reports [n] paths, so findings under Shop[2] concern a check of Shop[2].
function twoShops({ warnings } = {}) {
  const calls = [];
  const send = async (cmd, p) => {
    calls.push({ cmd, p });
    if (cmd === "resolve_paths") return { resolved: p.paths.map((q) => (q === "#i8-3fa9c1" || q === "StarterGui.Shop[2]" ? { path: "StarterGui.Shop[2]", id: "i8-3fa9c1" } : { path: q, error: "not found", code: "not_found" })) };
    if (cmd === "kit_check") {
      return {
        asleep: false, checked: 4, missing: [], world: [],
        screen: [
          { code: "off_screen", path: "StarterGui.Shop[1].Panel.Buy", screens: ["phone"], detail: "Buy is off screen" },
          ...(p.paths?.[0] === "StarterGui.Shop[2]" ? [{ code: "small_target", path: "StarterGui.Shop[2].Panel.Close", screens: ["phone"], detail: "Close is 20x20 px" }] : []),
        ],
        ...(warnings ? { warnings } : {}),
      };
    }
    if (cmd === "kit_probe") return { theme: "after-hours", targets: [], specs: (p.specs ?? []).map((s) => ({ path: s, found: true, spec: JSON.stringify(SHOP) })) };
    if (cmd === "kit_retheme") {
      return { error: "ambiguous_path: StarterGui.Shop matches 2 instances", code: "ambiguous_path", candidates: [{ path: "StarterGui.Shop[1]", id: "i7-3fa9c1" }, { path: "StarterGui.Shop[2]", id: "i8-3fa9c1" }] };
    }
    return { error: `unexpected ${cmd}` };
  };
  return { send, calls };
}

test("uikit check on the second of two same-named GUIs (by [n] or #id) reports its findings, not the first one's", async () => {
  for (const path of ["StarterGui.Shop[2]", "#i8-3fa9c1"]) {
    const { send, calls } = twoShops();
    const r = await run(send, "check", { path });
    assert.deepEqual(calls.find((c) => c.cmd === "kit_check").p.paths, ["StarterGui.Shop[2]"]);
    assert.equal(r.status, "NEEDS", path);
    assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["small_target", "StarterGui.Shop[2].Panel.Close"]], "Shop[1]'s finding is left out");
  }
});

test("uikit retheme of one of two same-named GUIs stops on the plugin's ambiguous_path: a studio issue, never a PASS", async () => {
  const { send, calls } = twoShops();
  const r = await run(send, "retheme", { path: "StarterGui.Shop[2]", theme: "candy-night" });
  assert.equal(r.status, "NEEDS");
  assert.deepEqual(r.issues.map((i) => [i.code, i.path]), [["studio", "kit_retheme"]]);
  assert.match(r.issues[0].say, /^ambiguous_path: /);
  assert.equal(calls.filter((c) => c.cmd === "kit_check").length, 0);
});

test("the plugin's read warnings reach the uikit reply", async () => {
  const warning = "StarterGui.Shop matches 2 instances; read the first (StarterGui.Shop[1]): pass a #id or Name[n] for another";
  const { send } = twoShops({ warnings: [warning, warning] });
  const r = await run(send, "check", { path: "#i8-3fa9c1" });
  assert.deepEqual(r.warnings, [warning], "once each");
  const quiet = await run(twoShops().send, "check", { path: "#i8-3fa9c1" });
  assert.equal(quiet.warnings, undefined);
});

test("a world adornee by #id lands on the attach path kit_probe reports for that instance ([n] kept)", async () => {
  const GUARD2 = { ...GUARD, path: "Workspace.Guard[2]", attach: "Workspace.Guard[2].Head" };
  const studio = new FakeStudio({ theme: "after-hours", targets: { "Workspace.Guard[2]": GUARD2 } });
  const { send, asked } = plugin(studio, { "#i2-3fa9c1": { path: "Workspace.Guard[2]", id: "i2-3fa9c1" } });
  const r = await run(send, "build", { spec: { use: "Nameplate", adornee: "#i2-3fa9c1", title: "Guard" } });
  assert.equal(r.status, "PASS", JSON.stringify(r.issues));
  assert.deepEqual(asked, [["#i2-3fa9c1"]]);
  assert.deepEqual(studio.calls.find((c) => c.cmd === "kit_probe").p.adornees, ["Workspace.Guard[2]"]);
  assert.deepEqual(studio.calls.find((c) => c.cmd === "kit_build").p.roots.map((x) => x.container), ["Workspace.Guard[2].Head"]);
});

test("canonicalPaths: only #id and [n] paths are asked, once each; anything unresolved or a failed call maps nothing", async () => {
  const asked = [];
  const resolve = async (paths) => {
    asked.push(paths);
    return { resolved: paths.map((p) => (p === "#i1-3fa9c1" ? { path: "Workspace.A[1]", id: "i1-3fa9c1" } : { path: p, error: "not found", code: "not_found" })) };
  };
  const m = await canonicalPaths(["#i1-3fa9c1", "Workspace.B", "#i1-3fa9c1", "Workspace.C[3]"], resolve);
  assert.deepEqual(asked, [["#i1-3fa9c1", "Workspace.C[3]"]]);
  assert.deepEqual([...m], [["#i1-3fa9c1", "Workspace.A[1]"]]);
  assert.equal((await canonicalPaths(["Workspace.B"], () => assert.fail("nothing to ask"))).size, 0);
  for (const bad of [async () => ({ error: "unknown command: resolve_paths" }), async () => { throw new Error("timeout"); }, async () => null]) {
    assert.equal((await canonicalPaths(["#i1-3fa9c1"], bad)).size, 0);
  }
});
