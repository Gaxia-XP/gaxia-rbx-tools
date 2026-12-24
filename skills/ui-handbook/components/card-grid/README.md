# CardGrid

Data-driven item cards for any list screen: you give items, a `key`, and a `render(card, item)`; it
lays out, sizes the scroll canvas, reuses cards by key, filters, and pages.

## Modes

- `"grid"`: vertical ScrollingFrame; columns = as many `minCardWidth` px cards as fit; cells in px from
  the view width; canvas sized in code (no AutomaticCanvasSize).
- `"pages"`: fixed `columns x rows` per page, `<` `>` buttons (wrap around, 44 px floor) and dots.

## API

| Call | What |
|---|---|
| `CardGrid.new(spec)` | `spec = { parent, mode?, key, render, build?, onActivate?, cardAspect?, gap?, minCardWidth?, columns?, rows?, emptyText? }` |
| `spec.onContentHeight(px)` | after each layout: the height the cards need at this width; wire it to `Panel:fitHeight` |
| `grid:setItems(items)` | new data (cards with the same key are reused, others removed) |
| `grid:setFilter(fn?)` | tabs, search, "owned only"; resets to page 1 / top |
| `grid:refresh()` | re-render after the data inside items changed |
| `grid:relayout()` | recompute sizes (call after enabling a gui that was off; also runs on resize) |
| `grid:setOptions({ cardAspect?, minCardWidth?, columns?, rows? })` | change sizes later, e.g. on `SafeArea:onChanged`: `grid:setOptions({ minCardWidth = if short then 110 else 165 })` |
| `grid:setPage(n)` / `pageCount()` / `cardOf(key)` / `destroy()` | — |
| `CardGrid.defaultCard()` | the plain card: `Image`, `Title`, `Footer` |

## Use cases

Shop, inventory, pet / unit collection, badge book, quest log (one wide column), server browser, trade
offer list, crafting recipes, leaderboard rows. See guide/use-cases.md §2-4 and the conversion table.

## Customize

- Own card: `build = function(item) return template:Clone() end`, then fill it in `render`.
- Card shape: `cardAspect` (0.75 tall card, 1 square, 4.5 wide row).
- Selected / equipped look: set it in `render` from your data, not by remembering clicks.

## Bugs it prevents

Unreachable first cards (centred overflow), short canvases (Scale gaps, late sizing), wheel zooming the
camera (`Active`), stale sizes after opening (`relayout`).
