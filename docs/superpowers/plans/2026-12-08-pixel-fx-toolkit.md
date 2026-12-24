# pixel-fx Toolkit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `pixel-fx` skill whose Node CLI turns any pixelfx effect (library or custom) into Roblox-ready sprite sheets and particle flipbooks, plus the Luau modules that play them.

**Architecture:** Pure ES modules in `skills/pixel-fx/scripts/lib/` do the maths and pixels (layout, trim, upscale, bleed, sheets, manifest, Luau codegen); a loader imports pixelfx from a pinned, fetched checkout through a disposable stage copy; `scripts/pixelfx-rbx.mjs` wires them into commands. Two `--!strict` Luau modules ship in `skills/pixel-fx/runtime/`. No MCP tool, plugin or version change.

**Tech Stack:** Node ≥ 18 (`node:` built-ins only, `node:test`), `server/lib/png.mjs` (`encodePng`, `imageSize`, `Canvas`), pixelfx 5294518 (`tools/lib/fxlib.mjs`), Luau (`luau`, `luau-compile`, `luau-lsp`), git, optional ffmpeg.

**Spec:** `docs/superpowers/specs/2026-12-08-pixel-fx-toolkit-design.md` (approved by the owner 2026-12-08). Read it with this plan; where they differ, "Spec corrections" below wins.

## Global Constraints

- pixelfx pin: `https://github.com/patch-gg/pixelfx`, commit `5294518ce7c72e48b6100a744596e0acf57f2826`, MIT © 2026 Patch and Hugo Duprez; NOTICE credits Sprite Fusion and Hollow Crown.
- Default checkout `<dataRoot>/Roblox-MCP/pixelfx/<sha>`, stage `<dataRoot>/Roblox-MCP/pixelfx/<sha>-stage`; `dataRoot` = `LOCALAPPDATA`, else `USERPROFILE/AppData/Local`, else `HOME/.local/share` (same as `server/lib/luau-typecheck.mjs` `dataRoot`). `--pixelfx <dir>` / `PIXELFX_DIR` override the checkout only. Keep the `Roblox-MCP` folder name and `ROBLOX_MCP_*` env names (the rename does not touch them).
- Never run pixelfx's `serve.mjs`, `build-gallery.mjs`, `index.mjs`, any npm/npx command, or its Patch publishing step (`curl … | sh`, `irm … | iex`). Never write inside the pinned checkout. Never call fxlib's `spriteSheet` (premultiplies alpha).
- Never upload without the owner's OK for that upload. No push, PR, merge, release, plugin re-sync or `gh repo rename`. Commits are local on `feat/pixel-fx` and only when the owner has allowed them for this run.
- Max texture side 1024. Sprite: 1 art px = 1 image px, straight alpha. Flipbook: square 256/512/1024, Grid2x2/4x4/8x8, nearest-neighbour ×k, k ≤ 8, crisp floor k ≥ 2 (`--allow-soft` permits k = 1, marked `soft`), `FlipbookBlendFrames` false, framerate ≤ 30.
- `pxStuds` default 0.145. Manifest schema `gaxia.pixelfx.manifest/1` at `art/pixel-fx/manifest.json`; compose hand-off schema `gaxia.vfx.manifest/1` (`{"schema","textures":{role:{"id":"rbxassetid://N"}},"meshes":{}}`).
- Luau follows `skills/scripting/SKILL.md` §3: `--!strict`, typed, file header, `---` doc comments, `const`-style upper-case constants, sized tables, one shared Heartbeat loop (RenderStepped is for the camera only), cleanup on destroy.
- Every `.luau` and ```` ```luau ```` block under `skills/` must compile and (if `--!strict`) type-check, and give 0 findings in `data-lint`, `luau-lint`, `script-guard`; skill text must not trip `lures.test.mjs`.
- Files new here use the current plugin name (`roblox-mcp`); the rename session re-sweeps names after whichever branch merges second.
- Third-party credit: a `THIRD_PARTY_NOTICES.md` entry, and a first-line attribution in `references/authoring.md`.

## Spec corrections (the plan wins over the spec on these)

1. **One-shot re-timing (spec 5.4 step 4):** render at `fps = N / duration` for loops *and* one-shots. A one-shot then renders N + 1 frames (`round(duration·fps) + 1`); dropping the empty last one leaves exactly N cells, the last the fade-out. The spec's `(N − 1) / duration` leaves N − 1 cells.
2. **Heartbeat, not RenderStepped (spec 5.5):** `skills/scripting/SKILL.md` §3 keeps RenderStepped for the camera.
3. **`rectFor` returns numbers** `(page, offsetX, offsetY, sizeX, sizeY)`, not Vector2s, so the pure helpers run in the plain `luau` CLI test (as `plugin/pathfinder` does); the player builds the Vector2 only when the frame changes. `PixelSprite` touches no Roblox global at load time.
4. **Custom categories (spec 4):** a custom effect's category must not be a library category, and the whole custom category folder is copied into the stage, so `./_lib.js` and sibling imports work and a game's `_lib.js` can never overwrite a library one. Library helpers stay reachable as `../<libcat>/_lib.js`.
5. **One module graph:** library and custom effects both load through the stage's `tools/lib/fxlib.mjs`; the pinned checkout is only the stage's copy source.
6. Small additions the spec leaves open: a `calibrate` command (the acceptance-1 asset, reusable); `--target both` names the flipbook `<Name>Flipbook`; the generated module defaults to `art/pixel-fx/PixelFxSheets.luau` (`--luau <path>` to change); exit codes 0 ok, 1 refused or failed check, 2 usage error.
7. **Error kinds:** library code throws plain `Error`s. An error that means the caller asked wrongly gets `err.usage = true` (bad name, custom effect path or category, unknown effect, pixelfx not set up, wrong manifest schema); the CLI exits 2 for those and for its own flag checks, and 1 for every other `Error` (body refusal, crisp refusal, served-size mismatch, a failed `check`). Messages are one line; stacks only with `PIXELFX_DEBUG=1`.

## Review Focus

1. **Re-export after upload with changed pixels** (new palette, options, fps): the manifest marks the asset stale, and the generated Luau must carry `""` for that page, never the old image id; `PixelSprite.attach` must then fail with "not uploaded: upload it and run record". Tests: Task 4 (`sheetsModule: stale page has no id`), Task 6 (`cli: re-export after record`), Task 7 (`attach refuses empty image`).
2. **A custom effect in the wrong place:** not at `<…>/<cat>/<name>.js`, a library category name, a missing file, or a syntax error. Expect one clear line, exit 2, no stack trace. Tests: Task 5 (`customId` cases), Task 6 (`cli: custom effect errors`).
3. **Bad flags:** `--palette` that isn't comma-separated `#rgb`/`#rrggbb`, `--opts` that isn't a JSON object, a `--name` that isn't a Luau identifier or already belongs to the other target, `--frames` other than 4/16/64. Expect a usage error before rendering. Tests: Task 4 (`checkName`, `upsertAsset target clash`), Task 6 (`cli: bad flags`).
4. **pixelfx missing or at another commit:** first run without `setup`, `PIXELFX_DIR` pointing at a newer clone, a half-made stage. Expect "run setup" or "expected 5294518…, found …", and a stage that rebuilds itself when its marker differs. Tests: Task 5 (`setup with fake git`, `stage rebuilds on marker change`).
5. **Paths with spaces and a cwd that isn't the game root:** every child process gets an args array (no shell strings), and every command prints the absolute paths it wrote. Tests: Task 6 (`cli: out dir with spaces`).

---

## File map

```
skills/pixel-fx/
  SKILL.md                         Task 8
  references/carriers.md           Task 8 (plus acceptance notes from Tasks 3, 10)
  references/authoring.md          Task 8 (adapted from pixelfx skills/pixelfx/SKILL.md + docs/AUTHORING.md)
  scripts/pixelfx-rbx.mjs          Task 6  CLI entry
  scripts/lib/layout.mjs           Task 1  page and grid maths (numbers only)
  scripts/lib/pixels.mjs           Task 2  RGBA ops: union box, crop, pad, upscale, bleed
  scripts/lib/sheets.mjs           Task 2  frames → sprite pages / flipbook sheet / calibration sheet; PNG + sha256
  scripts/lib/manifest.mjs         Task 4  gaxia.pixelfx.manifest/1, names, upload records, compose hand-off
  scripts/lib/luau.mjs             Task 4  PixelFxSheets.luau codegen
  scripts/lib/pixelfx.mjs          Task 5  pin, paths, setup, stage, effect loading, body flag, search
  runtime/PixelSprite.luau         Task 7
  runtime/PixelFlipbook.luau       Task 7
  runtime/PixelFxSheets.example.luau  Task 4  golden codegen output (compiled + type-checked by skill-examples)
server/test/pixel-fx.test.mjs                 Tasks 1, 2, 4, 5 (offline unit tests, CI)
server/test/pixel-fx-cli.test.mjs             Tasks 5, 6 (integration; skips without a pixelfx checkout)
server/test/fixtures/pixel-fx/manifest.json   Task 4
server/test/fixtures/pixel-fx/effects/testfx/ring.js  Task 6 (our own tiny effect)
plugin/test/pixel-fx/sprite.test.luau         Task 7
plugin/test/run.mjs                           Task 7 (add "pixel-fx" to the plain-module test loop)
THIRD_PARTY_NOTICES.md, skills/audio-vfx/references/style-pixel.md, routing docs, READMEs, agents/roblox-fx.md, the spec   Task 8
```

All server tests import the skill modules as `../../skills/pixel-fx/scripts/lib/<file>.mjs`. Run unit tests with `cd server && node --test test/pixel-fx.test.mjs`.

---

### Task 1: Layout maths

**Files:**
- Create: `skills/pixel-fx/scripts/lib/layout.mjs`
- Test: `server/test/pixel-fx.test.mjs`

**Interfaces:**
- Produces:
  - `MAX_SIDE = 1024`, `SHEET_SIDES = [256, 512, 1024]`, `CELL_COUNTS = [4, 16, 64]`, `FRAMERATE_CAP = 30`
  - `spriteLayout(cellW: number, cellH: number, frames: number, maxSide = 1024) → { cols, rows, framesPerPage, pages, pageW, pageH, lastPageH, warnings: string[] }` (throws when a cell side > maxSide)
  - `gridScale(grid: number, side: number, maxSide = 1024) → number` = `min(8, floor((maxSide/grid − 2)/side))`
  - `flipbookPlan({ w, h, duration, loop, naturalFrames, frames?, allowSoft? }) → { grid, cells, k, sheet, cellPx, fps, framerate, soft, warnings: string[] }` (throws on no fit)

- [ ] **Step 1: Write the failing tests**

```js
import { spriteLayout, gridScale, flipbookPlan } from "../../skills/pixel-fx/scripts/lib/layout.mjs";

test("spriteLayout: crit-hit cells fit one page (obby's 1080x816 sheet overflowed)", () => {
  assert.deepEqual(spriteLayout(216, 136, 27), { cols: 4, rows: 7, framesPerPage: 27, pages: 1, pageW: 864, pageH: 952, lastPageH: 952, warnings: [] });
});
test("spriteLayout: ties on area go to the squarer page", () => {
  const l = spriteLayout(100, 50, 10);
  assert.equal(l.cols, 2); assert.equal(l.rows, 5);
});
test("spriteLayout: pages, last page height, warning above 4 pages", () => {
  const four = spriteLayout(100, 100, 360);
  assert.deepEqual([four.framesPerPage, four.pages, four.lastPageH, four.warnings.length], [100, 4, 600, 0]);
  const five = spriteLayout(100, 100, 401);
  assert.equal(five.pages, 5); assert.match(five.warnings[0], /5 pages.*--fps/);
});
test("spriteLayout: a cell over 1024 throws", () => assert.throws(() => spriteLayout(1100, 50, 3), /over 1024/));
test("gridScale", () => assert.deepEqual([gridScale(4, 40), gridScale(4, 10), gridScale(2, 300), gridScale(2, 600)], [6, 8, 1, 0]));
test("flipbookPlan: one-shot 40x40", () => {
  const p = flipbookPlan({ w: 40, h: 40, duration: 0.9, loop: false, naturalFrames: 28 });
  assert.deepEqual([p.grid, p.cells, p.k, p.sheet, p.cellPx, p.soft], [4, 16, 6, 1024, 256, false]);
  assert.ok(Math.abs(p.fps - 16 / 0.9) < 1e-9); assert.equal(p.framerate, 17.78); // rounded to 2 dp, ≤ 30
});
test("flipbookPlan: small art stops at k = 8 on a 512 sheet", () => {
  const p = flipbookPlan({ w: 10, h: 10, duration: 0.9, loop: false, naturalFrames: 28 });
  assert.deepEqual([p.cells, p.k, p.sheet, p.cellPx], [16, 8, 512, 128]);
});
test("flipbookPlan: loop 24x24", () => {
  const p = flipbookPlan({ w: 24, h: 24, duration: 1.2, loop: true, naturalFrames: 36 });
  assert.deepEqual([p.grid, p.cells, p.k, p.sheet], [4, 16, 8, 1024]);
});
test("flipbookPlan: a loop over 30 fps drops to the next N; explicit --frames over the cap throws", () => {
  const p = flipbookPlan({ w: 10, h: 10, duration: 0.5, loop: true, naturalFrames: 40 });
  assert.equal(p.cells, 4); assert.equal(p.fps, 8); assert.match(p.warnings[0], /30/);
  assert.throws(() => flipbookPlan({ w: 10, h: 10, duration: 0.4, loop: true, naturalFrames: 12, frames: 16 }), /30 fps.*--frames 4/);
});
test("flipbookPlan: explicit 64 cells on a one-shot (framerate capped, OneShot ignores it)", () => {
  const p = flipbookPlan({ w: 20, h: 20, duration: 0.9, loop: false, naturalFrames: 28, frames: 64 });
  assert.deepEqual([p.grid, p.cells, p.k, p.framerate], [8, 64, 6, 30]);
});
test("flipbookPlan: too big → refuse, soft only with allowSoft", () => {
  assert.throws(() => flipbookPlan({ w: 300, h: 200, duration: 0.9, loop: false, naturalFrames: 28 }), /too big for a crisp flipbook: export as sprite, or pass --allow-soft/);
  const s = flipbookPlan({ w: 300, h: 200, duration: 0.9, loop: false, naturalFrames: 28, allowSoft: true });
  assert.deepEqual([s.grid, s.cells, s.k, s.sheet, s.soft], [2, 4, 1, 1024, true]);
  assert.throws(() => flipbookPlan({ w: 600, h: 100, duration: 1, loop: false, naturalFrames: 30, allowSoft: true }), /too big for a flipbook/);
});
test("flipbookPlan: fewer than 4 natural frames still makes 4 cells", () => {
  assert.equal(flipbookPlan({ w: 8, h: 8, duration: 0.1, loop: false, naturalFrames: 3 }).cells, 4);
});
```

- [ ] **Step 2: Run to see them fail.** `cd server && node --test test/pixel-fx.test.mjs` → FAIL, cannot find module `layout.mjs`.

- [ ] **Step 3: Implement `layout.mjs`.** `spriteLayout`: try every `cols` from 1 to `floor(maxSide/cellW)` with `rowsMax = floor(maxSide/cellH)`, `framesPerPage = min(frames, cols·rowsMax)`, `rows = ceil(framesPerPage/cols)`; keep the most frames per page, then the smallest `pageW·pageH`, then the smallest `max(pageW, pageH)`, then fewer cols. `flipbookPlan`: side = `max(w, h)`; candidates are `frames ? [frames] : [64, 16, 4]` filtered to `N ≤ max(naturalFrames, 4)` when `frames` is absent; pick the first whose `gridScale(√N, side) ≥ 2`, and for loops whose `N/duration ≤ 30` (default path: skip with a warning; explicit `frames`: throw naming the largest N that fits); with `allowSoft` and no k ≥ 2 candidate, repeat with k ≥ 1 and set `soft`; `k = 0` everywhere → "too big for a flipbook". `fps = N/duration` (correction 1); `framerate = round2(min(fps, 30))`; `sheet` = smallest of `SHEET_SIDES` with `grid·(k·side + 2k) ≤ sheet`; `cellPx = sheet/grid`. Throw only `Error` with the messages the tests pin.

- [ ] **Step 4: Run.** Same command → all Task 1 tests PASS.

- [ ] **Step 5: Commit** (if allowed): `git add skills/pixel-fx/scripts/lib/layout.mjs server/test/pixel-fx.test.mjs` · `git commit -m "feat(pixel-fx): sprite page and flipbook grid maths"`

---

### Task 2: Pixel ops and sheet assembly

**Files:**
- Create: `skills/pixel-fx/scripts/lib/pixels.mjs`, `skills/pixel-fx/scripts/lib/sheets.mjs`
- Test: `server/test/pixel-fx.test.mjs`

**Interfaces:**
- Consumes: Task 1 `spriteLayout`, `gridScale`; `encodePng(w, h, rgba)`, `imageSize(buf)`, `Canvas` from `server/lib/png.mjs` (import `../../../../server/lib/png.mjs` from `scripts/lib/`).
- Produces (`pixels.mjs`, all RGBA `Uint8ClampedArray`, row-major, 4 bytes per px):
  - `unionBox(frames, w, h) → { x, y, w, h } | null` (bbox of alpha > 0 over all frames, grown 1 px each side, not clamped)
  - `crop(rgba, w, h, box) → Uint8ClampedArray` (outside the source = transparent)
  - `padToCenter(rgba, w, h, px, py) → { rgba, w, h, px, py }` (w' = 2·max(px, w−px), h' likewise; pivot lands at (w'/2, h'/2))
  - `upscale(rgba, w, h, k) → Uint8ClampedArray` (nearest neighbour)
  - `bleed(rgba, w, h) → Uint8ClampedArray` (new array; alpha-0 pixels take the RGB of the nearest alpha > 0 pixel by multi-source BFS, 4-neighbour; alpha bytes unchanged)
  - `isEmpty(rgba) → boolean`
- Produces (`sheets.mjs`):
  - `prepareFrames(render, { loop, origin: [ox, oy], anchor: "pivot" | "center" }) → { frames, w, h, pivotX, pivotY }` where `render = { w, h, fps, n, frames: [{ clear }] }` (fxlib `renderFrames` shape)
  - `buildSprite(prepared, { fps, loop }) → { pages: [{ rgba, w, h }], geometry: { cellW, cellH, cols, rows, frames, framesPerPage, fps, loop, pivotX, pivotY }, warnings }`
  - `buildFlipbook(prepared, plan) → { page: { rgba, w, h }, geometry: { grid, cells, k, sheet, cellPx, artW, artH } }` (re-checks `gridScale` for the prepared size; throws the Task 1 crisp message if it fell below the floor)
  - `calibrationSheet(grid = 4, side = 512) → { rgba, w, h }` and `CAL_COLORS` (16 distinct opaque colours, cell i row-major from top-left, its 1-based number drawn large in black)
  - `encodePage(page) → { png: Buffer, sha256: string }`

- [ ] **Step 1: Write the failing tests**

```js
import { unionBox, crop, padToCenter, upscale, bleed } from "../../skills/pixel-fx/scripts/lib/pixels.mjs";
import { prepareFrames, buildSprite, buildFlipbook, calibrationSheet, CAL_COLORS, encodePage } from "../../skills/pixel-fx/scripts/lib/sheets.mjs";
import { imageSize } from "../lib/png.mjs";
// helper in the test file: img(w, h, pixels: [[x, y, [r,g,b,a]]]) → Uint8ClampedArray; px(rgba, w, x, y) → [r,g,b,a]

test("unionBox grows 1 px around every frame's pixels", () => {
  assert.deepEqual(unionBox([img(6, 6, [[2, 2, RED]]), img(6, 6, [[3, 4, RED]])], 6, 6), { x: 1, y: 1, w: 4, h: 5 });
  assert.equal(unionBox([img(4, 4, [])], 4, 4), null);
});
test("crop pads outside the source with transparency", () => {
  const out = crop(img(2, 2, [[0, 0, RED], [1, 0, RED], [0, 1, RED], [1, 1, RED]]), 2, 2, { x: -1, y: -1, w: 4, h: 4 });
  assert.deepEqual(px(out, 4, 1, 1), RED); assert.equal(px(out, 4, 0, 0)[3], 0); assert.equal(px(out, 4, 3, 3)[3], 0);
});
test("padToCenter puts the pivot in the middle", () => {
  const r = padToCenter(img(10, 8, [[0, 0, RED]]), 10, 8, 3, 6);
  assert.deepEqual([r.w, r.h, r.px, r.py], [14, 12, 7, 6]); assert.deepEqual(px(r.rgba, 14, 4, 0), RED);
});
test("upscale is nearest neighbour", () => {
  const out = upscale(img(2, 1, [[0, 0, RED], [1, 0, BLUE]]), 2, 1, 3);
  assert.deepEqual([px(out, 6, 2, 2), px(out, 6, 3, 0)], [RED, BLUE]);
});
test("bleed colours transparent pixels from the nearest opaque one and keeps alpha", () => {
  const src = img(4, 1, [[0, 0, RED], [3, 0, BLUE]]), out = bleed(src, 4, 1);
  assert.deepEqual([px(out, 4, 1, 0), px(out, 4, 2, 0)], [[255, 0, 0, 0], [0, 0, 255, 0]]);
  for (let i = 3; i < src.length; i += 4) assert.equal(out[i], src[i]);
  assert.deepEqual([...bleed(img(3, 3, []), 3, 3)], [...img(3, 3, [])]);
});
test("prepareFrames drops an empty last one-shot frame only, and shifts the pivot", () => {
  const render = (last) => ({ w: 10, h: 10, fps: 30, n: 3, frames: [{ clear: img(10, 10, [[4, 4, RED]]) }, { clear: img(10, 10, [[5, 5, RED]]) }, { clear: last }] });
  const a = prepareFrames(render(img(10, 10, [])), { loop: false, origin: [5, 5], anchor: "pivot" });
  assert.equal(a.frames.length, 2); assert.deepEqual([a.w, a.h, a.pivotX, a.pivotY], [4, 4, 2, 2]);
  assert.equal(prepareFrames(render(img(10, 10, [[6, 6, RED]])), { loop: false, origin: [5, 5], anchor: "pivot" }).frames.length, 3);
  assert.throws(() => prepareFrames({ w: 2, h: 2, fps: 30, n: 1, frames: [{ clear: img(2, 2, []) }] }, { loop: true, origin: [1, 1], anchor: "pivot" }), /draws nothing/);
});
test("buildSprite copies opaque pixels unchanged (straight alpha) and stays within 1024", () => {
  // prepared27: 27 frames of 216x136; frame i has [i, 100, 200, 255] at (i, 2i) and [10, 20, 30, 128] at (i + 1, 2i);
  // samplePoints(i) = those two points. Pivot (84, 106).
  const { pages, geometry } = buildSprite(prepared27, { fps: 30, loop: false });
  assert.deepEqual([pages.length, geometry.cols, geometry.framesPerPage], [1, 4, 27]);
  for (let i = 0; i < 27; i++) for (const [x, y] of samplePoints(i)) {
    const cx = (i % 4) * 216 + x, cy = Math.floor(i / 4) * 136 + y;
    assert.deepEqual(px(pages[0].rgba, pages[0].w, cx, cy), px(prepared27.frames[i], 216, x, y)); // incl. the 50% pixel's RGB
  }
  assert.ok(pages.every((p) => p.w <= 1024 && p.h <= 1024));
});
test("buildFlipbook centres k-scaled art in row-major cells with a transparent gutter", () => {
  const prep = { frames: Array.from({ length: 16 }, () => img(10, 10, [[0, 0, RED]])), w: 10, h: 10, pivotX: 5, pivotY: 5 };
  const { page, geometry } = buildFlipbook(prep, flipbookPlan({ w: 10, h: 10, duration: 0.9, loop: false, naturalFrames: 28 }));
  assert.deepEqual([page.w, geometry.k, geometry.cellPx], [512, 8, 128]);
  assert.deepEqual(px(page.rgba, 512, 24, 24), RED); assert.deepEqual(px(page.rgba, 512, 31, 31), RED);
  assert.equal(px(page.rgba, 512, 23, 24)[3], 0);
  assert.deepEqual(px(page.rgba, 512, 128 + 24, 128 + 24), RED); // frame 5 = row 1, col 1
});
test("calibrationSheet numbers 16 cells row-major", () => {
  const c = calibrationSheet(4, 512);
  assert.deepEqual([c.w, c.h], [512, 512]); assert.deepEqual(px(c.rgba, 512, 4, 4), CAL_COLORS[0]);
  assert.deepEqual(px(c.rgba, 512, 3 * 128 + 4, 4), CAL_COLORS[3]); assert.equal(new Set(CAL_COLORS.map(String)).size, 16);
});
test("encodePage returns a PNG of the page's size and a stable sha256", () => {
  const p = { rgba: img(3, 2, [[0, 0, RED]]), w: 3, h: 2 }, a = encodePage(p);
  assert.deepEqual(imageSize(a.png), { width: 3, height: 2 }); assert.match(a.sha256, /^[0-9a-f]{64}$/); assert.equal(encodePage(p).sha256, a.sha256);
});
```

- [ ] **Step 2: Run to see them fail.** `cd server && node --test test/pixel-fx.test.mjs` → FAIL, cannot find `pixels.mjs`.

- [ ] **Step 3: Implement `pixels.mjs`** with the signatures above. `upscale` may reuse the Uint32 view trick from fxlib's `upscale`; `bleed` is a BFS queue seeded with every alpha > 0 pixel (O(pixels)).

