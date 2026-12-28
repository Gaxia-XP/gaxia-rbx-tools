# Lane: UI

HUD, rail buttons, menus, shop and popup windows, toasts, in-world SurfaceGui signs and boards, phone and tablet layouts, and restyles ("make the UI prettier").

## Intake (ask only what is still unknown)
1. **Which screens or elements?** List what the request touches (e.g. left rail, Gax pill, goal bar, shop). If the owner says "all", confirm whether in-world boards and signs count too, because they share the sheet tokens.
2. **Look:** keep the current style, or a new one? A new look goes through the design gate: 2–3 mockups, then the owner picks. Restyle example (2026-10-22): A candy colour per button / B night glass / C Halloween; the owner picked A.
3. **Devices to prioritise:** phone first (the default for this owner), PC, or both. Ask only when the request is device-specific.

Usually known already (don't ask):
- English-only in-game text
- the phone sizes to test
- HUD placement rules (memory: phone-ui-scale)

## Route deeper
| The work is | Load | Read |
|---|---|---|
| A new look or a restyle, before anything is built (a reference screenshot, "bland", "more wow") | `gaxia-rbx-tools:mocking-up-game-ui` | — |
| A mockup page that the owner approved, into Studio | `gaxia-rbx-tools:mocking-up-game-ui` | its `converting.md` (`ui convert`; the yes covers its pictures) |
| New GUI or restyle with a StyleSheet | `gaxia-rbx-tools:ui-design` | `gameplay-and-ui.md` (HUD), `quality-gates.md` (UI inset) |
| UI built or laid out in code: safe areas, phone dead zones, windows (open/close, close all on a game event), side rail, item cards (shop, inventory, collection), motion, toasts; a UI bug on phones | `gaxia-rbx-tools:ui-handbook` (guide + drop-in components) | its `guide/bugs-and-fixes.md` first for a bug |
| Studs-style UI ("studs", toy-brick plates); stud toasts or an announcement band | `gaxia-rbx-tools:ui-handbook` | its `components/studs/README.md` (images, component, pitfalls), then `ui-design/references/style-studs.md` |
| A finished screen that feels flat, generic or AI-made; polish, animation and motion review, usability review of a screen | `gaxia-rbx-tools:ui-polish` | — |
| Quick kit GUI (signs, nameplates, simple bars) | `gaxia-rbx-tools:ui-kit` (only if the installed plugin lists it; else ui-design) | — |
| Phone, tablet or VR layout check | `ui-design/references/device-testing.md` | `roblox-official-skills.md` (device layouts) |
| Clicking UI in a running test | `studio-tools/references/virtual-input.md` | — (never in the owner's game window) |
| In-world boards (leaderboards, stock signs) | `gaxia-rbx-tools:ui-design` | `studio-gotchas.md` (SurfaceGui raycast, CanQuery) |
| A UI that needs new server data | this lane, then the systems lane | `systems.md` |
| Icons or pictures that need uploading, other than those of an approved mockup page | the ugc-store lane, for the upload OK | `ugc-store.md` |

## Plan and verify
- **Plan line:** "Restyle X with sheet Y (ui-design); lint on the quality-gates inset sizes; Edit screenshot; nothing uploaded."
- **Done when:**
  - `ui lint` on the real inset sizes in `quality-gates.md` (e.g. 750x344, 666x285, 640x302, 600x262, 1920x1022) shows no new issues, and each remaining one is explained;
  - an Edit screenshot was taken, with Play not running;
  - the old token and rule values are saved as `Orig*`;
  - `look_by_eye` items are listed for the owner.

## Known traps
- A property set on an instance beats the sheet.
- A derived sheet's `:Hover` loses to the own sheet's `#Name` rule.
- **Never fake a reflection on a button** (owner hard rule 2026-11-01): no gloss/shine Frame, white top band, CSS `::after` highlight, or light-top UIGradient that imitates a reflection, in mockups or in Studio. Depth comes from the rim, outline and drop shadow; texture comes from the approved halftone (e.g. the checker tile with its top fade).
- A UIGradient on a TextButton also tints its own label.
- Never lay out from a ScreenGui's AbsoluteSize in the frame it is enabled (it is stale while disabled), and categorise items by the server's own field, never a per-player flag: `ui-handbook/guide/bugs-and-fixes.md`.
- The owner names a reference UI: open and screenshot every screen and every image of it first (stud tiles and icons too), then copy screen by screen. A stud tile is small faint squares; compare it beside the ref's in Studio before uploading (LESSONS.md, Admin panel kit).
