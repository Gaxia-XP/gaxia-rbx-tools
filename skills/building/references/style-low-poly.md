# Style: low-poly

Visible, deliberate facets, flat shading, a small palette and strong light. Read `scene-principles.md` first; this file only adds what is specific to the style. Mesh mechanics (flat shading, triangle budgets) are in the `modeling` skill §3–5; for scene props, this guide's side counts override its segment counts.

## 1. The defining rule: one facet size, flat everywhere

- **Every asset in view has the same facet scale and flat shading.**
  - Facet scale: a facet edge is ~1/4–1/8 of a prop's largest size, and terrain triangles are 8–24 studs on a side.
  - The style dies from three things: a smooth-shaded asset, a textured one, and one with a different facet density.
- **Parts:**
  - Block, Wedge and CornerWedge parts are flat-faced. Two WedgeParts make any triangle.
  - `Ball` and `Cylinder` parts render smooth, so a Ball bush on a faceted hill mixes two styles. Use a faceted mesh or rotated blocks and wedges instead.
- **Meshes:**
  - The `mesh` tool: `shade {smooth: "flat"}`, per-face `paint`, and no `smooth` op. A per-face `gradient` (one color per face, stepping along an axis) is fine.
  - Blender: flat shading or edge split before export. Roblox keeps the normals in the file.
- **Roblox smooth terrain stays out of sight.** Its rounded voxels and textures clash with facets.

## 2. Geometry numbers

- **Round things:**
  - trunks and poles: 5–8 sides (never more than 10);
  - posts, barrels, towers: 6–10 sides;
  - foliage: icosphere level 1–2 (20–80 faces), pushed irregular;
  - rocks: 8–40 faces (boulders up to ~100), jagged.
- Every edge must change the silhouette; delete edges that don't.
- No sliver triangles (one side more than 4× another); they shade as stripes.
- **Budgets for this style** (tighter than `modeling` §4):

| Asset | Mesh tris | Or parts |
|---|---|---|
| Tuft, pebble, flower | 4–30 | 1–3 |
| Small rock | 20–80 | 1–4 |
| Boulder / cliff chunk | 50–300 | 3–10 |
| Bush | 40–200 | 2–6 |
| Tree | 100–600 | 4–15 |
| Cottage | 300–1,500 | 20–80 |
| Landmark | 1,000–3,000 | 50–200 |

- **Chunky, not timid.** Thicker trunks, bolder rocks, bigger crowns than reality.
  - Trees 15–30 studs tall, boulders 4–10, house storeys 12–16.
  - Part builds move in steps of at least 0.25 studs and 10°, so shapes stay bold.

## 3. Ground and water

1. **Best:** one flat-shaded mesh per terrain tile (`mesh` plane or box, with `noise`, `flatten` and per-face `paint`). A 512 × 512-stud tile at 16-stud triangles is about 2k triangles in 1 MeshPart. It shows as a box in playtests until `mesh publish` (ask the user first), and needs a `collision` setting players can walk on.
2. **Wedge terrain:** 2 WedgeParts per triangle. The same tile is about 4,096 parts, most of a small map's budget, so use it only for small islands.
3. **Color by slope and height:**
   - grass on flat tops, rock on steep faces, sand low;
   - hard color steps between bands, not blends;
   - 2–3 near greens alternating per triangle give the classic shimmer. Keep their spread to ±5–8% value or it turns noisy.
4. **Paths:** a flat, lighter, desaturated dirt or sand strip, the brightest large shape on the ground.
5. **Water:** a flat plane, dead flat or with very low faceted ripples, at Transparency 0–0.3.
   - Use 2–3 bands: light turquoise in the shallows, deeper blue offshore, a pale foam strip at the shore.
   - A sand band 2–6 studs wide separates water from grass.
   - Never use Roblox terrain water with low-poly props.

## 4. Palette

- **Size:** 16–32 colors for the game, 5–8 hues per zone, 3–6 per model.
- **Each hue is a 3-step ramp: shadow, base, highlight, with a hue shift.**
  - Shadows move ~10–20° toward blue or purple; highlights toward yellow or orange.
  - Each value step is ~12–20%.
  - Darkening without shifting the hue gives mud.
- **60-30-10:** muted ground and cliffs, then structures and foliage, then accents on goals, paths and interactables.
- **Separate foliage by value:** grass mid, bushes darker, tree crowns in two tones (shaded side darker). Flowers are part of the 10% accent.
- No near-black and no pure white; the darkest color is a dark desaturated blue, purple or green.
- **Material:** `SmoothPlastic` with `Reflectance` 0 everywhere.
  - Textured materials (Grass, Slate) only if *every* asset of that class uses them.
  - `Neon` only for real light sources (lantern glass, crystals); Glass only for water and windows.
  - No textures, decals or SurfaceAppearance.

## 5. Lighting: low-poly lives on it

