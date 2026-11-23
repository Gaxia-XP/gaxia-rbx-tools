# Theme

One look for the whole UI. Every component in the folder (Panel, SideRail, CardGrid, Toast) styles
itself through it; without it they fall back to a plain wireframe look.

**Use it for** every project, before anything is built.

## API

| Call | What |
|---|---|
| `Theme.use("Cartoon" \| "Clean" \| "Neon" \| tokens)` | pick the look; call it first |
| `Theme.get()` | the current tokens (`panel`, `header`, `card`, `accent`, `good`, `bad`, `warn`, `muted`, `text`, `font`...) |
| `Theme.surface(frame, color?)` | fill + rounded corners + outline + bottom tone + darker lip + drop shadow, all as styling objects inside the element (`UICorner`, `UIStroke`, `UIGradient`, `UIShadow` x2 named `Theme*`); its own text stays visible; call again to recolour |
| `Theme.fade(frame, 1 \| 0, seconds?)` | fade a themed element out / in: background, text, outlines and shadows together (returns the Tween) |
| `Theme.text(label, role?)` | font, colour, outline by role: `title`, `body`, `value`, `button` (on a coloured surface), `dim` |
| `Theme.shade(color, amount?)` | a darker colour (lips, pressed states) |

## Presets

| Preset | Fits | Look |
|---|---|---|
| Cartoon | simulator, tycoon, obby, pets, kids | Fredoka One, cream panels, orange title bar, thick dark outline, inset lip + hard 4 px shadow, white outlined titles |
| Clean | social, roleplay, RPG menus, puzzle | Montserrat Bold, white panels, soft 1 px outline, soft blurred shadow, no lip |
| Neon | racing, sci-fi, shooter, rhythm | Titillium Web Bold, near-black panels, cyan outline + cyan glow, darker toward the bottom, magenta "bad" |

## Customize

Copy a preset, change tokens, `Theme.use(myTokens)`: `outlinePx`, `shadowPx` + `shadowBlur`
(0 = hard; shadowPx 0 with a blur = a glow), `tone` (0..0.3 darker at the bottom), `lip` (px), `corner`.
Token px are for an 800 px tall screen: `Theme.pxScale()` (screen height / `Theme.REFERENCE_HEIGHT`,
never below `Theme.MIN_PX_SCALE` 0.5) shrinks every outline, shadow, lip and corner on a phone and
re-scales them when the screen size changes, so a 3 px outline is about 1.5 px on a 360 px phone.
Keep the depth to outline + lip + shadow: a white band or light-to-dark gradient across the top of a
button reads as a fake reflection. How each styling object works: [guide/styling.md](../../guide/styling.md).
Fonts that ship with Roblox (no upload): FredokaOne, LuckiestGuy, Bangers, Montserrat, Nunito,
TitilliumWeb, Michroma, Sarpanch, BuilderSans, PressStart2P, Oswald...

## Bugs it prevents

A different look per screen (each script picked its own colours), grey default fonts, flat boxes,
outlines on some buttons and not others, and shadows or lips faked with extra Frames (they cover
the element's text, fight over ZIndex and show up as cells in a UIGridLayout). `surface` adds only
styling objects, never Frames. `UIShadow` is made inside `pcall`: a client without it loses the
shadows and lip, nothing else.
