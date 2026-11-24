# Effect types: Body loops and holds

Generated from the starter cards (`templates/<type>/<variant>.json`, the lint-clean values) and the props study's chapter notes. Key notation and column meanings: `types.md`. The card is the source of truth: copy the card, never these tables.

Attachment tags follow the Studio orientation read of 2026-09-29 (`placement.md` 3 and 11): a pro card's identity attachment is measured [M Studio]; a Candy card's identity is the same rule taken as [Choice]; "contradicted" marks a card value the read disproved (fix it in your copy). Chapter notes below that still say "[needs Studio read]" about an attachment's axes are superseded by that read; open engine questions are in `studio-checks.md`.

## Contents

- [`body.limb_aura`: Limb aura](#body-limb-aura-limb-aura)
- [`body.anchor_aura`: Frame aura (RNG style)](#body-anchor-aura-frame-aura-rng-style)
- [`body.pet_aura`: Object and pet aura](#body-pet-aura-object-and-pet-aura)
- [`body.head_accent`: Head accent](#body-head-accent-head-accent)
- [`body.heal_buff`: Heal and buff](#body-heal-buff-heal-and-buff)
- [`body.shield`: Shield](#body-shield-shield)
- [`body.hold`: Charge and hold](#body-hold-charge-and-hold)
- [`body.entity`: Particle-built entity](#body-entity-particle-built-entity)
- [`body.freeze`: Freeze and frost status](#body-freeze-freeze-and-frost-status)

## `body.limb_aura`: Limb aura

Props chapter 2.8. Cards: `body.limb_aura/pro.json` (PASS), `body.limb_aura/candy.json` (WAIVED).

**Stack** back to front:
- AuraDark (dark core 0.74×, Z −1.05);
- AuraLight and BackGlow (Z −1);
- the body itself (Z 0);
- Embers (Z 4).

One emitter per body Part. Loops carry no attributes; the apply burst is Embers 25 at 0 and BackGlow 2 at +100 ms. Library auras run a median of 295 live [M].

**Placement.**

```
          ( H )    Head 2x1x1 or 1.2 mesh: emitter parented to the Part (Box volume = the head)
    [ L ][ T ][ R ]  Torso 2x2x1, arms 1x2x1: one AuraLight + one AuraDark in EACH part (x6 copies)
         [L][R]      legs 1x2x1
      BackGlow  = one card at the Torso attachment (0, 0, 0), Z -1, Size 4.5 (1.8 H), opacity <= 0.26
      Embers    = the same parts, Direction Bottom, Z 4 (dots in front are allowed, U5.4)
```

- **Emit from the Parts, not from attachments.** The Box volume of each limb places the wisps on the silhouette with no offsets [M]. The per-limb Size is 1.1–1.44 (0.44–0.58 H) and life 1, with overlap Rate × Life = 11–20 per part [M].
- **Z decides body cover** (U5.4). At Z −1 / −1.05 the Yona body flickers 4.6%; the Poison layer at Z +1 covers 42% [S]. Fire-Aura-01 uses −2 on head and torso and −1 on limbs [M].
- **InAndOut on a Box volume** makes the wisps hug the limb surface, drifting both ways [M].
- **TimeScale 0.6** slows the 8x8 flipbook to 64 × 0.6 ÷ 1 = 38 fps and the motion with it [M][E?].
- **Minimal alternative:** Fire-Aura-01 with one layer per part, Rate 20, Size 1.1 constant, LE 0.5, Br 2: 120 live [M].

**Timeline.**

A loop while the aura is on: each wisp is born at Size 0.313 hidden, peaks at opacity 1 at 0.49–0.6 of life, and dies hidden at 1 s (triangle-plateau). On apply: Embers 25 at 0 ms, BackGlow 2 at +100 ms.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 4 roles, 3 of them on all 6 parts: 186 live (AuraLight 11 × 1 s and AuraDark 20 × 1 s on each part) plus an apply burst of 152 (Embers 25 on each part, BackGlow 2). v1 printed 561 by counting the Embers' preview Rate 92 as a loop; the recipe fires them once (U10.2). Above the 150 roller cap: a library showcase, not a budget.
- **Candy (roller aura)** [Choice]:
  - AuraLight tier colour at LE 0.3, Br 1.5, Rate 8, peak opacity 0.75;
  - InkRim 1.25× at Z −1.1, #0B0820, opacity 0.4 (Yona's dark core becomes an ink outline);
  - 4 Sparkles on apply;
  - a BackGlow;
  - a FloorSwirl for Mythic;
  - 96 live (Epic and Legendary) or 97 (Mythic), plus 25 apply particles at Legendary and Mythic, against the 150 roller cap (computed budget).
- **Tier ladder:**

  | Tier | Layers |
  |---|---|
  | Common | none |
  | Rare | AuraLight |
  | Epic | + InkRim |
  | Legendary | + Sparkles + BackGlow |
  | Mythic | + FloorSwirl |

- **R15:** use Head, UpperTorso, LowerTorso and the four upper limb parts (7 hosts) at Rate × 6/7 [Choice].

#### Card `templates/body.limb_aura/pro.json`: pro, 4 layers, PASS

- **Use:** Character aura drawn from every body part: a light wisp layer and a dark twin on each part, tiny motes in front, one soft glow behind the torso. Job ambience, class ambient, kind loop, focal `AuraLight`, viewers all, reduced motion keep.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `Head`:** Part, size (2, 1, 1) (existing); character: centre at HumanoidRootPart + (0, 1.5, 0); HRP centre 3 studs above the ground.
- **Part `Torso`:** Part, size (2, 2, 1) (existing); character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `Left Arm`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (-1.5, 0, 0); HRP centre 3 studs above the ground.
- **Part `Right Arm`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (1.5, 0, 0); HRP centre 3 studs above the ground.
- **Part `Left Leg`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (-0.5, -2, 0); HRP centre 3 studs above the ground.
- **Part `Right Leg`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (0.5, -2, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| TorsoMain | Torso | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AuraLight | body | Head,Torso,Left Arm,Right Arm, | FC Top | loop Rate 11 x1 copies | 1 | v 0..1 sp 5,5 D 5 TS 0.6 locked Box Volume InAndOut | 0.313>1.438 (grow fast start) | 1>0@0.486>0@0.605>1 (triangle) | #FFFFFF | 1 / 10 | -1 | -360..360 / -30..30 | kit.x.floss_wisp 8x8 OneShot |
| AuraDark | dark_twin | Head,Torso,Left Arm,Right Arm, | FC Top | loop Rate 20 x1 copies | 1 | v 0..2 sp 5,5 D 5 TS 0.6 locked Box Volume InAndOut | 0.313>1.062 (grow fast start) | 1>0@0.486>0@0.615>1 (triangle) | #0B0820 | 0.6 / 10 | -1.05 | -360..360 / -30..30 | kit.x.floss_wisp 8x8 OneShot |
| Embers | mote | Head,Torso,Left Arm,Right Arm, | FC Bottom | EC 25 x1 copies | 0.45..0.9 | v 0.001 sp 0,0 D 5 locked | 0>0.05±0.05@0.508>0 sq -0.1 const (mid pop) | 0 const (constant) | #FFFFFF | 1 / 3 | 4 | 0 / 0 | kit.sugar_dot |
| BackGlow | back_glow | TorsoMain | FC Front | EC 2 +100 ms x1 copies | 1.3 | v 0.001 sp 0,0 locked | 4.5 const (constant) | 1>0.736@0.499>1 (triangle) | #FFFFFF | 0.6 / 5 | -1 | -360..360 / 0 | kit.soft_halo |

- **Firing:** switch-off first (U10.2); **0 ms** AuraLight Enabled = true (loop, Rate 11), AuraDark Enabled = true (loop, Rate 20), Embers Emit(25); **100 ms** BackGlow Emit(2); cleanup 1500 ms; loop {"layers": ["AuraLight", "AuraDark"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 4 layers, 152 burst + 186 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, BackGlow, draws 9.0 studs).
- **Unknowns:** E1, E5, E8, E9, E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `AuraLight` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `AuraLight` G13: G13: the kit's kit.floss_boil is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note asks
  - `AuraDark` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `AuraDark` G13: G13: the kit's kit.floss_boil is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note asks
  - `Embers` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
- **Placement notes:** AuraLight, AuraDark and Embers are parented to each of the 6 body Parts (one emitter per part; the Box volume = the part) [M]

#### Card `templates/body.limb_aura/candy.json`: candy, 5 layers, WAIVED (waivers U10.5, U11)

- **Use:** Character aura drawn from every body part: a light wisp layer and a dark twin on each part, tiny motes in front, one soft glow behind the torso. Job ambience, class ambient, kind loop, focal `AuraLight`, viewers all, reduced motion keep, tiers Rare, Epic, Legendary, Mythic.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `Head`:** Part, size (2, 1, 1) (existing); character: centre at HumanoidRootPart + (0, 1.5, 0); HRP centre 3 studs above the ground.
- **Part `Torso`:** Part, size (2, 2, 1) (existing); character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `Left Arm`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (-1.5, 0, 0); HRP centre 3 studs above the ground.
- **Part `Right Arm`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (1.5, 0, 0); HRP centre 3 studs above the ground.
- **Part `Left Leg`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (-0.5, -2, 0); HRP centre 3 studs above the ground.
- **Part `Right Leg`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (0.5, -2, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| TorsoMain | Torso | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| FloorAtt | HumanoidRootPart | (0, -2.95, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AuraLight | body | Head,Torso,Left Arm,Right Arm, | FC Top | loop Rate 8 x1 copies | 1 | v 0..1 sp 5,5 D 5 TS 0.6 locked Box Volume InAndOut | 0.313>1.438 (grow fast start) | 1>0.25@0.486>0.25@0.605>1 (triangle) | #FF9F1C | 0.3 / 1.5 | -1 | -360..360 / -30..30 | kit.x.floss_wisp 8x8 OneShot |
| InkRim | dark_twin | Head,Torso,Left Arm,Right Arm, | FC Top | loop Rate 8 x1 copies | 1 | v 0..1 sp 5,5 D 5 TS 0.6 locked Box Volume InAndOut | 0.35>1.614 (grow fast start) | 1>0.6@0.486>0.6@0.605>1 (triangle) | #0B0820 | 0 / 1 | -1.1 | -360..360 / -30..30 | kit.x.floss_wisp 8x8 OneShot |
| Sparkles | mote | Head,Torso,Left Arm,Right Arm | FC Bottom | EC 3 x1 copies | 0.8..1.6 | v 0.001 sp 0,0 D 5 locked | 0>0.15±0.05@0.5>0 (mid pop) | 0 const (constant) | #FFFFFF | 0 / 1 | 4 | -15..15 / 0 | kit.sugar_dot |
| BackGlow | back_glow | TorsoMain | FC Front | EC 1 x1 copies | 1.4 | v 0.001 sp 0,0 locked | 4.5 const (constant) | 1>1@0.071>0.75@0.536>1 (triangle) | #FFFFFF | 0 / 1 | -1.2 | 0 / 0 | kit.soft_halo |
| FloorSwirl | ground | FloorAtt | VPerp Top | loop Rate 1.3 x1 copies | 1.2 | v 0.001 sp 0,0 locked | 4.5>5 (gentle swell) | 1>0.3@0.2>0.3@0.8>1 (plateau) | #FFFFFF | 0 / 1 | -1.3 | 180 / 0 | kit.frosting_ring 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** AuraLight Enabled = true (loop, Rate 8), InkRim Enabled = true (loop, Rate 8), Sparkles Emit(3), FloorSwirl Enabled = true (loop, Rate 1.3), BackGlow Emit(1); cleanup 1500 ms; loop {"layers": ["AuraLight", "InkRim", "FloorSwirl"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1300 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Rare 1 layers, 0 burst + 48 live / cap 150 pass; Epic 2 layers, 0 burst + 96 live / cap 150 pass; Legendary 4 layers, 13 burst + 96 live / cap 150 pass; Mythic 5 layers, 13 burst + 97.56 live / cap 150 pass.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, FloorSwirl, draws 10 studs).
- **Unknowns:** E1, E8, E9, E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `AuraLight` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `AuraLight` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `AuraLight` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note asks
  - `InkRim` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `InkRim` G13: G13: the kit's kit.floss_boil is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note asks
  - `InkRim` U4.6: host / drawn width >= 0.6 (the sprite no larger than its host)
  - `Sparkles` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `Sparkles` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Sparkles` U9.2: six limbs emitting at one beat is 6 attachments for one role (> 4 fails); the legs stay plain (the aura body still covers them)
  - `Sparkles` U0.2: the constant 0 is a decision, now written
  - `Sparkles` U1.4: into the role band 0.8-3.0 s (mote, loop) (scaled, the spread kept where the band allows)
  - `Sparkles` U2.6: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `Sparkles` U4.1: into the K3 band 0.05-0.15 (mote, loop) (the curve's shape kept)
  - `Sparkles` U10.1: X2: <= 15 per burst layer (3 x 4 copies)
  - ... 8 more in the card
- **Per tier:** `AuraLight` Color: Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6.
- **Placement notes:** R15: use Head, UpperTorso, LowerTorso and the four upper limb parts (7 hosts) with Rate x 6/7 [Choice]

## `body.anchor_aura`: Frame aura (RNG style)

Props chapter 2.9. Cards: `body.anchor_aura/pro.json` (PASS), `body.anchor_aura/candy.json` (WAIVED).

**Stack** Nothing is emitted from the body. A few large, slow cards and beams sit on HRP attachments:
- ground under the feet (Z 0);
- flanks at waist height (Z 2);
- a crown over the head (Z 2);
- two half-circle beams making a ground circle;
- uneven vertical pillar beams.

Library: 4–80 live; the pro recipe is 29 live [M].

**Placement.**

```
front view (HRP centre = 3 studs above the ground)
                    * CrownBurst / CrownStars   Top (0, 5, 0)  (RNG-Aura-03: (0, 3, 0))
                    |
  FlankStar *     [###]     * FlankStar       Left (4.5, 0.5, 0) / Right (-4.5, 0.5, 0) = 0.9 H to each side
            \      [###]     /                FlankBeamWideR/NarrowR: Right -> Top; NarrowL/WideL: Left -> Top (6.36 apart)
             \     | | |    /
   ===(========= FloorDisc/Ring ==========)=== Bottom (0, -3, 0); GroundCircleHalfA/B: RingA (0,-2.5,-3.751) -> RingB (0,-2.5,3.749)
        |  |  Pillar1..4: 3 / 5 / 4.5 / 3.5 studs up from four floor attachments
```

- **Frame, don't fill.** Side anchors sit 0.9 H out and the crown 2.5 studs over the head, so nothing covers the character [M][PLAYBOOK L4].
- **The steady pulse.** Every card is Rate 1.5 × life 1 with a plateau (0.29–0.70 of life) = one steady pulse every 0.67 s [M]. No attributes [M].
- **Ground circle from beams.** Two beams on the same attachment pair (7.5 apart) with CurveSize −5 / +5 (HalfA) and +5 / −5 (HalfB); |CurveSize| = 0.67 × distance makes two half circles [M]. The opposite signs need both end Axes to point the same way (U9.3); the table gives both ends Axis +X [I].
- **Pillars** have lengths 3 / 5 / 4.5 / 3.5 on purpose (uneven heights) [M]. Each far end is its floor attachment + (0, length, 0), inferred from the catalog distance [I].

**Timeline.**

A loop with no apply burst.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 6 card layers (FlankStar and FlankCircle on both flanks) + 10 beams (4 flank beams, 2 ground-circle halves, 4 pillars), 29 live.
- **Candy (Legendary and Mythic roller frame)** [Choice]:
  - FloorRing at (0, −2.95, 0);
  - FlankStar Size 1.2 at ±3.5 (inside 1.5 H, so it never crosses the roll bar);
  - FlankTwinkle for Mythic;
  - 4.5 live at Legendary, 10.1 at Mythic, against a 60 cap (computed budget).
  - No crown: the RollTag billboard spans root +2.8..+5.0, so a crown would touch it.
  - No beams until the Studio test (Q2).
  - LE 0 with colour textures.

#### Card `templates/body.anchor_aura/pro.json`: pro, 16 layers, PASS

- **Use:** RNG-style frame aura: a few large, slow cards and beams on attachments around the HumanoidRootPart (ground under the feet, flanks at waist height, a crown over the head). Nothing is emitted from the body. Job ambience, class ambient, kind loop, focal `CrownBurst`, viewers all, reduced motion keep.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Bottom | HumanoidRootPart | (0, -3, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Left | HumanoidRootPart | (4.5, 0.5, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Right | HumanoidRootPart | (-4.5, 0.5, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Top | HumanoidRootPart | (0, 5, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| RingA | HumanoidRootPart | (0, -2.5, -3.751) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| RingB | HumanoidRootPart | (0, -2.5, 3.749) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Pillar1A | HumanoidRootPart | (-1.5, -3, -2.251) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Pillar1B | HumanoidRootPart | (-1.5, 0, -2.251) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Pillar2A | HumanoidRootPart | (2, -3, -1.251) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Pillar2B | HumanoidRootPart | (2, 2, -1.251) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Pillar3A | HumanoidRootPart | (1, -3, 1.749) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Pillar3B | HumanoidRootPart | (1, 1.5, 1.749) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Pillar4A | HumanoidRootPart | (-2, -3, 0.749) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Pillar4B | HumanoidRootPart | (-2, 0.5, 0.749) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FloorDisc | ground | Bottom | VPerp Top | loop Rate 1.5 x1 copies | 1 | v 0.001 sp 0,0 locked | 0>3.155 (linear grow) | 1>0@0.293>0@0.497>0@0.701>1 (plateau) | #D174FF | 1 / 5 | 0 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| FloorRing | ground | Bottom | VPerp Top | loop Rate 1.5 x1 copies | 1 | v 0.001 sp 0,0 locked | 4.2 const (constant) | 1>0@0.497>1 (triangle) | #D174FF | 1 / 5 | 0 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| FlankStar | frame | Left,Right | FC Top | loop Rate 1.5 x1 copies | 1 | v 0.001 sp 0,0 locked | 2 const (constant) | 1>0@0.293>0@0.497>0@0.701>1 (plateau) | #FFDD54 | 1 / 5 | 2 | 0 / 0 | kit.candy_star |
| FlankCircle | frame | Left,Right | FC Top | loop Rate 1.5 x1 copies | 1 | v 0.001 sp 0,0 locked | 0>2.5 (linear grow) | 1>0@0.293>0@0.497>0@0.701>1 (plateau) | #FFDD54 | 1 / 5 | 2 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| CrownBurst | frame | Top | FC Top | loop Rate 5 x1 copies | 1 | v 0.001 sp 0,0 locked | 3>0@0.007>3.981 (linear grow) | 1>0@0.293>0@0.497>0@0.701>1 (plateau) | #FFDD54 | 1 / 5 | 2 | -360..360 / -500 | kit.sugar_dot |
| CrownStars | glint | Top | FC Top | loop Rate 15 x1 copies | 1 | v 4 sp 360,360 locked | 0>0.874 (linear grow) | 1>0@0.293>0@0.497>0@0.701>1 (plateau) | #FFDD54 | 1 / 5 | 2 | -360..360 / 0 | kit.candy_star |

| Strip | Role | a0 > a1 (far end) | Geometry | Texture mode | Transparency | Color | LE / Br | Z | Fire | Texture, axis |
|---|---|---|---|---|---|---|---|---|---|---|
| FlankBeamWideR | beam | Right > Top ([M] Top) | W 0.5>5, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 3 | 0 const | #FFFF5D>#FFFF5D | 1 / 10 | 0 | loop | kit.strand_strip U |
| FlankBeamNarrowR | beam | Right > Top ([M] Top) | W 0.5>3, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 3 | 0 const | #FFFF5D>#FFFF5D | 1 / 10 | 0 | loop | kit.strand_strip U |
| FlankBeamNarrowL | beam | Left > Top ([M] Top) | W 0.5>3, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 3 | 0 const | #FFFF5D>#FFFF5D | 1 / 10 | 0 | loop | kit.strand_strip U |
| FlankBeamWideL | beam | Left > Top ([M] Top) | W 0.5>5, Curve 0/0, Seg 10, FaceCam True | Stretch len 1 speed 3 | 0 const | #FFFF5D>#FFFF5D | 1 / 10 | 0 | loop | kit.strand_strip U |
| GroundCircleHalfA | beam | RingA > RingB ([I from attachmentDistan) | W 7.5>7.5, Curve -5/5, Seg 50, FaceCam False | Stretch len 1 speed 1 | 0.5 const | #D174FF>#D174FF | 1 / 5 | 0 | loop | kit.strand_strip U |
| GroundCircleHalfB | beam | RingA > RingB ([I from attachmentDistan) | W 7.5>7.5, Curve 5/-5, Seg 50, FaceCam False | Stretch len 1 speed 1 | 0.5 const | #D174FF>#D174FF | 1 / 5 | 0 | loop | kit.strand_strip U |
| Pillar1 | beam | Pillar1A > Pillar1B ([I] Pillar1A + (0, 3, 0)) | W 2>2, Curve 0/0, Seg 50, FaceCam True | Stretch len 1 speed 1 | 0>0@0.701>1 | #D174FF>#D174FF | 1 / 5 | 0 | loop | kit.strand_strip U |
| Pillar2 | beam | Pillar2A > Pillar2B ([I] Pillar2A + (0, 5, 0)) | W 2>2, Curve 0/0, Seg 50, FaceCam True | Stretch len 1 speed 1 | 0>0@0.701>1 | #D174FF>#D174FF | 1 / 5 | 0 | loop | kit.strand_strip U |
| Pillar3 | beam | Pillar3A > Pillar3B ([I] Pillar3A + (0, 4.5, ) | W 2>2, Curve 0/0, Seg 50, FaceCam True | Stretch len 1 speed 1 | 0>0@0.701>1 | #D174FF>#D174FF | 1 / 5 | 0 | loop | kit.strand_strip U |
| Pillar4 | beam | Pillar4A > Pillar4B ([I] Pillar4A + (0, 3.5, ) | W 2>2, Curve 0/0, Seg 50, FaceCam True | Stretch len 1 speed 1 | 0>0@0.701>1 | #D174FF>#D174FF | 1 / 5 | 0 | loop | kit.strand_strip U |

- **Firing:** switch-off first (U10.2); **0 ms** FloorDisc Enabled = true (loop, Rate 1.5), FloorRing Enabled = true (loop, Rate 1.5), FlankStar Enabled = true (loop, Rate 1.5), FlankCircle Enabled = true (loop, Rate 1.5), CrownBurst Enabled = true (loop, Rate 5), CrownStars Enabled = true (loop, Rate 15), FlankBeamWideR Enabled = true (loop), FlankBeamNarrowR Enabled = true (loop), FlankBeamNarrowL Enabled = true (loop), FlankBeamWideL Enabled = true (loop), GroundCircleHalfA Enabled = true (loop), GroundCircleHalfB Enabled = true (loop), Pillar1 Enabled = true (loop), Pillar2 Enabled = true (loop), Pillar3 Enabled = true (loop), Pillar4 Enabled = true (loop); cleanup on stop + 1100 ms; loop {"layers": ["FloorDisc", "FloorRing", "FlankStar", "FlankCircle", "CrownBurst", "CrownStars", "FlankBeamWideR", "FlankBeamNarrowR", "FlankBeamNarrowL", "FlankBeamWideL", "GroundCircleHalfA", "GroundCircleHalfB", "Pillar1", "Pillar2", "Pillar3", "Pillar4"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 6 layers, 0 burst + 29 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, FloorRing, draws 8.4 studs).
- **Unknowns:** E9, E18, E19, Q2 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `FloorDisc` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `FloorRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `FlankStar` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `FlankCircle` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `FlankCircle` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
- **Placement notes:** Built from two units: RNG-Aura-01 (floor, ring beams, pillars) and RNG-Aura-02 (flanks, crown). Neither unit has a capture [M only].

#### Card `templates/body.anchor_aura/candy.json`: candy, 3 layers, WAIVED (waivers U10.5, U11)

- **Use:** RNG-style frame aura: a few large, slow cards and beams on attachments around the HumanoidRootPart (ground under the feet, flanks at waist height, a crown over the head). Nothing is emitted from the body. Job ambience, class ambient, kind loop, focal `FloorRing`, viewers all, reduced motion keep, tiers Legendary, Mythic.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Floor | HumanoidRootPart | (0, -2.95, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| FlankL | HumanoidRootPart | (3.5, 0.5, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| FlankR | HumanoidRootPart | (-3.5, 0.5, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FloorRing | ground | Floor | VPerp Top | loop Rate 1 x1 copies | 1.5 | v 0.001 sp 0,0 locked | 3.2>4 (gentle swell) | 1>0.2@0.293>0.2@0.701>1 (plateau) | #FFFFFF | 0 / 1 | -1.1 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| FlankStar | frame | FlankL,FlankR | FC Top | loop Rate 1 x1 copies | 1.05..1.95 | v 0.001 sp 0,0 locked | 0>0.927@0.25>0.927@0.75>0 (custom, nearest mid pop) | 1>0@0.293>0@0.701>1 (plateau) | #FFFFFF | 0 / 1 | -1 | -10..10 / 0 | kit.candy_star |
| FlankTwinkle | glint | FlankL,FlankR | FC Top | loop Rate 2 x1 copies | 1..1.4 | v 1..2 sp 180,180 locked | 0>0.247@0.25>0.247@0.75>0 (custom, nearest mid pop) | 1>0.2@0.25>0.2@0.75>1 (plateau) | #FFFFFF | 0 / 1 | 2 | -15..15 / 0 | kit.needle_twinkle.single |

- **Firing:** switch-off first (U10.2); **0 ms** FloorRing Enabled = true (loop, Rate 1), FlankStar Enabled = true (loop, Rate 1), FlankTwinkle Enabled = true (loop, Rate 2); cleanup on stop + 1600 ms; loop {"layers": ["FloorRing", "FlankStar", "FlankTwinkle"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1600 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Legendary 2 layers, 0 burst + 5.4 live / cap 150 pass; Mythic 2 layers, 0 burst + 11 live / cap 150 pass.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, FloorRing, draws 8 studs).
- **Unknowns:** E9, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `FloorRing` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `FloorRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `FloorRing` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - `FlankStar` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `FlankStar` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `FlankStar` U4.1: to the edge of the role ladder 0.3-0.625 (glint, loop) (the smallest change; the curve's shape kept)
  - `FlankStar` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - `FlankStar` TM5: +-30 % about the mean: particles born together no longer die together (the loop does not pulse)
  - `FlankTwinkle` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `FlankTwinkle` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `FlankTwinkle` U1.1: a pedestal twinkle is the kit's #3 needle twinkle, not a second candy-star emitter at the same Z
  - `FlankTwinkle` G13: G13: the kit's kit.needle_twinkle is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a ParticleEmitter
  - `FlankTwinkle` U5.4: body rule: a glint or mote <= 0.1 H may sit in front of the body; this one was just over, so it shrinks and keeps its Z
  - variant waiver U11: a floor ring lies flat and reads 22 deg from booth_wide (< 25): an ellipse about 0.37 as tall as wide. The U11 remedy (a FacingCamera twin o
  - ... 1 more in the card

## `body.pet_aura`: Object and pet aura

Props chapter 2.10. Cards: `body.pet_aura/pro.json` (PASS), `body.pet_aura/candy.json` (WAIVED).

**Stack** front to back, on one centre attachment in 0.05 Z steps [M]:
| Layer | ZOffset |
|---|---|
| Hearts | 0.15 |
| Emblem | 0.1 |
| Ring | 0.05 |
| InnerGlow | −0.4 |
| Swirl | −0.45 |
| DarkCore (Br 0.01) | −0.5 |
| BigGlow | −1 |
| CrownFlame (FacingCameraWorldUp, crown attachment) | −3 / −4 |

It breathes: every card runs Rate 1 × life 1.5–2.2 with a plateau.

**Placement.**

```
        ^ ^ ^   CrownFlame: crown attachment (0, 1.66, 0) = 0.47 x the 3.5-stud host above centre, WorldUp, Z -3/-4
      ( (***) )  Ring 5 / Emblem 1.8 / Hearts from the host volume (Z 0.05-0.15)
     (  (###)  ) InnerGlow 3 -> 2.4, Swirl, DarkCore 2.05 (Br 0.01 = the "hole")
      (       )  BigGlow Size 13 (5.2 H) at Z -1, Br 1.5: big means dim
```

- **Uniform scale** (the Void rule): every Size, Speed, Acceleration and offset is a multiple of the host size (Void 0.763); Lifetime, Drag, Rate and curves stay round [M].
- **The DarkCore** is the pink card at Br 0.01: a near-black disc the glows sit around [M].
- **Symbols** (Emblem 1.8) are ≥ 0.7 so they read [PLAYBOOK K3]. The 0.25 satellite hearts read as dots at gameplay distance [S].

**Timeline.**

A loop. Cards overlap about 1.5–2.2, so the aura never blinks.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 8 layers, 26 live on average (29.8 counted at Lifetime.max).
- **Candy (Legendary and Mythic altar pet)** [Choice]:
  - Halo at 1.1–1.2 s (s = the pet height);
  - PulseRing for Mythic;
  - 2 Twinkles per second, on an invisible Part around the pet (section 5 fix);
  - 5.2 live at Legendary, 6.2 at Mythic, against a 60 cap. The Halo and PulseRing Size keys and the Twinkle peak (0.63 at s = 3.5) are written as numbers.
  - No dark core, emblem or crown flames: the pet is the centre and the emblem.

#### Card `templates/body.pet_aura/pro.json`: pro, 8 layers, PASS

- **Use:** Aura around a small object or pet: static cards stacked at one centre attachment (glow, core, rings, emblem), a few motes from the object's volume and upright flames on a crown attachment. It breathes: every card has Rate x Life 1.5-2.2 and a plateau. Job ambience, class ambient, kind loop, focal `CrownFlame`, viewers all, reduced motion keep.
- **Anchor:** follow `PetRoot`; the object's centre (invisible cube the size of the object). Camera `booth_wide`.
- **Host `PetRoot`:** Part, size (3.5, 3.5, 3.5), Transparency 1, facing anchor; the object's centre (invisible cube the size of the object).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Centre | PetRoot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Crown | PetRoot | (0, 1.66, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| BigGlow | back_glow | Centre | FC Top | loop Rate 1 x1 copies | 2.2 | v 0 sp 0,0 | 13 const (constant) | 1>0@0.2>0@0.8>1 (plateau) | #FF557F | 0 / 1.5 | -1 | 0 / 0 | kit.soft_halo |
| DarkCore | dark_core | Centre | FC Top | loop Rate 1 x1 copies | 1.5 | v 0 sp 0,0 | 2.05 const (constant) | 1>0@0.2>0@0.8>1 (plateau) | #FF007F | 0 / 0.01 | -0.5 | -360..360 / -180..180 | kit.soft_halo |
| InnerGlow | back_glow | Centre | FC Top | loop Rate 1 x1 copies | 2.2 | v 0 sp 0,0 | 3>2.375 (custom, nearest gentle swell) | 1>0@0.213>0@0.729>1 (plateau) | #FF557F | 2 / 5 | -0.4 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| Swirl | ring | Centre | FC Top | loop Rate 1 x1 copies | 2.2 | v 0 sp 0,0 | 2.75>3.375 (gentle swell) | 1>0.313@0.194>0.35@0.705>1 (plateau) | #FF557F | 0 / 3.65 | -0.45 | 0 / 0 | kit.x.swirl_ring 8x8 OneShot |
| Ring | ring | Centre | FC Top | loop Rate 1 x1 copies | 2.2 | v 0 sp 0,0 | 5>5.125 (gentle swell) | 1>0.694@0.197>0.625@0.701>1 (plateau) | #FF557F | 0 / 3.65 | 0.05 | 10 / 10 | kit.frosting_ring 4x4 OneShot |
| Emblem | symbol | Centre | FC Top | loop Rate 1 x1 copies | 2.2 | v 0 sp 0,0 | 1.8 const (constant) | 1>0@0.2>0@0.8>1 (plateau) | #FF557F | 0 / 6 | 0.1 | 0 / 0 | kit.heart_sticker |
| Hearts | mote | PetRoot | FCUp Top | loop Rate 10 x1 copies | 0.5..0.85 | v 0.5..3 sp 0,0 D 1 | 0>0.25±0.25@0.25>0 (early pop) | 0 const (constant) | #FF557F | 0 / 15 | 0.15 | 0 / 0 | kit.heart_sticker |
| CrownFlame | flame_crown | Crown | FCUp Top | loop Rate 4 x2 copies | 0.6..1.1 | v 0 sp 0,0 locked | 4 const (constant) | 1>0@0.2>0@0.8>1 (plateau) | #FF557F | 0 / 15 | -3 | -5..5 / 0 | kit.floss_boil 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** BigGlow Enabled = true (loop, Rate 1), DarkCore Enabled = true (loop, Rate 1), InnerGlow Enabled = true (loop, Rate 1), Swirl Enabled = true (loop, Rate 1), Ring Enabled = true (loop, Rate 1), Emblem Enabled = true (loop, Rate 1), Hearts Enabled = true (loop, Rate 10), CrownFlame Enabled = true (loop, Rate 4); cleanup on stop + 2300 ms; loop {"layers": ["BigGlow", "DarkCore", "InnerGlow", "Swirl", "Ring", "Emblem", "Hearts", "CrownFlame"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 2300 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 8 layers, 0 burst + 29.8 live.
- **Scale:** reference 26 studs (the largest drawn layer: BigGlow at 26 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Swirl` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `Emblem` G13: G13: the kit's kit.heart_sticker is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout
  - `Hearts` G13: G13: the kit's kit.heart_sticker is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout

#### Card `templates/body.pet_aura/candy.json`: candy, 3 layers, WAIVED (waivers U10.5)

- **Use:** Aura around a small object or pet: static cards stacked at one centre attachment (glow, core, rings, emblem), a few motes from the object's volume and upright flames on a crown attachment. It breathes: every card has Rate x Life 1.5-2.2 and a plateau. Job ambience, class ambient, kind loop, focal `PulseRing`, viewers all, reduced motion keep, tiers Legendary, Mythic.
- **Anchor:** follow `PetRoot`; the pet's root centre; s = pet height (3.5 below). Camera `booth_wide`.
- **Host `PetRoot`:** Part, size (3.5, 3.5, 3.5), Transparency 1, facing anchor; the pet's root centre; s = pet height (3.5 below).
- **Part `TwinkleBox`:** Part, size (4.2, 4.2, 4.2); centred on PetRoot, welded (1.2 x s).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Centre | PetRoot | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Halo | back_glow | Centre | FC Top | loop Rate 1 x1 copies | 2.2 | v 0 sp 0,0 locked | 3.85>4.2 (gentle swell) | 1>0.45@0.2>0.45@0.8>1 (plateau) | #FFFFFF | 0 / 1 | -1 | 0..360 / 0 | kit.soft_halo |
| PulseRing | ring | Centre | FC Top | loop Rate 0.8 x1 copies | 2 | v 0 sp 0,0 locked | 3.15>4.55 (gentle swell) | 1>0.5@0.2>0.6@0.7>1 (plateau) | #FFFFFF | 0 / 1 | -1.2 | -15..15 / 0 | kit.frosting_ring 4x4 OneShot |
| Twinkles | glint | TwinkleBox | FC Front | loop Rate 2 x1 copies | 1..1.5 | v 0 sp 0,0 Box Surface Outward | 0>0.63@0.25>0.63@0.75>0 (custom, nearest mid pop) | 1>0@0.25>0@0.75>1 (plateau) | #FFFFFF | 0 / 1 | -1.1 | -15..15 / 0 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** Halo Enabled = true (loop, Rate 1), PulseRing Enabled = true (loop, Rate 0.8), Twinkles Enabled = true (loop, Rate 2); cleanup on stop + 2300 ms; loop {"layers": ["Halo", "PulseRing", "Twinkles"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 2300 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Legendary 2 layers, 0 burst + 5.2 live / cap 60 pass; Mythic 3 layers, 0 burst + 6.8 live / cap 60 pass.
- **Scale:** reference 9.1 studs (the largest drawn layer: PulseRing at 9.1 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E9, E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Halo` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Halo` U2.6: section 3 #13: the sprites of one emitter never share one angle
  - `Halo` U3.6: a ring, glow or core rides its moving host
  - `PulseRing` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `PulseRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `PulseRing` U2.6: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `PulseRing` U3.6: a ring, glow or core rides its moving host
  - `PulseRing` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - `PulseRing` U10.4: section 3 #31: Rate x Lifetime >= 1.5 (0.8 x 2 s), so the loop never blinks empty
  - `Twinkles` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Twinkles` U3.6: the free particles are the wake
  - `Twinkles` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - variant waiver U10.5: a slow ambient ring: its 16 kit frames (a slow thinning) spread over 2.0 s = 8 fps (< 16). Reaching 16 fps would cut the life to 1 s and dou

## `body.head_accent`: Head accent

Props chapter 2.11. Cards: `body.head_accent/pro.json` (PASS), `body.head_accent/candy.json` (PASS).

**Stack** One flat card on the face plane.:


**Placement.**

- **The card:** a Head attachment at (0, 0, −0.6), 0.1 studs in front of the face of a 2 × 1 × 1 head, VelocityPerpendicular Front, Size 0.7 (0.28 H), Z 0.1 [M].
- **Glowing eyes** use two attachments at (−0.115, 0.261, −0.6) and (0.103, 0.261, −0.6), Size 0.4 [M].
- **Rate 6 × life 0.5 = overlap 3** with a triangle fade: the card never blinks [M]. Constant Transparency 0 at overlap 1.5 visibly pops (Flamming-Eyes-01) [S].

**Timeline.**

Enabled while the state lasts. No attributes.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 1 layer, 3 live.
- **Candy** [Choice]:
  - a colour texture with an ink stroke, Color white, Br 1;
  - the pro timing kept exactly;
  - R15 head at (0, 0, −0.7);
  - the card stays inside the head silhouette + 0.35 studs, so it never meets the RollTag.

#### Card `templates/body.head_accent/pro.json`: pro, 1 layers, PASS

- **Use:** Emotion or state mark on the face (anger vein, sweat, glowing eyes): one flat card on the face plane. Job ambience, class ambient, kind loop, focal `Accent`, viewers all, reduced motion keep.
- **Anchor:** character `character.Head`; character: centre at HumanoidRootPart + (0, 1.5, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `Head`:** Part, size (2, 1, 1), facing anchor; character: centre at HumanoidRootPart + (0, 1.5, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Face | Head | (0, 0, -0.6) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Accent | head_accent | Face | VPerp Front | loop Rate 6 x1 copies | 0.5 | v 0.001 sp 0,0 locked | 0.7 const (constant) | 1>0@0.499>1 (triangle) | #D91212 | 0 / 5 | 0.1 | 0 / 0 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** Accent Enabled = true (loop, Rate 6); cleanup on stop + 600 ms; loop {"layers": ["Accent"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 600 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 1 layers, 0 burst + 3 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, Accent, draws 1.4 studs).
- **Unknowns:** E13 (studio-checks.md).

#### Card `templates/body.head_accent/candy.json`: candy, 1 layers, PASS

- **Use:** Emotion or state mark on the face (anger vein, sweat, glowing eyes): one flat card on the face plane. Job ambience, class ambient, kind loop, focal `Emote`, viewers all, reduced motion keep.
- **Anchor:** character `character.Head`; character: centre at HumanoidRootPart + (0, 1.5, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `Head`:** Part, size (2, 1, 1), facing anchor; character: centre at HumanoidRootPart + (0, 1.5, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Face | Head | (0, 0, -0.6) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Emote | head_accent | Face | VPerp Front | loop Rate 6 x1 copies | 0.5 | v 0.001 sp 0,0 locked | 0.7 const (constant) | 1>0@0.5>1 (triangle) | #FFFFFF | 0 / 1 | 0.1 | 0 / 0 | kit.heart_sticker |

- **Firing:** switch-off first (U10.2); **0 ms** Emote Enabled = true (loop, Rate 6); cleanup on stop + 600 ms; loop {"layers": ["Emote"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 600 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Common 1 layers, 0 burst + 3 live / cap 300 pass.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, Emote, draws 1.4 studs).
- **Unknowns:** E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Emote` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Emote` U4.1: the texture role kit.heart_sticker draws a symbol; the study's words read as other

## `body.heal_buff`: Heal and buff

Props chapter 2.12. Cards: `body.heal_buff/pro.json` (PASS), `body.heal_buff/candy.json` (WAIVED).

**Stack** - **Loop:** two RiseRings (VelocityPerpendicular Top from a feet Part, Z 0) and StarSparks from the Torso volume (Z 2).
- **Apply burst:** ApplyCrosses (Z 1) and ApplyShock (Z 3) at 0 ms, ApplyGlow (Z −1) at +100 ms, ApplyCubes (Z 2) at +500 ms.

**Placement.**

```
      [###]   <- rings stop at the chest (t 0.56 s) and have shrunk to 0.75
      [###]      StarSparks from the Torso Part volume, Z 2
      [###]      ApplyCrosses (symbols 0.81) at the Torso attachment, Z 1
       | |
   ===(===)===  RiseRingA/B: VPerp Top on an invisible 1x1x1 Part at the feet, Speed 3-6, Size 3.1 -> 0.75
```

- **Rings rise and shrink.** They leave the feet at 0.02 s and reach the chest at 0.56 s [S]. Speed 3–6 with no Drag; Size 3.06 → 2 @0.64 → 0.75 [M].
- **Status variant (Poisoned).** One darkening backdrop at the Torso: Size 0 → 4.5 → 6.3, #068600, LE 0, Br 1.1, Z −1. The body stays clear (flicker 4%) [M][S].
- **LE −5 on the crosses** renders pale mint over the sky, not ink [S]: negative LE is not a darkener on bright backdrops.

**Timeline.**

The loop runs while the buff lasts. Apply beats: 0 / 100 / 500 ms [M].

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 7 layers, 40 live plus the apply burst.
- **Candy (luck boost)** [Choice]:
  - gold #FFC93C LuckRing at Rate 3, Speed 2–3, stopping below the RollTag;
  - 3 LuckGlints per second;
  - apply: 8 ApplySparkles at 0 and 1 ApplyGlow at +100 ms (2 beats, not 3);
  - 6.6 live plus 9 apply particles against a 60 cap.
  - No negative LE.

#### Card `templates/body.heal_buff/pro.json`: pro, 7 layers, PASS

- **Use:** Status loop on a character (heal, regen, poison, buff) plus the one-time apply burst that starts it. Job ambience, class ambient, kind loop, focal `ApplyShock`, viewers all, reduced motion keep.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `Torso`:** Part, size (2, 2, 1) (existing); character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `FeetPart`:** Part, size (1, 1, 1); HRP + (0, -2.5, 0) [I: the capture shows the rings rising from the feet; why Inward + Bottom rings rise is Studio check SC.4]; welded to the HRP.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| TorsoMain | Torso | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RiseRingA | rising_ring | FeetPart | VPerp Top | loop Rate 10 x1 copies | 1 | v 3..6 sp 10,-10 locked | 3.062±1.881>2±1.762@0.642>0.75±0.75 (partial shrink) | 1>0.7±0.015@0.17>0.031±0.031@0.225>0@0.285>0@0.702>0.913±0.06@0.837>1 (custom, nearest plateau) | #1AFF1A | 0.4 / 10 | 0 | -180..180 / 200..400 | kit.x.swirl_ring |
| RiseRingB | rising_ring | FeetPart | VPerp Top | loop Rate 10 x1 copies | 1 | v 3..5 sp 10,-10 locked | 3.125>1.375±1.375@0.417>0.938±0.938 (custom, nearest linear shrink) | 1>0.031±0.031@0.225>0.256±0.059@0.629>0.913±0.06@0.837>1 (early-peak triangle) | #21FF21 | 1 / 10 | 0 | -180..180 / 100..300 | kit.x.swirl_ring |
| StarSparks | glint | Torso | FC Top | loop Rate 20 x1 copies | 1 | v 5..10 sp 180,-180 D 3 a (0,3,0) | 0>0.687±0.687@0.149>0 (early pop) | 0 const (constant) | #00FF26 | 1 / 10 | 2 | -30..30 / -30..30 | kit.candy_star |
| ApplyCrosses | symbol | TorsoMain | FC Top | EC 12 x1 copies | 1 | v 35 sp 360,360 D 5 locked | 0>0.813±0.813@0.139>0.813@0.791>0 (custom, nearest gentle swell) | 0>0@0.496>0.212 (custom, nearest fade-in hold) | #59FF59/#6AFF7B | -5 / 5 | 1 | -5..5 / -15..15 | kit.heart_sticker |
| ApplyShock | shell | TorsoMain | FC Front | EC 1 x1 copies | 1 | v 0.01 sp 0,0 locked | 0.437>7.813@0.495>10 (grow fast start) | 0 const (constant) | #6AFF7B | 0.6 / 5 | 3 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| ApplyGlow | back_glow | TorsoMain | FC Front | EC 2 +100 ms x1 copies | 1.3 | v 0.001 sp 0,0 locked | 4.5 const (constant) | 1>0.736@0.499>1 (triangle) | #6AFF7B | 0.6 / 5 | -1 | -360..360 / 0 | kit.soft_halo |
| ApplyCubes | mote | TorsoMain | FC Top | EC 20 +500 ms x1 copies | 1..1.5 | v 25 sp -360,360 D 7 a (0,5,0) locked | 0>0.65±0.65@0.25>0 (early pop) | 0 const (constant) | #6AFF7B | 0.6 / 5 | 2 | -360..360 / -300..300 | kit.candy_bits 2x2 Loop 0fps SR |

- **Firing:** switch-off first (U10.2); **0 ms** RiseRingA Enabled = true (loop, Rate 10), RiseRingB Enabled = true (loop, Rate 10), StarSparks Enabled = true (loop, Rate 20), ApplyCrosses Emit(12), ApplyShock Emit(1); **100 ms** ApplyGlow Emit(2); **500 ms** ApplyCubes Emit(20); cleanup 2100 ms; loop {"layers": ["RiseRingA", "RiseRingB", "StarSparks"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 7 layers, 35 burst + 40 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, ApplyShock, draws 20 studs).
- **Unknowns:** E1, E7, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `RiseRingA` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `RiseRingB` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `ApplyCubes` G13: G13: the kit's kit.candy_bits is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N

#### Card `templates/body.heal_buff/candy.json`: candy, 4 layers, WAIVED (waivers U11)

- **Use:** Status loop on a character (heal, regen, poison, buff) plus the one-time apply burst that starts it. Job ambience, class ambient, kind loop, focal `LuckRing`, viewers all, reduced motion keep.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `Torso`:** Part, size (2, 2, 1) (existing); character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Luck | HumanoidRootPart | (0, -2.8, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| TorsoMain | Torso | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| LuckRing | rising_ring | Luck | VPerp Top | loop Rate 3 x1 copies | 1.2 | v 0.01 sp 10,10 locked | 2.2>1.5@0.64>0.6 (partial shrink) | 1>0.3@0.225>0.3@0.7>0.9@0.84>1 (custom, nearest plateau) | #FFC93C | 0 / 1.2 | -1.1 | -180..180 / 100..200 | kit.x.swirl_ring |
| LuckGlints | glint | Torso | FC Top | loop Rate 3 x1 copies | 0.8..1.486 | v 2.8..5.6 sp 180,180 D 4.2 a (0,2,0) | 0>0.247@0.15>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 1 | 2 | -15..15 / -15..15 | kit.candy_star |
| ApplySparkles | glint | TorsoMain | FC Top | EC 8 x1 copies | 0.8..1 | v 12..18 sp 360,360 D 6 locked | 0>0.247@0.15>0.223@0.8>0 (custom, nearest early pop) | 0 const (constant) | #FFFFFF | 0 / 1 | 1 | -15..15 / -15..15 | kit.candy_star |
| ApplyGlow | back_glow | TorsoMain | FC Front | EC 1 x1 copies | 1.4 | v 0.001 sp 0,0 locked | 2.222>2.222@0.071>2.5 (gentle swell) | 1>1@0.071>0.75@0.536>1 (triangle) | #FFFFFF | 0 / 1 | -1 | 0 / 0 | kit.soft_halo |

- **Firing:** switch-off first (U10.2); **0 ms** LuckRing Enabled = true (loop, Rate 3), LuckGlints Enabled = true (loop, Rate 3), ApplySparkles Emit(8), ApplyGlow Emit(1); cleanup 1500 ms; loop {"layers": ["LuckRing", "LuckGlints"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1300 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Common 4 layers, 9 burst + 8.058 live / cap 300 pass.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, ApplyGlow, draws 9.0 studs).
- **Unknowns:** E1, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `LuckRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: the texture note a
  - `LuckRing` U3.1: a flat card (VelocityPerpendicular) takes its facing from a tiny Speed; it grows by Size, it does not travel
  - `LuckRing` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - `LuckGlints` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `LuckGlints` U0.2: the constant 0 is a decision, now written
  - `LuckGlints` U2.6b: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `LuckGlints` U2.6b: a slow sway keeps the lit side up
  - `LuckGlints` U3.3: Candy: Speed 4 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.98 s) inside Lifetime min 1 s
  - `LuckGlints` U3.3: reach kept at 1.33 studs (Speed / Drag): the piece stops sooner, not nearer
  - `LuckGlints` U3.6: the free particles are the wake
  - `LuckGlints` U5.4: body rule: a glint or mote <= 0.1 H may sit in front of the body; this one was just over, so it shrinks and keeps its Z
  - `LuckGlints` TM5: +-30 % about the mean: particles born together no longer die together (the loop does not pulse)
  - `LuckGlints` U1.4: into the role band 0.8-2.5 s (glint, loop) (scaled, the spread kept where the band allows)
  - `LuckGlints` U3.3: Candy: Speed 4.533 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.79 s) inside Lifetime min 0.8 s
  - ... 9 more in the card

## `body.shield`: Shield

Props chapter 2.13. Cards: `body.shield/pro.json` (PASS), `body.shield/candy.json` (PASS).

**Stack** ArcShell (hairline arcs in random planes, Z 0), RimCard (FacingCamera rim, Z 0), an optional Emblem (Z 1) and a Bubble (Z 0).:


**Placement.**

- **One attachment** at the character centre (root, (0, 0, 0)) [M].
- **The sphere of arcs** comes from VelocityPerpendicular + SpreadAngle 360: every card takes a random plane [M][S]. The arcs are 1–3 px on a 373 px sphere, clear inside [S].
- **The bubble** grows 2.18 → 5.87 and is cut by the floor in the booth [S]. Keep the radius ≤ 3 studs at root height.

**Timeline.**

A loop with no attributes.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 4 layers; ArcShell alone is Rate 50 with RotSpeed 1,000; 54.5 live.
- **Candy (protected state)** [Choice]:
  - BubbleRim Size 2.7 → 2.8 at the root, so it clears the floor;
  - Arcs at Rate 6 with RotSpeed 200, lavender #E4DBFF at LE 0.2;
  - 8 live against a 10 cap.

#### Card `templates/body.shield/pro.json`: pro, 4 layers, PASS

- **Use:** Force field or shield around the whole character: hairline arcs in random planes plus a camera-facing rim; optional emblem. Job ambience, class ambient, kind loop, focal `ArcShell`, viewers all, reduced motion keep.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Centre | HumanoidRootPart | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ArcShell | shell | Centre | VPerp Top | loop Rate 50 x1 copies | 1 | v 0.01 sp -360,360 TS 0.7 locked | 3 const (constant) | 1>0@0.5>1 (triangle) | #6B9966 | 0.5 / 10 | 0 | -360..360 / 1000 | kit.frosting_ring 4x4 OneShot |
| RimCard | shell | Centre | FC Top | loop Rate 1 x1 copies | 1.5 | v 0.01 sp -360,360 TS 0.7 locked | 3.1 const (constant) | 1>0@0.5>1 (triangle) | #6B9966 | 1 / 10 | 0 | -360..360 / -0.5..0.5 | kit.frosting_ring 4x4 OneShot |
| Emblem | symbol | Centre | FC Top | loop Rate 1.5 x1 copies | 1 | v 0.001 sp 0,0 locked | 3 const (constant) | 1>0@0.195>0@0.699>1 (plateau) | #8B83FF | 1 / 5 | 1 | -5..5 / 0 | kit.heart_sticker |
| Bubble | shell | Centre | FC Top | loop Rate 1.5 x1 copies | 1 | v 0.001 sp 0,0 locked | 2.184>5.874 (grow fast start) | 1>0@0.498>1 (triangle) | #8B83FF | 1 / 5 | 0 | -5..5 / 0 | kit.x.bubble_pop |

- **Firing:** switch-off first (U10.2); **0 ms** ArcShell Enabled = true (loop, Rate 50), RimCard Enabled = true (loop, Rate 1), Emblem Enabled = true (loop, Rate 1.5), Bubble Enabled = true (loop, Rate 1.5); cleanup on stop + 1600 ms; loop {"layers": ["ArcShell", "RimCard", "Emblem", "Bubble"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 1600 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 4 layers, 0 burst + 54.5 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, Bubble, draws 11.748 studs).
- **Unknowns:** E8, E9, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `ArcShell` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `RimCard` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou

#### Card `templates/body.shield/candy.json`: candy, 2 layers, PASS

- **Use:** Force field or shield around the whole character: hairline arcs in random planes plus a camera-facing rim; optional emblem. Job ambience, class ambient, kind loop, focal `Arcs`, viewers all, reduced motion keep.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Centre | HumanoidRootPart | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| BubbleRim | shell | Centre | FC Top | loop Rate 1 x1 copies | 2 | v 0.01 sp 0,0 locked | 2.411>2.5 (gentle swell) | 1>0.3@0.2>0.3@0.8>1 (plateau) | #E4DBFF | 0.2 / 1 | -1 | -10..10 / 0 | kit.x.bubble_pop |
| Arcs | shell | Centre | VPerp Top | loop Rate 6 x1 copies | 1 | v 0.01 sp -360,360 TS 0.7 locked | 2.5 const (constant) | 1>0.5@0.5>1 (triangle) | #E4DBFF | 0.2 / 1 | -1.1 | -360..360 / 200 | kit.ribbon_swoosh.single |

- **Firing:** switch-off first (U10.2); **0 ms** BubbleRim Enabled = true (loop, Rate 1), Arcs Enabled = true (loop, Rate 6); cleanup on stop + 2100 ms; loop {"layers": ["BubbleRim", "Arcs"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 2100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Common 2 layers, 0 burst + 8 live / cap 300 pass.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, BubbleRim, draws 5.6 studs).
- **Unknowns:** E8, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `BubbleRim` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - `BubbleRim` U4.5: the Candy cap for a tier-less card is the lowest tier's (Common 2.5)
  - `Arcs` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a ParticleEmitter 
  - `Arcs` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - `Arcs` U4.5: the Candy cap for a tier-less card is the lowest tier's (Common 2.5)

## `body.hold`: Charge and hold

Props chapter 2.14. Cards: `body.hold/pro.json` (PASS), `body.hold/candy.json` (WAIVED).

**Stack** all at one chest attachment:
- ShrinkingWind (Z −1);
- CollapseRing (Z 0);
- Core (Z 1);
- ShrinkingStrands and ReleaseSparkle (Z 2);
- CoreSparks and Motes (Z 4).

The library draws a gather two ways [M]: by **Size → 0** at a point (Yona Charging, below), or by **negative Speed** on a Part surface (Ball-01, U3.4b and chapter 2.37).

**Placement.**

```
      \  |  /     ShrinkingStrands: FC, Rate 80, life 0.125-0.25, Size 3.44 -> 0 (nothing moves: they shrink into the core)
    -- (*) --     Core 0.5 +- 0.12 at Z 1, Br 1; CoreSparks 0.35 -> 0 at Z 4
      /  |  \     ShrinkingWind 4.81 -> 0 at Z -1, Drag 4, behind the body
   Chest = Torso attachment (0, 0, 0)
```

- **Why not Inward or negative Drag?** Negative Drag accelerates outward movers: all 8 negative-Drag layers in the library are Outward [M]. Inward on an attachment is unexplained (E17). The motion-based gather in the library is negative Speed on a Part's Box Surface, Outward (U3.4b).
- **Release.** ReleaseSparkle EmitCount 20 at +500 ms (EmitDelay 0.5), CollapseRing at +100 ms (VelocityPerpendicular Front, 5.49 → 2.09) [M].
- **Spurts.** Charge-01 uses EmitCount 0 + EmitDuration 0.5 = enabled for 0.5 s [M]. Hollow Purple's beats (0 / 300 / 4,000 ms) are a counter-example for rates [M].

**Timeline.**

```
ms             0 ....... charge time ........ release   +100   +500
strands, wind  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~|
core           ================================|
collapse ring                                  ^#####==|
release                                                  ^>>>>>>====|
```

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** `energy.charge`: 6 layers, 62 live plus 30 burst particles. `body.hold`: 4 loop layers, 71.5 live.
- **Candy (tease before the reveal)** [Choice]:
  - `energy.charge` candy: TeaseStrands Rate 40 (3.2 → 0) plus a CollapseRing at the dice centre. The tease runs 300 ms for Epic, 600 ms for Legendary and 800 ms for Mythic. The cube hides the middle of each strand; the release is ROLL-SPEC's DiceBurst.
  - `body.hold` candy: a held version for the Legendary and Mythic reels: Converge ramps from Rate 6 to 18 over the first 70% of the tease (keyframes: Legendary 0 ms 6 → 1,820 ms 18 → 2,600 ms 18; Mythic 0 → 2,240 → 3,200 ms), plus Core and InMotes, 12.5 live at the ramp peak.
  - InMotes gather by negative Speed (U3.4b): Box Surface, **Outward**, Speed −8, life 0.3 (≈ the 2.5-stud half-size ÷ 8) on an invisible 5 × 5 × 5 GatherBox Part [Choice]. v1 used Inward, which has no library precedent for a gather. Whether the motes converge cleanly is E16 [E?].

#### Card `templates/body.hold/pro.json`: pro, 4 layers, PASS

- **Use:** Charge/hold loop at a point (chest or held object): things converge into a small bright core; it ends with a release burst that belongs to the burst recipe. Job reward, class reward, kind hold, focal `Converge`, viewers all, reduced motion hero_only.
- **Anchor:** character `character.Torso`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `Torso`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| TorsoMain | Torso | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Converge | implosion | TorsoMain | FC Top | loop Rate 100 x1 copies | 0.125..0.25 | v 0 sp 0,0 locked | 2>0 (linear shrink) | 1>0@0.5>1 (triangle) | #FFFFFF | 1 / 10 | 2 | -36..360 / 0 | kit.stripe_rays |
| Wind | implosion | TorsoMain | FC Top | loop Rate 15 x1 copies | 0.4..0.6 | v 0.001 sp -360,360 D 4 locked | 4.813>2.562@0.219>1.375@0.421>0.687@0.553>0.313@0.705>0 (early flicker) | 1>0.769±0.019@0.272>1 (early-peak triangle) | #FFFFFF | 1 / 10 | -1 | -360..360 / -35..35 | kit.ribbon_swoosh.single |
| Core | core | TorsoMain | FC Top | loop Rate 25 x1 copies | 0.25..0.5 | v 0 sp 0,0 locked | 0.5±0.125>0.5±0.125 sq -1>1 (constant) | 1>0@0.5>1 (triangle) | #FFFFFF | 1 / 1 | 1 | 0 / 0 | kit.soft_halo |
| Motes | mote | TorsoMain | FC Top | loop Rate 50 x1 copies | 0.25..0.5 | v 0.5..1 sp -360,630 | 0.35>0 (linear shrink) | 0 const (constant) | #FFFFFF | 1 / 10 | 4 | 0 / 0 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** Converge Enabled = true (loop, Rate 100), Wind Enabled = true (loop, Rate 15), Core Enabled = true (loop, Rate 25), Motes Enabled = true (loop, Rate 50); cleanup on stop + 700 ms; loop {"layers": ["Converge", "Wind", "Core", "Motes"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 700 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 4 layers, 0 burst + 71.5 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, Wind, draws 9.626 studs).
- **Unknowns:** E1, E5, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Wind` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a ParticleEmitter 

#### Card `templates/body.hold/candy.json`: candy, 3 layers, WAIVED (waivers TM5, U1.4)

- **Use:** Charge/hold loop at a point (chest or held object): things converge into a small bright core; it ends with a release burst that belongs to the burst recipe. Job reward (cinematic), class cinematic, kind hold, focal `Converge`, viewers all, reduced motion hero_only, tiers Legendary, Mythic.
- **Anchor:** character `character.Torso`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `Torso`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `GatherBox`:** Part, size (5, 5, 5); centred on the hold point, welded to the host.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| HoldAtt | Torso | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Converge | implosion | HoldAtt | FC Top | loop Rate 6 x1 copies | 0.25..0.35 | v 0 sp 0,0 locked | 1.6>0 (linear shrink) | 1>0.3@0.5>1 (triangle) | #FFFFFF | 0.3 / 1 | -1 | -180..180 / 0 | kit.stripe_rays |
| Core | core | HoldAtt | FC Top | loop Rate 4 x1 copies | 0.8 | v 0 sp 0,0 locked | 0.591>0.813 (gentle swell) | 1>0.2@0.3>0.2@0.7>1 (plateau) | #FFFFFF | 0 / 1 | -1.1 | 0..360 / 0 | kit.soft_halo |
| InMotes | mote | GatherBox | FC Front | loop Rate 10 x1 copies | 0.3 | v -8 sp 20,20 Box Surface Outward | 0>0.15@0.15>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 1 | 3 | -15..15 / 0 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** Converge Enabled = true (loop, Rate 6), Core Enabled = true (loop, Rate 4), InMotes Enabled = true (loop, Rate 10); cleanup on stop + 900 ms; loop {"layers": ["Converge", "Core", "InMotes"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 900 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** Legendary 3 layers, 0 burst + 8.3 live / cap 300 pass; Mythic 3 layers, 0 burst + 8.3 live / cap 300 pass.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, Converge, draws 3.2 studs).
- **Unknowns:** E13, E16 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Converge` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Converge` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - `Core` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Core` U2.6: section 3 #13: the sprites of one emitter never share one angle
  - `Core` U5.4: body rule: a sprite >= 0.1 H sits behind the body (Z <= -1)
  - `Core` R3: mass 3.1 vs hero 3.76: a support stays under 0.45 x the hero (Size x 0.74)
  - `InMotes` U2.3: motes appear on the box face; a 15% grow-in hides the birth
  - `InMotes` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `InMotes` U0.2: the constant 0 is a decision, now written
  - `InMotes` U2.6: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `InMotes` U3.6: the free particles are the wake
  - `InMotes` U4.1: into the K3 band 0.05-0.15 (mote, loop) (the curve's shape kept)
  - variant waiver U1.4: InMotes gather into the hold point: 0.3 s at negative Speed from the GatherBox (a converging mote, Size -> 0 at the point); the mote loop ba
  - variant waiver TM5: InMotes gather into the hold point: every mote must arrive, so its Lifetime is the way / Speed (0.3 s), not a +-30 % range; the box they sta

## `body.entity`: Particle-built entity

Props chapter 2.34. Cards: `body.entity/pro.json` (PASS).

**Stack**  Rebound Remake draws a whole creature with particle cards, with no mesh. It has 13 loop layers on 7 attachments of one 8.977-stud part named Rebound [M].:
- **The face:**
  - **Face card** on Attachment6 at (−0.29, 3.495, 0):
    - Size 6.1 → 7.2 → 6.1 over 0.65 s, a slow breath;
    - Transparency 0.7, LightInfluence 0.2, Z 5, Rate 30.
  - **Black flicker** on Attachment6:
    - Life 0.02–0.2;
    - Transparency pulses 1 → 0 four times per life;
    - colour #00000C ↔ #004A35;
    - Size 25.6;
    - Speed 12.8 with Drag 255, so the cards barely move;
    - Rate 25.
- **Eyes:** E3 has one emitter on each of Attachment8 (1.054, 6.402, 0) and Attachment9 (−1.23, 6.402, 0):
  - Size 17.6;
  - a flipbook at 6–8 fps;
  - Z 6, in front of everything.
- **Animated cards:**
  - E9: Size 17.6, flipbook 5 fps;
  - E1: VelocityPerpendicular, Size grows over 2 s.
- **Body smoke** behind the face:
  - Smoke1_2 at Rate 350 and Smoke2_2 at Rate 200;
  - Life 1–3, Speed 0.9–1.8;
  - Z −1.3 / −1.
- **Surroundings:**
  - Rays: one 59.8-stud #8CFDFF card (Rate 4, RotSpeed ±50), the huge light behind the creature.
  - Smoke, Smoke1 and Smoke2: Speed −8.5 to +8.5 (a range across 0 sends particles both ways), Life up to 5 and 10 s.
  - dustthing: fast specks, Speed 45–80, FacingCameraWorldUp, Z 6.
  - Sparkles: LE 5.

**Placement.**

- **One point, many attachments.** Five attachments share (0, 1.189, 0) [M]. They differ only in which layers they hold, which is how the library groups layers for toggling.
  - The face is 2.3 studs higher.
  - The eyes are 2.9 studs above the face and 2.28 apart.
  - Their axes are identity [M Studio].
- **Depth order** by ZOffset:
  - eyes and specks: Z 6;
  - face: Z 5;
  - the E9 card: Z 1.0;
  - black flicker: Z 0.9;
  - body smoke: Z −1 to −1.3.
  The creature reads as layered depth from one point, the U5 Z-ladder.
- **Scale.** The unit is sized for a hallway monster. In the capture (the library capture) the camera sits inside it, and the Rays card fills the frame blue. Use s = target Rays width ÷ 119.6.
- **Budget.** 3,459.5 live particles (Rate × Lifetime.max). That is a library showcase, about 11.5× the U12.2 cap of 300. A game copy cuts Smoke1_2 and Smoke2_2 first.

**Timeline.**

Continuous. On stop, the host is destroyed 10.1 s later, because Smoke2 lives up to 10 s.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro:** 13 loop layers, 3,459.5 live particles.
- **Candy:** none yet.

---

#### Card `templates/body.entity/pro.json`: pro, 13 layers, PASS

- **Use:** a monster made only of particles on an invisible 9-stud ball (Doors Rebound Remake). Job ambience, class ambient, kind loop, focal `Smoke`, viewers all, reduced motion keep.
- **Anchor:** part `Rebound`; the effect centre (library host part of). Camera `booth_wide`.
- **Host `Rebound`:** Part, size (8.977, 8.977, 8.977), Transparency 1, facing anchor; the effect centre (library host part of).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Attachment2 | Rebound | (0, 1.189, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment3 | Rebound | (0, 1.189, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment5 | Rebound | (0, 1.189, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment6 | Rebound | (-0.29, 3.495, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment7 | Rebound | (0, 1.189, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment8 | Rebound | (1.054, 6.402, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Attachment9 | Rebound | (-1.23, 6.402, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Smoke | smoke | Attachment2 | FC Top | loop Rate 80 | 0.1..5 | v -8.543..8.543 sp -100,100 D 2 a (0,-0.085,0) | 10 const (constant) | 0>0.331@0.473>0.45±0.081@0.846>1 (custom, nearest hold then cut) | #0036F7 | 0 / 10 | 0 | -360..360 / -50..50 | kit.sugar_puff 4x4 OneShot |
| Rays | rays | Attachment3 | FC Top | loop Rate 4 | 1 | v 0 sp 0,0 locked | 59.802 const (constant) | 1>0.7@0.5>1 (triangle) | #8CFDFF | 1 / 1 | 0 | -180..180 / -50..50 | kit.stripe_rays |
| Smoke1 | smoke | Attachment5 | FC Top | loop Rate 80 | 0.1..5 | v -8.543..8.543 sp -100,100 D 2 a (0,-0.085,0) | 0>1.976@0.418>8.543 (custom, nearest linear grow) | 0>0.331@0.473>0.45±0.081@0.846>1 (custom, nearest hold then cut) | #0098F7 | 2 / 1 | 0 | -360..360 / -50..50 | kit.sugar_puff 4x4 OneShot |
| Smoke2 | smoke | Attachment5 | FC Top | loop Rate 80 | 0.1..10 | v -8.543..8.543 sp -100,100 D 2 a (0,-0.085,0) | 0.035 const (constant) | 0>0.331@0.473>0.45±0.081@0.846>1 (custom, nearest hold then cut) | #F7F7F7 | 2 / 200 | 0 | -360..360 / -50..50 | kit.sugar_puff 4x4 OneShot |
| dustthing | card | Attachment5 | FCUp Top | loop Rate 150 | 1 | v 45.508..80.06 sp 30,50 D 10 locked Sphere Volume Outward | 0.042 const sq 0>0.8@0.1>-0.35@0.14>2.1@0.23>-0.11@0.35>1.56@0.6>-1.1@0.75>0.3@0.8>-2.342@0.89>1.53@0.9>-0.85@0.93>1@0.96>-0.09@0.965>0 (constant) | 0.5>0.5@0.845>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 5000 | 6 | -360..360 / 0 | kit.sugar_dot |
| Face | face card | Attachment6 | FC Top | loop Rate 30 | 0.65 | v 0 sp 0,0 D 5 TS 0.5 locked | 6.149>7.188@0.855>6.149 sq 0.35>0.25@0.1>0.25@0.6>0.15 (gentle swell) | 0.7 const (constant) | #FFFFFF | 0.2 / 1.26 | 5 | 0 / 0 | kit.sugar_dot |
| Black | dark layer | Attachment6 | FC Top | loop Rate 25 | 0.02..0.2 | v 12.815 sp 360,360 D 255 locked | 25.629 const sq 0>0.733@0.122>-1.053@0.315>0.467@0.542>-1.08@0.651>0.387@0.831>0 (constant) | 1>0@0.11>1@0.22>0@0.317>1@0.428>0@0.559>1@0.693>0@0.801>1 (custom, nearest triangle) | #00000C/#004A35 | 0 / 1 | 0.9 | -360..360 / -3..3 | kit.sugar_dot |
| Smoke1_2 | smoke | Attachment6 | FC Top | loop Rate 350 | 1..3 | v 0.878..1.757 sp -180,180 | 4.919>3.514 (custom, nearest partial shrink) | 1>0.37@0.356>0.37@0.76>1 (plateau) | #787FFF | 0.1 / 15 | -1.3 | -360..360 / -50 | kit.sugar_puff 4x4 OneShot |
| Smoke2_2 | smoke | Attachment6 | FC Top | loop Rate 200 | 1..3 | v 0.878..1.757 sp 50,50 | 4.919>3.514 (custom, nearest partial shrink) | 1>0.637@0.356>1 (early-peak triangle) | #9B7DFF | 0.1 / 15 | -1 | -360..360 / -20 | kit.sugar_puff 4x4 OneShot |
| E9 | card | Attachment6 | FC Top | loop Rate 5 | 1 | v 0.005 sp 0.001,0.001 TS 0.5 locked | 17.568 const (constant) | 1>0@0.299>1 (early-peak triangle) | #9CC4FF | 1 / 50 | 1.001 | -1000..1000 / 50 | kit.sugar_dot |
| Sparkles | spark | Attachment6 | FC Top | loop Rate 5 | 0.5..2 | v 0.878..2.635 sp 180,180 D 15 locked | 8.784 const (constant) | 0.975>0.75@0.247>0.525@0.498>0.675@0.786>1 (triangle) | #0078FF | 5 / 1 | -0.2 | -50..50 / -5 | kit.sugar_streak |
| E1 | flat card | Attachment7 | VPerp Top | loop Rate 3 | 2 | v 0.002 sp 360,-360 locked | 0>0.227@0.056>0.892@0.111>1.974@0.167>3.45@0.222>5.298@0.278>7.496@0.333>10.021@0.389>12.852@0.444>15.965@0.5>19.339@0.556>22.951@0.611>26.78@0.667>30.802@0.722>34.996@0.778>39.339@0.833>43.81@0.889>48.385@0.944>53.043 sq 0±0.4>0±0.4 (custom, nearest linear grow) | 1>0@0.5>1 (triangle) | #9CC4FF | 1 / 10 | 0.2 | -1000..1000 / -10..10 | kit.sugar_dot |
| E3 | card | Attachment8,Attachment9 | FC Top | loop Rate 5 x1 copies | 1 | v 0.003 sp 0,0 locked | 17.568 const sq 0>-1.5 (constant) | 1>0@0.499>1 (triangle) | #9C6EFF | 1 / 0.1 | 6 | 0 / 0 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** Smoke Enabled = true (loop, Rate 80), Rays Enabled = true (loop, Rate 4), Smoke1 Enabled = true (loop, Rate 80), Smoke2 Enabled = true (loop, Rate 80), dustthing Enabled = true (loop, Rate 150), Face Enabled = true (loop, Rate 30), Black Enabled = true (loop, Rate 25), Smoke1_2 Enabled = true (loop, Rate 350), Smoke2_2 Enabled = true (loop, Rate 200), E9 Enabled = true (loop, Rate 5), Sparkles Enabled = true (loop, Rate 5), E1 Enabled = true (loop, Rate 3), E3 Enabled = true (loop, Rate 5); cleanup on stop + 10100 ms; loop {"layers": ["Smoke", "Rays", "Smoke1", "Smoke2", "dustthing", "Face", "Black", "Smoke1_2", "Smoke2_2", "E9", "Sparkles", "E1", "E3"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 10100 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 13 layers, 0 burst + 3459.5 live.
- **Scale:** reference 119.604 studs (the largest drawn layer: Rays at 119.604 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E3, E4, E5, E8, E9, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Smoke` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Smoke1` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Smoke2` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Smoke1_2` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Smoke2_2` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `E9` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `E3` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures

## `body.freeze`: Freeze and frost status

Props chapter 2.35. Cards: `body.freeze/pro.json` (PASS).

**Stack**  Frozen Dummy:
- **Aura loop:** one emitter on each of the 6 R6 parts, with identical props [M]:
  - Rate 25, Life 0.6;
  - Size 0.31 → 1.44;
  - #4FE8FF at Brightness 25;
  - Transparency 1 → 0.6 → 0.6 → 1;
  - Z −1;
  - Grid8x8.
- **Stars on each part:** Emit(2) each. Size 0 → 0.5 → 0, Life 0.2–0.3, Z 3.
- **Freeze burst** from the Torso centre attachment, TorsoMain:
  - Specs1: 25 specks at Speed 25, Acceleration +10 Y, Drag 10.
  - Specs2: 25 streaks, VelocityParallel, Speed 100, Life 0.1.
  - Wind: 3 swirl cards up to Size 5.5, RotSpeed ±35.
  - SnowFlake: 15 at Speed 25, Acceleration +15 Y, Drag 7.
  - Light: 2 glow cards of Size 4.5 at +100 ms, Life 1.3.
  - Cubes: 20 ice chips at +500 ms, Speed 45, Acceleration +15 Y, Drag 7.
- **Snow:** on the Torso part itself, 2 cards of Size 5, Grid8x8 at 20 fps. Its Speed is 0, so its SpreadAngle (−1000, 1000) does nothing.

**Placement.**

- **The aura hugs the limbs.** Aura and Stars are parented to the parts themselves, so each emits from its own limb's box. That is how the glow follows the body outline without a Highlight [M].
- **The burst comes from one point.** Everything else fires from the Torso centre [M].
- **Ice floats up.** The chips and flakes use positive Y Acceleration (+10 / +15) with Drag 7–10, so they drift up and stop. They do not fall.
- **Capture** (the library capture):
  - a white flash at +0.14 s;
  - flakes spread out by +0.35 s;
  - the cyan aura holds to 2.46 s.

**Timeline.**

- 0 ms: aura on, and stars, specks, wind, flakes and snow.
- +100 ms: the Light glow.
- +500 ms: the ice chips.
- The aura loops while the status lasts. After Aura stops, reset 700 ms later.

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro:** 9 layers, 104 burst particles and 90 live.
- **Candy:** none yet.

---

#### Card `templates/body.freeze/pro.json`: pro, 9 layers, PASS

- **Use:** frozen state on a character: one aura emitter per body part, a burst of specks, cubes and a snowflake from the torso. Job ambience, class ambient, kind loop, focal `Snow`, viewers all, reduced motion keep.
- **Anchor:** character `character.HumanoidRootPart`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `HumanoidRootPart`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.
- **Part `Head`:** Part, size (2, 1, 1) (existing); character: centre at HumanoidRootPart + (0, 1.5, 0); HRP centre 3 studs above the ground.
- **Part `Left Arm`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (-1.5, 0, 0); HRP centre 3 studs above the ground.
- **Part `Left Leg`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (-0.5, -2, 0); HRP centre 3 studs above the ground.
- **Part `Right Arm`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (1.5, 0, 0); HRP centre 3 studs above the ground.
- **Part `Right Leg`:** Part, size (1, 2, 1) (existing); character: centre at HumanoidRootPart + (0.5, -2, 0); HRP centre 3 studs above the ground.
- **Part `Torso`:** Part, size (2, 2, 1) (existing); character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| TorsoMain | Torso | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Aura | aura card | Head,Left Arm,Left Leg,Right A | FC Top | loop Rate 25 x1 copies | 0.6 | v 0..1 sp 5,5 D 5 TS 0.6 locked Box Volume InAndOut | 0.313>1.438 (grow fast start) | 1>0.6@0.486>0.6@0.605>1 (triangle) | #4FE8FF | 1 / 25 | -1 | -360..360 / -30..30 | kit.sugar_dot |
| Stars | glint / star | Head,Left Arm,Left Leg,Right A | FC Top | EC 2 x1 copies | 0.2..0.3 | v 0 sp 0,0 locked | 0>0.5±0.5@0.501>0 sq 0>1.613@0.248>0@0.507>-3 (mid pop) | 0 const (constant) | #46FCFF | 1 / 4.85 | 3 | 0 / 0 | kit.candy_star |
| Light | glow | TorsoMain | FC Front | EC 2 +100 ms | 1.3 | v 0.001 sp 0,0 locked | 4.5 const (constant) | 1>0.736@0.499>1 (triangle) | #73E5FF | 1 / 10 | -1 | -360..360 / 0 | kit.soft_halo |
| Specs1 | speck | TorsoMain | FC Top | EC 25 | 0.75..1 | v 25 sp -360,360 D 10 a (0,10,0) locked | 0.05±0.05>0.05±0.05@0.3>0 (custom, nearest linear shrink) | 1>0@0.101>0 (fade-in hold) | #55FFFF | 1 / 5 | -2 | -360..360 / 0 | kit.sugar_dot |
| Cubes | bits | TorsoMain | FC Top | EC 20 +500 ms | 1..1.5 | v 45 sp -360,360 D 7 a (0,15,0) locked | 0>0.1±0.1@0.261>0 (early pop) | 0 const (constant) | #5DFFF4 | 1 / 10 | 2 | -360..360 / -300..300 | kit.candy_bits 2x2 Loop 0fps SR |
| Specs2 | speck | TorsoMain | VPar Top | EC 25 | 0.1 | v 100 sp -180,180 D 5 a (0,10,0) locked | 0.875±0.875>0 sq 0.188±1>-0.488±1 (linear shrink) | 1>0@0.25>1 (early-peak triangle) | #3AFFD8 | 1 / 10 | -1 | -90 / 0 | kit.sugar_dot |
| Wind | wind sheet | TorsoMain | FC Top | EC 3 | 0.4..0.6 | v 0.001 sp -360,360 D 4 locked | 0>3.812@0.287>5.5@0.418>6.938@0.525>6.94@0.693>6.94 (custom, nearest grow fast start) | 1>0.881±0.019@0.27>1 (early-peak triangle) | #FFFFFF | 1 / 5 | 0.7 | -360..360 / -35..35 | kit.ribbon_swoosh.single |
| SnowFlake | flake | TorsoMain | FC Bottom | EC 15 | 0.75 | v 25 sp -360,360 D 7 a (0,15,0) locked | 0>0.938@0.509>0 (mid pop) | 1>0@0.054>0@0.977>1 (custom, nearest fade-in hold) | #70FFE7 | 1 / 10 | 0 | 0..360 / 1..160 | kit.sugar_dot |
| Snow | flake | Torso | FC Top | EC 2 | 2 | v 0 sp -1000,1000 D 1 locked | 5 const (constant) | 0>1 (linear fade) | #FFFFFF | 1 / 1 | 5 | -1000..1000 / -10..10 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** Aura Enabled = true (loop, Rate 25), Stars Emit(2), Specs1 Emit(25), Specs2 Emit(25), Wind Emit(3), SnowFlake Emit(15), Snow Emit(2); **100 ms** Light Emit(2); **500 ms** Cubes Emit(20); cleanup 2100 ms; loop {"layers": ["Aura"], "start": "Enabled = true when the state begins (after the preview switch-off)", "stop": "Enabled = false when the state ends; destroy or reset the host 700 ms later (the longest loop Lifetime + 100 ms)"}.
- **Budget:** all 9 layers, 104 burst + 90 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, Wind, draws 13.88 studs).
- **Unknowns:** E1, E2, E5, E8, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Aura` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `Aura` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `Stars` G3: the study's copies counts every instance; the schema's copies is per parent (instances = parents x copies)
  - `Cubes` G13: G13: the kit's kit.candy_bits is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Wind` G13: G13: the kit's kit.ribbon_swoosh is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout: a ParticleEmitter 
  - `Snow` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
- **Placement notes:** Built by the study tools straight from the catalog unit; captures: the library captures
