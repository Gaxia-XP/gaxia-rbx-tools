# pixel-fx: pixelfx effects for Roblox (design)

Date: 2026-12-08 · Branch: `feat/pixel-fx` (from `origin/main` 935f018) · Status: approved by the owner on 2026-12-08; Studio acceptance 1-4 passed on 2026-12-09. Base: `origin/main` 935f018 (the branch was fast-forwarded from 6a9a067 before its first commit)

## สรุปภาษาไทย

- **ทำอะไร:** skill ใหม่ `pixel-fx` + Node script ที่เอาเอฟเฟกต์จาก [pixelfx](https://github.com/patch-gg/pixelfx) (MIT, 244 เอฟเฟกต์) มาเปลี่ยนสี, render, แล้วส่งออกเป็นของที่ Roblox ใช้ได้ทันที 2 แบบ: **sprite sheet** สำหรับ ImageLabel แบบ Pixelated (BillboardGui ในโลก หรือ ScreenGui) และ **flipbook** สำหรับ ParticleEmitter (Grid2x2/4x4/8x8) พร้อม Luau module ที่เล่น sprite และตั้งค่า particle ให้
- **ทำไม:** obby-for-robux ใช้ crit-hit ได้แล้ว แต่ทำมือ (render → `pack.py` → upload → เขียน Luau เอง) และเจอบั๊กสีมืดกับรูปเกิน 1024px ชุดเครื่องมือนี้ทำทุกขั้นนั้นให้เกมถัดไปในคำสั่งเดียว และกันบั๊กทั้งสองไว้ตั้งแต่ต้นทาง
- **ไม่ทำ:** ไม่เพิ่ม MCP tool/action (schema เหลือน้อย), ไม่ vendor โค้ด pixelfx เข้า repo, ไม่อัปโหลดเองโดยไม่ถามเจ้าของ, ไม่ทำขั้น "publish on Patch" ของ skill ต้นฉบับ
- **เจ้าของตัดสินแล้ว (2026-12-08):** ทำทั้ง 2 แบบ, ใช้วิธี "skill + script", งานเปลี่ยนชื่อเป็น gaxia-rbx-tools แยกไปอีก session (ไฟล์ใหม่ที่นี่ใช้ชื่อปัจจุบัน `roblox-mcp` ไปก่อน), และ **หน้าตาแบบ pixelfx เป็นข้อยกเว้นของคู่มือ style-pixel** (30 fps, แสงโปร่งแสง, สีอะไรก็ได้, pixel ขนาดตัวละคร ~0.145 stud) เกมที่อยากเข้าชุดสไตล์บ้านสั่ง `--fps 12` และ palette ของเกมเองได้
- **บทบาทของ 2 แบบ:** เอฟเฟกต์เดี่ยวที่จุดเดียว (hit, คบเพลิง, เหรียญหมุน, level-up) ใช้ sprite บน BillboardGui/ScreenGui ส่วน flipbook ใช้กับละอองหลายอนุภาคขนาดเล็ก (เหรียญกระจาย, ประกายไฟ, ฝุ่น) และต้องขยายได้อย่างน้อย ×2 ไม่งั้นปฏิเสธแล้วแนะนำ sprite

## 1. Intent

The owner saw OOSKILL's guide to pixelfx and wants it turned into a toolkit inside this repo (to be renamed gaxia-rbx-tools). pixelfx is a code-driven pixel-art effects library: each of its 244 effects (21 categories) is a JavaScript module that draws frames, can be recoloured with a palette, and exports a sprite sheet. It also ships a Claude Code skill for authoring new effects.

The owner already shipped one pixelfx effect by hand: obby-for-robux plays `impacts/crit-hit` on every monster hit (2026-12-07, `C:\dev\Roblox\obby-for-robux\art\world1-sprites\pixelfx-trial\README.md`, `src/ReplicatedStorage/Modules/Sprites.luau`, `SpriteClient.client.luau`). That path took a manual render, a Python repack (`pack.py`), an Open Cloud upload, and hand-written Luau, and it hit two bugs: dark dust and glows (premultiplied alpha) and a sheet over 1024 px. The toolkit makes that path repeatable for the next pixel game, for any effect, for both Roblox carriers, with those bugs designed out.

## 2. Goals, non-goals, anti-goals

**Goals**
- G1. Find any pixelfx effect, recolour it, and look at it before committing to it (contact sheet; GIF when ffmpeg exists).
- G2. Export Roblox-ready assets for both carriers, chosen per effect:
  - **sprite**: a sheet for a Pixelated `ImageLabel` stepped through `ImageRectOffset` (in a `BillboardGui`, `SurfaceGui` or `ScreenGui`). Keeps every frame at full quality. The carrier for any single effect at one spot (hits, torches, spinning pickups, level-ups, UI bursts).
  - **flipbook**: a square power-of-two texture for `ParticleEmitter` with `FlipbookLayout` Grid2x2, Grid4x4 or Grid8x8. The carrier for sprays of many small particles (coin showers, sparks, dust puffs), where the emitter's spread, speed and count matter. Only small effects can be crisp on particles (5.4), so this target refuses effects it cannot upscale at least ×2.
  - "Body" effects (pixelfx paints its stock 24x38 dummy into the transparent frames: all 13 `status` effects and some `spawn`/`ice`/`scifi`) are flagged by `find` and refused by `export` unless `--allow-body` (which bakes that dummy in).
- G3. Correct output by construction: straight alpha, no side over 1024 px, crisp pixels on particles (nearest-neighbour upscale), no dark fringes (colour bleed), pivot carried through.
- G4. Author new effects with pixelfx's authoring loop, stored in the game's own repo.
- G5. Runtime: a Luau sprite player, a flipbook helper that applies the particle recipe, and a generated data module with every exported sheet.
- G6. Upload through the existing `asset upload` tool, recorded in a per-game manifest (sha256 → decal/image ids, served size), group-owned when the game is group-owned.

**Non-goals (this round)**
- A new MCP tool or action. Owner picked "skill + script"; the core is written so an action can wrap it later.
- Vendoring pixelfx into this repo.
- GIF/MP4 inside games; pixelfx's gallery; its `serve.mjs`.
- Moving the sprite player into gaxia-packages (possible follow-up; that repo is upstream of `skills/gaxia-packages`).
- Full-screen effects (weather, transitions, 320x180) as flipbooks. They may export as sprites only if they fit.

**Anti-goals** (would make it a failure even if it runs)
- Dark or black halos on any carrier.
- Blurry pixel art on particles.
- A sheet Roblox silently downscales (frames slice wrong).
- Uploading without the owner's OK; running remote install scripts (pixelfx's skill pipes `install.sh` into a shell in its "publish on Patch" step).
- Writing into another game's files or into the shared pixelfx checkout.