- [ ] **Step 4: Implement `sheets.mjs`.** `prepareFrames`: drop the last frame when `!loop && n > 1 && isEmpty(last)`; `unionBox` (null → throw "effect draws nothing"); `crop` each frame; pivot = origin − box origin; `anchor: "center"` → `padToCenter`. `buildSprite`: `spriteLayout(w, h, frames.length)`, paste frames row-major per page (last page only `lastPageH` tall), then `bleed` each page. `buildFlipbook`: `upscale` by k, paste centred at `((cellPx − k·w)/2 | 0, (cellPx − k·h)/2 | 0)` inside cell `(i % grid, ⌊i/grid⌋)`, then `bleed`. `calibrationSheet`: fill each cell with `CAL_COLORS[i]`, draw `i + 1` with `png.mjs`'s `Canvas` text (scale it so the digits are about half the cell). `encodePage`: `encodePng` + `createHash("sha256")`.

- [ ] **Step 5: Run.** Same command → Tasks 1–2 PASS.

- [ ] **Step 6: Commit** (if allowed): `git add skills/pixel-fx/scripts/lib/pixels.mjs skills/pixel-fx/scripts/lib/sheets.mjs server/test/pixel-fx.test.mjs` · `git commit -m "feat(pixel-fx): trim, upscale, bleed and sheet assembly"`

---

### Task 3: Calibrate particle flipbooks in Studio (acceptance 1, before the flipbook path is built on)

Needs the owner: a user-owned test place open in Studio (never a live game, and not a window another session is driving) and an OK for one upload.

**Files:**
- Write: `<scratchpad>/pixel-fx/Calibrate4x4.png` (not in the repo)
- Record results for Task 8: `<scratchpad>/pixel-fx/acceptance.md`

**Interfaces:**
- Consumes: Task 2 `calibrationSheet`, `encodePage`.

- [ ] **Step 1: Make the sheet.** `node -e` importing `sheets.mjs`, writing `encodePage(calibrationSheet(4, 512)).png` to `<scratchpad>/pixel-fx/Calibrate4x4.png`. Open it (Read tool) and check the numbers 1–16 run left→right, top→bottom.
- [ ] **Step 2: Ask the owner** which Studio window/place to use and for the OK to upload `Calibrate4x4.png` (user-owned, name `pixelfx-calibrate-4x4`). Stop until both answers arrive.
- [ ] **Step 3: Upload** with `asset upload` (`file`, `name`); note the decal and image ids.
- [ ] **Step 4: Build the test rig** (`instance`/`vfx` tools or `script run`): an anchored part with a ParticleEmitter: `Texture` = image id, `FlipbookLayout` Grid4x4, `FlipbookMode` OneShot, `FlipbookBlendFrames` false, `FlipbookFramerate` 30, `Lifetime` 3.2, `Rate` 0, `Speed` 0, `Size` 4, `LightEmission` 0, `LightInfluence` 0, `Orientation` FacingCamera. Emit 1 and capture frames (`view` screenshots or a slow capture) at about 0.1 s, 1.0 s, 2.0 s, 3.1 s.
- [ ] **Step 5: Read the results.** Pass = cell 1 shows first, the numbers rise row-major, cell 16 is the last at ~3.1 s (OneShot spreads cells over Lifetime whatever the framerate). Also try `FlipbookMode` Loop with `FlipbookFramerate` 40 and note whether Studio clamps it to 30. Measure the drawn particle width against `Size` 4 (the 2 × Size rule) if the capture allows; otherwise leave it for Task 10.
- [ ] **Step 6: Decide.** If the order is not row-major from top-left, change `buildFlipbook`'s cell placement and its test before Task 4, and note it. Write what was seen (with screenshot paths) to `acceptance.md`.

---

### Task 4: Manifest, names, Luau codegen, compose hand-off

**Files:**
- Create: `skills/pixel-fx/scripts/lib/manifest.mjs`, `skills/pixel-fx/scripts/lib/luau.mjs`, `server/test/fixtures/pixel-fx/manifest.json`, `skills/pixel-fx/runtime/PixelFxSheets.example.luau` (generated by `sheetsModule` from the fixture, then committed)
- Test: `server/test/pixel-fx.test.mjs`

**Interfaces:**
- Produces (`manifest.mjs`):
  - `SCHEMA = "gaxia.pixelfx.manifest/1"`, `DEFAULT_PX_STUDS = 0.145`
  - `defaultName(id: string) → string` (`impacts/crit-hit` → `CritHit`; a custom file path uses its base name)
  - `checkName(name: string) → string` (throws unless `/^[A-Za-z_][A-Za-z0-9_]*$/`)
  - `readManifest(path) → manifest` (missing file → `{ schema, pxStuds: 0.145, assets: {} }`; another schema → throw)
  - `upsertAsset(manifest, asset) → { manifest, stale: boolean }`, with `asset = { name, target: "sprite"|"flipbook", source: { effect, file?, sha256?, pixelfx, options, seed, fps }, geometry, pages: [{ file, sha256, width, height }], recipe?, loss? }`. Per page: same `sha256` as before → keep `decalId, imageId, servedSize, servedVerified`; changed → drop them, and `asset.stale = true` if the old page had an `imageId`. A name held by the other target → throw "name X is already a <target> asset".
  - `recordUpload(manifest, { name, page /* 1-based */, decalId, imageId, served /* [w, h] | null */ }) → manifest` (unknown name → usage error "no asset <name>"; page out of range → usage error "page <i>: <name> has <n> pages"; mismatch → throw "served size WxH differs from the file's WxH: Roblox scaled it"; `null` → `servedSize: null, servedVerified: false`; clears `stale` once every page has an `imageId`)
  - `checkName` and a wrong-schema `readManifest` throw usage errors (correction 7).
  - `writeManifest(path, manifest)` (2-space JSON + newline)
  - `writeComposeManifest(path, manifest) → string[]` (warnings): read or create `{ schema: "gaxia.vfx.manifest/1", textures: {}, meshes: {} }`; set `textures[<flipbook name>] = { id: "rbxassetid://<imageId>" }` for each flipbook with an id; keep every other key; warn per flipbook without one.
- Produces (`luau.mjs`): `sheetsModule(manifest) → string`: a `--!strict` module with a header comment (generated by pixel-fx from the manifest, do not edit), `pxStuds`, `sprites` (`SheetDef` fields; `images` = `"rbxassetid://<imageId>"` or `""` per page) and `flipbooks` (Task 7 `Recipe` fields: `texture`, `grid`, `oneShot`, `fps`, `startRandom`, `size`, `lifetime`), names sorted, numbers printed with up to 4 decimals.
- Recipe values (computed at export, stored in the manifest): `size = (cellPx / k) · pxStuds / 2`, `lifetime = duration` for one-shots and `duration` (one period) for loops, `fps = framerate`, `startRandom = loop`.

- [ ] **Step 1: Write the fixture** `server/test/fixtures/pixel-fx/manifest.json`: one sprite `CritHit` (1 page, imageId `111`), one sprite `Torch` (2 pages, second without an imageId), one flipbook `CoinSpray` (imageId `222`, grid 4, k 6, cellPx 256, one-shot 0.9 s).
- [ ] **Step 2: Write the failing tests**

Test helpers: `tmp` = a `mkdtemp` dir; `writeTmp(obj)` writes JSON to a new file in it and returns the path; `spriteAsset(name, shas)` = a sprite asset with one 10x10 page per sha; `flipbookAsset(name)` = a flipbook asset with one 512 page; `FIXTURE`, `EXAMPLE` = the fixture and example paths.

