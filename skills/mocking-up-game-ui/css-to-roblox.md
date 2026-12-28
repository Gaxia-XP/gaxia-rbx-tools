# Can Roblox build it? CSS in the mockup → the Roblox equivalent

Count the images that the rows need in the gate package ("What a yes commits to"): the owner's yes to the page covers uploading them.
`ui convert` does all of this by itself for a page with markup (`converting.md`). Use the middle column for what you build by hand.

| In the mockup (CSS) | In Roblox | Image to upload |
|---|---|---|
| Text outline: `-webkit-text-stroke` + `paint-order: stroke fill` | `UIStroke` on the TextLabel, LineJoinMode Round. Thickness = half the CSS stroke (CSS centres the stroke on the glyph edge, so half of it shows) | none |
| Gradient-filled headline text | `UIGradient` on the TextLabel (it tints the glyphs) + `UIStroke` for the ink | none |
| Hard text shadow: `drop-shadow(0 5px 0 ink)` | a second TextLabel behind, offset down (`UIShadow` when the text has no outline) | none |
| A font | only families Roblox ships or the Creator Store has. Check the face exists (snippet below) | none |
| Rounded box + inner rim + outline | Frame + `UICorner` + two `UIStroke`s on the same Frame: the rim `BorderStrokePosition = Inner`, the ink outline `Outer` | none |
| Hard, soft or inset shadow, glow: `box-shadow` | `UIShadow` (blur 0 for a hard one) | none |
| Offset coloured echo behind a bar | one more `UIShadow` on the same Frame | none |
| Rotation | `Rotation` (children rotate too; a rotated child is not clipped by ClipsDescendants) | none |
| Text size: `font-size: 22px` | Roblox's size is the line height, not the letters. It differs by font: 0.99 × the CSS size for Luckiest Guy, 1.17 Fredoka One, 1.2 Montserrat, 1.26 Builder Sans, 1.36 Nunito, 1.46 to 1.5 Oswald, Kanit and Prompt (Press Start 2P: 1.8). So 22 px Montserrat is a 26.4 px `TextSize`, and a `TextScaled` box of 22 px draws it about 17 % smaller | none |
| A badge or sticker whose art passes its box (echo, spikes, a bow) | one image drawn by the mockup's own SVG on a padded canvas (kept under 1024 px), shown cropped with `ImageRectOffset` / `ImageRectSize` so the ImageLabel stays near the art; names stay TextLabels on top | 1 per badge |
| One linear gradient on a frame, up to 20 stops | `UIGradient` (on a TextButton it also tints the label) | none |
| Hover / press growth | sheet rules `:Hover`, `:Press` with `::UIScale` | none |
| Slanted bar: `transform: skewX()` | Roblox cannot skew. A picture of the shape, with real text on it; white and tinted with ImageColor3 when it has one colour | 1 per bar shape |
| Studs (stud UI plates) | one stud tile with a clear face and alpha edges (ScaleType Tile, no tint) in a rounded `CanvasGroup`; see `ui-design/references/style-studs.md` | 1 stud tile + 1 band image |
| Stripes, halftone, any pattern | a small white seamless tile (ScaleType Tile), tinted; fade it with a `UIGradient` Transparency. A pattern faded by a CSS `mask` is one picture | 1 per pattern |
| `clip-path` shapes: bursts, stars, tags, ticket notches | image | 1 per shape |
| Icons with an outline | image per icon, white body with the ink outline baked in; a coloured outer outline is a second tinted image behind | 1–2 per icon |
| Radial progress: `conic-gradient` ring | `ui convert` makes a still picture of it. For one that moves: two half-ring images, each with a rotating `UIGradient` Transparency (or a sprite sheet), built by hand | 1–2 |
| CSS filters on a drawing (`blur`, `grayscale`, `drop-shadow` around its shape) | baked into its image | with its image |
| `backdrop-filter` blur, `mix-blend-mode`, 3D transforms | not available on GUI. Leave them out of the mockup | — |

Every image is white where it should take a colour, so one upload serves every colour.

## Check a font before promising it
Run in Studio (Edit mode):

```lua
local info = game:GetService("TextService"):GetFamilyInfoAsync("rbxasset://fonts/families/Montserrat.json")
for _, face in info.Faces do
	print(face.Name, face.Weight, face.Style) -- e.g. "Black Italic"
end
```

Built-in families with Bold / Extra Bold / Black in upright and italic include Montserrat and GothamSSm.
BuilderSans has no italic faces.

## Backdrop from Roblox Studio
1. Save the owner's camera; set `StarterGui.<Hud>.Enabled = false` and note the old value.
2. Frame an eye-level view of real gameplay space and take the screenshot. Crop off Studio's own
   overlays (the top-right status pill) with `backdrop.py --crop`.
3. Restore `Enabled` and the camera.
