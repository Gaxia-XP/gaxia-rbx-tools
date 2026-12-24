/**
 * server/lib/assets/creator-store.mjs
 * `asset search`: the Creator Store's own search (toolbox-service v2
 * assets:search, the endpoint behind create.roblox.com/store). It answers
 * without auth; if Roblox refuses an anonymous call, the call is retried once
 * with ROBLOX_OPEN_CLOUD_API_KEY (scope creator-store-product:read). Results
 * keep only what picking an asset needs, plus a thumbnail URL for the visual
 * categories. Store text is third-party: every result is marked untrusted, and
 * each asset's name and description are scanned for lures (lib/luau/lures.mjs),
 * the description although the results leave it out.
 */
import { assetSearchEnvelope } from "../luau/lures.mjs";

const SEARCH_URL = "https://apis.roblox.com/toolbox-service/v2/assets:search";
const THUMBS_URL = "https://thumbnails.roblox.com/v1/assets";
const TIMEOUT_MS = 15_000;
const MAX_PAGE = 30;

export const CATEGORIES = ["Model", "MeshPart", "Decal", "Audio", "Video", "FontFamily"];
export const SORTS = ["Relevance", "Trending", "Top", "Ratings", "CreateTime", "UpdatedTime"];
const AUDIO_TYPES = ["Music", "SoundEffect"];
const NEWEST_FIRST = new Set(["CreateTime", "UpdatedTime"]);
const HAS_THUMBNAIL = new Set(["Model", "MeshPart", "Decal", "Video"]);

// Case-insensitive enum match: undefined when not given, null when unknown.
function pick(value, allowed) {
  if (value === undefined || value === null || value === "") return undefined;
  return allowed.find((x) => x.toLowerCase() === String(value).toLowerCase()) ?? null;
}

function searchParams(a, category, sort, audioType) {
  const q = new URLSearchParams({ searchCategoryType: category });
  if (a.query) q.set("query", String(a.query));
  q.set("maxPageSize", String(Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(a.limit)) || 10))));
  if (a.page) q.set("pageToken", String(a.page));
  if (sort && sort !== "Relevance") {
    q.set("sortCategory", sort);
    if (NEWEST_FIRST.has(sort)) q.set("sortDirection", "Descending");
  }
  q.set("includeOnlyVerifiedCreators", String(a.verified_only !== false));
  if (a.free_only !== false) q.set("maxPriceCents", "0");
  if (category === "Audio") {
    if (audioType) q.set("audioTypes", audioType);
    const [min, max] = Array.isArray(a.duration) ? a.duration.map(Number) : [];
    if (Number.isFinite(min)) q.set("audioMinDurationSeconds", String(Math.max(0, Math.trunc(min))));
    if (Number.isFinite(max)) q.set("audioMaxDurationSeconds", String(Math.max(1, Math.trunc(max))));
  }
  return q;
}

