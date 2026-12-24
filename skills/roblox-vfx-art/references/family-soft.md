# Family soft: dots, halos, puffs, floss and orbs

Seven generators in `scripts/protex/soft.py`. Signatures come from `python $S/protex/cli.py list
--family soft`; when this file and that output disagree, the tool is right. Section numbers in
brackets are PLAYBOOK sections; tags as in `gates.md`.

**State: close, not pro (round 3, scores 6/6/5/6/6/5).** Section 10 lists what is still wrong. Read it
before choosing a generator for a hero layer.

## Contents
1. Shared arguments and the sidecar
2. Role table: which generator, which arguments
3. soft.sugar_dot
4. soft.halo
5. soft.puff_pop
6. soft.puff_decay
7. soft.floss_loop
8. soft.floss_tongue
9. soft.lolli_orb
10. State after round 3: open issues and decisions waiting

## 1. Shared arguments and the sidecar

- `tier`: `grey` (a tint sheet: the card's Color colours it), `#RRGGBB`, a core tier (`common`, `rare`,
  `epic`, `legendary`, `mythic`), `tease`, or a palette name. A colour-baked sheet needs Color white.
- `studs`: the card's peak Size. It decides the dark edge, so never leave it at the default.
- `edge`: `auto` (default), `baked` or `twin`. `outline` is refused (outline files are retired).
- `size`: canvas px (1024 for sheets). `layout`: per generator below. `seed`: picks the drawing.
- `python $S/protex/cli.py build soft.<name> --out F.png [--arg value ...] --sidecar` writes `F.json`;
  its `meta` holds `dark_edge` (`mode`, `baked_from`, `phone_from`, and for twin mode the `twin` block:
  SizeScale, Color, peakOpacity 0.5-0.8, viewOpacity 0.65, ZOffsetDelta, sync), `settings` (mode,
  Lifetime) and `measure`. Copy `dark_edge` into the hand-off (H6). Copy
  `placement` (reach, ink per side, hole, directional) into the card layer's `texture` block (H8).
- The band rule: an ink band is baked where it reaches 2 px at gameplay under the drawing's own T2 cap;
  no band is drawn under 4 texture px; below `baked_from` the sidecar declares a twin.

## 2. Role table: which generator, which arguments

| Card role (layout, mode) | Generator and arguments | Dark edge at the kit's Sizes |
|---|---|---|
| `kit.sugar_dot` (single), Size 0.25-3.2 | `soft.sugar_dot style=bead` for cores and motes, `style=flat` for specks and ink holes; `studs`=Size | baked from 0.64; 1.3x twin below (1.35x under 0.5) |
| `kit.soft_halo` (single), Size 0.8-4.5 | `soft.halo style=cel tier=<tier>`; `bloom` only as a faint support glow | none (kind soft) |
| `kit.sugar_puff` (4x4 OneShot), Size 2.5-3.84 | `soft.puff_pop style=inside_out studs=<Size>`; a contact puff that lingers: `soft.puff_decay` | baked from about 1.9 (heap, tadpole) to 3.0 (flat cumulus): pick `shape` so `baked_from` <= Size |
| `kit.floss_boil` (4x4 Loop) | `soft.floss_loop style=rising` (aura body) or `round` (altar idle) | baked from about 1.2-1.5 |
| `kit.floss_boil` (4x4 OneShot), cards use Size 2.0-2.5 | `soft.floss_tongue style=floss studs=<Size>` | **twin mode**: it bakes only from about 3.2-3.9 (open issue 1) |
| orb body (no kit role: `kit.x.<name>`) | `soft.lolli_orb style=swirl` or `bands` | ink limb ring; dark disc behind at small Size |

## 3. soft.sugar_dot

`sugar_dot(seed=1, size=256, style='bead', tier='grey', studs=0.4, edge='auto')`, kind crisp, single.

- **Anatomy** [2.1, S]: a hard disc filling 86 % of the frame. `flat` = one value (a speck, a mote, or
  a hole when tinted ink or grape: the dark body is its own edge). `bead` = body, a lower-right cast
  shade and one gloss dot (a sugar pearl).
- **Dark edge**: a baked ink band 2 px on phone_small, capped at 0.07 of the frame (phone-true from
  Size 1.25; 2 px at gameplay from 0.64); else the twin.
- **Gates**: PX.T1, T2, margin, rimPx (declare `measure.twin` below 0.64). R1 only when focal.
- **Board**: `soft-sugar_dot.png`. The flat disc is also the lolli orb's dark backing disc.

## 4. soft.halo

`halo(seed=1, size=512, style='cel', tier='legendary', peak=0.95)`, kind soft, single.

- **Anatomy** [2.1, 2.15]: a colour-baked glow for **behind the reveal icon only**. Alpha is under 0.5
  by 0.30 of the half-frame, a faint tail runs to 0.65-0.70, alpha 0 from 90 %. Every outline is
  lopsided (low-order waves plus scallops weighted to one side): drawn, not stamped. `cel` = three
  flat alpha steps (0.24, 0.52, 1.0 x `peak` at radii 0.64, 0.44, 0.27) with 2 px edges; `bloom` = a
  hard hot step inside a lopsided soft falloff. Never a round Gaussian (the v1 halo).
