/**
 * server/lib/monetize.mjs
 * `monetize`: a published experience's developer products, game passes, and
 * place settings through Open Cloud (developer-products v2, game-passes v1,
 * cloud v2 places). Every authenticated call carries ROBLOX_OPEN_CLOUD_API_KEY
 * in the x-api-key header only; it never reaches a URL, a log, or a result,
 * and requests refuse redirects so it can't follow one to another host.
 * Functions return {error} objects instead of throwing, like creator-store.mjs.
 * checkScripts is pure: it compares the ids in script lines (found by the
 * plugin's script_grep) with the universe's products and passes. runMonetize is
 * the tool: it takes a `send` to the routed Studio for plugin_info (the
 * universe, when the call doesn't give one), script_grep, and read_script (check).
 */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";

const API = "https://apis.roblox.com";
const TIMEOUT_MS = 20_000;
const MAX_PAGES = 20;

export const KINDS = ["product", "pass"];
export const SCOPES = "developer-product:read, developer-product:write, game-pass:read, game-pass:write, universe.place:write";

const KIND = {
  product: {
    path: (u) => `/developer-products/v2/universes/${encodeURIComponent(u)}/developer-products`,
    plural: "products", list: "developerProducts", id: "productId", read: "developer-product:read", write: "developer-product:write",
  },
  pass: {
    path: (u) => `/game-passes/v1/universes/${encodeURIComponent(u)}/game-passes`,
    plural: "passes", list: "gamePasses", id: "gamePassId", read: "game-pass:read", write: "game-pass:write",
  },
};

const ICON_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", bmp: "image/bmp" };

/** The Open Cloud key from the environment, or null. */
export function openCloudKey(env = process.env) {
  return String(env.ROBLOX_OPEN_CLOUD_API_KEY || "").trim() || null;
}

/** The error every call returns when the key isn't set. */
export const missingKey = () => ({
  error: `monetize needs an Open Cloud API key: set ROBLOX_OPEN_CLOUD_API_KEY in the environment that launches Claude Code. The key needs these scopes for the experience: ${SCOPES}.`,
});

// {key} or {error}. A key with spaces, line breaks, or non-ASCII inside can't
// go in a header, and fetch would quote it in its error.
function apiKey(env) {
  const key = openCloudKey(env);
  if (!key) return missingKey();
  if (!/^[\x21-\x7e]+$/.test(key)) {
    return { error: "ROBLOX_OPEN_CLOUD_API_KEY has spaces, line breaks, or non-ASCII characters inside it: copy the key again from the Creator Dashboard." };
  }
  return { key };
}

const wholeNumber = (v, min) => typeof v !== "boolean" && v !== "" && Number.isInteger(Number(v)) && Number(v) >= min;
const given = (v) => v !== undefined && v !== null;

// null when every id-like field that is given is a whole number, else the error.
function badIds(a, fields) {
  for (const f of fields) {
    if (given(a[f]) && !wholeNumber(a[f], 1)) return `monetize: ${f} must be a whole number, 1 or more (got ${JSON.stringify(a[f])}).`;
  }
  return null;
}

async function call(method, path, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS, key, body, headers = {} }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: { accept: "application/json", ...(key ? { "x-api-key": key } : {}), ...headers },
      body,
      redirect: "error",
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch {}
    return { ok: res.ok, status: res.status, body: json, text, retryAfter: res.headers.get("retry-after") };
  } catch (err) {
    if (ctrl.signal.aborted) return { status: 0, error: `Roblox took longer than ${timeoutMs / 1000} s` };
    const msg = String((err && err.message) || err);
    return { status: 0, error: key ? msg.split(key).join("[key]") : msg };
  } finally {
    clearTimeout(timer);
  }
}

// Roblox's error bodies: {errorCode, errorMessage, field, hint} (products and
// passes), {code, message} (cloud v2), or {errors: [{message}]} (the gateway).
function detail(body, text) {
  if (body && (body.errorCode || body.errorMessage)) {
    const main = [body.errorCode, body.errorMessage].filter(Boolean).join(": ");
    return [main, body.field && `(${body.field})`, body.hint].filter(Boolean).join(" ");
  }
  if (body && body.message) return [body.code, body.message].filter(Boolean).join(": ");
  const e = body && body.errors;
  if (Array.isArray(e)) return e.map((x) => x && x.message).filter(Boolean).join("; ");
  if (e && typeof e === "object") return Object.values(e).flat().join("; ");
  return String(text || "").slice(0, 200);
}

