# In-game input with VirtualInput

`playtest input` is the one tool for in-game input: keys, clicks, drags, touches with several fingers, typing and the scroll wheel, sent with VirtualInput by the test's client copy of the plugin. The OS mouse and keyboard are never touched, and it works with Studio covered, on the local and the cloud server alike (minimized, or with the PC's screen off, Studio may not draw at all: §3). Every step shows in the game view, so the person watching sees what was pressed: keycaps bottom-left (down and pink while held, `x2` when pressed again; keys held together are joined by `+`, a later one in the same hold by `>`, and keys pressed one after another by nothing; a click or the wheel with a key held joins it), an arrow cursor whose tip is the exact point, with rings on a click (quick clicks in several places are numbered in order, `x2` on one spot), a line along a drag and a mouse beside it for the right or middle button and the wheel, a pad for each finger (a line shows its way, and a `+` links fingers that are down together), and a short note for typed text and the wheel. They leave about a second after the last step: wait that long before a `view screenshot` that judges the game's own look. The marks' names all start with `Gaxia`, so `gui` aiming never finds one. Load this page for what `playtest input` still doesn't cover: trackpad pinch or pan, double-clicks and mouse-look.

## 1. `playtest input`

- Steps: `key_press`, `key_hold` (`duration`), `key_down`, `key_up`, `mouse_click`, `mouse_move`, `mouse_drag` (`from_x/from_y` to `to_x/to_y` over `duration`), `type_text` (`text`), `scroll` (`amount` notches, + up), `touch_tap`, `touch_down`, `touch_move`, `touch_up`, `pinch` (below), `wait`. At most 200 steps and 120 s.
- Aim with `gui` instead of x/y on `mouse_click`, `mouse_move`, `type_text`, `scroll` and every touch step but `touch_up`: a GUI element's name, searched anywhere under the player's PlayerGui, or a dotted path from PlayerGui (`HUD.Shop.Buy`). The click lands on its centre (§4 "Where to click"), on notched phones too. A hidden or missing element fails the step and stops the rest. Use unique names, or a path, so the search can't pick the wrong one.
- `type_text` with `gui` (or x/y) clicks that box first, then types; without them it types into whatever has focus. To replace a box's text, send `key_down LeftControl`, `key_press A`, `key_up LeftControl`, `key_press Backspace` first.
- `scroll` with no `gui` or x/y scrolls at the middle of the game view.
- `key` is a `KeyCode` name (`W`, `Space`, `LeftShift`, `E`); a single letter or digit works too (`a`, `1`).
- x/y are full-screen pixels from the screen's top-left corner, under the notch included; the result's `view` is that screen's size. A `view screenshot` can be another size (shrunk to `max_width`, or larger on a simulated device: iPhone 17 Pro 1519×699 for a `view` of 873×401), so multiply what you read off the picture by `view.width` / the picture's width.
- It needs a running test (`playtest start`), and one real click in the game view after Studio opens (else `VIEW_NOT_READY`). No test: `NO_PLAY_TEST`.
- Keys, buttons and fingers it pressed are always released at the end, even after an error.
- The test keeps running between calls: read `playtest player`, `playtest console` or a `view screenshot` between steps, then send the next ones.

**Touch, the way a phone player plays.** Pick a phone in the Device Simulator before `playtest start` (in Edit, `StudioDeviceSimulatorService`: `ui-design` `references/device-testing.md`). Without one the touches still arrive, but the game has no thumbstick or mobile buttons, and the result says so in `note`.

