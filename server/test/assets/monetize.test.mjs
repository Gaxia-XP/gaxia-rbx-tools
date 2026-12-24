import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  openCloudKey, lookupUniverse, listItems, createItem, updateItem, placeSettings, checkScripts, runMonetize,
} from "../../lib/assets/monetize.mjs";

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
  assert.deepEqual(r, { universe: 42, created: { kind: "product", id: 9001, name: "Residue 100", price: 25, for_sale: true } });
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
  // A folder of its own: two suites running at once (two worktrees) must not
  // share, or delete, each other's file.
  const dir = mkdtempSync(join(tmpdir(), "mcp-monetize-"));
  const icon = join(dir, "mcp-monetize-icon.png");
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
    rmSync(dir, { recursive: true, force: true });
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

test("a new pass starts off sale, since it shows in the Store tab at once; a product starts on sale", async () => {
  const roblox = fakeRoblox({
    [`POST ${PASSES_PATH}`]: () => json(PASS(3004, "VIP", 199, false)),
    [`POST ${PRODUCTS_PATH}`]: () => json(PRODUCT(9002, "Coins", 5)),
  });
  const deps = { fetchImpl: roblox.fetchImpl, env: ENV };
  await createItem({ universe: 42, kind: "pass", name: "VIP", price: 199 }, deps);
  assert.equal(roblox.calls[0].body.get("isForSale"), "false");
  await createItem({ universe: 42, kind: "product", name: "Coins", price: 5 }, deps);
  assert.equal(roblox.calls[1].body.get("isForSale"), "true");
});

test("create without a price is allowed only off sale", async () => {
  const roblox = fakeRoblox({ [`POST ${PASSES_PATH}`]: () => json(PASS(3004, "Later", null, false)) });
  const deps = { fetchImpl: roblox.fetchImpl, env: ENV };
  assert.match((await createItem({ universe: 42, kind: "product", name: "Later" }, deps)).error, /price/);
  assert.match((await createItem({ universe: 42, kind: "pass", name: "Later", for_sale: true }, deps)).error, /price/);
  const r = await createItem({ universe: 42, kind: "pass", name: "Later" }, deps);
  assert.equal(r.created.for_sale, false);
  assert.equal(roblox.calls[0].body.get("isForSale"), "false");
  assert.equal(roblox.calls[0].body.get("price"), null);
});

