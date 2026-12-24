import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pixelfxPaths, loadFx, searchEffects, libraryCategories } from "../../../skills/pixel-fx/scripts/lib/pixelfx.mjs";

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

const CLI = fileURLToPath(new URL("../../../skills/pixel-fx/scripts/pixelfx-rbx.mjs", import.meta.url));
const RING = fileURLToPath(new URL("../fixtures/pixel-fx/effects/testfx/ring.js", import.meta.url));
const tmpRoot = mkdtempSync(join(tmpdir(), "pixelfx-cli-"));
const tmpGame = join(tmpRoot, "with space");
mkdirSync(tmpGame, { recursive: true });
const manifestPath = join(tmpGame, "art", "pixel-fx", "manifest.json");
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: tmpGame, encoding: "utf8" });
const escapeRe = (s) => [...s].map((c) => (/[A-Za-z0-9_]/.test(c) ? c : String.fromCharCode(92) + c)).join("");
const CUSTOM_CATEGORIES = ["testfx", "testbad", "alpha", "beta"]; // copied into the user's real stage by these tests
after(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
  if (!ready) return;
  const library = libraryCategories(paths.root);
  for (const cat of CUSTOM_CATEGORIES) if (!library.includes(cat)) rmSync(join(paths.stage, "src", "fx", cat), { recursive: true, force: true });
});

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
  assert.match(r.stderr, /CoinSpin.*run record with --compose-manifest/);
});
test("cli: a one-shot that ends on a held pose exports as a flipbook of exactly N cells", opts, () => {
  const r = run(["export", "spawn/coin-drop", "--target", "flipbook"]);
  assert.equal(r.status, 0, r.stderr);
  const a = JSON.parse(readFileSync(manifestPath, "utf8")).assets.CoinDrop;
  assert.equal(a.geometry.cells, 4); assert.equal(a.loss.cells, 4); assert.equal(a.recipe.oneShot, true);
});
test("cli: --allow-soft marks softness from the built sheet, not the plan", opts, () => {
  const r = run(["export", "impacts/ground-slam", "--target", "flipbook", "--allow-soft"]);
  assert.equal(r.status, 0, r.stderr);
  const a = JSON.parse(readFileSync(manifestPath, "utf8")).assets.GroundSlam;
  assert.ok(a.geometry.k >= 2, `k ${a.geometry.k}`); assert.equal(a.loss.soft, false); assert.equal(a.loss.k, a.geometry.k);
  assert.doesNotMatch(r.stderr, /soft flipbook/);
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
  assert.equal(run(["new", "art/pixel-fx/effects/testfx/ember.js"]).status, 0); // a trailing .js is the file, not part of the name
  assert.ok(existsSync(join(tmpGame, "art", "pixel-fx", "effects", "testfx", "ember.js")));
  assert.ok(!existsSync(join(tmpGame, "art", "pixel-fx", "effects", "testfx", "ember.js.js")));
});
test("cli: custom effect errors", opts, () => {
  const bad = join(tmpGame, "art", "pixel-fx", "effects", "testbad");
  mkdirSync(bad, { recursive: true }); writeFileSync(join(bad, "bad.js"), "export const meta = { size: [8, 8] };\nexport function draw( {\n");
  for (const [args, re] of [
    [["export", "nope/missing.js", "--target", "sprite"], /not found/],
    [["export", "art/pixel-fx/effects/impacts/x.js", "--target", "sprite"], /library category/],
    [["export", "art/pixel-fx/effects/testbad/bad.js", "--target", "sprite"], /bad\.js:\d+: SyntaxError/],
    [["export", "testfx/ring", "--target", "sprite"], /unknown pixelfx effect testfx\/ring/], // a custom category staged earlier is not a library id
    [["export", "impacts/_lib", "--target", "sprite"], /unknown pixelfx effect/],
  ]) {
    const r = run(args); assert.equal(r.status, 2, r.stderr); assert.match(r.stderr, re); assert.doesNotMatch(r.stderr, /\n\s+at /);
    assert.equal(r.stderr.trim().split("\n").length, 1, r.stderr);
  }
});
test("cli: bad flags", opts, () => {
  for (const [extra, re] of [[["--palette", "red"], /palette/], [["--palette", "#12,#fff"], /#rgb or #rrggbb/], [["--opts", "{"], /JSON/], [["--opts", "[1]"], /JSON object/], [["--name", "9x"], /Luau identifier/], [["--name", "end"], /Luau keyword/], [["--frames", "9"], /4, 16 or 64/]]) {
    const r = run(["export", "impacts/crit-hit", "--target", "flipbook", ...extra]); assert.equal(r.status, 2); assert.match(r.stderr, re);
  }
  const short = run(["preview", "impacts/crit-hit", "--palette", "#102,#fff"]); // #rgb, as pixelfx's own hex() takes
  assert.equal(short.status, 0, short.stderr);
  const side = run(["calibrate", "--side", "300"]);
  assert.equal(side.status, 2); assert.match(side.stderr, /256, 512 or 1024/);
});
test("cli: find lists a hit with its body flag", opts, () => {
  const r = run(["find", "frozen"]);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^status\/frozen\s+\S+\s+\d+x\d+\s+\d+@\d+\s+body\b/m);
});
test("cli: record refuses a scaled served size", opts, () => {
  const r = run(["record", "--name", "CritHit", "--page", "1", "--decal", "1", "--image", "2", "--served", "1x1"]);
  assert.equal(r.status, 1); assert.match(r.stderr, /scaled/);
});
test("cli: re-export after record", opts, () => {
  const page = JSON.parse(readFileSync(manifestPath, "utf8")).assets.CritHit.pages[0], luau = join(tmpGame, "art", "pixel-fx", "PixelFxSheets.luau");
  assert.equal(run(["record", "--name", "CritHit", "--page", "1", "--decal", "901", "--image", "902", "--served", `${page.width}x${page.height}`]).status, 0);
  assert.match(readFileSync(luau, "utf8"), /"rbxassetid:\/\/902"/);
  assert.equal(run(["export", "impacts/crit-hit", "--target", "sprite", "--palette", "#000000,#ffffff"]).status, 0);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).assets.CritHit.stale, true);
  const src = readFileSync(luau, "utf8"); assert.doesNotMatch(src, /902/); assert.match(src, /CritHit = \{\s*images = \{ "" \}/);
});
test("cli: record fills the compose hand-off; unmeasured pages stay reported", opts, () => {
  const compose = join(tmpGame, "art", "vfx", "manifest.json");
  const rec = run(["record", "--name", "CoinSpin", "--page", "1", "--decal", "905", "--image", "906", "--compose-manifest", compose]);
  assert.equal(rec.status, 0, rec.stderr);
  assert.deepEqual(JSON.parse(readFileSync(compose, "utf8")).textures.CoinSpin, { id: "rbxassetid://906" });
  assert.match(rec.stderr, /CoinSpin page 1: served size not verified; measure it and run record --served/);
  const ex = run(["export", "impacts/crit-hit", "--target", "sprite", "--palette", "#000000,#ffffff"]);
  assert.equal(ex.status, 0, ex.stderr); assert.match(ex.stderr, /CoinSpin page 1: served size not verified/);
});
test("cli: a bad compose manifest stops export and record before anything is written", opts, () => {
  const broken = join(tmpGame, "art", "vfx", "broken.json"), pack = join(tmpGame, "art", "vfx", "pack.json");
  writeFileSync(broken, '{"schema": "gaxia.vfx'); writeFileSync(pack, JSON.stringify({ textures: [{ role: "spark", id: "rbxassetid://1" }] }));
  const luau = join(tmpGame, "art", "pixel-fx", "PixelFxSheets.luau");
  const before = [readFileSync(manifestPath, "utf8"), readFileSync(luau, "utf8")];
  for (const [file, re] of [[broken, /broken\.json is not valid JSON/], [pack, /pack\.json has schema undefined, expected gaxia\.vfx\.manifest\/1/]]) {
    const ex = run(["export", "impacts/crit-hit", "--target", "sprite", "--palette", "#fff,#000", "--compose-manifest", file]);
    assert.equal(ex.status, 2, ex.stderr); assert.match(ex.stderr, re);
    const rec = run(["record", "--name", "CritHit", "--page", "1", "--decal", "907", "--image", "908", "--compose-manifest", file]);
    assert.equal(rec.status, 2, rec.stderr); assert.match(rec.stderr, re);
  }
  assert.deepEqual([readFileSync(manifestPath, "utf8"), readFileSync(luau, "utf8")], before);
  assert.equal(readFileSync(pack, "utf8"), JSON.stringify({ textures: [{ role: "spark", id: "rbxassetid://1" }] }));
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

const runAsync = (args, cwd, onClose) => new Promise((done) => {
  const child = spawn(process.execPath, [CLI, ...args], { cwd });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d; });
  child.on("close", (status) => { onClose?.(); done({ status, stderr }); });
});

