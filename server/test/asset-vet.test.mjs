// asset insert / asset scan orchestration (lib/asset-vet.mjs) against a fake
// Studio: what is judged, when an asset leaves quarantine, and how failures
// fail closed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_FINDINGS, runAssetInsert, runAssetScan } from "../lib/asset-vet.mjs";

const script = (i, source, extra = {}) => ({ i, parent_i: 1, class: "Script", name: `S${i}`, source, attributes: { MCP_ScriptId: i }, ...extra });
const model = { i: 1, class: "Model", name: "Kit", base: "ServerStorage.Quarantine_5" };

// A fake Studio: answers asset_insert with `insert`, records every call.
function studio(insert, { release = (p) => ({ ok: true, roots: [`${p.parent ?? p.container}.Kit`], released: !!p.parent }), collect } = {}) {
  const calls = [];
  const send = async (command, payload) => {
    calls.push({ command, payload });
    if (command === "asset_insert") return insert;
    if (command === "asset_release") return release(payload);
    if (command === "asset_collect") return collect(payload);
    return { error: `unexpected ${command}` };
  };
  return { send, calls };
}

const quarantined = (nodes, extra = {}) => ({
  ok: true, asset_id: 5, via: "GetObjects", owned: false, scripts: "keep", placed: "quarantine",
  container: "ServerStorage.Quarantine_5", target: "Workspace", token: "T", inserted: ["ServerStorage.Quarantine_5.Kit"],
  release: true, collect: { root: "ServerStorage.Quarantine_5", nodes }, ...extra,
});

test("keep on an unowned asset: a clean verdict releases it to its parent", async () => {
  const s = studio(quarantined([model, script(2, "print('hi')\n")]));
  const r = await runAssetInsert({ asset_id: 5, parent: "Workspace", scripts: "keep" }, s);
  assert.equal(r.verdict, "clean");
  assert.equal(r.released, true);
  assert.equal(r.placed, "target");
  assert.equal(r.error, undefined);
  assert.deepEqual(s.calls.map((c) => c.command), ["asset_insert", "asset_release"]);
  assert.deepEqual(s.calls[0].payload, { assetId: 5, parent: "Workspace", scripts: "keep" });
  assert.deepEqual(s.calls[1].payload, { container: "ServerStorage.Quarantine_5", token: "T", verdict: "clean", parent: "Workspace" });
  assert.ok(!("collect" in r) && !("token" in r) && !("release" in r), "internal fields stay out of the result");
});

test("keep on an unowned asset: a high or critical finding keeps it in quarantine, and the call errors", async () => {
  for (const [source, verdict] of [["local id = 1234567\nrequire(id)\n", "reject"], ["local x = loadstring('return 1')\n", "review"]]) {
    const s = studio(quarantined([model, script(2, source)]));
    const r = await runAssetInsert({ asset_id: 5, parent: "Workspace", scripts: "keep" }, s);
    assert.equal(r.verdict, verdict);
    assert.match(r.error, /kept in quarantine at ServerStorage\.Quarantine_5/);
    assert.equal(r.released, undefined);
    assert.deepEqual(s.calls[1].payload, { container: "ServerStorage.Quarantine_5", token: "T", verdict }, "verdict stamped, no parent");
    const f = r.findings[0];
    assert.equal(f.script_id, 2);
    assert.equal(f.path, "ServerStorage.Quarantine_5.Kit.S2");
  }
});

test("allow_live releases despite findings, and says so", async () => {
  const s = studio(quarantined([model, script(2, "local x = loadstring('return 1')\n")]));
  const r = await runAssetInsert({ asset_id: 5, scripts: "keep", allow_live: true }, s);
  assert.equal(r.released, true);
  assert.match(r.warning, /released with a review verdict because allow_live was set/);
  assert.equal(s.calls[1].payload.parent, "Workspace");
});

