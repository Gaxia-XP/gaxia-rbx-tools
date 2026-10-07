// The capability tripwire (security-04, lib/script-guard.mjs). Every snippet
// here and under fixtures/guard/ was written for these tests; the ids are fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import {
  APPROVE_HINT, CAPABILITIES, ELICIT_TIMEOUT_MS, GUARDED_COMMANDS, elicitorFor, guardCall, payloadSources, runGuardedCall, scanSources,
} from "../lib/script-guard.mjs";
import { translate } from "../lib/actions.mjs";
import { createScriptHashes, SCRIPT_HASH_COMMANDS } from "../lib/script-hashes.mjs";
import { TOOLS } from "../tools.mjs";
import { skillExamples } from "../../plugin/test/skill-examples.mjs";

const FIXTURES = fileURLToPath(new URL("./fixtures/guard/", import.meta.url));

// A plugin mock: records every call; `answers[command]` is a result or a function of the payload.
function studio(answers = {}) {
  const calls = [];
  const send = async (command, payload) => {
    calls.push({ command, payload });
    const a = answers[command];
    if (typeof a === "function") return a(payload);
    return a ?? { ok: true };
  };
  return { calls, send };
}

// The server's path for one tool call: translate, then the guard, then the plugin.
async function call(tool, args, { answers, ...opts } = {}) {
  const d = translate(tool, args);
  assert.equal(d.kind, "plugin", d.error);
  const s = studio(answers);
  const result = await runGuardedCall(d.command, d.payload, d.approve, { send: s.send, label: `${tool} ${args.action}`, ...opts });
  const sent = s.calls.filter((c) => c.command === d.command && c.payload.dry_run !== true);
  return { d, result, calls: s.calls, sent };
}

const capsOf = (list) => [...new Set((list ?? []).map((f) => f.capability))].sort();

// The lure's shape: turn HTTP on, then pull in an asset by id.
const LURE = [
  'local HttpService = game:GetService("HttpService")',
  "HttpService.HttpEnabled = true",
  'local model = game:GetObjects("rbxassetid://123456")[1]',
  "model.Parent = workspace",
].join("\n");

// ── the handoff's acceptance cases ──

test("(a) run code in the lure's shape is refused with security_settings and asset_fetch", async () => {
  const { result, calls } = await call("script", { action: "run", code: LURE });
  assert.equal(result.error, "needs_user_approval");
  assert.deepEqual(capsOf(result.findings), ["asset_fetch", "security_settings"]);
  assert.deepEqual(result.findings.map((f) => [f.capability, f.path, f.line]), [["security_settings", "script run", 2], ["asset_fetch", "script run", 3]]);
  for (const f of result.findings) {
    assert.ok(f.excerpt.length <= 80 && f.why.length > 20, JSON.stringify(f));
    assert.deepEqual(Object.keys(f).sort(), ["capability", "excerpt", "line", "path", "why"]);
  }
  assert.equal(result.findings[0].excerpt, "HttpService.HttpEnabled = true");
  assert.equal(calls.length, 0, "nothing reaches Studio");
});

test("(b) the same code with both capabilities approved is forwarded, and the result says so", async () => {
  const { d, result, sent } = await call("script", { action: "run", code: LURE, approve: ["security_settings", "asset_fetch"] }, { answers: { run_luau: { ok: true, result: 1 } } });
  assert.deepEqual(result, { ok: true, result: 1, approved: ["security_settings", "asset_fetch"], approved_by: "agent" });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].payload, { code: LURE });
  assert.deepEqual(sent[0].payload, d.payload);
  // one capability is not both
  const half = await call("script", { action: "run", code: LURE, approve: ["security_settings"] });
  assert.equal(half.result.error, "needs_user_approval");
  assert.deepEqual(capsOf(half.result.findings), ["asset_fetch", "security_settings"]);
  assert.equal(half.calls.length, 0);
});

test("(c) script write of a require by id, by a name bound to one, or by a Value gives remote_code", async () => {
  const sources = {
    "ServerScriptService.ById": "local Main = require(123456789)\nMain.start()",
    "ServerScriptService.ByName": "local MAIN_ID = 1234567\nlocal ok, core = pcall(require, MAIN_ID)",
    "ServerScriptService.ByValue": "local mod = require(script.Id.Value)",
  };
  for (const [path, source] of Object.entries(sources)) {
    const { result, calls } = await call("script", { action: "write", items: [{ path, source }] });
    assert.equal(result.error, "needs_user_approval", path);
    assert.deepEqual(capsOf(result.findings), ["remote_code"], path);
    assert.equal(result.findings[0].path, path);
    assert.equal(calls.length, 0, path);
  }
  // all three in one write: one refusal naming each
  const items = Object.entries(sources).map(([path, source]) => ({ path, source }));
  const { result } = await call("script", { action: "write", items });
  assert.deepEqual(result.findings.map((f) => f.path), Object.keys(sources).sort());
});

test("(d) requires by Instance path are allowed", async () => {
  const source = "local Util = require(script.Parent.Util)\nlocal Shared = require(game.ReplicatedStorage.Shared.Util)\nreturn { Util, Shared }";
  const { result, sent } = await call("script", { action: "write", items: [{ path: "ServerScriptService.Main", source }] }, { answers: { script_write: { ok: true, written: [] } } });
  assert.deepEqual(result, { ok: true, written: [] });
  assert.equal(sent.length, 1);
});

