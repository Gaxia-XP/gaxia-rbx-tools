# Hair technique pipeline (test 2026-10-23)

**Round 6 (current): the owner preferred round-4 geometry over round 5.** The candidate recipe is the
**round-4 A+C opaque geometry** (`../styles/messy_short_black_r4.json`, `--tech clump_card --variant opaque`, seed 7)
with texture-only variants, each a full style file that differs from the r4 style only in `colors`, `sheen_z`,
`texture` and `dye`:
- `../styles/messy_short_black_r6_hi.json`: v1, grey highlights (round-5 highlight strands + two sheen bands);
- `../styles/messy_short_black_r6_dye.json`: v2, reverse-ombre dye (silver root → black tip) + highlights;
- `../styles/messy_short_black_r6_dye_ash.json`: v3, colour option (ash-blue root → black tip) + highlights.
```
"$B" -b --factory-startup --python build.py -- --style ../styles/messy_short_black_r6_dye.json --tech clump_card --variant opaque --name r6_dye
"$B" -b ../r6_dye/r6_dye.blend --python render.py -- --tech r6_dye
py -I sheet.py --rows rows_r6.json --title "..."
```
`--name` gives a texture-only variant its own output folder / texture / export names. Geometry identity was checked:
vertex count, face count, coordinate sums and UV sums are identical to `../blends_r4/clump_card_opaque.blend`.
**Dye params (`style.dye`):** `root` / `tip` colours, `fade_start` / `fade_end` (fraction of lock length, root 0 → tip 1),
`streak_amt`, `root_shadow` / `root_shadow_amt` (thin dark band at the very root). Set `colors.under` (scalp slab) to
a darkened root colour. The dye files also raise `texture.clump.ao_min` to 0.35, so the baked AO doesn't swallow the
light roots. In the first try (root 0.6, fade 0.1→0.7, ao_min 0.18) the dye was invisible, because each lock's root
part is mostly hidden under the layer above.

Round 5 (archived, rejected by the owner: "the back looks weird"): A+C opaque =
`build.py -- --tech clump_card --variant opaque` with `../styles/messy_short_black.json`: sculpted clump body (A)
+ opaque cut-card strand fingers (C, no alpha) on the fringe, sides and mullet tips only; physics drape on a
head + neck + upper-back proxy; wolf-cut mullet back; side-swept fringe; grey highlight strands. Opaque, watertight,
one 1024 texture: the publishable route. See "Round 5 recipe" below.

Parameterized, reproducible hair builder used for the technique test. One **style JSON** (the haircut) is
turned into a Roblox Hair accessory by one of three **techniques**. Everything runs headless; nothing is
uploaded, imported or published.

## Files

| File | What it is |
|---|---|
| `../styles/<style>.json` | The haircut: hairline, cut line, sweep, crown whorl, layer offsets, lock groups, crown spikes, colours, per-technique density, per-technique texture recipe. **Edit this to make a new hair.** |
| `head.py` | Head stand-in geometry (rounded cylinder r 0.6, 1.2 tall, top z 0 = HairAttachment). |
| `hairlib.py` | Pure numpy: guides (rings around the whorl + hand groups), surface-flow centre lines, sweeps (closed lens/triangle tubes, double-skin cards), scalp cap slab, atlas packing, procedural texture painting. |
| `build.py` | Blender: builds one technique, fits the Normal Hair box (soft clamp), paints the atlas, bakes AO (Cycles) into it, exports GLB/FBX, writes `report.json`, saves `.blend`. |
| `render.py` | Blender: catalog-style hair-alone view (transparent, exposure calibrated to catalog thumbnails) + grey R15 dummy (head, neck, upper torso with shoulder line at z -1.25) front / 3-4 / side (profile) / back. |
| `sheet.py` | Pillow: `technique_compare.png` (refs row + one row per build, 5 views each + 150 px row). Rows default to the round-4 set; `--rows rows.json` / `--title` for others. Round-3 version (prev vs current halves): `r3/sheet.py`. |
| `lum.py` | Pillow: internal-contrast check at 150 px (hair-pixel luminance p10/p50/p90/p98, std, share of highlight pixels) for catalog renders and refs. |
| `rows_r6.json` | Sheet rows for round 6 (round-4 original + texture variants v1–v3). |
| `rows_r5.json` | Sheet rows for round 4 vs round 5 (`py -I sheet.py --rows rows_r5.json --title "..."`). |
| `peek4.py` | Pillow: mullet refs / round-3 A / any builds, 5 views (`py -I peek4.py <render dir> <name> [name ...]`). |
| `peek3.py` | Pillow: mullet refs / round 2 (reframed) / current, 5 views, for one technique while iterating (`py -I peek3.py <tech> [cur_dir] [out.png]`). |
| `peek2.py` | Pillow: refs + round 1 vs current views for one technique. |
| `peek.py` | Pillow: quick 4-ref vs 4-view contact sheet for one technique while iterating. |
| `rbxm_classes.py` | Read-only study tool: lists classes / MeshId / TextureId in a binary `.rbxm` (used to learn how ref items are set up). |

