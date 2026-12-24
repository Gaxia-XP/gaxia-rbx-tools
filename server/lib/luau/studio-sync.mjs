/**
 * server/lib/luau/studio-sync.mjs
 * `script sync`, `sync_pull`, `sync_status`, `sync_release`: keep the open place and a Rojo-layout
 * checkout in step without `rojo serve` or the Rojo plugin, and never lose work someone did in Studio.
 *
 * Studio is the shared truth, like `main`; a checkout is like a branch. `sync_pull` mirrors Studio
 * into the files (on a `studio` branch) and writes `.gaxia-sync.json`, the base: what Studio held,
 * per item, when those files were pulled. `sync` compares three ways: the checkout's file (F),
 * Studio now (T) and the base (B). Only the side that changed wins; when both changed it stops
 * with SYNC_CONFLICTS and changes nothing, unless the user approved `overwrite_studio` for a path.
 *
 * B for an item is exactly one of (spec section 9): this worktree's own last push of it (kept in
 * the git dir, used while the HEAD manifest entry it was made against still stands and its commit
 * is HEAD or an ancestor), else the HEAD manifest entry if the file followed it (the first-parent
 * trust walk), else none.
 *
 * The file -> instance mapping comes from `rojo sourcemap` (the CLI only; no server). Scripts are
 * compared by class-and-source hashes; models by Studio fingerprints (a hash of
 * SerializeInstancesAsync) and file hashes; .meta.json values by per-name value hashes. The place
 * keeps a record (ServerStorage.__GaxiaSync) of which checkout and commit it holds, who holds it,
 * and which paths sync ever wrote (`seen`, `built`).
 */

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, relative, resolve, sep as pathSep } from "node:path";

export const HOLD_IDLE_SECONDS = 30 * 60;
export const MANIFEST = ".gaxia-sync.json";
/**
 * The manifest of one project file: `.gaxia-sync.json` for default.project.json, else
 * `.gaxia-sync.<name>.json` for `<name>.project.json`, so a narrower project file in the same folder
 * never reads another's base (and never deletes what that one maps).
 */
export const manifestName = (projectFile) => {
  const name = basename(projectFile).replace(/\.project\.json$/i, "");
  return name.toLowerCase() === "default" ? MANIFEST : `.gaxia-sync.${name}.json`;
};
const PUSHED_FILE = "gaxia-sync-pushed.json";
const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript"]);
// Files whose whole instance (with its children) comes from the file, so it is rebuilt and replaced.
const MODEL_FILE = /\.(rbxm|rbxmx|model\.json|txt|csv|toml)$/i;
const META_FILE = /\.meta\.json$/i;
const SCRIPT_FILE = /\.(luau|lua)$/i;
const OPS_CHARS_PER_CALL = 600_000; // script text per sync_apply call: the plugin's poll carries it
const MODEL_BYTES_PER_CALL = 2_000_000; // .rbxm bytes per sync_apply call, before base64
const READ_SCRIPTS_PER_CALL = 40; // sync_read: script sources per call
const DIRTY_LISTED = 20;
// The branch sync_pull writes on (the studio-branch workflow), and the one-time setup of its worktree.
const STUDIO_BRANCH = "studio";
const STUDIO_SETUP = `once: git worktree add -b ${STUDIO_BRANCH} ../<game>-studio <the commit sync_status says Studio holds>`;
// The sync contract the plugin's sync_scan must answer with (sync_proto): an older plugin
// answers without it, and a sync planned on its answer would be wrong.
export const SYNC_PROTO = 2;
// Conflicts overwrite_studio never resolves: a person moves or removes these in Studio first.
const UNRESOLVABLE = new Set(["has_studio_children", "has_studio_state", "referenced_from_outside", "duplicate", "unreadable", "occupied_in_studio"]);

const sep = "\u001f";
export const keyOf = (names) => names.join(sep);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const dotted = (names) => names.map((n) => (IDENT.test(n) ? n : `[${JSON.stringify(n)}]`)).join(".").replace(/\.\[/g, "[");

/** The names a `dotted` path stands for. */
export function undotted(s) {
  const names = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === "[") {
      let j = i + 2;
      while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
      names.push(JSON.parse(s.slice(i + 1, j + 1)));
      i = j + 2;
    } else {
      let j = i;
      while (j < s.length && s[j] !== "." && s[j] !== "[") j++;
      names.push(s.slice(i, j));
      i = j;
    }
    if (s[i] === ".") i++;
  }
  return names;
}

/** Text as the plugin hashes it: no BOM, LF line ends. */
export const normalize = (text) => text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
/** First 16 hex digits of sha256, the form the plugin returns. */
export const hashText = (text) => createHash("sha256").update(normalize(text), "utf8").digest("hex").slice(0, 16);
/** A script's identity, as the plugin hashes it: its class, then its text. */
export const scriptHash = (className, source) => hashText(`${className}\0${normalize(source)}`);
const hashBytes = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 16);
// A binary .rbxm by its bytes; text model files like scripts, so a checkout git wrote with CRLF
// line ends doesn't look changed next to one written with LF.
const hashModelFile = async (file) => (/\.rbxm$/i.test(file) ? hashBytes(await readFile(file)) : hashText(await readFile(file, "utf8")));

/**
 * A .meta.json value's hash as the plugin would compute it from Studio's value
 * (typeof .. ":" .. tostring), or undefined when that can't be known here (an enum, a float that
 * may not survive float32, a Vector3, ...). Unknown never counts as equal. A property's plain
 * string may be an enum, so it is a string only when `studioType` (sync_scan's typeof of Studio's
 * value) says so.
 */
export function jsonValueHash(v, kind, studioType) {
  const num = (n) => (Number.isInteger(n) && Math.abs(n) < 1e9 ? String(n) : undefined);
  let type;
  let text;
  if (typeof v === "boolean") [type, text] = ["boolean", String(v)];
  else if (typeof v === "number") [type, text] = ["number", num(v)];
  else if (typeof v === "string" && (kind === "a" || studioType === "string")) [type, text] = ["string", v];
  else if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1) {
    const [[tag, inner]] = Object.entries(v);
    if (tag === "Bool" && typeof inner === "boolean") [type, text] = ["boolean", String(inner)];
    else if (/^(Float64|Float32|Int32|Int64)$/.test(tag) && typeof inner === "number") [type, text] = ["number", num(inner)];
    else if (tag === "String" && typeof inner === "string") [type, text] = ["string", inner];
  }
  if (type === undefined || text === undefined) return undefined;
  return createHash("sha256").update(`${type}:${text}`, "utf8").digest("hex").slice(0, 16);
}

function run(cmd, args, cwd, timeout = 120_000, input = undefined) {
  return new Promise((done) => {
    const child = execFile(cmd, args, { cwd, timeout, maxBuffer: 512 * 1024 * 1024, windowsHide: true, encoding: "utf8" }, (err, stdout, stderr) =>
      done({ ok: !err, stdout, stderr, error: err }));
    if (input !== undefined) child.stdin.end(input);
  });
}

/** The project file for `project` (a checkout folder or a *.project.json). */
export async function findProject(project) {
  if (typeof project !== "string" || !project.trim()) return { error: "`project` must be the checkout folder (or its .project.json)." };
  const p = resolve(project.trim());
  if (!existsSync(p)) return { error: `No such folder or file: ${p}` };
  if (statSync(p).isFile()) return p.endsWith(".project.json") ? { file: p, dir: dirname(p) } : { error: `${p} is not a .project.json` };
  if (existsSync(join(p, "default.project.json"))) return { file: join(p, "default.project.json"), dir: p };
  const found = (await readdir(p)).filter((f) => f.endsWith(".project.json"));
  if (found.length === 1) return { file: join(p, found[0]), dir: p };
  return { error: found.length ? `${p} has several .project.json files (${found.join(", ")}): pass one as \`project\`.` : `${p} has no .project.json: it isn't a Rojo-layout project.` };
}

/** Branch, commit and uncommitted files (untracked ones too) of the checkout, or nulls outside git. */
export async function gitState(dir) {
  const top = await run("git", ["rev-parse", "--show-toplevel"], dir, 15_000);
  if (!top.ok) return { checkout: dir, branch: null, commit: null, dirty: [] };
  const [branch, commit, status, upstream] = await Promise.all([
    run("git", ["rev-parse", "--abbrev-ref", "HEAD"], dir, 15_000),
    run("git", ["rev-parse", "--short", "HEAD"], dir, 15_000),
    run("git", ["status", "--porcelain", "-z", "--untracked-files=all", "--", "."], dir, 30_000),
    run("git", ["rev-parse", "--short", "@{upstream}"], dir, 15_000),
  ]);
  const checkout = resolve(top.stdout.trim());
  return {
    checkout,
    branch: branch.ok ? branch.stdout.trim() : null,
    commit: commit.ok ? commit.stdout.trim() : null,
    upstream: upstream.ok ? upstream.stdout.trim() : null,
    dirty: status.ok ? porcelainPaths(status.stdout).map((p) => ({ path: p, abs: resolve(checkout, p) })) : [],
  };
}

/** Paths from `git status --porcelain -z`: "XY path" entries; a rename or copy is followed by its old path. */
export function porcelainPaths(out) {
  const entries = out.split("\0");
  const paths = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.length < 4) continue;
    paths.push(e.slice(3));
    if (e[0] === "R" || e[0] === "C") i++;
  }
  return paths;
}

const lower = (p) => p.toLowerCase();

/** The uncommitted files that can change the place: mapped files, or files in or under a folder the project maps files from. */
export function placeDirty(dirty, map) {
  return dirty.filter(({ abs }) => {
    if (map.files.has(lower(abs))) return true;
    for (let d = dirname(abs); d !== dirname(d); d = dirname(d)) if (map.dirs.has(lower(d))) return true;
    return false;
  }).map((d) => d.path);
}

/**
 * Walks `rojo sourcemap --include-non-scripts --absolute` into what the checkout puts in the place:
 * scripts (synced by text), models (rebuilt whole), metas (properties set from a .meta.json), every
 * instance path it describes, and which of those sit inside a model file (whose contents are the
 * file's business, not individual files').
 */
export function readTree(tree) {
  const scripts = new Map();
  const models = new Map();
  const metas = new Map();
  const nodes = new Map(); // key -> { inModel, folder, className, files }
  const services = [];
  // Where the place comes from, to tell which uncommitted files matter (placeDirty). Project files
  // are left out: the root's folder would otherwise count every file in the checkout.
  const mappedFiles = new Set();
  const dirs = new Set();
  const walk = (node, names, inModel) => {
    const files = node.filePaths ?? [];
    for (const f of files) {
      if (/\.project\.json$/i.test(f)) continue;
      mappedFiles.add(lower(resolve(f)));
      dirs.add(lower(dirname(resolve(f))));
    }
    const model = files.find((f) => MODEL_FILE.test(f) || (/\.json$/i.test(f) && !META_FILE.test(f) && !/\.project\.json$/i.test(f)));
    const meta = files.find((f) => META_FILE.test(f));
    const source = files.find((f) => SCRIPT_FILE.test(f));
    const key = keyOf(names);
    // A JSON module (Rojo's .json -> ModuleScript) is built like a model, not synced as text.
    const isScript = SCRIPT_CLASSES.has(node.className) && source && !model;
    // A model file's own node counts as inside it: scripts the sourcemap doesn't list under it are the file's.
    nodes.set(key, { inModel: inModel || Boolean(model), folder: node.className === "Folder" && files.length === 0, className: node.className, files });
    if (names.length > 0 && !inModel) {
      if (isScript) scripts.set(key, { names, className: node.className, file: source });
      if (model) models.set(key, { names, className: node.className, file: model });
      else if (meta) metas.set(key, { names, className: node.className, file: meta });
    }
    for (const child of node.children ?? []) walk(child, [...names, child.name], inModel || Boolean(model));
  };
  for (const child of tree.children ?? []) {
    services.push(child.name);
    walk(child, [child.name], false);
  }
  return { scripts, models, metas, nodes, services, files: mappedFiles, dirs };
}

/** True when a Studio instance at `names` sits where the checkout's files own the children. */
function fileOwned(map, names) {
  let depth = names.length - 1;
  while (depth > 0 && !map.nodes.has(keyOf(names.slice(0, depth)))) depth--;
  const ownerKey = keyOf(names.slice(0, depth));
  const owner = map.nodes.get(ownerKey);
  return depth > 0 && Boolean(owner) && !owner.inModel && !map.keepsUnknown?.has(ownerKey);
}

/** Each mapped .meta.json, parsed: key -> { raw, json, props, attrs } or { error }. */
export async function loadMetas(map) {
  const out = new Map();
  for (const [key, m] of map.metas) {
    const raw = await readFile(m.file, "utf8");
    try {
      const json = JSON.parse(normalize(raw));
      out.set(key, { raw, json, props: Object.keys(json.properties ?? {}), attrs: Object.keys(json.attributes ?? {}) });
    } catch (e) {
      out.set(key, { raw, error: e.message });
    }
  }
  return out;
}

