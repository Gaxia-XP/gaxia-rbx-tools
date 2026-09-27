/**
 * server/lib/monetize.mjs
 * `monetize`: a published experience's developer products, game passes, and
 * place settings through Open Cloud (developer-products v2, game-passes v1,
 * cloud v2 places). Every authenticated call carries ROBLOX_OPEN_CLOUD_API_KEY
 * in the x-api-key header only; it never reaches a URL, a log, or a result.
 * Functions return {error} objects instead of throwing, like creator-store.mjs.
 * checkScripts is pure: it compares the ids in script lines (found by the
 * plugin's script_grep) with the universe's products and passes. runMonetize is
 * the tool: it takes a `send` to the routed Studio for plugin_info (the
 * universe, when the call doesn't give one) and script_grep (check).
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
    path: (u) => `/developer-products/v2/universes/${u}/developer-products`,
    plural: "products", list: "developerProducts", id: "productId", read: "developer-product:read", write: "developer-product:write",
  },
  pass: {
    path: (u) => `/game-passes/v1/universes/${u}/game-passes`,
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

const wholeNumber = (v, min) => Number.isInteger(Number(v)) && Number(v) >= min && typeof v !== "boolean";

async function call(method, path, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS, key, body, headers = {} }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: { accept: "application/json", ...(key ? { "x-api-key": key } : {}), ...headers },
      body,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch {}
    return { ok: res.ok, status: res.status, body: json, text, retryAfter: res.headers.get("retry-after") };
  } catch (err) {
    if (ctrl.signal.aborted) return { status: 0, error: `Roblox took longer than ${timeoutMs / 1000} s` };
    return { status: 0, error: err.message };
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

// `what` names the request ("create product"); `scope` is the one it needs.
function failure(r, what, scope) {
  if (r.error) return `${what} failed: ${r.error}`;
  if (r.status === 429) return `${what}: Roblox rate-limited the key (HTTP 429); try again in ${r.retryAfter || "a few"} s.`;
  const d = detail(r.body, r.text);
  const msg = `${what} failed: HTTP ${r.status}${d ? ` ${d}` : ""}`;
  if (r.status === 401) {
    return `${msg}. Roblox didn't accept ROBLOX_OPEN_CLOUD_API_KEY: it's mistyped, deleted, or expired (keys expire after 60 days unused).`;
  }
  if (r.status === 403) {
    return `${msg}. The key needs the ${scope} scope for this experience, its owner must be able to edit the experience, and its IP list (if any) must allow this machine.`;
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
  if (!r.ok) return { error: failure(r, `universe lookup for place ${placeId}`) };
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
    if (!r.ok || !r.body) return { error: failure(r, `list ${k.plural}`, k.read) };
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
  const key = openCloudKey(deps.env);
  if (!key) return missingKey();
  const kinds = kind ? [kind] : KINDS;
  if (kind && !KIND[kind]) return { error: `monetize: kind must be product or pass, not "${kind}".` };
  const out = { universe };
  const errors = [];
  for (const k of kinds) {
    const r = await listKind(universe, k, deps, key);
    if (r.error) {
      out[`${KIND[k].plural}_error`] = r.error;
      errors.push(r.error);
    } else {
      out[KIND[k].plural] = r.items;
      if (r.truncated) out.truncated = true;
    }
  }
  if (errors.length === kinds.length) return { error: errors.join(" ") };
  return out;
}

// The multipart form both create and update take. Only given fields are sent.
async function itemForm(a) {
  const form = new FormData();
  if (a.name !== undefined) form.append("name", String(a.name));
  if (a.description !== undefined) form.append("description", String(a.description));
  if (a.price !== undefined) form.append("price", String(Number(a.price)));
  if (a.for_sale !== undefined) form.append("isForSale", String(Boolean(a.for_sale)));
  if (a.icon) {
    const ext = String(a.icon).split(".").pop().toLowerCase();
    form.append("imageFile", new Blob([await readFile(a.icon)], { type: ICON_TYPES[ext] }), basename(a.icon));
  }
  return form;
}

// Checks shared by create and update; null when the fields are fine.
function badFields(a) {
  if (!KIND[a.kind]) return `monetize: kind must be product or pass, not "${a.kind}".`;
  if (a.price !== undefined && !wholeNumber(a.price, 1)) return `monetize: price must be a whole number of Robux, 1 or more (got ${a.price}).`;
  if (a.icon) {
    const ext = String(a.icon).split(".").pop().toLowerCase();
    if (!ICON_TYPES[ext]) return `monetize: icon must be a .png, .jpg, or .bmp file (512x512 at most), not .${ext}.`;
  }
  return null;
}

/** Create a developer product or game pass; returns {created: item}. */
export async function createItem(a, deps = {}) {
  const bad = badFields(a);
  if (bad) return { error: bad };
  if (a.price === undefined && a.for_sale !== false) {
    return { error: "monetize create: give a `price` in Robux, or `for_sale: false` to create it off sale." };
  }
  const key = openCloudKey(deps.env);
  if (!key) return missingKey();
  const k = KIND[a.kind];
  let form;
  try {
    form = await itemForm({ ...a, for_sale: a.for_sale ?? true });
  } catch (err) {
    return { error: `monetize create: can't read the icon: ${err.message}` };
  }
  const r = await call("POST", k.path(a.universe), { ...deps, key, body: form });
  if (!r.ok || !r.body) return { error: failure(r, `create ${a.kind}`, k.write) };
  return { created: { kind: a.kind, ...item(a.kind, r.body) } };
}

