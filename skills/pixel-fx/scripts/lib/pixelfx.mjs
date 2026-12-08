// The pinned pixelfx checkout, the stage copy effects load from, and effect lookup.
// Never writes inside the pinned checkout; custom effects are copied into the stage only.
import { spawnSync } from "node:child_process";
import { existsSync, rmSync, cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, basename, dirname, resolve } from "node:path";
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

/** Checkout and stage paths; `dir` (the --pixelfx flag) or PIXELFX_DIR replaces the checkout only. */
export function pixelfxPaths(env = process.env, dir) {
  const root = dir || env.PIXELFX_DIR || join(dataRoot(env), "Roblox-MCP", "pixelfx", PIXELFX_SHA);
  return { root, stage: root + "-stage" };
}

function realGit(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.error ? String(r.error.message) : (r.stderr ?? "") };
}

function runGit(git, args, cwd) {
  const r = git(args, cwd);
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${String(r.stderr).trim() || "exit " + r.status}`);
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

/** Throws a usage error when pixelfx is not set up. */
export function assertReady({ root, stage }) {
  if (!existsSync(root) || !existsSync(join(stage, MARKER))) {
    throw usageError("pixelfx is not set up: run `node skills/pixel-fx/scripts/pixelfx-rbx.mjs setup`");
  }
}

/** Library category names: directories of src/fx not starting with `_`. */
export function libraryCategories(root) {
  const fx = join(root, "src", "fx");
  if (!existsSync(fx)) return [];
  return readdirSync(fx, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("_")).map((d) => d.name);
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

/** Loads a library id or a custom effect file through the stage's fxlib. */
export async function loadFx(paths, effect) {
  assertReady(paths);
  const fxDir = join(paths.stage, "src", "fx");
  let id, custom = false;
  if (effect.endsWith(".js") || (existsSync(effect) && statSync(effect).isFile())) {
    if (!existsSync(effect)) throw usageError(`custom effect file not found: ${effect}`);
    custom = true;
    id = customId(resolve(effect), libraryCategories(paths.root));
    const dest = join(fxDir, id.split("/")[0]);
    rmSync(dest, { recursive: true, force: true });
    cpSync(dirname(resolve(effect)), dest, { recursive: true });
  } else {
    id = effect;
    if (!existsSync(join(fxDir, ...id.split("/")) + ".js")) throw usageError(`unknown pixelfx effect ${id}: try the search command`);
  }
  const fxlib = await importFxlib(paths.stage);
  const fx = await fxlib.loadEffect(id, fxDir);
  const file = join(fxDir, ...id.split("/")) + ".js";
  const sourceText = readFileSync(file, "utf8");
  const sourceSha = createHash("sha256").update(sourceText).digest("hex");
  const body = isBodySource(sourceText, readIf(join(fxDir, id.split("/")[0], "_lib.js")));
  return { fxlib, fx, id, custom, sourceText, sourceSha, body };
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
      const hay = [id, m.name, m.desc ?? m.description, ...(m.tags ?? [])].join(" ").toLowerCase();
      if (!want.every((w) => hay.includes(w))) continue;
      out.push({
        id, name: m.name, desc: m.desc ?? m.description, loop: Boolean(m.loop), size: [...m.size], frames: Math.round(m.duration * m.fps) + (m.loop ? 0 : 1), fps: m.fps,
        body: isBodySource(readFileSync(join(fxDir, cat, f), "utf8"), libText), flipbook: flipbookHint(m.size),
      });
    }
  }
  return out;
}