// What sync_scan is asked for: scripts in the mapped services, fingerprints of mapped models and
// of models the base knows that the checkout no longer maps, and the value hashes of metas.
function scanPayload(map, metas, extraModels = []) {
  const models = [...map.models.values()].map((m) => m.names);
  const mapped = new Set(map.models.keys());
  for (const names of extraModels) if (!mapped.has(keyOf(names))) models.push(names);
  const metaList = [];
  for (const [key, m] of map.metas) {
    const info = metas.get(key);
    if (m.names.length >= 2 && info && !info.error) metaList.push({ path: m.names, props: info.props });
  }
  return { services: map.services, models, metas: metaList };
}

/** What sync_scan said, by key. T is a hash or fingerprint, or "missing", "duplicate", "unreadable". */
function readScan(scan) {
  const dupes = new Set((scan.duplicates ?? []).map(keyOf));
  const scripts = new Map();
  for (const s of scan.scripts ?? []) {
    const key = keyOf(s.path);
    if (s.duplicate || scripts.has(key)) dupes.add(key);
    scripts.set(key, s);
  }
  const missing = new Set((scan.missing ?? []).map(keyOf));
  const fps = new Map((scan.model_fps ?? []).map((m) => [keyOf(m.path), m.fp ?? "unreadable"]));
  const values = new Map((scan.meta_values ?? []).map((m) => [keyOf(m.path), m.values ?? {}]));
  const types = new Map((scan.meta_values ?? []).map((m) => [keyOf(m.path), m.types && !Array.isArray(m.types) ? m.types : {}]));
  return {
    dupes,
    scripts,
    script: (key) => (dupes.has(key) ? "duplicate" : !scripts.has(key) ? "missing" : scripts.get(key).unreadable || !scripts.get(key).hash ? "unreadable" : scripts.get(key).hash),
    model: (key) => (dupes.has(key) ? "duplicate" : missing.has(key) ? "missing" : fps.get(key) ?? "unreadable"),
    meta: (key) => (dupes.has(key) ? "duplicate" : missing.has(key) ? "missing" : values.get(key) ?? "missing"),
    metaTypes: (key) => types.get(key) ?? {},
  };
}

const NO_BASE = { get: () => undefined, keys: () => [], head: {} };
const isValue = (t) => t !== "missing" && t !== "duplicate" && t !== "unreadable";

/**
 * The three-way plan. `scan` is sync_scan's answer; `base.get(kind:dotted)` gives B; `inspect`
 * asks sync_scan for the descendants, state and outside references of delete and replace
 * candidates. Pure apart from reading the checkout's files.
 */
export async function planSync(map, scan, { base = NO_BASE, overwrite = [], inspect = async () => [], metas = null } = {}) {
  metas ??= await loadMetas(map);
  const record = scan.record ?? null;
  const over = new Set(overwrite);
  const built = record?.built ?? {};
  // Paths sync or pull ever saw in Studio. Every key of the HEAD manifest counts, trusted or not:
  // pull wrote it because Studio had it, so Studio lacking it now means someone deleted it there.
  const fromHead = Object.keys(base.head ?? {}).map((k) => k.slice(k.indexOf(":") + 1));
  const seen = new Set([...(record?.seen ?? []), ...Object.keys(built), ...fromHead]);
  const T = readScan(scan);
  const scriptOps = [];
  const modelOps = [];
  const conflicts = [];
  const kept = [];
  const onlyInStudio = [];
  const classDiffers = [];
  const metaLeft = [];
  const unverified = [];
  const overwritten = [];
  const skipped = [];
  const present = []; // mapped paths Studio has: the record's `seen`
  const delCandidates = [];
  const want = { scripts: new Map(), models: new Map(), metas: new Map(), inline: {} };

  // A conflict, or the checkout's version when the user approved overwriting that path.
  const clash = (names, kind, studio, checkout, take, extra = {}) => {
    const label = dotted(names);
    if (take && over.has(label) && !UNRESOLVABLE.has(kind)) {
      if (!overwritten.includes(label)) overwritten.push(label);
      take();
      return;
    }
    if (conflicts.some((c) => c.path === label && c.kind === kind && c.name === extra.name)) return;
    conflicts.push({ path: label, kind, studio, checkout, ...extra });
  };

  // Scripts.
  for (const [key, w] of map.scripts) {
    const label = dotted(w.names);
    const source = normalize(await readFile(w.file, "utf8"));
    const F = scriptHash(w.className, source);
    want.scripts.set(key, F);
    const t = T.script(key);
    if (t !== "missing") present.push(label);
    if (t === F) continue; // the same result whatever the base
    const got = T.scripts.get(key);
    const op = { path: w.names, class: w.className, source, folders: foldersFor(map, w.names), key };
    const write = () => {
      if (t === "missing") scriptOps.push({ ...op, op: "create" });
      else scriptOps.push({ ...op, op: got.class === w.className ? "set" : "replace", expect: t });
    };
    const B = base.get(`script:${label}`)?.hash;
    if (B === undefined) {
      if (t === "missing" && !seen.has(label)) write();
      else clash(w.names, t === "missing" ? "deleted_in_studio" : isValue(t) ? "no_base" : t, t, F, write);
      continue;
    }
    const studioChanged = t !== B;
    const checkoutChanged = F !== B;
    if (!studioChanged) write();
    else if (!checkoutChanged) kept.push(t === "missing" ? `${label} (deleted in Studio)` : label);
    else clash(w.names, t === "missing" ? "deleted_in_studio" : isValue(t) ? "changed_both" : t, t, F, write);
  }

  // Studio scripts no file describes, where the checkout's files own the children: deleted only
  // when the base knows them (the checkout removed the file) and Studio still has the base's.
  for (const [key, got] of T.scripts) {
    if (map.nodes.has(key)) {
      // A Studio script where the checkout maps something else (a plain folder, say): neither
      // written nor deleted, but the place isn't the checkout there (class_differs).
      const node = map.nodes.get(key);
      if (!map.scripts.has(key) && !map.models.has(key) && !node.inModel && node.className !== got.class) {
        classDiffers.push(`${dotted(got.path)} (${got.class} in Studio, ${node.className} in the checkout)`);
      }
      continue;
    }
    if (!fileOwned(map, got.path)) continue;
    const label = dotted(got.path);
    const B = base.get(`script:${label}`)?.hash;
    if (B === undefined) {
      onlyInStudio.push(label);
      continue;
    }
    const t = T.script(key);
    const del = () => delCandidates.push({ path: got.path, expect: t, kind: "script" });
    if (!isValue(t)) clash(got.path, t, t, "deleted", null);
    else if (t !== B) clash(got.path, "changed_in_studio", t, "deleted", del);
    else del();
  }

  // Models.
  const mappedModels = new Set();
  for (const [key, m] of map.models) {
    const label = dotted(m.names);
    mappedModels.add(label);
    const F = await hashModelFile(m.file);
    want.models.set(key, F);
    if (m.names.length < 2) {
      skipped.push(`${label}: a model file can't replace a service`);
      continue;
    }
    const t = T.model(key);
    if (t !== "missing") present.push(label);
    const b = built[label];
    if (b && b.file === F && b.fp === t) continue; // Studio holds exactly what this file built
    const rebuild = () => modelOps.push({ mode: "replace", path: m.names, file: m.file, folders: foldersFor(map, m.names), expect_fp: t === "missing" ? undefined : t, key, fileHash: F });
    const B = base.get(`model:${label}`);
    if (!B) {
      if (t === "missing") {
        if (seen.has(label)) clash(m.names, "deleted_in_studio", t, F, rebuild);
        else rebuild();
      } else if (isValue(t) && over.has(label)) {
        overwritten.push(label);
        rebuild();
      } else unverified.push(label); // no base: Studio's copy is taken as it is (never rebuilt unasked)
      continue;
    }
    const studioChanged = t !== B.fp;
    const checkoutChanged = F !== B.file;
    if (!studioChanged && !checkoutChanged) continue;
    if (!studioChanged) rebuild();
    else if (!checkoutChanged) kept.push(t === "missing" ? `${label} (deleted in Studio)` : label);
    else clash(m.names, t === "missing" ? "deleted_in_studio" : isValue(t) ? "changed_both" : t, t, F, isValue(t) || t === "missing" ? rebuild : null);
  }
  // Models the base knows that the checkout no longer maps: deleted under the script rule, so only
  // where the checkout's files own the children (not a folder it stopped mapping, one that keeps
  // unknown instances, or a model file's insides).
  for (const k of base.keys()) {
    if (!k.startsWith("model:")) continue;
    const label = k.slice(6);
    if (mappedModels.has(label)) continue;
    const names = undotted(label);
    if (names.length < 2) continue;
    const t = T.model(keyOf(names));
    if (t === "missing") continue;
    const node = map.nodes.get(keyOf(names));
    if (node) {
      // The checkout now describes it another way (a folder of files, say): Studio's copy stays.
      if (!node.inModel && !map.scripts.has(keyOf(names))) classDiffers.push(`${label} (a model in Studio, a ${node.className} in the checkout)`);
      continue;
    }
    if (!fileOwned(map, names)) {
      onlyInStudio.push(label);
      continue;
    }
    const del = () => delCandidates.push({ path: names, expect: t, kind: "model" });
    if (!isValue(t)) clash(names, t, t, "deleted", null);
    else if (t !== base.get(k).fp) clash(names, "changed_in_studio", t, "deleted", del);
    else del();
  }

  // Metas, per name. A script this sync creates is a fresh instance: its meta's names are all
  // written, against the values a rescan finds once the script is in place. A replaced script
  // carries the old one's attributes, so its meta follows the three-way rule like any other.
  const fresh = new Set(scriptOps.filter((o) => o.op === "create").map((o) => o.key));
  const mappedMetas = new Set();
  for (const [key, m] of map.metas) {
    const label = dotted(m.names);
    mappedMetas.add(label);
    if (m.names.length < 2) continue;
    const info = metas.get(key);
    if (!info || info.error) {
      skipped.push(`${label}: ${basename(m.file)} is not valid JSON (${info?.error ?? "unreadable"})`);
      continue;
    }
    const fileHash = hashText(info.raw);
    const names = [...info.props.map((p) => `p:${p}`), ...info.attrs.map((a) => `a:${a}`)];
    const valueOf = (n) => (n.startsWith("p:") ? info.json.properties[n.slice(2)] : info.json.attributes[n.slice(2)]);
    const types = T.metaTypes(key);
    const F = Object.fromEntries(names.map((n) => [n, jsonValueHash(valueOf(n), n[0], types[n])]));
    const B = base.get(`meta:${label}`);
    want.metas.set(key, { fileHash, names, F });
    for (const n of Object.keys(B?.values ?? {})) if (!names.includes(n)) metaLeft.push(`${label} ${n}`);
    const node = { $className: m.className, ...(info.props.length ? { $properties: info.json.properties } : {}), ...(info.attrs.length ? { $attributes: info.json.attributes } : {}) };
    const opOf = (list, expect, isFresh) => ({
      mode: "props", path: m.names, file: m.file, key, node, fresh: isFresh, expect_values: expect,
      props: list.filter((n) => n.startsWith("p:")).map((n) => n.slice(2)), attrs: list.filter((n) => n.startsWith("a:")).map((n) => n.slice(2)),
    });
    if (fresh.has(key)) {
      if (names.length) modelOps.push(opOf(names, {}, true));
      continue;
    }
    const tv = T.meta(key);
    if (tv === "duplicate") {
      // No copy can be checked: kept while the checkout didn't change the meta.
      if (B && B.file === fileHash) kept.push(label);
      else clash(m.names, "duplicate", tv, fileHash, null);
      continue;
    }
    if (tv === "missing") {
      if (names.length) skipped.push(`${label}: not in Studio, so its .meta.json values weren't set`);
      continue;
    }
    present.push(label);
    const write = [];
    const expect = {};
    for (const n of names) {
      const Tn = tv[n] ?? null;
      const Fn = F[n];
      if (Fn !== undefined && Tn === Fn) continue;
      const take = () => {
        write.push(n);
        if (Tn !== null) expect[n] = Tn;
      };
      // An attribute missing from the base's values was absent; a property missing is unknown.
      const Bn = !B ? undefined : n in (B.values ?? {}) ? B.values[n] : n.startsWith("a:") ? null : undefined;
      if (Bn === undefined) {
        clash(m.names, "no_base", Tn, Fn ?? fileHash, take, { name: n });
        continue;
      }
      const studioChanged = Tn !== Bn;
      const checkoutChanged = Fn !== undefined ? Fn !== Bn : fileHash !== B.file;
      if (!studioChanged && !checkoutChanged) continue;
      if (!studioChanged) take();
      else if (!checkoutChanged) kept.push(`${label} ${n}`);
      else clash(m.names, "changed_both", Tn, Fn ?? fileHash, take, { name: n });
    }
    if (write.length) modelOps.push(opOf(write, expect, false));
  }
  for (const k of base.keys()) {
    if (!k.startsWith("meta:") || mappedMetas.has(k.slice(5))) continue;
    for (const n of Object.keys(base.get(k)?.values ?? {})) metaLeft.push(`${k.slice(5)} ${n}`);
  }

  // Inspect what a write would replace or remove: a script replace keeps the old instance's
  // children (which must not change meanwhile); a rebuild or delete must not leave references
  // from outside pointing at a detached copy; a delete takes only what this rule deletes too.
  // A script create where the scan found no script: anything else at that path (a Folder, a
  // Configuration, ...) is someone's Studio work, so the create and its meta must not land on it.
  const replaces = scriptOps.filter((o) => o.op === "replace");
  const creates = scriptOps.filter((o) => o.op === "create");
  const rebuilds = modelOps.filter((o) => o.mode === "replace" && o.expect_fp !== undefined);
  const asked = [...replaces.map((o) => o.path), ...creates.map((o) => o.path), ...rebuilds.map((o) => o.path), ...delCandidates.map((d) => d.path)];
  const info = new Map();
  if (asked.length) for (const e of (await inspect(asked)) ?? []) info.set(keyOf(e.path), e);
  // An entry Studio answered in full: a missing entry, or one without its refs, descendants or
  // state says nothing about what a write would replace, so it is a conflict (unreadable), never a go.
  const readable = (e) => Boolean(e && e.exists === true && !e.duplicate && Array.isArray(e.refs) && Array.isArray(e.descendants) && typeof e.state === "boolean");
  const refsOf = (e, list = e.refs) => list.map((r) => `${dotted(r.from)}.${r.property} -> ${dotted(r.to)}`);
  // The model this checkout maps that `from` lies in (its path), or null.
  const modelOf = (from) => {
    for (let i = 1; Array.isArray(from) && i < from.length; i++) if (map.models.has(keyOf(from.slice(0, i + 1)))) return from.slice(0, i + 1);
    return null;
  };
  // A Rojo link (the from-instance's Rojo_Target_<prop> names the target's Rojo_Id) from inside a
  // model this checkout maps: the checkout's own, re-pointed at the new copy by the rebuild.
  const ownLink = (r) => r.rojo === true && modelOf(r.from) !== null;
  const drop = (list, op) => list.splice(list.indexOf(op), 1);
  for (const op of creates) {
    const e = info.get(op.key);
    if (e && e.exists === false) continue;
    clash(op.path, e?.duplicate ? "duplicate" : "occupied_in_studio", e?.duplicate ? "duplicate" : e?.class ?? "unknown", op.class, null);
    drop(scriptOps, op);
  }
  for (const op of replaces) {
    const e = info.get(keyOf(op.path));
    if (e?.duplicate) clash(op.path, "duplicate", "duplicate", op.class, null);
    else if (!readable(e)) clash(op.path, "unreadable", "unreadable", op.class, null);
    else if (refsOf(e).length) clash(op.path, "referenced_from_outside", refsOf(e), op.class, null);
    else {
      op.expect_desc = e.descendants.map((d) => ({ path: d.path, class: d.class }));
      continue;
    }
    drop(scriptOps, op);
  }
  for (const op of rebuilds) {
    const e = info.get(keyOf(op.path));
    const foreign = readable(e) ? e.refs.filter((r) => !ownLink(r)) : [];
    if (e?.duplicate) clash(op.path, "duplicate", "duplicate", op.fileHash, null);
    else if (!readable(e)) clash(op.path, "unreadable", "unreadable", op.fileHash, null);
    else if (foreign.length) clash(op.path, "referenced_from_outside", refsOf(e, foreign), op.fileHash, null);
    else {
      const own = e.refs.filter(ownLink);
      if (own.length) op.accept_refs = own.map((r) => ({ from: r.from, property: r.property, model: modelOf(r.from) }));
      continue;
    }
    drop(modelOps, op);
  }
  // A rebuild goes in the same sync_apply call as the rebuilds of the models holding links into it,
  // or after them: the plugin refuses a rebuild whose new copy lacks the Rojo_Id a kept link names,
  // unless that link's model goes out in the same call, so a link must never wait on a later call.
  // (In a cycle, one of them comes first; the plugin still refuses rather than clear a link.)
  const byKey = new Map(modelOps.filter((o) => o.mode === "replace").map((o) => [o.key, o]));
  const ordered = [];
  const visited = new Set();
  const visit = (op) => {
    if (visited.has(op)) return;
    visited.add(op);
    for (const a of op.accept_refs ?? []) {
      const holder = a.model && byKey.get(keyOf(a.model));
      if (holder && holder !== op) visit(holder);
    }
    ordered.push(op);
  };
  for (const op of modelOps) visit(op);
  modelOps.splice(0, modelOps.length, ...ordered);
  // Deepest first, so a parent knows whether each child is deleted under this rule too. Only the
  // top of a subtree is sent, so it carries each nested delete's own expectation: the plugin
  // checks those too before detaching the whole subtree.
  const allowed = new Map(); // key -> what that delete expects
  const deletes = [];
  for (const d of [...delCandidates].sort((x, y) => y.path.length - x.path.length)) {
    const e = info.get(keyOf(d.path));
    if (e?.exists === false) continue; // gone already: nothing of anyone's is lost
    let kind = null;
    let studio = d.expect;
    if (e?.duplicate) kind = "duplicate";
    else if (!readable(e)) [kind, studio] = ["unreadable", "unreadable"];
    else if (refsOf(e).length) [kind, studio] = ["referenced_from_outside", refsOf(e)];
    else if (d.kind === "script" && e.descendants.some((c) => !allowed.has(keyOf(c.path)))) [kind, studio] = ["has_studio_children", e.descendants.filter((c) => !allowed.has(keyOf(c.path))).map((c) => dotted(c.path))];
    else if (d.kind === "script" && e.state) kind = "has_studio_state";
    if (kind) {
      clash(d.path, kind, studio, "deleted", null);
      continue;
    }
    allowed.set(keyOf(d.path), d.expect);
    const expectDesc = e.descendants.map((c) => (allowed.has(keyOf(c.path)) ? { path: c.path, class: c.class, expect: allowed.get(keyOf(c.path)) } : { path: c.path, class: c.class }));
    deletes.push({ path: d.path, expect: d.expect, expect_desc: expectDesc });
  }
  // Only the top of a deleted subtree is sent: its children go with it.
  const topDeletes = deletes.filter((d) => !d.path.some((_, i) => i > 0 && i < d.path.length && allowed.has(keyOf(d.path.slice(0, i)))));

  for (const node of map.keepsUnknown?.inline ?? []) want.inline[node.key] = node.hash;
  const inlineChanged = [];
  for (const node of map.keepsUnknown?.inline ?? []) if (record?.inline && record.inline[node.key] !== node.hash) inlineChanged.push(node.label);
  return {
    scriptOps, modelOps, deletes: topDeletes.reverse(), conflicts, kept, onlyInStudio, classDiffers, metaLeft, unverified, overwritten,
    skipped, present, want, inlineChanged,
  };
}

