# Pro vs amateur settings

Each row pairs an amateur setting with the pro fix, the library evidence (1,098 design emitters in
181 units; tags as in `properties.md`) and the check that catches it. "Review" means no linter row
catches it: look for it yourself. The red run's makers hit rows 2, 3, 4, 5, 6, 7, 8, 14 and 18
(BASELINE PP-1 to PP-10).

## Contents

1. Setup and firing (rows 1-18)
2. Light, motion, placement and structure (rows 19-36)
3. Scene fit, timing and loops (rows 37-54)
4. How to use this table

## 1. Setup and firing

| # | Amateur setting | Pro fix | Library evidence | Caught by |
|---|---|---|---|---|
| 1 | The default sparkle texture, Rate 20, left Enabled | Own kit texture; Enabled false + an EmitCount attribute | 0.2 % of layers look like the default [M] | S3 #1, U0.2, U10.1 |
| 2 | Every layer at ZOffset 0 | A role ladder: steps of 1 per role, 0.1 per twin | Z is non-zero on 72 %; 75 role steps of 1, 65 twin steps of 0.1 [M] | U5.1, U5.2 |
| 3 | An aura in front of the body | Z <= -1 for every layer >= 0.1 H; only dots, glints and symbols in front, at +2..+4 | body flicker: Z -1.05 -> 4.6 %, Z +1 -> 42 %, Z +3 -> 96 % [S] | U5.4 |
| 4 | Speed without Drag, so particles fly off screen | Drag, with reach and t90 checked under both readings | 80 % of movers use Drag, median 7; most common 5 / 18 / 10 [M] | U3.3 |
| 5 | Converging with negative Drag, or Inward on a point | Size -> 0 at a point, or negative Speed on a Part surface | all 8 negative-Drag layers are Outward [M] | U3.4, U3.4b (E16, E17) |
| 6 | Trusting a Disc or Sphere on an Attachment as a volume | Tag it E3, or re-host on a Part with a Box | Disc on attachments: 96 of 879 [M]; untested (E3) | U8.2 |
| 7 | A flat ring as the only layer, seen from a low camera | A FacingCamera twin at 0.94x, the facing trio, a tilt, or FacingCamera | 15 deg shows 0.26 of the height [S] | U11 |
| 8 | A linear 1 -> 0 fade on everything | A curve family per role; birth and death hidden | births hidden on 72 %, deaths on 82 % [M] | U2.3; families by review (`properties.md` 4) |
| 9 | Constant Size on movers and glows | Grow-fast-start, early-pop or mid-pop Size curves | grow-fast-start 27 %, early pop 22 % of 767 shaped curves [M] | U0.2 (default tell), review |
| 10 | LE 1 at Br 10 on a 20-stud layer | Br x peak opacity <= 2.2 from 10 studs drawn, <= 2.0 from 20 | explosion wind sheets at opacity <= 0.44, Br 0.68 [M] | U4.4 |
| 11 | #000000 at LE 0, Br 1 as a "shadow" | Pro: black at Br 0-0.1 or a dark tint; a style: its ink (Candy #0B0820) | crack Br 0; dark core Br 0.01 [M] | U6.6, U7.3 (style) |
| 12 | A dark twin at 1.6x | Outline 1.25-1.33x; dark core 0.6x | a 1.65x twin reads as a second shape [S] | U7.1 |
| 13 | EmitCount 10 at Rotation 0 | Random Rotation, or EmitCount 1 with holds | a 10-copy stack only adds brightness [M] | U2.6, U7.2 |
| 14 | A 4x4 OneShot flipbook over a 3 s life (5 fps) | Lifetime 0.25-1 s for a 4x4 (16-64 fps) | OneShot median 32 fps [M] | U10.5 |
| 15 | Resetting FlipbookFramerate to 1 on a copied OneShot | Keep the library value; set the real fps with Lifetime and TimeScale | the v1 cards reset 5 layers [M]; E9 | G12 `changed[]`, review |
| 16 | A particle column at Rate 400 | A beam column: 2 beams, about 24 live | a 1,033-live flame pillar vs a 24-live beam column [M] | S3 #16, U10.4 |
| 17 | A burst made by toggling Enabled for a frame | One `:Emit(n)` per layer per beat | 85 % of burst units fire on one frame [M] | S3 #17, U10.1 |
| 18 | A separate script (or `task.delay`) per beat | EmitDelay attributes, <= 2 beats | the reward reference: light at 0.1 s, cubes at 0.5 s [M] | U10.1, U10.3, G5 |