async function getJson(url, { fetchImpl, timeoutMs, headers = {} }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { headers: { accept: "application/json", ...headers }, signal: ctrl.signal });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch {}
    return { ok: res.ok, status: res.status, body, text, retryAfter: res.headers.get("retry-after") };
  } catch (err) {
    if (ctrl.signal.aborted) throw new Error(`${new URL(url).host} took longer than ${timeoutMs / 1000} s`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Roblox's error bodies: {errors: [{message}]} or {errors: {field: [messages]}, title}.
function errorDetail(body) {
  const e = body && body.errors;
  if (Array.isArray(e)) return e.map((x) => x && x.message).filter(Boolean).join("; ");
  if (e && typeof e === "object") return Object.values(e).flat().join("; ");
  return (body && body.title) || "";
}

function price(product) {
  const p = product && product.purchasePrice;
  const q = p && p.quantity;
  const amount = q ? q.significand * 10 ** q.exponent : 0;
  if (!amount) return null;
  return p.currencyCode === "USD" ? `$${amount.toFixed(2)}` : `${amount.toFixed(2)} ${p.currencyCode}`;
}

function summarize({ asset = {}, creator = {}, voting = {}, creatorStoreProduct }) {
  const out = { id: asset.id, name: asset.name, creator: creator.name };
  if (creator.verified === false) out.verified = false;
  const cost = price(creatorStoreProduct);
  if (cost) {
    out.price = cost;
    out.store = `https://create.roblox.com/store/asset/${asset.id}`;
  }
  if (voting.showVotes && voting.voteCount > 0) out.votes = `${voting.upVotePercent}% of ${voting.voteCount}`;
  if (typeof asset.scriptCount === "number") out.scripts = asset.scriptCount;
  if (asset.objectMeshSummary && asset.objectMeshSummary.triangles) out.triangles = asset.objectMeshSummary.triangles;
  const contains = Object.entries(asset.instanceCounts || {}).filter(([k, n]) => k !== "script" && n > 0);
  if (contains.length) out.contains = Object.fromEntries(contains);
  if (typeof asset.durationSeconds === "number") out.seconds = asset.durationSeconds;
  if (asset.audioType) out.audio_type = asset.audioType;
  if (asset.updateTime) out.updated = String(asset.updateTime).slice(0, 10);
  return out;
}

// Best effort: a missing thumbnail never fails the search.
async function thumbnails(ids, deps) {
  const q = new URLSearchParams({ assetIds: ids.join(","), returnPolicy: "PlaceHolder", size: "420x420", format: "Png", isCircular: "false" });
  try {
    const r = await getJson(`${THUMBS_URL}?${q}`, deps);
    if (!r.ok || !r.body || !Array.isArray(r.body.data)) return new Map();
    return new Map(r.body.data.filter((t) => t.state === "Completed" && t.imageUrl).map((t) => [t.targetId, t.imageUrl]));
  } catch {
    return new Map();
  }
}

/**
 * @param {object} a  asset search args (query, category, sort, limit, page, free_only, verified_only, audio_type, duration)
 * @param {{fetchImpl?: Function, env?: object, timeoutMs?: number}} deps
 * @returns {Promise<object>} {category, total, next_page?, refine?, results[], untrusted, notice, lures?} or {error}
 */
export async function searchCreatorStore(a = {}, { fetchImpl = fetch, env = process.env, timeoutMs = TIMEOUT_MS } = {}) {
  const category = pick(a.category ?? "Model", CATEGORIES);
  if (!category) return { error: `asset search: unknown category "${a.category}" (${CATEGORIES.join(", ")}).` };
  const sort = pick(a.sort, SORTS);
  if (sort === null) return { error: `asset search: unknown sort "${a.sort}" (${SORTS.join(", ")}).` };
  const audioType = pick(a.audio_type, AUDIO_TYPES);
  if (audioType === null) return { error: `asset search: unknown audio_type "${a.audio_type}" (${AUDIO_TYPES.join(", ")}).` };

  const url = `${SEARCH_URL}?${searchParams(a, category, sort, audioType)}`;
  const deps = { fetchImpl, timeoutMs };
  let r;
  try {
    r = await getJson(url, deps);
    if (r.status === 401 || r.status === 403) {
      const key = String(env.ROBLOX_OPEN_CLOUD_API_KEY || "").trim();
      if (!key) {
        return { error: `Roblox refused an anonymous Creator Store search (HTTP ${r.status}). Set ROBLOX_OPEN_CLOUD_API_KEY to an Open Cloud key with the creator-store-product:read scope.` };
      }
      r = await getJson(url, { ...deps, headers: { "x-api-key": key } });
    }
  } catch (err) {
    return { error: `Creator Store search failed: ${err.message}` };
  }
  if (r.status === 429) {
    return { error: `The Creator Store search is rate-limited (HTTP 429); try again in ${r.retryAfter || "a few"} s.` };
  }
  if (!r.ok || !r.body) {
    const detail = errorDetail(r.body) || r.text.slice(0, 200);
    return { error: `Creator Store search failed: HTTP ${r.status}${detail ? ` ${detail}` : ""}` };
  }

  const found = r.body.creatorStoreAssets || [];
  const results = found.map(summarize);
  if (HAS_THUMBNAIL.has(category) && results.length) {
    const thumbs = await thumbnails(results.map((x) => x.id), deps);
    for (const x of results) {
      const t = thumbs.get(x.id);
      if (t) x.thumbnail = t;
    }
  }
  const out = { category, total: r.body.totalResults ?? results.length };
  if (r.body.nextPageToken) out.next_page = r.body.nextPageToken;
  const facets = r.body.queryFacets && r.body.queryFacets.availableFacets;
  if (Array.isArray(facets) && facets.length) out.refine = facets;
  out.results = results;
  return assetSearchEnvelope(out, found.map((x) => ({ name: x?.asset?.name, description: x?.asset?.description })));
}
