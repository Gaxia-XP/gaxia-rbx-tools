# Realistic forest: procedural card meshes, forest floor, rocks, campfire, mist, wind

Learned on a PC-realistic survival-forest prototype (2026-11-24 to 26): a 500×500 conifer forest with choppable trees, an understory, rocks, logs, a campfire, ground mist, and wind sway. Everything is original procedural art: Python writes the glb and the textures, headless Blender previews them, and Open Cloud uploads them. Working scripts are in `references/scripts/realistic-forest/`.

## When to use
- A realistic or semi-realistic forest: conifers, ferns, bushes, a needle-litter floor, mossy rocks, fallen logs.
- Alpha-card foliage (branch cards, fern fronds, grass cards) as MeshParts with SurfaceAppearance.
- A campfire or ground-mist flipbook, or foliage that has to move with the wind.
- Not for stylised or low-poly trees: use `mesh-modeling` (pine blueprint) or `soft-facet.md`.

## Pipeline (no Blender modelling, no Blender MCP needed)
1. A Python script builds the mesh as lists (pos, normal, uv, index) and writes a glb with `write_glb` (`make_canopy.py`). The material is `alphaMode: MASK`, `doubleSided: true`. Run it from its own folder with `py make_x.py`, not `py -I`: `-I` drops the script folder from `sys.path`, so `import make_canopy` fails.
2. Textures come from numpy + PIL scripts (`textures/make_*.py`). Use tileable FFT noise, and keep a nearby colour under transparent pixels so mips don't darken the card edges.
3. Preview before asking to upload:
   ```
   "<Blender>\blender.exe" -b --factory-startup --python preview_tree.py -- out.png
   ```
   - Show a close shot and a **30-stud shot**.
   - Turn backface culling on for solids.
   - Compare with real photos (e.g. Wikimedia) in the **first** round, not after several.
4. Upload after the owner's OK:
   - glb → `asset import` (MeshPart);
   - png → `asset upload` (image id).
   - Record the ids.
5. Swap the template:
   ```lua
   AssetService:CreateMeshPartAsync(Content.fromUri(meshId), {CollisionFidelity = Enum.CollisionFidelity.Box})
   ```
   - Copy the old properties onto the new part.
   - Add a SurfaceAppearance:
     - ColorMap and NormalMap;
     - `AlphaMode = Transparency` for cards.
   - Archive the old template.
   - `MeshId` cannot be set directly.
6. New images show **white for about 20 s** in Studio before they load. Wait before you judge a screenshot.

## Scatter (reference numbers, PC)
- **Builder:** one server-side tool module rebuilds the forest folder from a fixed seed (clone-require it, so edits are picked up).
- **Counts on a 500×500 map:**
  - 590 trees, 379 ferns, 149 bushes, 80 rocks, 16 logs;
  - about 2,000 floor cards and 19 mist boxes;
  - about 1.4M tris in all, which was fine on PC.
- **Choppable tree layout:** `Stump` + `Upper{Trunk, Canopy}`.
  - The chop system cuts the Trunk with CSG.
  - It marks the tree with a `Felled` attribute.
  - The wind controller uses that attribute to skip the tree.
- **Reference photos** are for checking shape and proportion only. Never trace or texture from them: all art stays procedural and original.

## Conifer canopy (`make_canopy.py`)
| Rule | Why |
|---|---|
| Branches sit in ordered tiers (whorls). Each tier turns by the golden angle (137.5°), with a shorter tier halfway between. | Random yaw and tilt read as "messy" (owner rejected). |
| A branch leaves the trunk at -12° at the bottom to +35° at the top, then sags like a cantilever under load: `sag = 0.0004·L⁴`, `y -= sag·(t⁴ − 4t³ + 6t²)/3`, and the tip lifts again by `+0.6·sag·t⁴`. | Straight cards don't follow gravity. Real spruce branches droop and lift their tips. |
| Each spray card is folded into a V, with the sides hanging below the centre line (30–45°). | A flat card disappears edge-on. |
| Curtain cards hang under each branch, alternately along and across it. A ring of upright cards around the trunk hides the trunk. | Photos show hanging twigs filling the space between tiers. |
| Normals lean up and out. | Gives soft volume shading instead of flat cards. |
| Budget: about 2.7k tris per crown. | 590 trees ≈ 1.6M tris was fine on PC. |

- The trunk and stump stay **Parts**, because CSG `SubtractAsync` chopping needs Parts. Give them bark with a MaterialVariant.
- A cylinder Part maps its material image along its **X (length) axis**, so bark plates must run along image X.