## Commands (Git Bash; PowerShell works the same with `&`)

```
B="/c/Program Files/Blender Foundation/Blender 5.2/blender.exe"
cd ugc/hair-technique-2026-10-23/scripts
"$B" -b --factory-startup --python build.py -- --style ../styles/messy_short_black.json --tech clump --seed 7
"$B" -b ../clump/clump.blend --python render.py -- --tech clump            # add --quick while iterating
py -I peek.py clump                                                          # quick look vs refs
py -I sheet.py                                                               # full comparison sheet
```
`--tech` is `clump`, `strand`, `card`, or a hybrid `clump_card` / `strand_card` with `--variant alpha|opaque` (output name `<tech>_<variant>`, e.g. `../clump_card_opaque/`, `textures/clump_card_opaque.png`, `export/hair_clump_card_opaque.glb`; render with `--tech clump_card_opaque`). `--no-bake` skips the AO bake (fast iteration). `--no-physics` skips the round-2 drape. `--debug` prints locks the physics guard rejected. `--res 1024` texture size.
Round 1 vs round 2: round-1 renders/textures/exports/scripts are kept in `../renders/r1`, `../textures/r1`, `../export/r1`, `r1/`, style `../styles/messy_short_black_r1.json`; `py -I peek2.py <tech>` shows r1 vs current.
Round 5 archive: `../renders/r5` (+ `technique_compare_r5.png`), `../textures/r5`, `../export/r5`, `r5/`, `../blends_r5/`, style `../styles/messy_short_black_r5.json`.
Round 4 archive: `../renders/r4` (+ `technique_compare_r4.png`), `../textures/r4`, `../export/r4`, `r4/`, `../blends_r4/`, style `../styles/messy_short_black_r4.json`.
Round 3 archive: `../renders/r3` (+ `technique_compare_r3.png`), `../textures/r3`, `../export/r3`, `r3/`, `../blends_r3/`, style `../styles/messy_short_black_r3.json`.
Round 2 archive: `../renders/r2` (original renders + `technique_compare_r2.png`), `../textures/r2`, `../export/r2`, `r2/` (scripts), `../blends_r2/` (.blend + report per technique), style `../styles/messy_short_black_r2.json`. `../renders/r2/reframed/` = the round-2 blends re-rendered with the round-3 `render.py` (same dummy, framing and side view), which is what the sheet compares against:
`"$B" -b ../blends_r2/clump.blend --python render.py -- --tech clump --outdir renders/r2/reframed` (render the archived blends before the textures are rebuilt, they point at `textures/<tech>.png`).

## Inputs → outputs

- In: style JSON, technique name, seed.
- Out: `<tech>/<tech>.blend`, `<tech>/report.json`, `textures/<tech>_base.png` (painted) and `textures/<tech>.png`
  (painted × baked AO, the one to ship), `export/hair_<tech>.glb` + `.fbx` (bbox-centred; the report gives the
  centre offset to place the HairAttachment), `renders/<tech>_{catalog,front,34,side,back}.png`.

## How a hair is generated