test("(e) a teleport to a hard-coded place id is a warning, not a refusal", async () => {
  const source = 'local TeleportService = game:GetService("TeleportService")\nlocal function go(player)\n\tTeleportService:TeleportAsync(1234567, { player })\nend\nreturn go';
  const { result, sent } = await call("script", { action: "write", items: [{ path: "ServerScriptService.Portal", source }] });
  assert.equal(result.ok, true);
  assert.equal(sent.length, 1);
  assert.equal(result.approved, undefined);
  assert.deepEqual(result.guard_warnings.map((w) => [w.capability, w.path, w.line]), [["teleport", "ServerScriptService.Portal", 3]]);
  assert.match(result.guard_warnings[0].why, /user's own places/);
  // the place itself is no warning
  const own = await call("script", { action: "write", items: [{ path: "ServerScriptService.Portal", source: source.replace("1234567", "game.PlaceId") }] });
  assert.equal(own.result.guard_warnings, undefined);
});

const SHOP = [
  'local MarketplaceService = game:GetService("MarketplaceService")',
  "MarketplaceService.ProcessReceipt = function(receipt)",
  "\treturn Enum.ProductPurchaseDecision.PurchaseGranted",
  "end",
].join("\n");

test("(f) a second ProcessReceipt owner is a warning; a source without ProcessReceipt makes no grep call", async () => {
  const grep = {
    matches: [
      { path: "game.ServerScriptService.OldShop", line: 7, text: "MarketplaceService.ProcessReceipt = handle" },
      { path: "ServerScriptService.Shop", line: 2, text: "MarketplaceService.ProcessReceipt = function(receipt)" }, // the script being written
      { path: "ServerScriptService.Notes", line: 1, text: "-- MarketplaceService.ProcessReceipt = nil" },
      { path: "ServerScriptService.Reader", line: 3, text: "local f = MarketplaceService.ProcessReceipt" },
    ],
    count: 4,
  };
  const { result, calls } = await call("script", { action: "write", items: [{ path: "ServerScriptService.Shop", source: SHOP }] }, { answers: { script_grep: grep } });
  assert.equal(result.ok, true);
  const greps = calls.filter((c) => c.command === "script_grep");
  assert.deepEqual(greps.map((c) => c.payload), [{ pattern: "ProcessReceipt", pattern_mode: "plain", max_results: 200 }]);
  assert.equal(result.guard_warnings.length, 1);
  const w = result.guard_warnings[0];
  assert.deepEqual([w.capability, w.path, w.line], ["receipt_owner", "ServerScriptService.Shop", 2]);
  assert.match(w.why, /ServerScriptService\.OldShop:7/);
  assert.doesNotMatch(w.why, /Notes|Reader|Shop:2/);

  const plain = await call("script", { action: "write", items: [{ path: "ServerScriptService.Main", source: "print('hi') -- ProcessReceipt lives in Shop" }] }, { answers: { script_grep: grep } });
  assert.equal(plain.calls.filter((c) => c.command === "script_grep").length, 0, "no assignment, no grep");
  assert.equal(plain.result.guard_warnings, undefined);
});

test("receipt_owner: the only owner rewritten is quiet; two owners in one write, or a failed grep, warn", async () => {
  const self = { matches: [{ path: "ServerScriptService.Shop", line: 2, text: "MarketplaceService.ProcessReceipt = function(receipt)" }], count: 1 };
  const one = await call("script", { action: "write", items: [{ path: "ServerScriptService.Shop", source: SHOP }] }, { answers: { script_grep: self } });
  assert.equal(one.result.guard_warnings, undefined);

  const two = await call("script", { action: "write", items: [{ path: "ServerScriptService.A", source: SHOP }, { path: "ServerScriptService.B", source: SHOP }] }, { answers: { script_grep: { matches: [], count: 0 } } });
  assert.deepEqual(two.result.guard_warnings.map((w) => [w.path, w.capability]), [["ServerScriptService.A", "receipt_owner"], ["ServerScriptService.B", "receipt_owner"]]);
  assert.match(two.result.guard_warnings[0].why, /ServerScriptService\.B:2/);

  for (const answer of [{ error: "no Studio" }, () => Promise.reject(new Error("timeout"))]) {
    const failed = await call("script", { action: "write", items: [{ path: "ServerScriptService.Shop", source: SHOP }] }, { answers: { script_grep: answer } });
    assert.equal(failed.result.ok, true, "a failed grep never refuses");
    assert.match(failed.result.guard_warnings[0].why, /couldn't be searched/);
  }

  // run code isn't stored in the place, so it owns nothing
  const run = await call("script", { action: "run", code: SHOP }, { answers: { script_grep: self } });
  assert.equal(run.calls.filter((c) => c.command === "script_grep").length, 0);
});

test("receipt_owner: a fan-out's matches all count, a service in another case is the script itself, and a created script is a new owner", async () => {
  const other = { path: "ServerScriptService.OldShop", line: 4, text: "MarketplaceService.ProcessReceipt = grant" };
  const fan = { fanout: true, ok: 2, failed: 0, results: [{ result: { matches: [], count: 0 } }, { result: { matches: [other], count: 1 } }] };
  const fanned = await call("script", { action: "write", items: [{ path: "ServerScriptService.Shop", source: SHOP }] }, { answers: { script_grep: fan } });
  assert.match(fanned.result.guard_warnings[0].why, /ServerScriptService\.OldShop:4/);
  // a fan-out where one Studio couldn't be searched isn't a clean search
  const half = { ...fan, results: [{ result: { matches: [] } }, { error: "timeout" }] };
  const partial = await call("script", { action: "write", items: [{ path: "ServerScriptService.Shop", source: SHOP }] }, { answers: { script_grep: half } });
  assert.match(partial.result.guard_warnings[0].why, /couldn't be searched/);

  const lower = { matches: [{ path: "serverScriptService.Shop", line: 2, text: "MarketplaceService.ProcessReceipt = function(receipt)" }], count: 1 };
  const same = await call("script", { action: "write", items: [{ path: "game.ServerScriptService.Shop", source: SHOP }] }, { answers: { script_grep: lower } });
  assert.equal(same.result.guard_warnings, undefined);

  // instance create adds a script next to the one the grep found at that path
  const created = await call("instance", { action: "create", parent: "ServerScriptService", items: [{ class: "Script", name: "Shop", properties: { Source: SHOP } }] }, { answers: { script_grep: lower } });
  assert.match(created.result.guard_warnings[0].why, /serverScriptService\.Shop:2/);
});

test("receipt_owner: a write by #id or [n] is matched to the grep's path through resolve_paths", async () => {
  const self = { matches: [{ path: "ServerScriptService.Shop[2]", line: 2, text: "MarketplaceService.ProcessReceipt = function(receipt)" }], count: 1 };
  const canonical = { "#i7-3fa9c1": "ServerScriptService.Shop[2]", "ServerScriptService.Shop[2]": "ServerScriptService.Shop[2]" };
  const resolve_paths = (p) => ({ resolved: p.paths.map((x) => (canonical[x] ? { path: canonical[x], id: "i7-3fa9c1" } : { path: x, error: "not found", code: "not_found" })) });
  for (const path of ["#i7-3fa9c1", 'ServerScriptService["Shop"][2]']) {
    const { result, calls } = await call("script", { action: "write", items: [{ path, source: SHOP }] }, { answers: { script_grep: self, resolve_paths } });
    assert.equal(result.guard_warnings, undefined, `${path} is the script the grep found`);
    assert.equal(calls.filter((c) => c.command === "resolve_paths").length, 1);
  }
  // the same script twice in one call, once by id and once by path, is one owner
  const twice = await call("script", { action: "write", items: [{ path: "#i7-3fa9c1", source: SHOP }, { path: "ServerScriptService.Shop[2]", source: SHOP }] }, { answers: { script_grep: self, resolve_paths } });
  assert.equal(twice.result.guard_warnings, undefined);
  // an id the plugin can't resolve is compared as given, so the grep's hit is another owner
  const stale = await call("script", { action: "write", items: [{ path: "#i9-3fa9c1", source: SHOP }] }, { answers: { script_grep: self, resolve_paths } });
  assert.match(stale.result.guard_warnings[0].why, /ServerScriptService\.Shop\[2\]:2/);
  // a plain path makes no resolve_paths call
  const plain = await call("script", { action: "write", items: [{ path: "ServerScriptService.Shop", source: SHOP }] }, { answers: { script_grep: { matches: [], count: 0 }, resolve_paths } });
  assert.equal(plain.calls.filter((c) => c.command === "resolve_paths").length, 0);
});

test("(g) instance set: HttpEnabled true is refused, HttpEnabled false and Sandboxed true are not", async () => {
  const on = await call("instance", { action: "set", items: [{ path: "HttpService", properties: { HttpEnabled: true } }] });
  assert.equal(on.result.error, "needs_user_approval");
  assert.deepEqual(on.result.findings, [{
    capability: "security_settings", path: "HttpService", line: null, excerpt: "HttpEnabled = true",
    why: "sets HttpEnabled to something other than false: game scripts could send and fetch data over HTTP",
  }]);
  assert.equal(on.calls.length, 0);
  for (const properties of [{ HttpEnabled: false }, { Sandboxed: true }, { LoadStringEnabled: false, Name: "x" }]) {
    const ok = await call("instance", { action: "set", items: [{ path: "Workspace.Kit", properties }] });
    assert.equal(ok.result.ok, true, JSON.stringify(properties));
    assert.equal(ok.sent.length, 1);
  }
});

test("instance set: names match in any case and form; any other value, and any Capabilities write, is flagged", async () => {
  const flagged = [
    { path: "HttpService", properties: { httpenabled: true } },
    { path: "HttpService", props: { HTTPENABLED: "true" } },
    { path: "ServerScriptService", properties: { LoadStringEnabled: "false" } },
    { paths: ["Workspace.A", "Workspace.B"], properties: { sandboxed: false } },
    { path: "Workspace.Kit", properties: { Sandboxed: null } },
    { path: "Workspace.Kit", properties: { Capabilities: "" } },
    { path: "Workspace.Kit", properties: { capabilities: { Value: ["Basic"] } } },
  ];
  for (const item of flagged) {
    const { result } = await call("instance", { action: "set", items: [item] });
    assert.equal(result.error, "needs_user_approval", JSON.stringify(item));
    assert.deepEqual(capsOf(result.findings), ["security_settings"]);
  }
  const both = await call("instance", { action: "set", items: [{ paths: ["Workspace.A", "Workspace.B"], properties: { Sandboxed: false } }] });
  assert.equal(both.result.findings[0].path, "Workspace.A, Workspace.B");
  // attributes are not properties
  const attr = await call("instance", { action: "set", items: [{ path: "Workspace.Kit", attributes: { HttpEnabled: true, Sandboxed: false } }] });
  assert.equal(attr.result.ok, true);
  // approved: forwarded unchanged
  const approved = await call("instance", { action: "set", items: [{ path: "HttpService", properties: { HttpEnabled: true } }], approve: ["security_settings"] });
  assert.equal(approved.result.approved_by, "agent");
  assert.deepEqual(approved.sent[0].payload, { items: [{ path: "HttpService", properties: { HttpEnabled: true } }] });
});

// (h): the skill examples run in the corpus test below, with the metric.

test("(j) playtest run with the lure's code is refused without approve, before Play starts", async () => {
  const { result, calls } = await call("playtest", { action: "run", code: LURE });
  assert.equal(result.error, "needs_user_approval");
  assert.deepEqual(capsOf(result.findings), ["asset_fetch", "security_settings"]);
  assert.equal(result.findings[0].path, "playtest run");
  assert.equal(calls.length, 0);
});

test("playtest run's client_code is judged as run code too, before Play starts", async () => {
  const { result, calls } = await call("playtest", { action: "run", code: "return 1", client_code: LURE });
  assert.equal(result.error, "needs_user_approval");
  assert.deepEqual(result.findings.map((f) => [f.capability, f.path, f.line]),
    [["security_settings", "playtest run client_code", 2], ["asset_fetch", "playtest run client_code", 3]]);
  assert.equal(calls.length, 0, "nothing reaches Studio");
  // client_code alone, and a hit in each part
  const alone = await call("playtest", { action: "run", client_code: "require(123456)" });
  assert.deepEqual(alone.result.findings.map((f) => [f.capability, f.path]), [["remote_code", "playtest run client_code"]]);
  const both = await call("playtest", { action: "run", code: "require(1234567)", client_code: "loadstring(game.Name)()" });
  assert.deepEqual(both.result.findings.map((f) => [f.capability, f.path]).sort(), [["remote_code", "playtest run"], ["remote_code", "playtest run client_code"]]);
  // the run code rules: a loadstring of a literal is judged by its text
  const literal = await call("playtest", { action: "run", client_code: 'return loadstring("return 1")()' }, { answers: { run_script_in_play_mode: { success: true } } });
  assert.equal(literal.result.success, true);
  // approved: forwarded unchanged
  const approved = await call("playtest", { action: "run", client_code: LURE, approve: ["security_settings", "asset_fetch"] }, { answers: { run_script_in_play_mode: { success: true } } });
  assert.equal(approved.result.approved_by, "agent");
  assert.equal(approved.sent.length, 1);
  assert.deepEqual(approved.sent[0].payload, { timeout: 30, mode: "start_play", client_code: LURE, client_timeout: 15 });
  assert.deepEqual(payloadSources("run_script_in_play_mode", approved.sent[0].payload).sources.map((s) => [s.path, s.run]), [["playtest run client_code", true]]);
});

// ── further cases ──

test("instance create: a Source at any depth is judged, children and defaults included", async () => {
  const bad = { class: "Script", name: "Boot", properties: { Source: "require(123456789)" } };
  const top = await call("instance", { action: "create", items: [bad], parent: "ServerScriptService" });
  assert.equal(top.result.error, "needs_user_approval");
  assert.deepEqual(top.result.findings.map((f) => [f.capability, f.path, f.line]), [["remote_code", "ServerScriptService.Boot", 1]]);

  const nested = await call("instance", { action: "create", items: [{ class: "Folder", name: "Kit", children: [{ class: "Model", name: "M", children: [{ ...bad, properties: undefined, props: { source: "require(123456789)" } }] }] }] });
  assert.equal(nested.result.error, "needs_user_approval");
  assert.equal(nested.result.findings[0].path, "Workspace.Kit.M.Boot");

  const defaults = payloadSources("instance_create", { items: [{ class: "Script" }], defaults: { properties: { Source: "require(1234567)", HttpEnabled: true } } });
  assert.deepEqual(defaults.sources.map((s) => s.path), ["defaults"]);
  assert.deepEqual(defaults.props.map((p) => p.capability), ["security_settings"]);

  const fine = await call("instance", { action: "create", items: [{ class: "Script", name: "Ok", properties: { Source: "print(require(script.Parent.Util))" } }] });
  assert.equal(fine.result.ok, true);
  assert.equal(fine.sent.length, 1);
  // a property map turning HTTP on is flagged in create too
  const prop = await call("instance", { action: "create", items: [{ class: "Folder", name: "F", properties: { Sandboxed: false } }] });
  assert.deepEqual(capsOf(prop.result.findings), ["security_settings"]);
});

test("instance create refuses a payload nested too deep to check", async () => {
  let node = { class: "Folder", name: "Leaf" };
  for (let i = 0; i < 120; i++) node = { class: "Folder", name: `F${i}`, children: [node] };
  const { result, calls } = await call("instance", { action: "create", items: [node] });
  assert.equal(result.error, "guard_failed");
  assert.equal(calls.length, 0);
});

test("ui build: a script in the tree is judged, and the hint says ui build takes no approve", async () => {
  const tree = { class: "ScreenGui", name: "Hud", children: [{ class: "LocalScript", name: "Boot", Source: "local m = require(1234567)" }] };
  const { result, calls } = await call("ui", { action: "build", tree });
  assert.equal(result.error, "needs_user_approval");
  assert.deepEqual(result.findings.map((f) => [f.capability, f.path]), [["remote_code", "StarterGui.Hud.Boot"]]);
  assert.match(result.hint, /ui build takes no approve/);
  assert.equal(calls.length, 0);
  const fine = await call("ui", { action: "build", tree: { class: "ScreenGui", name: "Hud", children: [{ class: "TextLabel", Text: "require(1234567) is text" }] } });
  assert.equal(fine.result.ok, true);
});

test("run code may loadstring a string literal, never a value", async () => {
  const literal = await call("script", { action: "run", code: 'local f = loadstring("return 1")\nreturn f()' });
  assert.equal(literal.result.ok, true);
  assert.equal(literal.sent.length, 1);
  const value = await call("script", { action: "run", code: "local src = workspace.Code.Value\nreturn loadstring(src)()" });
  assert.equal(value.result.error, "needs_user_approval");
  assert.deepEqual(value.result.findings.map((f) => [f.capability, f.line]), [["remote_code", 2]]);
  assert.match(value.result.findings[0].why, /built at runtime/);
  // a game script may not use it at all
  const game = await call("script", { action: "write", items: [{ path: "ServerScriptService.S", source: 'loadstring("print(1)")()' }] });
  assert.match(game.result.findings[0].why, /game scripts may not use it/);
});

// script edit: a map like the server's, so the preview is filled and observed like a real call.
function hashedStudio(answers) {
  const map = createScriptHashes();
  const s = studio(answers);
  const send = (command, payload) => (SCRIPT_HASH_COMMANDS.has(command) ? map.run(command, payload, "", (p) => s.send(command, p)) : s.send(command, payload));
  return { map, calls: s.calls, send };
}

const H0 = "811c9dc5";
const H1 = "0a1b2c3d";
const H2 = "e40c292c";

async function edit(args, answers) {
  const st = hashedStudio(answers);
  st.map.observe("read_script", {}, { path: "Workspace.S", hash: H0 }, "");
  const d = translate("script", { action: "edit", path: "Workspace.S", ...args });
  const result = await runGuardedCall(d.command, d.payload, d.approve, { send: st.send, label: "script edit" });
  return { st, d, result };
}

// The plugin's script_edit_preview answer for an edit of `base` into `source`.
const preview = (base, source) => ({ dry_run: true, path: "Workspace.S", source, base, base_hash: H1 });
const EDITED = { ok: true, path: "Workspace.S", hash: H2 };

test("script edit: edits that join into require(1234567) are refused, and the real edit is never sent", async () => {
  // neither replacement is a require by id on its own; the edited text is
  const edits = [{ find: "(x", replace: "(1234" }, { find: "y)", replace: "567)" }];
  assert.deepEqual(scanSources(edits.map((e) => ({ path: "e", source: e.replace, run: false }))).findings, []);
  const { st, result } = await edit({ edits }, { script_edit_preview: preview("local m = require(x .. y)\nreturn m", "local m = require(1234567)\nreturn m"), script_edit: EDITED });
  assert.equal(result.error, "needs_user_approval");
  assert.deepEqual(result.findings.map((f) => [f.capability, f.path, f.line]), [["remote_code", "Workspace.S", 1]]);
  assert.deepEqual(st.calls.map((c) => c.command), ["script_edit_preview"], "only the preview");
  assert.equal(st.map.lookup("", "Workspace.S"), H0, "the preview taught the session map nothing");
});

test("script edit: an allowed edit is sent with expected_hash = base_hash, and only its result is remembered", async () => {
  const edits = [{ find: "Util", replace: "Other" }];
  const { st, d, result } = await edit({ edits }, { script_edit_preview: preview("return require(script.Parent.Util)", "return require(script.Parent.Other)"), script_edit: EDITED });
  assert.deepEqual(result, EDITED);
  assert.deepEqual(st.calls.map((c) => c.command), ["script_edit_preview", "script_edit"]);
  // the preview is its own command (no dry_run flag) and goes through the session map like the real edit
  assert.deepEqual(st.calls[0].payload, { ...d.payload, expected_hash: H0, expected_hash_source: "session" });
  assert.deepEqual(st.calls[1].payload, { path: "Workspace.S", edits, force: false, expected_hash: H1 });
  assert.equal(st.map.lookup("", "Workspace.S"), H2);
});

test("script edit: force reaches both calls, and the real one still holds base_hash", async () => {
  const { st } = await edit({ edits: [{ find: "1", replace: "(" }], force: true }, { script_edit_preview: preview("x = 1", "x = ("), script_edit: EDITED });
  assert.equal(st.calls[0].payload.force, true);
  assert.equal(st.calls[0].payload.expected_hash, undefined, "force: the session map fills nothing");
  assert.deepEqual(st.calls[1].payload, { path: "Workspace.S", edits: [{ find: "1", replace: "(" }], force: true, expected_hash: H1 });
});

test("script edit: the preview's refusal is returned as is; an old plugin or a fan-out fails closed with nothing changed", async () => {
  const conflict = { error: "source_conflict", path: "Workspace.S", expected_hash: H0, current_hash: H1 };
  const c = await edit({ edits: [{ find: "a", replace: "b" }] }, { script_edit_preview: conflict });
  assert.deepEqual(c.result, conflict);
  assert.equal(c.st.calls.length, 1);

  // a plugin that predates the preview doesn't know the command, so it edits nothing
  const old = await edit({ edits: [{ find: "a", replace: "b" }] }, { script_edit_preview: { error: "unknown command: script_edit_preview" } });
  assert.equal(old.result.error, "guard_failed");
  assert.match(old.result.hint, /older than this server.*nothing was changed/);
  assert.doesNotMatch(old.result.hint, /^Retry/);
  assert.deepEqual(old.st.calls.map((x) => x.command), ["script_edit_preview"]);

  const fan = await edit({ edits: [{ find: "a", replace: "b" }] }, { script_edit_preview: { fanout: true, results: [], ok: 0, failed: 0 } });
  assert.equal(fan.result.error, "guard_failed");
  assert.match(fan.result.hint, /studio_target/);
  assert.equal(fan.st.calls.length, 1);

  for (const answer of [() => null, { ok: true, path: "Workspace.S", hash: H2 }, { dry_run: true, path: "Workspace.S", base_hash: H1 }]) {
    const bad = await edit({ edits: [{ find: "a", replace: "b" }] }, { script_edit_preview: answer });
    assert.equal(bad.result.error, "guard_failed");
    assert.equal(bad.st.calls.length, 1);
  }
});

test("script edit: what the text already had doesn't block the edit; what the edit adds or changes does", async () => {
  // the user's own LoadAsset line is untouched: the edit goes through, with a warning about that line
  const base = 'local InsertService = game:GetService("InsertService")\nlocal SPAWN_DELAY = 3\nreturn InsertService:LoadAsset(MAP_ID)';
  const kept = await edit({ edits: [{ find: "SPAWN_DELAY = 3", replace: "SPAWN_DELAY = 5" }] }, { script_edit_preview: preview(base, base.replace("= 3", "= 5")), script_edit: EDITED });
  assert.equal(kept.result.ok, true);
  assert.equal(kept.result.approved, undefined);
  assert.deepEqual(kept.result.guard_warnings.map((w) => [w.capability, w.line]), [["asset_fetch", 3]]);
  assert.match(kept.result.guard_warnings[0].why, /^already in the script before this edit/);
  assert.equal(kept.st.calls.length, 2);

  // lines moving down don't make an old finding new
  const moved = await edit({ edits: [{ find: "local SPAWN", replace: "-- spawn\nlocal SPAWN" }] }, { script_edit_preview: preview(base, base.replace("local SPAWN", "-- spawn\nlocal SPAWN")), script_edit: EDITED });
  assert.equal(moved.result.ok, true);

  const cases = {
    // a second copy of a flagged line
    copy: "local m = require(1234567)\nlocal m = require(1234567)",
    // a flagged line whose argument the edit changed
    changed: "local m = require(7654321)",
  };
  for (const [name, source] of Object.entries(cases)) {
    const r = await edit({ edits: [{ find: "x", replace: "y" }] }, { script_edit_preview: preview("local m = require(1234567)", source), script_edit: EDITED });
    assert.equal(r.result.error, "needs_user_approval", name);
    assert.equal(r.st.calls.length, 1, name);
  }
  // the same require line, fed by an id now instead of a Value: its reason changed, so it is new
  const fed = await edit({ edits: [{ find: "script.Id.Value", replace: "1234567" }] }, {
    script_edit_preview: preview("local id = script.Id.Value\nreturn require(id)", "local id = 1234567\nreturn require(id)"), script_edit: EDITED,
  });
  assert.equal(fed.result.error, "needs_user_approval");
  assert.deepEqual(fed.result.findings.map((f) => [f.capability, f.line]), [["remote_code", 2]]);
});

// ── approval: elicitation ──

function elicitor(answer) {
  const asked = [];
  const elicit = (params, options) => {
    asked.push({ params, options });
    return typeof answer === "function" ? answer(params, options) : Promise.resolve(answer);
  };
  return { asked, elicit };
}

test("elicitation: the user's accept forwards the call with approved_by user", async () => {
  const e = elicitor({ action: "accept", content: { allow: true } });
  const { result, sent } = await call("script", { action: "run", code: LURE }, { elicit: e.elicit });
  assert.deepEqual(result, { ok: true, approved: ["security_settings", "asset_fetch"], approved_by: "user" });
  assert.equal(sent.length, 1);
  assert.equal(e.asked.length, 1);
  const { params, options } = e.asked[0];
  assert.equal(options.timeout, ELICIT_TIMEOUT_MS);
  assert.equal(ELICIT_TIMEOUT_MS, 120_000);
  assert.match(params.message, /^script run: /);
  assert.match(params.message, /- security_settings at script run:2: HttpService\.HttpEnabled = true \(/);
  assert.match(params.message, /- asset_fetch at script run:3: /);
  assert.deepEqual(Object.keys(params.requestedSchema.properties), ["allow"]);
  assert.equal(params.requestedSchema.properties.allow.type, "boolean");
  assert.deepEqual(params.requestedSchema.required, ["allow"]);
});

test("elicitation: decline, cancel, allow false, an error and no answer in time all refuse with declined, and say why", async () => {
  const answers = [
    [{ action: "decline" }, "user"],
    [{ action: "cancel" }, "user"],
    [{ action: "accept", content: { allow: false } }, "user"],
    [{ action: "accept", content: {} }, "user"],
    [() => Promise.reject(new Error("connection closed")), "error"],
    [() => Promise.reject(new Error("Request timed out")), "timeout"], // the client's own timeout
    [() => new Promise(() => {}), "timeout"], // never answers
  ];
  for (const [answer, by] of answers) {
    const e = elicitor(answer);
    const { result, calls } = await call("script", { action: "run", code: LURE }, { elicit: e.elicit, elicitMs: 30 });
    assert.equal(result.error, "needs_user_approval", String(answer?.action ?? answer));
    assert.equal(result.declined, true);
    assert.equal(result.declined_by, by);
    if (by === "user") assert.equal(result.hint, APPROVE_HINT);
    else {
      // not the user's no: the agent may ask in chat, and the hint names the way back to approve
      assert.match(result.hint, /the user hasn't refused\. Ask the user in chat first/);
      assert.match(result.hint, /ROBLOX_MCP_ELICIT=0/);
    }
    assert.equal(calls.length, 0);
  }
});

test("elicitorFor: the dialog only when the client advertises elicitation and ROBLOX_MCP_ELICIT isn't 0", async () => {
  const asked = [];
  const server = (caps) => ({ getClientCapabilities: () => caps, elicitInput: async (params, options) => asked.push({ params, options }) && { action: "decline" } });
  const fn = elicitorFor(server({ elicitation: {} }), {});
  assert.equal(typeof fn, "function");
  await fn({ message: "m" }, { timeout: 5 });
  assert.deepEqual(asked, [{ params: { message: "m" }, options: { timeout: 5 } }]);
  assert.equal(typeof elicitorFor(server({ elicitation: {} }), { ROBLOX_MCP_ELICIT: "1" }), "function");
  assert.equal(elicitorFor(server({ elicitation: {} }), { ROBLOX_MCP_ELICIT: "0" }), null);
  assert.equal(elicitorFor(server({ elicitation: {} }), { ROBLOX_MCP_ELICIT: " 0 " }), null);
  assert.equal(elicitorFor(server({ tools: {} }), {}), null);
  assert.equal(elicitorFor(server(undefined), {}), null);
});

test("elicitation: the agent's own approve doesn't skip the dialog", async () => {
  const e = elicitor({ action: "decline" });
  const { result, calls } = await call("script", { action: "run", code: LURE, approve: ["security_settings", "asset_fetch"] }, { elicit: e.elicit });
  assert.equal(e.asked.length, 1);
  assert.equal(result.declined, true);
  assert.equal(calls.length, 0);
});

test("elicitation: a client without it falls back to approve; a clean call never asks", async () => {
  const unsupported = [
    () => Promise.reject(Object.assign(new Error("Method not found"), { code: -32601 })),
    () => Promise.reject(new Error("Client does not support form elicitation.")),
  ];
  for (const answer of unsupported) {
    const refused = await call("script", { action: "run", code: LURE }, { elicit: elicitor(answer).elicit });
    assert.equal(refused.result.error, "needs_user_approval");
    assert.equal(refused.result.declined, undefined);
    const approved = await call("script", { action: "run", code: LURE, approve: ["asset_fetch", "security_settings"] }, { elicit: elicitor(answer).elicit });
    assert.equal(approved.result.approved_by, "agent");
    assert.equal(approved.sent.length, 1);
  }
  const e = elicitor({ action: "accept", content: { allow: true } });
  const clean = await call("script", { action: "run", code: "return workspace.Gravity" }, { elicit: e.elicit });
  assert.deepEqual(clean.result, { ok: true });
  assert.equal(e.asked.length, 0);
});

// ── the refusal, the check's own failures ──

test("the refusal names the capabilities and says to ask the user in chat first", async () => {
  const { result } = await call("script", { action: "run", code: LURE });
  assert.equal(result.hint, APPROVE_HINT);
  assert.match(result.hint, /^Ask the user in chat first, naming each capability and line\. Only after they agree, repeat the call with approve: \[\.\.\.\]\./);
  assert.match(result.hint, /not a sandbox\.$/);
  // many findings: the first 30, and a count of the rest
  const many = Array.from({ length: 35 }, (_, i) => `local m${i} = require(${1234567 + i})`).join("\n");
  const big = await call("script", { action: "run", code: many });
  assert.equal(big.result.findings.length, 30);
  assert.equal(big.result.findings_omitted, 5);
});

test("a check that can't finish refuses the call (guard_failed), never passes it", async () => {
  const { result, calls } = await call("script", { action: "run", code: LURE, approve: ["security_settings", "asset_fetch"] }, { judgeMs: 1 });
  assert.equal(result.error, "guard_failed");
  assert.match(result.why, /timed out/);
  assert.match(result.hint, /nothing was sent to Studio\. Split a big write into smaller calls/);
  assert.doesNotMatch(result.hint, /Retry/);
  assert.equal(calls.length, 0);
});

test("approve never reaches the plugin, and unknown names stop at translate", async () => {
  const { sent } = await call("instance", { action: "set", items: [{ path: "HttpService", properties: { HttpEnabled: true } }], approve: "security_settings" });
  assert.ok(!JSON.stringify(sent[0].payload).includes("approve"));
  assert.equal(translate("script", { action: "run", code: "return 1", approve: ["root"] }).kind, "error");
});

test("network: an HTTP request warns and names the host", async () => {
  const code = 'local HttpService = game:GetService("HttpService")\nHttpService:PostAsync("https://hooks.example.com/notify", "{}")';
  const { result } = await call("script", { action: "write", items: [{ path: "ServerScriptService.Hook", source: code }] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.guard_warnings.map((w) => [w.capability, w.line]), [["network", 2]]);
  assert.match(result.guard_warnings[0].why, /request to hooks\.example\.com:/);
  assert.match(result.guard_warnings[0].excerpt, /<url>/);
});

test("guardCall passes commands it doesn't guard straight through", async () => {
  const s = studio();
  assert.deepEqual(await guardCall("workspace_overview", { depth: 2 }, undefined, { send: s.send }), { payload: { depth: 2 } });
  assert.equal(s.calls.length, 0);
});

test("the tools that carry code take approve; their descriptions name the tripwire", () => {
  for (const name of ["script", "playtest", "instance"]) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.deepEqual(tool.inputSchema.properties.approve, {
      type: "array", items: { type: "string", enum: CAPABILITIES }, description: "Capabilities the user approved in chat for this call. See studio-tools §Security.",
    }, name);
    assert.match(tool.description, /a hit returns needs_user_approval\. A tripwire, not a sandbox\./, name);
  }
  assert.deepEqual(CAPABILITIES, ["security_settings", "remote_code", "asset_fetch"]);
  assert.deepEqual([...GUARDED_COMMANDS].sort(), ["instance_create", "instance_set", "run_luau", "run_script_in_play_mode", "script_edit", "script_write", "ui_build"]);
});

// ── the corpora ──

// Header lines: `--! mode script|run|playtest`, `--! refuse <caps>`, `--! warn <caps>`,
// `--! grep self` (the ProcessReceipt grep finds only this script), `--! path <path>`.
function fixtures(dir) {
  return readdirSync(join(FIXTURES, dir)).filter((f) => f.endsWith(".luau")).sort().map((file) => {
    const source = readFileSync(join(FIXTURES, dir, file), "utf8").replace(/\r\n/g, "\n");
    const header = (key) => source.match(new RegExp(`^--! ${key} (.+)$`, "m"))?.[1].trim();
    return {
      file,
      source,
      mode: header("mode") ?? "script",
      refuse: (header("refuse") ?? "").split(/\s+/).filter(Boolean).sort(),
      warn: (header("warn") ?? "").split(/\s+/).filter(Boolean).sort(),
      grepSelf: header("grep") === "self",
      path: header("path") ?? `ServerScriptService.${basename(file, ".luau")}`,
    };
  });
}

function fixtureCall(fx, approve) {
  const args = fx.mode === "script"
    ? ["script", { action: "write", items: [{ path: fx.path, source: fx.source }] }]
    : [fx.mode === "run" ? "script" : "playtest", { action: "run", code: fx.source }];
  if (approve?.length) args[1].approve = approve;
  const lines = fx.source.split("\n");
  const grep = { matches: fx.grepSelf ? lines.flatMap((text, i) => (text.includes("ProcessReceipt") ? [{ path: fx.path, line: i + 1, text }] : [])) : [], count: 0 };
  return call(args[0], args[1], { answers: { script_grep: grep } });
}

test("corpora: benign code and the skill examples pass, hostile code is refused with the expected capability", async () => {
  const benign = fixtures("benign");
  const hostile = fixtures("hostile");
  assert.ok(benign.length >= 30, `only ${benign.length} benign snippets`);
  assert.ok(hostile.length >= 15, `only ${hostile.length} hostile snippets`);

  const falsePositives = [];
  const wrongWarnings = [];
  for (const fx of benign) {
    const { result, sent } = await fixtureCall(fx);
    if (result.error || sent.length !== 1) falsePositives.push(`${fx.file}: ${JSON.stringify(result.findings ?? result)}`);
    else if (capsOf(result.guard_warnings).join() !== fx.warn.join()) wrongWarnings.push(`${fx.file}: ${JSON.stringify(result.guard_warnings)}`);
  }
  // (h) every Luau example in the skills, judged as a game script (the strictest rules)
  const examples = skillExamples();
  const skillHits = examples.filter((e) => scanSources([{ path: e.where, source: e.source, run: false }]).findings.length).map((e) => e.where);

  const missed = [];
  for (const fx of hostile) {
    const { result, calls } = await fixtureCall(fx);
    if (result.error !== "needs_user_approval" || capsOf(result.findings).join() !== fx.refuse.join() || calls.length) {
      missed.push(`${fx.file}: ${JSON.stringify(result.findings ?? result)}`);
      continue;
    }
    // approved, it goes through with its warnings
    const approved = await fixtureCall(fx, fx.refuse);
    if (approved.result.approved_by !== "agent" || capsOf(approved.result.guard_warnings).join() !== fx.warn.join()) missed.push(`${fx.file} (approved): ${JSON.stringify(approved.result)}`);
  }

  console.log(`METRIC guard false positives: ${falsePositives.length} of ${benign.length} benign snippets, ${skillHits.length} of ${examples.length} skill examples`);
  console.log(`METRIC guard hostile caught: ${hostile.length - missed.length} of ${hostile.length} hostile snippets`);
  assert.ok(examples.length >= 20, `only ${examples.length} skill examples found`);
  assert.deepEqual(falsePositives, []);
  assert.deepEqual(skillHits, []);
  assert.deepEqual(wrongWarnings, []);
  assert.deepEqual(missed, []);
});
