# Hair UGC playbook (procedural, headless Blender)

How to make a Roblox Hair accessory at the quality the owner approved on 2026-10-23: a messy wolf-cut mullet
with ash-blue root dye ("round 6 v3"). Six rounds of owner feedback went into it. The scripts are in
`scripts/hair/`; the approved style is `scripts/hair/style_wolfcut_mullet_ashdye_v3.json`. Nothing here uploads
or publishes: uploading is a separate owner decision (`ugc-items.md`).

**The approved recipe in one line:** **A + C opaque**. A sculpted-clump body (A, closed lens tubes) gives the
volume. Opaque "cut cards" (C: each card split into 3 closed flat strand fingers, no alpha) go on the fringe,
sides, crown and mullet. Every guide gets a physics drape over a head + neck + upper-back proxy. The texture is
painted strands × baked AO, with grey highlight strands and a reverse-ombre dye. Stats: 3,874 tris (2,332 base +
1,542 fingers), one opaque 1024 texture, 0 open edges.

## 0. Before you start

- **Read the owner's bar first:** `ugc-items.md` (fees, hair section), and the project's memory notes on the hair
  quality bar and fit envelopes if there are any.
- **Research the current best sellers in the target style.** Use the catalog API with
  `Category=18&Subcategory=20&SortType=2&SortAggregation=3&MinPrice=1&Keyword=<style>` (`Category=4` is rejected).
  Save 4–6 thumbnails (700 px, `thumbnails.roblox.com`) to `<work>/refs/01_….png`, `02_…` and keep the URLs in
  `refs/urls.txt`.
  - These are internal reference only: never commit them or re-upload them, and never copy their meshes.
  - Fetch them with `tr -d '\r'` on Windows URL lists, and print with UTF-8.
- **Learn what the best sellers look like.** They are legacy Part + SpecialMesh + TextureId: about 4k tris, 50–60
  welded curled crescent locks, and a 512² texture with two strand strips (dark root band, bright sheen band,
  motion-blur streaks). Alpha is not used: Marketplace accessories don't accept SurfaceAppearance alpha (it fails
  validation as of Sept 2026).
- **Set up the work folder:** `<work>/scripts/` = copy of `scripts/hair/*`, plus `<work>/styles/<name>.json`.
  Outputs go to `<work>/<name>/`, `<work>/textures/`, `<work>/export/` and `<work>/renders/`. Python outside
  Blender is `py -I`. Blender is 5.2, run headless with `-b --factory-startup`.

## 1. Commands

```
B="/c/Program Files/Blender Foundation/Blender 5.2/blender.exe"
cd <work>/scripts
"$B" -b --factory-startup --python build.py -- --style ../styles/<style>.json --tech clump_card --variant opaque --seed 7 --name <name> [--no-bake]
"$B" -b ../<name>/<name>.blend --python render.py -- --tech <name> [--quick --res 500]
py -I sheet.py --rows rows.json --title "..."      # refs row + one row per build (5 views) + 150 px row
py -I lum.py ../renders/<name>_catalog.png ../refs/01_*.png    # contrast at 150 px vs refs
```
- **What a build writes:** `<name>/<name>.blend`, `<name>/report.json`, `textures/<name>.png` (painted × AO) plus
  `_base.png`, and `export/hair_<name>.glb` / `.fbx` (bbox-centred; the report gives the centre offset for the
  HairAttachment).
- **Iterating:** use `--no-bake` (no AO bake) and `render.py --quick --res 500`, then do one full build at the end.
- **The other techniques:** `--tech clump` / `strand` / `card` build them alone, for comparisons only.

## 2. Pipeline (what `build.py` does)

1. **Coordinate frame.** The origin is the HairAttachment (head top centre); +X is the character's LEFT, −Y is the
   FRONT, Z is up. The head stand-in is a rounded cylinder (r 0.6, top 0, bottom −1.2). Roblox ↔ Blender is
   (−x, z, y).
2. **Guides.** Lock roots go in rings around a crown whorl (`tech.<t>.rings` = `[dist, count, width scale, layer
   offset, len_frac min, len_frac max]`; upper rings sit higher and are cut shorter, so their tips shingle), plus
   hand groups (`groups`: fringe, side_L, side_R) and the mullet rows (`mullet`).
3. **Flow.** Each lock marches over a rounded flow surface (`flow_round`) with tangential gravity and the style's
   side sweep (`sweep_deg`) down to its cut height (`cut_z`, blended toward `mullet.outer_z` at the back).
   `max_len` 2.8 is needed for long backs.
4. **Body proxy (`body_proxy`).** The head column is smooth-unioned with an R15 neck capsule and an upper-torso box
   (shoulder line z −1.25). This lets back locks flow from the occiput onto the nape and upper back.
   - Below `rest_z` the lock's layer offset drops to `rest_off + rest_keep × (offset − rest_off)`. Without this,
     locks hang straight off the skull and float about 0.2 stud off a blocky back.
   - After the sim, centre lines are pushed `min_gap` out of the plain (unsmoothed) neck/torso.