test("cli: a stage command waits for a held stage lock", opts, async () => {
  // Hold the real stage lock as this (live) test process, as another run would. `find` alone takes about 1 s,
  // so a CLI that skipped the lock would exit well before the lock is released.
  const lock = paths.stage + ".lock", HOLD_MS = 3000;
  assert.ok(!existsSync(lock), "no run holds the stage lock before the test");
  mkdirSync(lock, { recursive: true });
  const owner = JSON.stringify({ pid: process.pid, started: Date.now(), command: "test" });
  writeFileSync(join(lock, "owner.json"), owner);
  let exited = false;
  const begin = Date.now();
  try {
    const pending = runAsync(["find", "frozen"], tmpGame, () => { exited = true; });
    await new Promise((done) => setTimeout(done, HOLD_MS));
    assert.equal(exited, false, "the CLI ran while another run held the stage lock");
    assert.equal(readFileSync(join(lock, "owner.json"), "utf8"), owner, "the CLI left a live holder's lock alone");
    rmSync(lock, { recursive: true, force: true });
    const r = await pending;
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Date.now() - begin >= HOLD_MS);
    assert.ok(!existsSync(lock), "the CLI released the lock it took");
  } finally {
    const ours = existsSync(join(lock, "owner.json")) && readFileSync(join(lock, "owner.json"), "utf8") === owner;
    if (ours) rmSync(lock, { recursive: true, force: true }); // a failed assertion must not leave the lock held
  }
});