```js
import { readManifest, upsertAsset, recordUpload, writeComposeManifest, defaultName, checkName, SCHEMA } from "../../skills/pixel-fx/scripts/lib/manifest.mjs";
import { sheetsModule } from "../../skills/pixel-fx/scripts/lib/luau.mjs";

test("names", () => {
  assert.equal(defaultName("impacts/crit-hit"), "CritHit"); assert.equal(defaultName("C:/g/art/pixel-fx/effects/testfx/ring.js"), "Ring");
  assert.throws(() => checkName("9bad"), /Luau identifier/); assert.throws(() => checkName("a-b"), /Luau identifier/);
});
test("readManifest: new and wrong schema", () => {
  assert.deepEqual(readManifest(join(tmp, "none.json")), { schema: SCHEMA, pxStuds: 0.145, assets: {} });
  assert.throws(() => readManifest(writeTmp({ schema: "other/1" })), /gaxia\.pixelfx\.manifest\/1/);
});
test("upsertAsset keeps upload ids for unchanged pages and marks changed ones stale", () => {
  let m = readManifest(join(tmp, "none.json"));
  m = upsertAsset(m, spriteAsset("A", ["aa"])).manifest;
  m = recordUpload(m, { name: "A", page: 1, decalId: 1, imageId: 2, served: [10, 10] });
  const same = upsertAsset(m, spriteAsset("A", ["aa"]));
  assert.equal(same.stale, false); assert.equal(same.manifest.assets.A.pages[0].imageId, 2);
  const changed = upsertAsset(same.manifest, spriteAsset("A", ["bb"]));
  assert.equal(changed.stale, true); assert.equal(changed.manifest.assets.A.pages[0].imageId, undefined);
});
test("upsertAsset target clash", () => {
  const m = upsertAsset(readManifest(join(tmp, "none.json")), spriteAsset("A", ["aa"])).manifest;
  assert.throws(() => upsertAsset(m, flipbookAsset("A")), /already a sprite asset/);
});
test("recordUpload: served size", () => {
  const m = upsertAsset(readManifest(join(tmp, "none.json")), spriteAsset("A", ["aa"])).manifest; // page 10x10
  assert.throws(() => recordUpload(m, { name: "A", page: 1, decalId: 1, imageId: 2, served: [9, 10] }), /scaled/);
  assert.equal(recordUpload(m, { name: "A", page: 1, decalId: 1, imageId: 2, served: null }).assets.A.pages[0].servedVerified, false);
  assert.throws(() => recordUpload(m, { name: "B", page: 1, decalId: 1, imageId: 2, served: null }), /no asset B/);
  assert.throws(() => recordUpload(m, { name: "A", page: 2, decalId: 1, imageId: 2, served: null }), /page 2/);
});
test("sheetsModule matches the committed example", () => {
  assert.equal(sheetsModule(readManifest(FIXTURE)), readFileSync(EXAMPLE, "utf8").replace(/\r\n/g, "\n"));
});
test("sheetsModule: stale page has no id", () => {
  const src = sheetsModule(readManifest(FIXTURE));
  assert.match(src, /Torch = \{\s*images = \{ "rbxassetid:\/\/\d+", "" \}/);
});
test("writeComposeManifest keeps other roles and adds flipbooks with ids", () => {
  const path = writeTmp({ schema: "gaxia.vfx.manifest/1", textures: { smoke: "rbxassetid://5" }, meshes: { orb: "rbxassetid://6" } });
  const warnings = writeComposeManifest(path, readManifest(FIXTURE));
  const doc = JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(doc.textures, { smoke: "rbxassetid://5", CoinSpray: { id: "rbxassetid://222" } }); assert.deepEqual(doc.meshes, { orb: "rbxassetid://6" });
  assert.deepEqual(warnings, []);
});
```

- [ ] **Step 3: Run to see them fail.** `cd server && node --test test/pixel-fx.test.mjs` → FAIL, cannot find `manifest.mjs`.
- [ ] **Step 4: Implement `manifest.mjs` and `luau.mjs`.** Read `skills/roblox-vfx-compose/scripts/recipe2luau.py` (docstring and its manifest loader) and match the `gaxia.vfx.manifest/1` shape it accepts.
- [ ] **Step 5: Generate the example** with `node -e` (`sheetsModule(readManifest(fixture))` → `skills/pixel-fx/runtime/PixelFxSheets.example.luau`), read it, then compile and type-check it: `LUAU_COMPILE=C:/dev/machine/tools/luau-0.742/luau-compile.exe LUAU_LSP=C:/dev/machine/tools/luau-lsp-1.70.0/luau-lsp.exe node plugin/test/skill-examples.mjs --defs C:/dev/machine/tools/luau-lsp-1.70.0/globalTypes.PluginSecurity.d.luau` → "skill examples: N compile, and the --!strict ones type-check".
- [ ] **Step 6: Run.** `cd server && node --test test/pixel-fx.test.mjs` → PASS.
- [ ] **Step 7: Commit** (if allowed): manifest.mjs, luau.mjs, the fixture, the example, the test · `git commit -m "feat(pixel-fx): manifest, upload records, Luau data module"`

---

### Task 5: pixelfx loader

**Files:**
- Create: `skills/pixel-fx/scripts/lib/pixelfx.mjs`
- Test: `server/test/pixel-fx.test.mjs` (offline), `server/test/pixel-fx-cli.test.mjs` (integration, skips when `existsSync(pixelfxPaths().root)` is false)

**Interfaces:**
- Produces:
  - `PIXELFX_REPO`, `PIXELFX_SHA = "5294518ce7c72e48b6100a744596e0acf57f2826"`
  - `pixelfxPaths(env = process.env, dir?) → { root, stage }` (Global Constraints)
  - `setup({ root, stage }, { git = realGit, log = console.log } = {}) → { root, stage, ffmpeg: boolean }`. `git(args: string[], cwd?: string) → { status, stdout, stderr }` runs `spawnSync("git", args)`. Clone when `root` is missing (`clone --no-checkout <repo> <root>`, then `checkout --detach <sha>`); then `rev-parse HEAD` must equal the pin, else throw "pixelfx at <root> is at <found>, expected 5294518…". Then `ensureStage`.
  - `ensureStage({ root, stage }) → stage`: rebuild (remove, `cpSync` without `.git`, write `.pixelfx-stage` = sha) when the marker is missing or differs.
  - `assertReady({ root, stage })` (usage error "pixelfx is not set up: run `node skills/pixel-fx/scripts/pixelfx-rbx.mjs setup`" when either is missing; `customId`, an unknown library id and a missing custom file are usage errors too)
  - `libraryCategories(root) → string[]` (directories of `src/fx` not starting with `_`)
  - `customId(file, categories) → "<cat>/<name>"` (file must be `…/<cat>/<name>.js`, kebab-case like `tools/new.mjs` checks; `cat` in categories → throw "custom category <cat> is a pixelfx library category: rename the folder")
  - `loadFx(paths, effect) → { fxlib, fx, id, custom, sourceText, sourceSha }` (`effect` ends in `.js` or exists as a file → custom: copy its whole category folder into `<stage>/src/fx/<cat>/`; else a library id that must exist in the stage; imports `<stage>/tools/lib/fxlib.mjs` by file URL once per process and calls `fxlib.loadEffect(id, <stage>/src/fx)`)
  - `isBodySource(effectText, libText = "") → boolean` (true when the effect text matches `/\.actor\b/`, or it imports `./_lib.js` and the lib text does)
  - `flipbookHint([w, h]) → "crisp" | "soft" | "no"` (from Task 1 `gridScale(2, max(w, h))`: ≥ 2 crisp, 1 soft, 0 no; an estimate from the untrimmed canvas)
  - `searchEffects(paths, words) → [{ id, name, desc, loop, size, frames, fps, body, flipbook }]` (every lower-cased word must occur in id + name + desc + tags; `frames` = natural frame count)

- [ ] **Step 1: Write the failing offline tests**

```js
import { pixelfxPaths, setup, ensureStage, assertReady, customId, isBodySource, flipbookHint, PIXELFX_SHA } from "../../skills/pixel-fx/scripts/lib/pixelfx.mjs";

test("pixelfxPaths", () => {
  const p = pixelfxPaths({ LOCALAPPDATA: "C:/L" });
  assert.equal(p.root, join("C:/L", "Roblox-MCP", "pixelfx", PIXELFX_SHA)); assert.equal(p.stage, p.root + "-stage");
  assert.equal(pixelfxPaths({ LOCALAPPDATA: "C:/L", PIXELFX_DIR: "D:/px" }).root, "D:/px");
  assert.equal(pixelfxPaths({ LOCALAPPDATA: "C:/L" }, "E:/x").root, "E:/x");
  assert.equal(pixelfxPaths({ HOME: "/h" }).root, join("/h", ".local", "share", "Roblox-MCP", "pixelfx", PIXELFX_SHA));
});
test("setup with fake git: clones, checks out the pin, refuses another commit", () => {
  const calls = [], git = (args) => (calls.push(args.join(" ")), { status: 0, stdout: args[0] === "rev-parse" ? "deadbeef\n" : "", stderr: "" });
  assert.throws(() => setup({ root: join(tmp, "px"), stage: join(tmp, "px-stage") }, { git, log: () => {} }), /expected 5294518/);
  assert.ok(calls.some((c) => c.startsWith("clone")) && calls.some((c) => c.includes(`checkout --detach ${PIXELFX_SHA}`)));
});
test("stage rebuilds on marker change", () => {
  const root = join(tmp, "fake"), stage = root + "-stage";
  mkdirSync(join(root, "src", "fx", "a"), { recursive: true }); mkdirSync(join(root, ".git"));
  writeFileSync(join(root, "src", "fx", "a", "b.js"), "x");
  ensureStage({ root, stage });
  assert.equal(readFileSync(join(stage, ".pixelfx-stage"), "utf8").trim(), PIXELFX_SHA); assert.ok(!existsSync(join(stage, ".git")));
  writeFileSync(join(stage, ".pixelfx-stage"), "old"); writeFileSync(join(stage, "stray.txt"), "s");
  ensureStage({ root, stage });
  assert.ok(!existsSync(join(stage, "stray.txt"))); assert.equal(readFileSync(join(stage, "src", "fx", "a", "b.js"), "utf8"), "x");
});
test("assertReady says to run setup", () => {
  assert.throws(() => assertReady({ root: join(tmp, "none"), stage: join(tmp, "none-stage") }), (e) => e.usage === true && /run .*setup/.test(e.message));
});
test("customId", () => {
  assert.equal(customId("C:/g/art/pixel-fx/effects/testfx/ring.js", ["impacts"]), "testfx/ring");
  assert.throws(() => customId("C:/g/effects/impacts/my-hit.js", ["impacts"]), /library category/);
  assert.throws(() => customId("C:/g/ring.txt", []), /\.js/);
  assert.throws(() => customId("C:/g/effects/Test FX/ring.js", []), /kebab-case/);
});
test("isBodySource", () => {
  assert.equal(isBodySource("const a = o.actor;"), true); assert.equal(isBodySource("p.px(0, 0, C[1]);"), false);
  assert.equal(isBodySource('import { rise } from "./_lib.js";', "export const rise = (o) => o.actor"), true);
});
test("flipbookHint", () => assert.deepEqual([flipbookHint([56, 56]), flipbookHint([300, 200]), flipbookHint([600, 100])], ["crisp", "soft", "no"]));
```