test("a missing or failed collect is a reject, and nothing is released", async () => {
  for (const collect of [undefined, { nodes: "nope" }]) {
    const s = studio(quarantined([], { collect }));
    const r = await runAssetInsert({ asset_id: 5, scripts: "keep" }, s);
    assert.equal(r.verdict, "reject");
    assert.equal(r.failed, "collect_failed");
    assert.match(r.error, /kept in quarantine/);
  }
  const big = studio(quarantined([model], { collect: { nodes: [model], too_large_to_vet: true } }));
  const r = await runAssetInsert({ asset_id: 5, scripts: "keep" }, big);
  assert.equal(r.verdict, "reject");
  assert.equal(r.too_large_to_vet, true);
  assert.equal(big.calls[1].payload.parent, undefined);
});

test("strip and quarantine stamp the verdict where the asset already is", async () => {
  const strip = {
    ok: true, asset_id: 5, via: "GetObjects", owned: false, scripts: "strip", placed: "target", container: "Workspace", target: "Workspace",
    token: "T", inserted: ["Workspace.Kit"], release: false, removed: { Script: 1 },
    collect: { root: "Workspace", nodes: [{ ...model, base: "Workspace" }, script(2, "require(1234567)\n")] },
  };
  const s = studio(strip);
  const r = await runAssetInsert({ asset_id: 5 }, s);
  assert.equal(r.verdict, "reject", "the stripped scripts are still judged");
  assert.equal(r.findings[0].rule, "remote_require");
  assert.equal(r.error, undefined, "strip already removed them: not an error");
  assert.deepEqual(r.removed, { Script: 1 });
  assert.deepEqual(s.calls[1].payload, { container: "Workspace", token: "T", verdict: "reject" });
  assert.deepEqual(s.calls[0].payload, { assetId: 5, parent: "Workspace" }, "no scripts: the plugin picks the default");
});

test("an insert that placed nothing, or failed before placing, sends no release", async () => {
  const none = studio({ ok: true, placed: "none", token: "T", release: false, collect: { nodes: [script(1, "print(1)")] }, note: "nothing was inserted" });
  const r = await runAssetInsert({ asset_id: 5 }, none);
  assert.equal(r.placed, "none");
  assert.deepEqual(none.calls.map((c) => c.command), ["asset_insert"]);
  const failed = studio({ error: "couldn't load asset 5", placed: "none" });
  assert.deepEqual(await runAssetInsert({ asset_id: 5 }, failed), { error: "couldn't load asset 5", placed: "none" });
  assert.equal(failed.calls.length, 1);
});

test("an insert error that may come after placing (timeout, unencodable result, crash) is a reject with a cleanup warning", async () => {
  for (const reply of [
    { error: "result could not be encoded", code: "UNENCODABLE_RESULT" },
    { error: "Studio did not answer in 90 s", code: "TIMEOUT" },
    { error: "handler crashed: attempt to index nil" },
    null,
  ]) {
    const s = studio(reply);
    const r = await runAssetInsert({ asset_id: 5, scripts: "keep" }, s);
    assert.equal(r.verdict, "reject", JSON.stringify(reply));
    assert.equal(r.failed, "collect_failed");
    assert.match(r.error, /^asset insert: /);
    assert.match(r.warning, /VetVerdict "pending".*ServerStorage\.Quarantine_5/);
    assert.equal(r.released, undefined);
    assert.deepEqual(s.calls.map((c) => c.command), ["asset_insert"], "nothing is released");
  }
});