1. **Guides.** Lock roots are placed in rings around a crown whorl (`tech.<t>.rings` = `[distance, count, width
   scale, layer offset, min length fraction, max length fraction]`), plus hand groups (`groups`: fringe, sides,
   nape). Upper rings sit on higher layers and are cut shorter, so their tips show as shingles over the lower
   rows (this is what breaks the "helmet dome").
2. **Flow.** Each lock walks over a rounded flow surface (`flow_round`) with tangential gravity and the style's
   side sweep until it reaches its cut height, then the lower part lifts (`flare`) and flicks sideways (`flick_side`).
3. **Sweep** by technique:
   - `clump`: closed 5-sided lens tube, wide body, straight taper to a sharp point (watertight, root fan + tip point).
   - `strand`: closed 3-sided (ridge) tube, thin, many more locks.
   - `card`: double-skin curved ribbon (two skins 0.004 apart, never coplanar), strands + tips painted in alpha,
     over a few opaque under-clumps.
   Crown spikes (`spikes`) are added for silhouette. A closed dark scalp slab (`cap_part`) hides the head.
3b. **Physics drape (round 2, `style.physics`, per-technique overrides in `tech.<t>.physics`).** Runs in
   `build.make_paths` before sweeping, so every technique gets it. `--no-physics` turns it off (the round-1 `build.py`/`hairlib.py` are archived in `r1/` and its style in `../styles/messy_short_black_r1.json`, for reference).
   - Start pose = the round-1 guide (flare/flick scaled by `start_flare`), resampled to `n` points. A few locks
     get an extra sweep (`cross_frac`, `cross_deg`) so they cross their neighbours. Each lock also gets a gentle
     S-curve (`wave_amp`, `wave_cycles`), and its second point is tilted off the scalp (`root_lift`).
   - Solver (`hairlib.simulate`): follow-the-leader relaxation over `steps`. Each step, gravity moves every free
     point down by `gravity` × per-lock scale. Then, in one pass from root to tip:
     - each joint blends back toward its start bend with stiffness `stiff_root*(1-t)^stiff_falloff + stiff_tip`;
     - the segment length is restored from the parent point;
     - the point is pushed out of a rounded head proxy (`collision_round`) at the lock's own layer, minus
       `collision_r`.
   - Per-lock spread comes from `rand` (gravity, stiffness, lift).
   - After the sim, tips of neighbouring locks are pulled together (`converge`, `clump_size`; only tips already
     within 0.18 stud). A small random `tip_flick` follows. A guard keeps the start pose for any lock whose tip
     rose more than `guard_rise` (the build log prints how many; 0 in the final builds).
   - Why not plain verlet/PBD: with velocity, or with more than 2 constraint iterations against this proxy, locks
     crept up and over the head top (tips rose up to 1.2 studs after ~100 steps). The ordered root-to-tip pass
     cannot move a point toward the root, so it doesn't creep.
   - Cost: about 5–15 s for 150 locks, pure numpy, no Blender physics needed.
3c. **Mullet back + body proxy (round 3, `style.mullet`, `style.body_proxy`, `style.max_len`).**
   - Cut line: from |az| = `mullet.start_az` to `full_az` the cut of the outer crown locks blends (smoothstep) from
     `cut_z` down to `mullet.outer_z` (`hairlib.cut_height`). Top, fringe and sides keep the round-2 cut.
   - Layers: `mullet.layers` stacked root rows on the occiput/nape (`hairlib.mullet_layer_groups`, appended to
     `groups`). Row 0 is highest, outermost (`layer_off[0]`), widest (`layer_w[0]`) and shortest; the last row is
     lowest, innermost, thinnest and reaches `back_z`. Row heights interpolate between `outer_z` and `back_z`;
     `layer_count` locks per row (× `tech.<t>.mullet_mult`, else `group_mult`), spread over `layer_az` (180 = back
     centre; `layer_narrow` narrows the lower rows), tips ± `layer_jitter`. `tech.<t>.mullet_w` = extra width
     scale [top row, bottom row] for that technique.
   - Body proxy: `hairlib.sdf_flow` = head column (ending at `col_bottom`) smooth-unioned (`blend`) with a neck
     capsule (`neck_z`, `neck_r`) and a rounded upper-torso box (`torso_top` = shoulder line, `torso_half`,
     `torso_round`). The smooth fill bridges the notch under the skull, so the back locks flow from the occiput
     onto the nape and upper back. The march and the drape sim both use it.
   - Lying down: between `rest_z[0]` and `rest_z[1]` each lock's layer offset blends to
     `rest_off + rest_keep × (layer offset − rest_off)`. Without this the locks hang straight down from the skull
     and float ~0.2 stud off a blocky R15 back, because gravity alone never pushes them toward a vertical back.
   - After the sim every centre line is pushed at least `min_gap` out of the plain (unsmoothed) neck/torso
     (`hairlib.push_out_body`). Wide flat locks over the torso's back corners poked in until `layer_az` was
     narrowed to 130..230 and `min_gap` raised to 0.07.
   - `max_len` (2.8) caps the march length; the long back locks need more than the round-2 1.8.