test("a create that times out says the item may exist before any retry", async () => {
  // Like fetch, the hung request rejects when its signal aborts.
  const hang = (u, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  const roblox = fakeRoblox({ [`POST ${PRODUCTS_PATH}`]: hang });
  const r = await createItem({ universe: 42, kind: "product", name: "Coins", price: 5 },
    { fetchImpl: roblox.fetchImpl, env: ENV, timeoutMs: 20 });
  assert.match(r.error, /longer than 0\.02 s/);
  assert.match(r.error, /may still have created it.*monetize list/);
});

test("a create answered with a server error, or an unreadable success, says to list first", async () => {
  const replies = [
    () => new Response("<html>504 Gateway Time-out</html>", { status: 504 }),
    () => empty(200),
    () => new Response("OK", { status: 201 }),
  ];
  for (const reply of replies) {
    const roblox = fakeRoblox({ [`POST ${PRODUCTS_PATH}`]: reply });
    const r = await createItem({ universe: 42, kind: "product", name: "Coins", price: 5 }, { fetchImpl: roblox.fetchImpl, env: ENV });
    assert.match(r.error, /monetize list.*"Coins" before trying again/);
  }
  const ok = fakeRoblox({ [`POST ${PRODUCTS_PATH}`]: () => empty(200) });
  assert.match((await createItem({ universe: 42, kind: "product", name: "Coins", price: 5 }, { fetchImpl: ok.fetchImpl, env: ENV })).error, /accepted it \(HTTP 200\)/);
  // A refusal (4xx) means nothing was made.
  const bad = fakeRoblox({ [`POST ${PRODUCTS_PATH}`]: () => json({ errorCode: "InvalidPrice", errorMessage: "bad" }, 400) });
  assert.doesNotMatch((await createItem({ universe: 42, kind: "product", name: "Coins", price: 5 }, { fetchImpl: bad.fetchImpl, env: ENV })).error, /monetize list/);
});

test("null means not given, and for_sale is sent only as a real boolean", async () => {
  const roblox = fakeRoblox({
    [`PATCH ${PRODUCTS_PATH}/9001`]: () => empty(204),
    [`GET ${PRODUCTS_PATH}/9001/creator`]: () => json(PRODUCT(9001, "Residue 100", 30)),
  });
  await updateItem({ universe: 42, kind: "product", id: 9001, price: 30, name: null, description: null, icon: null, for_sale: null },
    { fetchImpl: roblox.fetchImpl, env: ENV });
  const form = roblox.calls[0].body;
  assert.deepEqual([...form.keys()], ["price"]);
});

test("universe and id are whole numbers before they reach a URL", async () => {
  const roblox = fakeRoblox({});
  const deps = { fetchImpl: roblox.fetchImpl, env: ENV };
  assert.match((await listItems({ universe: "42/../../x" }, deps)).error, /universe must be a whole number/);
  assert.match((await updateItem({ universe: 42, kind: "pass", id: "5?x=1", price: 3 }, deps)).error, /id must be a whole number/);
  assert.match((await placeSettings({ universe: 42, place: "7/7" }, deps)).error, /place must be a whole number/);
  assert.equal(roblox.calls.length, 0);
});

test("a key with spaces or line breaks inside is refused without echoing it", async () => {
  const bad = "abc\ndef-SECRET";
  const roblox = fakeRoblox({});
  const r = await listItems({ universe: 42 }, { fetchImpl: roblox.fetchImpl, env: { ROBLOX_OPEN_CLOUD_API_KEY: bad } });
  assert.match(r.error, /ROBLOX_OPEN_CLOUD_API_KEY/);
  assert.ok(!r.error.includes("SECRET"));
  assert.equal(roblox.calls.length, 0);
});

test("a fetch error that quotes the key comes back with the key removed", async () => {
  const fetchImpl = async (url, init) => { throw new TypeError(`Invalid header value: ${init.headers["x-api-key"]}`); };
  const r = await listItems({ universe: 42, kind: "pass" }, { fetchImpl, env: ENV });
  assert.match(r.error, /Invalid header value/);
  assert.ok(!r.error.includes(KEY));
});

test("requests refuse redirects, so the key never follows one to another host", async () => {
  let seen;
  const fetchImpl = async (url, init) => { seen = init.redirect; return json({ gamePasses: [], nextPageToken: null }); };
  await listItems({ universe: 42, kind: "pass" }, { fetchImpl, env: ENV });
  assert.equal(seen, "error");
});

test("an icon that can't be read fails before calling Roblox", async () => {
  const roblox = fakeRoblox({});
  const r = await createItem({ universe: 42, kind: "product", name: "X", price: 5, icon: join(tmpdir(), "no-such-icon-7c1.png") },
    { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /can't read the icon/);
  assert.equal(roblox.calls.length, 0);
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
  assert.deepEqual(r, { universe: 42, updated: { kind: "product", id: 9001, name: "Residue 100", price: 30, for_sale: false } });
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

test("update of a pass patches the game-passes path and reads gamePassId back", async () => {
  const roblox = fakeRoblox({
    [`PATCH ${PASSES_PATH}/3003`]: () => empty(204),
    [`GET ${PASSES_PATH}/3003/creator`]: () => json(PASS(3003, "VIP", 199, true)),
  });
  const r = await updateItem({ universe: 42, kind: "pass", id: 3003, for_sale: true }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r.updated, { kind: "pass", id: 3003, name: "VIP", price: 199, for_sale: true });
});

test("update still reports success when only the read-back fails", async () => {
  const roblox = fakeRoblox({
    [`PATCH ${PRODUCTS_PATH}/9001`]: () => empty(204),
    [`GET ${PRODUCTS_PATH}/9001/creator`]: () => json({ errorCode: "Internal" }, 500),
  });
  const r = await updateItem({ universe: 42, kind: "product", id: 9001, price: 30 }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r.updated, { kind: "product", id: 9001 });
  assert.match(r.note, /reading product 9001 back failed: HTTP 500/);
});

test("list stops after 20 pages and says it's incomplete", async () => {
  const roblox = fakeRoblox({
    [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [PASS(1, "P", 1)], nextPageToken: "more" }),
  });
  const r = await listItems({ universe: 42, kind: "pass" }, { fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.truncated, true);
  assert.equal(roblox.calls.length, 20);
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

test("a 403 on a read names no scope; the one on the server-size write does", async () => {
  const denied = () => json({ code: "PERMISSION_DENIED", message: "Access denied." }, 403);
  const roblox = fakeRoblox({ [`GET ${PLACE_PATH}`]: denied, [`PATCH ${PLACE_PATH}`]: denied });
  const deps = { fetchImpl: roblox.fetchImpl, env: ENV };
  const read = (await placeSettings({ universe: 42, place: 777 }, deps)).error;
  assert.match(read, /HTTP 403 PERMISSION_DENIED: Access denied\./);
  assert.doesNotMatch(read, /scope/);
  assert.match(read, /able to edit the experience/);
  assert.match((await placeSettings({ universe: 42, place: 777, server_size: 4 }, deps)).error, /universe\.place:write/);
});

test("the keyless universe lookup never blames the key", async () => {
  const roblox = fakeRoblox({ "GET /universes/v1/places/777/universe": () => json({ errors: [{ message: "Forbidden" }] }, 403) });
  const r = await lookupUniverse(777, { fetchImpl: roblox.fetchImpl });
  assert.match(r.error, /HTTP 403 Forbidden/);
  assert.doesNotMatch(r.error, /key|scope|undefined/);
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
      at("ServerScriptService.Shop", 13, `{ Name = "VIP", GamePassId = 4444444, Price = 150 },`),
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

test("scripts that share a full name are all read", () => {
  // Two buttons named the same: GetFullName gives both the same path.
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("StarterGui.Shop.Buy.Script", 2, `local PRODUCT_ID = 1111111`),
      at("StarterGui.Shop.Buy.Script", 2, `local PRODUCT_ID = 1234567`),
    ],
  });
  assert.deepEqual(r.used.map((u) => u.id), [1111111]);
  assert.deepEqual(r.unknown_ids.map((u) => u.id), [1234567]);
});

test("unknown ids come only from id positions, not every big number on a product or pass line", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `if player.UserId == 12345678 then grantProduct(player) end`),
      at("S", 2, `local PASS_COLOR = 16711680 -- pass badge color`),
      at("S", 3, `{ ProductId = 1111111, Residue = 1000000 },`),
      at("S", 4, `MarketplaceService:PromptProductPurchase(player, 7654321)`),
      at("S", 5, `[9876543] = function(receipt) -- product handler`),
      at("S", 6, `local GAME_PASS_ID = 5555555`),
      at("S", 7, `workspace.Pass.Decal.Texture = "http://www.roblox.com/asset/?id=7777777"`),
    ],
  });
  assert.deepEqual(r.unknown_ids.map((u) => [u.id, u.at]), [[7654321, "S:4"], [9876543, "S:5"], [5555555, "S:6"]]);
});

test("placeholders are id-like names set to a whole 0, not counters", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `local timePassed = 0`),
      at("S", 2, `local productsSold = 0`),
      at("S", 3, `local passAlpha = 0.5 -- pass glow`),
      at("S", 4, `local VIP_PASS = 0`),
      at("S", 5, `{ Key = "Coins", ProductId = 0 },`),
      at("S", 6, `GamePassId: 0,`),
    ],
  });
  assert.deepEqual(r.placeholders.map((p) => p.at), ["S:4", "S:5", "S:6"]);
});

