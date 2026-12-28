# `ui convert`: an approved HTML mockup becomes a ScreenGui

Status: approved by the owner on 2026-12-26, including publishing the part of the bench converter used here. Build plan for step 1:
[the proof](../plans/2026-12-26-ui-convert-1-proof.md).
Date: 2026-12-26. Owner's words: "เอามาทำต่อให้ใช้งานได้จริง" (continue it until it is really usable), then "ทำใน rbx-tools …
สร้างเป็นขั้นต่อจาก mockup" (do it in rbx-tools, as the step after the mockup).

## Why

The mockup gate (`mocking-up-game-ui`) ends with an HTML page the owner said yes to. Then an agent builds the same screen
again by hand, reading sizes off the page. That takes a second build, and the result can drift from what was approved.
The owner already has a converter as bench code in a private repo ("the bench converter" below). It places boxes well but was
only used on pages written for it.

**Success:** the owner compares the approved page and Studio's picture, on a phone and on a desktop, and says it is the
same screen. Then the UI wires up like any other: named buttons, live text.

## What was measured (2026-12-26, in Chrome, not in Studio)

Five real mockups through the bench converter:

- 0 of 5 converted as is: its font table has six families, and it accepts only the bench's own image names.
- With images and fonts renamed, 5 of 5 converted, and every box was within 1.5 px of the page.
- Lost: SVG icons, `clip-path` and `skewX` shapes, shadows, inner rims, patterns, gradient text. A flat panel looked
  nearly right; the arcade-style pages did not.
- Sizes came out in fixed px, so a 1280x720 page runs off a phone. Nothing came out as a button.
- Its box score stayed at 0.997 on runs with visible faults, so a box score can't be the proof.

Phone and desktop pages (844x390 and 1280x720) of three approved screens: of 14 matched top-level blocks, 11 keep their shape and only grow
(x1.55 to x1.98), 2 are thin shadow strips and 1 card gets 10 % taller than its width grew. So the two pages are mostly the same blocks, pinned to an edge and grown.

The smallest phone (640x360), worked out from the top-level boxes of five approved screens:

| Rule | Result |
|---|---|
| Blocks never get smaller than on the phone page | new overlaps or blocks off screen on 3 of 5 pages |
| Blocks shrink with the screen (x0.85), phone page alone | no new overlap, nothing new off screen; but every page has 14 px text, which becomes about 12 px |
| The rule chosen below, through both pages | nothing off screen; 3 pages clean, 2 pages get one new overlap each (3 px and 21 px, in a crowded bottom bar) |

The chosen rule was run on all seven lint screens: the only other new overlap was that same 21 px pair, on the VR size.

## Goals

1. One call turns an approved page into a ScreenGui in the open place, in one undo step.
2. It looks like the page: fonts, icons, shapes, rims, shadows, gradients and patterns included.
3. One ScreenGui fits every screen, phone first, with no script for sizing.
4. Buttons are real buttons with stable names; text and bars that change in play stay live instances.
5. Nothing is lost silently. What it can't do is listed with the element's name and what to do.
6. The answer comes with pictures: page beside Studio, phone and desktop.

**Not in this version:** React pages; Figma or Penpot; hover, press and other motion, opening and closing, tabs (the `roblox-ui`
agent adds those, as today); turning a repeated card into a template (cards are built as drawn, named in order); merging into a GUI edited by hand;
the hosted cloud server (it has no Chrome).

**It would be a failure if** the owner has to accept a plainer look than the page, or if an agent reports "matches" without the pictures.

## Approaches considered

| Way | Trade-off |
|---|---|
| **A. In gaxia-rbx-tools, as the step after an approved mockup** (picked by the owner) | The pages, `ui build`, `ui lint` on seven screens and image upload to the place's group are already here |
| B. Finish it in the owner's other product | Closer to where the code is, but the mockup pages and the build tools aren't there |
| C. Try one page first as a throwaway | Cheapest proof. Kept as step 1 of A, with the owner looking before the rest is built |

For fitting every screen:

| Way | Trade-off |
|---|---|
| **Scale inside blocks that keep their shape** (chosen) | No script, right in Edit mode too. Text size comes from its box, so it can be up to a px off |
| Fixed px plus a `UIScale` set by a script | Exact, but needs a script in every game, looks wrong in Edit mode and breaks the house rule "Scale for layout" |
| Separate phone and desktop GUIs | Exact on two screens; every later change is made twice |

## How it works

```
phone.html  ─┐                              ┌─ blocks + text + buttons ─► build ─┐
             ├─► read in Chrome ─► convert ─┤                                    ├─► checks + pictures ─► answer
desktop.html ┘                              └─ art PNGs ─► page passed ─► upload ─┘
```

### The call

A new `ui` action, `convert`, run by the local server like `uikit` (all its steps go to one Studio):

| Param | Meaning |
|---|---|
| `page` | the approved phone page (absolute path). Required |
| `desktop` | its desktop twin. Optional; without it big screens are predicted and the answer says "desktop not proven" |
| `name` | the ScreenGui's name (default: the page's title, letters and digits only; a title without any is refused) |
| `parent` | as in `build` (default StarterGui) |
| `apply` | without it the call only plans: nothing is uploaded or changed in Studio |
| `upload` | with `apply`: upload the images the plan listed. Without it, `apply` is refused while images are missing |
| `replace` | rebuild a GUI of that name even if it was edited since (see "Converting again") |

Four params are new. The tool schemas have 124 characters left under their test limit: shorten other `ui` text first, and raise the
limit with a dated reason only for what is left.

**Plan** writes `<page folder>/roblox/<Name>/`: `plan.json`, `art/*.png` and `art-sheet.png` (every image with its name and
size, the new ones marked; none for a page without images), and `remarks.txt` when the answer shortens a list. The answer has `name`, `instances`, `pictures` (how many),
`new_pictures` (how many of them nobody has uploaded), `art_sheet`, `errors`, `listed` (what it can't do: `element`, `what`, `todo`), `screens` (what is wrong on the seven lint screens) and `next`.
`listed` and `screens` show 10 entries each, with `more_listed`, `more_screens` and `remarks_file` for the rest; `console` has what Chrome logged,
and `desktop` says "desktop not proven" without a desktop page. With `errors` it writes no picture.
**Apply** uploads only images whose hash is in that `plan.json`. If the page changed and new images appear, it stops and says so. Then it builds,
checks, takes pictures and writes `compare-phone.png` and `compare-desktop.png` in the same folder. Its answer has the plan's fields and `made`,
`art` (how many images), `uploaded`, `lint` (10 findings, `more_lint`; `null` with `lint_problem`), `pictures` (the compare files; `null` with
`picture_problem`) and `not_in_pictures` (parts that the page has closed). Refused because of edits, it gives `edits` and writes `edits.txt`.

The owner's yes to the page on the web covers uploading its images (their decision, 2026-12-28; until then each new set was asked for). `roblox/images.json`, beside the page, maps each image's hash and owner
(group or user) to its id, so a second convert uploads only new pictures. It has a picture as `sent` before the picture leaves: when no
answer comes, the picture isn't sent again until somebody has looked for it in the creations on Roblox. An image counts only when two renders in a row are the
same, to within 1 of 255 per channel: Chrome's edges differ by that much between identical renders. A picture that close to the one already
uploaded is that picture, so it isn't uploaded again.

### Reading the page

- Headless Chrome, Chromium or Edge, found as `render.py` finds it and driven over Node's own WebSocket (no new npm package). Without a
  browser, or on Node 20 (no built-in WebSocket), the call says so and what to install. One browser at a time, always closed.
- Local files only; a URL as `page` is refused.
- The phone page's `.safe` box (750x369) and the desktop page's stage (1280x720) are the two screens.

### Markup the mockup skill adds

| Attribute | On | Meaning |
|---|---|---|
| `data-ui="Name"` | every block, button and live element | its instance name, the same on both pages |
| `data-button` | anything tapped | becomes an ImageButton |
| `data-live` | a number, a bar's fill, a swapped icon | stays its own instance; never merged into a picture |
| `data-gui="Shop"` | a panel drawn over the HUD | becomes a ScreenGui of its own, so it can open and close |
| `data-mock` | the fake game world, thumbstick, Roblox's own buttons, a HUD already built from another page | not built |

The skill's frame classes (`bg2`, `label`, `notch`, `safe-line`, `homebar`) count as `data-mock`, and page backgrounds are never
built. A page with no `data-ui` is refused with the list of its top-level elements, so an agent can add names to an older page.
Text is always live. An element only on the phone page is built; one only on the desktop page (a keyboard hint) is listed, and is drawn hidden on the
phone page to be built. A swapped icon's picture can be cut to its own drawing, which is listed: the script sets `ScaleType` and `Size` with the new one.

### What becomes what

1. **Native**, wherever Roblox draws it: fill, alpha, corners; rim and outlines as several `UIStroke`s; hard, soft, inset and echo shadows and glow as
   `UIShadow`s; linear gradients on frames and text; text outline; rotation; clipping (`CanvasGroup` when rounded); scrolling
   (with no bar, which is listed); bitmaps, with sharp px when the page has `image-rendering: pixelated`.
   The two stacked copies of a gradient headline become one label.
2. **Art** for the rest: SVG, `clip-path`, skew, mask, patterns, radial and conic gradients. Chrome draws the element alone on a
   transparent page at 3x, at most 1024 px a side.
   - Layers with no text, button or live part inside become **one** picture (a burst with its icon is one image, not five).
   - A shape that holds text (a slanted bar) is a picture of the shape alone, with the text live on top.
   - One-colour shapes are white, tinted with `ImageColor3`; only art with several colours has them baked in.
   - Patterns are tiled images, so a live bar's stripes don't stretch when its fill changes.
3. **Not possible:** backdrop blur, blend modes, 3D transforms, text over Roblox's 100 px limit, an inline background over several lines, what the browser
   draws by itself (bullets, `<progress>`, form fields), a scale that differs by side. Listed, never guessed. Large text that never changes may be art.

Fonts are written as `FontFace`, checked against the family files Roblox ships, so Montserrat Black Italic and Oswald Bold work. A family Roblox
doesn't have is an error that names the closest one (Fredoka → Fredoka One); the agent changes the page, so the owner sees it. Each face needs its
size and shift measured in Studio once: the faces in the mockup skill's example, plus Fredoka One, Luckiest Guy, Oswald and Builder Sans. An
unmeasured face builds, with a note.

### Fitting every screen

- A **block** is an element whose shape is the same on both pages (within 3 %). It grows and shrinks as one picture: a Scale + Offset size and position
  that passes through both pages, an aspect ratio, and the nearest edge or centre as anchor. Everything inside it is Scale, strokes and shadows too.
- An element whose shape changes (a bar that gets wider, a full-screen wrapper) follows both pages with its own box, and its children are blocks in turn.
  Its art must be sliced or tiled to allow that; art that can't be is kept in the phone page's shape and listed.
- With only the phone page, blocks grow by the smaller of the two axes, up to 1.6x.
- Text is `TextScaled` with a size limit, in a box sized for the wanted letters. Live text gets the free room beside it, so a longer number doesn't shrink.
- **Small phones:** blocks shrink with the screen, but never below 0.85 of their phone-page size (a `UISizeConstraint`), which is what a 640x360 screen
  needs; the line through both pages alone would go down to 0.80. To keep the owner's floors at 640x360 (14 px text, 44 px buttons), the mockup skill's floors
  on the 844x390 page go up to **17 px text and 52 px buttons**. An older page below that is listed as failing on the small phone;
  the agent enlarges it on the page and shows the owner before calling the UI done. New overlaps are handled the same way: listed, then moved apart on the page. A window that is longer than a small screen has to get
  narrower on the page: no place is right for it.
- The converter checks its own layout on the seven `ui lint` screens: overlaps, letters under 14 px (measured as on the page, half a pixel allowed because Roblox draws whole sizes), buttons under 44 px,
  anything off screen, and anything under Roblox's top-bar buttons. `ui lint` covers only part of this, so it runs as well, not instead.

### Converting again

The ScreenGui remembers what the converter built. If someone changed or added anything since, a second convert is refused with the list, as `uikit`
does; `replace: true`, only with the user's OK, rebuilds it and drops those edits. An attribute or a tag that the converter didn't give counts too, and
so does a common property that it left at the class's default (the list is `KIT_COMMON` in `plugin/src/uikit.lua`); one that isn't on that list is not
seen. A GUI that was made from another page file is refused the same way, with both names. The place keeps the page's path in its repository, or outside one its name and a hash of its path. So two repositories whose pages have one path there count as the same page. Two GUIs of one name are refused also with `replace: true`. Scripts belong outside the GUI, finding parts by their `data-ui` names.

### Proof in every answer

`ui lint` can't see looks, so `apply` also takes pictures. The plugin puts a copy of the GUI in a frame of the page's size over a plain
backdrop, hides its own panel, waits for the images to load, captures in tiles when Studio's view is smaller than the page or one picture would be shrunk to fit a message, and removes the copy. The server
joins the tiles and puts them beside the page drawn on the same backdrop. If Studio isn't drawing or an image didn't load, the answer says there is no
picture, and the agent must not call it a match.

## Where it lives

| Part | Place |
|---|---|
| browser, reader, styles, art, fitting, checks, tree → spec | `server/lib/htmlui/`, tests in `server/test/htmlui/` |
| the action | `server/tools.mjs`, `server/lib/actions.mjs`; off on the cloud server (`cloud-tools.mjs`), `files` in `companion-policy.mjs` |
| pictures at a given size; text starting with `$` kept as text | `plugin/src/ui.lua`, plus the new command's entry in `server/lib/broker/effects.mjs` |
| markup, floors, the convert step, a converted example | `skills/mocking-up-game-ui`, `skills/ui-design`, `skills/studio-tools`, `agents/roblox-ui.md` |

`css-to-roblox.md` is out of date: it says one stroke per frame and no soft shadow, while `ui-handbook/guide/styling.md` has both. It is corrected as part of this.

**The owner's rule on five parts:** assets (the example's art), template (the example, which today has only a 1280x720 page and gets a phone page and the
markup), playbook and guide (in the mockup skill), pitfalls (symptom → cause → fix, filled while building).

