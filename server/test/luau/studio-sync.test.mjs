import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { classify } from "../../lib/broker/effects.mjs";
import {
  _test, dotted, formatManifest, gitRepo, hashText, holderOf, HOLD_IDLE_SECONDS, jsonValueHash, keepsUnknown, keyOf, MANIFEST, manifestName,
  normalize, planSync, readTree, resolveBase, runSync, runSyncPull, runSyncStatus, scriptHash, SYNC_PROTO, undotted,
} from "../../lib/luau/studio-sync.mjs";

const RS = (...n) => ["ReplicatedStorage", ...n];
const SH = (...n) => RS("Shared", ...n);
const label = (names) => dotted(names);
const bytesHash = (b) => createHash("sha256").update(b).digest("hex").slice(0, 16);
const valueHash = (type, text) => createHash("sha256").update(`${type}:${text}`, "utf8").digest("hex").slice(0, 16);

// ---------------------------------------------------------------------------
// A checkout on disk and the sourcemap Rojo would print for it (a small Rojo: scripts by suffix,
// init files, .rbxm and .model.json models, .meta.json beside or inside).

const scriptClass = (f) => (/\.server\.(luau|lua)$/i.test(f) ? "Script" : /\.client\.(luau|lua)$/i.test(f) ? "LocalScript" : "ModuleScript");
const SCRIPT = /^(.*?)(\.server|\.client)?\.(luau|lua)$/i;

function dirNode(name, dir) {
  const entries = readdirSync(dir).sort();
  const init = entries.find((e) => /^init(\.server|\.client)?\.(luau|lua)$/i.test(e));
  const node = { name, className: init ? scriptClass(init) : "Folder", filePaths: init ? [join(dir, init)] : [], children: [] };
  if (entries.includes("init.meta.json")) node.filePaths.push(join(dir, "init.meta.json"));
  const metas = new Map();
  for (const e of entries) {
    const f = join(dir, e);
    if (/^init\./i.test(e) || e === MANIFEST) continue;
    if (/\.meta\.json$/i.test(e)) {
      metas.set(e.replace(/\.meta\.json$/i, ""), f);
      continue;
    }
    if (readdirSync(dir, { withFileTypes: true }).find((d) => d.name === e).isDirectory()) node.children.push(dirNode(e, f));
    else if (SCRIPT.test(e)) node.children.push({ name: SCRIPT.exec(e)[1], className: scriptClass(e), filePaths: [f] });
    else if (/\.rbxm$/i.test(e)) node.children.push({ name: e.slice(0, -5), className: "Model", filePaths: [f] });
    else if (/\.model\.json$/i.test(e)) node.children.push({ name: e.slice(0, -11), className: JSON.parse(readFileSync(f, "utf8")).className, filePaths: [f] });
  }
  for (const c of node.children) if (metas.has(c.name)) c.filePaths.push(metas.get(c.name));
  return node;
}

const sourcemap = (dir) => ({
  name: "G", className: "DataModel", filePaths: [join(dir, "default.project.json")],
  children: [{ name: "ReplicatedStorage", className: "ReplicatedStorage", children: [dirNode("Shared", join(dir, "src/Shared"))] }],
});

async function writeProject(dir, extra = {}) {
  await writeFile(join(dir, "default.project.json"), JSON.stringify({ name: "G", tree: { $className: "DataModel", ReplicatedStorage: { Shared: { $path: "src/Shared" } } }, ...extra }));
}

/** `load` for runSync / runSyncPull: the project in `dir`, mapped as it is on disk now. */
const loader = (dir) => async () => {
  const proj = { file: join(dir, "default.project.json"), dir };
  const map = readTree(sourcemap(dir));
  map.keepsUnknown = await keepsUnknown(proj.file, map);
  return { proj, map };
};

async function files(dir, entries) {
  for (const [rel, text] of Object.entries(entries)) {
    await mkdir(dirname(join(dir, rel)), { recursive: true });
    await writeFile(join(dir, rel), text);
  }
}

// The planSync fixture: A (+ meta), Lib.B, a model Prop.
async function fixture() {
  const dir = realpathSync.native(await mkdtemp(join(tmpdir(), "sync-test-")));
  await writeProject(dir);
  await files(dir, {
    "src/Shared/A.luau": "return 'a'\r\n",
    "src/Shared/Lib/B.luau": "return 'b'\n",
    "src/Shared/Prop.rbxm": "rbxm-bytes",
    "src/Shared/A.meta.json": JSON.stringify({ properties: { Disabled: true }, attributes: { Tier: 2 } }),
  });
  const { map } = await loader(dir)();
  return { dir, map, done: () => rm(dir, { recursive: true, force: true }) };
}

const A = SH("A");
const B = SH("Lib", "B");
const PROP = SH("Prop");
const hA = scriptHash("ModuleScript", "return 'a'\n");
const hB = scriptHash("ModuleScript", "return 'b'\n");
const fProp = bytesHash("rbxm-bytes");

/** `inspect` for planSync when nothing is at the asked paths (a create's path is free). */
const absent = async (paths) => paths.map((path) => ({ path, exists: false }));
/** A base for planSync: { "kind:dotted": entry }. */
const baseOf = (entries) => ({ get: (k) => entries[k], keys: () => Object.keys(entries), head: entries });
const sc = (path, hash, cls = "ModuleScript") => ({ path, class: cls, hash });
// The fixture's scripts as Studio would have them unchanged.
const same = () => [sc(A, hA), sc(B, hB)];

// ---------------------------------------------------------------------------
// readTree, hashes, small helpers

test("readTree sorts scripts, models and metas, and marks model insides", async () => {
  const { map, done } = await fixture();
  try {
    assert.deepEqual([...map.scripts.keys()].sort(), [keyOf(A), keyOf(B)].sort());
    assert.deepEqual([...map.models.keys()], [keyOf(PROP)]);
    assert.deepEqual([...map.metas.keys()], [keyOf(A)], "a script's .meta.json syncs as properties");
    assert.deepEqual(map.services, ["ReplicatedStorage"]);
  } finally {
    await done();
  }
});

test("hashes ignore BOM and CRLF, like the plugin's; the class is part of a script's hash", () => {
  assert.equal(hashText("\uFEFFa\r\nb"), hashText("a\nb"));
  assert.equal(normalize("x\r\ny\rz"), "x\ny\nz");
  assert.match(hashText("x"), /^[0-9a-f]{16}$/);
  assert.equal(scriptHash("Script", "x\r\n"), hashText("Script\0x\n"));
  assert.notEqual(scriptHash("Script", "x"), scriptHash("LocalScript", "x"));
  assert.equal(jsonValueHash(true, "p"), valueHash("boolean", "true"));
  assert.equal(jsonValueHash({ Int32: 3 }, "p"), valueHash("number", "3"));
  assert.equal(jsonValueHash("Client", "p"), undefined, "a property's string may be an enum: unknown");
  assert.equal(jsonValueHash(0.1, "a"), undefined, "floats may not survive Studio's tostring");
});

test("dotted paths round-trip, including names that aren't identifiers", () => {
  for (const names of [SH("A"), ["Workspace", "My Part", "a.b", 'q"x']]) assert.deepEqual(undotted(dotted(names)), names);
  assert.equal(dotted(["Workspace", "My Part"]), 'Workspace["My Part"]');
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

test("the manifest is sorted with one key per line", () => {
  const text = formatManifest({ "script:b": { hash: "2", path: "b.luau" }, "model:a": { fp: "1", file: "f" } });
  assert.equal(text, '{\n"model:a": {"file":"f","fp":"1"},\n"script:b": {"hash":"2","path":"b.luau"}\n}\n');
  assert.deepEqual(JSON.parse(text)["script:b"], { hash: "2", path: "b.luau" });
  assert.equal(formatManifest({}), "{\n}\n");
});

// ---------------------------------------------------------------------------
// planSync: scripts, every row of the three-way table

test("scripts: neither side changed, or only Studio did: nothing is written", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB } });
    const plan = await planSync(map, { scripts: [sc(A, hA), sc(B, "studio-b")] }, { base });
    assert.deepEqual(plan.scriptOps, []);
    assert.deepEqual(plan.conflicts.filter((c) => !c.name), []);
    assert.deepEqual(plan.kept, [label(B)], "Studio's B is kept, not a conflict");
  } finally {
    await done();
  }
});

test("scripts: only the checkout changed: set with what Studio must still hold", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: "old-b" } });
    const plan = await planSync(map, { scripts: [sc(A, hA), sc(B, "old-b")] }, { base });
    assert.deepEqual(plan.scriptOps.map((o) => [o.op, o.path.at(-1), o.expect]), [["set", "B", "old-b"]]);
    assert.equal(plan.scriptOps[0].source, "return 'b'\n");
    assert.deepEqual(plan.conflicts, []);
  } finally {
    await done();
  }
});

test("scripts: both changed to the same text is nothing; to different texts a conflict", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: "old-b" } });
    const sameResult = await planSync(map, { scripts: same() }, { base });
    assert.deepEqual([sameResult.scriptOps, sameResult.kept, sameResult.conflicts.filter((c) => !c.name)], [[], [], []]);
    const differ = await planSync(map, { scripts: [sc(A, hA), sc(B, "studio-b")] }, { base });
    assert.deepEqual(differ.conflicts.map((c) => [c.path, c.kind]), [[label(B), "changed_both"]]);
  } finally {
    await done();
  }
});

test("scripts: both sides changed B differently is SYNC_CONFLICTS material", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: "base-b" } });
    const plan = await planSync(map, { scripts: [sc(A, hA), sc(B, "studio-b")] }, { base });
    assert.deepEqual(plan.conflicts.map((c) => [c.path, c.kind, c.studio, c.checkout]), [[label(B), "changed_both", "studio-b", hB]]);
    assert.deepEqual(plan.scriptOps, []);
  } finally {
    await done();
  }
});

test("scripts: a class change is a replace that keeps the children Studio has", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: "was-a" }, [`script:${label(B)}`]: { hash: hB } });
    const asked = [];
    const inspect = async (paths) => {
      asked.push(...paths);
      return [{ path: A, exists: true, class: "Script", descendants: [{ path: SH("A", "Child"), class: "Folder" }], state: true, refs: [] }];
    };
    const plan = await planSync(map, { scripts: [sc(A, "was-a", "Script"), sc(B, hB)] }, { base, inspect });
    assert.deepEqual(asked, [A]);
    assert.deepEqual(plan.scriptOps.map((o) => [o.op, o.class, o.expect]), [["replace", "ModuleScript", "was-a"]]);
    assert.deepEqual(plan.scriptOps[0].expect_desc, [{ path: SH("A", "Child"), class: "Folder" }]);
    const referenced = await planSync(map, { scripts: [sc(A, "was-a", "Script"), sc(B, hB)] }, {
      base, inspect: async () => [{ path: A, exists: true, descendants: [], state: false, refs: [{ from: ["Workspace", "V"], property: "Value", to: A }] }],
    });
    assert.deepEqual(referenced.conflicts.map((c) => c.kind), ["referenced_from_outside"]);
    assert.deepEqual(referenced.scriptOps, []);
  } finally {
    await done();
  }
});

test("scripts: deleted in Studio is kept unless the checkout changed it too", async () => {
  const { map, done } = await fixture();
  try {
    const kept = await planSync(map, { scripts: [sc(B, hB)] }, { base: baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB } }) });
    assert.deepEqual([kept.scriptOps, kept.kept], [[], [`${label(A)} (deleted in Studio)`]]);
    const clash = await planSync(map, { scripts: [sc(B, hB)] }, { base: baseOf({ [`script:${label(A)}`]: { hash: "older" }, [`script:${label(B)}`]: { hash: hB } }) });
    assert.deepEqual(clash.conflicts.map((c) => [c.path, c.kind]), [[label(A), "deleted_in_studio"]]);
  } finally {
    await done();
  }
});

test("scripts with no base: only a create of a path sync never saw; anything else conflicts", async () => {
  const { map, done } = await fixture();
  try {
    const fresh = await planSync(map, { scripts: [] }, { inspect: absent });
    assert.deepEqual(fresh.scriptOps.map((o) => [o.op, o.path.at(-1)]).sort(), [["create", "A"], ["create", "B"]]);
    assert.deepEqual(fresh.scriptOps.find((o) => o.path.at(-1) === "B").folders, [false, true, true], "never a service; plain directories may be made");
    const seen = await planSync(map, { record: { seen: [label(A)] }, scripts: [sc(B, hB)] });
    assert.deepEqual(seen.conflicts.map((c) => [c.path, c.kind]), [[label(A), "deleted_in_studio"]]);
    const differs = await planSync(map, { scripts: [sc(A, "studio-a"), sc(B, hB)] });
    assert.deepEqual(differs.conflicts.map((c) => [c.path, c.kind]), [[label(A), "no_base"]]);
    const equal = await planSync(map, { scripts: same() });
    assert.deepEqual([equal.scriptOps, equal.conflicts.filter((c) => !c.name)], [[], []], "T == F needs no base");
  } finally {
    await done();
  }
});

test("scripts: a create where Studio has something that isn't a script is a conflict overwrite_studio can't resolve", async () => {
  const { map, done } = await fixture();
  try {
    // Studio has a Folder named A (someone's work): the scan sees no script there.
    const folderAtA = async (paths) => paths.map((path) => (keyOf(path) === keyOf(A) ? { path, exists: true, class: "Folder", descendants: [], state: true, refs: [] } : { path, exists: false }));
    const plan = await planSync(map, { scripts: [sc(B, hB)], meta_values: [{ path: A, values: { "a:Tier": valueHash("number", "7") } }] }, { inspect: folderAtA, overwrite: [label(A)] });
    assert.deepEqual(plan.conflicts.map((c) => [c.path, c.kind, c.studio]), [[label(A), "occupied_in_studio", "Folder"]]);
    assert.deepEqual(plan.scriptOps, []);
    // No answer for the path counts as occupied too.
    const unknown = await planSync(map, { scripts: [sc(B, hB)] });
    assert.deepEqual(unknown.conflicts.map((c) => [c.path, c.kind]), [[label(A), "occupied_in_studio"]]);
  } finally {
    await done();
  }
});

test("duplicates and unreadable scripts count as changed in Studio and are never resolved by overwrite_studio", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: "old-a" }, [`script:${label(B)}`]: { hash: "old-b" } });
    const scan = { scripts: [{ path: A, class: "ModuleScript", unreadable: true, duplicate: true }, { path: B, class: "ModuleScript", unreadable: true }], duplicates: [A] };
    const plan = await planSync(map, scan, { base, overwrite: [label(A), label(B)] });
    assert.deepEqual(plan.conflicts.filter((c) => !c.name).map((c) => [c.path, c.kind]), [[label(A), "duplicate"], [label(B), "unreadable"]], "listed once per path");
    assert.deepEqual(plan.scriptOps, []);
    const unchanged = await planSync(map, scan, { base: baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB } }) });
    assert.deepEqual(unchanged.kept.sort(), [label(A), label(B)].sort(), "the checkout didn't change them: Studio's stay");
  } finally {
    await done();
  }
});

test("overwrite_studio resolves only the listed paths", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: "base-a" }, [`script:${label(B)}`]: { hash: "base-b" } });
    const scan = { scripts: [sc(A, "studio-a"), sc(B, "studio-b")], meta_values: [{ path: A, values: { "p:Disabled": valueHash("boolean", "true"), "a:Tier": valueHash("number", "2") } }] };
    const plan = await planSync(map, scan, { base, overwrite: [label(B)] });
    assert.deepEqual(plan.conflicts.map((c) => c.path), [label(A)]);
    assert.deepEqual(plan.overwritten, [label(B)]);
    assert.deepEqual(plan.scriptOps.map((o) => [o.op, o.path.at(-1), o.expect]), [["set", "B", "studio-b"]]);
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// planSync: deletes

const studioOnly = (...n) => sc(SH(...n), `h-${n.join(".")}`, "Script");

test("deletes: a Studio script with no base is never deleted (only_in_studio)", async () => {
  const { map, done } = await fixture();
  try {
    const plan = await planSync(map, { scripts: [...same(), studioOnly("Old"), { path: ["ServerScriptService", "Elsewhere"], class: "Script", hash: "3" }, sc(SH("Prop", "Inner"), "2", "Script")] });
    assert.deepEqual(plan.deletes, []);
    assert.deepEqual(plan.onlyInStudio, [label(SH("Old"))], "a service the project doesn't own, and model insides, aren't listed");
  } finally {
    await done();
  }
});