test("kind mismatch needs a strong sign, not 'pass' inside another word", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `{ Key = "BattlePassXP", Robux = 25, Id = 1111111 }, -- product`),
      at("S", 2, `local bypassCooldown = 1111111`),
      at("S", 3, `if MarketplaceService:UserOwnsGamePassAsync(uid, 2222222) then`),
      at("S", 4, `MarketplaceService:PromptProductPurchase(player, 4444444)`),
    ],
  });
  assert.deepEqual(r.kind_mismatch.map((k) => [k.id, k.at]), [[2222222, "S:3"], [4444444, "S:4"]]);
});

test("ids, zeros, and prices in comments don't count", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `-- if receiptInfo.ProductId == 2222222 then`),
      at("S", 2, `--[[ local VIP_PASS_ID = 7777777 ]] local COINS = 1`),
      at("S", 3, `-- set VIP_PASS_ID = 0 to turn VIP off`),
      at("S", 4, `local VIP_PASS_ID = 4444444 -- price: 150 before the sale`),
      at("S", 5, `print("-- product 1234567 --") local PRODUCT_ID = 1111111`),
    ],
  });
  assert.deepEqual(r.used.map((u) => u.id), [4444444, 1111111]);
  assert.deepEqual(r.unused.map((u) => u.id), [2222222]);
  assert.equal(r.unknown_ids, undefined);
  assert.equal(r.placeholders, undefined);
  assert.equal(r.price_mismatch, undefined);
});

