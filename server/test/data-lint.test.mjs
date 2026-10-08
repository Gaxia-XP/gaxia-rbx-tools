// script lint's receipt and data rules (gameplay-02 Part B, lib/luau-lint.mjs).
// Every fixture under fixtures/lint/ and every snippet here was written for
// these tests; the ids are fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DATA_RULES, RECEIPT_PARTIAL_NOTE, RECEIPT_SKILL, clientPath, lintPlace, lintText, receiptMapFor, runScriptLint, writeWarnings } from "../lib/luau-lint.mjs";
import { runGuardedCall } from "../lib/script-guard.mjs";
import { translate } from "../lib/actions.mjs";
import { skillExamples } from "../../plugin/test/skill-examples.mjs";

const fixture = (name) => readFileSync(new URL(`./fixtures/lint/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const lineOf = (source, text) => {
  const i = source.split("\n").findIndex((l) => l.includes(text));
  assert.ok(i >= 0, `"${text}" not in the fixture`);
  return i + 1;
};
const lastLineOf = (source, text) => source.split("\n").findLastIndex((l) => l.includes(text)) + 1;
const node = (path, cls, runs, source) => ({ path, class: cls, runs, source });
const server = (path, name) => node(path, "Script", "server", fixture(`${name}.server.luau`));
const client = (path, name) => node(path, "LocalScript", "client", fixture(`${name}.client.luau`));
const module = (path, name) => node(path, "ModuleScript", "module", fixture(`${name}.module.luau`));
const at = (r, rule) => r.issues.filter((i) => i.rule === rule).map((i) => [i.script, i.line, i.severity]);
const highOrMedium = (r) => r.issues.filter((i) => i.severity !== "low");
const ONLY = { rules: ["receipts", "data"] };

// ── the rules as data ──

test("rules are data: D1-D13 in the receipts and data families (no D5, no D12), with the spec's severities", () => {
  assert.deepEqual(DATA_RULES.map((r) => [r.id, r.severity, r.confidence ?? null, r.family]), [
    ["D1", "high", null, "receipts"], ["D2", "high", null, "receipts"], ["D3", "medium", "heuristic", "receipts"],
    ["D4", "high", null, "receipts"], ["D6", "medium", null, "data"], ["D7", "medium", "heuristic", "data"],
    ["D8", "high", null, "data"], ["D9", "medium", "heuristic", "data"], ["D10", "medium", null, "data"],
    ["D11", "low", "heuristic", "data"], ["D13", "high", null, "receipts"],
  ]);
  assert.equal(RECEIPT_SKILL, "skills/scripting §5");
  for (const r of DATA_RULES) {
    assert.equal(typeof r.test, "function");
    assert.match(r.hint, new RegExp(`^${r.id}: `), r.id);
    assert.ok(r.hint.includes(RECEIPT_SKILL), `${r.id} points at the skill`);
  }
});

// ── D1: one ProcessReceipt per place ──

test("D1: two server owners are high, each naming the other; a disabled template copy isn't high", () => {
  const shop = server("ServerScriptService.Shop", "d1-shop");
  const vip = server("ServerScriptService.VipShop", "d1-vip");
  const r = lintPlace([shop, vip], ONLY);
  const a = lineOf(shop.source, "MarketplaceService.ProcessReceipt =");
  const b = lineOf(vip.source, "MarketplaceService.ProcessReceipt =");
  assert.deepEqual(at(r, "D1"), [["ServerScriptService.Shop", a, "high"], ["ServerScriptService.VipShop", b, "high"]]);
  const d1 = r.issues.filter((i) => i.rule === "D1");
  assert.deepEqual(d1[0].related, [{ script: "ServerScriptService.VipShop", line: b }]);
  assert.deepEqual(d1[1].related, [{ script: "ServerScriptService.Shop", line: a }]);
  assert.match(d1[0].hint, /^D1: only the last ProcessReceipt assigned is kept/);
  // a copy in a template folder (or a disabled script) is reported apart, low, and the live owner is quiet
  const copy = { ...vip, path: "ServerStorage.Templates.VipShop", runs: "inert" };
  const t = lintPlace([shop, copy], ONLY);
  assert.deepEqual(at(t, "D1"), [["ServerStorage.Templates.VipShop", b, "low"]]);
  assert.match(t.issues.find((i) => i.rule === "D1").hint, /doesn't run/);
  // one owner is fine, and a LocalScript's ProcessReceipt is D2, not a second owner
  assert.deepEqual(at(lintPlace([shop], ONLY), "D1"), []);
  assert.deepEqual(at(lintPlace([shop, client("StarterPlayer.StarterPlayerScripts.Shop", "d2-receipt")], ONLY), "D1"), []);
  // receipt_map lists every owner, with its context when it isn't a server one
  assert.deepEqual(t.receipt_map.handlers, [{ script: "ServerScriptService.Shop", line: a }, { script: "ServerStorage.Templates.VipShop", line: b, context: "inert" }]);
});

test("D1 through the write hook: the receipt_owner warning reads D1 (receipt_owner)", async () => {
  const d = translate("script", { action: "write", items: [{ path: "ServerScriptService.VipShop", source: fixture("d1-vip.server.luau") }] });
  const grep = { matches: [{ path: "ServerScriptService.Shop", line: 7, text: "MarketplaceService.ProcessReceipt = function(receiptInfo)" }], count: 1 };
  const send = async (command) => (command === "script_grep" ? grep : { ok: true, written: [{ path: "ServerScriptService.VipShop" }] });
  const r = await runGuardedCall(d.command, d.payload, d.approve, { send, label: "script write" });
  assert.equal(r.ok, true);
  assert.equal(r.guard_warnings.length, 1);
  assert.equal(r.guard_warnings[0].capability, "receipt_owner");
  assert.match(r.guard_warnings[0].why, /^D1 \(receipt_owner\): .*ServerScriptService\.Shop:7/);
  assert.ok(r.guard_warnings[0].why.includes(RECEIPT_SKILL));
});

// ── D2: receipts and currency on the client ──

test("D2: a LocalScript's ProcessReceipt and its client-side currency grant", () => {
  const c = client("StarterPlayer.StarterPlayerScripts.Shop", "d2-receipt");
  const r = lintPlace([c], ONLY);
  assert.deepEqual(at(r, "D2"), [
    ["StarterPlayer.StarterPlayerScripts.Shop", lineOf(c.source, "MarketplaceService.ProcessReceipt ="), "high"],
    ["StarterPlayer.StarterPlayerScripts.Shop", lineOf(c.source, "coins.Value = coins.Value + 100"), "high"],
  ]);
  assert.match(r.issues.find((i) => i.rule === "D2" && i.line === lineOf(c.source, "coins.Value =")).hint, /currency added on the client/);
  // the same text in a server Script is no D2
  assert.deepEqual(at(lintPlace([{ ...c, class: "Script", runs: "server", path: "ServerScriptService.Shop" }], ONLY), "D2"), []);
});

test("D2 for a module: required only by client code yes; by server code, or by nothing this lint can see, no", () => {
  const shop = module("ReplicatedStorage.Shop.Receipts", "d2-shop");
  const line = lineOf(shop.source, "MarketplaceService.ProcessReceipt =");
  const requirer = "local Receipts = require(game:GetService(\"ReplicatedStorage\").Shop.Receipts)\nReceipts.start()";
  const fromClient = lintPlace([shop, node("StarterPlayer.StarterPlayerScripts.Main", "LocalScript", "client", requirer)], ONLY);
  assert.deepEqual(at(fromClient, "D2"), [["ReplicatedStorage.Shop.Receipts", line, "high"]]);
  assert.deepEqual(fromClient.receipt_map.handlers, [{ script: "ReplicatedStorage.Shop.Receipts", line, context: "client" }]);
  const fromServer = lintPlace([shop, node("ServerScriptService.Main", "Script", "server", requirer)], ONLY);
  assert.deepEqual(at(fromServer, "D2"), []);
  assert.deepEqual(fromServer.receipt_map.handlers, [{ script: "ReplicatedStorage.Shop.Receipts", line }]);
  const alone = lintPlace([shop], ONLY);
  assert.deepEqual(at(alone, "D2"), []);
  assert.equal(alone.receipt_map.handlers[0].context, "unknown");
  // a relative require (script.Parent) and one through a module that only the client requires count too
  const relative = "local Receipts = require(script.Parent.Receipts)\nReceipts.start()";
  const viaRelative = lintPlace([shop, node("ReplicatedStorage.Shop.Client", "LocalScript", "client", relative)], ONLY);
  assert.deepEqual(at(viaRelative, "D2"), [["ReplicatedStorage.Shop.Receipts", line, "high"]]);
  const loader = node("ReplicatedStorage.Shop.Loader", "ModuleScript", "module", "return require(script.Parent.Receipts)");
  const viaModule = lintPlace([shop, loader, node("StarterPlayer.StarterPlayerScripts.Main", "LocalScript", "client", "require(game:GetService(\"ReplicatedStorage\").Shop.Loader).start()")], ONLY);
  assert.deepEqual(at(viaModule, "D2"), [["ReplicatedStorage.Shop.Receipts", line, "high"]]);
  // both sides require it: shared, which runs on the server too, so no D2
  const both = lintPlace([shop, node("ServerScriptService.Main", "Script", "server", requirer), node("StarterPlayer.StarterPlayerScripts.Main", "LocalScript", "client", requirer)], ONLY);
  assert.deepEqual(at(both, "D2"), []);
  assert.equal(both.receipt_map.handlers[0].context, "shared");
});

test("module paths as the plugin writes them (studio-infra-02): quoted names and [n] are names to a require and to the client check", () => {
  const shop = module('ReplicatedStorage["Shop.v2"].Receipts', "d2-shop");
  const line = lineOf(shop.source, "MarketplaceService.ProcessReceipt =");
  const requirer = "local Receipts = require(game:GetService(\"ReplicatedStorage\")[\"Shop.v2\"].Receipts)\nReceipts.start()";
  const fromClient = lintPlace([shop, node("StarterPlayer.StarterPlayerScripts.Main", "LocalScript", "client", requirer)], ONLY);
  assert.deepEqual(at(fromClient, "D2"), [['ReplicatedStorage["Shop.v2"].Receipts', line, "high"]]);
  // script.Parent from a sibling whose own path carries [n]
  const relative = "local Receipts = require(script.Parent.Receipts)\nReceipts.start()";
  const viaRelative = lintPlace([shop, node('ReplicatedStorage["Shop.v2"].Client[2]', "LocalScript", "client", relative)], ONLY);
  assert.deepEqual(at(viaRelative, "D2"), [['ReplicatedStorage["Shop.v2"].Receipts', line, "high"]]);
  // two modules of one name: a require by that name reaches both, as when their paths were equal
  const twin = (n) => ({ ...shop, path: `ReplicatedStorage.Shop.Receipts[${n}]` });
  const plain = "local Receipts = require(game:GetService(\"ReplicatedStorage\").Shop.Receipts)\nReceipts.start()";
  const twins = lintPlace([twin(1), twin(2), node("StarterPlayer.StarterPlayerScripts.Main", "LocalScript", "client", plain)], ONLY);
  assert.deepEqual(at(twins, "D2"), [["ReplicatedStorage.Shop.Receipts[1]", line, "high"], ["ReplicatedStorage.Shop.Receipts[2]", line, "high"]]);
  // a client container's child in quotes, or with [n], is still client code
  assert.equal(clientPath('StarterGui["Shop.v2"].Buy'), true);
  assert.equal(clientPath("StarterPlayer.StarterPlayerScripts.Main[2]"), true);
  assert.equal(clientPath('ServerScriptService["StarterGui"].Buy'), false);
});

// ── D3: the PurchaseId recorded and saved ──

test("D3: PurchaseGranted with the PurchaseId kept only in memory, or not kept at all", () => {
  const memory = [
    "local MarketplaceService = game:GetService(\"MarketplaceService\")",
    "local Players = game:GetService(\"Players\")",
    "local processed = {}",
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    "\tif processed[receiptInfo.PurchaseId] then",
    "\t\treturn Enum.ProductPurchaseDecision.PurchaseGranted",
    "\tend",
    "\tlocal player = Players:GetPlayerByUserId(receiptInfo.PlayerId)",
    "\tif not player or receiptInfo.ProductId ~= 123456 then",
    "\t\treturn Enum.ProductPurchaseDecision.NotProcessedYet",
    "\tend",
    "\tplayer:SetAttribute(\"Coins\", (player:GetAttribute(\"Coins\") or 0) + 100)",
    "\tprocessed[receiptInfo.PurchaseId] = true",
    "\treturn Enum.ProductPurchaseDecision.PurchaseGranted",
    "end",
  ].join("\n");
  const r = lintPlace([node("ServerScriptService.Receipts", "Script", "server", memory)], ONLY);
  const d3 = r.issues.filter((i) => i.rule === "D3");
  assert.deepEqual(d3.map((i) => [i.line, i.severity, i.confidence]), [[14, "medium", "heuristic"]]);
  assert.match(d3[0].hint, /only in memory/);
  assert.deepEqual(d3[0].related, [{ script: "ServerScriptService.Receipts", line: 3 }]);
  // a dedupe hit returning PurchaseGranted isn't a fallthrough
  assert.deepEqual(at(r, "D4"), []);
  // no record at all: D3 with the rule's own hint
  const none = lintPlace([server("ServerScriptService.Shop", "d1-shop")], ONLY).issues.filter((i) => i.rule === "D3");
  assert.equal(none.length, 1);
  assert.equal(none[0].hint, DATA_RULES.find((x) => x.id === "D3").hint);
});

// ── D4: defaults and fallthroughs ──

test("D4: a fallthrough after the product branches, a default else, and one hop of delegation", () => {
  const plain = server("ServerScriptService.Receipts", "d4-fallthrough");
  assert.deepEqual(at(lintPlace([plain], ONLY), "D4"), [["ServerScriptService.Receipts", lastLineOf(plain.source, "PurchaseGranted"), "high"]]);
  // return M.X(receipt), M required by path: the module's default branch, naming the assignment
  const delegate = server("ServerScriptService.Receipts", "d4-delegate");
  const products = module("ServerScriptService.Products", "d4-products");
  const r = lintPlace([delegate, products], ONLY);
  const d4 = r.issues.filter((i) => i.rule === "D4");
  assert.deepEqual(d4.map((i) => [i.script, i.line]), [["ServerScriptService.Products", lineOf(products.source, "warn(\"unknown product\"") + 1]]);
  assert.deepEqual(d4[0].related, [{ script: "ServerScriptService.Receipts", line: lineOf(delegate.source, "MarketplaceService.ProcessReceipt =") }]);
  // return self:X(receipt): the method's fallthrough
  const method = module("ServerScriptService.ShopService", "d4-method");
  assert.deepEqual(at(lintPlace([method], ONLY), "D4"), [["ServerScriptService.ShopService", lastLineOf(method.source, "PurchaseGranted"), "high"]]);
  // a local function the handler hands the receipt to is read too
  const local = [
    "local MarketplaceService = game:GetService(\"MarketplaceService\")",
    "local function handle(receiptInfo)",
    "\tif receiptInfo.ProductId == 123456 then",
    "\t\treturn Enum.ProductPurchaseDecision.PurchaseGranted",
    "\tend",
    "\treturn Enum.ProductPurchaseDecision.PurchaseGranted",
    "end",
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    "\treturn handle(receiptInfo)",
    "end",
  ].join("\n");
  assert.deepEqual(lintText(local, "S").filter((i) => i.rule === "D4").map((i) => i.line), [6]);
  // every branch tests the product and the else refuses: no D4; lint-allow D4 drops it
  const exhaustive = local.replace("\tend\n\treturn Enum.ProductPurchaseDecision.PurchaseGranted", "\telseif receiptInfo.ProductId == 1234567 then\n\t\tprint(\"big\")\n\telse\n\t\treturn Enum.ProductPurchaseDecision.NotProcessedYet\n\tend\n\treturn Enum.ProductPurchaseDecision.PurchaseGranted");
  assert.deepEqual(lintText(exhaustive, "S").filter((i) => i.rule === "D4"), []);
  const allowed = lintPlace([node("S", "Script", "server", local.replace("\treturn Enum.ProductPurchaseDecision.PurchaseGranted\nend\nMarketplace", "\treturn Enum.ProductPurchaseDecision.PurchaseGranted -- lint-allow D4\nend\nMarketplace"))], ONLY);
  assert.deepEqual(at(allowed, "D4"), []);
  assert.equal(allowed.summary.suppressed, 1);
});

// ── data rules ──

test("D6: an OrderedDataStore read back as player state; a mirror written from the main store is fine", () => {
  const main = [
    "local DataStoreService = game:GetService(\"DataStoreService\")",
    "local coins = DataStoreService:GetOrderedDataStore(\"Coins\")",
    "game:GetService(\"Players\").PlayerAdded:Connect(function(player)",
    "\tlocal ok, saved = pcall(function()",
    "\t\treturn coins:GetAsync(tostring(player.UserId))",
    "\tend)",
    "\tplayer:SetAttribute(\"Coins\", if ok then saved or 0 else 0)",
    "end)",
  ].join("\n");
  const r = lintPlace([node("ServerScriptService.Coins", "Script", "server", main)], ONLY);
  assert.deepEqual(at(r, "D6"), [["ServerScriptService.Coins", 2, "medium"]]);
  assert.deepEqual(r.issues.find((i) => i.rule === "D6").related, [{ script: "ServerScriptService.Coins", line: 5 }]);
  assert.deepEqual(r.datastores, [{ name: "Coins", kind: "ordered", script: "ServerScriptService.Coins", line: 2, ops: ["GetAsync"] }]);
  const mirror = lintPlace([server("ServerScriptService.Wins", "ok-ordered-mirror")], ONLY);
  assert.deepEqual(at(mirror, "D6"), []);
  assert.deepEqual(mirror.datastores.map((d) => [d.name, d.kind, d.ops]), [["Stats", "standard", ["GetAsync", "UpdateAsync"]], ["WinsLeaderboard", "ordered", ["SetAsync", "GetSortedAsync"]]]);
});

test("D7: a leave save with no loaded flag; D9: no pcall, and a GetAsync-then-SetAsync of a number", () => {
  const source = [
    "local DataStoreService = game:GetService(\"DataStoreService\")",
    "local Players = game:GetService(\"Players\")",
    "local store = DataStoreService:GetDataStore(\"Coins\")",
    "local coins = {}",
    "Players.PlayerAdded:Connect(function(player)",
    "\tcoins[player] = store:GetAsync(\"Coins_\" .. player.UserId) or 0",
    "end)",
    "Players.PlayerRemoving:Connect(function(player)",
    "\tpcall(function()",
    "\t\tstore:SetAsync(\"Coins_\" .. player.UserId, coins[player])",
    "\tend)",
    "end)",
    "local function addCoins(player, amount)",
    "\tlocal old = store:GetAsync(\"Coins_\" .. player.UserId)",
    "\tstore:SetAsync(\"Coins_\" .. player.UserId, old + amount)",
    "end",
  ].join("\n");
  const r = lintPlace([node("ServerScriptService.Coins", "Script", "server", source)], ONLY);
  assert.deepEqual(at(r, "D7"), [["ServerScriptService.Coins", 10, "medium"]]);
  assert.deepEqual(at(r, "D9"), [["ServerScriptService.Coins", 6, "medium"], ["ServerScriptService.Coins", 14, "medium"], ["ServerScriptService.Coins", 15, "medium"]]);
  assert.match(r.issues.find((i) => i.rule === "D9" && i.line === 15).hint, /UpdateAsync/);
  // a loaded flag tested before the save clears D7
  const flagged = source.replace("\tpcall(function()\n\t\tstore:SetAsync", "\tif not loaded[player] then return end\n\tpcall(function()\n\t\tstore:SetAsync");
  assert.deepEqual(at(lintPlace([node("S", "Script", "server", flagged)], ONLY), "D7"), []);
});

test("D8: a return or break in BindToClose's player loop (high); spawned saves nothing waits for (medium)", () => {
  const close = server("ServerScriptService.Data", "d8-close");
  assert.deepEqual(at(lintPlace([close], ONLY), "D8"), [["ServerScriptService.Data", lineOf(close.source, "\t\t\treturn"), "high"]]);
  const brk = close.source.replace("\t\t\treturn\n\t\tend\n\t\tsave(player)", "\t\t\tbreak\n\t\tend\n\t\tsave(player)");
  assert.deepEqual(lintText(brk, "S").filter((i) => i.rule === "D8").map((i) => i.severity), ["high"]);
  // a break in an inner loop, or a return in a function the loop defines, leaves the player loop running
  const inner = close.source.replace("\t\tif not sessionData[player] then\n\t\t\treturn\n\t\tend", "\t\tfor _, v in sessionData do\n\t\t\tif v then break end\n\t\tend\n\t\tlocal check = function() return true end");
  assert.deepEqual(lintText(inner, "S").filter((i) => i.rule === "D8"), []);
  const spawn = server("ServerScriptService.Data", "d8-spawn");
  const s = lintPlace([spawn], ONLY).issues.filter((i) => i.rule === "D8");
  assert.deepEqual(s.map((i) => [i.line, i.severity]), [[lineOf(spawn.source, "task.spawn(savePlayer, player)"), "medium"]]);
  assert.match(s[0].hint, /aren't waited for/);
  assert.deepEqual(lintPlace([server("ServerScriptService.Data", "ok-close-counter")], ONLY).issues.filter((i) => i.rule === "D8"), []);
});

test("D10: DataStoreService from a ModuleScript under ReplicatedStorage; the same module elsewhere is fine", () => {
  const data = module("ReplicatedStorage.PlayerData", "d10-data");
  assert.deepEqual(at(lintPlace([data], ONLY), "D10"), [["ReplicatedStorage.PlayerData", lineOf(data.source, "GetService(\"DataStoreService\")"), "medium"]]);
  assert.deepEqual(at(lintPlace([{ ...data, path: "ServerStorage.PlayerData" }], ONLY), "D10"), []);
});

test("D11: player data saved with no session lock anywhere is low; a ProfileStore-style session clears it", () => {
  const r = lintPlace([server("ServerScriptService.Data", "d8-close")], ONLY);
  assert.deepEqual(at(r, "D11"), [["ServerScriptService.Data", 5, "low"]]);
  const locked = lintPlace([server("ServerScriptService.Data", "d8-close"), server("ServerScriptService.Profiles", "ok-profile-loader"), module("ServerStorage.ProfileLite", "ok-profile-store")], ONLY);
  assert.deepEqual(at(locked, "D11"), []);
});

// ── D13 and receipt_map ──

test("D13: a prompted product no branch handles is high and in unhandled; dynamic dispatch is only flagged in the map", () => {
  const shop = client("StarterGui.Shop.Buttons", "d13-shop");
  const products = module("ReplicatedStorage.Products", "d13-products");
  const receipts = server("ServerScriptService.Receipts", "d13-receipts");
  const r = lintPlace([shop, products, receipts], ONLY);
  const skip = lineOf(shop.source, "PromptProductPurchase(player, 1234567)");
  const owner = lineOf(receipts.source, "MarketplaceService.ProcessReceipt =");
  assert.deepEqual(at(r, "D13"), [["StarterGui.Shop.Buttons", skip, "high"]]);
  assert.deepEqual(r.issues.find((i) => i.rule === "D13").related, [{ script: "ServerScriptService.Receipts", line: owner }]);
  assert.deepEqual(r.receipt_map, {
    handlers: [{ script: "ServerScriptService.Receipts", line: owner }],
    prompted: [{ id: 123456, script: "StarterGui.Shop.Buttons", line: lineOf(shop.source, "Products.Coins)") }, { id: 1234567, script: "StarterGui.Shop.Buttons", line: skip }],
    handled: [{ id: 123456, script: "ServerScriptService.Receipts", line: lineOf(receipts.source, "handlers[receiptInfo.ProductId]") }],
    unhandled: [1234567],
  });
  // a registry filled at run time: the ids can't be read, so no D13, dynamic and unresolved instead
  const dynamic = receipts.source.replace("local handlers = {", "local handlers = {}\nlocal function register(id, fn)\n\thandlers[id] = fn\nend\nlocal unused = {");
  const d = lintPlace([shop, products, node("ServerScriptService.Receipts", "Script", "server", dynamic)], ONLY);
  assert.deepEqual(at(d, "D13"), []);
  assert.equal(d.receipt_map.dynamic, true);
  assert.deepEqual(d.receipt_map.unhandled, []);
  assert.deepEqual(d.receipt_map.unresolved, [123456, 1234567]);
  assert.equal(d.summary.high, 0);
  // no ProcessReceipt in the place at all: every prompted id is unhandled
  const none = lintPlace([shop, products], ONLY);
  assert.deepEqual(none.receipt_map.unhandled, [123456, 1234567]);
  assert.match(none.issues.find((i) => i.rule === "D13").hint, /no server script this lint read assigns ProcessReceipt/);
});

test("the families: receipts gives receipt_map and R5 (D5) naming the handler; data gives datastores", () => {
  const s = fixture("r5-purchase.server.luau");
  const c = fixture("r5-purchase.client.luau");
  const owner = server("ServerScriptService.Shop", "d1-shop");
  const nodes = [node("ServerScriptService.r5", "Script", "server", s), node("StarterPlayer.StarterPlayerScripts.r5", "LocalScript", "client", c), owner];
  const receipts = lintPlace(nodes, { rules: ["receipts"] });
  const r5 = receipts.issues.find((i) => i.rule === "R5");
  assert.ok(r5, JSON.stringify(receipts.issues));
  assert.deepEqual(r5.related.at(-1), { script: "ServerScriptService.Shop", line: lineOf(owner.source, "MarketplaceService.ProcessReceipt =") });
  assert.ok(receipts.receipt_map);
  assert.equal(receipts.datastores, undefined);
  assert.ok(receipts.issues.every((i) => i.rule === "R5" || /^D(?:1|2|3|4|13)$/.test(i.rule)), "receipts only");
  // the remotes family alone: R5 without the receipt owner, and no receipt_map
  const remotes = lintPlace(nodes, { rules: ["remotes"] });
  assert.ok(!remotes.issues.find((i) => i.rule === "R5").related.some((x) => x.script === "ServerScriptService.Shop"));
  assert.equal(remotes.receipt_map, undefined);
  const data = lintPlace([server("ServerScriptService.Data", "d8-close")], { rules: ["data"] });
  assert.deepEqual(data.datastores, [{ name: "PlayerData", kind: "standard", script: "ServerScriptService.Data", line: 5, ops: ["SetAsync"] }]);
  assert.equal(data.receipt_map, undefined);
  assert.ok(data.issues.every((i) => /^D(?:6|7|8|9|10|11)$/.test(i.rule)));
  // the default runs every family
  const all = lintPlace(nodes);
  assert.ok(all.receipt_map && all.datastores);
});

// ── the false-positive bar ──

test("the false-positive bar: correct receipt handlers, a ProfileStore-style loader, an ordered mirror and a BindToClose counter", () => {
  const places = {
    "ok-receipt-update": [server("ServerScriptService.Receipts", "ok-receipt-update")],
    "ok-profile-loader": [server("ServerScriptService.Data", "ok-profile-loader"), module("ServerStorage.ProfileLite", "ok-profile-store")],
    "ok-ordered-mirror": [server("ServerScriptService.Wins", "ok-ordered-mirror")],
    "ok-close-counter": [server("ServerScriptService.Data", "ok-close-counter")],
  };
  for (const [name, nodes] of Object.entries(places)) {
    const r = lintPlace(nodes);
    assert.deepEqual(highOrMedium(r), [], `${name}: ${JSON.stringify(r.issues)}`);
    for (const n of nodes) assert.deepEqual(writeWarnings([{ path: n.path, source: n.source, type: n.class }]), [], `${name}: no write warning`);
  }
  // the handlers' ids are read statically
  const update = lintPlace(places["ok-receipt-update"], ONLY).receipt_map;
  assert.deepEqual(update.handled.map((h) => h.id), [123456, 1234567]);
  assert.equal(update.dynamic, undefined);
  const profile = lintPlace(places["ok-profile-loader"], ONLY).receipt_map;
  assert.deepEqual(profile.handled.map((h) => h.id), [123456, 1234567]);
});

test("every Luau example in skills/ lints with 0 high or medium receipt and data issues", () => {
  const examples = skillExamples();
  assert.ok(examples.some((e) => e.source.includes("ProcessReceipt")), "the scripting skill has a receipt handler example");
  assert.ok(examples.some((e) => e.source.includes("BindToClose")), "the scripting skill has a BindToClose example");
  for (const e of examples) {
    const local = /LocalPlayer/.test(e.source);
    const r = lintPlace([node(local ? "StarterPlayer.StarterPlayerScripts.Example" : "ServerScriptService.Example", local ? "LocalScript" : "Script", local ? "client" : "server", e.source)], ONLY);
    assert.deepEqual(highOrMedium(r), [], `${e.where}: ${JSON.stringify(r.issues)}`);
  }
});

// ── the write hook ──

test("writeWarnings: D2, D4 and D8 when the text touches ProcessReceipt, DataStoreService or BindToClose; high only", () => {
  const w = (path, source, type) => writeWarnings([{ path, source, type }]).map((x) => x.text);
  const close = fixture("d8-close.server.luau");
  assert.deepEqual(w("ServerScriptService.Data", close), [
    `ServerScriptService.Data D8 line ${lineOf(close, "\t\t\treturn")}: BindToClose stops before every player is saved (${RECEIPT_SKILL})`,
  ]);
  const fall = fixture("d4-fallthrough.server.luau");
  assert.deepEqual(w("ServerScriptService.Receipts", fall), [`ServerScriptService.Receipts D4 line 18: a default or fallthrough branch returns PurchaseGranted (${RECEIPT_SKILL})`]);
  const local = fixture("d2-receipt.client.luau");
  assert.deepEqual(w("StarterPlayer.StarterPlayerScripts.Shop", local, "LocalScript").map((t) => t.split(":")[0]), [
    `StarterPlayer.StarterPlayerScripts.Shop D2 line ${lineOf(local, "MarketplaceService.ProcessReceipt =")}`,
    `StarterPlayer.StarterPlayerScripts.Shop D2 line ${lineOf(local, "coins.Value = coins.Value + 100")}`,
  ]);
  // medium ones (D8 spawn, D10, D3) and the place rules (D1, D13) never become write warnings
  assert.deepEqual(w("ServerScriptService.Data", fixture("d8-spawn.server.luau")), []);
  assert.deepEqual(w("ReplicatedStorage.PlayerData", fixture("d10-data.module.luau"), "ModuleScript"), []);
  // without the trigger words the receipt and data rules don't run: client currency alone is no warning
  assert.deepEqual(w("StarterPlayer.StarterPlayerScripts.Coins", "local p = game:GetService(\"Players\").LocalPlayer\np.leaderstats.Coins.Value += 1", "LocalScript"), []);
});

test("script write and edit: the D8 warning joins the plugin's; an edited LocalScript's ProcessReceipt is D2, not a second owner", async () => {
  const path = "ServerScriptService.Data";
  const close = fixture("d8-close.server.luau");
  const d = translate("script", { action: "write", items: [{ path, source: close }] });
  const r = await runGuardedCall(d.command, d.payload, d.approve, { send: async () => ({ ok: true, written: [{ path }], warnings: ["own"] }), label: "script write" });
  assert.deepEqual(r.warnings, ["own", `${path} D8 line ${lineOf(close, "\t\t\treturn")}: BindToClose stops before every player is saved (${RECEIPT_SKILL})`]);

  const shop = "StarterPlayer.StarterPlayerScripts.Shop";
  const after = fixture("d2-receipt.client.luau");
  const preview = { dry_run: true, path: shop, class: "LocalScript", source: after, base: "print(1)", base_hash: "0a1b2c3d" };
  const calls = [];
  const send = async (command) => {
    calls.push(command);
    return command === "script_edit_preview" ? preview : command === "script_grep" ? { matches: [], count: 0 } : { ok: true, path: shop };
  };
  const e = translate("script", { action: "edit", path: shop, edits: [{ find: "print(1)", replace: "x" }] });
  const edited = await runGuardedCall(e.command, e.payload, e.approve, { send, label: "script edit" });
  assert.equal(edited.ok, true);
  assert.equal(edited.guard_warnings, undefined, "no receipt_owner for a LocalScript");
  assert.ok(!calls.includes("script_grep"));
  assert.deepEqual(edited.warnings.map((t) => t.split(":")[0]), [`${shop} D2 line ${lineOf(after, "MarketplaceService.ProcessReceipt =")}`, `${shop} D2 line ${lineOf(after, "coins.Value = coins.Value + 100")}`]);
  // a Script with RunContext Client is client code too; an older plugin's preview names no class or
  // RunContext, and then the path decides: a server path runs the receipt_owner check as before
  const cases = [
    [{ path: "ReplicatedStorage.Shop", class: "Script", run_context: "Client" }, false],
    [{ path: "ServerScriptService.Shop", class: undefined }, true],
    [{ path: shop, class: undefined }, false],
  ];
  for (const [fields, grep] of cases) {
    const dry = { ...preview, ...fields };
    const seen = [];
    const ed = translate("script", { action: "edit", path: dry.path, edits: [{ find: "print(1)", replace: "x" }] });
    const res = await runGuardedCall(ed.command, ed.payload, ed.approve, {
      send: async (command) => (seen.push(command), command === "script_edit_preview" ? dry : command === "script_grep" ? { matches: [], count: 0 } : { ok: true, path: dry.path }),
      label: "script edit",
    });
    assert.equal(seen.includes("script_grep"), grep, dry.path);
    assert.equal((res.warnings ?? []).filter((t) => / D2 line /.test(t)).length, grep ? 0 : 2, dry.path);
  }
});

// ── review shapes: correct code that stays quiet, and the bugs the rules must still catch ──

const j = (...lines) => lines.join("\n");
const S = (path, ...lines) => node(path, "Script", "server", j(...lines));
const C = (path, ...lines) => node(path, "LocalScript", "client", j(...lines));
const M = (path, ...lines) => node(path, "ModuleScript", "module", j(...lines));
const MPS = "local MarketplaceService = game:GetService(\"MarketplaceService\")";
const PLAYERS = "local Players = game:GetService(\"Players\")";
const STORE = (name, varName = "store") => `local ${varName} = game:GetService("DataStoreService"):GetDataStore("${name}")`;
const NOT_YET = "Enum.ProductPurchaseDecision.NotProcessedYet";
const GRANTED = "Enum.ProductPurchaseDecision.PurchaseGranted";
const PLAYER_OF = "\tlocal player = Players:GetPlayerByUserId(receiptInfo.PlayerId)";
const buyer = (...ids) => C("StarterGui.Shop.Buy", MPS, "local player = game:GetService(\"Players\").LocalPlayer", ...ids.map((id) => `MarketplaceService:PromptProductPurchase(player, ${id})`));

test("D4 and D13 follow the handler: a ledger delegate, a mixed dispatch, the documented pcall(handler) sample and a donation handler are quiet", () => {
  // the owner checks the product, then returns a receipt-named ledger function's answer
  const owner = S("ServerScriptService.Receipts", MPS, PLAYERS,
    "local PurchaseLedger = require(game:GetService(\"ServerScriptService\").PurchaseLedger)",
    "local ProductGrants = {",
    "\t[123456] = function(player) player:SetAttribute(\"Coins\", (player:GetAttribute(\"Coins\") or 0) + 100) end,",
    "}",
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    PLAYER_OF,
    `\tif not player then return ${NOT_YET} end`,
    "\tlocal grant = ProductGrants[receiptInfo.ProductId]",
    `\tif not grant then return ${NOT_YET} end`,
    "\treturn PurchaseLedger.recordReceipt(receiptInfo, player, grant)",
    "end");
  const ledger = M("ServerScriptService.PurchaseLedger", STORE("PurchaseLedger", "ledger"),
    "local NAMES = { [123456] = \"Coins\" }",
    "local PurchaseLedger = {}",
    "function PurchaseLedger.recordReceipt(receiptInfo, player, grant)",
    "\tlocal name = NAMES[receiptInfo.ProductId]",
    "\tlocal key = receiptInfo.PlayerId .. \"_\" .. receiptInfo.PurchaseId",
    "\tlocal ok, recorded = pcall(function()",
    "\t\treturn ledger:UpdateAsync(key, function(old)",
    "\t\t\tif old then return old end",
    "\t\t\tgrant(player)",
    "\t\t\treturn true",
    "\t\tend)",
    "\tend)",
    "\tprint(\"purchase\", name)",
    `\tif not ok or recorded == nil then return ${NOT_YET} end`,
    `\treturn ${GRANTED}`,
    "end",
    "return PurchaseLedger");
  const delegated = lintPlace([owner, ledger], ONLY);
  assert.deepEqual(highOrMedium(delegated), [], JSON.stringify(delegated.issues));
  assert.ok(delegated.receipt_map.handled.some((h) => h.id === 123456 && h.script === "ServerScriptService.Receipts"));
  // written alone, the ledger's name lookup only feeds a print: no product dispatch, so no D4
  assert.deepEqual(writeWarnings([{ path: ledger.path, source: ledger.source, type: "ModuleScript" }]), []);

  // one product tested inline, the rest through a function given the whole receipt whose answer decides
  const mixed = S("ServerScriptService.Receipts", MPS, PLAYERS,
    "local DevProducts = require(script.Parent.DevProducts)",
    "local SKIP_STAGE = 123456",
    "MarketplaceService.ProcessReceipt = function(receipt)",
    "\tlocal player = Players:GetPlayerByUserId(receipt.PlayerId)",
    `\tif not player then return ${NOT_YET} end`,
    "\tif receipt.ProductId == SKIP_STAGE then",
    "\t\tplayer:SetAttribute(\"Stage\", (player:GetAttribute(\"Stage\") or 0) + 1)",
    `\t\treturn ${GRANTED}`,
    "\tend",
    "\tlocal ok = DevProducts.grant(receipt, player)",
    `\tif not ok then return ${NOT_YET} end`,
    `\treturn ${GRANTED}`,
    "end");
  const devProducts = M("ServerScriptService.DevProducts",
    "local DevProducts = {}",
    "local HANDLERS = {",
    "\t[1234567] = function(player) player:SetAttribute(\"Coins\", 1) end,",
    "}",
    "function DevProducts.grant(receipt, player)",
    "\tlocal handler = HANDLERS[receipt.ProductId]",
    "\tif not handler then return false end",
    "\thandler(player)",
    "\treturn true",
    "end",
    "return DevProducts");
  const m = lintPlace([mixed, devProducts, buyer(1234567, 123456)], ONLY);
  assert.deepEqual([...at(m, "D4"), ...at(m, "D13")], []);
  assert.deepEqual(m.receipt_map.handled.map((h) => [h.id, h.script]), [[123456, "ServerScriptService.Receipts"], [1234567, "ServerScriptService.DevProducts"]]);
  assert.deepEqual(m.receipt_map.unhandled, []);
  // without the module the call can't be followed: dynamic, its ids unresolved, still no D4 or D13
  const blind = lintPlace([mixed, buyer(1234567, 123456)], ONLY);
  assert.deepEqual([...at(blind, "D4"), ...at(blind, "D13")], []);
  assert.equal(blind.receipt_map.dynamic, true);
  assert.deepEqual(blind.receipt_map.unresolved, [1234567]);

  // the documented shape: productFunctions[productId] run through pcall, PurchaseGranted only on success
  const documented = S("ServerScriptService.Receipts", MPS, PLAYERS,
    "local productFunctions = {}",
    "productFunctions[123456] = function(receipt, player)",
    "\tlocal stats = player:FindFirstChild(\"leaderstats\")",
    "\tlocal gold = stats and stats:FindFirstChild(\"Gold\")",
    "\tif gold then",
    "\t\tgold.Value += 100",
    "\t\treturn true",
    "\tend",
    "end",
    "local function processReceipt(receiptInfo)",
    "\tlocal userId = receiptInfo.PlayerId",
    "\tlocal productId = receiptInfo.ProductId",
    "\tlocal player = Players:GetPlayerByUserId(userId)",
    "\tif player then",
    "\t\tlocal handler = productFunctions[productId]",
    "\t\tlocal success, result = pcall(handler, receiptInfo, player)",
    "\t\tif success then",
    `\t\t\treturn ${GRANTED}`,
    "\t\telse",
    "\t\t\twarn(\"Failed to process receipt:\", receiptInfo, result)",
    "\t\tend",
    "\tend",
    `\treturn ${NOT_YET}`,
    "end",
    "MarketplaceService.ProcessReceipt = processReceipt");
  const doc = lintPlace([documented], ONLY);
  assert.deepEqual(at(doc, "D4"), []);
  assert.deepEqual(doc.receipt_map.handled.map((h) => h.id), [123456]);
  assert.deepEqual(writeWarnings([{ path: documented.path, source: documented.source, type: "Script" }]), []);

  // a donation handler grants every product: a product name looked up for a thank-you isn't a dispatch
  const donation = S("ServerScriptService.Donations", MPS, STORE("Donations", "donations"),
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    "\tlocal ok = pcall(function()",
    "\t\tdonations:UpdateAsync(receiptInfo.PlayerId .. \"_\" .. receiptInfo.PurchaseId, function(old)",
    "\t\t\tif old then return nil end",
    "\t\t\treturn receiptInfo.CurrencySpent",
    "\t\tend)",
    "\tend)",
    `\tif not ok then return ${NOT_YET} end`,
    "\tlocal okInfo, info = pcall(MarketplaceService.GetProductInfo, MarketplaceService, receiptInfo.ProductId, Enum.InfoType.Product)",
    "\tprint(\"Thanks for donating\", okInfo and info.Name)",
    `\treturn ${GRANTED}`,
    "end");
  assert.deepEqual(highOrMedium(lintPlace([donation], ONLY)), []);
});

test("lint-allow D4 on the handler's first line drops its D4", () => {
  const source = j(MPS,
    "MarketplaceService.ProcessReceipt = function(receiptInfo) -- lint-allow D4",
    "\tif receiptInfo.ProductId == 123456 then",
    "\t\tprint(\"coins\")",
    "\tend",
    `\treturn ${GRANTED}`,
    "end");
  const allowed = lintPlace([node("ServerScriptService.Receipts", "Script", "server", source)], ONLY);
  assert.deepEqual(at(allowed, "D4"), []);
  assert.equal(allowed.summary.suppressed, 1);
  const plain = lintPlace([node("ServerScriptService.Receipts", "Script", "server", source.replace(" -- lint-allow D4", ""))], ONLY);
  assert.deepEqual(at(plain, "D4"), [["ServerScriptService.Receipts", 6, "high"]]);
});

test("D1 counts running owner scripts: an unbind to nil, a placeholder, two branches of one script and a LocalScript template aren't second owners", () => {
  const shop = (stop) => M("ServerScriptService.Shop", MPS, PLAYERS,
    "local Shop = {}",
    "function Shop.processReceipt(receiptInfo)",
    PLAYER_OF,
    `\tif not player then return ${NOT_YET} end`,
    "\tif receiptInfo.ProductId == 123456 then",
    "\t\tplayer:SetAttribute(\"Coins\", 1)",
    `\t\treturn ${GRANTED}`,
    "\tend",
    `\treturn ${NOT_YET}`,
    "end",
    "function Shop.start()",
    "\tMarketplaceService.ProcessReceipt = Shop.processReceipt",
    "end",
    ...(stop ? ["function Shop.stop()", "\tMarketplaceService.ProcessReceipt = nil", "end"] : []),
    "return Shop");
  const main = S("ServerScriptService.Main", "require(game:GetService(\"ServerScriptService\").Shop).start()");
  const bound = lintPlace([shop(false), main, buyer(1234567)], ONLY);
  const unbound = lintPlace([shop(true), main, buyer(1234567)], ONLY);
  for (const r of [bound, unbound]) {
    assert.deepEqual(at(r, "D1"), []);
    // the unbind doesn't hide the unhandled product either
    assert.deepEqual(at(r, "D13"), [["StarterGui.Shop.Buy", 3, "high"]]);
    assert.deepEqual(r.receipt_map.unhandled, [1234567]);
    assert.equal(r.receipt_map.dynamic, undefined);
  }
  assert.deepEqual(unbound.receipt_map.handlers, bound.receipt_map.handlers);

  // a refuse-everything placeholder, replaced later in the same script
  const placeholder = S("ServerScriptService.Receipts", MPS, PLAYERS,
    "MarketplaceService.ProcessReceipt = function()",
    `\treturn ${NOT_YET}`,
    "end",
    "task.wait(5)",
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    PLAYER_OF,
    `\tif not player or receiptInfo.ProductId ~= 123456 then return ${NOT_YET} end`,
    "\tplayer:SetAttribute(\"Coins\", 1)",
    `\treturn ${GRANTED}`,
    "end");
  const p = lintPlace([placeholder, buyer(1234567)], ONLY);
  assert.deepEqual(at(p, "D1"), []);
  assert.equal(p.receipt_map.dynamic, undefined);
  assert.deepEqual(p.receipt_map.unhandled, [1234567]);

  // one script choosing between two handlers
  const branches = S("ServerScriptService.Receipts", MPS,
    "local RunService = game:GetService(\"RunService\")",
    `local function mock(receiptInfo) return ${NOT_YET} end`,
    "local function real(receiptInfo)",
    `\tif receiptInfo.ProductId ~= 123456 then return ${NOT_YET} end`,
    `\treturn ${GRANTED}`,
    "end",
    "if RunService:IsStudio() then",
    "\tMarketplaceService.ProcessReceipt = mock",
    "else",
    "\tMarketplaceService.ProcessReceipt = real",
    "end");
  assert.deepEqual(at(lintPlace([branches], ONLY), "D1"), []);
  // a second script that does the same is still D1, and each names only the other script
  const twice = lintPlace([branches, { ...branches, path: "ServerScriptService.Copy" }], ONLY).issues.filter((i) => i.rule === "D1");
  assert.deepEqual(twice.map((i) => [i.script, i.line, i.severity]), [
    ["ServerScriptService.Copy", 9, "high"], ["ServerScriptService.Copy", 11, "high"],
    ["ServerScriptService.Receipts", 9, "high"], ["ServerScriptService.Receipts", 11, "high"],
  ]);
  assert.ok(twice.every((i) => i.related.every((x) => x.script !== i.script)));

  // a GUI template LocalScript kept in ReplicatedStorage (inert) never replaces the server's handler
  const template = node("ReplicatedStorage.Gui.Shop.Client", "LocalScript", "inert", j(MPS, "MarketplaceService.ProcessReceipt = function(receiptInfo)", `\treturn ${GRANTED}`, "end"));
  assert.deepEqual(at(lintPlace([placeholder, template], ONLY), "D1"), []);
});

test("D2 needs client context: a module a server requirer this lint can't place also loads, a partial scan, a module under ServerScriptService, a HUD lerp", () => {
  const currency = M("ReplicatedStorage.Modules.Currency",
    "local RunService = game:GetService(\"RunService\")",
    "local Currency = {}",
    "function Currency.award(player, amount)",
    "\tassert(RunService:IsServer())",
    "\tlocal coins = player.leaderstats.Coins",
    "\tcoins.Value += amount",
    "end",
    "function Currency.format(n)",
    "\treturn string.format(\"%d\", n)",
    "end",
    "return Currency");
  const hud = C("StarterGui.Hud.Coins", "local Currency = require(game:GetService(\"ReplicatedStorage\").Modules.Currency)", "print(Currency.format(10))");
  // only the HUD requires it: client, D2
  assert.deepEqual(at(lintPlace([currency, hud], ONLY), "D2"), [["ReplicatedStorage.Modules.Currency", 6, "high"]]);
  // a server service requires it too, but a loader this lint doesn't model loads the service: unknown, not client
  const service = M("ServerScriptService.Services.RewardService",
    "local Currency = require(game:GetService(\"ReplicatedStorage\").Modules.Currency)",
    "local RewardService = {}",
    "function RewardService.reward(player) Currency.award(player, 10) end",
    "return RewardService");
  const runtime = S("ServerScriptService.Runtime",
    "local ServerScriptService = game:GetService(\"ServerScriptService\")",
    "local Loader = require(game:GetService(\"ReplicatedStorage\").Packages.Loader)",
    "Loader.LoadChildren(ServerScriptService.Services)");
  assert.deepEqual(at(lintPlace([currency, hud, service, runtime], ONLY), "D2"), []);
  // a scan that didn't cover the place may have missed a server requirer
  assert.deepEqual(at(lintPlace([currency, hud], { ...ONLY, partial: true }), "D2"), []);
  // a module under ServerScriptService is never client code
  const moved = { ...currency, path: "ServerScriptService.Modules.Currency" };
  const hudOfMoved = C("StarterGui.Hud.Coins", "local Currency = require(game:GetService(\"ServerScriptService\").Modules.Currency)", "print(Currency.format(10))");
  assert.deepEqual(at(lintPlace([moved, hudOfMoved], ONLY), "D2"), []);

  // a rolling counter on a NumberValue the LocalScript made itself isn't currency
  const counter = C("StarterGui.Hud.CoinCounter",
    "local RunService = game:GetService(\"RunService\")",
    "local player = game:GetService(\"Players\").LocalPlayer",
    "local displayCoins = Instance.new(\"NumberValue\")",
    "RunService.RenderStepped:Connect(function(dt)",
    "\tlocal target = player.leaderstats.Coins.Value",
    "\tdisplayCoins.Value = displayCoins.Value + (target - displayCoins.Value) * math.min(dt * 8, 1)",
    "end)");
  assert.deepEqual(at(lintPlace([counter], ONLY), "D2"), []);
  const cheat = C("StarterGui.Hud.Cheat", "local player = game:GetService(\"Players\").LocalPlayer", "local coins = player.leaderstats.Coins", "coins.Value = coins.Value + 100");
  assert.deepEqual(at(lintPlace([cheat], ONLY), "D2"), [["StarterGui.Hud.Cheat", 3, "high"]]);
});

test("the write hook reads client context from type, a client RunContext, or a client path when no type is given", async () => {
  const local = fixture("d2-receipt.client.luau");
  const lines = (s) => writeWarnings([s]).map((x) => x.text.split(":")[0]);
  const d2 = (path) => [`${path} D2 line ${lineOf(local, "MarketplaceService.ProcessReceipt =")}`, `${path} D2 line ${lineOf(local, "coins.Value = coins.Value + 100")}`];
  const shop = "StarterPlayer.StarterPlayerScripts.Shop";
  assert.deepEqual(lines({ path: shop, source: local }), d2(shop));
  assert.deepEqual(lines({ path: "ReplicatedStorage.Shop", source: local, type: "Script", run_context: "Client" }), d2("ReplicatedStorage.Shop"));
  assert.deepEqual(lines({ path: "ServerScriptService.Shop", source: local }), []);
  // overwriting a client script by path: D2, and its ProcessReceipt isn't a second owner (no grep, no receipt_owner)
  const d = translate("script", { action: "write", items: [{ path: shop, source: local }] });
  const calls = [];
  const grep = { matches: [{ path: "ServerScriptService.Receipts", line: 2, text: "MarketplaceService.ProcessReceipt = function(receiptInfo)" }], count: 1 };
  const send = async (command) => (calls.push(command), command === "script_grep" ? grep : { ok: true, written: [{ path: shop }] });
  const r = await runGuardedCall(d.command, d.payload, d.approve, { send, label: "script write" });
  assert.equal(r.guard_warnings, undefined);
  assert.ok(!calls.includes("script_grep"));
  assert.deepEqual(r.warnings.map((t) => t.split(":")[0]), d2(shop));
});

test("D1 (receipt_owner) at write time: a grep hit under a client container isn't an owner, and grep hits are said to be a text search", async () => {
  const d = translate("script", { action: "write", items: [{ path: "ServerScriptService.VipShop", source: fixture("d1-vip.server.luau") }] });
  const write = (matches) => runGuardedCall(d.command, d.payload, d.approve, {
    send: async (command) => (command === "script_grep" ? { matches, count: matches.length } : { ok: true, written: [{ path: "ServerScriptService.VipShop" }] }),
    label: "script write",
  });
  const hud = { path: "StarterGui.Shop.Client", line: 3, text: "MarketplaceService.ProcessReceipt = function(receiptInfo)" };
  assert.equal((await write([hud])).guard_warnings, undefined);
  const both = await write([hud, { path: "ServerScriptService.Shop", line: 7, text: "MarketplaceService.ProcessReceipt = function(receiptInfo)" }]);
  assert.equal(both.guard_warnings.length, 1);
  assert.ok(!both.guard_warnings[0].why.includes("StarterGui"));
  assert.match(both.guard_warnings[0].why, /ServerScriptService\.Shop:7: .*found by a text search/);
});

test("D3 reads the record where it is kept: pcall(store.Op, store, ...), a wrapper given a closure, save() and DataStore2 logs, session caches; a record never checked is D3", () => {
  const handler = (path, head, body) => S(path, MPS, PLAYERS, ...head,
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    PLAYER_OF,
    ...body,
    `\treturn ${GRANTED}`,
    "end");
  const productCheck = `\tif not player or receiptInfo.ProductId ~= 123456 then return ${NOT_YET} end`;
  const quiet = {
    "pcall(store.GetAsync, store, key)": [handler("ServerScriptService.Receipts", [STORE("Receipts", "receiptStore")], [
      productCheck,
      "\tlocal receiptKey = tostring(receiptInfo.PurchaseId)",
      "\tlocal ok, alreadyGranted = pcall(receiptStore.GetAsync, receiptStore, receiptKey)",
      `\tif not ok then return ${NOT_YET} end`,
      `\tif alreadyGranted then return ${GRANTED} end`,
      "\tplayer:SetAttribute(\"Coins\", (player:GetAttribute(\"Coins\") or 0) + 100)",
      "\tlocal saved = pcall(receiptStore.SetAsync, receiptStore, receiptKey, true)",
      `\tif not saved then return ${NOT_YET} end`,
    ])],
    "a data wrapper given a closure": [
      M("ServerScriptService.DataService", STORE("PlayerData"),
        "local DataService = {}",
        "function DataService.Update(player, transform)",
        "\treturn pcall(function()",
        "\t\treturn store:UpdateAsync(\"Player_\" .. player.UserId, function(current)",
        "\t\t\treturn transform(current or { Coins = 0, Purchases = {} })",
        "\t\tend)",
        "\tend)",
        "end",
        "return DataService"),
      handler("ServerScriptService.Receipts", ["local DataService = require(game:GetService(\"ServerScriptService\").DataService)"], [
        productCheck,
        "\tlocal purchaseId = receiptInfo.PurchaseId",
        "\tlocal ok = DataService.Update(player, function(data)",
        "\t\tif data.Purchases[purchaseId] then return data end",
        "\t\tdata.Coins += 100",
        "\t\tdata.Purchases[purchaseId] = true",
        "\t\treturn data",
        "\tend)",
        `\tif not ok then return ${NOT_YET} end`,
      ]),
    ],
    "a document's save()": [handler("ServerScriptService.Receipts", ["local documents = {}"], [
      "\tlocal document = player and documents[player]",
      `\tif not document or receiptInfo.ProductId ~= 123456 then return ${NOT_YET} end`,
      "\tlocal data = document:read()",
      `\tif table.find(data.purchaseIds, receiptInfo.PurchaseId) then return ${GRANTED} end`,
      "\tlocal purchaseIds = table.clone(data.purchaseIds)",
      "\ttable.insert(purchaseIds, receiptInfo.PurchaseId)",
      "\tdocument:write(table.freeze({ coins = data.coins + 100, purchaseIds = table.freeze(purchaseIds) }))",
      "\tlocal ok = pcall(function() document:save():expect() end)",
      `\tif not ok then return ${NOT_YET} end`,
    ])],
    "a DataStore2-style log": [handler("ServerScriptService.Receipts", ["local DataStore2 = require(game:GetService(\"ServerScriptService\").DataStore2)"], [
      productCheck,
      "\tlocal receiptLog = DataStore2(\"receipts\", player)",
      "\tlocal seen = receiptLog:Get({})",
      `\tif seen[receiptInfo.PurchaseId] then return ${GRANTED} end`,
      "\tDataStore2(\"coins\", player):Increment(100)",
      "\tseen[receiptInfo.PurchaseId] = true",
      "\treceiptLog:Set(seen)",
      "\tlocal ok = pcall(function() receiptLog:SaveAsync():expect() end)",
      `\tif not ok then return ${NOT_YET} end`,
    ])],
    "a Profiles table": [handler("ServerScriptService.Data", ["local Profiles = {}"], [
      "\tlocal profile = player and Profiles[player]",
      `\tif not profile or receiptInfo.ProductId ~= 123456 then return ${NOT_YET} end`,
      `\tif Profiles[player].Data.Purchases[receiptInfo.PurchaseId] then return ${GRANTED} end`,
      "\tProfiles[player].Data.Coins += 100",
      "\tProfiles[player].Data.Purchases[receiptInfo.PurchaseId] = true",
      "\tProfiles[player]:Save()",
    ])],
    "a session table saved by UpdateAsync": [handler("ServerScriptService.Data", [STORE("PlayerData"), "local sessionData = {}",
      "local function save(player)",
      "\treturn pcall(function()",
      "\t\tstore:UpdateAsync(\"P_\" .. player.UserId, function() return sessionData[player] end)",
      "\tend)",
      "end"], [
      `\tif not player or not sessionData[player] or receiptInfo.ProductId ~= 123456 then return ${NOT_YET} end`,
      `\tif sessionData[player].Purchases[receiptInfo.PurchaseId] then return ${GRANTED} end`,
      "\tsessionData[player].Coins += 100",
      "\tsessionData[player].Purchases[receiptInfo.PurchaseId] = true",
      `\tif not save(player) then return ${NOT_YET} end`,
    ])],
  };
  for (const [name, nodes] of Object.entries(quiet)) {
    const r = lintPlace(nodes, ONLY);
    assert.deepEqual(highOrMedium(r), [], `${name}: ${JSON.stringify(r.issues)}`);
  }
  // granted, then the PurchaseId written but never read: a retried receipt is granted again
  const writeOnly = handler("ServerScriptService.Receipts", [STORE("History", "history")], [
    productCheck,
    "\tplayer:SetAttribute(\"Coins\", (player:GetAttribute(\"Coins\") or 0) + 100)",
    "\tpcall(function() history:SetAsync(receiptInfo.PurchaseId, true) end)",
  ]);
  const d3 = lintPlace([writeOnly], ONLY).issues.filter((i) => i.rule === "D3");
  assert.deepEqual(d3.map((i) => [i.line, i.severity]), [[lastLineOf(writeOnly.source, "PurchaseGranted"), "medium"]]);
  assert.match(d3[0].hint, /recorded but never checked/);
});

test("D7: a session table filled only after the load succeeded, or a safeToSave flag, guards the save (also when the save's local reuses a name); a table filled on failure too doesn't", () => {
  const head = ["local DataStoreService = game:GetService(\"DataStoreService\")", PLAYERS, "local dataStore = DataStoreService:GetDataStore(\"Coins\")"];
  const filledOnLoad = S("ServerScriptService.Data", ...head,
    "local sessionData = {}",
    "Players.PlayerAdded:Connect(function(player)",
    "\tlocal ok, saved = pcall(function() return dataStore:GetAsync(player.UserId) end)",
    "\tif not ok then",
    "\t\tplayer:Kick(\"Data failed to load\")",
    "\t\treturn",
    "\tend",
    "\tsessionData[player] = saved or { Coins = 0 }",
    "end)",
    "local function save(player)",
    "\tlocal data = sessionData[player]",
    "\tif not data then return false end",
    "\treturn pcall(function() dataStore:UpdateAsync(player.UserId, function() return data end) end)",
    "end",
    "Players.PlayerRemoving:Connect(save)");
  const safeToSave = S("ServerScriptService.Data", ...head,
    "local coinsOf = {}",
    "local safeToSave = {}",
    "Players.PlayerAdded:Connect(function(player)",
    "\tlocal ok, coins = pcall(function() return dataStore:GetAsync(player.UserId) end)",
    "\tif ok then",
    "\t\tcoinsOf[player] = coins or 0",
    "\t\tsafeToSave[player] = true",
    "\tend",
    "end)",
    "Players.PlayerRemoving:Connect(function(player)",
    "\tif not safeToSave[player] then return end",
    "\tpcall(function() dataStore:SetAsync(player.UserId, coinsOf[player]) end)",
    "end)");
  // the load's local and the save's are both `data`: the guard reads the save's
  const reused = S("ServerScriptService.Data", ...head,
    "local sessionData = {}",
    "Players.PlayerAdded:Connect(function(player)",
    "\tlocal ok, data = pcall(function() return dataStore:GetAsync(player.UserId) end)",
    "\tif not ok then",
    "\t\tplayer:Kick(\"Data failed to load\")",
    "\t\treturn",
    "\tend",
    "\tsessionData[player] = data or { Coins = 0 }",
    "end)",
    "local function save(player)",
    "\tlocal data = sessionData[player]",
    "\tif not data then return false end",
    "\treturn pcall(function() dataStore:UpdateAsync(player.UserId, function() return data end) end)",
    "end",
    "Players.PlayerRemoving:Connect(save)");
  for (const n of [filledOnLoad, safeToSave, reused]) assert.deepEqual(at(lintPlace([n], ONLY), "D7"), [], n.source);
  const always = S("ServerScriptService.Data", ...head,
    "local sessionData = {}",
    "Players.PlayerAdded:Connect(function(player)",
    "\tlocal ok, coins = pcall(function() return dataStore:GetAsync(player.UserId) end)",
    "\tsessionData[player] = if ok and coins then coins else 0",
    "end)",
    "Players.PlayerRemoving:Connect(function(player)",
    "\tlocal coins = sessionData[player]",
    "\tpcall(function() dataStore:SetAsync(player.UserId, coins) end)",
    "end)");
  const d7 = lintPlace([always], ONLY).issues.filter((i) => i.rule === "D7");
  assert.deepEqual(d7.map((i) => [i.line, i.severity]), [[11, "medium"]]);
  assert.match(d7[0].hint, /session table only after the load succeeded/);
});

test("D9: a retry helper that pcalls its callback and pcall(self.read, ...) protect; a pcall'd GetAsync then SetAsync of a changed value is a read-modify-write", () => {
  const retries = M("ServerScriptService.DataStoreWrapper", STORE("Main", "mainStore"),
    "local MAX_RETRIES = 3",
    "local Wrapper = {}",
    "local function withRetries(label, callback)",
    "\tfor attempt = 1, MAX_RETRIES do",
    "\t\tlocal results = table.pack(pcall(callback))",
    "\t\tif results[1] then return table.unpack(results, 2, results.n) end",
    "\t\ttask.wait(attempt)",
    "\tend",
    "\terror(label .. \" failed\")",
    "end",
    "function Wrapper.load(key)",
    "\treturn withRetries(\"Load\", function() return mainStore:GetAsync(key) end)",
    "end",
    "function Wrapper.save(key, value)",
    "\treturn withRetries(\"Save\", function() return mainStore:UpdateAsync(key, function() return value end) end)",
    "end",
    "return Wrapper");
  const methods = M("ServerScriptService.DataManager", STORE("Main"),
    "local DataManager = {}",
    "function DataManager.read(self, player)",
    "\treturn store:GetAsync(\"P_\" .. player.UserId)",
    "end",
    "function DataManager.write(self, player, value)",
    "\treturn store:UpdateAsync(\"P_\" .. player.UserId, function() return value end)",
    "end",
    "function DataManager:load(player)",
    "\tlocal ok, data = pcall(self.read, self, player)",
    "\treturn ok and data",
    "end",
    "function DataManager:save(player, value)",
    "\treturn pcall(DataManager.write, self, player, value)",
    "end",
    "return DataManager");
  for (const n of [retries, methods]) assert.deepEqual(at(lintPlace([n], ONLY), "D9"), [], n.path);
  const rmw = (get, change, set) => S("ServerScriptService.Coins", STORE("Coins"),
    "local function add(player, amount)",
    "\tlocal key = \"C_\" .. player.UserId",
    get,
    "\tif not ok or not coins then return end",
    ...change,
    set,
    "end");
  const forms = {
    "pcall(function) then a sum": rmw("\tlocal ok, coins = pcall(function() return store:GetAsync(key) end)", [], "\tpcall(function() store:SetAsync(key, coins + amount) end)"),
    "pcall(store.GetAsync, store, key)": rmw("\tlocal ok, coins = pcall(store.GetAsync, store, key)", [], "\tpcall(store.SetAsync, store, key, coins + amount)"),
    "a field changed first": rmw("\tlocal ok, coins = pcall(function() return store:GetAsync(key) end)", ["\tcoins.Total += amount"], "\tpcall(function() store:SetAsync(key, coins) end)"),
  };
  for (const [name, n] of Object.entries(forms)) {
    const d9 = lintPlace([n], ONLY).issues.filter((i) => i.rule === "D9");
    assert.deepEqual(d9.map((i) => [i.line, i.severity]), [[lastLineOf(n.source, "SetAsync"), "medium"]], name);
    assert.match(d9[0].hint, /UpdateAsync/, name);
  }
  // a cached table saved as it is isn't a read-modify-write
  const cache = S("ServerScriptService.Coins", STORE("Coins"),
    "local cache = {}",
    "local function load(player)",
    "\tlocal ok, data = pcall(function() return store:GetAsync(player.UserId) end)",
    "\tif ok then cache[player] = data or { Coins = 0 } end",
    "end",
    "local function save(player)",
    "\tlocal data = cache[player]",
    "\tpcall(function() store:SetAsync(player.UserId, data) end)",
    "end");
  assert.deepEqual(at(lintPlace([cache], ONLY), "D9"), []);
});

test("D8: a numeric wait loop and a wait helper aren't the player loop; a spawned X.Save and a return in a loop over the data cache are", () => {
  const head = ["local DataStoreService = game:GetService(\"DataStoreService\")", PLAYERS, "local store = DataStoreService:GetDataStore(\"PlayerData\")"];
  const counted = S("ServerScriptService.Saver", ...head,
    "local MAX_PLAYER_SAVE_WAIT = 25",
    "local pendingSaves = 0",
    "local function save(player)",
    "\tpendingSaves += 1",
    "\tpcall(function() store:SetAsync(\"P_\" .. player.UserId, 1) end)",
    "\tpendingSaves -= 1",
    "end",
    "game:BindToClose(function()",
    "\tfor _, player in Players:GetPlayers() do",
    "\t\ttask.spawn(save, player)",
    "\tend",
    "\tfor _ = 1, MAX_PLAYER_SAVE_WAIT do",
    "\t\tif pendingSaves == 0 then break end",
    "\t\ttask.wait(1)",
    "\tend",
    "end)");
  const helper = S("ServerScriptService.Saver", ...head,
    "local activeSaves = {}",
    "local function savePlayer(player)",
    "\tactiveSaves[player] = true",
    "\tpcall(function() store:SetAsync(\"P_\" .. player.UserId, 1) end)",
    "\tactiveSaves[player] = nil",
    "end",
    "local function waitForActiveSaves()",
    "\twhile next(activeSaves) ~= nil do",
    "\t\ttask.wait()",
    "\tend",
    "end",
    "game:BindToClose(function()",
    "\tfor _, player in Players:GetPlayers() do",
    "\t\ttask.spawn(savePlayer, player)",
    "\tend",
    "\twaitForActiveSaves()",
    "end)");
  for (const n of [counted, helper]) {
    assert.deepEqual(at(lintPlace([n], ONLY), "D8"), [], n.source);
    assert.deepEqual(writeWarnings([{ path: n.path, source: n.source, type: "Script" }]), []);
  }
  const manager = "local DataManager = require(game:GetService(\"ServerScriptService\").DataManager)";
  const spawned = S("ServerScriptService.Close", PLAYERS, manager,
    "game:BindToClose(function()",
    "\tfor _, player in Players:GetPlayers() do",
    "\t\ttask.spawn(DataManager.Save, player)",
    "\tend",
    "end)");
  assert.deepEqual(at(lintPlace([spawned], ONLY), "D8"), [["ServerScriptService.Close", 5, "medium"]]);
  const cacheLoop = S("ServerScriptService.Close", manager,
    "game:BindToClose(function()",
    "\tfor userId, data in DataManager.Cache do",
    "\t\tif data.dirty == false then return end",
    "\t\tDataManager:Save(userId)",
    "\tend",
    "end)");
  assert.deepEqual(at(lintPlace([cacheLoop], ONLY), "D8"), [["ServerScriptService.Close", 4, "high"]]);
});

test("D6: keep-the-best mirrors are fine; an ordered store accumulating is medium, or low when a standard store is written too", () => {
  const ordered = (path, ...lines) => S(path, "local DataStoreService = game:GetService(\"DataStoreService\")", ...lines);
  const most = ordered("ServerScriptService.Coins",
    "local dataStore = DataStoreService:GetDataStore(\"Coins\")",
    "local leaderboard = DataStoreService:GetOrderedDataStore(\"TopCoins\")",
    "local function mirror(player, coins)",
    "\tpcall(function() dataStore:SetAsync(player.UserId, coins) end)",
    "\tpcall(function()",
    "\t\tleaderboard:UpdateAsync(player.UserId, function(old) return math.max(old or 0, coins) end)",
    "\tend)",
    "end");
  const best = ordered("ServerScriptService.Times",
    "local bestTimes = DataStoreService:GetOrderedDataStore(\"BestTimes\")",
    "local data = {}",
    "local function mirror(player)",
    "\tlocal bestMs = data[player].BestTimeMs",
    "\tpcall(function()",
    "\t\tbestTimes:UpdateAsync(\"P_\" .. player.UserId, function(stored)",
    "\t\t\tif stored ~= nil and stored <= bestMs then return nil end",
    "\t\t\treturn bestMs",
    "\t\tend)",
    "\tend)",
    "end");
  const compared = ordered("ServerScriptService.Times",
    "local main = DataStoreService:GetDataStore(\"PlayerData\")",
    "local board = DataStoreService:GetOrderedDataStore(\"Best\")",
    "local function finish(player, t, data)",
    "\tpcall(function() main:UpdateAsync(\"P_\" .. player.UserId, function() return data end) end)",
    "\tlocal key = tostring(player.UserId)",
    "\tlocal ok, old = pcall(function() return board:GetAsync(key) end)",
    "\tif ok and (old == nil or t < old) then pcall(function() board:SetAsync(key, t) end) end",
    "end");
  for (const n of [most, best, compared]) assert.deepEqual(at(lintPlace([n], ONLY), "D6"), [], n.source);
  const adds = ordered("ServerScriptService.Coins",
    "local coins = DataStoreService:GetOrderedDataStore(\"Coins\")",
    "local function add(player, n)",
    "\tpcall(function() coins:UpdateAsync(player.UserId, function(old) return (old or 0) + n end) end)",
    "end");
  assert.deepEqual(at(lintPlace([adds], ONLY), "D6"), [["ServerScriptService.Coins", 2, "medium"]]);
  const counter = ordered("ServerScriptService.Wins",
    "local main = DataStoreService:GetDataStore(\"PlayerData\")",
    "local winsBoard = DataStoreService:GetOrderedDataStore(\"Wins\")",
    "local function onWin(player, data)",
    "\tdata.Wins += 1",
    "\tpcall(function() main:UpdateAsync(\"P_\" .. player.UserId, function() return data end) end)",
    "\tpcall(function() winsBoard:IncrementAsync(player.UserId, 1) end)",
    "end");
  assert.deepEqual(at(lintPlace([counter], ONLY), "D6"), [["ServerScriptService.Wins", 3, "low"]]);
});

test("a scoped, stopped or skipped scan with no ProcessReceipt read: the prompted ids are unresolved and partial, never a high D13", async () => {
  const buy = buyer(1234567);
  const full = lintPlace([buy], ONLY);
  assert.deepEqual(at(full, "D13"), [["StarterGui.Shop.Buy", 3, "high"]]);
  assert.equal(full.receipt_map.partial, undefined);
  const unreadable = { path: "ServerScriptService.Receipts", class: "Script", runs: "server", source_unreadable: true };
  for (const r of [lintPlace([buy], { ...ONLY, partial: true }), lintPlace([buy, unreadable], ONLY)]) {
    assert.deepEqual(at(r, "D13"), []);
    assert.deepEqual(r.receipt_map.unhandled, []);
    assert.deepEqual(r.receipt_map.unresolved, [1234567]);
    assert.equal(r.receipt_map.partial, true);
  }
  // with a running owner read, a partial scan still reports what it can see
  const owner = S("ServerScriptService.Receipts", MPS,
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    `\tif receiptInfo.ProductId ~= 123456 then return ${NOT_YET} end`,
    `\treturn ${GRANTED}`,
    "end");
  assert.deepEqual(at(lintPlace([owner, buy], { ...ONLY, partial: true }), "D13"), [["StarterGui.Shop.Buy", 3, "high"]]);
  // script lint passes scope/paths and a stopped scan as partial, and says why in its note
  const page = (cursor) => ({ ok: true, scripts_only: true, nodes: cursor === "c2" ? [] : [buy], total: 1, cursor: cursor ?? null, mark: cursor ? "m" : undefined });
  const scoped = await runScriptLint({ scope: "StarterGui", rules: ["receipts"] }, { send: async () => page() });
  assert.deepEqual(scoped.issues.filter((i) => i.rule === "D13"), []);
  assert.equal(scoped.receipt_map.partial, true);
  assert.ok(scoped.note.includes(RECEIPT_PARTIAL_NOTE));
  const whole = await runScriptLint({ rules: ["receipts"] }, { send: async () => page() });
  assert.deepEqual(whole.issues.filter((i) => i.rule === "D13").map((i) => i.severity), ["high"]);
  assert.equal(whole.note, undefined);
  // monetize check's receipt_map from a scan stopped at its page limit
  const stopped = await receiptMapFor({ send: async (c, p) => page(p.cursor ? "c2" : "c1"), maxPages: 2 });
  assert.equal(stopped.truncated, true);
  assert.equal(stopped.partial, true);
  assert.deepEqual(stopped.receipt_map.unresolved, [1234567]);
});