/** Change the given fields of product/pass `id`; returns {updated: item}. */
export async function updateItem(a, deps = {}) {
  const bad = badFields(a);
  if (bad) return { error: bad };
  if (["name", "price", "description", "icon", "for_sale"].every((f) => a[f] === undefined)) {
    return { error: "monetize update: nothing to change (give name, price, description, icon, or for_sale)." };
  }
  const key = openCloudKey(deps.env);
  if (!key) return missingKey();
  const k = KIND[a.kind];
  let form;
  try {
    form = await itemForm(a);
  } catch (err) {
    return { error: `monetize update: can't read the icon: ${err.message}` };
  }
  const path = `${k.path(a.universe)}/${encodeURIComponent(a.id)}`;
  const r = await call("PATCH", path, { ...deps, key, body: form });
  if (!r.ok) return { error: failure(r, `update ${a.kind} ${a.id}`, k.write) };
  const g = await call("GET", `${path}/creator`, { ...deps, key });
  if (!g.ok || !g.body) return { updated: { kind: a.kind, id: a.id }, note: failure(g, `reading ${a.kind} ${a.id} back`, k.read) };
  return { updated: { kind: a.kind, ...item(a.kind, g.body) } };
}

/**
 * Read the place's name and server size; with `server_size`, set it.
 * Without `place`, the universe's root place.
 */
export async function placeSettings({ universe, place, server_size }, deps = {}) {
  if (server_size !== undefined && !wholeNumber(server_size, 1)) {
    return { error: `monetize settings: server_size must be a whole number of players, 1 or more (got ${server_size}).` };
  }
  const key = openCloudKey(deps.env);
  if (!key) return missingKey();
  let placeId = place;
  if (!placeId) {
    const u = await call("GET", `/cloud/v2/universes/${encodeURIComponent(universe)}`, { ...deps, key });
    const root = u.ok && u.body && String(u.body.rootPlace || "").split("/").pop();
    if (!root) return { error: failure(u.ok ? { status: u.status, text: "no rootPlace in the universe" } : u, `reading universe ${universe}`, "universe:read") };
    placeId = Number(root);
  }
  const path = `/cloud/v2/universes/${encodeURIComponent(universe)}/places/${encodeURIComponent(placeId)}`;
  const r = server_size === undefined
    ? await call("GET", path, { ...deps, key })
    : await call("PATCH", `${path}?updateMask=serverSize`, {
      ...deps, key, body: JSON.stringify({ serverSize: Number(server_size) }), headers: { "content-type": "application/json" },
    });
  if (r.status === 409) {
    return { error: `monetize settings: Roblox refused the change (HTTP 409) because the place is open in an active Team Create session. Close Team Create editing (or the session) and try again.` };
  }
  if (!r.ok || !r.body) return { error: failure(r, server_size === undefined ? `reading place ${placeId}` : `setting server size of place ${placeId}`, "universe.place:write") };
  const out = { universe, place: Number(placeId), name: r.body.displayName, server_size: r.body.serverSize, root: r.body.root === true };
  if (server_size !== undefined) out.updated = true;
  return out;
}

// ── check: ids in scripts vs the universe ──────────────────────────────────

const ID_RE = /(?<![\w./])\d{6,}(?!\w)/g;
const PRODUCT_RE = /product/i;
const PASS_RE = /pass/i;
const PLACEHOLDER_RE = /\w*(product|pass)\w*\s*[=:]\s*0(?!\d)/i;
const PRICE_RE = /(price|robux)\w*\s*[=:]\s*(\d+)/i;