5. **Physics drape (`physics`).** A follow-the-leader relaxation, root → tip, in one ordered pass per step:
   - gravity (`gravity` × per-lock `rand`);
   - each joint blends back to its start bend (`stiff_root*(1-t)^stiff_falloff + stiff_tip`);
   - segment lengths are restored from the parent;
   - points are pushed out of the proxy at the lock's layer minus `collision_r`.

   Extras: `root_lift`, `wave_*` S-curves, `cross_frac`/`cross_deg` crossing locks, `converge` tip clumping (only
   tips within 0.18), `tip_flick`, and `guard_rise` (rejects any lock whose tip rose). Cost is 5–15 s in pure
   numpy.
6. **Two layers (`hybrids.clump_card`).** `build_layer` runs path → physics → sweep → budget loop once per layer:
   - **Base:** clumps (`tech.clump` + `base_over`), ≤ `budget_base` tris (2,400; the build used 2,332), with the
     scalp slab.
   - **Cards:** `tech.card` + `card_over` + `opaque_over`, ≤ `budget_cards` (1,550; used 1,542), no slab, no
     spikes. `off_add` 0.05 lifts the cards above the base, and `tz_floor` −1.74 keeps card tips inside the box.
   - **Opaque fingers:** `fingers` = {n 3, thick 0.014, sides 3, spread 0.6, len_min 0.65}. Each card becomes 3
     closed, tapered, fanned strips with staggered lengths, alternating 0.006 apart, so nothing is coplanar.
   - **Budget loop:** if a layer is over budget, `rings_per_stud` drops ×0.92 per retry. If `rings_min` stops it
     ("TOO MANY TRIS"), cut lock counts instead.
7. **Fit.** A soft clamp (tanh knee 0.14) squeezes only the outermost tips into the Normal Hair box with a 0.05
   margin. It never clamps the bottom: an over-long back shows up as negative `down` slack, so the owner hears
   about it instead of the back being shortened silently.
8. **Texture (one atlas, shelf-packed, uniform texel density).** Each lock gets its own rect and is painted with:
   - strand streaks (`streak_*`), a dark root, light tips (`tip_len`) and a darker underside (`underside`);
   - a ridge light (`ridge_*`) and sheen bands where the lock crosses each `sheen_z` height;
   - grey highlight strands (`hi_amt` 0.75, `hi_thresh` 0.62, `hi_density`, `hi_floor`, `colors.hi`);
   - an optional **reverse-ombre dye** (`dye`), described below.

   Then a Cycles AO bake on the same UVs is multiplied in (`ao_min`, `ao_gamma`). The dye builds use
   `ao_min` 0.35 so the light roots survive.
   - **Dye settings:** `root` / `tip` colours, `fade_start` 0.25 / `fade_end` 0.85 (fraction of lock length, root
     0 → tip 1), `streak_amt`, `root_shadow` / `root_shadow_amt`.
   - Set `colors.under` (the scalp slab) to a darkened root colour.
   - Lock roots are mostly hidden under the layer above, so a dye that fades early (0.1 → 0.7) with a 0.6 root was
     invisible.
9. **Render (`render.py`).**
   - **Catalog view:** hair alone, transparent background, ortho, yaw 12 / el 8, framed on its extents like the
     catalog thumbnails.
   - **Grey R15 dummy (head, neck, upper torso):** front / 3-4 / side (profile) / back at 85 mm, centre z −0.8.
   - **Settings:** EEVEE with backface culling. The lighting `--amb 0.25 --key 2.0 --exposure -2.0` is calibrated
     so black hair matches the catalog refs' luminance.

## 3. Checks (all in `report.json`; run every build)

| Check | Pass |
|---|---|
| tris | ≤ 4,000 (budget loop target 3,990); report the base/card split |
| open edges / non-manifold / zero-area / loose verts | 0 / 0 / 0 / 0 (opaque route) |
| UVs | all in 0..1, one texture ≤ 1024 (≤ 2048 allowed; PBR maps smaller) |
| Hair box, Normal | `pass_margin_0.05` true; read `slack_per_side`. Width is usually the binding side. Box: 1.87 W, 1.25 up / 1.875 down, 0.9375 front / 1.25 back of the attachment |
| Hair box, Slender | still fails by ~0.04 in every build: report it, don't hide it |
| body | `verts_inside_body` 0; below-shoulder gap p10 ≈ 0.08 (resting, not floating) |
| head | a few root verts inside the head are fine (hidden under the scalp slab) |
| no coplanar | `layer_check`: card verts within 0.004 of a base vert ≈ 0 (a hit at a crossing is OK; flat overlap is not) |
| contrast at 150 px | `lum.py`: black refs ≈ p50 0.09 / p90 0.18 / p98 0.25, std 0.057. Plain black builds came out flat (std 0.046); highlights bring p90 to 0.16–0.18 |
| geometry identity | when only the texture changes, compare vertex/face counts and the coordinate + UV sums against the previous `.blend` |

