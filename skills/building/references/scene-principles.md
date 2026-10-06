# Scene principles: good-looking, natural, fit for the game

These rules hold in every style. Read the style guide for the chosen look as well: `style-classic-stud.md`, `style-low-poly.md` or `style-cartoon.md`. Judge the result with `review-rubric.md`.

The numbers are starting points. Where a number is a judgement call, check it against a screenshot rather than following it blindly.

## 1. Composition: one thing to look at

- **One focal point per view.** That means the spawn view and each zone entrance, with at most 1–2 secondary points. Everything else supports them.
- **How to make a focal point:** contrast it with what surrounds it.
  - Height: a tower among low roofs.
  - Density: an open plaza ringed by tight buildings.
  - Orientation: one object turned off the grid.
  - Shape: round among boxes.
  - Value: it is the brightest or darkest thing in its area.
- **Landmarks.** Give each zone one tall, unique, *useful* structure (the shop, the goal, the portal), at least 3× the height of the buildings or trees around it. It must be visible from spawn.
  - Let it hide behind a hill or roof and reappear closer, so progress is felt.
  - Put destinations in dips, so walking downhill leads to them.
- **Three depth planes.** In every wide view:
  - foreground for scale (a fence, a bush, a lamp);
  - middle ground for the main mass;
  - background simplified and lower in contrast (Atmosphere haze, a tree line, ridges).
  - A view that ends in void, the edge of a baseplate or a flat wall looks unfinished. Close map edges with ridges, hills or a dense tree line with a few plants in front, not a single row of trees or one block repeated round the edge.
- **Beyond the play area.** Check the isometric and top views as well as the spawn view.
  - No default gray baseplate may show anywhere: cover it with the scene's ground or ask before removing it.
  - No empty flat plane and no square tile edge either. Carry the ground out past the view, or end it in water, ridges or fog.
- **Frame the spawn view.**
  - Nothing large in the foreground covers more than about a tenth of the frame or sits in front of the focal point: columns, arches, tree crowns, boulders. Move it aside or behind the camera.
  - The secondary targets (shop, sell pad, gate) sit fully inside the frame, not cut off at its edges.
  - Sky decor (block clouds, balloons, birds) floats well above and clear of the landmark's outline, never hanging beside it at the same height.
- **Signs.** Letters at least the read distance ÷ 25 (2+ studs for 50 studs). Never leave a sign blank; drop small print such as odds lines.
- **Silhouettes.** Judge shapes as filled outlines. Two building types with the same outline can't be told apart.
  - Vary roof heights and shapes along a street.
  - Break any plain wall longer than ~8–16 studs with trim, an inset, a column, a window or an overhang.
- **Squint test.** Shrink the spawn screenshot to ~230 px wide, or blur it. The focal point and the walkable path must still be findable.

## 2. Scale against the 5-stud character

- Use the metrics table in `SKILL.md` §2: character ~5 studs, door 4–5 × 7–8, storey 12–16.
- **Stylized scale is allowed if it's applied to everything.** Cartoon props at 1.2–1.5× are fine; one normal-size bench beside oversized houses is not.
- Keep a character or a known-size object (a door, a bench) in every screenshot you judge. Check doorways and stairs with `explore inspect` bounds.

## 3. Color and value

- **Palette size:**
  - Each zone: 3–5 main colors and 1–2 accents.
  - The whole game: 16–32 colors, mostly shades of the same hues.
  - Grow a palette by adding a shade of an existing hue before adding a new hue.
- **Split by area, roughly 60-30-10:**
  - 60% dominant and muted: ground, big walls.
  - 30% secondary: structures, roofs, trims, foliage.
  - 10% accent, reserved for gameplay: what hurts, what you can use, where to go.
- **Value makes things readable, not hue.**
  - The walkable surface and the void or background behind it should differ by about 25–30 points on a 0–100 lightness scale; so should a hazard and its platform.
  - Floor, wall and trim step by 10–15 points.
  - Same-value neighbours merge into one blob.
  - **Grayscale test:** desaturate the screenshot. Path, hazards and focal point must still separate. This also covers color-blind players.
- **Saturation:**
  - Backgrounds and large surfaces are less saturated than gameplay objects. Full-saturation grass or walls (Bright green terrain, Really red buildings) look cheap.
  - The opposite failure is one-note: every hill, rock and grass patch the exact same shade. Vary each material's color a few steps across the map.
  - Tune the grass toward the palette (warmer next to wood, cooler next to stone) instead of leaving the default green.
- **Harmony.** Analogous colors (three neighbouring hues) plus one complementary accent is the safe default.
- **Darks:** never pure #000000. Use a dark navy, plum or green.
- **Light and shadow temperatures:** warm sun with slightly cool ambient, or cool moonlight with warm lamps. This gives depth for free.

