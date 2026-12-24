# Panel

Window chrome: a centred panel with a title bar, a close button and a `body` to fill. It lays itself
out in px from its parent on every screen change, so it is right on a phone and on a monitor.

**Use it for** every window: shop, inventory, daily rewards, settings, quests, a confirm dialog.

## API

| Call | What |
|---|---|
| `Panel.new({ parent, title, width?, shortWidth?, maxHeight?, headerPx? })` | a hidden panel in `parent` |
| `panel.frame` / `body` / `header` / `title` / `close` | the parts; give `frame` to WindowStack as `root` |
| `panel:fitHeight(contentPx?)` | only as tall as the body content needs (capped); nil = max height |
| `panel:relayout()` / `destroy()` | — |

- Width: 0.6 of the screen on PC (side menus stay visible), 0.94 on short screens.
- Height: 0.82 (short: 0.96) of the screen at most; with `fitHeight`, just what the content needs.
- Title bar: 11 % of the max height, at least 46 px, so the close button stays >= 36 px.

## Rules

- Put every panel in **one always-enabled ScreenGui** ("Windows", CoreUISafeInsets, DisplayOrder above
  the HUD) and show/hide the panel. A ScreenGui disabled while closed reports a stale size when it opens.
- Wire `fitHeight` to the content: CardGrid `onContentHeight = function(h) panel:fitHeight(h) end`.
- Hide what would poke out under it: `WindowStack.hideWhileModal({ actionButton })`.

## Use cases

Shop and inventory (`guide/use-cases.md` §3-4), a 7-day reward row (§5: the window is one row tall),
a settings list (rows in `body` with a UIListLayout, `fitHeight(list.AbsoluteContentSize.Y)`).
