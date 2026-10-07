import { test } from "node:test";
import assert from "node:assert/strict";
import { createScriptHashes, normScriptPath, scriptScope, SCRIPT_HASH_COMMANDS } from "../lib/script-hashes.mjs";
import { translate } from "../lib/actions.mjs";

const H1 = "811c9dc5";
const H2 = "e40c292c";
const H3 = "bf9cf968";

test("script paths compare in the form the plugin reports", () => {
  assert.equal(normScriptPath("game.Workspace.S"), "Workspace.S");
  assert.equal(normScriptPath("Game.Workspace.S"), "Workspace.S");
  assert.equal(normScriptPath("Workspace.S"), "Workspace.S");
  assert.equal(normScriptPath('Workspace["a.b"].S'), "Workspace.a.b.S");
  assert.equal(normScriptPath("game['ServerScriptService'].Main"), "ServerScriptService.Main");
  assert.equal(normScriptPath(undefined), "");
});

test("the session map fills expected_hash for edit and revert after a read", () => {
  const m = createScriptHashes();
  const edit = translate("script", { action: "edit", path: "game.Workspace.S", edits: [{ find: "a", replace: "b" }] }).payload;
  assert.equal(m.fill("script_edit", edit, ""), edit, "nothing remembered yet: the payload is sent as is");
  m.observe("read_script", { path: "Workspace.S" }, { path: "Workspace.S", source: "x", hash: H1 }, "");
  assert.deepEqual(m.fill("script_edit", edit, ""), { ...edit, expected_hash: H1, expected_hash_source: "session" });
  const revert = translate("script", { action: "revert", path: "Workspace.S", to_hash: H3 }).payload;
  assert.deepEqual(m.fill("script_revert", revert, ""), { ...revert, expected_hash: H1, expected_hash_source: "session" });
});

test("the session map never overwrites an explicit expected_hash, and force skips it", () => {
  const m = createScriptHashes();
  m.observe("read_script", {}, { path: "Workspace.S", hash: H1 }, "");
  const explicit = translate("script", { action: "edit", path: "Workspace.S", edits: [{ find: "a" }], expected_hash: H2 }).payload;
  assert.deepEqual(m.fill("script_edit", explicit, ""), explicit);
  const forced = translate("script", { action: "edit", path: "Workspace.S", edits: [{ find: "a" }], force: true }).payload;
  assert.equal(m.fill("script_edit", forced, "").expected_hash, undefined);
  const write = { items: [{ path: "Workspace.S", source: "y" }], force: true };
  assert.equal(m.fill("script_write", write, "").items[0].expected_hash, undefined);
});

test("script write items are filled per item, by path or by parent and name", () => {
  const m = createScriptHashes();
  m.observe("script_write", {}, {
    ok: true,
    written: [{ path: "Workspace.S", hash: H1, lines: 2 }, { path: "ServerScriptService.Main", hash: H2, created: true }],
  }, "");
  const items = [
    { path: "game.Workspace.S", source: "a" },
    { name: "Main", source: "b" }, // parent defaults to ServerScriptService
    { path: "Workspace.S", source: "c", expected_hash: H3 },
    { path: "Workspace.New", source: "d" },
  ];
  const sent = m.fill("script_write", { items, force: false }, "");
  assert.deepEqual(sent.items[0], { path: "game.Workspace.S", source: "a", expected_hash: H1, expected_hash_source: "session" });
  assert.deepEqual(sent.items[1], { name: "Main", source: "b", expected_hash: H2, expected_hash_source: "session" });
  assert.deepEqual(sent.items[2], items[2]);
  assert.deepEqual(sent.items[3], items[3]);
});

test("the session map learns from edit and revert results, not from conflicts", () => {
  const m = createScriptHashes();
  m.observe("read_script", {}, { path: "Workspace.S", hash: H1 }, "");
  m.observe("script_edit", {}, { error: "source_conflict", path: "Workspace.S", current_hash: H2 }, "");
  assert.equal(m.lookup("", "Workspace.S"), H1, "a conflict must not let a blind retry through");
  m.observe("script_edit", {}, { ok: true, path: "Workspace.S", hash: H2, previous_hash: H1 }, "");
  assert.equal(m.lookup("", "Workspace.S"), H2);
  m.observe("script_revert", {}, { ok: true, path: "Workspace.S", hash: H3 }, "");
  assert.equal(m.lookup("", "game.Workspace.S"), H3);
  m.observe("read_script", {}, { path: "Workspace.T", hash: "not-a-hash" }, "");
  m.observe("get_tree", {}, { path: "Workspace.U", hash: H1 }, "");
  assert.equal(m.size, 1);
});

test("the session map learns the scripts an instance restore rewrote, not a dry run's", () => {
  assert.ok(SCRIPT_HASH_COMMANDS.has("instance_restore"));
  const m = createScriptHashes();
  m.observe("read_script", {}, { path: "Workspace.T.S", hash: H1 }, "");
  m.observe("instance_restore", { snapshot: "a", dry_run: true }, { ok: true, dry_run: true, scripts: [{ path: "Workspace.T.S", hash: H2 }] }, "");
  assert.equal(m.lookup("", "Workspace.T.S"), H1, "a dry run wrote nothing");
  m.observe("instance_restore", { snapshot: "a" }, {
    ok: false, kept: 3, patched: 1,
    scripts: [{ path: "Workspace.T.S", hash: H2, previous_hash: H1 }, { path: "Workspace.T.New", hash: H3, created: true }],
    errors: ["Workspace.T.Other: permission_pending"],
  }, "");
  assert.equal(m.lookup("", "Workspace.T.S"), H2);
  assert.equal(m.lookup("", "Workspace.T.New"), H3);
  assert.equal(m.fill("instance_restore", { snapshot: "a" }, "").expected_hash, undefined, "restore sends no expected_hash of its own");
});

test("the session map keeps Studios apart and stays bounded", () => {
  const m = createScriptHashes(3);
  m.observe("read_script", {}, { path: "Workspace.S", hash: H1 }, "studio-a");
  m.observe("read_script", {}, { path: "Workspace.S", hash: H2 }, "studio-b");
  assert.equal(m.lookup("studio-a", "Workspace.S"), H1);
  assert.equal(m.lookup("studio-b", "Workspace.S"), H2);
  assert.equal(m.lookup("", "Workspace.S"), undefined);
  m.observe("read_script", {}, { path: "Workspace.A", hash: H3 }, "");
  m.observe("read_script", {}, { path: "Workspace.B", hash: H3 }, "");
  assert.equal(m.size, 3);
  assert.equal(m.lookup("studio-a", "Workspace.S"), undefined, "the oldest path goes first");
  // Seeing a path again makes it the newest.
  m.observe("read_script", {}, { path: "Workspace.S", hash: H1 }, "studio-b");
  m.observe("read_script", {}, { path: "Workspace.C", hash: H3 }, "");
  assert.equal(m.lookup("studio-b", "Workspace.S"), H1);
  assert.equal(m.lookup("", "Workspace.A"), undefined);
});

test("other commands pass through the session map untouched", () => {
  const m = createScriptHashes();
  m.observe("read_script", {}, { path: "Workspace.S", hash: H1 }, "");
  const payload = { paths: ["Workspace.S"] };
  assert.equal(m.fill("inspect", payload, ""), payload);
  assert.equal(m.fill("script_check", { path: "Workspace.S" }, "").expected_hash, undefined);
});

// A stand-in for the bridge's resolveSessionTarget: one paired Studio, reachable by name or id.
const oneStudio = async (target) => {
  if (target === undefined || target === "MyPlace" || target === "studio-1") return { ok: true, studioId: "studio-1" };
  return { error: "UNKNOWN_TARGET", code: "UNKNOWN_TARGET" };
};

test("the session map's scope is the Studio a call resolves to, however it is named", async () => {
  assert.equal(await scriptScope("MyPlace", null, oneStudio), "studio-1");
  assert.equal(await scriptScope("studio-1", null, oneStudio), "studio-1");
  assert.equal(await scriptScope(undefined, null, oneStudio), "studio-1");
  assert.equal(await scriptScope("  ", "MyPlace", oneStudio), "studio-1", "ROBLOX_MCP_TARGET when the call names none");
  assert.equal(await scriptScope("Other", null, oneStudio), "Other", "an unresolvable target keeps its own scope");
  assert.equal(await scriptScope("all", null, oneStudio), "all");
  assert.equal(await scriptScope(undefined, null, async () => { throw new Error("broker gone"); }), "");
});

test("runScriptAware's path: a read under a place name guards a write sent without a target", async () => {
  const m = createScriptHashes();
  const sent = [];
  const plugin = (result) => async (payload) => { sent.push(payload); return result; };
  assert.ok(SCRIPT_HASH_COMMANDS.has("read_script") && SCRIPT_HASH_COMMANDS.has("script_revert") && !SCRIPT_HASH_COMMANDS.has("inspect"));
  await m.run("read_script", { path: "Workspace.S" }, await scriptScope("MyPlace", null, oneStudio),
    plugin({ path: "Workspace.S", source: "x", hash: H1 }));
  const write = translate("script", { action: "write", items: [{ path: "Workspace.S", source: "y" }] }).payload;
  const result = await m.run("script_write", write, await scriptScope(undefined, null, oneStudio),
    plugin({ ok: false, errors: [{ index: 1, error: "source_conflict", current_hash: H2 }] }));
  assert.deepEqual(sent[1].items[0], { path: "Workspace.S", source: "y", expected_hash: H1, expected_hash_source: "session" });
  assert.equal(result.errors[0].error, "source_conflict");
  assert.equal(m.lookup("studio-1", "Workspace.S"), H1, "a refused write teaches nothing");
  await m.run("script_edit", { path: "Workspace.S", edits: [] }, "studio-1", plugin({ ok: true, path: "Workspace.S", hash: H3 }));
  assert.equal(sent[2].expected_hash, H1);
  assert.equal(m.lookup("studio-1", "Workspace.S"), H3, "a write's new hash guards the next call");
});

