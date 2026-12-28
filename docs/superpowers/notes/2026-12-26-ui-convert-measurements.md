# How Studio draws what `ui convert` needs

Measured on 2026-12-26 in an empty place in Studio 0.751 (Edit mode, frames of 200x50 and 50x200 px, read from the pixels of
`view screenshot`), beside the same shapes in headless Chrome. The API docs don't say these things.

## UIShadow

| Property | Scale is relative to | Against CSS |
|---|---|---|
| `Offset` (UDim2) | its own axis: X the width, Y the height | the same direction and size as `box-shadow` |
| `BlurRadius` (UDim) | the shorter side | the same number: 10 px draws the falloff of CSS `10px`, within 5 of 255 |
| `Spread` (UDim2) | its own axis | **twice** the CSS spread: it is the growth of the whole size, half on each side |

- A higher `ZIndex` is on top. CSS draws the first shadow on top, so the first gets the highest number.
- `ShowBehindParent` is true by default and lets a hard shadow show through a half-transparent parent. CSS never draws a
  shadow under its box: set it to false.
- An `Inset` shadow starts at the edge of the frame, under an `Inner` stroke. With a 3 px stroke, Offset y 2 can't be seen and
  Offset y 5 shows 2 px below the stroke. CSS starts inside the border: a `Spread` of twice the border's width moves
  the start there on every side, and the offset stays as it is.
- The shadow follows `UICorner`, also with a spread.

## Strokes

- `ScaledSize` with `Inner` and `Outer` draws the thickness asked for, as a share of the shorter side; on text, of the text size.
- `BorderOffset` (UDim, the shorter side) moves a stroke away from the frame, as `outline-offset` does.
- A `CanvasGroup` with `GroupTransparency` fades its fill and what is in it, not its own stroke and shadow.
- `TextBounds` and `TextFits` don't count a Contextual stroke, so it never makes `TextScaled` letters smaller.

## Text (Fredoka One)

- `TextSize` 24 draws the letters of CSS `20px` (20 x 1.197 = 23.94): the same height, the same place in the line within 1 px.
  Whole texts came out too wide with 1.197: it is 1.17 now, see "What a real page showed".
- `TextScaled` rounds the size **down** to a whole number: a box 20.35 px high draws size 20. Half a pixel more height turns that
  into ordinary rounding.
- Small text is wider than in Chrome, because every letter's width is rounded up: 1 to 3 px a word at size 24, nothing at 96.
  A box needs about 0.6 px a letter, and 2 px to be safe, more than Chrome's width.

  | Text | Chrome, 20 px | Studio, size 24 |
  |---|---|---|
  | `BLUE` | 51.9 | 54 |
  | `+33` | 34.9 | 36 |
  | `ORDERS` | 79.0 | 82 |

- Setting `TextWrapped` to false turns `TextScaled` off (the letters fall back to size 8): leave `TextWrapped` alone.
- A box as wide as `GetTextBoundsAsync` says is wide enough: letters don't shrink before that.

## Smallest size

`UISizeConstraint.MinSize` with `UIAspectRatioConstraint`, in a 640x360 parent, gave `[576.85, 280.04, 58.52, 58.52]` for a
square pinned to the right bottom corner, and `[224.71, 5.93, 170.35, 32.28]` for a wide one pinned to the top. This is what
"apply `MinSize`, then fit the ratio inside, then place by the anchor" predicts.

# For plan 2: text shadows, clipping, tiles, top bar, more faces

Measured on 2026-12-26 in the same place, in Edit mode under the device simulator's `hd_1080` at actual size (one picture px is
one GUI px), beside headless Chrome. The top-bar numbers come from play tests. "Rule" is what the converter does with it.

## UIShadow with `ApplyShadowMode.Text`

Fredoka One, `HEN`, sizes 24, 30 and 60, in labels of 400x100, 200x100, 400x60 and 400x50.

- `Offset` Scale is of the label's box, not of the text size: X 0.1 is 40 px in a label 400 wide and 20 in one 200 wide; Y 0.1 is
  10 px at 100 high and 6 at 60. It turns with the label's `Rotation`, as in CSS.
