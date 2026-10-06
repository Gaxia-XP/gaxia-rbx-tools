# Style: cartoon / stylized

The look of top simulator, pet and roleplay games: rounded chunky shapes, a bright but controlled palette, flat colors, soft light. Read `scene-principles.md` first; this file only adds what is specific to the style. Prop-level tips (bevel in Blender, exaggerated proportions) are in the `modeling` skill §3.

## 1. Shape language

- **Round = friendly and safe, square = sturdy, spikes and triangles = danger.** One shape family dominates each zone.
  - Hubs, pet and roleplay areas: about 70% rounded silhouettes (balls, cylinders, rounded boxes).
  - Tycoon machines and buildings: rounded boxes.
  - Hazards and boss areas: wedges and spikes.
- **Stylize on purpose:**
  - Tilt secondary props (signs, fence posts, crates, mushroom caps) 3–10° off-axis.
  - Taper verticals so the top is 70–85% of the base (trunks, chimneys, towers, lamp posts).
  - Never put more than ~3 identical copies in a row without changing scale (±10–20%), rotation or color.
- **No boxes.** Walls and roofs get an angle, overhang or bulge. Layouts get curved paths, jogs and angled borders; rotate border pieces 45°.
- **Big, medium, small:**
  - one large readable mass, 2–4 medium forms, a few small accents;
  - leave areas of visual rest;
  - drop surface detail smaller than ~0.3 studs, which turns to noise at play distance. Use a color block instead.

## 2. Rounded edges

- **Parts:**
  - Build the body from 3 blocks: each keeps the full size along one axis and is 2 × the radius shorter along the other two (a 3D cross).
  - Lay a `Cylinder` along each edge (diameter = 2 × the radius) and put a `Ball` at each corner.
  - `build csg` union the pieces, then set the union's `SmoothingAngle` to **30–70°** so they shade as one. At 90–180° you get artefacts, and smoothing stops where the color or material changes.
- **Meshes:** the `mesh` tool (bevelled primitives, `subdivide`) or a Blender bevel (`modeling` §3).
- **Radius:**
  - 10–20% of the part's smallest side, and at least 0.2 studs;
  - chunky hero props (eggs, pedestals, signs, shop counters): 0.5–1 stud.
- **One or two radii per set.** All the crates, counters and pedestals in a zone share them. Sharp and round edges on the same family of objects is the main tell of an inconsistent build.
- Bevel only the edges players see: tops and outward verticals. Edges against the ground or a wall stay sharp.
- Cost: a fully rounded box is 23 parts (3 blocks + 12 cylinders + 8 balls). If it repeats more than ~5 times, union it or use a mesh.
- Keep sizes on clean steps (1, 0.5, 0.25, 0.125) so the edge pieces line up.

## 3. Proportions

- **Everything is 1.2–1.5× real scale against the 5-stud character:**
  - doors 5–6 wide and 8–9 tall;
  - tables ~3.5 high;
  - lamp posts 10–14 tall;
  - trees 12–25 tall.
- **Thick everything:**
  - walls 1–2 studs;
  - rails and fence posts at least 0.6;
  - trunks 2–4 wide;
  - roofs overhang 1–2 studs and are at least 0.8 thick.
- **Exaggerate the identifying feature 1.5–2×:**
  - a mushroom cap twice the stem's width;
  - a coin as a thick disc;
  - a tree crown as a cluster of 3–7 balls, wider than the trunk is tall.
- **Landmarks and interactables:**
  - Landmarks: at least 3× the props around them (`scene-principles.md` §1), usually 30–60 studs, visible from spawn.
  - Interactables (eggs, buy pads, sell zones) stand on a pedestal 1–2 studs high and at least 6 × 6, so they read as "something to use".
- **Density per 50 × 50-stud play area:**
  - 1 focal object, 3–8 medium props, 10–25 small scatter pieces;
  - scatter in clusters of 3–5;
  - at least 30% of the ground left clear.

## 4. Palette (HSV, S and V on 0–100)

| Role | Share of view | S | V |
|---|---|---|---|
| Base: ground, big walls, paths | ~60% | 25–55 | 65–90 |
| Secondary: buildings, trees, props | ~30% | 40–75 | 55–90 |
| Accent: interactables, signs, rewards, trims | ≤ 10% | 75–100 | 85–100 |
| Dark trim / shadow color | small | 30–60 | 20–40, hue toward blue or purple |

- **Colorful is not maximum saturation everywhere.** Restraint is part of the look. Fully saturated everything is "eye-searing toy box".
- **Value contrast:**
  - Neighbouring large masses differ by at least 15 V (or 60° of hue *and* 10 V).
  - Ground, path and walls must separate in grayscale.
- **Darks shift toward blue or purple, lights toward yellow.** Darkening toward gray or black makes mud.
- **Hues:** 3–5 main hues per zone plus 1–2 accents. In a multi-zone map each zone has its own dominant hue family, at least 60° from its neighbours.
- **No pure white on big surfaces** (it blooms) and **no pure black** anywhere. Use a warm off-white (V 92–96) and a dark navy or plum.
- **Grass** is a warm lime or green (hue 80–120°, S 45–70, V 60–85), never olive, and tuned to the build's palette.

## 5. Materials

- **SmoothPlastic on at least 80% of visible parts.** At most 1–2 textured materials per zone, and only on big flat areas (terrain Grass or Sand, WoodPlanks on a deck).
  - Brick, Cobblestone, Slate and DiamondPlate add noise that fights flat color.
  - *For this style, this overrides `SKILL.md`'s "3–5 materials per zone".*