test("deletes: the base knows it and Studio still has the base's: deleted, with what it must still hold", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`script:${label(SH("Old"))}`]: { hash: "h-Old" } });
    const inspect = async () => [{ path: SH("Old"), exists: true, class: "Script", descendants: [], state: false, refs: [] }];
    const plan = await planSync(map, { scripts: [...same(), studioOnly("Old")] }, { base, inspect });
    assert.deepEqual(plan.deletes, [{ path: SH("Old"), expect: "h-Old", expect_desc: [] }]);
    const changed = await planSync(map, { scripts: [...same(), { ...studioOnly("Old"), hash: "edited" }] }, { base, inspect });
    assert.deepEqual(changed.conflicts.map((c) => [c.path, c.kind]), [[label(SH("Old")), "changed_in_studio"]]);
    assert.deepEqual(changed.deletes, []);
  } finally {
    await done();
  }
});

test("deletes: children Studio added, or Studio state, block; children deleted by the same rule go with it", async () => {
  const { map, done } = await fixture();
  try {
    const entries = { [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`script:${label(SH("Old"))}`]: { hash: "h-Old" } };
    const node = (path, descendants, state = false) => ({ path, exists: true, class: "Script", descendants, state, refs: [] });
    const scan = { scripts: [...same(), studioOnly("Old"), studioOnly("Old", "Kid")] };
    // Kid has no base entry: Studio added it.
    const withKid = await planSync(map, scan, { base: baseOf(entries), inspect: async () => [node(SH("Old"), [{ path: SH("Old", "Kid"), class: "Script" }])] });
    assert.deepEqual(withKid.conflicts.map((c) => [c.path, c.kind, c.studio]), [[label(SH("Old")), "has_studio_children", [label(SH("Old", "Kid"))]]]);
    assert.deepEqual(withKid.onlyInStudio, [label(SH("Old", "Kid"))]);
    // A non-script child (a Folder of values) blocks too.
    const folder = await planSync(map, { scripts: [...same(), studioOnly("Old")] }, { base: baseOf(entries), inspect: async () => [node(SH("Old"), [{ path: SH("Old", "Values"), class: "Folder" }])] });
    assert.deepEqual(folder.conflicts.map((c) => c.kind), ["has_studio_children"]);
    // Kid known to the base: both go, and only the top is sent.
    const both = { ...entries, [`script:${label(SH("Old", "Kid"))}`]: { hash: "h-Old.Kid" } };
    const gone = await planSync(map, scan, {
      base: baseOf(both),
      inspect: async () => [node(SH("Old"), [{ path: SH("Old", "Kid"), class: "Script" }]), node(SH("Old", "Kid"), [])],
    });
    assert.deepEqual(gone.conflicts, []);
    assert.deepEqual(gone.deletes, [{ path: SH("Old"), expect: "h-Old", expect_desc: [{ path: SH("Old", "Kid"), class: "Script", expect: "h-Old.Kid" }] }], "the nested delete's own expectation goes with the top");
    // An attribute or tag anywhere in it.
    const state = await planSync(map, { scripts: [...same(), studioOnly("Old")] }, { base: baseOf(entries), inspect: async () => [node(SH("Old"), [], true)] });
    assert.deepEqual(state.conflicts.map((c) => c.kind), ["has_studio_state"]);
    // overwrite_studio never resolves these.
    const forced = await planSync(map, { scripts: [...same(), studioOnly("Old")] }, { base: baseOf(entries), overwrite: [label(SH("Old"))], inspect: async () => [node(SH("Old"), [], true)] });
    assert.deepEqual([forced.conflicts.map((c) => c.kind), forced.deletes], [["has_studio_state"], []]);
  } finally {
    await done();
  }
});

test("deletes: something outside pointing into it blocks the delete, whatever overwrite_studio says", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`script:${label(SH("Old"))}`]: { hash: "h-Old" } });
    const inspect = async () => [{ path: SH("Old"), exists: true, class: "Script", descendants: [], state: false, refs: [{ from: ["Workspace", "Link"], property: "Value", to: SH("Old") }] }];
    const plan = await planSync(map, { scripts: [...same(), studioOnly("Old")] }, { base, inspect, overwrite: [label(SH("Old"))] });
    assert.deepEqual(plan.conflicts.map((c) => [c.path, c.kind, c.studio]), [[label(SH("Old")), "referenced_from_outside", ["Workspace.Link.Value -> ReplicatedStorage.Shared.Old"]]]);
    assert.deepEqual(plan.deletes, []);
  } finally {
    await done();
  }
});

test("deletes: an unreadable or duplicated script is never deleted", async () => {
  const { map, done } = await fixture();
  try {
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`script:${label(SH("Old"))}`]: { hash: "h-Old" } });
    const plan = await planSync(map, { scripts: [...same(), { path: SH("Old"), class: "Script", unreadable: true }] }, { base });
    assert.deepEqual(plan.conflicts.map((c) => [c.path, c.kind]), [[label(SH("Old")), "unreadable"]]);
    const dup = await planSync(map, { scripts: [...same(), { path: SH("Old"), class: "Script", unreadable: true, duplicate: true }], duplicates: [SH("Old")] }, { base });
    assert.deepEqual(dup.conflicts.map((c) => c.kind), ["duplicate"]);
    assert.deepEqual([plan.deletes, dup.deletes], [[], []]);
  } finally {
    await done();
  }
});

test("a replace, rebuild or delete Studio's inspect didn't answer in full is a conflict (unreadable), never a go", async () => {
  const { map, done } = await fixture();
  try {
    const noAnswer = async () => [];
    const noRefs = async (paths) => paths.map((path) => ({ path, exists: true, class: "Script", descendants: [], state: false }));
    const noDesc = async (paths) => paths.map((path) => ({ path, exists: true, class: "Script", state: false, refs: [] }));
    const kinds = (plan) => plan.conflicts.filter((c) => !c.name).map((c) => [c.path, c.kind]);
    // A class change (replace).
    const replaceBase = baseOf({ [`script:${label(A)}`]: { hash: "was-a" }, [`script:${label(B)}`]: { hash: hB } });
    const replaceScan = { scripts: [sc(A, "was-a", "Script"), sc(B, hB)] };
    for (const inspect of [noAnswer, noRefs, noDesc]) {
      const plan = await planSync(map, replaceScan, { base: replaceBase, inspect, overwrite: [label(A)] });
      assert.deepEqual([kinds(plan), plan.scriptOps], [[[label(A), "unreadable"]], []]);
    }
    // A rebuild.
    for (const inspect of [noAnswer, noRefs]) {
      const plan = await planSync(map, modelScan("fp1"), { base: modelBase("fp1", "old-file"), inspect });
      assert.deepEqual([kinds(plan), plan.modelOps.filter((o) => o.mode === "replace")], [[[label(PROP), "unreadable"]], []]);
    }
    // A delete.
    const delBase = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`script:${label(SH("Old"))}`]: { hash: "h-Old" } });
    for (const inspect of [noAnswer, noRefs, noDesc]) {
      const plan = await planSync(map, { scripts: [...same(), studioOnly("Old")] }, { base: delBase, inspect });
      assert.deepEqual([kinds(plan), plan.deletes], [[[label(SH("Old")), "unreadable"]], []]);
    }
  } finally {
    await done();
  }
});

test("a path the HEAD manifest knows, trusted or not, counts as seen: Studio deleting it is never undone by a create", async () => {
  const { map, done } = await fixture();
  try {
    // The manifest has A (pull found it in Studio), but its entry isn't trusted here; Studio has
    // since deleted A and the place record never saw it (pull doesn't write the record).
    const head = { [`script:${label(A)}`]: { path: "src/Shared/A.luau", blob: "x", hash: hA }, [`model:${label(PROP)}`]: { path: "src/Shared/Prop.rbxm", blob: "y", file: fProp, fp: "fp1" } };
    const base = { get: () => undefined, keys: () => [], head };
    const plan = await planSync(map, { scripts: [sc(B, hB)], missing: [PROP] }, { base, inspect: absent });
    assert.deepEqual(plan.conflicts.filter((c) => !c.name).map((c) => [c.path, c.kind]).sort(), [[label(A), "deleted_in_studio"], [label(PROP), "deleted_in_studio"]].sort());
    assert.deepEqual([plan.scriptOps, plan.modelOps.filter((o) => o.mode === "replace")], [[], []]);
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// planSync: models

const metaSame = { path: A, values: { "p:Disabled": valueHash("boolean", "true"), "a:Tier": valueHash("number", "2") } };
const modelScan = (fp, extra = {}) => ({ scripts: same(), model_fps: fp === "missing" ? [] : [{ path: PROP, fp }], missing: fp === "missing" ? [PROP] : [], meta_values: [metaSame], ...extra });
const modelBase = (fp, file) => baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`model:${label(PROP)}`]: { fp, file } });

test("models: every row of the three-way table", async () => {
  const { map, done } = await fixture();
  try {
    const none = await planSync(map, modelScan("fp1"), { base: modelBase("fp1", fProp) });
    assert.deepEqual([none.modelOps, none.kept, none.conflicts], [[], [], []], "neither changed");
    const checkout = await planSync(map, modelScan("fp1"), { base: modelBase("fp1", "old-file"), inspect: async () => [{ path: PROP, exists: true, descendants: [], state: false, refs: [] }] });
    assert.deepEqual(checkout.modelOps.map((o) => [o.mode, o.expect_fp, o.fileHash]), [["replace", "fp1", fProp]], "only the file changed: rebuilt");
    const studio = await planSync(map, modelScan("fp2"), { base: modelBase("fp1", fProp) });
    assert.deepEqual([studio.modelOps, studio.kept], [[], [label(PROP)]], "only Studio changed: kept");
    const both = await planSync(map, modelScan("fp2"), { base: modelBase("fp1", "old-file") });
    assert.deepEqual(both.conflicts.map((c) => [c.path, c.kind]), [[label(PROP), "changed_both"]]);
    const gone = await planSync(map, modelScan("missing"), { base: modelBase("fp1", fProp) });
    assert.deepEqual(gone.kept, [`${label(PROP)} (deleted in Studio)`]);
    const goneBoth = await planSync(map, modelScan("missing"), { base: modelBase("fp1", "old-file") });
    assert.deepEqual(goneBoth.conflicts.map((c) => c.kind), ["deleted_in_studio"]);
    const referenced = await planSync(map, modelScan("fp1"), {
      base: modelBase("fp1", "old-file"),
      inspect: async () => [{ path: PROP, exists: true, descendants: [], state: false, refs: [{ from: ["Workspace", "Weld"], property: "Part0", to: [...PROP, "Base"] }] }],
    });
    assert.deepEqual(referenced.conflicts.map((c) => [c.kind, c.studio]), [["referenced_from_outside", ['Workspace.Weld.Part0 -> ReplicatedStorage.Shared.Prop.Base']]]);
    assert.deepEqual(referenced.modelOps, []);
    const unreadable = await planSync(map, modelScan("x", { model_fps: [{ path: PROP, unreadable: true }] }), { base: modelBase("fp1", "old-file") });
    assert.deepEqual(unreadable.conflicts.map((c) => c.kind), ["unreadable"], "an unstable fingerprint reads as changed");
  } finally {
    await done();
  }
});

test("models with no base: created where Studio never had them, else left as they are", async () => {
  const { map, done } = await fixture();
  try {
    const create = await planSync(map, modelScan("missing"));
    assert.deepEqual(create.modelOps.filter((o) => o.mode === "replace").map((o) => [o.path.at(-1), o.expect_fp]), [["Prop", undefined]]);
    const seen = await planSync(map, modelScan("missing", { record: { built: { [label(PROP)]: { file: "x", fp: "y" } } } }));
    assert.deepEqual(seen.conflicts.map((c) => [c.path, c.kind]), [[label(PROP), "deleted_in_studio"]]);
    const present = await planSync(map, modelScan("fp9"));
    assert.deepEqual([present.modelOps.filter((o) => o.mode === "replace"), present.unverified], [[], [label(PROP)]], "first sync: no rebuild");
    const built = await planSync(map, modelScan("fp9", { record: { built: { [label(PROP)]: { file: fProp, fp: "fp9" } } } }));
    assert.deepEqual([built.unverified, built.conflicts], [[], []], "Studio holds exactly what this file built");
    const edited = await planSync(map, modelScan("fpX", { record: { built: { [label(PROP)]: { file: fProp, fp: "fp9" } } } }));
    assert.deepEqual(edited.unverified, [label(PROP)], "the same file but Studio changed the model since: not taken as built");
    const editedWithBase = await planSync(map, modelScan("fpX", { record: { built: { [label(PROP)]: { file: fProp, fp: "fp9" } } } }), { base: modelBase("fp9", "old-file") });
    assert.deepEqual(editedWithBase.conflicts.map((c) => c.kind), ["changed_both"]);
  } finally {
    await done();
  }
});

test("models: a base model the checkout doesn't own the folder of is never deleted (only_in_studio)", async () => {
  const { map, done } = await fixture();
  try {
    const OLD = SH("OldProp");
    const FAR = ["Workspace", "Thing"];
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`model:${label(OLD)}`]: { fp: "fpOld", file: "f" }, [`model:${label(FAR)}`]: { fp: "fpFar", file: "g" } });
    const inspect = async (paths) => paths.map((path) => ({ path, exists: true, descendants: [], state: false, refs: [] }));
    const scan = { scripts: same(), model_fps: [{ path: PROP, fp: "p" }, { path: OLD, fp: "fpOld" }, { path: FAR, fp: "fpFar" }], meta_values: [metaSame] };
    // Shared keeps unknown instances ($ignoreUnknownInstances), and no file maps Workspace.
    map.keepsUnknown = new Set([keyOf(RS("Shared"))]);
    const plan = await planSync(map, scan, { base, inspect });
    assert.deepEqual(plan.deletes, []);
    assert.deepEqual(plan.onlyInStudio.sort(), [label(FAR), label(OLD)].sort());
  } finally {
    await done();
  }
});

test("models: a model whose file the checkout removed follows the delete rule", async () => {
  const { map, done } = await fixture();
  try {
    const OLD = SH("OldProp");
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`model:${label(OLD)}`]: { fp: "fpOld", file: "f" } });
    const inspect = async () => [{ path: OLD, exists: true, descendants: [{ path: [...OLD, "Part"], class: "Part" }], state: false, refs: [] }];
    const scan = (fp) => ({ scripts: same(), model_fps: [{ path: PROP, fp: "p" }, { path: OLD, fp }], meta_values: [metaSame] });
    const plan = await planSync(map, scan("fpOld"), { base, inspect });
    assert.deepEqual(plan.deletes, [{ path: OLD, expect: "fpOld", expect_desc: [{ path: [...OLD, "Part"], class: "Part" }] }]);
    const changed = await planSync(map, scan("edited"), { base, inspect });
    assert.deepEqual([changed.conflicts.map((c) => c.kind), changed.deletes], [["changed_in_studio"], []]);
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// planSync: metas, per name

const H = { t: valueHash("boolean", "true"), f: valueHash("boolean", "false"), n1: valueHash("number", "1"), n2: valueHash("number", "2"), n3: valueHash("number", "3") };
const metaBase = (values) => baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`meta:${label(A)}`]: { values, file: "base-file" } });
const metaScan = (values) => ({ scripts: same(), model_fps: [{ path: PROP, fp: "p" }], meta_values: [{ path: A, values }] });

test("metas: a name is written only when Studio still has the base's value", async () => {
  const { map, done } = await fixture();
  try {
    // The file says Disabled = true, Tier = 2.
    const write = await planSync(map, metaScan({ "p:Disabled": H.f, "a:Tier": H.n2 }), { base: metaBase({ "p:Disabled": H.f, "a:Tier": H.n2 }) });
    const op = write.modelOps.find((o) => o.mode === "props");
    assert.deepEqual([op.props, op.attrs, op.expect_values], [["Disabled"], [], { "p:Disabled": H.f }], "only the checkout changed Disabled");
    const kept = await planSync(map, metaScan({ "p:Disabled": H.t, "a:Tier": H.n3 }), { base: metaBase({ "p:Disabled": H.t, "a:Tier": H.n2 }) });
    assert.deepEqual([kept.modelOps.filter((o) => o.mode === "props"), kept.kept], [[], [`${label(A)} a:Tier`]], "only Studio changed Tier");
    const clash = await planSync(map, metaScan({ "p:Disabled": H.t, "a:Tier": H.n3 }), { base: metaBase({ "p:Disabled": H.t, "a:Tier": H.n1 }) });
    assert.deepEqual(clash.conflicts.map((c) => [c.path, c.kind, c.name]), [[label(A), "changed_both", "a:Tier"]]);
    const added = await planSync(map, metaScan({ "p:Disabled": H.t }), { base: metaBase({ "p:Disabled": H.t }) });
    assert.deepEqual(added.modelOps.find((o) => o.mode === "props").attrs, ["Tier"], "an attribute the base lacked was absent: the checkout added it");
    const none = await planSync(map, metaScan({ "p:Disabled": H.t, "a:Tier": H.n2 }), { base: metaBase({}) });
    assert.deepEqual([none.modelOps.filter((o) => o.mode === "props"), none.conflicts], [[], []], "T == F");
  } finally {
    await done();
  }
});