test("typed constants are read like untyped ones", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `const VIP_PASS_ID: number = 0`),
      at("S", 2, `local CoinsProductId: number? = 0 -- TODO`),
      at("S", 3, `const VIP_PASS_ID: number = 8888888`),
      at("S", 4, `local PlayerId: number = 12345678 -- pass owner`),
    ],
  });
  assert.deepEqual(r.placeholders.map((p) => p.at), ["S:1", "S:2"]);
  assert.deepEqual(r.unknown_ids.map((u) => [u.id, u.at]), [[8888888, "S:3"]]);
});

test("pass and product names that contain another word are still ids", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `local ANIMATIONS_PASS_ID = 9999991`),
      at("S", 2, `local PLAYER_TRAIL_PASS_ID = 9999992`),
      at("S", 3, `local SOUND_PRODUCT_ID = 9999993`),
      at("S", 4, `local passOwnerId = 12345678`),
      at("S", 5, `local GAME_ID = 1234567 -- pass`),
    ],
  });
  assert.deepEqual(r.unknown_ids.map((u) => u.id), [9999991, 9999992, 9999993]);
});

test("asset calls aren't product or pass ids unless the info type says so", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `local info = MarketplaceService:GetProductInfo(1234567890, Enum.InfoType.Asset)`),
      at("S", 2, `local price = MarketplaceService:GetProductInfo(9876543).PriceInRobux`),
      at("S", 3, `MarketplaceService:PromptPurchase(player, 16630147) -- UGC hat, product page`),
      at("S", 4, `local p = MarketplaceService:GetProductInfo(7654321, Enum.InfoType.Product)`),
      at("S", 5, `MarketplaceService:PromptGamePassPurchase(player, 7654322)`),
    ],
  });
  assert.deepEqual(r.unknown_ids.map((u) => u.id), [7654321, 7654322]);
});

test("constants that only contain PASS or PRODUCT aren't placeholders", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `local PASSIVE_INCOME = 0`),
      at("S", 2, `local COMPASS_OFFSET = 0`),
      at("S", 3, `local SPEED_BYPASS = 0`),
      at("S", 4, `local PASS_COUNT = 0`),
      at("S", 5, `local PRODUCTS_SOLD = 0`),
      at("S", 6, `local COINS_DEV_PRODUCT = 0`),
      at("S", 7, `local GAMEPASS = 0`),
    ],
  });
  assert.deepEqual(r.placeholders.map((p) => p.at), ["S:6", "S:7"]);
});

test("a script price is a price key of its own, digit separators included", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `{ ProductId = 1111111, OriginalPrice = 50, Price = 25 },`),
      at("S", 2, `{ ProductId = 2222222, CoinsPerRobux = 10, Price = 99 },`),
      at("S", 3, `{ GamePassId = 4444444, PriceInRobux = 1_99 },`),
      at("S", 4, `{ ProductId = 2222222, Price = 1_000 },`),
    ],
  });
  assert.deepEqual(r.price_mismatch, [{ id: 2222222, name: "Residue 500", price: 99, script_price: 1000, at: "S:4" }]);
});

test("price mismatch never reads an id as the price, and skips lines with several ids", () => {
  const r = checkScripts({
    ...ITEMS,
    lines: [
      at("S", 1, `local RobuxProductId = 1111111`),
      at("S", 2, `{ ProductId = 1111111, Price = 25 }, { ProductId = 2222222, Price = 99 },`),
      at("S", 3, `{ ProductId = 2222222, PriceRobux = 49 },`),
    ],
  });
  assert.deepEqual(r.price_mismatch, [{ id: 2222222, name: "Residue 500", price: 99, script_price: 49, at: "S:3" }]);
});

