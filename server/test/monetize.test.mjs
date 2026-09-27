import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  openCloudKey, lookupUniverse, listItems, createItem, updateItem, placeSettings, checkScripts, runMonetize,
} from "../lib/monetize.mjs";

const KEY = "SECRET-KEY-123";
const ENV = { ROBLOX_OPEN_CLOUD_API_KEY: KEY };

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const empty = (status = 204) => new Response(null, { status });

// A fake apis.roblox.com: `routes` maps "METHOD /path" to a handler(url, init).
// Every call is recorded as { method, url: URL, headers, body }.
function fakeRoblox(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || "GET";
    calls.push({ method, url: u, headers: init.headers || {}, body: init.body });
    const handler = routes[`${method} ${u.pathname}`];
    if (u.host !== "apis.roblox.com" || !handler) throw new Error(`unexpected request ${method} ${url}`);
    return handler(u, init);
  };
  return { fetchImpl, calls };
}

const PRODUCT = (id, name, price, isForSale = true) => ({
  productId: id, name, description: "", universeId: 42, isForSale,
  priceInformation: { defaultPriceInRobux: price, enabledFeatures: [] },
});
const PASS = (id, name, price, isForSale = true) => ({
  gamePassId: id, name, description: "", isForSale,
  priceInformation: price === null ? null : { defaultPriceInRobux: price, enabledFeatures: [] },
});

const PRODUCTS_PATH = "/developer-products/v2/universes/42/developer-products";
const PASSES_PATH = "/game-passes/v1/universes/42/game-passes";

// ── key and universe ────────────────────────────────────────────────────────

test("openCloudKey needs only the API key, trimmed", () => {
  assert.equal(openCloudKey({ ROBLOX_OPEN_CLOUD_API_KEY: "  k  " }), "k");
  assert.equal(openCloudKey({}), null);
});

test("every Open Cloud call without a key says which variable and scopes to set", async () => {
  const roblox = fakeRoblox({});
  const r = await listItems({ universe: 42 }, { fetchImpl: roblox.fetchImpl, env: {} });
  assert.match(r.error, /ROBLOX_OPEN_CLOUD_API_KEY/);
  assert.match(r.error, /developer-product:read/);
  assert.equal(roblox.calls.length, 0);
});

test("lookupUniverse asks the public endpoint without the key", async () => {
  const roblox = fakeRoblox({ "GET /universes/v1/places/777/universe": () => json({ universeId: 42 }) });
  const r = await lookupUniverse(777, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r, { universe: 42 });
  assert.equal(roblox.calls[0].headers["x-api-key"], undefined);
});

test("lookupUniverse reports a place that has no universe", async () => {
  const roblox = fakeRoblox({ "GET /universes/v1/places/5/universe": () => json({ universeId: null }) });
  const r = await lookupUniverse(5, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /no universe/);
});

// ── list ────────────────────────────────────────────────────────────────────

test("list reads every page of products and passes with the key", async () => {
  const roblox = fakeRoblox({
    [`GET ${PRODUCTS_PATH}/creator`]: (u) => u.searchParams.get("pageToken") === "p2"
      ? json({ developerProducts: [PRODUCT(12, "Residue 500", 99)], nextPageToken: null })
      : json({ developerProducts: [PRODUCT(11, "Residue 100", 25)], nextPageToken: "p2" }),
    [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [PASS(21, "VIP", 199, false)], nextPageToken: "" }),
  });
  const r = await listItems({ universe: 42 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r, {
    universe: 42,
    products: [
      { id: 11, name: "Residue 100", price: 25, for_sale: true },
      { id: 12, name: "Residue 500", price: 99, for_sale: true },
    ],
    passes: [{ id: 21, name: "VIP", price: 199, for_sale: false }],
  });
  assert.ok(roblox.calls.every((c) => c.headers["x-api-key"] === KEY));
  assert.equal(roblox.calls.length, 3);
});

test("list of one kind asks only for that kind", async () => {
  const roblox = fakeRoblox({
    [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [PASS(21, "VIP", null)], nextPageToken: null }),
  });
  const r = await listItems({ universe: 42, kind: "pass" }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r, { universe: 42, passes: [{ id: 21, name: "VIP", price: null, for_sale: true }] });
});

