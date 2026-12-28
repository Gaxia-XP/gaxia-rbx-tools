# HTML recipes for game UI mockups

The class names below are in `example/style.css` and `example/kit.js`: copy their code from there. Studs and the progress ring are described here only.

## Page
- Two pages per option or screen: the phone page, and a desktop page whose `.stage` is exactly 1280×720 with `overflow:hidden`. Every block is absolutely placed in px.
- **Phone frame** (a phone page at real size): `<html class="phone">`. The stage is then the whole 844×390 device, and the UI lives in its `.safe` box, 750×369, so its px are real screen px. `.safe-line`, `.notch` and `.homebar` draw the device. On a desktop page `.safe` is the whole stage.
  Draw Roblox's own top-left buttons as grey circles (`.rbx`, with `data-mock`): nothing goes under them, in the top left 164×58 px of `.safe`, on both pages. For Roblox, start a text or button at `left` 240 px or more, or `top` 65 px or more: a smaller phone brings it closer to them. One that stands far right or down on the desktop page needs more (`converting.md`). Render with `--size 844x390`; on the live page show the frame unscaled.
- **Block** (`.at`): one part of the UI, drawn once at its phone size and placed by `left` and `top`. The desktop page has the same block at another place, with `--k:1.4` for 1.4 times the size.
- All pages of a round share one CSS file and one JS file. Colours and radii are CSS variables in `:root`, so an option is a few overrides plus its own layout.
- `.bg2` is the backdrop image. `.label` is the caption: place it in an area with no UI, and look at it after every render.

## Markup
Five attributes tell `ui convert` (Roblox, `converting.md`) what each part is. Put the same ones on the phone and the desktop page.

| Attribute | On | In Roblox |
|---|---|---|
| `data-ui="CoinPill"` | every block that stands on its own, and every part that a script finds. Letters, digits and `_`, a letter first, at most 50, each name once a page | an instance of that name |
| `data-button` | what is tapped | an `ImageButton`. The box is what a finger hits: a small button gets a larger clear one around it (`.hit`) |
| `data-live` | the element that holds a text a script writes, a bar's fill, or a picture that a script swaps | stays its own instance, a text with the free room beside it |
| `data-gui="Shop"` | a window over the HUD, in place of `data-ui` | a ScreenGui of its own, so a script can open and close it. A name that nothing else at the top level has, nor the main GUI (`name` in `ui convert`) |
| `data-mock` | what isn't the UI: Roblox's buttons, a thumbstick, a HUD that is already built | not built. `.bg2`, `.label`, `.notch`, `.safe-line` and `.homebar` have no need of it |

Everything drawn at the top level of `.safe` needs a `data-ui`, a `data-gui` or `data-mock`. What belongs together (an icon and its badge, a bar and its tag) goes inside one named element.

## Text
- **Outlined text** (`.t`): `-webkit-text-stroke: 6px ink; paint-order: stroke fill;`. Without `paint-order` the stroke eats the letters.
- **Gradient headline** (`.g`): two stacked copies of the same text, an ink stroke layer (`.s`) and a gradient layer (`.f`, `background-clip:text`) on top. One element cannot do both: its stroke paints over its own gradient fill. Add `padding-right:.14em` so the italic overhang is not clipped. When a script changes it, both copies get `data-live`, and `.f` the `data-ui`; it becomes one label.
- **Hard shadow**: `filter: drop-shadow(0 5px 0 ink)` on the wrapper.

## Shapes
- **Slab** (`.slab`): fill + `border` (the inner rim, a lighter tint) + `outline` (ink) + `box-shadow: 0 7px 0 ink`. Colours come from `--bgc` and `--rimc` on the element.
- **Slanted bar** (`.sk`): `transform: skewX(-9deg)` on the bar, `skewX(9deg)` on its direct child (`.un`) so the content stays upright. Never `skewX` and `rotate` on one element: its text can't be set upright again. For both, `rotate` goes on a wrapper and `skewX` on the bar inside it.
- **Echo** (`.echo`): extra box-shadows, a coloured copy offset down-right with an ink ring around it.
- **Studs** (stud UI): raised rounded squares lit from the top left, never round dots. One SVG tile in a CSS variable over every plate: the recipe is in `ui-design/references/style-studs.md`.
- **Stripes** (`.stripes::before`): `repeating-linear-gradient` in a pseudo-element with the bar's radius. Vertical bands follow the bar's skew. One repeating layer an element: two on one can't tile in Roblox, and stretch.
- **Halftone** (`.ht`): `radial-gradient` dots, faded with `mask: linear-gradient(...)` from one corner.
- **Burst sticker** (`.burst`): `kit.js` stacks four copies of one `clip-path: polygon()` (ink, white ring, colour, halftone) and the icon on top.
- **Progress ring**: `conic-gradient(fill 0 62%, track 62% 100%)` on a circle behind a round button.

## Icons
`<i data-icon="shop" data-size="92" data-outer="#FFC93C">` is filled by `kit.js`: an SVG with the body path three times (optional coloured outer stroke, ink stroke, white fill) and ink detail lines on top. Add an icon by adding `{ body: "<closed path>", detail: line("<open path>", width) }` to `ICONS`. Draw icons yourself in a 48×48 box; emoji differ per platform.

## Rendering traps
- The web font loads from the network. `render.py` waits for it and renders twice; if both renders differ it tries again. A page that never settles prints `FAIL`.
- Headless windows are at least about 500 px wide: render small kit images on a larger transparent page and crop.
- An SVG `filter` or `clipPath` can vanish along straight runs in headless renders. Use a mask or a shifted copy of the shape.
- Asset URLs are relative to the HTML file. Keep the backdrop and images beside it, or the render shows a grey stage.
- `cd` inside a shell command can move the working directory for later commands. Pass absolute paths.
