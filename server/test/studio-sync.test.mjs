import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classify } from "../lib/effects.mjs";
import { _test, hashText, holderOf, HOLD_IDLE_SECONDS, keyOf, normalize, planSync, readTree, runSync, runSyncStatus } from "../lib/studio-sync.mjs";

// A checkout on disk and the sourcemap Rojo would print for it.
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "sync-test-"));
  const f = (rel) => join(dir, rel);
  await mkdir(f("src/Shared/Lib"), { recursive: true });
  await writeFile(f("src/Shared/A.luau"), "return 'a'\r\n");
  await writeFile(f("src/Shared/Lib/B.luau"), "return 'b'\n");
  await writeFile(f("src/Shared/Prop.rbxm"), "rbxm-bytes");
  await writeFile(f("src/Shared/A.meta.json"), JSON.stringify({ properties: { Disabled: true }, attributes: { Tier: 2 } }));
  const tree = {
    name: "Game", className: "DataModel", children: [{
      name: "ReplicatedStorage", className: "ReplicatedStorage", children: [{
        name: "Shared", className: "Folder", filePaths: [], children: [
          { name: "A", className: "ModuleScript", filePaths: [f("src/Shared/A.luau"), f("src/Shared/A.meta.json")] },
          { name: "Lib", className: "Folder", filePaths: [], children: [{ name: "B", className: "ModuleScript", filePaths: [f("src/Shared/Lib/B.luau")] }] },
          { name: "Prop", className: "Model", filePaths: [f("src/Shared/Prop.rbxm")], children: [{ name: "Inner", className: "Script", filePaths: [] }] },
        ],
      }],
    }],
  };
  return { dir, map: readTree(tree), done: () => rm(dir, { recursive: true, force: true }) };
}

const RS = (...n) => ["ReplicatedStorage", ...n];

test("readTree sorts scripts, models and metas, and marks model insides", async () => {
  const { map, done } = await fixture();
  try {
    assert.deepEqual([...map.scripts.keys()], [keyOf(RS("Shared", "A")), keyOf(RS("Shared", "Lib", "B"))]);
    assert.deepEqual([...map.models.keys()], [keyOf(RS("Shared", "Prop"))]);
    assert.deepEqual([...map.metas.keys()], [keyOf(RS("Shared", "A"))], "a script's .meta.json syncs as properties");
    assert.equal(map.nodes.get(keyOf(RS("Shared", "Prop", "Inner"))).inModel, true);
    assert.deepEqual(map.services, ["ReplicatedStorage"]);
  } finally {
    await done();
  }
});

test("hashes ignore BOM and CRLF, like the plugin's", () => {
  assert.equal(hashText("\uFEFFa\r\nb"), hashText("a\nb"));
  assert.equal(normalize("x\r\ny\rz"), "x\ny\nz");
  assert.match(hashText("x"), /^[0-9a-f]{16}$/);
});

test("planSync sends only scripts that differ, deletes orphans, keeps model insides", async () => {
  const { map, done } = await fixture();
  try {
    const scan = {
      record: null,
      scripts: [
        { path: RS("Shared", "A"), class: "ModuleScript", hash: hashText("return 'a'\n") }, // same
        { path: RS("Shared", "Lib", "B"), class: "ModuleScript", hash: "0000000000000000" }, // changed
        { path: RS("Shared", "Old"), class: "Script", hash: "1" }, // file deleted
        { path: RS("Shared", "Prop", "Inner"), class: "Script", hash: "2" }, // from the model file
        { path: ["ServerScriptService", "Elsewhere"], class: "Script", hash: "3" }, // a service the checkout doesn't own
      ],
    };
    const plan = await planSync(map, scan);
    assert.deepEqual(plan.scriptOps.map((o) => [o.op, o.path.at(-1)]), [["set", "B"]]);
    assert.equal(plan.scriptOps[0].source, "return 'b'\n");
    assert.deepEqual(plan.deletes, [RS("Shared", "Old")]);
    assert.equal(plan.baseline, true, "no record: models are taken as they are");
    assert.deepEqual(plan.modelOps, []);
    assert.ok(plan.want.models[keyOf(RS("Shared", "Prop"))]);
  } finally {
    await done();
  }
});