test("metas: names a meta stopped listing are reported, never cleared; no base conflicts", async () => {
  const { map, done } = await fixture();
  try {
    const left = await planSync(map, metaScan({ "p:Disabled": H.t, "a:Tier": H.n2, "a:Old": H.n1 }), { base: metaBase({ "p:Disabled": H.t, "a:Tier": H.n2, "a:Old": H.n1 }) });
    assert.deepEqual(left.metaLeft, [`${label(A)} a:Old`]);
    assert.ok(!left.modelOps.some((o) => o.reset || o.clear), "no reset or clear");
    const noBase = await planSync(map, metaScan({ "p:Disabled": H.f, "a:Tier": H.n2 }), { base: baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB } }) });
    assert.deepEqual(noBase.conflicts.map((c) => [c.kind, c.name]), [["no_base", "p:Disabled"]]);
  } finally {
    await done();
  }
});

test("metas: a script this sync creates gets all its meta's names, against a rescan", async () => {
  const { map, done } = await fixture();
  try {
    const plan = await planSync(map, { scripts: [sc(B, hB)], missing: [A] }, { inspect: absent });
    assert.deepEqual(plan.conflicts, []);
    const op = plan.modelOps.find((o) => o.mode === "props");
    assert.deepEqual([op.fresh, op.props, op.attrs], [true, ["Disabled"], ["Tier"]]);
    assert.deepEqual(op.node, { $className: "ModuleScript", $properties: { Disabled: true }, $attributes: { Tier: 2 } });
  } finally {
    await done();
  }
});

test("project-file values: recorded quietly, reported only when they change", async () => {
  const { dir, map, done } = await fixture();
  try {
    const project = join(dir, "default.project.json");
    const write = (g) => writeFile(project, JSON.stringify({ name: "G", tree: { $className: "DataModel", ReplicatedStorage: { Shared: { $path: "src/Shared" } }, Workspace: { $className: "Workspace", $properties: { Gravity: g } } } }));
    await write(196.2);
    map.keepsUnknown = await keepsUnknown(project, map);
    const first = await planSync(map, { scripts: same() });
    assert.deepEqual(first.inlineChanged, []);
    await write(50);
    map.keepsUnknown = await keepsUnknown(project, map);
    const later = await planSync(map, { record: { inline: first.want.inline }, scripts: same() });
    assert.deepEqual(later.inlineChanged, ["Workspace"]);
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// The base in git: the manifest at HEAD, the trust walk, own pushes.

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
// The branch a checkout is on: pull runs on `studio`, or on the branch the caller names.
const onBranch = (dir) => git(dir, "branch", "--show-current");
const commit = (dir, msg) => {
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", msg);
  return git(dir, "rev-parse", "HEAD");
};

async function repoFixture(entries = { "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n" }) {
  const dir = realpathSync.native(await mkdtemp(join(tmpdir(), "sync-git-")));
  git(dir, "init", "-q");
  git(dir, "checkout", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.com"], ["core.autocrlf", "false"]]) git(dir, "config", k, v);
  await writeProject(dir);
  await files(dir, entries);
  commit(dir, "init");
  return { dir, load: loader(dir), done: () => rm(dir, { recursive: true, force: true }) };
}

/**
 * A pretend Studio: scripts, models and other instances by path, with attribute values, answering
 * sync_scan, sync_read and sync_apply as the plugin does (expectations checked before each write).
 */
function fakeStudio() {
  const s = { scripts: new Map(), models: new Map(), others: new Map(), metaVals: new Map(), metaTypes: new Map(), extra: new Map(), refs: new Map(), state: new Set(), record: null, sent: [], calls: [] };
  s.script = (names, cls, source) => s.scripts.set(keyOf(names), { path: names, class: cls, source });
  s.source = (names) => s.scripts.get(keyOf(names))?.source;
  // A value as Studio would store it: its hash (a float keeps the text Studio gives it).
  s.valueOf = (v) => (typeof v === "number" ? valueHash("number", String(v)) : jsonValueHash(v, "a"));
  const under = (names) => [...s.scripts.values(), ...s.models.values(), ...s.others.values()].filter((e) => e.path.length > names.length && keyOf(e.path.slice(0, names.length)) === keyOf(names));
  const hashOf = (names) => {
    const e = s.scripts.get(keyOf(names));
    return e ? scriptHash(e.class, e.source) : s.models.get(keyOf(names))?.fp ?? (s.others.has(keyOf(names)) ? `other-${s.others.get(keyOf(names)).class}` : undefined);
  };
  const classOf = (names) => (s.scripts.get(keyOf(names)) ?? s.models.get(keyOf(names)) ?? s.others.get(keyOf(names)))?.class;
  const remove = (names) => {
    for (const e of under(names)) s.scripts.delete(keyOf(e.path)) || s.models.delete(keyOf(e.path)) || s.others.delete(keyOf(e.path));
    s.scripts.delete(keyOf(names));
    s.models.delete(keyOf(names));
    s.others.delete(keyOf(names));
  };
  s.send = async (cmd, p) => {
    s.sent.push(cmd);
    s.calls.push([cmd, p]);
    if (cmd === "sync_scan") {
      if (p.record_only) return { ok: true, record: s.record };
      const out = { ok: true, ...(s.proto === null ? {} : { sync_proto: s.proto ?? 2 }), record: s.record, scripts: [], duplicates: [], missing: [], model_fps: [], meta_values: [], inspect: [] };
      for (const e of s.scripts.values()) if ((p.services ?? []).includes(e.path[0])) out.scripts.push({ path: e.path, class: e.class, hash: scriptHash(e.class, e.source) });
      for (const names of p.models ?? []) {
        const m = s.models.get(keyOf(names));
        if (m) out.model_fps.push({ path: names, fp: m.fp });
        else if (hashOf(names)) out.model_fps.push({ path: names, fp: hashOf(names) });
        else out.missing.push(names);
      }
      for (const m of p.metas ?? []) {
        if (hashOf(m.path)) out.meta_values.push({ path: m.path, values: { ...(s.metaVals.get(keyOf(m.path)) ?? {}) }, types: { ...(s.metaTypes.get(keyOf(m.path)) ?? {}) } });
        else out.missing.push(m.path);
      }
      for (const names of p.inspect ?? []) {
        if (!hashOf(names)) out.inspect.push({ path: names, exists: false });
        else {
          const descendants = [...under(names).map((e) => ({ path: e.path, class: e.class })), ...(s.extra.get(keyOf(names)) ?? [])];
          out.inspect.push({ path: names, exists: true, class: classOf(names), descendants, state: s.state.has(keyOf(names)), refs: s.refs.get(keyOf(names)) ?? [] });
        }
      }
      return out;
    }
    if (cmd === "sync_read") {
      // As the plugin does: once the sources pass the budget, the rest are deferred (the first never is).
      const budget = s.readBudget ?? p.max_chars ?? Infinity;
      let size = 0;
      const deferred = [];
      const listed = (p.scripts ?? []).filter((names, i) => {
        const n = s.source(names)?.length ?? 0;
        if (i > 0 && (deferred.length || size + n > budget)) {
          deferred.push(names);
          return false;
        }
        size += n;
        return true;
      });
      return {
        ok: true,
        ...(deferred.length ? { deferred } : {}),
        scripts: listed.map((names) => (s.scripts.has(keyOf(names)) ? { path: names, class: s.scripts.get(keyOf(names)).class, source: s.source(names) } : { path: names, missing: true })),
        models: (p.models ?? []).map((names) => {
          const m = s.models.get(keyOf(names));
          if (!m) return { path: names, missing: true };
          // As the plugin does: a model holding references outside it that aren't Rojo links has no data.
          return m.outsideRefs ? { path: names, fp: m.fp, outside_refs: m.outsideRefs } : { path: names, data: Buffer.from(m.bytes).toString("base64"), fp: m.fp };
        }),
      };
    }
    if (cmd === "sync_apply") {
      const changed = [];
      const moved = (path, why) => changed.push({ path, why });
      for (const op of p.ops ?? []) {
        if (op.op === "create") {
          if (hashOf(op.path)) moved(op.path, "exists");
          else s.script(op.path, op.class, op.source);
        } else if (hashOf(op.path) !== op.expect) moved(op.path, "changed in Studio");
        else s.script(op.path, op.class, op.source);
      }
      const fps = [];
      const metaValues = [];
      const built = p.data ? JSON.parse(Buffer.from(p.data, "base64").toString()) : [];
      for (const m of p.models ?? []) {
        const b = built[m.index - 1];
        if (m.mode === "props") {
          if (!hashOf(m.path)) {
            moved(m.path, "gone");
            continue;
          }
          const vals = s.metaVals.get(keyOf(m.path)) ?? {};
          const skipped = [];
          // As the plugin does: each name's value right after the write (or the file's, found there).
          const confirmed = {};
          for (const n of [...m.props.map((x) => `p:${x}`), ...m.attrs.map((x) => `a:${x}`)]) {
            const v = n.startsWith("p:") ? b.node.$properties[n.slice(2)] : b.node.$attributes[n.slice(2)];
            const want = s.valueOf(v);
            if (vals[n] !== want && vals[n] !== (m.expect_values ?? {})[n]) {
              skipped.push(n);
              continue;
            }
            vals[n] = want;
            confirmed[n] = want;
          }
          s.metaVals.set(keyOf(m.path), vals);
          metaValues.push({ path: m.path, values: confirmed });
          if (skipped.length) moved(m.path, `changed in Studio: ${skipped.join(", ")}`);
          continue;
        }
        if ((hashOf(m.path) ?? undefined) !== m.expect_fp) moved(m.path, "changed in Studio");
        else {
          s.models.set(keyOf(m.path), { path: m.path, class: "Model", fp: `fp-${b.file}`, bytes: "rebuilt" });
          fps.push({ path: m.path, fp: `fp-${b.file}` });
        }
      }
      for (const r of p.relink ?? []) if (hashOf(r.path) !== r.fp) moved(r.path, "changed before relink");
      for (const d of p.deletes ?? []) {
        if (hashOf(d.path) !== d.expect) moved(d.path, "changed in Studio");
        else if ((d.expect_desc ?? []).some((e) => e.expect !== undefined && hashOf(e.path) !== e.expect)) moved(d.path, "something in it changed");
        else remove(d.path);
      }
      if (p.record) s.record = { ...p.record, seq: (s.record?.seq ?? 0) + 1, at: Date.now() / 1000 };
      return { ok: true, changed, failed_paths: changed.map((c) => c.path), fps, ...(metaValues.length ? { meta_values: metaValues } : {}) };
    }
    throw new Error(`unexpected ${cmd}`);
  };
  /** The sync_apply payloads sent so far. */
  s.applies = () => s.calls.filter(([c]) => c === "sync_apply").map(([, p]) => p);
  return s;
}

const fakeBuild = async (ops) => ({ batches: [{ ops, data: Buffer.from(JSON.stringify(ops.map((o) => ({ file: o.fileHash ?? null, node: o.node ?? null })))).toString("base64") }] });

test("pull, commit, merge studio, sync: Studio-only edits are kept, the checkout's are written", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a2'\n"); // edited in Studio
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(SH("C"), "ModuleScript", "return 'c'\n"); // added in Studio

    git(dir, "checkout", "-q", "-b", "studio");
    const pulled = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(pulled.ok, true, JSON.stringify(pulled));
    assert.equal(pulled.first_pull, true);
    assert.deepEqual(pulled.written.sort(), ["src/Shared/A.luau", "src/Shared/C.luau"]);
    assert.equal(await readFile(join(dir, "src/Shared/C.luau"), "utf8"), "return 'c'\n");
    const manifest = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    assert.deepEqual(Object.keys(manifest).sort(), [`script:${label(A)}`, `script:${label(B)}`, `script:${label(SH("C"))}`].sort());
    assert.equal(manifest[`script:${label(A)}`].hash, scriptHash("ModuleScript", "return 'a2'\n"));
    assert.ok(!studio.sent.includes("sync_apply"), "pull never writes the place");
    commit(dir, "pull");

    git(dir, "checkout", "-q", "-b", "feature", "main");
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'b2'\n");
    commit(dir, "feature work");
    git(dir, "merge", "-q", "--no-edit", "studio"); // a clean merge: B's entry is trusted though the file is the feature's
    studio.script(A, "ModuleScript", "return 'a3'\n"); // edited again in Studio

    const preview = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.equal(preview.dry_run, true, JSON.stringify(preview));
    assert.deepEqual(preview.would, { set: [label(B)] }, JSON.stringify(preview));
    assert.ok(!studio.sent.includes("sync_apply"), "dry_run changes nothing");

    const r = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.set, [label(B)]);
    assert.deepEqual(r.kept_studio, [label(A)]);
    assert.equal(studio.source(B), "return 'b2'\n");
    assert.equal(studio.source(A), "return 'a3'\n", "Studio's edit stays");
    assert.deepEqual(studio.record.seen.sort(), [label(A), label(B), label(SH("C"))].sort());

    // The own push: B is now based on what this worktree wrote, A is not recorded (kept).
    const pushed = JSON.parse(await readFile(join(git(dir, "rev-parse", "--absolute-git-dir"), "gaxia-sync-pushed.json"), "utf8"));
    assert.deepEqual(Object.keys(pushed["default.project.json"]), [`script:${label(B)}`]);
    const again = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual([again.ok, again.would], [true, {}], "nothing left to do");

    // Both sides change A: all or nothing.
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'a4'\n");
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'b3'\n");
    commit(dir, "more");
    studio.sent.length = 0;
    const blocked = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(blocked.code, "SYNC_CONFLICTS");
    assert.deepEqual(blocked.conflicts.map((c) => [c.path, c.kind]), [[label(A), "changed_both"]]);
    assert.ok(!studio.sent.includes("sync_apply"), "nothing was changed, not even B");
    assert.match(blocked.fix, /sync_pull/);
    const dryBlocked = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual([dryBlocked.code, dryBlocked.dry_run], ["SYNC_CONFLICTS", true]);

    const forced = await runSync({ project: dir, overwrite_studio: [label(A)] }, { send: studio.send, load, build: fakeBuild });
    assert.equal(forced.ok, true, JSON.stringify(forced));
    assert.deepEqual([forced.overwritten, studio.source(A), studio.source(B)], [[label(A)], "return 'a4'\n", "return 'b3'\n"]);
  } finally {
    await done();
  }
});

test("own pushes: a reset or a branch switch leaves them unused", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    git(dir, "checkout", "-q", "-b", "studio");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    git(dir, "checkout", "-q", "-b", "feature");
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'mine'\n");
    commit(dir, "mine");
    const r = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(r.set, [label(B)]);

    const proj = { file: join(dir, "default.project.json"), dir };
    const K = `script:${label(B)}`;
    const mine = { hash: scriptHash("ModuleScript", "return 'mine'\n") };
    assert.deepEqual((await resolveBase(await gitRepo(dir), proj)).get(K), mine, "own push first");

    // Back to before the push's commit: the push is from a commit HEAD doesn't contain.
    git(dir, "reset", "-q", "--hard", "studio");
    assert.equal((await resolveBase(await gitRepo(dir), proj)).get(K).hash, scriptHash("ModuleScript", "return 'b'\n"), "the manifest's, not the push");
    // Studio holds 'mine', which this checkout no longer knows as its own: Studio's, kept.
    const after = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual([after.would, after.kept_studio], [{}, [label(B)]]);
    // And with a change of its own there, a conflict, not an overwrite.
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'again'\n");
    commit(dir, "again");
    const clash = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(clash.conflicts?.map((c) => c.kind), ["changed_both"]);

    // Another branch with its own history.
    git(dir, "checkout", "-q", "-b", "other", "main");
    assert.equal((await resolveBase(await gitRepo(dir), proj)).get(K), undefined);
  } finally {
    await done();
  }
});

