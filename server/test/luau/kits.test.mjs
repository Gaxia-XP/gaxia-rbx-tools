// script install (lib/luau/kits.mjs): the kits that ship in skills/, the install plan and the
// plugin calls an install makes. No Studio: `send` is a fake that records and answers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { kitTree, listKits, planInstall, runInstall } from "../../lib/luau/kits.mjs";

const kits = listKits();
const admin = kits.find((k) => k.name === "admin-panel");
const planOf = (kit, parent = kit.parent) => planInstall(kitTree(join(kit.dir, kit.root), kit.root), parent);

// A Studio that has `present` paths and accepts every write.
function fakeStudio(present) {
  const calls = [];
  const send = async (command, payload) => {
    calls.push({ command, payload });
    if (command === "inspect") return { items: payload.paths.map((path) => (present.has(path) ? { path, className: "Folder" } : { path, exists: false })) };
    if (command === "instance_create") return { created: payload.items.map((i) => `${i.parent}.${i.name}`), count: payload.items.length };
    if (command === "script_write") {
      return { ok: true, written: payload.items.map((i) => ({ path: i.path })), warnings: payload.items.filter((i) => i.type === "LocalScript").map((i) => `${i.path}: LocalScripts don't run on the server; put it in StarterPlayerScripts`) };
    }
    return { error: `unexpected ${command}` };
  };
  return { calls, send };
}