## 4. Naturalness

- **Organics break the grid.** For trees, rocks, bushes and tufts:
  - random yaw 0–360°, tilt 2–5° (rocks up to ±10–25°), scale ±15–20%;
  - a small color jitter per instance (±5–8% value, ±5° hue).
  - With `build scatter`: `random_rotation: true`, `scale_range: [0.8, 1.2]` (rocks and trees up to `[0.7, 1.4]`), `align_normal` for rocks and grass.
- **Architecture stays regular.** Fence posts, lamps, columns and windows keep their rhythm. Add only a few deliberate breaks: one plank missing, a crate leaning. Jitter on architecture reads as sloppy, not natural.
  - This also wins over a style guide's "no more than ~3 identical copies in a row", which is about props and decoration (crates, mushrooms, flowers), not lamp rows or fences.
- **Variants:**
  - Buildings: at least 3 variants in a town, varying color, size, roof, door and windows. Copy-pasted houses are the most common critique.
  - Trees: 1–2 species, at most 3–4, in 2–3 sizes. Many unrelated tree models look messy.
- **Clusters:**
  - Use odd groups (3, 5, 7): one large piece, 1–2 medium, several small, at a size ratio of about 1 : 0.6 : 0.25.
  - Leave clearings between clusters; even spacing reads as tiled.
  - Patches of grass, mud or flowers come in mixed sizes.
- **Density:** about 1 large tree per 23 × 23-stud cell in a forest. Ground cover is 15–25× denser than trees, and rocks are sparse.
  - Keep scatter ~10 studs off roads and ~15 studs off structures, and out of gameplay sightlines.
- **Slope rules:**
  - 0–30° for trees (`max_slope: 30`);
  - 30–50° hardy plants only;
  - above 50° sparse shrubs;
  - above 70° bare rock.
  - Materials by slope and height: grass on flats, rock on steep faces, sand at water. Blend biome edges over a wide band, never with a hard straight line.
- **Grounding:** nothing hovers. `build lint` reports `floating` and `hover_gap`.
  - Rocks: sink 10–30% of their height, so no flat underside shows.
  - Trees: sink the trunk base 0.5–1 stud and add tufts or small rocks around it.
  - Buildings on slopes: a 0.5–2-stud plinth sunk so no gap shows.
  - Posts and lamps: sink at least 0.2 studs, or stand them on a base plate.
  - **Transition props** hide seams: grass along wall bases, rubble under cliffs, a plank or puddle at a doorway, curb stones along a path.
- **Believable structure:**
  - Every overhang, balcony and bridge needs visible supports, about 1/10–1/15 of the span thick. Obby platforms and sky islands are the exception (attribute `FloatsOnPurpose`).
  - Roofs overhang 0.5–2 studs and show their thickness.
  - Walls are at least 0.5–1 stud thick at openings.
- **Storytelling and wear:**
  - Place props by use (a chair pulled out, crates by the door, tools by the workbench), not in rows.
  - Add a few context props that say what the place is: a well and wagon in a village, benches, bins and streetlights in a town. Without them a build "feels plain".
  - Wear goes where it would happen (dirt at wall bases, darker paths, moss on the shady side) and covers at most ~10–20% of a surface.

## 5. Lighting and atmosphere

- **Order:** build, then light, then grade.
  - Start from the mood's preset (`environment apply preset=…`), override `lighting` and `atmosphere`, and add effects last.
  - Lighting can rescue a plain build (a closed horizon, unified colors, depth) or ruin a good one (no preset, flat ambient, blown bloom). The stock sky is fine with a fitting preset.
- **`LightingStyle`:** `Realistic` gives naturalistic shadows, and `ShadowSoftness` works only under it. `Soft` gives a flatter, retro or stylized look.
  - Set it through `environment apply lighting={LightingStyle: "Soft"}`; the plugin can write it.
  - `Technology` is legacy and can't be read by plugins.
- **Ambient:** raising `Ambient` to fix darkness flattens every shadow. Keep it below `OutdoorAmbient` and add local lights instead.
- **Atmosphere** (Density 0–1, default 0.395; Haze and Glare 0–10):
  - `Glare` needs `Haze` > 0, and `Decay` needs both. These dependencies are the most common setup mistake.
  - A high `Offset` gives a crisp horizon; a low one melts the distance into the sky.
  - Fog properties are hidden while an Atmosphere exists.
