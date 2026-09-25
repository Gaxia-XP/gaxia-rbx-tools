---
name: ui-design
description: Design-first workflow for Roblox game UI (HUDs, menus, shops, dialogs, inventories). The look must come from web references or be agreed with the user before building; then it becomes theme tokens, is built with ui build, and is checked with ui lint and screenshots. Use for any GUI work; the roblox-ui agent preloads it.
user-invocable: false
---

# UI Design

A UI is done when it matches an agreed design, reads clearly on every screen size, and passes `ui lint`. Tool mechanics are in the `studio-tools` playbook; this skill is the craft.

## 1. Design gate: no invented looks

Never build UI from your own taste. The look comes from exactly one of these, and you record which:

1. **Web references.** Find 2–4 examples close to the request (the same genre of Roblox game, game UI galleries such as gameuidatabase.com, Dribbble/Behance game UI shots, or a site the user named). `design fetch url=…` saves them and shows them to you. Pick what to borrow: layout, shape language, palette, typography.
2. **The user's direction.** Draw a quick wireframe with `design sketch shapes=[…]` (boxes + labels at the real aspect ratio, e.g. 1280×720), or a mockup with `design generate` when an image provider is configured, and show it.

Then **ask the user to approve** (or pick between two options) before building. Save the decision as the `note` on the reference ("approved: dark glass panels, gold accents"). If the user already gave a clear design (an image, a Figma export, a detailed spec), that is the reference: save it with `design fetch` or note it and continue.

When you can't reach the user (a subagent with a fixed brief), follow the references in the brief exactly and list any choice you had to make yourself in your report.

## 2. Turn the reference into tokens

Read colors, radii, and fonts off the reference and store them once with `ui theme`:

```json
{ "primary": "#F5B82E", "primary_text": "#1B1B1B", "surface": "#1E2433", "surface_alt": "#2A3246",
  "text": "#F2F4F8", "text_muted": "#A7B0C0", "danger": "#E5484D", "success": "#3DD68C",
  "radius": 12, "stroke": "#3A4460", "font": "GothamBold" }
```

- Build with `"$primary"`, `"$radius"`, never raw hex. Tokens `font` and `text` become the default font and text color of every text element.
- Changing a token later restyles everything built with it (`ui theme` reports `restyled`), so iterating with the user is cheap.
- 1 primary + 1 accent + neutrals is plenty. Keep 4.5:1 contrast between text and its background (3:1 for large text).

## 3. Layout rules for Roblox screens

- **Scale for containers, offset for detail.** Panels: `Size {scale:[0.4, 0.6]}` + `aspect` (UIAspectRatioConstraint) or `size_constraint` so they keep their shape from phone to 4K. Paddings, strokes, corners: pixels.
- **Anchor what you center.** `AnchorPoint [0.5, 0.5]` + `Position {scale:[0.5, 0.5]}`.
- **Safe areas.** Keep content out of the top bar (leave `IgnoreGuiInset` false). On mobile the thumbstick sits bottom-left and the jump button bottom-right: put action buttons above or beside them.
- **Touch targets** ≥ 44 px on the smallest screen. `ui lint` flags smaller buttons.
- **Text.** Titles and buttons: `text_size: [min, max]` (TextScaled + UITextSizeConstraint) so text shrinks on phones without exploding on monitors. Two fonts at most.
- **Spacing scale.** 4 / 8 / 12 / 16 / 24 px. Use `list` / `grid` layouts instead of hand-placed children; children get `LayoutOrder` in spec order.
- **Layers.** One ScreenGui per layer (HUD, menus, popups) with increasing `DisplayOrder`; ZIndexBehavior is Sibling by default.

## 4. Build it

One `ui build` call per screen. Specs take properties at the top level or in `props`, plus shorthands (`corner`, `stroke`, `padding`, `list`, `grid`, `aspect`, `text_size`, `gradient`, `size_constraint`, `scale`). Example: a HUD coin counter and a shop panel.

```json
{ "class": "ScreenGui", "name": "HUD", "children": [
  { "class": "Frame", "name": "CoinPill", "AnchorPoint": [1, 0], "Position": {"scale": [0.98, 0.02]},
    "Size": {"scale": [0.16, 0.07]}, "BackgroundColor3": "$surface", "corner": "full",
    "stroke": {"color": "$stroke", "thickness": 2}, "padding": [4, 12],
    "list": {"direction": "horizontal", "padding": 8, "valign": "center"},
    "size_constraint": {"min": [140, 44]},
    "children": [
      { "class": "ImageLabel", "name": "CoinIcon", "Size": {"scale": [0.3, 1]}, "aspect": 1, "Image": "<verified image id>" },
      { "class": "TextLabel", "name": "CoinAmount", "Text": "0", "Size": {"scale": [0.7, 1]}, "text_size": [14, 32],
        "TextXAlignment": "Left" } ] } ] }
```

`aspect` keeps the icon square inside its box. The image id comes from the user, an `asset upload` of your own art, or a checked Creator Store asset — never invent one.

Recipes:
- **Primary button**: TextButton, `BackgroundColor3 "$primary"`, `TextColor3 "$primary_text"`, `corner "$radius"`, `text_size [14, 28]`, min 44 px tall.
- **Panel / card**: Frame `"$surface"`, `corner`, `stroke`, `padding 16`, `list` vertical with `padding 12`.
- **Modal**: a full-screen Frame with `BackgroundColor3 "#000000"`, `BackgroundTransparency 0.4` (dims the game), containing the centered panel.
- **Inventory grid**: ScrollingFrame + `grid {cell: [96, 96], gap: [8, 8]}`, `AutomaticCanvasSize "Y"`.
- **Progress bar**: Frame (track) with a child Frame (fill) whose `Size {scale: [progress, 1]}` a script updates.

## 5. Make it feel alive (controller script)

Put one LocalScript per ScreenGui (`StarterGui.<Gui>.Controller`), written with `script write`:
- Hover/press feedback: tween a UIScale to 1.05 on hover, 0.95 on press; darken the background by ~10%.
- Open/close: tween `Position` from off-screen plus a CanvasGroup's `GroupTransparency`, 0.2–0.3 s, `Enum.EasingStyle.Quad` Out; closing is faster than opening.
- Click sounds come from the audio skill (a UI SoundGroup, a verified sound id).
- Read colors from `ReplicatedStorage.UITheme:GetAttribute("primary")` when scripts recolor things, so runtime changes follow the theme.
- Server-driven values (coins, timers) come through the RemoteEvents or attributes named in the plan's Contracts.

## 6. Check it

1. `ui lint path=StarterGui.<Gui>` and fix every issue it reports (overflowing text, low contrast, small targets, off-screen or overlapping buttons, unbounded TextScaled, oversized pixel-only frames). Rerun until clean or each remaining item is intentional.
2. `ui inspect` shows the pixel layout as text: cheaper than a screenshot for checking alignment.
3. `view screenshot` once per screen and compare it side by side with the approved reference (`design show`).
4. Tell the user to check a phone size in Studio's device emulator (Test > Device) if the UI is dense; you can't switch devices from the tools.

## 7. Done checklist

- [ ] The look traces to an approved reference or user direction (name it in your report).
- [ ] Every color, radius, and font is a theme token.
- [ ] Containers use scale + constraints; nothing is pinned to one resolution.
- [ ] `ui lint` is clean (or exceptions are explained).
- [ ] Buttons have hover/press feedback and do what the plan says.
- [ ] No default names (`Frame`, `TextLabel`); every element the scripts touch has a unique name.
