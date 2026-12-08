// The pixel-fx manifest (art/pixel-fx/manifest.json): per exported asset its source, geometry,
// pages and upload records, plus the hand-off file roblox-vfx-compose reads.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, basename, extname } from "node:path";

export const SCHEMA = "gaxia.pixelfx.manifest/1";
export const DEFAULT_PX_STUDS = 0.145;
const COMPOSE_SCHEMA = "gaxia.vfx.manifest/1";
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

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
  return name;
}

/** Reads the manifest; a missing file is a new empty one, another schema is a usage error. */
export function readManifest(path) {
  if (!existsSync(path)) return { schema: SCHEMA, pxStuds: DEFAULT_PX_STUDS, assets: {} };
  const doc = JSON.parse(readFileSync(path, "utf8"));
  if (doc.schema !== SCHEMA) throw usageError(`${path} has schema ${doc.schema}, expected ${SCHEMA}`);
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

/**
 * Writes the gaxia.vfx.manifest/1 file roblox-vfx-compose reads: one texture role per flipbook with
 * an image id; everything else in the file stays. Returns one warning per flipbook without an id.
 */
export function writeComposeManifest(path, manifest) {
  const doc = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { schema: COMPOSE_SCHEMA, textures: {}, meshes: {} };
  doc.textures ??= {};
  const warnings = [];
  for (const asset of Object.values(manifest.assets)) {
    if (asset.target !== "flipbook") continue;
    const id = asset.pages[0]?.imageId;
    if (id === undefined) warnings.push(`${asset.name}: no image id yet (upload it and run record)`);
    else doc.textures[asset.name] = { id: `rbxassetid://${id}` };
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
  return warnings;
}