## 2. Light, motion, placement and structure

| # | Amateur setting | Pro fix | Library evidence | Caught by |
|---|---|---|---|---|
| 19 | LightInfluence 1 | LightInfluence 0 | 93 % [M] | U6.1 |
| 20 | A dark colour at LE 1 | A V = 1 tint; value from Brightness | >= 90 % of LE 1 tints are V = 1 [M] | U2.7 |
| 21 | Unlocked particles on a running character | LockedToPart true | auras 100 %, player effects 92 % [M] | U3.6 |
| 22 | A showcase finisher shipped at s = 1 | s = 0.25-0.35 for gameplay | a finisher flare draws 13.5 H [M] | U4.2 |
| 23 | Streaks as FacingCamera dots | VelocityParallel, Rotation +-90, rising Squash | Rotation fixed on 60 %, Squash on 68 % [M] | U1.2, U2.8 |
| 24 | A hit emitted from the body centre | An attachment 0.2-0.3 studs in front of the chest | chest attachments at z -0.72 to -0.77 [M Studio] | review (`placement.md` 4) |
| 25 | A random CurveSize on a curved beam | abs(CurveSize) = 0.67 x the distance for a half circle | median 0.671 [M] | U9.3, BEAM |
| 26 | Hard-ended beams | A 1-10 % end ramp or cap sprites | `1 -> 0 @0.01 ... 0 @0.99 -> 1` [M] | BEAM |
| 27 | Particles hidden inside an opaque object | Z >= the object's reach toward the camera + 0.5, with `solids` declared | the altar dice reaches 3.69 studs (4.3 with the margin and its bob) [M] | U5.5 |
| 28 | Same-size mesh copies z-fighting | Size steps of 2-4 %, or a turned copy | shells 0.97 / 0.958 / 0.932 / 0.917 [M] | review (M2) |
| 29 | Exact duplicate layers | Differ in Size, Z, Color or Rotation | 17 exact pairs only add brightness [M] | U7.2 |
| 30 | Smoke as bright as the flash | Dim smoke: peak opacity <= 0.15, LE 0, fired with the flash | reference explosions keep smoke at 0.15 or leave it out [M][S] | review (L5) |
| 31 | Loops that blink (overlap <= 1.5, constant Transparency) | Overlap >= 3 with a triangle, or 1.5 with a plateau | blinking eye flames vs head accents at overlap 3 [S][M] | U10.4 |
| 32 | Negative LE as a darkener on a bright sky | LE 0 with a dark tint | LE -5 crosses render pale mint on the sky [S] | U6.6 (E7) |
| 33 | SpreadAngle stored or typed as a sorted range | Copy the Vector2 as authored, `{x, y}` | signs differ on 17 %, X != Y on 9 % [M] | U8.2b |
| 34 | Filling "defaults" over a copied layer | Copy every prop and attribute; list each difference in `changed[]` | the v1 cards lost a glint's Squash and a residue's colour this way [M] | U0.2, G12 |
| 35 | Setting CurveSize signs without the end axes | Set both axes first: parallel axes want opposite signs, antiparallel the same sign | both methods measured in one pro unit [M Studio] | U9.3, BEAM (E19) |
| 36 | Firing every style sibling together | Fire one sibling; switch looks by texture and colour | each dissolve set enables one sibling [M] | review (K5) |

## 3. Scene fit, timing and loops

The first fresh-agent round (four briefs, all failed) hit every row here. Each is now a lint row.

