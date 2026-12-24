# Family line: glints, streaks, swooshes, rays, crackle, swirls, wisps and strips

Nine generators in `scripts/protex/line.py`. Signatures come from `python $S/protex/cli.py list
--family line`; when this file and that output disagree, the tool is right. Section numbers in brackets
are PLAYBOOK sections; tags as in `gates.md`.

**State: close, not pro (round 3, scores 5/6/6/7/5/6).** Section 12 lists what is still wrong, including
one hygiene failure found on 2026-10-02 (grey streaks fail T5 fringe). Nothing in this family has been
seen in Studio or in motion.

## Contents
1. Shared arguments and the sidecar
2. Role table: which generator, which arguments
3. line.needle_twinkle
4. line.candy_star
5. line.sugar_streak
6. line.ribbon_swoosh
7. line.stripe_rays
8. line.sugar_crackle
9. line.swirl
10. line.wisp
11. line.strand_strip
12. State after round 3: open issues and decisions waiting

## 1. Shared arguments and the sidecar

- `tier`: a core tier name (`common`, `rare`, `epic`, `legendary`, `mythic`, `gold`, `clover`) bakes the
  colours (card Color white). **No tier** builds a tint sheet (ink is grey 0.05, the deep shade grey
  0.24, the body grey 1.0: the card's Color colours it): leave `--tier` out where the default is None,
  or write `"tier": null` in the pack entry (the only way for candy_star, stripe_rays and
  sugar_crackle, whose defaults are tiers). `grey`, `None` as a CLI string and `#RRGGBB` are refused.
- `size_studs`: **the card's peak Size: always pass it** (the ink line is sized for it). Defaults: needle
  twinkle 0.65, sugar streak 1.0, swoosh 3.0; sugar crackle and wisp default to None (their own
  minimum), and for those the pack entry **must** carry `measure.size`, or PX.rimPx prints
  `n/a: no declared Size`.
- `life_min`, `life_max` (sheets): the Lifetime the fps check uses; set `measure.life` to the card's.
- No outline files: `part='outline'` and `outline_px` are gone. **Every shape is lit-first** (g2r2,
  PX.ink): the tier colour fills it inside a thin ink line that thins with the shape (`gates.md` 5, the
  line rule) and stops on arms and tips too thin to hold it. The dark read on the sky is then: the
  declared **twin** (twinkle 1.3x outline; streak and wisp 1.2x motion), the swoosh's **under-copy**
  (1.04-1.08x), a **baked side band** (rays, strips), a **thin rim or twin** (candy star), **none**
  (swirl, a support layer). Only the crackle's `ink` style is a dark body (black lightning, by design).
- A twin of 1.2-1.35x travels in the PNG (`vfx:measure`), so the pack declares it by itself; it still
  needs its own layer in the card (H6).
- `size`: the **cell** px (a 4x4 sheet at `size=256` is a 1024 canvas; the crackle's 512 cells make a
  1024 sheet).
- `cli.py build line.<name> --out F.png ... --sidecar` writes `F.json`; its `meta` holds `dark_edge`
  (`Size_for_1px`, `Size_for_2px`, px at both views), `twin` when one is declared (kind, SizeScale, Color,
  peakOpacity 0.5-0.8), `drawnFor.Size`, `min_size_studs` and `sky_read` (`gameplay.ring1`,
  `phone_small.ring1`, per-frame values). Copy `twin` and `drawnFor` into the hand-off (H6). Copy
  `placement` (reach, ink per side, hole, directional) into the card layer's `texture` block (H8).

## 2. Role table: which generator, which arguments

| Card role (layout, mode) | Generator and arguments | Own minimum Size; dark edge |
|---|---|---|
| `kit.needle_twinkle` (4x4 OneShot, 10 frames) | `line.needle_twinkle style=sheet used=10 size_studs=<Size>` | lit star, ink line; 1.3x ink twin declared under about Size 0.75 (line 0.84 px at 0.65) |
| `kit.needle_twinkle.single` (single), Size 0.5-0.8 | `line.needle_twinkle layout=None style=fat size_studs=<Size>` | as above. Blink-only under 0.7: R1 n/a |
| `kit.candy_star` (single), Size 0.25-2.5 | glints: `line.candy_star style=sparkle\|sparkle8\|wide\|tilt\|lean size_studs=<Size>`. A focal symbol: `sticker.candy_star` (`family-sticker.md`) | 1.35x ink twin at opacity 0.8 below 1.5; baked rim from 1.5 |
| `kit.candy_star.2x2` (2x2 Loop, variant) | `line.candy_star layout=2x2` | as above |
| `kit.sugar_streak` (single), Size 0.7-1.8 | `line.sugar_streak style=spindle\|comet\|dashes aspect=14-30 size_studs=<Size> tier=<tier>` | lit body, dark under-band; 1.2x ink motion twin under about Size 2.6. A support layer: R1 n/a |
| `kit.ribbon_swoosh` (4x4 OneShot), Size 2.0-3.9 | `line.ribbon_swoosh size_studs=<Size> tier=<tier>` (colour-baked adds the highlight strand) | lit strands, baked line and under-band; **under-copy** 1.04-1.08x, Z -0.2 |
| `kit.stripe_rays` (single), Size 1.6-6.5 | `line.stripe_rays style=straight\|swirl rays=17-30` | pointed rays, baked side band; a support read on the bare sky |
| `kit.sugar_crackle` (2x2 Random or Loop), Mythic only | `line.sugar_crackle style=ink shape=noodle\|loop` | about 1.9 (cards use 1.5: gap); an ink stroke by design (kind ink: PX.ink n/a) |
| `kit.strand_strip` (strip) | `line.strand_strip style=strands\|slash\|ribbon aspect=2` | a dark strand in the strip |
| `kit.x.swirl_ring` (single), Size 0.44-4.57 | `line.swirl style=ring\|wind` | none: support layer, peak opacity <= 0.25 |
| `kit.x.floss_wisp` (cards: 8x8 OneShot, Size 1.44-1.61) | `line.wisp` draws **4x4 only**, minimum 2.75: gap | baked deep shade |
| `kit.ribbon_swoosh.single` | no generator: gap (`studio-checks.md` 5) | - |

## 3. line.needle_twinkle

`needle_twinkle(seed=0, size=256, layout='4x4', style='sheet', tier=None, ratio=1.3, used=10,
size_studs=0.65, life_min=0.3, life_max=0.6)`, kind crisp, **decay** sheet, OneShot.

- **Anatomy** [2.2, A]: frame 0 is a fat concave 4-point star. Over frames 1-6 the reach eases to 0.75
  while the arms thin into needles (arm width a quarter out: 0.84, 0.36, 0.28, 0.24, 0.19, 0.17, 0.15
  of the reach). From frame 5 the tips fray; frames 7-9 are a small cross breaking into a piece or two;
  `16 - used` frames empty. `ratio`: vertical axis 1.2-1.5 x the horizontal.
- **Values**: lit-first. The star is the tier body (grey 1.0 on a tint sheet) with a cream hot core on
  colour tiers, inside an ink line of 2 drawn px held to 0.20 of the local half-thickness: the line sits
  on the fat body and lifts off the needles. Ink 0.15-0.28 of a frame (was 0.67-0.73).
- **layout None**: one sprite, `style=fat` (frame 0) or `needle` (full reach, arms <= 4 % of the span a
  quarter out; reads only at Size 3.5).
- **The pin**: decay sheet, so PX.T5.frame0 prints CHECK: the card's Size curve pins the growth (TM1).
- **Settings**: FacingCamera, Rotation 0 (+-10 deg), RotSpeed <= 15, Lifetime 0.27-0.9 s.
- **Gates**: PX.T5 decay rows, PX.T6.fps, PX.ink, rimPx (Size 0.65: line 0.84 px, PASS through the
  declared 1.3x twin at 4.37 px; Size 0.2 with no twin FAIL).
- **Board**: `line-needle_twinkle.png`.

## 4. line.candy_star

`candy_star(seed=0, size=256, layout='None', style='sparkle', tier='legendary', size_studs=1.0,
rim='auto', shade=0.2, highlight=0.0, part='auto')`, kind crisp.

- **Anatomy** [2.2, Choice]: a chubby star with a hand-feel silhouette: one long top arm that bends,
  uneven side arms (axis ratio 1.2-1.5), a slight tilt, an offset hub. A flat fill (0.66 of the core),
  one shade band (7-12 %), and a sugar glint (a cream dash and dot on the lit side, never a sparkle
  glyph). The area centroid sits on the frame centre so a twin rings it evenly.
- **layout 2x2**: sparkle, wide, tilt and lean as a variant set (FlipbookFramerate 0 + StartRandom).
- **Dark edge**: `rim=auto` gives the 1.35x ink twin at peak opacity 0.8 below Size 1.5 and a baked rim
  (>= 3 % of the frame) from 1.5.
- **part**: `auto`; a **grey** star with a baked rim ships as two files, `part=body` and `part=rim`
  (a grey rim would tint to near-black-brown): the rim is a flat silhouette tinted ink, same Size,
  ZOffset -0.05. Name it `X_rim.png` so PX.rimPx finds it, and give it its own role. Tested pack:
  `{"file": "star.png", "args": {"tier": null, "size_studs": 1.8, "part": "body"}}` plus the same with
  `"part": "rim"` as `star_rim.png`: PX.rimPx 1.73 / 0.88 px PASS.
- **Settings**: upright, never spins (FacingCameraWorldUp, RotSpeed <= 15).
- **Gates**: PX.T1, T2, rimPx, R1 from Size 0.7. Measured: legendary Size 1.5 baked PASS; Size 0.8
  alone 0.00 FAIL, with the twin PASS.
- **Board**: `line-candy_star.png`. This is the family's proof that a thin rim keeps the tier colour.

## 5. line.sugar_streak

`sugar_streak(seed=0, size=256, layout='None', style='spindle', tier=None, aspect=16.0,
size_studs=1.0)`, kind crisp, single. Drawn long along **+X** for VelocityParallel (Studio check S7.5).

- **Anatomy** [2.3, S]: hard edges, tapered tips. Lit-first: the tier body with a dark under-band along
  its lower side (0.20 of the width), a hairline above and, on colour tiers, a cream centre line; the
  tips stay lit. Ink 0.19-0.25 (was 0.72).
- **style**: `spindle` (aspect 15-30, symmetric), `comet` (the belly leads toward +X), `dashes` (four
  dashes of falling length), `lens` (aspect >= 90, `size=512`: a pale hairline, Size >= 3).
- **aspect**: 14-400. **Under 14:1 is refused** (a 10:1 streak read as a slab in g2r2): widen a ribbon
  with Size or Squash in the card, not here.
- **Dark edge**: the under-band is 1 px at gameplay only from about Size 2.6; below that the sidecar
  declares a 1.2x ink **motion twin** (a same-file dark copy emitted with it), carried in `vfx:measure`.
  A streak is a support layer: its `sky_read` is reported, not required.
- **Settings**: VelocityParallel, Squash reaching >= 2 during the life, random rotation <= 10 deg, Speed
  25-160, Lifetime 0.07-0.4 s, Emit 4-25.
- **Gates**: PX.T1, T2, PX.ink, rimPx (Size 1.0 with twin 1.2 PASS at 4.48 px), old T5 fringe 0.000 on
  grey and colour sheets.
- **Board**: `line-sugar_streak.png`.

## 6. line.ribbon_swoosh

`ribbon_swoosh(seed=0, size=256, layout='4x4', style='sweep', tier=None, size_studs=3.0, width=0.14,
span_deg=190.0, life_min=0.27, life_max=0.35)`, kind crisp, pop sheet, OneShot. 4x4 only.

- **Anatomy** [2.7]: frame 0 a sliver of the head (<= 2 % of the peak); the arc sweeps in over frames
  0-3, keeps turning while its hairline tail catches up (4-6), frays from both ends (7-11); frames 12-15
  empty. Three strands: a thick main strand with a pointed head and two thinner ones inside it; two
  flecks trail the tail. Face-on, sweeping counter-clockwise.
- **Values**: lit-first ribbon candy. Every strand and fleck is the body colour inside a thin ink line
  (held to 0.30 of the local half-thickness); the main strand carries a dark under-band on its OUTER
  side (0.14 of its width) and, **colour-baked**, a pale highlight strand on its inner edge (pass
  `tier=`; a tint would colour the highlight too). Ink 0.26-0.34 (was 0.74-0.81). `style=chrome` is the
  same drawing.
- **Under-copy** (sidecar `twin`, role under-copy): the same sheet in the darkest shade at SizeScale
  1 + 0.35 x width / arc radius (1.04-1.08), ZOffset -0.2, peak opacity 0.8, emitted with the lit arc
  (the library's swoosh pair is +9 %, turned -11 deg). It is the swoosh's read on the sky: R1 outline
  0.59-0.75 with it at Size 2.3, 0.31-0.43 without.
- **width**: 0.14 by default (0.075 left a 10 px strand at Size 3). Under Size 2 the line is under 1 px.
- **Settings**: Lifetime 0.27-0.35 s (46-59 fps), 2-4 copies in a 40-65 deg rotation window, RotSpeed
  <= 90 deg/s.
- **Gates**: PX.T5 pop rows, PX.T6.fps, T3.taper >= 2.0, PX.ink, rimPx (default 2.3 / 1.2 px), R1 and
  R1.frames over the under-copy (mythic Size 2.3: 10/11; grey default Size 3.0: 6-8/11).
- **Board**: `line-ribbon_swoosh.png`.

## 7. line.stripe_rays

`stripe_rays(seed=0, size=1024, layout='None', style='straight', tier='legendary', rays=17, root=0.3,
coverage=0.2, flare=0.3, curve_deg=30.0, size_studs=10.0)`, kind crisp, single.

- **Anatomy** [2.9]: 17-30 rays round an **empty centre** (roots staggered at 0.26-0.35 of the
  radius: under the icon). Each ray widens from a narrow root to its belly at 0.62 of its length and
  **closes to a point** (g2r1 and g2r2: wedges widest at the tip read as blunt sticks). Lengths in 3-4
  classes in random order, widths vary >= 2.5 x, uneven gaps, `coverage` 0.12-0.25 of the circumference
  at mid-radius.
- **style**: `straight` or `swirl` (bent by `curve_deg`): value and alpha step down outward in flat
  bands (alpha 1.0, 0.82, 0.46), a cream stripe on the hot inner stretch, a darkest-shade side band on
  one side and a hairline on the other; Mythic bakes one rainbow stop per ray. `soft`: a grey mask with
  soft sides (kind soft), a shimmer layer at Transparency >= 0.7.
- **Settings**: two copies, one spinning 20-50 deg/s and a counter layer.
- **Restraint**: rays are a rare-tier texture, behind the icon holder, never over the reward.
- **Board**: `line-stripe_rays.png`.

## 8. line.sugar_crackle

`sugar_crackle(seed=0, size=512, layout='2x2', style='ink', tier='mythic', shape='noodle', stroke=0.06,
blank=0, halo=0.42, size_studs=None)`, kind haloed,variant (`ink` style: haloed,variant,ink), Random.
**Mythic only, <= 0.2 s, <= 2 bursts.**

- **Anatomy** [2.8]: every cell a new tangle round an empty centre: a main channel, (noodle) a second
  on the other side, a thin strand that departs and rejoins, 6-9 thin angular forks. Channels kink at
  two scales, swell in the middle, thin at sharp turns; every free end tapers to a point. Lines cover
  20-25 % of their box; cells differ (IoU 0.02-0.15).
- **style**: `ink` (an ink stroke with a tier-body lit band and a cream core line: reads on the sky;
  black lightning by design, so its kind carries `ink` and PX.ink is n/a; never a body or a hero) or
  `bright` (tier-body channels in a thin deep rim: for the dim plate; PX.rimPx prints CHECK by design).
- **shape**: `noodle` (open arcs) or `loop`. `blank=1` leaves one cell empty (flicker). `halo` < 0.5.
- **Settings**: FlipbookMode Random at 20-30 fps, or FlipbookFramerate 0 + StartRandom.
- **Board**: `line-sugar_crackle.png`.

## 9. line.swirl

`swirl(seed=0, size=256, layout='None', style='ring', tier=None, arms=3, sweep_deg=150.0, width=0.05)`,
kind crisp, single.

- **Anatomy** [2.10]: 2-4 spiral arcs round an empty centre, each a short rounded head and a long taper
  to a hairline tail (T3.taper 2.92 at defaults). `ring` (arcs spiral outward) or `wind` (one long arc
  and two short). Face-on, to lie flat and spin about 180 deg/s.
- **A support layer**: peak opacity <= 0.22-0.25, so no dark edge and no hot core. PX.rimPx prints
  CHECK by design: write "support, no dark edge" in the report.
- **Board**: `line-swirl.png`.

## 10. line.wisp

`wisp(seed=0, size=256, layout='4x4', style='curl', tier=None, width=0.18, size_studs=None,
life_min=0.5, life_max=0.9)`, kind crisp, pop sheet, OneShot. 4x4 only.

- **Anatomy** [2.11]: a floss tuft drawn along +X: 4-5 strands of different length and weight from one
  root patch, each with its own wander and hook; a hairline root and a long taper. It unfurls (frames
  0-3), drifts off its root (4-6), frays from both ends (7-11); frames 12-15 empty.
- **Values**: lit-first: every strand the body colour inside a thin ink line, a dark under-band on one
  side of its thick stretches; the hooks keep their colour. Its 1.2x ink motion twin is its dark read.
- **Board**: `line-wisp.png`. Most Candy effects skip this shape.

## 11. line.strand_strip

`strand_strip(seed=0, size=256, layout='None', style='strands', tier=None, aspect=2.0, axis='v')`,
kind haloed,strip.

- **Anatomy** [2.14]: seamless along its length; crisp strands of clearly unequal width with open gaps,
  off-centre (no mirror symmetry), one dark strand, soft sides. `strands` (a wide main band, a dark
  strand, thinner strands broken into dashes), `slash` (chrome: a bright band hugged by a dark band on
  one side), `ribbon` (one band with a deep outline whose light rims swap sides once per tile).
- **Size**: `size` is the length in px; width = size / `aspect` (1, 2 or 4). At 2:1 a Trail's
  TextureLength = band width x 2.
- **axis**: `v` (default since 2026-10-17: the length runs along image Y, as Q2 read on a Beam shows,
  H3; a Trail in motion reads the same); `u` lays it along image X. The image top sits at a Beam's
  Attachment0 and at a Trail's head (read 2026-10-17).
- **Gates**: PX.T8.seam (<= 0.0095 measured), haloExtent; rimPx n/a.
- **Board**: `line-strand_strip.png`.

## 12. State after round 3: open issues and decisions waiting

Round-3 samples through `vfxcheck.py textures` (2026-10-02): 28 checked, **2 with failures**. Gameplay
`sky_read.ring1` is 0.64-0.92 at the declared minimum Sizes. Verdict: **close, not pro**.

**Major**

1. **Redrawn after g2r2: the body is the colour** (PX.ink). Twinkle, streak, swoosh and wisp were
   0.65-1.00 ink; they are now 0.15-0.34 with the tier colour as the modal band (0.70-0.88). *What this
   costs:* a lit thin shape has no 2 px dark band of its own, so its read on the pastel sky is the
   declared twin or under-copy, and the texture's own `sky_read.pass` is false for twinkle frames 1+,
   streaks under Size 1.8, the swoosh alone and the wisp. Report `sky_read.gameplay.ring1` and
   R1.frames `n/m`; a streak, wisp or twinkle is a support layer. Not yet judged by a look judge.
2. **Rays** now close to a point (belly at 0.62 of the length). Still open: hard 2 px sides, a grey end
   on the sky (S 0.18), no hot core; on CandyDim ring1 0.00-0.06; the Mythic swirl reads as plastic
   straws. In UI, a tint or an opacity under 0.7 over the baked colour turns them to mud (compose C5).
3. **Streak hygiene fixed.** Grey and colour streaks read old T5 fringe 0.000 (the lit body no longer
   paints over ink at the anti-aliased edge: `_paint(nested=True)`). `lens` is a pale hairline for Size
   >= 3 with a motion twin.

**Minor**

- Needle tail frames 6-9 re-fatten; frames 5 to 6 nearly hold (IoU 0.94); frames 3 and 7-9 read
  0.25-0.54.
- Streaks under Size 1.8 are 2-4 px wide: the 1.2x twin adds under 1 px a side, so they read by colour.
- Crackle: a constant core, low box coverage on some cells, forks vanish at gameplay, `bright` does not
  hold on the dim plate, knob tips on about 2 of 16 cells.
- Variety collapsed: the grey swoosh equals the chrome swoosh (IoU 1.000); duplicate stars and loops.
- Candy star: the highlight repeats the v1 glossy highlight; the 1.35x twin throws a dark cap beyond
  the top tip; the grey star's sidecar omits the rim layer from its close read.
- phone_small ring1 under 0.60: needle 0.39, streaks 0.45-0.48, wisp 0.57, Mythic star 0.57.
- Role gaps: wisp (4x4, minimum 2.75) against the cards' 8x8 at 1.44-1.61; crackle minimum 1.9
  against the card's 1.5; no single-image swoosh.

**Decisions waiting for the lead**

- Redraw strokes with thin rims (the candy star approach) or accept ink bodies as support only.
- Recalibrate old T5 fringe for ink bodies, or fix the streak's bleed (a threshold is never loosened
  by a maker).
- `measure.py` reads a `size_studs` argument only when its default is a number: a tool fix is requested.
