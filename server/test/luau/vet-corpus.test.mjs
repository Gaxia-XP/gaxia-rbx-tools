// The vetting engine on synthetic fixtures (test/fixtures/vet, written from
// scratch). A .luau fixture's header says what it must produce:
//   --! expect rule@line ...   exactly these lines for each named rule
//   --! absent rule ...        none of these rules
//   --! clean                  no critical or high finding
// <rule>.luau is the plain form of a rule, <rule>.evade.luau a disguised one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { JUDGE_TIMEOUT_MS, RULES, RULE_IDS, excerptOf, judge, judgeBudgetMs, judgeSource, judgeSync, tokenize, verdictOf } from "../../lib/luau/vet.mjs";

const DIR = new URL("../fixtures/vet/", import.meta.url);
const lf = (s) => s.replace(/\r\n/g, "\n");
const crlf = (s) => lf(s).replace(/\n/g, "\r\n");

function header(text) {
  const expect = new Map();
  const absent = [];
  let clean = false;
  for (const line of lf(text).split("\n")) {
    if (!line.startsWith("--!")) break;
    const [kw, ...rest] = line.slice(3).trim().split(/\s+/);
    if (kw === "expect") {
      for (const r of rest) {
        const [rule, at] = r.split("@");
        if (!expect.has(rule)) expect.set(rule, []);
        expect.get(rule).push(Number(at));
      }
    } else if (kw === "absent") absent.push(...rest);
    else if (kw === "clean") clean = true;
  }
  return { expect, absent, clean };
}

const scriptNodes = (name, source) => [{ i: 1, class: "Script", name, source }];
const linesOf = (result, rule) => result.findings.filter((f) => f.rule === rule).map((f) => f.line).sort((a, b) => a - b);
const rulesOf = (result) => new Set(result.findings.map((f) => f.rule));
const serious = (result) => result.findings.filter((f) => f.severity === "critical" || f.severity === "high");

function checkScript(name, text) {
  const h = header(text);
  for (const [variant, source] of [["LF", lf(text)], ["CRLF", crlf(text)]]) {
    const r = judgeSync(scriptNodes(name, source));
    for (const [rule, lines] of h.expect) {
      assert.ok(RULE_IDS.has(rule), `${name}: unknown rule ${rule}`);
      assert.deepEqual(linesOf(r, rule), [...lines].sort((a, b) => a - b), `${name} (${variant}): ${rule} lines`);
    }
    for (const rule of h.absent) assert.deepEqual(linesOf(r, rule), [], `${name} (${variant}): ${rule} must not fire`);
    if (h.clean) assert.deepEqual(serious(r).map((f) => `${f.rule}@${f.line}`), [], `${name} (${variant}): benign code got a critical or high finding`);
    assert.ok(h.expect.size || h.clean || h.absent.length, `${name}: header says nothing`);
  }
}

// ── cases built in code: sizes that don't belong in a file ──

const PAD = 45;
const BUILT = [
  {
    rule: "long_line", variant: "positive",
    nodes: scriptNodes("Packed", `local t = {${"f(1), ".repeat(500)}}\nreturn t\n`),
    lines: { long_line: [1] },
  },
  {
    rule: "long_line", variant: "evasion",
    nodes: scriptNodes("Wide", `print("ok")${" ".repeat(3000)}require(1234567)\n`),
    lines: { long_line: [1], remote_require: [1] },
  },
  {
    rule: "blank_padding", variant: "positive",
    nodes: scriptNodes("Padded", `local a = 1\n${"\n".repeat(PAD)}require(1234567)\n`),
    lines: { blank_padding: [PAD + 2], remote_require: [PAD + 2] },
  },
  {
    rule: "blank_padding", variant: "evasion",
    nodes: scriptNodes("Padded", `local a = 1\n${"\t  \n".repeat(PAD)}-- nothing to see\nlocal x = getfenv()\n`),
    lines: { blank_padding: [PAD + 3], fenv: [PAD + 3] },
  },
];

