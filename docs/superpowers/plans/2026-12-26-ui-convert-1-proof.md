# `ui convert` 1: the proof Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn one approved phone + desktop mockup pair into a ScreenGui, with its art, in an empty Studio window, so the owner can judge "is it the same screen?" before the rest is built.

**Architecture:** Headless Chrome reads both pages with every tilt taken off, so all boxes are upright. Where Roblox can't draw something, a PNG is cut from the page. The converter matches elements by `data-ui` and writes one tree, printed as a classic `ui build` spec. A script runs it all and calls today's tools (`asset upload`, `ui build`) as an MCP client. The modules are the real ones that steps 2-5 extend.

**Tech Stack:** Node 22+ (`node:test`, built-in WebSocket), headless Chrome over CDP, `@modelcontextprotocol/sdk` (already a dependency). No new npm package.

**Spec:** docs/superpowers/specs/2026-12-26-ui-convert-design.md. This plan is its "Order of work" step 1.

## Left for later

Steps 2-5 of the spec get a plan of their own **after** the owner has judged the proof, because the verdict can change them. No tool action, plugin change or skill change here. Also left out, because the proof pair doesn't use them: a phone page without a desktop page, scrolling, gradients on text and stacked headlines, faces other than the measured ones, white shapes tinted with `ImageColor3`, tiled patterns. If a page needs one of these, the converter lists it by element name.

## Global Constraints

- Code to port: gaxia-crew `origin/main` a1ad244, read with `git -C C:/dev/gaxia-crew-work/gaxia-crew show origin/main:<path>`. Read only; never change that repo. The owner agreed on 2026-12-26 that the part used here becomes public under this repo's MIT licence.
- Port only what a task names. Drop Crew's names, plan and ruling numbers, and anything about its product from comments and tests.
- This repo is public: the owner's mockups, their pictures and their game's name never enter it, commit messages included. Tests use made-up pages. The proof's files live outside the repo.
- Phone screen: the `.safe` box, 750x369. Desktop screen: `.safe`, else `.stage`, 1280x720. Only what is inside it is converted; something drawn outside it that isn't mock is listed. The stage's own background is never built.
- Same shape = width/height within 3 %. Smallest size of a block = 640/750 of its phone-page size. Art: 3x, at most 1024 px a side.
- One browser at a time, always closed, also after an error. Browser tests skip when there is no Chrome.
- Nothing is dropped silently: every drawn element ends up in the tree, in a picture, or in `listed`.
- `npm ci` in `server/` once before the first `npm test` in this worktree.
- Commit on `feat/ui-convert` after each task, by path. No push, PR, release or deploy in this plan. Uploading waits for the owner's OK (Task 7).

## Review Focus

1. A desktop page that enlarges its UI with `transform: scale(1.55)`: letters, strokes, corners and shadows must grow with the boxes. Computed styles don't include the scale. (Tasks 2, 3)
2. A tilted card: what is inside must sit where the page shows it, and nothing may be tilted or faded twice, in the tree or in a picture. (Tasks 2, 5, 6)
3. A hidden element (`visibility: hidden`, `display: none`): it must not appear in the GUI or in a picture. (Tasks 5, 6)
4. A second run draws the same picture with a few pixels one level off (measured: 82 bytes of 2.8 million): it must not count as a new image to upload. (Task 5)
5. Something drawn that fits no rule (a `::before`, an element only on the desktop page): it must be named in the answer. (Task 6)

## Files

| File | Holds |
|---|---|
| `server/lib/htmlui/browser.mjs` | find, start and close Chrome; one page over CDP |
| `server/lib/htmlui/read.mjs` | the in-page reader and `readPage` |
| `server/lib/htmlui/fonts.mjs` | Roblox's families, and the measured letter sizes |
| `server/lib/htmlui/styles.mjs` | one element's CSS → props, helpers, text, or "needs art" |
| `server/lib/htmlui/fit.mjs` | two boxes → Size, Position, AnchorPoint, aspect, smallest size |
| `server/lib/htmlui/art.mjs` | which elements become one picture; cutting; comparing two pictures |
| `server/lib/htmlui/convert.mjs` | two snapshots + pictures → tree and `listed` |
| `server/lib/htmlui/spec.mjs` | tree check, tree → `ui build` spec |
| `server/ui-convert-proof.mjs` | runs it from the command line; deleted when the action exists |
| `server/test/htmlui/*.test.mjs`, `server/test/fixtures/htmlui/` | tests, made-up pages, small family files |

