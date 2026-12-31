// The library rule in the tools (lib/luau/gaxia-rule.mjs): new game scripts need
// Gaxia Packages in the place, or a recorded reason for going without.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SKIP_PATH, clearSkip, createGaxiaRule, gaxiaState, skipGaxia } from "../../lib/luau/gaxia-rule.mjs";
import { translate } from "../../lib/actions.mjs";
import { classify } from "../../lib/broker/effects.mjs";

// A small place: which paths exist, whether Gaxia is there, the skip record.
function place({ gaxia = false, legacy = false, scripts = [], skip = null, old = false } = {}) {
  const p = { gaxia, legacy, skip, scripts: new Set(scripts), sent: [] };
  p.send = async (command, payload) => {
    p.sent.push(command);
    if (command === "gaxia_status") {
      if (old) return { error: "unknown command: gaxia_status" };
      return { ok: true, installed: p.gaxia || p.legacy, bundle: p.gaxia ? "1.0.0+abc1234" : undefined };
    }
    if (command === "inspect") {
      return { items: payload.paths.map((path) => {
        if (path === SKIP_PATH) return p.skip === null ? { path, exists: false } : { path, class: "StringValue", props: { Value: p.skip } };
        return p.scripts.has(path) ? { path, class: "ModuleScript" } : { path, exists: false };
      }) };
    }
    if (command === "instance_create") {
      p.skip = payload.items[0].properties.Value;
      return { created: [SKIP_PATH], count: 1 };
    }
    if (command === "instance_set") {
      p.skip = payload.items[0].properties.Value;
      return { updated: 1 };
    }
    if (command === "instance_delete") {
      p.skip = null;
      return { deleted: 1 };
    }
    throw new Error(`unexpected ${command}`);
  };
  return p;
}
const write = (...paths) => ({ items: paths.map((path) => ({ path, source: "return 1" })) });
const NEW = write("ServerScriptService.Systems.RoundManager");