test("list keeps the kind that worked and explains the one the key can't read", async () => {
  const roblox = fakeRoblox({
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({ developerProducts: [PRODUCT(11, "Residue 100", 25)], nextPageToken: null }),
    [`GET ${PASSES_PATH}/creator`]: () => json({ errors: [{ code: 0, message: "Insufficient scope" }] }, 403),
  });
  const r = await listItems({ universe: 42 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.products.length, 1);
  assert.match(r.passes_error, /HTTP 403/);
  assert.match(r.passes_error, /Insufficient scope/);
  assert.match(r.passes_error, /game-pass:read/);
  assert.equal(r.error, undefined);
});

test("list fails as a whole when neither kind can be read, and never leaks the key", async () => {
  const roblox = fakeRoblox({
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({ errors: [{ code: 0, message: "Invalid API Key" }] }, 401),
    [`GET ${PASSES_PATH}/creator`]: () => json({ errors: [{ code: 0, message: "Invalid API Key" }] }, 401),
  });
  const r = await listItems({ universe: 42 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /Invalid API Key/);
  assert.ok(!JSON.stringify(r).includes(KEY));
});

test("a 401 blames the key itself, not its scopes", async () => {
  const roblox = fakeRoblox({
    [`GET ${PASSES_PATH}/creator`]: () => json({ errors: [{ code: 0, message: "Invalid API Key" }] }, 401),
  });
  const r = await listItems({ universe: 42, kind: "pass" }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /HTTP 401 Invalid API Key/);
  assert.match(r.error, /expired/);
  assert.doesNotMatch(r.error, /scope/);
});

test("a 403 names the scope, and Roblox's field reads as a note", async () => {
  // The body Roblox sent for a universe the key's owner can't edit (2026-09-27).
  const roblox = fakeRoblox({
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({
      errorCode: "UnauthorizedUniverseAccess",
      errorMessage: "The user is not authorized to access universe with ID: 42.",
      field: "universe: 42", hint: null,
    }, 403),
  });
  const r = await listItems({ universe: 42, kind: "product" }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /HTTP 403 UnauthorizedUniverseAccess: The user is not authorized to access universe with ID: 42\. \(universe: 42\)/);
  assert.match(r.error, /developer-product:read/);
});

test("a rate-limited call says when to try again", async () => {
  const roblox = fakeRoblox({
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({}, 429, { "retry-after": "7" }),
  });
  const r = await listItems({ universe: 42, kind: "product" }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /429/);
  assert.match(r.error, /7 s/);
});

// ── create / update ─────────────────────────────────────────────────────────

test("create product posts a multipart form and returns the new id", async () => {
  const roblox = fakeRoblox({
    [`POST ${PRODUCTS_PATH}`]: () => json(PRODUCT(9001, "Residue 100", 25)),
  });
  const r = await createItem({ universe: 42, kind: "product", name: "Residue 100", price: 25, description: "100 Residue" },
    { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r, { created: { kind: "product", id: 9001, name: "Residue 100", price: 25, for_sale: true } });
  const form = roblox.calls[0].body;
  assert.ok(form instanceof FormData);
  assert.equal(form.get("name"), "Residue 100");
  assert.equal(form.get("price"), "25");
  assert.equal(form.get("isForSale"), "true");
  assert.equal(form.get("description"), "100 Residue");
  assert.equal(form.get("imageFile"), null);
  assert.equal(roblox.calls[0].headers["x-api-key"], KEY);
});

test("create pass sends the icon file and reads gamePassId", async () => {
  const icon = join(tmpdir(), "mcp-monetize-icon.png");
  writeFileSync(icon, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  try {
    const roblox = fakeRoblox({ [`POST ${PASSES_PATH}`]: () => json(PASS(3003, "VIP", 199)) });
    const r = await createItem({ universe: 42, kind: "pass", name: "VIP", price: 199, icon },
      { fetchImpl: roblox.fetchImpl, env: ENV });
    assert.equal(r.created.id, 3003);
    assert.equal(r.created.kind, "pass");
    const file = roblox.calls[0].body.get("imageFile");
    assert.equal(file.name, "mcp-monetize-icon.png");
    assert.equal(file.type, "image/png");
  } finally {
    rmSync(icon, { force: true });
  }
});

test("create refuses a bad price or icon before calling Roblox", async () => {
  const roblox = fakeRoblox({});
  const deps = { fetchImpl: roblox.fetchImpl, env: ENV };
  assert.match((await createItem({ universe: 42, kind: "product", name: "X", price: 0 }, deps)).error, /whole number of Robux/);
  assert.match((await createItem({ universe: 42, kind: "product", name: "X", price: 2.5 }, deps)).error, /whole number of Robux/);
  assert.match((await createItem({ universe: 42, kind: "product", name: "X", price: 5, icon: "C:/x/icon.gif" }, deps)).error, /\.png/);
  assert.match((await createItem({ universe: 42, kind: "thing", name: "X", price: 5 }, deps)).error, /product or pass/);
  assert.equal(roblox.calls.length, 0);
});

test("create without a price is allowed only off sale", async () => {
  const roblox = fakeRoblox({ [`POST ${PASSES_PATH}`]: () => json(PASS(3004, "Later", null, false)) });
  const deps = { fetchImpl: roblox.fetchImpl, env: ENV };
  assert.match((await createItem({ universe: 42, kind: "pass", name: "Later" }, deps)).error, /price/);
  const r = await createItem({ universe: 42, kind: "pass", name: "Later", for_sale: false }, deps);
  assert.equal(r.created.for_sale, false);
  assert.equal(roblox.calls[0].body.get("isForSale"), "false");
  assert.equal(roblox.calls[0].body.get("price"), null);
});

test("Roblox's own error fields reach the message", async () => {
  const roblox = fakeRoblox({
    [`POST ${PRODUCTS_PATH}`]: () => json({ errorCode: "DuplicateProductName", errorMessage: "A product with this name exists.", field: "name", hint: null }, 400),
  });
  const r = await createItem({ universe: 42, kind: "product", name: "Residue 100", price: 25 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /HTTP 400/);
  assert.match(r.error, /DuplicateProductName/);
  assert.match(r.error, /A product with this name exists/);
});

test("update patches only the given fields, then reads the item back", async () => {
  const roblox = fakeRoblox({
    [`PATCH ${PRODUCTS_PATH}/9001`]: () => empty(204),
    [`GET ${PRODUCTS_PATH}/9001/creator`]: () => json(PRODUCT(9001, "Residue 100", 30, false)),
  });
  const r = await updateItem({ universe: 42, kind: "product", id: 9001, price: 30, for_sale: false },
    { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r, { updated: { kind: "product", id: 9001, name: "Residue 100", price: 30, for_sale: false } });
  const form = roblox.calls[0].body;
  assert.equal(form.get("price"), "30");
  assert.equal(form.get("isForSale"), "false");
  assert.equal(form.get("name"), null);
  assert.equal(form.get("description"), null);
});

test("update with nothing to change is refused", async () => {
  const roblox = fakeRoblox({});
  const r = await updateItem({ universe: 42, kind: "pass", id: 5 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /nothing to change/);
});

// ── settings ────────────────────────────────────────────────────────────────

const PLACE_PATH = "/cloud/v2/universes/42/places/777";

test("settings reads the place's name and server size", async () => {
  const roblox = fakeRoblox({
    [`GET ${PLACE_PATH}`]: () => json({ path: "universes/42/places/777", displayName: "Night Shift", description: "", serverSize: 12, root: true }),
  });
  const r = await placeSettings({ universe: 42, place: 777 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r, { universe: 42, place: 777, name: "Night Shift", server_size: 12, root: true });
});

test("settings with server_size patches only serverSize", async () => {
  const roblox = fakeRoblox({
    [`PATCH ${PLACE_PATH}`]: () => json({ path: "universes/42/places/777", displayName: "Night Shift", serverSize: 4, root: true }),
  });
  const r = await placeSettings({ universe: 42, place: 777, server_size: 4 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.server_size, 4);
  assert.equal(r.updated, true);
  const call = roblox.calls[0];
  assert.equal(call.url.searchParams.get("updateMask"), "serverSize");
  assert.deepEqual(JSON.parse(call.body), { serverSize: 4 });
  assert.equal(call.headers["content-type"], "application/json");
});

test("settings finds the root place when no place is given", async () => {
  const roblox = fakeRoblox({
    "GET /cloud/v2/universes/42": () => json({ path: "universes/42", rootPlace: "universes/42/places/777" }),
    [`GET ${PLACE_PATH}`]: () => json({ displayName: "Night Shift", serverSize: 12, root: true }),
  });
  const r = await placeSettings({ universe: 42 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.place, 777);
});

test("settings explains a Team Create conflict and a bad server size", async () => {
  const roblox = fakeRoblox({ [`PATCH ${PLACE_PATH}`]: () => json({ code: "ABORTED", message: "conflict" }, 409) });
  const deps = { fetchImpl: roblox.fetchImpl, env: ENV };
  assert.match((await placeSettings({ universe: 42, place: 777, server_size: 4 }, deps)).error, /Team Create/);
  assert.match((await placeSettings({ universe: 42, place: 777, server_size: 0 }, deps)).error, /whole number/);
});

// ── check ───────────────────────────────────────────────────────────────────

const ITEMS = {
  products: [
    { id: 1111111, name: "Residue 100", price: 25, for_sale: true },
    { id: 2222222, name: "Residue 500", price: 99, for_sale: true },
    { id: 3333333, name: "Old pack", price: 10, for_sale: false },
  ],
  passes: [{ id: 4444444, name: "VIP", price: 199, for_sale: true }],
};
const at = (path, line, text) => ({ path, line, text });

test("check sorts script ids into used, unknown, placeholders, unused, off-sale, and mismatches", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("ReplicatedStorage.GameConfig", 3, `{ Key = "Residue100", ProductId = 1111111, Residue = 100, Price = 25 },`),
      at("ReplicatedStorage.GameConfig", 4, `{ Key = "Residue500", ProductId = 0, Residue = 500 },`),
      at("ReplicatedStorage.GameConfig", 5, `{ Key = "Residue900", ProductId = 1234567, Residue = 900 },`),
      at("ServerScriptService.Shop", 10, `if MarketplaceService:UserOwnsGamePassAsync(id, 3333333) then`),
      at("ServerScriptService.Shop", 11, `local VIP_PASS = 4444444 -- price 199`),
      at("ServerScriptService.Shop", 12, `local PASS_ICON = "rbxassetid://987654321"`),
      at("ServerScriptService.Shop", 13, `local VIP_PRICE_ROBUX = 150 -- VIP pass 4444444`),
    ],
  });
  assert.deepEqual(r.used.map((u) => u.id), [1111111, 3333333, 4444444]);
  assert.deepEqual(r.unknown_ids, [{ id: 1234567, at: "ReplicatedStorage.GameConfig:5", text: `{ Key = "Residue900", ProductId = 1234567, Residue = 900 },` }]);
  assert.deepEqual(r.placeholders.map((p) => p.at), ["ReplicatedStorage.GameConfig:4"]);
  assert.deepEqual(r.unused, [{ kind: "product", id: 2222222, name: "Residue 500" }]);
  assert.deepEqual(r.off_sale.map((o) => o.id), [3333333]);
  assert.deepEqual(r.kind_mismatch.map((k) => [k.id, k.kind]), [[3333333, "product"]]);
  assert.deepEqual(r.price_mismatch, [{ id: 4444444, name: "VIP", price: 199, script_price: 150, at: "ServerScriptService.Shop:13" }]);
  assert.equal(r.issues, 6);
});

test("check with a clean config reports no issues and drops empty lists", () => {
  const r = checkScripts({
    products: [{ id: 1111111, name: "Residue 100", price: 25, for_sale: true }],
    passes: [],
    lines: [at("ReplicatedStorage.GameConfig", 3, `{ Key = "Residue100", ProductId = 1111111 },`)],
  });
  assert.equal(r.issues, 0);
  assert.equal(r.unknown_ids, undefined);
  assert.equal(r.placeholders, undefined);
  assert.deepEqual(r.used, [{ kind: "product", id: 1111111, name: "Residue 100", price: 25, for_sale: true, at: ["ReplicatedStorage.GameConfig:3"] }]);
});

test("the same line found by two searches counts once", () => {
  const line = at("ServerScriptService.Shop", 11, `local VIP_PASS = 4444444`);
  const r = checkScripts({ ...ITEMS, lines: [line, { ...line }] });
  assert.deepEqual(r.used.find((u) => u.id === 4444444).at, ["ServerScriptService.Shop:11"]);
});

// ── runMonetize: the universe from Studio, then one action ─────────────────

// A fake Studio: answers plugin_info and script_grep, records each command.
function fakeStudio({ placeId = 777, greps = {}, info } = {}) {
  const sent = [];
  const send = async (command, payload) => {
    sent.push({ command, payload });
    if (command === "plugin_info") return info ?? { version: "7.5.1", place: "Night Shift", place_id: placeId };
    if (command === "script_grep") return greps[payload.pattern] ?? { matches: [], count: 0 };
    return { error: `unknown command: ${command}` };
  };
  return { send, sent };
}

const UNIVERSE_ROUTE = { "GET /universes/v1/places/777/universe": () => json({ universeId: 42 }) };

test("runMonetize checks the key before asking Studio anything", async () => {
  const studio = fakeStudio();
  const r = await runMonetize("list", {}, { send: studio.send, fetchImpl: fakeRoblox({}).fetchImpl, env: {} });
  assert.match(r.error, /ROBLOX_OPEN_CLOUD_API_KEY/);
  assert.equal(studio.sent.length, 0);
});

test("runMonetize takes the universe of the place open in Studio", async () => {
  const studio = fakeStudio();
  const roblox = fakeRoblox({
    ...UNIVERSE_ROUTE,
    [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [], nextPageToken: null }),
  });
  const r = await runMonetize("list", { kind: "pass" }, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r, { universe: 42, passes: [] });
  assert.deepEqual(studio.sent.map((s) => s.command), ["plugin_info"]);
});

test("runMonetize with `universe` never asks Studio", async () => {
  const studio = fakeStudio();
  const roblox = fakeRoblox({ [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [], nextPageToken: null }) });
  const r = await runMonetize("list", { universe: 42, kind: "pass" }, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.universe, 42);
  assert.equal(studio.sent.length, 0);
});

test("runMonetize explains an unpublished place and a missing Studio", async () => {
  const deps = { fetchImpl: fakeRoblox({}).fetchImpl, env: ENV };
  const unpublished = await runMonetize("list", {}, { ...deps, send: fakeStudio({ placeId: 0 }).send });
  assert.match(unpublished.error, /isn't published/);
  const none = await runMonetize("list", {}, { ...deps, send: fakeStudio({ info: { error: "timeout" } }).send });
  assert.match(none.error, /pass `universe`.*timeout/);
  const all = await runMonetize("list", {}, { ...deps, send: fakeStudio({ info: { fanout: true, results: [] } }).send });
  assert.match(all.error, /pass `universe`/);
});

test("runMonetize settings defaults to the Studio place", async () => {
  const roblox = fakeRoblox({
    ...UNIVERSE_ROUTE,
    [`GET ${PLACE_PATH}`]: () => json({ displayName: "Night Shift", serverSize: 12, root: true }),
  });
  const r = await runMonetize("settings", {}, { send: fakeStudio().send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.place, 777);
  assert.equal(r.server_size, 12);
});

test("runMonetize check lists the universe, greps the scripts three ways, and reports", async () => {
  const cfg = { path: "ReplicatedStorage.GameConfig", line: 3, text: "{ Key = \"Residue100\", ProductId = 1111111 }," };
  const studio = fakeStudio({
    greps: {
      "[Pp][Rr][Oo][Dd][Uu][Cc][Tt]": { matches: [cfg], count: 1 },
      "%d%d%d%d%d%d": { matches: [cfg], count: 1, truncated: true },
    },
  });
  const roblox = fakeRoblox({
    ...UNIVERSE_ROUTE,
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({ developerProducts: [PRODUCT(1111111, "Residue 100", 25)], nextPageToken: null }),
    [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [], nextPageToken: null }),
  });
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.universe, 42);
  assert.equal(r.products, 1);
  assert.equal(r.passes, 0);
  assert.equal(r.issues, 0);
  assert.deepEqual(r.used.map((u) => u.at), [["ReplicatedStorage.GameConfig:3"]]);
  assert.match(r.note, /200 lines/);
  const greps = studio.sent.filter((s) => s.command === "script_grep").map((s) => s.payload);
  assert.equal(greps.length, 3);
  assert.ok(greps.every((g) => g.pattern_mode === "pattern" && g.max_results === 200));
});

test("runMonetize check stops on a script search error", async () => {
  const studio = fakeStudio({ greps: { "[Pp][Aa][Ss][Ss]": { error: "unknown command: script_grep", hint: "reinstall" } } });
  const roblox = fakeRoblox({
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({ developerProducts: [], nextPageToken: null }),
    [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [], nextPageToken: null }),
  });
  const r = await runMonetize("check", { universe: 42 }, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /couldn't search the scripts: unknown command/);
  assert.equal(r.hint, "reinstall");
});