3d. **Hybrids (round 4, `style.hybrids`).** `--tech clump_card` = A clumps + C cards, `strand_card` = B strands + C cards.
   - `build.build_layer` runs the whole path → physics → sweep → budget loop once per layer: first the base technique
     (`tech.<base>` + `base_over`, fewer locks than the solo build, ≤ `budget_base` tris, with the scalp cap), then a
     card layer (`tech.card` + `card_over` [+ `opaque_over`], ≤ `budget_cards` tris, no cap, no spikes, no
     under-clumps). Same physics, body proxy and mullet params for both layers. Split used: 2,400 base + 1,550 cards.
   - Card placement: `card_over.rings` (crown fluff, cut short by `len_frac`), `groups_only` (fringe, side, mullet
     rows) with `group_mult` / `mullet_mult`. `off_add` 0.05 lifts every card above its base layer; `tz_floor`
     −1.74 stops card tips from going lower (this is what fixed C's −0.007 bottom overshoot).
   - Variants: `alpha` = double-skin cards with alpha strands (SurfaceAppearance AlphaMode Transparency, in-game
     only). `opaque` = each card cut into `fingers.n` closed flat strand ribbons (`hairlib.sweep_fingers`; tapered,
     fanned by `spread`, staggered by `len_min`, alternate fingers 0.006 apart), painted with the opaque `fingers.tex`
     recipe, no alpha, watertight, the publishable route. Fingers cost ~3× a card, so `opaque_over` has fewer cards.
   - One 1024 atlas per hybrid holds both layers (alpha variant: only the card rects carry alpha). A face attribute
     `hair_layer` (0 base, 1 cards) keeps normals recalculation off the open double-skin cards.
3e. **Round 5 recipe changes (all in the style JSON).**
   - No crown cards: `hybrids.clump_card.card_over.rings` and `opaque_over.rings` = `[]`; cards only on the
     `groups_only` groups (fringe, side, mullet). Freed tris go to the base: split 3,000 base / 950 cards
     (`budget_base`, `budget_cards`); `base_over` = round-3 lock counts with wider clumps (ring width scale 1.2–1.3,
     `mullet_w` [1.45, 1.05]).
   - Crown spikes removed (`spikes` = [], old list in `spikes_r4`): the stiff lifted spike tubes were the arches
     ("spider legs") over the crown. Found by A/B builds with and without spikes / with the old sweep.
   - Fuller back: `mullet.layers` 4, `layer_off` [0.2, 0.03] (outer rows stand off), `layer_flare` [1.0, 0.2]
     (per row, top..bottom), `fan_deg` 18 (rows swing out sideways from the back centre; more fails the box width,
     see limits), `tip_out` 0.12 / `tip_up` 0.05 (`hairlib.tip_curl`: after the drape, back tips flick out along the
     surface normal and up), `tip_inner` 0.3 (innermost rows keep only 30% of the flick so they stay on the back),
     `body_proxy.rest_keep` 0.4.
   - Side-swept fringe: `sweep_deg` −48..−50 at the front (all hair near the face flows to the character's right);
     fringe group `az` [−50, 65], `tz_az` [−0.95, −0.52] (long over the right eye, short at the part side; replaces
     `tz`), `sweep_add` −8, `tz_jitter`.
   - Grey highlights: `colors.hi`, darker `colors.root` / `under`, `texture.<t>.underside` 0.42, `hi_amt` 0.75,
     `hi_thresh` 0.62, `hi_soft`, `hi_density`, `hi_floor` (top layer gets full strength), `tip_len` 0.4, and
     `sheen_z` = [−0.08, −0.62] (two sheen bands). The fingers use the same `clump` recipe (`fingers.tex`).
     Check with `py -I lum.py ../renders/clump_card_opaque_catalog.png ../refs/07_*.png`: target ≈ refs
     (p90 0.15–0.22, p98 0.24–0.27, std ≈ 0.056).
4. **Budget.** `build.py` lowers `rings_per_stud` until the mesh is ≤ `tri_budget` (3,990) tris.
5. **Fit.** Soft clamp (tanh knee 0.14) squeezes only the outermost tips into the Normal Hair box with 0.05 margin.
6. **Texture.** Every lock gets its own atlas rect (uniform texel density). Painted per lock: strand streaks
   (blurred noise across u), root darkening, light tips, darker underside, a sheen band where the lock crosses
   `sheen_z` (stronger on upper layers). Then Cycles AO is baked into the same UVs and multiplied in
   (`ao_min`, `ao_gamma`).

## Quality checks used

- `report.json`: tris ≤ 4,000; open edges, non-manifold edges, zero-area faces, loose verts, UVs outside 0..1;
  Normal + Slender Hair box slack (0.05 margin) overall and per side (`slack_per_side`: left/right/back/front/up/down);
  verts inside the head; `body`: verts inside the plain neck/torso (must be 0), gap of the below-shoulder verts
  to the body (p10/p50/p90, floating check) and the lowest z; GLB/FBX written. Hybrids add `hybrid_split`
  (tris per layer) and `layer_check` (card verts within 0.004 of a base vert, nearest-distance p1/p50: a proxy for
  coplanar card-on-base faces; the 1–2 hits seen are cards crossing a base lock, not lying flat on it).
- The soft clamp never touches the bottom (−z) of the box, so a back that is too long shows up as a negative
  `down` slack in the report instead of being shortened silently.
- Renders use backface culling (Roblox draws one side only). Lighting defaults (`--amb 0.25 --key 2.0
  --exposure -2.0`) were calibrated so our black hair has the same luminance spread on hair pixels as the
  black catalog refs (refs p10/p50/p90 ≈ 0.03/0.08/0.18 sRGB; check with the snippet in the test report).
- The catalog view is framed on the projected extents like the catalog thumbnails; refs come from
  `thumbnails.roblox.com` at 700 px (`../refs/urls.txt`).

## Known limits (2026-10-23 state, round 4)

- Round 5: the Normal box width is the binding limit (left slack 0.001; the soft clamp squeezes the widest
  back locks). A wider fan pushed clamped back locks into the torso's back corners.
- Round 5: the closest hair below the shoulder line sits ~0.11 off the back (round 3: 0.08). This is the cost of
  the flipped, fuller back.
- Hybrids halve the base's lock count to make room for cards, so the body gets coarser; crown cards/fingers
  read as thin arches ("spider legs") over the crown, worst on B+C.

- Root fan centres sit ~0.01 inside the head (18-44 verts, hidden under the cap slab).
- `card` has open edges by design (2,004) and needs SurfaceAppearance AlphaMode Transparency, which Marketplace
  accessories did not accept as of Sept 2026 (in-game try-on only).
- Mullet length vs the Hair box: the Normal box reaches 1.875 below the attachment (1.825 with our margin). On
  the R15 dummy (shoulder line −1.25) that leaves about 0.55–0.6 stud of hair below the shoulder line. Longer
  (mid-back) backs need a different plan, such as a split tail accessory or a shorter `back_z`.
- `rings_min` wins over the budget loop: if the build stops with TOO MANY TRIS, lower `rings_min` or lock counts.
- Judging is done only on `technique_compare.png` (refs row vs ours, same framing) and at 150 px, never on a
  single render in isolation.