- `BlurRadius` Scale is of the label's shorter side. The radius is rounded **down** to whole px (1.5 draws 1).
- Blur 0 is hard: the same edge as the letters.
- It is much softer than CSS at the same number. The radius nearest to Chrome's picture:

  | CSS `text-shadow` blur | 1 | 2 | 3 | 4 | 6 | 8 | 10 | 14 | 20 |
  |---|---|---|---|---|---|---|---|---|---|
  | Studio, size 60 | 0 | 1 | 1 | 2 | 2 | 3 | 3 | 4 | 20, a poor match |
  | Studio, size 24 | 0 | 1 | 1 | 1 | 2 | 2 | 12, poor | - | - |

- It always falls behind a Contextual stroke, whatever its `ZIndex` or `ShowBehindParent`, and it has the shape of the letters
  without the stroke. Chrome draws a `text-shadow` over the outline and under the fill when `paint-order` is `stroke fill`. The
  two look the same only when the shadow and the outline have one colour. That is for `text-shadow`: a `drop-shadow` has the
  outline's shape, see below.
- It isn't faded by the label's `TextTransparency` (at 1 the whole shadow shows) nor by the `Transparency` of its `UIGradient`. CSS
  fades a `drop-shadow` with the letters, so the converter puts that in the shadow's own `Transparency`. (Seen on 2026-12-27.)
- `Spread` does nothing. Of two shadows the higher `ZIndex` is on top. A UIShadow inside a UIStroke draws nothing. A `Shape`
  shadow on a clear CanvasGroup is a box, not the letters in it.

**Rule:** `Offset` = x / the label's width, y / its height. `BlurRadius` = (0.4 x the CSS blur + half a pixel; above 8 px 0.3 x the blur) / the shorter side,
and 0 for 0. For `drop-shadow` on text with no outline 0.8 x, above 6 px 0.6 x. Measured the same way afterwards: the radius nearest to a
`drop-shadow` blur of 1, 2, 3, 4, 5, 6, 8 and 10 px is 1, 1, 2, 3, 3, 4, 4 and 5 at size 60, and 1, 1, 2, 2 and 2 for the first five at
size 24, where none is good above that. A blur of more than a third of the letters' size, or a `text-shadow` under an outline of another colour, is listed.

## `drop-shadow` on text with an outline

It falls from the letters and their outline. `HEN` in Fredoka One with an outer outline, the shadow straight down and hard. "Band" is
how many px of the shadow show under the outline, where it shows most:

| Letters, outline, offset | Chrome | `UIShadow` | a copy of the label behind it |
|---|---|---|---|
| 60, 6 px, 5 px | 5 | 0 | 5 |
| 24, 3 px, 5 px | 5 | 2 | 5 |
| 24, 3 px, 2 px | 2 | 0 | 2 |

- The copy is a second TextLabel with the same text, size and stroke, all in the shadow's colour, moved by the offset. Its area is
  within 4 % of Chrome's. It works with `TextScaled` too, and turns with a tilted parent.
- It has to be a **sibling** with a lower `ZIndex`. A child with `ZIndex` -1 is drawn over its parent's text and stroke.
- With a half-clear colour the letters show in it, darker, because text and stroke overlap. An opaque copy in a CanvasGroup with
  `GroupTransparency` is even, as in Chrome. The group cuts at its box, so it has to be larger than the label by the outline.
- A Contextual stroke goes as far in as out, under the letters: hollow letters (`TextTransparency` 1) show all of it, as in CSS. A
  copy with the label's own `TextTransparency` and stroke `Transparency` looks like Chrome's shadow, hollow or half clear.
- A blur can't be drawn: a `UIShadow` on the copy has the letters' shape again. Difference to Chrome per pixel of 255:

  | Letters, blur | hard copy | blurred `UIShadow` on the label |
  |---|---|---|
  | 60, 6 px | 4.4 | 8.0 |
  | 24, 4 px | 2.8 | 2.2 |

- A script that sets the label's text has to set the copy's too.

**Rule:** the copy, as a sibling one `ZIndex` lower; in a CanvasGroup when the colour is half clear; hard, and listed, when it has a
blur; listed for a text that changes in play.

## UIGradient in a TextLabel

A 300x100 label, text size 60, at 0 and 90 degrees.

- It runs over the label's box, not the letters': the letters have the colour of the same gradient in a Frame of that size at that
  place, within 1 of 255.