---

### Task 1: Measure what the docs don't say

**Files:** Create `docs/superpowers/notes/2026-12-26-ui-convert-measurements.md`

The API docs don't say what a shadow's Scale is relative to, and Tasks 3, 4 and 6 depend on the answers.

- [ ] **Step 1:** In a new empty Baseplate that no other session uses (`studio list`, `studio who`), build test frames of 200x50 px with `ui build` and take `view screenshot`. Check that `window_title` is this window: a hidden Studio can return another window's picture. Read the pixels and write down:
  1. `UIShadow` with `Offset` `[0.1, 0, 0, 0]`, then `[0, 0, 0.1, 0]`; `BlurRadius` `[0.1, 0]`; `Spread` `[0.1, 0, 0.1, 0]`: relative to width, height or the shorter side?
  2. Three `UIShadow`s with different `ZIndex`: which is on top? Does a hard one show through a half-transparent parent?
  3. A 3 px `Inner` stroke with an inset shadow of Offset y 2, then y 5: is the 2 px highlight visible below the stroke? (Chrome draws it at y 3-5.)
  4. `TextScaled` Fredoka One in a box 24 px high (20 px x 1.197), with a Contextual `ScaledSize` stroke: letter height against 20 px in Chrome, and how much wider than the text the box must be before the letters stop shrinking.
  5. A box with `UISizeConstraint.MinSize` and `UIAspectRatioConstraint` in a 640x360 parent: does it match `predict` in Task 4?
- [ ] **Step 2:** Undo the test frames. If `UIShadow` doesn't draw at all, shadows become art; say so to the owner in the report.
- [ ] **Step 3:** Commit `docs(htmlui): how UIShadow, strokes and TextScaled measure`.

### Task 2: Read a page in Chrome

**Files:**
- Create: `server/lib/htmlui/browser.mjs` (port `site/test/browser.mjs`), `server/lib/htmlui/read.mjs` (port `server/advui/vanilla/extract.mjs` without `mergePasses` and the seven sizes)
- Create: `server/test/fixtures/htmlui/phone.html`, `desktop.html`, `no-names.html`
- Test: `server/test/htmlui/read.test.mjs`

**Interfaces:**
- Produces: `findBrowser(): string | null` (env `CHROME` first, then the places `skills/mocking-up-game-ui/scripts/render.py` looks); `withBrowser(fn: (browser) => Promise<T>): Promise<T>` (closes in `finally`); `browser.newPage({ width, height, scale }): Promise<Page>` with `goto`, `eval`, `send`, `close`.
- Produces: `readPage(page, file: string, kind: "phone" | "desktop"): Promise<Snapshot>`, `Snapshot = { kind, screen: Box, nodes: Node[], outside: string[], errors: string[] }`, `Box = [x, y, w, h]`. A `Node` is Crew's SNode plus `zoom: number` (the scale from its own and its ancestors' transforms), `ui: string | null`, `button`, `live`, `mock: boolean`. `box` and `textBox` are upright and relative to `screen`; `rotation` is the element's **own** tilt. The page keeps `data-node="<i>"` on every element read, and stays upright, so Task 5 can find and cut them.
- `STYLE_PROPS` also gets `mask-image`, `-webkit-mask-image`, `background-clip`, `-webkit-text-fill-color`, `backdrop-filter`, `paint-order`.

