# Family sticker: hearts, stars, bits, coins, rings and dissolves

Eleven generators in `scripts/protex/sticker.py`. Signatures come from `python $S/protex/cli.py list
--family sticker`; when this file and that output disagree, the tool is right. Section numbers in
brackets are PLAYBOOK sections; tags as in `gates.md`.

**State: close, not pro (round 3, scores 7/8/6/7/8/8): the closest family.** At the bar already: the
hero hearts, the gumdrop star, frosting ring frames 1-8, pop heart frames 1-3, the chunk crumble, mini
hearts and gumdrops at pet-pop scale. Section 10 lists what is not, and the round-4 pass condition.

## Contents
1. Shared arguments, the sticker line and the sidecar
2. Role table: which generator, which arguments
3. sticker.heart
4. sticker.candy_star
5. Bits: sprinkles, confetti, candy_bits, wrapped_candy
6. sticker.coin
7. sticker.frosting_ring and sticker.pop_ring
8. sticker.dissolve
9. sticker.shard (not Candy)
10. State after round 3: open issues, pass condition, departures

## 1. Shared arguments, the sticker line and the sidecar

- `size`: the card's peak **Size in studs** (not px). `res`: the cell px (256; the hero heart 512), so a
  4x4 sheet is 1024 and a 2x2 sheet 512.
- `tier`: `grey` (a tint sheet), `rainbow` (one Mythic stop per cell) or a core tier (`common`, `rare`,
  `epic`, `legendary`, `mythic`, `gold`, `clover`: colour-baked, card Color white). `#RRGGBB` is refused.
- **The sticker line** is ink #0B0820 in every tier, a brush line sized for `size`: >= 2 px at gameplay
  on the lit side (1.5 px on phone_small; 1.1 on the star), heavier on the shadow side, which is also
  the shade. The paints shrink until PX.T2 holds on the rendered texture.
- **A bit is its colour inside a thin ink line** (g2r2, PX.ink; `edge.mode` `bit_line`): 1.12 drawn px
  at gameplay at the Size, never deeper than 0.30 of the local half-thickness, with a lighter crescent as
  a second fill. The smallest Size each generator accepts (measured 2026-10-02; compose lints the
  same numbers as U4.1): `candy_bits` kit sheet **0.65** (default 0.7), `sprinkles` 0.7, `confetti`
  0.65, `heart` 0.45, `wrapped_candy` 0.7, the star variant sheet 1.0. Below that the line would be the piece (a 1-px line
  on a 13 px sprinkle is 66 % ink): the generator **refuses** and names the Size that works. Take that
  Size to the card; never draw big and play small.
- A variant sheet never leans on a twin (a random start cell has no twin to match): its cells carry
  the bit line, so the star variant sheet needs Size >= 1.0.
- `cli.py build sticker.<name> --out F.png ... --sidecar` writes `F.json`; its `meta` holds `edge`
  (`mode`, `rim`, `twin` when the line would eat the shape, `phoneRole`: whether the shape still reads
  on phone_small), `settings` (Rotation, RotSpeed, Orientation, Lifetime) and the value shares:
  `shares` on a hero sticker (rim, body, highlight), `cell_shares` on a bit sheet (`rim` = the ink
  share of each cell) with `edge.share` for the sheet. Copy `edge` and `settings` into the hand-off
  (H6); report the ink shares for bits and rings (section 10).
- Every sidecar also holds `placement` (`visibleFrac`, `ink`, `hole` per frame, `directional`): copy
  it into the card layer's `texture` block (H8). Stickers are lit from the upper left, so hero
  stickers and the frosting ring ship Rotation within +-15 (`directional` true); only bits turn
  freely.

## 2. Role table: which generator, which arguments

| Card role (layout, mode) | Generator and arguments | Dark edge |
|---|---|---|
| `kit.heart_sticker` (single), Size 0.5-0.7 and hero use | `sticker.heart style=jelly\|bitten\|nested size=<Size>` | ink brush line; the bit line under 0.7 (refused under 0.45-0.5) |
| `kit.candy_star` (single) as a focal symbol | `sticker.candy_star style=pillow` (the gumdrop star) or `sparkle` | ink line; a sparkle at 0.7-1.0 names a twin |
| `kit.candy_star.2x2` (2x2 Loop, variant) | `sticker.candy_star layout=2x2 size=<Size >= 1.0>` | bit-line cells |
| `kit.candy_bits` (2x2 Loop at 0 fps + StartRandom), Size 0.65-1.0 | `sticker.candy_bits style=kit size=<Size>` (default 0.7) | bit line; ink 0.30-0.36 of each cell |
| `kit.candy_bits.heart` (single) | `sticker.heart size=<Size 0.5-0.7>` | bit line |
| `kit.candy_bits.wrapped` (single) | `sticker.wrapped_candy style=twist` (default Size 0.7: a sticker) | ink line; names a twin |
| `kit.candy_bits.sprinkle`, `.confetti` (single) | none: `sprinkles` and `confetti` draw 2x2 only (gap) | - |
| `kit.frosting_ring` (4x4 OneShot), Size 2.4-8.4 | `sticker.frosting_ring style=scallop size=<Size> used=15` | per-frame ink outside, darkest shade inside |
| a pop ring (`kit.x.<name>`, 4x4 OneShot) | `sticker.pop_ring style=flower\|heart\|round` | per-frame, as the frosting ring |
| gold coin bits (`kit.x.<name>`) | `sticker.coin` (Size < 0.7 only) | darkest-shade line and edge band, 0.34 of the coin |
| a dissolving sticker or UI mask (`kit.x.<name>`, 4x4 OneShot) | `sticker.dissolve shape=heart\|star\|disc\|candy` | sticker line, then crumb lines |
| `kit.x.ring_band` (single): a loop or held ring round a pet, a pad or an icon, Size >= 1.5 | `sticker.frosting_ring layout=None size=<Size> band=0.3` | ink outside, darkest shade inside, sized per drawn px |
| `kit.x.bubble_pop`, `kit.x.syrup_splash` | no generator (gap, `studio-checks.md` 5) | - |

## 3. sticker.heart

`heart(seed=0, size=1.5, layout='None', style='jelly', tier='grey', res=512, gloss='auto')`, kind crisp.

- **Anatomy** [2.12; kit #12]: our own silhouette: unequal round lobes, a blunt tip, a lean (IoU <= 0.8
  against the rejected v1 heart). The line is heavier on the shadow side.
- **style**: `jelly` (a lighter sugar-glass layer along the lit side and a streak highlight on the left
  lobe), `bitten` (jelly with three tooth marks out of the right lobe; a sticker only), `nested` (a
  body-colour outer band round a lighter centre). `gloss`: `auto` or `none`.
- **layout 2x2**: four forms (candy, tall, puffy, swing) that differ in shape, not pose: mini hearts.
- **Settings**: upright, never spins (FacingCameraWorldUp; Rotation +-8, RotSpeed +-15).
- **Gates**: PX.T1, T2 (bandTop 0.607-0.613 against 0.60: a NEAR line), rimPx (1.5: 4.5 / 2.3 px), R1
  (Mythic at 1.5: 1.00).
- **Board**: `sticker-heart.png`.

## 4. sticker.candy_star

`candy_star(seed=0, size=1.0, layout='None', style='sparkle', tier='grey', res=256, gloss='auto')`,
kind crisp.