// `what` names the request ("create product"). `scope` is the scope a write
// needs; reads name none. `keyless` requests don't carry the key at all.
function failure(r, what, { scope, keyless } = {}) {
  if (r.error) return `${what} failed: ${r.error}`;
  if (r.status === 429) return `${what}: Roblox rate-limited the ${keyless ? "request" : "key"} (HTTP 429); try again in ${r.retryAfter || "a few"} s.`;
  const d = detail(r.body, r.text);
  const msg = `${what} failed: HTTP ${r.status}${d ? ` ${d}` : ""}`;
  if (keyless) return msg;
  const then = /[.!?]$/.test(msg) ? `${msg} ` : `${msg}. `;
  if (r.status === 401) {
    return `${then}Roblox didn't accept ROBLOX_OPEN_CLOUD_API_KEY: it's mistyped, deleted, or expired (keys expire after 60 days unused).`;
  }
  if (r.status === 403) {
    const needs = scope ? `The key needs the ${scope} scope for this experience, its` : "The key's";
    return `${then}${needs} owner must be able to edit the experience, and its IP list (if any) must allow this machine.`;
  }
  return msg;
}

function item(kind, raw = {}) {
  const price = raw.priceInformation ? raw.priceInformation.defaultPriceInRobux ?? null : null;
  return { id: raw[KIND[kind].id], name: raw.name, price, for_sale: raw.isForSale !== false };
}

/**
 * The universe a published place belongs to (public endpoint, no key).
 * @returns {Promise<{universe:number}|{error:string}>}
 */
export async function lookupUniverse(placeId, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const r = await call("GET", `/universes/v1/places/${encodeURIComponent(placeId)}/universe`, { fetchImpl, timeoutMs });
  if (!r.ok) return { error: failure(r, `universe lookup for place ${placeId}`, { keyless: true }) };
  const universe = r.body && r.body.universeId;
  if (!universe) return { error: `place ${placeId} has no universe: publish it first, or pass \`universe\`.` };
  return { universe };
}

async function listKind(universe, kind, deps, key) {
  const k = KIND[kind];
  const items = [];
  let token = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ pageSize: "50" });
    if (token) q.set("pageToken", token);
    const r = await call("GET", `${k.path(universe)}/creator?${q}`, { ...deps, key });
    if (!r.ok || !r.body) return { error: failure(r, `list ${k.plural}`, { scope: k.read }) };
    for (const raw of r.body[k.list] || []) items.push(item(kind, raw));
    token = r.body.nextPageToken;
    if (!token) return { items };
  }
  return { items, truncated: true };
}

/**
 * Developer products and game passes of `universe` (`kind` narrows to one).
 * One kind failing keeps the other and reports `products_error` / `passes_error`.
 */
export async function listItems({ universe, kind }, deps = {}) {
  const bad = badIds({ universe }, ["universe"]);
  if (bad) return { error: bad };
  if (given(kind) && !KIND[kind]) return { error: `monetize: kind must be product or pass, not "${kind}".` };
  const k = apiKey(deps.env);
  if (k.error) return k;
  const kinds = given(kind) ? [kind] : KINDS;
  const out = { universe };
  const errors = [];
  for (const kd of kinds) {
    const r = await listKind(universe, kd, deps, k.key);
    if (r.error) {
      out[`${KIND[kd].plural}_error`] = r.error;
      errors.push(r.error);
    } else {
      out[KIND[kd].plural] = r.items;
      if (r.truncated) out.truncated = true;
    }
  }
  if (errors.length === kinds.length) return { error: errors.join(" ") };
  return out;
}

// The multipart form both create and update take. Only given fields are sent.
async function itemForm(a) {
  const form = new FormData();
  if (given(a.name)) form.append("name", String(a.name));
  if (given(a.description)) form.append("description", String(a.description));
  if (given(a.price)) form.append("price", String(Number(a.price)));
  if (typeof a.for_sale === "boolean") form.append("isForSale", String(a.for_sale));
  if (given(a.icon)) {
    const ext = String(a.icon).split(".").pop().toLowerCase();
    form.append("imageFile", new Blob([await readFile(a.icon)], { type: ICON_TYPES[ext] }), basename(a.icon));
  }
  return form;
}

