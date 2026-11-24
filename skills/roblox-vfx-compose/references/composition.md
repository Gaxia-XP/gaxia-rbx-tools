# Composition: restraint, one hero, and how pro effects are built up

How the layers of one effect, and the effects of one moment, work together. Gate ids are PLAYBOOK's
(X1-X4, L1-L5, K1-K5, TM1-TM6, M1-M14) and fxlint's (U12). Tags as in `properties.md`. Style numbers
(tier rows, the per-viewer matrix, heroes per tier) live in the style file: `candy.md`.

## Contents

1. The restraint rule
2. Jobs, one hero, ranks and roles
3. The anatomy of an impact
4. The anatomy of an aura (a loop around a body)
5. Reveals and tier ladders
6. Mesh effects (M1-M14)
7. Who sees what, and reduced motion
8. Anti-patterns

## 1. The restraint rule

The user's rule, and the reason the red run failed "fit": too much VFX turns a beautiful effect into
clutter.

1. **One focal effect per moment** (X1, U12.1). Everything else is quieter in size, brightness and
   count; ambience is quieter still. Kept effects already on screen count, and the place's own
   default-look emitters are never kept through the moment: removed, replaced or paused (X1).
2. **Big effects only for rare moments.** Size, count, extent and white all climb with the tier and
   stay inside its row: a Common reveal gets nothing, or a 1-2 layer pop.
3. **Nothing covers what the player wants to see**: the reward or pet, the odds text, a name tag,
   the HUD (X4, L4). Frame the subject; never fill it.
4. **When unsure, remove a layer.** Every layer needs a job the others do not already do.
5. No impact frames and no strobes (X3): at most one flash per viewer per moment, top tiers only,
   peak opacity <= 75 %, under 50 % by 150 ms, gone by 500 ms; nothing flashes more than 3 times a
   second; no layer changes more than 25 % of the screen within one frame.

## 2. Jobs, one hero, ranks and roles

- **Job** (`meta.job`): feedback, reward, focal or ambience. An effect without a job is cut.
- **One hero layer owns the silhouette** (L1): a crafted shape (a ring with cut-outs, a star, a
  heart, a crescent, a dark core), never a soft radial glow. Every other layer is <= 1/3 of the
  hero's drawn area, or <= 50 % opaque, or darker than it. The hero sits highest in Z among its body
  and companion layers. A twin (`twinOf`) or a split part (`partOf`) draws with its base as one
  element.
- **Ranks** (`rank`): hero, support, accent, backdrop, ambient, stage. FxPlayer drops Priority 3,
  then 2, when the screen budget is full; never the focal layer.
- **Roles, not copies** (L2, U1.1): one emitter per role; per-limb copies count once. A burst picks
  from hero or ring, body, sparks or bits, glint tail, puff, afterimage. A pro burst unit has a median
  of 4 layers and 26 particles [M]; hit 3 [1-5], pop 4, reward 5, explosion 10 layers.
- **Support stays faint** (L5): wind, haze, rays and washes peak at <= 25-30 % opacity, behind the
  hero (Z <= hero - 0.5). Big means dim, dark and short (U4.4).
- **A small kit** (K5): one group of <= 10 layers fired together; a style uses few sheets (Candy:
  <= 3 flipbook sheets, <= 5 textures per effect). Variants of a showcase model are never fired
  together.

## 3. The anatomy of an impact

The library's phases (20 hits; read the windows as the fast end) [M][S]:

