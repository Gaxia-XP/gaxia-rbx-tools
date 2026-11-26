---
name: realistic-environment
description: "Use when building or fixing a realistic Roblox outdoor environment (forest, wilderness, survival map): a needle-litter or dirt floor with a MaterialVariant that comes out black or orange, painting terrain under trees, scattering trees, ferns, rocks and logs, litter cards and contact shadows, a campfire, ground mist that is invisible, or foliage that should sway in the wind."
---

# Realistic environment

This skill covers placing, painting and animating the world on a survival-forest prototype (a 500×500 map, PC). The meshes and textures come from `realistic-modeling`. Lighting is in `realistic-lighting`.

## Scatter (reference numbers)
- **Builder:** one server-side tool module rebuilds the forest folder from a fixed seed. Clone-require it, so edits are picked up.
- **Counts on 500×500:**
  - 590 trees, 379 ferns, 149 bushes, 80 rocks and 16 logs;
  - about 2,000 floor cards and 19 mist boxes;
  - about 1.4M tris in all, which was fine on PC.
- **Choppable tree:** `Stump` + `Upper{Trunk, Canopy}`.
  - Trunk and Stump are Parts, so CSG `SubtractAsync` chopping works on them.
  - A felled tree gets a `Felled` attribute.
- **Placement:** cast a ray to the ground, use a random yaw and a scale of 0.7–1.3, and tilt plants to the slope.
- **Rocks:** sink each one 20–30% into the ground.

## Forest floor
- **Base:** a MaterialVariant on Ground, applied with `MaterialService:SetBaseMaterialOverride(Enum.Material.Ground, name)` (StudsPerTile about 7).
- **Terrain MaterialColor multiplies the variant:**
  - the dark (86,70,52) made the floor near-black;
  - a grey halved it;
  - a warm white read orange at noon.

  Use a neutral near-white of about (214,210,216), and keep the old value in an attribute.
- **Paint Ground under every crown** (grass doesn't grow in deep shade).
  - In Shorelines mode, use `ReadVoxelChannels` / `WriteVoxelChannels`.
  - The read returns an extra `Size` key, and the write rejects it with "Unknown channel id". Pass only `SolidMaterial`, `SolidOccupancy` and `LiquidOccupancy`.
  - A `script run` that errors rolls back everything it did, including a cleared folder.
  - Raycasts don't report Shorelines water: read `LiquidOccupancy` instead.
- **Litter and contact shadows** are flat cards:
  - an invisible Part (Transparency 1) with a `Texture` on one atlas cell (`OffsetStudsU/V`, `StudsPerTile = 2 × size`), or with a `Decal` that holds a soft dark blob;
  - tilt each card to the ground normal with `CFrame.fromMatrix`.
- **Client card grass:** skip about 70% of clumps on Ground so the litter shows through. With StreamingEnabled, a missed ray inside the map means "not streamed yet": retry, don't cache.

## Campfire
- **Assembly:**
  - a ring of stones: the rock mesh without its SurfaceAppearance, as sooty Slate;
  - a teepee of bark logs with charred tops;
  - an ash disc and Neon coals.
- **A FireCore part with:**
  - a Fire flipbook emitter (Grid4x4, OneShot, `LightEmission = 1`);
  - Smoke and Embers emitters;
  - one shadowed PointLight (255,150,80; Range about 22; Brightness about 2.2).
- **Client flicker:**
  ```lua
  light.Brightness = base * (1 + 0.35 * (0.6 * math.noise(t * 1.3) + 0.4 * math.noise(t * 7)))
  -- vary Range by ±8% the same way
  ```
  Add a 3D crackle loop with RollOff 6–55.
- **Trample the terrain** to Ground for about 8.5 studs around the fire, or decoration grass hides it.

## Ground mist
- **Emitters:** the smoke flipbook on invisible boxes along creeks (every 38 studs or so) and lake shores.
  - Rate 0.8, Lifetime 24–34, Size 12 → 22.
  - Transparency 1 → 0.55 → 0.6 → 1.
- Fainter settings (Transparency 0.85 → 1) were invisible.
- Particles fade in over about 6 s. ParticleEmitters render in Edit mode, so wait before a screenshot.
- **Rate by clock:** a client controller scales `Rate` every 5 s: dawn 1.0, day 0.2, night 0.7.

## Wind sway (client)
- **One client controller** tilts parts near the camera about a pivot:
  - a crown pivots at the top of its trunk;
  - ferns, bushes and grass pivot at their foot.
- **Motion:** the tilt follows `workspace.GlobalWind` and is lean + sine sway + gusts, where the gusts are slow noise travelling downwind.

  | Kind | Radius (studs) | Tilt | Rate | Update every |
  |---|---|---|---|---|
  | Canopy | 110 | 1.6° | 0.22 Hz | 4 frames |
  | Fern | 80 | 7° | 0.6 Hz | 3 frames |
  | Bush | 80 | 4° | 0.45 Hz | 3 frames |
  | Card grass | 30 | 11° | 0.85 Hz | 2 frames |

- **Rules:**
  - keep each part's original CFrame and restore it when the part leaves the radius;
  - move parts with `workspace:BulkMoveTo`;
  - sample gusts every 0.5 s and ease them;
  - never move trunks or stumps;
  - drop a crown when its tree is `Felled` or unanchored.
- **Cost:** about 1 ms per frame on average, 4.8 ms peak.
- **Terrain decoration grass:** gust `GlobalWind` itself on the client.

## Pitfalls
| Symptom | Cause | Fix |
|---|---|---|
| Floor near-black or orange | Terrain colour multiplies the variant | A neutral near-white colour |
| "Unknown channel id 'Size'" | The read table was written back as-is | Pass the 3 channels only |
| Campfire hidden in grass | Decoration grass around it | Trample the area to Ground |
| Mist invisible | Too faint, plus the fade-in | Transparency about 0.55 at peak; wait 6 s |
| Grass missing near the player | Streaming not loaded yet | Retry the raycast later |
| Crown floats after a chop | Wind kept moving it | Skip `Felled` or unanchored crowns |