## Forest floor
- **Base:** a MaterialVariant on Ground with a needle-litter colour map and normal map (`make_floor.py`, StudsPerTile 7), applied with `MaterialService:SetBaseMaterialOverride(Enum.Material.Ground, name)`.
- **Terrain colour multiplies the variant.** `Terrain:SetMaterialColor(Ground, 86,70,52)` made the litter near-black. A grey multiplier halved it. A warm near-white read orange at noon. Use a neutral near-white (≈214,210,216) and keep the old value in an attribute.
- **Paint Ground under every crown** (grass doesn't grow in deep shade):
  - use `ReadVoxelChannels` / `WriteVoxelChannels` in Shorelines mode;
  - the read returns an extra `Size` key that the write rejects with "Unknown channel id", so pass a table with only `SolidMaterial`, `SolidOccupancy` and `LiquidOccupancy`.
  - A `script run` that errors rolls back all its changes, including a cleared forest folder.
- **Litter detail and contact shadows** are flat cards:
  - an invisible Part (Transparency 1) carries a `Texture` with one atlas cell, chosen with `OffsetStudsU/V`, `StudsPerTile = 2 × size`;
  - or it carries a `Decal` with a soft dark blob;
  - tilt it to the ground normal with `CFrame.fromMatrix`.
  - About 2,000 were fine.
- **Client card grass:** skip about 70% of clumps on Ground so the litter shows through.

## Shade that isn't black
- Raising `Lighting.Ambient` alone barely changed the canopy shade.
- `EnvironmentDiffuseScale` 0.3 → 0.55, plus a brighter floor albedo, did most of it.
- Then raise the day keys' Ambient by about 45%.

## Ferns and bushes (`make_understory.py`)
- **Fern:** fronds with **narrow, separate pinnae with gaps**, arched like a fountain.
  - v1 had merged pinnae. It read as one broad agave leaf at 30 studs, and the owner rejected it.
  - Always check the far render.
- **Bush:** twig cards on two ellipsoid shells, each card tangent to the shell with its normal pointing outward.
  - Cards radiating from the centre read as a dark starburst blob.
- Both use one 2×2 atlas (`understory.png`) and one SurfaceAppearance.

## Rocks and fallen logs (`make_rocks.py`)
- **Rock:**
  - start from an icosphere with low-frequency noise;
  - make random **planar cuts** (chiselled faces);
  - subdivide 4 times;
  - use box-mapped UVs into a 2×2 atlas (rock, rock dark, moss, moss edge).
- **Choosing the atlas cell per triangle:** by slope plus 3D noise, so moss sits on top.
  - Wobble the slope thresholds with noise, or the moss edge comes out as jagged triangles.
  - Rocks too pale or blob-shaped: use sharper cuts and a darker colour.
- **Fallen log:** a bent cylinder with broken ends, using the bark images. Use `CollisionFidelity = Hull`.
- Sink rocks into the ground (about 20–30%).

## Campfire (`textures/make_fire.py`)
- **Flipbooks:** 1024 sheets of 4×4 frames, `FlipbookLayout = Grid4x4`, `FlipbookMode = OneShot`.
  - Flame noise needs **domain warping** (offset x by a scrolled noise field that grows with height). Without it every frame is a cone.
- **Emitters:**
  - fire: `LightEmission = 1`;
  - smoke: tinted by Color;
  - embers.
- **Light:** one shadowed PointLight (warm, Range about 22). A client script flickers it with two noise octaves:
  ```lua
  Brightness = base * (1 + 0.35 * (0.6*noise(t*1.3) + 0.4*noise(t*7)))
  -- Range varies ±8%
  ```
- **Stones:** reuse the rock mesh without its SurfaceAppearance, as sooty Slate. Darken the top of the logs (charred).
- **Trample the terrain** to Ground for about 8 studs around the fire, or decoration grass hides it.

## Ground mist
- Use the smoke flipbook on invisible boxes along creeks and lake shores.
  - Rate 0.8, Lifetime 24–34, Size 12 → 22.
  - Transparency 1 → 0.55 → 0.6 → 1.
- Fainter settings (e.g. 0.85 → 1) were **invisible**.
- Mist particles fade in over about 6 s. ParticleEmitters render in Edit mode, so wait before a screenshot.
- A client controller scales `Rate` by clock time: dawn 1.0, day 0.2, night 0.7.

## Wind sway (client)
- One client controller tilts each part near the camera:
  - about a pivot: the crown at the top of the trunk, plants and grass at their foot;
  - in the `workspace.GlobalWind` direction;
  - as lean + sine sway + gusts, where the gusts are slow noise travelling downwind.
- **Per-kind numbers that looked natural:**

  | Kind | Radius (studs) | Tilt | Rate | Update |
  |---|---|---|---|---|
  | Canopy | 110 | 1.6° | 0.22 Hz | every 4 frames |
  | Fern | 80 | 7° | 0.6 Hz | every 3 frames |
  | Bush | 80 | 4° | 0.45 Hz | every 3 frames |
  | Grass | 30 | 11° | 0.85 Hz | every 2 frames |

- **Rules:**
  - keep each part's original CFrame and restore it when the part leaves the radius;
  - move parts with `workspace:BulkMoveTo`;
  - sample gusts only on refresh (every 0.5 s) and ease them;
  - never touch trunks or stumps;
  - drop a crown whose tree is felled or unanchored.
- **Cost:** about 1 ms per frame on average, 4.8 ms peak.
- Terrain decoration grass follows `GlobalWind`. Gust it locally.

## Screenshots in Edit mode
- Edit-mode lighting differs from Play: the day/night controller doesn't run.
- For a shot:
  1. save the Edit values in Lighting attributes;
  2. set Play-like values for that time of day;
  3. take the shot;
  4. restore the values.
- `playtest run` blocks Studio, so a screenshot taken after it shows Edit mode.

## Pitfalls
| Symptom | Cause | Fix |
|---|---|---|
| Floor near-black or orange | Terrain MaterialColor multiplies the MaterialVariant | Neutral near-white MaterialColor |
| `WriteVoxelChannels`: Unknown channel id 'Size' | Passed the read result back as-is | Explicit table of the 3 channels |
| Fern reads as one big leaf | Pinnae merged | Separate narrow pinnae; check at 30 studs |
| Fire looks like cones | Plain scrolled noise | Domain warp |
| Mist invisible | Too faint, plus the fade-in | Max opacity ≈ 0.45; wait 6 s |
| New texture white | Asset still loading | Wait about 20 s |
| Bark stretched across a trunk | Cylinder maps along X | Bark pattern along image X |
| `import make_canopy` fails | `py -I` | `py make_x.py` from the scripts folder |