| Phase | ms | On screen | Settings |
|---|---|---|---|
| 0 Anticipation (its own effect, TM4) | -800 to 0 (lead 300-800) | streaks converge on a small core from all round, more of them late | Size -> 0 at the core (U3.4b, U3.4c), core <= 1 stud drawn, <= 20 live, the second half carries at least the first half's mass, the last particle dies on the hit +- 35 ms (`firing-runtime.md` 3) |
| 1 Pin | 0-33 | one small hot shape | the hero's Size starts at <= 0.1 x peak |
| 2 Peak | 30-130 (cute rewards 100-200) | the silhouette is set | radial sparks, the largest coverage |
| 3 Shockwave | 0-340 | a ring grows fast, holds, cuts | life 0.13-0.4 s; opaque until 45-83 % of life |
| 4 Sparks and bits | 30-450 | fly out, stop, shrink | Drag 5-25, Size peak at 8-25 % of life |
| 5 Glint tail | 100-700 | glints pop one by one, after the hero starts to leave | Size spike at 40-60 % of life; slots stepped 60-200 ms (TM3), or a thrown tail with Lifetime spread 3-4x |
| 6 Afterimage | 150-1,500 | a thin outline, dark marks | Br <= 1, Transparency >= 0.4 |

Size classes (pick the class, then scale with s, U4.3): tap 1 layer, 1 particle, done by 150-230
ms; small hit 6 layers, 61 particles, ~330 ms, ~7 studs; one-shape hit 4 layers, 4 particles, ~350
ms (board `01-shield-break-four-layers-sky.png`); sparkly reward 5 layers, 61 particles, ~500 ms;
two-beat 4 layers, 42 particles, 300 + 900 ms. A 37-layer, 361-particle slash and a 20-layer
finisher are over any gameplay budget.

Board lessons: `05-explosion-z-ladder-sky.png` (the Z ladder), `11-small-hit-sky.png` (a small hit
that reads), `10-reward-beats-sky.png` (two beats), `12-growing-dark-twin.png` (a twin that grows
into a rim), `17-grey-puff-mud-sky.png` (grey smoke turns to mud on a pastel sky).

## 4. The anatomy of an aura (a loop around a body)

A pro aura keeps 3-5 of these roles (a pet or an idle <= 3):