// security-04: script edit's preview (lib/script-guard.mjs) wrote nothing, so it teaches nothing.
test("the session map fills script edit's preview like an edit and never learns from it", async () => {
  const m = createScriptHashes();
  m.observe("read_script", {}, { path: "Workspace.S", hash: H1 }, "");
  // a preview result carries base_hash; even one that also sent `hash` is ignored, as is any dry_run result
  m.observe("script_edit_preview", { path: "Workspace.S" }, { dry_run: true, path: "Workspace.S", source: "y", base: "x", base_hash: H1, hash: H2 }, "");
  m.observe("script_edit", { path: "Workspace.S" }, { dry_run: true, path: "Workspace.S", hash: H2 }, "");
  assert.equal(m.lookup("", "Workspace.S"), H1);
  // through run(): the preview is filled like a real edit, and its result is not remembered
  let sent;
  await m.run("script_edit_preview", { path: "Workspace.S", edits: [{ find: "a" }], force: false }, "", async (p) => {
    sent = p;
    return { dry_run: true, path: "Workspace.S", source: "b", base: "a", base_hash: H3, hash: H3 };
  });
  assert.equal(sent.expected_hash, H1);
  assert.equal(sent.expected_hash_source, "session");
  assert.equal(m.lookup("", "Workspace.S"), H1);
  assert.equal(m.size, 1);
  assert.ok(SCRIPT_HASH_COMMANDS.has("script_edit_preview"));
});

// studio-infra-02: results report canonical paths, so a write or edit by #id
// (or by a [n] path written another way) looks its hash up under the canonical
// path resolve_paths gives, and the read-before-write guard still applies.
test("a write or edit by #id is filled from the hash remembered under its canonical path", async () => {
  const m = createScriptHashes();
  m.observe("read_script", {}, { path: "ServerScriptService.Main", hash: H1 }, "s");
  const asked = [];
  const resolve = async (paths) => {
    asked.push(paths);
    return { resolved: paths.map((p) => (p === "#i7-3fa9c1" ? { path: "ServerScriptService.Main", id: "i7-3fa9c1" } : { path: p, error: "not found", code: "not_found" })) };
  };
  const sent = [];
  const plugin = async (payload) => {
    sent.push(payload);
    return { ok: false, errors: [{ index: 1, error: "source_conflict" }] };
  };
  await m.run("script_write", { items: [{ path: "#i7-3fa9c1", source: "y" }, { path: "ServerScriptService.Other", source: "z" }] }, "s", plugin, resolve);
  assert.deepEqual(asked, [["#i7-3fa9c1"]], "only the #id path is resolved");
  assert.deepEqual(sent[0].items[0], { path: "#i7-3fa9c1", source: "y", expected_hash: H1, expected_hash_source: "session" }, "the plugin still gets the id");
  assert.equal(sent[0].items[1].expected_hash, undefined);
  await m.run("script_edit", { path: "#i7-3fa9c1", edits: [] }, "s", async (p) => {
    sent.push(p);
    return { ok: true, path: "ServerScriptService.Main", hash: H2 };
  }, resolve);
  assert.equal(sent[1].expected_hash, H1);
  assert.equal(m.lookup("s", "ServerScriptService.Main"), H2, "remembered under the canonical path the result reports");
  // an id that doesn't resolve (or a plugin without resolve_paths) fills nothing, as before
  await m.run("script_edit", { path: "#i9-3fa9c1", edits: [] }, "s", async (p) => {
    sent.push(p);
    return { error: "not found" };
  }, async () => ({ error: "unknown command: resolve_paths" }));
  assert.equal(sent[2].expected_hash, undefined);
  // nothing to resolve: no round trip
  asked.length = 0;
  await m.run("script_edit", { path: "ServerScriptService.Main", edits: [] }, "s", async (p) => {
    sent.push(p);
    return { error: "x" };
  }, resolve);
  assert.deepEqual(asked, []);
  assert.equal(sent[3].expected_hash, H2);
});