- [ ] **Step 1: Write the fixtures.** A made-up shop HUD, the same `data-ui` names on both pages, inside `.stage > .safe`. Font: Fredoka One, weight 400, everywhere. Every SVG paints up to the edges of its box:
  - `Coins`: a 120x40 pill at 12,8 with an SVG icon and a `data-live` text `1,200`
  - `Play`: `data-button`, border, outline, `box-shadow: 0 6px 0`
  - `Card`: 64x96, `rotate(-4deg)`, holding `CardText` (`+21`), a 24x24 SVG, two `<img>`s with the same data URI, one at `opacity: .7`, a 2 px padded flex row of nine cells, and a `visibility: hidden` text
  - `Stamp`: two lines (`BLUE<br>+33`), `rotate(-7deg)`
  - `Badge`: `clip-path`, fill `#D64146`, own text `SALE`
  - `Paper`: an SVG with `opacity: .7` and `drop-shadow(0 3px 0 #000)`
  - `Rail`: a 0-height wrapper, `border: 3px`, `inset 0 2px 0` on the bar inside
  - `Masked`: `mask-image`; `Dotted`: a drawn `::before`

  The desktop page puts each in `transform: scale(1.55)` and adds a `Key` element. Both have a `.bg2` with a child.
- [ ] **Step 2: Write the failing tests**

```js
const by = (s, name) => s.nodes.find((n) => n.ui === name);
test("boxes are relative to the screen, phone 750x369 and desktop 1280x720", { skip }, () => {
  assert.deepEqual(phone.screen.slice(2), [750, 369]);
  assert.deepEqual(desktop.screen.slice(2), [1280, 720]);
  assert.deepEqual(by(phone, "Coins").box, [12, 8, 120, 40]);
});
test("a scaled wrapper's elements carry the scale", { skip }, () => {
  assert.equal(by(phone, "Coins").zoom, 1);
  assert.equal(by(desktop, "Coins").zoom, 1.55);
  assert.deepEqual(by(desktop, "Coins").box.slice(2), [186, 62]);
});
test("a tilted element and what is in it read upright; only it carries the tilt", { skip }, () => {
  assert.deepEqual([by(phone, "Card").rotation, by(phone, "CardText").rotation], [-4, 0]);
  assert.deepEqual(by(phone, "Card").box.slice(2), [64, 96]);
  assert.deepEqual(svgIn(phone, "Card").box.slice(2), [24, 24]);
  assert.ok(by(phone, "Stamp").textBox[3] <= by(phone, "Stamp").box[3]);
});
test("tilted around a corner, the centre stays where the page drew it", { skip }, …); // 80x40 at 100,100, rotate(30deg), origin 0 0: centre 124.64, 137.32
test("bg2 and what is in it is mock", { skip }, () => assert.equal(phone.nodes.filter((n) => n.mock).length, 2));
test("mask and gradient-text styles are read", { skip }, () => assert.notEqual(by(phone, "Masked").style["mask-image"], "none"));
test("a web address is refused before Chrome starts", async () => {
  await assert.rejects(readPage(null, "https://example.com/a.html", "phone"), /local file/);
});
test("a page with no data-ui says so and lists its top elements", { skip }, async () => {
  assert.match((await readPage(page, noNames, "phone")).errors[0], /no data-ui.*coins, play/s);
});
```