Start from `environment apply preset=morning` (a low sun) or `day`, then override:
```
lighting:   {LightingStyle: "Realistic", ShadowSoftness: 0.1, GlobalShadows: true,
             ClockTime: 9 (or 16), OutdoorAmbient: "#7C8696", Ambient: "#2E3440",
             EnvironmentDiffuseScale: 0.5, EnvironmentSpecularScale: 0}
atmosphere: {Density: 0.3, Offset: 0.1, Color: <sky horizon color>, Haze: 1, Glare: 0.2}
effects:    color_correction {Saturation: 0.1, Contrast: 0.08, TintColor: warm white}, bloom {Intensity: 0.2, Threshold: 1.8}
```
- **Low-to-mid sun**, ClockTime ~8–10 or 15–17. Top, sunlit side and shaded side then get three clearly different values. A noon sun flattens all sides to one value.
- **Hard shadows:** `ShadowSoftness` 0–0.2, which works only under `Realistic`. `Soft` gives a retro N64 feel but loses facet contrast; test it before choosing.
- **Cool, mid-dark ambient** keeps shaded facets readable without going black. If shaded sides turn black, raise `OutdoorAmbient` or `EnvironmentDiffuseScale`.
- **Atmosphere `Color` toward the sky horizon**, so far hills fade in 2–3 visible layers (Fog properties are hidden while an Atmosphere exists).
- `Blur` 0 (it smears the facets). Low `Bloom`.

## 6. Natural low-poly nature

- **Trees:**
  - 2–4 variants in 2–3 sizes.
  - Trunk: 5–8 sides, top 50–70% of the base width, leaning 3–10°, maybe one fork.
  - Crown: 2–4 overlapping faceted blobs at different heights, or 3–4 stacked cones for pines, each 70–80% of the one below.
  - Crowns come in 2–3 green variants across the map (±5–10% value, ±5–10° hue).
- **Rocks:**
  - jagged, with a flat-ish bottom, widest at about 1/3 of their height, in 2–3 variants;
  - in odd groups: one anchor, two medium, several small, touching;
  - sunk 10–30%, tilted ±10–25°;
  - tops lighter or greenish, undersides darker and cooler.
  - Cliffs are stacked horizontal slabs with stepped overhangs.
- **Hills:** big triangles and low amplitude, with a few dramatic landmark peaks and some raised terraces. Not uniform noise.
- **Scatter:**
  - `scale_range` [0.7, 1.4] for trees and rocks, [0.6, 1.2] for tufts;
  - groves of 3–9 trees with clearings between them;
  - tufts in patches of 5–15, flowers no more than 10% of the tufts;
  - paths and play spaces clear of scatter by at least 4–6 studs (tighter than `scene-principles.md` §4 on purpose: low-poly maps are compact).

## 7. Good vs ugly

| Ugly | Fix |
|---|---|
| A dense smooth foliage sphere on a 6-sided trunk; tiny facets on one rock, huge on the next | One facet scale per class; remake the odd asset |
| Ball or Cylinder parts, smooth meshes or Roblox terrain beside faceted props | Faceted meshes or wedge builds; hide the terrain |
| Textures on some parts, flat plastic on others | SmoothPlastic and palette colors everywhere |
| Every triangle a random shade | At most 3 values per hue; ±5–8% variation |
| Shadows that are only darker copies; muddy | Hue-shifted ramps: cool shadows, warm lights |
| Noon sun with high, uniform ambient; every face the same value | Low sun, Realistic, hard shadows, cool fill |
| Black shaded sides | Raise `OutdoorAmbient` or `EnvironmentDiffuseScale`; a blue ambient |
| Identical round trees, straight trunks | Lean 3–10°, asymmetric crowns, variants |
| One rock copied at one size, in a grid | 2–3 variants, scale 0.7–1.4, random yaw, clusters |
| Thin trunks, small rounded rocks | Exaggerate: chunkier, more jagged |
| Washed-out pastels under flat light | Darker darks, a stronger key light |
| Far hills as saturated as near ones | Fog toward the sky hue |
| Low-poly props on realistic terrain water | A flat faceted water plane in palette colors |

## 8. Fitting the genre

- **Simulator:** bright and high-key, chunky oversized props, color-coded biomes, collectibles in the accent hue.
- **Survival / open world:** an earthier, less saturated palette with a sub-palette per biome from one master palette. More fog for draw distance. Resource nodes (trees, rocks, ores) carry the accents.
- **Adventure / platformer** (N64 look): saturated primaries, simple shapes, clear landmarks, a path that strongly contrasts the ground.
- **Cozy / social:** soft warm daylight, pastel-leaning colors with grounded darks, few hues.
- **Obby:** a muted faceted backdrop (islands, floating rocks, fog) behind simple, high-contrast platforms.
- **Tycoon:** a clean kit with consistent facets and one accent color for buttons.
- **Horror-lite:** a dark limited palette, heavy fog (Density toward 0.5), night or overcast, warm local lights only. Faceted silhouettes read as eerie.
