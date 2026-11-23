---
name: ui-handbook
description: "Game-neutral Roblox UI kit: a field guide (screen sizes, safe areas, phone dead zones, the bugs you will hit and their fixes) plus drop-in Luau components to pick one by one (SafeArea, WindowStack, SideRail, CardGrid, Motion, Toast) with use cases for any genre. Use when building or fixing any Roblox GUI in code: a shop, inventory, collection, quest log, settings, HUD, toast; when UI breaks on phones (notch, cut off, under the thumbstick, floating above the bottom); or when windows must close on a game event. Thai triggers: ทำ UI, หน้าต่าง, ร้านค้า, กระเป๋า, inventory, แถบข้าง, การ์ด, แจ้งเตือน, UI บนมือถือพัง, จุดอับบนจอ."
user-invocable: true
---

# UI handbook

A kit, not a game: every rule and component here works for any genre, and one component serves many
screens (the CardGrid that lists a shop also lists an inventory, pets, quests or badges). Pick only
what you need; each component is one ModuleScript with its own README.

## How to use it

1. **Read the guide part your task touches** (each is short):
   - [guide/screen-and-safe-area.md](guide/screen-and-safe-area.md): sizing (Scale vs Offset), the
     three screen areas, insets, phone dead zones with numbers, short screens, touch targets.
   - [guide/bugs-and-fixes.md](guide/bugs-and-fixes.md): symptom → cause → fix for the UI bugs that
     come back in every project. Search it before you debug.
   - [guide/testing.md](guide/testing.md): the screens to test, the Device Simulator, and play tests
     that prove the change (not just "it looked fine").
   - [guide/use-cases.md](guide/use-cases.md): whole screens assembled from the components
     (shop, inventory, collection, quest log, settings, HUD), and how one turns into another.
2. **Copy the components you need** into one folder, e.g. `ReplicatedStorage.UI`, as ModuleScripts
   named like the files. Siblings find each other by name (WindowStack uses Motion when it is there),
   and every component also works alone.
3. **Customize** through each component's spec and style table (colours, sizes, fonts, card template),
   or edit the module: they are short and commented on purpose.
4. **Check** with [guide/testing.md](guide/testing.md) on a phone size before you call it done.

## Components

| Component | What it does | Pick it for |
|---|---|---|
| [SafeArea](components/safe-area/README.md) | Always-on probes: full / under-top-bar / device-safe rects, insets, short screen, touch keep-out rects; slide a bottom bar into the phone's bottom inset | anything placed near an edge; any layout done in code |
| [WindowStack](components/window-stack/README.md) | Open / close / toggle windows, one on top, `ModalOpen` attribute, close all on a game event, gamepad Back | every menu, shop, inventory, dialog |
| [SideRail](components/side-rail/README.md) | Side column of square menu buttons with labels, icons, badges; splits off the thumbstick side on phones | the HUD's main menu |
| [CardGrid](components/card-grid/README.md) | Data-driven item cards: scrolling grid or pages with < > and dots; keys, filters (tabs), empty state | shop, inventory, collection, quest log, server list |
| [Motion](components/motion/README.md) | Pop in/out, press squash, bump, count-up numbers, all on UIScale only | every window and button, coin counters |
| [Toast](components/toast/README.md) | Stacking short messages by kind, de-duplicated, auto-expiring | rewards, errors, "saved", "inventory full" |

## Rules that hold for every component

- **Scale for layout, Offset only for limits.** Sizes and positions are Scale; pixels only for a
  touch floor (44 px), text size limits, stroke thickness and gaps inside a scrolling canvas.
- **Measure, don't assume.** Read sizes from an always-on gui (SafeArea), never from a ScreenGui in
  the frame you enable it.
- **One owner per window state.** WindowStack (or your controller, adopted into it) is the only code
  that shows or hides a window; everything else asks it.
- **Motion only touches UIScale.** It never writes Position, Size or Visible, so it can't fight your
  layout or your StyleSheet.
- **Phone first.** Test the smallest landscape phone before a monitor. Keep the bottom-left
  (thumbstick) and bottom-right (jump) free while playing.
- **The server owns the data, the client draws it.** Categories and prices come from the server's
  flags (a "soon" flag, a "category" field), not from a per-player value that happens to correlate.

These components build their own instances so they run with no setup. A project that styles with
StyleSheets (`ui-design`) keeps that: build the structure with these components, then move the look
to a sheet (and drop the instance-set colours, since instance values beat rules).

Related skills: `ui-design` (design gate, StyleSheets, `ui lint`), `ui-kit` (the `uikit` builder for
catalog components), `mocking-up-game-ui` (pick a look before building).
