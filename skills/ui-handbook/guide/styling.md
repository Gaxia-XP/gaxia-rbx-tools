# Styling: outline, gradient, shadow, depth

Roblox draws depth for you. Put styling objects **inside the element** (a Frame, TextButton,
TextLabel, ImageButton); never lay extra Frames over or under it to fake a shadow, a lip or a
gradient. `Theme.surface` does all of this; read on to style by hand or to change a preset.

Why no laid Frames: children always draw above their parent, so a "fill" or "lip" Frame covers the
element's own text; nested layers fight over ZIndex (a ScreenGui made with `Instance.new` is
ZIndexBehavior Global); a UIGridLayout or UIListLayout counts them as cells; fades and recolours miss
them. A styling object has none of these problems.

## What to use

| You want | Object (child of the element) | Set |
|---|---|---|
| Rounded corners | `UICorner` | `CornerRadius = UDim.new(0, 12)` (px reads the same on every size) |
| Outline around a box | `UIStroke` | `ApplyStrokeMode = Border`, `Thickness` px, `Color`, `Transparency` |
| Outline around text | `UIStroke` on the TextLabel/TextButton | `ApplyStrokeMode = Contextual`, `Thickness` 1.5-3 |
| Two outlines (dark outside + light rim inside) | two `UIStroke`s | `BorderStrokePosition = Outer` / `Inner`, `ZIndex` orders them; `BorderOffset` moves one in or out |
| Gradient fill (a tone, a bar going green → yellow) | `UIGradient` | `Color = ColorSequence.new(a, b)`, `Rotation = 90` (top → bottom), `Transparency` (NumberSequence) to fade an edge, `Offset` to slide it (animate it for a moving shine on a progress bar) |
| Drop shadow | `UIShadow` | `Offset = UDim2.fromOffset(0, 4)`, `BlurRadius = UDim.new(0, 0)` hard / `UDim.new(0, 12)` soft, `Color`, `Transparency` 0 hard / 0.6-0.8 soft, `Spread` to grow it |
| Glow around a neon button | `UIShadow` | `Offset` 0, `BlurRadius` 12-16 px, `Color` = the accent, `Transparency` ~0.6 |
| Darker lip along the bottom (a chunky button) | `UIShadow` | `Inset = true`, `Offset = UDim2.fromOffset(0, -5)`, `BlurRadius` 0, `Color` = the fill a third darker, `Transparency` 0 |
| Pressed look | the same lip `UIShadow` | flip `Offset` to `(0, 4)`: the dark edge moves to the top |
| Shadow behind text | `UIShadow` | `Mode = Enum.ApplyShadowMode.Text`, `Offset (0, 2)` |

`UIShadow` follows the element's `UICorner` and `Rotation`; several on one element draw in `ZIndex`
order (only negative values matter: all shadows sit under the element, except `Inset` ones).
`UIGradient` tints the whole element: its background **and its own text and image**, not its
children (a CanvasGroup's gradient does tint its children). For text in a different colour from a
graded fill, put the text in a child TextLabel.

## Clipping to a rounded shape: the parent is a CanvasGroup

A Frame cannot clip to its rounded corners: `ClipsDescendants` cuts to the rectangle and ignores
`UICorner`. So whenever a frame sits inside a rounded frame and must stay inside it (a progress
fill in a pill track, a coloured header strip in a rounded card, an image in a rounded tile), or a
border is drawn inside a rounded shape, **the parent is a `CanvasGroup`, never a Frame**. Check
it at a low value: a fill at 2-5 % is where a Frame parent shows the fill poking out of the corner.

- A `UIStroke` on the CanvasGroup still draws around it.
- A `UIGradient` on a CanvasGroup tints everything inside it. Give the CanvasGroup
  `BackgroundTransparency = 1` and draw the track colour or gradient on a child frame at `ZIndex` 0.
- A CanvasGroup also clips hover lifts and shadows of its children: pad the inside, or keep the
  lifted element outside it.
- It renders its children to a texture: use it for the pieces that need the clip, not as the
  parent of a whole screen of text (text gets soft when the group is scaled).

## A chunky cartoon button by hand

```lua
local b = Instance.new("TextButton")
b.BackgroundColor3 = Color3.fromRGB(76, 190, 92)
b.TextColor3 = Color3.new(1, 1, 1)

local corner = Instance.new("UICorner"); corner.CornerRadius = UDim.new(0, 14); corner.Parent = b
local outline = Instance.new("UIStroke")
outline.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
outline.Thickness = 3; outline.Color = Color3.fromRGB(38, 26, 58); outline.Parent = b
local textOutline = Instance.new("UIStroke") -- Contextual: around the text only
textOutline.Thickness = 2; textOutline.Color = Color3.fromRGB(38, 26, 58); textOutline.Parent = b
local tone = Instance.new("UIGradient") -- 10 % darker at the bottom, no white band on top
tone.Rotation = 90
tone.Color = ColorSequence.new(Color3.new(1, 1, 1), Color3.new(0.9, 0.9, 0.9)); tone.Parent = b
local lip = Instance.new("UIShadow")
lip.Inset = true; lip.Offset = UDim2.fromOffset(0, -5); lip.BlurRadius = UDim.new(0, 0)
lip.Color = Color3.fromRGB(50, 130, 60); lip.Transparency = 0; lip.Parent = b
local drop = Instance.new("UIShadow")
drop.Offset = UDim2.fromOffset(0, 7) -- 4 px below the 3 px outline
drop.BlurRadius = UDim.new(0, 0); drop.Color = Color3.fromRGB(38, 26, 58); drop.Parent = b
```

## Don'ts

- **No fake reflections.** No white band, gloss strip or light-to-dark "shine" across the top of a
  button. Depth = outline + lip + shadow; a gradient only darkens toward the bottom a little.
- **No Frame stacks for depth** (see the top of this page).
- **No fixed px on phones.** `Thickness`, shadow `Offset` / `BlurRadius` and `CornerRadius` are px and
  don't shrink: a 3 px outline that suits a monitor is a heavy border on a 44 px phone button. Scale
  them by screen height (`Theme.pxScale()`, and `Theme` already does it for what it styles).
- **No ImageLabel 9-slice for plain shapes.** A rounded box with an outline and a shadow needs no
  image upload; use images for real art (icons, textures, a painted frame).

## Check on a real client

`UIShadow` and the newer `UIStroke` properties (`BorderStrokePosition`, `BorderOffset`, several
strokes on one element) arrived in 2025-26 and some were Studio betas first. Studio may render what a
player's client doesn't yet. Before you ship, open the game in a real client (a published test place,
or Team Test) and look at one themed window. `Theme` makes `UIShadow` inside `pcall`: where the class
is missing the UI keeps working and only loses its shadows and lip.