test("allow_live never releases a reject: a critical finding, a collect or judge that failed, or too large to vet", async () => {
  const cases = [
    [quarantined([model, script(2, "local id = 1234567\nrequire(id)\n")]), {}],
    [quarantined([], { collect: undefined }), {}],
    [quarantined([model], { collect: { nodes: [model], too_large_to_vet: true } }), {}],
    [quarantined([model, script(2, "print(1)\n")]), { judgeMs: 1 }],
  ];
  for (const [insert, opts] of cases) {
    const s = studio(insert);
    const r = await runAssetInsert({ asset_id: 5, scripts: "keep", allow_live: true }, { send: s.send, ...opts });
    assert.equal(r.verdict, "reject");
    assert.notEqual(r.released, true);
    assert.equal(s.calls[1].payload.parent, undefined, "no parent: it stays in quarantine");
    assert.match(r.error, /allow_live can't release a reject/);
  }
});

test("kept in quarantine: the error says edits there are not judged again", async () => {
  const review = await runAssetInsert({ asset_id: 5, scripts: "keep" }, studio(quarantined([model, script(2, "local x = loadstring('return 1')\n")])));
  assert.match(review.error, /Edits made in quarantine are not judged again, so delete the quarantine folder and insert again with scripts: "strip", or with allow_live: true only if the user read these findings and accepts them\.$/);
  const reject = await runAssetInsert({ asset_id: 5, scripts: "keep" }, studio(quarantined([model, script(2, "require(1234567)\n")])));
  assert.match(reject.error, /insert again with scripts: "strip"\. allow_live can't release a reject\.$/);
});

test("the release moves the asset to the parent the agent gave, as given", async () => {
  const parent = 'Workspace["Map.v2"]';
  const s = studio(quarantined([model, script(2, "print('hi')\n")], { target: "Workspace.Map.v2" }));
  const r = await runAssetInsert({ asset_id: 5, parent, scripts: "keep" }, s);
  assert.equal(r.released, true);
  assert.equal(s.calls[0].payload.parent, parent);
  assert.equal(s.calls[1].payload.parent, parent, "not the plugin's full name, which would split at the dot");
  assert.equal(s.calls[1].payload.container, "ServerStorage.Quarantine_5");
  // an owned insert stamps the verdict under the agent's parent path too
  const owned = studio({ ...quarantined([{ ...model, base: parent }]), owned: true, placed: "target", container: "Workspace.Map.v2", release: false });
  await runAssetInsert({ asset_id: 5, parent }, owned);
  assert.deepEqual(owned.calls[1].payload, { container: parent, token: "T", verdict: "clean" });
});

test("a failed release leaves the asset in quarantine and says so", async () => {
  const s = studio(quarantined([model]), { release: () => ({ error: "Studio is busy" }) });
  const r = await runAssetInsert({ asset_id: 5, scripts: "keep" }, s);
  assert.match(r.warning, /the verdict wasn't stamped \(Studio is busy\)/);
  assert.match(r.error, /not released/);
});

test("uploads pass `uploaded` and their name through; a retry passes `retry`, never `uploaded`", async () => {
  const s = studio({ error: "x", placed: "none" });
  await runAssetInsert({ asset_id: 9, parent: "Workspace.Map", name: "Tree", uploaded: true }, s);
  assert.deepEqual(s.calls[0].payload, { assetId: 9, parent: "Workspace.Map", uploaded: true, name: "Tree" });
  const again = studio({ error: "x", placed: "none" });
  await runAssetInsert({ asset_id: 9, parent: "Workspace", name: "Tree", retry: true }, again);
  assert.deepEqual(again.calls[0].payload, { assetId: 9, parent: "Workspace", retry: true, name: "Tree" });
});

test("an uploaded (owned, keep) insert goes to its parent and has the verdict stamped there", async () => {
  const s = studio({
    ok: true, asset_id: 9, via: "LoadAsset", owned: true, scripts: "keep", placed: "target", container: "Workspace.Map", target: "Workspace.Map",
    token: "T", inserted: ["Workspace.Map.Tree"], release: false,
    collect: { root: "Workspace.Map", nodes: [{ i: 1, class: "Model", name: "Tree", base: "Workspace.Map" }, script(2, "local x = loadstring('return 1')\n")] },
  });
  const r = await runAssetInsert({ asset_id: 9, parent: "Workspace.Map", name: "Tree", uploaded: true }, s);
  assert.equal(r.verdict, "review");
  assert.equal(r.placed, "target");
  assert.equal(r.error, undefined, "an owned asset is not held back; the findings are reported");
  assert.deepEqual(r.inserted, ["Workspace.Map.Tree"]);
  assert.deepEqual(s.calls[1].payload, { container: "Workspace.Map", token: "T", verdict: "review" });
});

test("findings are capped, worst first", async () => {
  const lines = Array.from({ length: MAX_FINDINGS + 10 }, (_, k) => `local a${k} = string.char(65)`).join("\n");
  // a part, so the asset has something to see (no no_visual_parts) and every finding is the script's
  const part = { i: 3, parent_i: 1, class: "Part", name: "Base" };
  const s = studio(quarantined([model, script(2, `require(1234567)\n${lines}\n`), part]));
  const r = await runAssetInsert({ asset_id: 5, scripts: "keep" }, s);
  assert.equal(r.findings.length, MAX_FINDINGS);
  assert.equal(r.findings_omitted, 11);
  assert.equal(r.findings[0].severity, "critical");
});

test("scan judges one page and hands back the cursor; a clean page before the last is at most review", async () => {
  const pages = {
    1: { ok: true, root: "Workspace.Kit", total: 3, cursor: 3, mark: "{abc}_2", nodes: [{ i: 1, class: "Model", name: "Kit", base: "Workspace" }, { i: 2, parent_i: 1, class: "Script", name: "A", source: "print(1)" }] },
    3: { ok: true, root: "Workspace.Kit", total: 3, nodes: [{ i: 3, class: "Script", name: "B", base: "Workspace.Kit", source: "getfenv()['x']()" }] },
  };
  const s = studio(null, { collect: (p) => pages[p.cursor ?? 1] });
  const first = await runAssetScan({ path: "Workspace.Kit" }, s);
  assert.equal(first.verdict, "review", "the rest of the subtree is unread");
  assert.equal(first.page_verdict, "clean");
  assert.equal(first.complete, false);
  assert.equal(first.cursor, "3:{abc}_2");
  assert.match(first.note, /cursor "3:\{abc\}_2"/);
  const second = await runAssetScan({ path: "Workspace.Kit", cursor: first.cursor }, s);
  assert.equal(second.complete, true);
  assert.equal(second.page_verdict, undefined);
  assert.equal(second.verdict, "reject");
  assert.equal(second.findings[0].path, "Workspace.Kit.B");
  assert.deepEqual(s.calls.map((c) => c.payload), [{ path: "Workspace.Kit" }, { path: "Workspace.Kit", cursor: 3, mark: "{abc}_2" }]);
});

test("scan: a cursor this tool didn't return is a reject, and Studio is not called", async () => {
  for (const cursor of [3, "3", "abc", "3:", ":x", "-1:x"]) {
    const s = studio(null, { collect: () => assert.fail("collect must not run") });
    const r = await runAssetScan({ path: "Workspace.Kit", cursor }, s);
    assert.equal(r.verdict, "reject", String(cursor));
    assert.match(r.error, /^asset scan: cursor .* is not one this tool returned/);
    assert.equal(s.calls.length, 0);
  }
});

test("a scan on a plain path that matches several instances fails with the plugin's ambiguous_path and candidates", async () => {
  const candidates = [
    { path: "Workspace.Kit[1]", id: "#i1-3fa9c1", class: "Model", position: 1 },
    { path: "Workspace.Kit[2]", id: "#i2-3fa9c1", class: "Model", position: 2 },
  ];
  const collect = () => ({ error: "ambiguous_path: Workspace.Kit matches 2 instances", code: "ambiguous_path", candidates });
  const r = await runAssetScan({ path: "Workspace.Kit" }, studio(null, { collect }));
  assert.equal(r.verdict, "reject");
  assert.equal(r.code, "ambiguous_path");
  assert.deepEqual(r.candidates, candidates);
  // a failure without a code adds neither field
  const plain = await runAssetScan({ path: "X" }, studio(null, { collect: () => ({ error: "path not found: X" }) }));
  assert.equal("code" in plain || "candidates" in plain, false);
});

test("a failed scan collect is an error with a reject verdict", async () => {
  for (const collect of [() => ({ error: "path not found: X" }), () => null, () => ({ ok: true })]) {
    const r = await runAssetScan({ path: "X" }, studio(null, { collect }));
    assert.equal(r.verdict, "reject");
    assert.match(r.error, /^asset scan: /);
  }
});