test("the admin panel's keys are not the ones Gaxia's own panels use", () => {
  const settings = readFileSync(join(admin.dir, admin.root, "Settings.luau"), "utf8");
  const guide = readFileSync(join(admin.dir, "..", "..", "gaxia-packages", "playbooks", "start", "03-client-script.md"), "utf8");
  const taken = [...guide.match(/Gaxia uses (F2 .*?)\. \|/)[1].matchAll(/\b(F\d+|[A-Z]) \(/g)].map((m) => m[1]);
  assert.deepEqual(taken, ["F2", "F3", "P"], "the guide's list of Gaxia's keys");
  const panelKey = settings.match(/PanelKey = "(\w+)"/)[1];
  const commandKey = settings.match(/CommandKey = "(\w+)"/)[1];
  assert.ok(!taken.includes(panelKey) && !taken.includes(commandKey), `${panelKey}, ${commandKey}`);
  for (const text of [admin.next, readFileSync(join(admin.dir, admin.root, "README.luau"), "utf8"), readFileSync(join(admin.dir, "..", "SKILL.md"), "utf8")]) {
    assert.ok(text.includes(panelKey) && !/\bF2\b/.test(text), `the docs name ${panelKey}`);
  }
});

test("every kit has a manifest, one root folder and a real parent service", () => {
  assert.ok(admin, "the admin-panel kit ships");
  for (const kit of kits) {
    assert.match(kit.name, /^[a-z][a-z0-9-]*$/, `${kit.skill}: kit name`);
    assert.match(kit.parent, /^(ServerScriptService|ReplicatedStorage|ServerStorage|StarterPlayer\.StarterPlayerScripts|StarterGui)$/, `${kit.name}: parent`);
    assert.ok(kit.summary && kit.summary.length < 240, `${kit.name}: a short summary`);
    const plan = planOf(kit);
    assert.ok(plan.scripts.length > 0, `${kit.name}: has scripts`);
    for (const s of plan.scripts) {
      const source = readFileSync(s.file, "utf8");
      assert.ok(source.startsWith("--!strict") || source.startsWith("--[["), `${s.path}: starts with --!strict (or is a comment-only readme)`);
    }
  }
});

test("plan: parents come before children, and a script with children keeps its class", () => {
  const plan = planOf(admin);
  const order = new Map([...plan.folders, ...plan.scripts].map((x) => [x.path, x]));
  const made = new Set(["ServerScriptService"]);
  // creation order as the installer runs it: every folder, then the scripts in plan order
  for (const item of [...plan.folders, ...plan.scripts]) {
    const parent = item.path.slice(0, item.path.lastIndexOf("."));
    assert.ok(made.has(parent), `${item.path} is created after its parent`);
    made.add(item.path);
  }
  assert.equal(order.get("ServerScriptService.AdminPanel.Loader").type, "Script");
  assert.equal(order.get("ServerScriptService.AdminPanel.Client.Staff").type, "LocalScript");
  assert.equal(order.get("ServerScriptService.AdminPanel.Client.Staff.State").type, "ModuleScript");
  assert.ok(plan.folders.some((f) => f.path === "ServerScriptService.AdminPanel.Client.ui"));
});

test("install into an empty place: one folder call, batched writes, a child never beside its parent script", async () => {
  const plan = planOf(admin);
  const studio = fakeStudio(new Set(["ServerScriptService"]));
  const result = await runInstall({ kit: "admin-panel" }, { send: studio.send });
  assert.equal(result.ok, true);
  assert.equal(result.path, "ServerScriptService.AdminPanel");
  assert.equal(result.folders, plan.folders.length);
  assert.equal(result.scripts, plan.scripts.length);
  assert.equal(result.warnings, undefined, "the expected LocalScript placement warning is not passed on");
  assert.match(result.next, /skills\/admin-panel\/SKILL\.md/);

  const commands = studio.calls.map((c) => c.command);
  assert.equal(commands[0], "inspect");
  assert.equal(commands[1], "instance_create");
  assert.deepEqual(studio.calls[1].payload.items.map((i) => `${i.parent}.${i.name}`), plan.folders.map((f) => f.path));
  const writes = studio.calls.filter((c) => c.command === "script_write");
  assert.ok(writes.length > 1, "the sources go in several calls");
  const written = new Set();
  for (const w of writes) {
    assert.ok(w.payload.items.length <= 8);
    assert.ok(w.payload.items.reduce((n, i) => n + i.source.length, 0) <= 48_000 || w.payload.items.length === 1);
    for (const item of w.payload.items) {
      const parent = item.path.slice(0, item.path.lastIndexOf("."));
      const parentIsScript = plan.scripts.some((s) => s.path === parent);
      assert.ok(!parentIsScript || written.has(parent), `${item.path}: its parent script was written in an earlier call`);
      assert.ok(!item.source.includes("\r"), `${item.path}: LF line ends`);
    }
    for (const item of w.payload.items) written.add(item.path);
  }
  assert.equal(written.size, plan.scripts.length);
});

test("an existing copy is refused without force; force overwrites and creates nothing twice", async () => {
  const plan = planOf(admin);
  const all = new Set(["ServerScriptService", ...plan.folders.map((f) => f.path), ...plan.scripts.map((s) => s.path)]);

  const refused = fakeStudio(all);
  const no = await runInstall({ kit: "admin-panel" }, { send: refused.send });
  assert.equal(no.error, "exists");
  assert.match(no.hint, /Ask the user first/);
  assert.deepEqual(refused.calls.map((c) => c.command), ["inspect"], "nothing is written");

  const forced = fakeStudio(all);
  const yes = await runInstall({ kit: "admin-panel", force: true }, { send: forced.send });
  assert.equal(yes.ok, true);
  assert.equal(yes.folders, 0);
  assert.ok(!forced.calls.some((c) => c.command === "instance_create"));
  assert.equal(yes.scripts, plan.scripts.length);
});

test("a parent where the kit's server scripts never run is refused before Studio is asked", async () => {
  for (const path of ["ServerStorage", "ServerStorage.ServerScriptService", "Workspace.Map", "ServerScriptServiceOld", "game.ReplicatedStorage"]) {
    const studio = fakeStudio(new Set([path]));
    const no = await runInstall({ kit: "admin-panel", path }, { send: studio.send });
    assert.match(no.error, /admin-panel only runs under ServerScriptService/, path);
    assert.match(no.hint, /inside ServerScriptService/);
    assert.equal(studio.calls.length, 0);
  }
});

test("a second copy elsewhere is refused, force or not, and the hint never suggests one", async () => {
  for (const force of [undefined, true]) {
    const studio = fakeStudio(new Set(["ServerScriptService", "ServerScriptService.Systems", "ServerScriptService.AdminPanel"]));
    const no = await runInstall({ kit: "admin-panel", path: "ServerScriptService.Systems", force }, { send: studio.send });
    assert.equal(no.error, "exists");
    assert.equal(no.path, "ServerScriptService.AdminPanel");
    assert.deepEqual(studio.calls.map((c) => c.command), ["inspect"]);
  }
});

test("another parent, a missing parent, an unknown kit, and a Studio error", async () => {
  for (const path of ["ServerScriptService.Systems", "game.ServerScriptService.Systems", "Game.ServerScriptService.Systems"]) {
    const elsewhere = fakeStudio(new Set(["ServerScriptService.Systems"]));
    const moved = await runInstall({ kit: "admin-panel", path }, { send: elsewhere.send });
    assert.equal(moved.path, "ServerScriptService.Systems.AdminPanel");
  }

  const nowhere = await runInstall({ kit: "admin-panel", path: "ServerScriptService.Nope" }, { send: fakeStudio(new Set()).send });
  assert.match(nowhere.error, /parent not found: ServerScriptService\.Nope/);

  const unknown = await runInstall({ kit: "nope" }, { send: fakeStudio(new Set()).send });
  assert.match(unknown.error, /no kit called "nope"/);
  assert.ok(unknown.kits.some((k) => k.kit === "admin-panel" && k.summary));

  const broken = await runInstall({ kit: "admin-panel" }, { send: async () => ({ error: "TIMEOUT" }) });
  assert.match(broken.error, /inspect failed: TIMEOUT/);
});