- **Colour**: saturated tier colour with a light tier tint at the centre, never cream or grey, so the
  steps keep their hue over CandyDim.
- **Settings**: LightEmission 0.5-0.7 (in `settings`). Compose leaves out halos over Size 4.5.
- **Gates**: T1, T2 and rimPx are n/a; PX.margin; R2 on the dim plate (dL >= 45) when it is the read.
- **Board**: `soft-halo.png`.

## 5. soft.puff_pop

`puff_pop(seed=1, size=1024, layout='4x4', style='inside_out', tier='tease', studs=2.0, edge='auto',
lobes=0, shape='auto')`, kind crisp, pop sheet, OneShot. Layouts 4x4 and 2x2 (8x8 refused).

- **Anatomy** [2.4, A]: frame 0 a chubby star-pop seed (<= 0.2 of the peak area); a cloud that grows
  on an ease-out, lobes out of step, to the peak at frame 3; then erosion on a front-loaded area curve
  (0.86, 0.68, 0.53, 0.40 of the peak; consecutive IoU 0.60-0.72, no hold) while pieces drift outward;
  specks on frame 14, frame 15 empty. Each big lobe carries a moon highlight; one flat body value.
- **shape**: `cumulus`, `tadpole`, `heap`, `trefoil`, `peanut`, `bean`, or `auto` (the seed picks).
  `lobes` 3-7 overrides the count.
- **style**: `inside_out` (the poof: a hole opens inside the biggest lobe and the ring breaks at the
  cusps into scalloped crescents) or `bite` (a scalloped bite from one side leaves pointed crescents).
- **Settings**: Lifetime 0.5-0.8 s (32-20 fps), Rotation +-180, RotSpeed +-20-50, Speed 1-3, Emit
  3-10, Size constant or growing <= 1.3x, LE 0-0.2. 2x2: Lifetime 0.15-0.25 s.
- **Colour**: a pale tint with one channel <= 230 (`tease`), never grey (mud on the sky) or cream.
- **The band thins with the piece** (g2r2, PX.ink): a piece whose constant band would hold over 0.38
  of it takes a band held to 0.30 of the local half-thickness, which stops where it would be under 2.5
  texture px. Every frame is <= 0.36 ink (the cloud frames were 0.52-0.72). The cost: the thin late
  frames lose their band, so R1.frames at Size 3.0 is 6/12 (frames 0-5) where it was 12/12.
- **Gates**: all PX.T5 pop rows, PX.T6.fps at the card's Lifetime, PX.ink, rimPx, R1 and R1.frames.
- **Board**: `soft-puff_pop.png`. Best peak so far: tease, seed 3, at Size 3.0.

## 6. soft.puff_decay

`puff_decay(seed=1, size=1024, layout='4x4', style='hollow', tier='tease', studs=2.0, edge='auto',
lobes=0, shape='auto')`, kind crisp, **decay** sheet, OneShot.

- **Anatomy** [2.4, 2.16, A]: frame 0 is the full cloud (its own drawing, never a pop's tail) and the
  sheet only erodes, on a front-loaded curve (0.86, 0.73, 0.61, 0.50) while pieces drift out and the
  puff turns a little.
- **style**: `hollow` (up to three lobed holes open inside the biggest lobes and merge), `noise`
  (cracks open along a noise field and widen; a crack is >= 3 output px wide), `foam` (round bubbles
  open all over and merge into lace).
- **The pin**: PX.T5.frame0 prints CHECK. The card's Size curve must supply the pop (first visible Size
  <= 1/3 of the peak, TM1). Copy the sidecar's `pin` into the hand-off.
- **Settings**: 4x4 OneShot, Lifetime 0.6-1.0 s. Dark edge as puff_pop.
- **Board**: `soft-puff_decay.png`.

## 7. soft.floss_loop

`floss_loop(seed=1, size=1024, layout='4x4', style='rising', tier='mythic', studs=1.0, edge='auto',
lobes=5)`, kind loop, Loop. Layouts 2x2, 4x4, 8x8.

- **Anatomy** [2.4 boil loop, A]: every frame is the whole billow. Lobes are born, swell, curl round
  and shed; 1-2 hooked bites travel round the edge; the billow breathes once per loop (coverage CV
  0.12-0.20, consecutive IoU 0.60-0.75) and the last frame flows into the first.
- **style**: `rising` (aura body: lobes are born in the foot, climb and tear off the crown as wisps;
  the column leans once per loop) or `round` (altar idle). `lobes` 3-7.
- **Settings**: Loop at 16-20 fps, or OneShot with StartRandom and hidden ends.
- **Gates**: PX.T5.loopCV <= 0.20, loopMotion <= 0.90, rimPx; R1 when it is the body of a hero aura.
- **Board**: `soft-floss_loop.png`. The round tease loop (16 of 16 frames reading) is the family's
  best sheet. Use 4x4: the 8x8 loop repeats an 8-frame cycle (open issue 4).