**House rules this breaks, on purpose,** each to be written into the skill it belongs to:

- The result is a classic build (the look sits on the instances), not a StyleSheet. Moving it to one with `ui export` is untested.
- Outer boxes mix Scale and Offset in one value; that is how one box passes through both pages.
- `ScreenInsets = DeviceSafeInsets` instead of the default, because the mockup's `.safe` box includes the top-bar row. The top-bar check above covers the risk.

## Order of work

1. **Proof.** One of the owner's approved phone + desktop pairs, with icons, shapes and shadows, converted by a rough version **with its art** and
   built in an empty Studio window (the upload is asked for then). The owner sees page beside Studio on both sizes before anything else is built. If the owner says it isn't
   close, stop and rethink. A `roblox-ui` agent builds the same screen by hand: time and pictures of both go to the owner.
2. Reader, native styles, fonts, fitting and checks → build, `plan` and `apply` without art.
3. Art: cutting, merging, the art sheet, upload and the id file.
4. Pictures in Studio, and converting again.
5. Markup and docs in the skills; the skill's example converted end to end; three more real mockups checked in Studio.

One PR at the end, not merged without the owner's word. No release and no deploy in this work. This repo is public, so the owner's game mockups and their
pictures stay out of it: tests use made-up pages, and the PR's comparison (owner's rule 3) uses the skill's example.

## Tests

- Without Studio: page fixtures → spec, for each native effect, each art rule, both sizing rules, each refusal, and "nothing lost silently" (every
  drawn element is in the spec, in a picture, or in the list). Browser tests skip where there is no Chrome.
- In an empty Studio window: the proof pair and the three mockups of step 5, looked at by the visual reviewer agent and then by the owner; one undo takes a convert back.

## Calls made here that the owner can change

1. The three house-rule exceptions above.
2. The higher floors for phone mockups: 17 px text, 52 px buttons.
3. A GUI edited by hand is never merged: refused, or rebuilt with the user's OK.
4. The phone page decides what is inside a block; the desktop page only decides where it sits and how big it is.
5. React is left out.

## Published with the owner's yes (2026-12-26)

This repo is public (MIT); the bench converter's repo is private. The owner agreed that the part used here becomes public: reading the page, turning
styles into Roblox values, the tree checks, the browser driver, and their tests. Fitting, text placement and art are new code.
