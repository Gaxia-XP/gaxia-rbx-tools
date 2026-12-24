# Style: pixel and voxel effects

Square pieces on the game's grid, colors from the game's palette, change in steps. Read `SKILL.md` first (cue sheet, mixing, presets, budgets, §8 sync); this file only adds what pixel style changes. The screen pixel scale belongs to the UI skill (`ui-design/references/style-pixel.md`). The voxel sizes, the master palette (`building/references/style-pixel.md` §4), materials, Lighting, weather settings, water, lava, torch and lamp bodies and the portal frame belong to the building guide; props to modeling. An effect must share their voxel sizes and palette, so one screenshot reads as one style. This file also owns the stepped motion of moving pieces (§10) and pixel audio cues (§11).

## 1. The defining rule: one grid, one palette, steps

- **Two sizes per game**, set by the building guide (§1): the world voxel (W) and the detail voxel (v). By default W = 1 stud, with v = 0.5 (chunky) or 0.25 (fine); a block-building game uses W = 4 with v = 1.
  - One art pixel = the detail voxel (v) in the world. A world sprite's art pixel (particles, Beams, Trails) is v; a screen sprite's (§7) is the UI guide's p (CORE rule 1, world art and screen art).
  - Effect pieces are cubes of v or W, nothing else. A third size in view breaks the two-sizes rule.
