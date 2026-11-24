# Device testing with the Studio Device Simulator

Load after `ui lint` is clean, to check a GUI on real devices: the notch, the top bar, the home bar, portrait, TV overscan, VR, or a GUI that only exists in Play.

`ui lint screens=[...]` lays the GUI out on virtual ScreenGui sizes. It is cheap and leaves Studio as it was, but it has no notch, top bar or overscan. The Device Simulator resizes Studio's own viewport to a real device, safe areas included. Lint first; simulate only what lint can't show.

## 1. Before you switch

1. **Ask first.** The simulator resizes the viewport the user is looking at. Never run it while the user is working in the viewport or playing.
2. **Read the settings** (one `script run`) and put them at the top of your report:
   - `StarterGui.ScreenOrientation`: `LandscapeSensor`/`LandscapeLeft`/`LandscapeRight` = landscape only; `Sensor` = test portrait too; `Portrait` = portrait only.
   - On each ScreenGui: `ScreenInsets`, `IgnoreGuiInset`, `ClipToDeviceSafeArea`, `SafeAreaCompatibility`, `Enabled`. What each inset mode means is in the ui-handbook's `guide/screen-and-safe-area.md`.
3. **Edit or Play?** If StarterGui is empty or everything in it is hidden, the game builds its GUI at runtime: use the Play path (§5). If several screens exist and the user didn't name one, ask which.

## 2. StudioDeviceSimulatorService facts

