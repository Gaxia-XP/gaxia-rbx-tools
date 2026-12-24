# Beams and trails

Strips drawn between two attachments. fxlint rows: BEAM, TRAIL, G4, U9.3, U11 (planes), Q2 in
`unknowns`. Starter cards: `energy.beam` (pro, pro_ring, pro_crescent, pro_crescent_timed, candy),
`energy.trail`, `ground.T5` (column), `ground.T3` (circle), `ground.guide` (pad beams),
`energy.lightning`. Tags as in `properties.md`; [M Studio] = read in Studio on 2026-09-29.

## Contents

1. Beam geometry and the sign rule
2. Measured beam layouts: crescents, rings, circles, columns, bolts
3. Beam settings
4. Beam stacks, ends and timed beams
5. Trail settings
6. Texture axis and aspect
7. Checklist

## 1. Beam geometry and the sign rule

A beam is a cubic Bezier [E]:
- P0 = A0.WorldPosition, P3 = A1.WorldPosition;
- P1 = P0 + A0.WorldAxis x CurveSize0 [E];
- P2 = P3 - A1.WorldAxis x CurveSize1 [E?] (E19: the sign needs a render);
- WorldAxis is the attachment's Axis (its X) in world space.

```
      parallel axes (-> ->), opposite signs: a C-arc      antiparallel axes (-> <-), same sign: one arc
            P1 .------. P2                                       P1 .------. P2
              /        \                                           /        \
   A0 -> *---'          '---* A1 ->                     A0 -> *---'          '---* <- A1
   CurveSize0 = -c, CurveSize1 = +c                     CurveSize0 = CurveSize1 = +c
   (same sign with parallel axes makes an S)
```

