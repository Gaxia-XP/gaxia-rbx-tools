# SideRail

A side column of square menu buttons in rows of N (label, icon, colour, badge count). On touch it keeps
the first `touchKeep` buttons on the left and moves the rest to a top-right rail, so the thumbstick
corner stays free. Sized from the screen height (Scale + aspect constraint). Currency pills go in
`header`: stacked directly above the left buttons as one block, the layout players know from popular
simulators (left side, mid-height), never in the top centre of the play view.

## API

| Call | What |
|---|---|
| `SideRail.new({ parent, buttons, header?, touchKeep?, style? })` | builds `SideRailLeft` / `SideRailRight` (and `SideRailHeader`) frames under `parent` |
| `rail:button(id)` | the TextButton (its visuals are in `Face`) |
| `rail:setBadge(id, n?)` | red count on the corner; nil / 0 hides it; 100+ shows "99+" |
| `rail:relayout()` | re-split and resize (runs by itself when PreferredInput, the parent's size or SafeArea change) |
| `rail:destroy()` | — |

`buttons = { { id, label?, icon?, color?, onClick } }`. `style` overrides any of
`SideRail.DEFAULT_STYLE`: `buttonHeight` (share of screen height, default 0.105), `shortButtonHeight` (0.17), `gap`, `perRow`,
`edge`, `centerY`, `touchCenterY` (the left rail on touch: 0.33, above the drawn thumbstick), `minButtonPx` (44), `touchTopY`, `corner`, colours, `font`,
`headerPill` (a header item's height as a share of one button, 0.42) and `minHeaderPx` (24).

`header = { pill1, pill2 }`: GuiObjects you build and theme (icon + number); SideRail sets their Size
(the rail's width, at least 4 pills wide for "999,999") and stacks them. On PC the header + buttons
block is centred at `centerY`; on touch the buttons keep their place above the thumbstick and the
header grows upward. Where a stack doesn't fit above the buttons (two currencies on a 600x262 phone),
the pills go side by side in one row.

## Use cases

- Main HUD menu (Shop / Bag / Pets / Quests / Settings) with badges for things to claim.
- Admin or debug tools on the right: `centerY`, put it in its own parent anchored right.
- A quick-select bar: `perRow = 1`, a short list.

## Customize the look

Change `DEFAULT_STYLE` once, or replace `makeButton` with your own template (keep `Face` for the press
squash and `Badge` for `setBadge`). Buttons are `buttonHeight` (0.105) of the screen height, and
`shortButtonHeight` (0.17) on short screens, and never under `minButtonPx` (44 px): a 600x262 phone has
only ~183 px under the top bar. On a phone, fewer buttons on the left (`touchKeep`; one row by
default on short screens) beats smaller ones. With 6+ buttons on the smallest phone, the right
rail can reach the jump button: keep the menu to 4 buttons there, or check with
`SafeArea:fitsOutside(button)`.
