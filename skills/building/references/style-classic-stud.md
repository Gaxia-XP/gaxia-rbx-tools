# Style: classic stud / blocky

The toy-brick Roblox look: Parts as blocks, named BrickColors, flat light. Read `scene-principles.md` first; this file only adds what is specific to this style.

## 1. Pick one flavour per scene

| Flavour | Looks like | Surface | Light | Use for |
|---|---|---|---|---|
| **A. Authentic retro** (2006–2012) | Crossroads, Doomspire Brickbattle, Sword Fights on the Heights, Natural Disaster Survival | `Plastic` with studs on top, heights in brick and plate steps | Flat, low contrast, hard or no shadows | Classic remakes, brickbattle PvP, nostalgia hangouts, disaster games |
| **B. Modern blocky** (2017+) | Tower of Hell, most obbies | `SmoothPlastic`, no studs, a whole-stud grid | Bright and clean, often no shadows | Obbies, simulators and tycoons that want a toy look |

Never mix them: a studded Plastic house beside SmoothPlastic slabs reads as two different games.

## 2. Grid and sizes

- **X and Z sizes are whole studs, and faces land on whole studs**, so stud rows and seams line up. Off-grid placement also causes z-fighting.
- **Heights: pick one system.**
  - Flavour A: multiples of **0.4** (plate 0.4, brick 1.2). The classic brick is 4 × 1.2 × 2.
  - Flavour B: whole studs.
  - Mixing 1.2 courses with 1.0 blocks makes stacks drift out of line.
  - 0.25 and 0.75 steps read as modern; avoid them in A.
- **Rotation in 90° steps only.** Slopes are `WedgePart` and `CornerWedgePart`, not tilted blocks. Trusses and ladders stand upright against a wall; a leaning truss reads as broken.
- **Starting sizes for flavour A:**
  - Walls: 1 stud thick, built from 1.2-tall courses (10 courses = 12 studs = one storey).
  - Door openings: 4 × 7.2. Windows: 2–4 wide × 2.4–3.6 tall.
  - Floors and roofs: 0.4 or 1.2 thick.
  - Towers: footprints of 4×4 to 8×8.
  - Walkways and bridges: 2–4 wide (brickbattle walkways are thin on purpose).
- **Detail is low.** Prefer one long part over a row of 1-stud parts. A small classic map is about 300–1,500 parts, well under the budget in `SKILL.md` §8.

## 3. Studs

- There is **no Studs material**. Studs come from the legacy surface: `TopSurface = "Studs"`, `BottomSurface = "Inlet"` (not "Inlets"), sides `Smooth`. `instance create/set` accepts these by name.
- **Studs render only on `Material = Plastic`.** On SmoothPlastic or anything else the face stays flat, which was verified in Studio.
- **On other shapes the studded face has another name.** `TopSurface` draws nothing on a wedge, and still reads back as Studs, so check a picture. Checked face by face in Studio:

| Shape | Set to `Studs` | Leave `Smooth` |
|---|---|---|
| Block | `TopSurface` | the sides |
| `WedgePart` (high at +Z) | `FrontSurface` (the slope) | `TopSurface` (draws nothing), the sides |
| `CornerWedgePart` (its peak is over the +X, -Z corner) | `BackSurface` and `LeftSurface` (its two slopes) | `TopSurface` (draws nothing), `FrontSurface` and `RightSurface` (upright) |
| Cylinder lying down | `TopSurface` (the upper quarter of the round side) | the flat ends |
| Cylinder standing up | nothing: its flat ends never show studs. Cap it with a block when the top must have them | the round side |

- Faces turn with the part, so a turned wedge still uses `FrontSurface`.
- A `Texture` counts faces differently: on a wedge its `Face` for the slope is `Top`, not `Front`.
- Put studs on tops and slopes only, never on walls or ceilings.
  - Stud obby (B with studs): walkable tops only.