- [ ] **Step 2: Write the failing integration tests** in `server/test/pixel-fx-cli.test.mjs` (`{ skip: !ready && "no pixelfx checkout; run setup" }`): `loadFx(paths, "impacts/crit-hit")` → `fx.meta.size` `[216, 136]`, `custom` false; `searchEffects(paths, ["frozen"])` includes `status/frozen` with `body: true`; crit-hit `body: false`; every `status/*` effect is `body: true`; log the library-wide body count (spec measured 37).
- [ ] **Step 3: Run to see them fail.** `cd server && node --test test/pixel-fx.test.mjs test/pixel-fx-cli.test.mjs` → FAIL (module missing).
- [ ] **Step 4: Implement `pixelfx.mjs`.** Child processes only through `spawnSync(cmd, argsArray)`.
- [ ] **Step 5: Run setup for real once** (network, writes only under `<dataRoot>/Roblox-MCP/pixelfx/`): `node -e "import('./skills/pixel-fx/scripts/lib/pixelfx.mjs').then(m => console.log(m.setup(m.pixelfxPaths())))"` → prints the root, the stage and ffmpeg true/false. (The CLI's `setup` command in Task 6 wraps the same call.)
- [ ] **Step 6: Run.** Both test files → PASS (integration not skipped now).
- [ ] **Step 7: Commit** (if allowed): `git commit -m "feat(pixel-fx): pinned pixelfx checkout, stage and effect loading"`

---

### Task 6: CLI

**Files:**
- Create: `skills/pixel-fx/scripts/pixelfx-rbx.mjs`, `server/test/fixtures/pixel-fx/effects/testfx/ring.js`
- Test: `server/test/pixel-fx-cli.test.mjs`

**Interfaces:**
- Consumes: Tasks 1, 2, 4, 5 exports; fxlib's `renderFrames`, `contactSheet`, `writeVideo`, `save` (from `loadFx(...).fxlib`).
- Produces: `node skills/pixel-fx/scripts/pixelfx-rbx.mjs <command> [flags]`, parsed with `node:util` `parseArgs`; exit 0 ok, 1 refused/failed, 2 usage. Every command prints the absolute paths it wrote. Common flags: `--pixelfx <dir>`, `--manifest <path>` (default `art/pixel-fx/manifest.json`), `--luau <path>` (default `art/pixel-fx/PixelFxSheets.luau`), `--out <dir>` (default `art/pixel-fx/sheets`; `preview` default `art/pixel-fx/preview`).
  - `setup` → Task 5 `setup`, prints root, stage, ffmpeg.
  - `find <words…>` → one line per hit: `id  loop|once  WxH  frames@fps  body?  flipbook:crisp|soft|no  desc`.
  - `preview <effect> [--palette] [--opts] [--fps] [--seed] [--gif]` → `<out>/<Name>.contact.png` via `contactSheet(fx, render, {})`; `--gif` → `<out>/<Name>.gif` via `writeVideo(file, render, 3)` or a note that ffmpeg is missing.
  - `export <effect> --target sprite|flipbook|both [--name] [--palette] [--opts] [--fps] [--seed] [--frames 4|16|64] [--anchor pivot|center] [--allow-body] [--allow-soft] [--compose-manifest <path>] [--manifest] [--luau] [--out]`.
  - `new <dir>/<cat>/<name> [--loop]` → runs `node tools/new.mjs <cat>/<name> [--loop]` with cwd = stage (refuses library categories first), moves `<stage>/src/fx/<cat>/<name>.js` to `<dir>/<cat>/<name>.js` (refuses to overwrite).
  - `check <effect>` → stage the effect if custom, run `node tools/check.mjs <id>` with cwd = stage, pass its output and exit code through.
  - `record --name N --page i --decal ID --image ID [--served WxH] [--compose-manifest <path>]` → `recordUpload`, write the manifest and the Luau module (and the compose manifest when given).
  - `calibrate [--grid 4] [--side 512] [--out]` → `<out>/Calibrate<g>x<g>.png`.
- Export pipeline (decisions the tests pin):
  1. Options: `{ ...fx.meta.options, ...(--opts JSON object), ...(--palette ? { palette } : {}) }`; seed `--seed` or the effect's; validate flags before any render.
  2. Render with `renderFrames(fx, { fps, seed, bg: "none", options })`. If `isBodySource` and no `--allow-body` → exit 1: "<id> paints pixelfx's stock character into its frames; pass --allow-body to keep it".
  3. Sprite: `prepareFrames(render, { loop, origin: fx.meta.origin, anchor: --anchor ?? "pivot" })` → `buildSprite` → write `<Name>.png` or `<Name>_p<i>.png`.
  4. Flipbook: prepare at the natural fps with `anchor: --anchor ?? "center"` → `flipbookPlan({ w, h, duration, loop, naturalFrames: render.n, frames, allowSoft })` → re-render at `plan.fps` → prepare again → `buildFlipbook` → write `<Name>.png` (`<Name>Flipbook.png` under `both`). Recipe per Task 4; `loss = { naturalFrames, cells, k, soft }`.
  5. `upsertAsset` (source: effect id or file + sha256, `PIXELFX_SHA`, options, seed, fps), `writeManifest`, write the Luau module, `writeComposeManifest` when asked; print warnings (pages > 4, stale, soft, missing compose ids) and the next step: "upload each page with `asset upload` after the owner's OK, then `record`".

- [ ] **Step 1: Write the custom fixture** `testfx/ring.js`: our own tiny one-shot (an expanding pixel ring, 32x32, origin centre, 0.5 s, `import { ramp, TAU } from "../../core/index.js"`, `export const meta`, `export function draw(p, t, o)`), written by hand, not copied from upstream.
- [ ] **Step 2: Write the failing integration tests** (`run(args)` = `spawnSync(process.execPath, [CLI, ...args], { cwd: tmpGame, encoding: "utf8" })`; tmpGame = `mkdtemp` + `"with space"`):

```js
test("cli: export crit-hit sprite", () => {
  const r = run(["export", "impacts/crit-hit", "--target", "sprite"]);
  assert.equal(r.status, 0, r.stderr);
  const m = JSON.parse(readFileSync(join(tmpGame, "art/pixel-fx/manifest.json"), "utf8")), a = m.assets.CritHit;
  assert.equal(a.geometry.frames, 27); assert.ok(a.pages.every((p) => p.width <= 1024 && p.height <= 1024));
  assert.match(readFileSync(join(tmpGame, "art/pixel-fx/PixelFxSheets.luau"), "utf8"), /CritHit = \{/);
  assert.match(r.stdout, new RegExp(escapeRe(join(tmpGame, "art", "pixel-fx", "sheets", "CritHit.png"))));
});
test("cli: export coin-spin flipbook, recoloured, with the compose hand-off", () => {
  const compose = join(tmpGame, "art", "vfx", "manifest.json");
  const r = run(["export", "pickups/coin-spin", "--target", "flipbook", "--palette", "#1b1b3a,#3c3c8f,#6a6ae0,#a0a0ff,#ffffff", "--compose-manifest", compose]);
  assert.equal(r.status, 0, r.stderr);
  const a = JSON.parse(readFileSync(manifestPath, "utf8")).assets.CoinSpin;
  assert.ok([256, 512, 1024].includes(a.pages[0].width) && a.pages[0].width === a.pages[0].height);
  assert.ok([4, 16, 64].includes(a.geometry.cells) && a.geometry.k >= 2); assert.equal(a.recipe.oneShot, false);
  assert.equal(JSON.parse(readFileSync(compose, "utf8")).schema, "gaxia.vfx.manifest/1"); assert.match(r.stdout + r.stderr, /CoinSpin.*no image id/);
});
test("cli: body effect refused without --allow-body", () => {
  const r = run(["export", "status/frozen", "--target", "sprite"]);
  assert.equal(r.status, 1); assert.match(r.stderr, /--allow-body/);
  assert.equal(run(["export", "status/frozen", "--target", "sprite", "--allow-body"]).status, 0);
});
test("cli: custom effect through the stage, check, and new", () => {
  // before: copy fixtures/pixel-fx/effects/testfx/ring.js to <tmpGame>/art/pixel-fx/effects/testfx/ring.js
  assert.equal(run(["export", "art/pixel-fx/effects/testfx/ring.js", "--target", "both"]).status, 0);
  const assets = JSON.parse(readFileSync(manifestPath, "utf8")).assets;
  assert.equal(assets.Ring.target, "sprite"); assert.equal(assets.RingFlipbook.target, "flipbook");
  assert.equal(run(["check", "art/pixel-fx/effects/testfx/ring.js"]).status, 0);
  assert.equal(run(["new", "art/pixel-fx/effects/testfx/spark"]).status, 0);
  assert.ok(existsSync(join(tmpGame, "art", "pixel-fx", "effects", "testfx", "spark.js")));
  assert.equal(run(["new", "art/pixel-fx/effects/testfx/spark"]).status, 2); // refuses to overwrite
  assert.equal(run(["new", "art/pixel-fx/effects/impacts/x"]).status, 2); // library category
});
test("cli: custom effect errors", () => {
  for (const [args, re] of [[["export", "nope/missing.js", "--target", "sprite"], /not found/], [["export", "art/pixel-fx/effects/impacts/x.js", "--target", "sprite"], /library category/]]) {
    const r = run(args); assert.equal(r.status, 2); assert.match(r.stderr, re); assert.doesNotMatch(r.stderr, /\n\s+at /);
  }
});
test("cli: bad flags", () => {
  for (const [extra, re] of [[["--palette", "red"], /palette/], [["--opts", "{"], /JSON/], [["--opts", "[1]"], /JSON object/], [["--name", "9x"], /Luau identifier/], [["--frames", "9"], /4, 16 or 64/]]) {
    const r = run(["export", "impacts/crit-hit", "--target", "flipbook", ...extra]); assert.equal(r.status, 2); assert.match(r.stderr, re);
  }
});
test("cli: record refuses a scaled served size", () => {
  assert.equal(run(["record", "--name", "CritHit", "--page", "1", "--decal", "1", "--image", "2", "--served", "1x1"]).status, 1);
});
test("cli: re-export after record", () => {
  const page = JSON.parse(readFileSync(manifestPath, "utf8")).assets.CritHit.pages[0], luau = join(tmpGame, "art", "pixel-fx", "PixelFxSheets.luau");
  assert.equal(run(["record", "--name", "CritHit", "--page", "1", "--decal", "901", "--image", "902", "--served", `${page.width}x${page.height}`]).status, 0);
  assert.match(readFileSync(luau, "utf8"), /"rbxassetid:\/\/902"/);
  assert.equal(run(["export", "impacts/crit-hit", "--target", "sprite", "--palette", "#000000,#ffffff"]).status, 0);
  assert.equal(JSON.parse(readFileSync(manifestPath, "utf8")).assets.CritHit.stale, true);
  const src = readFileSync(luau, "utf8"); assert.doesNotMatch(src, /902/); assert.match(src, /CritHit = \{\s*images = \{ "" \}/);
});
```

These run in file order and share `tmpGame` (its path contains `with space`, which covers Review Focus 5 through the printed-path assertion in the first test).

- [ ] **Step 3: Run to see them fail.** `cd server && node --test test/pixel-fx-cli.test.mjs` → FAIL (CLI missing).
- [ ] **Step 4: Implement `pixelfx-rbx.mjs`.** Thin: parse, validate, call the libs, print. Usage errors → `console.error(oneLine)`, exit 2; refusals → exit 1; unexpected errors print the message only (stack with `PIXELFX_DEBUG=1`).
- [ ] **Step 5: Run.** `cd server && node --test test/pixel-fx.test.mjs test/pixel-fx-cli.test.mjs` → PASS. Then by hand: `preview impacts/crit-hit --gif` and `find coin`; look at the contact sheet PNG (Read tool) and the exported `CritHit.png` (colours bright, no dark dust).
- [ ] **Step 6: Commit** (if allowed): `git commit -m "feat(pixel-fx): pixelfx-rbx CLI"`

---

### Task 7: Luau runtime

**Files:**
- Create: `skills/pixel-fx/runtime/PixelSprite.luau`, `skills/pixel-fx/runtime/PixelFlipbook.luau`, `plugin/test/pixel-fx/sprite.test.luau`
- Modify: `plugin/test/run.mjs` (the `for (const lib of ["pathfinder", "follower"])` loop → add `"pixel-fx"`; update its comment)

**Interfaces:**
- Consumes: the `SheetDef` and recipe fields of Task 4's generated module.
- Produces (`PixelSprite`):
  - `export type SheetDef = { images: {string}, cellW: number, cellH: number, cols: number, rows: number, frames: number, framesPerPage: number, fps: number, loop: boolean, pivotX: number, pivotY: number }`
  - `export type Options = { pxStuds: number?, front: number?, pxSize: number? }` (defaults 0.145 stud, 0, 1 px)
  - `export type Player = { play: (self: Player) -> (), stop: (self: Player) -> (), destroy: (self: Player) -> () }`
  - `PixelSprite.frameAt(def: SheetDef, age: number): number?` — 0-based; `age < 0` → 0; loop wraps; one-shot → nil once `age ≥ frames/fps`
  - `PixelSprite.rectFor(def: SheetDef, frame: number): (number, number, number, number, number)` — page (1-based), offsetX, offsetY, sizeX, sizeY in image px
  - `PixelSprite.attach(host: Instance, def: SheetDef, opts: Options?): Player` — BasePart/Attachment → BillboardGui (Adornee and Parent = host, `LightInfluence` 0, `AlwaysOnTop` false, `Size` = `UDim2.fromScale(cellW·pxStuds, cellH·pxStuds)`, `StudsOffset` = `((cellW/2 − pivotX)·pxStuds, (pivotY − cellH/2)·pxStuds, front)`) with an ImageLabel; GuiObject → ImageLabel in it (`Size` = `fromOffset(cellW·pxSize, cellH·pxSize)`, `AnchorPoint` = `(pivotX/cellW, pivotY/cellH)`, `Position` = `fromScale(0.5, 0.5)`). ImageLabel: `BackgroundTransparency` 1, `ResampleMode` Pixelated, `ImageRectSize` = cell, `Visible` false. Checks the def first, before touching the host: errors when any `images[i]` is `""` with "PixelSprite: page i has no image id (not uploaded: upload it and run record)"; then errors on any other host class.
  - `PixelSprite.preload(defs: {SheetDef}): ()` → `ContentProvider:PreloadAsync` with one ImageLabel-free content list (the image strings).
- Produces (`PixelFlipbook`):
  - `export type Recipe = { texture: string, grid: number, oneShot: boolean, fps: number, startRandom: boolean, size: number, lifetime: number }`
  - `export type Overrides = { rate: number?, speed: NumberRange?, spreadAngle: Vector2?, acceleration: Vector3?, drag: number?, lifetime: NumberRange?, lockedToPart: boolean? }`
  - `PixelFlipbook.apply(emitter: ParticleEmitter, recipe: Recipe, overrides: Overrides?): ()` — sets the spec 5.4 step 7 texture, look and timing fields (layout through a `{ [number]: Enum.ParticleFlipbookLayout }` table for 2/4/8; `FlipbookFramerate` `NumberRange.new(math.min(fps, 30))`; `FlipbookBlendFrames` false; `Rate` 0; `LockedToPart` false), then the overrides. Errors on an empty texture with the same "not uploaded" wording.
  - `PixelFlipbook.burst(emitter: ParticleEmitter, count: number): ()` → `emitter:Emit(count)`.
- Runtime rules: one shared Heartbeat connection for all playing players, connected on the first `play()` and disconnected when none play; a player writes `Image` only on a page change and `ImageRectOffset` only on a frame change; `stop()` and a finished one-shot set `Visible` false; `destroy()` removes the gui and leaves the playing list (swap-remove); `host.AncestryChanged` with no `game` ancestor → `destroy()`. Services are fetched inside functions, never at load, so the module loads in the plain `luau` CLI.

- [ ] **Step 1: Write the failing Luau test** `plugin/test/pixel-fx/sprite.test.luau`:

```luau
local H = require("../pathfinder/harness")
local PixelSprite = require("../../../skills/pixel-fx/runtime/PixelSprite")

local oneShot = { images = { "a" }, cellW = 216, cellH = 136, cols = 4, rows = 7, frames = 27, framesPerPage = 27, fps = 30, loop = false, pivotX = 84, pivotY = 106 }
local loop = { images = { "a", "b", "c" }, cellW = 100, cellH = 100, cols = 10, rows = 10, frames = 250, framesPerPage = 100, fps = 10, loop = true, pivotX = 50, pivotY = 50 }

H.check("before start", PixelSprite.frameAt(oneShot, -0.1) == 0)
H.check("one-shot mid", PixelSprite.frameAt(oneShot, 0.5) == 15)
H.check("one-shot last", PixelSprite.frameAt(oneShot, 26.5 / 30) == 26)
H.check("one-shot ends", PixelSprite.frameAt(oneShot, 0.9) == nil)
H.check("loop wraps", PixelSprite.frameAt(loop, 25.05) == 0)
local p, x, y, w, h = PixelSprite.rectFor(oneShot, 5)
H.check("rect row-major", p == 1 and x == 216 and y == 136 and w == 216 and h == 136)
p, x, y = PixelSprite.rectFor(loop, 250 - 1)
H.check("rect last page", p == 3 and x == 900 and y == 400)
local empty = table.clone(oneShot)
empty.images = { "" }
local ok, err = pcall(PixelSprite.attach, nil :: any, empty)
H.check("attach refuses empty image", not ok and string.find(tostring(err), "not uploaded", 1, true) ~= nil, err)
H.done()
```

- [ ] **Step 2: Add `"pixel-fx"` to the loop in `plugin/test/run.mjs` and run** `LUAU=C:/dev/machine/tools/luau-0.742/luau.exe node plugin/test/run.mjs` → `pixel-fx/sprite.test.luau` fails (module missing).
- [ ] **Step 3: Implement `PixelSprite.luau`** (header in FxPlayer's style: what it is, client only, require lines, what attach does; `---` doc comments on every export) and **`PixelFlipbook.luau`**.
- [ ] **Step 4: Run.** The same `run.mjs` command → every chunk and `pixel-fx/sprite.test.luau: 8 passed, 0 failed`. Then the skill-examples command from Task 4 Step 5 → passes with the two new files, and `cd server && node --test test/data-lint.test.mjs test/luau-lint.test.mjs test/script-guard.test.mjs` → PASS.
- [ ] **Step 5: Commit** (if allowed): `git commit -m "feat(pixel-fx): PixelSprite and PixelFlipbook runtime"`

---

### Task 8: Skill docs, notices, style exception, routing

**Files:**
- Create: `skills/pixel-fx/SKILL.md`, `skills/pixel-fx/references/carriers.md`, `skills/pixel-fx/references/authoring.md`
- Modify: `THIRD_PARTY_NOTICES.md`, `skills/audio-vfx/references/style-pixel.md`, `skills/audio-vfx/SKILL.md` (§6), `skills/roblox-vfx-compose/SKILL.md`, `skills/roblox-vfx-art/SKILL.md`, `skills/roblox-dev/references/routes/motion-fx.md` (Route deeper), `skills/orchestrator/SKILL.md`, `skills/orchestrator/references/tools.md`, `README.md` (line ~144 skills cell, line ~313 tree), `README.th.md`, `agents/roblox-fx.md`, the spec (corrections 1–3 and §3 "Unverified" with Task 3's findings)

- [ ] **Step 1: `SKILL.md`.** Frontmatter `name: pixel-fx`, a `description` that starts "Use when…" and names the triggers in English and Thai (pixelfx, pixel effect, sprite sheet, flipbook, เอฟเฟกต์พิกเซล, สไปรต์). Body: core principle; the workflow (setup → find → preview → export → owner OK → `asset upload` → measure served size with the `script run` snippet from spec 5.6 → `record` → install the three modules → play); sprite vs flipbook roles (spec G2, 5.5); the main session runs the CLI, `roblox-fx` places and tunes; group-owned games check (spec 5.6); a `--!strict` ```` ```luau ```` usage example for each module (it is compiled and type-checked).
- [ ] **Step 2: `references/carriers.md`.** Sprite rules (5.3), the flipbook rules and recipe (5.4 with correction 1), sizing in studs (`pxStuds`, the 2 × Size rule), served-size check, and what Task 3 measured (cell order, OneShot timing, framerate cap) with the date.
- [ ] **Step 3: `references/authoring.md`.** Line 1: `Adapted from pixelfx (https://github.com/patch-gg/pixelfx, commit 5294518) skills/pixelfx/SKILL.md and docs/AUTHORING.md, MIT © 2026 Patch and Hugo Duprez.` Keep the authoring loop (new → render/preview → check → iterate) mapped to our commands and the custom-effect folder rules (correction 4). Leave out the Patch publishing step and every remote install command.
- [ ] **Step 4: `THIRD_PARTY_NOTICES.md`.** A `## pixelfx` entry in the file's format: what is used (fetched at runtime at the pinned commit, not vendored; `authoring.md` adapted), the MIT text, the NOTICE credits (Sprite Fusion, Hollow Crown), and that the gallery font is not used.
- [ ] **Step 5: `style-pixel.md`.** A new section "pixelfx exception (owner, 2026-12-08)" with the seven bullets of spec 5.8 and how to match the house style (`--fps 12`, master ramps via `--palette`); one-line pointers from §4, §6 and §7 to it.
- [ ] **Step 6: Routing.** One or two sentences each, all saying the same split: pixelfx library or pixelfx-authored effects → `pixel-fx`; hand-drawn/protex textures → `roblox-vfx-art`; multi-layer composed effects → `roblox-vfx-compose` (a pixel-fx flipbook can be one layer via `--compose-manifest`). `agents/roblox-fx.md`: one sentence (pixel sheets come from pixel-fx, run by the main session; the agent places and tunes them). Orchestrator `SKILL.md` and `references/tools.md`: name the skill where the other script-based VFX skills are named. READMEs: add `pixel-fx` to the skills cell and the tree line (EN) and the matching Thai list.
- [ ] **Step 7: Patch the spec** (corrections 1–3 in 5.4 and 5.5; replace §3 "Unverified" items Task 3 settled).
- [ ] **Step 8: Run the doc-facing checks.** `cd server && node --test test/lures.test.mjs test/data-lint.test.mjs test/luau-lint.test.mjs test/script-guard.test.mjs` → PASS; skill-examples command → PASS; `claude plugin validate .claude-plugin/plugin.json` → valid.
- [ ] **Step 9: Commit** (if allowed): `git commit -m "docs(pixel-fx): skill, carriers, authoring, style exception, routing"`

---

### Task 9: Full checks and review

- [ ] **Step 1:** `cd server && npm test` → all pass (the pixel-fx CLI tests run, not skipped, on this machine).
- [ ] **Step 2:** `LUAU=C:/dev/machine/tools/luau-0.742/luau.exe node plugin/test/run.mjs` → 0 failed; skill-examples command → pass; `luau-compile --null plugin/RobloxMCP.lua` unchanged (no plugin edits).
- [ ] **Step 3:** `git status` shows only the files in the File map (nothing under pixelfx's checkout, no generated PNGs in the repo).
- [ ] **Step 4:** Review the whole branch against the spec, this plan's Review Focus and Global Constraints (`/code-review high` or a fresh reviewer on the most capable model); fix what it confirms; re-run Steps 1–2.

---

### Task 10: Studio acceptance 2–4 and hand-off

Needs the owner: the same user-owned test place and an OK before each upload.

- [ ] **Step 1:** Export `impacts/crit-hit` (sprite) and a recoloured spray flipbook (`pickups/coin-spin` or the `find` hit the owner prefers) into a scratch game folder under the scratchpad; list the pages to upload with their sizes and ask the owner for the OK.
- [ ] **Step 2:** Upload each page (`asset upload`), measure the served size with the spec 5.6 snippet (`script run`), `record` it. Acceptance 4 = every page served at its file size (or recorded `servedVerified: false` with the reason).
- [ ] **Step 3:** Acceptance 2: install `PixelSprite` + the generated module into the test place (`script write`), attach crit-hit to a part's BillboardGui, play in a client test: crisp, colours match the obby result (no dark dust), plays once, hides. Screenshots.
- [ ] **Step 4:** Acceptance 3: `PixelFlipbook.apply` + `burst` on an emitter: crisp near and far, no dark fringe, particle size matches the art (2 × Size). Screenshots.
- [ ] **Step 5:** Add the results to `references/carriers.md` (dated), re-run Task 9 Steps 1–2, show the owner the screenshots and the summary, and ask about commit/merge (nothing is pushed or merged without the owner's word).