- **Set both end axes first, then the signs** (PROPS section 3 #35). Both measured methods [M Studio]:
  antiparallel end Axes with one sign (a pro crescent set: ends at (0, 90, 0) and (0, -90, 0),
  CurveSize 9.14 / 9.14), or parallel end Axes with opposite signs (the same unit's second set, both
  ends at (0, -90, 0), CurveSize -9.83 / 8.43). With parallel Axes the same sign makes an S [I from
  the formula; E19].
- **|CurveSize| = 0.67 x the attachment distance** makes a semicircle (median 0.671) [M]: a Bezier
  handle of (4/3) r approximates a half circle. Never a random CurveSize (#25).
- The catalog gives distances, not far-end positions: `farEnd` says how the far end is known ([M],
  [M Studio], [I from distance], [Choice]); an inferred far end is checked on a capture.

## 2. Measured beam layouts: crescents, rings, circles, columns, bolts

All [M Studio] unless tagged.

| Layout | Attachments | Beams |
|---|---|---|
| Crescent | two ends on a 1.37 x 13.63 x 1.37 rod host (unrotated), 13.6 apart | 4 FaceCamera beams, one sign with antiparallel ends, or opposite signs with parallel ends (section 1) |
| Closed ring at the feet | two identity attachments 7.5 apart, 0.5 above the feet line | beam 1 A -> B at (-5, 5), beam 2 B -> A at (5, -5), FaceCamera false: each bulges to one side, together an oval |
| Circle from quarter arcs | a plate Part 0 x 7 x 7 turned Z 90 so it lies flat; 4 rim attachments 3.5 from the centre, 90 deg apart, turned so X runs along the tangent | 4 beams, CurveSize (0, -3.5) (= -radius on one end only), FaceCamera false |
| Light column from a circle | the circle's centre attachment (0, 0, -90) and one 7 studs along the plate normal | one straight FaceCamera beam |
| Body column (a pillar through the body) | Top (0, 3, 0) and Bottom (0, -3, 0), identity | 2 straight FaceCamera beams |
| Frame V around a body | flanks (+-4.5, 0.5, 0) and top (0, 5, 0), identity | 2 straight FaceCamera beams per flank: an inverted V, apex 3 studs over the head top |
| Pillars at the feet | four identity pairs from the feet (y -3) up to y 0, 2, 1.5 and 0.5 | straight FaceCamera beams of different heights |
| Forked bolt | a hub attachment at the feet, six fork ends 4-7 studs out, turned by hand | hub -> end beams with CurveSize pairs of mixed sign ((2.87, -3.69), (-2.05, -6.14), (1.23, -3.28), (1.23, -2.05), (0.41, 0) twice): the unevenness makes the kinks |

## 3. Beam settings

| Property | What it does | Pro values [M] |
|---|---|---|
| Width0, Width1 | studs at each end, linear between | Width0 2.8 [1-6.1], Width1 2 [1-4.2]; taper to 0 on slash sweeps (8.6-9.7 -> 0 over 13.6 studs) |
| Segments | smoothness only | 10 straight (p75 14), 50-100 curved (min 18) |
| CurveSize0/1 | handle lengths along each end's Axis | 0.67 x distance for a half circle |
| FaceCamera | true twists the ribbon to the camera; false keeps the attachments' plane | true on 86 %; false for ground arcs, rings and swept ribbons |
| TextureMode | Stretch fits the texture to the length (TextureLength = repeats) [E?] | Stretch 100 %; TextureLength 1 (24), 0.5 (13), 0.1 (4) |
| TextureSpeed | scrolls along the beam, repeats per second | median 1.5 [1-2] |
| Color, Transparency | run along the length (t = 0 at A0), not over time | constant 0 34 %, fade-in 27 %, in-out 23 %, fade-out 11 %; pillars fade over the top 30 % |
| LightEmission, Brightness, ZOffset | as for particles | LE 0 57 %, LE 1 36 %; Br 5 [2.4-6.25]; Z 0 (a -0.01 nudge on 9) |

The median attachment distance is 6.4 studs [M]. Beams have no lifetime of their own [E]: a beam is
a loop (Enabled) or a timed window (StartDelay / EndDelay attributes).

## 4. Beam stacks, ends and timed beams

- **Stack**: 2-5 beams on the same attachments whose widths span >= 2x (3.5 / 3 / 2.5 / 1.5); the
  widest or middle one is an LE 0 alpha body at Br <= 2.5; the narrowest are LE 1 highlights at Z
  +0.1 to +0.3 (U5.6). A column is 2 beams and about 24 live particles, never a particle column at
  Rate 400 (#16).
- **Ends**: hidden by a Transparency ramp over 1-10 % of the length (`1 -> 0 @0.01 ... 0 @0.99 -> 1`)
  or by cap sprites (#26, board `13-beam-stack-caps.png`). Hard-ended beams read as placeholders.
- **Beams as a hit**: script-timed, on for 80-250 ms (`StartDelay`, `EndDelay`); >= 3 different end
  times with >= 150 ms from first to last; the brightest, top-Z highlight ends last. The library's
  only timed set: EndDelay 0.08 / 0.08 / 0.15 / 0.2 / 0.25 s (its reader script was not read: FxPlayer
  implements the same names). FxPlayer's default EndDelay is 0.25 s.
- **Beam planes**: a FaceCamera false ribbon is a flat card; U11 applies to its plane (a ring at the
  feet seen from 15 deg reads as a line).
- **Restraint**: a beam column or frame V around a body is a frame piece, not a fill (L4: the body
  column of beams Width 7-8 plus discs covers the body and fails).

## 5. Trail settings

A trail lays points between Attachment0 and Attachment1 as they move; each point lives Lifetime s;
width = the attachment gap x WidthScale; WidthScale, Color and Transparency run over the point's age
(0 = newest) [E]. The width runs along the attachment pair: attachments at x +-2.58 make a 5.16-stud
horizontal ribbon [M Studio].

| Rule (TRAIL row) | Value |
|---|---|
| Lifetime | 0.1-0.7 s; swings and projectiles 0.1-0.25 s [M] |
| WidthScale | ends at <= 0.1 (a taper to the tail); a comet bulge is allowed: `0 -> 0.19 @0.04 -> 1 @0.16 -> 0.29 @0.28 -> 0.13 @0.42 -> 0` [M] |
| Color | ends at the darkest shade (a pro slash trail goes #C15EFF -> black; Candy: tier hue -> tier dark, never #000000) or fades to clear; never flat white (red run b4) |
| Transparency | tapers; never a flat value with no taper (the flat 0.5 sword trails read as placeholders) |
| TextureLength | = the drawn width x the texture's aspect (a 2:1 strip on a 1.9-stud band wants 3.8, not 2) |
| MinLength, MaxLength | MinLength 0.1 [M]; MaxLength 0 unless the trail must stay short |
| FaceCamera | false keeps the real swing plane (U11 checks it) |
| Enabled window | on while moving: `StartDelay` / `EndDelay` or a `window` fire mode |

Frame-rate note: at 30 fps a 0.2 s swing lays about 6 points; a fast arc needs the attachments far
enough apart and MinLength small, or it looks segmented. The sim samples trails at `--engine-fps`
(default 60); run it again at `--engine-fps 30` for a phone.

## 6. Texture axis and aspect

- **Q2 (read on a Beam and on a Trail in motion, 2026-10-17)**: the texture's **V (image Y) runs along
  the strip's length**, U across its width. Draw along V (`line.strand_strip`, axis v by default) and set
  `texture.stroke_axis: "V"` (art hand-off gate H3).
- **Ends (read 2026-10-17)**: the image top (V=0) sits at a Beam's Attachment0 and at a Trail's head
  (the newest point); a Trail's U=0 is its Attachment0 edge (`studio-checks.md` 1). A strip whose look
  has a lead end puts it at the image top.
- `texture.aspect` = art length / width along the stroke; TextureLength follows it (section 5).
- The kit role for strips is `kit.strand_strip` (layout `strip`, G13); draw requests go to
  roblox-vfx-art.

## 7. Checklist

1. Both end attachments exist, with axes written (identity on purpose, or a measured turn from
   section 2) where the curve depends on them.
2. Signs follow the axes (parallel: opposite signs; antiparallel: the same sign).
3. |CurveSize| = 0.67 x distance for an arc; Segments 50-100 curved, 10-14 straight.
4. Ends hidden (1-10 % ramp or caps); a stack's widths span >= 2x, LE 1 strands on top.
5. Trails: Lifetime 0.1-0.7, WidthScale end <= 0.1, colour ends dark, TextureLength = width x aspect.
6. `unknowns` lists E19 (curved beams), E6 (TextureLength), Q2 (every strip).
7. fxlint BEAM, TRAIL and G4 rows PASS; the sim draws both (`vfxpreview.py sim3d`), and the arc on
   the sim strip bends the way the board or brief says.
