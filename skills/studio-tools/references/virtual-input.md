# In-game input with VirtualInput

`playtest input` already uses VirtualInput first (through `official`, studio-tools §7) and falls back to the OS mouse only when VirtualInput can't start: click a GUI by `gui` path, type with `text`, scroll with `scroll`. Load this file for what those steps don't cover: double and triple clicks, pinch, pan, mouse-look, or a click that misses.

## 1. What each one does

| | `playtest input` | VirtualInput |
|---|---|---|
| Where it acts | Windows `SendInput` into the focused Studio window; it moves the real mouse | inside the play client; the OS mouse never moves; works with Studio covered or minimized |
| Coordinates | screen pixels (`window.left + x·scale` from `view screenshot`) | GUI pixels, from `AbsolutePosition` |
| Keys | A–Z, digits, a few named keys; no punctuation, no text | any `KeyCode` that isn't bound to Roblox's own menus, plus whole strings (`SendTextInput`) |
| Mouse | click, move, drag (left, right, middle) | click, double and triple click, hover, wheel, pan, pinch, relative look (`SendMouseDelta`) |
| Touch, gamepad | no | no |
| Cost to the user | takes over their mouse and keyboard for up to 120 s | none |

Always try VirtualInput first; `playtest input` does that by itself. The OS route is the fallback when VirtualInput can't start.

## 2. Running it through roblox-mcp

- `UserInputService:CreateVirtualInput()` needs plugin-level security, and the input has to be sent on the play client.
- Studio loads the roblox-mcp plugin into a running test too, and `studio list` shows the test's sessions. A `script run` with `studio_target` set to the test's client session runs with the plugin's rights on the client. `playtest run`'s `client_code` runs as a game LocalScript instead, so expect it to lack the permission.
- **Probe once:** `pcall` the `CreateVirtualInput` call. On a permission error, report it and fall back to `playtest input`. Don't work around it.
- Checked with a plugin's client play copy on 2026-10-22: keys move and jump, E fires a ProximityPrompt, clicks fire `Activated`, and TextBox typing works, all with Studio behind other windows or minimized. The `script run` + `studio_target` route above has not been run yet: confirm it on first use.
- Start the test yourself (`playtest start`, after `studio who` shows no `play`), never while the user plays, and `playtest stop` it once at the end.

## 3. Gate before the first input

Every call can return without error and still do nothing. Check all three, in one call:

1. `Players.LocalPlayer` exists: the code runs on the client.
2. `workspace.CurrentCamera.ViewportSize.X > 1`. If nobody has clicked the game view since Studio started, the client's viewport is 1×1 and the mouse sits at (−1, −1): prompts never show and input goes nowhere. One real click in the game view fixes it (bringing the window forward doesn't). Ask the user for that click. Humanoid `MoveTo` and `Touched` still work without it.
3. `CreateVirtualInput()` succeeds.

## 4. API facts

- `SendMousePosition(pos)`: hover, with no click.
- `SendMouseButton(pos, button, isDown, repeatCount?)`: `button` is `Enum.UserInputType.MouseButton1`, `2` or `3`. `repeatCount` 0 = single, 1 = double, 2 = triple click. A down then an up with no wait between them is one click.
- `SendPointerAction(pos, {Wheel = n, Pan = Vector2, Pinch = n})`: Wheel ±1 is one notch (+ is up), Pan is in pixels, Pinch ±0.1 zooms in or out. All zero does nothing. Each call starts a new gesture with no momentum: for several notches, loop with about 0.05 s between calls.
- `SendMouseDelta(delta)`: relative mouse-look, +X right, +Y down. Only while `UserInputService.MouseBehavior` is `LockCenter`; set it, wait about 0.1 s, send, then set it back to `Default`, even after an error. It throws when the cursor isn't locked or the Studio window lost focus.
- `SendKey(isDown, keyCode, isRepeat?)`: `isRepeat` (a held key's auto-repeat) only for Backspace, Delete, Return, PageUp, PageDown and the arrows.
- `SendTextInput(text)`: types into the TextBox that has focus. Click the box first and wait about 0.1 s. To replace its text, send Ctrl+A then Backspace first.
- **State is tracked:** pressing a button or key that is already down throws, and so does releasing one that is up. Release everything in the error path too.
- **It throws on Roblox's own UI:** a position over the top bar, chat or menu; Tab, Escape, Backquote, F1 and F9 (bound to core actions); any key or text while a core menu or core text box has focus. Those are the user's to press.
- **Where to click.** Measured on 2026-10-22: the centre of a button is `AbsolutePosition + AbsoluteSize / 2 + GuiService:GetGuiInset()` (the first value, 58 px down on that machine), with `IgnoreGuiInset` on and off alike. If the first click misses, try once without the inset and say which worked.
- **ProximityPrompts:** Roblox shows one prompt per key, the nearest. Press E only after your prompt's `PromptShown` fired.

## 5. Example: click a button, then fill a text box

A `script run` body for the client session (gate from §3 first):

```luau
local Players = game:GetService("Players")
local GuiService = game:GetService("GuiService")
local UserInputService = game:GetService("UserInputService")

local BUTTON = "OpenNameDialog" -- unique names, so FindFirstChild can't pick the wrong one
local BOX = "NameBox"
local TEXT = "Sir Clicks-a-lot, 3rd"

local playerGui = Players.LocalPlayer:WaitForChild("PlayerGui")
local vi = UserInputService:CreateVirtualInput()
local inset = GuiService:GetGuiInset()

local function centreOf(name: string): Vector2
	local obj = playerGui:FindFirstChild(name, true)
	assert(obj and obj:IsA("GuiObject") and obj.Visible, `{name} is missing or hidden`)
	return obj.AbsolutePosition + obj.AbsoluteSize / 2 + inset
end

local function click(at: Vector2)
	vi:SendMousePosition(at)
	vi:SendMouseButton(at, Enum.UserInputType.MouseButton1, true)
	vi:SendMouseButton(at, Enum.UserInputType.MouseButton1, false)
end

click(centreOf(BUTTON))
task.wait(0.3) -- the dialog opens
click(centreOf(BOX))
task.wait(0.1) -- focus lands
vi:SendKey(true, Enum.KeyCode.LeftControl)
vi:SendKey(true, Enum.KeyCode.A)
vi:SendKey(false, Enum.KeyCode.A)
vi:SendKey(false, Enum.KeyCode.LeftControl)
vi:SendKey(true, Enum.KeyCode.Backspace)
vi:SendKey(false, Enum.KeyCode.Backspace)
vi:SendTextInput(TEXT)
task.wait(0.1)
local box = playerGui:FindFirstChild(BOX, true) :: TextBox
return { typed = box.Text, matches = box.Text == TEXT }
```

## 6. Check every step

1. Read the state the step should change in the same call (a `Text`, `Visible`, an attribute) and return it: cheaper and exact.
2. `view screenshot` at milestones only.
3. `playtest console channels=["Error","Warning"]` after the run: a handler error looks like "the click did nothing".
4. Nothing changed? Re-read the element's live box, `Visible`, `Active`, and whether something covers it (a higher ZIndex or DisplayOrder), before trying again.

## 7. Clean up

Release every key and button you pressed, set `MouseBehavior` back to `Default`, and `playtest stop` the test you started.
