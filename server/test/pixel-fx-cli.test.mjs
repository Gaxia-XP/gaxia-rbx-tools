import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, cpSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pixelfxPaths, loadFx, searchEffects } from "../../skills/pixel-fx/scripts/lib/pixelfx.mjs";

const paths = pixelfxPaths();
const ready = existsSync(paths.root);
const opts = { skip: !ready && "no pixelfx checkout; run setup" };

test("loadFx loads a library effect", opts, async () => {
  const r = await loadFx(paths, "impacts/crit-hit");
  assert.deepEqual([...r.fx.meta.size], [216, 136]);
  assert.equal(r.custom, false); assert.equal(r.id, "impacts/crit-hit"); assert.equal(r.body, false);
});
test("searchEffects finds frozen with a body", opts, async () => {
  const hits = await searchEffects(paths, ["frozen"]);
  assert.equal(hits.find((h) => h.id === "status/frozen")?.body, true);
  const crit = await searchEffects(paths, ["crit-hit"]);
  assert.equal(crit.find((h) => h.id === "impacts/crit-hit")?.body, false);
  assert.equal(crit.find((h) => h.id === "impacts/crit-hit")?.frames, 28);
});
test("every status effect needs a body; library-wide count", opts, async () => {
  const all = await searchEffects(paths, []);
  const status = all.filter((h) => h.id.startsWith("status/"));
  assert.ok(status.length > 0); assert.ok(status.every((h) => h.body));
  console.log(`body effects: ${all.filter((h) => h.body).length} of ${all.length}`);
});
test("unknown library id is a usage error", opts, async () => {
  await assert.rejects(() => loadFx(paths, "impacts/nope"), (e) => e.usage === true);
});

// ---- the pixelfx-rbx CLI (run in file order; the tests share one game folder) ----

const CLI = fileURLToPath(new URL("../../skills/pixel-fx/scripts/pixelfx-rbx.mjs", import.meta.url));
const RING = fileURLToPath(new URL("./fixtures/pixel-fx/effects/testfx/ring.js", import.meta.url));
const tmpGame = join(mkdtempSync(join(tmpdir(), "pixelfx-cli-")), "with space");
mkdirSync(tmpGame, { recursive: true });
const manifestPath = join(tmpGame, "art", "pixel-fx", "manifest.json");
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: tmpGame, encoding: "utf8" });
const escapeRe = (s) => [...s].map((c) => (/[A-Za-z0-9_]/.test(c) ? c : String.fromCharCode(92) + c)).join("");