It needs plugin security, so call it from `script run` (game scripts can't). Verified in Edit on Studio 4f087c32 (2026-10-17): the service answers, and the list holds 45 devices.

- Every method yields. Wrap each call in `pcall`.
- `GetDeviceListAsync()` returns internal ids (`iphone_17_pro`), not display names. Match on `GetDeviceInfoAsync(id).Name`. The list changes with Studio versions: read it each time.
- The info table holds `DeviceId`, `Name`, `Width`, `Height` (landscape pixels), `PixelDensity`, `ResolutionScale`, `DeviceForm` (`Phone`, `Tablet`, `Desktop`, `Console`, `VR`), `IsCustom`, `PortraitKeyboardHeight`, `LandscapeKeyboardHeight`. It has no safe-area insets.
- `"default"` means no simulation: `GetDeviceAsync()` returns it, `SetDeviceAsync("default")` stops. Never pass it to `GetDeviceInfoAsync`.
- Wait about 0.2 s after any setter before measuring; the viewport updates later (0.1 s is sometimes too short).
- `SetDeviceAsync` resets resolution and DPI overrides and keeps the orientation.
- **Orientation after the device.** `SetOrientationAsync` errors with "orientation can only be set on mobile devices" while a desktop device is active (2026-11-10). Set the phone first, then the orientation. Values: `LandscapeLeft` (default), `LandscapeRight`, `Portrait`.
- `SetResolutionAsync(w, h)`, `SetPixelDensityAsync`, and the getters `GetResolutionAsync`, `GetPixelDensityAsync`, `GetScalingModeAsync` all error when no device is active. Resolution is landscape-first (w = long side, up to 7680 × 4320) whatever the orientation.
- DPI (72–10000) changes only how big the viewport looks on the monitor, never `Camera.ViewportSize`.
- **Never call `SetScalingModeAsync`.** The scaling mode persists forever; nothing resets it.
- `CreateDeviceAsync({Name, Width, Height, PixelDensity, DeviceForm?, ResolutionScale?, ...})` makes a custom device (its id is its `Name`; `DeviceForm` defaults to `Phone`). Custom devices are saved to disk and survive a Studio restart: `RemoveDeviceAsync` every one you create. Built-in devices can't be updated or removed.
- `ConfigurationChanged` fires with no arguments on every setter and when the user clicks in the simulator UI.
- Setters error on the Play server; getters work everywhere. Set the device in Edit before Play.

## 3. Pick the devices

Four or five, unless the user asks for more. Pick by `DeviceForm` and name from the live list:

| Slot | Pick | What it catches |
|---|---|---|
| Phone | the newest phone (highest number in the name; Pro over plain) | the notch or Dynamic Island on one side in landscape, the home bar |
| Low end | the lowest resolution in the list (e.g. Galaxy A06, 800×360) | fixed-pixel UI eating the screen, small touch targets |
| Tablet | the newest tablet | sparse layouts, text too small at arm's length |
| Console | any Xbox or PS device | 5–10 % TV overscan on every edge, reading from about 3 m; PS5 is 1920×1440, not 16:9 |
| VR | the newest Quest | a nearly square view (about 688×736); players look at the centre |

The user gave an exact size ("1440x900")? Create a custom device for it, and remove it at the end.

## 4. The Edit-mode check

Measure; don't judge positions from screenshots. One `script run` per device:

```luau
local sim = game:GetService("StudioDeviceSimulatorService")
local StarterGui = game:GetService("StarterGui")
local DEVICE = "iPhone 17 Pro" -- display name from the live list
local MIN_TOUCH = 44
local SLACK = 2 -- px allowed past an edge

local function findDevice(name: string): string?
	for _, id in sim:GetDeviceListAsync() do
		if sim:GetDeviceInfoAsync(id).Name == name then
			return id
		end
	end
	return nil
end

local report = {}
local ok, err = pcall(function()
	local id = findDevice(DEVICE)
	assert(id, `no device named {DEVICE}`)
	sim:SetDeviceAsync(id)
	task.wait(0.2)
	local view = workspace.CurrentCamera.ViewportSize
	table.insert(report, `viewport {view.X}x{view.Y}`)
	for _, gui in StarterGui:GetChildren() do
		if not (gui:IsA("ScreenGui") and gui.Enabled) then
			continue
		end
		for _, obj in gui:GetDescendants() do
			if not (obj:IsA("GuiObject") and obj.Visible) then
				continue
			end
			local p, s = obj.AbsolutePosition, obj.AbsoluteSize
			local issues = {}
			if p.X < -SLACK or p.Y < -SLACK or p.X + s.X > view.X + SLACK or p.Y + s.Y > view.Y + SLACK then
				table.insert(issues, "off-screen")
			end
			if (obj:IsA("TextLabel") or obj:IsA("TextButton") or obj:IsA("TextBox")) and not obj.TextFits then
				table.insert(issues, "text cut")
			end
			if obj:IsA("GuiButton") and (s.X < MIN_TOUCH or s.Y < MIN_TOUCH) then
				table.insert(issues, "small target")
			end
			if #issues > 0 then
				table.insert(report, `{obj:GetFullName()} [{p.X},{p.Y} {s.X}x{s.Y}] {table.concat(issues, ", ")}`)
			end
		end
	end
end)
pcall(function()
	sim:StopSimulationAsync() -- always, even after an error
end)
if not ok then
	table.insert(report, `error: {err}`)
end
return table.concat(report, "\n")
```

- **Coordinate spaces.** In Edit under the simulator, `Camera.ViewportSize` is the safe area, not the device: iPhone 17 Pro landscape reads 749×381, not 874×402. A full-screen frame in a `ScreenInsets = None` gui measured 873×401 at (−62, −20). So a None gui's negative position is the notch, not a bug: check those against the device size instead. In Play the core origin sits 78 px below the None origin (20 notch + 58 top bar), while `GuiService:GetGuiInset()` says 58. Compare boxes from one space only.
- An Edit preview can stay unlaid-out (0×0) until Studio draws a frame: take one `view screenshot` first if every size reads 0.
- **Portrait** (only when the orientation setting allows it): after `SetDeviceAsync(phone)`, `SetOrientationAsync(Enum.ScreenOrientation.Portrait)`, wait, measure. `ViewportSize.X < Y` there; `GetResolutionAsync()` stays landscape.
- Then one `view screenshot` per device for what numbers miss (overlap, crowding, readability).

## 5. The Play path (GUIs made at runtime)

Only with the user's OK, and never while they play.

1. Set the device in Edit (§4 without the stop).
2. `playtest run` with `client_code` that waits for the GUI, then walks `PlayerGui` and returns the same boxes. That gives live numbers with nothing added to the place, instead of a verifier LocalScript left in StarterPlayerScripts.
3. Or `playtest start`, wait 5–8 s, `view screenshot`, `playtest console channels=["Error","Warning"]`, `playtest stop`.
4. `StopSimulationAsync()` from `script run` in Edit.

## 6. Judge and report

Flag each of these (pass/fail):

1. A box more than 2 px past the edge of its area.
2. `TextFits == false`.
3. A button under 44×44 px.
4. A fixed-pixel (Offset) container wider or taller than the smallest viewport.
5. A button or text under the notch: a None or DeviceSafeInsets gui with `ClipToDeviceSafeArea` off.
6. On console, anything interactive or readable within 5 % of an edge.
7. Siblings that overlap without one being a deliberate overlay (higher ZIndex).

Not bugs: a layout reflowing on a narrow screen, Scale elements shrinking, a fixed-size element staying the same size (unless it overflows). Something that vanishes on small screens may be deliberate: report it, don't judge it.

Report the settings line, then one row per device (name, device px, viewport px, issues with the overflow in px, e.g. "Rank ends at x=754, viewport 748: 6 px over"), then a fix per issue. Fixes and their causes are in the ui-handbook's `guide/bugs-and-fixes.md`: Offset → Scale with a `UISizeConstraint`; cut text → `TextScaled` + `UITextSizeConstraint` or a shorter label; small target → a 44 px `MinSize`; overlap → a layout object; notch → CoreUISafeInsets.

## 7. Leave nothing behind

1. `SetOrientationAsync(LandscapeLeft)` if you changed it, then `StopSimulationAsync()`. Check `GetDeviceAsync() == "default"`.
2. `RemoveDeviceAsync` each custom device you created.
3. Tell the user the viewport is back to normal.
