# SafeArea

Measures the screen as the player sees it, from always-on probe guis (never stale).

**Use it when** you place anything near an edge, lay out in code, put a bar at the bottom of a phone
screen, or need to know "phone / short / touch".

## API

| Call | Returns |
|---|---|
| `SafeArea.get()` | the shared instance (makes 3 probe ScreenGuis named `SafeAreaProbe_*` once) |
| `area:rect(mode)` | `pos, size` of `"Full"`, `"Core"` (default) or `"Device"` |
| `area:insets(mode)` | `{top, bottom, left, right}` px of that area inside the full screen (default `"Device"`) |
| `area:isShort(threshold?)` | full height < `SafeArea.SHORT_HEIGHT` (560) |
| `area:isTouch()` | `PreferredInput == Touch` |
| `area:touchKeepOut()` | rects of the thumbstick / jump button (measured from TouchGui, else estimated) |
| `area:fitsOutside(frame, rects?)` | the frame avoids those rects |
| `area:onChanged(fn)` | runs after size, insets, orientation or input type change (batched per frame) |
| `area:topBar()` | `pos, size` of the free part of Roblox's top bar row (`GuiService.TopbarInset`) |
| `SafeArea.dockTopBar(frame, align?)` | keeps `frame` (a timer or round chip; currency goes above the side menu) in that row (`"Left"` after Roblox's buttons, `"Center"`, `"Right"`); `frame` in a Full gui; returns a stop function |
| `SafeArea.sinkToBottom(gui, frame)` | moves `frame` down by the bottom inset; returns a stop function |
| `SafeArea.bindShort(frames, threshold?)` | tags frames `Short` while short; returns a stop function |

## Customize

- `SafeArea.SHORT_HEIGHT` for your "phone layout" switch.
- `estimatedKeepOut` holds the fallback numbers for the touch controls.

## Use cases

- Hotbar / ability bar flush with the bottom on phones: `sinkToBottom`.
- A popup that must not open under the jump button: check `fitsOutside` and move it up.
- A window layout done in code: read `rect("Core")` in its open function instead of the gui's size.
- Debug overlay: print `insets("Device")` and `rect("Core")` on a phone simulator.

## Bugs it prevents

- Layout from a disabled gui's stale AbsoluteSize (see guide/bugs-and-fixes.md).
- A bottom bar floating above the gesture bar.