// ── runMonetize: the universe from Studio, then one action ─────────────────

// A fake Studio: answers plugin_info, script_grep, and read_script, records each command.
function fakeStudio({ placeId = 777, greps = {}, info, sources = {} } = {}) {
  const sent = [];
  const send = async (command, payload) => {
    sent.push({ command, payload });
    if (command === "plugin_info") return info ?? { version: "7.5.1", place: "Night Shift", place_id: placeId };
    if (command === "script_grep") return greps[payload.pattern] ?? { matches: [], count: 0 };
    if (command === "read_script") {
      const src = sources[`${payload.path}:${payload.offset}`];
      return src === undefined ? { error: `path not found: ${payload.path}` } : { path: payload.path, source: src };
    }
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

const PRODUCT_GREP = "[Pp][Rr][Oo][Dd][Uu][Cc][Tt]";
const PASS_GREP = "[Pp][Aa][Ss][Ss]";
const LISTS = (products = [PRODUCT(1111111, "Residue 100", 25)], passes = []) => ({
  [`GET ${PRODUCTS_PATH}/creator`]: () => json({ developerProducts: products, nextPageToken: null }),
  [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: passes, nextPageToken: null }),
});

test("runMonetize check greps the product and pass words, then each item not seen yet", async () => {
  const cfg = { path: "ReplicatedStorage.GameConfig", line: 3, text: "{ Key = \"Residue100\", ProductId = 1111111 }," };
  const handler = { path: "ServerScriptService.Receipts", line: 9, text: "[4444444] = grantVip," };
  const studio = fakeStudio({
    greps: {
      [PRODUCT_GREP]: { matches: [cfg], count: 1, truncated: true },
      4444444: { matches: [handler], count: 1 },
    },
  });
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, ...LISTS(undefined, [PASS(4444444, "VIP", 199), PASS(5555555, "Old", 5, false)]) });
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.universe, 42);
  assert.equal(r.products, 1);
  assert.equal(r.passes, 2);
  assert.equal(r.issues, 0);
  assert.deepEqual(r.used.map((u) => u.at), [["ReplicatedStorage.GameConfig:3"], ["ServerScriptService.Receipts:9"]]);
  assert.match(r.note, /200 lines/);
  const greps = studio.sent.filter((s) => s.command === "script_grep").map((s) => s.payload);
  assert.deepEqual(greps.map((g) => [g.pattern, g.pattern_mode]), [
    [PRODUCT_GREP, "pattern"], [PASS_GREP, "pattern"], ["4444444", "plain"], ["5555555", "plain"],
  ]);
});

test("runMonetize check reads a cut-off line again in full", async () => {
  const long = `{ Key = "Coins", Blurb = "${"x".repeat(160)}", ProductId = 1111111 },`;
  const cut = Buffer.from(long).subarray(0, 200).toString();
  const studio = fakeStudio({
    greps: { [PRODUCT_GREP]: { matches: [{ path: "ReplicatedStorage.GameConfig", line: 4, text: cut }], count: 1 } },
    sources: { "ReplicatedStorage.GameConfig:4": long },
  });
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, ...LISTS() });
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.issues, 0);
  assert.deepEqual(r.used.map((u) => u.id), [1111111]);
  const read = studio.sent.find((s) => s.command === "read_script");
  assert.deepEqual(read.payload, { path: "ReplicatedStorage.GameConfig", offset: 4, limit: 1 });
});

test("runMonetize check drops a digit run cut at the line limit when the line can't be read again", async () => {
  const cut = `${"x".repeat(180)}ProductId=1234567890`; // 200 characters, the id cut short
  const studio = fakeStudio({ greps: { [PRODUCT_GREP]: { matches: [{ path: "A.B", line: 1, text: cut }], count: 1 } } });
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, ...LISTS([]) });
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.unknown_ids, undefined);
  assert.match(r.note, /200 characters/);
});