const NODE_CASES = JSON.parse(readFileSync(new URL("nodes.json", DIR), "utf8")).cases;

// ── coverage ──

test("every rule has a positive fixture and an evasion variant", () => {
  const have = new Map();
  const add = (rule, variant) => {
    if (!have.has(rule)) have.set(rule, new Set());
    have.get(rule).add(variant);
  };
  for (const f of readdirSync(DIR)) {
    const m = /^([a-z_]+)(\.evade)?\.luau$/.exec(f);
    if (m && RULE_IDS.has(m[1])) add(m[1], m[2] ? "evasion" : "positive");
  }
  for (const c of [...NODE_CASES, ...BUILT]) if (c.rule) add(c.rule, c.variant);
  add("judge_timeout", "positive"); // tested below
  add("judge_timeout", "evasion");
  const missing = RULES.filter((r) => !have.get(r.id)?.has("positive") || !have.get(r.id)?.has("evasion")).map((r) => r.id);
  assert.deepEqual(missing, []);
});

// ── script fixtures (each one LF and CRLF) ──

for (const f of readdirSync(DIR).filter((x) => x.endsWith(".luau")).sort()) {
  test(`fixture ${f}`, () => checkScript(f, readFileSync(new URL(f, DIR), "utf8")));
}

for (const c of BUILT) {
  test(`built ${c.rule} ${c.variant}`, () => {
    const r = judgeSync(c.nodes);
    for (const [rule, lines] of Object.entries(c.lines)) assert.deepEqual(linesOf(r, rule), lines, rule);
  });
}

// ── node fixtures (strings, structure, capacity, placement) ──

for (const c of NODE_CASES) {
  test(`nodes: ${c.name ?? `${c.rule} ${c.variant}`}`, () => {
    const r = judgeSync("input" in c ? c.input : c.nodes);
    for (const e of c.expect) {
      const [rule, path] = e.split("@");
      assert.ok(RULE_IDS.has(rule), `unknown rule ${rule}`);
      const hits = r.findings.filter((f) => f.rule === rule && (path === undefined || f.path === path));
      assert.ok(hits.length, `${e} not found in ${JSON.stringify(r.findings.map((f) => `${f.rule}@${f.path}`))}`);
    }
    if (c.verdict) assert.equal(r.verdict, c.verdict);
  });
}

// ── the cases the spec names ──

test("a 0xFF byte next to require(<id>) is still caught", () => {
  // the collector escapes the byte as visible \xFF text and flags the node
  const source = "local a = 1\n\\xFF\\xFErequire(1234567)\\xFF\nreturn a\n";
  const r = judgeSync([{ i: 1, class: "Script", name: "Bytes", source, invalid_utf8: true }]);
  assert.deepEqual(linesOf(r, "remote_require"), [2]);
  assert.ok(rulesOf(r).has("invalid_utf8"));
  assert.equal(r.verdict, "reject");
});

test("padding up to the source cap followed by a payload gives at least review", () => {
  const CAP = 256 * 1024;
  // the collector cut the source at the cap, so the payload is gone: oversize_source
  const cut = { i: 1, class: "Script", name: "Pad", source: `local a = 1\n${"\n".repeat(CAP - 12)}`, source_truncated: true };
  const r = judgeSync([cut]);
  assert.ok(rulesOf(r).has("oversize_source"));
  assert.notEqual(r.verdict, "clean");
  // padding just under the cap: the payload is read
  const under = { i: 1, class: "Script", name: "Pad", source: `local a = 1\n${"\n".repeat(CAP - 100)}require(1234567)\n` };
  const r2 = judgeSync([under]);
  assert.deepEqual(linesOf(r2, "blank_padding"), [CAP - 100 + 2]);
  assert.equal(r2.verdict, "reject");
  // horizontal padding: one line of spaces with code at the end
  const wide = { i: 1, class: "Script", name: "Pad", source: `local a = 1 ${" ".repeat(CAP - 40)}require(1234567)` };
  const r3 = judgeSync([wide]);
  assert.ok(rulesOf(r3).has("long_line") && rulesOf(r3).has("remote_require"));
});