**Judging.** Only judge from `technique_compare.png`: the refs row on top, every build at the same framing in 5
views, plus a 150 px row. Never judge one render on its own. Our own scores ran 0.5–1 point higher than the owner's
eye, and the owner rejected round 5 even though it scored highest. So say what is still worse than the refs and
let the owner pick.

## 4. What failed, and why

- **Blender hair curves → mesh: 3/10** (2026-10-20). Uniform tubes and no lock shapes.
- **Pure thin strands (B, curve-tube best-seller method): 5–6.** Under 4k tris it needs about 150 strands, and
  crown strands read as "spider legs" arching over the crown. Layering cards on top made it worse (5).
- **Alpha strand cards (C): 4.** A haystack with stray alpha specks. AlphaMode Transparency fails Marketplace
  validation, so cards are in-game only. Keep them only as the opaque cut-finger variant.
- **Stiff guides (round 1).** "The modelling is fine but it looks stiff." This needs a real gravity drape.
  - A plain verlet/PBD solver crept: tips climbed over the head after about 100 steps. Causes were the
    collision-offset ramp, ≥3 constraint iterations, and straightening the rest bends.
  - Follow-the-leader with collision floor = min(start sdf, layer) − collision_r fixed it.
- **Short back (round 2).** The owner asked for a mullet ("ทรงรากไทร"). It needed a body proxy, or the long back
  floats or pokes into the torso.
- **Round 5 stacked four fixes at once: rejected.** It got a 4-row flipped back, a new side-swept fringe, removed
  crown tufts and added highlights. Our score went up (6.5) but the owner said "it went wrong in many places, the
  back looks weird". Going back to round-4 geometry and changing only the texture won approval. **Change one
  thing per round, keep the last approved geometry frozen, and let the owner judge by eye.**
- **Small issues:**
  - The default Cube shows up in renders, so delete all objects first.
  - `rng.uniform(hi, lo)` with reversed bounds; sort the bounds.
  - Uniform xy scaling to fit the box pushed hair into the head; use the soft clamp instead.
  - Unrendered black catalog images: check the max pixel value before judging.

## 5. Making a new hair (the knobs)

Copy the approved style JSON and change one group of settings at a time. Rebuild with the same seed so the
comparison is fair.

| Want | Change |
|---|---|
| Different cut / length | `cut_z` (az table, studs below the attachment), `cut_jitter`, `hairline_z` |
| Longer / shorter back (mullet) | `mullet.outer_z`, `back_z` (must keep `down` slack ≥ 0), `start_az` / `full_az` (where the back starts) |
| More / fewer back layers | `mullet.layers`, `layer_count`, `layer_s`, `layer_az` (wider than 130..230 drapes over the torso's back corners and squeezes into them), `layer_w`, `layer_off`, `layer_flare` |
| Fringe direction / sweep | `sweep_deg` (negative = toward the character's right), the fringe group `az`, `tz` or `tz_az` (asymmetric cut), `sweep_add` |
| Volume / messiness | `off_min` / `off_max`, `flare`, `flick_side`, `physics.root_lift`, `cross_frac`, `wave_amp`, ring `width scale` |
| Droop vs stiffness | `physics.gravity`, `stiff_root`, `stiff_tip`, `stiff_falloff`, `rand` |
| Lock count / detail vs tris | `hybrids.clump_card.base_over.rings` / `group_mult` / `mullet_mult`, `card_over` / `opaque_over` counts, `budget_base` / `budget_cards` |
| Crown tufts | `spikes` (stiff lifted tubes; can read as arches from the back) |
| Colour | `colors` (under, root, base, tip, sheen, hi), `dye.root` / `dye.tip`, `fade_start` / `fade_end`; examples: silver root [0.85,0.86,0.9], ash-blue [0.5,0.66,0.88] → black tip [0.05,0.05,0.06] |
| Shine | `sheen_z` (list of heights), `texture.<t>.sheen_amt` / `sheen_w`, `hi_amt` / `hi_thresh` |

**The texture-only variant flow.** This is what won approval: same style + seed, different `colors` / `dye` /
`texture`, built with `--name <variant>`. The geometry stays byte-identical, so the owner compares colour alone.

**Where things live in the 2026-10-23 test:** `ugc/hair-technique-2026-10-23/` in the obby-for-robux project.
`APPROVED_v3/` holds the frozen approved build. `renders/r1..r5` and `blends_r2..r5` hold every round, and
`scripts/README.md` has the full round history.
