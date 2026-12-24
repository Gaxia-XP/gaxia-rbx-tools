# StudNotify (studs style)

Notifications that look like toy bricks: small toasts stacked at the top right, and one announcement band from edge
to edge. The studs are only on the coloured cap and the band's rails; text always sits on a calm dark plate. The
owner picked this look from four (2026-12-24, `docs/ui-concepts/studs-kit`).

**Use it for** a game whose UI uses studs, instead of [Toast](../toast/README.md): never both, they would overlap.
What a stud is, and the style's other pieces: `ui-design/references/style-studs.md`.

| In the kit | Where |
|---|---|
| Images: stud tile and six icons (check, alert, cross, coin, bag, horn), PNG with the SVG source beside it | `assets/` |
| Drop-in component | `StudNotify.luau` |
| Making new pieces | "Make a new piece" below |
| Bugs and fixes | "Pitfalls" below |
| Do / watch / avoid | the last section |

There is no plate image on purpose: a plate is a colour, `UICorner`, `UIStroke` and `UIShadow`, so it fits any text
and takes any colour. Panels, buttons and shop cards are not in the kit yet: build them from `style-studs.md`.

## Set up

1. Copy `StudNotify.luau` (and `../motion/Motion.luau` for the pop) into the folder that holds the game's UI modules.
2. Look for a stud image the game already has. Otherwise get the owner's OK, then upload the PNGs you use from
   `assets/` **as the game's owner**: the group, for a group game.
3. In one LocalScript:

```luau
local notify = StudNotify.new({
	images = { stud = "rbxassetid://…", check = "rbxassetid://…", cross = "rbxassetid://…", coin = "rbxassetid://…", horn = "rbxassetid://…" },
})
notify:toast("+50 Coins", "good", "coin")
notify:toast("Not enough coins", "bad")
notify:announce("DOUBLE COINS", "10:00")
```

No upload yet? Leave `images` out: plain caps and rails, no icons, everything else works.

## API

| Call | What |
|---|---|
| `StudNotify.new({ images?, kinds?, anchor?, max?, duration?, bandColor?, displayOrder?, modalAttribute?, parent? })` | one per client; every field is explained in the module's `Spec` |
| `notify:toast(text, kind?, icon?, duration?)` | kinds `good`, `info` (default), `warn`, `bad`, or your own from `kinds`; `icon` replaces the kind's own. The same toast twice in a row restarts the shown one; past `max` (3) the oldest leaves |
| `notify:announce(text, detail?, duration?)` | the band, 5 s by default; `detail` is the pale gold part. A second call waits its turn |
| `notify:clear()` / `notify:destroy()` | take everything away / remove the guis too |

While a window is open (`ModalOpen`) toasts leave the corner where its close button is: top centre on short
screens, bottom centre on others. With reduced motion on, nothing slides or pops.

## Sizes (px on a 390 px tall phone; ×1.5 at 720 px, ×2 from 1050 px)

| Piece | Size |
|---|---|
| Toast | 34 tall, up to 300 wide, then it wraps; cap 34 wide with 3 × 3 studs; text 16; radius 8; outline 2; hard shadow 3; 11 between toasts |
| Band | 50 tall, 4 below Roblox's top bar; rails 11 with one row of studs, 2 px ink above and below; text 20, never under 14 |
| Colours | ink `#1E1B2A`, plate `#272438`, good `#4B9156`, info `#4A7FD0`, warn `#D0773A`, bad `#C2514F`, detail `#FFEFA8` |

## Make a new piece

**A new kind** needs no image: `kinds = { quest = { color = Color3.fromRGB(123, 92, 192), icon = "horn" } }`. Pick a
muted colour about as bright as the others, so white icons stay readable on it.

**A new icon**
1. Copy `assets/icon-check.svg`. Keep the 48 × 48 viewBox, the white fill and the ink outline (`stroke-width="7"`,
   `paint-order="stroke"`, so 3.5 shows outside the shape). Keep the shape 5 units or more from the edge.
2. Use one simple solid shape: it shows at 22 px. Inner lines are at least 3 units thick.
3. Render: `py assets/render_assets.py` (needs Pillow and Chrome or Edge). It makes a PNG of every SVG in the folder.
4. Look at it at 22 px on a cap colour, not at 128 px. Then upload it and pass its id in `images` under its name.