test("the tokenizer counts CRLF as one line break and spans long brackets and comments", () => {
  const toks = tokenize("a\r\nb = [==[x\r\n]]y]==]\r\n--[[c\r\nd]] e\r\nf\rg");
  const at = (v) => toks.find((t) => t.value === v || t.value.startsWith(v));
  assert.equal(at("a").line, 1);
  assert.equal(at("b").line, 2);
  const str = toks.find((t) => t.type === "string");
  assert.equal(str.line, 2);
  assert.equal(str.endLine, 3);
  const comment = toks.find((t) => t.type === "comment");
  assert.equal(comment.line, 4);
  assert.equal(at("e").line, 5);
  assert.equal(at("f").line, 6, "a lone CR is not a line break");
  assert.equal(at("g").line, 6);
});

test("the tokenizer keeps a backtick string open past \\z and an escaped line break, as Luau does", () => {
  // Luau's \z skips every space and line break after it, so line 2's backtick closes the
  // string and the rest of line 2 is code, not the start of a second string
  const names = (toks) => toks.filter((t) => t.type === "name").map((t) => `${t.value}@${t.line}`);
  const toks = tokenize('local _ = `\\z\n` local m = Instance.new("ModuleScript") m.Source = "return 1" return require(m)');
  assert.deepEqual(toks.filter((t) => t.type === "string").map((t) => [t.value, t.line, t.endLine]),
    [["`\\z\n`", 1, 2], ['"ModuleScript"', 2, 2], ['"return 1"', 2, 2]]);
  assert.deepEqual(names(toks), ["_@1", "m@2", "Instance@2", "new@2", "m@2", "Source@2", "require@2", "m@2"]);
  // spaces, tabs and CRLF breaks after \z are skipped too; a backslash before a CRLF break is one escape
  assert.deepEqual(names(tokenize("local _ = `\\z \t\r\n \r\n  ` x")), ["_@1", "x@3"]);
  assert.deepEqual(names(tokenize("local _ = `a\\\r\nb` x")), ["_@1", "x@2"]);
  // with no escape, a backtick string still ends at the line break
  assert.deepEqual(names(tokenize("local _ = `a\nx")), ["_@1", "x@2"]);
});

test("the tokenizer reads \\u{...} in a backtick string as one escape, not an expression part", () => {
  assert.deepEqual(tokenize("local s = `a\\u{41}{x}b`").map((t) => [t.type, t.value]),
    [["kw", "local"], ["name", "s"], ["op", "="], ["string", "`a\\u{41}{"], ["name", "x"], ["string", "}b`"]]);
});

test("a known framework id adds a tag and is still reported", () => {
  const r = judgeSync(scriptNodes("Loader", "local ok, m = pcall(require, 3239236979)\n"));
  const f = r.findings.find((x) => x.rule === "remote_require");
  assert.equal(f.known_framework, "HD Admin");
  assert.equal(f.severity, "critical");
  assert.equal(r.verdict, "reject");
});

test("findings carry the node, path, line and an excerpt of at most 80 UTF-8-safe characters", () => {
  const long = `local s = "${"\u{1F600}".repeat(120)}" require(1234567)`;
  const r = judgeSync([{ i: 7, class: "ModuleScript", name: "M", path: "Workspace.Kit.M", source: long, attributes: { MCP_ScriptId: 3 } }]);
  const f = r.findings.find((x) => x.rule === "remote_require");
  assert.equal(f.node, 7);
  assert.equal(f.path, "Workspace.Kit.M");
  assert.equal(f.line, 1);
  assert.equal(f.script_id, 3);
  assert.ok(Array.from(f.excerpt).length <= 80);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(f.excerpt), "no lone surrogate");
  assert.equal(excerptOf("see https://example.com/x now"), "see <url> now");
});

