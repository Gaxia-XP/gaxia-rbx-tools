# Style: pixel / voxel

Cubes on one grid, flat color, hard light: a world that reads like pixel art in 3D, or a 2D pixel level seen through a locked camera. Read `scene-principles.md` first; this file adds only what the style changes. Voxel props, characters and items are in the `modeling` skill's `references/style-pixel.md`; pixel UI and effects are in the `ui-design` and `audio-vfx` skills. This file owns terrain, water, lighting, weather settings, the camera and the world pieces (trees, rocks, plants, crystals, portal frames, torch and lamp bodies, campfire logs, signs, doors, platforms and spinners), and its §4 table is the master palette every pixel file names ramps from.

## 1. The defining rule: one voxel grid

- **Two sizes per game: the world voxel (W) and the detail voxel (v).** Use exactly these names.
  - **Default:** W = 1 stud for ground, walls, floors and roofs; v = 0.5 (chunky) or 0.25 (fine), one per game, for trims, sills, rails and every prop (the `modeling` pixel guide).
  - **Block-building games:** W = 4 (the gameplay block), v = 1. A default jump (about 6.4–7.2 studs: JumpPower 50, or JumpHeight 7.2 when `CharacterUseJumpPower` is off) clears one block and not two.
  - **Never a third size in view:** trims, props, effect cubes and world sprites are all v or W, so W is a whole multiple of v (1:2, 1:4).
  - **World art and screen art:** art drawn in the world (particle, Beam and Trail sprites, a SurfaceGui picture or sign, §5) uses v as its art pixel. Screen UI, a BillboardGui sized in pixels and screen effects use the UI art pixel p (the `ui-design` pixel guide).
  - **Trims are written in v:** "a sill v thick", not "0.5 thick".
- **Whole-voxel sizes, faces on the grid, 90° turns.** A part's center is its low face plus half its size: a 3-stud wall from x = 10 is centered at 11.5. Placement turns only in 90° steps. Animated joints (the `modeling` guide) and stepped moving pieces (lids, doors, platforms, spinners, a spinning pickup; the `audio-vfx` guide) may pose at any angle while they move, held per key or tick at 8–12 a second; whatever rests sits on the grid at a 90° step.
- **Block parts only.** Slopes, roofs and round shapes are steps. No Ball, Cylinder, WedgePart or CornerWedgePart, no bevelled meshes, no terrain, no textures or decals on parts (§5), no soft shadows.
- **2D side-view and top-down levels:** the art pixel is v (§10).
- **Not classic stud:** blocky obbies with wedges and studs follow `style-classic-stud.md`.

## 2. Grid numbers

1. Parts meet face to face and never overlap: coplanar overlaps flicker (`build lint` reports `z_fighting` and `clipping`).
2. **No sinking** (overrides `scene-principles.md` §4): pieces stand flush, grounded by a 1-voxel ring of shade or tufts.
3. **Organics stay on the grid** (overrides the jitter rules): vary by 2–3 sizes, shape and color variants and 90° turns, never tilt, free yaw or fractional scale. Break the rhythm by skipping cells and clustering.
4. **No `build scatter`:** it places at random positions off the grid. Use `instance clone pattern=grid` at whole-stud spacing and delete 30–50% of the copies, or a hand-written list of cells.
5. **Check** a sample with `explore inspect`: every Size a multiple of v; every face (Position ± Size/2) on the v grid (a v sill, 0.5 here, against a face at x = 4 is centered at 4.25); every Orientation component 0, 90, 180 or −90.

## 3. Patterns on the grid