test("own pushes are used only while the HEAD manifest entry they were made against stands (no ABA)", async () => {
  const { dir, done } = await repoFixture();
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const repo = await gitRepo(dir);
    const K = `script:${label(B)}`;
    const gitDir = git(dir, "rev-parse", "--absolute-git-dir");
    await writeFile(join(gitDir, "gaxia-sync-pushed.json"), JSON.stringify({ "default.project.json": { [K]: { value: { hash: "pushed" }, manifest: null, head: repo.head } } }));
    assert.deepEqual((await resolveBase(repo, proj)).get(K), { hash: "pushed" });
    // A pull merged since (file and manifest committed together): one base, the manifest's.
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'pulled'\n");
    const entry = { path: "src/Shared/Lib/B.luau", blob: git(dir, "hash-object", "src/Shared/Lib/B.luau"), hash: scriptHash("ModuleScript", "return 'pulled'\n") };
    await writeFile(join(dir, MANIFEST), formatManifest({ [K]: entry }));
    commit(dir, "pull");
    assert.deepEqual((await resolveBase(await gitRepo(dir), proj)).get(K), entry);
  } finally {
    await done();
  }
});

test("the trust walk: a merge resolved with ours and a manifest line without its file are untrusted", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'studio'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    git(dir, "checkout", "-q", "-b", "studio");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    const KA = `script:${label(A)}`;
    const KB = `script:${label(B)}`;
    let base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [], "the pull's commit has the files it describes");

    // A feature changed A too and merged studio keeping its own A.
    git(dir, "checkout", "-q", "-b", "feature", "main");
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'feature'\n");
    commit(dir, "feature");
    git(dir, "merge", "-q", "--no-edit", "-X", "ours", "studio");
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'feature'\n");
    base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [KA]);
    assert.equal(base.get(KA), undefined);
    assert.ok(base.get(KB), "B's file followed its entry (unchanged and equal to the blob)");
    const r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(r.conflicts.map((c) => [c.path, c.kind]), [[label(A), "no_base"]], "must conflict, not overwrite Studio");

    // A manifest line cherry-picked without its file.
    git(dir, "checkout", "-q", "-b", "picked", "main");
    const entries = JSON.parse(git(dir, "show", `studio:${MANIFEST}`));
    await writeFile(join(dir, MANIFEST), formatManifest({ [KA]: entries[KA] }));
    commit(dir, "just the manifest");
    base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [KA]);
    // ... and one committed with its file is trusted.
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'studio2'\n");
    const withFile = { path: entries[KA].path, blob: git(dir, "hash-object", "src/Shared/A.luau"), hash: scriptHash("ModuleScript", "return 'studio2'\n") };
    await writeFile(join(dir, MANIFEST), formatManifest({ [KA]: withFile }));
    commit(dir, "with the file");
    base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, []);
    assert.deepEqual(base.get(KA), withFile);
  } finally {
    await done();
  }
});

test("the trust walk: a merge is trusted only when its file is the clean three-way merge with what pull wrote", async () => {
  const lines = (edit = {}) => Array.from({ length: 9 }, (_, i) => edit[i + 1] ?? `line${i + 1}`).join("\n") + "\n";
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": lines(), "src/Shared/Lib/B.luau": "return 'b'\n" });
  const clones = [];
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const KA = `script:${label(A)}`;
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", lines({ 2: "STUDIO2", 8: "STUDIO8" })); // Studio changed two hunks
    studio.script(B, "ModuleScript", "return 'b'\n");
    git(dir, "checkout", "-q", "-b", "studio");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");

    // -X ours where one of Studio's hunks conflicts: the merge keeps STUDIO8 (so the file differs
    // from the first parent's) but drops STUDIO2.
    git(dir, "checkout", "-q", "-b", "ours", "main");
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 2: "FEATURE2" }));
    commit(dir, "feature");
    git(dir, "merge", "-q", "--no-edit", "-X", "ours", "studio");
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), lines({ 2: "FEATURE2", 8: "STUDIO8" }));
    let base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [KA]);
    let r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(r.conflicts?.map((c) => [c.path, c.kind]), [[label(A), "no_base"]], "must conflict: Studio's STUDIO2 isn't in the file");

    // The same done as a squash: no second parent to check against, and the file isn't the blob.
    git(dir, "checkout", "-q", "-b", "squash", "main");
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 2: "FEATURE2" }));
    commit(dir, "feature");
    git(dir, "merge", "-q", "--squash", "-X", "ours", "studio");
    commit(dir, "squashed");
    base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [KA]);
    r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(r.conflicts?.map((c) => [c.path, c.kind]), [[label(A), "no_base"]]);

    // A clean merge of a feature that changed another hunk: the file has all of Studio's changes.
    git(dir, "checkout", "-q", "-b", "clean", "main");
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 5: "FEATURE5" }));
    commit(dir, "feature");
    git(dir, "merge", "-q", "--no-edit", "studio");
    base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual([base.untrusted, base.shallow], [[], false]);
    r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual([r.ok, r.would], [true, { set: [label(A)] }], JSON.stringify(r));

    // A shallow clone of that same branch can't tell: no manifest entry is trusted.
    const shallowDir = realpathSync.native(await mkdtemp(join(tmpdir(), "sync-shallow-")));
    clones.push(shallowDir);
    git(shallowDir, "clone", "-q", "--depth", "1", "--branch", "clean", `file:///${dir.replace(/\\/g, "/")}`, "c");
    const cloned = join(shallowDir, "c");
    base = await resolveBase(await gitRepo(cloned), { file: join(cloned, "default.project.json"), dir: cloned });
    assert.deepEqual([base.shallow, base.untrusted.sort()], [true, [KA, `script:${label(B)}`].sort()]);
    r = await runSync({ project: cloned, dry_run: true }, { send: studio.send, load: loader(cloned), build: fakeBuild });
    assert.deepEqual(r.conflicts?.map((c) => [c.path, c.kind]), [[label(A), "no_base"]]);
    assert.match(r.shallow_clone, /git fetch --unshallow/);
  } finally {
    for (const c of clones) await rm(c, { recursive: true, force: true });
    await done();
  }
});

test("the trust walk: a merge git's merge-ort resolves like histogram (and not like myers) is trusted", async () => {
  // A fixture where `git merge-file` with myers and with histogram both merge cleanly but differently.
  const text = (...l) => l.join("\n") + "\n";
  const baseText = text("a", "a", "a", "a", "c", "c", "c", "c");
  const studioText = text("a", "a", "a", "a", "a", "c", "c", "c");
  const featureText = text("end", "a", "a", "a", "a", "c", "c", "c");
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": baseText, "src/Shared/Lib/B.luau": "return 'b'\n" });
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", studioText);
    studio.script(B, "ModuleScript", "return 'b'\n");
    git(dir, "checkout", "-q", "-b", "studio");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    git(dir, "checkout", "-q", "-b", "feature", "main");
    await writeFile(join(dir, "src/Shared/A.luau"), featureText);
    commit(dir, "feature");
    git(dir, "merge", "-q", "--no-edit", "studio");
    const merged = await readFile(join(dir, "src/Shared/A.luau"), "utf8");

    // The fixture does what it says: myers and histogram differ, and the merge took histogram's.
    const scratch = realpathSync.native(await mkdtemp(join(tmpdir(), "sync-mf-")));
    try {
      await files(scratch, { ours: featureText, base: baseText, theirs: studioText });
      const mf = (...algo) => execFileSync("git", ["merge-file", "-p", ...algo, "ours", "base", "theirs"], { cwd: scratch, encoding: "utf8" });
      assert.notEqual(mf(), mf("--diff-algorithm=histogram"));
      assert.equal(merged, mf("--diff-algorithm=histogram"));
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }

    const base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [], "a clean merge with everything Studio changed");
    assert.equal(base.get(`script:${label(A)}`).hash, scriptHash("ModuleScript", studioText));
  } finally {
    await done();
  }
});

test("the trust walk: an entry whose commit deleted its file is untrusted", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    // The entry changes in the commit that removes its file: the file changed, but follows nothing.
    const KA = `script:${label(A)}`;
    const entries = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    await writeFile(join(dir, MANIFEST), formatManifest({ ...entries, [KA]: { ...entries[KA], hash: "edited" } }));
    await unlink(join(dir, "src/Shared/A.luau"));
    commit(dir, "entry without its file");
    const base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [KA]);
    assert.equal(base.get(KA), undefined);
  } finally {
    await done();
  }
});

test("each project file has its own manifest: a narrower project never reads another's base", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    assert.equal(manifestName(join(dir, "default.project.json")), MANIFEST);
    assert.equal(manifestName(join(dir, "scripts.project.json")), ".gaxia-sync.scripts.json");
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    const K = `script:${label(A)}`;
    assert.ok((await resolveBase(await gitRepo(dir), { file: join(dir, "default.project.json"), dir })).get(K));
    const other = await resolveBase(await gitRepo(dir), { file: join(dir, "scripts.project.json"), dir });
    assert.deepEqual([other.get(K), other.keys()], [undefined, []]);
    // The conflicts' fix names that project's own manifest.
    studio.script(A, "ModuleScript", "return 'studio'\n");
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'mine'\n");
    commit(dir, "both");
    const named = async () => ({ ...(await load()), proj: { file: join(dir, "scripts.project.json"), dir } });
    const r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load: named, build: fakeBuild });
    assert.equal(r.code, "SYNC_CONFLICTS");
    assert.match(r.fix, /\.gaxia-sync\.scripts\.json together/);
  } finally {
    await done();
  }
});

test("the manifest is read at HEAD: an uncommitted one is ignored", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'studio'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    // Pulled but never committed, then the files discarded: no base.
    git(dir, "checkout", "--", ".");
    const r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(r.conflicts.map((c) => [c.path, c.kind]), [[label(A), "no_base"]], "Studio's edit is still protected");
  } finally {
    await done();
  }
});

test("runSync: a project that maps the manifest is an error; another checkout's hold is refused", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.record = { checkout: "C:\\other", at: Date.now() / 1000, session: "Other #1" };
    const held = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(held.code, "SYNC_HELD");
    assert.deepEqual(studio.sent, ["sync_scan"]);
    const mapped = async () => {
      const l = await load();
      l.map.files.add(join(dir, MANIFEST).toLowerCase());
      return l;
    };
    assert.match((await runSync({ project: dir }, { send: studio.send, load: mapped })).error, /globIgnorePaths/);
    assert.match((await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load: mapped })).error, /globIgnorePaths/);
  } finally {
    await done();
  }
});

test("runSync: deletes and creates go out with what Studio must hold; the record keeps built and seen", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Old.server.luau": "print(1)\n", "src/Shared/Prop.rbxm": "v1" });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(SH("Old"), "Script", "print(1)\n");
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp-v1", bytes: "v1" });
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await unlink(join(dir, "src/Shared/Old.server.luau"));
    await writeFile(join(dir, "src/Shared/New.luau"), "return 'new'\n");
    await writeFile(join(dir, "src/Shared/Prop.rbxm"), "v2");
    commit(dir, "work");
    const r = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual([r.delete, r.create, r.models], [[label(SH("Old"))], [label(SH("New"))], [`${label(PROP)} (rebuilt)`]]);
    assert.equal(studio.source(SH("Old")), undefined);
    assert.equal(studio.models.get(keyOf(PROP)).fp, `fp-${bytesHash("v2")}`);
    assert.deepEqual(studio.record.built[label(PROP)], { file: bytesHash("v2"), fp: `fp-${bytesHash("v2")}` });
    assert.ok(studio.record.seen.includes(label(SH("New"))));
    const pushed = JSON.parse(await readFile(join(git(dir, "rev-parse", "--absolute-git-dir"), "gaxia-sync-pushed.json"), "utf8"))["default.project.json"];
    assert.deepEqual(Object.keys(pushed).sort(), [`model:${label(PROP)}`, `script:${label(SH("New"))}`].sort());
  } finally {
    await done();
  }
});

test("runSync: what Studio changed during the sync is skipped and never recorded as pushed", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'b2'\n");
    commit(dir, "work");
    const send = async (cmd, p) => {
      if (cmd === "sync_apply" && p.ops) studio.script(B, "ModuleScript", "return 'meanwhile'\n");
      return studio.send(cmd, p);
    };
    const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
    assert.equal(r.ok, false);
    assert.deepEqual(r.changed_during_sync, [`${label(B)}: changed in Studio`]);
    assert.equal(studio.source(B), "return 'meanwhile'\n");
    assert.ok(!existsSync(join(git(dir, "rev-parse", "--absolute-git-dir"), "gaxia-sync-pushed.json")), "nothing recorded");
  } finally {
    await done();
  }
});

test("runSync: a create that finds something at its path is skipped, and its meta is never written there", async () => {
  const N = SH("N");
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/N.luau": "return 'n'\n", "src/Shared/N.meta.json": JSON.stringify({ attributes: { Tier: 2 } }) });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    // A Folder N someone made, with their attribute, already there at the scan: a conflict.
    studio.others.set(keyOf(N), { path: N, class: "Folder" });
    studio.metaVals.set(keyOf(N), { "a:Tier": studio.valueOf(7) });
    const blocked = await runSync({ project: dir, overwrite_studio: [label(N)] }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(blocked.conflicts?.map((c) => [c.path, c.kind, c.studio]), [[label(N), "occupied_in_studio", "Folder"]]);
    assert.deepEqual(studio.applies(), []);

    // Made during the sync, after the scan: the create is skipped and the meta isn't sent at all.
    studio.others.delete(keyOf(N));
    studio.metaVals.delete(keyOf(N));
    const send = async (cmd, p) => {
      if (cmd === "sync_apply" && p.ops?.some((o) => keyOf(o.path) === keyOf(N))) {
        studio.others.set(keyOf(N), { path: N, class: "Folder" });
        studio.metaVals.set(keyOf(N), { "a:Tier": studio.valueOf(7) });
      }
      return studio.send(cmd, p);
    };
    const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
    assert.equal(r.ok, false);
    assert.deepEqual(r.changed_during_sync, [`${label(N)}: exists`]);
    assert.ok(!studio.applies().some((p) => (p.models ?? []).some((m) => keyOf(m.path) === keyOf(N))), "no props write for N");
    assert.deepEqual(studio.metaVals.get(keyOf(N)), { "a:Tier": studio.valueOf(7) }, "their 7 stays");
  } finally {
    await done();
  }
});

test("runSync: a fresh meta's own push holds the values Studio confirmed in the write", async () => {
  const N = SH("N");
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/N.luau": "return 'n'\n", "src/Shared/N.meta.json": JSON.stringify({ attributes: { Speed: 0.5 } }) });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    const r = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(jsonValueHash(0.5, "a"), undefined, "the server can't know a float's hash");
    const now = studio.metaVals.get(keyOf(N));
    assert.deepEqual(now, { "a:Speed": studio.valueOf(0.5) });
    const pushed = JSON.parse(await readFile(join(git(dir, "rev-parse", "--absolute-git-dir"), "gaxia-sync-pushed.json"), "utf8"))["default.project.json"];
    assert.deepEqual(pushed[`meta:${label(N)}`].value.values, now, "the values the write read back, not the file's");
  } finally {
    await done();
  }
});

test("runSync: only rebuilds that landed are relinked, each with the fingerprint it was built with", async () => {
  const P2 = SH("Prop2");
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v1", "src/Shared/Prop2.rbxm": "w1" });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp-v1", bytes: "v1" });
    studio.models.set(keyOf(P2), { path: P2, class: "Model", fp: "fp-w1", bytes: "w1" });
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await writeFile(join(dir, "src/Shared/Prop.rbxm"), "v2");
    await writeFile(join(dir, "src/Shared/Prop2.rbxm"), "w2");
    commit(dir, "work");
    // Someone repoints a reference inside Prop2 while the sync builds.
    const send = async (cmd, p) => {
      if (cmd === "sync_apply" && p.models) studio.models.set(keyOf(P2), { path: P2, class: "Model", fp: "fp-edited", bytes: "edited" });
      return studio.send(cmd, p);
    };
    const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
    assert.deepEqual(r.changed_during_sync, [`${label(P2)}: changed in Studio`]);
    const relink = studio.applies().find((p) => p.relink)?.relink;
    assert.deepEqual(relink, [{ path: PROP, fp: `fp-${bytesHash("v2")}` }], "Prop2 is Studio's copy now: not relinked");
    assert.equal(studio.models.get(keyOf(P2)).fp, "fp-edited");
    assert.deepEqual(Object.keys(studio.record.built), [label(PROP)]);
  } finally {
    await done();
  }
});