- It colours the Contextual stroke too (a green one under red to blue turned black). A stroke with a `UIGradient` of its own keeps
  its own colour. A UIShadow isn't coloured.
- It multiplies `TextColor3`.

**Rule:** `TextColor3` white, keypoints moved to the label's box, and a one-colour `UIGradient` in the stroke: white, with the colour in
the stroke's `Color`, or the other way round. The colour in both is drawn too dark.

## CanvasGroup with UICorner

- What is in it is cut round. A Frame with `ClipsDescendants` and a `UICorner` cuts square.
- Its own outer stroke, inner stroke and shadow are whole, not cut. The inner stroke lies over the content, whose colour shows as a
  faint line outside the stroke's round edge.
- Upright text is the same as in a Frame to the pixel (sizes 14, 20, 40, also at places between two pixels). Turned by 4 degrees it
  is a little softer: 0.5 of 255 on average, 47 at most.
- Not measured: a real device, or low graphics quality.

**Rule:** a CanvasGroup is safe for text; with a border it goes inside the border, as Task 7 has it.

## ScrollingFrame

- A child's Scale is of the **canvas**: 0.5 is half the canvas's height.
- `CanvasSize` in Scale works, but of the ScrollingFrame's **parent**: 3 on a 200x100 frame in a 1920x1080 GUI made a canvas 3240 high.
  An axis at 0 is as long as the frame.
- With Size (1, 1) in a Frame of its own, Scale is content / own height, and follows a resize and a `UIAspectRatioConstraint` on that
  Frame (300x75 → 225 for 3). With the constraint on the ScrollingFrame itself it doesn't (50 high, canvas 300).
- A `UICorner` on it doesn't cut what is in it.
- `ScrollBarThickness` 4 cuts the last 4 px of the content's width; the canvas stays as wide as the frame. Thickness 0 cuts nothing.
  The strip is the bar's own lane: while there is something to scroll, `AbsoluteWindowSize.X` is the width less the thickness (196 of
  200), with `VerticalScrollBarInset` None too, which only keeps the canvas at 200. A frame made 4 px wider reaches the edge, but
  its canvas is 204 wide then, and children in Scale are 2 % off. So the converter sets 0; Chrome's picture has no bar either.
- `AutomaticCanvasSize` with children in Scale doesn't scroll.
- CSS scrolls inside the border: a 200x100 box with a 4 px border has a view of 192x92 in Chrome (`clientHeight` 92, `scrollHeight`
  300). The same in Studio: a Frame with an `Inner` stroke, in it a CanvasGroup of 192x92 with the smaller `UICorner`, in it the
  ScrollingFrame with `CanvasSize` Y 300/92. The canvas was 192x300, and the second of three rows, Scale 1/3 each, was 192x100 at
  4, 104. With the box at 310x155: canvas 297.6x465, that row 297.6x155 at 6.2, 161.2. It was cut round, and nothing lay on the border.

**Rule:** the ScrollingFrame, Size (1, 1), sits in the padding box: the element itself when it has no border, else a Frame inset by
the border; that one is a CanvasGroup when it is round. `CanvasSize` Y = content / the padding box's height; children in Scale of the
canvas.

## A child that keeps its width while its parent shrinks (UIAspectRatioConstraint, SizeConstraint)

In a track of 200x20 with a child of ratio 10:

| | fill at 60 % | 30 % |
|---|---|---|
| `UIAspectRatioConstraint`, `ScaleWithParentSize`, by Height | 120x12 | 60x6 |
| the same with `FitWithinMaxSize`, or by Width | 120x12 | 60x6 |

In a track 60 high, `SizeConstraint` RelativeYY with Size (10, 1) gave 600x60 at 100, 60, 30, 5 and 0 %, and 930x93 in a track
1.55 times as large.

**Rule:** `SizeConstraint = RelativeYY`, Size (width / height, 1), no `UIAspectRatioConstraint`: that always fits inside the parent.

## Tile

Stripes of `repeating-linear-gradient(-45deg, … 6px, … 12px)` cut at 3x: a tile of 51x51 px for a period of 50.91, `TileSize` in Scale
of the exact 16.97 px. Against one picture of the whole bar in Studio, difference per pixel of 255:

| Size | mean at the tiles' edges | mean elsewhere |
|---|---|---|
| 0.853x | 3.0 | 3.1 |
| 1x | 2.4 | 2.3 |
| 1.55x | 1.4 | 1.8 |

**Rule:** no seam: whole px in the file, the exact page size in `TileSize`. In a fill cut by a CanvasGroup the stripes stay put.

- A `UICorner` on an ImageLabel with `ScaleType` Tile rounds the picture.
- In a ScreenGui with `ZIndexBehavior` Global a CanvasGroup doesn't cut its children; with Sibling it does.
- Chrome lays a gradient over a box of whole px, so the box that a tile is cut from has to be whole page px. It also puts noise of
  one level in a gradient: neighbouring px of a left-to-right one are up to 3 apart where the columns are 1 apart.

## Slice of a slanted bar

A bar of 180x30 with a 4 px border and `skewX(-9deg)`, its picture 188x34 cut at 3x: 564x102.

- `Slice` with `SliceCenter` over the full height and `SliceScale` 1/3 is **wrong at 1x and at 1.55x**: the height isn't scaled, so the
  top border is 12 px thick in the middle, the lower one is missing, and the ends don't meet the middle. One px of margin above
  and below changes nothing.
- A `SliceCenter` that leaves the borders out in the height too gives the slanted ends a kink at 1.55x, and one of three tried
  also at 1x.
- With `SliceScale` 1 in a label at least as high as the picture there is no seam; when the height grows the ends keep their width,
  so the slant gets steeper, and the borders get thicker.
- Three ImageLabels of **one** picture work at every size: `ImageRectOffset` and `ImageRectSize` pick left end, middle and right
  end; a horizontal `UIListLayout` sets them side by side; the ends have `SizeConstraint` RelativeYY and Size (their width / height,
  1), the middle Size (0, 1) and a `UIFlexItem` that fills. No seam at 0.853x, 1x and 1.55x, and the slant keeps its angle.
- The middle's columns must be few: 444 of them in a label of 20 px or less drew grey stripes. Squeezed to 8 (one colour) or 16 (a
  left-to-right gradient), it was right at every width. The gradient was within 1 of 255 of the whole picture in the middle, 6 at the ends.
- A bar narrower than its two ends doesn't shrink: both stay whole, and reach past it, to the right and inside the track, where the
  track doesn't cut them.
- So what holds the three has to cut. It is as large as the picture (188x34 for a fill of 180x30) in Scale of the fill. Px of ink
  across, with ends of 10 px each:

  | Fill | its width | not cut | cut, 1x | its width | cut, 1.55x |
  |---|---|---|---|---|---|
  | 100 % | 180 | 184 | 184 | 279 | 287 |
  | 30 % | 54 | 52 | 52 | 83.7 | 83 |
  | 11 % | 19.8 | 16 | 16 | 30.7 | 27 |
  | 8 % | 14.4 | 16 | 13 | 22.3 | 21 |
  | 5 % | 9 | 16 | 7 | 14 | 12 |
  | 2 % | 3.6 | 16 | 2 | 5.6 | 4 |
  | 0 % | 0 | 16 | 0 | 0 | 0 |

- Lost: below the ends' width (10.6 % here) the right end is cut off upright, without its slant and its border. What the slant puts
  outside the fill shrinks with it, so the left tip moves right by up to 4 px on the way to 0 %.
- At 5 % the round ends of a fill get smaller: a `UICorner` in Scale is of the shorter side, which is the width then.
- A Frame with `ClipsDescendants` and a CanvasGroup gave the same picture within 1 of 255. Under a Rotation of 6 degrees the Frame
  doesn't cut at all, the CanvasGroup does.
- Chrome never draws the bar narrower than its two borders: 8 px at 0 %. Nothing at 0 % is what a health bar needs.

**Rule:** three ImageLabels of one picture, whose middle is squeezed to 16 columns; no `ScaleType` Slice. They sit in a Frame with
`ClipsDescendants`, a CanvasGroup when tilted, in Scale of the fill. The upright cut is listed.

## Roblox's top bar

`GuiService.TopbarInset` in a play test under each simulated device. It is the free part of the bar; x starts at the left edge of a
`DeviceSafeInsets` GUI, y at its top.