## 3. Constraints and facts

Facts measured on 2026-12-08 by four read-only researchers (reports in the session scratchpad; the relevant facts are copied here).

**pixelfx** (commit 5294518, v0.3.1, MIT © 2026 Patch and Hugo Duprez; NOTICE credits Sprite Fusion and Hollow Crown, both MIT)
- Node ≥ 18, only `node:` built-ins. ffmpeg only for GIF/MP4. No npm install needed (esbuild is a dev dependency for the gallery only). The gallery font `gallery/fonts/PatchPixel-Regular.woff2` is not MIT; nothing here touches it.
- `tools/lib/fxlib.mjs` exports `loadEffect(id, dir)`, `renderFrames(fx, {fps, seed, bg, margin, actor, options})`, `contactSheet`, `spriteSheet`, `writeVideo`, `save`. `renderFrames` returns `{w, h, fps, n, frames:[{t, color, clear}]}`; `clear` is the frame on transparency in **straight** alpha.
- **The premultiply bug is in `spriteSheet`** (`fxlib.mjs:170-172,224-228`): it pastes frames onto a transparent canvas with `src*a + dst*(1-a)`, which multiplies colour by alpha again. Every translucent pixel in its sheets is premultiplied (measured: 134,211 of 134,211 in crit-hit). The toolkit never calls `spriteSheet`; it lays out `clear` frames itself, so no after-the-fact un-premultiply (which loses precision at low alpha) is needed.
- Frame count is `max(1, round(duration*fps) + (loop ? 0 : 1))`; one-shots end on an empty frame. All effects are 30 fps. Motion does not depend on fps (simulations sub-step at ≥ 120 Hz), so rendering at another fps re-times an effect to an exact frame count.
- Sizes: width 56–480 (median 172), height 32–320 (median 112), frames 10–360 (median 73). Only 4 effects have power-of-two frames; 155 of 244 default sheets exceed 1024. Pivots (`meta.origin`) sit mostly near the bottom (feet/floor).
- 37 effects read `o.actor` and paint pixelfx's stock 24x38 dummy (all 13 `status`, some `spawn`/`ice`/`scifi`). The builder check ran `renderFrames` on four of them: the `actor` render option changes only the backdrop-composited `color` frames; the transparent `clear` frames are byte-identical with it on or off, and still contain the dummy (`status/frozen`) or flames shaped around it (`status/burning`). So no render flag removes the body.
- Effect modules import the core relatively (`"../../core/index.js"`); 204 library effects also import their category's `./_lib.js`, and some import other effects. An effect file therefore only loads from inside a pixelfx tree at `src/fx/<cat>/<name>.js`, and `tools/check.mjs` only finds effects under its own `src/fx`.
- `check.mjs` validates meta, determinism, drawing outside the canvas, loop seams, clean one-shot ends, frame time.

