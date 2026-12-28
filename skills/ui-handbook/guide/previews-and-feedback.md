# 3D previews, fly-to-counter effects and feedback

> Adapted from [roblox-dev](https://github.com/ivar-anon/roblox-dev) by ivar-anon (MIT); see THIRD_PARTY_NOTICES.md.

Read when a card or detail panel shows a 3D item or character, when a reward should fly from the world into a HUD counter, or when a screen feels flat and needs feedback. Only what the other guide parts don't cover.

## Item and character previews (ViewportFrame)

- Clone the model into the ViewportFrame, give the frame its own `Camera` (parented inside it, set as `CurrentCamera`), and frame the subject from `model:GetBoundingBox()`. Fixed camera offsets break on small, tall or odd-shaped models.
- Add a `WorldModel` inside the frame only when something animates (a Humanoid or Animator needs one). It costs more than a plain frame.
- Light it with the frame's own `Ambient`, `LightColor` and `LightDirection`: the place's Lighting doesn't reach it.
- A ViewportFrame redraws whenever its contents or camera change. One slow idle spin is fine; per-frame updates in 20 grid slots are not. For a big grid (CardGrid), show flat icons in the cards and one live preview in the detail panel of the selected item.

```luau
--!strict
--- Points `camera` at `model` so the whole bounding box fits the view, from `direction` (any length).
--- Cost: one bounding-box read; call it again only when the model or the frame's shape changes.
local function frameModel(camera: Camera, model: Model, direction: Vector3)
	local boxCFrame, boxSize = model:GetBoundingBox()
	const radius = boxSize.Magnitude / 2
	const halfFov = math.rad(camera.FieldOfView) / 2
	const distance = radius / math.sin(halfFov) -- the sphere around the box touches the view's edges
	const target = boxCFrame.Position
	camera.CFrame = CFrame.lookAt(target + direction.Unit * distance, target)
end

--- Shows a copy of `item` in a new ViewportFrame that fills `parent`, seen from the front-right and above.
local function showPreview(item: Model, parent: GuiObject): ViewportFrame
	const viewport = Instance.new("ViewportFrame")
	viewport.Size = UDim2.fromScale(1, 1)
	viewport.BackgroundTransparency = 1
	const camera = Instance.new("Camera")
	camera.Parent = viewport
	viewport.CurrentCamera = camera
	const copy = item:Clone()
	copy.Parent = viewport
	frameModel(camera, copy, Vector3.new(1, 0.6, -1)) -- -Z is a model's front
	viewport.Parent = parent
	return viewport
end

return showPreview
```

`FieldOfView` is vertical: in a frame wider than tall the item fits; in a tall, narrow frame, step back further or widen the frame.

## Fly-to-counter (world → HUD)

A coin that flies from a defeated enemy into the coin counter reads better and costs less than a part flying at the camera:

1. Project the start: `Camera:WorldToViewportPoint(position)` ignores Roblox's top-bar inset, so use it in a ScreenGui with `IgnoreGuiInset = true` (the Full area). In a default (Core) gui use `WorldToScreenPoint`, which includes the inset. Both return a `Vector3` (x, y, depth) and whether the point is on screen: skip the effect when it isn't.
2. Put a small icon there in a dedicated effects ScreenGui and tween its Position to the counter's `AbsolutePosition` (convert between the two areas' spaces). The flying icon belongs to the effect, so tweening its Position doesn't break the "Motion only touches UIScale" rule for layout elements.
3. On arrival, destroy the icon, `Motion` bump the counter and count the number up.

## Feedback, cheapest first

1. A scale pop on press or reward (Motion).
2. A short bright flash on the element.
3. A sound on every meaningful action, with a little random `PlaybackSpeed` variation so repeats don't tire (audio-vfx skill).
4. Numbers that count up instead of snapping (Motion).
5. A particle burst at the reward's source (audio-vfx skill).
6. A tiny shake (2–4 px, about 0.15 s), only for big wins.
7. Anticipation: about 0.3 s of build-up (a shake, a growing glow) before a reveal reads better than an instant result.

Windows open with a 0.2–0.3 s transition; one that snaps open feels broken.

## World-space labels (BillboardGui)

Damage numbers and health bars are BillboardGuis on the target. Set `MaxDistance` so far-away ones stop drawing; hundreds that are always on cost real frame time. Sizing them in studs vs pixels is in `roblox-dev` `references/gameplay-and-ui.md`.

A short word or number that pops up and fades ("+10", "BONK!") is one call from a client script: `Gaxia.Effects.ShowWord("+10", character.Head)` (letters, outline, size and time are options; Thai works). Build your own where the place's Gaxia lacks it (`gaxia-packages` §1), for many numbers a second (pool them), and in pixel style.

## Review flags

- **One source of truth per screen.** Static layout lives as instances (or a StyleSheet tree); dynamic lists are code from a template. A screen that is half hand-edited and half built in code drifts, and every edit becomes a hunt.
- **The UI draws state; it doesn't work it out.** A GUI script that reads game state from Workspace should get it from attributes or remotes the server owns.
- **Every button has pressed, hover and disabled looks** (`:Hover`/`:Press` rules in a sheet, or Motion's press squash).