// For each ancestor of `names` (services excluded), whether a missing one may be made as a Folder:
// only plain directories may; a missing model or script parent is an error.
function foldersFor(map, names) {
  return names.slice(0, -1).map((_, i) => i > 0 && map.nodes.get(keyOf(names.slice(0, i + 1)))?.folder === true);
}

/** Builds the model entries into .rbxm batches with one `rojo build` per batch. */
async function buildModels(modelOps, dir) {
  const batches = [];
  let batch = [];
  let size = 0;
  for (const op of modelOps) {
    const bytes = op.mode === "props" ? 0 : await fileSize(op.file);
    if (batch.length && size + bytes > MODEL_BYTES_PER_CALL) {
      batches.push(batch);
      batch = [];
      size = 0;
    }
    batch.push(op);
    size += bytes;
  }
  if (batch.length) batches.push(batch);

  const tmp = await mkdtemp(join(tmpdir(), "rmcp-sync-"));
  try {
    const out = [];
    for (const [b, ops] of batches.entries()) {
      // Each entry is the instance its file builds into (or a .meta.json's values), keyed by index.
      const tree = { $className: "Folder" };
      ops.forEach((op, i) => {
        tree[String(i + 1)] = op.node ?? { $path: op.file };
      });
      const projectFile = join(tmp, `batch${b}.project.json`);
      const rbxm = join(tmp, `batch${b}.rbxm`);
      await writeFile(projectFile, JSON.stringify({ name: "SyncBatch", tree }));
      const r = await run("rojo", ["build", projectFile, "-o", rbxm], dir);
      if (!r.ok) return { error: `rojo build failed: ${(r.stderr || r.error?.message || "").trim().slice(0, 1500)}` };
      out.push({ ops, data: (await readFile(rbxm)).toString("base64") });
    }
    return { batches: out };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

async function fileSize(file) {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

/** Splits script ops so each sync_apply call carries at most OPS_CHARS_PER_CALL of script text. */
function chunkOps(ops) {
  const chunks = [];
  let chunk = [];
  let size = 0;
  for (const op of ops) {
    const n = (op.source?.length ?? 0) + 300;
    if (chunk.length && size + n > OPS_CHARS_PER_CALL) {
      chunks.push(chunk);
      chunk = [];
      size = 0;
    }
    chunk.push(op);
    size += n;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}

/** Who holds the place by `record`, or null when nobody does (released, idle, or never synced). */
export function holderOf(record, now = Date.now() / 1000) {
  if (!record || record.released || !record.at) return null;
  if (now - record.at >= HOLD_IDLE_SECONDS) return null;
  return { checkout: record.checkout, session: record.session, branch: record.branch, commit: record.commit, minutes_ago: Math.floor((now - record.at) / 60) };
}

const RETAINED = {
  kept_studio: "item(s) Studio changed were kept as Studio has them (kept_studio)",
  only_in_studio: "Studio has item(s) no file describes (only_in_studio)",
  class_differs: "Studio has a script or model where the checkout has something else (class_differs)",
  unverified: "model(s) with no base were left as Studio has them (unverified)",
  meta_left: ".meta.json value(s) the files stopped listing stay in Studio (meta_left)",
  skipped: "item(s) were skipped (skipped)",
  not_synced: "project-file properties changed and weren't synced (not_synced)",
};
/** What a sync left differing from its commit (the record's `retained` counts), as sentences. */
const retainedOf = (r) => Object.entries(r?.retained ?? {}).filter(([k, n]) => RETAINED[k] && n > 0).map(([k, n]) => `${n} ${RETAINED[k]}`);

const describeRecord = (r) => r && {
  checkout: r.checkout,
  branch: r.branch,
  commit: r.commit,
  uncommitted: r.dirtyCount ?? 0,
  ...(r.dirty?.length ? { uncommitted_files: r.dirty } : {}),
  synced_by: r.session,
  minutes_ago: r.at ? Math.floor((Date.now() / 1000 - r.at) / 60) : null,
  ...(r.incomplete ? { incomplete: `that sync stopped part way (${r.incomplete}); Studio may hold part of it: sync again` } : r.failedCount ? { incomplete: `${r.failedCount} changes failed in that sync: sync again` } : {}),
  ...(retainedOf(r).length ? { differs_from_commit: retainedOf(r) } : {}),
  held: Boolean(holderOf(r)),
};

async function loadMap(project) {
  const proj = await findProject(project);
  if (proj.error) return proj;
  const sm = await run("rojo", ["sourcemap", proj.file, "--include-non-scripts", "--absolute"], proj.dir);
  if (!sm.ok) {
    const missingRojo = sm.error?.code === "ENOENT";
    return { error: missingRojo ? "The rojo CLI isn't installed (only the CLI is needed, for its sourcemap and build): install it, e.g. `rokit add rojo-rbx/rojo`." : `rojo sourcemap failed: ${(sm.stderr || sm.error?.message || "").trim().slice(0, 1500)}` };
  }
  const map = readTree(JSON.parse(sm.stdout));
  map.keepsUnknown = await keepsUnknown(proj.file, map);
  return { proj, map };
}

/**
 * Instances whose children no file describes stay, as with rojo serve: a project node without
 * `$path` (a service a scoped project maps only some children of), or any node whose
 * `$ignoreUnknownInstances` or .meta.json `ignoreUnknownInstances` is true. Returns their keys.
 */
export async function keepsUnknown(projectFile, map) {
  const keep = new Set();
  // Project nodes with `$properties` / `$attributes` (syncback puts service settings there). The
  // sync doesn't set them (services can't be rebuilt); it records their hashes and reports changes.
  keep.inline = [];
  try {
    const project = JSON.parse(normalize(await readFile(projectFile, "utf8")));
    const walk = (node, names) => {
      const own = node.$ignoreUnknownInstances ?? !("$path" in node);
      if (own === true && names.length > 0) keep.add(keyOf(names));
      if (names.length > 0 && (node.$properties || node.$attributes)) {
        keep.inline.push({ key: keyOf(names), label: dotted(names), hash: hashText(JSON.stringify([node.$properties ?? null, node.$attributes ?? null])) });
      }
      for (const [name, child] of Object.entries(node)) {
        if (!name.startsWith("$") && child && typeof child === "object") walk(child, [...names, name]);
      }
    };
    walk(project.tree ?? {}, []);
  } catch {
    // An unreadable project file: rojo sourcemap already read it, so this is unexpected; keep all.
    for (const key of map.nodes.keys()) keep.add(key);
  }
  for (const [key, m] of map.metas) {
    try {
      if (JSON.parse(normalize(await readFile(m.file, "utf8"))).ignoreUnknownInstances === true) keep.add(key);
    } catch {
      // planSync reports a meta that isn't JSON.
    }
  }
  return keep;
}

// ---------------------------------------------------------------------------
// The base: the manifest at HEAD, trusted by the first-parent walk, and this worktree's own pushes.

const toPosix = (p) => p.split(pathSep).join("/");

/** The repository `dir` is in: its top, git dir and HEAD (null before the first commit), or null. */
export async function gitRepo(dir) {
  const [top, gitDir, head] = await Promise.all([
    run("git", ["rev-parse", "--show-toplevel"], dir, 15_000),
    run("git", ["rev-parse", "--absolute-git-dir"], dir, 15_000),
    run("git", ["rev-parse", "--verify", "-q", "HEAD"], dir, 15_000),
  ]);
  if (!top.ok || !gitDir.ok) return null;
  return { top: resolve(top.stdout.trim()), gitDir: resolve(gitDir.stdout.trim()), head: head.ok ? head.stdout.trim() : null };
}

const repoRel = (repo, abs) => toPosix(relative(repo.top, abs));

/** Blob ids of `rev:path` specs (null where there is none), in one git call. */
async function blobsAt(repo, specs) {
  if (!specs.length) return [];
  const r = await run("git", ["cat-file", "--batch-check=%(objectname) %(objecttype)"], repo.top, 120_000, specs.join("\n") + "\n");
  const lines = r.stdout.split("\n");
  return specs.map((_, i) => /^([0-9a-f]{40,64}) blob$/.exec(lines[i] ?? "")?.[1] ?? null);
}

const catBlob = async (repo, id) => (await run("git", ["cat-file", "blob", id], repo.top, 60_000)).stdout;

/** git's blob ids of working files (with the repo's filters, so CRLF checkouts match the index). */
async function hashObjects(repo, files) {
  if (!files.length) return [];
  const r = await run("git", ["hash-object", "--stdin-paths"], repo.top, 120_000, files.map((f) => repoRel(repo, f)).join("\n") + "\n");
  if (!r.ok) throw new Error(`git hash-object failed: ${(r.stderr || r.error?.message || "").trim()}`);
  return r.stdout.trim().split("\n");
}

const sortObj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortObj(v[k])])) : v);
const sameEntry = (a, b) => JSON.stringify(sortObj(a ?? null)) === JSON.stringify(sortObj(b ?? null));

