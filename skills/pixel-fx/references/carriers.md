# pixel-fx carriers: sprite and flipbook rules

What `export` builds for each Roblox carrier, why, and what Studio measured. Read `SKILL.md` first for the workflow.

## 1. Sprite sheet (a Pixelated `ImageLabel`)

1. Render at the effect's fps (or `--fps`) with no background and read the transparent frames. Body effects stop here unless `--allow-body`.
2. Trim every frame to the union bounding box of the non-transparent pixels across all frames, plus 1 px, and shift the pivot by the same amount. A one-shot's final empty frame is dropped.
3. Pick the column count that fits the most frames on a page within 1024 x 1024, then the smallest page area. If one page cannot hold every frame the sheet splits into pages (each 1024 or less on both sides); above 4 pages the CLI warns and suggests a lower `--fps`.
4. Pixels are copied unchanged: straight alpha, 1 art pixel = 1 image pixel. Fully transparent pixels get colour bleed (harmless on a Pixelated label, needed if the sheet is ever filtered). The CLI never calls pixelfx's `spriteSheet`: it premultiplies alpha, which made dark dust and glows in the obby trial.
5. Output `<Name>.png` (or `<Name>_p<i>.png`) and the manifest entry: `cellW, cellH, cols, rows, frames, framesPerPage, fps, loop, pivot`.

On screen the label is Pixelated (nearest-neighbour), shows one cell (`ImageRectSize`), and moves `ImageRectOffset` one cell per frame. `ImageRectOffset` and `ImageRectSize` are in **served** pixels, which is why the served size must equal the file's size (section 5).

## 2. Flipbook (a `ParticleEmitter`)

Roblox particles have no `ResampleMode`: the texture filters bilinearly. Pixel art stays crisp only when it is upscaled nearest-neighbour before upload, by a whole factor k.

1. Render once at the natural fps to measure. Trim to the union bounding box. With `--anchor center` (the default for flipbooks, since a particle is centred on its position) pad so the pivot is the frame's centre; `--anchor pivot` skips the padding. Call the result w x h art pixels.
2. **Scale.** For a grid g (2, 4, 8) on a 1024 sheet, `k(g) = min(8, floor((1024 / g - 2) / max(w, h)))`. Each frame gets a 1 px **unscaled** gutter on each side, so the sheet fits when `g * (k * max(w, h) + 2) <= sheet`. **k of at least 2 is the crisp floor**: a grid below it is not offered. With `--allow-soft`, k = 1 is allowed and the manifest marks the asset `soft` (Roblox filters it).
3. **Cell count** N in {4, 16, 64} (grid g = square root of N): `--frames`, or by default the largest N not above the effect's natural frame count whose grid reaches k of at least 2. If no grid reaches it (not even Grid2x2) the export fails with "too big for a crisp flipbook: export as sprite, or pass --allow-soft". Grid8x8 is allowed (the pixelfx exception).
4. **Re-time to exactly N cells.** Render at `fps = N / duration`, for loops and one-shots alike. A one-shot then renders N + 1 frames (`round(duration * fps) + 1`); the CLI keeps the first N. The last render frame falls at the particle's death (section 4), so it is dropped whatever it holds: empty for most one-shots, a held pose for some (`spawn/coin-drop`, `spawn/egg-hatch`). A loop renders N frames. Roblox plays any `FlipbookFramerate` in Loop mode (40, 60 and 120 measured on 2026-12-09; cells are skipped above the client's frame rate); the toolkit caps loops at 30 cells per second by choice, to keep the owner's 30 fps pixelfx look. When a loop's `N / duration` is above 30 the next smaller N is used instead, so the loop does not play faster than the look allows.
5. **Sheet side** S = the smallest of 256, 512, 1024 that holds g cells of `k * max(w, h) + 2` px (the 1 px gutter on each side is not scaled). Upscale nearest-neighbour by k, centre each frame in its cell, keep the gutter transparent.
6. Colour bleed into the transparent pixels (alpha stays 0).
7. The manifest records the loss (natural frames to N, scale k, `soft`) and the recipe that `PixelFlipbook.apply` sets:
   - texture: `Texture` = the image id; `FlipbookLayout` Grid{g}x{g}; `FlipbookMode` OneShot (one-shot) or Loop; `FlipbookFramerate` the recipe's fps, at most 30; `FlipbookBlendFrames` false (a cross-fade smears pixel frames); `FlipbookStartRandom` true for loops.
   - look: `LightEmission` 0, `LightInfluence` 0, `Orientation` FacingCamera, `Rotation` and `RotSpeed` 0, `Squash` 0, `Transparency` 0, `Size` constant (section 3).
   - timing: `Lifetime` = the effect's duration for a one-shot (OneShot spreads the N cells over it); for a loop, a whole number of loop periods chosen by the caller, default 1 (the recipe's `lifetime` is one period; override `lifetime` for more).
   - spray defaults the caller overrides per use: `Rate` 0 (bursts via `PixelFlipbook.burst`), `Speed`, `SpreadAngle`, `Acceleration`, `Drag`, `LockedToPart` false.

The texture must be straight alpha, with colour bleed under the transparent pixels, because bilinear filtering blends in the colour of neighbouring transparent texels.

## 3. Sizing in studs

`pxStuds` is studs per art pixel (default 0.145, set once per game in `art/pixel-fx/manifest.json`).