- **Anatomy** [2.2; kit #4]: `sparkle` = a rounded concave 4-point sparkle, vertical axis 1.4x.
  `pillow` = the gumdrop star: five fat unequal arms, one bent, soft valleys, a sugar face (one lighter
  value along the lit arms). A short streak highlight on the arm nearest the light.
- **Dark edge**: the ink line; where it would eat the arms (a sparkle at Size 0.7-1.0) `edge.twin`
  names an ink twin at peak opacity 0.5-0.8 and `edge.phoneRole` says whether it reads on phone_small.
- **layout 2x2**: four silhouettes (sparkle, tall sparkle, cluster, gumdrop) for StartRandom.
- **Settings**: upright; glints never spin.
- **Gates**: PX.T1, T2, rimPx (default 1.27 / 0.65 px: under the 2 px target), R1 from Size 0.7.
- **Board**: `sticker-candy_star.png`. Prefer `pillow` for a focal star: the legendary 2x2 cells 0-2
  repeat the rejected v1 `sparkle_ink` with an orange core.

## 5. Bits: sprinkles, confetti, candy_bits, wrapped_candy

All bit sheets: `layout='2x2'` only, kind variant, Loop at FlipbookFramerate 0 + StartRandom (one piece
per particle), `size=0.3` by default, `res=256`. Rounded shapes only: Candy bits never crack.

| Generator | Pieces | Styles |
|---|---|---|
| `sticker.sprinkles` | capsules 2.5-3.6:1 with round ends | `bent` (straight, C-bent, S-wiggle, a tapered drop) or `straight` |
| `sticker.confetti` | rounded strips | `mixed` (a strip with a folded corner, a tilted sequin, a curled ribbon, a tilted square) or `strips` |
| `sticker.candy_bits` | four of `sprinkle`, `dot`, `heart`, `wrapped`, `gumdrop`, `strip`, `curl`, `square`, `star` | `kit` = sprinkle, dot, heart, wrapped; or `pieces=[...]` |
| `sticker.wrapped_candy` | an oval pinched into two ruffled fans; single by default (`size=0.35`); 2x2 = twist, bonbon, round, frill | `twist`; a sticker from Size 0.7 adds stripes, lighter wrappers and a weighted line |

- **Anatomy** [2.13]: the piece's colour inside a thin ink line, a little heavier on the shadow side,
  with a lighter crescent on the lit side. Ink share **0.30-0.36** per cell at the default Size 0.7
  (PX.ink fails over 0.45).
- **Settings**: bits float up in Candy (compose `candy.md` 7); Lifetime 0.6-1.5 s.
- **Gates**: PX.T1, T2 on every pose, PX.ink, T5 n/a, rimPx on the thinnest pose (defaults 1.16-1.19
  px: just over the floor). R1 n/a at Size 0.7. **Report the ink share per cell** (PX.ink value;
  measured 2026-10-02: candy_bits 0.35, sprinkles 0.36, confetti 0.32, coin 0.34 at the defaults).
- **Board**: `sticker-bits.png`.

## 6. sticker.coin

`coin(seed=0, size=0.35, layout='None', style='plain', tier='gold', res=256)`, kind crisp.

- **Anatomy** [Choice: the library holds no coin]: a gold face inside a darkest-shade line; the coin's
  edge is a gold-shade band that shows its thickness. `layout=2x2`: four turn angles (0, 32, 50, 62 deg) that
  tumble by StartRandom plus RotSpeed.
- **Limit**: Size >= 0.7 is refused. A UI or sticker coin comes from the icon pipeline, not from here.
- **Settings**: the one Candy bit that falls (Acceleration -10 to -15).
- **Board**: `sticker-coin.png`.

## 7. sticker.frosting_ring and sticker.pop_ring

`frosting_ring(seed=0, size=2.4, layout='4x4', style='scallop', tier='grey', res=256, used=15,
scallops=0, sprinkles=0, ink='both', body='hue', pin='sheet', curve=None, band=0.3)`, kind crisp, OneShot.

- **Anatomy** [2.6, 2.16, A]: a thick scalloped band at a fixed outer radius thins (`used=15`: x 0.8
  per frame; `used=7`: the short plan, then empty frames), its thickness wanders more as it thins, then
  it tears into tapered arcs of uneven length. `scallops` 6-8 by seed, or given; `style=round` has none.
- **pin**: `sheet` (default: frame 0 is a small ink sparkle seed and frame 1 the ring at 0.62 of its
  radius, so the sheet draws the pin and the Size curve only eases in, 0.62 to 1) or `curve` (the plain
  decay sheet; the recipe's Size curve must then be passed as `curve=[[t, share], ...]`).
- **Dark edge, per frame**: sized for the px that frame is drawn at: ink outside, the tier's darkest
  shade inside; a band too thin for both becomes an ink line. `ink=inner` and `body=pale` are the
  PLAYBOOK's wording and fail R1 on the sky: keep `both` and `hue`.
- `sprinkles` > 0 bakes up to that many ink sprinkles into the thick frames (the T2 budget may keep
  fewer; the sidecar says how many).
- **Settings**: Emit 1-2, Lifetime 0.3-0.5 s, Transparency constant 0, FacingCamera at the altar
  (a flat ring there reads as a line), Rotation within +-15 (the icing highlight sits on the upper
  scallops). Visible time = Lifetime x used / 16.
- **`layout=None`: the static ring band** (`kit.x.ring_band`). One image: the scalloped band at
  `band` of the radius with a clear centre, for a loop or a held ring. It does not erode: the emitter
  makes the loop (Rate 1-1.5, Lifetime 1.0-2.2 s, the plateau `1 -> 0 @0.2-0.3 -> 0 @0.7-0.8 -> 1`,
  behind the subject). The colour must stay the largest value (PX.T2), which takes about 11 drawn px
  of band: `band >= 0.63 / Size` (0.32 at Size 2, 0.42 at Size 1.5; 0.45 at most). A thinner band is
  refused with the band that passes: never ship a disc or a bead as a stand-in ring. Measured
  2026-10-02: Size 2-3.5 pass all PX rows (rimPx 1.9-3.4 px); the sidecar's `placement.hole` is
  0.46-0.63.

`pop_ring(seed=0, size=2.4, layout='4x4', style='flower', tier='grey', res=256, ink='both', body='hue',
curve=None)`, kind crisp, **pop** sheet, 9 of 16 frames used.

- **Anatomy** [2.6, A]: the sheet draws its own ease-out: an ink sparkle seed (frame 0 <= 0.2 of the
  peak), then a hand-cut ring whose hollow opens (outer 0.09, 0.41, 0.68, 0.73, 0.84; band 0.75 to
  0.03), tearing into arcs. `flower` = 5 uneven petals round a clover cut-out; `heart` = a heart ring
  round a heart hollow; `round` = a hand-cut polygon round an off-centre hole.
- **Gates (both)**: PX.T5 rows, PX.T6.fps at the card's Lifetime, rimPx (4.2 / 2.1 px and 2.8 / 1.4 px
  at defaults), R1 and R1.frames. T3.taper is n/a (`gates.md` 6).
- **Boards**: `sticker-frosting_ring.png`, `sticker-pop_ring.png`.

## 8. sticker.dissolve

`dissolve(seed=0, size=1.5, layout='4x4', style='sticker', tier='grey', res=256, shape='heart',
mode='crumble', used=13)`, kind crisp, **decay** sheet, OneShot.

- **Anatomy** [2.18, 2.16]: frame 0 is the whole sticker; values never fade. `mode=crumble` (default):
  it cracks into candy chunks, each holds, then crumbles from its own edge and leaves at its own time,
  so the last pieces are rounded lumps (no shards). `bite`: eaten from the top-right down to one
  remnant. `inside_out`: a hole opens in the middle at frame 1. Frame 1 already loses about 15 %.
- **style**: `sticker` (pieces carry a crumb line sized per piece so ink never outgrows the body) or
  `mask` (a flat white silhouette to tint for UI; its edge is an ink twin named in `edge.twin`).
- **The pin**: decay sheet: PX.T5.frame0 prints CHECK; the Size curve pins it (TM1).
- **Board**: `sticker-dissolve.png`. Use `crumble`: it is the mode at the bar.

## 9. sticker.shard (not Candy)

`shard(seed=0, size=0.35, layout='2x2', style='kite', tier='grey', res=256)`: kites pointed at both
ends with a light and a dark facet (`kite`), or thin curved slivers (`sliver`). For games in other
styles only: Candy removes shards, cracks and rocks. **Board**: `sticker-shard.png`.

## 10. State after round 3: open issues, pass condition, departures

Round-3 samples through `vfxcheck.py textures`: 31 checked, 0 failures; PX.rimPx 1.11-6.72 px at
gameplay. Verdict: **close, not pro**.

**Major**

1. **Bits redrawn after g2r2** (were 0.57-0.73 ink, wrapped 0.72-1.00). Each cell is now 0.30-0.36 ink
   with the colour as the modal band, at the cost of the Size: bits are drawn for 0.65 and up (29 px).
   Smaller bits are refused. Not yet judged by a look judge.
2. **Rings redrawn after g2r2**: no dark edge of a ring is wider than 0.18 of the band it sits on, in
   every mode (the old mid frames were 0.61-0.82 ink, the thin `line` frames 1.00). Frosting ring
   0.34-0.40, pop ring 0.37 on the worst frame. Not yet judged by a look judge.

**Pass condition** (report these numbers for every bit sheet and ring you build): PX.ink <= 0.45 on
every cell and every used frame, no colourless cell; in-context dark <= 0.50 and colour >= 0.33; no
regression on phone reads or dissolve.

**Minor**

- The Epic wrapped sticker is one flat purple silhouette, and its 1.35x twin does not outline it.
- Frosting ring tails (frames 9-14) have no hue, only ink; the legendary last dashes are brown slivers.
- Small defects: a finger on the bite star's frame 1, an off-centre oval coin face, a gumdrop that
  reads as an arch, a curl that reads as "@", a one-frill wrapped candy that reads as a bird; mini
  hearts close when rotated (cells 0 and 2: 0.841), coin cells 0 and 1 at 0.938.
- phone_small dips: frosting frames with a 6-13 px band read 0.13-0.91; dissolve crumbs read 0.00-0.08
  on frames 1-12 (0.71-0.98 at gameplay).
- Dissolve: every frame >= 0.1 of the peak now holds <= 0.39 ink (the crumb line thins with the piece
  when the old fit steps leave it over the cap).
- `sticker.shard` (not Candy) defaults to Size 1.1: its kite needs it for the line.
- Sidecar `used` is the measured count; pinned ring sheets draw one more frame.

**Departures from the PLAYBOOK** (each is [Choice], held by the lead)

- The sticker line is ink in every tier, not the tier's rim token.
- The lit-side line is 1.5 phone px (1.1 on the star), not 2.
- Bits are ink-bodied in every tier; rings carry ink on the outer edge (`ink='both'`).
- The pop ring uses 9 frames; no coin at UI size.
- Mythic rim #7A1F4E is only proposed (S7.21).