- Never model studs as Cylinder parts; the part count explodes.
- A stud `Texture` (one tile per stud, tinted) or a MaterialVariant also works, but needs an image id from the user or a verified asset. Never invent one.

## 4. Palette

- **4–8 named BrickColors per scene, counting everything visible:** glass, window slits and flags count too.
  - 1 ground color;
  - 2–3 structural neutrals;
  - 2–4 saturated primaries as accents or team colors.
  - Use named BrickColors (`"BrickColor": "Bright red"`), not arbitrary Color3. In-between colors break the toy look.
- **Greens must separate by value.** Ground, tree crowns and any hedge or border are three different steps, never one green:
  - Bright green ground (lightest) with Dark green crowns, and Earth green for hedges or the outer ring; or
  - Dark green ground with Bright green crowns.
  - The same green on ground and crowns turns the map into one green blob from above.
- **Team bases read in grayscale.** Bright red and Bright blue are about as dark as Dark green: give team towers a White or Light stone grey base course, trim and battlements, so they don't merge with the tree line.
- **Core set:**

| Role | BrickColor | RGB |
|---|---|---|
| Accent / team | Bright red · Bright blue · Bright yellow · Bright green | 196,40,28 · 13,105,172 · 245,205,48 · 75,151,75 |
| Grass / foliage | Dark green · Earth green | 40,127,71 · 39,70,45 |
| Neutrals | Medium stone grey · Dark stone grey · Light stone grey · White | 163,162,165 · 99,95,98 · 229,228,223 · 242,243,243 |
| Wood, sand, warm | Reddish brown · Brick yellow · Nougat | 105,64,40 · 215,197,154 · 204,142,105 |
| Extra accents | Bright orange · Bright violet · Sand blue | 218,133,65 · 107,50,124 · 116,134,157 |
| Darkest | Black (a blue-black; classic scenes never used pure #000) | 27,42,53 |

- Pure-RGB colors ("Really red", "Lime green", "New Yeller", "Toothpaste") are for **Neon hazards and signals only**.
- Ground variety: 2 greens and 2 greys are enough.

## 5. Materials

- **A:** `Plastic` wherever studs should show. `SmoothPlastic` for clean faces (signs, tabletops). Glass panes are SmoothPlastic or Glass at Transparency 0.3–0.5, in a light blue.
- **B:** `SmoothPlastic` as the base, and `Neon` only for hazards and glow.
- Never place the realistic 2022 materials (Brick, WoodPlanks, Cobblestone, Concrete), SurfaceAppearance or detailed meshes next to studs.
- Matte, no reflections: `EnvironmentSpecularScale = 0`, `EnvironmentDiffuseScale = 0`.

## 6. Lighting recipes

Start from `environment apply preset=day`, then override.

**Flavour A, authentic:**
```
lighting: {LightingStyle: "Soft", Brightness: 2, Ambient: "#7F7F7F", OutdoorAmbient: "#7F7F7F",
           EnvironmentDiffuseScale: 0, EnvironmentSpecularScale: 0, GlobalShadows: false, ClockTime: 14}
remove:   ["atmosphere", "clouds"]       # no haze in the classic look
effects:  bloom {Intensity: 0}, sun_rays {Intensity: 0}, color_correction {Contrast: 0.1, Saturation: 0}
then:     TonemapperPreset "Retro" on a ColorGradingEffect in Lighting   # the pre-2019 tonemapper
```
- `environment inspect` lists the effects in Lighting. If a `ColorGradingEffect` is already there, `instance set` its `TonemapperPreset`; only `instance create` one when none exists. Never add a second one.
- If you want shadows, use `GlobalShadows: true` with hard edges. `ShadowSoftness` works only under `LightingStyle = "Realistic"`, so use Realistic with `ShadowSoftness: 0`.
- No Bloom, SunRays, DepthOfField or Blur; they give a washed-out, "photographed toy" look.
- `ColorCorrection` Contrast up to ~0.2. At 0.5 it is too harsh.

**Flavour B, modern blocky obby:**
- `preset=day` or `cartoon`.
- `GlobalShadows: false` (cheaper on low-end devices, and a flatter toy look).
- Atmosphere light at most (Density ≤ 0.3, Haze ≤ 1).

## 7. Props (2–12 parts each)

- **Tree:** a Reddish brown trunk (1–2 wide, 6–10 tall) with a Dark or Bright green crown of stacked plates or blocks. A Ball crown is acceptable here: it is a classic shape, unlike in low-poly.
- **House:** 4 brick walls, a wedge roof in Bright red or Bright blue, a white door frame, a glass-pane window.
- **Bridge or walkway:** a deck 2–4 studs wide in a light color (Brick yellow, Light stone grey), 0.4-stud rails on both sides in a contrasting color, and posts or pillars under long spans. A bare brown beam reads as a beam, not a path.
- **Ladder:** rungs of 1 × 0.4 × 2.
- **Fence:** 1 × 1.2 × 1 posts with a 0.4 rail.
- **Team spawn pad** in the team color.
- **Sky clouds:** white blocks.
- **Brickbattle towers:** stacks of unanchored team-colored bricks.

## 8. Good vs ugly

| Ugly | Cause | Fix |
|---|---|---|
| Studs expected, faces flat | Studs on SmoothPlastic | `Material = Plastic` |
| Stud rows and seams don't line up | X/Z sizes or positions off the 1-stud grid | Whole-stud sizes; faces on whole studs |
| Flickering stripes | Coplanar overlapping faces | Make parts meet edge to edge, don't overlap; `build lint` z-fighting |
| Stacks drift, lintels off by 0.2 | 1.2 and 1.0 heights mixed | One height system |
| Realistic game with toy blocks pasted in | PBR materials or detailed meshes | Plastic/SmoothPlastic with BrickColor only |
| Rainbow noise | 10+ colors or random Color3 | 4–8 named BrickColors |
| Washed-out, glowy | Realistic light with Bloom, rays and thick Atmosphere | Soft + Retro grading, Environment scales 0, no post effects |
| Soft smeared shadows | Modern soft shadows | Shadows off, or Realistic with ShadowSoftness 0 |
| Roof slopes and ramps plain beside studded blocks | `TopSurface` set on a wedge | `FrontSurface` on a `WedgePart`, `BackSurface` and `LeftSurface` on a `CornerWedgePart` |
| Blocks at 17° or 33° | Free rotation | 90° steps; wedges for slopes |
| Studs on every face | All six surfaces set | Top (or slope, §3) `Studs`, bottom `Inlet`, sides `Smooth` |
| Smooth terrain hills beside bricks | Two ground languages | A flat baseplate or stepped part terrain |
| Kill parts look like floor | Same color and material as platforms | Neon in one hazard color used nowhere else |
| A big empty baseplate | Too sparse even for a minimal style | A compact map with 2–4 landmarks (tower, house, bridge) |

## 9. Fitting the genre

- **Obby (B):** one color per section, so players can call sections out ("the blue part"). Neon red kill parts. Shadows off.
- **Brickbattle / classic PvP (A):**
  - Team colors red, blue, yellow and green as the landmarks themselves.
  - A readable route from spawn to each tower top: a light path to the tower's foot, then an upright ladder or a stair on the face that faces spawn.
  - Thin walkways over a void or water.
  - Stacks of loose team-colored bricks at each tower base, visible from spawn.
  - Close the map edge with water, stepped hills in 2–3 sizes or a dense grove, not one hedge block repeated round a square.
- **Disaster / hangout (A):** a round green island or baseplate, small simple houses, studs on floors and roofs, bright midday light.
- **Simulator / tycoon (B):** one neutral floor with bright machine colors; plots on a 4- or 8-stud grid.
- **Adventure (A):** more landmarks; zones by BrickColor (green field, brick-yellow desert, white snow).
- **Horror-lite:** blocky shapes with a night `ClockTime`, `Ambient` about 20–40 grey and Neon or PointLight accents. The toy look keeps it "lite".