- **Sprite.** The billboard is `cellW * pxStuds` by `cellH * pxStuds` studs, with the sheet's pivot placed on the host (`PixelSprite.attach` computes the offset).
- **Flipbook, the 2 x Size rule.** A particle draws about **twice** its `Size` wide (confirmed in Studio on 2026-12-09: a Size 4 particle was 8 studs wide). So `Size` = the whole cell's art extent in studs divided by 2, that is `(cellPx / k) * pxStuds / 2`, where `cellPx` is the sheet side divided by the grid. The generated `PixelFxSheets` module computes it (`size`) from the manifest's geometry and current `pxStuds`, so changing `pxStuds` and re-running `export` or `record` rescales flipbooks and sprites alike.

## 4. What Studio measured (2026-12-09)

Task 3's calibration: a numbered 4x4 sheet (512x512, cells 1 to 16) on emitters with `FlipbookBlendFrames` false, in a user-owned test place.

- **Cell order is row-major from the top-left.** Over time the cells appeared in row-major order: 1, 2, 3, ... along the top row, then the next row down. `buildFlipbook` places cells that way.
- **OneShot timing.** Cell i shows during `[i * L / N, (i + 1) * L / N)` (L = Lifetime, N = cells, i from 0) and the particle dies at L. The last cell shows for a full slot, then the particle is gone. So with `Lifetime` = duration D and render fps = N / D, render frame i (time `i * D / N`) lines up with its slot, and render frame N, which is dropped, falls at the particle's death (whatever it holds, the particle never shows it). `L / (N + 1)` was ruled out.
- **OneShot ignores `FlipbookFramerate`.** With the framerate set to 30, each cell still lasted `L / N` (1.0 s), not 1/30 s. Only Loop mode uses the framerate.
- **`FlipbookFramerate` is not clamped at 30.** Loop mode read back 40 as 40 and `NumberRange(60, 90)` as 60 to 90, and rendered at the set rate (the cell advance per 0.1 s was 4 at 40 fps, 6 at 60, 12 mod 16 at 120). Above the client's frame rate cells are skipped (an unfocused Studio window stepping particles at about 30 Hz showed every 2nd cell at 60 and every 4th at 120). The cap of 30 is the toolkit's choice, not an engine limit.
- **2 x Size** confirmed (section 3).

### Acceptance with real assets (2026-12-09)

- **Served size.** Both pages were served at their file size right after upload, read with the `SKILL.md` snippet ("Measuring the served size", the EditableImage path; see section 5): the 704x931 sprite page and the 1024x1024 flipbook page. So a page of exactly 1024 px is served at 1024.
- **The sprite on a billboard** (`impacts/crit-hit`, 27 cells of 176x133). The BillboardGui is the cell times `pxStuds` (25.52 x 19.285 studs at 0.145), `StudsOffset` puts the pivot on the host, `front` moves it toward the camera (a sprite centred in a 4-stud cube with `front` 3 draws in front of the cube's face), and the label is Pixelated. Crisp and bright, no dark dust, near and far; it plays once and hides. A GuiObject host (`pxSize` 2) placed the label with its `AnchorPoint` on the pivot, and a copy at 4 fps stepped exactly 4 cells a second in both hosts.
- **Deferred signals.** The test place ran Deferred signals. `host:Destroy()` fired both `AncestryChanged` and `Destroying`, and `play()` / `destroy()` afterwards did nothing and raised no error. Scripts cannot read `Workspace.SignalBehavior`; the test told the mode by whether a `Changed` handler ran before the setter returned.
- **The flipbook** (`pickups/coin-spin` recoloured: Grid4x4, k 3, a 1024 sheet, Loop at 10 fps, Lifetime 1.6, Size 6.1867). Crisp near and far, no dark fringe. Side by side at the same depth, one particle at the recipe Size and a Pixelated BillboardGui showing the same 256-px cell at 2 x Size (12.373 studs) drew the coin at the same width (its shadow 48 px on both), so 2 x Size holds for a real asset at the recipe Size. Eight stacked particles looked about 12% bigger because their glow alpha adds up, not because of size.
- **A fresh upload.** For about a minute after upload the emitter logged "Asset content representation is being generated" while EditableImage could already read the image. Particle textures can lag a new upload; replay before judging.
- **Choosing a spray source.** `pickups/coin-spin` bakes its floor shadow into every cell, so each particle of a coin spray carries a dark dash under the coin. For sprays, pick an effect without a floor shadow (or author one).
- **Not checked in Studio:** the shared Heartbeat connecting and disconnecting (internal state). A throwaway mock harness checked it during the build (Task 7), but no committed test covers it; Studio playback at 4 fps shows the connect side works.

## 5. Served-size check

Images over 1024 px are served scaled down (1280x512 came back 1023x409 in the obby trial), and then every `ImageRectOffset` slices wrong. After each upload, measure the served size with the `script run` snippet in `SKILL.md` (an `EditableImage`'s `Size`, else a Pixelated `ImageLabel`'s `ContentImageSize` after `PreloadAsync`) and pass it to `record --served WxH`. A mismatch with the file's size fails the record and means the sheet is not usable as built. If neither method can measure it, `record` stores `servedSize: null, servedVerified: false` and every later `export` and `record` warns that the page's served size is not verified; sheets are 1024 or less by construction, so that is a warning, not a stop. An exactly-1024 side is served unscaled (measured 2026-12-09, section 4).

## 6. Particle limits to keep in mind

- Particle `Lifetime` is capped (about 20 s). A persistent single looping effect on particles would need re-emits that pop: use the sprite carrier.
- `Orientation` FacingCamera, `Rotation` 0 and `Squash` 0 matter: a turned or squashed sprite shows a tilted or stretched pixel grid.
- A flipbook texture is shared by every particle of an emitter; a game with many different flipbooks gets one emitter per recipe.
