/**
 * server/lib/studio-sync.mjs
 * `script sync`, `sync_status`, `sync_release`: make the open place match a Rojo-layout checkout
 * without `rojo serve` or the Rojo plugin, so any number of sessions and worktrees can test in one
 * Studio, taking turns, and nobody points a plugin at a port.
 *
 * The checkout's file -> instance mapping comes from `rojo sourcemap` (the CLI only; no server).
 * Scripts are compared by content: the plugin hashes every script it has (sync_scan), the server
 * hashes the files, and only the differences travel. Anything else Rojo maps (.rbxm, .rbxmx,
 * .model.json, .json, .txt, .csv, and .meta.json properties) is built with `rojo build` and sent as
 * .rbxm batches the plugin deserializes. Those files can't be compared with Studio, so the place keeps a
 * record (ServerStorage.__GaxiaSync, saved with the place) of the file hashes it last received, of
 * which checkout and commit it holds, and of who holds it. A checkout holds the place from its sync
 * until `sync_release`, or HOLD_IDLE_SECONDS after its last sync; other checkouts' syncs are refused
 * meanwhile unless forced.
 */

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

export const HOLD_IDLE_SECONDS = 30 * 60;
const SCRIPT_CLASSES = new Set(["Script", "LocalScript", "ModuleScript"]);
// Files whose whole instance (with its children) comes from the file, so it is rebuilt and replaced.
const MODEL_FILE = /\.(rbxm|rbxmx|model\.json|txt|csv|toml)$/i;
const META_FILE = /\.meta\.json$/i;
const SCRIPT_FILE = /\.(luau|lua)$/i;
const OPS_CHARS_PER_CALL = 600_000; // script text per sync_apply call: the plugin's poll carries it
const MODEL_BYTES_PER_CALL = 2_000_000; // .rbxm bytes per sync_apply call, before base64
const DIRTY_LISTED = 20;

const sep = "\u001f";
export const keyOf = (names) => names.join(sep);
export const dotted = (names) => names.map((n) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) ? n : `["${n}"]`)).join(".").replace(/\.\[/g, "[");

/** Text as the plugin hashes it: no BOM, LF line ends. */
export const normalize = (text) => text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
/** First 16 hex digits of sha256, the form the plugin returns. */
export const hashText = (text) => createHash("sha256").update(normalize(text), "utf8").digest("hex").slice(0, 16);
const hashBytes = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 16);
// A binary .rbxm by its bytes; text model files like scripts, so a checkout git wrote with CRLF
// line ends doesn't look changed next to one written with LF.
const hashModelFile = async (file) => (/.rbxm$/i.test(file) ? hashBytes(await readFile(file)) : hashText(await readFile(file, "utf8")));

