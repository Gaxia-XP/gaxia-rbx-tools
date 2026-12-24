---
name: ui-polish
description: The craft pass for a Roblox GUI that already works: take a screen from "fine" to "someone would screenshot it". Cut what does not earn its place, remove the tells of a generated or template UI, check the screen against the usability laws, fix the invisible details (alignment, type, depth, states, copy), then make the motion right. Run it after the structure is built and `ui lint` is clean, on a look that is already approved. Use when a finished HUD, shop, inventory, dialog or reward screen feels off, flat, generic, AI-made or unfinished, when the owner says "จืด", "ดูธรรมดา", "ไม่เนี้ยบ", "ขัดให้หน่อย", "polish", or when reviewing a UI against a high craft bar. Not for choosing a new look (that is `mocking-up-game-ui`) and not for layout bugs on phones (that is `ui-handbook`).
user-invocable: true
---

# UI polish

A UI that passes `ui lint` is correct, not good. Most screens stop at "works and looks like every other
Roblox menu" because stopping is easy. This skill is the pass that pushes further, in a fixed order,
so each step works on what the last one left.

**It never replaces the design gate.** The look (palette, shape language, type) comes from the approved
reference or the game's DESIGN.md (`ui-design` §1). Polish fixes how well that look is *executed*: it
removes clutter, fixes rhythm and states, and sharpens one moment. If the screen has no approved look, or
polish would need a different direction to get better, stop and send it to `mocking-up-game-ui`. Report
that instead of redesigning on your own taste.

**Phone first, as everywhere.** Judge every step on `phone_small` (640×360) and `phone` before a monitor.
Polish that only shows on a desktop does not count, and it may never undo a phone rule (text ≥ 14 px, taps
≥ 44 px, inside the safe area).

## Run it

1. **Look at it.** `view screenshot` of each state at phone size (rest, hover/press, open, empty, full,
   error, success), plus `ui inspect` for the numbers. Judge pixels the player sees, not the tree.
2. **Score it** with the anchors below and name the weakest thing in one sentence. If you cannot name it,
   you have not looked yet.
3. **Subtract.** Walk every icon, line, badge, caption, frame and word and ask what breaks if it is gone.
   "Nothing" means delete it; "it adds interest" counts as nothing. Walk twice, because one cut exposes the
   next. The usual finds: a divider that spacing already gives, a subtitle that repeats its title, a frame
   inside a frame inside a card, two things that do one job (a bar and a counter), a second button next to
   the primary one.
4. **Remove the tells.** Read [references/tells.md](references/tells.md) and list every sign with where it
   lives. Fix them in the sheet (tokens and rules), not on instances.
5. **Check the laws.** Walk [references/ux-checks.md](references/ux-checks.md): what the screen asks of
   people, how it groups, what stands out, and how the flow ends. Fix findings in this order: broken
   (a task fails), friction (slower than it needs to be), polish (looks only).
6. **Details.** Run the table below.
7. **Motion.** Walk [references/motion.md](references/motion.md): whether it should move at all, which
   curve, how long, then the storyboard for anything with more than one beat.
8. **Re-check on the phone** (`ui lint` on `phone_small` and `phone`, then screenshots), then climb.

Stop climbing when two passes in a row change nothing that moves the score. A finished screen that you
keep tweaking gets worse: restraint counts as a level, and a good screen is never changed just to be
different.

If you were asked to *review* and not to change anything, stop before step 3's deletions and report each
finding as: severity, what is wrong, the evidence (screenshot state, number, or the rule and its sheet), and
the fix.

### Score anchors

| Score | It means |
|---|---|
| 3 | Works, and looks like every other Roblox menu |
| 5 | Designed at rest, but the empty, loading, error and success states or the motion are defaults |
| 7 | Every state is designed and motion is correct, but nothing is memorable yet |
| 8 | One thing a player would screenshot, and no visible defect at phone size |
| 9 | That thing holds up in every state and on every input (touch, mouse, gamepad), and another game would copy it |
| 10 | Never award this to your own work |

Early levels fix what is broken and you can see what to do. Later levels are invention, so use a move:

| Stuck because | Move |
|---|---|
| You do not know what better is | Zoom in on one element at 3×: what if it were the only thing on screen? |
| It is busy | Remove something |
| It feels off | Name it in one sentence before you know the fix |
| Fine but plain | Find the best version in the genre (`design fetch`) and list what it does that yours does not |
| You keep tweaking one idea | Make three different versions at real size and keep one |

Every level is one nameable move with a reason; "add a glow" is not a reason. Make the first leap the
biggest (it must show in a still), and never ship a deliberately weaker step.

**The moment.** Pick the one place the screen spends its richness, and keep the rest quiet. For a game it is
usually the reward or result screen, the pet or item reveal, or the main currency counter. Name it, and make
sure it still shows at phone size and in the *resting* frame, not only after an animation plays. A screen
players stay in for minutes (shop, inventory, settings) keeps neutral surfaces and puts the colour in the
content; a doorway screen they see for seconds (reward, level-up, result) may carry more.

## Details

Absence is what players feel, so run all of these. In a hurry, do hit area, contrast, layout shift and
state first. Express every fix as a sheet token or rule (`ui-design` §4).

| Check | Rule |
|---|---|
| Type scale | At most 5 sizes and 2 fonts on a screen; hierarchy from size and colour, not heavy weight everywhere. Body weight regular, bold for titles and one value per block |
| Line height | Titles tight (about 1.1–1.3), body and labels about 1.4. A title never inherits the body's spacing |
| Weight on hover | Never change font weight on hover or select (it reflows text); change colour |
| Changing numbers | Counters, timers and prices sit in a box of fixed width with a fixed alignment, so a changing digit never shifts its neighbours. Right-align quantities in a column, with the same decimals |
| Alignment | At most 2–3 dominant edges per screen; icons on one spine, text on one left edge. Mixed sizes on one line (a price and "/ day") share a baseline, not a centre |
| Padding | A button or chip gets about twice as much padding at the sides as at top and bottom; a leading icon's side a few px less |
| Heading space | A heading sits closer to what it introduces than to what came before it (at least 2:1) |
| Radius | Inner radius = outer radius − padding; one radius family; control shape follows the game's character, not a default |
| Depth | One depth cue per surface. A `UIStroke` or a `UIShadow`, not stroke + shadow + gradient + glow all at once. Layer a soft shadow with a small tight one rather than one huge blur. Never fake depth with stacked frames (`ui-handbook` guide/styling.md) |
| Neutrals | One neutral ramp tinted toward the game's world, three text roles. Grays that mix a warm and a cool lean read as a mistake; text on a coloured fill is a deep shade of that colour or white, not black |
| Contrast | Body and labels ≥ 4.5:1 over the real background (including a gradient or a 3D scene behind a HUD), large text ≥ 3:1 |
| One hue per colour | Shades of one colour keep one hue; hover and pressed states are lighter/darker, not a different colour |
| Icons | One set, one size, one stroke weight. Emoji used as icons are a tell (they ignore the palette and differ by device) |
| Hit area | ≥ 44 px on touch, never overlapping a neighbour; the whole row or card is the target, not only its label |
| Press feel | Every button has `:Hover` and `:Press`; press squashes a few percent (never below about 0.95), and release springs back |
| Focus and gamepad | Selection state is visible and not colour-only; gamepad focus lands on a sensible first control |
| States | Empty, loading, error, success, disabled and sold-out are each designed. An empty state says what is empty and offers the next step as a button |
| Layout shift | Reserve space for anything that arrives later (icons, prices, toasts); set a state before the GUI is shown, never default-then-correct |
| Z-order | Layers by `DisplayOrder`, then a short fixed `ZIndex` scale; no 9999 |
| Copy | Sentence case; buttons say what they do ("Buy for 120", "Claim reward"), not "OK" or "Submit"; one number format; changes say what they compare to; specific over generic |
| Destructive | Delete, discard and sell sit apart from Confirm and Save, and a confirmation that ends in a destructive action makes Cancel the default |
| Currency left | Per the phone-first rules: coin and gem pills stack above the side menu, not at top centre |

## Report

Keep it short: the weakest thing before and after, what you deleted, the tells and law findings fixed,
the details changed (rule or token, before → after), the motion you changed or removed, the phone result
first, and what you could not check (hover on touch, gamepad, a state you could not reach, motion you could
not see) so the user can look. Credit: this skill is distilled from the sources in `THIRD_PARTY_NOTICES.md`.
