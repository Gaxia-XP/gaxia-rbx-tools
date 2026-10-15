# UI-Design — <game name>

Status: draft | owner-approved <date>. Phase 5.7 of `references/production-flow.md`. Built after the structure pass (5.6) is approved; it becomes the StyleSheet in `ReplicatedStorage.Design`.

## 0. Pillars
| Pillar (from GDD.md) | How the UI serves it |
|---|---|
| | |

## 1. Look and feel
- Three mood words.
- References: the approved images (`design show` names or file paths), and what to take from each (layout, palette, shapes, motion).

## 2. Tokens
| Token | Value | Use |
|---|---|---|
| `surface` / `surfaceAlt` | | panels, cards |
| `outline` | | strokes |
| `text` / `textMuted` / `textOnAccent` | | |
| `accent` / `accentAlt` | | primary actions, highlights |
| `success` / `warning` / `danger` | | states |
| Font families | | headings, body, numbers |
| Type scale | | e.g. 14 / 18 / 24 / 32 / 48 |
| Corner radius | | small, medium, large |
| Stroke widths | | |
| Spacing scale | | e.g. 4 / 8 / 12 / 16 / 24 / 32 |
| Layers (ZIndex / DisplayOrder) | | HUD < panels < modals < toasts |

Text on every surface passes contrast (`ui lint` checks it).

## 3. Components
For each: anatomy, sizes, and states (normal, hover, pressed, disabled, selected).
- Buttons: primary, secondary, icon.
- Panels and modals, tabs, list rows, inventory slots.
- Currency pills, the custom top bar, custom leaderstats.
- Toasts and prompts.

## 4. Layout
- Safe-area insets and anchors on phone, tablet and desktop.
- Thumb zones on phone; minimum tap size.
- Maximum panel widths on desktop.
- What the HUD shows during each game state.

## 5. Motion
| Pattern | Duration | Easing |
|---|---|---|
| Panel in / out | | |
| Button press | | |
| Number count-up | | |
| Toast | | |

## 6. Sound
Click, hover, confirm, error, reward: ids checked with `audio preview`, in the UI SoundGroup.

## 7. Screens
Each screen from the 5.6 structure pass, with its states (empty, loading, error) and where its wireframe lives.

## 8. Done when
`ui lint screens=["all"]` is clean, screenshots on phone, tablet and desktop match this file, and the owner signs off.
