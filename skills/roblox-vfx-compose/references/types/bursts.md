# Effect types: Bursts

Generated from the starter cards (`templates/<type>/<variant>.json`, the lint-clean values) and the props study's chapter notes. Key notation and column meanings: `types.md`. The card is the source of truth: copy the card, never these tables.

Attachment tags follow the Studio orientation read of 2026-09-29 (`placement.md` 3 and 11): a pro card's identity attachment is measured [M Studio]; a Candy card's identity is the same rule taken as [Choice]; "contradicted" marks a card value the read disproved (fix it in your copy). Chapter notes below that still say "[needs Studio read]" about an attachment's axes are superseded by that read; open engine questions are in `studio-checks.md`.

## Contents

- [`burst.hit`: Hit (contact burst)](#burst-hit-hit-contact-burst)
- [`burst.pop`: Pop (shield or bubble break)](#burst-pop-pop-shield-or-bubble-break)
- [`burst.reward`: Reward burst](#burst-reward-reward-burst)
- [`burst.explosion`: Explosion](#burst-explosion-explosion)
- [`burst.ink`: Ink impact frame](#burst-ink-ink-impact-frame)
- [`burst.ground`: Ground hit and shockwave ring](#burst-ground-ground-hit-and-shockwave-ring)
- [`burst.slashhit`: Slash and crescent](#burst-slashhit-slash-and-crescent)

## `burst.hit`: Hit (contact burst)

Props chapter 2.1. Cards: `burst.hit/pro.json` (PASS), `burst.hit/candy.json` (WAIVED).

**Stack** back to front:
- Residue and Sparks (Z 1);
- Glow, Ring and Embers (Z 3);
- Star (Z 4).

Everything sits on one attachment 0.27 studs in front of the chest and fires in one beat, done by 0.32–0.4 s. The library has 18 units, each with a median of 3 layers [1–5] and 10 particles [1–51] [M].

**Placement.**

```
side view (character faces -Z)            camera view at about 0.1 s
      ( )   head                              *   .   *     Star Z 4 (EC 25, 0.1-0.25 s)
     [###]                                   \ ( O ) /      Glow + Ring Z 3, grow from 0
     [###] --*  HitAtt (0, 0, -0.77)        -  (   )  -     Sparks: VPar, spread 180, Drag 5
     [###]       = 0.27 in front of chest     /   .   \     Residue falls at a = -15
      | |
```

- **HitAtt position.** On the Torso at z −0.72..−0.77, y 0..0.26 [M]; −Z is the torso's front. For a prop, use an invisible anchored 1 × 1 × 1 part at the contact point [M].
- **Glow and ring** start at Size 0 and pass 0.65–0.73 of their peak at 0.42–0.49 of life [M]. Drawn peak 1.3–1.6 H.
- **Sparks.** VelocityParallel with Rotation 90 (the streak is drawn along the texture's X) and SpreadAngle 180,−180 [M]. The capture shows the sparks flying up, down and sideways, plus an orange centre ring that is not in this recipe [S]; whether (180, 180) is a full sphere or a half cone is E18 [E?]. Until it is read, treat the burst as omnidirectional and do not rely on turning the attachment to aim it.
- **Scale** with one factor s (U4.3).

**Timeline.**

```
ms          0    100   200   300   400  ...  1000
Glow, Ring  ^##########=====|
Star        ^#####=|
Sparks      ^>>>>>>>>>>>>=====---|
Residue     ^.....................................|
```

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 6 layers, 85 particles, one beat. It is a hero card combining two units, while the library median is 10 particles: for an ordinary hit keep Glow, Ring, Sparks and Star, and drop Embers and Residue. Residue is now the full library layer (residue (20)#1: #FF7045, T 0.74 → 1, Rotation 90, EmitCount 20); v1 had defaulted four of its values.
- **Candy.** Pin + Sprinkles: 9 particles, largest Size 1.6 (0.64 H), all LE 0, dead by 250 ms [Choice]. The pin is a cream sparkle with a baked ink rim; it replaces the additive glow, ring and star (the Common white budget is 0%). Its own anchor: `HitAtt` sits 2.8 studs from the dice centre toward CameraRoll (the dice half-size 2.5 + 0.3), not at the torso position of the pro card. The Sprinkles now grow in from Size 0.04 (a U2.3 fix).

#### Card `templates/burst.hit/pro.json`: pro, 6 layers, PASS

- **Use:** Small contact hit on a character or object: a pin, a ring that grows from a point, streak sparks, embers, residue and a glint tail. One beat, done by 0.32-0.4 s. Job feedback, class feedback, kind burst, focal `Ring`, viewers all, reduced motion hero_only.
- **Anchor:** character `character.Torso`; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground. Camera `booth_wide`.
- **Host `Torso`:** Part, size (2, 2, 1), facing anchor; character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| HitAtt | Torso | (0, 0, -0.768) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Glow | core glow (grow) | HitAtt | FC Front | EC 2 | 0.32 | v 0.01 sp 0,0 locked | 0>2.56@0.421>3.929 (grow fast start) | 0>1 (linear fade) | #FFFFFF | 1 / 10 | 3 | 0 / 0 | kit.soft_halo |
| Ring | ring (billboard) | HitAtt | FC Front | EC 5 | 0.32 | v 0.01 sp 0,0 locked | 0>2.44@0.488>3.333 (grow fast start) | 1>0.256@0.297>0@0.499>0.25@0.697>1 (triangle) | #FFFFFF | 1 / 10 | 3 | -360..360 / 725 | kit.frosting_ring 4x4 OneShot |
| Sparks | streak | HitAtt | VPar Top | EC 20 | 0.3..0.7 | v 20..30 sp 180,-180 D 5 locked | 0>1.312±0.239@0.165>0.448±0.239@0.483>0 (custom, nearest early pop) | 0>0.182@0.558>0.872@0.894>1 (custom, nearest linear fade) | #FF3F0F | 1 / 5.625 | 1 | 90 / 0 | kit.sugar_streak |
| Embers | speck | HitAtt | FC Top | EC 13 | 0.32 | v 13 sp -360,360 D 3.3 locked | 0>0.298@0.266>0 (early pop) | 0 const (constant) | #FFFFFF | 1 / 10 | 3 | 0 / 0 | kit.sugar_dot |
| Residue | speck | HitAtt | FC Top | EC 20 | 1 | v 5..15 sp 360,-360 D 2 a (0,-15,0) locked | 0>0.18@0.15>0.16@0.6>0 (custom, nearest early pop) | 0>0@0.736>1 (hold then cut) | #FF7045 | 1 / 5.625 | 1 | 90 / 0 | kit.sugar_dot |
| Star | glint | HitAtt | FC Top | EC 25 | 0.1..0.25 | v 0 sp 0,0 | 1.563±0.125>0.5±0.125 (partial shrink) | 1>0@0.5>1 (triangle) | #FFFFFF | 1 / 8.44 | 4 | 0 / 0 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** Glow Emit(2), Ring Emit(5), Sparks Emit(20), Embers Emit(13), Residue Emit(20), Star Emit(25); cleanup 1100 ms.
- **Budget:** all 6 layers, 85 burst + 0 live.
- **Scale:** reference 5 studs (the R6 character (H = 5 studs); the largest layer, Glow, draws 7.858 studs).
- **Unknowns:** E1, E2, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Ring` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou

#### Card `templates/burst.hit/candy.json`: candy, 2 layers, WAIVED (waivers U2.3)

- **Use:** Roll press / Common hit (impacts.md ladder: 2 layers, <=10 particles, <=1 H, done by 250 ms, 0% white). Job feedback, class feedback, kind burst, focal `Pin`, viewers all, reduced motion hero_only, tiers Common.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| HitAtt | FxHost | (0.849, -0.523, 2.616) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Pin | glint -> hero pin | HitAtt | FC Top | EC 1 | 0.22 | v 0 sp 0,0 locked | 0.5>1.6@0.25>1.4@0.8>0 (custom, nearest partial shrink) | 0>0@0.8>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 1 | 3 | -15..15 / 0 | kit.candy_star |
| Sprinkles | streak/speck -> candy bits | HitAtt | FC Top | EC 8 | 0.23..0.287 | v 17.4..26.1 sp 180,180 D 14.5 locked | 0.027±0.007>0.304±0.076@0.18>0 (early pop) | 0>0@0.8>1 (custom, nearest hold then cut) | #B07CFF | 0 / 1 | 2 | 0..360 / -300..300 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** Pin Emit(1), Sprinkles Emit(8); cleanup 350 ms.
- **Budget:** Common 2 layers, 9 burst + 0 live / cap 12 pass.
- **Scale:** reference 3.2 studs (the largest drawn layer: Pin at 3.2 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9, E11, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Pin` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Pin` T.TIER: the hit's hero pin is its impact flash (one sprite, 0.22 s), not a tier-marker glint
  - `Pin` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the hero pin is the hit frame [Choice]
  - `Sprinkles` U2.3: birth at 0.15 = 0.33 x peak showed a pop; 0.04 hides it
  - `Sprinkles` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Sprinkles` G13: G13: the kit's kit.sugar_streak is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout 
  - `Sprinkles` U1.4: into the role band 0.23-0.58 s (streak, burst) (scaled, the spread kept where the band allows)
  - `Sprinkles` U3.3: Candy: Speed 18 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.23 s) inside Lifetime min 0.23 s
  - `Sprinkles` U3.3: reach kept at 1.80 studs (Speed / Drag): the piece stops sooner, not nearer
  - `Sprinkles` U2.5: every piece was one size: each Size key carries an envelope of 0.25 x its value (library pieces 0.56-1.0)
  - `Sprinkles` R3: mass 1.62 vs hero 2.56: a support stays under 0.45 x the hero (Size x 0.84)
  - `Sprinkles` R3: mass 1.8 vs hero 2.56: a support stays under 0.45 x the hero (Size x 0.80)
- **Per tier:** `Sprinkles` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6.

## `burst.pop`: Pop (shield or bubble break)

Props chapter 2.2. Cards: `burst.pop/pro.json` (PASS), `burst.pop/candy.json` (PASS).

**Stack** back to front:
- BodyB (Z 0);
- BodyA (Z 3);
- ShellA and ShellB (Z 4).

Each layer fires EmitCount 1; the whole effect is 4 particles. An optional spark ring (VelocityParallel Front, EmitCount 30) covers the character-block variant. Library: 6 units, 4 layers each [M].

**Placement.**

```
      .-~~~-.        ShellA/B (Z 4): cut-out shell, jelly Size curve, peak 5.12 (2 H)
    /  .---. \       BodyA (Z 3, still) / BodyB (Z 0, RotSpeed 1,000): Size 3.5 discs
   |  ( PopAtt )|    PopAtt (0, 0, 0) on a 1x1x1 part at the shield centre
    \  '---' /       character block: BlockAtt (0, 0.256, -0.718) on the Torso
      '-...-'
```

- **The wobble lives in the Size curve** [M]: 0.72 → 0.8 @0.25 → 1 @0.4 → 0.9 @0.55 → 0.69 @0.7 → 0.01, peak 5.12.
- **The mid tint** (V ≈ 0.6, library #6B9966) at Br 25 keeps the colour from blowing out to white.
- **One body disc spins** (BodyB = Break2, RotSpeed 1,000; BodyA = Break1 is still) and both fade in a triangle, so the burst reads as motion, not a sticker [M]. ShellA (Break3) turns at ±150 °/s; ShellB (Break4) is still.

**Timeline.**

One beat at 0 ms; the shells are gone by 0.5 s (Size 0.01 at t = 1).

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 4 × EmitCount 1, 0.5 s, Z 0 / 3 / 4 / 4; the optional character-block spark ring adds 30 (34 in all).
- **Candy (Rare reveal pop)** [Choice]:
  - JellyRing: the jelly curve at ×0.732, peak 3.75.
  - InkRing: 1.08× the JellyRing, ink #0B0820, at Z 3.9.
  - 6 SugarSparks rising at Acc +4.
  - 8 particles; the largest drawn part is the 4.05 ink rim (1.6 H).

#### Card `templates/burst.pop/pro.json`: pro, 5 layers, PASS

- **Use:** Shield / bubble break: a cut-out shell that wobbles like jelly and collapses, over a spinning body disc. Four layers of EmitCount 1, one beat, 0.5 s. Job reward, class reward, kind burst, focal `ShellA`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the shield or bubble centre. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the shield or bubble centre.
- **Part `Torso`:** Part, size (2, 2, 1) (existing); character: centre at HumanoidRootPart + (0, 0, 0); HRP centre 3 studs above the ground.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| PopAtt | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| BlockAtt | Torso | (0, 0.256, -0.718) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| BodyA | body disc | PopAtt | FC Top | EC 1 | 0.5 | v 0.01 sp -360,360 locked | 3.5 const (constant) | 1>0@0.5>1 (triangle) | #6B9966 | 0.5 / 10 | 3 | -360..360 / 0 | kit.sugar_dot |
| BodyB | body disc | PopAtt | FC Top | EC 1 | 0.5 | v 0.01 sp -360,360 locked | 3.5 const (constant) | 1>0.277@0.11>0@0.5>1 (custom, nearest early-peak triangle) | #6B9966 | 0.5 / 10 | 0 | -360..360 / 1000 | kit.sugar_dot |
| ShellA | hero shape | PopAtt | FC Top | EC 1 | 0.5 | v 0.01 sp 0,0 locked | 3.687>4.063@0.244>4.25@0.278>4.437@0.315>5.125@0.402>4.688@0.489>4.75@0.528>4.437@0.575>4.063@0.614>0.062 (custom, nearest partial shrink) | 0 const (constant) | #6B9966 | 1 / 25 | 4 | -360..360 / -150..150 | kit.x.ground_crack 4x4 OneShot |
| ShellB | hero shape | PopAtt | FC Top | EC 1 | 0.5 | v 0.01 sp 0,0 locked | 3.432>3.859@0.246>4.047@0.284>4.047@0.318>4.463@0.398>4.178@0.482>4.001@0.542>4.135@0.588>3.792@0.63>0.062 (custom, nearest partial shrink) | 0 const (constant) | #6B9966 | 1 / 25 | 4 | 0 / 0 | kit.sugar_dot |
| SparksOptionalCharacterBlock | streak | BlockAtt | VPar Front | EC 30 | 0.3..1 | v 10..20 sp 180,-180 D 3 a (0,-5,0) locked | 0>0@0.205>0.5±0.313@0.265>0 (custom, nearest mid pop) | 1>0@0.197>0.106@0.551>0.919@0.79>1 (custom, nearest early-peak triangle) | #465FFF | 0.6 / 4.785 | 0 | 90 / 0 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** BodyA Emit(1), BodyB Emit(1), ShellA Emit(1), ShellB Emit(1), SparksOptionalCharacterBlock Emit(30); cleanup 1100 ms.
- **Budget:** all 5 layers, 34 burst + 0 live.
- **Scale:** reference 10.25 studs (the largest drawn layer: ShellA at 10.25 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `BodyA` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri
  - `ShellB` G13: G13: the kit's kit.sugar_dot is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout Gri

#### Card `templates/burst.pop/candy.json`: candy, 3 layers, PASS

- **Use:** Rare reveal pop (3 layers, <=20 particles, <=1.5 H). Job reward, class reward, kind burst, focal `InkRing`, viewers all, reduced motion hero_only, tiers Rare.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| PopAtt | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| JellyRing | hero shape | PopAtt | FC Top | EC 1 | 0.45 | v 0 sp 0,0 locked | 2.7>2.97@0.24>3.11@0.28>3.25@0.32>3.75@0.4>3.43@0.49>3.48@0.53>3.25@0.57>2.97@0.61>0.04 (custom, nearest partial shrink) | 1>0@0.1>0@0.75>1 (custom, nearest plateau) | #B07CFF | 0 / 1 | 4 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| InkRing | dark companion | PopAtt | FC Top | EC 1 | 0.45 | v 0 sp 0,0 locked | 2.92>3.21@0.24>3.36@0.28>3.51@0.32>4.05@0.4>3.71@0.49>3.76@0.53>3.51@0.57>3.21@0.61>0.05 (custom, nearest partial shrink) | 1>0@0.1>0@0.75>1 (custom, nearest plateau) | #0B0820 | 0 / 1 | 3.9 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| SugarSparks | speck -> floating sparkle | PopAtt | FC Top | EC 6 | 0.2..0.6 | v 22.267..33.4 sp 360,360 D 16.7 a (0,4,0) locked | 0>0.6@0.12>0 (early pop) | 0 const (constant) | #B07CFF | 0 / 1 | 2 | 0..360 / 0 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** JellyRing Emit(1), InkRing Emit(1), SugarSparks Emit(6); cleanup 700 ms.
- **Budget:** Rare 1 layers, 2 burst + 0 live / cap 20 pass.
- **Scale:** reference 8.1 studs (the largest drawn layer: InkRing at 8.1 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9, E11, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `JellyRing` U0.2: a fade in and out (U2.3)
  - `JellyRing` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the jelly ring is the pop itself [Choice]
  - `InkRing` U0.2: a fade in and out (U2.3)
  - `InkRing` U4.5: the Candy Rare cap; the higher tiers keep their own caps
  - `InkRing` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the ink ring outlines the jelly ring from its first frame [Choice]
  - `SugarSparks` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `SugarSparks` U2.6: section 3 #13: the sprites of one emitter never share one angle
  - `SugarSparks` U3.3: Candy: Speed 12 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.40 s) inside Lifetime min 0.4 s
  - `SugarSparks` U3.3: reach kept at 2.00 studs (Speed / Drag): the piece stops sooner, not nearer
  - `SugarSparks` T.TIER: a glint is a tier marker: Epic+ only (PLAYBOOK 3.3)
  - `SugarSparks` TM3: a glint tail: Lifetime randomised 3x, so the glints die one by one instead of together
  - `SugarSparks` U3.3: Candy: Speed 16.8 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.20 s) inside Lifetime min 0.2 s
  - `SugarSparks` U3.3: reach kept at 2.00 studs (Speed / Drag): the piece stops sooner, not nearer
- **Per tier:** `JellyRing` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6; `InkRing` Size: Rare 2.704>2.972@0.24>3.111@0.28>3.25@0.32>3.75@0.4>3.435@0.49>3.482@0.53>3.25@0.57>2.972@0.61>0.046; `SugarSparks` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6.

## `burst.reward`: Reward burst

Props chapter 2.3. Cards: `burst.reward/pro.json` (PASS), `burst.reward/candy.json` (PASS).

**Stack** back to front:
- Light (Z −1, at +100 ms);
- Specs (Z 1);
- Sparks and Cubes (Z 2, Cubes at +500 ms);
- ShockWave (Z 3);
- Star (Z 4).

Three beats come from EmitDelay attributes. Library: 5 units, 5 layers and 55 particles per unit [M].

**Placement.**

- Everything sits on one attachment at the reward point: a 1 × 1 × 1 part, or the Torso for a player buff [M].
- The ShockWave is a FacingCamera flipbook ring (EmitCount 1, life 1, peak 5.12 = 2 H).
- The Light is a soft card behind everything (Z −1) that never passes opacity 0.26 (T ≥ 0.74).

**Timeline.**

```
ms           0     100   200   300   400   500   600  ... 1500
ShockWave    ^###########==========================|
Sparks, Star ^>>>>>>>>>>=====|
Light              ^---=====----|             (opacity <= 0.26)
Cubes                                    ^:::::::::::::::::|
```

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 6 layers, 78 particles (EmitCount 1 + 25 + 5 + 25 + 2 + 20), beats 0 / 100 / 500.
- **Candy (Epic reward)** [Choice]:
  - CandyRing, EmitCount 1, Z 3;
  - 8 SugarStars at +100 ms;
  - 4 Twinkles at +300 ms (the only LE 1 layer, Br 2);
  - 13 particles in all, largest Size 5 (2 H).
  - Dropped: the soft white light (a whiteout risk on the pastel sky) and the streak sparks (not a Candy shape).

#### Card `templates/burst.reward/pro.json`: pro, 6 layers, PASS

- **Use:** Gold / reward burst: a flipbook shock ring, streak sparks that fall, specks, a 4-point star tail, a delayed soft light and late bits. Three beats: 0, +100 ms, +300-500 ms. Job reward, class reward, kind burst, focal `Star`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the reward point; for a player buff use the Torso centre. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the reward point; for a player buff use the Torso centre.

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| RewardAtt | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ShockWave | ring (billboard) | RewardAtt | FC Front | EC 1 | 1 | v 0.01 sp 0,0 locked | 0.437>3.75@0.497>5.125 (grow fast start) | 0 const (constant) | #FFEB53 | 1 / 10 | 3 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| Sparks | streak | RewardAtt | VPar Top | EC 25 | 0.5..1 | v 25 sp -180,180 D 5 a (0,-10,0) locked | 0.875±0.875>0 sq 0.188±1>-0.488±1 (linear shrink) | 1>0@0.25>1 (early-peak triangle) | #FFEB53 | 1 / 10 | 2 | -90 / 0 | kit.sugar_streak |
| Specs | speck | RewardAtt | FC Top | EC 5 | 0.25..0.5 | v 10..15 sp -360,360 D 1 locked | 0.292±0.25>0 (linear shrink) | 1>0@0.101>0 (fade-in hold) | #FFEB53 | 1 / 5 | 1 | -360..360 / 0 | kit.sugar_dot |
| Star | glint | RewardAtt | FC Top | EC 25 | 0.25..0.5 | v 0 sp 0,0 | 1.563±0.125>0.5±0.125 sq -1>0.487 (partial shrink) | 1>0@0.5>1 (triangle) | #FFEB53 | 1 / 10 | 4 | 0 / 0 | kit.candy_star |
| Light | flash (soft, delayed) | RewardAtt | FC Front | EC 2 +100 ms | 0.6 | v 0.001 sp 0,0 locked | 4.5 const (constant) | 1>0.736@0.499>1 (triangle) | #F8FF6B | 0.6 / 10 | -1 | -360..360 / 0 | kit.soft_halo |
| Cubes | bits | RewardAtt | FC Top | EC 20 +500 ms | 1..1.5 | v 25 sp -360,360 D 7 a (0,-15,0) locked | 0>0.687±0.65@0.261>0 (early pop) | 0 const (constant) | #FFF36C | 0.6 / 5 | 2 | -360..360 / -300..300 | kit.heart_sticker |

- **Firing:** switch-off first (U10.2); **0 ms** ShockWave Emit(1), Sparks Emit(25), Specs Emit(5), Star Emit(25); **100 ms** Light Emit(2); **500 ms** Cubes Emit(20); cleanup 2100 ms.
- **Budget:** all 6 layers, 78 burst + 0 live.
- **Scale:** reference 10.25 studs (the largest drawn layer: ShockWave at 10.25 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E5, E9, E13, E18 (studio-checks.md).

#### Card `templates/burst.reward/candy.json`: candy, 3 layers, PASS

- **Use:** Epic reward burst at the pet or altar (4-5 layers, <=60 particles, <=2 H, white <=5%). Job reward, class reward, kind burst, focal `CandyRing`, viewers all, reduced motion hero_only, tiers Epic.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| RewardAtt | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CandyRing | ring (billboard) | RewardAtt | FC Top | EC 1 | 0.6 | v 0 sp 0,0 locked | 0.6>3.9@0.12>4.6@0.4>5 (custom, nearest gentle swell) | 0>0@0.85>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 1 | 3 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| SugarStars | bits | RewardAtt | FC Top | EC 8 | 0.9..1.1 | v 15..25 sp 360,360 D 6 a (0,4,0) locked | 0>0@0.1>0.7±0.175@0.208>0.65±0.163@0.37>0 (custom, nearest early pop) | 1>1@0.09>0@0.1>0@0.82>1 (custom, nearest plateau) | #FFFFFF | 0 / 1 | 1 | 0 / -200..200 | kit.candy_bits 2x2 Loop 0fps SR |
| Twinkles | glint | RewardAtt | FC Top | EC 5 +300 ms | 0.2..0.6 | v 0 sp 0,0 | 1.2±0.1>0.4±0.1 (partial shrink) | 1>0@0.5>1 (triangle) | #B07CFF | 0.3 / 2 | 4 | -15..15 / 0 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** CandyRing Emit(1), SugarStars Emit(8); **300 ms** Twinkles Emit(5); cleanup 1200 ms.
- **Budget:** Epic 3 layers, 14 burst + 0 live / cap 60 pass.
- **Scale:** reference 10 studs (the largest drawn layer: CandyRing at 10.0 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9, E11, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `CandyRing` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `CandyRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `CandyRing` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the ring is the reward pop; it is born at 0.12 x its peak, just over the 0.1 
  - `SugarStars` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `SugarStars` G13: G13: the kit's kit.candy_bits is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `SugarStars` TM2: it fires with its beat and stays hidden for the first 10% of its life (100 ms): a Transparency window, not a delay
  - `SugarStars` U2.5: every piece was one size: each Size key carries an envelope of 0.25 x its value (library pieces 0.56-1.0)
  - `Twinkles` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Twinkles` U1.3: within x2 of the glint median 10 (5 x 1 copies)
  - `Twinkles` U2.6: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `Twinkles` T.TIER: a glint is a tier marker: Epic+ only (PLAYBOOK 3.3)
  - `Twinkles` TM3: a glint tail: Lifetime randomised 3x, so the glints die one by one instead of together
  - `Twinkles` R15: Candy in a bright scene: LightEmission <= 0.3 (R15, the judges' b1 glint value); it also keeps additive layers under R7
- **Per tier:** `Twinkles` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6.

## `burst.explosion`: Explosion

Props chapter 2.4. Cards: `burst.explosion/pro.json` (PASS), `burst.explosion/candy.json` (WAIVED).

**Stack** the Z ladder from [M]:
| Layer | ZOffset |
|---|---|
| FlareH / FlareV (cross, 0 / 90) | 20 |
| Wind sheets | 8.2 |
| Shockwave | 5.6 |
| LingerSpecks (+ black twin) | 3.7 |
| Specks (+ black twin SpecsDark#3) | 3.0 |
| Fliers | 2 |
| GroundRing (+ dark), Shards (+ dark), Smoke | 0 |

Library: 13 units, 10 layers [5–19] and 146 particles per unit [M]. The recipe copies 13 of the 20 layers plus one smoke layer from; the 7 left out are listed under the template with the reason for each. fires everything on one frame: it has no smoke layer and no non-zero EmitDelay [M].

**Placement.**

```
            FlareH x FlareV (Z 20)     cross flare: two copies, Rotation 0 and 90
   \  \   .  |  .   /  /               Shards: VPar, v 158-257, Drag 10 (+ black twin)
    ~~~~~ Wind (Z 8.2) ~~~~~           VPerp Front sheets, Size 26-35, opacity <= 0.44
       (( Shockwave Z 5.6 ))           life 0.125-0.175 s
    /  ~ GroundRing arcs ~  \          VPerp Top + SpreadAngle 360,360: random planes = tilted arcs, to 25.7
             BlastAtt                  0.5 stud invisible part, or 3 studs over a 5x0.5x5 plate
```

- **Values at s = 1** are a showcase finisher: the flare draws 67 studs (13.5 H). Use s = 0.25–0.35 for a 3–4 H gameplay blast (U4.3) [I].
- **Big means dim** (U4.4): wind sheets at opacity ≤ 0.44 and Br 0.68; the ring arcs at opacity ≤ 0.26.
- **The "ground ring" is random-plane arcs.** GroundRing (Hit/3) is VelocityPerpendicular Top, but its SpreadAngle 360,360 gives every card a random plane: the sky capture shows tilted arcs sweeping the frame [M][S]. For a flat ground ring set SpreadAngle 0,0 [Choice] and add a facing twin (U11.2).
- **Dark twins, as measured** [M]: ShardsDark is a 1.0× copy at the same Z; SpecksDark (SpecsDark#3) has the Size and Z of Specks with a shorter life (0.2–0.3 against 0.45–0.8 s); GroundRingDark (Hit/2) is 0.86× of the ring and lies on the Front plane. LingerSpecks / LingerSpecksDark (Specs#1 / #2, life 1–2 s) are the black specks that persist to 0.95 s on the capture [S]. All dark twins are #000000 at LE 0.
- **Fliers** (Speed 300–700, Drag 25) flash to Size 13 at 0.29–0.36 of life, one frame wide: the "glint on the fly".

**Timeline.**

```
ms           0     100   200   300   400   500   ...  2000
Flares       ^#####=====|
Shockwave    ^##|
Shards, Wind ^>>>>>=|
GroundRing   ^==================----|
LingerSpecks ^>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>|      (to 2 s; visible to 0.95 s on the capture)
Smoke        ^~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~|    (        , same frame, life 1.5 s)
```

Everything fires at 0 ms. The v1 "smoke on beat 2 at +500 ms" is withdrawn: neither nor has a delay, and the capture shows no second beat [M][S]. A second smoke beat is a [Choice] (the candy card uses one at +300 ms).

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 14 layers, one beat, 344 particles at s = 1 [M]. The smoke is the full PosExpSmoke layer (#FFFFFF, RotSpeed 0 and its own Size); v1 had changed all three.
- **Candy (Legendary confetti blast)** [Choice]:
  - Pin (Z 5);
  - JellyRing #FF9F1C (Z 4) with a RingOutline #5A3300 at 1.08× (Z 3.9);
  - 15 CandyStreaks;
  - 25 Confetti;
  - on beat 2 at +300 ms: 3 Poof puffs and 8 Sparkles [Choice: the library has no second beat].
  - 54 particles (the computed budget; v1 printed 74 and 55); peak rim Size 8.1 (3.2 H).
  - Dropped: the wind sheets, the flare cross and every #000000 twin.

#### Card `templates/burst.explosion/pro.json`: pro, 14 layers, PASS

- **Use:** Blast: flare cross on top, a fast shockwave, flat ground rings with a dark twin, shards and specks with dark twins, huge low-opacity wind sheets, fast glints, then smoke on beat 2. Job reward, class reward, kind burst, focal `FlareH`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the blast centre; a ground blast puts the host on a 5 x 0.5 x 5 plate with the attachment 3 studs up ([M]). Camera `booth_wide`.
- **Host `Host`:** Part, size (0.5, 0.5, 0.5), Transparency 1, facing anchor; the blast centre; a ground blast puts the host on a 5 x 0.5 x 5 plate with the attachment 3 studs up ([M]).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| BlastAtt | Host | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FlareH | flare (static) | BlastAtt | FC Top | EC 1 | 0.7 | v 0 sp 0,0 locked | 8.272>33.743@0.207>0 sq -1 const (early pop) | 0>0@0.634>1 (hold then cut) | #AC62FF | 1 / 5 | 20 | 0 / 0 | kit.stripe_rays |
| FlareV | flare (static) | BlastAtt | FC Top | EC 1 | 0.7 | v 0 sp 0,0 locked | 8.272>33.743@0.207>0 sq -1 const (early pop) | 0>0@0.634>1 (hold then cut) | #AC62FF | 1 / 5 | 20 | 90 / 0 | kit.stripe_rays |
| Shockwave | ring (billboard) | BlastAtt | FC Top | EC 3 | 0.125..0.175 | v 0 sp 0,0 | 0±3.725>6.159±3.725@0.1>10.1±3.725@0.2>12.924±3.725@0.3>15.042±3.725@0.4>16.662±3.725@0.5>17.907±3.725@0.6>18.859±3.725@0.7>19.576±3.725@0.8>20.104±3.725@0.9>20.487±3.725 (grow fast start) | 0>0@0.45>1 (custom, nearest hold then cut) | #AC62FF | 1 / 5 | 5.587 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| GroundRing | ring (flat card) | BlastAtt | VPerp Top | EC 5 | 1..1.5 | v 0.058 sp 360,360 TS 0.9 | 0>11.031±0.987@0.054>19.435±2.364@0.189>25.738±3.135@0.398>30.203±3.861@0.633>36.243±5.778 (grow fast start) | 1>0.738±0.083@0.085>1 (custom, nearest linear fade) | #AC62FF | 1 / 5 | 0 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| GroundRingDark | ring (flat card), dark twin | BlastAtt | VPerp Front | EC 2 | 0.65..1.45 | v 0.05 sp 360,360 | 0>9.509±0.851@0.054>16.754±2.038@0.189>22.188±2.703@0.398>26.037±3.328@0.633>31.244±4.981 (grow fast start) | 1>0.519±0.087@0.088>1 (custom, nearest linear fade) | #0B0820 | 0 / 1 | 0 | -90 / 0 | kit.frosting_ring 4x4 OneShot |
| Shards | streak | BlastAtt | VPar Top | EC 35 | 0.3..0.45 | v 158.498..256.549 sp -360,360 D 10 locked | 0>10.21±3.565@0.251>0 sq 0.188>0.075±2.925 (early pop) | 0 const (constant) | #AC62FF | 1 / 5 | 0 | 90 / 0 | kit.sugar_streak |
| ShardsDark | streak, dark twin | BlastAtt | VPar Top | EC 35 | 0.3..0.45 | v 158.498..256.549 sp -360,360 D 10 locked | 0>10.21±3.565@0.251>0 sq 0.188>0.075±2.925 (early pop) | 0 const (constant) | #0B0820 | 0 / 5 | 0 | 90 / 0 | kit.candy_bits 2x2 Loop 0fps SR |
| Specks | speck | BlastAtt | FC Top | EC 50 | 0.45..0.8 | v 68.4..136.8 sp -360,360 D 8 | 0>1.368±1.368@0.25>0 (early pop) | 0.15 const (constant) | #AC62FF | 1 / 7.5 | 3.04 | -360..360 / 0 | kit.sugar_dot |
| SpecksDark | speck, dark twin | BlastAtt | FC Top | EC 50 | 0.2..0.3 | v 68.4..136.8 sp -360,360 D 8 | 0>1.368±1.368@0.25>0 (early pop) | 0.15 const (constant) | #0B0820 | 0 / 7.5 | 3.04 | -360..360 / 0 | kit.sugar_dot |
| LingerSpecks | lingering specks (violet, li | BlastAtt | FC Top | EC 35 | 1..2 | v 70.497..158.618 sp -360,360 D 7 | 0>4.582@0.25>0 (early pop) | 0 const (constant) | #AC62FF | 1 / 5 | 3.674 | -360..360 / -360..360 | kit.sugar_dot |
| LingerSpecksDark | lingering specks, black twin | BlastAtt | FC Top | EC 35 | 1..2 | v 70.497..158.618 sp -360,360 D 7 | 0>4.582@0.25>0 (early pop) | 0 const (constant) | #0B0820 | 0 / 5 | 3.674 | -360..360 / -360..360 | kit.sugar_dot |
| Wind | wind sheet | BlastAtt | VPerp Front | EC 7 | 0.2..0.3 | v 0.004 sp -360,360 | 0>20.568±2.057@0.3>34.966±6.171 (grow fast start) | 1>0.563@0.499>1 (triangle) | #3F3F3F | 0 / 0.68 | 8.227 | -360..360 / 0 | kit.sugar_streak |
| Fliers | glint (flying, one-frame spi | BlastAtt | FC Top | EC 35 | 0.2..0.5 | v 300..700 sp 360,360 D 25 TS 0.7 locked | 0>0.313@0.291>13@0.36>0.31@0.662>0 sq 0>0@0.349>-1@0.351>1@0.359>-1@0.368>0@0.37>0 (custom, nearest mid pop) | 0 const (constant) | #AC62FF/#FFFFFF | 1 / 15 | 2 | 0 / 0 | kit.candy_star |
| Smoke | smoke (beat 1, imported from | BlastAtt | FC Top | EC 50 | 1.5 | v 50..150 sp 360,360 D 6 | 0.687>8.063±0.73@0.19>9.438±0.563@0.495>8.75±0.339@0.814>4.813±0.154@0.943>0 (custom, nearest gentle swell) | 1>0.85@0.198>1 (early-peak triangle) | #FFFFFF | 0 / 1 | 0 | -360..360 / 0 | kit.sugar_puff 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** FlareH Emit(1), FlareV Emit(1), Shockwave Emit(3), GroundRing Emit(5), GroundRingDark Emit(2), Shards Emit(35), ShardsDark Emit(35), Specks Emit(50), SpecksDark Emit(50), LingerSpecks Emit(35), LingerSpecksDark Emit(35), Wind Emit(7), Fliers Emit(35), Smoke Emit(50); cleanup 2100 ms.
- **Budget:** all 14 layers, 344 burst + 0 live.
- **Scale:** reference 72.486 studs (the largest drawn layer: GroundRing at 72.486 studs (2 x peak Size, beam width or mesh siz).
- **Unknowns:** E1, E2, E5, E8, E9, E13, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Shockwave` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `GroundRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `GroundRingDark` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `ShardsDark` G13: G13: the kit's kit.candy_bits is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N
  - `Smoke` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout N

#### Card `templates/burst.explosion/candy.json`: candy, 7 layers, WAIVED (waivers U2.3)

- **Use:** Legendary confetti blast (6-8 layers, <=150 particles, <=3 H, white <=8% for <=3 frames). Job reward (cinematic), class cinematic, kind burst, focal `JellyRing`, viewers all, reduced motion hero_only, tiers Legendary, Mythic.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| BlastAtt | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| PoofSlot1 | FxHost | (0.058, 0.982, 0.178) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| PoofSlot2 | FxHost | (-0.831, -0.504, 0.244) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| PoofSlot3 | FxHost | (0.837, -0.517, -0.225) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Pin | hero pin | BlastAtt | FC Top | EC 1 | 0.15 | v 0 sp 0,0 locked | 0.8>2.5@0.3>0 (early pop) | 0 const (constant) | #FFFFFF | 0 / 1 | 5 | 0 / 0 | kit.candy_star |
| JellyRing | hero shape | BlastAtt | FC Top | EC 1 | 0.5 | v 0 sp 0,0 locked | 5.41>5.95@0.24>6.23@0.28>6.5@0.32>7.5@0.4>6.87@0.49>6.96@0.53>6.5@0.57>5.95@0.61>0.09 (custom, nearest partial shrink) | 0 const (constant) | #FF9F1C | 0 / 1 | 4 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| RingOutline | dark companion | BlastAtt | FC Top | EC 1 | 0.5 | v 0 sp 0,0 locked | 5.84>6.42@0.24>6.72@0.28>7.02@0.32>8.1@0.4>7.42@0.49>7.52@0.53>7.02@0.57>6.42@0.61>0.09 (custom, nearest partial shrink) | 0.35 const (constant) | #5A3300 | 0 / 1 | 3.9 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| CandyStreaks | streak | BlastAtt | VPar Top | EC 15 | 0.3..0.45 | v 40..60 sp 360,360 D 11.6 locked | 0>1.335±0.334@0.25>0 sq 0.5>1.5 (early pop) | 0 const (constant) | #FFC93C | 0 / 1 | 2 | 90 / 0 | kit.sugar_streak |
| Confetti | bits | BlastAtt | FC Top | EC 25 | 0.8..1.1 | v 25..40 sp 360,360 D 7.7 a (0,4,0) | 0.05±0.013>0.56±0.14@0.18>0.46±0.115@0.4>0.42±0.105@0.8>0 (custom, nearest early pop) | 0>0@0.8>1 (custom, nearest hold then cut) | #FF9F1C | 0 / 1 | 1 | 0..360 / -300..300 | kit.candy_bits 2x2 Loop 0fps SR |
| Poof | smoke (beat 2) | PoofSlot1,PoofSlot2,PoofSlot3 | FC Top | EC 1 +300 ms | 0.5 | v 0..3 sp 360,360 D 6.7 | 3.073>3.841 (gentle swell) | 0 const (constant) | #FFFFFF | 0 / 1 | 0 | -15..15 / 0 | kit.sugar_puff 4x4 OneShot |
| Sparkles | glint (beat 2) | BlastAtt | FC Top | EC 8 +300 ms | 0.267..0.8 | v 10.416..20.834 sp 360,360 D 12.5 a (0,4,0) | 0>0.8@0.2>0 (early pop) | 0 const (constant) | #FFE98A | 0.3 / 2 | 3 | -15..15 / 0 | kit.candy_star |

- **Firing:** switch-off first (U10.2); **0 ms** Pin Emit(1), JellyRing Emit(1), RingOutline Emit(1), CandyStreaks Emit(15), Confetti Emit(25); **300 ms** Poof Emit(1), Sparkles Emit(8); cleanup 1200 ms.
- **Budget:** Legendary 6 layers, 54 burst + 0 live / cap 150 pass; Mythic 6 layers, 54 burst + 0 live / cap 250 pass.
- **Scale:** reference 16.2 studs (the largest drawn layer: RingOutline at 16.2 studs (2 x peak Size, beam width or mesh size).
- **Unknowns:** E1, E2, E5, E9, E11, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Pin` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Pin` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the hero pin is the blast frame [Choice]
  - `JellyRing` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the jelly ring is the blast front [Choice]
  - `RingOutline` U7.3: a Candy twin peaks at opacity 0.5-0.8 in ink, the hue's darkest shade or grape (PLAYBOOK L3 wins over PROPS U7.3 (opacity 0.2-0.5): every tw
  - `RingOutline` U4.5: the Candy Legendary cap; the higher tiers keep their own caps
  - `RingOutline` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the ink outline must frame the jelly ring from its first frame [Choice]
  - `CandyStreaks` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `CandyStreaks` U3.3: Candy: Speed 60 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.29 s) inside Lifetime min 0.3 s
  - `CandyStreaks` U2.5: every piece was one size: each Size key carries an envelope of 0.25 x its value (library pieces 0.56-1.0)
  - `CandyStreaks` R3: mass 60 vs hero 92.8: a support stays under 0.45 x the hero (Size x 0.83)
  - `Confetti` U2.3: birth at 0.2 = 0.36 x peak; 0.05 hides it (envelope kept below the key)
  - `Confetti` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Confetti` G13: G13: the kit's kit.candy_bits is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookMode One
  - `Confetti` U3.3: Candy: Speed 40 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.43 s) inside Lifetime min 0.8 s
  - ... 20 more in the card
- **Per tier:** `RingOutline` Size: Legendary 5.407>5.944@0.24>6.222@0.28>6.5@0.32>7.5@0.4>6.87@0.49>6.963@0.53>6.5@0.57>5.944@0.61>0.083.

## `burst.ink`: Ink impact frame

Props chapter 2.5. Cards: `burst.ink/pro.json` (PASS), `burst.ink/candy.json` (WAIVED).

**Stack** back to front:
- SmokeBurst (Z −1);
- SpinRing and the sprays (Z 0);
- the black slash cards (Z 0.1–0.9);
- the colour slash (Z 1);
- the late wind sheets (Z 2);
- flash (Z 3).

The recipe copies one complete impact set, LeftHorizontal1: the cards and sprays at 0 ms, the winds at +3 ms. holds three more complete sets on their own attachments (RightHorizontal2 at (0, 0, −10.143) with EmitDelay 0.05 on all 15 layers; LeftVertical1 at (−5.593, 0, −0.117) and RightVertical2 at (6.113, 0, −0.074), 20 layers each); they are described in `extra.otherSets`, not copied. Library: 4 units, a median of 11 layers and 630 particles [M].

**Placement.**

```
top view, strike along -Z (only Impact is in the recipe; the other sets are for reference)
                    RightHorizontal2 (0, 0, -10.143) = 2 H ahead, EmitDelay 0.05, 15 layers
                           ^
LeftVertical1 (-5.593, 0, -0.117) | RightVertical2 (6.113, 0, -0.074)   20 layers each
         \                 |                 /
                 Impact (0, 0, 0)            4x4x4 invisible ball host, -Z along the strike
```

- **Slash cards.** VelocityPerpendicular, Size 14–20, fully opaque, life 0.05–0.185 s, fixed Rotation 155 / 166, LE −2 on the black card [M]. They are the "frame". The black 155° card (Size 14) sits at Z 0.9, in front of the colour card and 0.1 behind the Size 20 "s" card (U7).
- **Sprays.** A Disc on the attachment with ShapePartial 0 and direction Left, Speed 110–190, Drag 18: they stop hard within 6–15 studs (U3.3). Disc on an Attachment is E3 [E?].
- **Winds.** Hidden until 0.29 of their life (T 1 → 1 @0.29 → 0 @0.55 → 1), so they appear after the cards.
- **Big version.** BigSlash is the whole set scaled ×1.551, offset −15.731 [M].
- **Hit-stop.** A script TimeScale dip of 0.044–0.1 s adds weight without pixels.

**Timeline.**

Cards 0–185 ms; sprays stop by about 180 ms; winds from +3 ms, visible 30–200 ms. (A two-set version adds RightHorizontal2 at +50 ms.)

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** 7 layers, 64 particles, one set. Ball's value population is 5 hot: 25 mid: 10 ink: 25–35 dark.
- **Candy (Legendary+ ink pop only)** [Choice]:
  - Candy has no screen-dark impact frame (the 2D cinematic owns dims).
  - InkStar (EC 1, 90 ms), InkRing #0B0820 (EC 1, 0.12 s) and 10 CreamSprays at +50 ms: 12 particles.
  - A 0.05 s TimeScale hit-stop is allowed: it adds no pixels.

#### Card `templates/burst.ink/pro.json`: pro, 7 layers, PASS

- **Use:** Anime impact frame / black flash: full-opacity dark slash cards for 0.05-0.2 s, dark and coloured speck sprays that stop hard, wind sheets that appear late, a follow-through group 10 studs ahead at +50 ms. Job feedback, class feedback, kind burst, focal `SlashColour`, viewers all, reduced motion hero_only.
- **Anchor:** part `Ball`; the contact point, turned so -Z points along the strike [I]. Camera `booth_wide`.
- **Host `Ball`:** Part, size (4, 4, 4), Transparency 1, facing anchor; the contact point, turned so -Z points along the strike [I].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Impact | Ball | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SlashDark | slash card | Impact | VPerp Top | EC 2 | 0.05..0.185 | v 0.002 sp 0,0 Box Volume Inward | 14 const (constant) | 0 const (constant) | #0B0820 | -2 / 15 | 0.9 | 155 / 0 | kit.ribbon_swoosh 4x4 OneShot |
| SlashColour | slash card | Impact | VPerp Top | EC 2 | 0.185 | v 0.002 sp 0,0 Box Volume Inward | 20 const sq -0.35 const (constant) | 0 const (constant) | #1E319E/#59429E | 0 / 15 | 1 | 166 / 310 | kit.ribbon_swoosh 4x4 OneShot |
| SpinRing | ring (flat card) | Impact | VPerp Top | EC 2 | 0.225 | v 0.002 sp 0,0 Box Volume Inward | 11.5 const (constant) | 1>0.456@0.179>0.475@0.649>0.775@0.732>0.906@0.796>0.962@0.858>1 (custom, nearest early-peak triangle) | #0B0820 | 0 / 20 | 0 | -15 / -800 | kit.frosting_ring 4x4 OneShot |
| SprayDark | speck | Impact | FC Left | EC 25 | 0.1..0.6 | v 110..190 sp 0,180 D 18 Disc Volume Outward | 0>1±1@0.082>0.5±0.294@0.691>0 (early pop) | 0 const (constant) | #010208 | 0.5 / 14 | 0 | -360..360 / -100..100 | kit.sugar_dot |
| SprayColour | speck | Impact | FC Left | EC 5 | 0.1..0.6 | v 110..190 sp 15,180 D 18 Disc Volume Outward | 0>1±1@0.082>0.5±0.294@0.691>0 (early pop) | 0 const (constant) | #59429E | 1 / 15 | 0 | -360..360 / -100..100 | kit.sugar_dot |
| WindLate | wind sheet | Impact | VPerp Top | EC 3 +3 ms | 0.1..0.375 | v 0.002 sp 15,15 a (0,0.004,0) Disc Volume Outward | 0>12.255@0.367>18.72 (grow fast start) | 1>1@0.295>0@0.545>1 (late triangle) | #060E1E | -2 / 15 | 2 | -360..360 / 180 | kit.sugar_streak |
| SmokeBurst | smoke | Impact | FC Left | EC 25 | 0.1..0.6 | v 110..190 sp 0,180 D 18 Disc Volume Outward | 6 const (constant) | 0.4 const (constant) | #0B0820 | 0 / 5 | -1 | -360..360 / -100..100 | kit.sugar_puff 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** SlashDark Emit(2), SlashColour Emit(2), SpinRing Emit(2), SprayDark Emit(25), SprayColour Emit(5), SmokeBurst Emit(25); **3 ms** WindLate Emit(3); cleanup 700 ms.
- **Budget:** all 7 layers, 64 burst + 0 live.
- **Scale:** reference 40 studs (the largest drawn layer: SlashColour at 40 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E3, E5, E7, E9, E13, E17, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SpinRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `SmokeBurst` G13: G13: the kit's kit.sugar_puff is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout G

#### Card `templates/burst.ink/candy.json`: candy, 3 layers, WAIVED (waivers U2.3)

- **Use:** Legendary+ 'ink pop' only; Candy has no screen-dark impact frame (the 2D cinematic owns dims) [Choice]. Job feedback, class feedback, kind burst, focal `InkRing`, viewers all, reduced motion hero_only.
- **Anchor:** world `altar.dice_centre` at (-16, 10.81, -8). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 10.81, -8); Anchored = the dice centre O + (0, 10.2, 0).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Impact | FxHost | (0, 0, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| InkStar | slash card -> hero | Impact | FC Top | EC 1 | 0.125 | v 0 sp 0,0 | 4 const (constant) | 0>0@0.8>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 1 | 0 | 0 / 0 | kit.candy_star |
| InkRing | ring | Impact | FC Top | EC 1 | 0.3 | v 0 sp 0,0 | 1>2.5 (grow fast start) | 0>0@0.6>1 (hold then cut) | #0B0820 | 0 / 1 | -0.5 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| CreamSpray | speck | Impact | FC Left | EC 10 | 0.3..0.55 | v 60..90 sp 0,90 D 18 Disc Volume Outward | 0>0@0.118>0.5@0.188>0 (custom, nearest early pop) | 1>1@0.108>0@0.118>0 (custom, nearest fade-in hold) | #FFFFFF | 0 / 1 | 1 | -15..15 / 0 | kit.sugar_dot |

- **Firing:** switch-off first (U10.2); **0 ms** InkStar Emit(1), InkRing Emit(1), CreamSpray Emit(10); cleanup 450 ms.
- **Budget:** Common 2 layers, 11 burst + 0 live / cap 12 pass.
- **Scale:** reference 10 studs (the largest drawn layer: InkRing at 10 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E3, E9, E11, E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `InkStar` U2.3: the star cut off at full opacity; a 20% fade hides the death
  - `InkStar` U4.1: the ink hit's blunt starburst is its impact flash (one sprite, 0.17 s), not a tail glint (K3: 0.5-0.95); it stays an Epic+ accent (a Common 
  - `InkStar` U1.4: into the role band 0.125-0.35 s (flash, burst) (scaled, the spread kept where the band allows)
  - `InkStar` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the ink star is the impact frame (draws its ink frame at t = 0) [Choice]
  - `InkRing` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `InkRing` U1.4: into the role band 0.3-0.85 s (ring, burst) (scaled, the spread kept where the band allows)
  - `InkRing` U4.5: the Candy cap for a tier-less card is the lowest tier's (Common 2.5)
  - `InkRing` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the ink ring is born with the ink star [Choice]
  - `CreamSpray` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `CreamSpray` U1.4: into the role band 0.25-1.5 s (mote, burst) (scaled, the spread kept where the band allows)
  - `CreamSpray` U2.6: the sheet has a lit side (or erodes one way): the sprites differ by a small tilt, never by a turn
  - `CreamSpray` TM2: it fires with its beat and stays hidden for the first 12% of its life (50 ms): a Transparency window, not a delay

## `burst.ground`: Ground hit and shockwave ring

Props chapter 2.6. Cards: `burst.ground/pro.json` (PASS), `burst.ground/candy.json` (WAIVED).

**Stack** - **Ground hit** (`burst.ground`) [M]:
  - a Crack decal (VPerp Top, Size 30, black, Br 0, held 3 s by its Lifetime [M]; the capture shows it full at 0 s and thinning by 0.99 s, and ends near 1 s, so the 3 s hold is unverified [S]);
  - Impact and ImpactDark (VPerp Bottom + Inward, Size 12 / 20);
  - Ash and Fire twins popping from the surface at 0.25–0.46 of life;
  - an opaque FloorRing (15 → 25).
- **Shockwave ring** (`ground.T1`) [M]:
  - Ring ×2, plus the RingFC facing twin at 0.94×;
  - GroundCard and DarkUnder at +100 ms;
  - a DustFan along the floor.

Library: 7 ground-hit units (2 layers, 2.5 particles each) and 12 ring units [M].

**Placement.**

```
side view                                   top view
   host 1x1x1 (bottom face on the floor)        .-~~~~~~~-.   Ring: VPerp Top, 1.8 -> 10.4 (4.2 H)
   FloorAtt (0, -0.6, 0) = 0.1 under it       (  .-~~~-.  )  RingFC: FC twin 0.94x, Z 0 (for low cameras)
  ======*====================== floor         ( ( Card  ) )  GroundCard 6.5 + DarkUnder Z -0.5
        character-centred: HRP (0, -3, 0)      (  '-...-'  )  DustFan: Front, spread (0, 360), v 45-70, Drag 7.5
                                                '-.......-'
```

- **Anchor.** 0.1 studs below the host's bottom face, i.e. on the floor [M]; or HRP + (0, −3, 0) for a character-centred hit [M −3.254].
- **Ring growth.** The ring opens from 0.17 of its peak with the opacity peak at 0.1 of its life (T 0.25), so the hit point stays clear for the first 0.1 s [M].
- **Low camera.** Below 25° of camera pitch keep the RingFC twin (U11) [M: 1 of 12 ring units does this].
- **Surface pops.** Ash / Fire twins on a Box Surface emit with Size 0 until 0.25 of their life, then pop to 3.45 by 0.46: particles that "erupt" from the ground [M].

**Timeline.**

```
ms           0     100   200   300   400   500   ...  950
Ring x2      ^#=========------|
GroundCard         ^####==========|
DustFan      ^>>>>>>>>====---|
Crack        ^================================================ (3 s)
```

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.**
  - T1: 18 particles, ends at 950 ms.
  - Ground hit: Crack + Impact pair + Ash/Fire pair + FloorRing, one beat, 56 particles. FloorRing is a composite (Size and plane from Floor/Impact6222#1, Brightness 5 from Floor/1/Impact6222); `src` lists both. Crack keeps the library FlipbookFramerate 32 (E9).
- **Candy (Epic and up reward ground ring)** [Choice]:
  - Ring (5.8 → 10.5, starting outside the 11-stud altar base) + RingFC (0.94×, opacity 0.6) + SugarDust.
  - Legendary and Mythic add Ring2 at +120 ms (0.8×).
  - 13 particles at most.
  - No cracks, no giant flares.
  - Common and Rare get no ring (a ring on every roll read as Epic).
  - The bursts study's candy ring now uses the same curve (section 5, C10).

#### Card `templates/burst.ground/pro.json`: pro, 6 layers, PASS

- **Use:** Ground impact: a flat crack or ring decal on the floor (VelocityPerpendicular Top), an ash/fire twin that pops from the surface, optional dim giant flares. Job reward, class reward, kind burst, focal `FloorRing`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; bottom face on the floor (host centre 0.5 above the floor); for a character-centred slam use the HRP with FloorAtt at (0, -3, 0) [I from -3.254]. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; bottom face on the floor (host centre 0.5 above the floor); for a character-centred slam use the HRP with FloorAtt at (0, -3, 0) [I from -3.254].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| FloorAtt | Host | (0, -0.6, 0) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Crack | ground crack | FloorAtt | VPerp Top | EC 1 | 3 | v 0.001 sp 0,0 | 30 const (constant) | 0 const (constant) | #0B0820 | 0 / 0 | 0 | -180..180 / 0 | kit.x.ground_crack 4x4 OneShot |
| Impact | ring (flat card) | FloorAtt | VPerp Bottom | EC 2 | 0.3 | v 0.001 sp 0,0 locked Box Volume Inward | 12 const (constant) | 1>0@0.2>0@0.5>0@0.801>1 (plateau) | #FF2903 | 1 / 2 | 1 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| ImpactDark | ring (flat card), dark twin | FloorAtt | VPerp Bottom | EC 2 | 0.3 | v 0.001 sp 0,0 locked Box Volume Inward | 20 const (constant) | 1>0@0.2>0@0.5>0@0.801>1 (plateau) | #0B0820 | 0 / 1 | 0.5 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |
| Ash | smoke (surface pop) | FloorAtt | FC Front | EC 25 | 0.5 | v 30..50 sp 0,360 D 2 locked Box Surface Outward | 0>0@0.252>3.446@0.458>0 (custom, nearest mid pop) | 0 const (constant) | #0B0820 | 0 / 5 | 0.6 | -360..360 / 0 | kit.sugar_puff 4x4 OneShot 1fps SR |
| Fire | fire twin | FloorAtt | FC Front | EC 25 | 0.5 | v 30..50 sp 0,360 D 2 locked Box Surface Outward | 0>0@0.252>3.446@0.458>0 (custom, nearest mid pop) | 0 const (constant) | #FF350C | 0.1 / 5 | 0.7 | -360..360 / 0 | kit.sugar_puff 4x4 OneShot 1fps SR |
| FloorRing | ring (flat card) | FloorAtt | VPerp Top | EC 1 | 0.2..0.4 | v 0.001 sp 0,0 | 15>16.602@0.1>18.115@0.2>19.529@0.3>20.831@0.4>22.005@0.5>23.031@0.6>23.881@0.7>24.52@0.8>24.902@0.9>25@1>25 (gentle swell) | 0>0@0.827>1 (custom, nearest hold then cut) | #644FFF | 0 / 5 | 0 | -360..360 / 0 | kit.frosting_ring 4x4 OneShot |

- **Firing:** switch-off first (U10.2); **0 ms** Crack Emit(1), Impact Emit(2), ImpactDark Emit(2), Ash Emit(25), Fire Emit(25), FloorRing Emit(1); cleanup 3100 ms.
- **Budget:** all 6 layers, 56 burst + 0 live.
- **Scale:** reference 60 studs (the largest drawn layer: Crack at 60 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9, E13, E17, E18 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Impact` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `ImpactDark` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou

#### Card `templates/burst.ground/candy.json`: candy, 2 layers, WAIVED (waivers U11)

- **Use:** Epic/Legendary ground ring at the altar; matches the existing recipe vfx/recipes/reward_epic.json. Job reward, class reward, kind burst, focal `Ring`, viewers all, reduced motion hero_only.
- **Anchor:** world `altar` at (-16, 0.66, -8); world position (-16, 0.66, -8); Anchored (altar origin x/z, bottom face on the ground). Camera `CameraRoll`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; world position (-16, 0.66, -8); Anchored (altar origin x/z, bottom face on the ground).

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| FloorAtt | FxHost | (0, -0.5, 0) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ring | ring (flat card) | FloorAtt | VPerp Top | EC 1 | 0.6 | v 0.01 sp 0,0 | 1.381>2.119@0.12>2.405@0.4>2.5 (gentle swell) | 0>0@0.85>1 (custom, nearest hold then cut) | #FFFFFF | 0 / 1 | 0 | 0 / 0 | kit.frosting_ring 4x4 OneShot |
| Crumbs | bits | FloorAtt | FC Top | EC 8 | 0.65..0.95 | v 10..16 sp 20,20 D 5.6 a (0,4,0) Disc Volume Outward | 0.05±0.013>0.05±0.013@0.062>0.5±0.125@0.231>0 (custom, nearest early pop) | 1>1@0.052>0@0.062>0@0.812>1 (custom, nearest plateau) | #B07CFF | 0 / 1 | 1 | 0 / -300..300 | kit.candy_bits 2x2 Loop 0fps SR |

- **Firing:** switch-off first (U10.2); **0 ms** Ring Emit(1), Crumbs Emit(8); cleanup 750 ms.
- **Budget:** Common 2 layers, 9 burst + 0 live / cap 12 pass.
- **Scale:** reference 21 studs (the largest drawn layer: Ring at 21.0 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E3, E9 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `Ring` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Ring` G13: G13: the kit's kit.frosting_ring is a Grid4x4 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayou
  - `Ring` U4.1: to the edge of the role ladder 2.4-5.6 (ring, burst) (the smallest change; the curve's shape kept)
  - `Ring` U4.5: the Candy cap for a tier-less card is the lowest tier's (Common 2.5)
  - `Ring` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the landing ring is the landing frame [Choice]
  - `Crumbs` U2.3: birth at 0.2 = 0.4 x peak; 0.05 hides it
  - `Crumbs` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Crumbs` G13: G13: the kit's kit.candy_bits is a Grid2x2 sheet (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookMode One
  - `Crumbs` U1.4: into the role band 0.6-1.5 s (bits, burst) (scaled, the spread kept where the band allows)
  - `Crumbs` U3.3: Candy: Speed 16 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.59 s) inside Lifetime min 0.6 s
  - `Crumbs` U3.5: Candy bits float up (+3..+6); only coins fall
  - `Crumbs` TM2: it fires with its beat and stays hidden for the first 6% of its life (50 ms): a Transparency window, not a delay
  - `Crumbs` U2.5: every piece was one size: each Size key carries an envelope of 0.25 x its value (library pieces 0.56-1.0)
  - variant waiver U11: a floor ring lies flat and reads 19.7 deg from CameraRoll (< 25): an ellipse about 0.34 as tall as wide. The U11 remedy (a FacingCamera twin
- **Per tier:** `Crumbs` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6.

## `burst.slashhit`: Slash and crescent

Props chapter 2.7. Cards: `burst.slashhit/pro.json` (PASS), `burst.slashhit/candy.json` (WAIVED).

**Stack** - **Crescent group** (Ball LeftHorizontal1, measured): the 166° colour card (Size 12.2, Z 0.1), the 155° dark card (Size 14, Z 0.9, 1.15× and **in front** of the colour card), the bright "s" hero card (Size 20, Z 1) [M].
- **Hit group** 0.9 H ahead at +100 ms: the cut line (Z 1) and mirrored side specks (Z 1).
- **Sparks** on the hit attachment with no delay: on the capture they come first (0–60 ms) [M][S].
- **Delayed glints** from the Slash VFX blade rod (Z 0.32).

Library: 8 slash-hit units, 45.5 particles median; 63 emitters + 15 beams + 2 trails [M].

**Placement.**

```
top view (attacker at the bottom, swing toward -Z)

                 Hit (0, 0, -4.54)  = 0.9 H ahead: cut line VPerp Front, Rotation 88-92, Squash 0 -> 2.1
          <-- SpecsLeft   |   SpecsRight -->   VPar Left / Right, Size 0 -> 2.67, Acc Z -10
                     sparks fly Back (toward the attacker), spread 100, Drag 5, no delay
     .-~~~~~~~~~~~~~~~~~~~~~~-.      crescent cards: VPerp (swing plane), colour 12.2 at Z 0.1,
    (      SlashCentre          )    dark 14 at Z 0.9 (in front), hero 20 at Z 1
          (0, 0, +0.128)             ground swirl option at SlashCentre + (0, -3.7, 0)
    ====[ BladeRod 1.37 x 13.631 x 1.37 ]====   glints emit from the rod volume (InAndOut, ShapePartial 7)
```

- **Crescent cards.**
  - VelocityPerpendicular on 84%, Speed 0.002, Size constant on 76%, T 0 on 67%, life 0.185 s, EmitCount 2 [M].
  - Fixed Rotation (166 / 155) aims the arc; the sweep is drawn in the flipbook frames.
  - Dark crescents on 67% [M].
- **Blade host** (Slash VFX) [M]: most layers emit from a 1.37 × 13.631 × 1.37 rod Part laid along the slash chord; the star glints use its volume (InAndOut, ShapePartial 7). A host Part shaped like the blade puts particles along the cut with no script.
- **Beam option** (Slash VFX), two separate sets (chapter 2.15 has both as `pro_crescent` and `pro_crescent_timed`) [M]:
  - set 1, Beams1–4: attachments 13.608 apart; CurveSize +9.136 / +9.136 (Beam1, Beam4) and −9.136 / −9.136 (Beam2, Beam3), i.e. the same sign on both ends, 0.671 × the distance; Segments 18; Width 9.707 / 8.565 → 0; LE 0 Br 10, light tint Z 0, deep tint Z −0.01; no timing attributes. The same-sign pair bends into one arc only if the far attachment faces the other way (U9.3, E19);
  - set 2, Attach_1A: 5 beams, 14.045 apart, CurveSize −9.831 / +8.427 or −9.129 / +9.831, Width 0.702 or 2.809 → 4.213, Segments 50, EndDelay 0.08–0.25: the only script-timed beams.
- **Mesh option**:
  - a core crescent plus a same-size white twin (it must be offset or turned to avoid z-fighting);
  - dark and light outlines 1.153 × 1.066 of the core;
  - swept −70 → +20° in 0.16 s (Quad Out), with an echo copy 20–40 ms later at T 0.5 [S][I].

**Timeline.**

```
ms            0     100   200   300   400   500
Sparks        ^>>>|                               0-60 ms on the capture (no EmitDelay)
Arc / ring          ^..#####|                     120-230 ms
Cut line            ^.....######|                 190-330 ms (fired at +100 ms)
Side specks         ^>>>>>>>=====|
Crescent(s)   ^#####====|                         peak about 80-90 ms (Ball set)
Glints        ^..........#####====|                bloom at 0.4-0.5 of life (85-450 ms)
```

Beat order on the Slash-01 capture: sparks, then the arc, then the cut line [S]. v1 put the sparks at +100 ms with the hit group; the library Sparks have no EmitDelay [M].

**Recipe card notes** (from the study; where they differ from the card below, the card wins).
- **Pro.** `energy.slash` 8 layers, 73 particles; `burst.slashhit` 5 layers, 60 particles; one frame plus the +100 ms hit group.
- **Candy.**
  - **Dice spin-up swoosh** (`energy.slash` candy):
    - two swooshes at 0 and 150 ms: the body (Size 3.4, Rotation 166, Z 0) and a tier-dark under-copy re-derived from the measured pairs (1.15×: Size 3.9, Rotation 155, i.e. turned −11° as in Ball); the under-copy sits behind at Z −0.2 [Choice], because Candy has no hero card to cover a dark card in front (U7);
    - SugarSpecks and tier Glints at 150 ms;
    - no cut line.
    - Section 5 turns both swooshes to FacingCamera, because CameraRoll sees the spin plane at about 11° [I].
  - **Common/Rare swipe** (`burst.slashhit` candy): SwipeArc + HitPin + 8 Sprinkles, 10 particles.
  - **Mesh swoosh** (`mesh.slash_arc` candy): a template only; no Candy moment needs it today.

#### Card `templates/burst.slashhit/pro.json`: pro, 5 layers, PASS

- **Use:** Melee swing + hit: a flat arc card on the swing plane at the attacker, and 100 ms later a vertical hit line, mirrored side lines and back-flying sparks 4.5 studs ahead. Optional beam crescent. Job feedback, class feedback, kind burst, focal `HitLine`, viewers all, reduced motion hero_only.
- **Anchor:** part `Host`; the weapon root, -Z along the swing [I]. Camera `booth_wide`.
- **Host `Host`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the weapon root, -Z along the swing [I].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Swing | Host | (0, 0, 0.128) | (1, 0, 0) / (0, 1, 0) | identity [M Studio] |
| Hit | Host | (0, 0, -4.539) | (1, 0, 0) / (0, 1, 0) | contradicted: card identity; measured (0, 180, 0), faces back at the swing: placement.md 11 |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SwingArc | slash card | Swing | VPerp Bottom | EC 5 | 0.4 | v 0.001 sp 5,5 | 5 const (constant) | 1>1@0.293>0@0.5>0@0.612>1 (late triangle) | #FFFFFF | 1 / 10 | 0 | -100 / 0 | kit.ribbon_swoosh 4x4 OneShot |
| HitLine | slash card | Hit | VPerp Front | EC 10 +100 ms | 0.4 | v 0.001 sp 3,3 locked | 6 const sq 0>2.1 (constant) | 1>0@0.1>0 (fade-in hold) | #FFFFFF | 1 / 5 | 1 | 88..92 / 0 | kit.sugar_streak |
| SideLineR | streak | Hit | VPar Right | EC 10 +100 ms | 0.4 | v 10 sp 5,0 a (0,0,-10) locked | 0>2.67 (linear grow) | 1>0@0.499>1 (triangle) | #FFFFFF | 1 / 5 | 1 | 85..95 / 0 | kit.sugar_streak |
| SideLineL | streak | Hit | VPar Left | EC 10 +100 ms | 0.4 | v 10 sp 5,0 a (0,0,-10) locked | 0>2.67 (linear grow) | 1>0@0.499>1 (triangle) | #FFFFFF | 1 / 5 | 1 | 85..95 / 0 | kit.sugar_streak |
| Sparks | streak | Hit | VPar Back | EC 25 | 0.5..1 | v 25 sp 100,100 D 5 a (10,-10,0) locked | 0.875±0.875>0 sq 0.188±1>-0.488±1 (linear shrink) | 1>0@0.25>1 (early-peak triangle) | #FFFFFF | 1 / 10 | 2 | -90 / 0 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** SwingArc Emit(5), Sparks Emit(25); **100 ms** HitLine Emit(10), SideLineR Emit(10), SideLineL Emit(10); cleanup 1100 ms.
- **Budget:** all 5 layers, 60 burst + 0 live.
- **Scale:** reference 12 studs (the largest drawn layer: HitLine at 12 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E2, E5, E9, E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `HitLine` G13: G13: the kit's kit.sugar_streak is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout 
  - `SideLineR` G13: G13: the kit's kit.sugar_streak is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout 
  - `SideLineL` G13: G13: the kit's kit.sugar_streak is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout 

#### Card `templates/burst.slashhit/candy.json`: candy, 3 layers, WAIVED (waivers U11)

- **Use:** Common/Rare 'swipe' (claim, tap-to-collect): <=10-20 particles, <=1.5 H. Job feedback, class feedback, kind burst, focal `SwipeArc`, viewers all, reduced motion hero_only.
- **Anchor:** part `FxHost`; the claimed object's centre, -Z toward the player [Choice]. Camera `booth_wide`.
- **Host `FxHost`:** Part, size (1, 1, 1), Transparency 1, facing anchor; the claimed object's centre, -Z toward the player [Choice].

| Attachment | Parent | Pos (studs) | Axis / SecondaryAxis | Axis tag |
|---|---|---|---|---|
| Swing | FxHost | (0, 0, 0.128) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |
| Hit | FxHost | (0, 0, -4.539) | (1, 0, 0) / (0, 1, 0) | identity [Choice] (the pro rule, [M Studio]) |

| Layer | Role | Parent | Facing Dir | Fire | Life s | Motion | Size (family) | Transparency (opacity family) | Color | LE / Br | Z | Rot / Spin | Texture |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SwipeArc | slash card | Swing | VPerp Bottom | EC 1 | 0.3 | v 0.01 sp 0,0 | 2.5 const (constant) | 0>0@0.2>0@0.8>1 (custom, nearest hold then cut) | #B07CFF | 0 / 1 | 1 | -100 / 0 | kit.ribbon_swoosh 4x4 OneShot |
| HitPin | glint | Hit | FC Top | EC 1 | 0.3 | v 0 sp 0,0 | 0.5>0.5@0.333>1.6@0.5>0 (custom, nearest mid pop) | 1>1@0.323>0@0.333>0 (custom, nearest late triangle) | #FFFFFF | 0 / 1 | 3 | 0 / 0 | kit.candy_star |
| Sprinkles | streak -> bits | Hit | FC Back | EC 8 | 0.4..0.55 | v 13.32..19.98 sp 60,60 D 11.1 a (0,-9,0) | 0.04±0.01>0.04±0.01@0.21>0.45±0.113@0.353>0 (custom, nearest mid pop) | 1>1@0.201>0@0.21>0@0.842>1 (custom, nearest plateau) | #B07CFF | 0 / 1 | 2 | 0 / -300..300 | kit.sugar_streak |

- **Firing:** switch-off first (U10.2); **0 ms** SwipeArc Emit(1), HitPin Emit(1), Sprinkles Emit(8); cleanup 650 ms.
- **Budget:** Common 2 layers, 9 burst + 0 live / cap 12 pass.
- **Scale:** reference 6 studs (the largest drawn layer: SwipeArc at 6 studs (2 x peak Size, beam width or mesh size)).
- **Unknowns:** E1, E9, E13 (studio-checks.md).
- **Fixes and waivers on the card:**
  - `SwipeArc` U1.3: the focal element keeps its count
  - `SwipeArc` U3.1: a flat card (VelocityPerpendicular) takes its facing from a tiny Speed; it grows by Size, it does not travel
  - `SwipeArc` TM1: no fade-in on the hero: a fade hides the pin (the seed frame, or the small first frame) and the first frame seen is already large
  - `SwipeArc` U4.5: the Candy cap for a tier-less card is the lowest tier's (Common 2.5)
  - `HitPin` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `HitPin` U4.1: the hit pin is the hit's impact flash (one sprite, 0.2 s), not a tail glint (K3: 0.5-0.95); it stays an Epic+ accent (a Common moment has 2 
  - `HitPin` TM2: it fires with its beat and stays hidden for the first 33% of its life (100 ms): a Transparency window, not a delay
  - `HitPin` waiver U2.3-birth: U2.3 exception (flash and ink cards that must hit on frame 1): the pin marks the contact frame [Choice]
  - `Sprinkles` U2.3: same as burst.hit Sprinkles
  - `Sprinkles` V1: the rejected v1 pack is never reused (PLAYBOOK 5 #26): the slot names our kit role; the art is drawn new
  - `Sprinkles` G13: G13: the kit's kit.sugar_streak is a single image (PLAYBOOK 2.15); a layer plays a texture at the texture's own layout (was: FlipbookLayout 
  - `Sprinkles` U3.3: Candy: Speed 18 <= 5.2 x Drag, and the half-life t90 (3.32 / Drag = 0.30 s) inside Lifetime min 0.3 s
  - `Sprinkles` U3.3: reach kept at 1.80 studs (Speed / Drag): the piece stops sooner, not nearer
  - `Sprinkles` U2.5: every piece was one size: each Size key carries an envelope of 0.25 x its value (library pieces 0.56-1.0)
  - ... 2 more in the card
- **Per tier:** `SwipeArc` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6; `Sprinkles` Color: Common #9AA3B8, Rare #4DA8FF, Epic #B07CFF, Legendary #FF9F1C, Mythic #FF7AB6.
