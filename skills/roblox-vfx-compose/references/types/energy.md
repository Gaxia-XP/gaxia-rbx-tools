# Effect types: Energy: slash, charge, beam, trail, lightning, rays, projectile, orb

Generated from the starter cards (`templates/<type>/<variant>.json`, the lint-clean values) and the props study's chapter notes. Key notation and column meanings: `types.md`. The card is the source of truth: copy the card, never these tables.

Attachment tags follow the Studio orientation read of 2026-09-29 (`placement.md` 3 and 11): a pro card's identity attachment is measured [M Studio]; a Candy card's identity is the same rule taken as [Choice]; "contradicted" marks a card value the read disproved (fix it in your copy). Chapter notes below that still say "[needs Studio read]" about an attachment's axes are superseded by that read; open engine questions are in `studio-checks.md`.

## Contents

- [`energy.slash`: Slash and crescent](#energy-slash-slash-and-crescent)
- [`energy.charge`: Charge and hold](#energy-charge-charge-and-hold)
- [`energy.beam`: Beam (column, tether, ring)](#energy-beam-beam-column-tether-ring)
- [`energy.trail`: Trail](#energy-trail-trail)
- [`energy.lightning`: Lightning (crackle and strike)](#energy-lightning-lightning-crackle-and-strike)
- [`energy.ray_flare`: Rays and flares](#energy-ray-flare-rays-and-flares)
- [`energy.projectile`: Projectile: cast, muzzle, travel, impact](#energy-projectile-projectile-cast-muzzle-travel-impact)
- [`energy.orb`: Energy orb](#energy-orb-energy-orb)

## `energy.slash`: Slash and crescent

Props chapter 2.7. Cards: `energy.slash/pro.json` (PASS), `energy.slash/candy.json` (PASS).

Stack, placement diagram and timeline: shared with `burst.slashhit`, see [burst.slashhit](bursts.md#burst-slashhit-slash-and-crescent).

#### Card `templates/energy.slash/pro.json`: pro, 8 layers, PASS

- **Use:** slash / crescent. Job feedback, class feedback, kind burst, focal `CrescentHero`, viewers all, reduced motion hero_only.
- **Anchor:** part `SlashHost`; the attacker's chest, -Z along the swing [I]. Camera `booth_wide`.
- **Host `SlashHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the attacker's chest, -Z along the swing [I].
- **Part `BladeRod`:** Part, size (1.37, 13.631, 1.37); centred on SlashHost, long axis (Y) along the slash chord [I]; welded to SlashHost.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| SlashCentre | SlashHost | (0, 0, 0.128) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Hit | SlashHost | (0, 0, -4.539) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (0, 180, 0), faces back at the swing: placement.md 11 |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CrescentBody | crescent body | SlashCentre | VPerp Top | EC 2 | 0.185 | v 0.002 sp 0,0 Box Volume Inward | 12.2 const (constant) | 0 const (constant) | #59429E | -2 / 15 | 0.1 | 166 / 0 | kit.ribbon_swoosh 4x4 OneShot |
| CrescentDark | dark crescent card (ink copy | SlashCentre | VPerp Top | EC 2 | 0.05..0.185 | v 0.002 sp 0,0 Box Volume Inward | 14 const (constant) | 0 const (constant) | #0B0820 | -2 / 15 | 0.9 | 155 / 0 | kit.ribbon_swoosh 4x4 OneShot |
| CrescentHero | hero crescent (the bright ca | SlashCentre | VPerp Top | EC 2 | 0.185 | v 0.002 sp 0,0 Box Volume Inward | 20 const sq -0.35 const (constant) | 0 const (constant) | #1E319E/#59429E | 0 / 15 | 1 | 166 / 310 | kit.ribbon_swoosh 4x4 OneShot |
| CutLine | cut line | Hit | VPerp Front | EC 10 +100 ms | 0.4 | v 0.001 sp 3,3 locked | 6 const sq 0>2.1 (constant) | 1>0@0.1>0 (fade-in hold) | #FFFFFF | 1 / 5 | 1 | 88..92 / 0 | kit.ribbon_swoosh 4x4 OneShot |
| SpecsRight | specs right | Hit | VPar Right | EC 10 +100 ms | 0.4 | v 10 sp 5,0 a (0,0,-10) locked | 0>2.67 (linear grow) | 1>0@0.499>1 (triangle) | #FFFFFF | 1 / 5 | 1 | 85..95 / 0 | kit.sugar_streak |
| SpecsLeft | specs left (mirror) | Hit | VPar Left | EC 10 +100 ms | 0.4 | v 10 sp 5,0 a (0,0,-10) locked | 0>2.67 (linear grow) | 1>0@0.499>1 (triangle) | #FFFFFF | 1 / 5 | 1 | 85..95 / 0 | kit.sugar_streak |
| Sparks | sparks | Hit | VPar Back | EC 25 | 0.5..1 | v 25 sp 100,100 D 5 a (10,-10,0) locked | 0.875±0.875>0 sq 0.188±1>-0.488±1 (linear shrink) | 1>0@0.25>1 (early-peak triangle) | #FFFFFF | 1 / 10 | 2 | -90 / 0 | kit.sugar_streak |
| DelayedGlints | delayed glints (optional tai | BladeRod | FC Front | EC 12 | 0.17..0.9 | v 89.518 sp 360,360 D 22 Box Volume InAndOut | 0>0.358@0.4>2.732@0.501>0.358@0.6>0 (custom, nearest mid pop) | 0 const (constant) | #C15EFF | 1 / 6 | 0.323 | 90 / -11..11 | kit.needle_twinkle 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** CrescentBody Emit(2), CrescentDark Emit(2), CrescentHero Emit(2), Sparks Emit(25), DelayedGlints Emit(12); **100 ms** CutLine Emit(10), SpecsRight Emit(10), SpecsLeft Emit(10); cleanup 1100 ms.
- **Budget:** all 8 layers, 73 burst + 0 live.
- **Scale:** reference 40 studs (the largest drawn layer: CrescentHero at 40 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E4, E5, E7, E9, E13, E17, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SpecsRight` G13: G13: the kit's kit.sugar_streak is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout 
  - `SpecsLeft` G13: G13: the kit's kit.sugar_streak is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout 

#### Card `templates/energy.slash/candy.json`: candy, 4 layers, PASS

- **Use:** altar dice spin-up swoosh (ROLL-SPEC spin-up 0-300 ms to 540 deg/s); no hit, so no cut line. Job feedback, class feedback, kind burst, focal `SwooshBody`, viewers all, reduced motion hero_only, tiers Common, Rare, Epic, Legendary, Mythic.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| DiceCentre | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SwooshUnderCopy | swoosh under-copy | DiceCentre | FC Top | EC 1 | 0.3 | v 0.002 sp 0,0 locked | 3.9 const (constant) | 1>0.35@0.1>0.35@0.75>1 (custom, nearest plateau) | #231C57 | 0 / 1 | -0.2 | 155 / 0 | kit.ribbon_swoosh 4x4 OneShot |
| SwooshBody | swoosh body | DiceCentre | FC Top | EC 1 | 0.3 | v 0.002 sp 0,0 locked | 3.4 const (constant) | 0>0@0.1>0@0.75>1 (hold then cut) | #B07CFF | 0.3 / 3 | 0 | 166 / 0 | kit.ribbon_swoosh 4x4 OneShot |
| SugarSpecks | sugar specks | DiceCentre | VPar Top | EC 8 | 0.38..0.58 | v 53.28 sp 100,100 D 11.1 a (0,-10,0) | 0>0@0.167>0.35@0.25>0 sq 0.5>0.5@0.167>0 (custom, nearest mid pop) | 1>1@0.157>0@0.167>0 (custom, nearest fade-in hold) | #E4DBFF | 0.3 / 2 | 0.5 | -90 / 0 | kit.candy_star |
| Glints | glints (Epic 2, Legendary 4- | DiceCentre | FC Top | EC 2 | 0.38..0.53 | v 89.5 sp 360,360 D 22 | 0>0@0.176>0.158@0.505>0.95@0.588>0.158@0.67>0 (custom, nearest mid pop) | 1>1@0.166>0@0.176>0 (custom, nearest fade-in hold) | #B07CFF | 0.3 / 3 | 1 | -15..15 / 0 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** SwooshUnderCopy Emit(1), SwooshBody Emit(1), SugarSpecks Emit(8), Glints Emit(2); cleanup 750 ms.
- **Budget:** Common 2 layers, 6 burst + 0 live / cap 12 pass; Rare 2 layers, 8 burst + 0 live / cap 20 pass; Epic 3 layers, 12 burst + 0 live / cap 60 pass; Legendary 3 layers, 17 burst + 0 live / cap 150 pass; Mythic 3 layers, 21 burst + 0 live / cap 250 pass.
- **Scale:** reference 7.8 studs (the largest drawn layer: SwooshUnderCopy at 7.8 studs (2 x peak Size, beam width or mesh s).
- **Unknowns:** E1, E2, E5, E9, E11, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SwooshUnderCopy` U7: re-derived from the measured library pairs: the dark card is 1.15x (Ball) to 1.17x (Slash VFX) the colour card, not 1.09x; Rotation 155 agai
  - `SwooshUnderCopy` U0.2: a fade in and out (U2.3)
  - `SwooshUnderCopy` U7.3: a Candy twin peaks at opacity 0.5-0.8 in ink, the hue's darkest shade or grape (PLAYBOOK L3 wins over PROPS U7.3 (opacity 0.2-0.5): every tw
  - `SwooshUnderCopy` U4.5: the Candy Common cap; the higher tiers keep their own caps
  - `SwooshUnderCopy` U4.5: the Candy Rare cap; the higher tiers keep their own caps
  - `SwooshUnderCopy` waiver U2.3-birth: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - `SwooshUnderCopy` waiver U2.3-death: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - `SwooshBody` U6.6: the swoosh body carries the tier colour; Glints keep the additive slot
  - `SwooshBody` U0.2: a fade in and out (U2.3)
  - `SwooshBody` U4.5: the Candy Common cap; the higher tiers keep their own caps
  - `SwooshBody` TM1: no fade-in on the hero: a fade hides the pin (the seed frame, or the small first frame) and the first frame seen is already large
  - `SwooshBody` waiver U2.3-birth: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - `SwooshBody` waiver U2.3-death: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - `SugarSpecks` U2.3: born at full size; a 10% grow-in hides the birth
  - ... 11 more in the card
- **Per tier:** `SwooshUnderCopy` Color: Common #0B0820, Rare #0B0820, Epic #231C57, Legendary #5A3300, Mythic #231C57; `SwooshUnderCopy` Size: Common 2.5 const, Rare 3.75 const; `SwooshBody` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6; `SwooshBody` Size: Common 2.5 const; `SugarSpecks` EmitCount: Common 4, Rare 6, Epic 8, Legendary 10, Mythic 12; `Glints` Color: Epic #B07CFF, Legendary #FF9F1C>#FFC93C>#FFE98A, Mythic #FF7AB6; `Glints` EmitCount: Epic 2, Legendary 5, Mythic 7.

## `energy.charge`: Charge and hold

Props chapter 2.14. Cards: `energy.charge/pro.json` (PASS), `energy.charge/candy.json` (PASS).

Stack, placement diagram and timeline: shared with `body.hold`, see [body.hold](body.md#body-hold-charge-and-hold).

#### Card `templates/energy.charge/pro.json`: pro, 6 layers, PASS

- **Use:** charge-up / converging wind-up. Job reward, class reward, kind loop, focal `CollapseRing`, viewers all, reduced motion hero_only.
- **Anchor:** character `character.Torso`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `Torso`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Chest | Torso | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ShrinkingStrands | shrinking strands | Chest | FC Top | loop Rate 63 | 0.125..0.25 | v 0 sp 0,0 locked | 3.438>0 (linear shrink) | 1>0@0.5>1 (triangle) | #FFFFFF | 1 / 10 | 2 | -36..360 / 0 | kit.sugar_dot |
| ShrinkingWind | shrinking wind | Chest | FC Top | loop Rate 15 | 0.4..0.6 | v 0.001 sp -360,360 D 4 locked | 4.813>2.562@0.219>1.375@0.421>0.687@0.553>0.313@0.705>0 (early flicker) | 1>0.769±0.019@0.272>1 (early-peak triangle) | #FFFFFF | 1 / 10 | -1 | -360..360 / -35..35 | kit.x.swirl_ring |
| Core | core | Chest | FC Top | loop Rate 25 | 0.25..0.5 | v 0 sp 0,0 locked | 0.5±0.125>0.5±0.125 sq -1>1 (constant) | 1>0@0.5>1 (triangle) | #FFFFFF | 1 / 1 | 1 | 0 / 0 | kit.candy_star |
| CoreSparks | core sparks | Chest | FC Top | loop Rate 50 | 0.25..0.5 | v 0.5..1 sp -360,630 | 0.35>0 (linear shrink) | 0 const (constant) | #FFFFFF | 1 / 10 | 4 | 0 / 0 | kit.sugar_streak |
| ReleaseSparkle | release sparkle | Chest | FC Top | EC 20 +500 ms | 1..1.5 | v 13 sp -360,360 D 7 | 0>0.313±0.313@0.256>0 (early pop) | 0 const (constant) | #FFFFFF | 0.6 / 5 | 2 | -360..360 / -300..300 | kit.candy_star |
| CollapseRing | collapse ring (end of charge | Chest | VPerp Front | EC 10 +100 ms | 1 | v 0.001 sp 0,0 locked | 5.485>2.087 (partial shrink) | 1>0@0.499>1 (triangle) | #62FF7A | 1 / 10 | 0 | 0 / 500 | kit.x.swirl_ring |

- **Firing:** switch-off first (U10.2); **0 ms** ShrinkingStrands Enabled = true (loop, Rate 63), ShrinkingWind Enabled = true (loop, Rate 15), Core Enabled = true (loop, Rate 25), CoreSparks Enabled = true (loop, Rate 50); **100 ms** CollapseRing Emit(10); **500 ms** ReleaseSparkle Emit(20); cleanup 2100 ms; loop {"layers": ["ShrinkingStrands", "ShrinkingWind", "Core", "CoreSparks"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 700 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 6 layers, 30 burst + 62.2 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, CollapseRing, draws 10.97 studs).
- **Unknowns:** E1, E5, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `ShrinkingWind` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `CollapseRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a

#### Card `templates/energy.charge/candy.json`: candy, 2 layers, PASS

- **Use:** tease stage before the reveal: Epic 300 ms, Legendary 600 ms, Mythic 800 ms; none for Common/Rare. Job anticipation (the tease before R), class reward, kind burst, focal `TeaseStrands`, viewers all, reduced motion hero_only, tiers Epic, Legendary, Mythic.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| DiceCentre | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| TeaseStrands | tease strands | DiceCentre | FC Top | spurt Rate 40 x 0.2 s +150 ms | 0.15..0.25 | v 0 sp 0,0 locked | 3.2>0 (linear shrink) | 1>0@0.5>1 (triangle) | #E4DBFF | 0.3 / 3 | 1 | -36..360 / 0 | kit.sugar_streak |
| CollapseRing | collapse ring (Legendary, My | DiceCentre | FC Top | EC 1 | 0.6 | v 0.001 sp 0,0 | 4>1.2 (partial shrink) | 1>0.2@0.3>0.2@0.8>1 (plateau) | #FF9F1C | 0.3 / 2 | -0.5 | 0 / 300 | kit.x.swirl_ring |

- **Firing:** switch-off first (U10.2); **0 ms** CollapseRing Emit(1); **150 ms** TeaseStrands Rate 40 for EmitDuration 0.2 s after EmitDelay 0.15 s (FxPlayer; times from R - 600 ms); cleanup 700 ms.
- **Budget:** Epic 1 layers, 0 burst + 2 live / cap 60 pass; Legendary 2 layers, 1 burst + 8 live / cap 150 pass; Mythic 2 layers, 1 burst + 10 live / cap 250 pass.
- **Scale:** reference 8 studs (the largest drawn layer: CollapseRing at 8 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E11 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `TeaseStrands` U6.6: strands carry the tint; only glints and cores run LE 0.5-1
  - `TeaseStrands` G13: a strand is the kit's streak (a line drawn along X, no lit side); the spokes take their angle from Rotation
  - `TeaseStrands` TM4: the strands fill the second half of the lead and stop at R - Lifetime max, so the last strand dies on R
  - `CollapseRing` U6.6: a colour-carrying ring, not a glint or core
  - `CollapseRing` TM4: the ring collapses over the whole lead and closes on R: 0.6 s, Mythic 0.8 s
  - `CollapseRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - variant waiver U1.4: the collapse ring lives exactly the lead (0.6 s, Mythic 0.8 s) so it closes on R (TM4); a ring's own band would run past R
- **Per tier:** `TeaseStrands` Lifetime: Epic [0.15, 0.2]; `TeaseStrands` EmitDelay: Epic 0.06, Mythic 0.25; `TeaseStrands` EmitDuration: Epic 0.05, Mythic 0.3; `CollapseRing` Color: Legendary #FF9F1C, Mythic #FF7AB6; `CollapseRing` Lifetime: Legendary [0.6, 0.6], Mythic [0.8, 0.8].

## `energy.beam`: Beam (column, tether, ring)

Props chapter 2.15. Cards: `energy.beam/pro.json` (PASS), `energy.beam/pro_ring.json` (PASS), `energy.beam/candy.json` (WAIVED), `energy.beam/pro_crescent.json` (PASS), `energy.beam/pro_crescent_timed.json` (PASS).

**Stack** 2–5 beams on one attachment pair, whose widths span ≥ 2×:
- an LE 0 alpha **body** (Br ≤ 2.5) at Z 0–0.1;
- LE 1 **strands** at Z +0.1 to +0.3;
- optional **end-cap** sprites (Z 0.3).

**Placement.**

```
A0 *=======================================* A1      straight: CurveSize 0, Segments 10
   distance median 6.4 (1.25 H)                     ends hidden by T 1 -> 0 @0.01 ... 0 @0.99 -> 1, or cap puffs

ring from two beams on one pair (RNG-Aura-01 ground circle):
        .-~~~~~-.          CurveSize0 = -5, CurveSize1 = +5  (half A)
   R0 *           * R1     CurveSize0 = +5, CurveSize1 = -5  (half B)
        '-.....-'          |CurveSize| = 0.67 x distance 7.5 = a semicircle each
```

- **The control points.** P1 = P0 + A0.WorldAxis × CurveSize0, where WorldAxis is the attachment's Axis (X) in world space [E]. P2 = P3 − A1.WorldAxis × CurveSize1 [E?] (E19): that minus sign is why opposite signs make a C-arc when both Axes point the same way. Beam shape therefore depends on attachment **orientation**, which the catalog does not store; the Studio read measured it (`placement.md` 3), and every attachment table below carries the read's tag.
- **The sign rule, per set** [M][I]:
  - RNG-Aura ground circle (`pro_ring`): −5 / +5 and +5 / −5 on one pair, both Axes +X: two C halves.
  - Slash VFX set 1 (`pro_crescent`): the same sign on both ends (+9.136 / +9.136 or −9.136 / −9.136). With parallel Axes that is an S; the recipe turns the far attachment 180° (Axis −X) so each beam is one arc [I]. The pair is mirrored by running two beams Left → Right and two Right → Left.
  - Slash VFX set 2 (`pro_crescent_timed`): opposite signs of unequal size (−9.831 / +8.427, −9.129 / +9.831) with parallel Axes: a lopsided C [I].
  - The far ends of all three sets are inferred from the catalog distance and tagged [I].
- **Common settings** [M]:
  - TextureMode Stretch on 100%;
  - TextureSpeed 1.5 [1–2];
  - FaceCamera true on 86% (false for ground rings and flat arcs);
  - Width0 2.8, Width1 2 (medians).
- **A swing beam** (set 2 only) is switched by a script with staggered EndDelay 0.08 / 0.08 / 0.15 / 0.2 / 0.25 s. The top-Z strand (ArcThinBright, Z 2) ends last [M][PLAYBOOK 3.6]. Set 1 has no delays: it is on for as long as its host exists [M]. What EndDelay does is read from its name; the library script is not in the catalog [I].

**Timeline.**

Columns and auras: continuous (Enabled). Swing beams: on for 80–250 ms, with ≥ 3 different end times.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** Waterfall-01: 4 beams at widths 3.5 / 3 / 2.5 / 1.5 between Start (0, 0, 0) and End (0, −6.25, 0), plus end caps [M]. RNG ground circle: 2 beams. Slash VFX: set 1 (4 beams) or set 2 (5 beams).
- **Candy (the altar glow ring under the dice)** [Choice]:
  - two half-ring beams of width 0.8 (0.125 × the 6.4 diameter; the library uses 1.0 ×), scrolling at 0.5/s;
  - highlight halves for Legendary and Mythic;
  - Transparency tweened 1 → 0.3 over 200 ms at the reel start;
  - the ring halves set to LE 0.3 (section 5 fix);
  - no pillar beams;
  - the ring plane follows the attachments' axes (the measured pro ring: two identity ends, opposite signs, FaceCamera false, `placement.md` 3 [M Studio]).

#### Card `templates/energy.beam/pro.json`: pro, 5 layers, PASS

- **Use:** beam (column / tether / ring). Job feedback, class feedback, kind loop, focal `EndCaps`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the beam start. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the beam start.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Start | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| End | Host | (0, -6.25, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| EndCaps | end caps (one per attachment | Start,End | FC Front | loop Rate 10 x1 copies | 1.1 | v 1 sp 0,360 | 1 const (constant) | 1>0@0.499>1 (triangle) | #FFFFFF | 0 / 5 | 0 | -360..360 / 0 | kit.sugar_puff 4x4 OneShot |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| Body | body (alpha, hue) | Start > End ([M] End) | W 2.5>2.5, Curve 0/0, Seg 10, FaceCam True | Stretch len 0.5 speed 1.5 | 1>0@0.011>0@0.991>1 | #1097FF>#1097FF | 0 / 2 | 0.1 | loop | kit.strand_strip U |
| Glow | glow (additive, widest) | Start > End ([M] End) | W 3.5>3.5, Curve 0/0, Seg 10, FaceCam True | Stretch len 0.5 speed 1.5 | 1>0@0.011>0@0.991>1 | #FFFFFF>#FFFFFF | 1 / 1 | 0.3 | loop | kit.strand_strip U |
| Mid | mid (alpha, white) | Start > End ([M] End) | W 3>3, Curve 0/0, Seg 10, FaceCam True | Stretch len 0.5 speed 1.5 | 1>0@0.011>0@0.991>1 | #FFFFFF>#FFFFFF | 0 / 2 | 0 | loop | kit.strand_strip U |
| Core | core (additive, narrow) | Start > End ([M] End) | W 1.5>1.5, Curve 0/0, Seg 10, FaceCam True | Stretch len 0.5 speed 1.5 | 1>0@0.011>0@0.991>1 | #FFFFFF>#FFFFFF | 1 / 1 | 0.3 | loop | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** Body Enabled = true (loop), Glow Enabled = true (loop), Mid Enabled = true (loop), Core Enabled = true (loop), EndCaps Enabled = true (loop, Rate 10); cleanup on stop + 1200 ms; loop {"layers": ["Body", "Glow", "Mid", "Core", "EndCaps"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1200 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 1 layers, 0 burst + 22 live.
- **Scale:** reference 3.5 studs (the largest drawn layer: Glow at 3.5 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E6, E9, E13, E18, Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `EndCaps` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `EndCaps` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N

#### Card `templates/energy.beam/pro_ring.json`: pro, 2 layers, PASS

- **Use:** beam (column / tether / ring). Job feedback, class feedback, kind loop, focal `RingHalfA`, viewers all, reduced motion hero_only.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| R0 | HumanoidRootPart | (0, -2.5, -3.751) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| R1 | HumanoidRootPart | (0, -2.5, 3.749) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| RingHalfA | ring half A | R0 > R1 ([I] R0 + (0, 0, 7.5) fro) | W 7.5>7.5, Curve -5/5, Seg 50, FaceCam False | Stretch len 1 speed 1 | 0.5 const | #D174FF>#D174FF | 1 / 5 | 0 | loop | kit.strand_strip U |
| RingHalfB | ring half B | R0 > R1 ([I] R0 + (0, 0, 7.5) fro) | W 7.5>7.5, Curve 5/-5, Seg 50, FaceCam False | Stretch len 1 speed 1 | 0.5 const | #D174FF>#D174FF | 1 / 5 | 0 | loop | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** RingHalfA Enabled = true (loop), RingHalfB Enabled = true (loop); cleanup on stop + 100 ms; loop {"layers": ["RingHalfA", "RingHalfB"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 0 layers, 0 burst + 0 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, RingHalfA, draws 7.5 studs).
- **Unknowns:** E19, Q2 (studio-checks.md).

#### Card `templates/energy.beam/candy.json`: candy, 4 layers, WAIVED (waivers U11)

- **Use:** altar glow ring d 6.4 (ROLL-SPEC) under the dice, tier-tinted. Job feedback, class feedback, kind loop, focal `RingHalfA`, viewers all, reduced motion hero_only, tiers Common, Rare, Epic, Legendary, Mythic.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| R0 | FxHost | (-3.2, -3, 0) | (0, 0, 1) / (0, 1, 0) | [I from U9.3] Axis +Z (perpendicular to R0->R1, in the ring plane) so CurveSize +-4.27 bul |
| R1 | FxHost | (3.2, -3, 0) | (0, 0, 1) / (0, 1, 0) | [I from U9.3] as R0 |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| RingHalfA | ring half A | R0 > R1 ([Choice]) | W 0.8>0.8, Curve -4.27/4.27, Seg 50, FaceCam False | Stretch len 1 speed 0.5 | 0.3 const | #B07CFF>#B07CFF | 0.3 / 2 | 0 | loop | kit.strand_strip U |
| RingHalfB | ring half B | R0 > R1 ([Choice]) | W 0.8>0.8, Curve 4.27/-4.27, Seg 50, FaceCam False | Stretch len 1 speed 0.5 | 0.3 const | #B07CFF>#B07CFF | 0.3 / 2 | 0 | loop | kit.strand_strip U |
| HighlightHalfA | highlight halves (Legendary, | R0 > R1 ([Choice]) | W 0.3>0.3, Curve -4.27/4.27, Seg 50, FaceCam False | Stretch len 1 speed 0.8 | 0.2 const | #FFFFFF>#FFFFFF | 0.3 / 1 | 0.1 | loop | kit.strand_strip U |
| HighlightHalfB | highlight halves (Legendary, | R0 > R1 ([Choice]) | W 0.3>0.3, Curve 4.27/-4.27, Seg 50, FaceCam False | Stretch len 1 speed 0.8 | 0.2 const | #FFFFFF>#FFFFFF | 0.3 / 1 | 0.1 | loop | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** RingHalfA Enabled = true (loop), RingHalfB Enabled = true (loop), HighlightHalfA Enabled = true (loop), HighlightHalfB Enabled = true (loop); cleanup on stop + 100 ms; loop {"layers": ["RingHalfA", "RingHalfB", "HighlightHalfA", "HighlightHalfB"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Common 1 layers, 0 burst + 0 live / cap 60 pass; Rare 1 layers, 0 burst + 0 live / cap 60 pass; Epic 1 layers, 0 burst + 0 live / cap 60 pass; Legendary 2 layers, 0 burst + 0 live / cap 60 pass; Mythic 2 layers, 0 burst + 0 live / cap 60 pass.
- **Scale:** reference 0.8 studs (the largest drawn layer: RingHalfA at 0.8 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E11, E19, Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `RingHalfB` R3: the two halves of one ring around the beam (front and back half at their own Z); R3, U1.1 and U12.2 weigh it with its base as one element
  - `HighlightHalfA` U6.6: Candy in a bright scene: LightEmission <= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7
  - `HighlightHalfB` R3: the two halves of one ring around the beam (front and back half at their own Z); R3, U1.1 and U12.2 weigh it with its base as one element
  - `HighlightHalfB` U6.6: Candy in a bright scene: LightEmission <= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7
  - variant waiver U11: the ring halves wrap the beam horizontally and are seen 2.1 deg from CameraRoll (< 25): a band across the beam by design (front and back hal
  - variant waiver U11: the ring halves wrap the beam horizontally and are seen 2.1 deg from CameraRoll (< 25): a band across the beam by design (front and back hal
  - variant waiver U11: the ring halves wrap the beam horizontally and are seen 2.1 deg from CameraRoll (< 25): a band across the beam by design (front and back hal
  - variant waiver U11: the ring halves wrap the beam horizontally and are seen 2.1 deg from CameraRoll (< 25): a band across the beam by design (front and back hal
- **Per tier:** `RingHalfA` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6; `RingHalfB` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6.

#### Card `templates/energy.beam/pro_crescent.json`: pro, 4 layers, PASS

- **Use:** the library's beam crescent: set 1 of Slash VFX (no timing attributes). Job feedback, class feedback, kind loop, focal `Crescent1`, viewers all, reduced motion hero_only.
- **Anchor:** part `Slash`; the blade-shaped host at the swing; long axis (Y) along the slash chord [I]. Camera `booth_wide`.
- **Host `Slash`:** Part, size (1.37, 13.631, 1.37), Transparency 1, facing anchor; the blade-shaped host at the swing; long axis (Y) along the slash chord [I].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Left | Slash | (0, 6.804, 0) | (1, 0, 0) / (0, 1, 0) | contradicted: card Axis +X; measured (0, 90, 0), Axis (0, 0, -1): placement.md 11 |
| Right | Slash | (0, -6.804, 0) | (-1, 0, 0) / (0, 1, 0) | contradicted: card Axis -X; measured (0, -90, 0), Axis (0, 0, +1): placement.md 11 |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| Crescent1 | crescent strip | Left > Right ([I] Left - (0, 13.608, 0) | W 9.707>0, Curve 9.136/9.136, Seg 18, FaceCam True | Stretch len 0.5 speed 1.2 | 1>1@0.198>0.931@0.35>0.631@0.448>0@0.499>0 | #C15EFF>#C15EFF | 0 / 10 | 0 | loop | kit.strand_strip U |
| Crescent2 | crescent strip | Right > Left ([I] the chord = the host) | W 9.707>0, Curve -9.136/-9.136, Seg 18, FaceCam True | Stretch len 0.5 speed 1.2 | 1>1@0.199>0.931@0.35>0.619@0.448>0@0.5>0 | #C15EFF>#C15EFF | 0 / 10 | 0 | loop | kit.strand_strip U |
| CrescentDeep1 | crescent strip | Left > Right ([I] Left - (0, 13.608, 0) | W 8.565>0, Curve 9.136/9.136, Seg 18, FaceCam True | Stretch len 0.5 speed 1.2 | 1>1@0.198>0.931@0.35>0.631@0.448>0@0.499>0 | #8119FF>#8119FF | 0 / 10 | -0.01 | loop | kit.strand_strip U |
| CrescentDeep2 | crescent strip | Right > Left ([I] the chord = the host) | W 8.565>0, Curve -9.136/-9.136, Seg 18, FaceCam True | Stretch len 0.5 speed 1.2 | 1>1@0.199>0.931@0.35>0.619@0.448>0@0.5>1 | #8119FF>#8119FF | 0 / 10 | -0.01 | loop | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** Crescent1 Enabled = true (loop), Crescent2 Enabled = true (loop), CrescentDeep1 Enabled = true (loop), CrescentDeep2 Enabled = true (loop); cleanup on stop + 100 ms; loop {"layers": ["Crescent1", "Crescent2", "CrescentDeep1", "CrescentDeep2"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 0 layers, 0 burst + 0 live.
- **Scale:** reference 9.707 studs (the largest drawn layer: Crescent1 at 9.707 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E6, E19, Q2 (studio-checks.md).
- **Placement notes:** Set 1 of: Beams/Beam1-4, distance 13.608, CurveSize +-9.136 on both ends (same sign per beam), Segments 18, W 9.707 or 8.565 -> 0; no EndDelay

#### Card `templates/energy.beam/pro_crescent_timed.json`: pro, 5 layers, PASS

- **Use:** set 2 of Slash VFX: the only script-timed beams in the library (EndDelay 0.08-0.25). Job feedback, class feedback, kind loop, focal `ArcThin`, viewers all, reduced motion hero_only.
- **Anchor:** part `Slash`; the blade-shaped host at the swing; long axis (Y) along the slash chord [I]. Camera `booth_wide`.
- **Host `Slash`:** Part, size (1.37, 13.631, 1.37), Transparency 1, facing anchor; the blade-shaped host at the swing; long axis (Y) along the slash chord [I].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Attach_1A | Slash | (7.301, 7.022, 8.338) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (0, -90, 0), Axis (0, 0, +1): placement.md 11 |
| Attach_0A | Slash | (7.301, -7.023, 8.338) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (0, -90, 0), Axis (0, 0, +1): placement.md 11 |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| ArcThin | timed arc strip | Attach_0A > Attach_1A ([M] Attach_1A) | W 0.702>4.213, Curve -9.831/8.427, Seg 50, FaceCam True | Stretch len 1 speed 0 | 0 const | #C15EFF>#C15EFF | 0 / 0 | -0.1 | window on 0-0.15 s | kit.strand_strip U |
| ArcThinBright | timed arc strip | Attach_0A > Attach_1A ([M] Attach_1A) | W 0.702>4.213, Curve -9.831/8.427, Seg 50, FaceCam True | Stretch len 1 speed 0 | 0 const | #C15EFF>#C15EFF | 0 / 5 | 2 | window on 0-0.25 s | kit.strand_strip U |
| ArcWide | timed arc strip | Attach_1A > Attach_0A ([I] Attach_1A - (0, 14.0) | W 2.809>4.213, Curve -9.129/9.831, Seg 50, FaceCam True | Stretch len 1 speed 0 | 1>1@0.025>0@0.066>0@0.935>1@0.953>1 | #C15EFF>#C15EFF | 0 / 1 | -0.01 | window on 0-0.2 s | kit.strand_strip U |
| ArcWideFront | timed arc strip | Attach_0A > Attach_1A ([M] Attach_1A) | W 2.809>4.213, Curve -9.129/9.831, Seg 50, FaceCam True | Stretch len 1 speed 0 | 0 const | #C15EFF>#C15EFF | 0 / 0 | 1 | window on 0-0.08 s | kit.strand_strip U |
| ArcWideTop | timed arc strip | Attach_0A > Attach_1A ([M] Attach_1A) | W 2.809>4.213, Curve -9.129/9.831, Seg 50, FaceCam True | Stretch len 1 speed 0 | 0 const | #C15EFF>#C15EFF | 0 / 1 | 1.1 | window on 0-0.08 s | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** ArcThin Enabled = true (Width0/Width1 as set), ArcThinBright Enabled = true (Width0/Width1 as set), ArcWide Enabled = true (Width0/Width1 as set), ArcWideFront Enabled = true (Width0/Width1 as set), ArcWideTop Enabled = true (Width0/Width1 as set); **80 ms** ArcWideFront Enabled = false (EndDelay 0.08 s) [I: the attribute names say so; the library script is not in the catalog], ArcWideTop Enabled = false (EndDelay 0.08 s) [I: the attribute names say so; the library script is not in the catalog]; **150 ms** ArcThin Enabled = false (EndDelay 0.15 s) [I: the attribute names say so; the library script is not in the catalog]; **200 ms** ArcWide Enabled = false (EndDelay 0.2 s) [I: the attribute names say so; the library script is not in the catalog]; **250 ms** ArcThinBright Enabled = false (EndDelay 0.25 s) [I: the attribute names say so; the library script is not in the catalog]; cleanup 350 ms.
- **Budget:** all 0 layers, 0 burst + 0 live.
- **Scale:** reference 4.213 studs (the largest drawn layer: ArcThin at 4.213 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E19, Q2 (studio-checks.md).
- **Placement notes:** Set 2 of: Attach_1A beams, distance 14.045, asymmetric CurveSize -9.831 / +8.427 (or -9.129 / +9.831), Segments 50, W 0.702 or 2.809 -> 4.213; the only library beams with EndDelay (0.08-0.25) and StartDelay 0 attributes

## `energy.trail`: Trail

Props chapter 2.16. Cards: `energy.trail/pro.json` (PASS), `energy.trail/candy.json` (PASS).

**Stack** One trail per pair of attachments (base and tip). The library holds only 4 trails [M].:


**Placement.**

[M]:
- **Attachments.** T0 at the blade base or projectile head, T1 at the tip, 2.8–5.2 studs from T0. The catalog gives the distance only: the recipe centres the pair on the host along Y, T0 (0, −2.582, 0) and T1 (0, 2.582, 0) for the 5.163 Slash VFX trail [I].
- **Life.** 0.1–0.25 s (0.7 on the Slash VFX big swing).
- **WidthScale** does the shaping. The comet bulge is 0 → 0.19 @0.04 → 1 @0.16 → 0.29 @0.28 → 0.13 @0.42 → 0 (Projectile); the swing uses 1 → 0.
- **Colour** fades to the darkest shade or to black; there is no ZOffset [E?].
- **Enabled only for the swing window,** never left on while idle.

**Timeline.**

Enabled at the swing start, disabled at its end; the last segment fades within Lifetime.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** A 0.25 s swing trail, WidthScale 1 → 0, hue → black, Br 4.5.
- **Candy (spin-up)** [Choice]:
  - two corner trails on opposite dice corners, Enabled 0–300 ms of the spin-up (Rare and above);
  - tier hue → tier dark;
  - FaceCamera, LE 0.4, Br 2.

#### Card `templates/energy.trail/pro.json`: pro, 1 layers, PASS

- **Use:** trail (swing / projectile). Job feedback, class feedback, kind loop, focal `SwingTrail`, viewers all, reduced motion hero_only.
- **Anchor:** part `Mover`; the moving blade or projectile (unanchored, welded to it). Camera `booth_wide`.
- **Host `Mover`:** Part, size (0.5, 0.5, 0.5), Transparency 1, facing anchor; the moving blade or projectile (unanchored, welded to it).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| T0 | Mover | (0, -2.582, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| T1 | Mover | (0, 2.582, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| SwingTrail | swing trail | T0 > T1 ([I] T0 + (0, 5.163, 0)) | Life 0.25, WidthScale 0>0.188@0.044>1@0.164>0.287@0.285>0.131@0.421>0, MinLength 0.1, FaceCam True | Stretch len 1 speed 1 | 0 const | #C15EFF>#0B0820 | 0 / 4.5 | 0 | window | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** SwingTrail Enabled = true (loop); cleanup on stop + 350 ms; loop {"layers": ["SwingTrail"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 350 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 0 layers, 0 burst + 0 live.
- **Scale:** reference 5.164 studs (the rig band T0-T1 (the blade length)).
- **Unknowns:** Q2 (studio-checks.md).

#### Card `templates/energy.trail/candy.json`: candy, 2 layers, PASS

- **Use:** two trails on opposite dice corners during the spin-up. Job feedback, class feedback, kind loop, focal `CornerTrailA`, viewers all, reduced motion hero_only, tiers Rare, Epic, Legendary, Mythic.
- **Anchor:** follow `altar.dice`; the dice; the trails ride its corners while it spins. Camera `CameraRoll`.
- **Host `Dice`:** Part, size (5, 5, 5), facing anchor; the dice; the trails ride its corners while it spins.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| C0 | Dice | (2.5, 2.5, 2.5) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| C1 | Dice | (2.154, 2.154, 2.154) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| C2 | Dice | (-2.5, -2.5, -2.5) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| C3 | Dice | (-2.154, -2.154, -2.154) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| CornerTrailA | corner trail x2 | C0 > C1 ([Choice]) | Life 0.25, WidthScale 1>0, MinLength 0.1, FaceCam True | Stretch len 1 speed 1 | 0.2>1 | #B07CFF>#231C57 | 0.3 / 2 | 0 | window | kit.strand_strip U |
| CornerTrailB | corner trail x2 | C2 > C3 ([Choice]) | Life 0.25, WidthScale 1>0, MinLength 0.1, FaceCam True | Stretch len 1 speed 1 | 0.2>1 | #B07CFF>#231C57 | 0.3 / 2 | 0 | window | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** CornerTrailA Enabled = true (loop), CornerTrailB Enabled = true (loop); cleanup on stop + 350 ms; loop {"layers": ["CornerTrailA", "CornerTrailB"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 350 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Rare 1 layers, 0 burst + 0 live / cap 300 pass; Epic 1 layers, 0 burst + 0 live / cap 300 pass; Legendary 1 layers, 0 burst + 0 live / cap 300 pass; Mythic 1 layers, 0 burst + 0 live / cap 300 pass.
- **Scale:** reference 5 studs (the 5-stud dice the trails ride (their band is set by the corner attachments)).
- **Unknowns:** Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `CornerTrailA` U6.6: Candy in a bright scene: LightEmission <= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7
  - `CornerTrailB` R3: the same trail on the dice's opposite corner; R3, U1.1 and U12.2 weigh it with its base as one element
  - `CornerTrailB` U6.6: Candy in a bright scene: LightEmission <= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7
- **Per tier:** `CornerTrailA` Color: Rare #0B0820>#4DA8FF, Epic #231C57>#B07CFF, Legendary #5A3300>#FF9F1C, Mythic #231C57>#FF7AB6; `CornerTrailB` Color: Rare #0B0820>#4DA8FF, Epic #231C57>#B07CFF, Legendary #5A3300>#FF9F1C, Mythic #231C57>#FF7AB6.

## `energy.lightning`: Lightning (crackle and strike)

Props chapter 2.17. Cards: `energy.lightning/pro.json` (PASS), `energy.lightning/candy.json` (PASS).

**Stack** - **Crackle:** three sheets looping at detuned rates, Z 1.5.
- **Strike**, at the Sky attachment:
  - a WorldUp bolt (Z 1);
  - LittleThunder (Z 2.7);
  - falling bolts at +60 ms (Z 3.9).
- **Ground disc** (Z 0.5).

**Placement.**

```
   Sky  (0, 9.9, 0) = 2 H up    StrikeBolt: FacingCameraWorldUp, Size 13 (upright, never rolls with the camera)
    |||                         FallingBolts: VPar Bottom, v 313-449, Drag 25, +60 ms (Z 3.9)
    |||                         LittleThunder: FC Bottom, v 63-439, Drag 25 (Z 2.7)
   Body (0, 0, 0)               CrackleSheet2/3/4: Rate 5.15 / 5.35 / 5.5 (detuned so they never sync)
   Ground (0, -0.6, 0)          GroundDisc: VPerp Bottom, Size 8, Z 0.5
```

- **Detuned rates** (5.15 / 5.35 / 5.5) keep three crackle loops from pulsing together [M].
- **Upright bolts** need FacingCameraWorldUp, so they stay vertical when the camera rolls [M].
- **Very high Speed with Drag 25** makes a bolt "arrive" in one frame and stop [M].

**Timeline.**

Strike: the little thunder at 0 ms, falling bolts at +60 ms. The bolt is visible 20–150 ms (peak 90 ms) and gone by 800 ms.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 7 layers: the 3 crackle sheets are now separate layers (CrackleSheet2, 3, 4), each a full copy of its library emitter.
- **Candy (Mythic only, the reveal frame)** [Choice]:
  - one "sugar crackle" emitter fired twice (EmitCount 1 at 0 and at 60 ms) around the dice, #6FD3FF, LE 0.3 (a U6.6 fix from 0.5), Br 2;
  - no loop, strike or ground disc;
  - no flicker above 3 per second.

#### Card `templates/energy.lightning/pro.json`: pro, 7 layers, PASS

- **Use:** lightning (crackle, strike). Job reward, class reward, kind loop, focal `LittleThunder`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the subject centre. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the subject centre.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Body | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Sky | Host | (0, 9.9, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| SkyHigh | Host | (0, 28.964, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Ground | Host | (0, -0.6, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CrackleSheet2 | crackle sheet x3 (three diff | Body | FC Top | loop Rate 5.5 | 0.2 | v 0 sp -360,360 | 2 const sq -0.2 const (constant) | 1>0@0.25>1 (early-peak triangle) | #0084FF | 1 / 5 | 0 | -360..360 / 0 | kit.sugar_crackle 2x2 Random 1fps |
| CrackleSheet3 | crackle sheet x3 (three diff | Body | FC Top | loop Rate 5.35 | 0.3 | v 0 sp -360,360 | 2 const sq -0.2 const (constant) | 1>0@0.25>1 (early-peak triangle) | #0084FF | 1 / 5 | 0 | -360..360 / 0 | kit.sugar_crackle 2x2 Random 1fps |
| CrackleSheet4 | crackle sheet x3 (three diff | Body | FC Top | loop Rate 5.15 | 0.3 | v 0 sp -360,360 | 2 const sq -0.2 const (constant) | 1>0@0.25>1 (early-peak triangle) | #0084FF | 1 / 5 | 0 | -360..360 / 0 | kit.sugar_crackle 2x2 Random 1fps |
| StrikeBolt | strike bolt | Sky | FCUp Top | EC 1 | 0.5 | v 0.1 sp 0,0 | 13 const (constant) | 0 const (constant) | #2B87FF | 0.5 / 5 | 1 | 0 / 0 | kit.sugar_crackle 2x2 Random 32fps |
| LittleThunder | little thunder | SkyHigh | FC Bottom | EC 5 | 0.1..0.35 | v 62.664..438.645 sp 2,2 D 25 locked | 6.266±1.88>9.588±1.88 sq -1.2±0.8>-1.2±0.8 (gentle swell) | 0 const (constant) | #FFFFFF | 1 / 20 | 2.707 | -100..-80 / 0 | kit.sugar_crackle 2x2 Random 25fps |
| FallingBolts | falling bolts (+60 ms) | SkyHigh | VPar Bottom | EC 3 +60 ms | 0.1..0.15 | v 313.318..448.69 sp 5,5 D 25 locked | 6.266±2.82>7.958±2.82 sq 0.8±0.4>-0.188±0.4@0.25>0.9±0.4@0.5>-0.187±0.4@0.738>1.1±0.4 (gentle swell) | 0 const (constant) | #FFFFFF | 1 / 15 | 3.877 | 90 / 0 | kit.sugar_crackle 2x2 Random 25fps |
| GroundDisc | ground disc | Ground | VPerp Bottom | EC 1 | 0.3 | v 0.001 sp 1,1 locked Box Volume Inward | 8 const (constant) | 1>0@0.2>0@0.5>0@0.801>1 (plateau) | #2B87FF | 1 / 1 | 0.5 | -360..360 / 0 | kit.x.ground_crack |

- **Firing:** switch-off first (U10.2); **0 ms** CrackleSheet2 Enabled = true (loop, Rate 5.5), CrackleSheet3 Enabled = true (loop, Rate 5.35), CrackleSheet4 Enabled = true (loop, Rate 5.15), StrikeBolt Emit(1), LittleThunder Emit(5), GroundDisc Emit(1); **60 ms** FallingBolts Emit(3); cleanup 600 ms; loop {"layers": ["CrackleSheet2", "CrackleSheet3", "CrackleSheet4"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 400 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 7 layers, 10 burst + 4.2 live.
- **Scale:** reference 26 studs (the largest drawn layer: StrikeBolt at 26 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E5, E9, E13, E17, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `CrackleSheet2` G13: G13: the kit's kit.sugar_crackle is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookMode 
  - `CrackleSheet3` G13: G13: the kit's kit.sugar_crackle is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `CrackleSheet4` G13: G13: the kit's kit.sugar_crackle is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `StrikeBolt` G13: G13: the kit's kit.sugar_crackle is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `LittleThunder` G13: G13: the kit's kit.sugar_crackle is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `FallingBolts` G13: G13: the kit's kit.sugar_crackle is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou

#### Card `templates/energy.lightning/candy.json`: candy, 1 layers, PASS

- **Use:** Mythic only: one 'sugar crackle' at the reveal frame R around the dice; nothing below Mythic. Job reward (cinematic), class cinematic, kind burst, focal `SugarCrackle`, viewers all, reduced motion hero_only, tiers Mythic.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| DiceCentre | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SugarCrackle | sugar crackle x2 (two bolt s | DiceCentre | FC Top | EC 2 | 0.2 | v 0 sp 360,360 | 1.5 const sq -0.2 const (constant) | 1>0@0.1>0@0.75>1 (custom, nearest plateau) | #6FD3FF | 0.3 / 2 | 1.5 | -360..360 / 0 | kit.sugar_crackle 2x2 Random 1fps |

- **Firing:** switch-off first (U10.2); **0 ms** SugarCrackle Emit(2); cleanup 360 ms.
- **Budget:** Mythic 1 layers, 2 burst + 0 live / cap 250 pass.
- **Scale:** reference 3 studs (the largest drawn layer: SugarCrackle at 3.0 studs (2 x peak Size, beam width or mesh size).
- **Unknowns:** E5, E9, E11, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SugarCrackle` U6.6: a colour-carrying bolt sheet
  - `SugarCrackle` U10.1: the two bolts leave in one Emit(2) (the static 2x2 sheet gives each its own shape); a re-emit at 60 ms is a script per beat (section 3 #18)
  - `SugarCrackle` G13: G13: the kit's kit.sugar_crackle is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `SugarCrackle` U0.2: a fade in and out (U2.3)
  - `SugarCrackle` waiver U2.3-birth: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st
  - `SugarCrackle` waiver U2.3-death: hidden by the sheet: a OneShot flipbook whose frame 1 and last frame are drawn empty (texture.edgeFrames); the Transparency and Size keys st

## `energy.ray_flare`: Rays and flares

Props chapter 2.18. Cards: `energy.ray_flare/pro.json` (PASS), `energy.ray_flare/candy.json` (WAIVED).

**Stack** - **Behind:** ray cards (Z 0) and a core (Z 1).
- **In front:**
  - glints (Z 2);
  - a cross flare of two copies at Rotation 0 / 90 (Z 20);
  - rising rays from a Disc Surface plate (Z 1).

**Placement.**

- **Ray cards** [M]:
  - FacingCamera at the centre, random Rotation;
  - Size grows 0 → 10 in a "grow, fast start" curve;
  - peak opacity about 0.65;
  - loop Rate 6–8 with overlapping cards for the breathing.
- **Cross flare** [M]:
  - two EmitCount 1 copies, CrossFlareH (Rotation 0) and CrossFlareV (Rotation 90), each its own layer;
  - Size 1.5 → 6 @0.21 → 0: the flare (8.27 → 33.74) at s ≈ 0.18, a documented scale change [M*]; the flare peaks at 147 ms of its 0.7 s life;
  - Z 20 draws over everything.
- **Glints** [M median of star, Hit/Star and Hit/blue star 1]: Speed 89.5, Drag 22, a delayed bloom at 0.35–0.55 of life (the mid-pop family).
- **Rising rays** [M][S]:
  - VelocityParallel Top on a 5 × 0.5 × 5 plate at the feet;
  - Disc Surface puts them on a rim ring (Leveling Up);
  - Speed 50, Drag 10, Rate 50.

**Timeline.**

Ray cards and rising rays loop. The cross flare and glints are one burst: the flare peaks at 147 ms, the glints bloom at 35–55% of their life.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 7 layers (the flare cross is two).
- **Candy (Legendary and Mythic reveal, behind the dice)** [Choice]:
  - ray cards at Z −1 / −1.1 spawned at the dice centre, so the cube hides their middle;
  - the cross flare at Z 3 (above the 2.5-stud half-depth) is the ONE flash at R, the same beat as the UI flash;
  - glints at 150 ms.
  - Section 5 sets the ray cards to LE 0.3 (the flare and glints keep the two additive slots). The flare is two emitters (CrossFlareH, CrossFlareV), so the recipe carries a U6.6 waiver: the two strokes are one flash.

#### Card `templates/energy.ray_flare/pro.json`: pro, 7 layers, PASS

- **Use:** rays and flares (ray card, cross flare, glints, rising rays). Job reward, class reward, kind loop, focal `CrossFlareH`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the reveal or hit centre. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the reveal or hit centre.
- **Part `Plate`:** Part, size (5, 0.5, 5); on the floor under the subject.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Centre | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RayCard | ray card (growing) | Centre | FC Top | loop Rate 8 | 1 | v 0 sp 0,0 locked | 0>2.484@0.056>4.447@0.111>5.977@0.167>7.15@0.222>8.031@0.278>8.68@0.333>9.145@0.389>9.469@0.444>9.686@0.5>9.825@0.555>9.91@0.61>9.958@0.666>9.983@0.721>9.994@0.777>9.999@0.832>10@0.888>10@0.943>10@0.999>10 (custom, nearest grow fast start) | 0.4±0.3>1 (linear fade) | #FFFF32 | 1 / 1 | 0 | 90..270 / 0 | kit.stripe_rays |
| RayCard2 | ray card (spinning pulse) | Centre | FC Top | loop Rate 1 | 1.5 | v 0 sp 0,0 locked | 0>9@0.1>0 (custom, nearest early pop) | 0.3>0.3@0.75>1 (hold then cut) | #FFC800 | 1 / 1 | 0 | -180..180 / 22.5 | kit.stripe_rays |
| Core | core | Centre | FC Top | loop Rate 1.5 | 2.5 | v 0.001 sp 0,0 locked | 1.5 const (constant) | 1>0@0.5>1 (triangle) | #FFD84C | 1 / 5 | 1 | 0 / 0 | kit.soft_halo |
| CrossFlareH | cross flare x2 (Rotation 0 a | Centre | FC Top | EC 1 | 0.7 | v 0 sp 0,0 locked | 1.5>6@0.21>0 sq -1 const (early pop) | 0>0@0.634>1 (hold then cut) | #AC62FF | 1 / 5 | 20 | 0 / 0 | kit.stripe_rays |
| CrossFlareV | cross flare x2 (Rotation 0 a | Centre | FC Top | EC 1 | 0.7 | v 0 sp 0,0 locked | 1.5>6@0.21>0 sq -1 const (early pop) | 0>0@0.634>1 (hold then cut) | #AC62FF | 1 / 5 | 20 | 90 / 0 | kit.stripe_rays |
| Glints | glints | Centre | FC Top | EC 10 | 0.4..0.6 | v 89.5 sp 360,360 D 22 | 0>1.04@0.15>1.49@0.25>0.88@0.75>0 sq 0>0@0.35>-1@0.35>1@0.36>-1@0.37>0@0.37>0 (early pop) | 0 const (constant) | #FFFFFF | 1 / 10 | 2 | 0 / 0 | kit.candy_star |
| RisingRays | rising rays | Plate | VPar Top | loop Rate 50 | 0.2..0.4 | v 50 sp 0,0 D 10 locked Disc Surface Outward | 0>1.164±1.164@0.194>2.866±0.843@0.525>2±0.455@0.765>0 sq -3>0.761@0.179>2.176@0.558>3@0.9>-3 (mid pop) | 0 const (constant) | #FF8922 | 1 / 1 | 1 | 90 / 0 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** RayCard Enabled = true (loop, Rate 8), RayCard2 Enabled = true (loop, Rate 1), Core Enabled = true (loop, Rate 1.5), CrossFlareH Emit(1), CrossFlareV Emit(1), Glints Emit(10), RisingRays Enabled = true (loop, Rate 50); cleanup 800 ms; loop {"layers": ["RayCard", "RayCard2", "Core", "RisingRays"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 2600 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 7 layers, 12 burst + 33.2 live.
- **Scale:** reference 20 studs (the largest drawn layer: RayCard at 20 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E5, E18 (studio-checks.md).

#### Card `templates/energy.ray_flare/candy.json`: candy, 5 layers, WAIVED (waivers U2.3)

- **Use:** Legendary/Mythic reveal behind the dice (3D twin of ROLL-SPEC 4.2 rays); cross flare = the one flash at R. Job reward (cinematic), class cinematic, kind loop, focal `CrossFlareH`, viewers all, reduced motion hero_only, tiers Legendary.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| DiceCentre | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RayCard | ray card (Legendary, Mythic) | DiceCentre | FC Top | loop Rate 6 | 1 | v 0 sp 0,0 locked | 0>1.062@0.17>1.851@0.33>2.063@0.5>2.124@0.83>2.124 (custom, nearest grow fast start) | 0.7>1 (linear fade) | #FF9F1C/#FFC93C/#FFE98A | 0.3 / 1 | -1 | 90..270 / 0 | kit.stripe_rays |
| CounterCard | counter card (Mythic only) | DiceCentre | FC Top | loop Rate 1 | 1.5 | v 0 sp 0,0 locked | 0>6.5@0.1>0 (custom, nearest early pop) | 0.7>0.7@0.75>1 (hold then cut) | #6FD3FF/#8BE22B/#B07CFF | 0.3 / 1 | -1.1 | -180..180 / -20 | kit.stripe_rays |
| CrossFlareH | cross flare x2 (Rotation 0 a | DiceCentre | FC Top | EC 1 | 0.35 | v 0 sp 0,0 | 0.75>3@0.21>0 sq -1 const (early pop) | 0>0@0.63>1 (hold then cut) | #FF9F1C/#FFFFFF | 0.3 / 2 | 3 | 0 / 0 | kit.stripe_rays |
| CrossFlareV | cross flare x2 (Rotation 0 a | DiceCentre | FC Top | EC 1 | 0.35 | v 0 sp 0,0 | 0.75>3@0.21>0 sq -1 const (early pop) | 0>0@0.63>1 (hold then cut) | #FF9F1C/#FFFFFF | 0.3 / 2 | 3 | 90 / 0 | kit.stripe_rays |
| Glints | glints (Epic 2, Legendary 4- | DiceCentre | FC Top | EC 5 | 0.9..1.3 | v 89.5 sp 360,360 D 22 | 0>0@0.091>0.154@0.455>0.927@0.545>0.154@0.636>0 (custom, nearest mid pop) | 1>1@0.081>0@0.091>0 (custom, nearest fade-in hold) | #FF9F1C | 0.3 / 3 | 1 | -15..15 / 0 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** RayCard Enabled = true (loop, Rate 6), CounterCard Enabled = true (loop, Rate 1), CrossFlareH Emit(1), CrossFlareV Emit(1), Glints Emit(5); cleanup 700 ms; loop {"layers": ["RayCard", "CounterCard"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1600 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Legendary 3 layers, 7 burst + 6 live / cap 300 pass.
- **Scale:** reference 14 studs (the largest drawn layer: RayCard at 14 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E5, E11, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `RayCard` R13: the study's ray card has 18-24 wedges; R13 reads the bar count
  - `RayCard` U0.2: decision 7: the loop's Rate was only in the study's fire block; at Rate 0 the loop never emits
  - `RayCard` R3: mass 88.2 vs hero 18: a support stays under 0.45 x the hero (Size x 0.60)
  - `RayCard` R3: mass 31.8 vs hero 18: a support stays under 0.45 x the hero (Size x 0.60)
  - `RayCard` R3: mass 11.4 vs hero 18: a support stays under 0.45 x the hero (Size x 0.84)
  - `CounterCard` R13: the same ray card
  - `CounterCard` U0.2: decision 7: the loop's Rate was only in the study's fire block; at Rate 0 the loop never emits
  - `CrossFlareH` R7: Candy in a bright scene: LightEmission <= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7
  - `CrossFlareH` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the cross flare is the one flash [Choice]
  - `CrossFlareV` R3: the vertical bar of the one cross flare; R3, U1.1 and U12.2 weigh it with its base as one element
  - `CrossFlareV` R7: Candy in a bright scene: LightEmission <= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7
  - `CrossFlareV` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the cross flare is the one flash [Choice]
  - `Glints` U10.3: the glints ride the flare at +100 ms (inside beat 1, 50-120 ms); +150 ms was neither a delay nor a beat 2 (300-500 ms)
  - `Glints` U0.2: the constant 0 is a decision, now written
  - ... 8 more in the card
- **Per tier:** `RayCard` Color: Legendary #FF9F1C>#FFC93C>#FFE98A, Mythic #6FD3FF>#8BE22B>#B07CFF>#FF5C9E>#FFC93C; `CounterCard` Color: Mythic #6FD3FF>#8BE22B>#B07CFF>#FF5C9E>#FFC93C; `CrossFlareH` Color: Legendary #FF9F1C>#FFFFFF, Mythic #FF7AB6>#FFFFFF; `CrossFlareV` Color: Legendary #FF9F1C>#FFFFFF, Mythic #FF7AB6>#FFFFFF; `Glints` Color: Legendary #FF9F1C, Mythic #FF7AB6; `Glints` EmitCount: Legendary 5, Mythic 7.

## `energy.projectile`: Projectile: cast, muzzle, travel, impact

Props chapter 2.33. Cards: `energy.projectile/pro.json` (PASS), `energy.projectile/pro_cast.json` (PASS), `energy.projectile/pro_muzzle.json` (PASS), `energy.projectile/pro_impact.json` (PASS).

**Stack** The library builds a shot from four separate units, one per moment. Each puts all its layers on one attachment, Main, at the host centre [M].:
- **Cast** (Arrow-Shot-Cast), 2 layers:
  - a ShockWave ring card: Size 0.44 → 1.69 → 2.94 over Life 0.4, LE 1, Z 3;
  - a Star burst of 25: Size 1.56 → 0.5, Life 0.1–0.25, Z 4.
- **Muzzle** (Shoot-01), 1 layer: one Shockwave1 card, VelocityPerpendicular, Size 0.44 → 3.75 → 5.13 over 0.5 s, Z 1.
- **Travel** (Projectile), 5 layers:
  - Spark1 and Spark2 are the same Size-5 card at Rotation 0 and 90, both LockedToPart, Z 3, LE 0.5, Brightness 5 (#AC62FF / #AA55FF). Together they draw the cross-shaped star core, the same two-emitter cross as 2.18.
  - Smoke1: 5 Grid8x8 puffs, Size 1.7 → 4.3 → 4.9, Drag 10, Life 1–2, colour white → #AA55FF → black, Z 0.395.
  - Smoke2: 60 small wisps, Drag 100, Life 0.3–0.7, Z 0.459.
  - A Trail between Attachment1 and Attachment2, 5.163 studs apart:
    - Lifetime 0.25;
    - WidthScale peaks at 1 at t 0.164;
    - colour black → #AAAAFF → #AA55FF → black, so both ends vanish.
- **Impact** (Arrow-Shot-Impact), 3 layers:
  - the cast's ShockWave and Star again;
  - plus 25 Sparks: VelocityParallel streaks at Speed 15, Drag 5, Life 0.1–0.4, SpreadAngle (−180, 180) (E18), Z 2.

**Placement.**

- **One point per moment.**
  - The cast sits at the hand or bow.
  - The muzzle ring sits at the same point, facing the target.
  - The travel host moves.
  - The impact sits on the hit point.
  None of the units offsets a layer [M].
- **Aiming a flat card.** The muzzle ring is VelocityPerpendicular with Speed 0.01. The speed does not move the card; it only gives it a direction, so the ring faces along the emission direction. Aim it by turning Main (E13).
- **Trail attachments.**
  - The catalog has only their distance, 5.163 [M], so the recipe centres them on the host at ±2.582 on Y [I].
  - A Trail's width is the gap between its two attachments. Keep the pair across the flight direction (Y for a flat shot), never along it.
- **Motion.** The library moves the travel host with a script that is not in the catalog [I]. The Trail stays Enabled while the host moves. The core and smoke fire once at launch, as the capture shows.
- **Captures:**
  - the library capture: the star flash at 0 s, the smoke puff widest at 0.33–0.6 s, gone by 0.9 s.
  - the library capture: peaks at +0.06 s, clear by 0.23 s.

**Timeline.**

- **Cast:** ring and stars at 0, done by 0.4 s.
- **Muzzle:** ring at 0, done by 0.5 s.
- **Travel:**
  - core and smoke at launch;
  - the cross holds until 63% of its 0.7 s life, then fades;
  - the Trail runs while the host moves.
- **Impact:** everything at 0, done by 0.4 s.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro:**
  - cast: 2 layers, 26 particles;
  - muzzle: 1 layer, 1 particle;
  - travel: 4 bursts (67 particles) plus the Trail;
  - impact: 3 layers, 51 particles.
- **Candy:** none yet. Chapters 2.33–2.38 are pro only.

---

#### Card `templates/energy.projectile/pro.json`: pro, 5 layers, PASS

- **Use:** the travel body: a 0.5-stud host part moved by the script; smoke and sparks locked to it, a trail behind it. Job feedback, class feedback, kind loop, focal `Smoke1`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (0.5, 0.5, 0.5), Transparency 1, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment1 | Host | (0, -2.582, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment2 | Host | (0, 2.581, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Smoke1 | smoke | Main | FC Top | EC 5 | 1..2 | v 0.563..11.251 sp -90,90 D 10 | 1.723>4.254±0.281@0.303>4.852±0.774 (custom, nearest gentle swell) | 0.5>0@0.214>0@0.491>0@0.773>1 (custom, nearest plateau) | #0B0820/#AA55FF/#FFFFFF | 0 / 5 | 0.395 | -360..360 / 0 | kit.sugar_puff 4x4 OneShot |
| Smoke2 | smoke | Main | FC Top | EC 60 | 0.3..0.7 | v 0.412..4.122 sp -90,90 D 100 locked | 0.337>1.146@0.301>1.146 (custom, nearest gentle swell) | 0 const (constant) | #0B0820/#693D9C/#8B50CE | 0 / 100 | 0.459 | -360..360 / 0 | kit.sugar_puff 4x4 OneShot |
| Spark1 | spark | Main | FC Top | EC 1 | 0.7 | v 0 sp 0,0 locked | 5 const sq -1 const (constant) | 0>0@0.634>1 (hold then cut) | #AC62FF | 0.5 / 5 | 3 | 0 / 0 | kit.sugar_streak |
| Spark2 | spark | Main | FC Top | EC 1 | 0.7 | v 0 sp 0,0 locked | 5 const sq -1 const (constant) | 0>0@0.634>1 (hold then cut) | #AA55FF | 0.5 / 5 | 3 | 90 / 0 | kit.sugar_streak |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| Trail | trail | Attachment1 > Attachment2 ([I] Attachment1 + (0, 5.) | Life 0.25, WidthScale 0>0.188@0.044>1@0.164>0.287@0.285>0.131@0.421>0, MinLength 0.1, FaceCam True | Stretch len 1 speed 1 | 0 const | #0B0820>#AAAAFF>#AA55FF>#010203>#0B0820 | 0 / 4.5 | 0 | window | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** Smoke1 Emit(5), Smoke2 Emit(60), Spark1 Emit(1), Spark2 Emit(1), Trail Enabled = true (loop); cleanup 2100 ms; loop {"layers": ["Trail"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 350 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 4 layers, 67 burst + 0 live.
- **Scale:** reference 10 studs (the largest drawn layer: Spark1 at 10 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E5, E9, Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Smoke1` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout G
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures

#### Card `templates/energy.projectile/pro_cast.json`: pro, 2 layers, PASS

- **Use:** the cast beat at the launch point (the bow or hand). Job feedback, class feedback, kind burst, focal `Star`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 0, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ShockWave | ring | Main | FC Front | EC 1 | 0.4 | v 0.01 sp 0,0 locked | 0.437>1.687@0.499>2.938 (linear grow) | 0 const (constant) | #FF9A52/#FFE552 | 1 / 10 | 3 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| Star | glint / star | Main | FC Top | EC 25 | 0.1..0.25 | v 0 sp 0,0 | 1.563±0.125>0.5±0.125 sq -0.375>-0.075 (partial shrink) | 1>0@0.5>1 (triangle) | #FF9A52/#FFE552 | 1 / 1 | 4 | 0 / 0 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** ShockWave Emit(1), Star Emit(25); cleanup 500 ms.
- **Budget:** all 2 layers, 26 burst + 0 live.
- **Scale:** reference 5.876 studs (the largest drawn layer: ShockWave at 5.876 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E5, E9, E13 (studio-checks.md).
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures

#### Card `templates/energy.projectile/pro_muzzle.json`: pro, 1 layers, PASS

- **Use:** a muzzle ring: one VelocityPerpendicular card on the launch axis. Job feedback, class feedback, kind burst, focal `Shockwave1`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 0.75, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Shockwave1 | ring | Main | VPerp Front | EC 1 | 0.5 | v 0.01 sp 0,0 locked | 0.437>3.75@0.497>5.125 (grow fast start) | 0 const (constant) | #FFFFFF | 1 / 5 | 1 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** Shockwave1 Emit(1); cleanup 600 ms.
- **Budget:** all 1 layers, 1 burst + 0 live.
- **Scale:** reference 10.25 studs (the largest drawn layer: Shockwave1 at 10.25 studs (2 x peak Size, beam width or mesh size).
- **Unknowns:** E9, E13 (studio-checks.md).
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures

#### Card `templates/energy.projectile/pro_impact.json`: pro, 3 layers, PASS

- **Use:** the impact handoff: fired where the projectile stops, then the travel host is destroyed. Job feedback, class feedback, kind burst, focal `Star`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 0, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ShockWave | ring | Main | FC Front | EC 1 | 0.4 | v 0.01 sp 0,0 locked | 0.437>1.687@0.499>2.938 (linear grow) | 0 const (constant) | #FF9A52/#FFE552 | 1 / 10 | 3 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| Sparks | spark | Main | VPar Top | EC 25 | 0.1..0.4 | v 15 sp -180,180 D 5 locked | 0.875±0.875>0 sq 0.188±1>-0.488±1 (linear shrink) | 1>0@0.25>1 (early-peak triangle) | #FF9A52/#FFE552 | 1 / 10 | 2 | -90 / 0 | kit.sugar_streak |
| Star | glint / star | Main | FC Top | EC 25 | 0.1..0.25 | v 0 sp 0,0 | 1.563±0.125>0.5±0.125 (partial shrink) | 1>0@0.5>1 (triangle) | #FF9A52/#FFE552 | 1 / 1 | 4 | 0 / 0 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** ShockWave Emit(1), Sparks Emit(25), Star Emit(25); cleanup 500 ms.
- **Budget:** all 3 layers, 51 burst + 0 live.
- **Scale:** reference 5.876 studs (the largest drawn layer: ShockWave at 5.876 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E5, E9, E13, E18 (studio-checks.md).
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures

## `energy.orb`: Energy orb

Props chapter 2.37. Cards: `energy.orb/pro.json` (PASS), `energy.orb/pro_large.json` (PASS).

**Stack** - **Ball** (`pro`, Ball-01):
  - The host is a 6.8-stud ball.
  - Main1 sits on its front surface at (0, 0, −3.4); Main2 is 1.25 studs in front of that, at (0, 0, −4.646) [M].
  - Fire1 and Ash1 are twins, with the ash just behind:
    - Fire1: #FF350C at Z 0.5;
    - Ash1: black at Z 0.45;
    - both: Speed 20, SpreadAngle (0, 360) (a flat fan), Acceleration (0, 0, 200) pulling them back over the ball, Life 0.65, Size 1.85 → 3.4 → 0, Rate 150 each.
  - Circle, on Main2:
    - a VelocityPerpendicular ring, Size 0 → 10, Brightness 10;
    - Speed −3 with Drag 1: the ring drifts 2–3 studs back toward the ball while it grows (the second gather of U3.4b);
    - Rate 2.
  - FireSpecs1, on the host Part itself: Speed −40, Drag 1, Rate 125.
- **Large orb** (`pro_large`, Hollow Purple):
  - A 4-stud host, with Attachment1 below at (0, −2, 0) and Attachment2 above at (0, 2, 0).
  - **The sphere is "moon":** 10,000 overlapping cards.
    - a loop at Rate 10,000, Life 1, Size 3.675, #4416BA;
    - Transparency 1 → 0.72 → 1;
    - RotSpeed ±1000;
    - a Grid4x4 Loop flipbook at 0 fps, so each card shows one random still frame.
  - Aura3 adds a second Rate-10,000 spurt from 300 to 2,300 ms.
  - The rest is a charge-up:
    - six Specs emitters × 50 (Speed 3–27, Drag 10);
    - Brume 30, windslash 10, Glow 1;
    - a flat smoke disc at Attachment1 (Speed 21.6–54, SpreadAngle (0, 360));
    - Spash1/2 spurts from 300 to 800 ms;
    - Thunder, 5 at 4,000 ms (fps 15).

**Placement.**

- **Emit from the surface, not the centre.**
  - Ball-01 puts its attachments on and just in front of the ball's camera-facing surface, so the fire fans out around the silhouette.
  - The ring floats 1.25 studs in front.
  - These offsets are [M]; the axes are identity [M Studio].
- **The gather is fired from the Part.** FireSpecs1 uses negative Speed on the host Part's surface (U3.4b). With Drag 1 the specks travel 16–23 studs, 4.6–6.9× the ball's half-size, so they cross the ball and leave through the far side (E16).
- **The flat fan.** SpreadAngle (0, 360) spreads in one plane only. Acceleration (0, 0, 200) then bends the fan back over the ball.
- **The 10,000 rates** in Hollow Purple are authored library values for a showcase (20,652 burst + 10,007 live). They are not a budget. A game orb uses one sphere card or mesh, plus the specks.
- **Captures:**
  - the library capture: flames wrap the ball.
  - the library capture:
    - the sphere is full at 0;
    - a dark ring swirls at +0.23 s;
    - the white spec cluster peaks at +0.46–0.9 s and thins by 2.2 s;
    - the sphere alone remains at 4.4 s.

**Timeline.**

- **Ball:** continuous; stop, then reset 1.1 s later.
- **Large orb:**
  - 0: burst and loops;
  - 300–800 ms: splashes;
  - 300–2,300 ms: the Aura3 spurt;
  - 4,000 ms: thunder;
  - cleanup at 4.3 s.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro ball:** 4 loop layers, 290.8 live.
- **Pro large:** 20 layers, a showcase.
- **Candy:** none yet.

---

#### Card `templates/energy.orb/pro.json`: pro, 4 layers, PASS

- **Use:** a 6.8-stud orb: surface fire and ash, a VelocityPerpendicular circle, specks launched at Speed -40 from the ball surface. Job ambience, class ambient, kind loop, focal `Fire1`, viewers all, reduced motion keep.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (6.8, 6.8, 6.8), Transparency 0, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Main1 | Host | (0, 0, -3.4) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Main2 | Host | (0, 0, -4.646) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Fire1 | fire body | Main1 | FC Top | loop Rate 150 | 0.65 | v 20 sp 0,360 D 1 a (0,0,200) locked Box Surface Outward | 1.845>3.398@0.276>0 (early pop) | 0 const (constant) | #FF350C | 0.1 / 5 | 0.5 | -360..360 / 0 | kit.floss_boil 4x4 OneShot 1fps SR |
| Ash1 | smoke / ash | Main1 | FC Top | loop Rate 150 | 0.65 | v 20 sp 0,360 D 1 a (0,0,200) locked Box Surface Outward | 1.845>3.398@0.276>0 (early pop) | 0 const (constant) | #0B0820 | 0.1 / 5 | 0.45 | -360..360 / 0 | kit.sugar_puff 4x4 OneShot 1fps SR |
| Circle | ring | Main2 | VPerp Front | loop Rate 2 | 1 | v -3 sp 5,5 D 1 locked Box Surface Outward | 0>10 (linear grow) | 1>0@0.201>0@0.797>1 (plateau) | #FF350C | 0.1 / 10 | 1 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot 1fps SR |
| FireSpecs1 | fire body | Host | FC Front | loop Rate 125 | 0.5..0.75 | v -40 sp 20,20 D 1 locked Box Surface Outward | 0>2.718@0.257>0 (early pop) | 1>0@0.293>0 (custom, nearest fade-in hold) | #CE390F | 0 / 5 | 0 | 0 / 0 | kit.floss_boil 4x4 Loop 1fps |

- **Firing:** switch-off first (U10.2); **0 ms** Fire1 Enabled = true (loop, Rate 150), Ash1 Enabled = true (loop, Rate 150), Circle Enabled = true (loop, Rate 2), FireSpecs1 Enabled = true (loop, Rate 125); cleanup on stop + 1100 ms; loop {"layers": ["Fire1", "Ash1", "Circle", "FireSpecs1"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 4 layers, 0 burst + 290.8 live.
- **Scale:** reference 20 studs (the largest drawn layer: Circle at 20 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9, E13, E16, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Circle` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `FireSpecs1` G13: G13: the kit's kit.floss_boil is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures

#### Card `templates/energy.orb/pro_large.json`: pro, 20 layers, PASS

- **Use:** Hollow Purple: two stacked orb attachments (y -2 and +2) with bursts, a held moon card and delayed thunder. Job ambience, class ambient, kind loop, focal `moon`, viewers all, reduced motion keep.
- **Anchor:** part `Host`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Host`:** Part, size (4, 4, 4), Transparency 1, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Attachment1 | Host | (0, -2, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment2 | Host | (0, 2, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| constantowindo | wind sheet | Attachment1 | VPerp Top | EC 15 | 0.2..0.4 | v 0.001 sp 15,15 | 0±2.086>5.23±2.086@0.1>6.907±2.086@0.2>7.99±2.086@0.3>8.762±2.086@0.4>9.331±2.086@0.5>9.752±2.086@0.6>10.056±2.086@0.7>10.264±2.086@0.8>10.386±2.086@0.9>10.428±2.086@1>10.428±2.086 (custom, nearest grow fast start) | 0>0.449@0.1>0.603@0.2>0.708@0.3>0.786@0.4>0.847@0.5>0.896@0.6>0.935@0.7>0.965@0.8>0.988@0.9>1 (custom, nearest flicker decay) | #FFFFFF | 1 / 0.05 | 0 | -360..360 / 15..30 | kit.ribbon_swoosh 4x4 OneShot 1fps SR |
| smoksmokenable | smoke | Attachment1 | FC Front | EC 15 | 0.5..1 | v 21.623..54.058 sp 0,360 D 7 | 0.541±0.27>1.952±0.27@0.1>2.392±0.27@0.2>2.671±0.27@0.3>2.865±0.27@0.4>3.004±0.27@0.5>3.103±0.27@0.6>3.172±0.27@0.7>3.216±0.27@0.8>3.238±0.27@0.9>3.243±0.27@1>3.243±0.27 (custom, nearest gentle swell) | 0>0.449@0.1>0.603@0.2>0.708@0.3>0.786@0.4>0.847@0.5>0.896@0.6>0.935@0.7>0.965@0.8>0.988@0.9>1 (custom, nearest flicker decay) | #FFFFFF | 1 / 0.01 | 0 | -360..360 / 15..30 | kit.sugar_puff 4x4 OneShot 1fps SR |
| Break41 | flat card | Attachment1 | VPerp Top | EC 2 | 0.15..0.2 | v 0.002 sp 0,0 locked | 5 const (constant) | 1>1@0.128>0@0.138>1 (custom, nearest early-peak triangle) | #FFFFFF | 1 / 0.01 | 0.208 | -360..360 / 0 | kit.sugar_dot |
| Break42 | flat card | Attachment1 | VPerp Top | EC 2 | 0.15..0.2 | v 0.002 sp 0,0 locked | 10.402>10.402±10.402 (constant) | 1>1@0.128>0@0.138>1 (custom, nearest early-peak triangle) | #FFFFFF | 1 / 0.01 | 0.208 | -360..360 / 0 | kit.sugar_dot |
| moon | held card | Attachment2 | FC Top | loop Rate 10000 | 1 | v 0 sp 0,0 locked | 3.675 const (constant) | 1>0.721@0.496>1 (triangle) | #4416BA | 0 / 5 | 0 | -360..360 / -1000..1000 | kit.sugar_dot |
| Circle | ring | Attachment2 | FC Top | loop Rate 15 | 0.5 | v 0 sp 0,0 locked | 4.889 const (constant) | 0.9>1 (linear fade) | #3C00D4 | 0.5 / 1 | 0.1 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| Aura3 | aura card | Attachment2 | FC Top | spurt Rate 10000 x 2 s +300 ms | 1 | v 0.001 sp 0,0 locked | 1.837±2.388>1.837±2.388@0.1>1.837±2.388@0.2>1.837±2.388@0.3>1.837±2.388@0.4>1.837±2.388@0.5>1.837±2.388@0.6>1.837±2.388@0.7>1.837±2.388@0.8>1.837±2.388@0.9>1.837±2.388 (constant) | 1>0.639@0.11>0@0.158>0.186@0.447>0.497@0.793>1 (early-peak triangle) | #4416BA | 0 / 5 | 0 | -360..360 / -1000..1000 | kit.sugar_dot |
| Thunder | lightning | Attachment2 | FC Top | EC 5 +4000 ms | 0.1..0.2 | v 0 sp 360,360 locked | 0>2.81@0.1>3.083@0.2>3.201@0.3>3.261@0.4>3.292@0.5>3.308@0.6>3.316@0.7>3.32@0.8>3.321@0.9>3.321 sq 0>0±0.75 (custom, nearest gentle swell) | 0 const (constant) | #3300FF | 0 / 3 | -0.09 | -360..360 / 0 | kit.sugar_crackle 2x2 Random 15fps |
| constantowindo_2 | wind sheet | Attachment2 | VPerp Top | EC 15 | 0.2..0.4 | v 0 sp 360,-360 | 0>1.868±0.745@0.1>2.466±0.745@0.2>2.853±0.745@0.3>3.129±0.745@0.4>3.332±0.745@0.5>3.482±0.745@0.6>3.591±0.745@0.7>3.665±0.745@0.8>3.709±0.745@0.9>3.724±2.248@1>3.724±0.745 (custom, nearest grow fast start) | 0>0.449@0.1>0.603@0.2>0.708@0.3>0.786@0.4>0.847@0.5>0.896@0.6>0.935@0.7>0.965@0.8>0.988@0.9>1 (custom, nearest flicker decay) | #FFFFFF | 1 / 0.01 | 3.006 | -360..360 / 15..30 | kit.ribbon_swoosh 4x4 OneShot 1fps SR |
| Spash1 | smoke / ash | Attachment2 | FC Top | spurt Rate 15 x 0.5 s +300 ms | 0.5 | v 0 sp 360,-360 locked | 2.032 const (constant) | 1>0@0.5>1 (triangle) | #FFFFFF | 1 / 15 | 1.13 | -360..360 / -120..-100 | kit.sugar_puff 4x4 OneShot |
| Brume | haze | Attachment2 | FC Front | EC 30 | 0.25..0.75 | v 9.937..29.812 sp 0,360 D 8 locked | 0±1.987>2.511±1.987@0.1>3.775±1.987@0.2>4.378±1.987@0.3>4.679±1.987@0.4>4.833±1.987@0.5>4.911±1.987@0.6>4.948±1.987@0.7>4.963±1.987@0.8>4.968±1.987@0.9>4.969±1.987 (custom, nearest gentle swell) | 1>0.656@0.201>1 (early-peak triangle) | #4800FF | 1 / 1 | -2 | -500..500 / 0 | kit.sugar_dot |
| Glow | glow | Attachment2 | FC Top | EC 1 | 0.5 | v 0 sp 0,0 locked | 5.591>0 (linear shrink) | 1>0@0.502>1 (triangle) | #5D00FE | 0 / 4 | -2.251 | 0 / 0 | kit.soft_halo |
| Specs1 | speck | Attachment2 | FC Top | EC 50 | 0.25..0.75 | v 3.008..27.343 sp -360,360 D 10 locked | 0>0.147±0.147@0.255>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 4 | 0.109 | -360..360 / -360..360 | kit.sugar_dot |
| Specs2 | speck | Attachment2 | FC Top | EC 50 | 0.25..0.75 | v 3.008..27.343 sp -360,360 D 10 locked | 0>0.147±0.147@0.255>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 4 | 0.109 | -360..360 / -360..360 | kit.sugar_dot |
| Specs11 | speck | Attachment2 | FC Top | EC 50 | 0.25..0.75 | v 3.008..27.343 sp -360,360 D 10 locked | 0>0.147±0.147@0.255>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 4 | 0.109 | 0 / 0 | kit.sugar_dot |
| Specs12 | speck | Attachment2 | FC Top | EC 50 | 0.25..0.75 | v 3.008..27.343 sp -360,360 D 10 locked | 0>0.147±0.147@0.255>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 4 | 0.109 | 0 / 0 | kit.sugar_dot |
| Specs21 | speck | Attachment2 | FC Top | EC 50 | 0.25..0.75 | v 3.008..27.343 sp -360,360 D 10 locked | 0>0.147±0.147@0.255>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 4 | 0.109 | -360..360 / -360..360 | kit.sugar_dot |
| Specs22 | speck | Attachment2 | FC Top | EC 50 | 0.25..0.75 | v 3.008..27.343 sp -360,360 D 10 locked | 0>0.147±0.147@0.255>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 4 | 0.109 | -360..360 / -360..360 | kit.sugar_dot |
| Spash2 | smoke / ash | Attachment2 | VPerp Top | spurt Rate 500 x 0.5 s +300 ms | 1..2 | v 0 sp 360,-360 locked | 2.156±0.862>1.321±0.862@0.1>1.161±0.862@0.2>1.1±0.862@0.3>1.08±0.862@0.4>1.078±0.862@0.5>1.075±0.862@0.6>1.056±0.862@0.7>0.995±0.862@0.8>0.835±0.862@0.9>0.001±0.862 (custom, nearest linear shrink) | 1>0.331@0.136>0.156@0.202>1@0.224>1@0.638>0.144@0.776>1 (custom, nearest flicker decay) | #FFFFFF | 1 / 15 | 1.112 | -360..360 / -120..-100 | kit.sugar_puff 4x4 OneShot |
| windslash | smoke / ash | Attachment2 | FC Top | EC 10 | 0.5 | v 0.001 sp 360,-360 D 10 locked | 0±1.645>2.079±1.645@0.1>3.125±1.645@0.2>3.625±1.645@0.3>3.874±1.645@0.4>4.001±1.645@0.5>4.066±1.645@0.6>4.096±1.645@0.7>4.109±1.645@0.8>4.113±1.645@0.9>4.114±1.645 (custom, nearest gentle swell) | 0>0.431@0.093>0.644@0.227>0.769@0.315>0.875@0.411>0.9@0.514>0.919@0.614>0.969@0.718>1@0.8>1@0.9>1 (custom, nearest flicker decay) | #FFFFFF | 1 / 10 | -1.271 | -360..360 / -50..-10 | kit.sugar_puff 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** constantowindo Emit(15), smoksmokenable Emit(15), Break41 Emit(2), Break42 Emit(2), moon Enabled = true (loop, Rate 10000), Circle Enabled = true (loop, Rate 15), constantowindo_2 Emit(15), Brume Emit(30), Glow Emit(1), Specs1 Emit(50), Specs2 Emit(50), Specs11 Emit(50), Specs12 Emit(50), Specs21 Emit(50), Specs22 Emit(50), windslash Emit(10); **300 ms** Aura3 Enabled = true (Rate 10000), Spash1 Enabled = true (Rate 15), Spash2 Enabled = true (Rate 500); **800 ms** Spash1 Enabled = false, Spash2 Enabled = false; **2300 ms** Aura3 Enabled = false; **4000 ms** Thunder Emit(5); cleanup 4300 ms; loop {"layers": ["moon", "Circle"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 20 layers, 20652.5 burst + 10007.5 live.
- **Scale:** reference 20.856 studs (the largest drawn layer: constantowindo at 20.856 studs (2 x peak Size, beam width or mesh).
- **Unknowns:** E1, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `constantowindo` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `Break41` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `Break42` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `moon` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `Circle` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `Aura3` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `Thunder` G13: G13: the kit's kit.sugar_crackle is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `constantowindo_2` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `Spash1` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Brume` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `Spash2` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `windslash` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures
