# `ui convert` 2: the tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One call, `ui convert`, turns an approved mockup page into a ScreenGui in the open place, with its pictures uploaded once, an answer that names what it couldn't do, and pictures of page and Studio side by side.

**Architecture:** The converter of [plan 1](2026-12-26-ui-convert-1-proof.md) stays the core and learns what real pages use. A runner in the local server (`server/lib/htmlui/index.mjs`) plans, uploads, builds through the plugin's `kit_build` (all or nothing, one undo step, refuses when somebody edited the GUI), lints, and asks a new plugin command `ui_picture` for pictures at the page's size.

**Tech Stack:** Node 22+ (`node:test`, built-in WebSocket), headless Chrome over CDP, Luau in the Studio plugin. No new npm package.

**Spec:** docs/superpowers/specs/2026-12-26-ui-convert-design.md, "Order of work" steps 2 to 5. The owner judged step 1 on 2026-12-26: "same screen, but fix the pink edge".

## What was checked before writing this

Measured on 2026-12-26 in the empty test place (Studio 0.751), in Chrome, and by running today's converter on 118 mockup pages.

| Found | What the plan does |
|---|---|
| 33 of 118 pages convert with no error. The rest stop at a font Roblox "doesn't have" or a file that doesn't load, often only the backdrop's | Tasks 4, 5 |
| Most lost: `::before`/`::after` (about 570 elements, and the mockup skill teaches stripes that way), rounded clipping (992 remarks, about 250 real), hard text shadows (309), gradient text (40, each with a stacked copy under it) | Tasks 5 to 7 |
| Roblox publishes 92 font families in its store, usable by id: Kanit and Prompt (both have Thai), Rubik, Inter and more. Any Roblox font also draws Thai and emoji, in a stand-in face | Task 4: those families count as Roblox's |
| Chrome says which font drew each text (`CSS.getPlatformFontsForNode`) | Task 4: a font missing on this PC is an error, no longer a wrong size |
| `ui build` commits a half-failed build and never looks for edits. `kit_build` makes every tree first, refuses with the list of edits, and keeps a text starting with `$` as text. It can't tell the kit's GUIs from another maker's | Task 10 adds the maker, Task 11 builds through `kit_build`. The plugin change for `$` in the spec isn't needed |
| A plugin's picture doesn't show CoreGui, only StarterGui. A copy put there and destroyed outside a recording leaves no undo step. The picture came out 1398 px wide for a 1365 px view | Task 14: the copy goes to StarterGui; the picture's scale is measured |
| All pictures cut so far are black under their clear pixels, and 7 page pictures are magenta there | Task 1, then all 15 pictures of the proof pair change |

## Global Constraints

- This repo is public: the owner's mockups, their pictures and their games' names never enter it, commit messages and test names included. Tests use made-up pages; the PR's comparison uses the skill's example.
- Nothing is dropped silently: every drawn element ends up in the tree, in a picture, or in `listed`, with its name and what to do.
- Uploading needs the owner's yes each time new pictures appear. An agent must not call the result a match without the pictures.
- Phone screen: the `.safe` box, 750x369. Desktop screen: 1280x720. Same shape = width/height within 3 %. Smallest size of a block = 640/750 of its phone-page size. Phone page alone: blocks grow by the smaller axis, up to 1.6x. Art: 3x, at most 1024 px a side. Two renders within 1 of 255 per channel are one picture.
- Floors on a device: text 14 px (half a pixel allowed), buttons 44 px. On the 844x390 mockup page: text 17 px, buttons 52 px.
- One browser at a time with one page open in it (a page in the background gets no animation frames and hangs), always closed, also after an error. Browser tests skip when there is no Chrome.
- Tool schemas stay Gemini-safe. Shorten other `ui` text first; raise the limit in `tools.test.mjs` only for the rest, with a dated comment.
- Plugin source: edit `plugin/src/`, run `node plugin/build.mjs`, commit both. ASCII only. Four live locals are left at the peak in `ui.lua`: new code goes in its own part. The checks of CLAUDE.md "Studio plugin checks" run before each plugin commit (`luau*.exe` and `globalTypes.d.luau` are under `%LOCALAPPDATA%\gaxia-tools`).
- No change to `PLUGIN_VERSION`, `SERVER_VERSION`, no release, no deploy. Don't reload other sessions' Studio windows: never run `sync-plugin.ps1` here.
- Commit on `feat/ui-convert` after each task, by path.

## Review Focus

