# Style: pixel / voxel models

Props, items and characters made of cubes on one grid, colored from one palette, that read as pixel art from the game camera. Read the `modeling` skill first (design gate §1, routes §2, budgets §4); this file adds only what pixel style changes. The world the models stand in (its world voxel (W) and detail voxel (v), the master palette, the Material, light, water and terrain) is set in `building/references/style-pixel.md`: its numbers win for the world, these for the models.

## 1. The defining rules

1. **Two sizes per game: the world voxel (W) and the detail voxel (v)**, picked once in `building/references/style-pixel.md` §1:
   - **default:** W = 1 stud, with v = 0.5 (**chunky**, 1:2) or 0.25 (**fine**, 1:4);
   - **block-building games:** W = 4, with v = 1.
   - Items, props, characters and accessories are drawn in v, as the world's trims are; terrain and buildings use W. A third size in view is the pixel-art mistake of mixed pixel sizes ("mixels").
   - Art drawn on a model (a sprite, a picture, a SurfaceGui sign) uses v as its art pixel: a SurfaceGui's `PixelsPerStud` is m/v for a whole m, so one source pixel covers m canvas pixels. Screen UI uses the UI guide's p.
2. **Everything on the grid.** Sizes are whole voxels, voxel faces line up with the world grid, and placement turns only in 90° steps. Animated joints and stepped moving pieces (a chest's lid, a spinning pickup) may pose at any angle while they move, held per key or tick at 8–12 a second (§8, §9). Whatever rests sits on the grid at a 90° step.
   - Never rescale a voxel model: ×1.5 turns 0.5-stud voxels into 0.75. To change its size, add or remove rows.
3. **Voxels touch face to face and never overlap.** The 15% sink in `mesh-modeling` and the other styles is off here. Two voxels that overlap flicker (z-fighting) where their faces share a plane. A model's bottom layer sits exactly on the floor.
4. **Flat color, hard edges.** One palette color per voxel.
   - No image textures on parts except the flat palette texture of a `blender_model voxels` mesh (§10). No decals, SurfaceAppearance, bevels, or the `mesh` ops `gradient`, `color_noise` and `cavity`.
   - No Ball, Cylinder, WedgePart or CornerWedgePart: round things and slopes are stepped rows (the circles in §2).
5. **Material:** `SmoothPlastic` with `Reflectance` 0 on every voxel, as `building/references/style-pixel.md` §5 sets for the whole game. It is `build voxels`' default, so give a palette entry a `material` only for Neon.
   - `Neon` goes only where building §5's list puts it: light sources (lamp boxes, crystals, flame cores, portal lamp cells), lava surfaces, a pickup's 1–2 glint voxels, and a big VFX moment's single core cube, under about 5% of the view.
   - On a model that means a glowing pickup's 1–2 glint voxels (a gem, a magic potion) and nothing else. Lamps, torches and crystals are world pieces.
   - A lava-ramp Neon surface of 2×2 studs or more means danger, so no model carries one.
6. **Opaque.** Glass and liquids inside models (a potion's flask, a lantern pane) are opaque ramp colors with a glint, not Transparency (`mesh create from` drops transparency anyway). World water belongs to building §3: bands of parts.

## 2. Design it as pixel art first

Draw it with `design sketch pixels` and get the user's OK on the sketch (`modeling` §1). The same rows then feed `build voxels` or `blender_model voxels` unchanged.

Sprite size in px (voxels) a side, by the game's detail voxel v (§4). Counts are whole voxels, and a model's longest side is never under 5. At v = 1 (block games, W = 4) a model has fewer, bigger voxels: a pickup is 5 studs, bigger than a chunky one, and the character is §8's 5-voxel layout.

| Model | v = 0.25 (fine) | v = 0.5 (chunky) | v = 1 (block games) | Colors |
|---|---|---|---|---|
| Pickup (coin, gem, key, potion) | 8–12 | 5–8 | 5 | 4–6 |
| Held item (sword, pickaxe, wand) | 12–20 long | 8–12 long | 5–6 long | 5–8 |
| Prop (chest, crate, barrel, mushroom) | 12–24 | 6–12 | 5–8 | 3–10 |
| Character, creature, statue | 16–32 tall | 10–16 tall | 5–8 tall | 8–16 |

Order of work:
1. **Silhouette** in one color. It names the object by its outline alone.
   - The identifying feature (a crossguard, a pickaxe's crescent, a potion's neck and cork, a chest's lid seam and lock) sticks out of the outline by at least 1 px.
   - It is 1.5–2× its real size.
2. **Color regions as clusters.** Every patch is at least 2×2 px, except glints and eyes. No orphan pixels (a lone pixel of one color inside another).
3. **Ramps** (§5), with the light from one side for the whole game. Top-left is the usual default.
4. **Lines.**
   - A diagonal edge steps evenly (1-1-1, 2-2-2, or a steady 1-2-1-2), never 1-3-1.
   - No doubles: an extra pixel that thickens a 1-px line into an L.
   - No banding: two colors stepping in parallel along one edge, which shows the grid instead of the form.
5. **Shade by the light, not by the outline.** Darkening every edge evenly is pillow shading. If you can't say where the light comes from, go back to step 3.

**Circles**, rows from the top, each row centered (the cells whose centers lie within √(r² + 0.25) of the middle). Domes and balls stack them, one diameter per layer.

| Diameter | Rows |
|---|---|
| 5 | 3, 5, 5, 5, 3 |
| 6 | 4, 6, 6, 6, 6, 4 |
| 7 | 3, 5, 7, 7, 7, 5, 3 |
| 8 | 4, 6, 8, 8, 8, 8, 6, 4 |
| 9 | 5, 7, 9, 9, 9, 9, 9, 7, 5 |
| 10 | 4, 8, 8, 10, 10, 10, 10, 8, 8, 4 |
| 12 | 4, 8, 10, 10, 12, 12, 12, 12, 10, 10, 8, 4 |
| 16 | 6, 10, 12, 14, 14, 16, 16, 16, 16, 16, 16, 14, 14, 12, 10, 6 |

## 3. From sprite to voxels

- **Upright sprite** (`grid`, plane `xy`): 1 voxel deep, facing −Z (+Z in a side-view 2D game, §13).
  - For things seen face-on or held: swords, keys, flat pickups. Signs are world pieces (building).
  - A 1-deep item looks like a cut-out from the side. Give the parts the hand meets (guard, pommel, a pickaxe head) 2–3 voxels of depth.
- **Thicker sprite** with `layers`: layer k (from the bottom) is the sprite's k-th row from the bottom, repeated once per voxel of depth.
  - Each slice's top row is the back.
  - The part count stays that of the 1-deep grid, because equal rows merge.
- **Solid 3D** with `layers` from two or three views.
  1. Draw the front view (its first column is the viewer's left, which is +X).
  2. Draw the right side view, seen from +X. Its columns run from the back to the front, the same order as a slice's rows.
  3. The cell in slice y, row z, column x is solid when the front view's y-th row from the bottom has a pixel in column x, and the side view's y-th row from the bottom has one in column z (and the top view at row z, column x, if you drew one). Slices count from the bottom, as `layers` does; the views are drawn top row first, as `grid` is.
  - This is silhouette intersection: it can't make hollows, dents or inner corners. Carve those afterwards in the slices: a lid seam, the gap between legs, a mouth.
- **Color the slices** from the front view, then repaint the side and back cells where the side view differs. Cells inside don't show: give them the letter of their neighbors, so they merge.
- **Coordinates.**
  - `origin` is the center of the bottom-left voxel seen from the front, and columns run toward −X.
  - To stand a model N columns wide and D rows deep on a floor at height y0, centered on (x0, z0): `origin = [x0 + (N − 1)·v/2, y0 + v/2, z0 − (D − 1)·v/2]`, where v is the detail voxel and D = 1 for a `grid`.

Worked example: a coin, 8 × 8 voxels at 0.25 (2 × 2 studs), light from the top-left, in the library's gold accent (shadow d, shade s, base b, light l). It has 52 voxels and 20 parts after merging.

```json
{"action": "voxels", "name": "Coin", "size": 0.25, "origin": [0.875, 0.125, 0],
 "palette": {"d": "#854220", "s": "#B87427", "b": "#DBAE30", "l": "#E9E38D"},
 "grid": ["..dddd..", ".dllbbd.", "dlbbbbsd", "dlbssbsd", "dbbssbsd", "dbbbbssd", ".dssssd.", "..dddd.."]}
```

For a coin 2 voxels deep, pass the same rows as `layers`, bottom row first: `[["..dddd..", "..dddd.."], [".dssssd.", ".dssssd."], …]`. Then `origin` z is −0.125. Equal rows merge through the layers, so it is still 20 parts.

A pickup that spins (the `audio-vfx` pixel guide turns it 90° a step about its center) needs a width and depth in voxels that are both even or both odd; otherwise at 90° its faces sit v/2 off the grid. So a coin that spins is 2 deep at 8 wide.

## 4. Detail voxel and the two-sizes rule

| Model | v = 0.5 (chunky) | v = 0.25 (fine) |
|---|---|---|
| Coin, gem | 6 × 6, 2 deep: 3 studs | 8 × 8, 2 deep: 2 studs |
| Sword | 4 × 10: 2 × 5 studs | 6 × 20: 1.5 × 5 studs |
| Pickaxe | 7 × 9: 3.5 × 4.5 studs | 14 × 18: 3.5 × 4.5 studs |
| Potion | 5 × 6 × 5: 2.5 × 3 studs | 8 × 11 × 8: 2 × 2.75 studs |
| Chest | 8 × 6 × 5: 4 × 3 × 2.5 studs | 16 × 12 × 10 |
| Crate | 6 a side: 3 studs | 12 a side |
| Mushroom | 6–8 wide: 3–4 studs | 12–16 wide |
| Character, statue | 10 tall: 5 studs | 20 tall: 5 studs |

- The scale anchor is the 5-stud character (`modeling` §1). Pickups are 1.5–2× their real size so they read.
- **World pieces are building's** (`building/references/style-pixel.md`; pieces on W, with sizes and budgets in §3 and §8): terrain, water, lighting, weather settings and the camera, plus trees (the landmark tree included), rocks, bushes, flowers and crystals as world pieces, portal frames, torch bodies (`Torch_N`) and lamp bodies, campfire logs (`Campfire_N`), signs, doors, platforms and spinners. Models are props, items, characters and creatures. Models never use `Fire`, `Smoke` or `Sparkles`: a flame is the `audio-vfx` pixel guide's cubes.
- **Chunky** suits far cameras (top-down, big maps) and scenes with many props: fewer parts.
- **Fine** suits close third-person cameras and hero items.
- A 0.25 item in a v = 0.5 game is a third size. Draw it in v with fewer pixels instead.

## 5. Ramps: where light and shadow go

- **One master palette:** the ramp library in `building/references/style-pixel.md` §4. Models name ramps from it and never define hexes of their own: grass, leaves, dirt, stone, wood, sand, water, roof red, plaster, snow, lava, gold accent, and the ramps models need, steel (blades, armor, tools), gem, and skin (faces and hands; another tone is its own ramp through the same gates). A new ramp (a second gem, a team color) goes into that library and passes its gates before a model uses it.
- **Size:** 4–8 ramps a game (16–32 colors), 3–5 ramps in one scene.
- **Ramps per model:** pickup 1–2, item or prop 1–4, character up to 5, and never more colors than §2 allows (16 at most). On a small model a ramp may use only 2–3 of its 4 steps; a 3-step ramp drops shade.
- **A ramp is 4 colors**, named as in that file: shadow (sprite outlines, seams, deepest crevices), shade, base, light.
  - The library's gates (building §4): lightness rises 13–20 points of CIE L* per step; hue (HSB) shifts 10–17° per step and never past 20°, shadows toward blue or purple, lights toward yellow.
  - Saturation peaks at shade and base and drops at the light step: bright and saturated together looks harsh.
  - Near-grey ramps (the library's stone and steel) stay under about 15 chroma and may keep their most blue in the shadow step. At that chroma their hue steps hardly show.
  - Never pure black or pure white.
  - On sprites of 16 px or less, lightness contrast does the work. Keep the hue steps there small.
- Coins, guards and locks take the gold accent; potions take water, roof red or lava; faces and hands take skin. A glowing one gets `Neon` on its glint only (§1, rule 5).
- **Studio already shades a solid voxel model:** each face by its direction to the sun, plus shadows. On full 3D models, paint only what the engine can't:
  1. One form, one base color. The faces do the rest.
  2. The **top layer** of a form is one step lighter, only where it faces the light: a lid's top, a cap's crown, the top of a head.
  3. The **bottom layer**, the row that meets the ground or another mass, and anything covered take the shade step. Covered means under a lid's lip, a cap's underside, under a hat brim.
  4. **Seams and crevices** take the shadow step: a lid line, plank gaps, the line between an arm and the body.
  5. **Glints:** 1–2 light voxels on metal, glass, gems and eyes, on the side toward the light.
  6. **Big flat faces** (6 × 6 voxels or more) get 2–3 clusters of shade or light (grain, cracks, worn spots). Never voxel-by-voxel noise.
- **Upright sprites** (1–2 voxels deep) are seen face-on, where the engine shades one flat face. Shade them like pixel art, with a lit side and a shaded side painted in, as in the coin above.
- **Touching masses** differ by at least 2 ramp steps or by hue. Otherwise they merge into one shape at a distance.

## 6. Outlines

- **Only sprites, and upright items (1–2 voxels deep) 6 or more voxels wide,** get an outline: one art pixel (1 voxel) thick, in the shadow step of each part's own ramp. The blade takes steel shadow, the guard gold accent shadow, the grip wood shadow (selective outlining).
  - The outline is darker than both the part and the backgrounds it is seen against.
  - An item under 6 voxels wide (the chunky 4 × 10 sword) skips it: a rim would take half its width. Its shaded side and the gold accent guard do the separating.
- **Solid 3D models get no outline,** painted or as an inverted hull, not even game-wide, and neither does world geometry.
  - Seen from other angles, a ring of shadow voxels around a 3D shape shows as dark stripes on its faces.
  - Separation comes from the engine's face shading, the 2-step contrast between masses, and shadow seams where there is a real crevice.
- No pure black, in either case.

## 7. Silhouettes at game camera distance

Models are sized and checked at building's design distance, 16 studs (`building/references/style-pixel.md` §11). At the default camera (vertical FieldOfView 70°), a stud covers about 770 ÷ distance screen pixels on a 1080-pixel-tall screen:

| Distance (studs) | 0.25 voxel | 0.5 voxel | 1 voxel |
|---|---|---|---|
| 10 | 19 px | 39 px | 77 px |
| **16 (design distance)** | 12 px | 24 px | 48 px |
| 20 | 10 px | 19 px | 39 px |
| 40 | 5 px | 10 px | 19 px |
| 80 | 2 px | 5 px | 10 px |

- **Minimum detail:** a detail that must read (an eye, a lock, a gem) is at least 4 screen pixels at the distance the game shows it.
  - The distances are building's (`building/references/style-pixel.md` §11): design distance 16 studs, zoom 8–32 at v = 0.5 and 8–16 at v = 0.25, so a 1-voxel detail stays at 4 px or more on a phone.
  - A 360-px-tall phone view shows a third of the table's pixels: a 1-voxel 0.25 detail reads to about 16 studs there (about 48 on a 1080-px screen). Past the zoom range, make it 2 voxels or drop it.
- **Check in Studio:**
  1. `view camera preset=front target=<model> distance=16`, then `view screenshot`; again at the far end of the zoom range.
  2. The same with `preset=isometric`.
  3. Compare both with the sketch (`design show`). The model must name itself at that size, and its key details must hold at a phone-sized view.
  4. The consistency shot (building §16): one playtest screenshot at 1080p and on a phone, both zoom distances locked at 16 (`StarterPlayer.CameraMinZoomDistance` and `CameraMaxZoomDistance`, building §11). It passes when every visible world piece (terrain, props, effects) is v or W on the grid, the screen UI sits on its own p grid (the UI guide), every color is from the master palette, Neon is within §1 rule 5, and the outline rule (§6) holds.

## 8. Characters

- **Chibi proportions** (5 studs tall):
  - head 35–45% of the height, torso 25–30%, legs 25–30%;
  - arms as long as the torso, hanging beside it;
  - head as wide as the torso, or 1 voxel wider on each side;
  - limbs at least 2 voxels wide at 0.25 (1 at 0.5 and at 1).
- **At 0.5** (10 voxels tall): head 4 × 4 × 4, torso 4 × 3 × 2, arms 1 × 3 × 2, legs 2 × 3 × 2. **At 0.25** (20 tall), double every number.
- **At v = 1** (5 voxels tall, block games): head 2 × 2 × 2, torso 2 × 2 × 1, arms 1 × 2 × 1, legs 1 × 1 × 1. Five whole voxels can't give the legs 25–30%, so they drop to 1 (20%).
- **Face** in skin (§5), on the −Z side (+Z for a side-view 2D camera, §13):
  - eyes 1 × 1, 1 × 2 or 2 × 2 voxels in a shadow step; a 2 × 2 eye gets a 1-voxel light;
  - at least 1 voxel between the eyes; the mouth is optional; no nose.
  - Hair and hats change the silhouette more than the face does.
- **Statues and NPCs that don't move:** one voxel model (`layers`), pivot at the bottom center.
- **Animated characters and creatures:** one part per moving piece (head, torso, each arm and leg).
  1. Build each piece as its own voxel model and turn it into one part: `mesh create from=<piece> replace=true`, or one `blender_model voxels` per piece.
  2. Rig them with `animation rig kind=custom root=<torso> joints=[…]`, each `pivot` on a voxel edge at the shoulder or hip.
  3. Animate on holds: keys 1/8–1/12 s apart, with easing `Constant` (no in-between), as pixel animation runs at 8–12 frames a second. The docs disagree on whether `direction` changes which key a `Constant` pose snaps to, so check in `animation preview` that each pose holds until the next key.
  - The 90° rule is for placement: a joint may pose at any angle, held until the next key.
- **Cycles for NPCs and creatures** (`animation create`, easing `Constant`). A key is 1/8 s at 8 keys a second, 1/12 s at 12:

| Cycle | Poses | Keys a second | Notes |
|---|---|---|---|
| Idle | 2–4, each moving only 1 voxel (a breath, a bob, a blink) | 8, each pose held 2–3 keys | `looped`, `priority` Idle |
| Walk | 4: contact, passing, then both mirrored (6 for a smoother walk) | 8 | `looped`, `priority` Movement; the body bobs 1 voxel |
| Attack | 4–6: wind-up, strike, follow-through, recovery | 10–12 | wind-up held longest (2–3 keys), strike 1 key; a `markers` entry at the strike for the hit and its effect |

  - End a looped cycle with a copy of its first pose at the cycle's length, so its last pose holds a full key.
  - Creatures use the same counts. Check each cycle with `animation preview` at its `time` keys, then `play_seconds`.
- **Players' avatars.** By default players keep their own avatars and the Roblox rig. They are not voxels, so take the consistency shot without them, or with the game's own body below. Give players the voxel style through accessories and tools.
  - **Avatar Settings** (Studio's File menu or Avatar tab; it covers the whole game) sets:
    - avatar type: R6, R15, or R15 & R6;
    - Body scale: Player Choice (the default) or Custom Scale, a height in studs with a min and max. Classic avatars are about 5 studs, the size of the character above;
    - Body Build limits, Custom Parts, Custom Clothing and Custom Accessories by ID (a blank Clothing or Accessories ID removes that slot), and Animation Packs (Player Choice, Standard R15 or Standard R6).
    - No gaxia-rbx-tools tool changes these: Roblox says scripts can't reach them. The user sets them, and you write down the choice.
  - **One voxel body for everyone:** a Model named `StarterCharacter` in `StarterPlayer` is used as the character model for all players. Build it in this order:
    1. The pieces as above, the head named `Head`.
    2. `instance create` inside the Model: a `Humanoid` (`RigType` R15; `HipHeight`, how far off the ground the root stands, so the legs' height: 1.5 studs at 0.5) and a Part named `HumanoidRootPart` with the torso's size and position, `Transparency` 1. An R6 `RigType` would kill it: R6 needs a part named Torso joined to one named Head.
    3. `animation rig kind=custom root=<Model>.HumanoidRootPart joints=[{part0: HumanoidRootPart, part1: <torso>}, {part0: <torso>, part1: Head, name: "Neck"}, …]`. With a Humanoid there, the rig adds no AnimationController and puts the Animator under the Humanoid; it makes the root the PrimaryPart only when there is none.
    4. `instance set` the HumanoidRootPart's `Anchored` false: the rig leaves its root anchored.
    5. Test walking in a playtest.
    - The head's joint is named `Neck`: a player character dies when its Neck Motor6D is removed (`Humanoid.RequiresNeck`, true by default).
    - A player character walks and idles through its `Animate` script. To play the voxel cycles, publish them (`animation publish`, with the user's OK) and set the script's walk and idle animation ids from a script, as Roblox's "Replace default animations" guide does (the `scripting` skill).
  - `StarterPlayer.LoadCharacterAppearance` false skips loading each player's appearance. At runtime a script can dress a character with `Humanoid:ApplyDescription` (the `scripting` skill); HumanoidDescription's scale values don't affect R6 bodies.
- **Voxel accessories:** one part named `Handle` inside an `Accessory`. The Handle holds an `Attachment` named like the body's attachment:
  - `HatAttachment`: hats, helmets, crowns;
  - `HairAttachment`: hair;
  - `FaceFrontAttachment`: masks, glasses;
  - `BodyBackAttachment`: backpacks, wings, quivers;
  - `WaistBackAttachment`: tails;
  - `NeckAttachment`, `BodyFrontAttachment`;
  - `LeftShoulderAttachment` or `RightShoulderAttachment`: shoulder pets.
  - `Humanoid:AddAccessory` welds the Handle where the names match. Test it on a rig from `animation rig`.
  - **The Handle is one part:** `blender_model voxels`, or `build voxels` then `mesh create from`. Set `CanCollide` false and leave it unanchored.
  - **Budget:** at most 4,000 triangles, the Marketplace limit for a rigid accessory and a good in-game budget too.
  - **Size** from the Marketplace boxes: a hat at most 1.87 × 2.5 × 1.87 studs on a normal body (7 × 10 × 7 voxels at 0.25), 3 × 4 × 3 on a classic one.
  - **Voxel:** hats, helmets, hair blocks, masks, glasses, backpacks, wings, tails, shoulder pets, held items. **Not voxel:** clothing and body shape (layered clothing and body parts are outside this file).

## 9. Items and tools

| Item | Voxel size, grid | Build | Parts after merging |
|---|---|---|---|
| Coin | 0.25, 8 × 8, 2 deep | §3 example: shadow rim, base face, a 2 × 2 shade mark, an L of light top-left, shade at the lower right | 20 |
| Sword | 0.25, 6 × 20 upright | tip 2 wide; blade 4 wide × 11 rows (outline, light left, base right); guard 6 × 2 gold accent; grip 4 rows of wood, 2 wide inside its outline; pommel 2 rows; guard and pommel 3 deep | 18 when 1 deep |
| Pickaxe | 0.25, 14 × 18 upright | head a crescent 12–14 wide and 3–4 tall at the middle, tapering to 1-voxel points, steel ramp, 2–3 deep; haft 2 wide, 14–16 long, wood, its top through the middle of the head; a 1-voxel band where they meet | 25–40 |
| Potion | 0.25, 8 × 11 × 8 layers | from the bottom, flask slices are circles 6, 8, 8, 8, 8, 6, 4 wide; then a neck of 2 slices and a wood cork of 2 slices, both 2 × 2; below the liquid line the outer voxels take the liquid's ramp, its top layer one step lighter; above it the glass color (water light); a 1–2 voxel glint top-left | 40–80 |
| Chest | 0.5, 8 × 6 × 5 layers | from the bottom: a shade layer; 3 wood layers with gold accent bands in columns 2 and 7; the third of them with a shadow seam row on the front; a lid layer 8 × 1 × 5 and a top layer 8 × 1 × 3 (the stepped round top) in the wood light; a 2 × 2 gold accent lock 1 voxel proud on −Z, on the body just under the seam. When the chest opens, the chest's own `build voxels` stops at the seam (its 4 lower layers), and the lid and top layers are a second `build voxels` named `Lid` inside it (`parent=<chest>`, the same `origin` raised 4 v). The Lid hinges at the seam, the back bottom edge of its bounding box (the body's back top edge, on +Z, away from the lock): set its `WorldPivot` there with its X axis along the seam, as building §3 does for a door leaf (`instance set` with `WorldPivot` = `{position: [x, y, z], rotation: [0, 0, 0]}` on a chest facing −Z) | 25–40 |

- **Held tools:** the hand holds the part named `Handle`, which must be a direct child of the `Tool`. A Tool is held in the right hand by default.
  - **One part (simplest):** `mesh create from=<voxel model> name=Handle parent=<Tool> replace=true`, then set it unanchored with `CanCollide` false. It shows as a box in playtests until `mesh publish`, which needs the user's OK.
  - **Parts route:** `build voxels` names every merged part `Voxel`, and a path reaches only the first of equal names, so:
    1. Draw the sprite twice with the same `origin` and voxel size: once with only the grip's inner run (one color, one rectangle, so one part), once with every other cell.
    2. `build voxels name=Grip parent=<Tool>` with the first. `instance set path=<Tool>.Grip.Voxel name=Handle parent=<Tool>`, then `instance delete paths=[<Tool>.Grip]`.
    3. `build voxels name=Body parent=<Tool>` with the second, then `build weld root=<Tool>.Handle paths=[<Tool>.Body]` (a Model path welds all its parts).
    4. One `script run` that sets `Anchored` and `CanCollide` false on every BasePart in the Tool.
  - The Tool's `Grip` sets how it sits in the hand. Test with `playtest give_tool`.
- **Pickups** (coin, potion, gem): `CanCollide` false so players walk through them, `CanTouch` true for the pickup's `Touched` script.
- **Moving pieces** live in `Workspace.PixelMoving`, in the folders `Doors`, `Platforms`, `Spinners`, `Pickups` and `Chests`. Make `Workspace.PixelMoving` or a folder with `instance create` only if it is missing, and never a second one with the same name.
  - Each pickup is its own Model in `Pickups` (a pickup made one part by `mesh create from` goes back into a Model with `build group`), and each chest that opens is its own Model in `Chests`, with its lid the Model `Lid` inside it (the chest row above).
  - The `audio-vfx` pixel guide owns their stepped motion (a pickup's spin and bob, the lid's swing) and reads these folders.
  - Doors, platforms and spinners are world pieces (§4, building §3).

## 10. Route and budget

| Route | Use it for | Budget | Notes |
|---|---|---|---|
| `build voxels` (Parts) | items, props, statues; models the user will tweak in Studio | parts after merging: flat item 10–40 (coin 20, sword 18), round item (potion) 40–80, prop 20–200, character or statue 40–300 | One Part per merged rectangle. The tool refuses more than 100,000 voxels or 5,000 parts. Every color change splits a run, so noise costs parts: a 16 × 16 checker of 2 colors is 256 parts, a flat 16 × 16 face is 1. |
| `build voxels`, then `mesh create from=<model> replace=true` | one part per model without Blender: tool handles, accessories, a prop cloned many times | 12 triangles per merged part (hidden faces stay): about 1,600 merged parts fit the 20,000-triangle limit | Keeps part colors and drops transparency. A mesh has one material: pass `material: "SmoothPlastic"`, or it takes the first part's when they differ. Collision is `Default` unless you pass `collision`. Shows as a box in playtests until `mesh publish` (ask the user first). |
| `mesh` with box `add`s | voxels mixed into a sculpted mesh | 12 triangles per box | `create` with `material: "SmoothPlastic"` (without it the part stays Plastic) and `smooth: "flat"`, no bevel, no `noise`, `jitter`, `smooth` or `subdivide`: they break the grid. `mesh-modeling` §1 applies, except rule 4's sink, so no `settle`: boxes meet face to face. |
| `blender_model voxels`, then `blender_export` and `asset import` | big or detailed models (past ~300 merged parts), characters' pieces, accessories | outer faces only, flat same-color areas merged; at most 200,000 voxels and 20,000 triangles per MeshPart | One palette texture and one material: one MeshPart. Colors arrive only through Open Cloud: without keys, the EditableMesh route brings geometry only, so ask for the keys or use the second row. |

- For voxel models these part counts replace the Parts column of `modeling` §4: every color run is a part, so a voxel coin needs more parts than one built from a few shapes. A mesh route makes any of them one part.
- **Merging order:** `build voxels` joins runs along each row, then equal runs down the rows, then equal rectangles through the layers. Draw long runs of one color and line regions up across rows to cut the part count.

## 11. Collision, pivots and placing

- **Pivot at the bottom center.**
  - `blender_model voxels` puts the origin there.
  - A new Model's pivot is the center of its bounds until it is first moved. Place a `build voxels` Model by its bounds: the §3 `origin` formula, or `build drop` onto the floor.
- **On the grid:** the model's min corner is on a multiple of v, and of W when it stands on W blocks, so its faces line up with the world's.
- **Collision:** voxel Parts collide as drawn. A converted or imported MeshPart needs a `CollisionFidelity` and decoration needs collision off, as in `modeling` §6, step 6.
  - **Pickups:** `CanCollide` false, `CanTouch` true.
  - **Held tools and accessories:** `CanCollide` false, unanchored, welded to the Handle.
- Leave `CastShadow` on. Roblox notes that turning it off can leave artifacts in the shadows cast on that part.

## 12. Amateur tells

| Tell | Fix |
|---|---|
| A third voxel size in view, or a model rescaled ×1.3 | Models in v only; redraw, never rescale |
| Props turned 15° or placed off the grid | 90° turns, faces on the grid |
| Flickering faces where voxels overlap | Exact face-to-face placement (§1, rule 3) |
| A dark rim around a solid 3D model | No outline in 3D; 2-step contrast between masses |
| Every edge darker (pillow shading) | One light direction; the engine shades the faces |
| Voxel-by-voxel noise or dithering | Clusters of 2 × 2 or more, 2–3 per big face |
| Smooth Ball or Cylinder parts, bevels, gradients | Stepped circles, flat colors, stepped bands |
| Shadows that are only darker or grayer | Hue-shifted ramps: cool darks, warm lights |
| Bright and saturated everywhere, white glints all over | Saturation peaks at the base; glints of 1–2 voxels |
| A lone voxel, jagged 1-3-1 steps, doubled lines | Remove or join it; even steps; single lines |
| Details that vanish at the game camera | At least 4 px at play distance (§7) |
| A paper-thin held item seen from the side | Guard, pommel and head 2–3 voxels deep |
| Transparent glass voxels | Opaque glass ramp with a glint |
| A 300-part prop made of noise | Flat clusters, or one MeshPart (§10) |
| A side-view character showing its back, or mirrored | Face on +Z, every row reversed (§13) |

## 13. 2D pixel games

- **Sizes** follow building §10: one art-pixel size, 0.5 or 0.25. The 5-stud character is 10 (v = 0.5) or 20 (v = 0.25) px tall, a 4-stud tile 8 or 16.
- **Side view:** the camera is at +Z looking −Z, so a character faces +Z. `build voxels` sprites read correctly from −Z, so reverse every grid row, and put a 3D model's face and lock on its +Z side.
  - Characters, pickups and enemies are upright sprites centered on the play plane (Z = 0), shaded like pixel art (§5): building's 2D light (recipe B) is flat, and the shading is in the art.
- **Top-down:** solid 3D models (`layers`), seen from building §10's camera 60–75° down.
- Cycles, outlines and ramps are as in 3D (§5, §6, §8).

## 14. Done checklist

- [ ] The pixel sketch was approved: at most 32 px a side, at most 16 colors, hue-shifted ramps from the library, light from one side.
- [ ] Filled flat, the silhouette names the object. The smallest detail is at least 4 px at the game's camera distance.
- [ ] Two sizes in view: models in v, the world in W. Faces are on the grid, placement turns are 90° only, and nothing is rescaled.
- [ ] No overlaps, no orphan voxels, no Ball, Cylinder, WedgePart or CornerWedgePart, no image textures or transparency. Neon only on a pickup's 1–2 glint voxels.
- [ ] Inside its route's budget (§10): parts from the `build voxels` result, triangles from `mesh info` or `blender_export check`.
- [ ] Pivot at the bottom center, standing on the floor, with collision set by its role.
- [ ] Pickups and chests that open are their own Models in `Workspace.PixelMoving` (`Pickups`, `Chests`); a chest's `Lid` pivots on the seam.
- [ ] Screenshots from the front and isometric at the design distance, 16 studs, and at the far end of the zoom range match the sketch.

## Sources

- Raymond Schlitter (SLYNYRD), "Pixelblog 1: Color Palettes": hue shifts of about 20° per step at most, saturation peaking mid-ramp. slynyrd.com/blog/2018/1/10/pixelblog-1-color-palettes
- Lospec, "Pixel Art Outlines Part 2: Using Color": outlines darker than the object and its background; selective outlines. lospec.com/articles/pixel-art-outlines-part-2-using-color
- Pixnote, "Shading & Lighting" (pillow shading, a top-left light by default, value over hue on small sprites), "Resolution" (mixed pixel sizes) and "Animation Basics" (idle 2–4 frames, walk 4–6, attack 4–8 with a longer wind-up and a 1–2-frame strike, 8–12 FPS). pixnote.net/en/learn/shading, pixnote.net/en/learn/resolution, pixnote.net/en/learn/animation
- Wayline, "Pixel Art for Games", lesson 2: even stair-steps, doubles, orphan pixels. wayline.io/learn/pixel-art/1. "Sprite Animation", lesson 1: a walk cycle of 4–8 frames, sprites played at 8–12 frames a second. wayline.io/learn/sprite-animation/0
- 80.lv, "Using Voxels for Simple Dioramas": one level of detail per scene, sized from the smallest element that must read. 80.lv/articles/using-voxels-for-simple-dioramas
- A TU Delft thesis that rebuilds voxel models from orthographic pixel-art views: silhouette intersection works for simple models and misses concave regions. repository.tudelft.nl
- Roblox Creator Docs: Camera.FieldOfView (default 70), EditableMesh (60,000 vertices, 20,000 triangles), modeling specifications (20,000 triangles per mesh), rigid accessory specifications (4,000 triangles, sizes, attachment names), Humanoid:AddAccessory, Tool (a BasePart named Handle inside, the right hand by default), Enum.CollisionFidelity, Model.WorldPivot, BasePart.CastShadow, Enum.PoseEasingStyle and Enum.PoseEasingDirection (they disagree about `Constant`).
- Roblox Creator Docs on players' avatars: StarterPlayer (a Model named StarterCharacter is used as the character model for all players; LoadCharacterAppearance sets whether a player's appearance loads); Avatar Settings (from the File menu or the Avatar tab, its defaults not accessible with scripts; a blank Custom Clothing or Custom Accessories ID removes that slot: avatar type R6, R15 or R15 & R6, Body scale Player Choice or Custom Scale, classic avatars about 5 studs, Body Build, Custom Parts, Custom Clothing, Custom Accessories, Animation Packs); Character appearance (HumanoidDescription's Scale row: "This doesn't affect R6 body types"; Humanoid:ApplyDescription); the NPC kit (HumanoidRootPart is the rig's root and the Model's PrimaryPart); Humanoid (RequiresNeck: a player character dies if the Neck Motor6D is removed, true by default; HipHeight: the RootPart's distance off the ground; RigType: an R6 Humanoid dies with no part named Torso joined to Head); Use animations ("Replace default animations": a script sets the character's `Animate` script's animation ids).
- `animation` tool facts from `server/tools.mjs`: `rig` custom takes `root` and `joints` of `{part0, part1, name?, pivot?}`; `create` takes `keyframes` with `easing` Constant, `markers`, `looped` and `priority` (Idle, Movement, Action…); `preview` takes `time` or `play_seconds`; `publish` uploads through Open Cloud or opens Studio's publish dialog. `instance create` takes `{class, name, parent?, properties{}}`.
- Building's camera (`building/references/style-pixel.md` §11): a voxel is `0.71 · ViewportSize.Y · v / D` pixels at FOV 70, so a 0.25 voxel at 16 studs is 4 px on a 360-px-tall view and at 48 studs 4 px on a 1080-px one.
- Tool facts from this repo's `server/tools.mjs`, `plugin/GaxiaRbxTools.lua` (build voxels: merging, limits, `origin`, every part named `Voxel`; build weld; mesh create `from`, `parent`, `replace`, and `material`, which a shape create without it leaves at the engine's Plastic and a `from` create takes from the first part when the parts differ) and `blender/addon/GaxiaRbxTools_Blender.py` (model voxels). `animation rig kind=custom` (plugin `handlers.anim_rig`): it adds an AnimationController only when the Model has no Humanoid, sets PrimaryPart to the root only when none is set, anchors only the root, and warns about parts not joined to it. `instance set` takes a CFrame property such as `WorldPivot` as `{position, rotation}` (plugin `toCFrame`). Lightness, chroma and hue of the library ramps models use (gold accent, steel, gem, skin) computed from their hex values (CIE L*C*h and HSB): every step 15.2–19.9 L* and 11.4–14.0° of hue, inside building's gates (13–20 L*, 10–17° per step, never past 20°).
