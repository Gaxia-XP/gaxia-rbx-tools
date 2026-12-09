#!/usr/bin/env node
// pixelfx-rbx: turns pixelfx effects into Roblox sprite sheets and particle flipbooks.
// Thin front end: parse, validate, call scripts/lib, print. Exit 0 ok, 1 refused or failed, 2 usage.
import { parseArgs } from "node:util";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { pixelfxPaths, setup, assertReady, loadFx, searchEffects, libraryCategories, customId, PIXELFX_SHA } from "./lib/pixelfx.mjs";
import { flipbookPlan, MAX_SIDE } from "./lib/layout.mjs";
import { prepareFrames, buildSprite, buildFlipbook, calibrationSheet, encodePage } from "./lib/sheets.mjs";
import { readManifest, writeManifest, upsertAsset, recordUpload, writeComposeManifest, defaultName, checkName } from "./lib/manifest.mjs";
import { sheetsModule } from "./lib/luau.mjs";

const OPTIONS = {
  pixelfx: { type: "string" }, manifest: { type: "string" }, luau: { type: "string" }, out: { type: "string" },
  target: { type: "string" }, name: { type: "string" }, palette: { type: "string" }, opts: { type: "string" },
  fps: { type: "string" }, seed: { type: "string" }, frames: { type: "string" }, anchor: { type: "string" },
  "allow-body": { type: "boolean" }, "allow-soft": { type: "boolean" }, "compose-manifest": { type: "string" },
  gif: { type: "boolean" }, loop: { type: "boolean" },
  page: { type: "string" }, decal: { type: "string" }, image: { type: "string" }, served: { type: "string" },
  grid: { type: "string" }, side: { type: "string" },
};

function usage(message) {
  const err = new Error(message);
  err.usage = true;
  return err;
}

const round4 = (n) => Math.round(n * 10000) / 10000;
const sheetFile = (name, i, count) => (count === 1 ? `${name}.png` : `${name}_p${i + 1}.png`);

function intFlag(text, flag, { min = 0, max = Infinity } = {}) {
  const n = Number(text);
  if (text === undefined || !Number.isInteger(n) || n < min || n > max) throw usage(`${flag} must be a whole number${min > 0 ? " of at least " + min : ""}${max < Infinity ? " up to " + max : ""}`);
  return n;
}

function writeFile(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  console.log(file);
}

function warn(message) {
  console.error(`warning: ${message}`);
}