/** The manifest's text: sorted, one key per line, so git merges it line by line. */
export function formatManifest(entries) {
  const keys = Object.keys(entries).sort();
  return `{\n${keys.map((k, i) => `${JSON.stringify(k)}: ${JSON.stringify(sortObj(entries[k]))}${i < keys.length - 1 ? "," : ""}`).join("\n")}${keys.length ? "\n" : ""}}\n`;
}

const parseManifest = (text) => {
  const v = JSON.parse(normalize(text));
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
  return v;
};

const manifestPaths = (repo, proj) => ({ rel: repoRel(repo, join(proj.dir, manifestName(proj.file))), dirRel: repoRel(repo, proj.dir) });

/** The manifest committed at HEAD (never the working copy): entries, or null when there is none. */
async function readHeadManifest(repo, proj) {
  if (!repo?.head) return { entries: null };
  const [id] = await blobsAt(repo, [`HEAD:${manifestPaths(repo, proj).rel}`]);
  if (!id) return { entries: null };
  try {
    return { entries: parseManifest(await catBlob(repo, id)) };
  } catch (e) {
    return { entries: null, error: e.message };
  }
}

/**
 * The manifest entries (at `rev`, HEAD by default) the files followed. For each key: walk rev's
 * first-parent chain to the newest commit C that set it (its entry differs from C^1's, or C is the
 * root); trust it if the file at C holds what pull wrote, or if C is a merge whose second parent
 * has the same entry, followed by its file there (that file holds what pull wrote, or the entry is
 * trusted on the second parent's own line: the same walk from there, memoized in `memo`), and the
 * file at C is git's conflict-free three-way merge of the first parent's, the merge base's and the
 * second parent's. "Holds what pull wrote" compares content the way pull hashed it (followsBlob:
 * a script's class-and-text hash, a model's file hash, a meta's file hash and values), so a file
 * git stored with other line ends (core.autocrlf) still counts, and an entry whose values don't
 * follow from the file (a hash edited by hand) never does. A merge resolved with ours (even one
 * that took Studio's clean hunks), a squash or cherry-pick that didn't keep the file, a manifest
 * line without its file, or a pull whose files were never committed fail.
 */
async function trustedKeys(repo, proj, entries, map = null, rev = "HEAD", memo = new Map()) {
  const trusted = new Set();
  const pending = new Set(Object.keys(entries));
  if (!pending.size) return trusted;
  const { rel, dirRel } = manifestPaths(repo, proj);
  const list = await run("git", ["rev-list", "--first-parent", rev], repo.top, 60_000);
  if (!list.ok) return trusted;
  const chain = list.stdout.trim().split("\n").filter(Boolean);
  const mBlobs = await blobsAt(repo, chain.map((c) => `${c}:${rel}`));
  const parsed = new Map();
  const at = async (i) => {
    const id = i < chain.length ? mBlobs[i] : null;
    if (!id) return {};
    if (!parsed.has(id)) {
      try {
        parsed.set(id, parseManifest(await catBlob(repo, id)));
      } catch {
        parsed.set(id, {});
      }
    }
    return parsed.get(id);
  };
  const since = new Map();
  for (let i = 0; i < chain.length && pending.size; i++) {
    if (i + 1 < chain.length && mBlobs[i] === mBlobs[i + 1]) continue;
    const [cur, prev] = [await at(i), await at(i + 1)];
    for (const k of [...pending]) {
      if (sameEntry(cur[k], prev[k])) continue;
      since.set(k, i);
      pending.delete(k);
    }
  }
  const specs = [];
  for (const [k, i] of since) {
    const p = posix.join(dirRel, String(entries[k]?.path ?? ""));
    specs.push(`${chain[i]}:${p}`);
    if (i + 1 < chain.length) specs.push(`${chain[i + 1]}:${p}`);
  }
  const ids = await blobsAt(repo, specs);
  const blobOf = new Map(specs.map((s, j) => [s, ids[j]]));
  // The class the checkout maps a script file to; a file it no longer maps, by its name.
  const mappedClass = new Map([...(map?.scripts.values() ?? [])].map((w) => [toPosix(relative(proj.dir, w.file)), w.className]));
  const classesOf = (file) => (mappedClass.has(file) ? [mappedClass.get(file)] : classesFor(file));
  const atCs = [];
  for (const [k, i] of since) {
    // A file deleted with the entry's commit (no file at C) follows nothing.
    const atC = blobOf.get(`${chain[i]}:${posix.join(dirRel, String(entries[k]?.path ?? ""))}`) ?? null;
    if (atC && typeof entries[k]?.blob === "string") atCs.push([k, i, atC]);
  }
  const bytes = await blobContents(repo, atCs.map(([, , atC]) => atC));
  const doubtful = [];
  for (const [k, i, atC] of atCs) {
    const p = posix.join(dirRel, String(entries[k]?.path ?? ""));
    const atParent = i + 1 < chain.length ? blobOf.get(`${chain[i + 1]}:${p}`) ?? null : null;
    // The file at C holds what pull wrote. Merely changing the file proves nothing: a merge
    // resolved with -X ours takes Studio's clean hunks and drops its conflicting ones.
    if (followsBlob(k, entries[k], bytes.get(atC), classesOf)) trusted.add(k);
    else if (atParent) doubtful.push([k, chain[i], p, atC, atParent]);
  }
  // A merge C that brought the entry in from its second parent: trusted only when the file at C is
  // git's conflict-free three-way merge of the first parent's file, the merge base's and the second
  // parent's, which followed the entry, so every change Studio made is in it. A conflict (whatever
  // way it was resolved), or any other file, is untrusted.
  const merges = new Map();
  for (const [, c] of doubtful) {
    if (merges.has(c)) continue;
    const [p2, mb] = await Promise.all([
      run("git", ["rev-parse", "-q", "--verify", `${c}^2`], repo.top, 15_000),
      run("git", ["merge-base", `${c}^1`, `${c}^2`], repo.top, 30_000),
    ]);
    merges.set(c, p2.ok && mb.ok ? { p2: p2.stdout.trim(), mb: mb.stdout.trim() } : null);
  }
  const otherSide = new Map();
  for (const [k, c, p, atC, atParent] of doubtful) {
    const m = merges.get(c);
    if (!m) continue; // not a merge: the file at C had to hold what pull wrote
    if (!otherSide.has(m.p2)) {
      const [id] = await blobsAt(repo, [`${m.p2}:${rel}`]);
      let parsedP2 = {};
      try {
        parsedP2 = id ? parseManifest(await catBlob(repo, id)) : {};
      } catch {
        // An unreadable manifest there vouches for nothing.
      }
      otherSide.set(m.p2, parsedP2);
    }
    if (!sameEntry(otherSide.get(m.p2)[k], entries[k])) continue;
    const [atP2, atBase] = await blobsAt(repo, [`${m.p2}:${p}`, `${m.mb}:${p}`]);
    if (!atP2) continue;
    // The second parent's file followed the entry: it holds what pull wrote, or the entry is
    // trusted on that side's own line (it merged other work since the pull, say main).
    let followed = followsBlob(k, entries[k], (await blobContents(repo, [atP2])).get(atP2), classesOf);
    if (!followed) {
      if (!memo.has(m.p2)) memo.set(m.p2, trustedKeys(repo, proj, otherSide.get(m.p2), map, m.p2, memo));
      followed = (await memo.get(m.p2)).has(k);
    }
    if (followed && (await cleanMergeIs(repo, atParent, atBase, atP2, atC))) trusted.add(k);
  }
  return trusted;
}

/** The bytes of each blob id, in one git call: id -> Buffer (absent when git has none). */
async function blobContents(repo, ids) {
  const uniq = [...new Set(ids.filter((id) => typeof id === "string" && /^[0-9a-f]{40,64}$/.test(id)))];
  const out = new Map();
  if (!uniq.length) return out;
  const buf = await new Promise((done) => {
    const child = execFile("git", ["cat-file", "--batch"], { cwd: repo.top, encoding: "buffer", maxBuffer: 1024 * 1024 * 1024, windowsHide: true, timeout: 120_000 }, (err, stdout) => done(err ? null : stdout));
    child.stdin.end(uniq.join("\n") + "\n");
  });
  let pos = 0;
  for (const id of buf ? uniq : []) {
    const nl = buf.indexOf(10, pos);
    if (nl < 0) break;
    const [, type, size] = buf.subarray(pos, nl).toString("utf8").split(" ");
    pos = nl + 1;
    if (size === undefined) continue; // "<id> missing"
    if (type === "blob") out.set(id, buf.subarray(pos, pos + Number(size)));
    pos += Number(size) + 1;
  }
  return out;
}

// The classes a script file's name allows, for an entry whose file the checkout no longer maps.
const classesFor = (file) => (/\.server\.(luau|lua)$/i.test(file) ? ["Script"] : /\.client\.(luau|lua)$/i.test(file) ? ["LocalScript", "Script"] : ["ModuleScript"]);

/**
 * True when what a manifest entry records is what pull would have recorded from its blob: a
 * script's hash is the hash of the blob's text (with the class its file maps to: `classesOf`), a
 * model's file hash is the blob's, and a meta's file hash and every value are the blob's. Anything
 * else (a hash edited by hand, say) would make Studio look unchanged when it isn't: not trusted.
 */
