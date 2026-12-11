# Screen, size, position and safe areas

## Size: Scale for layout, Offset for limits

- Sizes, positions and gaps are **Scale** (a share of the parent), so a layout keeps its proportions
  from a 600x260 phone to a 1920x1080 monitor.
- **Offset (px) only for limits**: the 44 px touch floor (`UISizeConstraint.MinSize`), text limits
  (`UITextSizeConstraint`), stroke thickness, and gaps *inside a scrolling canvas* (a Scale gap there
  is a share of the canvas, so the automatic canvas comes out short).
- **Keep shapes with `UIAspectRatioConstraint`**: square buttons, icons, cards, panels. With
  `FitWithinMaxSize` give both Size scales a value above 0 (an X scale of 0 renders 0x0); size by the
  height (`DominantAxis = Height`) when the element should be the same share of a short and a tall
  screen.
- **AnchorPoint (0.5, 0.5) on every element** unless a written reason needs another (a bar pinned to
  the bottom edge: (0.5, 1)). Size and position tweens, `UIScale` pops and `Rotation` work from the
  anchor, so a corner anchor makes animations grow sideways. Position is the centre: centred is
  `Position (0.5, 0, 0.5, 0)`.
- **Text**: `TextScaled` + `UITextSizeConstraint` (min 12-14, max 28-36). The box height sets the
  size, so check the smallest phone renders at least the minimum.

## The three screen areas

Every ScreenGui picks one with `ScreenInsets` + `IgnoreGuiInset`. Their AbsolutePositions are in one
shared space, so you can subtract one area from another (SafeArea does this).

| Area | Settings | Use it for |
|---|---|---|
| **Full** | `ScreenInsets = None`, `IgnoreGuiInset = true` | full-bleed backdrops, screen flashes, measuring the real screen. Not for buttons or text: they can hide under the notch and the top bar |
| **Core** (default) | `CoreUISafeInsets`, `IgnoreGuiInset = false` | HUDs, menus, windows. Below the Roblox top bar, inside the notch |
| **Device** | `DeviceSafeInsets`, `IgnoreGuiInset = true` | a bar that shares the top bar's row; GUIs whose px must equal `Camera.ViewportSize` px (aim reticles: the viewport counts device-safe px) |

### When to ignore the top bar inset

Roblox's top bar row (its menu, chat and backpack buttons) is about 58 px tall on a phone. A Core gui
starts *under* it, so a currency pill at the top of a Core gui sits ~60 px down in the play view, and
on a landscape phone (180-300 px of Core height) that is over the character's head. The free part of
that row is `GuiService.TopbarInset` (between Roblox's left and right buttons):

- **Put there:** a small round status: a round timer, round number, players left.
  `SafeArea.dockTopBar(chip, "Left" | "Center" | "Right")` in a Full gui.
- **Not there, and not at the top centre either: currency.** Currency pills go on the left, stacked
  directly above the side menu as one block (SideRail `header`), mid-height: the place players know
  from popular simulators, and out of the play view.
- **Never there:** buttons people press often (the row is crowded on phones), anything wider than
  the free part, anything under Roblox's own buttons.
- **Full screen (ignore every inset):** backdrops, fades, flashes, loading screens.

`ClipToDeviceSafeArea` (default true) clips what draws outside the device-safe area. Turn it off
only for a gui you deliberately push into an inset (the bottom bar below).

## Phone dead zones

On a landscape phone these are covered or awkward. Keep buttons and info out of them while playing:

| Zone | Where (landscape phone, short side <= 500 px) | Who owns it |
|---|---|---|
| Top bar | top ~58 px of the full screen | Roblox menu, chat, (left) and leaderboard (right, PC) |
| Notch / cut-out | one side, 30-50 px | device; a Core gui is already inside it |
| Bottom inset | bottom ~20 px | gesture bar; a Core gui stops above it |
| Thumbstick | the drawn stick about (29..103, H-93..H-19) px: keep (0..130, H-93..H) free plus a few px of margin. Its touch area is the left 40 %, lower 2/3: a button there still works (it wins the touch), but that spot can't start a move, so keep the menu small there | movement |
| Jump | about (W-130..W-60, H-125..H-55) px; keep (W-140.., H-140..) free | jumping |
| Centre | the middle third | the game itself: no always-on bars there on a phone |

- Large screens (short side > 500 px) draw the controls bigger: jump 120 px near (W-170, H-210).
- **Measure instead of guessing**: `SafeArea:touchKeepOut()` returns the real rects of Roblox's
  TouchGui when it exists and the estimates above otherwise; `SafeArea:fitsOutside(frame)` checks a
  frame against them.
- On touch, **move** a crowded side menu (SideRail does it: the rest of the buttons go to the top
  right) instead of shrinking it below the touch floor.

## Short screens

A landscape phone is about 260-430 px tall, and the Core area under the top bar about 180-370 px. Treat full height under ~560 px as "short":
`SafeArea.bindShort(frames)` tags them `Short`, and `.X.Short` style rules (or your code) switch to the
short layout: windows nearly full height, one row of cards, fewer always-on bars.

## Touch targets

- 44 px is the floor on the smallest phone. Reach it from the element's own Scale on the smallest
  screen (a 600x262 phone leaves ~183 px of height under the top bar); a `MinSize` floor that kicks in can push a wrapping row into a new
  line or out of its card.
- Leave a stroke's width + 4 px between a button and its container's edge: a Border `UIStroke` draws
  outside the box.

## Layers

- One ScreenGui per layer, increasing `DisplayOrder`: HUD (0-10) < windows (20-40) < popups and
  toasts (50) < debug tools. An always-on overlay above the windows covers their close buttons.
- Hide the HUD's bottom bar or hotbar while a window is open (WindowStack sets `ModalOpen`), instead
  of making room for it with a pixel offset.

## Bottom bars on phones

A Core gui stops above the phone's bottom inset, so a bar at its bottom floats about 20 px above the
screen edge. `SafeArea.sinkToBottom(gui, frame)` moves the bar's root frame down by the measured inset
and turns the gui's `ClipToDeviceSafeArea` off; the gui keeps its side insets (notch). PCs measure 0.