test("cli: two exports at once take turns on the stage, each with its own custom effect", opts, async () => {
  const games = ["alpha", "beta"].map((cat) => {
    const game = join(tmpRoot, `game-${cat}`), dir = join(game, "art", "pixel-fx", "effects", cat);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "ring.js"), readFileSync(RING, "utf8") + `// ${cat}\n`); // its own sha
    return { cat, game, file: join(dir, "ring.js") };
  });
  const results = await Promise.all(games.map((g) => runAsync(["export", `art/pixel-fx/effects/${g.cat}/ring.js`, "--target", "sprite"], g.game)));
  for (const [i, g] of games.entries()) {
    assert.equal(results[i].status, 0, `${g.cat}: ${results[i].stderr}`);
    const src = JSON.parse(readFileSync(join(g.game, "art", "pixel-fx", "manifest.json"), "utf8")).assets.Ring.source;
    assert.equal(src.effect, `${g.cat}/ring`); assert.equal(src.file, `art/pixel-fx/effects/${g.cat}/ring.js`);
    assert.equal(src.sha256, createHash("sha256").update(readFileSync(g.file, "utf8")).digest("hex"));
  }
  assert.ok(!existsSync(paths.stage + ".lock"), "the stage lock is released");
});

test("cli: export refuses a page file another asset owns and writes nothing", opts, () => {
  const sheet = join(tmpGame, "art", "pixel-fx", "sheets", "CritHit.png");
  assert.equal(run(["export", "impacts/crit-hit", "--target", "sprite", "--name", "CritHit"]).status, 0);
  const before = [readFileSync(sheet), readFileSync(manifestPath)];
  const r = run(["export", "impacts/crit-hit", "--target", "sprite", "--name", "crithit"]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /crithit\.png is already a page of asset CritHit; pass another --name/);
  assert.deepEqual([readFileSync(sheet), readFileSync(manifestPath)], before);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).assets.crithit, undefined);
});