| Role | Job | Typical values [M] |
|---|---|---|
| A Body | hugs the silhouette, gives colour | one emitter per body part, Box Volume, LockedToPart, Speed 0-2, Size 0.15-0.29 H, life 0.6-1.0 s, Z -1 to -2 |
| B Dark twin | the dark edge on bright backdrops | same texture, 1.25-1.33x, 0.05-0.2 further back |
| C Wisps | living hooks on the outline | 4x4 OneShot 37-56 fps, VelocityParallel + Squash, 0.2-0.4 s |
| D Motes | upward energy | Size 0.01-0.03 H, Speed 1-5 or Acceleration up, <= 25 live |
| E Glints | the "rare" signal | a crisp star 0.1-0.19 H, a spike curve, never spinning |
| F Back glow | tints the space behind | one card 0.6-0.9 H, peak opacity <= 26-30 %, Z <= -0.4 |
| G Ground sigil | anchors the aura | flat, 0.6-1.4 H, Rate 1.5-2, plateau (camera >= 25 deg, U11) |
| H Frame pieces | shapes around the body | sides +-4.5 studs, crown +5 studs (`placement.md` 2) |
| I Head accent | status | Size 0.14 H at the head's upper corner |
| J Pillar | the vertical column | 2 FaceCamera beams, fading over the top 30 % (never a particle column, S3 #16) |

Loop rules: overlap sets steadiness (TM5: overlap >= 3, coverage CV <= 0.10); births and deaths
hidden (C4); the flipbook carries the motion while the body barely moves; clocks out of step (>= 2
Lifetimes, motes randomised >= +-30 %); top-heavy and behind the body (U5.4); one hue family. Boards:
`03-limb-aura-behind-body.png`, `04-fire-aura-minimal.png`, `09-dark-core-orb-sky.png`.

## 5. Reveals and tier ladders

- **Escalate by adding, not by inflating.** Each tier keeps the lower tier's hero idea and adds
  elements (a glint tail at the middle tier, a flash and rays at the top, a second beat only at the
  very top); sizes rise with the tier caps. Tiers never stack: each tier plays its own effect.
- **Restraint has two halves: one focal effect per moment, and big effects for rare moments (K6).**
  A rare tier that is no bigger than the tier below fails the second half as surely as clutter
  fails the first. From Rare up the hero element keeps a floor width, a reward carries its tier's
  elements and particles, and each tier steps up (the style's numbers: `candy.md` 2). A keep-out or
  a free band changes the hero's shape; it never makes a Legendary an accent. If the scene cannot
  hold the tier, report it.
- **Tier markers**: some roles belong to high tiers only (Candy: glints Epic+, rays Legendary+,
  lightning Mythic); a layer carrying one lists its `tiers` (T.TIER).
- **Two beats at most** (U10.3): pop, then an optional release at +300-500 ms that peaks at <= 75 %
  of beat 1.
- **Build-ups are their own effect** (TM4), timed to end exactly on the reveal frame.
- **A hold** (a loop that follows the top reveal) swells 1-2 times and then settles (TM6).
- The Candy ladder, its heroes per tier (C15) and its matrix of who sees what: `candy.md` 6.

## 6. Mesh effects (M1-M14)

A mesh adds real 3D form, wrap-around depth, hard edges at any size and colour that survives a
pastel sky at zero particle cost. It cannot fade softly, glow or morph. The library's split: **the
mesh is the hard focal form; particles add the contact and the ejecta.** Every mesh or image upload
needs the user's explicit OK, one at a time; meshes are made in the DEV place only.

| Gate | Rule |
|---|---|
| M1 Layers | 2-5 mesh layers + <= 2 particle layers (<= 60 live, own textures); never a lone mesh |
| M2 Size steps | shells 2-8 % apart; a core at 93-96 %; an outline 7-15 % larger; an echo >= 1.8x |
| M3 Tone bands | >= 3 flat tones including one dark tone (value <= 25 %) |
| M4 Value order | the spec names it: lightest outside (a lit puff) or darkest outside (contained power) |
| M5 Pastel dark layer | on the gameplay sky at peak a dark layer >= 3:1, >= 5 % of the pixels, on >= 50 % of the silhouette edge |
| M6 Tapered strokes | P90 stroke >= 2 x the median |
| M7 Readable stroke | median stroke >= 2 px on phone_small (strokes 4-8 % of the diameter) |
| M8 Density | 2-5 strand crossings per radius; fill 0.15-0.45 |
| M9 Irregular silhouette | shortest spike / longest <= 0.75, >= 2 lean angles |
| M10 Colour | author neutral, colour at runtime per tier; <= 3 hues + ink + white; Neon colours only after a swatch capture (Studio check S7.11) |
| M11 Motion | growth never frozen for > 40 % of the visible life (below) |
| M12 Size | the focal mesh keeps the tier extent; a ring around the reward keeps inner radius >= 1.2 x the reward; a covering shell is gone (scale < 0.2 or Transparency >= 0.9) before the reward shows; a flat ring >= 25 deg to the camera (tilt 20 deg) |
| M13 Material | Neon for flat cel bands and ink; SmoothPlastic for lit candy objects |
| M14 Reuse | each upload serves >= 2 moments or >= 3 offset copies; try no-upload builds first (Beam arcs, Part segments, Ball parts, Highlight outlines) |

Tween templates [T, our tween tests]: growth in two stages (Quint Out over 0.25 L to 0.7 x final,
then Linear to final; size(0.5 L) <= 0.9 x final); pop Back Out 0.12 s to 1.12, Quad Out 0.08 s to
1; a focal mesh lives 250-600 ms with >= 60 % of its growth in the first 100 ms; stagger core 0,
body +30, ink +50 ms, the ink exits last; exit by Back In scale-out in 120 ms, a flatten in 110 ms,
or a fade <= 120 ms; a Neon layer never sits between Transparency 0.3 and 0.9 for more than 100 ms
on a dark backdrop; spin <= 720 deg per burst, ambient <= 45 deg/s, neighbours counter-rotate.

## 7. Who sees what, and reduced motion

- `meta.viewers` and per-layer `Viewers` (`all`, `owner`, `spectators`, `owner_ui`) decide which
  client plays a layer; FxPlayer applies them (`firing-runtime.md` 5).
- A world effect never plays on the owner's client behind a full-screen dim (X4); the owner gets
  the UI version. Each viewer sees at most one flash per moment (X3).
- Reduced motion: `Motion`-tagged layers (flash, rays, confetti) are skipped; `meta.reduced_motion`
  says what else happens (`off`, `hero_only`, `static`, `keep`). Say in the report how it is wired.
- The style fills in the matrix (Candy: `candy.md` 6).

## 8. Anti-patterns

| Looks like | Cause | Fix (gate) |
|---|---|---|
| "Default VFX" | Roblox default textures, Rate 20 left on | own kit texture; Enabled false + EmitCount (S3 #1, U10.1) |
| Nothing to read, whites out | a soft blob as the focal shape | a crafted hero with a dark edge (L1, R1) |
| Cost with no new shape | copies at Rotation 0 | Brightness, or random Rotation (U2.6, U7.2) |
| A smear with no beat | a burst design left as a loop | `:Emit`, one beat (U10.1) |
| Washout | extreme Rate or Brightness | caps (K1, U6.6, U4.4) |
| Colour turns white on pastel | additive-only colour | colour on LE <= 0.3 layers (U6.6, R1) |
| Mud | grey smoke on a pastel sky | a pale body with a dark twin or rim |
| Soot | an oversized or pure black twin | <= 1.35x in the darkest shade or ink (U7.1, U7.3) |
| The reward disappears | covering the subject | frame it; keep-outs (X4, L4) |
| A film over the scene | a see-through sticker hero or ring | opaque; quieter by size (C1) |
| Ink on the name tag or the sign | a hero sized from the tier cap | fit its height to the free band (X5, `placement.md` 12) |
| A rare tier that reads as a small pop | the hero shrunk until it fits the band | keep the tier's width: a hero in parts with wings, an arc, mass at the sides (K6) |
| Grey ghosts where a puff was | an alpha fade over an eroding sheet | hold opaque, cut once; shorten Lifetime (C5) |
| A muddy body, grey ink | a tint on a colour-baked sheet | Color white; change the sheet (C5) |
| Glints blink beside the hero and are gone with it | a tail that spikes while the hero is full | stepped slots, the last spike after the hero leaves (TM3) |
| Ink crumbs | bits too small for their line | bits at Size >= 0.65, or specks (U4.1) |
| Twinkles cut by the prize | small sprites inside the solid's sweep | past the sweep, or in front (L4b) |
| Crumbs on the prize | pieces born inside it | fans from its edges, slots beside it (L4, U9.5) |
| A build-up that reads as a small reward | a peak first, then decay | it builds and ends on the hit (TM4) |
| Lamps, not twinkles | loop glints on a plateau, copies in step | a blink; out of step (C2, TM5) |
| "Too much" | filling the screen; variants fired together; many roles of one kind | tier extent and coverage (K4); one group (K5); one per role (L2) |
| Hue soup | many hues, or a colour ramp over one particle's life | one hue family; a colour change lasts one key (CO1) |
| Lifeless | flat curves, constant everything | curve families, hidden birth and death (U2) |
| No beat, washout | a slow glow that lingers | front-loaded energy (TM1) |
| Frozen or skipped frames | broken flipbook fps | 16-64 fps OneShot (U10.5, G13) |
| A thin line across the screen | a flat card seen edge-on | twin, trio or tilt (U11) |
| Noise instead of a symbol | spinning symbols, random-rotated directional sprites | symbols and glints upright; +-20 deg on directional sheets |
| The ink vanishes in the game | a baked rim too thin for the distance | a twin below Size 1.0 (`properties.md` 6) |