test("planSync creates missing scripts with folder permissions and replaces changed classes", async () => {
  const { map, done } = await fixture();
  try {
    const plan = await planSync(map, { record: null, scripts: [{ path: RS("Shared", "A"), class: "Script", hash: "x" }] });
    const byName = Object.fromEntries(plan.scriptOps.map((o) => [o.path.at(-1), o]));
    assert.equal(byName.A.op, "replace");
    assert.equal(byName.B.op, "create");
    assert.deepEqual(byName.B.folders, [false, true, true], "never a service; plain directories may be made");
  } finally {
    await done();
  }
});

test("planSync pushes model files whose hash moved since the record, and removes dropped ones", async () => {
  const { map, done } = await fixture();
  try {
    const record = { seq: 3, models: { [keyOf(RS("Shared", "Prop"))]: "stale", [keyOf(RS("Shared", "Gone"))]: "h" }, metas: {} };
    const plan = await planSync(map, { record, scripts: [] });
    assert.deepEqual(plan.modelOps.map((o) => [o.mode, o.path.at(-1)]), [["replace", "Prop"], ["props", "A"]]);
    assert.deepEqual(plan.modelOps[1].node, { $className: "ModuleScript", $properties: { Disabled: true }, $attributes: { Tier: 2 } });
    assert.deepEqual(plan.deletes.at(-1), RS("Shared", "Gone"));
    const inStudio = [
      { path: RS("Shared", "A"), class: "ModuleScript", hash: hashText("return 'a'\n") },
      { path: RS("Shared", "Lib", "B"), class: "ModuleScript", hash: hashText("return 'b'\n") },
    ];
    const same = await planSync(map, { record: { ...record, models: plan.want.models, metas: plan.want.metas }, scripts: inStudio });
    assert.deepEqual(same.modelOps, []);
  } finally {
    await done();
  }
});

