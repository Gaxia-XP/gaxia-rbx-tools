# Properties: every setting, by role

How a pro sets each ParticleEmitter property, and the per-role templates the linter checks. Rule ids
(U0-U12) are fxlint's; each number keeps its evidence tag.

**Tags.** [M] measured on the reference library's saved properties (1,098 design emitters in 181
units); [S] seen on a capture; [E] engine fact; [E?] engine belief not yet tested (`studio-checks.md`);
[I] inferred; [Choice] our decision. **[I] and [Choice] numbers are provisional**: they stand until our
own Studio captures calibrate them, and until then they are gates like any other (never loosened to
pass). Style caps (tier sizes, light limits, ink colour) live in the style file: `candy.md` for Candy
Night.

## Contents

1. The seven decisions and the default tells
2. Role families and the role template matrix
3. ParticleEmitter property reference
4. Curves: Size and opacity families, birth and death, glints, rings, loops
5. Speed and Drag
6. Size against the subject
7. ZOffset ladder
8. Light and blend
9. Twins
10. Flipbooks

## 1. The seven decisions and the default tells

Every layer sets all seven on purpose (U0.2) [M]:

| # | Decision | Properties |
|---|---|---|
| 1 | Birth place | parent (Attachment point or Part volume), Shape, ShapeStyle, ShapeInOut, ShapePartial, host size |
| 2 | Launch | EmissionDirection, Speed, SpreadAngle |
| 3 | Motion | Drag, Acceleration, LockedToPart, VelocityInheritance, TimeScale |
| 4 | Facing | Orientation, Rotation, RotSpeed, Squash |
| 5 | Life shape | Lifetime, Size, Transparency, Color, the flipbook |
| 6 | Blend and draw order | LightEmission, LightInfluence, Brightness, ZOffset |
| 7 | Firing | EmitCount / EmitDelay / EmitDuration attributes (a burst) or Rate + Enabled (a loop) |

Only 0.2 % of library layers look like a default layer [M]. The default tells (U0.2 FAIL without a
written reason): Size 1 constant, Transparency 0 constant, Speed 5, Lifetime 5-10, Rate 20 Enabled,
Rotation 0 with EmitCount > 1, ZOffset 0 on every layer, LightInfluence 1, the default sparkle texture.
A candy layer lists the props it left at the Roblox default in `defaults_filled`.

## 2. Role families and the role template matrix

The linter maps each layer's `role` text (then its name) to a family; `roleClass` forces one. The
first matching family wins, in this order. Words: twin (twin, outline, under-copy, dark core, ink card,
shadow), flash (flash, core glow, hot core), glint (glint, twinkle, sparkle, star, shine), streak
(streak, spark, comet, speed line), bits (bits, confetti, sprinkle, cube, shard, coin, gumdrop), mote
(mote, speck, dust, ember, dot), ring (ring, shockwave, wave, ripple), puff (puff, smoke, cloud, poof),
crescent (slash, crescent, swoosh, arc), rays, glow (glow, halo, light, aura, orb), fire (fire, flame,
floss, wisp), lightning, symbol (heart, emblem, icon, cross, sigil), ground (crack, floor, circle,
pad), wind, water, body (shell, card, disc, hero).

**The role words decide which rules run.** A dark ring whose role reads "dark companion" matches no
twin word, so U7.1 and U7.3 never check it (worked example, fix 3). Write the role so its family is
right, or set `roleClass`.

**One emitter per role** (U1.1) [M]: no two layers share role, texture and ZOffset unless declared
twins (`twinOf`). Library layers per unit: hit 3 [1-5], pop 4, reward 5, explosion 10 [5-19].