- `EnvironmentSpecularScale` ≤ 0.2. Metal and Foil only as tiny trims.
- Glass only for small windows, tinted, at Transparency 0.3–0.5.
- **Neon is thin and small:**
  - at most 2–5% of the view;
  - strips 0.2–0.5 studs thick;
  - only on interactables, rewards, portals and sign trims.
  - Big Neon blocks glare, and yellow Neon is the worst.
  - Neon does not light its surroundings; add a `PointLight` when the glow should spill.

## 6. Lighting

`environment apply preset=cartoon` is already inside the right band:

- ClockTime 13, Brightness 3, Ambient #7A7A7A, OutdoorAmbient #A0A0A0;
- Environment diffuse 0.5 and specular 0.2;
- Atmosphere Density 0.2, Haze 0;
- Bloom 0.3 / 24 / Threshold 1.5;
- ColorCorrection Contrast 0.1, Saturation 0.35.

Tune within these ranges:
- Brightness 2–3; Ambient 110–165 grey or slightly tinted; OutdoorAmbient 128–170.
- `ShadowSoftness` 0.25–0.5 (needs `LightingStyle = "Realistic"`). `LightingStyle = "Soft"` or `GlobalShadows: false` gives a flatter, more toon look.
- ColorCorrection Saturation 0.1–0.35, never above 0.5. **If the part colors are already saturated (S above 75), drop it to about 0.1; pastel parts can take 0.3.** Contrast 0.05–0.2.
- Bloom `Threshold` at least 1.5, so only Neon and the sun bloom. A low threshold makes everything look neon.
- `Blur` 0 in gameplay. Atmosphere Haze 0–1 with a light-blue color.
- Keep the `ColorGradingEffect` on `Default` (vivid). `Retro` is only for a cartoon and classic-stud crossover.

## 7. Outlines (optional)

- **Outline:** a `Highlight` with `FillTransparency = 1`, a dark hue-shifted `OutlineColor` (navy or plum at V 15–30), `OutlineTransparency` 0–0.3 and `DepthMode = "Occluded"`. AlwaysOnTop, the default, shows through walls, which suits only "you can use this" cues.
- **Where:**
  - one Highlight per Model, never one per part;
  - only on interactables, hero props and pets, about 30 on screen at most;
  - never on ground or terrain.
- **Cost and limits:**
  - At most 31 Highlights render at once on a client; extra ones don't show.
  - The first visible Highlight costs the most (up to about 1 ms of GPU on mobile).
  - Change a Highlight's properties instead of adding and removing instances.
- Don't use SelectionBox (boxy) or inverted-hull tricks (they break on high graphics settings).
- Most top simulators rely on value contrast, not outlines.

## 8. Good vs ugly

| Ugly | Cause | Fix |
|---|---|---|
| Muddy, dull | Gray-shifted darks, olive greens, Retro grading, high Haze | Hue-shifted darks; secondary colors at S 40–75; Default grading; Haze ≤ 1 |
| Eye-searing toy box | Everything saturated, too many hues, high CC Saturation and Bloom | 60-30-10; accents ≤ 10%; CC Saturation ≤ 0.35; Bloom Threshold ≥ 1.5 |
| Flat, unreadable | Neighbouring masses share a value | ≥ 15 V apart; grayscale check |
| Cheap or realistic-ish | Sharp 90° edges, thin walls, textured materials | Bevel visible edges; walls 1–2 studs thick; SmoothPlastic |
| Inconsistent | Some props rounded, some sharp; random bevel sizes | 1–2 radii per set; one shape family per zone |
| Neon glare | Big or yellow Neon blocks | Thin strips; ≤ 5% of the view; soft tones |
| Plain, unfinished | Empty baseplate, no map edge | Clustered scatter (rocks, flowers, mushrooms); border hills or walls |
| Copy-paste border | A ring of identical hemispheres at even spacing | Hills at 0.6–1.4× size, merged into ridges, with a lower bush row in front |
| Boxy layout | A grid of boxes on a rectangle | Curved paths, jogs, borders angled 45° |
| Overcrowded | No visual rest | ≥ 30% of the ground clear |
| Foggy or blurry | Blur above 2, Density above 0.3 | Blur 0; Density ≤ 0.3 |
| Repetition | Identical clones in rows | Vary scale ±10–20%, rotation and color |

## 9. Fitting the genre

- **Simulator** (Pet Simulator 99, Bee Swarm):
  - A hub facing the first objective, with every shop visible from spawn (hub radius ~30–60 studs).
  - Zones behind numbered gates, each a biome with its own hue. Gate arches at least 12 wide and 14 tall, in the next zone's hue, with the requirement written large.
  - Grind objects are the most saturated things in the zone, on muted ground.
  - Eggs sit on bevelled pedestals with Neon trim. Zone names float large.
- **Tycoon:**
  - Identical plots, each with a plot accent color; a flow that reads dropper → conveyor → upgrader → collector.
  - Buy buttons are the brightest things (green = buy, red = locked), on low-S plot floors.
  - Unbought slots are ghosted at Transparency 0.6–0.8.
- **Obby:** saturated platforms against a light, low-saturation sky. One reserved danger color with spiky shapes, and another reserved for checkpoints. Stage colors step along a gradient so progress shows.
- **Pet / roleplay** (Adopt Me!-like): a pastel neighbourhood of rounded buildings, each with its own roof color and a big sign. Wide sidewalks (main paths 10–16 studs, side paths 6–8). A cozy prop density.
- **Adventure** (island-hopping): each island has its own theme, palette and landmark silhouette visible across the water. Atmosphere drops saturation with distance, so the near island pops.
- **Horror-lite:** keep the round shapes, but ColorCorrection Saturation −0.1 to 0.1, purple and blue darks, and warm PointLight lamps as the only saturated things.
- **Signs:** letter height at least the read distance ÷ 25 (2+ studs for 50 studs), above head height (8+ studs), on a contrasting bevelled board.