test("verdicts: critical or a failed collection rejects, high or a cut reviews", () => {
  assert.equal(verdictOf([]), "clean");
  assert.equal(verdictOf([{ severity: "low" }, { severity: "medium" }]), "clean");
  assert.equal(verdictOf([{ severity: "high" }]), "review");
  assert.equal(verdictOf([{ severity: "critical" }]), "reject");
  assert.equal(verdictOf([], { failed: "x" }), "reject");
  assert.equal(verdictOf([], { too_large_to_vet: true }), "reject");
  assert.equal(judgeSync([{ i: 1, class: "Folder", name: "F", truncated: true }]).verdict, "review");
  assert.equal(judgeSync([{ i: 1, class: "Folder", name: "F", invalid_utf8: true }]).verdict, "review");
});

test("judge runs in a worker and agrees with judgeSync", async () => {
  const nodes = scriptNodes("S", readFileSync(new URL("remote_require.luau", DIR), "utf8"));
  const r = await judge(nodes);
  assert.deepEqual(r, judgeSync(nodes));
  const s = await judgeSource("local x = loadstring('return 1')\n", "Workspace.Agent");
  assert.equal(s.mode, "source");
  assert.equal(s.findings.find((f) => f.rule === "loadstring").path, "Workspace.Agent");
});

test("a judge timeout gives reject (judge_timeout, positive and evasion)", async () => {
  const quick = await judge(scriptNodes("S", "print(1)\n"), { timeoutMs: 1 });
  assert.equal(quick.verdict, "reject");
  assert.equal(quick.failed, "judge_timeout");
  assert.ok(quick.findings.some((f) => f.rule === "judge_timeout"));
  // a heavy but valid asset under a small budget is rejected, never passed as clean
  const heavy = Array.from({ length: 40 }, (_, k) => ({ i: k + 1, class: "ModuleScript", name: `M${k}`, source: "local t = {}\n".repeat(4000) }));
  const slow = await judge(heavy, { timeoutMs: 5 });
  assert.equal(slow.verdict, "reject");
  assert.equal(slow.failed, "judge_timeout");
});

test("why says what was found: the url and where, the function a remote shares with the receipt, the require's binding", () => {
  const url = judgeSync([{ i: 1, class: "Script", name: "S", path: "Workspace.Kit.S", source: 'print(1)\nlocal api = "https://example.com/v1/data"\n' }]);
  const u = url.findings.find((f) => f.rule === "url");
  assert.equal(u.line, 2);
  assert.match(u.why, /^url embedded at Workspace\.Kit\.S:2$/);
  const paid = judgeSync(scriptNodes("Shop", readFileSync(new URL("remote_paid_grant.luau", DIR), "utf8")));
  assert.match(paid.findings.find((f) => f.rule === "remote_paid_grant").why, /calls grantCoins, which the ProcessReceipt callback also calls \(line 8\)/);
  const ind = judgeSync(scriptNodes("Loader", "local holder = script.ModuleId\nlocal id = holder.Value\nreturn require(id)\n"));
  const f = ind.findings.find((x) => x.rule === "indirect_require");
  assert.equal(f.line, 3);
  assert.match(f.why, /\(id = holder\.Value at line 2\)$/);
});

test("id_carrier: the insert's own stamp (SourceAssetId beside VetVerdict) is exempt; a lone SourceAssetId is not", () => {
  const stamped = judgeSync([{ i: 1, class: "Model", name: "Kit", attributes: { SourceAssetId: 12345678, SourceCreator: "x", VetVerdict: "clean" } }]);
  assert.ok(!rulesOf(stamped).has("id_carrier"));
  const lone = judgeSync([{ i: 1, class: "Model", name: "Kit", attributes: { SourceAssetId: 12345678 } }]);
  assert.ok(rulesOf(lone).has("id_carrier"));
  const other = judgeSync([{ i: 1, class: "Model", name: "Kit", attributes: { VetVerdict: "clean", PlaceId: 12345678 } }]);
  assert.ok(rulesOf(other).has("id_carrier"), "only SourceAssetId is exempt");
});