- **Ground:** a 1-voxel cap (grass, sand, snow) over 2–3 voxels of dirt, stone below; at an edge the cap shows as a rim. Floating islands step in 1–2 voxels per layer going down.
- **Cliffs:** layers 2–4 tall, each stepping back 1–2; light top rows, shade lower, shadow at the bottom.
- **Walls:** 1 thick; a base course 1 tall in shade (or stone), a coping course 1 tall in light, corner posts 1×1 (2×2 on big buildings) in a second ramp. Break any run longer than 8 with a post, window or inset.
- **Openings are runs around the gap**, not `build csg` holes. Door 4 × 7 with a 1-voxel lintel; window 2 × 2 or 2 × 3, sill at 3. The back is the shadow step set in v; a window gets a light sill v thick.
- **Portal frame:** one Model named `Portal_1` (`Portal_2`, … for more), placed in `Workspace.PixelAmbient` beside its three Folders. Stone runs 1 thick round a 4 × 7 opening (6 × 9 outside); 8–10 of the frame's cells are lamp cells, each its own 1 × 1 × 1 part in gem light, `Neon`, named `Lamp_1`, `Lamp_2`, … in order clockwise from the top left as seen from the front; inside, a flat part named `Panel`, v thick in gem shadow, set v back from the frame's face. Gem is the portal ramp. About 18–22 parts; the `audio-vfx` pixel guide finds the portal, its lamps and its panel by these names and animates them.
- **Floors:** one part per color area; plank lines as a shade stripe every 3–4 voxels.
- **Roofs: stepped gables.** Courses 1 tall, each 1 narrower per side (45°) or 2 (1:2); one step run through the roof, since mixed runs (1, 1, 2, 1) read as jaggies. Overhang 1. Ridge light, eave shade, underside shadow; gable ends filled with wall-colored steps.
- **Stairs:** rise 1, run 1 or 2; one part per step, a 1-voxel shade stringer.
- **Trees:** **trunk and crown widths share parity**, so the trunk is centered on the grid: a 1×1 (or 3×3) trunk under an odd crown 5, 7 or 9 wide, a 2×2 trunk under an even crown 6 or 8 wide. Trunk 4–10 tall in wood shade. Crown 4–7 tall in 1-voxel layers, the top and bottom layers' corners cut by 1: light top, base middle, shade bottom, 2–3 shade clusters on the lower edge. Pines: squares 7, 5, 3, 1 wide, each 2 tall.
- **Landmark tree** (at most one per scene, 20–30 parts): a 2×2 trunk 6 tall in wood shade; a crown of six 1-tall slices 6, 8, 10, 10, 8, 6 wide, each a square with its corners cut by 1 (3 parts a slice: the middle N × (N − 2) and two (N − 2) × 1 strips); top slice light, middle base, bottom shade; 4–6 clusters of 2×2 leaves shade on the lower slices. 12 tall in all.
- **Rocks:** 2–4 stacked stone boxes, each 1 narrower than the one below and set to one side for an uneven top; light on the top face, base on the sides, a shade bottom row. From 1×1×1 to 4×3×4; group 1 big with 2–3 small, never in a line. 2–8 parts.
- **Bushes:** a 4×2×4 (or 3×2×3) leaves base box under a 2×1×2 (or 1×1×1) leaves light top, parity matched; 1–2 leaves shade clusters 2×1×2 at the foot. 2–4 parts.
- **Flowers:** a stem v wide and 2v tall in leaves shade under a head of one v cube in roof red light, sand light or snow light (gold accent stays on gameplay, §4); patches of 3–7 on whole-v cells, `CanCollide` and `CastShadow` false. 2 parts each.
- **Crystals:** 3–5 upright columns 1×1 (v×v for small ones), 2–5 tall with at most two the same height, in gem base on a 1-tall stone shadow base; the tallest is `Neon` in gem light, with an optional PointLight (gem light, Range 6–8). 3–8 parts.
- **Water:** flat parts with their top 1 below the ground top (the shore shows a 1-voxel side), `SmoothPlastic` at Transparency 0 (a see-through band blends with what lies under it into colors outside the palette), each band its own part: a foam row 1 wide in water light, a shore band 2–3 wide in water base, then shade offshore. It moves by stepped color swaps of the foam row and the shore band, never a tween (the `audio-vfx` pixel guide). Never terrain water.
- **Swimming:** Roblox characters swim only in terrain water (`HumanoidStateType.Swimming`), so part water can't be swum. Make it decorative (at most 1 deep over a walkable floor) or a hazard (deep water kills and respawns, like lava). A game that needs swimming asks the user first: a scripted swim (the `scripting` skill) or another style.
- **Lava:** patches 2×2 studs or more, each its own part, in the lava ramp, `Neon` (§5); a kill strip is a row of patches.
- **Ambient pieces:** every part that loops lives in `Workspace.PixelAmbient`, in the Folders `Water` (foam rows, shore bands), `Lava` (patches) and `Flames` (flame cubes, built by the `audio-vfx` pixel guide), with each portal Model (`Portal_N`) beside the folders. Build the folders with the world (only the missing ones, never a second Folder with the same name) and put the water and lava pieces and the portals in place; the effects guide builds the flame cubes and animates all of it.
- **Moving pieces:** every piece that moves lives in `Workspace.PixelMoving`, in the Folders `Doors`, `Platforms`, `Spinners`, `Pickups` and `Chests`, each piece its own Model. Make only the folders that are missing, never a second Folder with the same name. The Model's name gives its kind, so the stepping Script can tell the pieces apart: in `Doors`, `Door_N` is a swinging leaf and `SlideDoor_N` a sliding one; in `Platforms`, `Platform_N` moves, `Elevator_N` rises and `Falling_N` drops. The job that builds a piece states its travel (whole W: a platform's path, an elevator's floors) in its answer, and the stepping Script holds it as a constant. This guide builds the door leaves, platforms and spinners; pickups and chests (a chest's lid is a Model named `Lid` inside it) are the `modeling` pixel guide's. The `audio-vfx` pixel guide steps them all (its §10).
- **Torches:** build each torch body as a Model `Torch_1`, `Torch_2`, …: a stick v wide and 4v tall in wood shade under a cup 3v wide and v tall in wood shadow, on a stone post 3v × 3 × 3v or, on a wall, a bracket v × v × 2v into the wall. Stick, cup and post are all odd in v, so each centers on the one below it on the grid (a v stick on a 1×1 post, 2v wide, would sit v/2 off its center). The flame is the `audio-vfx` pixel guide's cubes (in `Flames`), never Fire, Smoke or Sparkles; without that guide, leave the wick bare and say so. 3–4 parts.
- **Lamp boxes:** a 1×1×1 cube in sand light, `Neon`, between two 2 × v × 2 caps in wood shadow, hung on a v × v chain or set on a 1×1 post; a PointLight inside (Range 8–12, Brightness 1–2, Color the cube's), shadows within §7's limit. 3–4 parts.
- **Signs:** a board v thick, 7v tall and 4v wide per letter plus v, in wood base (or plaster), on one or two 1×1 wood shade posts; letters in a 3 × 5 v font with 1 v between them, in the board ramp's shadow, on the board's face (about 4–6 parts a letter after merging). Keep part letters to about 8; longer text is world-space UI, which the `ui-design` skill owns: a SurfaceGui sign drawn at v (§5), or, when the text is too small to draw at v, a BillboardGui at p.
- **Campfire logs:** each campfire's logs are one Model `Campfire_1`, `Campfire_2`, …: 2 logs 5v × v × v in wood base, v apart, with 2 more across them on top in wood shade, also v apart; 4 parts. The log length and each pair's width (3v) are both odd, as a trunk and crown share parity, so each pair centers on the logs across it with v to spare at each end, and the middle is one cell, where the flame's one core cube centers (3-stud logs, 6v at v = 0.5, would leave 1.5v, off the grid). The flame on them is the `audio-vfx` pixel guide's cubes (in `Flames`), never Fire, Smoke or Sparkles; without that guide, leave the logs bare and say so.
- **Doors:** the opening is runs (above). A leaf that opens is its own Model of 3 parts in `Workspace.PixelMoving`'s `Doors`, named `Door_1` (`Door_2`, …) when it swings or `SlideDoor_1` when it slides: 4 × 7 and v thick, flush with the wall's inside face, in wood base with a 1-tall wood shade band at top and bottom (steel for an iron door). A swinging leaf's hinge is an upright edge on the wall's inside face (its inside −X edge in a wall that runs along X, the edge the `audio-vfx` guide names), so it swings into the room. Set its `WorldPivot` on that edge, its X axis along the hinge: `instance set` with `WorldPivot` = `{position: [x, y, z], rotation: [0, 0, 90]}` (a point on the hinge edge; a Model without a `PrimaryPart` keeps it). The `audio-vfx` pixel guide's swing (§10) then turns it in place.
- **Moving platforms:** an obby top (§9) built as its own Model in `Platforms`, named `Platform_1` (`Platform_2`, …) when it moves along a path, `Elevator_1` when it rises between floors, `Falling_1` when it drops, whole W in size: a light top course 1 tall over a base body, 2 parts. State its travel in whole W in your answer (§3 Moving pieces). A new Model's pivot is its bounding-box center; keep it there. The `audio-vfx` pixel guide moves it in whole v (§10).
- **Spinners:** a 1×1 stone post 1–2 tall stays with the world and never turns. On its top, the bar is its own Model in `Spinners`: 1 × 1 in section and 5–15 long, an odd length, so it centers on the post and rests on the grid at every 90° step; a steel light run v tall on a steel base run v tall, 2 parts. Its pivot is its bounding-box center, over the post's axis; keep it there. The `audio-vfx` pixel guide turns it and checks its hits (§10). 3 parts with the post.
- **Paths:** 3–4 wide, inlaid flush by splitting the ground into runs around them. Laid on top, a path reads as a kerb; sunk with its top level with the ground's, it z-fights. Edge bites of 1–2 voxels every 3–6, as clusters.
- **Fences:** posts 1×3×1 every 4 (`instance clone pattern=linear`), two rails v × v at heights 1 and 2, flush with the posts' outer face.
- **Clouds:** slabs 1–2 thick in snow light with a shade underside, `CanCollide` false; remove the Roblox `Clouds` (§7).

## 4. Palette ramps per material

- **This table is the master palette** for every pixel file (UI, effects, props, Crew): they name ramps from it and never define their own hexes. A domain that needs a new ramp adds it here after it passes the gates below.
- **Each ramp has 4 steps: shadow, shade, base, light,** in that order. A 3-step ramp drops shade. There is no fifth step. In the library:
  - steps differ by 13–20 L* (CIE lightness), so neighbouring masses never merge;
  - hue (HSB) shifts 10–17° per step and never past 20°, shadows toward blue or purple, lights toward yellow (SLYNYRD: under ~20°);
  - the light step is less saturated (HSB) than the base. Darkening without a hue shift gives mud.
- **Outlines:** the shadow step is the outline color, one art pixel thick, only on sprites and upright items (1–2 voxels deep) 6 or more voxels wide. World pieces (every piece this guide builds) and solid 3D models never get one. Never pure black or white.
- **Library** (4–8 ramps a game, 16–32 colors, 3–5 ramps in one scene; ramps may share dark steps):

| Ramp | Shadow | Shade | Base | Light |
|---|---|---|---|---|
| Grass | #184D17 | #3C7A2B | #6DA843 | #B2D179 |
| Leaves | #153D25 | #246130 | #3A8A3A | #78B366 |
| Dirt | #42201E | #663D2E | #8C6746 | #B39E6F |
| Stone | #3F3F4D | #656875 | #8E959E | #B7C1C7 |
| Wood | #4D231F | #754631 | #A17448 | #BFA672 |
| Sand | #8C6551 | #B3916B | #D6C085 | #F2F0B3 |
| Water | #1D2A61 | #2E528C | #4086B8 | #61BACF |
| Roof red | #4B152A | #802934 | #B3463E | #C78663 |
| Plaster | #816A63 | #A69283 | #C9BDA6 | #ECE9D3 |
| Snow | #767B96 | #97A3B8 | #BCCBD7 | #E5F3F6 |
| Lava | #8C0714 | #C71D0A | #F25A18 | #F3AD61 |
| Gold accent | #854220 | #B87427 | #DBAE30 | #E9E38D |
| Steel | #3D3D54 | #686E82 | #98A0AB | #CED5D9 |
| Gem | #4A2D6B | #834C9E | #C176CC | #EDAFE9 |
| Skin | #87515C | #C97675 | #EDA693 | #FADCC4 |

- Measured (CIE L*, HSB hue): every step 13.4–19.9 L* and 10.9–16.9° of hue. Stone, steel, plaster and snow are near-grey (HSB saturation under 0.3), so their hue steps hardly show. Gem is the portal and magic ramp, steel the weapons and tools ramp, gold accent the coins and rewards ramp, skin the characters' ramp (one light tone; another tone is its own ramp, through the same gates).
- **Shade by position, not texture** (the sun already shades each face): light on caps, tops and ridges; base on faces; shade on lower rows, undersides and a 1-voxel strip where a wall meets the ground or sits under an overhang; shadow in holes and doorways.
- **Clusters:** color changes at least 2×2, ground patches at least 3×3; no lone voxels or dithering; gradients as bands at least 2 wide. A dark rim all round a world shape is pillow shading.
- **60-30-10** as in `scene-principles.md` §3; gold accent and lava are accents that mark gameplay.

## 5. Material: SmoothPlastic

- **`SmoothPlastic`, `Reflectance` 0, on every voxel.** The `BasePart.Material` reference: the default `Plastic` has a very light texture, `SmoothPlastic` none. It is also `build voxels`' default, and one material lets lint and review spot a stray Plastic part. (Studs are no reason: Plastic shows them only with a `Studs` top surface, `style-classic-stud.md` §3.) Checked in Studio (2026-10-26): from 26 studs a Plastic top shows its texture as a grid of small squares and renders 12 of 255 lighter than its hex under recipe B; a SmoothPlastic top renders within 5.
- **`Neon` goes only on:** light sources (lamp boxes, crystals, flame cores, portal lamp cells); lava surfaces; a pickup's 1–2 glint voxels; a big VFX moment's single core cube. Under about 5% of the view. A lava-ramp Neon surface of 2×2 studs or more means danger; 1-voxel flame and burst cores are exempt. No `Glass` and no textured materials: the ramps carry the material.
- **No Decal or Texture:** neither has `ResampleMode`, so pixel images on them blur. A crisp picture on a wall is a SurfaceGui `ImageLabel` with `ResampleMode = Pixelated` (UI guide). It is world art, so its art pixel is v: `PixelsPerStud` = m/v for a whole m, so one source pixel covers m canvas pixels, and a picture N art pixels wide is N·v studs. Part signs stay 3 × 5 v letters (§3).

## 6. Terrain: keep it out of view

- Roblox terrain is smooth: 4×4×4-stud cells, rounded surfaces, textured materials. It can't hold a 1-stud grid.
- Ground is part slabs and steps (§3). Far areas: a few large stepped blocks or a `blender_model voxels` backdrop (§8).
- A place that has terrain: cover it with part ground, or ask before `terrain clear` in the play area. Never mix the two in one view.

## 7. Lighting: crisp, from Roblox's own settings

The docs: `Lighting.Technology` is deprecated and can't be set by scripts or plugins; use `LightingStyle` and `PrioritizeLightingQuality`. Set those two in Edit (`environment apply`, `instance set` or Properties): checked in Studio (2026-10-26), a game Script can't write them ("lacking capability PluginOrOpenCloud"), while it can write the rest of the recipe, so a runtime switch (§12) never touches them. `ShadowSoftness` (0 hard, 1 soft) works only under `Realistic`. `Soft` is the flat, retro look; with `PrioritizeLightingQuality` on it uses shadow maps. Voxel lighting works in 4×4×4-stud cells, too coarse for a 1-stud grid, so use shadow maps.

**A. 3D voxel world:** `environment apply preset=day`, then:
```
lighting:   {LightingStyle: "Realistic", PrioritizeLightingQuality: true, GlobalShadows: true, ShadowSoftness: 0,
             ClockTime: 10 (or 15), Brightness: 2, Ambient: "#3A3F55", OutdoorAmbient: "#7E8AA6",
             EnvironmentDiffuseScale: 0.2, EnvironmentSpecularScale: 0}
atmosphere: {Density: 0.2, Offset: 0.6, Haze: 0, Glare: 0, Color: "#E5F3F6"}   (snow light, the sky color)
remove:     ["clouds", "bloom", "sun_rays", "depth_of_field", "blur", "color_correction"]
```
- A low-to-mid sun (ClockTime 9–10 or 15–16) gives each block's top, lit side and shaded side three clear values. Cool ambient, warm sun; Ambient below OutdoorAmbient in every channel. In Studio (2026-10-26), recipe A's sunlit tops rendered 20–55 of 255 lighter and cooler than their hex: judge a ramp under it by its three lit values, not by the hex.
- Atmosphere: a high `Offset` for a crisp horizon; Density at most 0.25.
- No post effects: Bloom adds halos, DepthOfField and Blur smear the grid, ColorCorrection shifts the palette. There are two exceptions, the same in every pixel guide and the only two:
  - a weak Bloom (Intensity ≤ 0.2, Size ≤ 8, Threshold ≥ 1.5), and only when Neon must glow;
  - a `ColorGradingEffect` left at its `Default` tonemapper (`TonemapperPreset`, vivid). `Retro` lowers saturation and contrast, so it is out. Set it with `instance set` (it isn't an `environment` key).
- The stock sky works; a pixel skybox needs verified image ids (`SKILL.md` §6).

**B. 2D pixel level** (locked camera): flat light, the shading is in the art.
```
lighting: {LightingStyle: "Soft", GlobalShadows: false, Brightness: 0, Ambient: "#FFFFFF",
           ExposureCompensation: 0, EnvironmentDiffuseScale: 0, EnvironmentSpecularScale: 0}
remove:   ["atmosphere", "clouds", "bloom", "sun_rays", "depth_of_field", "blur", "color_correction"]
```
With `GlobalShadows` off, `Ambient` lights everything and `OutdoorAmbient` does nothing. Where the Atmosphere can't be removed (Crew's Script never deletes), set its `Density` to 0. Checked in Studio (2026-10-26): Density 0 with Haze 0 and Glare 0 renders pixel-identical to no Atmosphere.

Night or interiors: PointLights in Neon lamp boxes (§3, `scene-principles.md` §5), at most 4 shadow-casting lights over any spot.

## 8. Part budgets and merging

- **One part per run of equal color.** `build voxels` merges runs on a row, then equal runs on consecutive rows, then (with `layers`) equal boxes on consecutive layers; at most 100,000 voxels and 5,000 parts a call. An upright `grid` is one voxel thick; `layers` build solids.
- **Patterns cost parts** (`build voxels`, a 16 × 12 wall): one color 1; a line every 3rd row or 4th column 8; staggered bricks 57; 20% speckle 84; checkerboard 192. A 32 × 32 ground with a path is 3 parts, 290 with an 11% speckle.
- **Budgets:** tree 5–15, landmark tree 20–30, bush or rock 2–8, flower 2, crystal cluster 3–8, torch or lamp box 3–4, campfire logs 4, door leaf 3, moving platform 2, spinner 3 (post and 2-part bar), portal 18–22, sign 2–3 plus 4–6 a letter, house 30–120, landmark 100–300, small map under ~5,000 (`SKILL.md` §8).
- **Hollow shells** when the inside shows: a 12 × 12 × 8 shell from `layers` is 4 parts, 5 with a floor, 6 with a flat roof too, 8 with corner posts in a second color.
- **Repeats:** `instance clone` at whole-stud offsets, then `build pivot rotate` in 90° steps.
- **Unions:** `build csg mode=union` makes finished decor one part; each face keeps its color. Keep `SmoothingAngle` under 90 (the docs warn 90–180 can shadow sharp edges). Floors and steps stay plain parts.
- **A Blender voxel mesh** (`blender_model voxels`: one MeshPart, outer faces only, its flat palette texture the one texture this style allows) when one asset passes ~300 parts after merging (a mural, a plaza, a backdrop) or repeats many times. It needs an upload (ask first) and can't be edited voxel by voxel.

## 9. Scale and gameplay metrics on the grid

| Thing | Voxels (W = 1 stud) |
|---|---|
| Character | 5 tall, 2 wide |
| Door | 4 × 7, lintel 1 |
| Portal opening | 4 × 7, frame 1 thick |
| Window | 2 × 2 or 2 × 3, sill at 3 |
| Storey | 12 (11 clear + 1 floor) |
| Corridor | 8 |
| Wall | 1 thick (2 for a fortress) |
| Obby platform top | at least 4 × 4; spawn or checkpoint 6 × 6 |
| Jump gap, edge to edge | 4–6 flat; at most 4 when it rises; hardest 7–8 (`SKILL.md` §2) |
| Rise per jump | at most 4 |
| Headroom over a jump | at least 9 |

Gaps and rises are whole voxels: measure edge to edge with `explore inspect` bounds. Lava hazards: §5.

## 10. 2D pixel levels with a locked camera

- **One art-pixel size, v:** 0.5 stud (a 4-stud tile is 8 × 8, with parts) or 0.25 (16 × 16, only as voxel meshes cloned per tile type). The 5-stud character is 10 or 20 pixels tall.
- **The 4-stud tile is the gameplay grid:** tops at least 1 tile, gaps 1 tile (hardest 2), rises at most 1, headroom at least 3.
- **Side view:** tiles 4 deep, centered on the play plane (Z = 0). Background layers at about Z −8, −16 and −32, each a ramp step paler and cooler (stepped depth, not haze, at most 3–4 layers). Foreground decor at most 1.5 studs tall.
- **Tile tops:** top row light, one shade row, base body; a non-colliding cap overhanging 1 pixel, collision on the tile.
- **Camera** in code (`CameraType = Scriptable`): every frame set its `CFrame` and its `Focus` (the play-plane point at the character), since a Scriptable camera's `Focus` doesn't follow by itself and PointLights far from it may not render. There is no orthographic mode (`FieldOfView` 1–120, default 70): use FieldOfView 20–30 from far away. Pixel-exact zoom on the play plane: `k = max(1, floor(ViewportSize.Y / rows))` for about 100–120 rows, height `H = ViewportSize.Y · pixel / k`, distance `D = H / (2 · tan(FOV / 2))`; recompute when ViewportSize changes.
- Plane lock, movement and camera side: `roblox-dev` `references/side-view-games.md` (camera at +Z looking −Z, so a side-view character faces +Z). `build voxels` sprites read correctly from −Z, so reverse every grid row for a +Z camera.
- **Top-down:** the camera looks down 60–75° with its yaw on the grid; walls 1–2 tiles tall.
- Lighting recipe B (§7).

## 11. Camera for 3D voxel games

- **Default camera** (third person): keep `Camera.FieldOfView` at its default 70 (clamped 1–120). A voxel's size on screen at distance D is `ViewportSize.Y · v / (2 · D · tan(FOV / 2))` pixels: at FOV 70, `0.71 · ViewportSize.Y · v / D`.
- **Design distance: 16 studs,** the one distance every pixel guide sizes details and takes its shots at. It is a design number, not Roblox's starting zoom, which the docs don't give. There v = 0.5 is 24 px on a 1080-px-tall screen and 8 px on a 360-px-tall phone view (v = 0.25: 12 and 4). Shots and sizing checks lock both zoom distances at 16 (`CameraMinZoomDistance` = `CameraMaxZoomDistance` = 16), so the default camera sits there.
- **Zoom range** (`StarterPlayer.CameraMinZoomDistance` and `CameraMaxZoomDistance`, set with `instance set`; equal values lock the zoom): 8–32 for v = 0.5, 8–16 for v = 0.25, so v never drops under 4 px on a phone. Lock both at 16 for a fixed feel.
- **Fixed isometric (optional):** a LocalScript in `StarterPlayerScripts` sets `CameraType = Scriptable` (the default camera scripts then leave the camera alone) and, every frame with `RunService:BindToRenderStep` at `Enum.RenderPriority.Camera.Value`, sets its `CFrame` and its `Focus` (the character root's CFrame; the docs say to update a Scriptable camera's Focus every frame): yaw 45°, pitch 30° down (the 2:1 lines of pixel isometric art; 35.26° is true isometric), FieldOfView 20–30, aimed at the character's root from `D = H / (2 · tan(FOV / 2))` for a view H = 40–60 studs tall.
- **Block-building games** (W = 4) may use `StarterPlayer.CameraMode = LockFirstPerson`.

## 12. Day, night and weather in steps

- **Day and night:** a server Script steps the hour (`Lighting:SetMinutesAfterMidnight(hour * 60)`) once every 30–60 s, never a tween, so a day takes 12–24 minutes. Night (hours 20–5): Brightness 1, Ambient water shadow #1D2A61, OutdoorAmbient water shade #2E528C; lamp boxes and crystals carry the light (§3).
- **Weather:** rain or snow is falling v cubes in water light or snow light, stepped by the `audio-vfx` pixel guide's Weather loop (§9); the world's share is Atmosphere Density 0.25 and Brightness 1 while it lasts, switched in one step. The server Script that switches Atmosphere Density and Brightness sets the `Workspace` attribute `PixelWeather` ("none", "rain" or "snow") in the same step; the `audio-vfx` Weather loop reads it.

## 13. Phones and big maps

- `Workspace.StreamingEnabled` is on by default for new places and isn't scriptable: check it in Studio's Properties, and ask the user to turn it on in an older place. Keep `StreamingMinRadius` at its default 64 (the docs: it lets the engine scale down for low-end devices); `StreamingTargetRadius` defaults to 1024.
- A house or landmark that must appear whole: its Model's `ModelStreamingMode = Atomic` (all its descendants stream in together).
- Roblox publishes no part count per device. This guide's targets: a small map under ~5,000 parts and a large one under ~20,000 (`SKILL.md` §8); test the busiest spot on a phone. Merge first (§8).
- `CastShadow` false only on flowers and tufts. The Performance docs suggest it for small parts whose shadows don't show and warn it may leave artifacts on shadows; the `BasePart.CastShadow` docs recommend leaving it on in most cases, as the `modeling` pixel guide does for models. Copies of one voxel mesh render in a single draw call.

## 14. Good vs ugly

| Ugly | Fix |
|---|---|
| Ball crowns, wedge roofs, cylinder posts | Stepped blobs, gables and square posts |
| A third size beside W and v (1-stud walls, 0.5 trims and 0.25 props together) | W and v only (§1) |
| A 2-wide trunk under a 5-wide crown | Trunk and crown of the same parity |
| TV-static ground, dithered walls, muddy dark copies | Patches, bands, hue-shifted ramps |
| Smooth terrain hills beside cubes | Part ground in steps |
| Soft shadows, bloom halos, DoF blur | Recipe A |
| Tilted or scaled trees | 90° turns and variants built on the grid |
| Thousands of 1-stud parts | Runs, clones, unions or a voxel mesh |
| Neon trims, signs or roofs | Neon only on §5's list |

## 15. Fitting the genre

- **Obby:** platforms per §9 (light top course, base body), kill strips of lava patches and spinners (§3), a pale stepped backdrop.
- **Block sandbox:** W = 4, v = 1 (§1); each block one part in its ramp's base (grass adds a light cap 1 tall); a detailed block type is a voxel mesh, cloned.
- **Simulator:** readable zones, each with its own ramps from the one master palette; collectibles in gold accent.
- **Tycoon:** a modular kit on the grid; one accent ramp for buttons.
- **Survival / open world:** earthier ramps, a stepped or voxel-mesh far ring, Atmosphere Density up to 0.25, the stepped day (§12), streaming on (§13).
- **Side-view platformer, top-down RPG:** §10.
- **Horror-lite:** a dark palette at night, Neon lamp boxes with PointLights; recipe A's hard shadows carry the mood.

## 16. Checklist

- [ ] W and v only in view; Size, Position and Orientation on the grid (§2).
- [ ] Block parts only; no terrain in view, no textures or decals on parts (pixel sprites, Pixelated ImageLabels and a pixel skybox are allowed, §5, §7).
- [ ] 4–8 ramps from §4's library, by position, in clusters; SmoothPlastic, Reflectance 0; Neon only on §5's list.
- [ ] Recipe A or B, read back with `explore inspect paths=["Lighting"] properties=["LightingStyle", "PrioritizeLightingQuality", "ShadowSoftness", "GlobalShadows"]`; no post effects but §7's two exceptions.
- [ ] Water, lava and flame pieces in `Workspace.PixelAmbient`'s `Water`, `Lava` and `Flames`, each `Portal_N` Model beside them.
- [ ] Door leaves, platforms and spinners each their own Model in `Workspace.PixelMoving`'s `Doors`, `Platforms` and `Spinners`, doors and platforms named by kind, each travel in the answer (§3); no folder made twice.
- [ ] Gaps measured edge to edge; part count inside the budget; zoom range set (§11).
- [ ] **Swatch check:** a row of 1-stud cubes in every palette color beside the build, screenshotted under the final light; every ramp's steps read as separate and in order.
- [ ] **Consistency shot** with the zoom locked at the design distance, 16 (§11), on a 1080p screen and a phone: terrain, props and effects share W and v; screen UI keeps its own p (the `ui-design` pixel guide); all share the palette and the outline rule.

## Sources

- Roblox docs (create.roblox.com): `Lighting` (`Technology` deprecated, `LightingStyle`, `PrioritizeLightingQuality`, `ShadowSoftness`, `GlobalShadows` in 4×4×4 voxels, `Ambient`, `OutdoorAmbient`, `ClockTime`, `SetMinutesAfterMidnight`) and the Global lighting guide; `PostEffect`, `BloomEffect`, `ColorGradingEffect`, `TonemapperPreset`, `Atmosphere`, `Clouds`; `BasePart.Material` (Plastic's light texture); `Terrain` (4×4×4 cells); the Solid modeling guide (face colors, SmoothingAngle); `Camera.FieldOfView` (default 70, clamped 1–120), `Camera.CameraType` (the default scripts don't move a Scriptable camera), `Camera.Focus` (doesn't update under Scriptable; set it every frame at `RenderPriority.Camera`; PointLights far from it may not render), `Model.WorldPivot` (writable, ignored when the Model has a `PrimaryPart`; a new Model pivots at its bounding-box center), the Camera guide (equal min and max zoom lock the zoom), `StarterPlayer.CameraMinZoomDistance`, `CameraMaxZoomDistance`, `CameraMode`, `RunService:BindToRenderStep` (`RenderPriority.Camera`); `HumanoidStateType.Swimming` ("swimming in Terrain water"); `Workspace.StreamingEnabled` (not scriptable), `StreamingMinRadius` (64), `StreamingTargetRadius` (1024) and the Instance streaming guide (on by default for new places, `ModelStreamingMode` Atomic); Improve performance (CastShadow off on small parts, with a warning about shadow artifacts; identical meshes in one draw call; no part counts) and `BasePart.CastShadow` (leave it on in most situations); `ImageLabel.ResampleMode`; `StarterPlayer` (JumpPower 50 with `CharacterUseJumpPower` true by default, JumpHeight 7.2, walk 16) and `Workspace.Gravity` (196.2).
- This repo's plugin: the `build voxels` merge order, limits and smooth surfaces; the `build lint` z-fighting rule (hidden faces don't count); the `environment apply` `remove` keys; `instance set` CFrame values as `{position, rotation}` (`studio-tools` §3).
- Pixel craft: Derek Yu, *Pixel Art Tutorial* (16 or 32 colors, outlines, jaggies, dithering); SLYNYRD *Pixelblog 1: Color Palettes* (hue steps under ~20°, saturation peaking mid-ramp) and *Pixelblog 28: Side View Tiles* (16×16 tiles, simple background layers); the Pixel Joint tutorial by cure (clusters, banding, pillow shading). 2:1 pixel isometric: a camera 30° above the ground and 45° round turns grid lines into slopes of 1:2 on screen.