- **Palette only.** Each effect names one ramp of the building guide's library (§4, the one master palette) and never defines its own hexes. Steps are shadow, shade, base, light (a 3-step ramp drops shade). Hot or new is the light step; dying steps toward shadow, so an effect cools as it ends.
- **Sprites are allowed** (CORE rule 3): pixel sprites drawn in the master palette at the art pixel, for particles, Beams, Trails and Pixelated `ImageLabel`s (§4–§7). Parts still never take a `Decal`, `Texture` or `SurfaceAppearance`.
- **Neon** goes only on light sources (lamp boxes, crystals, flame cores, portal lamp cells), lava surfaces, a pickup's 1–2 glint voxels and a big VFX moment's single core cube, under about 5% of the view (building §5). In effects that leaves a core cube: a big moment's, or a flame's.
- **Steps, 8–12 a second.** A tick is 0.1 s by default, 0.083 s for fast hits and 0.125 s for slow ambient loops. Position, size, color and frame change once per tick and hold between ticks. Never smooth easing.
- **Fade by leaving, not by alpha.** A piece drops a size, steps down the ramp, or vanishes on a tick. A half-transparent square reads as a grey ghost.
- **Restraint (the owner's rules).** One focal effect per moment; everything else smaller and fewer. Nothing covers the reward, the odds or the HUD. Never the default sparkle texture.
- The style dies from four things: soft round textures (the default sparkle, `Fire`, `Smoke`, `Sparkles`), a blurred or tilted sprite, smooth fades and eases, and colors the palette doesn't have.

## 2. Pick the carrier

| Need | Carrier | Why |
|---|---|---|
| Motion you see in steps: debris, coins, orbits, splashes | **Cubes**: anchored Parts moved by a script (§3) | Particle motion is continuous; only parts move in steps |
| Many specks, a shape that changes (star → plus → dot), loops | **ParticleEmitter** with your own pixel sprite or flipbook (§4, §6) | Frames step; one emitter is cheap |
| A straight laser, link or dash streak | **Beam** or **Trail** with no `Texture` (§5) | Docs: no texture draws a solid color, so no image is needed |
| A burst on the screen layer | Frames or a Pixelated `ImageLabel` sheet (§7) | |
| Water, lava, torch and campfire flames, rain and snow | Built parts recolored or re-posed on slow ticks; pooled cubes for weather (§9) | |
| Lids, doors, platforms, spinners, a pickup's idle | The piece itself, stepped by CFrame (§10) | |

Most moments use one carrier for the focal piece and at most one more for support.

## 3. Cube bursts from parts

- **Pool once.** Make 32 cubes per client at start, park them out of sight, and reuse them. No `Instance.new` per burst or per tick.
- **Cubes:** Shape `Block`, Size v or W, `Anchored`, `CanCollide`, `CanQuery`, `CanTouch` and `CastShadow` false, `SmoothPlastic`. `Neon` only on a core cube (§1): a big moment's (explosion, level up) or a flame's.
- **On the grid:** every face lands on the v grid. Snap each position, as the example does.
- **Turns:** Orientation 0, or a 90° step per tick (a tumble reads as a sprite flip). Never a random tilt.
- **Motion:** a burst moves a cube 4, 2, then 1 v on its first three ticks, then holds: fast first, then slow, like a pixel explosion's rings. Whole voxels keep it on the grid.
  - Rises, orbits and flames move a constant 1 v per tick.
  - Debris with gravity: after its peak, the downward steps grow (1, 2, 4 v).
- **Death:** a W cube drops to v once; every cube steps down the ramp, then parks. 3–6 ticks in all.
- **Budget:** at most 16 cubes per burst, every piece counted, and 32 stepping at once per client (the pool size; a burst that finds the pool empty plays with fewer cubes). Move them together with `Workspace:BulkMoveTo` (one call per tick).
- **Where it runs:** a LocalScript plays the burst when the server fires the effect event (`SKILL.md` §8). The server never waits on it.

```luau
--!strict
-- ============================================================
-- PixelBurst (ModuleScript)
-- Location : ReplicatedStorage/Modules/PixelBurst
-- Purpose  : A stepped cube burst for pixel-style effects. Pooled cubes jump out on
--            the voxel grid once per tick (4, 2, then 1 voxels, then hold), step
--            down a palette ramp, drop to the small size, then park.
-- API      : PixelBurst.play(origin, ramp, count, voxel, startSide)
-- Cost     : 32 cubes made once; one BulkMoveTo per tick per burst.
-- ============================================================

const Workspace = game:GetService("Workspace")

const TICK = 0.1 -- seconds per step: 10 steps a second
const STEP_VOXELS = { 4, 2, 1, 0 } -- voxels moved on each tick: fast, then slow, then hold
const POOL_SIZE = 32 -- also the most cubes stepping at once
const PARKED = CFrame.new(0, 10_000, 0) -- where idle cubes wait
const MATERIAL = Enum.Material.SmoothPlastic -- the game's flat material
const COMPASS: { Vector3 } = {
	Vector3.new(1, 0, 0), Vector3.new(1, 0, 1), Vector3.new(0, 0, 1), Vector3.new(-1, 0, 1),
	Vector3.new(-1, 0, 0), Vector3.new(-1, 0, -1), Vector3.new(0, 0, -1), Vector3.new(1, 0, -1),
}

const pool = Instance.new("Folder")
pool.Name = "PixelBurstPool"
const idle: { BasePart } = table.create(POOL_SIZE)
for i = 1, POOL_SIZE do
	const cube = Instance.new("Part")
	cube.Anchored, cube.CanCollide, cube.CanQuery, cube.CanTouch, cube.CastShadow = true, false, false, false, false
	cube.Material = MATERIAL
	cube.CFrame = PARKED
	cube.Parent = pool
	idle[i] = cube
end
pool.Parent = Workspace -- parent last

--- Returns the center that puts a cube of `side` studs with its faces on the `voxel` grid, nearest to `p`.
local function onGrid(p: Vector3, side: number, voxel: number): Vector3
	const low = p - Vector3.one * (side / 2)
	return Vector3.new(
		math.round(low.X / voxel) * voxel,
		math.round(low.Y / voxel) * voxel,
		math.round(low.Z / voxel) * voxel
	) + Vector3.one * (side / 2)
end

const PixelBurst = {}

--- Throws up to `count` cubes out of `origin` along 8 compass directions, every other cube also rising.
--- `voxel` is the game's detail voxel (v); cubes start at `startSide` (v, or the world voxel W)
--- and drop to `voxel` for the last half. `ramp` lists a library ramp's steps from light to shadow, one per tick.
function PixelBurst.play(origin: Vector3, ramp: { Color3 }, count: number, voxel: number, startSide: number): ()
	const n = math.min(count, #idle)
	const cubes: { BasePart } = table.create(n)
	const dirs: { Vector3 } = table.create(n)
	for i = 1, n do
		cubes[i] = table.remove(idle) :: BasePart
		dirs[i] = COMPASS[(i - 1) % #COMPASS + 1] + Vector3.new(0, i % 2, 0)
	end
	task.spawn(function()
		local reach = 0 -- voxels travelled so far
		const cframes: { CFrame } = table.create(n)
		for step, move in STEP_VOXELS do
			reach += move
			const side = if step > #STEP_VOXELS // 2 then voxel else startSide
			for i, cube in cubes do
				cube.Size = Vector3.one * side
				cube.Color = ramp[math.min(step, #ramp)]
				cframes[i] = CFrame.new(onGrid(origin + dirs[i] * reach * voxel, side, voxel))
			end
			Workspace:BulkMoveTo(cubes, cframes, Enum.BulkMoveMode.FireCFrameChanged)
			task.wait(TICK)
		end
		for _, cube in cubes do
			cube.CFrame = PARKED
			table.insert(idle, cube)
		end
	end)
end

return PixelBurst
```

## 4. Particle sprites and flipbooks

Flipbooks made by the `pixel-fx` skill follow "pixelfx exception (owner, 2026-12-08)" at the end of this file (Grid8x8, framerate, translucency), not this table.

| Property | Pixel value | Why |
|---|---|---|
| `Texture` | your own sprite or sheet (§6) | the default sparkle is the amateur tell |
| `FlipbookLayout` | `None`, `Grid2x2` (4 cells) or `Grid4x4` (16 cells); no `Custom` | square sheets, as the art gates need (§6) |
| `FlipbookMode` | `OneShot` for bursts; `Loop` for ambience and variant sets; never `Random` | docs: OneShot plays once over the Lifetime; Random crossfades |
| `FlipbookFramerate` | 10 (8–12) in every mode | docs cap: 30. Docs: OneShot ignores it; the compose skill lists that as open (E9), so set it anyway and both readings agree. Measured in Studio 2026-12-09 (`pixel-fx` `references/carriers.md` §4): Roblox does not clamp it at 30 in Loop mode, and OneShot ignores it |
| OneShot timing | Lifetime = **cells in the layout** ÷ 10: Grid2x2 → 0.4 s, Grid4x4 → 1.6 s. Draw fewer frames and leave the trailing cells empty: they are the cut | docs: OneShot divides the Lifetime evenly by the layout's frames, so 8 drawn frames in a Grid4x4 at 0.8 s would play at 20 fps for 0.4 s |
| `FlipbookBlendFrames` | `false` | docs: false swaps frames instantly instead of a linear crossfade |
| Variant set | `FlipbookMode` Loop + `FlipbookFramerate` 0 + `FlipbookStartRandom` true | docs: each particle shows one random static frame. Not OneShot, which ignores the framerate |
| `Size` | constant over life; the drawn width = sprite pixels × v | the shrink is drawn into the frames, so the art pixel never changes size |
| `Rotation`, `RotSpeed` | 0 | a turned sprite shows a tilted pixel grid; draw turned variants instead |
| `Squash` | 0 | it stretches the square pixels |
| `Orientation` | `FacingCamera`; `FacingCameraWorldUp` for symbols that must stay upright (+, coin) | |
| `Color` | white for a sprite with baked palette colors; a stepped ColorSequence only on an all-white speck (§6 step 5) | docs: the color applies to the texture |
| `Transparency` | 0; at most one cut to 1 | no alpha fades |
| `LightEmission` | 0 | docs: 1 is additive blending; it adds the background, so the color leaves the palette |
| `LightInfluence`, `Brightness` | 0 and 1 | the color shows as drawn under any scene light; Brightness scales the emitted light, so above 1 it drifts off the palette |
| `Speed` | short travel, under 2 studs, with `Drag` | stepped travel needs cubes (§3) |
| Bursts | `Enabled` false, an `EmitCount` attribute, `:Emit(n)` | as `SKILL.md` §6. Docs: `Rate` emits per second while `Enabled` |

- **Steps in a sequence:** a step is a pair of keypoints 0.001 apart, never two at the same time. A cut: Transparency `[[0, 0], [0.8, 0], [0.801, 1], [1, 1]]`. A color step: light until 0.5, then base, as `[[0, light], [0.5, light], [0.501, base], [1, base]]`. The tools sort keypoints by time, and a sort may swap a same-time pair, flipping the step. NumberSequence and ColorSequence take at most 20 keypoints (docs): at most 10 levels.
- **The `vfx` tool:** every particle preset uses a soft built-in texture, so a preset is only scaffolding. `properties` sets a prop on every emitter of the effect, so set the pixel props there (`Texture`, `LightEmission: 0`, `LightInfluence: 0`, `FlipbookBlendFrames: false`, `Rotation: 0`, `RotSpeed: 0`, a constant `Size`, a stepped `Color` on white specks). For an effect whose emitters differ, create each `ParticleEmitter` with `instance create` on an Attachment. Then `vfx emit` and `view screenshot` at once.

## 5. Beams and Trails in steps

- **No Texture = a solid color** (docs, Beam and Trail): a pixel laser needs no image. `FaceCamera` true, `LightEmission` 0, `LightInfluence` 0, `CurveSize0`/`CurveSize1` 0. A bent pixel line is a chain of straight beams.
- **Color bands along a line:** one textureless Beam per band, each in one palette color with `Segments` 1, on a chain of Attachments. A ColorSequence on one Beam can't make hard bands: the docs say each segment shows a transition between two colors, so every band edge blends across a segment.
- **Width in steps:** a script sets `Width0`/`Width1` once per tick, between the two grid sizes only: v → W → v → off. No tween.
- **A scrolling pixel strip** (energy, water): draw the strip with its length down the image's height (roblox-vfx-art measured the image's V axis along a Beam). `TextureMode` Wrap, `Width0`/`Width1` = the strip's pixel width × v and `TextureLength` = its pixel length × v (square texels), `TextureSpeed` 0, and a script calls `SetTextureOffset` one art pixel further each tick (1 ÷ the strip's pixel length). The texture moves in whole pixels.
- **Trail:** no Texture, `Lifetime` 0.2–0.3, `MinLength` v–W (docs: no new segment until the attachments move that far, so the segments are chunky and straight), attachments v apart (W for a big swing), `WidthScale` 1, `Transparency` 0 with one cut `[[0, 0], [0.8, 0], [0.801, 1], [1, 1]]`, `Color` stepped light → base → shade.
- **Afterimage instead of a Trail:** each tick, drop a pooled cube at the mover. Each cube steps down the ramp once per tick and parks after 3 ticks.

