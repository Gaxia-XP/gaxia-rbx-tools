# Effect types: UI bursts

Generated from the starter cards (`templates/<type>/<variant>.json`, the lint-clean values) and the props study's chapter notes. Key notation and column meanings: `types.md`. The card is the source of truth: copy the card, never these tables.

Attachment tags follow the Studio orientation read of 2026-09-29 (`placement.md` 3 and 11): a pro card's identity attachment is measured [M Studio]; a Candy card's identity is the same rule taken as [Choice]; "contradicted" marks a card value the read disproved (fix it in your copy). Chapter notes below that still say "[needs Studio read]" about an attachment's axes are superseded by that read; open engine questions are in `studio-checks.md`.

## Contents

- [`ui.pop`: UI pop on the reveal icon](#ui-pop-ui-pop-on-the-reveal-icon)
- [`ui.rays`: UI rays behind the reveal icon (cinematic)](#ui-rays-ui-rays-behind-the-reveal-icon-cinematic)

## `ui.pop`: UI pop on the reveal icon

Props chapter 2.2 / 2.18 (UI). Cards: `ui.pop/pro.json` (PASS), `ui.pop/candy.json` (PASS).

#### Card `templates/ui.pop/pro.json`: pro, 3 layers, PASS

- **Use:** UI stack on the reveal icon (ScreenGui). Job reward, class reward, kind ui, focal `Pop`, viewers owner_ui, reduced motion static.
- **Anchor:** gui `RevealIcon`. Camera `screen`.
- **Host `FxRoot`:** Frame, size (4, 4); a ScreenGui Frame centred on the reveal icon.

- **PopInk** (ink ring (hero twin); rank support; ZIndex 3; colour #0B0820; texture kit.soft_halo): life 0.4 s; size (H) 0.648@0>1.922@0.15>1.75@0.3>1.858@0.42>0.54@1; T 1@0>0.6@0.04>0.6@0.92>1@1.
- **Pop** (hero pop sticker; rank hero; ZIndex 4; colour #FFFFFF; texture kit.candy_star): life 0.4 s; size (H) 0.6@0>1.78@0.15>1.62@0.3>1.72@0.42>0.5@1; T 1@0>0@0.04>0@0.92>1@1; startRotation [-20, 20].
- **PopSparks** (glints around the pop; rank support; ZIndex 5; colour #FFE98A; texture kit.candy_star): life 0.5 s; size (H) 0@0>0.04@0.3>0.35@0.5>0.04@0.7>0@1 (a spike in the middle of the life, C2); T 0@0>0@0.9>1@1; startRotation [0, 90]; delay_s 0.06.

- **Firing:** switch-off first (U10.2); **0 ms** Pop play: FxPlayer runs the UI track (FxUi attributes); **60 ms** PopSparks play; cleanup 700 ms.
- **Scale:** reference 1 studs (H = the reveal icon height (UNIT_PX 100 px)).

#### Card `templates/ui.pop/candy.json`: candy, 3 layers, PASS

- **Use:** UI stack on the reveal icon (ScreenGui). Job reward, class reward, kind ui, focal `Pop`, viewers owner_ui, reduced motion static, tiers Rare, Epic, Legendary, Mythic.
- **Anchor:** gui `RevealIcon`. Camera `screen`.
- **Host `FxRoot`:** Frame, size (4, 4); a ScreenGui Frame centred on the reveal icon.

- **PopInk** (ink ring (hero twin); rank support; ZIndex 3; colour #0B0820; texture kit.candy_star): life 0.4 s; size (H) 0.648@0>1.922@0.15>1.75@0.3>1.858@0.42>0.54@1; T 1@0>0.6@0.04>0.6@0.92>1@1.
- **Pop** (hero pop sticker; rank hero; ZIndex 4; colour #FFFFFF; texture kit.candy_star): life 0.4 s; size (H) 0.6@0>1.78@0.15>1.62@0.3>1.72@0.42>0.5@1; T 1@0>0@0.04>0@0.92>1@1; startRotation [-20, 20].
- **PopSparks** (glints around the pop; rank support; ZIndex 5; colour #FFE98A; texture kit.candy_star): life 0.5 s; size (H) 0@0>0.04@0.3>0.35@0.5>0.04@0.7>0@1 (a spike in the middle of the life, C2); T 0@0>0@0.9>1@1; startRotation [0, 90]; delay_s 0.06.

- **Firing:** switch-off first (U10.2); **0 ms** Pop play: FxPlayer runs the UI track (FxUi attributes); **60 ms** PopSparks play; cleanup 700 ms.
- **Budget:** Rare 1 layers, 0 burst + 0 live / cap 20 pass; Epic 2 layers, 0 burst + 0 live / cap 60 pass; Legendary 2 layers, 0 burst + 0 live / cap 150 pass; Mythic 2 layers, 0 burst + 0 live / cap 250 pass.
- **Scale:** reference 1 studs (H = the reveal icon height (UNIT_PX 100 px)).
- **Fixes and waivers on the card:**
  - `PopSparks` T.TIER: a glint is a tier marker: Epic+ only (PLAYBOOK 3.3)

## `ui.rays`: UI rays behind the reveal icon (cinematic)

Props chapter 2.2 / 2.18 (UI). Cards: `ui.rays/pro.json` (PASS), `ui.rays/candy.json` (PASS).

#### Card `templates/ui.rays/pro.json`: pro, 3 layers, PASS

- **Use:** UI stack on the reveal icon (ScreenGui). Job reward (cinematic), class cinematic, kind ui, focal `Icon`, viewers owner_ui, reduced motion static.
- **Anchor:** gui `RevealIcon`. Camera `screen`.
- **Host `FxRoot`:** Frame, size (4, 4); a ScreenGui Frame centred on the reveal icon.

- **Rays** (rays; rank backdrop; ZIndex 2; colour #FFD27A; texture kit.stripe_rays): life 3 s; size (H) 0.6@0>2.7@0.16>2.6@0.3>2.6@1; T 1@0>0.35@0.02>0.35@1; delay_s 0.03; hold True.
- **RaysCounter** (rays (counter layer); rank backdrop; ZIndex 3 (one ZIndex per ray sheet); colour #FF9BCB; texture kit.stripe_rays): life 3 s; size (H) 0.5@0>2.3@0.16>2.2@1; T 1@0>0.55@0.03>0.55@1; delay_s 0.03; hold True.
- **Icon** (the reward icon slot (the game's own image); rank hero; ZIndex 4; colour #FFFFFF; texture kit.heart_sticker): life 3 s; size (H) 0.6@0>1.15@0.15>1@0.3>1@1; T 1@0>0@0.05>0@1; startRotation [-8, 8]; hold True.

- **Firing:** switch-off first (U10.2); **0 ms** Icon play, held until the dismiss; **30 ms** Rays play, held until the dismiss (`stop()` fades the held layers out over 0.3 s); cleanup 3200 ms.
- **Scale:** reference 1 studs (H = the reveal icon height (UNIT_PX 100 px)).

#### Card `templates/ui.rays/candy.json`: candy, 3 layers, PASS

- **Use:** UI stack on the reveal icon (ScreenGui). Job reward (cinematic), class cinematic, kind ui, focal `Icon`, viewers owner_ui, reduced motion static, tiers Legendary, Mythic.
- **Anchor:** gui `RevealIcon`. Camera `screen`.
- **Host `FxRoot`:** Frame, size (4, 4); a ScreenGui Frame centred on the reveal icon.

- **Rays** (rays; rank backdrop; ZIndex 2; colour #FFD27A; texture kit.stripe_rays): life 3 s; size (H) 0.6@0>2.7@0.16>2.6@0.3>2.6@1; T 1@0>0.35@0.02>0.35@1; delay_s 0.03; hold True.
- **RaysCounter** (rays (counter layer); rank backdrop; ZIndex 3 (one ZIndex per ray sheet); colour #FF9BCB; texture kit.stripe_rays): life 3 s; size (H) 0.5@0>2.3@0.16>2.2@1; T 1@0>0.55@0.03>0.55@1; delay_s 0.03; hold True.
- **Icon** (the reward icon slot (the game's own image); rank hero; ZIndex 4; colour #FFFFFF; texture kit.heart_sticker): life 3 s; size (H) 0.6@0>1.15@0.15>1@0.3>1@1; T 1@0>0@0.05>0@1; startRotation [-8, 8]; hold True.

- **Firing:** switch-off first (U10.2); **0 ms** Icon play, held until the dismiss; **30 ms** Rays play, held until the dismiss (`stop()` fades the held layers out over 0.3 s); cleanup 3200 ms.
- **Budget:** Legendary 2 layers, 0 burst + 0 live / cap 150 pass; Mythic 3 layers, 0 burst + 0 live / cap 250 pass.
- **Scale:** reference 1 studs (H = the reveal icon height (UNIT_PX 100 px)).
