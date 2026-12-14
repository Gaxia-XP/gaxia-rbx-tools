# HTML recipes for game UI mockups

The code for every recipe is in `example/style.css` and `example/kit.js`; the class names below point at it.

## Page
- One page per option or screen: a `.stage` of exactly 1280×720 with `overflow:hidden`, every element absolutely placed in px.
- **Phone frame** (a phone page at real size): the stage is the whole device, and the UI lives in a `.safe` box inside it, so its px are real screen px.
  ```css
  html, body, .stage { width:844px; height:390px; }           /* iPhone 13 Pro landscape */
  body { background:#000; } .stage { border-radius:44px; }    /* rounded screen corners */
  .safe { position:absolute; left:47px; top:0; width:750px; height:369px; }   /* every element goes in here */
  .safe-line { position:absolute; left:47px; top:0; width:750px; height:369px; border:1.5px dashed #FFE600; z-index:40; }
  .notch { position:absolute; left:0; top:105px; width:32px; height:180px; background:#000; border-radius:0 22px 22px 0; z-index:45; }
  .homebar { position:absolute; left:50%; bottom:7px; width:150px; height:5px; margin-left:-75px; border-radius:3px; background:#fffd; z-index:45; }
  ```
  Draw Roblox's own top-left buttons (menu, chat) as grey squares in the top row so nothing is placed under them. Render with `--size 844x390`; on the live page show the frame unscaled.
- All pages of a round share one CSS file and one JS file. Colours and radii are CSS variables in `:root`, so an option is a few overrides plus its own layout.
- `.bg2` is the backdrop image. `.label` is the caption: place it in an area with no UI, and look at it after every render.

## Text
- **Outlined text** (`.t`): `-webkit-text-stroke: 6px ink; paint-order: stroke fill;`. Without `paint-order` the stroke eats the letters.
- **Gradient headline** (`.g`): two stacked copies of the same text, an ink stroke layer (`.s`) and a gradient layer (`.f`, `background-clip:text`) on top. One element cannot do both: its stroke paints over its own gradient fill. Add `padding-right:.14em` so the italic overhang is not clipped.
- **Hard shadow**: `filter: drop-shadow(0 5px 0 ink)` on the wrapper.

## Shapes
- **Slab** (`.slab`): fill + `border` (the inner rim, a lighter tint) + `outline` (ink) + `box-shadow: 0 7px 0 ink`. Colours come from `--bgc` and `--rimc` on the element.
- **Slanted bar** (`.sk`): `transform: skewX(-9deg)` on the bar, `skewX(9deg)` on its direct child (`.un`) so the content stays upright.
- **Echo** (`.echo`): extra box-shadows, a coloured copy offset down-right with an ink ring around it.
- **Studs** (stud UI): raised rounded squares lit from the top left, never round dots. One SVG tile in a CSS variable over every plate: the recipe is in `ui-design/references/style-studs.md`.
- **Stripes** (`.stripes::before`): `repeating-linear-gradient` in a pseudo-element with the bar's radius. Vertical bands follow the bar's skew.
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