function followsBlob(key, entry, bytes, classesOf = classesFor) {
  if (!bytes) return false;
  const kind = key.slice(0, key.indexOf(":"));
  const text = () => bytes.toString("utf8");
  if (kind === "script") return classesOf(String(entry.path)).some((c) => scriptHash(c, text()) === entry.hash);
  if (kind === "model") return (/\.rbxm$/i.test(String(entry.path)) ? hashBytes(bytes) : hashText(text())) === entry.file;
  if (kind !== "meta" || hashText(text()) !== entry.file) return false;
  let json;
  try {
    json = JSON.parse(normalize(text()));
  } catch {
    return false;
  }
  // Pull records a meta only when every name it lists has Studio's value, the file's (a string
  // property only where Studio holds a string), and Studio has no other attribute.
  const names = [...Object.keys(json?.properties ?? {}).map((p) => `p:${p}`), ...Object.keys(json?.attributes ?? {}).map((a) => `a:${a}`)];
  const values = entry.values && typeof entry.values === "object" ? entry.values : {};
  const valueOf = (n) => (n.startsWith("p:") ? json.properties[n.slice(2)] : json.attributes[n.slice(2)]);
  return Object.keys(values).length === names.length && names.every((n) => values[n] !== undefined && jsonValueHash(valueOf(n), n[0], "string") === values[n]);
}

/** A blob's bytes, or an empty buffer for none. */
function blobBytes(repo, id) {
  if (!id) return Promise.resolve(Buffer.alloc(0));
  return new Promise((done) => {
    execFile("git", ["cat-file", "blob", id], { cwd: repo.top, encoding: "buffer", maxBuffer: 512 * 1024 * 1024, windowsHide: true, timeout: 60_000 }, (err, stdout) => done(err ? null : stdout));
  });
}

/**
 * True when `git merge-file` merges (ours, base, theirs) without a conflict into exactly the blob
 * `result` (myers, then histogram as merge-ort uses). Binary files and errors are false.
 */