test("runSync: a nested delete changed in Studio after the scan stops the whole subtree's delete", async () => {
  const OLD = SH("Old");
  const KID = SH("Old", "Kid");
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Old/init.server.luau": "print(1)\n", "src/Shared/Old/Kid.luau": "return 1\n" });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(OLD, "Script", "print(1)\n");
    studio.script(KID, "ModuleScript", "return 1\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await rm(join(dir, "src/Shared/Old"), { recursive: true });
    commit(dir, "remove Old");
    const send = async (cmd, p) => {
      if (cmd === "sync_apply" && p.deletes?.length) studio.script(KID, "ModuleScript", "return 2 -- edited in Studio\n");
      return studio.send(cmd, p);
    };
    const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
    const del = studio.applies().find((p) => p.deletes?.length).deletes;
    assert.deepEqual(del, [{ path: OLD, expect: scriptHash("Script", "print(1)\n"), expect_desc: [{ path: KID, class: "ModuleScript", expect: scriptHash("ModuleScript", "return 1\n") }] }]);
    assert.deepEqual(r.changed_during_sync, [`${label(OLD)}: something in it changed`]);
    assert.equal(studio.source(KID), "return 2 -- edited in Studio\n", "the edit stays");
    assert.ok(studio.source(OLD));
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// Pull

test("pull refuses uncommitted mapped files unless force, and never overwrites untracked ones", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'studio'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'local edit'\n");
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(r.code, "SYNC_PULL_DIRTY");
    assert.deepEqual(r.uncommitted_files, ["src/Shared/A.luau"]);
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'local edit'\n");
    assert.deepEqual(studio.sent, []);

    git(dir, "checkout", "--", ".");
    await writeFile(join(dir, "src/Shared/Lib/U.luau"), "return 'untracked'\n");
    studio.script(SH("Lib", "U"), "ModuleScript", "return 'studio u'\n");
    const forced = await runSyncPull({ project: dir, branch: onBranch(dir), force: true }, { send: studio.send, load });
    assert.equal(forced.ok, true, JSON.stringify(forced));
    assert.deepEqual(forced.not_pulled.map((n) => [n.path, n.reason]), [[label(SH("Lib", "U")), "untracked_file"]]);
    assert.equal(await readFile(join(dir, "src/Shared/Lib/U.luau"), "utf8"), "return 'untracked'\n");
    const manifest = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    assert.ok(!manifest[`script:${label(SH("Lib", "U"))}`], "no entry for what wasn't pulled");
  } finally {
    await done();
  }
});

test("pull never writes a new file over a file already there, mapped or not, tracked or not", async () => {
  const N = SH("New");
  const { dir, done } = await repoFixture();
  try {
    // New.luau exists but the project doesn't map it (globIgnorePaths, say).
    const load = async () => {
      const l = await loader(dir)();
      l.map.scripts.delete(keyOf(N));
      l.map.nodes.delete(keyOf(N));
      l.map.files.delete(join(dir, "src/Shared/New.luau").toLowerCase());
      return l;
    };
    await writeFile(join(dir, "src/Shared/New.luau"), "return 'mine, untracked'\n");
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(N, "ModuleScript", "return 'studio'\n");
    const r = await runSyncPull({ project: dir, branch: onBranch(dir), force: true }, { send: studio.send, load });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]), [[label(N), "untracked_file"]]);
    assert.equal(await readFile(join(dir, "src/Shared/New.luau"), "utf8"), "return 'mine, untracked'\n");
    assert.ok(!JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[`script:${label(N)}`]);
    await unlink(join(dir, MANIFEST));
    commit(dir, "tracked now");
    const tracked = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.deepEqual(tracked.not_pulled.map((n) => [n.path, n.reason]), [[label(N), "file_exists"]]);
    assert.equal(await readFile(join(dir, "src/Shared/New.luau"), "utf8"), "return 'mine, untracked'\n");
  } finally {
    await done();
  }
});

test("pull: a meta whose instance has an attribute the meta lacks isn't pulled and keeps its old entry", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/A.meta.json": JSON.stringify({ attributes: { Tier: 2 } }) });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.metaVals.set(keyOf(A), { "a:Tier": studio.valueOf(2) });
    const first = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(first.not_pulled, undefined, JSON.stringify(first));
    const m1 = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[`meta:${label(A)}`];
    assert.deepEqual(m1.values, { "a:Tier": studio.valueOf(2) });
    commit(dir, "pull");
    studio.metaVals.set(keyOf(A), { "a:Tier": studio.valueOf(2), "a:Extra": studio.valueOf(1) });
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]), [[label(A), "studio_attributes"]]);
    assert.deepEqual(JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[`meta:${label(A)}`], m1);
  } finally {
    await done();
  }
});

test("pull names new files from the class, the project's extension and children; CRLF is kept", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.lua": "return 'a'\r\n", "src/Shared/Lib/B.lua": "return 'b'\n", "src/Shared/Lib/D.luau": "return 'd'\n" });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a2'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(SH("Lib", "D"), "ModuleScript", "return 'd'\n");
    studio.script(SH("Run"), "Script", "print('run')\n");
    studio.script(SH("Run", "Helper"), "ModuleScript", "return 1\n");
    studio.script(SH("Lib", "Ui"), "LocalScript", "print('ui')\n");
    studio.script(SH("Lib", "init"), "ModuleScript", "return 'bad name'\n");
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.written.sort(), ["src/Shared/A.lua", "src/Shared/Lib/Ui.client.lua", "src/Shared/Run/Helper.lua", "src/Shared/Run/init.server.lua"]);
    assert.equal(await readFile(join(dir, "src/Shared/A.lua"), "utf8"), "return 'a2'\r\n", "the file's CRLF style is kept");
    assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]), [[label(SH("Lib", "init")), "bad_file_name"]]);
    commit(dir, "pull");
    // The pulled tree maps back to what Studio has.
    const { map } = await load();
    assert.equal(map.scripts.get(keyOf(SH("Run"))).className, "Script");
    assert.equal(map.scripts.get(keyOf(SH("Run", "Helper"))).className, "ModuleScript");
    assert.equal(map.scripts.get(keyOf(SH("Lib", "Ui"))).className, "LocalScript");
  } finally {
    await done();
  }
});

test("pull without legacy scripts can't name a Script by its suffix: not_pulled", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    await writeProject(dir, { emitLegacyScripts: false });
    commit(dir, "no legacy");
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(SH("Srv"), "Script", "print(1)\n");
    studio.script(SH("Mod"), "ModuleScript", "return 1\n");
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.deepEqual(r.written, ["src/Shared/Mod.luau"]);
    assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]), [[label(SH("Srv")), "suffix_unknown"]]);
  } finally {
    await done();
  }
});

test("pull is three-way against HEAD's manifest: files changed since the last pull stay, with their old entries", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v1", "src/Shared/Remote.model.json": '{"className":"RemoteEvent"}' });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp1", bytes: "v1" });
    studio.models.set(keyOf(SH("Remote")), { path: SH("Remote"), class: "RemoteEvent", fp: "fpR", bytes: "r" });
    const first = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.deepEqual(first.not_pulled.map((n) => [n.path, n.reason]), [[label(SH("Remote")), "format_not_written"]]);
    const m1 = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    assert.ok(m1[`model:${label(PROP)}`] && !m1[`model:${label(SH("Remote"))}`], "only reflected items get an entry");
    commit(dir, "pull 1");

    // Studio changes A and B; the checkout changed B since that pull.
    studio.script(A, "ModuleScript", "return 'a2'\n");
    studio.script(B, "ModuleScript", "return 'b2'\n");
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp2", bytes: "v2" });
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'mine'\n");
    commit(dir, "local work");
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.written.sort(), ["src/Shared/A.luau", "src/Shared/Prop.rbxm"]);
    assert.equal(await readFile(join(dir, "src/Shared/Prop.rbxm"), "utf8"), "v2");
    assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]), [[label(B), "changed_in_checkout"], [label(SH("Remote")), "format_not_written"]]);
    assert.equal(await readFile(join(dir, "src/Shared/Lib/B.luau"), "utf8"), "return 'mine'\n");
    const m2 = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    assert.deepEqual(m2[`script:${label(B)}`], m1[`script:${label(B)}`], "B keeps its old entry, so a push stays guarded");
    assert.equal(m2[`script:${label(A)}`].hash, scriptHash("ModuleScript", "return 'a2'\n"));
    assert.equal(m2[`script:${label(A)}`].blob, git(dir, "hash-object", "src/Shared/A.luau"));
    assert.deepEqual([m2[`model:${label(PROP)}`].fp, m2[`model:${label(PROP)}`].file], ["fp2", bytesHash("v2")]);

    // A script Studio deleted: its unchanged file goes.
    studio.scripts.delete(keyOf(A));
    commit(dir, "pull 2");
    const del = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.deepEqual(del.deleted, ["src/Shared/A.luau"]);
    assert.ok(!JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[`script:${label(A)}`]);
  } finally {
    await done();
  }
});

test("pull adopts a non-.rbxm model only when Studio holds exactly what sync built from this file", async () => {
  const json = '{"className":"RemoteEvent"}';
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Remote.model.json": json });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.models.set(keyOf(SH("Remote")), { path: SH("Remote"), class: "RemoteEvent", fp: "fpR", bytes: "r" });
    studio.record = { built: { [label(SH("Remote"))]: { file: hashText(json), fp: "fpR" } } };
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(r.not_pulled, undefined);
    assert.deepEqual(JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[`model:${label(SH("Remote"))}`].fp, "fpR");
  } finally {
    await done();
  }
});

test("pull: a script whose class changed between the scan and the read keeps its old file and entry", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    const before = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    studio.script(A, "ModuleScript", "return 'a2'\n");
    studio.script(SH("New"), "ModuleScript", "return 'new'\n");
    // Someone turns both into Scripts after the scan saw ModuleScripts.
    const send = async (cmd, p) => {
      if (cmd === "sync_read") {
        studio.script(A, "Script", "return 'a2'\n");
        studio.script(SH("New"), "Script", "return 'new'\n");
      }
      return studio.send(cmd, p);
    };
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send, load });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]).sort(), [[label(A), "changed_during_pull"], [label(SH("New")), "changed_during_pull"]].sort());
    assert.equal(r.written, undefined);
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'a'\n");
    assert.ok(!existsSync(join(dir, "src/Shared/New.luau")) && !existsSync(join(dir, "src/Shared/New.server.luau")));
    const after = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    assert.deepEqual(after[`script:${label(A)}`], before[`script:${label(A)}`]);
    assert.equal(after[`script:${label(SH("New"))}`], undefined);
  } finally {
    await done();
  }
});

test("pull: reads the plugin defers for size are asked for again, never dropped", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.readBudget = 30;
    studio.script(A, "ModuleScript", `return '${"a".repeat(25)}'\n`);
    studio.script(B, "ModuleScript", `return '${"b".repeat(25)}'\n`);
    for (const n of ["C", "D", "E"]) studio.script(SH(n), "ModuleScript", `return '${n.repeat(25)}'\n`);
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.not_pulled, undefined, JSON.stringify(r.not_pulled));
    assert.deepEqual(r.written.sort(), ["src/Shared/A.luau", "src/Shared/C.luau", "src/Shared/D.luau", "src/Shared/E.luau", "src/Shared/Lib/B.luau"]);
    assert.equal(studio.calls.filter(([c]) => c === "sync_read").length, 5, "one script per call at this budget");
    for (const n of ["C", "D", "E"]) assert.equal(await readFile(join(dir, `src/Shared/${n}.luau`), "utf8"), `return '${n.repeat(25)}'\n`);
    // A plugin that answers nothing at all: reported, not asked for forever.
    const silent = async (cmd, p) => (cmd === "sync_read" ? { ok: true, scripts: [], models: [], deferred: p.scripts } : studio.send(cmd, p));
    studio.script(A, "ModuleScript", "return 'a again'\n");
    commit(dir, "pull");
    const stuck = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: silent, load });
    assert.deepEqual(stuck.not_pulled.map((n) => [n.path, n.reason]), [[label(A), "unreadable"]]);
  } finally {
    await done();
  }
});

test("pull: duplicates and unreadable scripts aren't pulled; dry_run writes nothing", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const send = async (cmd) => {
      if (cmd !== "sync_scan") throw new Error(cmd);
      return { ok: true, sync_proto: 2, scripts: [{ path: A, class: "ModuleScript", unreadable: true, duplicate: true }, { path: B, class: "ModuleScript", unreadable: true }], duplicates: [A] };
    };
    const dry = await runSyncPull({ project: dir, branch: onBranch(dir), dry_run: true }, { send, load });
    assert.deepEqual(dry.not_pulled.map((n) => [n.path, n.reason]), [[label(A), "duplicate"], [label(B), "unreadable"]]);
    assert.ok(!existsSync(join(dir, MANIFEST)));
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// Status, effects, dirty files

test("runSyncStatus reports the record without a project; failures are never a match", async () => {
  const r = await runSyncStatus({}, { send: async () => ({ ok: true, record: { checkout: "C:\\g", branch: "main", commit: "abc", at: Date.now() / 1000, session: "S #1", dirtyCount: 0 } }) });
  assert.equal(r.studio_holds.branch, "main");
  assert.equal(r.studio_holds.held, true);
  const f = await runSyncStatus({}, { send: async () => ({ ok: true, record: { checkout: "C:\\g", commit: "abc", at: Date.now() / 1000, dirtyCount: 0, failedCount: 2 } }) });
  assert.match(f.studio_holds.incomplete, /2 changes failed/);
});

test("effects: sync_apply writes its paths and the record; deletes are destructive", () => {
  const c = classify("sync_apply", { ops: [{ op: "set", path: RS("A") }], deletes: [{ path: RS("B"), expect: "0123456789abcdef", expect_desc: [] }] });
  assert.equal(c.effect, "write");
  assert.ok(classify("sync_apply", { relink: [{ path: RS("M"), fp: "f" }] }).paths.includes("ReplicatedStorage.M"), "a relink writes its model");
  assert.ok(c.paths.includes("ReplicatedStorage.A") && c.paths.includes("ReplicatedStorage.B") && c.paths.includes("ServerStorage.__GaxiaSync"));
  assert.equal(c.destructive, true);
  assert.equal(classify("sync_apply", { ops: [{ op: "set", path: RS("A") }], deletes: [] }).destructive, false);
  assert.equal(classify("sync_scan", {}).effect, "read");
  assert.equal(classify("sync_read", { scripts: [RS("A")] }).effect, "read");
});

test("only uncommitted files the project maps count, and git's -z output parses", async () => {
  const { placeDirty, porcelainPaths } = await import("../../lib/luau/studio-sync.mjs");
  assert.deepEqual(porcelainPaths("?? a b.png\0R  new.luau\0old.luau\0 M src/x.luau\0"), ["a b.png", "new.luau", "src/x.luau"]);
  const { dir, map, done } = await fixture();
  try {
    const at = (rel) => ({ path: rel, abs: join(dir, rel) });
    const dirty = [at("assets/host.png"), at("src/Shared/A.luau"), at("src/Shared/Lib/New/C.luau"), at("AGENTS.md")];
    assert.deepEqual(placeDirty(dirty, map), ["src/Shared/A.luau", "src/Shared/Lib/New/C.luau"]);
    assert.equal(basename(dir).startsWith("sync-test-"), true);
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// Studio acceptance round (2026-12-10)

/** A build with one batch per op, as models bigger than a call's budget get. */
const splitBuild = async (ops) => ({ batches: ops.map((o) => ({ ops: [o], data: Buffer.from(JSON.stringify([{ file: o.fileHash ?? null, node: o.node ?? null }])).toString("base64") })) });

test("pull: a model holding references outside it that aren't Rojo links isn't written (outside_refs) and keeps its entry", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v1" });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp-v1", bytes: "v1" });
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    const entry = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[`model:${label(PROP)}`];
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp-ref", bytes: "v1-with-a-ref", outsideRefs: 1 });
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.deepEqual(r.not_pulled?.map((n) => [n.path, n.reason]), [[label(PROP), "outside_refs"]], JSON.stringify(r));
    assert.equal(await readFile(join(dir, "src/Shared/Prop.rbxm"), "utf8"), "v1");
    assert.deepEqual(JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[`model:${label(PROP)}`], entry);
  } finally {
    await done();
  }
});