test("long_line: a long line of data constructors is not code; the same length of calls is", () => {
  const data = `local points = { ${Array.from({ length: 150 }, (_, k) => `Vector3.new(${k}, ${k * 2}.5, -${k})`).join(", ")} }\n`;
  assert.ok(data.length > 2500);
  assert.ok(!rulesOf(judgeSync(scriptNodes("Data", data))).has("long_line"));
  const nested = `local path = { ${Array.from({ length: 60 }, (_, k) => `CFrame.new(Vector3.new(${k}, 0, 0), Vector3.new(0, ${k}, 0))`).join(", ")} }\n`;
  assert.ok(nested.length > 2500);
  assert.ok(!rulesOf(judgeSync(scriptNodes("Path", nested))).has("long_line"), "nested constructors");
  const code = `local a = 1 ${"; print(a) ".repeat(300)}\n`;
  assert.ok(rulesOf(judgeSync(scriptNodes("Packed", code))).has("long_line"));
});

test("judgeBudgetMs: 5 s plus about 2 s per MB of nodes and source", () => {
  assert.equal(JUDGE_TIMEOUT_MS, 5000);
  const small = judgeBudgetMs(scriptNodes("S", "print(1)\n"));
  assert.ok(small >= 5000 && small < 5010, String(small));
  const mb = 1024 * 1024;
  const big = judgeBudgetMs(Array.from({ length: 6 }, (_, k) => ({ i: k + 1, class: "ModuleScript", name: `M${k}`, source: "x".repeat(mb) })));
  assert.ok(big >= 5000 + 12000 && big < 5000 + 12100, String(big));
});

test("collector failure modes reject", () => {
  for (const input of [null, undefined, "nonsense", { failed: "timeout" }, { failed: "UNENCODABLE_RESULT", nodes: [] }]) {
    assert.equal(judgeSync(input).verdict, "reject", JSON.stringify(input));
  }
});

test("core_name: a core instance's name away from where it lives is low; at its real place it is not flagged", () => {
  const away = [
    [{ i: 1, class: "Model", name: "Kit" }, { i: 2, parent_i: 1, class: "ModuleScript", name: "PlayerModule" }],
    [{ i: 1, base: "Workspace", class: "LocalScript", name: "ChatScript" }],
    [{ i: 1, base: "ReplicatedStorage", class: "Folder", name: "CoreGui" }],
    [{ i: 1, base: "StarterGui", class: "ScreenGui", name: "RobloxGui" }],
    [{ i: 1, base: "Workspace.StarterPlayer.StarterPlayerScripts", class: "ModuleScript", name: "PlayerModule" }],
  ];
  for (const nodes of away) {
    const hits = judgeSync(nodes).findings.filter((f) => f.rule === "core_name");
    assert.equal(hits.length, 1, JSON.stringify(nodes));
    assert.equal(hits[0].severity, "low");
    assert.equal(judgeSync(nodes).verdict, "clean", "low never changes the verdict");
  }
  const home = [
    [{ i: 1, base: "StarterPlayer.StarterPlayerScripts", class: "ModuleScript", name: "PlayerModule" }],
    [{ i: 1, base: "game.StarterPlayer.StarterPlayerScripts", class: "LocalScript", name: "ChatScript" }],
    [{ i: 1, base: "Players.Builder.PlayerScripts", class: "ModuleScript", name: "PlayerModule" }],
    [{ i: 1, base: "Chat", class: "LocalScript", name: "ChatScript" }],
    [{ i: 1, base: "", class: "CoreGui", name: "CoreGui" }],
    [{ i: 1, base: "CoreGui", class: "ScreenGui", name: "RobloxGui" }],
    [{ i: 1, class: "Model", name: "Kit" }, { i: 2, parent_i: 1, class: "ModuleScript", name: "PlayerModuleLoader" }],
  ];
  for (const nodes of home) assert.deepEqual(judgeSync(nodes).findings.filter((f) => f.rule === "core_name"), [], JSON.stringify(nodes));
});