async function cleanMergeIs(repo, ours, base, theirs, result) {
  const bytes = await Promise.all([blobBytes(repo, ours), blobBytes(repo, base), blobBytes(repo, theirs)]);
  if (bytes.some((b) => b === null)) return false;
  const tmp = await mkdtemp(join(tmpdir(), "rmcp-merge-"));
  try {
    const names = ["ours", "base", "theirs"].map((n) => join(tmp, n));
    await Promise.all(names.map((f, i) => writeFile(f, bytes[i])));
    for (const algo of [[], ["--diff-algorithm=histogram"]]) {
      const merged = await new Promise((done) => {
        execFile("git", ["merge-file", "-p", ...algo, ...names], { cwd: repo.top, encoding: "buffer", maxBuffer: 512 * 1024 * 1024, windowsHide: true, timeout: 60_000 }, (err, stdout) => done(err ? null : stdout));
      });
      if (merged === null) continue; // a conflict, binary, or an option this git lacks
      const id = await run("git", ["hash-object", "--no-filters", "--stdin"], repo.top, 60_000, merged);
      if (id.ok && id.stdout.trim() === result) return true;
    }
    return false;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

const pushedPath = (repo) => join(repo.gitDir, PUSHED_FILE);
const projectKey = (repo, proj) => repoRel(repo, proj.file);

async function readPushed(repo) {
  try {
    return JSON.parse(await readFile(pushedPath(repo), "utf8"));
  } catch {
    return {};
  }
}

/** This worktree's own pushes still valid at HEAD: key -> the value it wrote. */
async function ownPushes(repo, proj, head) {
  const mine = (await readPushed(repo))[projectKey(repo, proj)] ?? {};
  const ancestor = new Map();
  const out = new Map();
  for (const [k, e] of Object.entries(mine)) {
    if (!e || typeof e.head !== "string" || !sameEntry(e.manifest, head[k])) continue;
    if (!ancestor.has(e.head)) {
      ancestor.set(e.head, e.head === repo.head || (await run("git", ["merge-base", "--is-ancestor", e.head, repo.head], repo.top, 15_000)).ok);
    }
    if (ancestor.get(e.head)) out.set(k, e.value);
  }
  return out;
}

/**
 * B per item: own push, else the trusted HEAD manifest entry, else none. In a shallow clone the
 * walk can't see where an entry came from (the boundary would pass for a root), so no manifest
 * entry is trusted there: `shallow` says to fetch the history.
 */
export async function resolveBase(repo, proj, map = null) {
  if (!repo?.head) return { ...NO_BASE, untrusted: [] };
  const { entries, error } = await readHeadManifest(repo, proj);
  const head = entries ?? {};
  const shallow = (await run("git", ["rev-parse", "--is-shallow-repository"], repo.top, 15_000)).stdout.trim() !== "false";
  const [trusted, own] = await Promise.all([shallow ? new Set() : trustedKeys(repo, proj, head, map), ownPushes(repo, proj, head)]);
  return {
    get: (k) => (own.has(k) ? own.get(k) : trusted.has(k) ? head[k] : undefined),
    keys: () => [...new Set([...own.keys(), ...trusted])],
    head,
    error,
    shallow,
    untrusted: Object.keys(head).filter((k) => !trusted.has(k) && !own.has(k)),
  };
}

/** Records what this sync wrote, against the HEAD manifest entry and HEAD it was made on. */
async function writePushed(repo, proj, base, values, removed) {
  if (!repo?.head || (!values.size && !removed.length)) return;
  const all = await readPushed(repo);
  const key = projectKey(repo, proj);
  const mine = { ...(all[key] ?? {}) };
  for (const k of removed) delete mine[k];
  for (const [k, value] of values) mine[k] = { value, manifest: base.head?.[k] ?? null, head: repo.head };
  all[key] = mine;
  await writeFile(pushedPath(repo), JSON.stringify(all));
}

/** An error when the sourcemap maps the manifest (Rojo would build it into the place). */
function manifestMapped(proj, map) {
  const name = manifestName(proj.file);
  return map.files.has(lower(join(proj.dir, name)))
    ? `The project maps ${name} into the place: add "${name}" to globIgnorePaths in ${basename(proj.file)}.`
    : null;
}

const nonEmpty = (k, list) => (list?.length ? { [k]: list } : {});

/** PLUGIN_OUTDATED when sync_scan's answer isn't this server's sync contract (fails closed), else null. */
const protoMismatch = (scan) => (scan.sync_proto === SYNC_PROTO ? null : {
  ok: false,
  code: "PLUGIN_OUTDATED",
  error: `The Studio plugin answers script sync with contract ${scan.sync_proto ?? "1 (older)"}, and this server needs ${SYNC_PROTO}, so nothing it reports can be trusted. Nothing was changed. Update the plugin and the server to the same version (reload the plugin in Studio), then try again.`,
});

/**
 * @param {{project: string, dry_run?: boolean, force?: boolean, overwrite_studio?: string[]}} a
 * @param {{send: (command: string, payload: object, timeoutMs?: number) => Promise<any>, load?: Function, build?: Function}} io
 */
export async function runSync(a, { send, load = loadMap, build = buildModels }) {
  const loaded = await load(a.project);
  if (loaded.error) return { ok: false, error: loaded.error };
  const { proj, map } = loaded;
  const mapped = manifestMapped(proj, map);
  if (mapped) return { ok: false, error: mapped };
  const [git, repo, metas] = await Promise.all([gitState(proj.dir), gitRepo(proj.dir), loadMetas(map)]);
  const dirty = placeDirty(git.dirty, map);
  const base = await resolveBase(repo, proj, map);
  const baseModels = base.keys().filter((k) => k.startsWith("model:")).map((k) => undotted(k.slice(6)));

  const scan = await send("sync_scan", scanPayload(map, metas, baseModels), 60_000);
  if (!scan || scan.error) return { ok: false, step: "scan", ...scan };
  if (protoMismatch(scan)) return protoMismatch(scan);
  const holder = holderOf(scan.record);
  if (holder && holder.checkout !== git.checkout && a.force !== true) {
    return {
      ok: false,
      code: "SYNC_HELD",
      error: `Studio holds ${holder.checkout} (${holder.branch ?? "?"}@${holder.commit ?? "?"}), synced by ${holder.session ?? "?"} ${holder.minutes_ago} min ago. Nothing was changed. Wait for its sync_release (or ${HOLD_IDLE_SECONDS / 60} idle minutes), or ask the user before force: true.`,
      held_by: holder,
    };
  }

  let plan;
  try {
    plan = await planSync(map, scan, {
      base,
      metas,
      overwrite: Array.isArray(a.overwrite_studio) ? a.overwrite_studio : [],
      inspect: async (paths) => {
        const r = await send("sync_scan", { inspect: paths }, 120_000);
        if (!r || r.error) throw new Error(r?.error ?? "no answer");
        return r.inspect ?? [];
      },
    });
  } catch (e) {
    return { ok: false, step: "inspect", error: e.message };
  }
  const checkout = { checkout: git.checkout, branch: git.branch, commit: git.commit, uncommitted: dirty.length };
  // The ops by kind, as the result lists them: the plan's for a dry run, else what was written.
  const listed = ({ scripts, models, deletes }) => ({
    ...nonEmpty("set", scripts.filter((o) => o.op === "set").map((o) => dotted(o.path))),
    ...nonEmpty("create", scripts.filter((o) => o.op === "create").map((o) => dotted(o.path))),
    ...nonEmpty("replace", scripts.filter((o) => o.op === "replace").map((o) => dotted(o.path))),
    ...nonEmpty("models", models.map((o) => `${dotted(o.path)} (${o.mode === "props" ? `properties ${[...o.props, ...o.attrs].join(", ")}` : "rebuilt"})`)),
    ...nonEmpty("delete", deletes.map((d) => dotted(d.path))),
  });
  const summary = listed({ scripts: plan.scriptOps, models: plan.modelOps, deletes: plan.deletes });
  const report = {
    ...nonEmpty("kept_studio", plan.kept),
    ...nonEmpty("only_in_studio", plan.onlyInStudio),
    ...nonEmpty("class_differs", plan.classDiffers),
    ...nonEmpty("meta_left", plan.metaLeft),
    ...nonEmpty("overwritten", plan.overwritten),
    ...nonEmpty("skipped", plan.skipped),
    ...(plan.unverified.length ? { unverified: plan.unverified, unverified_note: "No base for these models, so they were left as Studio has them. Run script sync_pull on the studio branch (and merge it) to sync them." } : {}),
    ...(base.error ? { manifest_error: `${manifestName(proj.file)} at HEAD isn't valid JSON (${base.error}); it was ignored.` } : {}),
    ...(base.shallow && Object.keys(base.head ?? {}).length ? { shallow_clone: `This is a shallow clone, so ${manifestName(proj.file)} can't be checked against the history and no item has a base from it: run \`git fetch --unshallow\`, then sync again.` } : {}),
    ...(plan.inlineChanged.length ? { not_synced: `Properties set in the project file changed and aren't synced; set them in Studio: ${plan.inlineChanged.join(", ")}` } : {}),
  };
  if (plan.conflicts.length) {
    return {
      ok: false,
      code: "SYNC_CONFLICTS",
      ...(a.dry_run === true ? { dry_run: true } : {}),
      error: `${plan.conflicts.length} item(s) changed in Studio and in this checkout, or can't be checked. Nothing was changed.`,
      conflicts: plan.conflicts,
      fix: `Bring Studio's work in: script sync_pull project=<the studio branch's worktree (${STUDIO_SETUP})>, commit there (the files and ${manifestName(proj.file)} together), \`git merge studio\` here, then sync again. overwrite_studio: [paths] takes this checkout's version for those paths: only with the user's OK. ${[...UNRESOLVABLE].join(", ")} can't be overwritten: a person fixes those in Studio first.`,
      ...checkout,
      ...report,
    };
  }
  if (a.dry_run === true) return { ok: true, dry_run: true, ...checkout, would: summary, ...report };

  const builtModels = plan.modelOps.length ? await build(plan.modelOps, proj.dir) : { batches: [] };
  if (builtModels.error) return { ok: false, step: "build", error: builtModels.error, ...checkout };

  const token = randomUUID();
  const label = `Sync ${basename(git.checkout)} ${git.branch ?? ""}@${git.commit ?? ""}`.trim();
  const failed = [];
  const failedKeys = new Set();
  const changed = [];
  const fps = new Map();
  // A rebuild changed in Studio right after its write: the fingerprint read then. It is never
  // recorded as written, but the relink still links that copy, while Studio holds it.
  const seen = new Map();
  const confirmed = new Map(); // meta key -> the value hashes Studio confirmed in the write
  const repointed = new Map();
  const done = { scripts: [], models: [], deletes: [] };
  let inFlight = null;
  let first = true;
  // `planned` is the plan's own items behind the call; those the call didn't refuse or fail are
  // kept in `done` once it has returned: what Studio now has from this sync.
  const apply = async (call, step, planned = {}) => {
    call.label = label;
    call.token = token;
    if (first) call.expect_seq = scan.record?.seq ?? 0;
    first = false;
    inFlight = planned;
    const r = await send("sync_apply", call, 120_000);
    if (!r || r.error) throw Object.assign(new Error(step), { answer: r });
    inFlight = null;
    failed.push(...(r.failed ?? []));
    const refused = new Set((r.failed_paths ?? []).map(keyOf));
    for (const k of refused) failedKeys.add(k);
    changed.push(...(r.changed ?? []));
    for (const m of r.meta_values ?? []) if (Array.isArray(m?.path)) confirmed.set(keyOf(m.path), m.values && !Array.isArray(m.values) ? m.values : {});
    for (const f of r.fps ?? []) {
      fps.set(keyOf(f.path), f.fp ?? null);
      if (!f.fp && f.now) seen.set(keyOf(f.path), f.now);
      // A model this call didn't rebuild whose link it re-pointed: its fingerprint before the first re-point.
      if (f.before !== undefined && !repointed.has(keyOf(f.path))) repointed.set(keyOf(f.path), { path: f.path, before: f.before });
    }
    for (const k of ["scripts", "models", "deletes"]) done[k].push(...(planned[k] ?? []).filter((o) => !refused.has(keyOf(o.path))));
    return r;
  };
  // Models this sync didn't rebuild whose fingerprint its own re-pointed links changed: their base
  // moves with them (in recordOwnPushes and the record), but only from the fingerprint it had.
  const moves = () => [...repointed]
    .filter(([k]) => !failedKeys.has(k) && !done.models.some((o) => o.mode === "replace" && o.key === k))
    .map(([k, e]) => ({ label: dotted(e.path), before: e.before, fp: fps.get(k) }))
    .filter((e) => e.fp && e.fp !== e.before);
  // What the result says was written, and the planned items that weren't (Studio keeps its own
  // copy of those); `unsure`: the items of a call that failed without an answer.
  const outcome = (unsure = null) => {
    const wrote = new Set([...done.scripts, ...done.models, ...done.deletes]);
    const skip = new Set([...(unsure?.scripts ?? []), ...(unsure?.models ?? []), ...(unsure?.deletes ?? [])]);
    const left = [...plan.scriptOps, ...plan.modelOps, ...plan.deletes].filter((o) => !wrote.has(o) && !skip.has(o)).map((o) => dotted(o.path));
    const labels = new Set([...wrote].map((o) => dotted(o.path)));
    return {
      ...listed(done),
      ...nonEmpty("overwritten", plan.overwritten.filter((l) => labels.has(l))),
      ...nonEmpty("not_applied", [...new Set(left)]),
      ...nonEmpty("unconfirmed", [...skip].map((o) => dotted(o.path))),
    };
  };
  const record = {
    v: 2,
    checkout: git.checkout,
    project: proj.file,
    branch: git.branch,
    commit: git.commit,
    dirty: dirty.slice(0, DIRTY_LISTED),
    dirtyCount: dirty.length,
    inline: plan.want.inline,
  };
  // The record the last call writes: what Studio now has from this sync (`built`, `seen`), how
  // many changes failed, and what it left differing from its commit. `unsure`: a failed call's
  // items, which may or may not have landed: their paths count as seen (Studio lacking one later is
  // a deletion there, never re-created), never as built.
  const fillRecord = (unsure = null) => {
    const builtRec = { ...(scan.record?.built ?? {}) };
    for (const o of done.models) {
      const fp = fps.get(o.key);
      if (o.mode === "replace" && !failedKeys.has(o.key) && fp) builtRec[dotted(o.path)] = { file: o.fileHash, fp };
    }
    for (const m of moves()) if (builtRec[m.label]?.fp === m.before) builtRec[m.label] = { ...builtRec[m.label], fp: m.fp };
    for (const d of [...done.deletes, ...(unsure?.deletes ?? [])]) delete builtRec[dotted(d.path)];
    for (const o of unsure?.models ?? []) delete builtRec[dotted(o.path)];
    const seenRec = new Set([...(scan.record?.seen ?? []), ...plan.present]);
    for (const o of [...done.scripts, ...(unsure?.scripts ?? [])]) if (!failedKeys.has(keyOf(o.path))) seenRec.add(dotted(o.path));
    for (const o of [...done.models, ...(unsure?.models ?? [])]) if (o.mode === "replace" && !failedKeys.has(o.key)) seenRec.add(dotted(o.path));
    record.built = builtRec;
    record.seen = [...seenRec].sort();
    record.failedCount = failed.length + changed.length;
    // Where Studio still differs from this checkout after the sync, by design: the place isn't
    // this commit, so sync_status never calls it a match or publish-ready while these stand.
    const retained = Object.fromEntries(Object.entries({
      kept_studio: plan.kept, only_in_studio: plan.onlyInStudio, class_differs: plan.classDiffers, unverified: plan.unverified, meta_left: plan.metaLeft, skipped: plan.skipped, not_synced: plan.inlineChanged,
    }).filter(([, list]) => list.length).map(([k, list]) => [k, list.length]));
    if (Object.keys(retained).length) record.retained = retained;
  };
  let stepName = "scripts";
  try {
    for (const ops of chunkOps(plan.scriptOps)) await apply({ ops: ops.map(({ key: _k, ...op }) => op) }, "scripts", { scripts: ops });
    // A fresh script's meta: what the new instance has is what the write must replace. Only for
    // a create that landed: a skipped one (something else is at that path) is someone's work, and
    // its values must not become the expectation.
    const created = new Set(done.scripts.filter((o) => o.op === "create" && !failedKeys.has(o.key)).map((o) => o.key));
    const unsent = new Set(plan.modelOps.filter((o) => o.mode === "props" && o.fresh && !created.has(o.key)));
    const fresh = plan.modelOps.filter((o) => o.mode === "props" && o.fresh && !unsent.has(o));
    if (fresh.length) {
      stepName = "rescan";
      const r = await send("sync_scan", { metas: fresh.map((o) => ({ path: o.path, props: o.props })) }, 60_000);
      if (!r || r.error) throw Object.assign(new Error("rescan"), { answer: r });
      const values = new Map((r.meta_values ?? []).map((m) => [keyOf(m.path), m.values ?? {}]));
      for (const o of fresh) o.expect_values = values.get(keyOf(o.path)) ?? {};
    }
    stepName = "models";
    for (const b of builtModels.batches) {
      // Each entry keeps its index in the built batch; the ones not sent are simply left out.
      const sent = b.ops.map((o, i) => [o, i + 1]).filter(([o]) => !unsent.has(o));
      if (!sent.length) continue;
      const call = {
        models: sent.map(([o, index]) => ({ index, path: o.path, mode: o.mode, expect_fp: o.expect_fp, expect_values: o.expect_values, props: o.props, attrs: o.attrs, folders: o.folders, accept_refs: o.accept_refs })),
        data: b.data,
      };
      await apply(call, "models", { models: sent.map(([o]) => o) });
    }
    // References are linked once every rebuilt model is in place; the fingerprints come back after.
    // Only rebuilds that landed, each while Studio still holds the copy this sync put there (the
    // fingerprint the models call returned): never a copy Studio kept or changed meanwhile. One
    // changed right after its write is linked against the fingerprint read then (`unconfirmed`:
    // its new fingerprint isn't recorded as written, so the next sync still asks about it).
    const rebuilt = done.models.filter((o) => o.mode === "replace" && !failedKeys.has(o.key) && (fps.get(o.key) || seen.get(o.key)))
      .map((o) => (fps.get(o.key) ? { path: o.path, fp: fps.get(o.key) } : { path: o.path, fp: seen.get(o.key), unconfirmed: true }));
    if (rebuilt.length) {
      stepName = "relink";
      await apply({ relink: rebuilt }, "relink");
    }
    // The last call deletes and writes the record, once the others have said what failed.
    stepName = "deletes";
    fillRecord({ deletes: plan.deletes });
    await apply({ deletes: plan.deletes, record }, "deletes", { deletes: plan.deletes });
  } catch (e) {
    // Studio may hold part of this sync: the record says so (incomplete, so sync_status never calls
    // the place a match), and the lock goes now, so a retry isn't refused for minutes. Only the
    // token holder can do either; a sync whose first call never got the lock changes nothing.
    let unreleased = false;
    if (!first) {
      const unsure = inFlight;
      fillRecord(unsure);
      const left = outcome(unsure);
      record.incomplete = e.message || stepName;
      record.failedCount = Math.max(1, record.failedCount + (left.not_applied?.length ?? 0) + (left.unconfirmed?.length ?? 0));
      let r = null;
      try {
        r = await send("sync_apply", { label, token, abort: true, record }, 60_000);
      } catch {
        r = null;
      }
      unreleased = !r || Boolean(r.error);
    }
    await recordOwnPushes({ repo, proj, base, plan, done, failedKeys, fps, confirmed, moves: moves() });
    return {
      ok: false, step: e.message || stepName, ...(e.answer ?? {}), ...checkout, ...outcome(inFlight),
      note: "Only what is listed (set, create, replace, models, delete) was written; not_applied stayed as Studio had it; unconfirmed is the failed call's, which may or may not have landed: check those in Studio, then sync again.",
      ...(unreleased ? { lock: "Studio didn't answer the call that ends this sync: its record may still describe the sync before, and another sync may get SYNC_RACE until the lock expires, 5 minutes after this sync's last call." } : {}),
    };
  }
  await recordOwnPushes({ repo, proj, base, plan, done, failedKeys, fps, confirmed, moves: moves() });
  const { overwritten: _planned, ...applied } = report;
  return {
    ok: failed.length === 0 && changed.length === 0,
    ...checkout,
    ...applied,
    ...outcome(),
    ...nonEmpty("changed_during_sync", changed.map((c) => `${dotted(c.path)}: ${c.why}`)),
    ...nonEmpty("failed", failed),
    held: `Studio holds this checkout until script sync_release, or ${HOLD_IDLE_SECONDS / 60} minutes after this sync.`,
  };
}

/**
 * The own-push file gets only what this sync wrote and Studio confirmed (no failure, no skip):
 * scripts by hash, rebuilt models by file hash and fingerprint, metas by the value hashes the
 * sync_apply call itself read back right after writing each name (`confirmed`), never a later
 * scan, which could hold a Studio edit made since. Names it didn't confirm keep their base value.
 */
async function recordOwnPushes({ repo, proj, base, plan, done, failedKeys, fps, confirmed, moves = [] }) {
  if (!repo?.head) return;
  const values = new Map();
  for (const o of done.scripts) {
    if (failedKeys.has(keyOf(o.path))) continue;
    values.set(`script:${dotted(o.path)}`, { hash: plan.want.scripts.get(keyOf(o.path)) });
  }
  for (const m of moves) {
    const B = base.get(`model:${m.label}`);
    if (B && B.fp === m.before) values.set(`model:${m.label}`, { file: B.file, fp: m.fp });
  }
  for (const o of done.models) {
    if (failedKeys.has(o.key)) continue;
    if (o.mode === "replace" && fps.get(o.key)) values.set(`model:${dotted(o.path)}`, { file: o.fileHash, fp: fps.get(o.key) });
    const got = o.mode === "props" ? confirmed.get(o.key) : undefined;
    if (!got) continue;
    const label = dotted(o.path);
    const merged = { ...(o.fresh ? {} : base.get(`meta:${label}`)?.values ?? {}) };
    for (const n of [...o.props.map((p) => `p:${p}`), ...o.attrs.map((x) => `a:${x}`)]) if (typeof got[n] === "string") merged[n] = got[n];
    values.set(`meta:${label}`, { values: merged, file: plan.want.metas.get(o.key)?.fileHash });
  }
  const removed = done.deletes.filter((d) => !failedKeys.has(keyOf(d.path))).flatMap((d) => [`script:${dotted(d.path)}`, `model:${dotted(d.path)}`]);
  try {
    await writePushed(repo, proj, base, values, removed);
  } catch {
    // Unwritable git dir: the next sync just has no own-push base for these.
  }
}

// ---------------------------------------------------------------------------
// Pull: Studio into the files, three-way against the HEAD manifest.

/** The suffix Rojo reads as `className`, or null when no file name says it. */
function suffixFor(className, legacy) {
  if (className === "ModuleScript") return "";
  if (!legacy) return null; // without legacy scripts a Script's suffix depends on its RunContext
  return className === "Script" ? ".server" : className === "LocalScript" ? ".client" : null;
}

// Names a file can't carry, or that Rojo would read as something else (init, a suffix).
const BAD_NAME = /[<>:"/\\|?*\u0000-\u001f]|^\.+$|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$|^init$|\.(server|client|meta|model)$/i;
// A directory entry's instance name, lower-cased: without its script, meta or model suffix.
const stem = (f) => lower(f.replace(/(\.server|\.client)?\.(luau|lua)$/i, "").replace(/\.(meta\.json|model\.json|rbxmx?|json|txt|csv|toml)$/i, ""));

/**
 * Directories the checkout maps instances to: `$path` folders in the project file, a script or
 * folder's own directory (its init file or init.meta.json), and the folder holding a child's file.
 */
function mappedDirs(proj, project, map) {
  const dirOf = new Map();
  const walk = (node, names) => {
    if (typeof node.$path === "string") {
      const p = resolve(proj.dir, node.$path);
      if (existsSync(p) && statSync(p).isDirectory()) dirOf.set(keyOf(names), p);
    }
    for (const [name, child] of Object.entries(node)) if (!name.startsWith("$") && child && typeof child === "object") walk(child, [...names, name]);
  };
  walk(project.tree ?? {}, []);
  for (const [key, node] of map.nodes) {
    const names = key.split(sep);
    for (const f of node.files ?? []) {
      if (/\.project\.json$/i.test(f)) continue;
      const abs = resolve(f);
      if (/^init\./i.test(basename(abs))) dirOf.set(key, dirname(abs));
      else if (names.length > 1 && !dirOf.has(keyOf(names.slice(0, -1)))) dirOf.set(keyOf(names.slice(0, -1)), dirname(abs));
    }
  }
  return dirOf;
}

/** Writes `text` (LF) with the line ends and BOM `like` had. */
function styled(text, like) {
  let out = text.replace(/\r\n?/g, "\n");
  if (like && /\r\n/.test(like)) out = out.replace(/\n/g, "\r\n");
  if (like?.startsWith("﻿")) out = `﻿${out}`;
  return out;
}

/**
 * @param {{project: string, force?: boolean, dry_run?: boolean}} a
 * @param {{send: Function, load?: Function}} io
 */
export async function runSyncPull(a, { send, load = loadMap }) {
  const loaded = await load(a.project);
  if (loaded.error) return { ok: false, error: loaded.error };
  const { proj, map } = loaded;
  const mapped = manifestMapped(proj, map);
  if (mapped) return { ok: false, error: mapped };
  const repo = await gitRepo(proj.dir);
  if (!repo) return { ok: false, error: `${proj.dir} isn't in a git repository: sync_pull writes files that only git can bring back.` };
  const git = await gitState(proj.dir);
  // A pull mirrors Studio into the files: on a feature branch, a first pull reverts its edits and
  // deletes its new scripts. It runs on the studio branch, or on the branch the caller names.
  if (a.dry_run !== true && git.branch !== STUDIO_BRANCH && (typeof a.branch !== "string" || a.branch !== git.branch)) {
    return {
      ok: false,
      code: "SYNC_PULL_BRANCH",
      error: `${git.checkout} is on ${git.branch ?? "no branch"}, not \`${STUDIO_BRANCH}\`. Nothing was written. Pull mirrors Studio into the files, so on a feature branch it reverts the branch's edits and deletes its new scripts. Pull in a worktree on branch ${STUDIO_BRANCH} (${STUDIO_SETUP}); or, only when this branch is where Studio's work should go and the user agrees, pass branch: "${git.branch}".`,
      branch: git.branch,
    };
  }
  const dirty = placeDirty(git.dirty, map);
  if (dirty.length && a.force !== true) {
    return {
      ok: false,
      code: "SYNC_PULL_DIRTY",
      error: `${dirty.length} mapped file(s) have uncommitted changes. Nothing was written. Commit or stash them first (pull is meant for the studio branch's worktree). force: true pulls the other files anyway, only with the user's OK: an uncommitted file is never overwritten or deleted, first pull included (not_pulled: changed_in_checkout), nor is one that differs from its last pull.`,
      uncommitted_files: dirty.slice(0, DIRTY_LISTED),
    };
  }
  // Files git can bring back: only these are ever overwritten or deleted. An untracked or
  // .gitignore'd file may be someone's only copy, so it stays as it is (not_pulled), even with force.
  const ls = await run("git", ["ls-files", "-z", "--full-name"], repo.top, 60_000);
  if (!ls.ok) return { ok: false, error: `git ls-files failed, so pull can't tell which files git can bring back: ${(ls.stderr || ls.error?.message || "").trim().slice(0, 500)}. Nothing was written.` };
  const trackedSet = new Set(ls.stdout.split("\0").filter(Boolean).map((p) => lower(resolve(repo.top, p))));
  // Sourcemap paths use forward slashes: compared resolved.
  const tracked = (file) => trackedSet.has(lower(resolve(file)));
  let project;
  try {
    project = JSON.parse(normalize(await readFile(proj.file, "utf8")));
  } catch (e) {
    return { ok: false, error: `${basename(proj.file)} isn't valid JSON: ${e.message}` };
  }
  // Files the project file names directly ($path): renaming or deleting one would leave the project
  // pointing at nothing, and pull never edits the project file.
  const namedSet = new Set();
  const named = (file) => namedSet.has(lower(resolve(file)));
  const walkPaths = (node) => {
    const p = typeof node.$path === "string" ? node.$path : node.$path?.optional;
    if (typeof p === "string") namedSet.add(lower(resolve(proj.dir, p)));
    for (const [k, c] of Object.entries(node)) if (!k.startsWith("$") && c && typeof c === "object") walkPaths(c);
  };
  if (project.tree && typeof project.tree === "object") walkPaths(project.tree);
  const legacy = project.emitLegacyScripts !== false;
  const head = await readHeadManifest(repo, proj);
  if (head.error) return { ok: false, error: `${manifestName(proj.file)} at HEAD isn't valid JSON (${head.error}): resolve it (take the studio side) and commit first.` };
  const firstPull = head.entries === null;
  const entries = { ...(head.entries ?? {}) };
  const metas = await loadMetas(map);
  const baseModels = Object.keys(entries).filter((k) => k.startsWith("model:")).map((k) => undotted(k.slice(6)));
  const scan = await send("sync_scan", scanPayload(map, metas, baseModels), 60_000);
  if (!scan || scan.error) return { ok: false, step: "scan", ...scan };
  if (protoMismatch(scan)) return protoMismatch(scan);
  // A first pull's base is the commit Studio holds: from any other commit it reverts that commit's
  // later edits and deletes its new files, and merging the studio branch carries the loss on.
  const held = firstPull ? scan.record?.commit : null;
  let baseError = null;
  if (held) {
    const [want, at] = await Promise.all([run("git", ["rev-parse", "--verify", "--quiet", `${held}^{commit}`], proj.dir, 15_000), run("git", ["rev-parse", "HEAD"], proj.dir, 15_000)]);
    if (!want.ok || !at.ok || want.stdout.trim() !== at.stdout.trim()) {
      baseError = {
        ok: false,
        code: "SYNC_PULL_BASE",
        error: `Studio holds commit ${held}${scan.record.branch ? ` (from ${scan.record.branch})` : ""}, but ${git.checkout} is at ${git.commit ?? "no commit"}. Nothing was written. A first pull mirrors Studio into the files, so from another commit it reverts that commit's later edits and deletes its new files, and \`git merge ${STUDIO_BRANCH}\` carries the loss on. Make the studio branch from the commit Studio holds (once: git worktree add -b ${STUDIO_BRANCH} ../<game>-studio ${held}; if branch ${STUDIO_BRANCH} has no pull yet, recreate it there) and pull there.`,
        studio_commit: held,
        head: git.commit,
      };
      if (a.dry_run !== true) return baseError;
    }
  }
  // ...and only while Studio holds all of it: after a sync that stopped part way or failed items,
  // some items are still Studio's older copy, and a first pull would write them over the commit's
  // files (then `git merge ${STUDIO_BRANCH}` reverts the commit's work). Syncing again clears it.
  if (held && !baseError && (scan.record.incomplete || scan.record.failedCount > 0)) {
    baseError = {
      ok: false,
      code: "SYNC_PULL_BASE",
      error: `The last sync of commit ${held} ${scan.record.incomplete ? "stopped part way" : `failed ${scan.record.failedCount} change(s)`}, so Studio doesn't hold all of that commit: a first pull would write Studio's older copies over its files. Nothing was written. Run script sync for that commit until it succeeds (sync_status shows no "incomplete"), then pull.`,
      studio_commit: held,
      head: git.commit,
    };
    if (a.dry_run !== true) return baseError;
  }
  const T = readScan(scan);
  const built = scan.record?.built ?? {};

  // Blobs of the mapped files as they are now.
  const mappedFiles = [...new Set([...map.scripts.values(), ...map.models.values(), ...map.metas.values()].map((m) => m.file))].filter((f) => existsSync(f));
  const blobList = await hashObjects(repo, mappedFiles);
  const blobOf = new Map(mappedFiles.map((f, i) => [f, blobList[i]]));
  const relPath = (abs) => toPosix(relative(proj.dir, abs));

  const notPulled = [];
  const np = (names, reason, file) => notPulled.push({ path: dotted(names), reason, ...(file ? { file: relPath(file) } : {}) });
  const reads = []; // { names, kind, then(result) }
  const deletes = []; // files
  const writes = []; // { file, text|bytes, key, entry }
  const set = new Map(); // manifest key -> entry (blob filled after writing), or null to remove
  // A file pull may rewrite or delete: committed as it is (an uncommitted edit is never clean, with
  // force or on a first pull: git has no copy of it), and unchanged since the last pull (or the
  // first pull's mirror).
  const uncommitted = new Set(git.dirty.map((d) => lower(d.abs)));
  const isDirty = (file) => uncommitted.has(lower(resolve(file)));
  const clean = (file, entry) => !isDirty(file) && (firstPull || Boolean(entry && blobOf.get(file) === entry.blob));
  const why = (entry, t, file) => (!tracked(file) ? "untracked_file" : !isDirty(file) && !entry && t === "missing" ? "not_in_studio_yet" : "changed_in_checkout");

  for (const [key, w] of map.scripts) {
    const label = dotted(w.names);
    const K = `script:${label}`;
    const entry = entries[K];
    const t = T.script(key);
    if (t === "duplicate" || t === "unreadable") {
      np(w.names, t, w.file);
      continue;
    }
    const source = normalize(await readFile(w.file, "utf8"));
    if (t === scriptHash(w.className, source)) {
      set.set(K, { path: relPath(w.file), blob: blobOf.get(w.file), hash: t });
      continue;
    }
    if (!clean(w.file, entry)) {
      np(w.names, why(entry, t, w.file), w.file);
      continue;
    }
    if (!tracked(w.file)) {
      np(w.names, "untracked_file", w.file);
      continue;
    }
    if (named(w.file) && (t === "missing" || T.scripts.get(key).class !== w.className)) {
      np(w.names, t === "missing" ? "named_in_project" : "class_changed", w.file);
      continue;
    }
    if (t === "missing") {
      // A first pull has no base: Studio lacking the script can mean the sync never made it.
      if (firstPull) {
        np(w.names, "not_in_studio_yet", w.file);
        continue;
      }
      deletes.push(w.file);
      set.set(K, null);
      continue;
    }
    const studioClass = T.scripts.get(key).class;
    let target = w.file;
    if (studioClass !== w.className) {
      const m = /^(.*?)(\.server|\.client)?\.(luau|lua)$/i.exec(basename(w.file));
      const suffix = suffixFor(studioClass, legacy);
      if (!m || suffix === null) {
        np(w.names, "class_changed", w.file);
        continue;
      }
      target = join(dirname(w.file), `${m[1]}${suffix}.${m[3]}`);
      if (existsSync(target)) {
        np(w.names, "class_changed", w.file);
        continue;
      }
    }
    reads.push({ names: w.names, kind: "script", cls: studioClass, file: target, like: w.file, from: target === w.file ? null : w.file, K });
  }

  // Studio-only scripts in file-owned folders become files where a directory can be worked out.
  const exts = [...map.scripts.values()].map((s) => /\.luau$/i.test(s.file));
  const ext = exts.filter(Boolean).length >= exts.length / 2 ? ".luau" : ".lua";
  const dirOf = mappedDirs(proj, project, map);
  // A Studio script where the checkout maps something else (a plain folder, say): no file can be
  // written for it there, so it is reported, as sync does.
  for (const s of T.scripts.values()) {
    const key = keyOf(s.path);
    const node = map.nodes.get(key);
    if (node && !map.scripts.has(key) && !map.models.has(key) && !node.inModel && node.className !== s.class) np(s.path, "class_differs");
  }
  const studioOnly = [...T.scripts.values()].filter((s) => !map.nodes.has(keyOf(s.path)) && fileOwned(map, s.path)).sort((x, y) => x.path.length - y.path.length);
  const onlyKeys = new Set(studioOnly.map((s) => keyOf(s.path)));
  const siblingNames = new Map();
  for (const s of studioOnly) {
    const k = keyOf(s.path.slice(0, -1)) + sep + lower(s.path.at(-1));
    siblingNames.set(k, (siblingNames.get(k) ?? 0) + 1);
  }
  for (const s of studioOnly) {
    const key = keyOf(s.path);
    const label = dotted(s.path);
    const K = `script:${label}`;
    const t = T.script(key);
    if (entries[K]) {
      np(s.path, "changed_in_checkout"); // the file was removed here since the last pull
      continue;
    }
    if (t === "duplicate" || t === "unreadable") {
      np(s.path, t);
      continue;
    }
    const name = s.path.at(-1);
    const suffix = suffixFor(s.class, legacy);
    const parent = dirOf.get(keyOf(s.path.slice(0, -1)));
    if (suffix === null) {
      np(s.path, "suffix_unknown");
      continue;
    }
    if (!parent) {
      np(s.path, "no_directory");
      continue;
    }
    if (BAD_NAME.test(name)) {
      np(s.path, "bad_file_name");
      continue;
    }
    if ((siblingNames.get(keyOf(s.path.slice(0, -1)) + sep + lower(name)) ?? 0) > 1) {
      np(s.path, "case_collision");
      continue;
    }
    const hasChildren = studioOnly.some((c) => c.path.length > s.path.length && keyOf(c.path.slice(0, s.path.length)) === key);
    const file = hasChildren ? join(parent, name, `init${suffix}${ext}`) : join(parent, `${name}${suffix}${ext}`);
    // Anything already in the folder under this name, in any case (Windows folds case).
    const here = existsSync(parent) ? (await readdir(parent)).map(stem) : [];
    if (here.includes(lower(name))) {
      np(s.path, !existsSync(file) ? "case_collision" : tracked(file) ? "file_exists" : "untracked_file", file);
      continue;
    }
    if (hasChildren) dirOf.set(key, join(parent, name));
    reads.push({ names: s.path, kind: "script", cls: s.class, file, like: null, from: null, K });
  }

  // Models: .rbxm files are rewritten; other formats only adopt exact evidence (`built`).
  const mappedModelLabels = new Set();
  for (const [key, m] of map.models) {
    const label = dotted(m.names);
    mappedModelLabels.add(label);
    const K = `model:${label}`;
    const entry = entries[K];
    const t = T.model(key);
    if (m.names.length < 2) continue;
    if (t === "duplicate" || t === "unreadable") {
      np(m.names, t, m.file);
      continue;
    }
    const blob = blobOf.get(m.file);
    if (entry && t === entry.fp && blob === entry.blob) continue; // unchanged since the last pull
    const F = await hashModelFile(m.file);
    const b = built[label];
    if (b && b.file === F && b.fp === t) {
      set.set(K, { path: relPath(m.file), blob, file: F, fp: t });
      continue;
    }
    if (t !== "missing" && !/\.rbxm$/i.test(m.file)) {
      np(m.names, "format_not_written", m.file);
      continue;
    }
    if (!clean(m.file, entry)) {
      np(m.names, why(entry, t, m.file), m.file);
      continue;
    }
    if (!tracked(m.file)) {
      np(m.names, "untracked_file", m.file);
      continue;
    }
    if (t === "missing" && named(m.file)) {
      np(m.names, "named_in_project", m.file);
      continue;
    }
    if (t === "missing") {
      // A first pull has no base: Studio lacking the model can mean the sync never built it.
      if (firstPull && !(b && b.file === F)) {
        np(m.names, "not_in_studio_yet", m.file);
        continue;
      }
      deletes.push(m.file);
      set.set(K, null);
      continue;
    }
    reads.push({ names: m.names, kind: "model", file: m.file, K });
  }
  for (const K of Object.keys(entries)) {
    if (!K.startsWith("model:") || mappedModelLabels.has(K.slice(6))) continue;
    const names = undotted(K.slice(6));
    if (T.model(keyOf(names)) === "missing") set.set(K, null);
    else np(names, map.nodes.has(keyOf(names)) && !map.scripts.has(keyOf(names)) ? "class_differs" : "changed_in_checkout");
  }

  // Metas aren't written back: an entry only when the file already says what Studio has.
  for (const [key, m] of map.metas) {
    const label = dotted(m.names);
    const K = `meta:${label}`;
    const entry = entries[K];
    const info = metas.get(key);
    if (m.names.length < 2) continue;
    if (!info || info.error) {
      np(m.names, "meta_not_json", m.file);
      continue;
    }
    const tv = T.meta(key);
    if (typeof tv === "string") {
      np(m.names, tv === "missing" ? "not_in_studio_yet" : tv, m.file);
      continue;
    }
    const names = [...info.props.map((p) => `p:${p}`), ...info.attrs.map((x) => `a:${x}`)];
    if (Object.keys(tv).some((n) => n.startsWith("a:") && !names.includes(n))) {
      np(m.names, "studio_attributes", m.file);
      continue;
    }
    const blob = blobOf.get(m.file);
    if (entry && blob === entry.blob && sameEntry(entry.values, tv)) continue;
    const valueOf = (n) => (n.startsWith("p:") ? info.json.properties[n.slice(2)] : info.json.attributes[n.slice(2)]);
    const types = T.metaTypes(key);
    if (names.every((n) => tv[n] !== undefined && jsonValueHash(valueOf(n), n[0], types[n]) === tv[n])) {
      set.set(K, { path: relPath(m.file), blob, file: hashText(info.raw), values: tv });
    } else np(m.names, "meta_changed", m.file);
  }
  for (const K of Object.keys(entries)) {
    if (K.startsWith("meta:") && !map.metas.has(keyOf(undotted(K.slice(5))))) set.set(K, null);
    if (K.startsWith("script:")) {
      const names = undotted(K.slice(7));
      if (!map.nodes.has(keyOf(names)) && T.script(keyOf(names)) === "missing") set.set(K, null);
    }
  }

  const checkout = { checkout: git.checkout, branch: git.branch, commit: git.commit };
  if (a.dry_run === true) {
    return {
      ok: true, dry_run: true, ...checkout, ...(firstPull ? { first_pull: true } : {}),
      ...(baseError ? { refused: { code: baseError.code, error: baseError.error } } : {}),
      ...nonEmpty("would_write", reads.map((r) => relPath(r.file))),
      ...nonEmpty("would_delete", deletes.map(relPath)),
      ...nonEmpty("not_pulled", notPulled),
    };
  }

  // Read what Studio has, in batches one poll can carry: at most READ_SCRIPTS_PER_CALL scripts,
  // and the plugin stops adding sources once its answer passes OPS_CHARS_PER_CALL, listing the
  // rest as `deferred`; those go first in the next call. A script the answer doesn't mention at
  // all is reported (unreadable), never dropped.
  const scriptQueue = reads.filter((r) => r.kind === "script");
  const modelReads = reads.filter((r) => r.kind === "model");
  const byKey = (list) => new Map((list ?? []).map((e) => [keyOf(e.path), e]));
  while (scriptQueue.length || modelReads.length) {
    const c = scriptQueue.length ? { scripts: scriptQueue.splice(0, READ_SCRIPTS_PER_CALL), models: [] } : { scripts: [], models: [modelReads.shift()] };
    const r = await send("sync_read", { scripts: c.scripts.map((x) => x.names), models: c.models.map((x) => x.names), max_chars: OPS_CHARS_PER_CALL }, 120_000);
    if (!r || r.error) return { ok: false, step: "read", ...r, note: "Nothing was written." };
    const gotScripts = byKey(r.scripts);
    const gotModels = byKey(r.models);
    const deferred = new Set((r.deferred ?? []).map(keyOf));
    // The plugin always answers the first script: a call that answers none can't make progress,
    // so its scripts are reported below instead of asked for again.
    const later = c.scripts.filter((w) => deferred.has(keyOf(w.names)) && !gotScripts.has(keyOf(w.names)));
    const progress = later.length < c.scripts.length;
    if (progress) scriptQueue.unshift(...later);
    for (const want of c.scripts) {
      if (progress && later.includes(want)) continue;
      const e = gotScripts.get(keyOf(want.names));
      if (!e || e.missing || e.duplicate || e.unreadable || typeof e.source !== "string") {
        np(want.names, e?.duplicate ? "duplicate" : e?.missing ? "changed_during_pull" : "unreadable", want.file);
        continue;
      }
      // The file's name (its suffix) was worked out from the class the scan saw: a script whose
      // class changed since then keeps its old file and entry.
      if (e.class !== want.cls) {
        np(want.names, "changed_during_pull", want.file);
        continue;
      }
      const like = want.like ? await readFile(want.like, "utf8") : null;
      writes.push({ file: want.file, text: styled(e.source, like), K: want.K, from: want.from, entry: { hash: scriptHash(e.class, e.source) } });
    }
    for (const want of c.models) {
      const e = gotModels.get(keyOf(want.names));
      if (e?.outside_refs > 0) {
        np(want.names, "outside_refs", want.file); // the .rbxm would hold them as nil
        continue;
      }
      if (!e || typeof e.data !== "string" || !e.fp) {
        np(want.names, e?.duplicate ? "duplicate" : e?.missing ? "changed_during_pull" : "unreadable", want.file);
        continue;
      }
      const bytes = Buffer.from(e.data, "base64");
      writes.push({ file: want.file, bytes, K: want.K, entry: { file: hashBytes(bytes), fp: e.fp } });
    }
  }

  // Write, delete, then the manifest with the blobs git sees for what was written.
  const written = [];
  const renamed = [];
  for (const w of writes) {
    await mkdir(dirname(w.file), { recursive: true });
    await writeFile(w.file, w.bytes ?? w.text);
    if (w.from) {
      await unlink(w.from);
      renamed.push(`${relPath(w.from)} -> ${relPath(w.file)}`);
    } else written.push(relPath(w.file));
  }
  for (const f of deletes) {
    await unlink(f).catch(() => {});
    for (let d = dirname(f); d.length > proj.dir.length && lower(d).startsWith(lower(proj.dir)); d = dirname(d)) {
      if ((await readdir(d).catch(() => ["x"])).length) break;
      await rmdir(d).catch(() => {});
    }
  }
  const blobs = await hashObjects(repo, writes.map((w) => w.file));
  writes.forEach((w, i) => set.set(w.K, { path: relPath(w.file), blob: blobs[i], ...w.entry }));
  for (const [K, e] of set) {
    if (e === null) delete entries[K];
    else entries[K] = e;
  }
  await writeFile(join(proj.dir, manifestName(proj.file)), formatManifest(entries));
  return {
    ok: true,
    ...checkout,
    ...(firstPull ? { first_pull: true } : {}),
    ...nonEmpty("written", written),
    ...nonEmpty("renamed", renamed),
    ...nonEmpty("deleted", deletes.map(relPath)),
    ...nonEmpty("not_pulled", notPulled),
    manifest: relPath(join(proj.dir, manifestName(proj.file))),
    next: `Review and commit the files and ${manifestName(proj.file)} together, on the studio branch; then \`git merge studio\` in the feature worktree and script sync there. Items in not_pulled kept their old base, so a sync still guards them.`,
  };
}

/** What the place holds, and how it compares with `project`'s checkout when given. */
export async function runSyncStatus(a, { send, load = loadMap }) {
  const scan = await send("sync_scan", { record_only: true }, 30_000);
  if (!scan || scan.error) return { ok: false, ...scan };
  const record = scan.record ?? null;
  const out = { ok: true, studio_holds: describeRecord(record) ?? "nothing synced by script sync yet" };
  if (a.project) {
    const loaded = await load(a.project);
    if (loaded.error) return { ...out, error: loaded.error };
    const git = await gitState(loaded.proj.dir);
    const dirty = placeDirty(git.dirty, loaded.map);
    const same = record && record.checkout === git.checkout;
    out.this_checkout = { checkout: git.checkout, branch: git.branch, commit: git.commit, upstream: git.upstream, uncommitted: dirty.length, ...(dirty.length ? { uncommitted_files: dirty.slice(0, DIRTY_LISTED) } : {}) };
    // Complete: every change went in, and the sync left nothing differing from its commit.
    const complete = !(record?.failedCount > 0) && !record?.incomplete && retainedOf(record).length === 0;
    out.matches_this_checkout = Boolean(same && complete && record.commit === git.commit && (record.dirtyCount ?? 0) === 0 && dirty.length === 0);
    // Safe to publish: Studio holds a clean commit that is this checkout's upstream (fetch first).
    out.publish_ready = Boolean(record && complete && (record.dirtyCount ?? 0) === 0 && git.upstream && record.commit === git.upstream);
    if (record && !complete) {
      out.not_ready_because = [
        ...(record.incomplete ? [`that sync stopped part way (${record.incomplete})`] : []),
        ...(record.failedCount > 0 ? [`${record.failedCount} change(s) failed or were refused in that sync`] : []),
        ...retainedOf(record),
      ].join("; ") + ": the place isn't that commit. Bring Studio's side in (sync_pull, commit, merge) or resolve it, then sync again.";
    }
  }
  return out;
}

export async function runSyncRelease(a, { send }) {
  let checkout = null;
  if (a.project) {
    const proj = await findProject(a.project);
    if (proj.error) return { ok: false, error: proj.error };
    checkout = (await gitState(proj.dir)).checkout;
  }
  const r = await send("sync_release", { checkout, force: a.force === true }, 15_000);
  return r && !r.error ? { ok: true, ...r } : { ok: false, ...r };
}

export const _test = { chunkOps, foldersFor, trustedKeys, ownPushes, readHeadManifest };