test("models: the checkout's own Rojo links into a rebuilt model don't block it (accept_refs); others do", async () => {
  const { dir, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v2", "src/Shared/Ptr.rbxm": "p1" });
  try {
    const { map } = await loader(dir)();
    const PTR = SH("Ptr");
    const scan = { scripts: same(), model_fps: [{ path: PROP, fp: "fp1" }, { path: PTR, fp: "fpP" }] };
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`model:${label(PROP)}`]: { fp: "fp1", file: "old" }, [`model:${label(PTR)}`]: { fp: "fpP", file: bytesHash("p1") } });
    const planWith = (ref) => planSync(map, scan, { base, inspect: async () => [{ path: PROP, exists: true, descendants: [], state: false, refs: [ref] }] });
    const own = await planWith({ from: [...PTR, "Link"], property: "Value", to: PROP, rojo: true });
    assert.deepEqual(own.conflicts, []);
    assert.deepEqual(own.modelOps.map((o) => [label(o.path), o.accept_refs]), [[label(PROP), [{ from: [...PTR, "Link"], property: "Value", model: PTR }]]]);
    const byHand = await planWith({ from: [...PTR, "Link"], property: "Value", to: PROP, rojo: false });
    assert.deepEqual(byHand.conflicts.map((c) => [c.path, c.kind]), [[label(PROP), "referenced_from_outside"]], "set by hand (no Rojo_Target, or not where it says)");
    const outsideMapped = await planWith({ from: ["Workspace", "Loose", "Link"], property: "Value", to: PROP, rojo: true });
    assert.deepEqual(outsideMapped.conflicts.map((c) => [c.path, c.kind]), [[label(PROP), "referenced_from_outside"]], "a Rojo link from outside this checkout's models");
  } finally {
    await done();
  }
});

test("runSync: a later batch refused is reported exactly: models lists what was rebuilt, not_applied what Studio kept; accept_refs go out", async () => {
  const P2 = SH("Prop2");
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v1", "src/Shared/Prop2.rbxm": "w1" });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp-v1", bytes: "v1" });
    studio.models.set(keyOf(P2), { path: P2, class: "Model", fp: "fp-w1", bytes: "w1" });
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await writeFile(join(dir, "src/Shared/Prop.rbxm"), "v2");
    await writeFile(join(dir, "src/Shared/Prop2.rbxm"), "w2");
    commit(dir, "work");
    studio.refs.set(keyOf(P2), [{ from: [...PROP, "Link"], property: "Value", to: P2, rojo: true }]);
    let models = 0;
    const send = async (cmd, p) => {
      if (cmd === "sync_apply" && p.models && ++models === 2) studio.models.set(keyOf(P2), { path: P2, class: "Model", fp: "fp-edited", bytes: "edited" });
      return studio.send(cmd, p);
    };
    const r = await runSync({ project: dir }, { send, load, build: splitBuild });
    assert.equal(r.ok, false);
    assert.deepEqual(r.models, [`${label(PROP)} (rebuilt)`]);
    assert.deepEqual(r.not_applied, [label(P2)]);
    assert.deepEqual(r.changed_during_sync, [`${label(P2)}: changed in Studio`]);
    const sent = studio.applies().filter((p) => p.models).map((p) => [label(p.models[0].path), p.models[0].accept_refs]);
    assert.deepEqual(sent, [[label(PROP), undefined], [label(P2), [{ from: [...PROP, "Link"], property: "Value", model: PROP }]]]);
  } finally {
    await done();
  }
});

test("runSync: a write refused at apply time is listed only as refused, never as written", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'a2'\n");
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'b2'\n");
    commit(dir, "work");
    const send = async (cmd, p) => {
      if (cmd === "sync_apply" && p.ops) studio.script(B, "ModuleScript", "return 'meanwhile'\n");
      return studio.send(cmd, p);
    };
    const r = await runSync({ project: dir, overwrite_studio: [label(B)] }, { send, load, build: fakeBuild });
    assert.equal(r.ok, false);
    assert.deepEqual([r.set, r.not_applied, r.overwritten], [[label(A)], [label(B)], undefined]);
    assert.deepEqual(r.changed_during_sync, [`${label(B)}: changed in Studio`]);
  } finally {
    await done();
  }
});

test("the trust walk: an entry whose recorded values don't follow from its blob (edited by hand) is untrusted", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v1", "src/Shared/A.meta.json": JSON.stringify({ attributes: { Tier: 2 } }) });
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const { map } = await load();
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp-v1", bytes: "v1" });
    studio.metaVals.set(keyOf(A), { "a:Tier": studio.valueOf(2) });
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    const KA = `script:${label(A)}`;
    const KP = `model:${label(PROP)}`;
    const KM = `meta:${label(A)}`;
    const pulled = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    let base = await resolveBase(await gitRepo(dir), proj, map);
    assert.deepEqual(base.untrusted, [], "what pull wrote follows from its blobs");
    // Each value edited by hand, the blob and file left alone (the verifier's A5b, per kind).
    for (const [K, edit] of [[KA, { hash: scriptHash("ModuleScript", "return 'studio'\n") }], [KP, { file: bytesHash("other") }], [KM, { values: { "a:Tier": studio.valueOf(3) } }]]) {
      await writeFile(join(dir, MANIFEST), formatManifest({ ...pulled, [K]: { ...pulled[K], ...edit } }));
      commit(dir, `edit ${K}`);
      base = await resolveBase(await gitRepo(dir), proj, map);
      assert.deepEqual(base.untrusted, [K], K);
      assert.equal(base.get(K), undefined);
    }
    // A script's hash must use the class the file maps to.
    await writeFile(join(dir, MANIFEST), formatManifest({ ...pulled, [KA]: { ...pulled[KA], hash: scriptHash("Script", "return 'a'\n") } }));
    commit(dir, "class edited");
    assert.deepEqual((await resolveBase(await gitRepo(dir), proj, map)).untrusted, [KA]);
  } finally {
    await done();
  }
});

test("the trust walk: an entry whose blob isn't a string is never trusted, even through a clean merge", async () => {
  // The studio side deleted the file and recorded blob: null; the merge (amended to hold an empty
  // file) is the clean three-way merge of the feature's file, the base and "no file".
  const { dir, done } = await repoFixture();
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const KA = `script:${label(A)}`;
    git(dir, "checkout", "-q", "-b", "studio");
    await unlink(join(dir, "src/Shared/A.luau"));
    await writeFile(join(dir, MANIFEST), formatManifest({ [KA]: { path: "src/Shared/A.luau", blob: null, hash: scriptHash("ModuleScript", "") } }));
    commit(dir, "studio side");
    git(dir, "checkout", "-q", "main");
    await writeFile(join(dir, "src/Shared/Lib/B.luau"), "return 'b2'\n");
    commit(dir, "feature"); // so the merge is a merge commit, not a fast-forward
    git(dir, "merge", "-q", "--no-edit", "studio");
    assert.ok(git(dir, "rev-parse", "-q", "--verify", "HEAD^2"));
    await writeFile(join(dir, "src/Shared/A.luau"), "");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "--amend", "--no-edit");
    const entries = JSON.parse(git(dir, "show", `HEAD:${MANIFEST}`));
    assert.deepEqual([...(await _test.trustedKeys(await gitRepo(dir), proj, entries))], []);
    assert.deepEqual((await resolveBase(await gitRepo(dir), proj)).untrusted, [KA]);
  } finally {
    await done();
  }
});

test("metas: a string property is hashable where Studio says its value is a string; enums stay unknown", async () => {
  assert.equal(jsonValueHash("cfg", "p", "string"), valueHash("string", "cfg"));
  assert.equal(jsonValueHash("Plastic", "p", "EnumItem"), undefined);
  assert.equal(jsonValueHash("Plastic", "p"), undefined);
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/A.meta.json": JSON.stringify({ properties: { Value: "cfg" } }) });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.metaVals.set(keyOf(A), { "p:Value": valueHash("string", "cfg") });
    studio.metaTypes.set(keyOf(A), { "p:Value": "string" });
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(r.not_pulled, undefined, JSON.stringify(r));
    assert.deepEqual(JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[`meta:${label(A)}`].values, { "p:Value": valueHash("string", "cfg") });
    commit(dir, "pull");
    await writeFile(join(dir, "src/Shared/A.meta.json"), JSON.stringify({ properties: { Value: "cfg2" } }));
    commit(dir, "work");
    const s = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(s.ok, true, JSON.stringify(s));
    assert.deepEqual(s.models, [`${label(A)} (properties Value)`]);
    // The same value where Studio holds an enum: unknown, so no base.
    studio.metaTypes.set(keyOf(A), { "p:Value": "EnumItem" });
    const e = await runSyncPull({ project: dir, branch: onBranch(dir), force: true }, { send: studio.send, load });
    assert.deepEqual(e.not_pulled?.map((n) => n.reason), ["meta_changed"]);
  } finally {
    await done();
  }
});