test("metas build as a bare instance carrying only their values", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sync-meta-"));
  try {
    await writeFile(join(dir, "init.meta.json"), JSON.stringify({ properties: { Archivable: false } }));
    const tree = { children: [{ name: "Workspace", className: "Workspace", children: [{ name: "Map", className: "Folder", filePaths: [join(dir, "init.meta.json")] }] }] };
    const plan = await planSync(readTree(tree), { record: { models: {}, metas: {} }, scripts: [] });
    assert.deepEqual(plan.modelOps[0].node, { $className: "Folder", $properties: { Archivable: false } });
    assert.deepEqual(plan.modelOps[0].props, ["Archivable"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("chunkOps keeps each call under the size cap", () => {
  const big = "x".repeat(400_000);
  const chunks = _test.chunkOps([{ source: big }, { source: big }, { source: "y" }]);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[1].length, 2);
});

test("holderOf: released and idle holds don't count", () => {
  const now = 1_000_000;
  assert.equal(holderOf(null, now), null);
  assert.equal(holderOf({ at: now - 10, released: true }, now), null);
  assert.equal(holderOf({ at: now - HOLD_IDLE_SECONDS, checkout: "c" }, now), null);
  assert.equal(holderOf({ at: now - 120, checkout: "c" }, now).minutes_ago, 2);
});

test("runSync refuses another checkout's hold and changes nothing", async () => {
  const { dir, done } = await fixture();
  try {
    await writeFile(join(dir, "default.project.json"), JSON.stringify({ name: "G", tree: { $className: "DataModel" } }));
    const sent = [];
    const send = async (command, payload) => {
      sent.push(command);
      return { ok: true, record: { checkout: "C:\\other", at: Date.now() / 1000, session: "Other #1" }, scripts: [] };
    };
    const r = await runSync({ project: dir }, { send });
    if (r.error?.includes("rojo CLI")) return; // no rojo on this machine: the hold check can't be reached
    assert.equal(r.code, "SYNC_HELD");
    assert.deepEqual(sent, ["sync_scan"]);
  } finally {
    await done();
  }
});

test("runSyncStatus reports the record without a project", async () => {
  const r = await runSyncStatus({}, { send: async () => ({ ok: true, record: { checkout: "C:\\g", branch: "main", commit: "abc", at: Date.now() / 1000, session: "S #1", dirtyCount: 0 } }) });
  assert.equal(r.studio_holds.branch, "main");
  assert.equal(r.studio_holds.held, true);
});

test("effects: sync_apply writes its paths and the record; deletes are destructive", () => {
  const c = classify("sync_apply", { ops: [{ op: "set", path: RS("A") }], deletes: [RS("B")] });
  assert.equal(c.effect, "write");
  assert.ok(c.paths.includes("ReplicatedStorage.A") && c.paths.includes("ReplicatedStorage.B") && c.paths.includes("ServerStorage.__GaxiaSync"));
  assert.equal(c.destructive, true);
  assert.equal(classify("sync_apply", { ops: [{ op: "set", path: RS("A") }], deletes: [] }).destructive, false);
  assert.equal(classify("sync_scan", {}).effect, "read");
  assert.equal(classify("sync_read", { scripts: [RS("A")] }).effect, "read");
  const d = classify("sync_apply", { deletes: [{ path: RS("B"), expect: "0123456789abcdef", expect_desc: [] }] });
  assert.ok(d.paths.includes("ReplicatedStorage.B") && d.destructive);
});

test("only uncommitted files the project maps count, and git's -z output parses", async () => {
  const { _test: _unused, placeDirty, porcelainPaths } = await import("../lib/studio-sync.mjs");
  assert.deepEqual(porcelainPaths("?? a b.png\0R  new.luau\0old.luau\0 M src/x.luau\0"), ["a b.png", "new.luau", "src/x.luau"]);
  const { dir, map, done } = await fixture();
  try {
    const at = (rel) => ({ path: rel, abs: join(dir, rel) });
    const dirty = [at("assets/host.png"), at("src/Shared/A.luau"), at("src/Shared/Lib/New/C.luau"), at("AGENTS.md")];
    assert.deepEqual(placeDirty(dirty, map), ["src/Shared/A.luau", "src/Shared/Lib/New/C.luau"]);
  } finally {
    await done();
  }
});

test("a model the place lacks is rebuilt even on a baseline sync; CRLF doesn't count as a change", async () => {
  const { dir, map, done } = await fixture();
  try {
    const json = join(dir, "src/Shared/Remote.model.json");
    await writeFile(json, '{\n  "className": "RemoteEvent"\n}\n');
    const tree = { children: [{ name: "ReplicatedStorage", className: "ReplicatedStorage", children: [{ name: "Remote", className: "RemoteEvent", filePaths: [json] }] }] };
    const m2 = readTree(tree);
    const first = await planSync(m2, { record: null, scripts: [], missing: [RS("Remote")] });
    assert.equal(first.baseline, true);
    assert.deepEqual(first.modelOps.map((o) => o.path), [RS("Remote")]);
    await writeFile(json, '{\r\n  "className": "RemoteEvent"\r\n}\r\n');
    const again = await planSync(m2, { record: { models: first.want.models, metas: {} }, scripts: [] });
    assert.deepEqual(again.modelOps, []);
    assert.ok(map); // fixture's own map unused here
  } finally {
    await done();
  }
});

test("scoped projects: scripts under a node without $path (or ignoring unknowns) are never deleted", async () => {
  const { keepsUnknown } = await import("../lib/studio-sync.mjs");
  const { dir, map, done } = await fixture();
  try {
    const project = join(dir, "default.project.json");
    await writeFile(project, JSON.stringify({ name: "G", tree: { $className: "DataModel", ReplicatedStorage: { Shared: { $path: "src/Shared" } }, Workspace: { $path: "src/Workspace", $ignoreUnknownInstances: true } } }));
    map.keepsUnknown = await keepsUnknown(project, map);
    assert.ok(map.keepsUnknown.has(keyOf(RS())) && map.keepsUnknown.has(keyOf(["Workspace"])));
    assert.ok(!map.keepsUnknown.has(keyOf(RS("Shared"))));
    const plan = await planSync(map, {
      record: null,
      scripts: [
        { path: RS("StudioOwned"), class: "Script", hash: "1" }, // the service keeps unknown children
        { path: RS("Shared", "Old"), class: "Script", hash: "2" }, // under a $path folder: deleted
      ],
    });
    assert.deepEqual(plan.deletes, [RS("Shared", "Old")]);
  } finally {
    await done();
  }
});

test("review fixes: model-root scripts stay, json->luau isn't deleted, metas reset and follow fresh scripts", async () => {
  const { map, done } = await fixture();
  try {
    // A script directly under a model file's root that the sourcemap doesn't list belongs to the file.
    const keep = await planSync(map, { record: null, scripts: [{ path: RS("Shared", "Prop", "Unlisted"), class: "Script", hash: "1" }] });
    assert.deepEqual(keep.deletes, []);

    // A recorded model path that is now a script file isn't deleted.
    const record = { seq: 1, models: { [keyOf(RS("Shared", "A"))]: "old-json-module" }, metas: {}, metaProps: {} };
    const moved = await planSync(map, { record, scripts: [{ path: RS("Shared", "A"), class: "ModuleScript", hash: hashText("return 'a'\n") }] });
    assert.ok(!moved.deletes.some((d) => keyOf(d) === keyOf(RS("Shared", "A"))));

    // A script created this sync gets its meta even on a baseline sync.
    const created = await planSync(map, { record: null, scripts: [] });
    assert.ok(created.modelOps.some((o) => o.mode === "props" && o.path.at(-1) === "A"));
    assert.deepEqual(created.want.metaProps[keyOf(RS("Shared", "A"))], ["Disabled"]);

    // Properties an earlier meta set and this one dropped are reset.
    const was = { seq: 2, models: created.want.models, metas: { [keyOf(RS("Shared", "A"))]: "older" }, metaProps: { [keyOf(RS("Shared", "A"))]: ["Disabled", "RunContext"] } };
    const reset = await planSync(map, { record: was, scripts: [{ path: RS("Shared", "A"), class: "ModuleScript", hash: hashText("return 'a'\n") }, { path: RS("Shared", "Lib", "B"), class: "ModuleScript", hash: hashText("return 'b'\n") }] });
    assert.deepEqual(reset.modelOps.find((o) => o.mode === "props").reset, ["RunContext"]);

    // A deleted meta whose instance stays: everything it set goes.
    const gone = { ...was, metas: { [keyOf(RS("Shared", "Lib", "B"))]: "h" }, metaProps: { [keyOf(RS("Shared", "Lib", "B"))]: ["Disabled"] } };
    const cleared = await planSync(map, { record: gone, scripts: [] });
    const op = cleared.modelOps.find((o) => o.path.at(-1) === "B");
    assert.deepEqual([op.mode, op.reset, op.node.$className], ["props", ["Disabled"], "ModuleScript"]);
  } finally {
    await done();
  }
});

test("a sync with failures is never a match or publish-ready", async () => {
  const send = async () => ({ ok: true, record: { checkout: "C:\g", commit: "abc", at: Date.now() / 1000, dirtyCount: 0, failedCount: 2 } });
  const r = await runSyncStatus({}, { send });
  assert.match(r.studio_holds.incomplete, /2 changes failed/);
});

test("project-file values: recorded quietly, reported only when they change", async () => {
  const { keepsUnknown } = await import("../lib/studio-sync.mjs");
  const { dir, map, done } = await fixture();
  try {
    const project = join(dir, "default.project.json");
    const write = (fov) => writeFile(project, JSON.stringify({ name: "G", tree: { $className: "DataModel", ReplicatedStorage: { Shared: { $path: "src/Shared" } }, Workspace: { $className: "Workspace", $properties: { Gravity: fov } } } }));
    await write(196.2);
    map.keepsUnknown = await keepsUnknown(project, map);
    const first = await planSync(map, { record: null, scripts: [] });
    assert.deepEqual(first.inlineChanged, []);
    await write(50);
    map.keepsUnknown = await keepsUnknown(project, map);
    const later = await planSync(map, { record: { models: {}, metas: {}, inline: first.want.inline }, scripts: [] });
    assert.deepEqual(later.inlineChanged, ["Workspace"]);
  } finally {
    await done();
  }
});