// Checks shared by create and update; null when the fields are fine.
function badFields(a) {
  if (!KIND[a.kind]) return `monetize: kind must be product or pass, not "${a.kind}".`;
  const ids = badIds(a, ["universe", "id"]);
  if (ids) return ids;
  if (given(a.price) && !wholeNumber(a.price, 1)) return `monetize: price must be a whole number of Robux, 1 or more (got ${a.price}).`;
  if (given(a.for_sale) && typeof a.for_sale !== "boolean") return `monetize: for_sale must be true or false (got ${JSON.stringify(a.for_sale)}).`;
  if (given(a.icon)) {
    const ext = String(a.icon).split(".").pop().toLowerCase();
    if (!ICON_TYPES[ext]) return `monetize: icon must be a .png, .jpg, or .bmp file (512x512 at most), not .${ext}.`;
  }
  return null;
}

/**
 * Create a developer product or game pass; returns {universe, created: item}.
 * A product starts on sale (only the game's code can prompt it); a pass starts
 * off sale unless `for_sale: true`, since it shows in the Store tab at once.
 */
export async function createItem(a, deps = {}) {
  const bad = badFields(a);
  if (bad) return { error: bad };
  const forSale = a.for_sale ?? a.kind === "product";
  if (!given(a.price) && forSale) {
    return { error: "monetize create: give a `price` in Robux, or `for_sale: false` to create it off sale." };
  }
  const k = apiKey(deps.env);
  if (k.error) return k;
  let form;
  try {
    form = await itemForm({ ...a, for_sale: forSale });
  } catch (err) {
    return { error: `monetize create: can't read the icon: ${err.message}` };
  }
  const r = await call("POST", KIND[a.kind].path(a.universe), { ...deps, key: k.key, body: form });
  if (!r.ok || !r.body) {
    let error = failure(r, `create ${a.kind}`, { scope: KIND[a.kind].write });
    if (r.status === 0) error += ` Roblox may still have created it: run \`monetize list\` and look for "${a.name}" before trying again.`;
    return { error };
  }
  return { universe: a.universe, created: { kind: a.kind, ...item(a.kind, r.body) } };
}

/** Change the given fields of product/pass `id`; returns {universe, updated: item}. */
export async function updateItem(a, deps = {}) {
  const bad = badFields(a);
  if (bad) return { error: bad };
  if (["name", "price", "description", "icon", "for_sale"].every((f) => !given(a[f]))) {
    return { error: "monetize update: nothing to change (give name, price, description, icon, or for_sale)." };
  }
  const k = apiKey(deps.env);
  if (k.error) return k;
  const kd = KIND[a.kind];
  let form;
  try {
    form = await itemForm(a);
  } catch (err) {
    return { error: `monetize update: can't read the icon: ${err.message}` };
  }
  const path = `${kd.path(a.universe)}/${encodeURIComponent(a.id)}`;
  const r = await call("PATCH", path, { ...deps, key: k.key, body: form });
  if (!r.ok) return { error: failure(r, `update ${a.kind} ${a.id}`, { scope: kd.write }) };
  const g = await call("GET", `${path}/creator`, { ...deps, key: k.key });
  if (!g.ok || !g.body) {
    return { universe: a.universe, updated: { kind: a.kind, id: a.id }, note: failure(g, `reading ${a.kind} ${a.id} back`) };
  }
  return { universe: a.universe, updated: { kind: a.kind, ...item(a.kind, g.body) } };
}

/**
 * Read the place's name and server size; with `server_size`, set it.
 * Without `place`, the universe's root place.
 */