1. Somebody duplicates a card in Studio with Ctrl+D (the copy carries the converter's marks), renames or moves it, and converts again: refused with the copy named, not silently lost. (Task 10)
2. An upload that stops half way (429, a poll that times out, the image id not there yet), then the same call again: nothing is uploaded twice. (Task 13)
3. The page is edited after the owner approved the art sheet: `apply` uploads nothing and says to plan again. (Task 13)
4. A text whose first font isn't on this PC: an error naming the font, not a GUI with the wrong letter sizes. (Task 4)
5. A GUI of that name built by hand or by `uikit`: refused as not made by the converter, and `uikit` refuses a converted one the same way. (Tasks 10, 11)

## Files

| File | Holds |
|---|---|
| `server/lib/htmlui/pixels.mjs` (new) | clear pixels, one-colour pictures |
| `server/lib/htmlui/store-fonts.json` (new) | Roblox's own store families: name, id, faces |
| `server/lib/htmlui/screens.mjs` (new) | the tree laid out on the seven lint screens, and what is wrong there |
| `server/lib/htmlui/nodes.mjs` (new) | tree → `kit_build` nodes with their marks; replaces `toBuildSpec` |
| `server/lib/htmlui/index.mjs` (new) | `runConvert`: plan, apply, the answer |
| `server/lib/htmlui/compare.mjs` (new) | Studio's tiles beside the page |
| `server/lib/htmlui/{browser,read,fonts,styles,fit,art,convert,spec}.mjs` | as today, extended |
| `server/lib/assets/image-upload.mjs` (new) | the upload code moved out of `server.mjs`, usable by both callers |
| `server/server.mjs`, `server/tools.mjs`, `server/lib/actions.mjs`, `server/cloud/cloud-tools.mjs`, `server/lib/cloud/companion-policy.mjs`, `server/lib/broker/effects.mjs` | the action, and the new plugin command's entry |
| `plugin/src/picture.lua` (new part, after `view`), `plugin/src/uikit.lua` | `ui_picture`; who made a GUI, and copies as edits |
| `skills/mocking-up-game-ui/`, `skills/ui-design/`, `skills/studio-tools/`, `agents/roblox-ui.md`, READMEs | markup, floors, the convert step, the converted example |

Tests go to the folder of the same name under `server/test/`. Run them with `cd server && node --test test/htmlui/<file>`; "whole suite" is `npm test` there.

---

## Part A: reading, native styles, fonts, fitting, checks, and the action without art

### Task 1: Clear pixels take the colour beside them (the pink edge)

**Files:** Create `server/lib/htmlui/pixels.mjs`; modify `art.mjs` (`cutAll`, `sameInPage`); test `test/htmlui/pixels.test.mjs`, `art.test.mjs`

**Interfaces:**
- Consumes: `decodePng(buf): { width, height, data }` (`lib/studio/burst.mjs`), `encodePng(width, height, rgba): Buffer` (`lib/studio/png.mjs`)
- Produces: `bleed(rgba: Uint8Array, width: number, height: number): boolean` (in place; whether anything changed), `bled(png: Buffer): Buffer`. Every `pictures[].png` of `cutAll` is bled.

- [x] **Step 1: Failing tests**
  - `a clear pixel takes the colour of the nearest visible one`: 5x1, red at x 0, clear magenta at 1-3, blue at 4 → 1 is red, 3 is blue, every alpha unchanged
  - `alpha 8 and up keep their bytes`; a fainter pixel takes the colour beside it and keeps its alpha
  - `a cut circle of #2E7DD7`: every clear pixel's colour is within 25 of it per channel
  - `a picture with nothing visible, and one with nothing clear, come back as the same buffer`
  - `cutAll: a page's own PNG and a cut one have no foreign colour under clear pixels`: a data-URI PNG with magenta under clear pixels, and an SVG circle: every clear pixel's colour equals that of some pixel with alpha 8 or more
  - `a picture that is one level off in a faint pixel is the same picture`: alpha 3, channels off by one level premultiplied → `sameImage` true
- [x] **Step 2:** Run both files. Expected: FAIL (module not found; magenta found).
- [x] **Step 3: Implement.** `bleed`: breadth-first over the 4 neighbours, starting at once from all pixels with alpha 8 or more (from the most opaque ones when there are none), into every fainter one. The faintest pixels' colours are rounding noise, up to 125 of 255 off: spreading them would leave a colour cast. `bled` re-encodes only when something changed. A PNG `decodePng` refuses (16 bit, interlaced) is redrawn as PNG in the page first. `sameInPage` compares premultiplied channels.
- [x] **Step 4:** Run. Expected: PASS.
- [x] **Step 5: See it in Studio, nothing uploaded.** Put one of the 7 pictures, before and after `bled`, in the Studio version's `content` folder and show both in the empty test place by `rbxasset://` at their real size (memory 589d80c8; take the files out again), and count pixels where red and blue are both over 1.3 times green within 3 px of the edge. Expected: some before, 0 after. If none show before, a local file scales differently from an uploaded one: write that in the ledger; the proof then waits for Task 16.
- [x] **Step 6:** Commit `fix(htmlui): clear pixels take the colour beside them`.

### Task 2: A page can't hang the call, and names are safe

**Files:** Modify `browser.mjs`, `read.mjs`; test `test/htmlui/browser.test.mjs` (new), `read.test.mjs`

**Interfaces:**
- Produces: `page.goto(url)` and `page.eval(expression)` reject after 20 s with `the page didn't answer in 20 s`. `send` rejects at once when the browser is gone. A dialog is closed and named in `page.errors`.
- Produces: `Node.gui: string | null` (its `data-gui`). A `data-ui` or `data-gui` name must match `/^[A-Za-z][A-Za-z0-9_]{0,49}$/`.

- [x] **Step 1: Failing tests**
  - `alert() on load doesn't stop the reading`: the snapshot has the element, and an error `the page opened an alert: take it off`
  - `a page that never finishes loading is an error in 20 s` (an `<img>` whose local HTTP server never answers; the deadline is a parameter, 1 s in the test)
  - `a call after the browser died rejects`: kill `browser.pid`, then `page.eval("1")` rejects within 2 s
  - `a data-ui name that can't be an instance or file name is refused`: `../x`, `HP/Max`, `a.b` → `data-ui "HP/Max": use letters, digits and _, starting with a letter`
- [x] **Step 2:** Run. Expected: FAIL, the first two by the test's own timeout.
- [x] **Step 3:** Implement: `Page.javascriptDialogOpening` → `Page.handleJavaScriptDialog { accept: false }`; one `withDeadline(promise, ms, message)` around both waits.
- [x] **Step 4:** Run. Expected: PASS, no Chrome left. Commit `fix(htmlui): a page that hangs or a bad name is an error`.

### Task 3: Measure what tasks 4 to 14 need

**Files:** Modify `docs/superpowers/notes/2026-12-26-ui-convert-measurements.md`

- [x] **Step 1:** In the empty test place (check the studio id in every call), beside the same thing in Chrome, write down:
  1. `UIShadow` with `Mode = Text`: what `Offset`'s Scale is relative to; whether it falls behind a Contextual stroke; whether blur 0 is hard.
  2. A `UIGradient` in a TextLabel that has a Contextual `UIStroke`: does it colour the stroke too? Does it run over the label's box or the letters'?
  3. A `CanvasGroup` with a `UICorner`: is what is inside cut round? Are its own outer stroke and shadow cut? How soft is text in it?
  4. A `ScrollingFrame`: is a child's Scale relative to the frame or to `CanvasSize`? Does a `CanvasSize` in Scale work?
  5. `UIAspectRatioConstraint` with `AspectType = ScaleWithParentSize`, `DominantAxis = Height` in a frame whose width changes: does the child keep height x ratio?
  6. `ScaleType = Tile` with a `TileSize` in Scale, and `Slice` with `SliceCenter` over the full height and `SliceScale` = 1/3: any seam at 1x and 1.55x? How do the slanted ends look when the height grows?
  7. The top-left area Roblox's buttons take on a phone, in a `DeviceSafeInsets` GUI: `GuiService.TopbarInset` in a play test under the phone, tablet and desktop devices, and VR if the simulator has it. These areas are `TOP_BAR` in Task 9.
  8. Letter size and centre shift, as in plan 1's Task 3, for: Montserrat Bold, ExtraBold, Heavy, and the last two in italic; Oswald Bold; Kanit Regular, Bold; Prompt Regular, Bold; Press Start 2P; Roboto Mono Bold; Titillium Web Bold. A face whose font this PC's Chrome can't load is skipped and named.
- [x] **Step 2:** If an answer breaks a rule written below, change that task's rule here first and note it in the ledger.
- [x] **Step 3:** Commit `docs(htmlui): how text shadows, clipping, tiles and more faces measure`.

### Task 4: Fonts

**Files:** Create `store-fonts.json`; modify `fonts.mjs`, `read.mjs`, `styles.mjs`; test `fonts.test.mjs`, `read.test.mjs`, `styles.test.mjs`

**Interfaces:**
- Produces: `Node.fonts: { family: string, custom: boolean, letters: number }[]`, the fonts that drew its own text (not its children's), most letters first; empty for text with no layout. `Snapshot.missing: string[]`, the first families of its texts that this PC doesn't have.
- Produces: `loadFamilies(dir?)` also returns the store families, each `{ name, file | null, id | null, faces }`; an installed family wins over a store one of the same name. `faceFor(families, cssFamily, weight, italic, { thai?: boolean })` writes `rbxassetid://<id>` for a store family.

- [x] **Step 1:** Collect the 92 families (`asset search category FontFamily`, creator Roblox, all pages; faces from `TextService:GetFamilyInfoAsync` in one `script run`) into `store-fonts.json` as `[{ "name", "id", "faces": [{ "weight", "italic" }] }]`. Write in the measurements note how it was made.
- [x] **Step 2: Failing tests**
  - `Kanit is Roblox's, by its store id`: family `rbxassetid://12187373592`, weight Bold
  - `Montserrat stays the installed family`
  - `Fredoka → "Fredoka One"`, `Noto Sans Thai with Thai letters → "Kanit"`, `Segoe UI → "Builder Sans"`: a name that starts the same, else at most 3 letters different, else Kanit for Thai text and Builder Sans for the rest
  - `a first font that isn't on this PC is an error`: `the page asks for Lilita One and this PC doesn't have it, so the page isn't drawn as designed: add it with @font-face or a Google Fonts link`
  - `a label of only ★, or only Thai, in a font that is there is no error`
  - `letters the font lacks are drawn by another`: Thai in `Fredoka One` → listed `its Thai letters are not in Fredoka One: Roblox draws them in its own stand-in`, todo `use Kanit or Prompt`, once per page
  - `a stack "Fredoka One, Kanit" with Thai text uses Kanit`: the family of the stack that drew most letters
- [x] **Step 3:** Run. Expected: FAIL.
- [x] **Step 4:** Implement. Two questions, asked apart, after `document.fonts.ready`. Is a font here? Once per family: Latin letters set in `"X", monospace` and in `"X", serif` have the same width, and an `@font-face` is loaded. Which font drew these letters? `CSS.getPlatformFontsForNode` on the element's own text nodes: a missing font and one that lacks the letters look the same there, so it never decides the first question. Names match by their start (`Segoe UI Black` is `Segoe UI`); `custom` fonts match any `@font-face` name. Add Task 3's measured faces to `MEASURED`, keyed by the family's name without spaces, so installed and store families share one table.
- [x] **Step 5:** Run. Expected: PASS. Commit `feat(htmlui): Roblox's store fonts, and an error for a font this PC lacks`.

### Task 5: `::before` and `::after`, and only the errors that matter

**Files:** Modify `read.mjs`, `art.mjs`, `convert.mjs`; test `read.test.mjs`, `art.test.mjs`, `convert.test.mjs`

**Interfaces:**
- Produces: a drawing pseudo-element is read as a Node with `tag: "span"`, `pseudoOf: "before" | "after"` (null for all others) and class `before` or `after`, so its name is `<Parent>_Before`. `Node.pseudo` lists only those that couldn't be turned into one.

- [x] **Step 1: Failing tests**
  - `an endless animation on ::before stays at rest`, is listed, and its picture draws the same twice
  - `a missing background, border or mask picture of a block is its error`, its pseudo-elements' too
  - `a ::before becomes an element in its place`: stripes over a plain bar → a node with the pseudo's box, parent the bar
  - `it changes nothing else on the page`: every other element's box and STYLE_PROPS are the same as before; on a page with `:first-child` rules the pseudo stays as it was, in `Node.pseudo`, and is listed as today
  - `text in ::after is text`; `a ::before with counter() is listed`
  - `the ::before of a shape that needs a picture is in that picture, not beside it`: skewed bar with stripes and a named text → one picture, no `Bar_Before` instance
  - `a backdrop that doesn't load is no error`: a broken `<img>` in `.bg2`, a 404 of a mock element's background, and a console error → no `errors`; a broken `<img>` in a block → its error
- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3: Implement** in the page, before the tilts come off: insert a `<span data-pseudo>` as first or last child with every computed style of the pseudo inline and `!important`, but `animation: none` (its `animation-name` stays in the Node), and its resolved `content`, unescaped, as text; switch the pseudo off. Compare all other elements with what was read before, and a picture of the parent before and after; when anything differs, by more than 1 of 255 in the picture, take that one back. Errors come from loading each `url()` of what is converted, no longer from `page.errors`. In `artGroups`, a shape's pseudo children are parts of its picture and covered. The code in `isolate` that keeps a pseudo's letters goes.
- [x] **Step 4:** Run all of `test/htmlui/`. Expected: PASS. Commit `feat(htmlui): ::before and ::after are built`.

### Task 6: Text

**Files:** Modify `styles.mjs`, `convert.mjs`, `spec.mjs` (`textshadow` props pass `checkTree`); test `styles.test.mjs`, `convert.test.mjs`

**Interfaces:**
- Produces: `TextSpec.shadows: { x, y, blur, color, transparency, outlined }[]` (page px; `outlined`: a `drop-shadow` on a text with an outline, so it has the outline's shape) and `TextSpec.gradient: { angle, stops } | null`

- [x] **Step 1: Failing tests**
  - `text-shadow becomes a UIShadow of the letters`: `0 3px 0 #000` at 20 px → `Mode` Text, `BlurRadius` 0, `Offset` Y 3 / the label's height; a blur of 4 px → `BlurRadius` (0.4 x 4 + 0.5) px, in Scale of the label's shorter side; above 8 px 0.3 x the blur, which fits the measured table; two shadows → two, the first on top
  - `a text-shadow of another colour than the outline is listed`: Chrome draws it over the outline, Roblox always behind; one of the outline's colour isn't listed. A blur of more than a third of the letters' size is listed too
  - `a drop-shadow on a wrapper that draws nothing falls on what is in it`: `filter: drop-shadow(0 5px 0 #111)` around a text with no outline and an `<svg>` → a `UIShadow` on the label, the shadow in the svg's picture, nothing listed; around a plain box → a hard `UIShadow` on the box; `drop-shadow(0 4px 6px #111)` around a box → a blur of 12 px, because `drop-shadow` is twice as soft as the same number in `box-shadow`; around a text → 0.8 x the number, for the same reason
  - `the drop-shadow of a text with an outline has the outline's shape`: 20 px letters, a 3 px outer outline, `drop-shadow(0 5px 0 #111)` on it or on a wrapper → no `UIShadow`, but a second TextLabel `Text_Shadow` in the same parent, its ZIndex one lower, its box 5 px down (in Scale), with the same text, face and `UIStroke`, all #111; nothing listed. The same with an offset of 2 px, and when the shadow has the outline's colour; two lines → both copies are behind both labels. A half-clear colour → the copy is opaque, in a CanvasGroup with that `GroupTransparency`. A blur → the copy is hard, and listed: `its drop-shadow is drawn without its blur`. A `data-live` text → listed: `its shadow is a label of its own, Text_Shadow`, todo `set the text of both`. The copy is named after its label: `Text_Shadow`, and for lines `Text_1_Shadow`, `Text_2_Shadow`; the CanvasGroup around opaque copies takes that name and its label is `Text`
  - `two stacked copies of a headline are one label`: a stroke layer under a `background-clip: text` layer, same text, boxes within 1 px → one TextLabel with `UIStroke` and `UIGradient`
  - `the gradient runs over the letters as on the page`: vertical, keypoints moved from the element's box to the label's; a slanted angle is listed and drawn at the nearest of 0, 90, 180, 270
  - `gradient text with no copy under it` → a label with a `UIGradient`, no stroke
  - `an outline without paint-order is listed`: `its outline covers half of each letter's edge: add paint-order: stroke fill`
- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implement. Merge siblings in `convertPages` before building: the upper one's fill, the lower one's stroke, the upper one's name unless only the lower has `data-ui`. The gradient colours the stroke too (Task 3), so the stroke gets its own `UIGradient` of one colour, and `TextColor3` is white. A `UIShadow` has the shape of the letters without the stroke, and a child is drawn over its label's text whatever its ZIndex (Task 3), so an `outlined` shadow is a sibling. The copy has no gradient. Its CanvasGroup is larger than the label by the outline and 2 px on every side, or it would cut the outline.
- [x] **Step 4:** Run. Expected: PASS. Commit `feat(htmlui): text shadows and gradient headlines`.

### Task 7: Boxes: clipping, scrolling, borders on some sides, and the quiet ones

**Files:** Modify `read.mjs` (`Node.scroll: [width, height] | null`), `styles.mjs`, `convert.mjs`, `spec.mjs` (`ScrollingFrame`); test `styles.test.mjs`, `convert.test.mjs`

- [x] **Step 1: Failing tests**
  - `rounded clipping is a CanvasGroup only where something reaches a corner`: a full-width stripe in a rounded bar → `CanvasGroup` with its `UICorner`; a centred label in the same bar → a Frame, nothing listed; the same in a `data-button`, or in a box with a border (4 px, radius 12) → a `CanvasGroup` named `Inside`, inset by the border, with the smaller `UICorner`
  - `an area that scrolls is a ScrollingFrame`: `overflow-y: auto`, content 300 in a box of 100 → a Frame with the look (a `CanvasGroup` when rounded) and in it a `ScrollingFrame` of Size (1, 1), `CanvasSize` Y Scale 3, only `ScrollingDirection` Y, children where the page has them, in Scale of the canvas, one below the fold too
  - `a list with a border scrolls inside it`: the same box with a 4 px border and radius 12 → the element is a Frame with the look, in it a `CanvasGroup` `Inside` of 92 px with radius 8, and in that the `ScrollingFrame`, `CanvasSize` Y Scale 300/92 = 3.2609; a child at the top starts under the border, not on it. Square corners → `Inside` is a Frame
  - `a data-live fill grows from the side it starts at`: a 60 % fill at the left end of its track → `AnchorPoint` X 0 and its Position at that end, so a script that sets only `Size` X shortens it from the right; one at the right end → 1; one at neither end → its nearer end. Upright bars (a fill as wide as its track) the same in Y. Its place and size on the page don't change
  - `a border on one or three sides is frames, not a picture`: `border-bottom: 4px solid` on a square-cornered box → a Frame `Border_Bottom` over the fill; with rounded corners it stays a picture
  - `the quiet ones`, one table test, each either right or listed by name: gradient stops outside 0-100 % (cut to the visible part); a mirrored element's gradient and shadow (mirrored); `transform` on an inline element (ignored, as Chrome does); a tilted wrapper with no size (turns around its content as drawn); a visible child of a `visibility: hidden` wrapper (built); `text-decoration` from a parent (listed on the text); a dashed `outline` (listed); CSS `zoom` (counted in `Node.zoom`); a scale on or above the screen (counted); `writing-mode` (listed); a gradient `in oklab` (a clear remark, `write its stops in rgb`)
- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implement. "Reaches a corner": a drawn descendant's box, or the element's own picture, has a point outside the arc of the padding box, whose radius is the used one (at most half the shorter side) minus the border, as CSS cuts. `ScrollBarThickness` is 4 px. `CanvasSize`'s Scale is of the ScrollingFrame's parent (Task 3), and CSS scrolls inside the border, so that parent is the padding box: the element itself without a border, else `Inside`, inset by the border (also in a rounded `data-button`, which can't be a CanvasGroup). `CanvasSize` Y = the content's height / the padding box's, and the children's places are measured from the padding box. What scrolls reaches the corners, so a rounded padding box is always a CanvasGroup.
- [x] **Step 4:** Run. Expected: PASS. Commit `feat(htmlui): clipping, scrolling, side borders`.

### Task 8: A phone page alone, phone-only parts, several ScreenGuis

**Files:** Modify `fit.mjs`, `convert.mjs`, `spec.mjs`; test `fit.test.mjs`, `convert.test.mjs`

**Interfaces:**
- Produces: `Fit.max: [number, number] | null` beside `min`; `predict` honours it. `fitPhone(box: Box, screen: [number, number]): Fit`.
- Produces: `convertPages({ phone, desktop: Snapshot | null, families, art, name }): { trees: TreeNode[], listed, errors }`. `trees[0]` is the GUI `name`; each `data-gui` element is one more ScreenGui with that name.

- [x] **Step 1: Failing tests**
  - `without a desktop page a block grows by the smaller axis, up to 1.6x`: 100x50 at the right bottom of 750x369 → 160x80 on 1920x1080, 0.853x on 640x360, still at that corner
  - `an element as large as the screen follows it, and what is in it are blocks`; `one as wide as the screen is a block, and listed`
  - `a named part only on the phone page is built, and listed`: today's error `is on the phone page and not on the desktop page` goes. No twin at all between two pages stays an error: `the two pages share no data-ui name`
  - `data-gui="Shop" is a ScreenGui of its own`: two trees, its box where the page has it, `Enabled` false when the page hides it, `DisplayOrder` 10 against the HUD's 0
  - `a badge over the next positioned element stays on top`: ZIndex follows CSS's painting order where a child of one block overlaps a later block; when Roblox's nesting can't, it is listed
- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implement. `fitPhone`: Size in Scale of the screen with the aspect, `min` 640/750, `max` 1.6x, anchor by `anchorOf`, Position in Scale.
- [x] **Step 4:** Run. Expected: PASS. Commit `feat(htmlui): a phone page alone, phone-only parts, panels as ScreenGuis`.

### Task 9: The seven screens

**Files:** Create `screens.mjs`; test `test/htmlui/screens.test.mjs`

**Interfaces:**
- Consumes: `predict(fit, [w, h])`
- Produces: `SCREENS: { name, size }[]`, the seven of `SCREEN_PRESETS` in `plugin/src/ui.lua` (a test reads them from that file); `layout(tree, size): Map<key, { box: Box, rotation: number }>`; `checkScreens(trees): { screen, what, elements, by }[]` (elements by their `name`), worst first

- [x] **Step 1: Failing tests**
  - `the screens are ui lint's`
  - `layout agrees with Studio`: the two boxes measured in plan 1's note ("Smallest size") to 0.5 px
  - `text under 14 px, half a pixel allowed`: at 640x360 a 17 px label is 14.5 and one of 16 is 13.65, both pass; one of 15 is reported with 12.8 and the size it needs on the page, 17
  - `a button under 44 px`: 52 passes (44.4), 50 doesn't
  - `off the screen`: more than 1 px; what the phone page itself puts outside isn't reported again
  - `under Roblox's top-bar buttons`: text or a button that overlaps `TOP_BAR`'s area for that kind of screen, on all seven: 0, 0 to 164, 58 px on phones, tablets and desktops, nothing on `vr` (Task 3)
  - `a new overlap`: two parts with text or buttons that don't overlap on the phone page and do at 640x360, by at least 1 px; ones that overlap on the page aren't reported
  - `a list is laid out in its canvas`: the bordered list Task 3 measured, content 300 in a view of 92: its second row of three is 192x100 at 4, 104 in a box of 200x100, and 297.6x155 at 6.2, 161.2 in one of 310x155, to 0.5 px. In a list of 3x its height, a 17 px text and a 52 px button below the fold are not reported, though their boxes lie off the screen, under another block or in `TOP_BAR`'s area; a 15 px text there is
- [x] **Step 2:** Run. Expected: FAIL, module not found.
- [x] **Step 3:** Implement. Letters: the text's size on the phone page x the label's height here / its height on the phone page. Not from the label's height alone: it has half a pixel more than its letters. Tilted boxes count as the box around them. A ScrollingFrame's children are laid out in its canvas, not in its own box: per axis `CanvasSize`'s Scale x the size of the frame's **parent**, or the frame's own size where that is 0; the canvas starts at the frame's top left. For `off the screen`, `under the top bar` and `a new overlap` only the part of a box counts that the ScrollingFrames and clipping boxes around it leave; when nothing is left it isn't reported. Two parts of one canvas are compared whole, because both come into view. Sizes of text and buttons are checked everywhere, but not those of such a shadow copy, known by a mark on the node (Task 6), which counts for none of these.
- [x] **Step 4:** Run. Expected: PASS. Commit `feat(htmlui): check the layout on the seven lint screens`.

### Task 10: The kit's build knows who made a GUI, and sees copies

**Files:** Modify `plugin/src/uikit.lua` (`kitEdits`, `kit_build`, `kit_probe`, `kit_retheme`), `plugin/GaxiaRbxTools.lua` (built), `plugin/test/run.mjs` (its `kit` and `undo` lists name each function taken from the plugin), `server/lib/uikit/index.mjs` (`conflictIssue` is exported, with `maker = "the kit"`); test `plugin/test/kit.test.luau`, `undo.test.luau`, `test/uikit/uikit-index.test.mjs`

**Interfaces:**
- Produces: a root whose `GaxiaKit` starts with `html/` is the converter's, any other the kit's. `kit_build` makes a root of the other maker a conflict whose one edit is `{ path, prop: "(other maker)" }`, unless `replace` is true. `kit_probe` also answers `makers: true`, so a server can tell an older plugin.
- Produces: `kitEdits` calls a descendant `(added)` when it has no `GaxiaKit`, when its path isn't in the root's `GaxiaKit_Nodes`, or when it is the second child of one name. It also returns those instances in a table that never goes into an answer.

- [x] **Step 1: Failing tests**
  - `a copy is an edit`: same name, renamed, moved to another parent
  - `a kit GUI is not the converter's`, and the reverse: conflict without `replace: true`, replaced with it, for `"if-unedited"` too
  - `retheme keeps the copy, not the original`: a duplicated part of a kit GUI survives a retheme beside the new part, and one undo brings all back
  - `uikit build` of one Bar over a converted `HUD` → `exists`, `wasn't made by the kit`
- [x] **Step 2:** Run `node plugin/test/run.mjs` and the uikit tests. Expected: FAIL.
- [x] **Step 3:** Implement; `kit_retheme` moves the instance `kitEdits` gave instead of looking its path up again. Build the plugin.
- [x] **Step 4:** All of CLAUDE.md's plugin checks. Expected: PASS, locals peak still at most 196. Commit `fix(uikit): copies count as edits, and another maker's GUI is not replaced`.

### Task 11: The action: plan and apply

**Files:** Create `nodes.mjs`, `index.mjs`; modify `spec.mjs` (`toBuildSpec` goes), `server/tools.mjs`, `server/lib/actions.mjs`, `server/server.mjs`, `cloud-tools.mjs`, `companion-policy.mjs`; delete `server/ui-convert-proof.mjs`; test `test/htmlui/nodes.test.mjs`, `index.test.mjs`, `tools.test.mjs`, `actions.test.mjs`, `cloud/*.test.mjs`, `broker/effects.test.mjs`, `plugin/plugin-contract.test.mjs` (add the runner to both lists of scanned files)

**Interfaces:**
- Consumes: `kit_probe` → `{ theme, makers }`; `kit_build { theme, roots: [{ container, name, replace, nodes }] }` → `{ ok, made } | { ok: false, conflicts } | { error }`
- Produces: `toNodes(tree: TreeNode, images: Record<string, string>): { id, parent, class, name, props, attrs }[]`, parents first. `runConvert(a: { page, desktop?, name?, parent?, apply?, upload?, replace? }, deps: { send: Send | null, uploader?: Uploader, log? }): Promise<{ answer: object, pictures: { label: string, png: Buffer }[] }>`.
- Translator: `local("ui_convert", {...})`, `flag()` for the three booleans, `` ui convert: missing `page` ``.

- [x] **Step 1: Failing tests, nodes.** Ids are dotted names and unique among siblings (a second `UIStroke` is `UIStroke2`); every GuiObject has `BorderSizePixel` 0, `Visible`, `Rotation`, `ZIndex`; `GaxiaKit` is `html/<class>`; **every** prop is also a `GaxiaKit_<Prop>` attribute in its type (`{ type: "UDim2", value }`, ColorSequence, NumberSequence, Font, Color3, an enum as its item's name); the root has `GaxiaKit_Nodes`; a text `$500` and a text `#FFF` stay texts.
- [x] **Step 2: Failing tests, runner**, with a fake `send` like `uikit-fake-studio.mjs` and the made-up shop pages:
  - `plan` writes `<page folder>/roblox/<Name>/plan.json`, `art/*.png`, `art-sheet.png` and sends no write; the sheet shows every picture with its name and size in px (`artSheet` moves here from the proof script); the answer has `instances`, `pictures`, `listed` and `screens` (10 each, then `more_…`), `errors`, `art_sheet`, `next`
  - the name defaults to the page's title, letters and digits only; no title → `Screen`
  - `apply` without a `plan.json` → refused, `run it without apply first and show the user the plan`
  - `apply` sends one `kit_build` with every ScreenGui as a root, the place's own theme passed back, `replace: "if-unedited"`; with `replace: true`, `true`
  - conflicts → `ok: false`, the edits by path, `next`: ask the user; a GUI made by hand or by the kit → `already exists and wasn't made by ui convert`
  - `makers` missing from `kit_probe` → nothing sent, `the Studio plugin is older than this server: update it (gaxia-rbx-tools:setup) and reload it`
  - an `error` from the plugin → `ok: false`, `nothing was built`
  - with errors in the conversion, `apply` sends nothing
  - `page` as a URL or a relative path, a missing file, no browser, Node without WebSocket: each a sentence with what to do
  - pictures with no id → refused with their names (Task 13 adds the upload)
- [x] **Step 3:** Run. Expected: FAIL.
- [x] **Step 4:** Implement both, and the `ui_convert` case in `runLocal` (`pinnedSubmitter`; a plan works with no Studio). Add the action's line to the `ui` description: `• convert (local only): an approved mockup `page` (+ its `desktop` twin) → a ScreenGui. Plans first; `apply` builds. `upload` needs the user's OK. Read mocking-up-game-ui.` The schemas stand at 68,376 of 68,500 characters; the line, the enum entry and the four new params need about 460. Trimming the `build` line (823) by about 170 and the `lint` line (380) by about 115, meaning unchanged, leaves about 60 to find: raise the limit to 68,600 with a dated comment if they aren't found.
- [x] **Step 5:** `ui: ["convert"]` in `CLOUD_HIDDEN_ACTIONS`; `...as("files", "convert")` in the companion policy; samples in the tests that demand one per action. Add a test that `ui` declares every argument its translator reads, as `monetize` has.
- [x] **Step 6:** Run the whole suite. Expected: 0 fail.
- [x] **Step 7: In Studio** (this worktree's `server.mjs` as an MCP client on the test place's id, with this branch's plugin as a scratch copy: another file name, `PlaceId` 0 only, the installed copy idle in that window, taken away afterwards; memories d00d8a28 and 5d9c55e0): a made-up page without pictures: plan, apply, apply again (rebuilt), change one colour by hand, apply (refused, the change named), Ctrl+D on a card and rename it, apply (refused, the copy named), `replace: true` (rebuilt), one undo (back to the edited GUI). `uikit`'s theme attribute is unchanged throughout.
- [x] **Step 8:** Commit `feat(ui): ui convert plans and builds a mockup page`.

---

## Part B: art

### Task 12: Tinted, tiled and sliced pictures

**Files:** Modify `pixels.mjs`, `art.mjs`, `convert.mjs`, `spec.mjs`; test `pixels.test.mjs`, `art.test.mjs`, `convert.test.mjs`

**Interfaces:**
- Produces: `oneColour(rgba, width, height): string | null` (`#RRGGBB` of the most opaque pixel when for **every** pixel the difference per channel x alpha/255 is at most 2). `cutAll`'s `art` entries also have `tint: string | null`, `tile: [number, number] | null` (page px), `slice: { left: number, right: number } | null` (the picture's px at each end that don't stretch; what is between them is squeezed to 16 columns).

- [x] **Step 1: Failing tests**
  - `a one-colour shape is white, tinted`: a red and a blue `clip-path` badge of one shape → one picture, two `ImageColor3`; an antialiased #E8452C circle is one colour; an ink-and-white icon, and a white one with a 12 % black shadow, keep their colours
  - `stripes are a tile`: `repeating-linear-gradient(-45deg, #fff 0 6px, #ddd 6px 12px)` → a tile 16.97 px square, `ScaleType` Tile, its `TileSize` the exact page size; one at 115deg repeats too; a rounded bar's corner isn't in the tile; dots by `background-size: 8px 8px` → an 8 px tile; two of them, or a period that can't be read → a picture as today
  - `a live bar's stripes don't stretch`: in a `data-live` fill drawn at 60 % the pattern sits in a child as wide as the inside of the track, which the fill cuts: at 30 % half the stripes show, at 100 % they reach the right end
  - `a second cut with the first one's finished pictures as keep gives the same buffers`, also for a tinted picture that Chrome draws one level off
  - `a slanted live bar is sliced`: `skewX(-9deg)` on a `data-live` fill → one picture in three ImageLabels, the middle columns alike, the ends as wide as on the page, also with a left-to-right gradient; a shape with no such columns whose shape changes between the pages keeps the phone page's shape and is listed
  - `a slanted live bar can run empty`: the same bar, 180x30 with ends of 10 px → `Art` is a clipping Frame with the three ImageLabels in it, Position and Size all Scale of the fill, no Offset and no smallest size, so at 5 % it is 5 % as wide and at 0 % it has no width; listed: `below 11 % its right end is cut off upright`, todo `give the fill upright ends, or accept it`. In a tilted bar `Art` is a CanvasGroup
- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implement. A linear period p at angle a tiles at p/|sin a| by p/|cos a|, a level or upright one at p by the element's other side; the tile is drawn from a plain element with only the background layers, each side rounded to whole px on its own; a corner becomes a `UICorner` on the ImageLabel. That child of the live fill keeps the track's inner width over the fill's height (`SizeConstraint` RelativeYY, Size (width / height, 1); a `UIAspectRatioConstraint` would shrink it, as Task 3 measured). Slicing: the middle is the longest run of columns each within 1 of 255, premultiplied, of the one before it, at least a third of the width; the three labels show their part by `ImageRectOffset` and `ImageRectSize`, side by side by a horizontal `UIListLayout`: the ends `SizeConstraint` RelativeYY, the middle a `UIFlexItem` that fills (`ScaleType` Slice doesn't scale the height, as Task 3 measured). The ends don't shrink and would reach past a fill narrower than both, inside the track, so what holds the three, `Art`, cuts them: a Frame with `ClipsDescendants`, or a CanvasGroup when the element or something above it is tilted, because a Frame doesn't cut then. `Art` has the picture's box, larger than the fill by what the slant puts outside it, in Scale of the fill: right at the width the page draws, and nothing at 0 %. The percentage in the remark is both ends / `Art`'s width in a full track, rounded up. The comparison with the earlier picture moves from `cutArt` to `cutAll` and runs on the finished picture: whitened, bled, cut to its tile.
- [x] **Step 4:** Run. Expected: PASS. Commit `feat(htmlui): tinted, tiled and sliced pictures`.

### Task 13: Upload, once

**Files:** Create `server/lib/assets/image-upload.mjs`; modify `server/server.mjs` (`opAssetUpload`, `opAssetImport`, `opAnimPublish` and `ui_convert` use it; today's error texts and `cloudImportCreds` stay), `index.mjs`, `art.mjs` (`toUpload` goes); test `test/assets/image-upload.test.mjs`, `index.test.mjs`

**Interfaces:**
- Produces: `openUploader({ configured, send }): Promise<Uploader | { problem: object }>`, `Uploader = { owner: { type: "Group" | "User", id: string }, upload(file: { filePath, displayName, description?, assetType?, bytes? }, onStarted?: (operationId: string) => void): Promise<{ assetId, assetType, owner }>, resume(operationId: string): Promise<{ assetId }>, imageOf(decalId: string): Promise<string | null> }`
- `<page folder>/roblox/images.json`: `{ "<sha256>": { "<Group|User>:<id>": { "operation"?: string, "decal"?: string, "image"?: string } } }`

- [x] **Step 1: Failing tests**, with the fake Roblox of `open-cloud-owner.test.mjs`:
  - `asset upload`, `asset import` and `animation publish` answer as before (their tests pass unchanged)
  - `apply` with missing pictures and no `upload` → refused: names, count, owner, `ask the user, then pass upload: true`
  - `upload: true` uploads only pictures whose hash is in `plan.json`, saves the operation's id right after the upload is accepted, then the decal id, then the image id
  - `a second apply uploads nothing`; `another owner uploads again`
  - `the image id isn't there yet`: the answer says so, builds nothing; the next call asks for the id again and uploads nothing
  - `the second of three uploads gets HTTP 429`: the first stays saved, the answer names what is left; the next call uploads two
  - `the second one's poll times out`: the next call polls the saved operation and uploads only the third; it uploads the second again only when that operation failed
  - `the page changed after the plan`: a new picture → nothing uploaded, `the page changed since the plan: run it without apply and show the user the new art sheet`
  - `no Open Cloud key` → the text `asset upload` gives
- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implement. Pictures go one by one, named `<Name> <picture>`. Known pictures of an earlier run come from `art/`, so a render one level off keeps its hash.
- [x] **Step 4:** Run the whole suite. Expected: 0 fail. Commit `feat(ui): ui convert uploads each picture once per owner`.

---

## Part C: pictures in Studio

### Task 14: The plugin takes a GUI's picture at a given size

**Files:** Create `plugin/src/picture.lua`; modify `plugin/build.mjs` (`PARTS`, after `view`), `plugin/GaxiaRbxTools.lua` (built), `plugin/test/run.mjs` (a `picture` chunk), `server/lib/broker/effects.mjs` (`ui_picture: READ`); test `plugin/test/picture.test.luau` (new), `plugin-contract.test.mjs` (the `Destroy()` list: `picture.lua`: its own copy)

**Interfaces:**
- Produces: `ui_picture { paths: string[], width, height, backdrop: "#RRGGBB", x, y, max_width?, max_height? }` → `{ ok, format, frames: [one], x, y, width, height, scale, images: { total } }`, one tile a call, nothing kept between calls. `scale` is picture px per GUI px. Errors: `CAPTURE_IN_PLAY`, `VIEW_NOT_READY`, `IMAGES_NOT_LOADED` (with `failed: [{ path, image }]`), `TILE_TOO_BIG`, `CAPTURE_FAILED`.

- [x] **Step 1: Failing Luau tests** of the pure parts: `pictureTile(width, height, view, x, y, limits)` → the tile's size, never past the page or the view, nor wider than 2048 picture px (the older capture route shrinks wider ones without saying so).
- [x] **Step 2:** Run `node plugin/test/run.mjs`. Expected: FAIL, no such function.
- [x] **Step 3: Implement `handlers.ui_picture`:**
  1. Refuse in a play test, or when `ViewportSize.X <= 1` or no `RenderStepped` comes within 1 s.
  2. Take away a leftover `GaxiaRbxPicture`. Make one ScreenGui of that name (`Archivable` false, `ScreenInsets` None, the highest `DisplayOrder`, `ZIndexBehavior` Sibling): a cover of the whole view in the backdrop's colour, over it a clipping frame `width` x `height` at `-x,-y` with a copy of each GUI's children, one frame per GUI in `DisplayOrder`, not visible when that GUI's `Enabled` is false. It goes to StarterGui: a plugin's picture leaves CoreGui out. When `StarterGui.ShowDevelopmentGui` is false, turn it on for the shot. No recording.
  3. Wait until sizes stand still (as `virtualViews`), and up to 15 s until every ImageLabel and ImageButton with an `Image` has `IsLoaded`.
  4. Hide the plugin's island as `legacyFrame` does. Take a 16 px capture to learn `source_width`, so `scale` = `source_width` / the `AbsoluteSize.X` of that ScreenGui (`ViewportSize` leaves out a phone's notch and the picture doesn't, as Task 3 measured); then the tile's region times `scale`, with `max_width` at least that wide. An answer that is `fitted`, or narrower than the region asked for → `TILE_TOO_BIG`.
  5. On every way out, destroy the copy and put the island and `ShowDevelopmentGui` back.
- [x] **Step 4:** `node plugin/build.mjs`, then all of CLAUDE.md's plugin checks and the server's plugin and effects tests. Expected: PASS, locals peak still at most 196.
- [x] **Step 5: In Studio,** with a scratch copy of the plugin as in Task 11: a 1280x720 and a 750x369 picture of a made-up GUI; one with a wrong image id → `IMAGES_NOT_LOADED`; one with `ShowDevelopmentGui` off; StarterGui and the undo history are the same before and after.
- [x] **Step 6:** Commit `feat(plugin): ui_picture`.

### Task 15: Page beside Studio in every answer

**Files:** Create `compare.mjs`; modify `index.mjs`, `viewport-capture.mjs` (`requestFrames(send, payload, { command = "capture_viewport", timeoutMs = CAPTURE_TIMEOUT_MS } = {})`), `server.mjs` (the answer's images); test `test/htmlui/compare.test.mjs`, `index.test.mjs`

**Interfaces:**
- Produces: `studioTiles(send, { paths, width, height, backdrop }): Promise<{ tiles: { x, y, width, height, png: Buffer }[] } | { problem: string }>`; `drawCompare(page, { file, kind, tiles, width, height, backdrop }): Promise<Buffer>`, page above, Studio below, each labelled

- [x] **Step 1: Failing tests**
  - `a page larger than the view is taken in tiles and joined without a seam`: a fake Studio that returns crops of a known picture at scale 1.024 → the joined half equals the picture within 8 of 255 per channel on average
  - `TILE_TOO_BIG halves the tile and goes on`
  - `the page half shows no mock and the same backdrop`, freshly loaded, tilts as designed
  - `apply` writes `compare-phone.png` and, with a desktop page, `compare-desktop.png`, returns both as images after the JSON text, and says `look at both before you call it a match`; without a desktop page `desktop not proven`
  - `a panel the page hides isn't in the pictures`, and the answer names it: `closed on the page: show it there to check it`
  - `no picture`: play test, Studio not drawing, an image not loaded, an older plugin (`unknown command`) → `ok: true`, `pictures: null`, `picture_problem` with what to do, `don't call it a match`
  - after the build, `ui_lint` runs on all seven screens; its issues are in `lint` (10, then `more_lint`), without `screen_insets`, which the converter's own top-bar check covers
- [x] **Step 2:** Run. Expected: FAIL.
- [x] **Step 3:** Implement. 60 s a tile, 60 s for `ui_lint`. Backdrop `#5B8C5A`.
- [x] **Step 4:** Run the whole suite. Expected: 0 fail. Commit `feat(ui): ui convert shows the page beside Studio`.

---

## Part D: proof on real pages, skills

### Task 16: The owner's pair again, without the pink edge

- [x] **Step 1:** Plan the proof pair with the action. Compare with the proof: list every difference in instances, pictures and `listed`, and explain each.
- [ ] **Step 2: STOP.** Show the owner the art sheet and ask for the upload: how many pictures, to which account, and why again (all 15 changed under their clear pixels; tinting may lower the count).
- [ ] **Step 3:** After the yes: `apply` with `upload`, look at both compare pictures at 100 % and at the 7 pictures' edges at 400 %. Expected: no pixel that passes Task 1's pink test; mean difference against the page no worse than the proof's 16.9 (phone) and 14.0 (desktop).
- [ ] **Step 4:** Fresh `roblox-visual-reviewer` with both pictures. Fix what it finds with a failing test first.

### Task 17: Markup, floors and the convert step in the skills; the example converted

**Files:** Modify `skills/mocking-up-game-ui/` (`SKILL.md`, `html-recipes.md`, `css-to-roblox.md`, `example/`, new `converting.md`), `skills/ui-design/SKILL.md`, `skills/ui-handbook/SKILL.md`, `skills/studio-tools/SKILL.md`, `skills/orchestrator/references/tools.md`, `agents/roblox-ui.md`, `README.md`, `README.th.md`, `CLAUDE.md`, `skills/roblox-dev/LESSONS.md:592`; test `test/skills/mockup-example.test.mjs` (new)

- [x] **Step 1: Failing test** `the skill's example converts`: `example/lobby-phone.html` + `lobby.html` → 0 errors, no unmeasured font, no text under 17 px or button under 52 px on the phone page, nothing reported on the seven screens, and `listed` equals the list written in `converting.md`. Run it. Expected: FAIL, no such page.
- [x] **Step 2:** Draw `example/lobby-phone.html` (844x390, its own layout, the phone frame's CSS in `style.css`), put the markup on both pages, make `index.html` show both unscaled. Take the lean off the two elements that mix `skewX` and `rotate`. Run the test. Expected: PASS.
- [x] **Step 3: STOP.** Show the owner the phone page (a new look in the public example) and the art sheet; ask for their yes to both, upload included. Then convert it, and commit `example/roblox/` (`art/`, `art-sheet.png`, both compare pictures) without `images.json`: ids belong to one owner.
- [x] **Step 4: The skills**, wording by these decisions:
  - `mocking-up-game-ui/SKILL.md`: pages carry the five `data-*` attributes; phone page 17 px text and 52 px buttons (a 1280x720-only page keeps 28 and 88); after the yes comes `ui convert`: plan → show the art sheet → yes → `apply` → look at both pictures → wire by `data-ui` names.
  - `converting.md` is playbook, guide and pitfalls: what becomes native, picture or impossible; the answer's fields; fonts; converting again; pitfalls as symptom → cause → fix, from what this work met: a pink or dark edge around a picture; a font that isn't on the PC; `skewX` with `rotate`; stripes that stretch; text too small on the small phone; "already exists"; no picture because Studio isn't drawing.
  - `html-recipes.md`: the phone frame's code really is in `example/style.css`; Roblox's grey buttons get `data-mock`; keep `skewX` and `rotate` apart; line 3's claim is true again or goes.
  - `css-to-roblox.md`: several strokes, soft and hard shadows, text shadows, 20 gradient stops, tiles and tint are native or automatic; letter sizes run 0.99 to 1.5 by font; only backdrop blur, blend modes and 3D stay out.
  - `ui-design/SKILL.md` and `agents/roblox-ui.md`: an approved page with markup goes through `ui convert`, before kit and StyleSheet. Its exceptions to the house rules, each where the rule stands: look on the instances; Scale and Offset in one value; `DeviceSafeInsets`, so `ui lint`'s `screen_insets` is expected there; anchors at the nearest edge; scripts outside the GUI.
  - The four tool tables, `CLAUDE.md`'s "Where things are" and its line on `mocking-up-game-ui`.
- [ ] **Step 5:** Run the whole suite and `node plugin/test/skill-examples.mjs --defs …`. Expected: 0 fail. Commit `feat(skills): mockups convert with ui convert; the example has a phone page`.

### Task 18: Three more real mockups, review, PR

- [ ] **Step 1:** Take three of the owner's approved mockups from different projects, one with Thai text, copied to the scratch folder with markup added there. **STOP:** name them to the owner, with the number of pictures each, and ask for the uploads.
- [ ] **Step 2:** Convert each in the test place. Look at both compare pictures, then a fresh `roblox-visual-reviewer`. A fault is fixed with a failing test on a made-up page. One undo takes a convert back.
- [ ] **Step 3: STOP.** Show the owner the pictures of all three: "is it the same screen?"
- [ ] **Step 4:** Whole suite on Windows, all plugin checks, `claude plugin validate .claude-plugin/plugin.json`. Expected: 0 fail.
- [ ] **Step 5:** Fresh reviewer over the whole branch from 9f27b6f; Critical and Important fixed with a failing test first.
- [ ] **Step 6:** Remove the test GUIs from the test place. Push `feat/ui-convert` and open **one** PR with the example's comparison and the numbers (time against the hand build: 9 s to 4 min). It is not merged without the owner's word.

## Not in this plan

The spec's "Not in this version" list; a `ui export` of a converted GUI to a StyleSheet (untested); merging hand edits; editing the release version (the next release bumps it, because the plugin has a new command).
