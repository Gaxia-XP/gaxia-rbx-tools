# Aura UGC playbook: rendering-trick auras (procedural, headless Blender)

How to make an aura accessory whose look comes from how Roblox draws a MeshPart (depth fighting and back-face
culling) instead of alpha or emissive, at the quality the owner approved on 2026-10-23. Three tricks, one item
each. The scripts are in `scripts/aura/`; the approved styles are `scripts/aura/styles/*.json`. Nothing here
uploads or publishes: uploading is a separate owner decision (`ugc-items.md`).

| Item | Trick | Approved | Tris | Type / attachment |
|---|---|---|---|---|
| A Holo Glitch Hearts | FLICKER: coplanar z-fight, pink/cyan shimmer that re-rolls as the camera or avatar moves | `A_holo_glitch_hearts_vmore.json` (14 hearts + 9 sparkles, 4-heart halo behind the head) + its GAP003 fallback | 3,592 | Shoulder / NeckAttachment |
| B Dream Bubbles | SEE-THROUGH shell: inverted spheres show their far inner wall and a puffy star/heart inside | `B_dream_bubbles_vmore.json` (8 bubbles: 4 big + 4 small) | 3,360 | Shoulder / NeckAttachment |
| C Phantom Crystal Wings | SEE-THROUGH by angle: body-facing half of each shard flipped, solid from behind, open crystals from the front | `C_phantom_crystal_wings_solid_outline.json` (3 solid shards per wing keep the outline readable from the front) | 1,232 | Back / BodyBackAttachment |

## When to use

- The owner wants an aura that looks "magic" or "glitchy" but must ship as an **opaque** Marketplace accessory.
  Alpha (SurfaceAppearance AlphaMode Transparency) fails validation and colour maps must be opaque, so these
  tricks are how we get shimmer and see-through without alpha.
- Flat sprite-card auras (`ugc-items.md` "Flat-card auras") are the other route; they need alpha to look right and
  are in-game only.
- A is an **owner-granted exception** to the no-z-fighting rule (`quality-gates.md`), for that one item. Never use
  coplanar faces anywhere else, and never "fix" A's flicker as a defect.

## 1. The three tricks

### A. FLICKER (`build_A`, `slab()` twice)
- **How:** every heart is two closed slabs at offset 0, each with its own atlas region (holo-pink / holo-cyan).
  Layer 0 caps are fanned around a centre vertex; layer 1 caps are ear-clipped and its side quads use the other
  diagonal. Identical triangulation gives bit-identical depth, so one colour wins everywhere and nothing flickers;
  mismatched triangles round depth differently, so you get a per-triangle patchwork that re-rolls on every move.
- **Fallback (GAP003):** layer 1 grown by 0.003 stud all round (outline offset + thickness), painted with a striped
  pink/cyan holo mix. No coplanar faces; it reads holographic up close and may flicker only far away (or never).
  `build.py` always writes it next to the main build.
- **Upload risk: high.** Roblox's accessory validator has a coplanar-triangle check, and Marketplace policy bans
  items that rely on platform glitches. Run Studio validation on the main build first; if it is flagged, ship
  GAP003 and tell the owner the shimmer is gone.

### B. SEE-THROUGH shell (`sphere(..., invert=True)`)
- **How:** each bubble is a watertight icosphere with every normal pointing inward. With back-face culling the near
  half is always culled, so from any angle you see the far inner wall (painted film + rim + highlight) and the
  core inside it. Cores are normal outward solids ("puffy sticker" star or heart).
- **Upload risk: medium.** It needs the Handle's `DoubleSided = false`; Studio's importer sets it true, which
  turns every bubble into an opaque ball. Validators that reject back faces / inverted normals could flag it; the
  mesh itself is watertight and manifold.

### C. SEE-THROUGH by angle (`build_C`, half flip)
- **How:** each shard is a closed 6-sided crystal; faces whose outward normal points at the body (−Y) are flipped
  and painted the violet "inside" region. From behind it looks solid ice; from the front you look into open
  crystals with their faceted gem cores; from the side it is a cutaway. The approved build keeps feathers 0, 2, 6
  of each wing solid (`solid`) so the wing outline still reads from the front.
- **Upload risk: medium**, same as B (`DoubleSided = false` needed, inverted faces).
- **Store art and avatar renders:** turn backface culling ON (as in game) and shoot from behind, where the
  wings read solid. From the front they nearly vanish in game, and a render without culling shows violet
  inner faces players never see (obby store art, 2026-11-15).

## 2. Before you start

- Read `ugc-items.md` (fees, Shoulder/Back bounds, accessory handles) and the project's memory notes on UGC
  quality and head-item fit over thick hair, if there are any.
- One change per round: the owner approved A and B after a **vcurrent / vbig / vmore** round where each variant
  changed one thing (bigger pieces, then bigger + more). Keep approved style JSONs frozen and add new ones.
- **Set up the work folder:** `<work>/scripts/` = copy of `scripts/aura/*`, new styles in `<work>/scripts/styles/`.
  Python outside Blender is `py -I`. Blender 5.2, headless:
  `"/c/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P script.py -- args`.

## 3. Step by step

1. **Concept (optional, ~10 s):** `concepts_render.py -- <work>/renders all [params.json]`, then
   `py -I concepts_sheet.py <work>/renders <work>/concepts_sheet.png`. It renders the culling ON vs OFF pairs that
   prove B and C only work with `DoubleSided = false`. Concept code only; never export from it.
2. **Layout pre-check (before building):** design against conservative bounding spheres (hearts r = 0.5 × size,
   sparkles r = size, bubbles r):
   - inside the Normal ∩ Slender ∩ Classic **Shoulder** box from NeckAttachment: x ±3.025, z ±1.5, y ±1.44;
   - head-height pieces ≥ 1.04 from the head axis (thick hair is ≤ 1.01);
   - below shoulder level: |x| − R ≥ 2.08 or |y| − R ≥ 0.58 (clear of the arms and torso).
3. **Build:** `build.py -- <out> <A|B|C> styles/<style>.json` (~10 s per item). Writes GLB, FBX, blend, texture,
   info and renders (see `scripts/aura/README.md`).
4. **Checks:** read `<name>_info.json` (gates in section 4). The console `INFO` line prints the key numbers.
5. **Preview sheet for the owner:** `final_sheet.py <out> <png> A=<name> B=<name> C=<name>`, or
   `variants_sheet.py <out> <png> <item>:<v1>,<v2>` for a one-change comparison. Both exit 1 if an image check
   fails. Show the sheet; let the owner pick by eye. Say plainly that a still can't show A's motion.
6. **Studio handoff (only when the owner says go; no upload without their OK):**
   - Import the GLB (or the glb → Model → `asset insert` path in `ugc-items.md`). One MeshPart Handle, TextureID =
     the texture, no SurfaceAppearance alpha.
   - Handle: **CanCollide, CanTouch, CanQuery off; CastShadow off; Transparency 0; Color left at the default
     163,162,165.** Massless: set it on in-game/try-on copies; for the Marketplace upload copy follow
     `ugc-items.md` "Accessory handles" (the 2026-10-17 validator rejected a hand-built Handle with Massless = true).
   - **B and C: `DoubleSided = false`** (the importer sets it true and kills the trick). A: leave false as well.
   - Attachment on the Handle: `NeckAttachment` (A, B; AccessoryType Shoulder) or `BodyBackAttachment` (C; Back), at
     `attachment_in_handle_roblox_xyz` from the info JSON. Approved values: A (0, −0.0277, −0.3738), A GAP003
     (0, −0.0292, −0.3734), B (0, −0.335, −0.2), C (−0.0121, −1.2827, −0.9882).
   - Re-check A in Studio: the importer or automatic LODs could re-triangulate the two layers identically, which
     kills the flicker. Look at it moving, against a coloured backdrop.
   - Run Studio's accessory validation (A main first, GAP003 if flagged). Check the fit on Normal, Slender and
     Classic bodies and with a long/fluffy hair.

## 4. Quality gates (`<name>_info.json`)

| Check | Pass | Approved builds |
|---|---|---|
| `tris` | ≤ 4,000 | A 3,592, B 3,360, C 1,232 |
| `worst_slack` (Normal/Slender/Classic boxes from the attachment) | ≥ 0; aim ≥ 0.03 | A 0.045 (GAP003 0.042), B 0.030, C 0.327 |
| `coplanar_overlap_pairs_non_trick` | 0 (2D SAT overlap at 1e-4 stud, bucketed by plane) | 0 everywhere |
| `coplanar_overlap_pairs_trick` | > 0 in A main only; 0 in GAP003, B, C | A 7,136 |
| `boundary_edges` (welded by position) | 0 (watertight) | 0; A main shows ~1,260 non-manifold edges only because welding merges its two coincident layers; each layer is closed |
| `zero_area_tris` / `verts_inside_body` | 0 / 0 | 0 / 0 |
| `hair_clearance_min_radius` (head-area items, neck+0 … +1.9) | ≥ 1.01 (thick-hair envelope) | A 1.078, B 1.057 |
| `min_gap_to_body` (arm-swing margin) | > 0; report it | A 0.242, B 0.100, C 0.356 |
| `min_piece_gap` (bounding spheres) | B ≥ 0 (bubbles must not intersect); A may be slightly negative (flat hearts) | A 0.015, B 0.069 |
| `uv_in_0_1`, GLB read-back | true; `doubleSided:false`, no `emissiveFactor`, one embedded image, TEXCOORD_0 | all pass |
| Image checks (sheet scripts) | renders non-empty; A 3/4 frames each show pink and cyan ≥ 15 %; A main vs GAP003 differ (> 0.5 % of pixels by > 30) | all pass |

Bounds boxes (W × H × D studs): Shoulder Normal 6.90 × 3.68 × 3.24, Slender 6.05 × 3.39 × 2.88, Classic 7.0 × 3.0 × 3.0
(centred). Back Normal 9.86 × 8.59 × 4.87, Slender 8.64 × 7.91 × 4.32, Classic 10.0 × 7.0 × 4.5, depth 1/3 in front,
2/3 behind (stated for Normal, assumed for the others). The **Classic Shoulder height (±1.5)** is usually the
binding side for head auras.

## 5. Lessons (what went wrong, and the fix)

- **Blender's built-in triangulation folds overlapping slivers on concave outlines.** bmesh `triangulate`
  (EAR_CLIP and BEAUTY) on a heart cap gave triangle area 0.565 vs polygon 0.547: a hidden self z-fight. Use the
  script's own `ear_clip()` (fattest ear first) and verify the triangle areas sum to the polygon area.
- **Parametric hearts sampled evenly in t** crowd near-collinear points at the notch and tip. Resample at equal
  arc length (`heart_outline`).
- **Build each sphere as its own mesh.** Calling `bmesh.ops.create_icosphere` repeatedly into one shared bmesh
  changed faces from earlier calls (stale per-face data). `sphere()` builds in a temp bmesh and copies in.
  `create_icosphere(subdivisions=1)` = 20 faces, 2 = 80, 3 = 320.
- **Z-fight needs different triangulation** on the two layers. Render the flicker with **1 TAA sample**, or Eevee
  averages it into a smooth blend Roblox never shows.
- **Outline offset:** take the sign from the polygon's signed area and check grown area ≈ old area + perimeter × d.
- **UGC rules that shaped this:** the validator's coplanar-triangle check (hence GAP003); the watertight / no
  back-faces rule; the policy ban on items that rely on platform glitches (A's risk); alpha and AlphaMode
  Transparency fail validation; colour maps must be opaque; vertex colours are rejected (paint a texture);
  emissive is not used (the exporter sets emission 0).
- **Known risks to tell the owner:** arm swing can clip B's low bubbles (0.10 stud to the body at rest); pieces
  behind the head can clip long or fluffy hair (the check uses the thick-hair envelope, max hair reaches 1.37); the
  catalog thumbnail centre stays empty for any head-surrounding aura (raised 22° front camera shows the whole arc;
  the v-more halos fill it partly; set the real angle in Studio's ThumbnailConfiguration).

## 6. Making a new aura (the knobs)

Copy an approved style JSON, change one group at a time, rebuild with the same seed, compare on
`variants_sheet.py`.

| Want | Change |
|---|---|
| Bigger / more pieces | `A.hearts` / `A.sparkles`, `B.bubbles` (whole list; run the layout pre-check), `C.feathers` / `C.coverts` |
| Stay under 4k tris | `A.heart_segments` (vmore 30), `B.bubbles[i][5]` = 2 for small bubbles, `B.heart_core_segments` (vmore 24) |
| Colours | `<X>.colors` (sRGB stops), atlas rects in `<X>.atlas` |
| Readable outline from the front (C) | `C.solid` (indices per wing) |
| Different shape | `heart_outline` / `star_outline` / any simple 2D outline into `slab()` (A) or `puffy()` (B cores) |

**Where things live in the 2026-10-23 work:** `models/ugc-aura-tricks-2026-10-23/` in the obby-for-robux project
(`final/` phase 2, `final_v2/` the v-current/v-big/v-more round, README with every round).