export async function placeSettings({ universe, place, server_size }, deps = {}) {
  const bad = badIds({ universe, place }, ["universe", "place"]);
  if (bad) return { error: bad };
  const write = given(server_size);
  if (write && !wholeNumber(server_size, 1)) {
    return { error: `monetize settings: server_size must be a whole number of players, 1 or more (got ${server_size}).` };
  }
  const k = apiKey(deps.env);
  if (k.error) return k;
  let placeId = place;
  if (!given(placeId)) {
    const u = await call("GET", `/cloud/v2/universes/${encodeURIComponent(universe)}`, { ...deps, key: k.key });
    const root = u.ok && u.body && String(u.body.rootPlace || "").split("/").pop();
    if (!root) return { error: failure(u.ok ? { status: u.status, text: "no rootPlace in the universe" } : u, `reading universe ${universe}`) };
    placeId = Number(root);
  }
  const path = `/cloud/v2/universes/${encodeURIComponent(universe)}/places/${encodeURIComponent(placeId)}`;
  const r = write
    ? await call("PATCH", `${path}?updateMask=serverSize`, {
      ...deps, key: k.key, body: JSON.stringify({ serverSize: Number(server_size) }), headers: { "content-type": "application/json" },
    })
    : await call("GET", path, { ...deps, key: k.key });
  if (r.status === 409) {
    return { error: `monetize settings: Roblox refused the change (HTTP 409) because the place is open in an active Team Create session. Close Team Create editing (or the session) and try again.` };
  }
  if (!r.ok || !r.body) {
    return { error: write ? failure(r, `setting server size of place ${placeId}`, { scope: "universe.place:write" }) : failure(r, `reading place ${placeId}`) };
  }
  const out = { universe, place: Number(placeId), name: r.body.displayName, server_size: r.body.serverSize, root: r.body.root === true };
  if (write) out.updated = true;
  return out;
}

// ── check: ids in scripts vs the universe ──────────────────────────────────

