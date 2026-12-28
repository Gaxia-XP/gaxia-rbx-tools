---
name: mocking-up-game-ui
description: "Use when a game UI needs a new look and no design is approved yet: the owner sends a reference screenshot (\"อยากได้ UI ประมาณนี้\", \"UI style like this\"), calls the UI bland or asks for a restyle (\"จืด\", \"แต่ง UI ให้สวย\", \"ออกแบบ UI\"), asks to push a picked concept further (\"อัปเกรดให้สุดกว่านี้\", \"more wow\"), or a new HUD, menu, shop or popup is about to be built in Roblox Studio or another engine. Also when a mockup is approved and has to be built: \"turn this approved mockup into a ScreenGui\", \"build this HTML page in Roblox\", \"แปลง mockup ที่เลือกแล้วเป็น ScreenGui\", \"เอาแบบที่อนุมัติแล้วไปทำใน Roblox\". Also for: UI concept, mockup, design gate, option sheet, ทำ mockup."
---

# Mocking Up Game UI

## Overview
Show the look before building it. The owner picks from **2–3 HTML mockups of the game's real HUD**, rendered to PNG over a real game screenshot and opened as a live web page.

**Iron rule: phone first.** More than 90 % of players play on phones (the owner's rule, not a guess to revisit). Design every UI for a landscape phone first (iPhone 13 Pro 844×390, safe area 750×369; the smallest, `phone_small`, 640×360), then let it grow for tablet, desktop and VR. A UI that fails on a phone does not ship: no "fix it later", no exception, however good it looks on a desktop. It fails on a phone when text is under 14 px, a tap target is under 44 px, anything sits outside the safe area or under Roblox's top bar buttons, a control sits on the thumbstick or jump zone during play, text is cut off or overlaps, or content overflows with no visible way to scroll. Check the phone first in every round (mockup, `ui lint`, screenshot) and report the phone result first.

Mock up in HTML, not in the engine. HTML draws custom shapes, icons and textures in minutes, with nothing uploaded and nothing changed in the game. A preview built in the engine can only use what is already uploaded, so it comes out as recoloured rectangles: the "bland" restyle owners reject.

**Applies when** the owner asks for a new look, even if an older style was approved last week: the request reopens the gate. The live UI stays untouched until the pick.

**Not for:** a fix inside an approved style (spacing, a broken label, wiring). Build that directly.

## The gate package
Every round ends by sending exactly this, then waiting for the answer:

1. **The live page.** Every round, open the round's HTML in a browser for the owner: an `index.html` beside the pages that shows every page at its real size, unscaled, one under another: phone page (844×390) first, then its 1280×720 page, each in an `<iframe>` with its caption. Open it in the harness's browser (Claude Code desktop: the built-in browser pane at its `file:///` URL; elsewhere `start index.html` or a local static server) and give its path or URL. PNGs alone are not a gate package: the owner judges the page.
2. **Images**: for each option or screen, its phone page first (844×390, the whole device with the safe area, step 6), then its 1280×720 PNG, each with a one-line caption naming it.
   - First round: 2–3 options, one image each, showing the main HUD with one panel open over it, as the game looks with a menu open.
   - Upgrade round ("this one, but more"): 3 screens of the picked option: the main HUD, the busiest panel, the peak moment (in play or the result).
3. **A table**: option or screen · the look in a few words · what moves in the layout.
4. **Your recommendation**, one line with the reason.
5. **What a yes commits to**: that the screen is then built in the game and its images are uploaded, without another question (roughly how many images and what kinds, and to whose account or group; for Roblox, `ui convert`'s plan gives the exact number and what will differ, step 8), which screens are in scope, anything you added that the game doesn't show today, any owner rule the reference breaks and how you kept the rule.
6. **One question**: which option. On an upgrade round, and for any page that is ready to build: does it pass, or what should change?

The PNGs and their HTML sources live together in the project beside earlier mockups (default `docs/ui-concepts/`), lettered on from the last round: after A–C come D, E, F; an upgrade of F is F2. Give the PNG paths in the message, and send the files too when the harness has a file-sending tool.

## Steps
1. **Collect constraints.** The owner's standing UI rules, the current UI spec (every element and state), and every earlier mockup: note which looks lost. The current style is the one being left, so it is not an option.
2. **Read the reference as traits**: type, shapes, colour roles, depth, texture, layout, icon treatment. Take traits. The mockup shows this game's own elements, texts, numbers and icons; a feature the game lacks (XP bar, offer banner) stays out. **No reference?** The looks come from the game: each option is a different theme taken from its world or fiction (a lab game's UI as lab paperwork, an obby's stage counter as a checkpoint flag).
3. **Backdrop.** A real in-game view with the current HUD hidden: `py scripts/backdrop.py shot.png bg.jpg`. Hiding the HUD in Roblox Studio and cropping its overlays: `css-to-roblox.md`.
4. **Choose options that differ on a named axis**. With a reference: closest to it / keeps today's layout / pushes further. Without one: three different themes. If an option resembles a look that lost before, replace it. If the reference itself resembles a lost look, follow the reference, leave out that look's signature devices, and say so in the table.
5. **Write each option as one HTML page** sharing one CSS and one JS file. Start from `example/` (copy the folder). Draw only what the engine can build: read `css-to-roblox.md` before using an effect. Recipes: `html-recipes.md`. For Roblox, both pages of a screen are one design laid out twice, and carry the five markup attributes (`data-ui`, `data-button`, `data-live`, `data-gui`, `data-mock`; `html-recipes.md`, Markup), so that the approved page itself becomes the GUI.
6. **Phone screens on the whole device, with the safe area: required, and drawn first.** Every option and every screen gets a phone page, designed before its 1280×720 page (the iron rule above). A round without phone pages is not ready to send. Draw it at the device's real size on the whole screen, not only its safe rectangle and never a 1280×720 render scaled down: iPhone 13 Pro landscape is 844×390, with the notch on one side, rounded corners and the home bar. Outline the safe area (47 px in from each side, 21 px up from the bottom: 750×369, the `phone` lint preset) and put every element inside it, as a Core gui (`CoreUISafeInsets`) would; the Roblox top bar row (about 58 px) belongs to Roblox apart from its free middle. Text there is at least 17 px and a button at least 52 px: the small phone shows them at 0.85, which leaves the 14 and 44 px of the iron rule. Recipe: `html-recipes.md` (Phone frame); insets per device: `ui-handbook/guide/screen-and-safe-area.md`.
7. **Render**: `py scripts/render.py <folder>` (run `--help` for sizes and transparent output; phone pages with `--size 844x390`).
8. **Review loop.** Open every PNG. Write the defect list. Fix, re-render, look again, until the list is empty:
   - text cut off, or running under a neighbour
   - an element hidden behind another (a digit under a bar)
   - the caption covering UI
   - an edge that almost touches another edge
   - too small: on a phone page, text under 17 px or a button under 52 px. On a 1280×720 page with no phone page, which a phone shows at half size: text under 28 px or a button under 88 px
   - on a phone page, anything outside the safe area: under the notch, in the rounded corners, over the home bar, or in Roblox's top bar buttons
   - UI in the bottom corners of an in-play screen (thumbstick, jump button)
   - an effect the engine can't build (`css-to-roblox.md`; for Roblox, a plan of `ui convert` lists them, and touches neither Studio nor Roblox: `converting.md`, steps 2 and 3)
   - a feature the game doesn't have
   - a button with a fake reflection, or anything else the owner banned
9. **Open the live page, then send the gate package.** For Roblox, a page that is ready to build has a clean plan first (`converting.md`, steps 2 and 3): a fault that you find after the yes changes the page, and costs the owner another look. The owner checks the finished design there, on the web page. Until they say that it passes, build nothing in the game and upload nothing.
10. **After a yes to the exact screens shown** ("this one, but more" is not that yes): record the pick in the project's UI design doc. Then:
   - **Roblox:** `ui action=convert` turns the pages into the ScreenGui. Read `converting.md` first. The yes to the pages covers the upload of their pictures: don't ask for that again. `apply` with `upload` (plan again first if the page changed since its plan) → look at both compare pictures → wire it by the `data-ui` names. A fix that changes the look goes back to the owner on the web page first.
   - **Another engine**, or no `ui convert` here (tell the user first, and what a hand build loses): render the kit images from the mockup's own HTML and SVG with `render.py --transparent`, white wherever the engine applies a colour, ink outlines baked into icons. Upload them (the yes covers these too), then build with the engine's UI skill (Roblox: gaxia-rbx-tools:ui-design).

## Making it land (and the recipe for "more")
A timid restyle changes colours and adds an outline. Each option uses at least four of these levers; an upgrade round adds more and names them in the table.

| Lever | Example |
|---|---|
| Hero element | the countdown number three times the size of its label, breaking out of its bar |
| Layered depth | inner rim + ink outline + hard offset shadow + a coloured echo behind |
| Break-outs | title plates, badges and icons that cross their container's edge on purpose |
| Texture | stripes inside bars, halftone fading from a panel corner |
| Angle | slanted bars, stickers tilted a few degrees, alternating card tilts |
| Colour roles | one colour per destination or team, kept everywhere it appears |
| Real data | values the game already has but hides (team score beside the timer); flag each as an addition |
| World tie-in | a motif from the game's world or fiction repeated in the UI |
| State coverage | lobby, an open panel, in play, a result banner |

Three options that share one look and differ only in button position count as one option.

## Quick reference
Paths here are relative to this skill's folder; pass absolute paths on the command line. `py` is the Windows launcher: use `python3` elsewhere. The scripts need Pillow and Chrome, Chromium or Edge.

| Need | Use |
|---|---|
| Starting point | copy `example/`: `lobby-phone.html` and `lobby.html` (one screen, marked up, ready for `ui convert`), `style.css`, `kit.js`, `bg.jpg`; renders `lobby-phone.jpg`, `lobby.jpg`; `index.html` is the live page: list the round's pages in its `PAGES` |
| Several renders on one labelled sheet | `py scripts/sheet.py out.jpg --row "A ..." a.png --row "B ..." b.png` |
| Can the engine build it? Fonts, backdrop | `css-to-roblox.md` |
| After the yes: from the pages to a ScreenGui, and what goes wrong there | `converting.md` |
| Markup, phone frame, outlined and gradient text, slanted bars, icons, bursts, render traps | `html-recipes.md` |

## Common mistakes
| Mistake | Fix |
|---|---|
| One option with a yes/no question | A no costs a whole round. Send 2–3. |
| Sending renders unseen | Defects show only in the PNG. Run the review loop. |
| Sending only PNGs | Open the round's `index.html` in a browser every round, then send the package. |
| A grey or blank backdrop | The UI is judged against the game's colours. Use a real view. |
| Lorem ipsum, invented features | Real element names, real numbers, real states. |
| Relative paths after `cd` | Pass absolute paths to the scripts and to the browser. |