| Family | Orientation (U1.2) | EmitCount median, burst (U1.3) | Lifetime band s (U1.4) burst / loop | Peak Size band (U4.1) burst / loop | Z median (U5.1) | Size family / opacity family (U2) |
|---|---|---|---|---|---|---|
| flash | FacingCamera | 1 | 0.125-0.35 / - | 1.0-4.0 / - | 0.5 | born big then collapse / hard pop or early-peak triangle |
| ring | FacingCamera below 25 deg, VelocityPerpendicular above | 2 | 0.3-0.85 / 1.0-2.2 | 2.4-5.6 / 1.1-5.6 | 0 | grow fast start / hold then cut |
| streak | VelocityParallel, Rotation +-90 | 12 | 0.23-0.58 / - | 0.3-3.0 / - | 0.1 | early pop or linear shrink, Squash rising / early-peak triangle |
| bits | FacingCamera | 15 (<= 25 in Candy) | 0.6-1.5 / - | 0.5-1.0 / - | 1.0 | early pop / hold then cut |
| mote | FacingCamera | 15 | 0.25-1.5 / 0.8-3.0 | 0.15-0.5 / 0.05-0.15 (a speck, K3) | 0.1 | early pop / flicker decay |
| glint | FacingCamera, Rotation within +-20 when the art has a lit side (U2.6b) | 10 (2-8 large ones take slots, U9.5) | 0.17-1.0 / 0.8-2.5 | 0.5-0.95 (K3; a readable star is a symbol) / 0.3-0.625 | 1.16 (burst stars 3-4) | mid pop (the spike) / hard steps or triangle |
| puff | FacingCamera | 2 | 0.4-1.2 / - | 0.8-3.0 / - | 0 | gentle swell / linear fade or plateau |
| crescent | VelocityPerpendicular or FacingCamera | 4 | 0.12-0.45 / - | median 11.9 | 1.35 | constant (the sheet sweeps) / hold then cut |
| glow | FacingCamera | 1 | - / 1.0-2.2 | - / 1.0-4.5 | -1 | gentle swell / triangle or plateau (peak <= 0.3 as support) |
| fire | FacingCamera or FacingCameraWorldUp | 1 | - / 0.5-2.2 | - / 1.1-1.44 | 1 (on a body -1) | constant (sheet) / triangle |
| symbol | FacingCamera or FacingCameraWorldUp (upright) | 5 | per job | 0.7-2.0 / 0.5-1.0 | 2.5 | pop with overshoot / plateau |
| wind, lightning | VelocityPerpendicular / FacingCameraWorldUp | 1 / 3 | per job | per job | 2 | linear grow / late triangle |

Size bands FAIL above 1.5 x the top of the band or below half its bottom (fxcommon SIZE_BAND). By
Orientation the EmitCount medians are VelocityPerpendicular 2, FacingCamera 6, VelocityParallel 7 [M].
U1.3 passes within x 2 of the role median, or with a written reason.

## 3. ParticleEmitter property reference