## 8. soft.floss_tongue

`floss_tongue(seed=1, size=1024, layout='4x4', style='floss', tier='mythic', studs=2.0, edge='auto',
licks=2)`, kind crisp, pop sheet, OneShot. 4x4 only.

- **Anatomy** [2.5, S, A; the flame tongue turned into floss, never fire]: 2-3 chubby tongues of
  different heights with round gummy tips rise from a lobed base, each curling away from its
  neighbour; the second is 0.64-0.80 of the main one; every V notch is open >= 3.5 gameplay px at the
  declared Size. A small bud at frame 0, growth over frames 0-4, then a scalloped bowl eats it from
  below into rising crescents; specks before the empty tail.
- **style**: `floss` (three flat bands: body, underside shade, a crescent highlight) or `haloed`
  (a cream-pale core, the tier colour along the underside, the ink band and a 3-5 px glow; kind
  haloed). A haloed tongue in an amber, orange or peach hue (12-58 deg) is refused: it reads as fire.
- **Dark edge**: baked from about Size 3.2-3.9 (1024 sheet); a 1.25x twin below. The licks drift off
  a twin, so draw tongues big.
- **Settings**: Lifetime 0.5-0.7 s (32-23 fps), StartRandom allowed.
- **Board**: `soft-floss_tongue.png`.

## 9. soft.lolli_orb

`lolli_orb(seed=1, size=1024, layout='4x4', style='swirl', tier='mythic', studs=2.0, edge='auto',
stripes=5, stripe_share=0.5, gap_alpha=0.25)`, kind loop, Loop.

- **Anatomy** [2.19, A]: a no-mesh striped sphere. Opaque candy stripes roll across translucent candy
  glass (`gap_alpha` 0.12-0.28) inside a baked ink limb ring. Each stripe is a swoosh: fat facing the
  viewer, narrowing to a point before the ring and the pole. The glass beyond the terminator is a
  deeper shade. Stripes are a pale tier tint (never cream) with a flat shade band and a lit-edge
  highlight. One loop turns the ball by a whole number of stripe spacings.
- **style**: `swirl` (a helix: the lollipop) or `bands` (beach-ball segments).
- **Dark edge**: the limb ring at 2.5 px gameplay, capped; below the Size where the capped ring is
  2 px a dark disc (`soft.sugar_dot style=flat`, 1.2x, ink) sits behind (`dark_edge.phone_twin`).
  `measure` reads the ring at about half its width (`dark_edge.measure_note`).
- **Settings**: Loop at 16-20 fps.
- **Board**: `soft-lolli_orb.png`.

## 10. State after round 3: open issues and decisions waiting

Round 3 tools: 22 samples through `vfxcheck.py textures`, 0 failures; old T5 fringe 0.0 on all. The
judge's verdict was still **close, not pro**. Report any of these that the texture you build shows.

**Major**

1. **Twin-edged sheets have no working dark edge.** Below `baked_from` the twin, scaled about the cell
   centre, is a lopsided drop shadow on eroding pieces. R1.frames at the declared Size: 0/11 (twin
   pop), 1/10 and 2/10 (two decays), 1/12 (grey tongue); our own check 4/12 on a tease pop at Size 1.2.
   Twin sidecars also name a random Lifetime beside a sync rule. *Until decided: build erosion sheets
   at Size >= `baked_from`, or hand them over as support.*
2. **The baked band is all-or-nothing per piece.** Rimmed and rimless pieces share frames; erosion
   frames are 47-64 % ink; the last third is pale rimless specks.
3. **Silhouettes read as other objects**: a paw print, a gourd, a bat and moon, an apple with a stem,
   two horns, a badge. Check LOOK.1 on every seed; change `seed` or `shape` until the puff is a puff.
4. **The 8x8 loop is an 8-frame cycle drawn eight times** (lag-8 IoU 0.767 against lag-4 0.459).

**Minor**

- Five puff peak pairs are closer than IoU 0.75 (6 of 28 by the builder's count, median 0.69).
- Decays do not erode like their models: `foam` is a torn ribbon, `noise` 2-3 angular chunks.
- Baked bands are thin on phone_small (0.97-1.74 px); the tongue's is 1.9 px at gameplay.
- The swirl orb is under R1 on every frame (0.53-0.57: the glass alpha is 0.25); the bands orb's ring
  is 0.96 px and needs its dark disc.
- Drawing artifacts: white hairlines, thorn spikes, an ink-only lick loop, pale rimless bubbles.
- Three peaks fill less than the 0.32-0.38 of the cell the model sheets fill.
- The halo's core goes near-white on the sky at LE 0.5-0.7 (keep it behind the icon over CandyDim); the
  legendary mid step turns terracotta on CandyDim.

**Decisions waiting for the lead**

- Erosion sheets under `baked_from`: either `measure` judges a declared ink band apart from T2 so small
  sheets can bake a 2 px band, or erosion sheets get a minimum Size.
- Mythic rim #7A1F4E is only proposed (S7.21): the code uses ink and flags it.
- Tool requests: a lower bound on loop motion in `measure.py`, and R1.frames as a tool row.
