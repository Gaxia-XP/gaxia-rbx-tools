// The pixel-fx manifest (art/pixel-fx/manifest.json): per exported asset its source, geometry,
// pages and upload records, plus the hand-off file roblox-vfx-compose reads.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, basename, extname } from "node:path";

export const SCHEMA = "gaxia.pixelfx.manifest/1";
export const DEFAULT_PX_STUDS = 0.145;
const COMPOSE_SCHEMA = "gaxia.vfx.manifest/1";
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Luau's reserved words: the generated module uses names as bare table keys, where these do not compile.
const LUAU_KEYWORDS = new Set(["and", "break", "do", "else", "elseif", "end", "false", "for", "function", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while"]);

function usageError(message) {
  const err = new Error(message);
  err.usage = true;
  return err;
}

/** `impacts/crit-hit` -> `CritHit`; a custom effect file path uses its base name. */
export function defaultName(id) {
  const base = basename(String(id).replace(/\\/g, "/"), extname(id));
  return base.split(/[^A-Za-z0-9]+/).filter(Boolean).map((s) => s[0].toUpperCase() + s.slice(1)).join("");
}

/** Returns `name` when it is a Luau identifier, else throws a usage error. */
export function checkName(name) {
  if (!NAME_RE.test(name)) throw usageError(`name "${name}" is not a Luau identifier (letters, digits, underscore; not starting with a digit)`);
  if (LUAU_KEYWORDS.has(name)) throw usageError(`name "${name}" is a Luau keyword; pass another --name`);
  return name;
}

/** Reads the manifest; a missing file is a new empty one, another schema or no positive pxStuds is a usage error. */
export function readManifest(path) {
  if (!existsSync(path)) return { schema: SCHEMA, pxStuds: DEFAULT_PX_STUDS, assets: {} };
  const doc = JSON.parse(readFileSync(path, "utf8"));
  if (doc.schema !== SCHEMA) throw usageError(`${path} has schema ${doc.schema}, expected ${SCHEMA}`);
  if (!(typeof doc.pxStuds === "number" && doc.pxStuds > 0)) throw usageError(`${path}: pxStuds must be a positive number (studs per art pixel, default ${DEFAULT_PX_STUDS})`);
  return doc;
}

export function writeManifest(path, manifest) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

const UPLOAD_FIELDS = ["decalId", "imageId", "servedSize", "servedVerified"];

/**
 * Adds or replaces an asset. A page whose sha256 is unchanged keeps its upload record; a changed
 * page loses it, and the asset is marked stale when that page had been uploaded.
 */
export function upsertAsset(manifest, asset) {
  const old = manifest.assets[asset.name];
  if (old && old.target !== asset.target) throw new Error(`name ${asset.name} is already a ${old.target} asset`);
  let stale = false;
  const pages = asset.pages.map((page, i) => {
    const before = old?.pages[i];
    const next = { ...page };
    for (const f of UPLOAD_FIELDS) delete next[f];
    if (before && before.sha256 === page.sha256) {
      for (const f of UPLOAD_FIELDS) if (before[f] !== undefined) next[f] = before[f];
    } else if (before?.imageId !== undefined) stale = true;
    return next;
  });
  const merged = { ...asset, pages };
  delete merged.stale;
  if (stale || (old?.stale && pages.some((p) => p.imageId === undefined))) merged.stale = true;
  const assets = { ...manifest.assets, [asset.name]: merged };
  const sorted = Object.fromEntries(Object.keys(assets).sort().map((k) => [k, assets[k]]));
  return { manifest: { ...manifest, assets: sorted }, stale: merged.stale === true };
}

/**
 * The first of `files` (the page file names an export writes) that is, ignoring case, a page of an asset
 * not in `names` (the assets it rewrites, whose own old pages it may replace): `{ file, owner }`, else null.
 */
export function pageClash(manifest, files, names) {
  const owners = new Map();
  for (const [owner, asset] of Object.entries(manifest.assets)) {
    if (!names.includes(owner)) for (const page of asset.pages) owners.set(page.file.toLowerCase(), owner);
  }
  for (const file of files) {
    const owner = owners.get(file.toLowerCase());
    if (owner !== undefined) return { file, owner };
  }
  return null;
}

/** Stores an upload's ids and the measured served size on one page (1-based). */
export function recordUpload(manifest, { name, page, decalId, imageId, served }) {
  const asset = manifest.assets[name];
  if (!asset) throw usageError(`no asset ${name}`);
  if (!Number.isInteger(page) || page < 1 || page > asset.pages.length) {
    throw usageError(`page ${page}: ${name} has ${asset.pages.length} pages`);
  }
  const cur = asset.pages[page - 1];
  if (served && (served[0] !== cur.width || served[1] !== cur.height)) {
    throw new Error(`served size ${served[0]}x${served[1]} differs from the file's ${cur.width}x${cur.height}: Roblox scaled it`);
  }
  const updated = { ...cur, decalId, imageId, servedSize: served ?? null, servedVerified: Boolean(served) };
  const pages = asset.pages.map((p, i) => (i === page - 1 ? updated : p));
  const next = { ...asset, pages };
  if (pages.every((p) => p.imageId !== undefined)) delete next.stale;
  return { ...manifest, assets: { ...manifest.assets, [name]: next } };
}

/** One warning per uploaded page whose served size was never measured (recorded without --served). */
export function unverifiedWarnings(manifest) {
  const out = [];
  for (const asset of Object.values(manifest.assets)) {
    asset.pages.forEach((page, i) => {
      if (page.imageId !== undefined && page.servedVerified !== true) out.push(`${asset.name} page ${i + 1}: served size not verified; measure it and run record --served`);
    });
  }
  return out;
}

/**
 * Reads the gaxia.vfx.manifest/1 file roblox-vfx-compose reads (a missing file is a new empty one).
 * Bad JSON, another schema or a `textures` that is not a role table is a usage error naming the file.
 */
export function readComposeManifest(path) {
  if (!existsSync(path)) return { schema: COMPOSE_SCHEMA, textures: {}, meshes: {} };
  let doc;
  try {
    doc = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw usageError(`--compose-manifest ${path} is not valid JSON: ${e.message}`);
  }
  if (doc === null || typeof doc !== "object" || doc.schema !== COMPOSE_SCHEMA) {
    throw usageError(`--compose-manifest ${path} has schema ${doc?.schema}, expected ${COMPOSE_SCHEMA}`);
  }
  if (doc.textures !== undefined && (doc.textures === null || typeof doc.textures !== "object" || Array.isArray(doc.textures))) {
    throw usageError(`--compose-manifest ${path}: textures must be a table of role -> id`);
  }
  return doc;
}

/**
 * Writes the compose file: one texture role per flipbook with an image id; a flipbook without one
 * (not uploaded, or stale after a re-export) loses its role, so no old id outlives its sheet. Other
 * roles stay. `doc` is readComposeManifest's result (read it before writing anything else).
 * Returns one warning per flipbook without an id.
 */
export function writeComposeManifest(path, manifest, doc = readComposeManifest(path)) {
  doc.textures ??= {};
  const warnings = [];
  for (const asset of Object.values(manifest.assets)) {
    if (asset.target !== "flipbook") continue;
    const id = asset.pages[0]?.imageId;
    if (id !== undefined) {
      doc.textures[asset.name] = { id: `rbxassetid://${id}` };
      continue;
    }
    const removed = doc.textures[asset.name] !== undefined;
    delete doc.textures[asset.name];
    warnings.push(`${asset.name}: no image id yet${removed ? ", so its old id was removed" : ""} (upload it, then run record with --compose-manifest ${path})`);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
  return warnings;
}