const pluginSource = () => readFileSync(new URL("../../../plugin/GaxiaRbxTools.lua", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const syncApplySource = () => {
  const src = pluginSource();
  const start = src.indexOf("handlers.sync_apply = function");
  return src.slice(start, src.indexOf("handlers.sync_release = function", start));
};

test("plugin: references into a model or script are found again with nothing yielding before the swap", () => {
  const apply = syncApplySource();
  const yields = /syncFingerprint\(|SerializeInstancesAsync|DeserializeInstancesAsync|writeScriptSource\(|UpdateSourceAsync|task\.wait|readScriptSource\(|syncCurrentScriptHash\(/;
  // Models: the one pass comes after every check that yields, and the swaps follow it.
  const pass = apply.indexOf("local outside = if #roots > 0 then syncOutsideRefs(roots) else {}");
  const swap = apply.indexOf("r.built.Parent = parent");
  assert.ok(pass > 0 && swap > pass, "the pass, then the swaps");
  assert.ok(apply.lastIndexOf("syncFingerprint(current", pass) > 0, "fingerprint checks come before the pass");
  assert.doesNotMatch(apply.slice(pass, swap), yields);
  // A script replace: its pass, then the swap.
  const rpass = apply.indexOf("pointedAt(syncOutsideRefs({ target })[target], nil)");
  const rswap = apply.indexOf("made.Parent = parent", rpass);
  assert.ok(rpass > 0 && rswap > rpass);
  assert.doesNotMatch(apply.slice(rpass, rswap), yields);
});

test("plugin: a new script's text goes through setNewSource (200k+ characters), before the checks that must not be followed by a yield", () => {
  const apply = syncApplySource();
  // Studio refuses a plugin's .Source of 200000 characters or more: no op sets it directly.
  assert.doesNotMatch(apply, /\.Source = op\.source/);
  const create = apply.indexOf("local bad = setNewSource(made, op.source, deadline)");
  assert.ok(create > 0 && create < apply.indexOf("local existing, why = syncFind(names, #names)"), "create: the text, then the checks");
  const replace = apply.indexOf("local bad = setNewSource(fresh, op.source, deadline)");
  assert.ok(replace > 0 && replace < apply.indexOf("if syncCurrentScriptHash(target) ~= op.expect then"), "replace: the text, then the checks");
  // The write yields, so the path is looked up after it: the script may have been renamed, moved or deleted.
  const found = apply.indexOf("local found, why = syncFind(names, #names)");
  assert.ok(replace < found, "replace: the text, then the target's path");
  assert.match(apply, /made = fresh\n/);
  const src = pluginSource();
  assert.match(src, /local function setNewSource[\s\S]{0,200}if #text < 200000 then/);
  const start = src.indexOf("handlers.script_write = function");
  const write = src.slice(start, src.indexOf("\nend\n", start));
  assert.match(write, /setNewSource\(s, src,/);
  assert.doesNotMatch(write, /\.Source = src/);
});

test("plugin: a replace that can't put a child back says a person must tidy up, and where", () => {
  const apply = syncApplySource();
  assert.match(apply, /replace failed and was only partly undone: .*a person must move them back into the old script and delete that copy/);
  assert.match(apply, /beside it in \{syncLabel\(syncNames\(parent :: Instance\)\)\}/);
});

test("docs: a sync is several undo steps and script text comes back with its step", () => {
  const skill = readFileSync(new URL("../../../skills/studio-tools/SKILL.md", import.meta.url), "utf8");
  const sync = skill.slice(skill.indexOf("`script sync project=<checkout, absolute>`"));
  assert.doesNotMatch(sync.slice(0, 4000), /Each call is one undo step/);
  assert.match(skill, /`Sync \.\.\.` step/);
  assert.match(sync.slice(0, 4000), /Script text comes back with its step/);
});

test("the trust walk: a script file renamed to another class keeps its base (the class its entry's file had)", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.server.luau": "print(1)\n", "src/Shared/Lib/B.luau": "return 'b'\n" });
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const studio = fakeStudio();
    studio.script(A, "Script", "print(1)\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    git(dir, "mv", "src/Shared/A.server.luau", "src/Shared/A.client.luau");
    commit(dir, "now a LocalScript");
    const base = await resolveBase(await gitRepo(dir), proj, (await load()).map);
    assert.deepEqual(base.untrusted, []);
    const r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual([r.ok, r.would], [true, { replace: [label(A)] }], JSON.stringify(r));
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// Studio acceptance round 2 (2026-12-11): a kept Rojo link is never cleared by a rebuild

test("models: a rebuild that accepts links from another model this sync rebuilds goes after it, and names that model", async () => {
  const { dir, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v2", "src/Shared/Ptr.rbxm": "p2" });
  try {
    const { map } = await loader(dir)();
    const PTR = SH("Ptr");
    const scan = { scripts: same(), model_fps: [{ path: PROP, fp: "fp1" }, { path: PTR, fp: "fpP" }] };
    const base = baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`model:${label(PROP)}`]: { fp: "fp1", file: "old" }, [`model:${label(PTR)}`]: { fp: "fpP", file: "oldP" } });
    const link = { from: [...PTR, "Link"], property: "Value", to: PROP, rojo: true };
    const inspect = async (paths) => paths.map((path) => ({ path, exists: true, descendants: [], state: false, refs: keyOf(path) === keyOf(PROP) ? [link] : [] }));
    const plan = await planSync(map, scan, { base, inspect });
    assert.deepEqual(plan.conflicts, []);
    // Prop sorts first, but it holds the target of Ptr's link: Ptr's new copy must be in place (or
    // in the same call) before Prop's rebuild, so its link is never left on a copy that lacks the id.
    assert.deepEqual(plan.modelOps.map((o) => label(o.path)), [label(PTR), label(PROP)]);
    assert.deepEqual(plan.modelOps[1].accept_refs, [{ from: [...PTR, "Link"], property: "Value", model: PTR }]);
  } finally {
    await done();
  }
});

test("runSync: a link the rebuild re-pointed in a model it didn't rebuild moves that model's base, only if Studio hadn't changed it", async () => {
  const PTR = SH("Ptr");
  for (const [studioBefore, kept] of [["fp-p1", undefined], ["fp-dev2", [label(PTR)]]]) {
    const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v1", "src/Shared/Ptr.rbxm": "p1" });
    try {
      const studio = fakeStudio();
      studio.script(A, "ModuleScript", "return 'a'\n");
      studio.script(B, "ModuleScript", "return 'b'\n");
      studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp-v1", bytes: "v1" });
      studio.models.set(keyOf(PTR), { path: PTR, class: "Model", fp: "fp-p1", bytes: "p1" });
      await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
      commit(dir, "pull");
      await writeFile(join(dir, "src/Shared/Prop.rbxm"), "v2");
      commit(dir, "work");
      studio.refs.set(keyOf(PROP), [{ from: [...PTR, "Link"], property: "Value", to: PROP, rojo: true }]);
      if (studioBefore !== "fp-p1") studio.models.set(keyOf(PTR), { path: PTR, class: "Model", fp: studioBefore, bytes: "dev2" });
      // The plugin re-points Ptr.Link at the new Prop (its target moved inside Prop), so Ptr's
      // fingerprint changes; it says what Ptr had before, so the server can tell whose change it is.
      const send = async (cmd, p) => {
        const r = await studio.send(cmd, p);
        if (cmd === "sync_apply" && (p.models ?? []).some((m) => keyOf(m.path) === keyOf(PROP))) {
          const before = studio.models.get(keyOf(PTR)).fp;
          studio.models.set(keyOf(PTR), { path: PTR, class: "Model", fp: `${before}-repointed`, bytes: "p1" });
          r.fps.push({ path: PTR, fp: `${before}-repointed`, before });
        }
        return r;
      };
      const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.deepEqual(r.models, [`${label(PROP)} (rebuilt)`]);
      const next = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
      assert.equal(next.ok, true, JSON.stringify(next));
      // The sync's own re-point isn't a Studio change; dev2's earlier change still is.
      assert.deepEqual(next.kept_studio, kept, studioBefore);
      assert.deepEqual(next.would, {});
    } finally {
      await done();
    }
  }
});

test("plugin: a rebuild whose new copy lacks a kept link's Rojo_Id is refused before the swap, never cleared", () => {
  const apply = syncApplySource();
  const verdict = apply.indexOf("its new copy has no Rojo_Id");
  const swap = apply.indexOf("r.built.Parent = parent");
  assert.ok(verdict > 0 && swap > verdict, "the check comes before the swap");
  // A reference is only ever pointed at an instance found in the new copy.
  assert.doesNotMatch(apply, /if found then found else false/);
  // A model outside this call whose link was re-pointed reports its fingerprint before and after.
  assert.match(apply, /before = /);
});

test("plugin: each rebuild is watched from before its check to its swap; one changed meanwhile is refused (C2)", () => {
  const apply = syncApplySource();
  const yields = /syncFingerprint\(|SerializeInstancesAsync|DeserializeInstancesAsync|writeScriptSource\(|UpdateSourceAsync|task\.wait|readScriptSource\(|syncCurrentScriptHash\(/;
  // The watch starts before the fingerprint check that yields.
  const watch = apply.indexOf("watch = syncWatch(current :: Instance)");
  assert.ok(watch > 0 && watch < apply.indexOf("syncFingerprint(current :: Instance) ~= m.expect_fp"), "watched before the check");
  // An accepted link's holder is watched before its `before` fingerprint; changed meanwhile, it has none.
  const hw = apply.indexOf("holderWatch[syncKey(a.model)] = syncWatch(holder)");
  assert.ok(hw > 0 && hw < apply.indexOf("syncFingerprint(holder)"));
  assert.match(apply, /if stop\(\) then\s+before\[key\] = false/);
  // The watches are read after every yield of the models part, and nothing yields from there to the swaps.
  const read = apply.indexOf("for key, stop in holderWatch do");
  const swap = apply.indexOf("r.built.Parent = parent");
  assert.ok(read > apply.indexOf("syncFingerprint(holder)") && swap > read);
  assert.doesNotMatch(apply.slice(read, swap), yields);
  assert.match(apply.slice(read, swap), /stale\[r\] = r\.watch ~= nil and/);
  assert.match(apply.slice(read, swap), /if stale\[r\] then\s+why = "changed in Studio during this sync"/);
  // A fingerprint sent back as what the sync wrote is watched from the write: one changed before it is read isn't sent.
  assert.match(apply, /after\[r\.inst\] = syncWatch\(r\.inst\)/);
  assert.match(apply, /if watch and watch\(\) then[\s\S]{0,300}fps\[syncKey\(names\)\] = \{ path = names, unreadable = true, now = fp \}\s+return/);
});

test("runSync: a rebuild changed right after its write is still relinked against the fingerprint read then, never recorded as written", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v1" });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.models.set(keyOf(PROP), { path: PROP, class: "Model", fp: "fp-v1", bytes: "v1" });
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await writeFile(join(dir, "src/Shared/Prop.rbxm"), "v2");
    commit(dir, "work");
    // As the plugin answers when its post-write watch fired: no fingerprint, the one it read as `now`.
    const send = async (cmd, p) => {
      const r = await studio.send(cmd, p);
      if (cmd !== "sync_apply" || !p.models) return r;
      studio.models.get(keyOf(PROP)).fp = "fp-touched";
      return { ...r, fps: [{ path: PROP, unreadable: true, now: "fp-touched" }], changed: [{ path: PROP, why: "changed in Studio right after this sync wrote it" }] };
    };
    const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
    assert.deepEqual(r.changed_during_sync, [`${label(PROP)}: changed in Studio right after this sync wrote it`]);
    const relink = studio.applies().find((p) => p.relink)?.relink;
    assert.deepEqual(relink, [{ path: PROP, fp: "fp-touched", unconfirmed: true }], "its references are still linked");
    assert.deepEqual(Object.keys(studio.record.built ?? {}), [], "never recorded as what the sync wrote");
    const pushedFile = join(git(dir, "rev-parse", "--absolute-git-dir"), "gaxia-sync-pushed.json");
    const pushed = existsSync(pushedFile) ? JSON.parse(await readFile(pushedFile, "utf8"))["default.project.json"] ?? {} : {};
    assert.equal(pushed[`model:${label(PROP)}`], undefined, "nor as this checkout's own push");
  } finally {
    await done();
  }
});

test("plugin: a relink against a fingerprint read after a Studio change sends none back as written", () => {
  const apply = syncApplySource();
  const relink = apply.slice(apply.indexOf("if type(payload.relink) == \"table\" then"));
  assert.match(relink, /if syncLinkRefs\(target, refs\) and e\.unconfirmed ~= true then\s+noteFp\(names, target, syncWatch\(target\)\)/);
});

test("plugin: a delete re-checks references into it and the watch with nothing yielding before the detach (C4)", () => {
  const apply = syncApplySource();
  const del = apply.slice(apply.indexOf("for _, d in payload.deletes or {} do"), apply.indexOf("if type(payload.relink) == \"table\" then"));
  const yields = /syncFingerprint\(|SerializeInstancesAsync|writeScriptSource\(|UpdateSourceAsync|task\.wait|readScriptSource\(|syncCurrentScriptHash\(/;
  const watch = del.indexOf("local watch = syncWatch(target)");
  assert.ok(watch > 0 && watch < del.indexOf("syncFingerprint(target)"), "watched before the checks that yield");
  const read = del.indexOf("if watch() and not why then");
  const refs = del.indexOf("pointedAt(syncOutsideRefs({ target })[target], nil)");
  const detach = del.indexOf("syncDetach(target)");
  assert.ok(read > del.lastIndexOf("syncFingerprint(") && refs > read && detach > refs, "the watch, then the references, then the detach");
  assert.ok(read > del.lastIndexOf("syncCurrentScriptHash("));
  assert.doesNotMatch(del.slice(read, detach), yields);
});

test("runSync: a meta's own push holds what the write confirmed, never a Studio edit made before the rescan (C3)", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/A.meta.json": JSON.stringify({ attributes: { Tier: 2 } }) });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.metaVals.set(keyOf(A), { "a:Tier": studio.valueOf(2) });
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await writeFile(join(dir, "src/Shared/A.meta.json"), JSON.stringify({ attributes: { Tier: 3 } }));
    commit(dir, "Tier 3");
    // Someone sets Tier to 9 in Studio right after the write lands.
    const send = async (cmd, p) => {
      const r = await studio.send(cmd, p);
      if (cmd === "sync_apply" && p.models?.some((m) => m.mode === "props")) studio.metaVals.set(keyOf(A), { "a:Tier": studio.valueOf(9) });
      return r;
    };
    const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
    assert.equal(r.ok, true, JSON.stringify(r));
    const pushed = JSON.parse(await readFile(join(git(dir, "rev-parse", "--absolute-git-dir"), "gaxia-sync-pushed.json"), "utf8"))["default.project.json"];
    assert.deepEqual(pushed[`meta:${label(A)}`].value.values, { "a:Tier": studio.valueOf(3) }, "the base is what the sync wrote");
    // The file changes again: Studio's 9 is their work, so it is kept, never overwritten.
    await writeFile(join(dir, "src/Shared/A.meta.json"), JSON.stringify({ attributes: { Tier: 3 }, properties: {} }));
    commit(dir, "touch the meta");
    const again = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(again.kept_studio, [`${label(A)} a:Tier`], JSON.stringify(again));
    assert.deepEqual(studio.metaVals.get(keyOf(A)), { "a:Tier": studio.valueOf(9) });
  } finally {
    await done();
  }
});

test("sync_status: a sync that left Studio's own version in place is never a match or publish-ready, and says why (C5)", async () => {
  const { dir, load, done } = await repoFixture();
  const remote = realpathSync.native(await mkdtemp(join(tmpdir(), "sync-remote-")));
  try {
    git(remote, "init", "-q", "--bare");
    git(dir, "remote", "add", "origin", remote);
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    git(dir, "push", "-q", "-u", "origin", "main");
    const clean = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(clean.ok, true, JSON.stringify(clean));
    const before = await runSyncStatus({ project: dir }, { send: studio.send, load });
    assert.equal(before.matches_this_checkout, true, JSON.stringify(before));
    assert.equal(before.publish_ready, true);

    studio.script(A, "ModuleScript", "return 'edited in Studio'\n");
    const r = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(r.kept_studio, [label(A)]);
    assert.deepEqual(studio.record.retained, { kept_studio: 1 });
    const s = await runSyncStatus({ project: dir }, { send: studio.send, load });
    assert.equal(s.matches_this_checkout, false);
    assert.equal(s.publish_ready, false);
    assert.match(s.not_ready_because, /1 item\(s\) Studio changed were kept as Studio has them \(kept_studio\)/);
    assert.deepEqual(s.studio_holds.differs_from_commit, ["1 item(s) Studio changed were kept as Studio has them (kept_studio)"]);
  } finally {
    await done();
    await rm(remote, { recursive: true, force: true });
  }
});

test("runSync: the record counts the final call's own refusals as failures", async () => {
  const OLD = SH("Old");
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Old.luau": "return 1\n" });
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(OLD, "ModuleScript", "return 1\n");
    await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    commit(dir, "pull");
    await rm(join(dir, "src/Shared/Old.luau"));
    commit(dir, "remove Old");
    // As the plugin does: the record call adds its own failed and changed counts.
    const send = async (cmd, p) => {
      if (cmd === "sync_apply" && p.deletes?.length) studio.script(OLD, "ModuleScript", "return 2\n");
      const res = await studio.send(cmd, p);
      if (cmd === "sync_apply" && p.record) studio.record.failedCount = (p.record.failedCount ?? 0) + (res.changed?.length ?? 0);
      return res;
    };
    const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
    assert.equal(r.ok, false);
    const s = await runSyncStatus({ project: dir }, { send: studio.send, load });
    assert.equal(s.matches_this_checkout, false);
    assert.match(s.studio_holds.incomplete, /1 changes failed/);
    // The plugin's record call counts its own refusals, not only failures.
    assert.match(pluginSource(), /record\.failedCount = \(record\.failedCount or 0\) \+ #failed \+ #changed/);
  } finally {
    await done();
  }
});

test("pull: a script whose file the project names by $path isn't renamed for a class change, nor deleted (C6)", async () => {
  const SOLO = RS("Solo");
  const { dir, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Solo.server.luau": "print('solo')\n", "src/Gone.server.luau": "print('gone')\n" });
  try {
    const project = { name: "G", tree: { $className: "DataModel", ReplicatedStorage: { Shared: { $path: "src/Shared" }, Solo: { $path: "src/Solo.server.luau" }, Gone: { $path: { optional: "src/Gone.server.luau" } } } } };
    await writeFile(join(dir, "default.project.json"), JSON.stringify(project));
    commit(dir, "explicit paths");
    const load = async () => {
      const proj = { file: join(dir, "default.project.json"), dir };
      const sm = sourcemap(dir);
      // As rojo prints them: forward slashes.
      sm.children[0].children.push({ name: "Solo", className: "Script", filePaths: [join(dir, "src/Solo.server.luau").replace(/\\/g, "/")] });
      sm.children[0].children.push({ name: "Gone", className: "Script", filePaths: [join(dir, "src/Gone.server.luau").replace(/\\/g, "/")] });
      const map = readTree(sm);
      map.keepsUnknown = await keepsUnknown(proj.file, map);
      return { proj, map };
    };
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(SOLO, "LocalScript", "print('now a local script')\n"); // its class changed in Studio
    const r = await runSyncPull({ project: dir, branch: onBranch(dir) }, { send: studio.send, load });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]).sort(), [[label(RS("Gone")), "named_in_project"], [label(SOLO), "class_changed"]]);
    assert.ok(!r.renamed && !r.deleted, JSON.stringify(r));
    assert.equal(await readFile(join(dir, "src/Solo.server.luau"), "utf8"), "print('solo')\n");
    assert.ok(!existsSync(join(dir, "src/Solo.client.luau")));
    assert.equal(await readFile(join(dir, "src/Gone.server.luau"), "utf8"), "print('gone')\n");
    assert.deepEqual(JSON.parse(await readFile(join(dir, "default.project.json"), "utf8")), project, "the project file is untouched");
  } finally {
    await done();
  }
});

test("pull never overwrites or deletes a file git doesn't track, ignored ones included, even on a first pull with force (C7)", async () => {
  const IGN = SH("Ignored");
  const GONE = SH("Gone");
  const { dir, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", ".gitignore": "src/Shared/Ignored.luau\nsrc/Shared/Gone.luau\n" });
  // As rojo prints them: forward slashes.
  const load = async () => {
    const proj = { file: join(dir, "default.project.json"), dir };
    const sm = JSON.parse(JSON.stringify(sourcemap(dir)).replace(/\\\\/g, "/"));
    const map = readTree(sm);
    map.keepsUnknown = await keepsUnknown(proj.file, map);
    return { proj, map };
  };
  try {
    await writeFile(join(dir, "src/Shared/Ignored.luau"), "return 'my only copy'\n");
    await writeFile(join(dir, "src/Shared/Gone.luau"), "return 'mine too'\n");
    assert.equal(git(dir, "status", "--porcelain"), "", "ignored: git sees a clean tree");
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a from studio'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(IGN, "ModuleScript", "return 'studio'\n"); // Gone isn't in Studio
    for (const force of [false, true]) {
      const r = await runSyncPull({ project: dir, branch: onBranch(dir), force }, { send: studio.send, load });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.first_pull, true);
      if (!force) assert.deepEqual(r.written, ["src/Shared/A.luau"], "a tracked file is still pulled");
      assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]).sort(), [[label(GONE), "untracked_file"], [label(IGN), "untracked_file"]]);
      assert.equal(await readFile(join(dir, "src/Shared/Ignored.luau"), "utf8"), "return 'my only copy'\n");
      assert.equal(await readFile(join(dir, "src/Shared/Gone.luau"), "utf8"), "return 'mine too'\n");
      await unlink(join(dir, MANIFEST));
    }
  } finally {
    await done();
  }
});

// ---------------------------------------------------------------------------
// Agent review of #184: work is never lost and nothing unverified is reported as true.

test("pull never overwrites or deletes a file with uncommitted edits, first pull and force included (K1)", async () => {
  const GONE = SH("Gone");
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Gone.luau": "return 'gone'\n" });
  try {
    git(dir, "checkout", "-q", "-b", "studio");
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'studio'\n");
    studio.script(B, "ModuleScript", "return 'studio b'\n"); // Gone isn't in Studio
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'my edit'\n");
    await writeFile(join(dir, "src/Shared/Gone.luau"), "return 'my edit too'\n");
    const r = await runSyncPull({ project: dir, force: true }, { send: studio.send, load });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.first_pull, true);
    assert.deepEqual(r.written, ["src/Shared/Lib/B.luau"], "the clean file is pulled");
    assert.ok(!r.deleted, JSON.stringify(r));
    assert.deepEqual(r.not_pulled.map((n) => [n.path, n.reason]).sort(), [[label(A), "changed_in_checkout"], [label(GONE), "changed_in_checkout"]]);
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'my edit'\n");
    assert.equal(await readFile(join(dir, "src/Shared/Gone.luau"), "utf8"), "return 'my edit too'\n");
    const manifest = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    assert.ok(!manifest[`script:${label(A)}`] && !manifest[`script:${label(GONE)}`], "no entry for what wasn't pulled");
  } finally {
    await done();
  }
});

test("pull runs on the studio branch, or on the branch the caller names; elsewhere it writes nothing (K2)", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    // A feature branch with its own work: a first pull there would revert A and delete New.
    git(dir, "checkout", "-q", "-b", "feature");
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'feature'\n");
    await writeFile(join(dir, "src/Shared/New.luau"), "return 'new'\n");
    commit(dir, "feature work");
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    for (const branch of [undefined, "studio", "main"]) {
      const r = await runSyncPull({ project: dir, ...(branch ? { branch } : {}) }, { send: studio.send, load });
      assert.equal(r.code, "SYNC_PULL_BRANCH", JSON.stringify(r));
      assert.equal(r.branch, "feature");
      assert.match(r.error, /git worktree add -b studio/);
    }
    assert.deepEqual(studio.sent, [], "nothing was asked of Studio");
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'feature'\n");
    assert.ok(existsSync(join(dir, "src/Shared/New.luau")) && !existsSync(join(dir, MANIFEST)));
    // A dry run writes nothing, so it runs anywhere.
    const dry = await runSyncPull({ project: dir, dry_run: true }, { send: studio.send, load });
    assert.deepEqual([dry.ok, dry.would_write], [true, ["src/Shared/A.luau"]], JSON.stringify(dry));
    assert.deepEqual(dry.not_pulled, [{ path: "ReplicatedStorage.Shared.New", reason: "not_in_studio_yet", file: "src/Shared/New.luau" }], "a first pull never deletes");
    // Named by the caller (with the user's OK): it pulls.
    const named = await runSyncPull({ project: dir, branch: "feature" }, { send: studio.send, load });
    assert.equal(named.ok, true, JSON.stringify(named));
    // The conflicts' fix says how to make the studio worktree.
    git(dir, "checkout", "-q", "--", ".");
    git(dir, "clean", "-qfd");
    git(dir, "checkout", "-q", "-b", "studio", "main");
    assert.equal((await runSyncPull({ project: dir }, { send: studio.send, load })).ok, true);
  } finally {
    await done();
  }
});

test("a first pull never deletes a file Studio lacks: with no base, the sync may never have made it", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\n", "src/Shared/Lib/B.luau": "return 'b'\n", "src/Shared/Prop.rbxm": "v1" });
  try {
    git(dir, "checkout", "-q", "-b", "studio");
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    const r = await runSyncPull({ project: dir }, { send: studio.send, load });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(existsSync(join(dir, "src/Shared/Lib/B.luau")) && existsSync(join(dir, "src/Shared/Prop.rbxm")), "nothing deleted");
    const reasons = Object.fromEntries((r.not_pulled ?? []).map((n) => [n.path, n.reason]));
    assert.equal(reasons[label(B)], "not_in_studio_yet");
    assert.equal(reasons[label(PROP)], "not_in_studio_yet");
  } finally {
    await done();
  }
});

test("a first pull refuses while the last sync of the held commit stopped part way or failed items: Studio still has older copies", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const synced = git(dir, "rev-parse", "--short", "HEAD");
    git(dir, "checkout", "-q", "-b", "studio");
    for (const rec of [{ incomplete: "models" }, { failedCount: 2 }]) {
      const studio = fakeStudio();
      studio.script(A, "ModuleScript", "return 'old a'\n");
      studio.script(B, "ModuleScript", "return 'b'\n");
      studio.record = { v: 2, checkout: dir, branch: "main", commit: synced, ...rec };
      const r = await runSyncPull({ project: dir }, { send: studio.send, load });
      assert.equal(r.code, "SYNC_PULL_BASE", JSON.stringify(r));
      assert.match(r.error, /script sync for that commit/);
      assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'a'\n", "the commit's file is kept");
      const dry = await runSyncPull({ project: dir, dry_run: true }, { send: studio.send, load });
      assert.equal(dry.refused?.code, "SYNC_PULL_BASE", JSON.stringify(dry));
    }
  } finally {
    await done();
  }
});

test("a first pull runs only at the commit Studio holds: from a later one it would revert that commit's work (K2)", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const synced = git(dir, "rev-parse", "--short", "HEAD");
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.record = { v: 2, checkout: dir, branch: "main", commit: synced };
    // main moves on without a sync: Studio has neither edit.
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'main work'\n");
    await writeFile(join(dir, "src/Shared/New.luau"), "return 'new on main'\n");
    commit(dir, "main work not in Studio yet");
    git(dir, "branch", "feature");
    git(dir, "checkout", "-q", "-b", "studio");
    const r = await runSyncPull({ project: dir }, { send: studio.send, load });
    assert.equal(r.code, "SYNC_PULL_BASE", JSON.stringify(r));
    assert.equal(r.studio_commit, synced);
    assert.ok(r.error.includes(`git worktree add -b studio ../<game>-studio ${synced}`), r.error);
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'main work'\n");
    assert.ok(existsSync(join(dir, "src/Shared/New.luau")) && !existsSync(join(dir, MANIFEST)), "nothing was written");
    const dry = await runSyncPull({ project: dir, dry_run: true }, { send: studio.send, load });
    assert.equal(dry.refused?.code, "SYNC_PULL_BASE", JSON.stringify(dry));
    // The studio branch made from the commit Studio holds: the pull finds nothing to revert, and
    // merging it into the feature keeps main's work.
    git(dir, "checkout", "-q", "-B", "studio", synced);
    const ok = await runSyncPull({ project: dir }, { send: studio.send, load });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.ok(!ok.deleted && !ok.written, JSON.stringify(ok));
    commit(dir, "pull from studio");
    git(dir, "checkout", "-q", "feature");
    git(dir, "merge", "-q", "--no-edit", "studio");
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'main work'\n");
    assert.ok(existsSync(join(dir, "src/Shared/New.luau")));
  } finally {
    await done();
  }
});