test("a new script in a place without Gaxia is refused, and the answer says what to do", async () => {
  const p = place();
  const r = await createGaxiaRule().before("script_write", NEW, "s1", p.send);
  assert.equal(r.refuse.ok, false);
  assert.equal(r.refuse.code, "GAXIA_MISSING");
  assert.deepEqual(r.refuse.new_scripts, ["ServerScriptService.Systems.RoundManager"]);
  assert.match(r.refuse.error, /Nothing was written/);
  assert.match(r.refuse.error, /plan or brief that doesn't name it/);
  const next = r.refuse.next.join("\n");
  assert.match(next, /script install_gaxia/);
  assert.match(next, /ask the user/);
  assert.match(next, /skip/);
});

test("a refusal is never remembered: the same write goes through once Gaxia is in", async () => {
  const p = place();
  const rule = createGaxiaRule();
  assert.ok((await rule.before("script_write", NEW, "s1", p.send)).refuse);
  p.gaxia = true;
  assert.deepEqual(await rule.before("script_write", NEW, "s1", p.send), {});
});

test("Gaxia in the place, an older or renamed one included: no word, and no second question for ten minutes", async () => {
  for (const kind of [{ gaxia: true }, { legacy: true }]) {
    const p = place(kind);
    let t = 0;
    const rule = createGaxiaRule({ now: () => t });
    assert.deepEqual(await rule.before("script_write", NEW, "s1", p.send), {});
    assert.deepEqual(await rule.before("script_edit", { path: "A" }, "s1", p.send), {});
    assert.deepEqual(p.sent, ["gaxia_status"]);
    t = 11 * 60_000;
    await rule.before("script_write", NEW, "s1", p.send);
    assert.deepEqual(p.sent, ["gaxia_status", "gaxia_status"]);
    await rule.before("script_write", NEW, "s2", p.send); // another Studio is asked itself
    assert.equal(p.sent.length, 3);
  }
});

test("a game already written without Gaxia can be fixed: replacing and editing scripts only adds a notice", async () => {
  const p = place({ scripts: ["ServerScriptService.Old"] });
  let rule;
  for (const [command, payload] of [["script_write", write("ServerScriptService.Old")], ["script_edit", { path: "ServerScriptService.Old", edits: [] }]]) {
    rule = createGaxiaRule();
    const r = await rule.before(command, payload, "s1", p.send);
    assert.equal(r.refuse, undefined);
    assert.equal(r.notice.code, "GAXIA_MISSING");
    assert.match(r.notice.notice, /tell the user/i);
  }
  // the next edits stay quiet for ten minutes
  assert.deepEqual(await rule.before("script_edit", { path: "ServerScriptService.Old", edits: [] }, "s1", p.send), {});
  // one new script among the replaced ones is still a new script
  const mixed = await rule.before("script_write", write("ServerScriptService.Old", "ServerScriptService.New"), "s1", p.send);
  assert.deepEqual(mixed.refuse.new_scripts, ["ServerScriptService.New"]);
});

test("script write's parent + name form and scripts made by instance create or ui build are held to it too", async () => {
  const p = place({ scripts: ["ServerScriptService.Old"] });
  const rule = createGaxiaRule();
  const byName = (name) => ({ items: [{ name, type: "Script", source: "return 1" }] });
  assert.ok((await rule.before("script_write", byName("New"), "s1", p.send)).refuse);
  assert.ok((await rule.before("script_write", byName("Old"), "s1", p.send)).notice);
  const made = { items: [{ class: "Folder", name: "F", parent: "ServerScriptService", children: [{ class: "Script", name: "S", properties: { Source: "print(1)" } }] }] };
  assert.ok((await rule.before("instance_create", made, "s1", p.send)).refuse);
  assert.ok((await rule.before("ui_build", { parent: "StarterGui", tree: { class: "ScreenGui", name: "HUD", children: [{ class: "LocalScript", name: "C", Source: "print(1)" }] } }, "s1", p.send)).refuse);
});

test("an empty script counts too: made without a Source, it would let the next script write in as a change", async () => {
  const rule = createGaxiaRule();
  const p = place();
  for (const payload of [
    { items: [{ class: "ModuleScript", name: "Shop", parent: "ServerScriptService" }] },
    { items: [{ className: "Folder", name: "Systems", parent: "ServerScriptService", children: [{ ClassName: "Script", name: "Shop" }] }] },
    { items: [{ class: "Folder", name: "Systems", children: { class: "LocalScript", name: "Shop" } }] },
    { defaults: { class: "ModuleScript", parent: "ServerScriptService" }, items: [{ name: "Shop" }] },
  ]) {
    const r = await rule.before("instance_create", payload, "s1", p.send);
    assert.equal(r.refuse?.code, "GAXIA_MISSING", JSON.stringify(payload));
    assert.match(r.refuse.new_scripts[0], /Shop$/);
  }
  // an item's own class wins over the default
  assert.deepEqual(await rule.before("instance_create", { defaults: { class: "Script" }, items: [{ class: "Part", name: "P" }] }, "s1", p.send), {});
});

test("ui build over a GUI that already has its script only gets the notice", async () => {
  const p = place({ scripts: ["StarterGui.HUD.Controller"] });
  const tree = (name) => ({ parent: "StarterGui", merge: true, tree: { class: "ScreenGui", name: "HUD", children: [{ class: "LocalScript", name }] } });
  assert.equal((await createGaxiaRule().before("ui_build", tree("Controller"), "s1", p.send)).notice.code, "GAXIA_MISSING");
  assert.deepEqual((await createGaxiaRule().before("ui_build", tree("Other"), "s1", p.send)).refuse.new_scripts, ["StarterGui.HUD.Other"]);
});

test("calls that write no script never ask the place", async () => {
  const p = place();
  const rule = createGaxiaRule();
  assert.deepEqual(await rule.before("instance_create", { items: [{ class: "Part", name: "P" }] }, "s1", p.send), {});
  assert.deepEqual(await rule.before("instance_set", { items: [{ path: "Workspace.P", properties: { Anchored: true } }] }, "s1", p.send), {});
  assert.deepEqual(await rule.before("run_luau", { code: "return 1" }, "s1", p.send), {});
  assert.deepEqual(p.sent, []);
});

test("a recorded skip lets scripts through and is shown, once per ten minutes", async () => {
  const p = place();
  const done = await skipGaxia("ผู้ใช้บอกว่าเกมนี้ไม่ใช้ Gaxia", { send: p.send, today: "2026-12-31" });
  assert.equal(done.ok, true);
  assert.equal(done.status, "skipped");
  assert.equal(done.recorded_at, SKIP_PATH);
  assert.equal(p.skip, "ผู้ใช้บอกว่าเกมนี้ไม่ใช้ Gaxia (2026-12-31)");
  assert.match(done.next, /report/);
  let t = 0;
  const rule = createGaxiaRule({ now: () => t });
  const first = await rule.before("script_write", NEW, "s1", p.send);
  assert.equal(first.refuse, undefined);
  assert.equal(first.notice.code, "GAXIA_SKIPPED");
  assert.equal(first.notice.reason, p.skip);
  assert.deepEqual(await rule.before("script_write", NEW, "s1", p.send), {});
  t = 11 * 60_000;
  assert.equal((await rule.before("script_write", NEW, "s1", p.send)).notice.code, "GAXIA_SKIPPED");
});

test("a skip is refused where Gaxia already is, and a second one replaces the first", async () => {
  const here = place({ gaxia: true });
  const r = await skipGaxia("no", { send: here.send, today: "2026-12-31" });
  assert.equal(r.code, "GAXIA_PRESENT");
  assert.equal(here.skip, null);
  const p = place({ skip: "old (2026-01-01)" });
  await skipGaxia("new", { send: p.send, today: "2026-12-31" });
  assert.equal(p.skip, "new (2026-12-31)");
  assert.ok(!p.sent.includes("instance_create"), "the record is changed, not doubled");
});

test("a failed record is an error, not a skip", async () => {
  const send = async (c) => (c === "gaxia_status" ? { ok: true, installed: false } : c === "inspect" ? { items: [{ exists: false }] } : { created: [], count: 0, errors: ["parent not found"] });
  const r = await skipGaxia("no", { send, today: "2026-12-31" });
  assert.equal(r.ok, false);
  assert.match(r.error, /couldn't record/);
});

test("an install takes the skip record away", async () => {
  const p = place({ gaxia: true, skip: "no (2026-12-31)" });
  assert.equal(await clearSkip(p.send), true);
  assert.equal(p.skip, null);
  assert.equal(await clearSkip(p.send), false);
});

test("forget: an install or a skip is seen at once", async () => {
  const p = place({ skip: "no (2026-12-31)" });
  const rule = createGaxiaRule();
  await rule.before("script_write", NEW, "s1", p.send);
  p.skip = null;
  rule.forget();
  assert.ok((await rule.before("script_write", NEW, "s1", p.send)).refuse);
});

test("a Studio that can't answer never blocks a write, and the result says it wasn't checked", async () => {
  const rule = createGaxiaRule();
  const old = await rule.before("script_write", NEW, "s1", place({ old: true }).send);
  assert.equal(old.refuse, undefined);
  assert.equal(old.notice.code, "GAXIA_NOT_CHECKED");
  const all = await rule.before("script_write", NEW, "all", async () => { throw new Error("not asked"); });
  assert.equal(all.notice.code, "GAXIA_NOT_CHECKED");
});

test("with(): the notice rides a result that wrote something, never an error", () => {
  const rule = createGaxiaRule();
  const notice = { code: "GAXIA_MISSING" };
  assert.deepEqual(rule.with({ written: [] }, { notice }), { written: [], gaxia: notice });
  assert.deepEqual(rule.with({ error: "x" }, { notice }), { error: "x" });
  assert.deepEqual(rule.with({ written: [] }, {}), { written: [] });
});

test("gaxiaState names what the place holds", async () => {
  assert.equal((await gaxiaState(place({ gaxia: true }).send)).state, "present");
  assert.equal((await gaxiaState(place().send)).state, "missing");
  assert.deepEqual(await gaxiaState(place({ skip: "x" }).send), { state: "skipped", reason: "x" });
  assert.equal((await gaxiaState(place({ old: true }).send)).state, "unknown");
});

test("script install_gaxia skip: translated, checked, and kept apart from force", () => {
  assert.deepEqual(translate("script", { action: "install_gaxia", skip: " not in this game " }), { kind: "local", op: "gaxia_install", args: { force: false, skip: "not in this game" } });
  assert.match(translate("script", { action: "install_gaxia", skip: "  " }).error, /skip must say why/);
  assert.match(translate("script", { action: "install_gaxia", skip: true }).error, /skip must say why/);
  assert.match(translate("script", { action: "install_gaxia", skip: "x", force: true }).error, /not both/);
  assert.deepEqual(classify("instance_create", { items: [{ class: "StringValue", name: "__NoGaxiaPackages", parent: "ServerStorage" }] }).paths, [SKIP_PATH]);
});
