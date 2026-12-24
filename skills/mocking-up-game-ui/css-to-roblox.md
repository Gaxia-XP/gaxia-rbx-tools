# Can Roblox build it? CSS in the mockup → the Roblox equivalent

Use only effects from the "builds" rows, or count the image a row needs in the gate package
("What a yes commits to"). Uploads need the owner's OK.

| In the mockup (CSS) | In Roblox | Image to upload |
|---|---|---|
| Text outline: `-webkit-text-stroke` + `paint-order: stroke fill` | `UIStroke` on the TextLabel, LineJoinMode Round. Thickness = half the CSS stroke (CSS centres the stroke on the glyph edge, so half of it shows) | none |
| Gradient-filled headline text | `UIGradient` on the TextLabel (it tints the glyphs) + `UIStroke` for the ink | none |
| Hard text shadow: `drop-shadow(0 5px 0 ink)` | a second TextLabel behind, offset down | none |
| A font | only families Roblox ships or the Creator Store has. Check the face exists (snippet below) | none |
| Rounded box + inner rim + outline | Frame + `UICorner` + `UIStroke` (one stroke per instance: the rim is an inner Frame with its own stroke) | none |
| Hard drop shadow: `box-shadow: 0 7px 0 ink` | a darker sibling Frame behind, offset down | none |
| Offset coloured echo behind a bar | another sibling Frame behind, offset | none |
| Rotation | `Rotation` (children rotate too; a rotated child is not clipped by ClipsDescendants) | none |
| Text size: `font-size: 22px` | `TextScaled` fits the line height, not the letters: make the box 1.22 × the CSS size (27 px for 22 px Montserrat); a 22 px box gives letters about 20 % smaller | none |
| A badge or sticker whose art passes its box (echo, spikes, a bow), soft shadow included | one image drawn by the mockup's own SVG on a padded canvas (kept under 1024 px), shown cropped with `ImageRectOffset` / `ImageRectSize` so the ImageLabel stays near the art; names stay TextLabels on top | 1 per badge |
| Flat or two-stop colour gradient on a frame | `UIGradient` (on a TextButton it also tints the label) | none |
| Hover / press growth | sheet rules `:Hover`, `:Press` with `::UIScale` | none |
| Slanted bar: `transform: skewX()` | Roblox cannot skew. A white 9-slice parallelogram image, tinted with ImageColor3 | 1 per bar shape |
| Studs (stud UI plates) | one stud tile with a clear face and alpha edges (ScaleType Tile, no tint) in a rounded `CanvasGroup`; see `ui-design/references/style-studs.md` | 1 stud tile + 1 band image |
| Stripes, halftone, any pattern | a small white seamless tile (ScaleType Tile), tinted; fade it with a `UIGradient` Transparency | 1 per pattern |
| `clip-path` shapes: bursts, stars, tags, ticket notches | image | 1 per shape |
| Icons with an outline | image per icon, white body with the ink outline baked in; a coloured outer outline is a second tinted image behind | 1–2 per icon |
| Radial progress: `conic-gradient` ring | two half-ring images, each with a rotating `UIGradient` Transparency (or a sprite sheet) | 1–2 |
| Soft glow, blurred shadow, `backdrop-filter` blur, `mix-blend-mode`, CSS filters | not available on GUI. Leave them out of the mockup | — |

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