| Property | What it does on screen | Pro values | Rule |
|---|---|---|---|
| Parent | An Attachment is a point (80 % of emitters); a Part fills its box with the Shape (20 %) [M] | 59 % of attachments at the host centre (0,0,0) | U8.1, `placement.md` |
| Shape | Box volume 88.7 % (99 % Volume), Disc 10.2 %, Sphere 1.1 % [M] | a Disc on a Part makes rings (Surface + ShapePartial 1 = rim only) | U8.2, U8.3; Disc or Sphere on an Attachment needs E3 |
| ShapeInOut | Outward 88.5 %, InAndOut 7.7 %, Inward 3.7 % [M] | InAndOut or a Speed range across 0 for two-way motion (Ball -70..70) | U3.8, U8.4 (Inward on an attachment: E17) |
| ShapePartial | Disc: 0 full, 1 rim only [E?] | 1 on rim streaks | U8.3 (E4 above 1) |
| EmissionDirection | the launch face, read in the attachment's frame [E?] | Top 70 %, Front 12 %, Left 8 %, Right 5 %, Bottom 4 %, Back 2 % | U8.5: aim by turning the attachment (E13) |
| Speed | studs/s, random in the range | static <= 0.1 on 50 %; flat cards 0.001-0.1 (median 0.002) so the velocity sets the plane | U3.1 |
| SpreadAngle | two independent cone half-angles `{x, y}` [E] | >= 180 on 33 %; omni = the library pair 360,360 or -360,360 | U8.2b (E18) |
| Drag | brakes: reach v0/Drag or 1.44 v0/Drag | 80 % of movers, median 7; common 5, 18, 10 | U3.2, U3.3, section 5 |
| Acceleration | constant world push | 93 % Y only; falling residue -10..-15 | U3.5 (style: Candy bits rise +3..+6, only coins fall) |
| LockedToPart | particles ride the parent | auras 100 %, player effects 92 %, combat 71 % | U3.6: every layer on a moving host |
| VelocityInheritance | adds the parent's velocity at birth | 1.3 % use it | leave 0 unless a projectile |
| TimeScale | slows life, motion, spin and OneShot fps | 7.1 % at 0.5-0.7 (a heavy slow look) | U3.7; E8 for Rate |
| Orientation | FacingCamera billboard; FacingCameraWorldUp stays upright; VelocityParallel streak; VelocityPerpendicular flat card | FC 58.1 %, VPerp 25.3 %, VPar 15.5 %, FCUp 1.1 % | U1.2, U11 |
| Rotation | start angle | random (>= 360 wide) on 58 %; fixed +-90 on streaks, 155 / 166 and 88-92 on slash cards | U2.6: EmitCount > 1 needs random Rotation or spin, unless the art is directional (U2.6b, section 4) |
| RotSpeed | spin, deg/s | set on 39 %, median 100; symbols and glints never spin | U2.6; ambient round shapes <= 45 deg/s; directional art within +-20 |
| Squash | + taller and narrower, - wider [E?] | streaks 0.2 -> 1-3; glint blink +-1 keys; flat flare -1; facing-trio billboards 1 | U2.8 (E5) |
| Lifetime | seconds, random in the range | median 0.5; a range on 48 %; max / min <= 2 on 56 % of ranges | U1.4, U2.4 |
| Size | radius-like: drawn width = 2 x Size [S] | a shaped curve on 767 layers; envelope on 37 % | U0.1, U2.1, U4 |
| Transparency | 1 - opacity over life | a shaped curve on 697 layers | U2.2, U2.3 |
| Color | multiplies the texture | 67 % one flat tint; additive layers use V = 1 tints | U2.7; one hue family (CO1) |
| LightEmission | 0 covers (alpha), 1 adds light, between mixes | 1 on 35 %, 0 on 31 %, negative 11 % | U6.2, U6.3 |
| LightInfluence | scene light on the particle | 0 on 93 % | U6.1 |
| Brightness | multiplies the colour; > 1 pushes a mid tint to a white core | median 5 [1-10] | U4.4, CO3 |
| ZOffset | studs toward the camera for sorting, screen size unchanged [E?] | non-zero on 72 % | U5, section 7 (E11) |
| Flipbook* | Layout None / 2x2 / 4x4 / 8x8; Mode OneShot / Loop / PingPong / Random | 4x4 on 80 %, OneShot on 92 % | U10.5, section 10 (E9) |
| Rate, Enabled | a loop: Rate per second while Enabled | burst layers ship Enabled false | U10.1, U10.2, U10.4 |
| WindAffectsDrag | drifts with GlobalWind | 1 layer in the library | leave false |

## 4. Curves

**Size families (U2.1)**, values as fractions of the peak, 767 shaped curves [M]:

| Family | Share | Keys (value @time) | Use for |
|---|---|---|---|
| Grow, fast start | 27 % | 0.1 -> 0.65 @0.35 -> 1 | rings, shockwaves, glows, wind sheets |
| Early pop | 22 % | 0.01 -> 0.67 @0.1 -> 0.91 @0.25 -> 0.43 @0.7 -> 0 | sparks, specks, bits |
| Gentle swell | 14 % | 0.6 -> 0.85 @0.25 -> 0.91 | cards, aura wisps, smoke |
| Linear shrink | 12 % | 1 -> 0 | converge strands, embers, streak tails |
| Linear grow | 10 % | 0.05 -> 1 | wind sheets, ripples |
| Mid pop | 7 % | 0.02 -> 0.91 @0.5 -> 0 | glints (delayed bloom) |
| Partial shrink | 5 % | 0.94 -> 0.83 @0.4 -> 0.36 | fading bodies |
| Early flicker | 3 % | 0.48 -> 0.73 @0.05 -> 0.45 @0.2 -> 0.26 @0.35 -> 0.14 @0.55 -> 0.03 | blink, flicker |

**Opacity families (U2.2)**, opacity = 1 - Transparency, 697 shaped curves [M]:

| Family | Share | Opacity keys | Use for |
|---|---|---|---|
| Triangle | 27 % | 0 -> 0.99 @0.5 -> 0 | loop bodies, wisps |
| Early-peak triangle | 19 % | 0 -> 0.95 @0.25 -> 0.73 @0.5 -> 0 | glows, rings |
| Linear fade | 13 % | 0.86 -> 0.97 @0.05 -> 0.78 @0.3 -> 0 | bursts |
| Plateau | 12 % | 0.03 -> 0.88 @0.2 -> 1 @0.45 -> 0.91 @0.75 -> 0.03 | held cards, sigils, crowns |
| Hold then cut | 12 % | 0.98 -> 0.86 @0.65 -> 0.51 @0.85 -> 0.02 | shells, rings, cartoon exits |
| Late triangle | 7 % | 0 -> 0.04 @0.3 -> 0.9 @0.55 -> 0.13 | wind sheets that appear late |
| Fade-in hold | 6 % | 0.08 -> 0.73 @0.1 -> 0.98 @0.2 -> 0.97 | cards that end on the next card's overlap |
| Flicker decay | 6 % | 0.72 -> 0.84 @0.05 -> 0.38 @0.25 -> 0.18 @0.45 -> 0.12 @0.65 -> 0.18 @0.75 -> 0.02 | embers, residue |

Scale a family by the role's peak; write it as `[[t, value, envelope], ...]`.

- **U2.3 hide the birth and the death** [M]: at t = 0 and t = 1 opacity is 0 or Size <= 0.1 x peak
  (hidden births on 72 % of layers, deaths on 82 %). Waivable only for (a) flash, ink and hit cards
  that must read on frame 1, and (b) OneShot sheets whose first and last frames are drawn empty
  (`edgeFrames` in the texture spec).
- **U2.4 Lifetime spread**: max / min <= 2 for style builds, or a waiver (a thrown glint tail: 3-4).
- **U2.5 the envelope makes the size variety** [M]: a layer of 4 or more pieces, streaks or glints
  writes its peak Size key as `[t, Size, envelope]` with envelope >= 0.2 x Size (library medians:
  bits 1.0, streaks 0.56; a good default is 0.25). Without it every piece is one size, which reads
  as a stamp. Never a second layer for a second size. The dark rim is sized for Size - envelope.
- **U2.6b directional art keeps its up** [S]: a sheet with a lit side, an upright pose or a one-way
  erosion (the style file lists them; a new sheet says `texture.directional`) keeps Rotation and
  RotSpeed within +-20 from Size 0.2. A star turned 180 deg is lit from below; a spinning puff
  erodes in a circle. Variety then comes from the envelope, the slots and the Lifetime spread.
- **Rings and the hero (PLAYBOOK C1)**: grow from <= 0.1 x peak on an ease-out, 30-50 % by 10 % of
  life, half by <= 30 %, still growing 5-26 % in the second half (no dip over 5 % on the way); opaque
  until 45-85 % of life, then cut. Never shrink while expanding (a collapse is its own beat). **Opaque
  means Transparency <= 0.1 at the peak**: a sticker hero or ring at a constant 0.2 is a film the
  scene shows through. The sheet thins the shape; a quieter effect is smaller, not see-through.
- **A sheet ends itself (C5)**: an eroding OneShot sheet (a puff, a frosting ring, a swoosh;
  `texture.erodes`) is opaque from its seed frame and cut in one key over its last 12-15 % of life
  (`0 -> 0 @0.88 -> 1`): partly transparent for <= 13 % of the life. An alpha fade over the erosion
  turns the ink into grey ghosts. For a shorter effect shorten Lifetime, not the opacity. Three or
  more copies of one sheet (EmitCount x slots, Size >= 0.75) run out of step: Lifetime max / min
  >= 1.25 with a Size envelope, or stepped; else they are three stamps of one drawing.
  **A colour-baked sheet (`texture.tint: false`) keeps Color #FFFFFF**: a tint multiplies every
  pixel, pulls the body toward the backdrop and turns the ink grey. To cut near-white, lower the
  highlight in the sheet (the art side), never the Color.
- **The pin (TM1)**: the hero is seen small first. A OneShot pop sheet shows its seed frame, so
  opacity is >= 0.9 at birth (no fade-in); any other hero's first visible Size is <= 1/3 of its peak.
  U2.3's hidden birth is met by the Size (<= 0.1 x peak at t = 0), not by a fade.
- **Sparks and bits**: Size peaks at 8-30 % of life, then shrinks to 0 (76 % of sparks end at 0).
- **Flashes**: born big, collapse or fade within <= 150 ms.
- **Soft layers** (glow, puff, smoke, wind): start at Transparency >= 0.9, full at 10-20 % of life.
- **Hero overshoot (allowed)**: 2-4 keys of +-5-15 % around the peak between 30 % and 60 % of life
  (the shield-break shell: 4.44 -> 5.12 -> 4.69 -> 4.75 -> 4.44).
