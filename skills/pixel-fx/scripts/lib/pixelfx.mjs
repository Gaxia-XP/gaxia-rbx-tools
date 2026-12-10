// The pinned pixelfx checkout, the stage copy effects load from, and effect lookup.
// Never writes inside the pinned checkout; custom effects are copied into the stage only.
import { spawnSync } from "node:child_process";
import { existsSync, rmSync, cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, renameSync } from "node:fs";
import { join, basename, dirname, resolve, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { gridScale } from "./layout.mjs";

export const PIXELFX_REPO = "https://github.com/patch-gg/pixelfx";
export const PIXELFX_SHA = "5294518ce7c72e48b6100a744596e0acf57f2826";
const MARKER = ".pixelfx-stage";
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function usageError(message) {
  const err = new Error(message);
  err.usage = true;
  return err;
}

function dataRoot(env) {
  return env.LOCALAPPDATA || (env.USERPROFILE ? join(env.USERPROFILE, "AppData", "Local") : join(env.HOME || ".", ".local", "share"));
}

/**
 * Checkout and stage paths; `dir` (the --pixelfx flag) or PIXELFX_DIR replaces the checkout only and is
 * resolved to an absolute path, so the stage is always its sibling (never inside it).
 */
export function pixelfxPaths(env = process.env, dir) {
  const given = dir || env.PIXELFX_DIR;
  const root = given ? resolve(given) : join(dataRoot(env), "Roblox-MCP", "pixelfx", PIXELFX_SHA);
  if (dirname(root) === root) throw usageError(`the pixelfx checkout cannot be a filesystem root (${root}): its stage must sit next to it`);
  return { root, stage: root + "-stage" };
}

const LOCK_OWNER = "owner.json";
const LOCK_NO_OWNER_MS = 10000; // a lock without owner.json this old lost its holder between mkdir and write
let lockSteals = 0;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function lockOwner(lock) {
  try {
    return JSON.parse(readFileSync(join(lock, LOCK_OWNER), "utf8"));
  } catch {
    return null;
  }
}

/** True unless `pid` is gone (EPERM: running under another user, so alive). */
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

/** `{ owner }` (null when owner.json is missing) when the held lock is stale, else null. */
function staleLock(lock, staleMs) {
  const owner = lockOwner(lock);
  if (owner) return !pidAlive(owner.pid) || !(Date.now() - owner.started <= staleMs) ? { owner } : null;
  let mtime;
  try {
    mtime = statSync(lock).mtimeMs;
  } catch {
    return null; // released meanwhile: just try again
  }
  return Date.now() - mtime > LOCK_NO_OWNER_MS ? { owner: null } : null;
}

/** Removes a stale lock only if it still has the owner judged stale; a lost race just returns. */
function stealLock(lock, judged) {
  const now = lockOwner(lock);
  if (judged ? !(now && now.pid === judged.pid && now.started === judged.started) : now !== null) return;
  // A tiny window remains between this re-read and the rename: a holder that took the lock in between
  // could lose it. Only one process can rename the directory away, so two stealers never both win.
  const aside = `${lock}.stale-${process.pid}-${++lockSteals}`;
  try {
    renameSync(lock, aside);
  } catch (err) {
    if (["ENOENT", "EPERM", "EEXIST", "ENOTEMPTY", "EACCES", "EBUSY"].includes(err.code)) return;
    throw err;
  }
  rmSync(aside, { recursive: true, force: true });
}

/**
 * Runs `fn` holding the cross-process stage lock (the directory `<stage>.lock`, next to the stage), so two
 * CLI runs never prune, replace or rebuild the stage under each other. Waits up to `timeoutMs`; a lock whose
 * holder is gone, or older than `staleMs`, is taken over. Not re-entrant: the CLI takes it once per command.
 */
export async function withStageLock(paths, fn, { timeoutMs = 120000, pollMs = 200, staleMs = 600000, command = "" } = {}) {
  const lock = paths.stage + ".lock";
  mkdirSync(dirname(lock), { recursive: true });
  const begin = Date.now();
  let mine;
  for (;;) {
    try {
      mkdirSync(lock);
      mine = { pid: process.pid, started: Date.now(), command };
      try {
        writeFileSync(join(lock, LOCK_OWNER), JSON.stringify(mine));
      } catch (err) {
        rmSync(lock, { recursive: true, force: true });
        throw err;
      }
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
    const stale = staleLock(lock, staleMs);
    if (stale) {
      stealLock(lock, stale.owner);
      continue;
    }
    if (Date.now() - begin >= timeoutMs) {
      const owner = lockOwner(lock) ?? {};
      const since = Number.isFinite(owner.started) ? new Date(owner.started).toISOString() : "an unknown time";
      const waited = Math.round((Date.now() - begin) / 100) / 10;
      throw new Error(`another pixelfx-rbx run (pid ${owner.pid ?? "unknown"}, ${owner.command || "unknown command"}) has used the pixelfx stage since ${since}; waited ${waited} s. If no other run is going, delete ${lock}`);
    }
    await sleep(pollMs);
  }
  try {
    return await fn();
  } finally {
    // only the lock this call took: another run may have taken it over as stale
    const owner = lockOwner(lock);
    if (owner && owner.pid === mine.pid && owner.started === mine.started) rmSync(lock, { recursive: true, force: true });
  }
}

function realGit(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.error ? String(r.error.message) : (r.stderr ?? "") };
}

function runGit(git, args, cwd) {
  const r = git(args, cwd);
  if (r.status !== 0) {
    // git prints progress lines first; the last line is the reason (`fatal: ...`)
    const last = String(r.stderr).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
    throw new Error(`git ${args[0]} failed: ${last ? last.replace(/\s+/g, " ") : "exit " + r.status}`);
  }
  return r;
}

/** Clones the pinned commit when missing, verifies it, builds the stage. */
export function setup({ root, stage }, { git = realGit, log = console.log } = {}) {
  if (!existsSync(root)) {
    log(`cloning ${PIXELFX_REPO} into ${root}`);
    mkdirSync(dirname(root), { recursive: true });
    runGit(git, ["clone", "--no-checkout", PIXELFX_REPO, root]);
    runGit(git, ["checkout", "--detach", PIXELFX_SHA], root);
  }
  const found = String(runGit(git, ["rev-parse", "HEAD"], root).stdout).trim();
  if (found !== PIXELFX_SHA) throw new Error(`pixelfx at ${root} is at ${found}, expected ${PIXELFX_SHA}`);
  ensureStage({ root, stage });
  const ff = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
  return { root, stage, ffmpeg: ff.status === 0 };
}

/** Rebuilds the stage (a copy of the checkout without .git) when its marker is missing or differs. */
export function ensureStage({ root, stage }) {
  const marker = join(stage, MARKER);
  if (existsSync(marker) && readFileSync(marker, "utf8").trim() === PIXELFX_SHA) return stage;
  rmSync(stage, { recursive: true, force: true });
  cpSync(root, stage, { recursive: true, filter: (src) => basename(src) !== ".git" });
  writeFileSync(marker, PIXELFX_SHA + "\n");
  return stage;
}

/** Throws a usage error when pixelfx is not set up, or its stage is from another pinned commit. */
export function assertReady({ root, stage }) {
  const marker = join(stage, MARKER);
  if (!existsSync(root) || !existsSync(marker)) {
    throw usageError("pixelfx is not set up: run `node skills/pixel-fx/scripts/pixelfx-rbx.mjs setup`");
  }
  const found = readFileSync(marker, "utf8").trim();
  if (found !== PIXELFX_SHA) {
    throw usageError(`the pixelfx stage ${stage} is from ${found}, expected ${PIXELFX_SHA}: run \`node skills/pixel-fx/scripts/pixelfx-rbx.mjs setup\``);
  }
}

/** Library category names: directories of src/fx not starting with `_`. */
export function libraryCategories(root) {
  const fx = join(root, "src", "fx");
  if (!existsSync(fx)) return [];
  return readdirSync(fx, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("_")).map((d) => d.name);
}

/**
 * Removes the stage's custom categories (folders of src/fx the checkout does not have) except `keep`,
 * so a category copied for an earlier effect can never be loaded again by mistake.
 */
export function pruneStage({ root, stage }, keep) {
  const fx = join(stage, "src", "fx");
  if (!existsSync(fx)) return;
  for (const d of readdirSync(fx, { withFileTypes: true })) {
    if (d.isDirectory() && d.name !== keep && !existsSync(join(root, "src", "fx", d.name))) rmSync(join(fx, d.name), { recursive: true, force: true });
  }
}

/** `…/<cat>/<name>.js` -> `<cat>/<name>`; a custom category may not be a library one. */
export function customId(file, categories) {
  const parts = String(file).split(/[\\/]/);
  const base = parts.pop() ?? "";
  if (!base.endsWith(".js")) throw usageError(`custom effect ${file} must be a .js file`);
  const name = base.slice(0, -3), cat = parts.pop() ?? "";
  if (!KEBAB.test(name) || !KEBAB.test(cat)) throw usageError(`custom effect ${file}: category folder and file name must be kebab-case (like tools/new.mjs checks)`);
  if (categories.includes(cat)) throw usageError(`custom category ${cat} is a pixelfx library category: rename the folder`);
  return `${cat}/${name}`;
}

let fxlibPromise;
function importFxlib(stage) {
  fxlibPromise ??= import(pathToFileURL(join(stage, "tools", "lib", "fxlib.mjs")).href);
  return fxlibPromise;
}

/** True when the effect (or the `_lib.js` it imports) reads `.actor`. */
export function isBodySource(effectText, libText = "") {
  if (/\.actor\b/.test(effectText)) return true;
  return /from\s+["']\.\/_lib\.js["']/.test(effectText) && /\.actor\b/.test(libText);
}

function readIf(file) {
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

/** The first staged .js of `catDir` (`first` before the rest) that does not parse: its name, line and error. */
function syntaxError(catDir, first) {
  const files = readdirSync(catDir).filter((n) => n.endsWith(".js")).sort();
  for (const f of [first, ...files.filter((n) => n !== first)]) {
    const r = spawnSync(process.execPath, ["--check", join(catDir, f)], { encoding: "utf8" });
    if (r.status === 0) continue;
    const lines = String(r.stderr).split(/\r?\n/);
    return { file: f, line: /:(\d+)$/.exec(lines[0])?.[1], message: lines.find((l) => /^\w*Error\b/.test(l)) ?? "it does not parse" };
  }
  return null;
}

/**
 * A custom effect's failure as one usage line naming the game's file and line: for a SyntaxError while
 * loading, the first staged file `node --check` rejects (the error itself names no file); else the first
 * stack frame inside the category; else just the effect.
 */
function customEffectError(err, effect, catDir, name, { parse = false } = {}) {
  const gameFile = (f) => join(dirname(effect), f);
  const bad = parse && err?.name === "SyntaxError" ? syntaxError(catDir, `${name}.js`) : null;
  if (bad) return usageError(`${gameFile(bad.file)}${bad.line ? ":" + bad.line : ""}: ${bad.message}`);
  const first = String(err?.message ?? err).split(/\r?\n/)[0];
  const message = err?.name && err.name !== "Error" ? `${err.name}: ${first}` : first;
  const url = pathToFileURL(catDir).href + "/";
  const stack = String(err?.stack ?? ""), at = stack.indexOf(url);
  const frame = at < 0 ? null : /^([^/?:\s]+\.js)(?:\?[^:\s]*)?:(\d+)/.exec(stack.slice(at + url.length));
  if (frame) return usageError(`${gameFile(decodeURIComponent(frame[1]))}:${frame[2]}: ${message}`);
  return usageError(`${effect}: ${message}`);
}

/**
 * Loads a library id or a custom effect file through the stage's fxlib. `render(opts)` is fxlib's
 * renderFrames for it; a custom effect's load or render failure is a usage error naming its file and line.
 */
export async function loadFx(paths, effect) {
  assertReady(paths);
  const fxDir = join(paths.stage, "src", "fx");
  const custom = effect.endsWith(".js") || (existsSync(effect) && statSync(effect).isFile());
  let id;
  if (custom) {
    id = customId(resolve(effect), libraryCategories(paths.root));
    if (!existsSync(effect)) throw usageError(`custom effect file not found: ${effect}`);
  } else {
    const [libCat, libName, ...rest] = effect.split("/");
    const known = rest.length === 0 && libraryCategories(paths.root).includes(libCat) && Boolean(libName) && !libName.startsWith("_");
    if (!known || !existsSync(join(paths.root, "src", "fx", libCat, `${libName}.js`))) throw usageError(`unknown pixelfx effect ${effect}: try the find command`);
    id = effect;
  }
  const [cat, name] = id.split("/");
  const catDir = join(fxDir, cat);
  pruneStage(paths, custom ? cat : undefined);
  const src = dirname(resolve(effect));
  // an effect file inside the stage's own copy is already in place
  if (custom && relative(src, catDir) !== "") {
    rmSync(catDir, { recursive: true, force: true });
    cpSync(src, catDir, { recursive: true });
  }
  const fxlib = await importFxlib(paths.stage);
  let fx;
  try {
    fx = await fxlib.loadEffect(id, fxDir);
  } catch (err) {
    throw custom ? customEffectError(err, effect, catDir, name, { parse: true }) : err;
  }
  const render = (opts) => {
    try {
      return fxlib.renderFrames(fx, opts);
    } catch (err) {
      throw custom ? customEffectError(err, effect, catDir, name) : err;
    }
  };
  const sourceText = readFileSync(join(catDir, `${name}.js`), "utf8");
  const sourceSha = createHash("sha256").update(sourceText).digest("hex");
  const body = isBodySource(sourceText, readIf(join(catDir, "_lib.js")));
  return { fxlib, fx, id, custom, sourceText, sourceSha, body, render };
}

/** Rough flipbook verdict from the untrimmed canvas size. */
export function flipbookHint([w, h]) {
  const k = gridScale(2, Math.max(w, h));
  return k >= 2 ? "crisp" : k === 1 ? "soft" : "no";
}

/** Library effects whose id, name, description and tags contain every word. */
export async function searchEffects(paths, words) {
  assertReady(paths);
  const fxDir = join(paths.stage, "src", "fx");
  const fxlib = await importFxlib(paths.stage);
  const want = words.map((w) => w.toLowerCase());
  const out = [];
  for (const cat of libraryCategories(paths.root)) {
    const libText = readIf(join(fxDir, cat, "_lib.js"));
    for (const f of readdirSync(join(fxDir, cat)).filter((n) => n.endsWith(".js") && !n.startsWith("_")).sort()) {
      const id = `${cat}/${f.slice(0, -3)}`;
      const fx = await fxlib.loadEffect(id, fxDir);
      const m = fx.meta;
      const hay = [id, m.name, m.desc, ...(m.tags ?? [])].join(" ").toLowerCase();
      if (!want.every((w) => hay.includes(w))) continue;
      out.push({
        id, name: m.name, desc: m.desc, loop: Boolean(m.loop), size: [...m.size], frames: Math.round(m.duration * m.fps) + (m.loop ? 0 : 1), fps: m.fps,
        body: isBodySource(readFileSync(join(fxDir, cat, f), "utf8"), libText), flipbook: flipbookHint(m.size),
      });
    }
  }
  return out;
}
