# Style: stud UI

The look of a Roblox stud UI, and how to draw it in a mockup and build it in Studio. Read it whenever a game's
UI uses studs or the owner asks for "studs style". For notifications, don't build: use the ready kit in
[ui-handbook/components/studs](../../ui-handbook/components/studs/README.md) (stud tile and icons as PNG + SVG,
component, pitfalls); its images serve every other piece too. Keep the `ui-design` design gate, safe areas and the
structure/style split.

## What a stud is

A stud is the raised bump on a classic Roblox brick, seen from above. In a stud UI every panel, header, card and
button is a plate covered in them, like a Roblox baseplate. Many current games (Grow a Garden, Plants vs Brainrots,
and the stud-UI packs sold for them) use it.

- **Shape: a rounded square**, about 70 % of its grid cell, corner radius about a quarter of its side. Not a
  round dot: round dots read as polka dots, and owners reject them (who-is-spy, 2026-12-10).
- **Raised, lit from the top left:** a thin light edge along its top and left, a thin dark edge along its bottom
  and right. The face is the plate's own colour, at most a touch lighter.
- **A regular grid**, aligned with the plate, the same stud size on every plate of a screen. A header bar shows
  about 3 rows.
- **Over the studs:** wide diagonal light bands (about 120°, white at 12–20 % opacity), then the plate's ink
  outline. No gloss or fake reflection. None on buttons or notifications (owner, 2026-12-24).
- **Text sits on top**: a heavy rounded font (FredokaOne), white with a thick ink stroke. Small text (hints, counts)
  goes on a solid chip over the studs, never straight on them.

## In an HTML mockup

One SVG tile does every colour, because the face stays transparent and only the two edges are drawn:

```css
:root { --stud: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cdefs%3E%3Cmask id='h'%3E%3Crect width='24' height='24' fill='white'/%3E%3Crect x='5' y='5' width='16' height='16' rx='4' fill='black'/%3E%3C/mask%3E%3Cmask id='s'%3E%3Crect width='24' height='24' fill='white'/%3E%3Crect x='3' y='3' width='16' height='16' rx='4' fill='black'/%3E%3C/mask%3E%3C/defs%3E%3Crect x='5' y='5' width='14' height='14' rx='3' fill='white' fill-opacity='.10'/%3E%3Crect x='3' y='3' width='17' height='17' rx='4' fill='white' fill-opacity='.40' mask='url(%23h)'/%3E%3Crect x='4' y='4' width='17' height='17' rx='4' fill='black' fill-opacity='.32' mask='url(%23s)'/%3E%3C/svg%3E"); }
.plate { position:relative; background:var(--fill); border:4px solid var(--ink); border-radius:12px; overflow:hidden; }
.plate::before { content:""; position:absolute; inset:0; pointer-events:none;
  background:repeating-linear-gradient(120deg, rgba(255,255,255,.16) 0 46px, transparent 46px 120px), var(--stud) 2px 2px/22px 22px; }
```

The light edge is the top-left L of a rounded square (the square minus a copy shifted 2 px down-right); the dark
edge is the bottom-right L (the square shifted 1 px, minus the original). Change the tile size, not the SVG, to
make studs bigger.

## In Roblox

| Piece | Build |
|---|---|
| Plate | `CanvasGroup` with `UICorner` (it clips the tiles to the rounded corners; a Frame's `ClipsDescendants` cuts a rectangle), the fill as `GroupColor3`/a child Frame, `UIStroke` ink outline |
| Studs | **survey the game's existing assets first** (orchestrator § Global quality standards, "Assets: reuse before you make"): a stud image a header or button already uses is often see-through light and shade that takes the colour of the frame under it, so it works on every plate as is (who-is-spy, 2026-12-11: its "orange" header studs were orange only because of the frame). Only if nothing existing fits: one `ImageLabel` filling the plate: the stud tile above rendered to a 64×64 PNG with `render.py --transparent` (white and black edges with alpha, clear face), `ScaleType = Tile`, `BackgroundTransparency = 1`. One upload serves every colour: no tint needed |
| Stud size | `TileSize` in pixels from a controller, the same on every plate of a screen; pick it so each plate holds whole studs (`AbsoluteSize / n`), and keep a stud at least 6 px wide on `phone_small` or it turns into noise |
| Light bands | a second `ImageLabel` (white diagonal bands on clear, stretched or tiled on X), `ImageTransparency` about 0.8 |
| Text | `TextLabel` with FredokaOne, white, `UIStroke` ink, on top of both images; small text on a solid chip Frame |

Lint sees the stud images as decoration: hold labels and buttons to the usual contrast and touch-size rules.
