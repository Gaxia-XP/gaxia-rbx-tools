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
`SideRail.DEFAULT_STYLE`: `buttonHeight` (share of screen height, default 0.105), `shortButtonHeight` (0.15), `gap`, `perRow`,
`edge`, `centerY`, `touchMargin` (touch: the gap under the top bar and above the thumbstick, 0.03 of the height, at least 4 px), `touchSpace` / `minTouchSpacePx` (touch: the gap between stacked rows, 0.04 of the height, at least 10 px; shrinks only on a phone too short for it), `minButtonPx` (44), `touchTopY`, `corner`, colours, `font`,
`headerPill` (a header item's height as a share of one button, 0.4) and `minHeaderPx` (20).

`header = { pill1, pill2 }`: GuiObjects you build and theme (icon + number); SideRail sets their Size
(the rail's width, at least 4 pills wide for "999,999") and stacks them. On PC the header + buttons
block is centred at `centerY`; on touch it is centred in the free band between Roblox's top bar and
the thumbstick, with `touchMargin` at both ends, so it never presses against either. On a phone the pills,
and the pills and the buttons, are `touchSpace` apart (plus room for a badge breaking out of a button),
so they read as separate rows instead of one stuck-together column. Where a stack doesn't fit
in the band (two currencies on a 600x262 phone), the pills go side by side in one row.

## Use cases

- Main HUD menu (Shop / Bag / Pets / Quests / Settings) with badges for things to claim.
- Admin or debug tools on the right: `centerY`, put it in its own parent anchored right.
- A quick-select bar: `perRow = 1`, a short list.

## Customize the look

Change `DEFAULT_STYLE` once, or replace `makeButton` with your own template (keep `Face` for the press
squash and `Badge` for `setBadge`). Buttons are `buttonHeight` (0.105) of the screen height, and
`shortButtonHeight` (0.15) on short screens, and never under `minButtonPx` (44 px): a 600x262 phone has
only ~183 px under the top bar. On a phone, fewer buttons on the left (`touchKeep`; one row by
default on short screens) beats smaller ones. On touch the right rail takes as many rows as fit
above the jump button and lays the rest sideways, so it never reaches the jump button.