/** Validates the effect-shaping flags (before any render). */
function renderFlags(v) {
  let palette;
  if (v.palette !== undefined) {
    palette = v.palette.split(",").map((c) => c.trim());
    if (palette.length < 2 || !palette.every((c) => /^#[0-9a-fA-F]{6}$/.test(c))) throw usage("--palette needs 2 or more hex colours like #1b1b3a,#ffffff, dark to bright");
  }
  let extra = {};
  if (v.opts !== undefined) {
    try { extra = JSON.parse(v.opts); } catch (e) { throw usage(`--opts is not valid JSON: ${e.message}`); }
    if (extra === null || typeof extra !== "object" || Array.isArray(extra)) throw usage("--opts must be a JSON object");
  }
  const fps = v.fps === undefined ? undefined : Number(v.fps);
  if (fps !== undefined && !(fps > 0)) throw usage("--fps must be a positive number");
  const seed = v.seed === undefined ? undefined : intFlag(v.seed, "--seed");
  return { overrides: { ...extra, ...(palette ? { palette } : {}) }, fps, seed };
}

function paths(v) {
  return pixelfxPaths(process.env, v.pixelfx ? resolve(v.pixelfx) : undefined);
}

/** The effect's options with the flag overrides on top, and the seed (also written into the options). */
function optionsFor(fx, flags) {
  const options = { ...fx.meta.options, ...flags.overrides };
  const seed = flags.seed ?? options.seed;
  if (seed !== undefined) options.seed = seed;
  return { options, seed };
}

async function cmdSetup(v) {
  const r = setup(paths(v));
  console.log(`pixelfx: ${r.root}\nstage: ${r.stage}\nffmpeg: ${r.ffmpeg ? "found" : "not found (previews are PNG only)"}`);
}

async function cmdFind(v, pos) {
  for (const h of await searchEffects(paths(v), pos)) {
    console.log([h.id, h.loop ? "loop" : "once", `${h.size[0]}x${h.size[1]}`, `${h.frames}@${h.fps}`, h.body ? "body" : "-", `flipbook:${h.flipbook}`, h.desc].join("  "));
  }
}

async function cmdPreview(v, pos) {
  if (!pos[0]) throw usage("preview needs an effect");
  const flags = renderFlags(v);
  const loaded = await loadFx(paths(v), pos[0]);
  const { fx, fxlib } = loaded;
  const { options, seed } = optionsFor(fx, flags);
  const render = fxlib.renderFrames(fx, { fps: flags.fps ?? fx.meta.fps, seed, options });
  const out = resolve(v.out ?? "art/pixel-fx/preview"), name = defaultName(pos[0]);
  console.log(fxlib.save(join(out, `${name}.contact.png`), fxlib.contactSheet(fx, render, {})));
  if (v.gif) {
    const file = join(out, `${name}.gif`);
    if (fxlib.writeVideo(file, render, 3)) console.log(file);
    else console.log("note: ffmpeg is not installed, so no GIF was written");
  }
}

async function cmdExport(v, pos) {
  if (!pos[0]) throw usage("export needs an effect");
  if (!["sprite", "flipbook", "both"].includes(v.target)) throw usage("--target must be sprite, flipbook or both");
  const flags = renderFlags(v);
  const name = checkName(v.name ?? defaultName(pos[0]));
  const frames = v.frames === undefined ? undefined : Number(v.frames);
  if (frames !== undefined && ![4, 16, 64].includes(frames)) throw usage("--frames must be 4, 16 or 64");
  if (v.anchor !== undefined && !["pivot", "center"].includes(v.anchor)) throw usage("--anchor must be pivot or center");

  const manifestPath = resolve(v.manifest ?? "art/pixel-fx/manifest.json");
  let manifest = readManifest(manifestPath);
  const wanted = [];
  if (v.target !== "flipbook") wanted.push([name, "sprite"]);
  if (v.target !== "sprite") wanted.push([v.target === "both" ? `${name}Flipbook` : name, "flipbook"]);
  for (const [n, t] of wanted) {
    const old = manifest.assets[n];
    if (old && old.target !== t) throw usage(`name ${n} is already a ${old.target} asset; pass --name`);
  }

  const loaded = await loadFx(paths(v), pos[0]);
  const { fx, id } = loaded, meta = fx.meta;
  if (loaded.body && !v["allow-body"]) throw new Error(`${id} paints pixelfx's stock character into its frames; pass --allow-body to keep it`);
  const { options, seed } = optionsFor(fx, flags);
  const renderAt = (rate) => loaded.fxlib.renderFrames(fx, { fps: rate, seed, bg: "none", options });
  const fps = flags.fps ?? meta.fps;
  const natural = renderAt(fps);
  const loop = Boolean(meta.loop);

  const luauPath = resolve(v.luau ?? "art/pixel-fx/PixelFxSheets.luau");
  const out = resolve(v.out ?? "art/pixel-fx/sheets");
  const pending = [];
  const source = (usedFps) => ({
    effect: id, ...(loaded.custom ? { file: pos[0].replace(/\\/g, "/"), sha256: loaded.sourceSha } : {}),
    pixelfx: PIXELFX_SHA, options: flags.overrides, seed: seed ?? null, fps: usedFps,
  });
  const add = (asset) => {
    const r = upsertAsset(manifest, asset);
    manifest = r.manifest;
    if (r.stale) warn(`${asset.name}: its sheet changed after upload, so the upload ids were cleared; upload the new page and run record`);
  };
  const writePages = (pages, base) => pages.map((page, i) => {
    const enc = encodePage(page), file = sheetFile(base, i, pages.length);
    pending.push({ file: join(out, file), png: enc.png });
    return { file, sha256: enc.sha256, width: page.w, height: page.h };
  });

  if (v.target !== "flipbook") {
    const prep = prepareFrames(natural, { loop, origin: meta.origin, anchor: v.anchor ?? "pivot" });
    const sprite = buildSprite(prep, { fps: natural.fps, loop });
    sprite.warnings.forEach(warn);
    add({ name, target: "sprite", source: source(natural.fps), geometry: sprite.geometry, pages: writePages(sprite.pages, name) });
  }

  if (v.target !== "sprite") {
    const flipName = v.target === "both" ? `${name}Flipbook` : name;
    checkName(flipName);
    const first = prepareFrames(natural, { loop, origin: meta.origin, anchor: v.anchor ?? "center" });
    const plan = flipbookPlan({ w: first.w, h: first.h, duration: meta.duration, loop, naturalFrames: natural.n, frames, allowSoft: Boolean(v["allow-soft"]) });
    plan.warnings.forEach(warn);
    if (plan.soft) warn(`${flipName}: soft flipbook (1 art pixel is 1 texel, so Roblox will filter it)`);
    const prep = prepareFrames(renderAt(plan.fps), { loop, origin: meta.origin, anchor: v.anchor ?? "center" });
    if (prep.frames.length !== plan.cells) throw new Error(`flipbook re-render gave ${prep.frames.length} frames but the plan has ${plan.cells} cells`);
    const book = buildFlipbook(prep, plan), g = book.geometry;
    const recipe = { oneShot: !loop, fps: plan.framerate, startRandom: loop, size: round4((g.cellPx / g.k) * manifest.pxStuds / 2), lifetime: meta.duration };
    add({
      name: flipName, target: "flipbook", source: source(natural.fps), geometry: g, pages: writePages([book.page], flipName), recipe,
      loss: { naturalFrames: natural.n, cells: plan.cells, k: g.k, soft: plan.soft },
    });
  }

  for (const p of pending) writeFile(p.file, p.png);
  writeManifest(manifestPath, manifest);
  console.log(manifestPath);
  writeFile(luauPath, sheetsModule(manifest));
  if (v["compose-manifest"]) {
    const composePath = resolve(v["compose-manifest"]);
    writeComposeManifest(composePath, manifest).forEach(warn);
    console.log(composePath);
  }
  console.log("next: upload each page with `asset upload` after the owner's OK, then `record`");
}

async function cmdNew(v, pos) {
  if (!pos[0]) throw usage("new needs <dir>/<category>/<name>");
  const p = paths(v);
  assertReady(p);
  const dest = resolve(`${pos[0]}.js`);
  const id = customId(dest, libraryCategories(p.root));
  if (existsSync(dest)) throw usage(`${dest} already exists`);
  const staged = join(p.stage, "src", "fx", ...id.split("/")) + ".js";
  rmSync(staged, { force: true });
  const r = spawnSync(process.execPath, [join("tools", "new.mjs"), id, ...(v.loop ? ["--loop"] : [])], { cwd: p.stage, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`pixelfx new failed: ${String(r.stderr).trim().split("\n")[0]}`);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(staged, dest);
  rmSync(staged, { force: true });
  console.log(dest);
}

async function cmdCheck(v, pos) {
  if (!pos[0]) throw usage("check needs an effect");
  const p = paths(v);
  const { id } = await loadFx(p, pos[0]);
  const r = spawnSync(process.execPath, [join("tools", "check.mjs"), id], { cwd: p.stage, stdio: "inherit" });
  process.exitCode = r.status ?? 1;
}

async function cmdRecord(v) {
  if (!v.name) throw usage("record needs --name");
  const page = intFlag(v.page, "--page", { min: 1 }), decalId = intFlag(v.decal, "--decal", { min: 1 }), imageId = intFlag(v.image, "--image", { min: 1 });
  let served = null;
  if (v.served !== undefined) {
    const m = /^(\d+)x(\d+)$/.exec(v.served);
    if (!m) throw usage("--served must look like 1024x1024");
    served = [Number(m[1]), Number(m[2])];
  }
  const manifestPath = resolve(v.manifest ?? "art/pixel-fx/manifest.json");
  const manifest = recordUpload(readManifest(manifestPath), { name: v.name, page, decalId, imageId, served });
  writeManifest(manifestPath, manifest);
  console.log(manifestPath);
  writeFile(resolve(v.luau ?? "art/pixel-fx/PixelFxSheets.luau"), sheetsModule(manifest));
  if (v["compose-manifest"]) {
    const composePath = resolve(v["compose-manifest"]);
    writeComposeManifest(composePath, manifest).forEach(warn);
    console.log(composePath);
  }
}

async function cmdCalibrate(v) {
  const grid = v.grid === undefined ? 4 : Number(v.grid), side = v.side === undefined ? 512 : Number(v.side);
  if (![2, 4, 8].includes(grid)) throw usage("--grid must be 2, 4 or 8");
  if (!Number.isInteger(side) || side < grid || side > MAX_SIDE) throw usage(`--side must be a whole number up to ${MAX_SIDE}`);
  writeFile(join(resolve(v.out ?? "art/pixel-fx/sheets"), `Calibrate${grid}x${grid}.png`), encodePage(calibrationSheet(grid, side)).png);
}

const COMMANDS = { setup: cmdSetup, find: cmdFind, preview: cmdPreview, export: cmdExport, new: cmdNew, check: cmdCheck, record: cmdRecord, calibrate: cmdCalibrate };

async function main() {
  const { values, positionals } = parseArgs({ args: process.argv.slice(2), options: OPTIONS, allowPositionals: true });
  const [command, ...rest] = positionals;
  const run = COMMANDS[command];
  if (!run) throw usage(`usage: pixelfx-rbx <${Object.keys(COMMANDS).join("|")}> [flags]`);
  await run(values, rest);
}

main().catch((err) => {
  console.error(err.message);
  if (process.env.PIXELFX_DEBUG === "1") console.error(err.stack);
  process.exitCode = err.usage || String(err.code).startsWith("ERR_PARSE_ARGS") ? 2 : 1;
});