/**
 * @param {{lines: Array<{path:string,line:number,text:string}>, products: object[], passes: object[]}} a
 *   lines: script lines from script_grep (duplicates allowed); products/passes: list items.
 * @returns {object} used, unknown_ids, placeholders, unused, off_sale, kind_mismatch, price_mismatch, issues
 */
export function checkScripts({ lines = [], products = [], passes = [] }) {
  const byId = new Map();
  for (const p of products) byId.set(Number(p.id), { kind: "product", ...p });
  for (const p of passes) byId.set(Number(p.id), { kind: "pass", ...p });

  const seen = new Set();
  const used = new Map();
  const unknown = [], placeholders = [], kindMismatch = [], priceMismatch = [];
  for (const l of lines) {
    const where = `${l.path}:${l.line}`;
    if (seen.has(where)) continue;
    seen.add(where);
    const text = String(l.text || "");
    const product = PRODUCT_RE.test(text), pass = PASS_RE.test(text);
    if ((product || pass) && PLACEHOLDER_RE.test(text)) placeholders.push({ at: where, text: text.trim() });
    for (const m of text.matchAll(ID_RE)) {
      const id = Number(m[0]);
      const it = byId.get(id);
      if (!it) {
        if (product || pass) unknown.push({ id, at: where, text: text.trim() });
        continue;
      }
      if (!used.has(id)) used.set(id, { ...it, at: [] });
      const u = used.get(id);
      if (!u.at.includes(where)) u.at.push(where);
      const other = it.kind === "product" ? pass && !product : product && !pass;
      if (other) kindMismatch.push({ id, kind: it.kind, name: it.name, at: where, text: text.trim() });
      const price = text.match(PRICE_RE);
      if (price && it.price !== null && Number(price[2]) !== it.price) {
        priceMismatch.push({ id, name: it.name, price: it.price, script_price: Number(price[2]), at: where });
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

// Lines that can hold a product or pass id: the words, and any 6+ digit number.
const CHECK_GREPS = ["[Pp][Rr][Oo][Dd][Uu][Cc][Tt]", "[Pp][Aa][Ss][Ss]", "%d%d%d%d%d%d"];

// Without `universe`, the place open in the Studio behind `send` names it.
async function resolveUniverse(a, send, deps) {
  if (a.universe !== undefined) return { universe: a.universe };
  const info = await send("plugin_info", {}, 8_000);
  if (!info || info.error || info.fanout) {
    return { error: `monetize: pass \`universe\`, or open the published place in Studio (${(info && info.error) || "no single Studio answered"}).` };
  }
  if (!info.place_id) {
    return { error: "monetize: the place open in Studio isn't published (PlaceId 0). Publish it first (File > Publish to Roblox), or pass `universe`." };
  }
  const u = await lookupUniverse(info.place_id, deps);
  return u.error ? u : { universe: u.universe, place: info.place_id };
}

async function check(universe, send, deps) {
  const items = await listItems({ universe }, deps);
  if (items.error) return items;
  const lines = [];
  let truncated = false;
  for (const pattern of CHECK_GREPS) {
    const r = await send("script_grep", { pattern, pattern_mode: "pattern", max_results: 200 }, 60_000);
    if (!r || r.error) return { ...r, error: `monetize check: couldn't search the scripts: ${(r && r.error) || "no reply"}` };
    lines.push(...(r.matches || []));
    if (r.truncated) truncated = true;
  }
  const out = {
    universe, products: (items.products || []).length, passes: (items.passes || []).length,
    ...checkScripts({ lines, products: items.products, passes: items.passes }),
  };
  for (const k of ["products_error", "passes_error"]) if (items[k]) out[k] = items[k];
  if (truncated) out.note = "A script search stopped at 200 lines, so some lines weren't read: `unused` may list items a script does use.";
  return out;
}

/**
 * Run one monetize action (list, create, update, check, settings).
 * @param {object} deps  send(command, payload, timeoutMs) reaches the Studio the
 *   call is routed to (plugin_info names the universe; check runs script_grep);
 *   fetchImpl, env, timeoutMs as for the other functions.
 */
export async function runMonetize(action, a, { send, ...deps }) {
  if (!openCloudKey(deps.env)) return missingKey();
  const t = await resolveUniverse(a, send, deps);
  if (t.error) return t;
  switch (action) {
    case "list": return listItems({ ...a, universe: t.universe }, deps);
    case "create": return createItem({ ...a, universe: t.universe }, deps);
    case "update": return updateItem({ ...a, universe: t.universe }, deps);
    case "settings": return placeSettings({ ...a, universe: t.universe, place: a.place ?? t.place }, deps);
    case "check": return check(t.universe, send, deps);
    default: return { error: `monetize: unknown action ${action}` };
  }
}
