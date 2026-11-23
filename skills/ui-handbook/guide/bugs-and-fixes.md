# UI bugs and fixes

Search this page for the symptom before you debug. Each row was a real bug in a shipped game.

## Layout and size

| Symptom | Cause | Fix |
|---|---|---|
| A window opens with buttons off screen or misplaced on phones only, fine on PC | Layout read the ScreenGui's AbsoluteSize in the frame it was enabled: a disabled gui keeps the size it had last time (even a portrait size from app start), and the open tween already flew to the wrong spot | Measure an always-on gui with the same insets (`SafeArea:rect`); if positions change while open, play a 0 s tween on the moved elements to cancel the running slide |
| Same, and `AbsolutePosition` also looks one inset off in the Enabled handler | The origin is stale too | Read `.Position` or the probe, not the gui |
| A bottom bar floats ~20 px above the screen edge on phones | Core gui stops above the bottom inset | `SafeArea.sinkToBottom` |
| An element is 0x0 | `UIAspectRatioConstraint` (FitWithinMaxSize) with a Size scale of 0 on one axis; or a style link with no sheet | Give both scales a value; check `StyleLink.StyleSheet` |
| A row of items hangs past its box | Item scales + (n-1) x padding > 1 - paddings | Make the sum fit, or give the stretchy item a `UIFlexItem` Fill |
| A wrapping row jumps to a new line on the smallest phone | A pixel floor (44 px MinSize) grew the items | Reach 44 from Scale at the smallest size, or `Wraps = false` |
| Buttons are under 44 px on the smallest phone only | A Scale share picked for one phone height (0.17 x 262) on a screen with less room under the top bar (183 px) | A px floor reached from Scale: `math.max(share, 44 / parentHeight)` (SideRail `minButtonPx`); fewer buttons beat smaller ones |
| A layout stays in its phone or PC shape after the screen changes size | It recomputed on `Camera.ViewportSize`, which can fire before the probes measured the new screen (`isShort` still old) | Lay out again on `SafeArea:onChanged` (deferred until the probes have the new size) |
| An emoji icon (coin, gear) renders tiny, or as a blank box | Emoji glyphs don't scale like text, and some (a gear with the variation selector) don't render | Use a text symbol (`$`) or an ImageLabel icon |
| Text is unreadably small on phones | TextScaled with a box too short for the min size | Taller box or fewer words on `Short`; `UITextSizeConstraint.MinTextSize` |

## Scrolling lists

| Symptom | Cause | Fix |
|---|---|---|
| The first cards can't be scrolled to | Row centred (`HorizontalAlignment = Center`) and wider than the frame: it spills off both ends | `Left` alignment for anything that can overflow |
| The last cards are cut off | `AutomaticCanvasSize` short: Scale paddings in a canvas, cards sized a few frames late by a style sheet, or a sheet rule re-applying the canvas | Offset gaps; size the canvas in code after layout (CardGrid does); keep CanvasSize out of style rules |
| Cards shrink when the canvas grows | Cells sized by a Scale of the canvas | Cell size in px from the view's width (CardGrid) |
| The mouse wheel zooms the camera instead of scrolling | `ScrollingFrame.Active = false` | `Active = true` |
| A board's scroll jumps back on its own | A timer resets `CanvasPosition` | Pause the timer while the player scrolls |

## Windows and state

| Symptom | Cause | Fix |
|---|---|---|
| A window stays open when the round starts and covers the game | Nothing closes windows on game events | `WindowStack.closeAllWhenAttribute(player, { "InRound" })`; adopt windows other scripts own |
| Two windows open on top of each other | Each window toggles itself | WindowStack `exclusive` (default) |
| The hotbar or a HUD bar covers a window on a phone | Always-on bars stay up | Hide them while `ModalOpen` is true |
| A close button can't be clicked | An overlay with a higher DisplayOrder sits on it | Overlays below the windows' DisplayOrder |
| An item the player owns shows under "Coming soon" | The category came from a per-player flag (`available` is false for an owned item too) | Categorise by the server's own field (`soon`, `category`); per-player flags only change the card's button |

## Motion

| Symptom | Cause | Fix |
|---|---|---|
| A pop does nothing, or the element is the wrong size after it | A second UIScale on the same object: scales multiply | One UIScale per object; Motion skips objects that have another one |
| A button stays squashed | The release was missed (finger slid off) | Release on any `InputEnded` (Motion does) |
| A number counts up from 0 every join | The first value was animated | Show the first value at once (Motion.countTo does) |
| Layout snaps back after a tween | Two writers on Position/Size (a tween and a layout pass, or code and a style sheet) | Tween only UIScale, or own the property in one place |

## Style sheets (when the project uses `ui-design` StyleSheets)

| Symptom | Cause | Fix |
|---|---|---|
| A style rule does nothing on one element | A property set on the instance beats every rule | Reset it to the default on the instance, or set it there on purpose |
| A `::UISizeConstraint` rule does nothing | The element already has a real child of that class | Edit the real child |
| A removed rule still matches | The StyleRule instance is still in the sheet | Destroy it; grep the sheet for selectors naming moved elements |

## Testing traps

| Symptom | Cause | Fix |
|---|---|---|
| A play test "passes" without showing the fix | The precondition never held (the window was already closed when the event came) | Make the test hold its precondition until the event and log the state just before and after |
| Odd input in your play test (the character moves, toggles fire) | Another session or person drives the same Studio | Check who is active; make the test assert its own state every tick |
| Studio Play kicks your live game | Play loads the real save and takes its session lock | Close the live game first (a tray process with `--launch-to-tray` is not a game) |