- **Glints (C2)**: Size <= 10 % of peak (or Transparency >= 0.9) through the first 30 % of life,
  peak at 0.35-0.55, Drag 15-25 when faster than 20 studs/s so they bloom 3-10 studs out. Twinkle by
  a Size spike, a Squash blink (0 -> +1.6 -> 0 -> -3 in 0.2-0.3 s) or hard Transparency steps; never
  a slow linear fade. Model: `0 -> 0.36 @0.4 -> 2.73 @0.5 -> 0.36 @0.6 -> 0` [M].
  - *A burst glint tail (TM3)*: 3-12 glints that pop one by one after the hero. On slots: one glint
    per slot, `EmitDelayStep` 0.06-0.2 s, Lifetime max / min <= 2. Thrown from one emitter: Lifetime
    max / min 3-4 (0.27-0.9 s). Equal lifetimes with no step pop as one flash
    (`firing-runtime.md` 3).
  - *A loop glint (C2)*: it holds >= 0.8 x its peak Size for <= 0.6 of its life (library median
    0.20), or it blinks: a dip to <= 0.4 x peak between two highs. Model, as shares of the peak
    (PLAYBOOK 3.4): `0 -> 0.94 @0.08 -> 0.94 @0.3 -> 0.16 @0.34 -> 1 @0.4 -> 0.94 @0.85 -> 0`. A
    plateau `0 -> 1 @0.15 -> 1 @0.85 -> 0` is a lamp, not a twinkle.
- **Loops out of step (TM5)**: loop motes and glints set Lifetime max / min >= 1.85 (+-30 %; 2 at
  most); two loop layers never share one Lifetime and TimeScale; copies of one loop layer start
  out of step (the builder writes `FxPhase`, `firing-runtime.md` 4).
- **Loops (C4)**: every continuous layer starts and ends at Transparency >= 0.9 or Size <= 15 % of
  peak; bodies use a triangle, held shapes a plateau `1 -> 0 @0.2-0.3 -> 0 @0.7-0.8 -> 1`; no one-way
  linear fade on a loop.

## 5. Speed and Drag

- **U3.1 half the layers do not move**: Speed <= 0.1 on 50 % [M]. Rings, cards, glows and slash
  cards grow in place; a flat card keeps Speed 0.001-0.1 so its velocity still sets its plane.
- **U3.2 movers launch hard and stop**: 80 % of movers use Drag (median 7; fast movers 87 %, median 8,
  most common 18) [M]. Library median reach 10.6 studs (exponential) or 15.2 (half-life).
- **U3.3 size every mover under both Drag readings** (E1 is open) [E?]:

  | Reading | Reach | Time to 90 % of travel (t90) |
  |---|---|---|
  | exponential, v = v0 e^(-Drag t) | v0 / Drag | 2.30 / Drag |
  | half-life, v = v0 2^(-Drag t) | 1.44 v0 / Drag | 3.32 / Drag |

  Both readings stay inside the intended reach, and t90 <= Lifetime.min under **both**: Drag >=
  3.32 / Lifetime.min. A particle that still slides when it dies reads as cut off. To fix it raise
  Drag and multiply Speed by the same factor (the reach Speed / Drag stays), or raise Lifetime.min.
  `fxlint --write` stores both in `derived.movers`. Example: sprays at v 110-190, Drag 18 reach 6.1-15.2 studs and stop in
  0.13-0.18 s [M]. Style caps (Candy: travel <= 1.5 H under the half-life reading, so Speed <= 5.2 x
  Drag; fast out, hard stop within 100-550 ms under both readings) are in the style file.
- **U3.4 negative Drag accelerates outward only** (0.7 % of layers, all Outward) [M]. Never put it on
  a converging layer.
- **U3.4b a gather is one of two setups** [M]: Size -> 0 at a point (streaks shrinking into a core,
  Rate 63-100), or a negative Speed on a Part surface (Box, Surface, Outward, v -40 on a 6.8-stud cube;
  life ~ host half-size / |v|, E16). Inward on an attachment is not a gather until E17 is read.