test("runMonetize check reads long lines from the per-item searches again too", async () => {
  // A receipt dispatcher with no product/pass word; the id sits past byte 200.
  const long = `if id == 1234567890 then grant(player, 100) ${"x".repeat(150)} elseif id == 1111111 then grant(player, 1200) end`;
  const cut = Buffer.from(long).subarray(0, 200).toString();
  const studio = fakeStudio({
    greps: { 1111111: { matches: [{ path: "ServerScriptService.Receipts", line: 3, text: cut }], count: 1 } },
    sources: { "ServerScriptService.Receipts:3": long },
  });
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, ...LISTS() });
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r.used.map((u) => u.id), [1111111]);
  assert.equal(r.unused, undefined);
  assert.equal(r.note, undefined);
});

test("runMonetize check says so when a long per-item line can't be read again", async () => {
  const cut = `if id == 1234567890 then grant(player, 100) ${"x".repeat(200)}`.slice(0, 200);
  const studio = fakeStudio({ greps: { 1111111: { matches: [{ path: "ServerScriptService.Receipts", line: 3, text: cut }], count: 1 } } });
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, ...LISTS() });
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r.unused.map((u) => u.id), [1111111]);
  assert.match(r.note, /200 characters.*`unused` may list/);
});

test("runMonetize check doesn't take another script's line for a long one", async () => {
  // Two scripts share the full name: the re-read by path reaches the first one.
  const long = `local PRODUCTS = { ${"x".repeat(170)} [1234567890] = "Coins" }`;
  const cut = Buffer.from(long).subarray(0, 200).toString();
  const other = `local PRODUCT_ID = 1111111`;
  const studio = fakeStudio({
    greps: { [PRODUCT_GREP]: { matches: [{ path: "S.Shop", line: 2, text: other }, { path: "S.Shop", line: 2, text: cut }], count: 2 } },
    sources: { "S.Shop:2": other },
  });
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, ...LISTS() });
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(studio.sent.filter((s) => s.command === "read_script").length, 0);
  assert.match(r.note, /200 characters/);

  // Only one grep line, but the source at that path starts differently: not used.
  const lone = fakeStudio({
    greps: { [PRODUCT_GREP]: { matches: [{ path: "S.Shop", line: 2, text: cut }], count: 1 } },
    sources: { "S.Shop:2": "end" },
  });
  const r2 = await runMonetize("check", {}, { send: lone.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(lone.sent.filter((s) => s.command === "read_script").length, 1);
  assert.match(r2.note, /200 characters/);
});

test("runMonetize check lists ids past a 20-page list as unverified, not unknown", async () => {
  let page = 0;
  const roblox = fakeRoblox({
    ...UNIVERSE_ROUTE,
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({ developerProducts: [PRODUCT(1000000 + page++, "P", 1, false)], nextPageToken: "more" }),
    [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [], nextPageToken: null }),
  });
  const studio = fakeStudio({
    greps: { [PRODUCT_GREP]: { matches: [{ path: "S", line: 1, text: "local ProductId = 9001040" }], count: 1 } },
  });
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.unknown_ids, undefined);
  assert.deepEqual(r.unverified_ids.map((u) => u.id), [9001040]);
  assert.equal(r.issues, 0);
  assert.match(r.note, /20 pages.*unverified_ids/);
});

test("runMonetize check refuses to judge ids when one kind couldn't be listed", async () => {
  const roblox = fakeRoblox({
    ...UNIVERSE_ROUTE,
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({ developerProducts: [], nextPageToken: null }),
    [`GET ${PASSES_PATH}/creator`]: () => json({ errors: [{ message: "Insufficient scope" }] }, 403),
  });
  const studio = fakeStudio();
  const r = await runMonetize("check", {}, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /check needs both lists.*game-pass:read/);
  assert.equal(studio.sent.filter((s) => s.command === "script_grep").length, 0);
});