| # | Amateur setting | Pro fix | Evidence | Caught by |
|---|---|---|---|---|
| 37 | The hero sized from the tier cap at a place with a tag under it and a sign over it | Size it from the free band first, the tier cap second: a small raised shape, an upper arc, or mass moved sideways | the scene table (`candy.md` 3) | X5 free band |
| 38 | A sticker hero or ring at Transparency 0.2 "so another player's roll is quieter" | Opaque (Transparency <= 0.1 at the peak); quieter = smaller and fewer | library rings stay opaque until 45-85 % of life [M] | C1 |
| 39 | A fade-in on a pop sheet, or a hero first seen at half its size | The pin: the seed frame shows at birth; first visible Size <= 1/3 of the peak | PLAYBOOK TM1 | TM1 pin |
| 40 | Pieces thrown from the centre of a solid prize | Fans from its edges or a shell Part round it; rest >= silhouette + half a sprite | Speed / Drag from inside never clears it | L4 |
| 41 | 4-8 large stars thrown with SpreadAngle 360 | Slots: one attachment per star, EmitCount 1, a depth step where they overlap | chance stacks them or drops one on the prize [S] | U9.5 |
| 42 | Every piece the same size | An envelope >= 0.2 x the peak on the peak Size key | library medians: bits 1.0, streaks 0.56 [M] | U2.5 |
| 43 | Rotation 0-360 on a star lit from one side, or on a puff that erodes one way | Rotation and RotSpeed within +-20; variety from envelope, slots, Lifetime | a star turned 180 deg is lit from below [S] | U2.6b |
| 44 | EmitDelay on half the layers of a beat | Fire on the beat's first frame; a hidden Size or Transparency window makes the late look | 82 % of burst layers fire at 0 [M] | TM2 |
| 45 | A glint tail with one Lifetime, or with a random one that leaves the order to chance | Slots stepped 60-200 ms (`EmitDelayStep`), the last spike >= 100 ms after the hero starts to leave; a thrown tail: Lifetime max / min 3-4 | PLAYBOOK TM3, 3.3 | TM3 |
| 46 | A build-up set like a reward: a peak at 130 ms, then decay; or a loop with no stop | A spurt that builds: lead 300-800 ms, the second half >= the first, the last particle dies on R +- 35 ms | PROPS 2.14 [M] | TM4 |
| 47 | Gather gates on one side; movers that stop short of the core or fly through it | Gates all round (largest gap <= 120 deg), travel 0.8-1.3 x the way | library charges gather from all round [M] | U3.4c |
| 48 | Movers still sliding when they die | Drag >= 3.32 / Lifetime.min, Speed scaled to keep the reach | t90 under both readings | U3.3 |
| 49 | Loop glints on a plateau; loop copies pulsing together | The blink curve; Lifetime +-30 %; copies out of step (`FxPhase`) | library loop glints hold their peak for 0.20 of the life [M] | C2, TM5 |
| 50 | Loop motes of Size 0.3 and up in front of the subject | Specks of 0.05-0.15; the host on the subject's edges, not its faces | K3 | U4.1, L4 |
| 51 | A burst glint of Size 1.5 | A glint peaks at 0.5-0.95; a readable star is a symbol with a slot and a rim | K3 | U4.1, U9.5 |
| 52 | The place's stock sparkles and stock burst left running under the new effect | Each is removed, replaced or paused, and the pause is a contract step | the user's verdict: "too many effects, and they look default" | X1 |
| 53 | A world host at a dice that bobs and hops; or a host that copies its spin | A follow anchor with the host facing the camera or the world | ROLL-SPEC 5.3 [M] | U9.4 |
| 54 | UI rays shrunk to clear the card's text, or held at opacity 0.2 over the dim | The rim shows >= 0.6 H past the hero; the first sheet holds 0.6-0.7 over the dim, the counter sheet <= 0.5 | PLAYBOOK 3.7 | UI ray rows |

## 4. How to use this table

- Before step 4 of the workflow (set properties), scan the card you copied for every row; after
  it, check the "review" rows by hand, since no linter row catches them.
- A row's pro fix is the default. Departing from it needs a `fixes` entry with the rule and a
  reason, and the look checked in the sim.
- The same symptoms, seen on screen rather than in settings, are in `composition.md` 8.