**A new stud tile**: edit `assets/stud.svg`. The face stays nearly clear, and only the edges are drawn: light on the
top and left, dark on the bottom and right. That is why one upload works on every colour. Leave clear space around
the stud, or neighbours join into stripes.

**A new plate** (panel, card, counter):
1. Make a mockup first and let the owner pick (`mocking-up-game-ui`; the tile is in `style-studs.md`).
2. Decide where the studs go: a header, a cap or a rail. Text goes on the plain part.
3. Give the studded part the colour and tile the stud image over it, with no tint.
4. Size the tiles so whole studs fit (side / n), about 11 px on a phone and never under 6.
5. Outline with `UIStroke`, shadow with `UIShadow`. No light bands on buttons.
6. Check it as below.

## Check it

- `ui lint screens=["all"]`. On phones, `near_edge` on the rails and the toast's `Body`, and `lopsided` on the toast,
  are expected: those parts are flush on purpose. Anything else is a real issue. The virtual screens don't run the
  module, so on bigger ones it also reports `crowded` for gaps that grow in the game.
- Lint can't see a notch. Simulate a notched phone (`ui-design/references/device-testing.md`): the band's
  `AbsoluteSize.X` must equal the full screen's, and its text must stay inside the safe area.
- Try a one-line and a three-line toast, and the longest announcement the game has.

## Pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| The band stops short of the left and right edges on a phone; fine on a PC | its ScreenGui keeps the safe-area insets | put the background in its own ScreenGui with `ScreenInsets = None`; the text stays in a `CoreUISafeInsets` one |
| The band is still cut at the notch with `ScreenInsets = None` | `ClipToDeviceSafeArea` is on by default | set it to false on the background gui only |
| The band's text is under the notch or Roblox's buttons | text and background share the full-screen gui | two guis; line them up by the difference of their `AbsolutePosition.Y` |
| A toast is hundreds of px tall in Play but right in Edit, or its cap covers only the first line | a child with a Scale height inside a frame with `AutomaticSize` | let the toast itself be the studded colour and put the plate on it, as the module does |
| A wrapped toast's text sticks out above and below | the text's frame has `AnchorPoint.Y = 0.5` inside an automatically sized parent, which then counts half its height | lay it out with a `UIListLayout`; no anchor |
| Every toast is 12 px too tall | `UISizeConstraint.MinSize` and `UIPadding` on the same automatic frame add up | put the minimum on the label |
| Toasts run off the left edge on a portrait phone | the scale came from the screen's height | scale from its short side |
| Studs are cut in half at the edge of a cap | the tile size doesn't divide the plate | cap side / 3, rail height / 1 |
| Studs look like stripes or noise | studs under 6 px, or a tile without clear space around the stud | fewer, bigger studs |
| Images are blank in the live game but fine in Studio | a user account owns them and the game belongs to a group | upload them as the group |
| The band freezes half way, or comes back after `clear()` | a tween that is still running overwrites the position | cancel it before setting the position |

## Do, watch, avoid

**Do**
- Keep studs to one small, coloured part of each piece, and let its colour say what happened.
- Keep text on the dark plate: white, 16 px or more on a phone, a few words ("Bag is full").
- Use the band for the whole server (an event, a double-coins hour), and toasts for this player.
- Give every kind its icon as well as its colour: red and green look alike to some players.

**Watch**
- Three toasts end just above the jump button on a phone. Long, wrapped ones reach lower: keep them to one line, or
  lower `max`.
- The band covers the top 50 px of play. Keep it for seconds; a countdown that stays belongs in the HUD.
- Announcements over about 45 characters don't fit a portrait phone, even at 14 px.
- Many rewards in one second: add them up into one toast.

**Avoid**
- Studs under text, or on the whole toast.
- Light bands, gloss or a white top edge on buttons and toasts: the owner rejects fake reflections.
- Bright, saturated plates: the owner wants colours that are easy on the eyes.
- Round dots instead of rounded squares.
- Toasts in the bottom corners of a phone, or a second toast stack.