- **Post effects:**
  - `ColorCorrection`: Saturation and Contrast lifts of about +0.05–0.3.
  - `Bloom`: keep `Threshold` ≥ 1.5 so only light sources bloom.
  - `SunRays`: dim and spread.
  - `Blur` is for menus, not the world.
  - `ColorGradingEffect` with `TonemapperPreset = Retro` gives the pre-2019 look (less saturation and contrast). It is not an `environment` effect key: `instance set` the one already in Lighting (`environment inspect` lists it), or `instance create` one when there is none.
  - Low-end devices may skip post effects, so **never signal gameplay with grading alone.**
- **Local lights:**
  - Night maps and interiors need lights across the whole room or street; a night town without street lights is a named flaw.
  - Pools of light along the path guide the player.
  - Neon glows only where it would show: windows glowing at noon look wrong.
  - At most 4 shadow-casting lights may overlap any spot (`build lint`, issue `shadow_lights`).

## 6. Fit the game

The faster a genre must be read (obby, simulator), the flatter, brighter, higher-contrast and more color-coded the environment. The more it sells a mood (horror, adventure), the more darkness, haze and low saturation it can use, but the critical path must still read.

| Genre | The environment must | Rules |
|---|---|---|
| Obby | Make the next jump and the danger instantly readable | Safe = neutral or green, **kill = red + Neon** (used nowhere else), moving = yellow. One checkpoint look. Light or contrast the path forward. A new theme every 10–20 stages. Background calm and lower in contrast than the platforms. |
| Simulator | Let zones be told apart at a glance; reward progress with spectacle | A hub with shop, eggs/pets, leaderboards and grind zones. One hue family and landmark per zone, gates between zones. Bright day light. Curved layouts, no empty walls. |
| Tycoon | Show progress and future progress | A compact start that grows outward. Locked sections visible from the start (ghosted or transparent). Buttons beside what they buy. Clear plot borders. Themed ground, not a bare baseplate. |
| Roleplay / town | Feel believable and lived-in at human scale | 3+ building variants. Props placed by use (benches, bins, lamps, mailboxes). Sidewalks ≥ 6–8 studs. Street lights. Gardens off the road. |
| Horror-lite | Build mood without losing the player | Dark blue ambient, never black; haze. A desaturated palette with red hints. Pools of light mark the path; landmarks still read as silhouettes. |
| Adventure | Spark curiosity and support wayfinding | Landmarks seen from far, hide and reveal, hills that block and offer choices, sunken objectives. Three depth planes. Golden-hour or soft day light. |

## 7. Amateur tells: spot and fix

| Tell | In a screenshot | Fix |
|---|---|---|
| Default baseplate | Gray grid ground or a square world edge, in any view | Themed ground carried past the view; closed horizon; a preset that fits the mood |
| Blocked spawn view | Big columns, crowns or rocks fill the frame edges; targets cut off | Move them aside; frame the focal point and the secondary targets |
| Blank or tiny signs | A signpost with no text, small print that can't be read | Letters ≥ read distance ÷ 25, or no sign |
| Copy-paste | Identical houses, trees or rocks at the same size, angle and spacing | 3+ variants; jitter on organics; clusters |
| Grid-perfect nature | Trees in rows, all upright, all the same height | Yaw 0–360°, tilt, scale ±15–20%, odd clusters |
| Floating | A bright line or shadow gap under a rock, prop or house | Sink, `build drop`, base clutter; `build lint` |
| Wrong scale | Doors far taller than the character, giant furniture | Measure against the 5-stud character |
| Rainbow or one-note color | Many unrelated saturated colors, or everything one gray or green | 3–5 colors plus an accent; 60-30-10; value steps |
| Oversaturated big surfaces | Neon-bright grass, pure primary walls dominating the frame | Mute the 60%; keep saturation for accents |
| Boxy massing | Plain cuboid buildings, flat walls, no eaves | Varied silhouettes; trims, insets, eaves; wedges, `build csg` |
| Barren ground | Large empty grass | Ground-cover layers and props near points of interest |
| Noise | Detail everywhere, no resting areas | A density gradient: busy near interest, calm between |
| Mixed styles | A realistic free model beside low-poly beside studs | One style; restyle or replace the outliers |
| Clipping or z-fighting | Flickering stripes, parts through walls | Join parts properly; `build lint` |
| Light misuse | Windows glowing at noon, blown bloom, black interiors | Glow only where visible; mild bloom; local lights |
| Flat ambient | No shadow contrast, everything evenly gray | Lower `Ambient`; contrast from the sun and local lights |
| No depth | Ends in void or a wall, no haze | Background masses plus Atmosphere |
| Unreadable gameplay | Hazard the same color as the platform | A value or hue code; grayscale test |
| Unsupported structure | A balcony or bridge held by nothing | Posts, brackets, beams |
| Illogical props | Barrels in the road, furniture facing walls | Place by use |
| Hard terrain seams | Straight cut lines between materials | Blend along the seam; transition props |