const ID_RE = /(?<![\w./])\d{6,}(?!\w)/g;
const PRODUCT_RE = /product/i;
const PASS_RE = /pass/i;
// An id-like name (ProductId, GamePassId, PASS_ID) or an all-caps constant
// (VIP_PASS) set to a whole 0.
const PLACEHOLDER_RES = [
  /\b\w*(?:product|pass)\w*id\s*[=:]\s*0(?![\d.])/i,
  /\b[A-Z0-9_]*(?:PRODUCT|PASS)[A-Z0-9_]*\s*=\s*0(?![\d.])/,
];
// Signs strong enough to say which kind a line expects.
const PRODUCT_SIGN = /ProductId|Product_Id|PromptProductPurchase|ProcessReceipt|DeveloperProduct|DevProduct/i;
const PASS_SIGN = /GamePass|Game_Pass|PassId|Pass_Id/i;
const PRICE_RE = /(?:price|robux)\w*\s*[=:]\s*(\d+)/gi;
// Where an unknown number is taken for an id: after an id-like name
// (…Id, …PRODUCT, …PASS) that isn't another kind of id, as a table key, or
// inside a purchase call.
const NAME_BEFORE = /(\w+)\s*(?:==|~=|=|:)\s*$/;
const ID_NAME = /(?:id|product|pass)$/i;
const OTHER_ID = /user|player|group|place|universe|game_?id|creator|owner|asset|image|sound|anim|mesh|texture|decal|badge|job/i;
const PURCHASE_CALL = /(?:Prompt\w*Purchase|UserOwnsGamePassAsync|GetProductInfo)\s*\([^()]*$/;

function idPosition(text, start, end) {
  const before = text.slice(0, start);
  if (/[?&]\w*=$/.test(before)) return false; // a URL query value
  const name = before.match(NAME_BEFORE);
  if (name) return ID_NAME.test(name[1]) && !OTHER_ID.test(name[1]);
  if (/\[\s*$/.test(before) && /^\s*\]/.test(text.slice(end))) return true;
  return PURCHASE_CALL.test(before);
}

/**
 * @param {{lines: Array<{path:string,line:number,text:string}>, products: object[], passes: object[]}} a
 *   lines: script lines from script_grep (duplicates allowed); products/passes: list items.
 * @returns {object} used, unknown_ids, placeholders, unused, off_sale, kind_mismatch, price_mismatch, issues
 */
export function checkScripts({ lines = [], products = [], passes = [] }) {
  const byId = new Map();
  for (const p of products) byId.set(Number(p.id), { kind: "product", ...p });
  for (const p of passes) byId.set(Number(p.id), { kind: "pass", ...p });

  // Scripts can share a full name, so the same path:line with other text is another line.
  const seen = new Set();
  const used = new Map();
  const unknown = [], placeholders = [], kindMismatch = [], priceMismatch = [];
  for (const l of lines) {
    const text = String(l.text || "");
    const where = `${l.path}:${l.line}`;
    if (seen.has(`${where}\n${text}`)) continue;
    seen.add(`${where}\n${text}`);
    const words = PRODUCT_RE.test(text) || PASS_RE.test(text);
    if (words && PLACEHOLDER_RES.some((re) => re.test(text))) placeholders.push({ at: where, text: text.trim() });
    const ids = [...text.matchAll(ID_RE)];
    const known = ids.filter((m) => byId.has(Number(m[0])));
    for (const m of ids) {
      const id = Number(m[0]);
      const it = byId.get(id);
      if (!it) {
        if (words && idPosition(text, m.index, m.index + m[0].length)) unknown.push({ id, at: where, text: text.trim() });
        continue;
      }
      if (!used.has(id)) used.set(id, { ...it, at: [] });
      const u = used.get(id);
      if (!u.at.includes(where)) u.at.push(where);
      const product = PRODUCT_SIGN.test(text), pass = PASS_SIGN.test(text);
      if (it.kind === "product" ? pass && !product : product && !pass) {
        kindMismatch.push({ id, kind: it.kind, name: it.name, at: where, text: text.trim() });
      }
    }
    // A price only belongs to an id when the line holds one known id; a
    // number that is an id on this line is never the price.
    if (new Set(known.map((m) => m[0])).size === 1) {
      const it = byId.get(Number(known[0][0]));
      const onLine = new Set(ids.map((m) => Number(m[0])));
      const price = [...text.matchAll(PRICE_RE)].map((m) => Number(m[1])).find((v) => !onLine.has(v));
      if (price !== undefined && it.price !== null && price !== it.price) {
        priceMismatch.push({ id: Number(it.id), name: it.name, price: it.price, script_price: price, at: where });
      }
    }
  }

  const unused = [...byId.values()].filter((it) => it.for_sale && !used.has(Number(it.id)))
    .map((it) => ({ kind: it.kind, id: it.id, name: it.name }));
  const offSale = [...used.values()].filter((u) => !u.for_sale).map((u) => ({ kind: u.kind, id: u.id, name: u.name, at: u.at }));

  const out = { used: [...used.values()] };
  const lists = { unknown_ids: unknown, placeholders, unused, off_sale: offSale, kind_mismatch: kindMismatch, price_mismatch: priceMismatch };
  let issues = 0;
  for (const [name, list] of Object.entries(lists)) {
    if (list.length) out[name] = list;
    issues += list.length;
  }
  out.issues = issues;
  return out;
}

// ── the tool: the universe from Studio, then one action ────────────────────

// Lines that say product or pass; each item not found on them gets its own search.
const WORD_GREPS = ["[Pp][Rr][Oo][Dd][Uu][Cc][Tt]", "[Pp][Aa][Ss][Ss]"];
const GREP_CAP = 200;
const LINE_CAP = 200; // script_grep keeps the first 200 bytes of a line
const MAX_ITEM_GREPS = 100;
const MAX_REREADS = 50;

async function grep(send, pattern, mode, max) {
  const r = await send("script_grep", { pattern, pattern_mode: mode, max_results: max }, 60_000);
  if (!r || r.error) return { ...r, error: `monetize check: couldn't search the scripts: ${(r && r.error) || "no reply"}` };
  return r;
}

// The place open in the Studio behind `send`: {place, universe} (universe null
// when the place isn't published) or {error}.
async function studioPlace(send, deps) {
  const info = await send("plugin_info", {}, 8_000);
  if (!info || info.error || info.fanout) {
    return { error: `monetize: pass \`universe\`, or open the published place in Studio (${(info && info.error) || "no single Studio answered"}).` };
  }
  if (!info.place_id) return { place: 0, universe: null };
  const u = await lookupUniverse(info.place_id, deps);
  return u.error ? u : { place: info.place_id, universe: u.universe };
}

// Without `universe`, the place open in the Studio behind `send` names it.
async function resolveUniverse(a, send, deps) {
  if (given(a.universe)) return { universe: a.universe };
  const s = await studioPlace(send, deps);
  if (s.error) return s;
  if (!s.universe) {
    return { error: "monetize: the place open in Studio isn't published (PlaceId 0). Publish it first (File > Publish to Roblox), or pass `universe`." };
  }
  return { universe: s.universe, place: s.place, from_studio: true };
}

async function check(t, send, deps) {
  const notes = [];
  if (!t.from_studio) {
    // The scripts come from the routed Studio: make sure it holds this game.
    const s = await studioPlace(send, deps);
    if (s.error) return { error: s.error.replace("pass `universe`, or open", "check reads the scripts of the place open in Studio: open") };
    if (s.universe && Number(s.universe) !== Number(t.universe)) {
      return { error: `monetize check: Studio has a place of universe ${s.universe}, not ${t.universe}; open that game's place, or check universe ${s.universe}.` };
    }
    if (!s.universe) notes.push(`The place open in Studio isn't published, so check can't confirm its scripts belong to universe ${t.universe}.`);
  }
  const items = await listItems({ universe: t.universe }, deps);
  if (items.error) return items;
  if (items.products_error || items.passes_error) {
    return { error: `monetize check needs both lists to judge ids: ${[items.products_error, items.passes_error].filter(Boolean).join(" ")}` };
  }

  let lines = [];
  let truncated = false;
  for (const pattern of WORD_GREPS) {
    const r = await grep(send, pattern, "pattern", GREP_CAP);
    if (r.error) return r;
    lines.push(...(r.matches || []));
    if (r.truncated) truncated = true;
  }

  // Lines cut at the byte limit: read them again in full, or drop a digit run
  // the cut may have split.
  let cut = false;
  let rereads = 0;
  lines = await Promise.all(lines.map(async (l) => {
    if (Buffer.byteLength(String(l.text || ""), "utf8") < LINE_CAP) return l;
    if (rereads++ < MAX_REREADS) {
      const r = await send("read_script", { path: l.path, offset: l.line, limit: 1 }, 30_000);
      if (r && !r.error && typeof r.source === "string") return { ...l, text: r.source };
    }
    cut = true;
    return { ...l, text: String(l.text).replace(/\d+$/, "") };
  }));
  if (cut) notes.push("A script line longer than 200 characters couldn't be read again, so ids past that point weren't checked.");

  const all = [...(items.products || []), ...(items.passes || [])];
  const onLines = new Set(lines.flatMap((l) => [...String(l.text || "").matchAll(ID_RE)].map((m) => Number(m[0]))));
  const unseen = all.filter((it) => !onLines.has(Number(it.id)));
  for (const it of unseen.slice(0, MAX_ITEM_GREPS)) {
    const r = await grep(send, String(it.id), "plain", 20);
    if (r.error) return r;
    lines.push(...(r.matches || []));
  }
  if (unseen.length > MAX_ITEM_GREPS) notes.push(`Only the first ${MAX_ITEM_GREPS} items missing from product/pass lines were searched on their own: \`unused\` may list items a script does use.`);
  if (truncated) notes.push("A script search stopped at 200 lines, so some lines weren't read: `unused` may list items a script does use, and issues on unread lines are missing.");

  const out = { universe: t.universe, products: (items.products || []).length, passes: (items.passes || []).length, ...checkScripts({ lines, products: items.products, passes: items.passes }) };
  if (items.truncated) notes.push("The item lists stopped at 20 pages, so later items weren't checked.");
  if (notes.length) out.note = notes.join(" ");
  return out;
}

/**
 * Run one monetize action (list, create, update, check, settings).
 * @param {object} deps  send(command, payload, timeoutMs) reaches the Studio the
 *   call is routed to (plugin_info names the universe; check runs script_grep and
 *   read_script); fetchImpl, env, timeoutMs as for the other functions.
 */
export async function runMonetize(action, a, { send, ...deps }) {
  const k = apiKey(deps.env);
  if (k.error) return k;
  const t = await resolveUniverse(a, send, deps);
  if (t.error) return t;
  switch (action) {
    case "list": return listItems({ ...a, universe: t.universe }, deps);
    case "create": return createItem({ ...a, universe: t.universe }, deps);
    case "update": return updateItem({ ...a, universe: t.universe }, deps);
    case "settings": return placeSettings({ ...a, universe: t.universe, place: a.place ?? t.place }, deps);
    case "check": return check(t, send, deps);
    default: return { error: `monetize: unknown action ${action}` };
  }
}