test("a Studio script or base model where the checkout maps a plain folder is reported (class_differs), never a match (K4)", async () => {
  const LIB = SH("Lib");
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    studio.script(LIB, "Script", "print('the old Lib script')\n"); // the checkout made Lib a plain folder
    const r = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(r.class_differs, [`${label(LIB)} (Script in Studio, Folder in the checkout)`], JSON.stringify(r));
    assert.ok(!r.delete && !r.only_in_studio, JSON.stringify(r));
    assert.equal(studio.source(LIB), "print('the old Lib script')\n", "never deleted");
    assert.deepEqual(studio.record.retained, { class_differs: 1 });
    const s = await runSyncStatus({ project: dir }, { send: studio.send, load });
    assert.equal(s.matches_this_checkout, false);
    assert.match(s.not_ready_because, /class_differs/);
    git(dir, "checkout", "-q", "-b", "studio");
    const p = await runSyncPull({ project: dir }, { send: studio.send, load });
    assert.deepEqual(p.not_pulled?.map((n) => [n.path, n.reason]), [[label(LIB), "class_differs"]], JSON.stringify(p));

    // A model the base knows, at a key the checkout now maps as a plain folder.
    const { map, done: done2 } = await fixture();
    try {
      const scan = { scripts: same(), model_fps: [{ path: PROP, fp: "p" }, { path: SH("Lib"), fp: "f1" }], meta_values: [metaSame] };
      const plan = await planSync(map, scan, { base: baseOf({ [`script:${label(A)}`]: { hash: hA }, [`script:${label(B)}`]: { hash: hB }, [`model:${label(SH("Lib"))}`]: { fp: "f1", file: "x" } }), inspect: absent });
      assert.deepEqual(plan.classDiffers, [`${label(SH("Lib"))} (a model in Studio, a Folder in the checkout)`]);
      assert.deepEqual(plan.deletes, []);
    } finally {
      await done2();
    }
  } finally {
    await done();
  }
});

test("runSync: a sync that fails after its first write ends its lock and writes a record that says so (K5)", async () => {
  const C = SH("C");
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'a'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    git(dir, "checkout", "-q", "-b", "studio");
    await runSyncPull({ project: dir }, { send: studio.send, load });
    commit(dir, "pull");
    const clean = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(clean.ok, true, JSON.stringify(clean));
    await writeFile(join(dir, "src/Shared/A.luau"), "return 'a2'\n");
    await writeFile(join(dir, "src/Shared/C.luau"), "return 'c'\n");
    commit(dir, "work");
    // The scripts call lands; the last call (deletes and the record) fails.
    const send = async (cmd, p) => (cmd === "sync_apply" && p.record && !p.abort ? { error: "TIMEOUT: no answer" } : studio.send(cmd, p));
    const r = await runSync({ project: dir }, { send, load, build: fakeBuild });
    assert.equal(r.ok, false);
    assert.deepEqual([r.set, r.create], [[label(A)], [label(C)]], JSON.stringify(r));
    const applies = studio.applies();
    const end = applies.at(-1);
    assert.equal(end.abort, true, "the failed sync ends itself");
    assert.equal(end.token, applies[applies.length - 2].token, "with its own token");
    assert.ok(!r.lock, "the end call was answered");
    // The record now describes this sync, as not complete, with what it created.
    assert.equal(studio.record.commit, git(dir, "rev-parse", "--short", "HEAD"));
    assert.equal(studio.record.incomplete, "deletes");
    assert.ok(studio.record.failedCount >= 1);
    assert.ok(studio.record.seen.includes(label(C)), "a deleted C later reads as deleted in Studio, never re-created");
    const s = await runSyncStatus({ project: dir }, { send: studio.send, load });
    assert.equal(s.matches_this_checkout, false);
    assert.match(s.not_ready_because, /stopped part way \(deletes\)/);
    assert.match(s.studio_holds.incomplete, /stopped part way/);
    // The plugin: only the token holder ends the lock; the record goes in the call's step.
    const apply = syncApplySource();
    assert.match(apply, /if payload\.abort == true then\n\s+if not lock or lock\.token ~= payload\.token then\n\s+return \{ ok = true, released = false \}\n\s+end\n\s+syncLock = nil/);
    assert.match(apply, /holds this Studio's sync lock .* for up to \{left\} more seconds/);
  } finally {
    await done();
  }
});

test("an older plugin (no sync_proto in its scan) fails closed: sync and pull change nothing (K7)", async () => {
  const { dir, load, done } = await repoFixture();
  try {
    const studio = fakeStudio();
    studio.proto = null;
    studio.script(A, "ModuleScript", "return 'studio'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    const r = await runSync({ project: dir }, { send: studio.send, load, build: fakeBuild });
    assert.equal(r.code, "PLUGIN_OUTDATED", JSON.stringify(r));
    git(dir, "checkout", "-q", "-b", "studio");
    const p = await runSyncPull({ project: dir }, { send: studio.send, load });
    assert.equal(p.code, "PLUGIN_OUTDATED", JSON.stringify(p));
    assert.deepEqual(studio.sent, ["sync_scan", "sync_scan"]);
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'a'\n");
    assert.ok(!existsSync(join(dir, MANIFEST)));
    // The plugin answers with the contract this server checks.
    const src = pluginSource();
    assert.match(src, new RegExp(`local SYNC_PROTO = ${SYNC_PROTO}\\n`));
    assert.equal((src.match(/sync_proto = SYNC_PROTO/g) ?? []).length, 2, "both sync_scan answers carry it");
  } finally {
    await done();
  }
});

test("the trust walk: a merge whose second side merged other work since the pull is trusted when the merge is clean (K8)", async () => {
  const lines = (edit = {}) => Array.from({ length: 9 }, (_, i) => edit[i + 1] ?? `line${i + 1}`).join("\n") + "\n";
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": lines(), "src/Shared/Lib/B.luau": "return 'b'\n" });
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    const KA = `script:${label(A)}`;
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", lines({ 2: "STUDIO2" }));
    studio.script(B, "ModuleScript", "return 'b'\n");
    const init = git(dir, "rev-parse", "HEAD");
    git(dir, "checkout", "-q", "-b", "studio");
    await runSyncPull({ project: dir }, { send: studio.send, load });
    const pulled = commit(dir, "pull");

    // (1) The studio branch merges main (which changed another hunk), then a feature merges studio.
    git(dir, "checkout", "-q", "main");
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 5: "MAIN5" }));
    commit(dir, "main work");
    git(dir, "checkout", "-q", "-b", "feature", "main");
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 5: "MAIN5", 8: "FEATURE8" }));
    commit(dir, "feature work");
    git(dir, "checkout", "-q", "studio");
    git(dir, "merge", "-q", "--no-edit", "main");
    git(dir, "checkout", "-q", "feature");
    git(dir, "merge", "-q", "--no-edit", "studio");
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), lines({ 2: "STUDIO2", 5: "MAIN5", 8: "FEATURE8" }));
    let base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [], "studio merged main, feature merged studio");
    let r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual([r.ok, r.would], [true, { set: [label(A)] }], JSON.stringify(r));

    // (2) A trunk merges the pull, then a feature branched before that merges the trunk.
    git(dir, "checkout", "-q", "-b", "trunk", init);
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 5: "TRUNK5" }));
    commit(dir, "trunk work");
    git(dir, "checkout", "-q", "-b", "feature2", "trunk");
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 5: "TRUNK5", 8: "FEATURE8" }));
    commit(dir, "feature2 work");
    git(dir, "checkout", "-q", "trunk");
    git(dir, "merge", "-q", "--no-edit", pulled);
    git(dir, "checkout", "-q", "feature2");
    git(dir, "merge", "-q", "--no-edit", "trunk");
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), lines({ 2: "STUDIO2", 5: "TRUNK5", 8: "FEATURE8" }));
    base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [], "trunk merged studio, feature merged trunk");
    assert.equal(base.get(KA).hash, scriptHash("ModuleScript", lines({ 2: "STUDIO2" })));

    // The second side resolved its own merge with ours (Studio's hunk dropped there): untrusted.
    git(dir, "checkout", "-q", "-b", "trunk3", init);
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 2: "TRUNK2" }));
    commit(dir, "trunk3 work");
    git(dir, "checkout", "-q", "-b", "feature3", "trunk3");
    await writeFile(join(dir, "src/Shared/A.luau"), lines({ 2: "TRUNK2", 8: "FEATURE8" }));
    commit(dir, "feature3 work");
    git(dir, "checkout", "-q", "trunk3");
    git(dir, "merge", "-q", "--no-edit", "-X", "ours", pulled);
    git(dir, "checkout", "-q", "feature3");
    git(dir, "merge", "-q", "--no-edit", "trunk3");
    base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, [KA]);
    r = await runSync({ project: dir, dry_run: true }, { send: studio.send, load, build: fakeBuild });
    assert.deepEqual(r.conflicts?.map((c) => [c.path, c.kind]), [[label(A), "no_base"]]);
  } finally {
    await done();
  }
});

test("the trust walk: a file git stores with other line ends (core.autocrlf) is trusted by its content (K8)", async () => {
  const { dir, load, done } = await repoFixture({ "src/Shared/A.luau": "return 'a'\r\n", "src/Shared/Lib/B.luau": "return 'b'\r\n" });
  try {
    const proj = { file: join(dir, "default.project.json"), dir };
    git(dir, "config", "core.autocrlf", "true"); // the index keeps the CRLF blobs committed before
    const studio = fakeStudio();
    studio.script(A, "ModuleScript", "return 'studio'\n");
    studio.script(B, "ModuleScript", "return 'b'\n");
    git(dir, "checkout", "-q", "-b", "studio");
    await runSyncPull({ project: dir }, { send: studio.send, load });
    assert.equal(await readFile(join(dir, "src/Shared/A.luau"), "utf8"), "return 'studio'\r\n", "the file keeps its line ends");
    commit(dir, "pull");
    const KA = `script:${label(A)}`;
    const entry = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"))[KA];
    assert.notEqual(git(dir, "rev-parse", "HEAD:src/Shared/A.luau"), entry.blob, "git stored another blob than hash-object said");
    const base = await resolveBase(await gitRepo(dir), proj);
    assert.deepEqual(base.untrusted, []);
    assert.equal(base.get(KA).hash, scriptHash("ModuleScript", "return 'studio'\n"));
    // A hash that doesn't follow from the file is still untrusted.
    const man = JSON.parse(await readFile(join(dir, MANIFEST), "utf8"));
    man[KA] = { ...man[KA], hash: scriptHash("ModuleScript", "return 'edited by hand'\n") };
    await writeFile(join(dir, MANIFEST), formatManifest(man));
    commit(dir, "hand edit");
    assert.deepEqual((await resolveBase(await gitRepo(dir), proj)).untrusted, [KA]);
  } finally {
    await done();
  }
});

test("plugin: a meta value Studio won't take fails its op, and a re-point that doesn't take undoes the rebuild (K6, X9)", () => {
  const apply = syncApplySource();
  // Props: a throwing assignment, or a property Studio's instance lacks, is a failure, never written.
  assert.match(apply, /local okSet, errSet = pcall\(function\(\)\n\s+\(target :: any\)\[prop\] = fileValue\n\s+end\)\n\s+if not okSet then\n\s+table\.insert\(unset, /);
  assert.match(apply, /if not okNow then\n\s+table\.insert\(unset, /);
  assert.match(apply, /if #unset > 0 then\n\s+fail\(names, "couldn't set " \.\. table\.concat\(unset, ", "\)\)\n\s+else\n\s+table\.insert\(metaValues, /);
  // Re-points: checked against the property's class before any swap; one that doesn't take undoes it.
  assert.match(apply, /if not syncRefFits\(from, ref\.property, to\) then/);
  assert.match(apply, /local bad = repoint\(.*\)\n\s+if bad then[\s\S]*?current\.Parent = parent[\s\S]*?r\.built\.Parent = nil\n\s+error\(/);
  assert.doesNotMatch(apply, /pcall\(function\(\)\n\s+\(from :: any\)\[r\.property\] = k\.to\n\s+end\)\n\s+local links/);
  // Rebuilds re-read every script's editor text with nothing yielding before the swap (K3).
  const pass = apply.indexOf("local outside = if #roots > 0 then syncOutsideRefs(roots) else {}");
  const check = apply.indexOf("syncUnsavedScript(current)");
  assert.ok(check > pass && check < apply.indexOf("r.built.Parent = parent"), "the editor text is read after every yield");
});