- [ ] **Step 3:** Run `cd server && node --test test/htmlui/read.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 4: Implement.** Wait for `document.fonts.ready` and all images. Then take the tilts off before measuring (tried on the proof pair on 2026-12-26, works): for each element whose 2x2 transform M (the CSS `rotate` and `scale` properties folded in, then set to `none`) has the angle a, not 0, set `transform` to R(-a)·M, with the translation changed so that its centre stays put: with d = centre − transform-origin, add M·d − R(-a)·M·d. `mock` is `data-mock` or a class `bg2 label notch safe-line homebar`, and everything inside one.
- [ ] **Step 5:** Run it again. Expected: PASS, and no Chrome process left behind.
- [ ] **Step 6:** Commit `feat(htmlui): read a mockup page in headless Chrome`.

### Task 3: One element's look

**Files:**
- Create: `server/lib/htmlui/styles.mjs` (port `vanilla/styles.mjs`), `fonts.mjs` (new; its size table from `font-shift.gen.mjs`)
- Create: `server/test/fixtures/htmlui/families/` (three small family files, so the test needs no Studio)
- Test: `server/test/htmlui/styles.test.mjs`, `fonts.test.mjs`

**Interfaces:**
- Consumes: `Node` (Task 2), the measurements (Task 1).
- Produces: `styleNode(node: Node, { families, kids: number }): { props, helpers: {class, props}[], text: TextSpec | null, art: string | null, listed: string[], errors: string[] }`. `art` is the reason Roblox can't draw it (`"svg"`, `"clip-path"`, `"skew"`, `"mask"`, `"pattern"`, `"radial"`, `"filter"`, `"image"` for an `<img>` or a `url()` background), else null. Values keep Crew's tagged form, plus `{ font: { family, weight, style } }`.
- Produces: `styleAll(snapshot, families): Map<number, Styled>` (`Styled` = what `styleNode` returns, by node index).
- Produces: `TextSpec = { text, box: Box, lines: number, lineHeight: number, size: number, face, align: "Left" | "Center" | "Right", color, stroke: { color, thickness } | null }`: `box` is the reader's `textBox`, `size` and `lineHeight` page px including zoom.
- Produces: `loadFamilies(dir?): Families` (default: `content/fonts/families/*.json` of the newest installed Studio); `faceFor(families, cssFamily, weight, italic): { face, note?: string } | { error: string }`; `letterSize(face, cssPx): number` (the TextSize that draws the page's letters); `shiftFor(face): number` (em, centred text).

- [ ] **Step 1: Write the failing tests** (`el({...})` makes a node with a 100x40 box)

```js
test("every px grows with zoom", () => {
  const s = styleNode(el({ zoom: 1.5, radius: "8px" }), ctx);
  assert.deepEqual(helper(s, "UICorner").CornerRadius, { udim: [0.3, 0] }); // 12 of the shorter side, 40
});
test("border and outline are two strokes, inner and outer", () => {
  const [rim, ink] = helpers(styleNode(el({ border: "3px solid #8CC4FF", outline: "4px solid #0A1030" }), ctx), "UIStroke");
  assert.deepEqual([rim.BorderStrokePosition, rim.Thickness], [{ enum: "Enum.BorderStrokePosition.Inner" }, 0.075]);
  assert.deepEqual([ink.BorderStrokePosition, ink.Thickness], [{ enum: "Enum.BorderStrokePosition.Outer" }, 0.1]);
  assert.deepEqual(rim.StrokeSizingMode, { enum: "Enum.StrokeSizingMode.ScaledSize" });
});
test("each box-shadow is a UIShadow, the first one drawn on top", …); // hard "0 6px 0", glow "0 0 16px 4px" at alpha .5, inset: Color, Transparency, Inset, and Offset, BlurRadius and Spread in the bases of Task 1
test("an x offset uses its own base, not the y one", …);              // "10px 0 0" on the 100x40 box
test("an inset shadow starts inside the border", …);                  // border 3px + inset 0 2px 0: Offset y is 5 px
test("padding is never a UIPadding", () => assert.equal(helper(styleNode(el({ padding: "2px" }), { ...ctx, kids: 9 }), "UIPadding"), undefined));
test("svg, clip-path, skew, mask, repeating and radial gradients, drop-shadow and img name their reason in art", …); // one case each
test("backdrop-filter, blend modes, 3D transforms, gradient text and a drawn ::before are listed by element name", …);
test("the text outline is half the CSS width when paint-order puts the stroke first", …); // 4px → thickness 2
test("faceFor: the exact face, the nearest weight with a note, an unknown family with the closest name", () => {
  assert.deepEqual(faceFor(F, "Montserrat", 900, true).face, { family: "rbxasset://fonts/families/Montserrat.json", weight: "Heavy", style: "Italic" });
  assert.match(faceFor(F, "Fredoka One", 700, false).note, /has no weight 700.*font-weight: 400/);
  assert.match(faceFor(F, "Fredoka", 700, false).error, /Fredoka One/);
});
test("letterSize: 20px of Fredoka One is 23.94; an unmeasured face is listed", …);
```

  The cases written as `…` assert exactly what their title and comment say. Port Crew's `advui-vanilla-styles` cases for fill, alpha, corners, linear gradients, clipping and text alignment too, changed to one page and to Scale.
- [ ] **Step 2:** Run `node --test test/htmlui/styles.test.mjs test/htmlui/fonts.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Stroke and corner sizes are Scale of the element's shorter side; a text's stroke is Scale of its text size. The size table is keyed `"<family>|<weight>|<style>"`. An element with `art` gets no fill, corner, stroke or shadow of its own: they are in the picture. Its own `opacity` is never in the picture and stays in `props` for Task 6.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(htmlui): rims, shadows, gradients and fonts as Roblox instances`.

### Task 4: One box for every screen

**Files:** Create `server/lib/htmlui/fit.mjs`; Test `server/test/htmlui/fit.test.mjs`

**Interfaces:**
- Produces: `fitBlock(phone: Placed, desktop: Placed): Fit`, `Placed = { box: Box, parent: [w, h] }`, box relative to that parent; `Fit = { Size, Position: [xs, xo, ys, yo], AnchorPoint: [x, y], aspect: number | null, min: [w, h] | null, block: boolean }`.
- Produces: `fitInside(box: Box, parentBox: Box): Fit` (Scale only, anchor 0.5,0.5 so that a tilt turns around the centre); `predict(fit, [w, h]): Box`; `drawnBox(node, nodes): Box` (its own box, or the union of what it holds when its own has no area).

- [ ] **Step 1: Write the failing tests**

```js
const at = (box, parent) => ({ box, parent });
const dash = fitBlock(at([676, 281, 66, 66], [750, 369]), at([1153.7, 573.7, 102.3, 102.3], [1280, 720]));
test("a block passes through both pages, pinned to its corner", () => {
  assert.deepEqual(dash, { Size: [0.068, 15, 0.102981, 28], Position: [0.969333, 15, 0.937669, 1], AnchorPoint: [1, 1], aspect: 1, min: [56.3, 56.3], block: true });
  near(predict(dash, [750, 369]), [676, 281, 66, 66], 0.5);
  near(predict(dash, [1280, 720]), [1153.7, 573.7, 102.3, 102.3], 0.5);
  near(predict(dash, [640, 360]), [576.9, 280, 58.5, 58.5], 0.1);
});
test("a bar that changes shape follows both pages and is no block", () => {
  const bar = fitBlock(at([4, 285, 742, 80], [750, 369]), at([6, 594, 1268, 120], [1280, 720]));
  assert.deepEqual([bar.block, bar.aspect, bar.min, bar.AnchorPoint], [false, null, null, [0.5, 1]]);
  near(predict(bar, [640, 360]), [3.6, 277.1, 632.9, 79], 0.1);
});
test("a wrapper with no height takes the box around its children", () => {
  // wrapper [476, 3, 274, 0] holding [476, 3, 274, 12] and [478, 10, 64, 96]
  assert.deepEqual(drawnBox(nodes[0], nodes), [476, 3, 274, 103]);
});
```

- [ ] **Step 2:** Run `node --test test/htmlui/fit.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Anchor per axis from the phone page: the centre in the first 40 % is 0, in the last 40 % is 1, else 0.5. Per axis, with parents P and D: `offset = round(p - (d - p) / (D - P) * P)`, `scale = (p - offset) / P`, 6 decimals; the same for the anchored point. When P = D: offset 0. `aspect` has 4 decimals, `min` 1. `predict` applies `min`, then the aspect ratio fitted inside.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(htmlui): one size and position through both pages`.

### Task 5: Cut the art

**Files:** Create `server/lib/htmlui/art.mjs`; Test `server/test/htmlui/art.test.mjs`

**Interfaces:**
- Consumes: `Snapshot` and its page as `readPage` left it, `styleNode(...).art`.
- Produces: `artGroups(snapshot, styled: Map<number, Styled>): ArtGroup[]`, `ArtGroup = { name: string, root: number, whole: boolean, file: string | null }`. `whole`: the element and all inside it are one picture, because nothing inside has text, `data-button`, `data-live` or `data-ui`; otherwise only the element's own drawing is. `file` is set only for an `<img>` alone in its group: its own bytes are used, nothing is cut. A `url()` background is always cut, because fill and clip belong to it. Mock elements are never in a group. An unnamed root is named after its nearest named ancestor (`Coins_Icon`).
- Produces: `cutArt(page, group, { keep?: Buffer }): Promise<Cut>`, `Cut = { png: Buffer, outset: [l, t, r, b], scale: number, kept: boolean }`. `outset` is in page px: how far the picture reaches past the element's upright box (negative when it is smaller).
- Produces: `sameImage(page, a: Buffer, b: Buffer): Promise<boolean>` (same size, and no channel more than 1 of 255 apart); `cutAll(page, groups, keep: Map<string, Buffer>): Promise<{ pictures: { name, png }[], art: Map<number, { picture: string, outset, whole }> }>`, where groups with the same picture share one.

- [ ] **Step 1: Write the failing tests**

```js
test("an icon with no text inside is one picture; a shape around text is the shape alone; an img is its file", { skip }, () => {
  assert.deepEqual(pick("Coins_Icon"), { whole: true, file: null });
  assert.deepEqual(pick("Badge"), { whole: false, file: null });
  assert.match(pick("Card_Img").file, /^data:image\/png/);
});
test("the picture has only that shape, on transparent, at 3x", { skip }, async () => {
  const badge = await cutArt(page, group("Badge"));
  const px = await pixels(page, badge.png);
  assert.equal(px.alpha(0, 0), 0);                                    // clipped corner
  assert.deepEqual(await px.colours(), ["#D64146"]);                  // opaque pixels: no letters on it
  assert.deepEqual([badge.scale, badge.outset], [3, [0, 0, 0, 0]]);
});
test("neither its own fade nor a parent's tilt and fade is in the picture", { skip }, …); // Paper: alpha 255; Card's icon: 72x72 px, alpha 255
test("a shadow reaches past the box and the outset says how far", { skip }, …);        // Paper's drop-shadow 0 3px 0: outset [0, 0, 0, 3]
test("a hidden element inside a whole picture stays hidden", { skip }, …);
test("a side over 1024 px lowers the scale", { skip }, …);                             // 600 px wide: scale 1024/600
test("two images with the same bytes are one picture", { skip }, …);                   // Card's two imgs
test("one level off is the same picture, two levels is not", { skip }, async () => {
  assert.equal(await sameImage(page, a, plus(a, 1)), true);
  assert.equal(await sameImage(page, a, plus(a, 2)), false);
  assert.equal((await cutArt(page, group("Badge"), { keep: plus(first, 1) })).kept, true); // and returns `keep`'s bytes
});
```

- [ ] **Step 2:** Run `node --test test/htmlui/art.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Tried on 2026-12-26 on the proof pair and on the mockup skill's example, works: a style sheet hides everything (`visibility: hidden !important`, pseudo-elements too); the group's elements that the reader found `shown` get `visibility: visible`; their ancestors lose `transform`'s tilt (already off), `opacity`, `filter`, `overflow`, `clip-path` and `mask`; the page background is transparent (`Emulation.setDefaultBackgroundColorOverride`); `Page.captureScreenshot` clips with a margin for shadows; then the transparent edges are trimmed. A root with its own text keeps its shape and loses the letters (`-webkit-text-fill-color`, `-webkit-text-stroke-color` and `text-shadow` off). The root's own opacity is set to 1; its filter stays. Draw twice and require `sameImage`; if they differ, wait 200 ms and try once more, then report the element as not steady. Put the page back afterwards.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(htmlui): cut icons and shapes out of the page as PNGs`.

### Task 6: Both pages into one tree

**Files:**
- Create: `server/lib/htmlui/convert.mjs`, `server/lib/htmlui/spec.mjs` (tree check ported from `advui/tree.mjs`, without `behave`, `opens` and tab pages; `UIShadow` and the `font` tag added)
- Test: `server/test/htmlui/convert.test.mjs`, `spec.test.mjs`

**Interfaces:**
- Consumes: everything above. The art comes from the phone page.
- Produces: `convertPages({ phone, desktop, families, art: Map<number, { picture, outset, whole }>, name }): { tree, listed: { element, what, todo }[], errors: string[] }`; tree node `{ key, name, class, props, children }`.
- Produces: `checkTree(tree): string[]`; `toBuildSpec(tree, images: Record<string, string>): object` (the `tree` argument of `ui build`; `images` maps a picture's name to `rbxassetid://…`).
- **Art is always a child:** the element keeps its own box, class and name, and gets an `ImageLabel` called `Art`, first in order, sized to the box plus the outset, with `Image: "art:<picture>"`. What is inside a `whole` picture is not built again.

- [ ] **Step 1: Write the failing tests**

```js
test("the screen: DeviceSafeInsets, a root of Scale 1,1, blocks named by data-ui in page order", { skip }, …);
test("data-button is an ImageButton with no image of its own; own text is a label inside", { skip }, () => {
  assert.equal(find(out, "Play").class, "ImageButton");
  const badge = find(out, "Badge");
  assert.deepEqual(badge.children.filter((c) => !c.class.startsWith("UI")).map((c) => c.name), ["Art", "Text"]);
  assert.equal(badge.children.find((c) => c.name === "Text").props.Text, "SALE");
});
test("nothing inside a whole picture is built", { skip }, () => assert.deepEqual(find(out, "Coins_Icon").children.map((c) => c.name), ["Art"]));
test("a tilted card carries its tilt once; what is in it keeps its place in the card", { skip }, () => {
  assert.equal(find(out, "Card").props.Rotation, -4);
  assert.equal(find(out, "CardText").props.Rotation ?? 0, 0);
  near(placeIn(out, "CardText", "Card"), relative(by(phone, "CardText").box, by(phone, "Card").box), 0.001);
});
test("both pages come back: every built element within 1.5 px at 750x369 and 1280x720", { skip }, …); // predict() down the tree against the snapshots; fails if any element with children has a UIPadding
test("text is TextScaled in a box as high as letterSize, not as the CSS line, centred on its line and moved by the face's shift", { skip }, …); // CardText 17px: 20.3 px high
test("two lines are two labels, one CSS line height apart", { skip }, …); // Stamp: Text_1 "BLUE", Text_2 "+33"
test("live text gets the free room beside it", { skip }, …); // Coins' text box reaches the pill's inner right edge
test("a hidden element with a name is built with Visible false, without one it is skipped", { skip }, …);
test("a fade is applied once: ImageTransparency on one picture, else a CanvasGroup", { skip }, …); // Paper and a faded <img>: Art.ImageTransparency 0.3; a faded element with text inside: GroupTransparency
test("nothing is lost: drawn elements = tree + pictures + listed", { skip }, () => {
  assert.deepEqual(drawn(phone).filter((n) => !covered(out, n)), []);
  assert.deepEqual(out.listed.map((l) => l.element), ["Dotted", "Key"]);
});
test("a drawn child of the screen with no name, or missing on the desktop page, is an error that says which", { skip }, …);
test("toBuildSpec: values the plugin reads", () => {
  const { props } = toBuildSpec(tiny, { Badge: "rbxassetid://1" }).children[0];
  assert.deepEqual([props.Size, props.TextXAlignment], [[1, 0, 1, 0], "Center"]); // no tags, enum item names only
  assert.deepEqual(props.FontFace, { family: "rbxasset://fonts/families/FredokaOne.json", weight: "Regular", style: "Normal" });
});
test("toBuildSpec: a missing image and a text starting with $ are errors", () => {
  assert.throws(() => toBuildSpec(tiny, {}), /no image for Badge/);
  assert.throws(() => toBuildSpec(withText("$5"), {}), /starts with \$/);
});
test("checkTree returns every problem at once", …); // unknown class, helper with children, duplicate key, bad udim2
```

- [ ] **Step 2:** Run `node --test test/htmlui/convert.test.mjs test/htmlui/spec.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Match elements by `data-ui`; the phone page decides what is inside a block. Children of the screen use `fitBlock`; children of a block use `fitInside`; children of an element that is no block are fitted by `fitBlock` against it when both pages name them. Every box goes through `drawnBox` first. An unnamed element is keyed by its nearest named ancestor plus its class or tag, numbered when repeated. A text's box is wider than its letters by what Task 1 measured. A `UITextSizeConstraint` of 100 goes on every label. Flex and grid children are placed by their measured boxes; no layout objects. `$` text gets a real fix in the plugin in step 4 of the spec.
- [ ] **Step 4:** Run again, then the whole suite: `npm test`. Expected: PASS, no other test changed.
- [ ] **Step 5:** Commit `feat(htmlui): a phone and a desktop page become one ui build spec`.

### Task 7: The proof in Studio, and the owner's look

**Files:**
- Create: `server/ui-convert-proof.mjs`
- Outside the repo: a copy of the pair with its images in the session's scratch folder, and everything the script writes

**The pair:** the owner's approved in-match HUD, option A, phone and desktop. It has cut-corner shapes with a grain, SVG tickets and an SVG icon, a drop shadow and an inner shadow, a tilted card and a tilted two-line stamp, outlined text, a button, and a page scaled by 1.55. The path is in the session, not here.

- [ ] **Step 1: The script.** `node server/ui-convert-proof.mjs <phone.html> <desktop.html> --name <Name> --out <folder>` writes `art/<picture>.png` (passing an older file as `keep`), `art-sheet.png`, `listed.json` and `tree.json`, and prints counts. `--upload --studio <id>` uploads only pictures with no id in `images.json` and stores each result's `image` (not `asset_id`: a Decal id doesn't show in an ImageLabel). `--build --studio <id>` writes `spec.json` and sends it to `ui build`. Both start `server/server.mjs` as an MCP client over stdio, so nobody retypes the spec, send `studio_target` on every call, and stop it afterwards. The child gets the whole environment (the SDK passes only a few variables by default, so the Open Cloud key would be missing) without `CLAUDE_CODE_SESSION_ID`: with it, the child would share this session, and its end would detach this session from Studio. The script is in `server/` because the SDK is installed there.
- [ ] **Step 2: Name the parts on the copy.** The pages are built by a script of their own, so the attributes go in there: `data-ui` on each of the three wrappers directly in `.safe` (score, orders, dash) and on the parts inside that matter, `data-button`, `data-live`, and `data-mock` on the thumbstick and Roblox's buttons. The desktop's key hint gets a `data-ui` too, so it is listed. Change Fredoka 700 to Fredoka One 400, because Roblox has no Fredoka. Touch nothing else. Render both and look at them beside the originals: only the letters may differ.
- [ ] **Step 3: Run the script.** Expected: no `errors`; about 15 different pictures; `listed` has only the key hint and things this plan leaves for later. Look at `art-sheet.png`: no picture has letters, a hidden part or a neighbour in it.
- [ ] **Step 4: STOP, ask the owner.** Show the art sheet, the number of images, and which account or group will own them. `--upload` only after a clear yes.
- [ ] **Step 5: Build** with `--build` in the empty Baseplate of Task 1. Expected: no `errors`. Then `ui lint screens=["all"]`, and keep its answer.
- [ ] **Step 6: Pictures.** With `script run`, put a copy of the root in a frame of exactly 750x369, then 1280x720, over a plain `#5B8C5A` backdrop, wait with `ContentProvider:PreloadAsync`, and take `view screenshot` with `region`. If the 3D view is smaller than the frame, take it in parts and join them. Check `window_title` again. Render the pages with the mock parts hidden on the same backdrop. Join page and Studio side by side as `compare-phone.png` and `compare-desktop.png`. Remove the copy.
- [ ] **Step 7: Look, then fix the converter, not the result.** Send both pictures to `gaxia-rbx-tools:roblox-visual-reviewer` with the page as the reference. A fault in the converter gets a failing test with a made-up page first, then the fix, then steps 3-6 again; a new picture needs the owner's yes again. At most three rounds; what is left is reported.
- [ ] **Step 8: The same screen by hand.** A `gaxia-rbx-tools:roblox-ui` agent gets the two pages of step 2 and the uploaded images, not our spec, and builds it in the same place under another name. Note its time and take the same two pictures.
- [ ] **Step 9: Checks and commit.** `npm test` passes; the game's name is nowhere in the branch's files or commit messages; no Chrome is left running. Commit `feat(htmlui): run the mockup converter from the command line`.
- [ ] **Step 10: STOP, the owner decides.** Send page beside Studio on both sizes, the hand-built one, both times, what was listed, and what `ui lint` said on the small phone. "Same screen": write the plan for steps 2-5. "Not close": stop and rethink the design, with what was learned. Undo the build when the owner has looked.
