# Testing UI

## Screens to test

| Screen | Why |
|---|---|
| 600x262 full screen (only ~600x183 under the top bar) / a 20:9 Android phone like Galaxy A06 (800x360 landscape) | worst case: short, narrow, notch, bottom inset |
| iPhone with a Dynamic Island (e.g. iPhone 17 Pro, landscape) | side inset on one side |
| iPad / 4:3 tablet | wide panels look sparse; text far away |
| 1920x1080 | regressions on PC |
| Console (Xbox / PS5) | TV overscan: keep 5 % from every edge |

`ui lint` sizes don't subtract the top bar or notch: lint with the inset area (e.g. `666x285` for a
2000x900 Android) or use the Device Simulator.

## Device Simulator (Edit or Play)

```lua
local sim = game:GetService("StudioDeviceSimulatorService")
sim:SetDeviceAsync("samsung_galaxy_a06")              -- ids from GetDeviceListAsync(); pick by name from the live list (ui-design references/device-testing.md)
sim:SetOrientationAsync(Enum.ScreenOrientation.LandscapeLeft)
task.wait(0.2)                                         -- the viewport updates async
-- ... capture / measure ...
sim:StopSimulationAsync()                              -- always restore
```

- Switch the device **while a window is closed** and then open it: that reproduces stale-size bugs a
  fresh Play at the phone size hides.
- In Play, an Edit `script run` can still switch the simulator device.

## Play tests that prove something

1. **State the claim as numbers**: "the shop is open on the tick before the round flag and closed on
   the tick of it", "the bar's bottom is <= 6 px from the screen bottom".
2. **Hold the precondition**: a temporary LocalScript keeps the window open (reopens it) until the
   event, so nothing else can make the test pass by accident.
3. **Log on screen**: draw the numbers in a TextLabel at DisplayOrder 100 (a play client's output is
   not always readable from tools), and take a picture of it.
4. **Log the moment**: record the value on the tick before and on the tick of the event, not "some
   time later".
5. **Clean up**: archive the temporary scripts (disabled, in a `TMP_` folder) so the next Play doesn't
   run them.
6. **Real saves**: Studio Play on your account uses the real save. Keep the test from paying or
   moving the player when it can (an AFK / spectator flag), stop before rewards, and say what it touched.

## Quick checks in Edit

- Containment: walk a window's descendants and check every AbsolutePosition/AbsoluteSize box lies in
  its parent at the smallest Core size, ~600x183 (set the root to an offset size, check, restore).
- Data rules: run the client's categorise function on fake rows (owned, sold out, coming soon, sale)
  and print the tab each lands in; only the rows you meant to change may change.
- An Edit preview of a ScreenGui stays unstyled (0x0) until Studio renders a frame: take one
  screenshot before measuring.
- Testing a module from an Edit `script run`: Studio caches a required ModuleScript, so after you
  edit it, `require` a `:Clone()` of it (in the same folder, so siblings still resolve) to get the
  new code. Components that need `LocalPlayer` (SafeArea) only run in Play.