**Roblox** (sources: this repo's `skills/roblox-vfx-art/references/engine-facts.md`, `skills/audio-vfx/references/style-pixel.md`, the obby work; "unverified" marks what still needs a Studio check)
- Images over 1024 px are served scaled down (1280x512 came back 1023x409 in obby). `ImageRectOffset/Size` are in served pixels.
- `ParticleEmitter` has no `ResampleMode`: textures filter bilinearly, so pixel art must be nearest-neighbour upscaled before upload. `ImageLabel.ResampleMode = Pixelated` keeps 1:1 art crisp.
- Flipbooks: `FlipbookLayout` None, Grid2x2, Grid4x4, Grid8x8 (Custom exists but is undocumented here, so unused). `FlipbookBlendFrames` defaults to true and must be false for pixel art. OneShot spreads the cells over the particle's Lifetime. `FlipbookFramerate` is a NumberRange; Roblox plays any value in Loop mode (40, 60 and 120 measured 2026-12-09; cells skip above the client frame rate) and the toolkit caps loops at 30 cells/s by choice, to keep the owner's 30-fps pixelfx look. Texture must be straight alpha; transparent pixels need colour bleed under bilinear filtering. A particle draws about 2 × `Size` wide (`skills/roblox-vfx-art/references/engine-facts.md`; confirmed in Studio 2026-12-09). Particle Lifetime is capped (about 20 s), so a persistent single looping effect on particles needs re-emits that pop; that is why single effects use the sprite carrier.
- The house pixel style (`skills/audio-vfx/references/style-pixel.md` §1, §4, §6) asks for 8–12 fps stepped motion, no translucency, master-palette ramps only, 1 art px = the detail voxel, Grid2x2/4x4 at 10 fps and the roblox-vfx-art gates before upload. **The owner ruled on 2026-12-08 that pixelfx output is an exception** (5.8).
- Upload: `asset upload` creates a Decal through Open Cloud, then the plugin resolves the Image id (`server/server.mjs:321-349`, `RobloxMCP.lua:21995-22023`). Group-owned needs `ROBLOX_OPEN_CLOUD_CREATOR_TYPE=Group` and the group id; user-owned images do not load in group-owned games. An uploaded image cannot be replaced; a rebuild is a new asset.
- Verified in Studio 2026-12-09 (Task 3, `.superpowers/sdd/2026-12-08-pixel-fx-toolkit/task-3/acceptance.md`): cell order is row-major from the top-left; OneShot shows cell i during [i·L/N, (i+1)·L/N) and dies at Lifetime L; OneShot ignores `FlipbookFramerate`; a particle draws 2 × `Size`; `FlipbookFramerate` is not clamped at 30 in Loop mode.
- Verified in Studio 2026-12-09 (Task 10): a 1024x1024 page is served at 1024x1024 (`skills/pixel-fx/references/carriers.md` section 4).

**This repo**
- Schema headroom: 1,031 characters on `origin/main`, 5 on `feat/official-bridge` (#176). A new action would have to shorten other tools.
- `agents/roblox-fx.md` has no Bash, so script-based skills run in the main session (as `roblox-vfx-art` and `roblox-vfx-compose` do today).
- Every ```` ```luau ```` block and `.luau` file under `skills/` is compiled, `--!strict` ones are type-checked, and the corpus is also scanned by `data-lint`, `luau-lint` and `script-guard` tests (no `LoadAsset`, no `loadstring`, no `.Source` writes).
- CI runs `cd server && npm test` (`node --test test/*.test.mjs`) on Linux, Node 22. Python is not in CI.
- Third-party material: credited in `THIRD_PARTY_NOTICES.md`, with first-line attribution in files that adapt it.

## 4. Approaches

| | What | Trade-off | Verdict |
|---|---|---|---|
| A | Skill `pixel-fx` + Node CLI + Luau runtime; uses existing `asset upload`, `script`, `instance`, `vfx` tools | No schema cost, no plugin/Studio re-sync, ships as a skills-only change. The main session runs the CLI; `roblox-fx` uses the results | **Picked by the owner (2026-12-08)** |
| B | New `vfx pixel` action: the server imports pixelfx and renders, packs and places in-process | Subagents can use it without Bash, but it costs ~300–500 schema characters (headroom 1,031, or 5 after #176), a plugin handler, a version bump and a Studio re-sync | Not now; A's core is a plain ES module so B can wrap it later |
| C | A and B together now | Most work, same schema problem | Rejected |

**Where pixelfx comes from** (my call): a pinned checkout fetched on first use, not vendored.
- `pixelfx-rbx setup` clones `https://github.com/patch-gg/pixelfx` and checks out commit `5294518…` (full SHA pinned in the script) into `%LOCALAPPDATA%\Roblox-MCP\pixelfx\<sha>`; it verifies `git rev-parse HEAD`. `--pixelfx <dir>` or `PIXELFX_DIR` overrides the location (for an existing clone).
- Why: the source is 2.9 MB / 281 files, and the plugin cache keeps a copy per version; the git SHA pins content; licences stay with the upstream tree. Vendoring is the fallback if fetching on first use proves a problem.
- The CLI imports `tools/lib/fxlib.mjs` and `src/core` from the pinned tree for library effects. It never runs `serve.mjs`, `build-gallery.mjs`, `index.mjs` or any npm command, and never writes inside the pinned tree.
- **Staging tree for custom effects:** `setup` also makes `…\pixelfx\<sha>-stage`, a plain copy of the pinned tree (re-made when missing or when its recorded sha differs). Custom effects are copied into the stage at `src/fx/<cat>/<name>.js` before `preview`/`export`/`check`, so they load exactly like library effects (relative imports of `../../core/index.js`, `../<cat>/_lib.js` and other effects all work), and pixelfx's own `tools/check.mjs` and `tools/new.mjs` run with the stage as their working tree. Custom category names must not collide with library categories (the CLI refuses a custom id that already exists in the library). The stage is disposable; nothing in it is the source of truth.

## 5. Design

### 5.1 Files

```
skills/pixel-fx/
  SKILL.md                     workflow, triggers (EN + Thai), when sprite vs flipbook
  references/carriers.md       sprite and flipbook rules, the particle recipe, sizing in studs
  references/authoring.md      new-effect loop, adapted from pixelfx's SKILL.md (MIT, credited on line 1; Patch publishing removed)
  scripts/pixelfx-rbx.mjs      CLI entry
  scripts/lib/*.mjs            pure modules: layout, scale, bleed, png encode, manifest, luau codegen, pixelfx loader
  runtime/PixelSprite.luau     --!strict sprite player (client)
  runtime/PixelFlipbook.luau   --!strict emitter recipe helper
server/test/pixel-fx.test.mjs  unit tests for scripts/lib (runs in CI)
THIRD_PARTY_NOTICES.md         pixelfx entry (fetched at runtime, MIT text, NOTICE credits)
```

Edits elsewhere:
- `skills/audio-vfx/references/style-pixel.md`: a new section "pixelfx exception" (5.8) plus pointers from §4/§6/§7. Not a rewrite of the house rules.
- Routing text so agents never get two workflows for one job: `skills/audio-vfx/SKILL.md` §6, `skills/roblox-vfx-compose/SKILL.md` and `skills/roblox-vfx-art/SKILL.md` (pixelfx library or pixelfx-authored effects → pixel-fx; hand-drawn/protex textures and multi-layer composed effects → art/compose), `skills/roblox-dev/references/routes/motion-fx.md`, `skills/orchestrator/SKILL.md` + `references/tools.md`.
- `README.md` and `README.th.md` skill lists; `agents/roblox-fx.md` (one sentence: pixel sheets come from pixel-fx, run by the main session; the agent places and tunes them).

### 5.2 CLI (`node skills/pixel-fx/scripts/pixelfx-rbx.mjs <command>`)

| Command | Does |
|---|---|
| `setup` | Fetch or verify the pinned pixelfx checkout and the stage; report ffmpeg presence |
| `find <words…>` | Search id/name/desc/tags; print id, loop/once, size, frames@fps, `body` flag, whether a crisp flipbook is possible, description |
| `preview <effect> [--palette hex,…] [--opts JSON] [--fps N] [--seed N] [--gif]` | Contact sheet PNG (+ GIF) into the out dir |
| `export <effect> --target sprite\|flipbook\|both [--name Name] [--palette…] [--opts…] [--fps N] [--frames 4\|16\|64] [--anchor pivot\|center] [--allow-body] [--allow-soft] [--compose-manifest path] [--manifest path] [--out dir]` | Write the PNG(s), add or update the manifest entry, regenerate the Luau data module |
| `new <dir>/<cat>/<name> [--loop]` | Write a new effect from pixelfx's template into the game's folder (generated by pixelfx's `new.mjs` in the stage, then moved) |
| `check <effect>` | Run pixelfx's `check.mjs` on a library or custom effect (in the stage) |
| `record --manifest m --name N --page i --decal ID --image ID [--served WxH]` | Store upload results; fail if a measured served size ≠ file size |

`<effect>` is a library id (`impacts/crit-hit`) or a path to a custom effect file.

**Custom effects** live in the game's repo (default `art/pixel-fx/effects/<cat>/<name>.js`) and are written exactly like upstream effects, with upstream's relative imports, as if they sat in pixelfx's `src/fx/<cat>/`. They run through the stage (4).

**Manifest** (default `art/pixel-fx/manifest.json` in the game repo; schema id `gaxia.pixelfx.manifest/1`): per exported asset its name, source (id or file path + sha256, pixelfx commit, options, seed, fps), target, geometry, pages (file, sha256, size, decalId, imageId, servedSize, servedVerified), and for flipbooks the particle recipe and the loss report. `export` keeps upload fields when the page's sha256 is unchanged and clears them (marking the entry stale) when it changed.

**Compose hand-off:** `--compose-manifest <path>` also writes or updates a `gaxia.vfx.manifest/1` file (the texture manifest `skills/roblox-vfx-compose/scripts/recipe2luau.py --manifest` reads) with one texture role per flipbook asset and its `imageId`, so a composed multi-layer effect can use a pixel-fx flipbook as one layer. The builder matches the exact schema from `recipe2luau.py`.

### 5.3 Sprite target

1. Render at the effect's fps (or `--fps`) with `bg: none` and read the `clear` frames. Body effects stop here unless `--allow-body`.
2. Trim every frame to the union bounding box of non-transparent pixels across all frames, plus 1 px; shift the pivot by the same amount. Drop the final empty frame of a one-shot.
3. Choose the column count that fits the most frames per page within 1024x1024, then the smallest page area. If one page cannot hold all frames, split into pages (each ≤ 1024 on both sides) and warn above 4 pages, suggesting a lower `--fps`.
4. Pixels are copied from `clear` unchanged (straight alpha, 1 art pixel = 1 image pixel). Fully transparent pixels get colour bleed (harmless on Pixelated labels, needed if the sheet is ever filtered).
5. Output `<Name>.png` (or `<Name>_p<i>.png`) and the manifest entry: `cellW, cellH, cols, rows, frames, framesPerPage, fps, loop, pivot`.

### 5.4 Flipbook target

1. Render once at the natural fps to measure: trim to the union bounding box (as 5.3); with `--anchor center` (default for flipbooks, since a particle is centred on its position) pad so the pivot is the frame's centre; `--anchor pivot` skips the padding. Call the result w × h art pixels.
2. Scale: for a grid g (2, 4, 8) on a 1024 sheet, k(g) = min(8, ⌊(1024/g − 2) / max(w, h)⌋) (a 1 px gutter on each side, not scaled with the art). **k ≥ 2 is the crisp floor:** a grid below it is not offered; with `--allow-soft`, k = 1 is allowed and the manifest marks the asset `soft`.
3. Cell count N in {4, 16, 64} (grid g = √N): `--frames`, or by default the largest N ≤ the effect's natural frame count whose grid reaches k ≥ 2. If no grid reaches k ≥ 2 (even Grid2x2), fail with "too big for a crisp flipbook: export as sprite, or pass --allow-soft". Grid8x8 is allowed (pixelfx exception, 5.8).
4. Re-time so the render has exactly N frames: loop → fps = N / duration; one-shot → fps = N / duration as well (a one-shot then renders N + 1 frames; keep the first N cells and drop render frame N, which falls at the particle's death and is never shown, whether it is empty or a held pose; `(N − 1) / duration` would leave N − 1 cells). Roblox plays any `FlipbookFramerate` in Loop mode (40/60/120 measured 2026-12-09; cells skip above the client frame rate); the toolkit caps loops at 30 cells/s by choice, to keep the owner's 30-fps pixelfx look, so if a loop's N / duration is above 30, pick the next smaller N.
5. Sheet side S = the smallest of 256, 512, 1024 that holds g cells of (k·max(w,h) + 2) px (a 1 px gutter on each side, unscaled); nearest-neighbour upscale by k; centre each frame in its cell; keep the 1 px gutter transparent.
6. Colour bleed into transparent pixels (alpha stays 0).
7. The manifest records the loss (natural frames → N, scale k, `soft`) and the recipe:
   - texture: `Texture` = imageId; `FlipbookLayout` Grid{g}x{g}; `FlipbookMode` OneShot (one-shot) or Loop; `FlipbookFramerate` NumberRange(fps) (at most 30 by the toolkit's cap, step 4); `FlipbookBlendFrames` false; `FlipbookStartRandom` true for loops.
   - look: `LightEmission` 0; `LightInfluence` 0; `Orientation` FacingCamera; `Rotation`/`RotSpeed` 0; `Squash` 0; `Transparency` 0; `Size` constant = the whole cell's art extent in studs ÷ 2 (particles draw about 2 × Size; checked in acceptance), using `pxStuds` (5.8).
   - timing: `Lifetime` = duration for a one-shot (OneShot spreads the N cells over it); for a loop, a whole number of loop periods chosen by the caller (default 1).
   - spray defaults the caller overrides per use: `Rate` 0 (bursts via `EmitCount`), `Speed`, `SpreadAngle`, `Acceleration`, `Drag`, `LockedToPart` false. Persistent single loops at one spot are not a flipbook job (5.5 uses sprites for those).

### 5.5 Luau runtime

`PixelSprite.luau` (client ModuleScript, `--!strict`):
- `type SheetDef = { images: {string}, cellW: number, cellH: number, cols: number, rows: number, frames: number, framesPerPage: number, fps: number, loop: boolean, pivotX: number, pivotY: number }`
- Pure helpers, unit-testable: `frameAt(def, age): number?` (wall clock; skips frames after a hitch; nil when a one-shot ends) and `rectFor(def, frame): (pageIndex, offsetX, offsetY, sizeX, sizeY)` (numbers, not Vector2s, so the pure helpers run in the plain `luau` CLI test; the player builds the Vector2 only when the frame changes; `PixelSprite` touches no Roblox global at load time).
- `PixelSprite.attach(host, def, opts) -> Player`. Host is a `BasePart`/`Attachment` (creates one `BillboardGui` with a Pixelated `ImageLabel`, `LightInfluence` 0, `AlwaysOnTop` false, size from `opts.pxStuds`, pivot placed with `(pivot − cell/2)·pxStuds` offsets, camera-space Z nudge `opts.front`) or a `GuiObject` (creates an `ImageLabel` inside it, size from `opts.pxSize`, `AnchorPoint` from the pivot). `player:play()`, `player:stop()`, `player:destroy()`.
- One shared `Heartbeat` connection (RenderStepped is for the camera only, `skills/scripting/SKILL.md` §3) drives every playing player; `ImageRectOffset`/`ImageRectSize`/`Image` are written only when the frame changes; visibility is toggled with `Visible` (not `Enabled`). Players destroy themselves when the host is destroyed, or leaves the DataModel after having been in it (a host built off-tree and parented after `attach` keeps its player).
- `PixelSprite.preload(defs)` wraps `ContentProvider:PreloadAsync`.
- These rules come from obby's `SpriteClient` (`C:\dev\Roblox\obby-for-robux\src\StarterPlayer\StarterPlayerScripts\SpriteClient.client.luau`), which passed its Play tests.

`PixelFlipbook.luau`: `apply(emitter, recipe, overrides?)` sets the texture, look and timing fields from 5.4 step 7 and the spray fields from `overrides`; `burst(emitter, count)` emits `count` one-shot particles. It does not pool or budget particles; games that use roblox-vfx-compose's `FxPlayer` take the flipbook as a texture role instead (5.2 compose hand-off).

Generated data module `PixelFxSheets.luau` (from the manifest; one `SheetDef` per sprite asset, one recipe per flipbook asset; image ids filled in after `record`).

Install into a game: copy the three modules into the game's source (Rojo `src/` for Rojo games, `script write` otherwise) under `ReplicatedStorage`. The skill shows the require lines.

### 5.6 Upload and verification

- Upload each page with `asset upload` only after the owner's OK for that upload (repo rule). For a group-owned game, the env must be set for a Group creator; the skill checks the place's owner first and stops with instructions if it would make a user-owned asset for a group game.
- After upload, measure the served size in Studio with a `script run` snippet (`AssetService:CreateEditableImageAsync(Content.fromUri(id)).Size`; if that is refused for the asset, a Pixelated `ImageLabel`'s `ContentImageSize` after `PreloadAsync`) and store it with `record`. A measured mismatch fails. If neither method can measure it, `record` stores `servedSize: null, servedVerified: false` and `export`/`record` keep reporting it as unverified; sheets are ≤ 1024 by construction, so this is a warning, not a stop.
- Re-exporting an unchanged sheet (same sha256) never re-uploads.

### 5.7 Tests and acceptance

Unit (CI, `server/test/pixel-fx.test.mjs`): column/page choice incl. the 1080x816 crit-hit case; trim and pivot shift; pad-to-centre; flipbook N/fps re-timing for loops and one-shots; nearest-neighbour scale and gutter; bleed leaves alpha unchanged; sprite pixels equal the source `clear` pixels (alpha identity); manifest stale-marking; Luau codegen output compiles (via the existing skill-example compile step when written under `skills/`).

Unit tests use synthetic frames (no pixelfx needed), so CI stays offline. Integration (local, skipped when no pixelfx checkout): export `impacts/crit-hit` (sprite), a small spray effect as a flipbook (for example `pickups/coin-spin` recoloured, checking which grid reaches k ≥ 2), a custom effect through the stage, and a body effect (refused without `--allow-body`); check sizes, cell counts and the manifest.

Luau: the runtime is covered by the existing skill-examples compile + strict type-check, `data-lint`, `luau-lint` and `script-guard` tests; `frameAt`/`rectFor` get a small Luau unit test.

Studio acceptance (each upload needs the owner's OK; in a user-owned test place, never a live game, so user-owned uploads load and no group env is needed; the group path is documented, not exercised):
1. **First, before building the rest of the flipbook path:** a numbered 4x4 calibration flipbook (cell index drawn in each cell) on an emitter: confirms cell order and OneShot timing. If the order is not row-major from the top-left, the layout and `rectFor` change before anything else is built on them.
2. crit-hit sprite on a part's BillboardGui: crisp, colours match the obby result (no dark dust), plays once, hides.
3. A recoloured spray flipbook burst: crisp near and far at its k, no dark fringe, particle size matches the art (checks the 2 × Size rule).
4. Served size equals file size for every page.

**Done** = unit and integration tests green, the repo's checks green (`cd server && npm test`, skill-example compile/type-check), and Studio acceptance 1–4 passed and shown to the owner. Only then ask for the merge.

### 5.8 The pixelfx style exception (owner, 2026-12-08)

pixelfx output keeps its own look, and `style-pixel.md` gets a section saying so:
- Motion at the effect's own fps (30) for sprites; flipbooks re-timed as in 5.4. Not the house 8–12 fps.
- Translucent glows, smoke and fades are allowed (they are what makes pixelfx effects read).
- Any palette (`--palette` takes any hex ramp). A game that wants its master palette passes its ramps.
- Pixel size `pxStuds` default 0.145 stud per art pixel, so pixelfx's 38 px stock dummy is about as tall as a 5.5-stud Roblox avatar; a game sets its own value once in its manifest.
- Grid8x8 flipbooks allowed; `FlipbookFramerate` follows 5.4, not the house 10.
- The roblox-vfx-art gates (T1, T2, PX.ink, PX.margin) are not run on pixel-fx sheets; pixel-fx's own checks (≤ 1024, square power of two for flipbooks, k floor, cell count) replace them.
- A game that wants pixelfx effects to match the house style exports with `--fps 12` (sprites) and its master ramps; the section shows how.

## 6. Decided by the owner (2026-12-08)

- Both carriers (sprite and flipbook).
- Approach A: skill + script; no MCP action now.
- The rename to gaxia-rbx-tools (including the plugin id) runs in its own session. Files here use the current names (`roblox-mcp`); whichever branch merges second re-runs the name sweep.
- pixelfx output is an exception to the house pixel style (5.8).

## 7. My calls (the owner can overrule any)

- Pinned fetch of pixelfx on first use plus a disposable stage copy for custom effects; nothing vendored (4).
- Manifest and custom effects live in the game's repo under `art/pixel-fx/`; custom effects use upstream's own relative imports.
- Roles: single effects at one spot → sprite; sprays of small particles → flipbook. The flipbook target refuses below ×2 upscale unless `--allow-soft`, and picks the largest scale up to ×8 within a 1024 sheet.
- Body effects (stock dummy baked into the frames) are refused unless `--allow-body`; supporting a game's own silhouette is a possible follow-up.
- Trim to the union bounding box; drop the empty last one-shot frame; flipbooks centre the pivot by default, sprites keep it; sprite sheets may span pages instead of dropping frames.
- `pxStuds` default 0.145 (5.8); particle `Size` from the whole cell ÷ 2.
- pixel-fx runs beside roblox-vfx-compose/art, with routing text in all three and a `--compose-manifest` hand-off; `PixelFlipbook` stays minimal (no pooling).
- Runtime modules ship inside the skill, not in gaxia-packages (follow-up).
- Studio acceptance in a user-owned test place, calibration flipbook first; acceptance gates the merge request.
- Skills-only change: no plugin contract change, so no version bump in this branch; release only on the owner's word.

## 8. Left to the builder

CLI flag spelling beyond the table, how `scripts/lib` is split, the bleed algorithm, whether to reuse `server/lib/png.mjs` or pixelfx's encoder, how the stage is copied (plain copy or hard links), test granularity, the exact `gaxia.vfx.manifest/1` fields (read from `recipe2luau.py`), and wording of SKILL.md.

## 9. To verify during the build

- Particle cell order and OneShot timing (acceptance 1, first): settled in Task 3. Cells run row-major from the top-left, and cell i shows during [i·L/N, (i+1)·L/N). Recorded in `skills/pixel-fx/references/carriers.md` section 4.
- The 2 × `Size` rule (acceptance 3): settled in Task 3's calibration (a Size 4 particle was 8 studs wide) and again in Task 10 with the real asset at the recipe Size (`pickups/coin-spin`, Size 6.1867, same width as a billboard at 2 × `Size`). Recorded in `carriers.md` sections 3 and 4.
- Served size at exactly 1024 (acceptance 4): settled in Task 10. The 1024x1024 flipbook page was served at 1024x1024, and the 704x931 sprite page at its file size. Recorded in `carriers.md` section 4.
- `FlipbookFramerate` cap behaviour: settled in Task 3. Roblox does not clamp it (40, 60 and 120 played at the set rate); the cap of 30 is the toolkit's choice. Recorded in `carriers.md` section 4.
- Which `find` heuristic flags body effects: a source check. Rendering confirms it only in part: the design research (section 3) rendered four flagged effects and found the dummy in `status/frozen` and flames shaped around it in `status/burning`. `isBodySource` in `skills/pixel-fx/scripts/lib/pixelfx.mjs` flags an effect whose source (or the category `_lib.js` it imports) reads `.actor`. `server/test/pixel-fx.test.mjs` checks the rule on synthetic sources (a direct `.actor` and one through `_lib.js`); `server/test/pixel-fx-cli.test.mjs`, an integration test skipped without a pixelfx checkout (so not in CI), checks that it flags `status/frozen` and every `status/` effect and not `impacts/crit-hit`, and logs the library-wide count (37 of 244). The other flagged effects were not rendered. Of the unflagged effects, only `impacts/crit-hit` and `pickups/coin-spin` were rendered (Task 10), and neither carries a body.