test("cli: export crit-hit sprite", opts, () => {
  const r = run(["export", "impacts/crit-hit", "--target", "sprite"]);
  assert.equal(r.status, 0, r.stderr);
  const m = JSON.parse(readFileSync(manifestPath, "utf8")), a = m.assets.CritHit;
  assert.equal(a.geometry.frames, 27); assert.ok(a.pages.every((p) => p.width <= 1024 && p.height <= 1024));
  assert.match(readFileSync(join(tmpGame, "art/pixel-fx/PixelFxSheets.luau"), "utf8"), /CritHit = \{/);
  assert.match(r.stdout, new RegExp(escapeRe(join(tmpGame, "art", "pixel-fx", "sheets", "CritHit.png"))));
});
test("cli: export coin-spin flipbook, recoloured, with the compose hand-off", opts, () => {
  const compose = join(tmpGame, "art", "vfx", "manifest.json");
  const r = run(["export", "pickups/coin-spin", "--target", "flipbook", "--palette", "#1b1b3a,#3c3c8f,#6a6ae0,#a0a0ff,#ffffff", "--compose-manifest", compose]);
  assert.equal(r.status, 0, r.stderr);
  const a = JSON.parse(readFileSync(manifestPath, "utf8")).assets.CoinSpin;
  assert.ok([256, 512, 1024].includes(a.pages[0].width) && a.pages[0].width === a.pages[0].height);
  assert.ok([4, 16, 64].includes(a.geometry.cells) && a.geometry.k >= 2); assert.equal(a.recipe.oneShot, false);
  assert.equal(JSON.parse(readFileSync(compose, "utf8")).schema, "gaxia.vfx.manifest/1"); assert.match(r.stdout + r.stderr, /CoinSpin.*no image id/);
});
test("cli: body effect refused without --allow-body", opts, () => {
  const r = run(["export", "status/frozen", "--target", "sprite"]);
  assert.equal(r.status, 1); assert.match(r.stderr, /--allow-body/);
  assert.equal(run(["export", "status/frozen", "--target", "sprite", "--allow-body"]).status, 0);
});
test("cli: custom effect through the stage, check, and new", opts, () => {
  const dir = join(tmpGame, "art", "pixel-fx", "effects", "testfx");
  mkdirSync(dir, { recursive: true }); cpSync(RING, join(dir, "ring.js"));
  assert.equal(run(["export", "art/pixel-fx/effects/testfx/ring.js", "--target", "both"]).status, 0);
  const assets = JSON.parse(readFileSync(manifestPath, "utf8")).assets;
  assert.equal(assets.Ring.target, "sprite"); assert.equal(assets.RingFlipbook.target, "flipbook");
  assert.equal(run(["check", "art/pixel-fx/effects/testfx/ring.js"]).status, 0);
  assert.equal(run(["new", "art/pixel-fx/effects/testfx/spark"]).status, 0);
  assert.ok(existsSync(join(tmpGame, "art", "pixel-fx", "effects", "testfx", "spark.js")));
  assert.equal(run(["new", "art/pixel-fx/effects/testfx/spark"]).status, 2); // refuses to overwrite
  assert.equal(run(["new", "art/pixel-fx/effects/impacts/x"]).status, 2); // library category
});
test("cli: custom effect errors", opts, () => {
  for (const [args, re] of [[["export", "nope/missing.js", "--target", "sprite"], /not found/], [["export", "art/pixel-fx/effects/impacts/x.js", "--target", "sprite"], /library category/]]) {
    const r = run(args); assert.equal(r.status, 2); assert.match(r.stderr, re); assert.doesNotMatch(r.stderr, /\n\s+at /);
  }
});
test("cli: bad flags", opts, () => {
  for (const [extra, re] of [[["--palette", "red"], /palette/], [["--opts", "{"], /JSON/], [["--opts", "[1]"], /JSON object/], [["--name", "9x"], /Luau identifier/], [["--frames", "9"], /4, 16 or 64/]]) {
    const r = run(["export", "impacts/crit-hit", "--target", "flipbook", ...extra]); assert.equal(r.status, 2); assert.match(r.stderr, re);
  }
});
test("cli: find lists a hit with its body flag", opts, () => {
  const r = run(["find", "frozen"]);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^status\/frozen\s+\S+\s+\d+x\d+\s+\d+@\d+\s+body\b/m);
});
test("cli: record refuses a scaled served size", opts, () => {
  assert.equal(run(["record", "--name", "CritHit", "--page", "1", "--decal", "1", "--image", "2", "--served", "1x1"]).status, 1);
});
test("cli: re-export after record", opts, () => {
  const page = JSON.parse(readFileSync(manifestPath, "utf8")).assets.CritHit.pages[0], luau = join(tmpGame, "art", "pixel-fx", "PixelFxSheets.luau");
  assert.equal(run(["record", "--name", "CritHit", "--page", "1", "--decal", "901", "--image", "902", "--served", `${page.width}x${page.height}`]).status, 0);
  assert.match(readFileSync(luau, "utf8"), /"rbxassetid:\/\/902"/);
  assert.equal(run(["export", "impacts/crit-hit", "--target", "sprite", "--palette", "#000000,#ffffff"]).status, 0);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).assets.CritHit.stale, true);
  const src = readFileSync(luau, "utf8"); assert.doesNotMatch(src, /902/); assert.match(src, /CritHit = \{\s*images = \{ "" \}/);
});
test("cli: calibrate writes the sheet", opts, () => {
  const r = run(["calibrate", "--grid", "4", "--side", "512"]);
  assert.equal(r.status, 0, r.stderr); assert.ok(existsSync(join(tmpGame, "art", "pixel-fx", "sheets", "Calibrate4x4.png")));
});

test("cli: a refused export leaves the sheets and manifest alone", opts, () => {
  const sheet = join(tmpGame, "art", "pixel-fx", "sheets", "CritHit.png");
  const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
  assert.equal(run(["export", "impacts/crit-hit", "--target", "sprite"]).status, 0);
  const before = sha(sheet);
  const r = run(["export", "impacts/crit-hit", "--target", "flipbook"]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /already a sprite asset/);
  assert.equal(sha(sheet), before);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).assets.CritHit.pages[0].sha256, before);
});
