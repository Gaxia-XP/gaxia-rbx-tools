// script lint's remote rules (gameplay-01 Part A, lib/luau-lint.mjs). Every
// fixture under fixtures/lint/ and every snippet here was written for these
// tests; the ids are fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_PAGES, RULES, WARNINGS_CAP, lintPlace, lintText, runScriptLint, writeWarnings,
} from "../lib/luau-lint.mjs";
import { runGuardedCall } from "../lib/script-guard.mjs";
import { translate } from "../lib/actions.mjs";
import { skillExamples } from "../../plugin/test/skill-examples.mjs";

const fixture = (name) => readFileSync(new URL(`./fixtures/lint/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const lineOf = (source, text) => {
  const i = source.split("\n").findIndex((l) => l.includes(text));
  assert.ok(i >= 0, `"${text}" not in the fixture`);
  return i + 1;
};
const server = (name, source = fixture(`${name}.server.luau`)) => ({ path: `ServerScriptService.${name}`, class: "Script", runs: "server", source });
const client = (name, source = fixture(`${name}.client.luau`)) => ({ path: `StarterPlayer.StarterPlayerScripts.${name}`, class: "LocalScript", runs: "client", source });
const remote = (path, cls = "RemoteEvent") => ({ path, class: cls });
const rulesOf = (r) => r.issues.map((i) => i.rule);
const SKILL = "skills/scripting §4";

// ── the rules as data ──

test("rules are data: R1-R9 in the remotes family, with the spec's severities", () => {
  assert.deepEqual(RULES.map((r) => [r.id, r.severity, r.confidence ?? null, r.family]), [
    ["R1", "medium", null, "remotes"], ["R2", "high", null, "remotes"], ["R3", "high", null, "remotes"],
    ["R4", "high", "heuristic", "remotes"], ["R5", "high", null, "remotes"], ["R6", "medium", "heuristic", "remotes"],
    ["R7", "high", null, "remotes"], ["R8", "medium", "heuristic", "remotes"], ["R9", "medium", null, "remotes"],
  ]);
  for (const r of RULES) {
    assert.equal(typeof r.test, "function");
    assert.match(r.hint, new RegExp(`^${r.id}: `), r.id);
    assert.ok(r.hint.includes(SKILL), `${r.id} points at the skill`);
  }
});

// ── one positive fixture per rule ──

test("R1 and R2: a client count used as a loop count, unchecked", () => {
  const source = fixture("r1-r2-loop.server.luau");
  const r = lintPlace([server("r1-r2-loop", source)]);
  const line = lineOf(source, "for i = 1, count do");
  assert.deepEqual(r.issues.map((i) => [i.rule, i.severity, i.line]), [["R2", "high", line], ["R1", "medium", line]]);
  assert.equal(r.issues[0].snippet, "for i = 1, count do");
  assert.equal(r.found, "2 issues found");
});

test("R3: a client string as a key into the player's settings", () => {
  const source = fixture("r3-settings.server.luau");
  const r = lintPlace([server("r3-settings", source)]);
  assert.deepEqual(rulesOf(r), ["R3"]);
  const [i] = r.issues;
  assert.equal(i.line, lineOf(source, "profile.Settings[settingName] = enabled"));
  assert.equal(i.severity, "high");
  assert.equal(i.script, "ServerScriptService.r3-settings");
  assert.ok(i.hint.startsWith("R3: ") && i.hint.includes(`${SKILL} validated handler`), i.hint);
  assert.equal(i.confidence, undefined);
});

test("R4: flinging a target the client passed in, with no ownership, role or distance check", () => {
  const source = fixture("r4-fling.server.luau");
  const r = lintPlace([server("r4-fling", source)]);
  assert.deepEqual(r.issues.map((i) => [i.rule, i.confidence, i.line]), [["R4", "heuristic", lineOf(source, "root:ApplyImpulse")]]);
  // a distance check on the target clears it
  const near = source.replace("if root and root:IsA(\"BasePart\") then",
    "local mine = player.Character and player.Character:FindFirstChild(\"HumanoidRootPart\")\n\tif root and root:IsA(\"BasePart\") and mine and (root.Position - mine.Position).Magnitude < 10 then");
  assert.deepEqual(rulesOf(lintPlace([server("r4-fling", near)])), []);
});

test("R5: a client fires the grant remote from PromptProductPurchaseFinished", () => {
  const s = fixture("r5-purchase.server.luau");
  const c = fixture("r5-purchase.client.luau");
  const r = lintPlace([server("r5-purchase", s), client("r5-purchase", c), remote("ReplicatedStorage.Remotes.GrantCoins")]);
  const r5 = r.issues.filter((i) => i.rule === "R5");
  assert.equal(r5.length, 1);
  assert.equal(r5[0].script, "ServerScriptService.r5-purchase");
  assert.equal(r5[0].line, lineOf(s, "GrantCoins.OnServerEvent"));
  assert.deepEqual(r5[0].related, [{ script: "StarterPlayer.StarterPlayerScripts.r5-purchase", line: lineOf(c, "GrantCoins:FireServer()") }]);
  // the same fire outside a purchase handler is no R5
  const plain = c.replace("MarketplaceService.PromptProductPurchaseFinished", "workspace.ChildAdded");
  assert.ok(!rulesOf(lintPlace([server("r5-purchase", s), client("r5-purchase", plain)])).includes("R5"));
  // with no handler anywhere, the fire itself is the issue
  const alone = lintPlace([client("r5-purchase", c)]);
  assert.deepEqual(alone.issues.map((i) => [i.rule, i.script, i.line]), [["R5", "StarterPlayer.StarterPlayerScripts.r5-purchase", lineOf(c, "GrantCoins:FireServer()")]]);
});

test("R6: a reward handler with no per-player cooldown; a cooldown table clears it", () => {
  const source = fixture("r6-grant.server.luau");
  const r = lintPlace([server("r6-grant", source)]);
  assert.deepEqual(r.issues.map((i) => [i.rule, i.severity, i.confidence, i.line]), [["R6", "medium", "heuristic", lineOf(source, "gems.Value += 10")]]);
  const limited = source.replace("ClaimReward.OnServerEvent:Connect(function(player)",
    "local claimed: { [Player]: number } = {}\nClaimReward.OnServerEvent:Connect(function(player)\n\tif claimed[player] and os.clock() - claimed[player] < 60 then\n\t\treturn\n\tend\n\tclaimed[player] = os.clock()");
  assert.deepEqual(rulesOf(lintPlace([server("r6-grant", limited)])), []);
});

test("R7: loadstring in a handler; require of a number, tonumber() or a client value; not a path", () => {
  const source = fixture("r7-loadstring.server.luau");
  assert.deepEqual(lintPlace([server("r7-loadstring", source)]).issues.map((i) => [i.rule, i.line]), [["R7", lineOf(source, "loadstring(command)")]]);
  const requires = [
    "local R = game:GetService(\"ReplicatedStorage\").Remotes.Load",
    "R.OnServerEvent:Connect(function(player, name)",
    "\tlocal a = require(123456)",
    "\tlocal b = require(tonumber(name))",
    "\tlocal c = require(name)",
    "\tlocal d = require(script.Parent.Util)",
    "end)",
  ].join("\n");
  assert.deepEqual(lintText(requires, "S").filter((i) => i.rule === "R7").map((i) => i.line), [3, 4, 5]);
});

test("R8: a stat remote whose role check is only in the client", () => {
  const s = fixture("r8-admin.server.luau");
  const c = fixture("r8-admin.client.luau");
  const r = lintPlace([server("r8-admin", s), client("r8-admin", c)]);
  assert.deepEqual(r.issues.map((i) => [i.rule, i.severity, i.confidence, i.line]), [["R8", "medium", "heuristic", lineOf(s, "SetStat.OnServerEvent")]]);
  assert.deepEqual(r.issues[0].related, [{ script: "StarterPlayer.StarterPlayerScripts.r8-admin", line: lineOf(c, "SetStat:FireServer") }]);
  // the same role check in the server handler clears it
  const checked = s.replace("\tif typeof(statName) ~= \"string\"", "\tif not table.find(ADMIN_IDS, player.UserId) then\n\t\treturn\n\tend\n\tif typeof(statName) ~= \"string\"")
    .replace("local STATS =", "local ADMIN_IDS = { 123456 }\nlocal STATS =");
  assert.deepEqual(rulesOf(lintPlace([server("r8-admin", checked), client("r8-admin", c)])), []);
});

test("R9: the server calls InvokeClient; a client script doesn't", () => {
  const source = fixture("r9-invoke.server.luau");
  assert.deepEqual(lintPlace([server("r9-invoke", source)]).issues.map((i) => [i.rule, i.severity, i.line]), [["R9", "medium", lineOf(source, ":InvokeClient(")]]);
  assert.deepEqual(lintPlace([client("r9-invoke", source)]).issues, []);
});

// ── exploits the first rules missed (each snippet written for this test) ──

const HEAD = [
  "local ReplicatedStorage = game:GetService(\"ReplicatedStorage\")",
  "local Remotes = ReplicatedStorage.Remotes",
  "local Template = ReplicatedStorage.Template",
  "local Data = {}",
  "local Profiles = {}",
  "local lastUse = {}",
].join("\n");
const COOLDOWN = "\tif lastUse[player] and os.clock() - lastUse[player] < 1 then return end\n\tlastUse[player] = os.clock()";
const onEvent = (params, ...body) => `${HEAD}\nRemotes.Thing.OnServerEvent:Connect(function(player, ${params})\n${body.join("\n")}\nend)`;
const LOOP = "\tfor i = 1, n do Template:Clone().Parent = workspace end";

test("missed exploits: values passed on through copies, conversions and helpers are still tracked", () => {
  const cases = [
    ["tonumber(x) or 1 as a loop count", onEvent("count", COOLDOWN, "\tlocal n = tonumber(count) or 1", LOOP), ["R2"]],
    ["math.floor(x) as a loop count", onEvent("count", COOLDOWN, "\tlocal n = math.floor(count)", LOOP), ["R2"]],
    ["a plain copy", onEvent("count", COOLDOWN, "\tlocal n = count", LOOP), ["R1", "R2"]],
    ["arithmetic into a stat", onEvent("a", COOLDOWN, "\tlocal b = a * 2", "\tplayer.leaderstats.Coins.Value += b"), ["R1", "R2"]],
    ["tostring(x) as a data key", onEvent("key", "\tlocal k = tostring(key)", "\tData[player][k] = true"), ["R3"]],
    ["a built key", onEvent("key", "\tlocal k = \"U_\" .. key", "\tData[player][k] = true"), ["R3"]],
    ["string.lower(x) into leaderstats", onEvent("statName", "\tlocal name = string.lower(statName)", "\tlocal stat = player.leaderstats:FindFirstChild(name)", "\tstat.Value = 0"), ["R3"]],
    ["local key, amount = ...", onEvent("...", COOLDOWN, "\tlocal key, amount = ...", "\tif typeof(key) ~= \"string\" or typeof(amount) ~= \"number\" then return end", "\tData[player].Coins += amount"), ["R2"]],
    ["a value set straight into a stat", onEvent("amount", "\tplayer.leaderstats.Coins.Value = amount"), ["R1", "R2"]],
  ];
  for (const [what, source, rules] of cases) assert.deepEqual(rulesOf(lintPlace([server("s", source)])).sort(), rules, what);
  // the copy's line itself is no issue; its use is
  const copy = cases[2][1];
  const at = lineOf(copy, "for i = 1, n do");
  assert.deepEqual(lintPlace([server("s", copy)]).issues.map((i) => i.line), [at, at]);
});

test("missed exploits: handlers as function values, field functions and forwarders are linted", () => {
  const body = [COOLDOWN, LOOP].join("\n");
  const shapes = {
    "OnServerInvoke = function": `${HEAD}\nRemotes.Thing.OnServerInvoke = function(player, n)\n${body}\nend`,
    "local f = function": `${HEAD}\nlocal onThing = function(player, n)\n${body}\nend\nRemotes.Thing.OnServerEvent:Connect(onThing)`,
    "Connect(T.f)": `${HEAD}\nlocal Handlers = {}\nfunction Handlers.onThing(player, n)\n${body}\nend\nRemotes.Thing.OnServerEvent:Connect(Handlers.onThing)`,
    "function(...) f(...) end": `${HEAD}\nlocal function onThing(player, n)\n${body}\nend\nRemotes.Thing.OnServerEvent:Connect(function(...) onThing(...) end)`,
    "function(p, n) T:f(p, n) end": `${HEAD}\nlocal Svc = {}\nfunction Svc:onThing(player, n)\n${body}\nend\nRemotes.Thing.OnServerEvent:Connect(function(player, n) Svc:onThing(player, n) end)`,
  };
  for (const [what, source] of Object.entries(shapes)) {
    const r = lintPlace([server("s", source)]);
    assert.deepEqual(rulesOf(r).sort(), ["R1", "R2"], what);
    assert.equal(r.handlers[0].note, undefined, what);
    assert.equal(r.handlers[0].issue_count, 2, what);
  }
  // SetAttribute, TakeDamage and a grant call in an OnServerInvoke = function handler
  for (const sink of ["player:SetAttribute(\"Coins\", count)", "player.Character.Humanoid:TakeDamage(count)", "GiveCoins(player, count)"]) {
    const source = `${HEAD}\nRemotes.Thing.OnServerInvoke = function(player, count)\n${COOLDOWN}\n\t${sink}\nend`;
    assert.ok(rulesOf(lintPlace([server("s", source)])).includes("R2"), sink);
  }
});

test("missed exploits: a helper's name isn't a check; its body is", () => {
  const helper = (fn, cond) => `${HEAD}\n${fn}\nRemotes.Thing.OnServerEvent:Connect(function(player, n)\n${COOLDOWN}\n\tif not ${cond} then return end\n\tplayer.leaderstats.Coins.Value += n\nend)`;
  assert.deepEqual(rulesOf(lintPlace([server("s", helper("local function isNumber(x) return typeof(x) == \"number\" end", "isNumber(n)"))])), ["R2"]);
  assert.deepEqual(rulesOf(lintPlace([server("s", helper("local function checkType(x, t) return typeof(x) == t end", "checkType(n, \"number\")"))])), ["R2"]);
  assert.deepEqual(rulesOf(lintPlace([server("s", helper("local function validate(x) return true end", "validate(n)"))])).sort(), ["R1", "R2"]);
  // a body that types and bounds it clears both, whatever the helper is called
  const ok = "local function f(x)\n\tif typeof(x) ~= \"number\" then return false end\n\tif x < 1 then return false end\n\treturn x <= 100\nend";
  assert.deepEqual(rulesOf(lintPlace([server("s", helper(ok, "f(n)"))])), []);
});

test("missed exploits: deny-lists, one-sided bounds, defaults and look-alike ownership checks", () => {
  const typed = "\tif typeof(key) ~= \"string\" or typeof(value) ~= \"boolean\" then return end";
  const item = ["\tif typeof(item) ~= \"string\" then return end", "\tlocal data = Data[player]"];
  const buy = ["\tdata.Coins -= price", "\tdata.Items[item] = true"];
  const cases = [
    ["a deny-list lookup", `local BLOCKED = { Admin = true }\n${onEvent("key, value", typed, "\tif BLOCKED[key] then return end", "\tProfiles[player].Settings[key] = value")}`, ["R3"]],
    ["a deny-list table.find", `local BLOCKED = { "Admin" }\n${onEvent("key, value", typed, "\tif table.find(BLOCKED, key) then return end", "\tProfiles[player].Settings[key] = value")}`, ["R3"]],
    ["a lower bound only", onEvent("amount", COOLDOWN, "\tif typeof(amount) ~= \"number\" or amount < 0 then return end", "\tplayer.leaderstats.Coins.Value += amount"), ["R2"]],
    ["math.max only", onEvent("amount", COOLDOWN, "\tif typeof(amount) ~= \"number\" then return end", "\tplayer.leaderstats.Coins.Value += math.max(amount, 0)"), ["R2"]],
    ["amount > 0 around it", onEvent("amount", COOLDOWN, "\tif typeof(amount) ~= \"number\" then return end", "\tif amount > 0 then Data[player].Coins += amount end"), ["R2"]],
    ["both bounds, in an elseif exit", onEvent("amount", COOLDOWN, "\tif typeof(amount) ~= \"number\" then return elseif amount < 1 or amount > 10 then return end", "\tData[player].Coins += amount"), []],
    ["a price lookup with a default", `local Prices = { Sword = 10 }\n${onEvent("item", COOLDOWN, ...item, "\tlocal price = Prices[item] or 0", "\tif data.Coins < price then return end", ...buy)}`, ["R3"]],
    ["the same price lookup, nil-checked", `local Prices = { Sword = 10 }\n${onEvent("item", COOLDOWN, ...item, "\tlocal price = Prices[item]", "\tif not price or data.Coins < price then return end", ...buy)}`, []],
    ["a self-target check", onEvent("target", "\tif typeof(target) ~= \"Instance\" or not target:IsA(\"Player\") then return end", "\tif target == player then return end", "\ttarget.Character.Humanoid.Health = 0"), ["R4"]],
    ["IsDescendantOf(workspace)", onEvent("part", "\tif typeof(part) ~= \"Instance\" or not part:IsDescendantOf(workspace) then return end", "\tpart:Destroy()"), ["R4"]],
    ["an owner-ish string", onEvent("part", "\tif typeof(part) ~= \"Instance\" then return end", "\tif part.Name == \"Owner sign\" then return end", "\tpart:Destroy()"), ["R4"]],
    ["the part's owner is the player", onEvent("part", "\tif typeof(part) ~= \"Instance\" then return end", "\tif part:GetAttribute(\"Owner\") ~= player.UserId then return end", "\tpart:Destroy()"), []],
    ["a target handed to a module", `local Fling = require(ReplicatedStorage.Fling)\n${onEvent("target", "\tif typeof(target) ~= \"Instance\" or not target:IsA(\"Player\") then return end", "\tFling.Push(target.Character)")}`, ["R4"]],
  ];
  for (const [what, source, rules] of cases) assert.deepEqual(rulesOf(lintPlace([server("s", source)])).sort(), rules, what);
});

test("missed exploits: purchase fires through a module helper, a second hop or a signal held in a local", () => {
  const grant = server("grant", `${HEAD}\nRemotes.GrantCoins.OnServerEvent:Connect(function(player)\n\tplayer.leaderstats.Coins.Value += 100\nend)`);
  const top = "local MarketplaceService = game:GetService(\"MarketplaceService\")\nlocal Remotes = game:GetService(\"ReplicatedStorage\"):WaitForChild(\"Remotes\")";
  const clients = {
    "a module-table helper": `${top}\nlocal Shop = {}\nfunction Shop.reward() Remotes.GrantCoins:FireServer() end\nMarketplaceService.PromptProductPurchaseFinished:Connect(function(u, id, bought) if bought then Shop.reward() end end)`,
    "a second hop": `${top}\nlocal function fire() Remotes.GrantCoins:FireServer() end\nlocal function onDone() fire() end\nMarketplaceService.PromptProductPurchaseFinished:Connect(onDone)`,
    "a signal in a local": `${top}\nlocal finished = MarketplaceService.PromptProductPurchaseFinished\nfinished:Connect(function() Remotes.GrantCoins:FireServer() end)`,
  };
  for (const [what, source] of Object.entries(clients)) {
    const r = lintPlace([grant, client("c", source)]);
    assert.deepEqual(r.issues.filter((i) => i.rule === "R5").map((i) => i.script), ["ServerScriptService.grant"], what);
  }
});

test("missed exploits (low): a while-loop count, code run through a helper; an allow-listed server module is fine", () => {
  const loop = onEvent("n", COOLDOWN, "\tlocal i = 0", "\twhile i < n do", "\t\ti += 1", "\t\tTemplate:Clone().Parent = workspace", "\tend");
  assert.deepEqual(rulesOf(lintPlace([server("s", loop)])), ["R2"]);
  const run = `local function run(src) return loadstring(src) end\n${onEvent("code", "\trun(code)()")}`;
  assert.ok(rulesOf(lintPlace([server("s", run)])).includes("R7"));
  const picked = `local ServerStorage = game:GetService("ServerStorage")\nlocal ABILITIES = { Fire = true }\n${onEvent("abilityName", "\tif typeof(abilityName) ~= \"string\" or not ABILITIES[abilityName] then return end", "\trequire(ServerStorage.Abilities[abilityName]).run(player)")}`;
  assert.deepEqual(rulesOf(lintPlace([server("s", picked)])), []);
});

// ── the false-positive bar ──

test("the false-positive bar: validated handlers lint with 0 issues", () => {
  const cases = ["ok-typeof", "ok-allowlist", "ok-clamp", "ok-validator", "ok-schema", "ok-upgrade"];
  for (const name of cases) {
    const r = lintPlace([server(name)]);
    assert.deepEqual(r.issues, [], `${name}: ${JSON.stringify(r.issues)}`);
    assert.equal(r.found, "0 issues found", name);
    assert.equal(r.handlers.length, 1, name);
    assert.equal(r.handlers[0].issue_count, 0, name);
  }
});

test("the false-positive bar, continued: combat reach checks, guard shapes, look-alike grants, server role checks", () => {
  const places = {
    "ok-combat": [server("ok-combat")],
    "ok-guards": [server("ok-guards")],
    "ok-grants": [server("ok-grants")],
    "ok-roles": [server("ok-roles"), client("ok-roles")],
  };
  for (const [name, nodes] of Object.entries(places)) {
    const r = lintPlace(nodes);
    assert.deepEqual(r.issues, [], `${name}: ${JSON.stringify(r.issues)}`);
    assert.ok(r.handlers.length >= 4, name);
    assert.ok(r.handlers.every((h) => h.issue_count === 0 && !h.note), name);
    for (const n of nodes) assert.deepEqual(writeWarnings([{ path: n.path, source: n.source, type: n.class }]), [], `${name}: no write warning`);
  }
  // a game pass fire whose handler grants without checking: R5 says to check the pass, not ProcessReceipt
  const pass = lintPlace([
    server("pass", "local Remotes = game:GetService(\"ReplicatedStorage\").Remotes\nRemotes.GivePass.OnServerEvent:Connect(function(player)\n\tplayer:SetAttribute(\"Sword\", true)\nend)"),
    client("pass", "local Remotes = game:GetService(\"ReplicatedStorage\"):WaitForChild(\"Remotes\")\ngame:GetService(\"MarketplaceService\").PromptGamePassPurchaseFinished:Connect(function(p, id, bought)\n\tRemotes.GivePass:FireServer()\nend)"),
  ]);
  assert.deepEqual(rulesOf(pass), ["R5"]);
  assert.match(pass.issues[0].hint, /^R5: .*game pass.*UserOwnsGamePassAsync/);
  assert.doesNotMatch(pass.issues[0].hint, /ProcessReceipt/);
  // R8 needs a handler that does something: a module call made for its effect counts, a read-only answer doesn't
  const gate = "local Remotes = game:GetService(\"ReplicatedStorage\"):WaitForChild(\"Remotes\")\nlocal DEVS = { 123456 }\nif table.find(DEVS, game:GetService(\"Players\").LocalPlayer.UserId) then\n\tRemotes.ResetStats:FireServer(\"Someone\")\n\tprint(Remotes.GetStats:InvokeServer())\nend";
  const handlers = "local Remotes = game:GetService(\"ReplicatedStorage\").Remotes\nlocal Stats = require(game:GetService(\"ServerScriptService\").Stats)\nRemotes.ResetStats.OnServerEvent:Connect(function(player, name)\n\tif typeof(name) ~= \"string\" then return end\n\tStats.Reset(name)\nend)\nRemotes.GetStats.OnServerInvoke = function(player)\n\treturn Stats.GetAll()\nend";
  const r8 = lintPlace([server("stats", handlers), client("stats", gate)]);
  assert.deepEqual(r8.issues.map((i) => [i.rule, i.line]), [["R8", lineOf(handlers, "ResetStats.OnServerEvent")]]);
});

test("every OnServerEvent / OnServerInvoke example in skills/ lints with 0 high", () => {
  const examples = skillExamples().filter((e) => /OnServer(?:Event|Invoke)/.test(e.source));
  assert.ok(examples.length >= 1, "the scripting skill's validated handler is an example");
  for (const e of examples) {
    const r = lintPlace([{ path: "ServerScriptService.Example", class: "Script", runs: "server", source: e.source }]);
    assert.equal(r.summary.high, 0, `${e.where}: ${JSON.stringify(r.issues)}`);
    assert.ok(r.summary.handlers >= 1, e.where);
  }
  // the worked example in §4 lints clean
  const worked = examples.find((e) => e.where.startsWith("skills/scripting/SKILL.md"));
  assert.ok(worked);
  assert.deepEqual(lintPlace([{ path: "ServerScriptService.PotionShop", class: "Script", runs: "server", source: worked.source }]).issues, []);
});

// ── output, suppression, discovery ──

test("the result: N issues found (never safe), snippets of at most 80 chars, high first, summary counts", () => {
  const long = `local R = game:GetService("ReplicatedStorage").Remotes.Set\nR.OnServerEvent:Connect(function(player, key)\n\tplayer.leaderstats[key].Value = 1 -- ${"x".repeat(120)}\nend)`;
  const r = lintPlace([server("r1-r2-loop"), server("r9-invoke"), server("long", long), remote("ReplicatedStorage.Remotes.SpawnCrates")]);
  assert.match(r.found, /^\d+ issues? found$/);
  assert.equal(r.found, `${r.issues.length} issues found`);
  assert.doesNotMatch(JSON.stringify(r), /\b(?:safe|secure)\b/i);
  for (const i of r.issues) assert.ok(i.snippet.length <= 80, i.snippet);
  const ranks = r.issues.map((i) => ({ high: 0, medium: 1, low: 2 })[i.severity]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  assert.deepEqual(Object.keys(r.summary).sort(), ["handlers", "high", "low", "medium", "scripts_scanned", "skipped", "suppressed", "truncated"]);
  assert.equal(r.summary.scripts_scanned, 3);
  assert.equal(r.summary.high, r.issues.filter((i) => i.severity === "high").length);
  // filters and caps
  const high = lintPlace([server("r1-r2-loop"), server("r9-invoke")], { min_severity: "high" });
  assert.deepEqual(rulesOf(high), ["R2"]);
  const capped = lintPlace([server("r1-r2-loop"), server("r9-invoke")], { max_issues: 1 });
  assert.equal(capped.issues.length, 1);
  assert.equal(capped.issues_omitted, 2);
  assert.equal(capped.found, "3 issues found");
});

test("lint-allow on the issue's line or the handler's first line drops that rule there, counted", () => {
  const r = lintPlace([server("suppressed")]);
  assert.deepEqual(r.issues, []);
  assert.equal(r.summary.suppressed, 1);
  const source = fixture("r3-settings.server.luau");
  const onHandler = source.replace("ChangeSetting.OnServerEvent:Connect(function(player, settingName, enabled)", "ChangeSetting.OnServerEvent:Connect(function(player, settingName, enabled) -- lint-allow R3");
  const h = lintPlace([server("r3", onHandler)]);
  assert.deepEqual(h.issues, []);
  assert.equal(h.summary.suppressed, 1);
  // another rule's id suppresses nothing
  const other = lintPlace([server("r3", source.replace("= enabled", "= enabled -- lint-allow R1"))]);
  assert.deepEqual(rulesOf(other), ["R3"]);
  assert.equal(other.summary.suppressed, 0);
});

test("lint-allow: ids in a reason suppress nothing; a comment on a named handler's binding line covers only that line", () => {
  const reason = onEvent("n", COOLDOWN, "\tfor i = 1, n do -- lint-allow R3 because the R2 check is elsewhere", "\t\tTemplate:Clone().Parent = workspace", "\tend");
  const r = lintPlace([server("s", reason)]);
  assert.deepEqual(rulesOf(r).sort(), ["R1", "R2"]);
  assert.equal(r.summary.suppressed, 0);
  const binding = `${HEAD}\nlocal function onThing(player, n)\n${COOLDOWN}\n${LOOP}\nend\nRemotes.Thing.OnServerEvent:Connect(onThing) -- lint-allow R2 R1`;
  assert.deepEqual(rulesOf(lintPlace([server("s", binding)])).sort(), ["R1", "R2"]);
  // on the function's first line it suppresses both
  const first = binding.replace("local function onThing(player, n)", "local function onThing(player, n) -- lint-allow R2, R1");
  assert.equal(lintPlace([server("s", first)]).summary.suppressed, 2);
});

test("scripts with the same path stay apart: ordinals, and each handler counts only its own issues", () => {
  const bad = fixture("r3-settings.server.luau");
  const good = fixture("ok-allowlist.server.luau");
  const gun = (source, ordinal) => ({ path: "Workspace.Gun.Server", class: "Script", runs: "server", source, ...(ordinal ? { ordinal } : {}) });
  // two Tools named Gun: the plugin can't number them (different parents), so the feed order does
  const r = lintPlace([gun(bad), gun(good)]);
  assert.deepEqual(r.issues.map((i) => [i.script, i.ordinal, i.rule]), [["Workspace.Gun.Server", 1, "R3"]]);
  assert.deepEqual(r.handlers.map((h) => [h.ordinal, h.issue_count]), [[1, 1], [2, 0]]);
  // the plugin's ordinals are kept when they tell the scripts apart
  const kept = lintPlace([gun(good, 1), gun(bad, 2)]);
  assert.deepEqual(kept.issues.map((i) => i.ordinal), [2]);
  assert.deepEqual(kept.handlers.map((h) => [h.ordinal, h.issue_count]), [[1, 0], [2, 1]]);
  // a unique path gets no ordinal
  assert.equal(lintPlace([gun(bad)]).issues[0].ordinal, undefined);
  // an issue on a named handler's binding line counts for that handler
  const s = `${HEAD}\nlocal function onGrant(player)\n\tplayer.leaderstats.Coins.Value += 100\nend\nRemotes.GrantCoins.OnServerEvent:Connect(onGrant)`;
  const c = "local Remotes = game:GetService(\"ReplicatedStorage\"):WaitForChild(\"Remotes\")\ngame:GetService(\"MarketplaceService\").PromptProductPurchaseFinished:Connect(function() Remotes.GrantCoins:FireServer() end)";
  const named = lintPlace([server("s", s), client("c", c)]);
  assert.deepEqual(rulesOf(named).sort(), ["R5", "R6"]);
  assert.equal(named.handlers[0].issue_count, 2);
});

test("handlers wired through named local functions, OnServerInvoke = fn and UnreliableRemoteEvent are found", () => {
  const source = fixture("named-handler.server.luau");
  const r = lintPlace([server("named-handler", source), remote("ReplicatedStorage.Remotes.Equip", "UnreliableRemoteEvent"), remote("ReplicatedStorage.Remotes.GetLevel", "RemoteFunction")]);
  assert.deepEqual(r.handlers.map((h) => [h.remote, h.kind, h.line, h.params]), [
    ["ReplicatedStorage.Remotes.Equip", "unreliable_event", lineOf(source, "Equip.OnServerEvent:Connect(onEquip)"), ["player", "petName"]],
    ["ReplicatedStorage.Remotes.GetLevel", "function", lineOf(source, "GetLevel.OnServerInvoke = getLevel"), ["player"]],
  ]);
  // the named function's body is linted (a type annotation is no check at run time)
  const key = lineOf(source, "data.Pets[petName] = true");
  assert.deepEqual(r.issues.map((i) => [i.rule, i.line]), [["R3", key], ["R1", key]]);
  assert.equal(r.handlers[0].issue_count, 2);
  assert.deepEqual(r.unresolved_remotes, []);
  // function Remote.OnServerInvoke(player, ...) is a handler too
  const method = "local R = game:GetService(\"ReplicatedStorage\").Remotes.Ask\nfunction R.OnServerInvoke(player, n)\n\tfor i = 1, n do end\nend";
  assert.deepEqual(lintText(method, "S").map((i) => i.rule).sort(), ["R1", "R2"]);
});

test("unresolved_remotes: every remote with no handler found, the ones only the server fires too", () => {
  const handled = "local Remotes = game:GetService(\"ReplicatedStorage\"):WaitForChild(\"Remotes\")\nRemotes.Buy.OnServerEvent:Connect(function(player) end)\nRemotes.Notify:FireAllClients(\"hi\")";
  const nodes = [
    server("main", handled),
    remote("ReplicatedStorage.Remotes.Buy"), remote("ReplicatedStorage.Remotes.Notify"),
    remote("ReplicatedStorage.Remotes.Orphan"), remote("ReplicatedStorage.Knit.Services.ShopService.RF.Buy", "RemoteFunction"),
  ];
  assert.deepEqual(lintPlace(nodes).unresolved_remotes, ["ReplicatedStorage.Remotes.Notify", "ReplicatedStorage.Remotes.Orphan", "ReplicatedStorage.Knit.Services.ShopService.RF.Buy"]);
  // a loop over a folder's children handles every remote in it
  const loop = "local Folder = game:GetService(\"ReplicatedStorage\").Admin\nfor _, r in Folder:GetChildren() do\n\tr.OnServerEvent:Connect(function(player) end)\nend";
  assert.deepEqual(lintPlace([server("loop", loop), remote("ReplicatedStorage.Admin.Kick"), remote("ReplicatedStorage.Admin.Ban")]).unresolved_remotes, []);
});

test("lintText runs the single-file rules only; writeWarnings keeps the high ones as strings", () => {
  const c = fixture("r5-purchase.client.luau");
  assert.deepEqual(lintText(c, "C", { runs: "client" }), []);
  const w = writeWarnings([{ path: "ServerScriptService.Settings", source: fixture("r3-settings.server.luau") }, { path: "ServerScriptService.Loop", source: fixture("r1-r2-loop.server.luau") }]);
  assert.deepEqual(w.map((x) => x.text), [
    `ServerScriptService.Settings R3 line 16: client string indexes player data without an allow-list (${SKILL})`,
    `ServerScriptService.Loop R2 line 17: a client number reaches a stat, attribute, loop or data write with no clamp or range check (${SKILL})`,
  ]);
  assert.deepEqual(writeWarnings([{ path: "S", source: fixture("r9-invoke.server.luau") }]), [], "R9 is medium");
});

// ── the write hook ──

function studio(answers = {}) {
  const calls = [];
  const send = async (command, payload) => {
    calls.push({ command, payload });
    const a = answers[command];
    return typeof a === "function" ? a(payload) : a ?? { ok: true };
  };
  return { calls, send };
}
async function call(args, answers) {
  const d = translate("script", args);
  assert.equal(d.kind, "plugin", d.error);
  const s = studio(answers);
  return runGuardedCall(d.command, d.payload, d.approve, { send: s.send, label: `script ${args.action}` });
}

test("script write of the R3 fixture returns a warning containing R3, after the plugin's own", async () => {
  const path = "ServerScriptService.Settings";
  const source = fixture("r3-settings.server.luau");
  const result = await call({ action: "write", items: [{ path, source }] }, {
    script_write: { ok: true, written: [{ path, hash: "0a1b2c3d" }], warnings: [`${path}: a placement note`] },
  });
  assert.equal(result.ok, true);
  assert.equal(result.warnings[0], `${path}: a placement note`);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[1], /^ServerScriptService\.Settings R3 line 16: /);
  // the plugin's own warnings stay whole; lint fills what's left of the plugin's 30 and counts the rest
  const own = Array.from({ length: WARNINGS_CAP }, (_, k) => `w${k}`);
  const full = await call({ action: "write", items: [{ path, source }] }, { script_write: { ok: true, written: [{ path }], warnings: own } });
  assert.deepEqual(full.warnings, own);
  assert.equal(full.warnings_omitted, 1);
  const over = await call({ action: "write", items: [{ path, source }] }, { script_write: { ok: true, written: [{ path }], warnings: [...own, "w30"] } });
  assert.equal(over.warnings.length, WARNINGS_CAP + 1, "the plugin's own warnings are never trimmed");
  assert.equal(over.warnings_omitted, 1);
  const room = await call({ action: "write", items: [{ path, source }] }, { script_write: { ok: true, written: [{ path }], warnings: own.slice(1) } });
  assert.equal(room.warnings.length, WARNINGS_CAP);
  assert.match(room.warnings[WARNINGS_CAP - 1], / R3 line 16: /);
  assert.equal(room.warnings_omitted, undefined);
  // an item that wasn't written gets no lint warning; a clean one none at all
  const failed = await call({ action: "write", items: [{ path, source }] }, { script_write: { ok: false, written: [], errors: [{ index: 1, error: "parent not found" }] } });
  assert.equal(failed.warnings, undefined);
  const clean = await call({ action: "write", items: [{ path, source: fixture("ok-allowlist.server.luau") }] }, { script_write: { ok: true, written: [{ path }] } });
  assert.equal(clean.warnings, undefined);
});

test("a write by #id or [n] is linted under the path the plugin resolves it to (one resolve_paths call)", async () => {
  const source = fixture("r3-settings.server.luau");
  const canonical = { "#i7-3fa9c1": "ServerScriptService.Settings", "#i8-3fa9c1": "StarterPlayer.StarterPlayerScripts.Settings" };
  const resolve_paths = (p) => ({ resolved: p.paths.map((x) => (canonical[x] ? { path: canonical[x], id: "i7-3fa9c1" } : { path: x, error: "not found", code: "not_found" })) });
  const calls = [];
  const answers = (written) => ({
    resolve_paths: (p) => (calls.push(p.paths), resolve_paths(p)),
    script_write: { ok: false, written, errors: [{ index: 2, error: "parent not found" }] },
  });
  // a partly failed write: the item the plugin lists as written gets its warning, under that path
  const r = await call({ action: "write", items: [{ path: "#i7-3fa9c1", source }, { path: "ServerScriptService.Other", source }] }, answers([{ path: "ServerScriptService.Settings", hash: "0a1b2c3d" }]));
  assert.deepEqual(r.warnings?.map((w) => w.slice(0, 41)), ["ServerScriptService.Settings R3 line 16: "]);
  assert.deepEqual(calls, [["#i7-3fa9c1"]]);
  // with no type given, a script the id names under a client container is linted as client code: no server-handler rule
  const client = await call({ action: "write", items: [{ path: "#i8-3fa9c1", source }] }, { resolve_paths, script_write: { ok: true, written: [{ path: "StarterPlayer.StarterPlayerScripts.Settings" }] } });
  assert.equal(client.warnings, undefined);
});

test("script edit warnings come from the dry run's post-edit source", async () => {
  const before = fixture("ok-allowlist.server.luau");
  const after = fixture("r3-settings.server.luau");
  const preview = { dry_run: true, path: "ServerScriptService.Settings", source: after, base: before, base_hash: "0a1b2c3d" };
  const result = await call({ action: "edit", path: "ServerScriptService.Settings", edits: [{ find: "a", replace: "b" }] }, {
    script_edit_preview: preview,
    script_edit: { ok: true, path: "ServerScriptService.Settings", hash: "e40c292c", warnings: ["ServerScriptService.Settings line 3: wait() is deprecated; use task.wait()"] },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, [
    "ServerScriptService.Settings line 3: wait() is deprecated; use task.wait()",
    `ServerScriptService.Settings R3 line 16: client string indexes player data without an allow-list (${SKILL})`,
  ]);
  // the edit's text decides: a clean result text gives none, a refused edit none
  const fixed = await call({ action: "edit", path: "ServerScriptService.Settings", edits: [{ find: "a", replace: "b" }] }, {
    script_edit_preview: { ...preview, source: before, base: after }, script_edit: { ok: true, path: "ServerScriptService.Settings" },
  });
  assert.equal(fixed.warnings, undefined);
  const refused = await call({ action: "edit", path: "ServerScriptService.Settings", edits: [{ find: "a", replace: "b" }] }, {
    script_edit_preview: preview, script_edit: { error: "source_conflict", path: "ServerScriptService.Settings" },
  });
  assert.equal(refused.warnings, undefined);
});

test("a write's lint runs in its own worker: when it times out the write goes through without lint warnings", async () => {
  const path = "ServerScriptService.Settings";
  const d = translate("script", { action: "write", items: [{ path, source: fixture("r3-settings.server.luau") }] });
  const s = studio({ script_write: { ok: true, written: [{ path }], warnings: ["a placement note"] } });
  const r = await runGuardedCall(d.command, d.payload, d.approve, { send: s.send, label: "script write", lintMs: 1 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings, ["a placement note"]);
  assert.ok(s.calls.some((c) => c.command === "script_write"), "the write was sent");
});

test("a fan-out write gets the lint warnings on each Studio's result", async () => {
  const path = "ServerScriptService.Settings";
  const d = translate("script", { action: "write", items: [{ path, source: fixture("r3-settings.server.luau") }] });
  const fanout = {
    fanout: true, ok: 1, failed: 1,
    results: [
      { studioId: "a", label: "A", result: { ok: true, written: [{ path }], warnings: ["own"] } },
      { studioId: "b", label: "B", result: { error: "Studio is busy" } },
    ],
  };
  const s = studio({ script_write: fanout });
  const r = await runGuardedCall(d.command, d.payload, d.approve, { send: s.send, label: "script write" });
  assert.equal(r.warnings, undefined);
  assert.equal(r.results[0].result.warnings[0], "own");
  assert.match(r.results[0].result.warnings[1], /^ServerScriptService\.Settings R3 line 16: /);
  assert.equal(r.results[1].result.warnings, undefined);
});

// ── the paged feed ──

const page = (nodes, cursor = null, total = 100) => ({ ok: true, scripts_only: true, nodes, total, cursor, mark: cursor ? `m${cursor}` : undefined });

test("the feed pages through one Studio and stops at 20 pages with truncated", async () => {
  const sent = [];
  const send = async (command, payload) => {
    sent.push({ command, payload });
    const n = sent.length;
    return page([server(`s${n}`, `print(${n})`)], n + 1, 5000);
  };
  const r = await runScriptLint({}, { send });
  assert.equal(MAX_PAGES, 20);
  assert.equal(sent.length, 20);
  assert.ok(sent.every((s) => s.command === "asset_collect" && s.payload.scripts_only === true));
  assert.deepEqual(sent[0].payload, { scripts_only: true });
  assert.deepEqual(sent[1].payload, { scripts_only: true, cursor: 2, mark: "m2" });
  assert.equal(r.summary.truncated, true);
  assert.equal(r.summary.scripts_scanned, 20);
  assert.match(r.note, /stopped after 20 pages \(20 of 5000 scripts and remotes\)/);
});

test("the feed joins its pages into one place, and reports what it couldn't read", async () => {
  const pages = [
    page([server("r5-purchase"), { path: "ServerScriptService.Huge", class: "Script", runs: "server", source_unreadable: true, truncated: true }], 3, 4),
    page([client("r5-purchase"), remote("ReplicatedStorage.Remotes.GrantCoins")], null, 4),
  ];
  const sent = [];
  const r = await runScriptLint({ paths: ["ServerScriptService", "StarterPlayer"] }, {
    send: async (command, payload) => {
      sent.push(payload);
      return pages[sent.length - 1];
    },
  });
  assert.deepEqual(sent[0], { scripts_only: true, roots: ["ServerScriptService", "StarterPlayer"] });
  assert.ok(rulesOf(r).includes("R5"), "a handler on page 1 meets its purchase fire on page 2");
  assert.equal(r.summary.truncated, false);
  assert.equal(r.summary.skipped, 1);
  assert.deepEqual(r.skipped, [{ script: "ServerScriptService.Huge", reason: "unreadable" }]);
  assert.match(r.note, /1 script couldn't be read in full/);
  // scope is one root
  const one = [];
  await runScriptLint({ scope: "Workspace.Kit" }, { send: async (c, p) => (one.push(p), page([], null, 0)) });
  assert.deepEqual(one[0], { scripts_only: true, roots: ["Workspace.Kit"] });
});

test("a failed or outdated feed is an error, never an empty result", async () => {
  const failed = await runScriptLint({}, { send: async () => ({ error: "the cursor doesn't match" }) });
  assert.match(failed.error, /^script lint: the cursor doesn't match/);
  assert.equal(failed.issues, undefined);
  // a plugin from before scripts_only reads the feed as a plain collect, which asks for a path
  const old = await runScriptLint({}, { send: async () => ({ error: "path is required: a service or an instance, not the whole game" }) });
  assert.equal(old.error, "script lint: path is required: a service or an instance, not the whole game");
  assert.match(old.hint, /predates script lint.*update it \(roblox-mcp:setup\)/);
  const scoped = await runScriptLint({ scope: "ServerScriptService" }, { send: async () => ({ error: "path is required: a service or an instance, not the whole game" }) });
  assert.match(scoped.hint, /predates script lint/);
  for (const error of ["path not found: nil", "unknown command: asset_collect"]) {
    assert.match((await runScriptLint({}, { send: async () => ({ error }) })).hint, /predates script lint/, error);
  }
  // the plugin's own hint comes through on another error
  const busy = await runScriptLint({}, { send: async () => ({ error: "Studio is busy", hint: "Try again in a moment." }) });
  assert.equal(busy.hint, "Try again in a moment.");
  const none = await runScriptLint({}, { send: async () => null });
  assert.match(none.error, /no script data/);
  const plain = await runScriptLint({}, { send: async () => ({ ok: true, root: "Workspace", nodes: [], total: 0 }) });
  assert.match(plain.hint, /predates script lint/);
  // a scope that doesn't resolve is an error; one of two paths missing is a note
  const gone = await runScriptLint({ scope: "Workspace.Nope" }, { send: async () => ({ ...page([], null, 0), missing: ["Workspace.Nope"] }) });
  assert.equal(gone.error, "script lint: not found: Workspace.Nope");
  const half = await runScriptLint({ paths: ["Workspace.Nope", "ServerScriptService"] }, { send: async () => ({ ...page([server("r3-settings")], null, 1), missing: ["Workspace.Nope"] }) });
  assert.deepEqual(rulesOf(half), ["R3"]);
  assert.deepEqual(half.missing, ["Workspace.Nope"]);
  assert.match(half.note, /1 path didn't resolve/);
});