## 6. Textures: draw your own pixel sprite

Sheets exported by the `pixel-fx` skill skip this recipe and its gates: see "pixelfx exception (owner, 2026-12-08)" at the end of this file.

1. **Size the art:** an 8×8 canvas for specks, sparks and small symbols (a 5×5 plus), 16×16 for the hero shape and flipbook cells. Every sprite and every cell keeps an empty ring of at least 1 art pixel (docs: spacing between frames for mip filtering; the art skill's T2 asks for it on every sprite).
2. **Draw it like pixel art:**
   - 3–4 colors per sprite, all from the master palette (building §4).
   - An outline, where the sprite has one, is 1 art pixel thick in the shadow step of the sprite's own ramp, never pure black (building §4: outlines go only on sprites and on upright items 6 or more voxels wide; effect cubes, world geometry and solid 3D models get none).
   - No anti-aliasing against the background: it haloes on other backgrounds.
   - No orphan pixels (a pixel with no same-colored neighbour), except one deliberate glint.
   - Silhouette first: a bit, a plus, a star, a ring, a coin edge.
3. **Draw with `design sketch pixels=[…] palette={…} scale=16`.** Each art pixel becomes a 16 × 16 block (nearest-neighbour), so 8 → 128 px, 16 → 256 px, a 2×2 sheet of 16-px cells → 512 px, and a 4×4 sheet → 1,024 px (the cap).
   - Particles, Beams and Trails have no ResampleMode and filter bilinearly. The 16 px blocks keep the edges crisp up close.
   - A native 8 × 8 upload blurs to a smudge.
4. **Edge color:** `background="#RRGGBB00"` set to the outline color fills the transparent pixels with the outline's RGB, so a filtered edge leaks only the outline color. Upload may still blacken transparent pixels (the ImageLabel docs say so); the dark outline hides that too.
5. **Tint plan:**
   - Bake the ramp into the sprite, outline included, and keep `Color` white. One emitter per color set.
   - Only an all-white speck with no outline takes a stepped `Color`, with a white `background`. The tint applies to every pixel: a white pixel shows the palette color exactly, and any other pixel, an outline included, leaves the palette (the roblox-vfx-art skill: the tint multiplies).
6. **Upload:** `asset upload` returns the Decal and its image id; set `Texture` to the image id.
   - Each upload waits for the user's OK.
   - Never invent an id. A Creator Store sprite passes the `asset-vetting` gates first.
   - Look at the render in the place that uses it: a private image shows nothing or a placeholder.
7. **With the roblox-vfx-art skill** (the owner's VFX art flow):
   - This recipe replaces its generators, which draw soft anti-aliased art.
   - Keep these gates: T1 (square, power of two), T2 (the empty ring), T6 (grey) on a tinted speck, T9 (bytes), PX.ink ≤ 0.45 (the outline is an edge, not the body) and PX.margin.
   - Waive, citing this file, and write each waiver in the report:
     - T4: hard alpha steps are the style.
     - T7's empty frame, for the trailing empty cells of a OneShot sheet: they are the cut.
     - PX.T5.frame0, for a hit spark that opens on its biggest pose (the impact frame).
     - PX.T6.fps and roblox-vfx-compose's flipbook-fps row (row 14, U10.5): 8–12 fps is the style.
     - roblox-vfx-compose's default tells (U0.2) for a constant Size and Transparency 0, and row 13 / U2.6 (Rotation 0 with EmitCount > 1): a turned sprite tilts the pixel grid, so variety comes from drawn variants (a variant set) instead.

## 7. Screen-space effects

Sprite sheets exported by the `pixel-fx` skill keep their own fps and translucency: see "pixelfx exception (owner, 2026-12-08)" at the end of this file.

- **Sprite sheets:** an `ImageLabel` with `ResampleMode` Pixelated (nearest-neighbour; docs), `ImageRectSize` = one cell, `ImageRectOffset` moved one cell per tick, shown at the cell's art pixels × p, snapped; a ×16 sheet then maps each art pixel to p screen pixels. Nearest-neighbour filtering also keeps a transparent edge from fringing.
- **Image-free bursts:** 4–8 square Frames, 1–2 UI art pixels each (the UI guide's p), `BorderSizePixel` 0, stepped outward once per tick.
- **Fixed p:** any screen piece a moment shows (a banner, a burst) stays at the UI guide's fixed p. It changes in held steps that add pieces, move them or widen them by whole art pixels, never by a UIScale or Size scale step (CORE rule 9, screen pieces of a moment).
- **Placement:** behind or around the reward and its numbers, never over them. One screen burst at a time. No layer changes more than 25 % of the screen in one frame.
- **Flashes:** at most one per moment, in a library ramp step (§1) at Transparency 0 (CORE rule 15: no flash or fill blends over a model), for 1 tick, on top-tier moments only (roblox-vfx-compose X3). Nothing blinks more than 3 times a second.

## 8. Moments

A tick is 0.1 s. Pieces are cubes of v unless W or a sprite is named. Each moment names a library ramp (building §4), and its colors are that ramp's steps (shadow, shade, base, light). Small moments stay small; rare ones get more pieces, not more glow. Every burst stays within 16 pieces. Each moment's sound is in §11.

| Moment | Focal piece | Support | Ticks | Ramp |
|---|---|---|---|---|
| Hit | a plus spark sprite (OneShot Grid2x2 at 0.4 s: star, plus, dot, empty), 0.2–0.3 studs in front of the struck surface | 4 cubes out on the diagonals, 4 then 2 v. On a crit or a kill only, the struck model flashes once: a pooled `Highlight`, FillColor the moment's ramp light step (steel light), FillTransparency 0, OutlineTransparency 1, for 1 tick, at most 3 a second | 3 | steel (the weapon's ramp): light → base |
| Pickup | the item hops 1 v for 1 tick, then pops | 6 cubes in the item's own colors rise 1 v a tick for 3 ticks, stepping down the ramp | 4 | the item's own ramp |
| Coin | the coin rises 1 v a tick for 3 ticks, turning 90° per tick (edge-on frames read as a flip) | 4 cubes pop out at the top for 2 ticks; the HUD counter steps up by whole numbers and stays uncovered | 5 | gold accent |
| Level up (rare) | a ring of 8 cubes of W round the player, rising 1 v a tick for 6 ticks | 1 Neon core cube overhead; 1 PointLight, Brightness 2 → 1 → 0 by ticks; a UI banner built by the ui-design pixel guide (its Toast, §5 recipe 7), shown at a fixed p in up to 3 held steps (plate, then title, then text, or the plate wider by whole art pixels a tick), never a UIScale or Size scale step | 8–10 | gold accent |
| Explosion | tick 0: 1 Neon core cube of W, light; tick 1: the core turns base | 10–12 cubes (W and v) out 4, 2, 1 v, light → base → shade → shadow by tick 4 (hot pieces start at light, §1); 3 smoke cubes rise 1 v a tick and drop to v; 16 pieces at most. PointLight 3 → 1.5 → 0; optional camera kick: Humanoid `CameraOffset` 0.3, −0.3, 0 one per tick | 8–10 | lava: light → base → shade → shadow; the smoke in stone |
| Dust | 2–4 cubes at the feet, out sideways by 2 then 1 v | none | 3 | the floor's ramp (light, base), never a grey `Smoke` |
| Magic | 4–6 cubes or specks orbiting the hand or staff 45° per tick | 1 light core speck; a Loop sprite at 8 fps | loop | water or gem |
| Heal | 3 plus sprites (5×5 art pixels on an 8×8 canvas, FacingCameraWorldUp), or crossed bars (3 × 1 v), rising 1 v a tick for 3 ticks, 1 tick apart | none | 5 | grass: light → base |
| Portal (loop) | the Model `Portal_N` with its frame, its 8–10 lamp cells `Lamp_1`, `Lamp_2`, … (each its own part) and its inside part `Panel` is building §3's portal recipe; this guide adds the motion: a 2-color chase in the portal ramp's light and base steps `Lamp_1`, `Lamp_2`, … in number order, one lamp per tick (a marquee, not a flash) | on `Panel`, 2–3 nested rings that this guide builds inside the building guide's portal Model (§9): Models `Ring_1`, `Ring_2`, … from the outside in, each of 4 bars v thick, whose light color steps inward every 2 ticks | loop, on §9's ambient tick of 0.125 s | the portal recipe's ramp (gem) |
| Water splash | 4–6 cubes thrown up 2 steps, then down 2 steps | a hollow square ring on the surface stepping outward 2–3 times (4 bars, v thick, or a VelocityPerpendicular ring sprite) | 5 | water: light (foam), base |

## 9. Ambient loops: water, lava, flames, weather

Ambient pieces live in `Workspace.PixelAmbient`, in the folders `Water`, `Lava` and `Flames`: each water band and lava patch its own part, each flame a Model of cubes. The building guide makes the folders, puts the water and lava pieces in them and builds the torch and lamp bodies (each torch a Model `Torch_N`, each campfire's logs a Model `Campfire_N`); this guide builds the flame cubes in `Flames` and animates all three folders (CORE rule 8; building §3 agrees). Before it builds, it makes any missing folder (`Workspace.PixelAmbient`, `Flames`) and never a second one with the same name (CORE rule 8, missing folders): a VFX job may come before any pixel world. It builds a portal's `Ring_N` Models only inside a `Portal_N` the building guide made, never its frame, `Lamp_N` or `Panel`. With no portal, it skips the portal loop and says the frame is the building guide's (§3; CORE rule 8, portal parts). One LocalScript loop drives every ambient piece in view, on the slow tick of 0.125 s. Each tick it reads the folders' current children: instance streaming, on by default in new places, adds and removes server-built parts near each player (the streaming docs: client scripts should be tolerant of parts streaming in and out). Loops change colors and poses, never Transparency, and never tween. On the same 0.125 s tick, the same loop finds each Model `Portal_1`, `Portal_2`, … in `Workspace.PixelAmbient`, beside the folders, and reads its current children as it does the folders' (CORE rule 8). It steps the portal's parts `Lamp_1`, `Lamp_2`, … in number order (building §3 numbers them clockwise from the top left, as seen from the front) and the rings on its part `Panel` (§8).

- **Water** (the building guide's bands, in `Water`): offshore is water shade, the shore band water base, the foam row water light. Every 3 ticks the foam row and the shore band swap colors (light ↔ base); offshore never changes.
- **Lava** (in `Lava`): patches of 2 × 2 studs or more, each its own part, Neon (a lava surface). 3–5 patches step base → light → base, each 1 tick after the last, every 3 ticks. A bubble: one lava-light cube of v rises 1 v a tick for 2 ticks, then parks; at most one per patch a second.
- **Torch flame** (in `Flames`; replaces `Fire`; on the building guide's torch): find each `Torch_N` and `Campfire_N` by name and build its flame cubes as a Model with the same name in `Flames` (CORE rule 8, fires).
  - One Neon core cube of v in lava light at the wick, and 2–4 cubes of v above it in lava base and shade. A 1-voxel flame core is exempt from the lava hazard rule (building §5).
  - Draw 2–3 poses: the top cube 1 v left, right or up. Every 1–2 ticks show another pose, never the same one twice in a row.
  - One PointLight in the core, steady: a light that steps on ticks reads as a strobe.
- **Campfire:** the same flame, 3 or 5 cubes wide (odd, so it centres on the middle cell of the 5 v campfire) over building §3's campfire logs (the Model `Campfire_N`, 4 parts), still one core cube. An ember: one lava-light cube of v rises 1 v a tick for 3 ticks, then parks, every 4–6 ticks.
- **Weather** (CORE rule 9: the falling cubes are this guide's): rain or snow is pooled cubes of v in water light or snow light, falling whole v per 0.125 s tick in a column round each player, run by the client loop. A cube parks when it lands, and the drops share §3's 32-cube pool. The client loop reads Workspace's `PixelWeather` attribute each tick and runs only while it is "rain" or "snow" (building's server Script sets it, in the same step as its Atmosphere and Brightness switch, building §12; CORE rule 8, weather signal).

## 10. Moving pieces in steps

Lids, doors, platforms, spinners and pickups move like effects: whole steps on ticks, held between them, set by CFrame (`PVInstance:PivotTo` for a Model, `Workspace:BulkMoveTo` for many parts). Never `TweenService`, constraints or easing. A tick is 0.1 s (10 a second) unless named.

- **Where they live** (CORE rule 8). Moving pieces live in `Workspace.PixelMoving`, in the folders `Doors`, `Platforms`, `Spinners`, `Pickups` and `Chests`. Each door leaf, platform (elevators and falling platforms too), spinner, pickup and chest is its own Model, and a chest's lid is a Model named `Lid` inside the chest. The building and modeling guides put their pieces there; each script here reads its folders' current children every tick, as §9 does.
- **Names give the kind** (CORE rule 8). Each script reads the kind from the Model's name: in `Platforms`, `Platform_N` moves, `Elevator_N` rises and `Falling_N` drops; in `Doors`, `Door_N` swings and `SlideDoor_N` slides. The travel (whole W) is a constant in the stepping Script, from the building job's answer.
- **Who runs it.** A piece players stand on, collide with or get hurt by (doors, platforms, elevators, spinners) is stepped by a server Script, so every player meets the same collision. A cosmetic piece (a chest lid, a pickup's idle) is stepped by the client loop.
- **On the grid.** A sliding piece moves whole v, so its faces stay on the grid. A turning piece may pose at any angle while it moves, held per tick, and rests only on a 90° step (CORE rule 1, Turns). A turn about a hinge on a grid edge always lands on the grid. A spin about the center lands on it only when the piece's width and depth in v share parity, which is why modeling's spinning coins are 2 deep (6 × 6 × 2 at v = 0.5, 8 × 8 × 2 at 0.25). A piece that spins without resting (a pickup's idle, a spinner) may sit off the grid while it spins; whatever rests sits on the grid.
- **Hinges.** Make the lid or door a Model whose pivot sits on the hinge line, its X axis along the hinge; each key is `model:PivotTo(hinge * CFrame.Angles(math.rad(a), 0, 0))`, with `hinge` the closed pivot and the sign of `a` that swings it open. A door swings into the room: swung out, a leaf flush with the wall's inside face cuts into the jamb. Checked in Studio (2026-10-26): with X up and the leaf running +X from its hinge, a negative `a` swings it into a +Z room and a positive `a` into the jamb; a lid with X along its box's RightVector opens with a positive `a`. Whatever the frame, if the first key overlaps the wall or the body (`GetPartsInPart`), flip the sign.
  - A door leaf turns about its hinge edge, its inside −X edge, where building §3 sets its `WorldPivot` (rotation [0, 0, 90], so X runs up the upright hinge). A leaf whose pivot isn't on the hinge hinges on the same edge: the upright edge on the wall's inside face at the leaf's −X end (its −Z end in a wall facing ±X), as the Crew house door does.
  - A lid hinges at the seam: the back bottom edge of the `Lid` Model's bounding box, which is the body's back top edge (+Z on a chest facing −Z, away from the lock). Modeling sets the Lid's `WorldPivot` there. The box's top edge is a lid's height above the seam, so a lid turned about it hangs in the air.
  - A Model whose pivot isn't on its hinge takes `hinge` from `Model:GetBoundingBox()` once, while closed (a box read mid-swing has moved or turned with the piece): that edge's midpoint, turned so X runs along the edge. Its pivot is elsewhere, so keep the offset: `offset = hinge:ToObjectSpace(model:GetPivot())`, taken while closed, and each key is `model:PivotTo(hinge * CFrame.Angles(math.rad(a), 0, 0) * offset)`.

| Piece | Steps | Time |
|---|---|---|
| Pickup idle (client, slow tick 0.125 s) | bob: rest, then 1 v up, switching every 4 ticks; spin: 90° about the vertical axis every 2 ticks (a flat coin shows face, edge, face, edge). The loop reads `Workspace.PixelMoving.Pickups` each tick, as §9 reads its folders | a bob cycle and a full turn each 1 s |
| Chest lid (client) | the Model `Lid` turns back about its hinge at the seam (the back bottom edge of its bounding box): 45°, then 90°, one key a tick; the reward moment (§8) starts on the next tick. Closing: 45°, then 0° | 0.2 s |
| Swing door (`Door_N`, server) | about its hinge: 30°, 60°, 90°, one key a tick; closes the same way | 0.3 s |
| Sliding door (`SlideDoor_N`, server) | first steps v into the room, so the flush leaf never overlaps the wall face, then slides 1 W a tick along the wall until the opening is clear: a 4-wide door at W = 1 takes 1 + 4 ticks; closes in reverse | 0.5 s |
| Moving platform (`Platform_N`, server) | 1 v a tick (2 v for a fast one) along a path a whole number of W long; waits 5 ticks at each end; no slow-down steps at the ends | 5 studs a second at v = 0.5 |
| Elevator (`Elevator_N`, server) | 1 v a tick up or down between floors a whole number of W apart; waits 10 ticks at each floor | 5 studs a second at v = 0.5 |
| Falling platform (`Falling_N`, server) | on a player's touch: shakes 1 v left, back, 1 v right, back (4 ticks); then `CanCollide` false and it falls 1, 2, 4, 4 … v a tick for 8 ticks, then parks; 3 s later it reappears in place on one tick, `CanCollide` true | 1.2 s, back after 3 s |
| Spinner (server) | turns about its center by a fixed step a tick: 22.5°, 15° or 11.25° (16, 24 or 32 poses a turn). The tip moves at most 2 studs a tick, so a bar of radius r steps at most 115 ÷ r degrees (radius 5: 22.5°; radius 8: 11.25°). Pose each tick from the start pivot, `start * CFrame.Angles(0, math.rad(step * n), 0)`, never by turning the current pivot: in Studio, 4,000 relative steps drifted 0.0005 stud off the grid, and absolute poses don't drift | a turn in 1.6–3.2 s |

- **Riders.** A CFrame step gives the part no velocity, so it doesn't carry a player standing on it (Studio check 11). While a moving platform travels, set the `AssemblyLinearVelocity` of the part players stand on (the top part, when the platform is a Model of parts) to its average speed along the path (the step ÷ the tick: 0.5 ÷ 0.1 = 5 studs a second), and to zero while it waits. The docs say this only for the deprecated `Velocity`: an anchored part with a velocity acts like a conveyor belt. An elevator sets none: each step up lifts the rider.
- **Hits.** `Touched` never fires for a CFrame step: the docs say it fires only from physical movement, not when a CFrame change makes parts overlap. So a stepped hazard (a spinner bar, a crusher) checks each of its parts with `Workspace:GetPartsInPart(part, params)` once per tick after its step, with one `OverlapParams` made once. The call takes one BasePart, and building §3's spinner bar is a Model of 2 parts. A falling platform's trigger can stay `Touched`: the player's own movement fires it (debounce it per player).
- **Sound:** each piece's cue (§11) starts on its first step.

## 11. Pixel audio cues

Sounds follow the pictures' rule: one family, in steps. `SKILL.md` §2–§5 still apply (find, verify, groups, 2D vs 3D, voices); this section adds what pixel style changes.

- **One family: chiptune / 8-bit.** Square, triangle and noise blips, short and dry. A realistic recording (a real explosion, footsteps on gravel) beside chip blips is the audio form of a third voxel size. Quiet ambience beds (wind, water, lava) in group Ambience are the one exception.
- **Dry:** no Reverb, Echo or Chorus on the SFX, UI or Music groups (`SKILL.md` §3's cave reverb is for other styles). The Compressor on SFX stays.
- **Pitch in steps:** in place of `SKILL.md` §5's random 0.95–1.05, each voice plays at `PlaybackSpeed` 2^(n/12) with n = −1, 0 or +1 (0.944, 1, 1.059): whole semitones (the Sound docs: a higher PlaybackSpeed plays faster and at a higher pitch). A combo (coins taken under 1 s apart) climbs one semitone per pickup up to +12 (2.0), then holds; 1 s with no pickup resets it.
- **On the tick:** a moment's sound starts on its tick 0, played by the same LocalScript that steps its pieces.
- **One cue per moment.** Only a rare moment's jingle runs past 1 s.

| Moment | Sound | Length | Where | Search words |
|---|---|---|---|---|
| Hit | a noise crunch or a falling square blip | 0.05–0.2 s | 3D at the struck point | 8-bit hit, retro punch |
| Pickup | one rising blip | 0.1–0.3 s | 2D | 8-bit pickup, blip |
| Coin | two rising notes | 0.2–0.5 s | 2D | 8-bit coin |
| Level up | a rising arpeggio or a short jingle | 1–2 s | 2D | 8-bit level up, chiptune jingle |
| Explosion | a noise burst falling in pitch | 0.4–1.2 s | 3D, rolloff 30/300 (`SKILL.md` §4) | 8-bit explosion |
| Dust, footstep | a quiet noise tick | under 0.1 s | 3D | 8-bit step |
| Magic | a fast up-and-down arpeggio | 0.3–1 s | 3D at the hand | 8-bit magic, retro power up |
| Heal | a slow rising arpeggio | 0.4–1 s | 2D | 8-bit heal, power up |
| Portal (loop) | a looped hum or arpeggio | loop | 3D, group Ambience | chiptune loop, 8-bit portal |
| Water splash | a short noise burst | 0.2–0.5 s | 3D | 8-bit splash |
| Chest, door, platform | a blip or two notes; a short noise for a sliding door | 0.1–0.4 s | 3D at the piece | 8-bit open, retro door |
| Jump, hurt | a rising sweep; a falling blip | 0.1–0.4 s | 2D, the local player only | 8-bit jump, 8-bit hurt |
| UI click, select | one quiet blip | under 0.1 s | 2D, group UI | 8-bit click, 8-bit select |
| Music | a chiptune loop | 60–300 s | 2D, group Music, looped | chiptune, 8-bit |

**Find and verify.** Never invent an id; this file holds none.

1. `asset search category=Audio audio_type=SoundEffect query="8-bit coin" duration=[0, 1]`: the moment's words with 8-bit, 8bit, chiptune, retro or arcade. Music: `audio_type=Music query="chiptune" duration=[60, 300]`. The tool sends whole seconds (and a max of at least 1), so check each result's `seconds` against the table. Leave `free_only` and `verified_only` at their defaults (true).
2. Pass the `asset-vetting` skill's audio rows: Gate A's price, verified and name rows, and seconds that fit the cue.
3. `audio preview sound_id=<id>`: `loaded` false → skip it (it isn't shared with this experience); its length and name must fit the cue.
4. You can't hear: write the picks into the cue sheet (`SKILL.md` §1) and ask the user to listen. Sounds the user makes in an sfxr-style generator go up with `asset upload` (.wav, .ogg, .mp3 or .flac), each after their OK.
5. `audio create` with the groups from `SKILL.md` §3, minus the reverb; then `audio inspect`.

## 12. Good vs ugly

| Ugly | Fix |
|---|---|
| The default sparkle, or `Fire`, `Smoke`, `Sparkles` beside cube props | Own pixel sprites, or cubes and the §9 flames; remove or replace the stock effect |
| Squares that fade through grey | Drop a size, step down the ramp, or cut on a tick |
| Smooth glide, overshoot or bounce easing | Moves once per tick: 4, 2, 1 v |
| A door, lid or platform that tweens or glides | CFrame steps on ticks (§10); the platform's velocity carries riders |
| A blurry sprite (uploaded at 8 × 8) | Upscale ×16 with `design sketch` |
| Sprites spinning at any angle | Rotation 0; 90° steps; drawn variants |
| Effect pieces of a third size, or sprites whose Size steps | Cubes of v or W; the art pixel = v; sprite Size constant |
| A white-hot glow halo, LightEmission 1, Brightness 5 | LightEmission 0, Brightness 1, the ramp's light step; Neon only on a core cube (a big moment's, or a flame's) |
| Flipbook frames that crossfade | `FlipbookBlendFrames` false; never Random mode |
| 60-piece confetti for a common pickup | 4–6 pieces; big counts for rare moments only |
| The burst over the coin counter or the reward | Beside or behind it; the number stays readable |
| Lone 1-px specks everywhere | Clusters of 2+ pixels; one glint at most |
| A black outline on everything | Outlines on sprites only: 1 art pixel in the shadow step of the sprite's own ramp; effect cubes get none |
| Recorded, realistic sounds beside chip blips, or reverb on them | One dry 8-bit family (§11) |

## 13. 2D pixel games

- **Side view** (camera on +Z looking −Z, players at Z = 0): effects and moving pieces move in X and Y only, in the play plane. Round each step's position to the voxel so pieces never sit between pixels.
- **Top-down:** the same in X and Z, with pieces lying flat or facing the camera.
- **A game drawn in GUI:** effects are Frames or Pixelated ImageLabels in the game's ScreenGui, at whole art-pixel offsets (§7).

## 14. Checklist

- [ ] Every piece is a cube of v or W on the grid, or a pixel sprite whose art pixel is v in the world, or p on screen (§7).
- [ ] Every color is a step of the library ramp the moment names; LightEmission 0, LightInfluence 0, Brightness 1.
- [ ] Neon only on a core cube (a big moment's, or a flame's).
- [ ] Motion, size, color and frames change on ticks of 0.083–0.125 s; no TweenService on effect motion or moving pieces.
- [ ] No alpha fades: drop a size, step down the ramp, or cut. FlipbookBlendFrames false; OneShot Lifetime = cells ÷ 10.
- [ ] No default sparkle, Fire, Smoke or Sparkles; every texture is our own upload, approved by the user.
- [ ] One focal effect per moment; nothing over the reward, the odds or the HUD; at most one flash, top tiers only.
- [ ] Cubes pooled; at most 16 per burst and 32 stepping at once; bursts played on clients.
- [ ] Ambient loops find their pieces in `Workspace.PixelAmbient` (`Water`, `Lava`, `Flames` and each `Portal_N` Model); each flame is a Model named after its `Torch_N` or `Campfire_N`; rings only in a building-made `Portal_N`; weather only while `PixelWeather` is "rain" or "snow"; moving pieces in `Workspace.PixelMoving` (`Doors`, `Platforms`, `Spinners`, `Pickups`, `Chests`), each kind read from its name. A missing folder is made once, never twice.
- [ ] Portal lamps step `Lamp_1`, `Lamp_2`, … in number order; lids turn about the seam, door leaves about their hinge edge (building §3's pivot, else the inside −X edge), each hinge read while closed.
- [ ] Moving pieces step by CFrame; collisions on the server; stepped hazards checked with `GetPartsInPart`; platforms carry riders.
- [ ] Every sound is 8-bit and dry, found by `asset search`, verified with `audio preview`; no invented id.
- [ ] `vfx emit` + `view screenshot` for each burst; a playtest for timing.

## 15. Studio checks (open)

1. The drawn width of a particle per unit of Size. The docs give Size as the texture's dimensions; the roblox-vfx-art skill measured about 2 × Size. Measure once, then set Size from §4.
2. `FlipbookBlendFrames` false swaps frames with no crossfade. Its default is true (read in Studio, 2026-10-26), so a pixel flipbook must set it false.
3. Keypoints 0.001 apart render as hard steps on particles and Trails.
4. LightInfluence 0, LightEmission 0 and Brightness 1 show the palette hex unchanged in a capture.
5. A ×16 sprite stays crisp at gameplay distance on phone and desktop, and its dark edge leak is hidden by the outline.
6. 32 cubes stepping with BulkMoveTo at 10 a second hold the frame rate on a phone.
7. Whether a ParticleEmitter with an empty `Texture` draws solid squares. If it does, pixel specks need no upload. A new emitter's `Texture` is the stock sparkle (`rbxasset://textures/particles/sparkles_main.dds`), not empty. Checked in Studio (2026-10-26): an empty `Texture` draws nothing, so pixel specks need a pixel sprite.
8. A OneShot Grid4x4 sheet at Lifetime 1.6 s with FlipbookFramerate 10 shows each drawn frame for 0.1 s, then nothing in the empty cells.
9. `Color` multiplies a sprite's pixels (white shows the color, an outline darkens), as the roblox-vfx-art skill infers.
10. A server Script's CFrame steps on an anchored part, 10 a second, arrive on clients as steps (no smoothing between them) and evenly spaced.
11. A CFrame-stepped platform doesn't carry a standing player, and with `AssemblyLinearVelocity` set to its average speed it does, on phone and desktop. The docs state the conveyor behavior only for the deprecated `Velocity`, and they tag `AssemblyLinearVelocity` Not Replicated; check that the server-set velocity reaches the client that simulates the character.
12. An elevator stepping 1 v up a tick lifts a standing player without a jitter or a falling state.
13. `GetPartsInPart` once per tick catches a player at a spinner's tip at its largest step.

## pixelfx exception (owner, 2026-12-08)

The `pixel-fx` skill turns effects of the pixelfx library (or written in its style) into Roblox sprite sheets and flipbooks. The owner ruled that its output keeps its own look, so these house rules do not apply to it:

- **Motion at the effect's own fps (30)** for sprites, and flipbooks re-timed to N cells per duration (`pixel-fx` `references/carriers.md`). Not the house 8-12 fps stepped motion of §1 and §10.
- **Translucent glows, smoke and fades are allowed.** They are what makes pixelfx effects read. §1's "no translucency" and §4's `Transparency` 0 cut do not bind it.
- **Any palette.** `--palette` takes any hex ramp, dark to bright. §1's master palette is not required.
- **Pixel size** is `pxStuds`, default 0.145 stud per art pixel (so pixelfx's 38 px stock dummy is about as tall as a 5.5-stud avatar), not the detail voxel v. A game sets its own value once in its manifest.
- **Grid8x8 flipbooks are allowed**, and `FlipbookFramerate` follows `pixel-fx` (a loop's N cells per duration, at most 30 by the toolkit's choice), not §4's 10. A pixelfx OneShot ignores the framerate and spreads its cells over the Lifetime.
- **The roblox-vfx-art gates (T1, T2, PX.ink, PX.margin) are not run on pixel-fx sheets.** The CLI's own checks replace them: no side over 1024, a square power-of-two sheet and a crisp scale of at least x2 for flipbooks, the cell count, and the served-size check after upload.
- **Matching the house style.** A game that wants pixelfx effects to fit its house look exports sprites with `--fps 12` and its master ramps with `--palette` (one ramp of the building guide's master palette, shadow to light, as hex: `--palette "#hex1,#hex2,#hex3,#hex4"`). For a flipbook the rate is cells divided by duration, so `--frames 16` on an effect near 1.6 s lands near 10 cells per second. The effect's own translucent glow and smoke stay either way.

## 16. Sources

- Roblox Creator Docs: ParticleEmitter (`Color`, `Rate`, `Enabled`, the flipbook properties), `Enum.ParticleFlipbookMode` (OneShot ignores the framerate), Beam (`Segments`: each segment shows one transition; no `Texture` draws a solid line), Trail, ImageLabel (`ResampleMode`, `ImageRectOffset`, `ScaleType`), `Enum.ResamplerMode`, `Enum.EasingStyle`, NumberSequence, ColorSequence, `WorldRoot:BulkMoveTo`, Highlight, Fire, Smoke, Sparkles, and the Particle emitters guide (flipbooks, frame spacing, the 30 fps cap; measured 2026-12-09, Roblox does not clamp `FlipbookFramerate` in Loop mode and OneShot ignores it: `pixel-fx` `references/carriers.md` §4).
- Roblox Creator Docs for §10–§11: `BasePart.Touched` (fires only from physical movement, not when a CFrame change makes parts overlap), `BasePart.Velocity` (an anchored part with a velocity acts like a conveyor belt; deprecated for `AssemblyLinearVelocity`, which is tagged Not Replicated), Instance streaming (on by default for new places; parts stream in and out near each player; client scripts should tolerate that), `PVInstance:PivotTo` (the way to move a Model from a script), `WorldRoot:GetPartsInPart` (one BasePart and an `OverlapParams`), and `Sound.PlaybackSpeed` (higher plays faster and at a higher pitch).
- This repo's plugin code (`plugin/GaxiaRbxTools.lua`) calls `GetPivot` and `CFrame:ToObjectSpace`, the two calls §10's hinge offset uses.
- This repo's server code for §11: `server/tools.mjs` (the `audio` actions preview, create, inspect and stop; `asset search` with `audio_type` and `duration`) and `server/lib/assets/creator-store.mjs` (the duration filter sends whole seconds; results carry `seconds` and `audio_type`).
- Pixel craft:
  - Slynyrd Pixelblog 8, Intro to Animation: 80–160 ms per pose.
  - Pixelblog 31, Shmup sprite design: explosions grow as rings, fast then slow, white hot → warm → grey smoke; projectiles need outlines.
  - Pixelblog 1, Color palettes: hue-shifted ramps.
  - Minecraft Bedrock's particle reference: 8×8-pixel sprites that shrink with age, drawn with an alpha-tested material.
  - Aseprite community notes on orphan pixels; selective-outline tutorials.
- The owner's VFX skills (roblox-vfx-compose, roblox-vfx-art): restraint, keep-outs, the flash and screen limits, and the texture gates named in §6.
- This repo's `building/references/style-pixel.md`: the world voxel (W) and detail voxel (v), the ramp library (the master palette) and its step names, the Neon list, the outline rule, the water bands, `Workspace.PixelAmbient`, the portal recipe (`Portal_N`, `Lamp_1`, `Lamp_2`, …, `Panel`) that §8–§9 animate, the campfire logs, and the door leaf (its `WorldPivot` on its inside −X hinge edge), moving platform and 2-part spinner bar that §10 steps.
- This repo's `modeling/references/style-pixel.md`: the chest whose lid is the Model `Lid`, pivoted on the seam, and the pickups and chests it puts in `Workspace.PixelMoving`.
- The shared pixel core (CORE v5): rule 1 (moving pieces may pose at any angle while they move; world art at v, screen art at the UI guide's p), rule 3 (pixel sprites allowed off part surfaces), rule 5 (the Neon list), rule 8 (`Workspace.PixelAmbient`, `Portal_N`, `Workspace.PixelMoving`, the `Lid` seam, names that give the kind, missing folders; v5: `Torch_N` and `Campfire_N`, `Ring_N` only inside a building-made `Portal_N`, the `PixelWeather` attribute), rule 9 (this guide owns effects, ambient loops with falling rain and snow cubes, the stepped motion of moving pieces and pixel audio cues; v5: no `Fire`, `Smoke` or `Sparkles`, and a moment's screen pieces at a fixed p) and rule 15 (flashes and fills in a ramp step at Transparency 0).
- This repo's `building/references/style-pixel.md` §12: weather's Atmosphere and Brightness switch, the `PixelWeather` attribute its server Script sets, and the snow and water ramps the falling cubes use.
- This repo's `ui-design/references/style-pixel.md`: the UI art pixel p that screen sprites and Frames use (§7), and the Toast recipe (§5, recipe 7) the level-up banner is built from.
