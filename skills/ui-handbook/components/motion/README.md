# Motion

One motion language for the whole UI, on UIScale only (never Position / Size / Visible).

## API

| Call | What |
|---|---|
| `Motion.show(panel, open, root?)` | pop in (show `root`, scale 0.85 → 1) / pop out (→ 0.9, then hide `root`) |
| `Motion.pop(target, from?)` | one-shot pop-in (new card, new page) |
| `Motion.bump(target, peak?)` | attention bump (coins arrived, badge changed) |
| `Motion.countTo(label, to, format?, from?)` | count a number up or down; first call shows it at once |
| `Motion.bindPress(button, target?)` | squash while held, spring back on any release |
| `Motion.scaleOf(target, name?)` | the UIScale it animates (nil if the target has a different one) |
| `Motion.formatNumber(n)` | `12345 -> "12,345"` |

Tune: `Motion.T` (TweenInfos: open, close, press, release, bump, count) and `Motion.SCALE`.

## Use cases

Window open/close (WindowStack calls `show`), shop card entrance, coin counter, level-up bump, button
feel everywhere, a badge that bumps when its count rises.

## Rules

- One UIScale per object. A button that already has one: squash an inner `Face` frame
  (`bindPress(button, face)`).
- Don't tween Position/Size of elements a layout or StyleSheet also sets; tween UIScale.
