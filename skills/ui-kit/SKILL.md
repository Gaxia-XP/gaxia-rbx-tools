---
name: ui-kit
description: Build Roblox GUIs with the uikit tool: shops, menus, HUD bars and buttons, nameplates, quest markers and signs. The kit sets every size, colour and font, then checks and repairs the result. Use it for any request its catalog covers.
user-invocable: false
---

# UI kit

You pick components and write text. `uikit` sets every number, builds, checks 7 screens and world cameras, and repairs.

## Gates

1. **Catalog first.** Call `uikit catalog` once. Use only its components and slots. Never give a position, size, colour or font.
   - Give each item an `icon`: an emoji of the thing (🔦, 🥚).
   - A shop with tabs: a Panel with `"size": "full"`. A dialog: a small Panel with a Text and a Group of one or two Buttons.
2. **Theme from DESIGN.md.** Use the theme the game's DESIGN.md names (`after-hours`, `candy-night` or `gacha-gold`). None named: ask the user. Pass `theme` on the place's first build.
3. **One build.** Put everything asked for in one `uikit build`, as a list. A world component's `adornee` must be a real path: check it with `explore` first.
4. **Follow `status`.**
   - `PASS`: stop, and end with the report below.
   - `NEEDS`: make each issue's `next` change exactly, then build again. At most 3 builds.
   - `WAIT_SCREEN`: the display is asleep. Ask the user to wake it, then `uikit check`. Don't build again.
5. **Ask before replacing.** If an `exists` issue's `next` says to ask the user, ask. Only on yes, build again with `replace: true`.
6. **Name what was left out.** Tell the user every `left_out` entry.

## Example

```json
[
  {"use": "Panel", "name": "Shop", "title": "Armory", "content": [
    {"use": "ItemGrid", "items": [{"name": "Iron Sword", "price": 120, "currency": "Coins", "icon": "🗡️"}]}]},
  {"use": "Bar", "label": "HP", "kind": "health", "value": 1},
  {"use": "Nameplate", "adornee": "Workspace.Guard", "title": "Guard"}
]
```

## Report

Your last message: `tell_user` word for word, then `Fixed: <fixed, or none>. Open: <code and path of each open issue, or none>.`

## Excuses

| Thought | Instead |
|---|---|
| "I'll set this colour or size myself." | The theme decides. If it looks wrong, tell the user. |
| "The `next` looks wrong." | Do it exactly: the kit measured it in Studio. |
| "I'll patch it with `ui` or `instance`." | Hand edits on kit GUIs get flagged and can be lost. Change the spec and build again. |
| "One more build will pass." | After 3 NEEDS replies, report the open issues instead. |