- `touch_tap` (`gui` or x/y, `duration` to hold): one finger. `points: [{gui}, {x, y}, ...]`, up to 5: all at the same time.
- `touch_down`, `touch_move` (to `gui` or x/y over `duration`), `touch_up`: one `finger` (1-10, default 1) that stays down between steps, so other steps can happen meanwhile. `touch_tap` and `pinch` take fingers that are free.
- Walk with one thumb and press with the other: `[{type:"touch_down", x:95, y:270}, {type:"touch_move", x:95, y:190, duration:0.2}, {type:"touch_tap", gui:"Dash"}, {type:"touch_tap", gui:"JumpButton"}, {type:"touch_up"}]`. The thumbstick takes a finger that comes down in the lower left of the screen.
- `pinch`: `amount` is how many times as far apart the fingers end (default 2, which zooms in; 0.5 zooms out), over `duration` (0.4 s), round x/y or `gui` (default: the middle, right of the thumbstick's part). A finger that starts on a button or in the thumbstick's part of the screen belongs to that, and the camera then sees no pinch.
- It uses `VirtualInput:SendTouch`, which Roblox's API page didn't list on 2026-12-28. `NO_TOUCH`: Studio no longer has it; use mouse steps and tell the user gaxia-rbx-tools needs an update. `unknown type touch_tap`: the Studio plugin is older than the server; update and reload it.
- Checked on 2026-12-28 in a play test on the simulated iPhone 7: a character walked on the thumbstick while a HUD button and the jump button were tapped, three buttons took one tap together, and pinches zoomed the camera in and out. On the notched iPhone 17 Pro (landscape and portrait) and Galaxy A06, taps, clicks and pinches landed on their points, and so did the marks. Not checked on a real phone.

## 2. Anything else: VirtualInput in your own client code

- `UserInputService:CreateVirtualInput()` needs plugin-level security, and the input has to be sent on the play client.
- Use `playtest input` for input. Write your own VirtualInput code only for what it doesn't cover, or when one scripted run must also read game state at exact moments.
- **`playtest run` `client_code`.** `CreateVirtualInput()` works there: checked 2026-12-17 with gaxia-rbx-tools 8.3, its clicks fired a HUD button's `Activated` and toggled a Settings switch, and a camera test clicked a world button through it on desktop and on a phone in the Device Simulator. Add `virtual_pointer: true` to the run and use `GaxiaVirtualInput.click(button, {moveTime, leadTime, lingerTime})` (seconds): the game draws the same cursor, which moves to the button and presses it, and `addKey` / `keyDown(key, label?)` / `keyUp(key)` show keycaps. Held keys are released for you. A bare `SendMouseButton` draws nothing, so a picture can't show where it clicked.
- Studio also loads the gaxia-rbx-tools plugin into a running test, and `studio list` shows the test's sessions. A `script run` with `studio_target` set to the test's client session runs with the plugin's rights on the client. That route has not been run yet: confirm it on first use.
- **Probe once:** `pcall` the `CreateVirtualInput` call. On a permission error, report it. Don't work around it.
- For the `script run` route, start the test yourself (`playtest start`, after `studio who` shows no `play`), never while the user plays, and `playtest stop` it once at the end.

## 3. Gate before the first input

Every call can return without error and still do nothing. Check all three, in one call:

1. `Players.LocalPlayer` exists: the code runs on the client.
2. `workspace.CurrentCamera.ViewportSize.X > 1`. If the PC's screen is off or the window is minimized, see "Studio doesn't draw" below first. If nobody has clicked the game view since Studio started, the client's viewport is 1×1 and the mouse sits at (−1, −1): prompts never show and input goes nowhere. One real click in the game view fixes it (bringing the window forward doesn't). Ask the user for that click. Humanoid `MoveTo` and `Touched` still work without it.
3. `CreateVirtualInput()` succeeds.

### Studio doesn't draw: check the screen and the window first

**Symptom:** during a test the client's `ViewportSize` is 1×1 and `RenderStepped` never fires (count it for 2 s: 0), a window capture shows an old picture, and tests that steer the player with input, click or use the camera fail while server-only tests pass (`MoveTo` still works).

**Cause:** the PC's screen is off (Windows turns it off after some minutes without mouse or keyboard input), or the Studio window is minimized (not measured, but check it too). Studio itself isn't broken. Seen 2026-12-26: the screen had been off for hours, and the agent blamed a covered window, changed Studio settings and asked for a restart; moving the mouse was enough.

**Check both before anything else**, on the PC Studio runs on. This PowerShell only reads:

```powershell
Add-Type 'using System; using System.Runtime.InteropServices; public class Win { [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); }'
Get-Process RobloxStudioBeta | Where-Object MainWindowHandle -ne 0 | ForEach-Object { "minimized=$([Win]::IsIconic($_.MainWindowHandle))  $($_.MainWindowTitle)" }
$e = Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-Power'; Id = 566 } -MaxEvents 1 -ErrorAction SilentlyContinue
if ($e) { $d = ([xml]$e.ToXml()).Event.EventData.Data | Where-Object Name -eq 'NextSessionType'; "screen $(if ($d.'#text' -eq '1') { 'OFF' } else { 'on' }) since $($e.TimeCreated)" } else { 'screen: unknown, ask the user' }
```

**Fix:** ask the user to wake the screen (move the mouse) or restore the window, then count frames again. Don't restore or focus the window yourself, and don't change their power settings. Only when the screen is on, the window is open and there are still no frames, go on to the click of check 2, then a Studio restart.

Before a long series of tests, tell the user the screen has to stay on: it can go off halfway, and every later test fails the same way.

## 4. API facts

- `SendMousePosition(pos)`: hover, with no click.
- `SendMouseButton(pos, button, isDown, repeatCount?)`: `button` is `Enum.UserInputType.MouseButton1`, `2` or `3`. `repeatCount` 0 = single, 1 = double, 2 = triple click. A down then an up with no wait between them is one click.
- `SendPointerAction(pos, {Wheel = n, Pan = Vector2, Pinch = n})`: Wheel ±1 is one notch (+ is up), Pan is in pixels, Pinch ±0.1 zooms in or out. All zero does nothing. Each call starts a new gesture with no momentum: for several notches, loop with about 0.05 s between calls.
- `SendTouch(id, state, pos)` (not on Roblox's API page; measured 2026-12-28): `id` is a whole number from 1, `state` is `Enum.UserInputState.Begin`, `Change` or `End`. Several ids can be down at once; the game gets `TouchStarted`, `Activated` with a Touch input, and `TouchPinch`. `Cancel` throws.
- `SendMouseDelta(delta)`: relative mouse-look, +X right, +Y down. Only while `UserInputService.MouseBehavior` is `LockCenter`; set it, wait about 0.1 s, send, then set it back to `Default`, even after an error. It throws when the cursor isn't locked or the Studio window lost focus.
- `SendKey(isDown, keyCode, isRepeat?)`: `isRepeat` (a held key's auto-repeat) only for Backspace, Delete, Return, PageUp, PageDown and the arrows.
- `SendTextInput(text)`: types into the TextBox that has focus. Click the box first and wait about 0.1 s. To replace its text, send Ctrl+A then Backspace first.
- **State is tracked:** pressing a button or key that is already down throws, and so does releasing one that is up. Release everything in the error path too.
- **It throws on Roblox's own UI:** a position over the top bar, chat or menu; Tab, Escape, Backquote, F1 and F9 (bound to core actions); any key or text while a core menu or core text box has focus. Those are the user's to press.
- **Where to click.** Positions count from the full screen's corner, where a ScreenGui with `ScreenInsets = None` starts; `AbsolutePosition` counts from inside the safe area. So a button's centre is `AbsolutePosition + AbsoluteSize / 2 - full.AbsolutePosition`, with `full` such a ScreenGui. Don't add `GuiService:GetGuiInset()` instead: it leaves out the notch, so on an iPhone 17 Pro in landscape (inset 0, 58; `full` at -62, -78) every click lands 62 px left and 20 px high. `CurrentCamera.ViewportSize` leaves the notch out too: the screen's size is `full.AbsoluteSize`. `SendTouch` counts from the same corner. Measured on 2026-12-27 and 28 on a simulated iPhone 17 Pro, Galaxy A06 and iPhone 7, and on desktop.
- **ProximityPrompts:** Roblox shows one prompt per key, the nearest. Press E only after your prompt's `PromptShown` fired.

## 5. Example: click a button, then fill a text box

A `script run` body for the client session (gate from §3 first):

```luau
local Players = game:GetService("Players")
local UserInputService = game:GetService("UserInputService")

local BUTTON = "OpenNameDialog" -- unique names, so FindFirstChild can't pick the wrong one
local BOX = "NameBox"
local TEXT = "Sir Clicks-a-lot, 3rd"

local playerGui = Players.LocalPlayer:WaitForChild("PlayerGui")
local vi = UserInputService:CreateVirtualInput()
local full = Instance.new("ScreenGui") -- starts at the screen's corner, notch included
full.ScreenInsets = Enum.ScreenInsets.None
full.Parent = playerGui

local function centreOf(name: string): Vector2
	local obj = playerGui:FindFirstChild(name, true)
	assert(obj and obj:IsA("GuiObject") and obj.Visible, `{name} is missing or hidden`)
	return obj.AbsolutePosition + obj.AbsoluteSize / 2 - full.AbsolutePosition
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
full:Destroy()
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

## 8. Pictures while a run plays

`playtest run` holds Studio until it returns (no `view screenshot` meanwhile) and stops Play at the end, so take the pictures from outside, during the run. Start this PowerShell script in the background just before the run. It copies the Studio window with `PrintWindow` every `Gap` ms: it reads the window only, never moves the mouse or takes focus, and works with the window covered.

```powershell
param([string]$Dir, [string]$Title = "*Roblox Studio*", [int]$Seconds = 60, [int]$Gap = 250)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W2 { [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r); public struct RECT { public int L,T,R,B; } }
"@
New-Item -ItemType Directory -Force $Dir | Out-Null
$p = Get-Process RobloxStudioBeta | Where-Object { $_.MainWindowTitle -like $Title } | Select-Object -First 1
$end = (Get-Date).AddSeconds($Seconds)
while ((Get-Date) -lt $end) {
 $h = $p.MainWindowHandle; $r = New-Object W2+RECT; [W2]::GetWindowRect($h, [ref]$r) | Out-Null
 $b = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T); $g = [System.Drawing.Graphics]::FromImage($b)
 $dc = $g.GetHdc(); [W2]::PrintWindow($h, $dc, 2) | Out-Null; $g.ReleaseHdc($dc)
 $b.Save("$Dir\$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()).jpg", [System.Drawing.Imaging.ImageFormat]::Jpeg)
 $g.Dispose(); $b.Dispose(); Start-Sleep -Milliseconds $Gap
}
```

- `Title` must match the place's window title: with several Studios open, the first match wins.
- Files are named by Unix milliseconds. Have `client_code` return `DateTime.now().UnixTimestampMillis` for each step, then pick the frame nearest each one.
- Look at the frames you pick before reporting. With `virtual_pointer: true` they show where each click landed.