- **U3.4c a gather arrives** [M]: each mover's travel (Speed / Drag, and 1.44 x that) is 0.8-1.3 x
  the distance from its gate to the core, so it neither stops short nor flies through; and the
  gates stand all round the core (largest empty sector <= 120 deg; `placement.md` 6). Aim: travel =
  the distance under the exponential reading with Drag >= 3.32 / Lifetime.min.
- **U3.5**: Acceleration is Y only on 93 % of users; falling residue -10 to -15.
- **U3.6**: every layer on a moving host is LockedToPart, unless it is meant to leave particles behind.
- **U3.7**: TimeScale < 1 slows life, motion and OneShot fps together.
- **U3.9 streak template**: VelocityParallel, Speed about 31, Drag 5, Rotation +-90 (60 %), Squash
  rising (68 %), life 0.23-0.58 s, EmitCount 7 [M].

## 6. Size against the subject

- **U0.1 drawn width = 2 x Size** [S], so Size in H = 0.4 x Size (H = 5 studs, one R6 character). A
  soft texture shows about 0.73 of its quad. Write every layer's peak drawn width in H; judge every
  clearance at 2 x (the sim's `--compare` shows 1 x and 2 x until item 7.2 is read in Studio).
- **U4.1 peak Size by role** [M]:

  | Role | Peak Size | Drawn |
  |---|---|---|
  | ground glint | 0.625 | 0.25 H |
  | head accent, state symbol | 0.7 | 0.28 H |
  | limb wisp (per body part) | 1.1-1.44 | 0.44-0.58 H |
  | burst star | 1.56 | 0.62 H |
  | hit glow and ring | 2.4-3.9 | 1-1.6 H |
  | shield bubble | 2.8-3.1 | 1.1-1.2 H |
  | back glow | 4.5 | 1.8 H |
  | pop shell | 5.12 | 2 H |
  | spinning floor ring | 5.6 | 2.2 H |
  | ground card | 6.5 | 2.6 H |
  | sigil | 10 | 4 H |
  | ground ring | 10.4 | 4.2 H |
  | slash crescent (median) | 11.9 | 4.8 H |
  | ink card | 14-20 | 5.6-8 H |
  | finisher flare (s = 1) | 33.7 | 13.5 H |

- **U4.2**: the largest drawn width stays <= 10 H in gameplay; library finishers are built at s = 1
  for show, so a gameplay blast uses s = 0.25-0.35 [I].
- **U4.3 scale with one factor s**: multiply Size keys, Speed, Acceleration, attachment and mesh
  offsets, mesh sizes, beam widths and CurveSize by s; keep Lifetime, Drag, Rotation, RotSpeed, Rate,
  key times, colours, LightEmission and Brightness. FxPlayer's `popScale` applies the same list.
- **U4.4 big means dim** [M]: lit Brightness x peak opacity is about 5 under 10 studs drawn, <= 2.2 at
  10-20 studs and <= 2.0 from 20 studs. Big washes run at opacity <= 0.26-0.47.
- **U4.6 Part host / drawn width in 0.6-4.5** (median 1.03) [M]: a pro emission volume is about one
  particle wide.
- **K3 shapes that must read** (a heart, star, coin, emote) have Size >= 0.7: >= 31 px at gameplay and
  >= 16 px on phone_small. Below that a sprite is a twinkle dot; only its blink matters. The two K3
  bands the linter holds a repair inside: a burst glint peaks at 0.5-0.95 (bigger is a symbol: give
  it the symbol role, a slot and a rim), a loop mote at 0.05-0.15 (a speck; bigger motes read as
  snow in front of the subject).
- **The dark edge follows the Size** (PLAYBOOK 0.3 / 0.6, lead decision 2026-09-29). A sprite draws
  44.8 x Size px at gameplay and 22.8 x Size on phone_small, so a baked rim needs >= 2 / (44.8 x Size)
  of the frame for the 2 px target. The art gate **PX.rimPx** FAILs a texture whose dark band is under
  1 px at gameplay at the Size the card declares, unless a 1.2-1.35x outline twin is declared. So:

  | Peak Size | Where the dark edge comes from |
  |---|---|
  | >= 1.5 | a baked rim of 2-3 % of the frame |
  | 1.0-1.5 | a baked rim of 3-4.5 %, or a twin |
  | < 1.0 | a 1.2-1.35x outline twin (section 9); bits carry a thin baked ink line and play at Size >= 0.65 |

  Hand the art side each layer's peak Size and its twin (ratio, opacity, Z, colour): PX.rimPx judges
  the texture at that Size, and **PX.ink** fails a texture whose ink is over 45 % of the sprite (the
  dark part is an edge, never the body). Bits spread at random cannot carry a twin, so a bit under
  its kit minimum (U4.1; `candy.md` 8) cannot be drawn: play fewer, bigger bits, or specks
  (`kit.sugar_dot`). The ribbon swoosh reads through an under-copy (the same sheet, darkest shade,
  1.04-1.08x, Z -0.2, opacity 0.8), thin streaks and twinkles through their twins.
- Style tier caps (Candy U4.5, raised 2026-10-03: Press and Common <= 2.5, Rare <= 5, Epic <= 7.5,
  Legendary <= 12, Mythic <= 15) are in the style file.

## 7. ZOffset ladder

- **U5.1 order by role**, front to back [M]: hero flare 4-20, symbol 2.5, wind sheet and lightning 2,
  slash card 1.35, glint 1.16 (burst stars 3-4), fire 1 (flames on a body -1), flash 0.5, spark 0.1,
  ring / crack / smoke 0, orb and back glow -1. No two roles at one Z.
- **U5.2 steps**: 1 between roles (75 steps), 0.1 between twins (65 steps); object auras 0.05 [M].
- **U5.3**: bigger layers sit further back in 63 % of groups.
- **U5.4 the body rule**: on a character every layer drawn >= 0.1 H sits at Z <= -1 (body flicker:
  Z -1.05 -> 4.6 %, Z +1 -> 42 %, Z +3 -> 96 %) [S]. Only dots, glints and symbols draw in front, at
  +2 to +4. Fire auras use -2 on head and torso, -1 on limbs.
- **U5.5 draw over a solid**: a particle born inside an opaque object needs Z >= the solid's reach
  toward the camera + 0.5 (E11) [E?][I], or Z <= 0 so the solid hides its middle; between the two
  the solid cuts the sprite. Declare the object in `solids`; fxlint then checks every layer. The
  altar dice reaches 3.69 studs toward CameraRoll and 4.22 toward any spectator camera with its
  bob, so its layers sit at 4.3 (twin) / 4.4 (hero) / 5.3 / 6.3. MeshParts have no ZOffset.
- **U5.6**: beam stacks put the LE 0 body at Z 0 and LE 1 strands at +0.1 to +0.3; trails have no
  ZOffset [E?].

## 8. Light and blend

- **U6.1**: LightInfluence 0 (93 %) unless scene light should shade the layer.
- **U6.3 cookbook** [M][S]:

  | Setting | Result |
  |---|---|
  | LE 1, Br 5-15, V = 1 tint | glow; strong on dark, turns white on a pastel sky |
  | LE 0.5 | half glow, half cover (translucent body discs, aura flames) |
  | LE 0, Br 1-3, saturated tint | a body that covers and keeps its colour on any backdrop |
  | LE 0, Br 5-15 | a self-lit body; may wash pale on some textures (measure per texture) |
  | LE 0, Br 0-0.1, or a tint with V < 0.2 | black: dark twin or silhouette |
  | negative LE | an ink darkener (E7; untested on bright backdrops) |

- **U2.7**: an LE 1 layer's tint has HSV value 1; the value comes from Brightness.
- **U6.4 value stack**: one texture three times, LE 0.2 Br 10 Z 0 / LE 0 Br 3 Z -0.1 / LE 0 Br 0.1
  Z -0.2 (Br / 3 and Z -0.1 per step).
- **U6.5 population**: a pro burst is mostly mid and dark with a few hot particles (5 hot : 25 mid :
  10 ink : 25-35 dark) [M].
- Style light limits (Candy U6.6: colour layers LE 0-0.3, <= 2 layers at LE >= 0.5 at Br <= 3, no
  negative LE, never #000000, Br <= 25) are in the style file.

## 9. Twins

| Twin | Size vs base | ZOffset vs base | Blend | Evidence |
|---|---|---|---|---|
| Dark motion twin | 1.0x | 0 (48 pairs), +0.1 (31), -0.1 (9) | dark, LE 0 | 96 pairs [M] |
| Value stack | 1.0x | -0.1 per step | Br / 3 per step | [M] |
| Outline twin | 1.25-1.33x | -0.1 (auras -1.1 against -1) | LE 0, Br 0-0.1 | [M] |
| Growing outline twin | 0.97x -> 1.25x over life | -2 | black | [M][S]: reads as a rim |
| Thin-band ink twin (rings, sigils) | 1.08x | -0.1 | dark | [Choice]: on a band <= 10 % of the diameter a 1.25x twin draws a second ring |
| Dark core | 0.6x [0.37-0.74] | -0.05 | dark | [M] |
| Facing twin of a flat ring | 0.94x | -0.1 | same | [M] (U11 below 25 deg: opacity 0.6) |
| Facing trio (one ring three ways) | 0.76x for both billboards | -2 (FacingCameraWorldUp), -3 (FacingCamera) | same, Squash 1 on the billboards | [M] |
| Rotated copy (cross flare) | 1.0x, Rotation +90 | 0 | same | [M] |
| Slash dark card | 1.15x the colour card, Rotation 155 vs 166 | +0.8 (in front), 0.1 behind the hero card | black | [M] |

- **U7.1**: twins <= 1.35x at every key; at 1.6x and above the twin reads as a second shape [S].
- **U7.2**: no exact duplicates (17 library pairs only add brightness); a twin differs in Size, Z,
  Color or Rotation.
- **U7.3** (a style rule; Candy [Choice], lead decision 2026-09-29, PLAYBOOK L3 over PROPS U7.3): a
  twin peaks at **opacity 0.5-0.8** (Transparency 0.2-0.5) in ink #0B0820, the hue's darkest shade or
  grape, never #000000. Why: every twin at opacity 0.2-0.5 scored R1 outline 0.00 on the sky, and the
  library's working outline twins are near-opaque. 0.65 is the view opacity the art side previews
  twins at. Colours per tier: `candy.md` 4.
- **Declare every twin**: `twinOf: "<base layer>"` and a role with a twin word ("ink outline twin").
  Without both, U7.1 and U7.3 do not run, and U12.1 may count the twin as a second hero.
- **A twin must stay bigger than its base after tier caps.** Scale the base down to fit the cap; never
  clip the twin to the base's size (a 1.0x twin hides behind its base and the dark edge is gone: the
  `burst.pop/candy` card does this at Rare, worked example fix 2).

## 10. Flipbooks

- **U10.5 OneShot real fps = frames x TimeScale / Lifetime**, 16-64 at both Lifetime.min and
  Lifetime.max (library median 32) [M]; so a 4x4 OneShot wants Lifetime 0.25-1 s. Whether the engine
  ignores FlipbookFramerate on OneShot is open (E9), so **set FlipbookFramerate to that fps, 30 at
  most** (the engine's cap): the sheet then plays alike under both readings. A copied `[1, 1]` plays
  a 0.5 s puff as one frame under the other reading.
- Loop sheets run about 25 fps with StartRandom (76 %) [M].
- **A variant sheet** (a 2x2 of four candy bits): FlipbookMode Loop, FlipbookFramerate [0, 0],
  FlipbookStartRandom true shows one random cell per particle (Studio check S7.4). Played as a single
  image, all four cells show at once.
- **G13 [Choice]: a layer plays its kit texture at the texture's own layout** (PLAYBOOK 2.15,
  `fxcommon.KIT_SHEETS`, lead decision 2026-09-29): a 4x4 sheet as Grid4x4 in a mode the sheet allows,
  a single image as FlipbookLayout None, a variant sheet as that sheet played static (Loop, 0 fps,
  StartRandom). A layer that shows one image of a sheet points at the single-image variant
  (`kit.candy_bits.wrapped`, `kit.ribbon_swoosh.single`, `kit.needle_twinkle.single`); a shape the kit
  lacks takes a `kit.x.<name>` role drawn new at the layer's layout. The kit layouts are in `candy.md`
  8. All 92 starter cards pass G13 (353 rows); the sim also warns "X is a Grid2x2 sheet but the layer
  plays ..." when a texture file and its layer disagree.
- Visible time of a sheet = (Lifetime / TimeScale) x (last used frame + 1) / frames; plan from it, not
  from Lifetime alone (a sheet using 7 of 16 frames shows for 44 % of its life).
- Above 60 fps a 60 Hz screen skips frames; short sheets use fewer frames instead [Choice].