| Device | that GUI | `TopbarInset` | taken at the top left |
|---|---|---|---|
| iPhone 16 Pro Max | 832x440 | 164, 0 to 832, 58 | 164x58 |
| Galaxy A06 | 706x339 | 164, 0 to 706, 58 | 164x58 |
| iPhone 7 | 667x375 | 164, 0 to 667, 58 | 164x58 |
| iPad, 10th generation | 1180x820 | 164, 0 to 1180, 58 | 164x58 |
| Average Windows laptop | 1366x768 | 164, 0 to 1366, 58 | 164x58 |
| Meta Quest 3 | 688x736 | 441.5, 0 to 1120, 58 | nothing: see below |
| Xbox | 1920x1080 | 0, 0 to 1920, 87 | nothing |

- The 164 px hold three buttons: Roblox, menu and chat. Not measured: a live game with more of them (a microphone, for one).
- On the Quest the inset reaches past the screen, so it isn't in the GUI's px. The buttons were in a panel of their own at the bottom.
- Under a phone with a notch `ViewportSize` is the safe area (832x440), while a picture has the whole screen (956x440), as the
  `AbsoluteSize` of a GUI with `ScreenInsets` None does.

**Rule:** `TOP_BAR` is 0, 0 to 164, 58 on phones, tablets and desktops, and nothing on VR.

## More faces

`HEH` at text sizes 40 to 100 in steps of 10, against the letters Chrome draws from Google Fonts at 4x. `size` is the mean of what the
height and the width of the letters ask for. Then the numbers were tried: CSS 16, 20, 24, 32, 40 and 48 px in both, `TextSize` rounded.
Over those sizes the height was on average at most 0.9 px off, the width 1.1 and the middle 0.5; single ones up to 2, 2.3 and 1.3 px,
as Studio puts letters on whole px. Chrome named the asked font for every text, so no face was skipped.

```js
  "Montserrat|Bold|Normal": { size: 1.204, center: -0.004 },
  "Montserrat|ExtraBold|Normal": { size: 1.198, center: 0 },
  "Montserrat|Heavy|Normal": { size: 1.198, center: -0.001 },
  "Montserrat|ExtraBold|Italic": { size: 1.198, center: 0 },
  "Montserrat|Heavy|Italic": { size: 1.198, center: -0.001 },
  "Oswald|Bold|Normal": { size: 1.463, center: -0.01 },
  "Kanit|Regular|Normal": { size: 1.466, center: -0.009 },
  "Kanit|Bold|Normal": { size: 1.464, center: -0.009 },
  "Prompt|Regular|Normal": { size: 1.486, center: -0.005 },
  "Prompt|Bold|Normal": { size: 1.485, center: -0.004 },
  "PressStart2P|Regular|Normal": { size: 1.804, center: -0.184 },
  "RobotoMono|Bold|Normal": { size: 1.299, center: -0.005 },
  "TitilliumWeb|Bold|Normal": { size: 1.493, center: -0.009 },
```

Kanit and Prompt are store families (`rbxassetid://12187373592`, `rbxassetid://12187607287`); the others are installed.

The same measurement of three faces that are in the table already, each measured there at one size only:

| Face | here | in `fonts.mjs` |
|---|---|---|
| Fredoka One | 1.188, -0.001 | 1.197, 0.002 |
| Nunito Regular | 1.359, -0.008 | 1.364, 0.011 |
| Oswald Regular | 1.464, -0.010 | 1.498, -0.03 |

**Rule:** these thirteen are in the table, and Oswald Regular has the numbers from here. The font files show why: Studio scales a font by its
line height (`hhea` ascender minus descender, in em), and most faces measure at that number or up to 2 % under it. `Oswald-Regular.ttf` and
`Oswald-Bold.ttf` both have 1.482, so 1.464 fits, as Bold's 1.463 does, and 1.498 would be the one face above its line height. Press Start 2P
is the exception: 1.024 in the file, 1.804 measured. Measured again beside Chrome it is right: 1.75 to 1.87 by height and 1.76 to 1.81 by
width at TextSize 30 to 100, centre -0.17 to -0.195. Studio's file isn't Google's: its letters are 0.56 em wide where Google's fill 1 em, so it
needs a TextSize 1.024 x 1.76 times as large. Nunito differs by less than 1 % and stays. Fredoka One has 1.17 since the measurement below.

