---
name: realistic-modeling
description: "Use when a Roblox prop must look PC-realistic and organic and Blender modelling isn't wanted: conifer canopies of branch cards, ferns, bushes, grass cards, mossy rocks, fallen logs, or procedural textures and flipbooks (needles, bark, forest floor, fire, smoke). Also when foliage looks messy, ignores gravity, reads as one broad leaf at distance, or rocks look like blobs."
---

# Realistic modeling (procedural, no Blender modelling)

Original procedural art from a survival-forest prototype. Python writes the glb meshes and the textures, headless Blender only renders previews, and Open Cloud uploads them. Scripts live in `scripts/`, with textures in `scripts/textures/`. Read a script before changing its numbers.

## Pipeline
1. **Mesh:** a Python script builds the lists `pos`, `nrm`, `uv` and `idx`, and writes a glb with `write_glb` (`make_canopy.py`).
   - Material `alphaMode: MASK`, `doubleSided: true`.
   - Run it from `scripts/` with `py make_x.py`. `py -I` drops the script folder from `sys.path`, so `import make_canopy` fails.
2. **Textures:** numpy + PIL (`textures/make_*.py`).
   - Use tileable FFT noise.
   - Give transparent pixels a nearby colour, or mips darken the card edges.
3. **Preview** before asking to upload:
   ```
   "<Blender>\blender.exe" -b --factory-startup --python preview_tree.py -- out.png
   ```
   - Render a close shot and a **30-stud shot**.
   - Turn backface culling on for solids.
   - Put a real photo next to the first preview. Photos are for shape and proportion only: never trace or texture from them.
4. **Upload** after the owner's OK, then record the ids:
   - glb → `asset import` (MeshPart);
   - png → `asset upload` (image id).
5. **Swap the template:**
   ```lua
   AssetService:CreateMeshPartAsync(Content.fromUri(meshId), {CollisionFidelity = Enum.CollisionFidelity.Box})
   ```
   - `MeshId` can't be set directly.
   - Copy the old part's properties.
   - Add a SurfaceAppearance with a ColorMap and a NormalMap. Cards use `AlphaMode = Transparency`.
   - Archive the old template.
6. **Wait for new images:** they show white for about 20 s in Studio until they load.

## Conifer canopy (`make_canopy.py`, `textures/make_tree.py`)
| Rule | Why |
|---|---|
| Ordered tiers (whorls) turned by the golden angle (137.5°), with a shorter tier halfway between | Random yaw and tilt read as "messy" (owner rejected) |
| Branch angle -12° (low) to +35° (high). Cantilever sag `0.0004·L⁴·(t⁴ − 4t³ + 6t²)/3`, tip lifted by `+0.6·sag·t⁴` | Straight cards ignore gravity. Real spruce droops and lifts its tips. |
| Spray cards V-folded, sides hanging 30–45° below the centre line | Flat cards vanish edge-on |
| Curtain cards under each branch, alternately along and across it, plus a ring of upright cards around the trunk | Fills the gaps between tiers and hides the trunk |
| Normals lean up and out | Soft volume shading |
| About 2.7k tris per crown, a 2×2 needle atlas | 590 crowns were fine on PC |

- The trunk stays a cylinder Part (CSG chopping), with a bark MaterialVariant.
- A cylinder maps its material image along its **X (length) axis**, so bark plates must run along image X.

## Ferns and bushes (`make_understory.py`)
- **Fern:** fronds with **narrow, separate pinnae with gaps**, arched like a fountain.
  - Merged pinnae read as one broad agave leaf at 30 studs (the owner rejected v1).
- **Bush:** twig cards on two ellipsoid shells, tangent to the shell with their normals outward.
  - Cards radiating from the centre read as a dark starburst blob.
- Both use one 2×2 atlas and one SurfaceAppearance.

## Card grass (`textures/make_grass.py`)
- 4 alpha textures on a 6-tri crossed-card mesh.
- 8 templates, including darker tints.
- Placed by the client (see `realistic-environment`).

## Rocks and fallen logs (`make_rocks.py`)
- **Rock:**
  1. Start from an icosphere with low-frequency noise.
  2. Make random **planar cuts** for chiselled faces.
  3. Subdivide 4 times.
  4. Box-map the UVs into a 2×2 atlas: rock, dark rock, moss, moss edge.
- **Atlas cell per triangle:** chosen by slope plus 3D noise, so moss sits on top.
  - Wobble the thresholds with noise, or moss edges come out as jagged triangles.
  - Blob shape or too pale: use sharper cuts and a darker colour.
  - Collision: Hull.
- **Fallen log:** a bent cylinder with broken ends, using the bark images. Collision: Hull.

## Fire and smoke flipbooks (`textures/make_fire.py`)
- 1024 sheets of 4×4 frames of 256, for `FlipbookLayout = Grid4x4` with `FlipbookMode = OneShot`.
- **Flame:** noise scrolled up inside a tongue mask. It needs **domain warping**: offset x by a scrolled noise field scaled by height. Without the warp every frame is a cone.
  - Bake the colour from white-yellow to red, with straight alpha.
  - The emitter uses `LightEmission = 1`.
- **Smoke:** a growing, swirling puff, grey-white and tinted by the emitter's Color. The same sheet serves as ground mist with long lifetimes.

## Pitfalls
| Symptom | Cause | Fix |
|---|---|---|
| Tree looks messy | Random branch yaw and tilt | Golden-angle tiers |
| Branches stick out stiff | No sag | Cantilever sag with tip lift |
| Fern is one big leaf | Merged pinnae | Separate pinnae; check at 30 studs |
| Bush is a dark blob | Radial cards | Shell-tangent cards |
| Moss edge is jagged | Hard slope threshold | Noise-wobbled threshold |
| Fire is cones | No domain warp | Warp x by scrolled noise |
| `import make_canopy` fails | `py -I` | `py make_x.py` from `scripts/` |
| Texture white in Studio | Still loading | Wait about 20 s |
