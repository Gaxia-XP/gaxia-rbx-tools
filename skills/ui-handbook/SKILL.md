---
name: ui-handbook
description: "Game-neutral Roblox UI kit: a field guide (screen sizes, safe areas, Roblox's top bar row, phone dead zones, the bugs you will hit and their fixes) plus drop-in Luau components to pick one by one (Theme with 3 ready looks, Panel, SafeArea, WindowStack, SideRail, CardGrid, Motion, Toast, studs-style StudNotify) with use cases for any genre. Use when building or fixing any Roblox GUI in code: a shop, inventory, collection, quest log, settings, HUD, toast; when UI breaks on phones (notch, cut off, under the thumbstick, floating above the bottom); or when windows must close on a game event. Thai triggers: ทำ UI, หน้าต่าง, ร้านค้า, กระเป๋า, inventory, แถบข้าง, การ์ด, แจ้งเตือน, UI บนมือถือพัง, จุดอับบนจอ."
user-invocable: true
---

# UI handbook

**Iron rule: phone first.** More than 90 % of players play on phones (the owner's rule, not a guess to revisit). Design every UI for a landscape phone first (iPhone 13 Pro 844×390, safe area 750×369; the smallest, `phone_small`, 640×360), then let it grow for tablet, desktop and VR. A UI that fails on a phone does not ship: no "fix it later", no exception, however good it looks on a desktop. It fails on a phone when text is under 14 px, a tap target is under 44 px, anything sits outside the safe area or under Roblox's top bar buttons, a control sits on the thumbstick or jump zone during play, text is cut off or overlaps, or content overflows with no visible way to scroll. Check the phone first in every round (mockup, `ui lint`, screenshot) and report the phone result first. The phone dead zones and safe areas are in `guide/screen-and-safe-area.md`.

A kit, not a game: every rule and component here works for any genre, and one component serves many
screens (the CardGrid that lists a shop also lists an inventory, pets, quests or badges). Pick only
what you need; each component is one ModuleScript with its own README.

## How to use it

0. **Settle the look first.** If you can talk to the user, mock up 2-3 looks with the
   `mocking-up-game-ui` skill and let them pick. A picked page becomes the GUI with `ui convert`
   (`mocking-up-game-ui/converting.md`): use this kit for what it leaves to scripts. Else match the pick with a `Theme` preset or a copy of
   one with your tokens. If nobody can answer (an unattended run), pick the preset by genre and say
   which in your report: **Cartoon** (simulator, tycoon, obby, pets, kids), **Clean** (social,
   roleplay, RPG menus, puzzle), **Neon** (racing, sci-fi, shooter, rhythm). Never ship the
   components' plain fallback look: it is a wireframe.
1. **Read the guide part your task touches** (each is short):
   - [guide/screen-and-safe-area.md](guide/screen-and-safe-area.md): sizing (Scale vs Offset), the
     three screen areas, insets, phone dead zones with numbers, short screens, touch targets.
   - [guide/bugs-and-fixes.md](guide/bugs-and-fixes.md): symptom → cause → fix for the UI bugs that
     come back in every project. Search it before you debug.
   - [guide/styling.md](guide/styling.md): outlines, gradients, drop shadows, glows and lips with
     Roblox's styling objects (`UIStroke`, `UIGradient`, `UIShadow`), never stacked Frames.
   - [guide/testing.md](guide/testing.md): the screens to test, the Device Simulator, and play tests
     that prove the change (not just "it looked fine").
   - [guide/previews-and-feedback.md](guide/previews-and-feedback.md): 3D item previews, fly-to-counter
     effects, and the order feedback should play in.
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
| [Theme](components/theme/README.md) | One look for every component: 3 presets (Cartoon, Clean, Neon), fonts, colours, outline + tone + lip + drop shadow from UIStroke / UIGradient / UIShadow, text roles | every project, first |
| [Panel](components/panel/README.md) | Window chrome: title bar, close, Body; px sizes from the screen; narrow on PC, near full on phones; only as tall as its content | every window |
| [SafeArea](components/safe-area/README.md) | Always-on probes: full / under-top-bar / device-safe rects, insets, short screen, touch keep-out rects; dock a round timer chip into Roblox's top bar row; slide a bottom bar into the phone's bottom inset | anything placed near an edge; any layout done in code |
| [WindowStack](components/window-stack/README.md) | Open / close / toggle windows, one on top, `ModalOpen` attribute, close all on a game event, hide action buttons while a window is open, gamepad Back | every menu, shop, inventory, dialog |
| [SideRail](components/side-rail/README.md) | Side column of square menu buttons with labels, icons, badges; splits off the thumbstick side on phones | the HUD's main menu |
| [CardGrid](components/card-grid/README.md) | Data-driven item cards: scrolling grid or pages with < > and dots; keys, filters (tabs), empty state | shop, inventory, collection, quest log, server list |
| [Motion](components/motion/README.md) | Pop in/out, press squash, bump, count-up numbers, all on UIScale only | every window and button, coin counters |
| [Toast](components/toast/README.md) | Stacking short messages by kind, de-duplicated, auto-expiring | rewards, errors, "saved", "inventory full" |
| [StudNotify](components/studs/README.md) | Studs-style toasts and an edge-to-edge announcement band, with the stud tile and icons (PNG + SVG) | a game whose UI uses studs, instead of Toast; server-wide events |

## Rules that hold for every component

- **Scale for layout, Offset only for limits.** Sizes and positions are Scale; pixels only for a
  touch floor (44 px), text size limits, stroke thickness and gaps inside a scrolling canvas.
- **Measure, don't assume.** Read sizes from an always-on gui (SafeArea), never from a ScreenGui in
  the frame you enable it.
- **One owner per window state.** WindowStack (or your controller, adopted into it) is the only code
  that shows or hides a window; everything else asks it.
- **Depth from styling objects, not Frames.** Outline = `UIStroke`, tone = `UIGradient`, shadow,
  glow and lip = `UIShadow` (lip: `Inset`), all inside the element. No Frames stacked to fake them,
  no white shine band ([guide/styling.md](guide/styling.md)).
- **Motion only touches UIScale.** It never writes Position, Size or Visible, so it can't fight your
  layout or your StyleSheet.
- **Phone first.** Test the smallest landscape phone before a monitor. Keep the bottom-left
  (thumbstick) and bottom-right (jump) free while playing.
- **Currency on the left, directly above the side menu.** Coins and gems pills stack on top of the
  left menu buttons as one block (SideRail `header`), mid-height, like popular simulators. Never a
  pill at the top centre or under Roblox's top bar: it drops into the play view, over the character
  on a phone. Roblox's top bar row (`SafeArea.dockTopBar`) is for a small round timer only.
- **Windows: one always-on gui, sized to content, nothing in front.** Every Panel lives in one
  enabled "Windows" ScreenGui and is shown/hidden itself; it is only as tall as its cards
  (`onContentHeight` → `fitHeight`); action buttons under it (and the side menu on phones) hide
  while it is open (`hideWhileModal`); toasts move to the bottom so they don't cover its tabs.
- **The server owns the data, the client draws it.** Categories and prices come from the server's
  flags (a "soon" flag, a "category" field), not from a per-player value that happens to correlate.

Without `Theme` in the folder the components fall back to a plain wireframe look.
These components build their own instances so they run with no setup. A project that styles with
StyleSheets (`ui-design`) keeps that: build the structure with these components, then move the look
to a sheet (and drop the instance-set colours, since instance values beat rules).

Related skills: `ui-design` (design gate, StyleSheets, `ui lint`), `ui-kit` (the `uikit` builder for
catalog components), `mocking-up-game-ui` (pick a look before building).