# What a real page showed

Measured on 2026-12-27 in Studio, one picture px for one GUI px, beside headless Chrome: made-up test pages, and whole pages built by
`ui convert`.

## Text

- **Fredoka One is 1.17.** With 1.197 a CSS text of 24 px was 175.4 px wide for the page's 169.9 (3 %) and 24.9 high for 23.9. At 64 px
  the height alone asks for 1.184. 1.17 is what the width of whole texts asks for, which is what a player sees run out of its place.
- **Kanit and Prompt, Thai and Latin, 24 px, weights 400 to 900.** The numbers of the nearest measured weight are right for 500, 600, 800 and
  900 too: Kanit is within 0.7 px in width and 1.3 in height, and every weight of Prompt is as far off as its measured ones. So these
  weights of these two families count as measured.
- **Prompt is about 2 % wide at 24 px**, 3 to 3.8 px over 160 to 184. That is `TextSize` being whole (35.7 is drawn as 36), not the
  factor: at 64 px every weight is within 0.5 px of the page's height.
- **The height of n lines** is `TextSize * (1 + (n - 1) * LineHeight)`, from `TextBounds` at `LineHeight` 1, 1.253, 1.5 and 2 with 1 to 3 lines. It
  isn't `n * LineHeight * TextSize`: a `TextScaled` label made that high drew two lines 13 % too large.
- **`TextScaled` never breaks a word**, and Thai without spaces is one: two lines became one of half the size. A zero-width space
  doesn't help. A newline in the text does, and a label that isn't scaled breaks such a text by itself.

**Rule:** a live text that breaks where there is no space has a newline there, and is listed: a new text from a script needs its own.

## Tilted frames

A bar of nine cells, 1 and 2 px apart, at 0, -4, 3 and 10 degrees:

| Gap, rotation | Studio |
|---|---|
| 1 px, 0 degrees | right |
| 1 px, tilted | nearly gone |
| 2 px, -4 degrees | about 1 px |

A rotated Frame is drawn about 0.5 px larger on every side, on the phone's and on the desktop's screen. A CanvasGroup around them changes
nothing. Cells made 0.5 px smaller on each side, by hand, brought the gaps back at -4 and 10 degrees.

**Rule:** in a tilted element a box with only a background gives up 0.5 px on each side that has another box within 2.5 px. A gap
that is still under 1 px is listed. Not measured: a picture's edge, and turns of 90 degrees.

## A hard shadow under round corners

A `UIShadow` with a blur of 0 has steps along a round corner, where Chrome's is smooth. Two cards with round corners and a hard shadow
below, one solid and one half clear, built from the phone page. The mean difference to Chrome per pixel of 255 in the two lower corners:

| Setting | Solid, phone / desktop | Half clear, phone / desktop |
|---|---|---|
| blur 0 | 3.9 / 2.2 | 3.2 / 1.7 |
| blur 0.5 px | 3.0 / 1.6, smooth, no halo | 2.3 / 1.1 |
| blur 1 px | 3.8 / 2.1, smooth, a faint halo of 1 px | 3.1 / 1.6 |
| blur 0, `ShowBehindParent` true | 3.0 / 1.6 | 24.7 / 24.5: the shadow shows through |

**Rule:** an outer shadow with no blur gets 0.5 px of it where the box has round corners. `ShowBehindParent` stays false.

# Roblox's store fonts

`server/lib/htmlui/store-fonts.json` was made on 2026-12-26 in the same place, Edit mode, reading only:

1. `asset search` with `category` FontFamily and no query, 30 a page, four pages: 92 families, all by the creator Roblox. Name and id are from there.
2. One `script run` that calls `TextService:GetFamilyInfoAsync("rbxassetid://<id>")` for each id: `Faces` has each face's `Weight` (its enum
   value is the CSS weight) and `Style`. All 92 answered. The answer has no `IsSuccess`; a failed call throws.

To renew it, do both again and sort by name. Kanit and Prompt are the ones used for Thai. Of the font files Studio installs only its stand-in,
`NotoSansThaiUI-Regular.ttf`, has Thai letters.