function run(cmd, args, cwd, timeout = 120_000) {
  return new Promise((done) => {
    execFile(cmd, args, { cwd, timeout, maxBuffer: 512 * 1024 * 1024, windowsHide: true, encoding: "utf8" }, (err, stdout, stderr) =>
      done({ ok: !err, stdout, stderr, error: err }));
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

/** Branch, commit, and uncommitted files of the checkout, or nulls outside git. */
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
  const nodes = new Map(); // key -> { inModel, folder }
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
    nodes.set(key, { inModel: inModel || Boolean(model), folder: node.className === "Folder" && files.length === 0, className: node.className });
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

/**
 * What to change. `scan` is sync_scan's answer: the scripts Studio has ({path: names, class, hash})
 * and the record. Pure apart from reading the checkout's files.
 */
export async function planSync(map, scan, { allModels = false } = {}) {
  const record = scan.record ?? null;
  const have = new Map();
  const dupes = new Set();
  for (const s of scan.scripts ?? []) {
    const key = keyOf(s.path);
    if (have.has(key)) dupes.add(key);
    have.set(key, s);
  }
  const scriptOps = [];
  const skipped = [];
  const hashes = new Map();
  for (const [key, want] of map.scripts) {
    if (dupes.has(key)) {
      skipped.push(`${dotted(want.names)}: two instances in Studio share this path`);
      continue;
    }
    const source = normalize(await readFile(want.file, "utf8"));
    hashes.set(key, hashText(source));
    const got = have.get(key);
    if (got && got.class === want.className && got.hash === hashes.get(key)) continue;
    scriptOps.push({ op: !got ? "create" : got.class !== want.className ? "replace" : "set", path: want.names, class: want.className, source, folders: foldersFor(map, want.names) });
  }
  const deletes = [];
  for (const [key, got] of have) {
    if (map.nodes.has(key) || dupes.has(key)) continue;
    // A script no file describes, as when its file was deleted. Inside a model file it belongs to
    // that file (the sourcemap may not list a model's insides), so it stays.
    let depth = got.path.length - 1;
    while (depth > 0 && !map.nodes.has(keyOf(got.path.slice(0, depth)))) depth--;
    const owner = map.nodes.get(keyOf(got.path.slice(0, depth)));
    const ownerKey = keyOf(got.path.slice(0, depth));
    if (depth > 0 && owner && !owner.inModel && !map.keepsUnknown?.has(ownerKey)) deletes.push(got.path);
  }

  // Models and metas: by file hash against the record. No record = a place never synced by this
  // tool: take its models as they are (baseline) unless asked for all. A model the place lacks
  // (scan.missing) is always built.
  const want = { models: {}, metas: {} };
  for (const [key, m] of map.models) want.models[key] = await hashModelFile(m.file);
  for (const [key, m] of map.metas) want.metas[key] = hashText(await readFile(m.file, "utf8"));
  const baseline = !record && !allModels;
  const missing = new Set((scan.missing ?? []).map(keyOf));
  const modelOps = [];
  for (const [key, m] of map.models) {
    const changed = !baseline && (allModels || record?.models?.[key] !== want.models[key]);
    if (!changed && !missing.has(key)) continue;
    if (m.names.length < 2) {
      skipped.push(`${dotted(m.names)}: a model file can't replace a service`);
      continue;
    }
    modelOps.push({ mode: "replace", path: m.names, file: m.file, folders: foldersFor(map, m.names) });
  }
  // Metas: pushed when changed since the record, and always for a script this sync creates or
  // replaces (a new instance has none of its meta's values). The record keeps the properties each
  // meta set, so ones a meta drops, or a deleted meta's, go back to the class default.
  const fresh = new Set(scriptOps.filter((o) => o.op !== "set").map((o) => keyOf(o.path)));
  want.metaProps = {};
  for (const [key, m] of map.metas) {
    if (m.names.length < 2) continue;
    let json;
    try {
      json = JSON.parse(normalize(await readFile(m.file, "utf8")));
    } catch (e) {
      skipped.push(`${dotted(m.names)}: ${basename(m.file)} is not valid JSON (${e.message})`);
      continue;
    }
    const props = Object.keys(json.properties ?? {});
    const attrs = Object.keys(json.attributes ?? {});
    if (props.length) want.metaProps[key] = props;
    const changed = !baseline && (allModels || record?.metas?.[key] !== want.metas[key]);
    if (!changed && !fresh.has(key)) continue;
    const reset = (record?.metaProps?.[key] ?? []).filter((prop) => !props.includes(prop));
    // Built as a bare instance of the same class carrying only the meta's values: building the
    // file or directory it describes would rebuild a whole subtree to copy a few properties.
    // Pushed even with nothing listed: the plugin then clears attributes the meta no longer has.
    modelOps.push({ mode: "props", path: m.names, file: m.file, props, attrs, reset, node: { $className: m.className, ...(props.length ? { $properties: json.properties } : {}), ...(attrs.length ? { $attributes: json.attributes } : {}) } });
  }
  if (!baseline) {
    // A deleted .meta.json whose instance stays: its properties and attributes go.
    for (const key of Object.keys(record?.metas ?? {})) {
      const node = map.nodes.get(key);
      if (map.metas.has(key) || !node || node.inModel) continue;
      modelOps.push({ mode: "props", path: key.split(sep), file: null, props: [], attrs: [], reset: record?.metaProps?.[key] ?? [], node: { $className: node.className } });
    }
    // Model files this tool put in the place whose path the checkout no longer maps (a path that
    // turned from a .json module into a script file stays).
    for (const key of Object.keys(record?.models ?? {})) if (!map.nodes.has(key)) deletes.push(key.split(sep));
  }
  want.inline = {};
  const inlineChanged = [];
  for (const node of map.keepsUnknown?.inline ?? []) {
    want.inline[node.key] = node.hash;
    if (record?.inline && record.inline[node.key] !== node.hash) inlineChanged.push(node.label);
  }
  return { scriptOps, modelOps, deletes, skipped, baseline, want, inlineChanged };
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
    const bytes = await fileSize(op.file);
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

const describeRecord = (r) => r && {
  checkout: r.checkout,
  branch: r.branch,
  commit: r.commit,
  uncommitted: r.dirtyCount ?? 0,
  ...(r.dirty?.length ? { uncommitted_files: r.dirty } : {}),
  synced_by: r.session,
  minutes_ago: r.at ? Math.floor((Date.now() / 1000 - r.at) / 60) : null,
  ...(r.failedCount ? { incomplete: `${r.failedCount} changes failed in that sync: sync again` } : {}),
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

/**
 * @param {{project: string, dry_run?: boolean, models?: string, force?: boolean}} a
 * @param {{send: (command: string, payload: object, timeoutMs?: number) => Promise<any>}} io
 */
export async function runSync(a, { send }) {
  const loaded = await loadMap(a.project);
  if (loaded.error) return { ok: false, error: loaded.error };
  const { proj, map } = loaded;
  const git = await gitState(proj.dir);
  const dirty = placeDirty(git.dirty, map);

  const scan = await send("sync_scan", { services: map.services, models: [...map.models.values()].map((m) => m.names) }, 60_000);
  if (!scan || scan.error) return { ok: false, step: "scan", ...scan };
  const holder = holderOf(scan.record);
  if (holder && holder.checkout !== git.checkout && a.force !== true) {
    return {
      ok: false,
      code: "SYNC_HELD",
      error: `Studio holds ${holder.checkout} (${holder.branch ?? "?"}@${holder.commit ?? "?"}), synced by ${holder.session ?? "?"} ${holder.minutes_ago} min ago. Nothing was changed. Wait for its sync_release (or ${HOLD_IDLE_SECONDS / 60} idle minutes), or ask the user before force: true.`,
      held_by: holder,
    };
  }

  const plan = await planSync(map, scan, { allModels: a.models === "all" });
  const summary = {
    set: plan.scriptOps.filter((o) => o.op === "set").map((o) => dotted(o.path)),
    create: plan.scriptOps.filter((o) => o.op === "create").map((o) => dotted(o.path)),
    replace: plan.scriptOps.filter((o) => o.op === "replace").map((o) => dotted(o.path)),
    models: plan.modelOps.map((o) => `${dotted(o.path)} (${o.mode === "props" ? "properties" : "rebuilt"})`),
    delete: plan.deletes.map(dotted),
  };
  const checkout = { checkout: git.checkout, branch: git.branch, commit: git.commit, uncommitted: dirty.length };
  if (a.dry_run === true) return { ok: true, dry_run: true, ...checkout, would: summary, skipped: plan.skipped, ...(plan.inlineChanged.length ? { not_synced: plan.inlineChanged } : {}), ...(plan.baseline ? { baseline: true } : {}) };

  const built = plan.modelOps.length ? await buildModels(plan.modelOps, proj.dir) : { batches: [] };
  if (built.error) return { ok: false, step: "build", error: built.error, ...checkout };

  const record = {
    v: 1,
    checkout: git.checkout,
    project: proj.file,
    branch: git.branch,
    commit: git.commit,
    dirty: dirty.slice(0, DIRTY_LISTED),
    dirtyCount: dirty.length,
    models: plan.want.models,
    metas: plan.want.metas,
    metaProps: plan.want.metaProps,
    inline: plan.want.inline,
  };
  const calls = [];
  for (const ops of chunkOps(plan.scriptOps)) calls.push({ ops });
  for (const b of built.batches) calls.push({ models: b.ops.map((o, i) => ({ index: i + 1, path: o.path, mode: o.mode, props: o.props, attrs: o.attrs, reset: o.reset, folders: o.folders })), data: b.data });
  // The last call deletes and writes the record, once the others have said what failed.
  // ...and links references once every rebuilt model is in place.
  calls.push({ deletes: plan.deletes, relink: plan.modelOps.map((o) => o.path) });
  calls[0].expect_seq = scan.record?.seq ?? 0;
  const token = randomUUID();
  const label = `Sync ${basename(git.checkout)} ${git.branch ?? ""}@${git.commit ?? ""}`.trim();

  const failed = [];
  const failedKeys = new Set();
  for (const [i, call] of calls.entries()) {
    call.label = label;
    call.token = token;
    if (i === calls.length - 1) {
      // A sync with failures is recorded as incomplete: sync_status never calls it a match.
      record.failedCount = failed.length;
      // A model file that failed isn't recorded as received, so the next sync tries it again.
      for (const key of failedKeys) {
        delete record.models[key];
        delete record.metas[key];
      }
      call.record = record;
    }
    const r = await send("sync_apply", call, 120_000);
    if (!r || r.error) return { ok: false, step: `apply ${i + 1}/${calls.length}`, ...r, done_before: i, ...checkout };
    failed.push(...(r.failed ?? []));
    for (const names of r.failed_paths ?? []) failedKeys.add(keyOf(names));
  }
  return {
    ok: failed.length === 0,
    ...checkout,
    ...summary,
    ...(failed.length ? { failed } : {}),
    ...(plan.skipped.length ? { skipped: plan.skipped } : {}),
    ...(plan.inlineChanged.length ? { not_synced: `Properties set in the project file changed and aren't synced; set them in Studio: ${plan.inlineChanged.join(", ")}` } : {}),
    ...(plan.baseline ? { baseline: "First sync of this place: its model files (.rbxm, .model.json, .meta.json, ...) were taken as already matching the checkout and recorded. If they may not, sync again with models: \"all\"." } : {}),
    held: `Studio holds this checkout until script sync_release, or ${HOLD_IDLE_SECONDS / 60} minutes after this sync.`,
  };
}

/** What the place holds, and how it compares with `project`'s checkout when given. */
export async function runSyncStatus(a, { send }) {
  const scan = await send("sync_scan", { record_only: true }, 30_000);
  if (!scan || scan.error) return { ok: false, ...scan };
  const record = scan.record ?? null;
  const out = { ok: true, studio_holds: describeRecord(record) ?? "nothing synced by script sync yet" };
  if (a.project) {
    const loaded = await loadMap(a.project);
    if (loaded.error) return { ...out, error: loaded.error };
    const git = await gitState(loaded.proj.dir);
    const dirty = placeDirty(git.dirty, loaded.map);
    const same = record && record.checkout === git.checkout;
    out.this_checkout = { checkout: git.checkout, branch: git.branch, commit: git.commit, upstream: git.upstream, uncommitted: dirty.length, ...(dirty.length ? { uncommitted_files: dirty.slice(0, DIRTY_LISTED) } : {}) };
    const complete = !(record?.failedCount > 0);
    out.matches_this_checkout = Boolean(same && complete && record.commit === git.commit && (record.dirtyCount ?? 0) === 0 && dirty.length === 0);
    // Safe to publish: Studio holds a clean commit that is this checkout's upstream (fetch first).
    out.publish_ready = Boolean(record && complete && (record.dirtyCount ?? 0) === 0 && git.upstream && record.commit === git.upstream);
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

export const _test = { chunkOps, foldersFor };