test("runMonetize check with `universe` makes sure Studio has that game open", async () => {
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, ...LISTS() });
  const other = await runMonetize("check", { universe: 99 }, { send: fakeStudio().send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(other.error, /Studio has a place of universe 42, not 99/);
  const unpublished = await runMonetize("check", { universe: 42 }, { send: fakeStudio({ placeId: 0 }).send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(unpublished.error, undefined);
  assert.match(unpublished.note, /isn't published/);
});

test("runMonetize create and update say which universe they changed", async () => {
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, [`POST ${PRODUCTS_PATH}`]: () => json(PRODUCT(9001, "Coins", 5)) });
  const r = await runMonetize("create", { kind: "product", name: "Coins", price: 5 }, { send: fakeStudio().send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(r.universe, 42);
  assert.equal(r.created.id, 9001);
});

test("runMonetize reports a failed universe lookup", async () => {
  const roblox = fakeRoblox({ "GET /universes/v1/places/777/universe": () => json({}, 500) });
  const r = await runMonetize("list", {}, { send: fakeStudio().send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /universe lookup for place 777 failed: HTTP 500/);
});

test("runMonetize check stops on a script search error", async () => {
  const studio = fakeStudio({ greps: { "[Pp][Aa][Ss][Ss]": { error: "unknown command: script_grep", hint: "reinstall" } } });
  const roblox = fakeRoblox({
    ...UNIVERSE_ROUTE,
    [`GET ${PRODUCTS_PATH}/creator`]: () => json({ developerProducts: [], nextPageToken: null }),
    [`GET ${PASSES_PATH}/creator`]: () => json({ gamePasses: [], nextPageToken: null }),
  });
  const r = await runMonetize("check", { universe: 42 }, { send: studio.send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.match(r.error, /couldn't search the scripts: unknown command/);
  assert.equal(r.hint, "reinstall");
});

test("runMonetize check adds receipt_map from script lint's feed, and its id checks stay as they were", async () => {
  // a handler for 1111111 and a prompt for 2222222: the prompted product no branch handles is unhandled
  const handler = [
    "local MarketplaceService = game:GetService(\"MarketplaceService\")",
    "local COINS = 1111111",
    "MarketplaceService.ProcessReceipt = function(receiptInfo)",
    "\tif receiptInfo.ProductId ~= COINS then return Enum.ProductPurchaseDecision.NotProcessedYet end",
    "\treturn Enum.ProductPurchaseDecision.PurchaseGranted",
    "end",
  ].join("\n");
  const shop = "game:GetService(\"MarketplaceService\"):PromptProductPurchase(game:GetService(\"Players\").LocalPlayer, 2222222)";
  const feed = {
    ok: true, scripts_only: true, total: 2, cursor: null,
    nodes: [
      { path: "ServerScriptService.Receipts", class: "Script", runs: "server", source: handler },
      { path: "StarterGui.Shop.Buy", class: "LocalScript", runs: "client", source: shop },
    ],
  };
  const studio = fakeStudio();
  const send = async (command, payload) => (command === "asset_collect" ? feed : studio.send(command, payload));
  const roblox = fakeRoblox({ ...UNIVERSE_ROUTE, ...LISTS() });
  const r = await runMonetize("check", {}, { send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(r.receipt_map.unhandled, [2222222]);
  assert.deepEqual(r.receipt_map.handled, [{ id: 1111111, script: "ServerScriptService.Receipts", line: 4 }]);
  assert.deepEqual(r.receipt_map.prompted, [{ id: 2222222, script: "StarterGui.Shop.Buy", line: 1 }]);
  assert.equal(r.receipt_map_note, undefined);

  // an older plugin without the feed: the same id checks, no receipt_map, and a note saying why
  const old = await runMonetize("check", {}, { send: fakeStudio().send, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.equal(old.receipt_map, undefined);
  assert.match(old.receipt_map_note, /^No receipt_map: script lint: unknown command: asset_collect .*update it/);
  const strip = ({ receipt_map: _m, receipt_map_note: _n, ...rest }) => rest;
  assert.deepEqual(strip(r), strip(old));

  // a scan stopped at its page limit before any ProcessReceipt was read: the prompt is unresolved, not unhandled
  let pages = 0;
  const stoppedSend = async (command, payload) => (command === "asset_collect"
    ? { ok: true, scripts_only: true, total: 99, cursor: "next", mark: "m", nodes: pages++ === 0 ? [feed.nodes[1]] : [] }
    : studio.send(command, payload));
  const stopped = await runMonetize("check", {}, { send: stoppedSend, fetchImpl: roblox.fetchImpl, env: ENV });
  assert.deepEqual(stopped.receipt_map.unhandled, []);
  assert.deepEqual(stopped.receipt_map.unresolved, [2222222]);
  assert.match(stopped.receipt_map_note, /before any ProcessReceipt was read.*unresolved/);
});
