---
name: ui-design
description: Design-first workflow for Roblox game UI (HUDs, menus, shops, dialogs, inventories). The look must come from web references or be agreed with the user before building; it then becomes a StyleSheet (tokens and rules) that styles a structure-only GUI tree, checked with ui lint on phone, tablet, desktop, and VR screen sizes. ui export moves existing GUIs onto a sheet. Use for any GUI work; the roblox-ui agent preloads it.
user-invocable: false
---

# UI Design

A UI is done when it matches an agreed design, reads clearly on every screen from a small phone to a 1080p monitor and a VR headset, and `ui lint` is clean on all of them. Tool mechanics are in the `studio-tools` playbook; this skill is the craft.

**Iron rule: phone first.** More than 90 % of players play on phones (the owner's rule, not a guess to revisit). Design every UI for a landscape phone first (iPhone 13 Pro 844×390, safe area 750×369; the smallest, `phone_small`, 640×360), then let it grow for tablet, desktop and VR. A UI that fails on a phone does not ship: no "fix it later", no exception, however good it looks on a desktop. It fails on a phone when text is under 14 px, a tap target is under 44 px, anything sits outside the safe area or under Roblox's top bar buttons, a control sits on the thumbstick or jump zone during play, text is cut off or overlaps, or content overflows with no visible way to scroll. Check the phone first in every round (mockup, `ui lint`, screenshot) and report the phone result first.

## 1. Design gate: no invented looks

For pixel / 8-bit / retro / voxel UI, read [style-pixel.md](references/style-pixel.md) for master ramp roles, screen-size art pixels, screen/world-space recipes and explicit Scale/TextScaled exceptions.

For stud UI ("studs style": plates covered in raised Roblox studs), read [style-studs.md](references/style-studs.md): studs are raised rounded squares lit from the top left, not round dots, plus the mockup tile and the Roblox build. Stud toasts and announcement bands are ready made, with their images: `ui-handbook/components/studs/`.

Never build UI from your own taste. The look comes from exactly one of these, and you record which:

1. **Web references.** Find 2–4 examples close to the request (the same genre of Roblox game, game UI galleries such as gameuidatabase.com, Dribbble/Behance game UI shots, or a site the user named). `design fetch url=…` saves them and shows them to you. Pick what to borrow: layout, shape language, palette, typography.
2. **The user's direction.** Draw a quick wireframe with `design sketch shapes=[…]` (boxes + labels at the real aspect ratio, e.g. 1280×720), or a mockup with `design generate` (if it fails: orchestrator skill, "Design images"), and show it.

For a new look or a restyle of a whole HUD, the session that talks to the user mocks it up first with the `mocking-up-game-ui` skill: 2–3 HTML mockups of the real HUD, and the user picks one.

**An approved page with markup (`data-ui` names) goes through `ui action=convert`**, before the kit and before a StyleSheet: it builds the page's own places, letters and look. The steps are in `mocking-up-game-ui/converting.md`. Where a converted GUI breaks a rule below on purpose, the rule says so; don't "fix" it to the rule. An approved page without markup: add the names to it first. If `ui convert` can't run here, tell the user before you build it by hand.

For how a UI behaves rather than how it looks (sizing and safe areas, phone dead zones, windows that close on a game event, card lists that turn a shop into an inventory, motion, toasts) and the bugs that come back in every project, use `ui-handbook`: a game-neutral guide plus drop-in Luau components. Build the structure with them and keep the look in this skill's StyleSheet.

Then **ask the user to approve** (or pick between two options) before building. Save the decision as the `note` on the reference ("approved: dark glass panels, gold accents"). If the user already gave a clear design (an image, a Figma export, a detailed spec), that is the reference: save it with `design fetch` or note it and continue.

When you can't reach the user (a subagent with a fixed brief), follow the references in the brief exactly and list any choice you had to make yourself in your report.

## 2. Structure and style, like HTML and CSS

New UI is built in two layers:

- **Structure:** the GUI tree holds classes, names, tags, texts, and images only (`ui build mode="structure"`).
- **Style:** a StyleSheet in `ReplicatedStorage.Design` holds every size, position, color, font, corner, and layout as tokens and rules (`ui style`), linked to the GUI.

One rule restyles every matching element on every screen, container queries adapt the layout to the screen, and the sheets open in Studio's Style Editor. The order: design gate → `ui style` → `ui build mode="structure" stylesheet=…` → controller script → `ui lint screens=["all"]`.

Classic builds (§11) put the look on each instance instead. Use them only to edit existing classic UI or when the user asks, and never on a styled GUI: a property set on an instance overrides every rule for it. A **converted GUI** has its look on the instances too, and stays so: its page is its style sheet, so change the page and convert again. To move an existing classic or hand-made GUI onto a sheet, use `ui export` (§10).

## 3. Layout rules

- **Scale, not Offset.** Sizes, positions, paddings, gaps, and corner radii are Scale (`[0.8, 0, 0.9, 0]`, `[0.05, 0]`), so the UI grows and shrinks with the screen. Pixels only for limits: `::UISizeConstraint` MinSize/MaxSize, `::UITextSizeConstraint` MinTextSize/MaxTextSize, stroke Thickness, and the 44 px touch floor. Never mix Scale and Offset in one value. `ui lint` flags pixel sizes (`offset_size`). Exception: `ui convert` mixes them, so that one value fits the phone page and the desktop page.
- **Keep shapes** with `::UIAspectRatioConstraint` (panels, icons, square buttons). Padding in Scale is a fraction of the element's own width (left, right) and height (top, bottom).
- **AnchorPoint `[0.5, 0.5]` on every element** unless there is a reason for another value, and that reason is written down (a rule comment, the controller, or your report): a bar pinned to the bottom edge (`[0.5, 1]`), a strip along one side. The anchor is the point a `Size` or `Position` tween, a `::UIScale` grow on `:Hover`/`:Press` and `Rotation` work from, so a corner anchor makes a pop grow sideways and a slide-in start from the wrong place. Position is then the element's centre (centred: `[0.5, 0, 0.5, 0]`). Elements placed by a `UIListLayout` or `UIGridLayout` get it too, for their animations. Exception: `ui convert` anchors a block at the edge it is nearest to, so it stays there on every screen; to pop one from its middle, scale a part inside it.
- **Safe areas.** Keep content out of the top bar and the notch: leave `ScreenInsets` at CoreUISafeInsets (`IgnoreGuiInset` false). Lint flags buttons and text in a ScreenGui set to None or DeviceSafeInsets (`screen_insets`). Exception: a converted GUI uses DeviceSafeInsets, the safe area of its phone page, so `screen_insets` is expected there; the converter checks Roblox's top left buttons itself. On mobile the thumbstick sits bottom-left and the jump button bottom-right: put action buttons above or beside them.
- **Touch targets** ≥ 44 px on the smallest screen. A base rule sets the floor; lint checks it (`small_target`).
- **Text.** `TextScaled` + `::UITextSizeConstraint` (MinTextSize 14, MaxTextSize 32–36). The box's height sets the size, so give text a height that renders at least MinTextSize on `phone_small` (lint: `text_overflow`). Two fonts at most.
- **Color.** 1 primary + 1 accent + neutrals. Text needs 4.5:1 contrast against its background (3:1 for large text).
- **Lists and grids** (`::UIListLayout`, `::UIGridLayout`) instead of hand-placed children. The structure build numbers children in spec order.
- **Spacing, as drawn.** Measure gaps between what the player sees, not between layout boxes: a Border `::UIStroke` draws outside its box (a ScaledSize thickness times the box's shorter side), text draws its glyphs, and a rotated icon or one drawn bigger than its box reaches past it. Keep about 12 px between neighbours at 1080p and at least 4 px on `phone_small`, and make the gap between groups clearly larger than the gap inside a group (lint: `crowded`).
- **No near-miss edges.** Every icon, text, and inner box sits clearly inside its box, at least 4 px from the inner rim of its stroke, or breaks out on purpose by at least a quarter of its own size (a hero icon over a button's top edge). An edge that lands on a border, or pokes past it by a few px, looks like a mistake (lint: `near_edge`).
- **Balanced padding.** Centre the content in its box, or align it on purpose with even padding on opposite sides. Size the box to its content (AutomaticSize, or a width that fits it) instead of leaving one side more than a quarter empty (lint: `lopsided`).
- **Room to grow.** A button that grows on `:Hover` or `:Press` (a `::UIScale` above 1) draws past its layout slot. In a list, put each button in a transparent slot frame with room for the growth, or keep the list gap larger than the growth.
- **Layers.** One ScreenGui per layer (HUD, menus, popups) with increasing `DisplayOrder`.

## 4. The style sheet (`ui style`)

Read before you write: `ui style` with no `sheet` lists the sheets, and `ui style sheet="Shop"` returns its tokens, derives, links, and rules in the format you write. Rules upsert by selector, so send only what changes; `remove: [".Old", "$OldToken"]` deletes.

**Tokens** are the design's values, named in PascalCase (`Primary`, `SurfaceAlt`, `Radius`): `"#hex"`, a number, `[scale, offset]`, or `"$Other"` (an alias). A token's type comes from the props that use it, so add it in the same call as a rule that uses it. Rules refer to it as `"$Primary"`.

**Selectors:**

| Selector | Matches |
|---|---|
| `TextButton`, `GuiButton` | a class and its subclasses (`GuiButton`: TextButton and ImageButton) |
| `.Buy` | elements tagged Buy |
| `#Close` | elements named Close |
| `.Buy.Sale` | elements with both tags (a variant) |
| `.Buy:Hover`, `.Buy:Press` | while the pointer is over it, while it's pressed |
| `.Panel::UICorner` | a UICorner the rule gives each match. Any UI component works: UIStroke, UIPadding, UIListLayout, UIGridLayout, UIAspectRatioConstraint, UISizeConstraint, UITextSizeConstraint, UIGradient, UIScale |
| `.Panel > .Row`, `.Panel >> .Buy` | a direct child, any descendant |
| `.A, .B` | either |

**Priority** is automatic: specificity × 1000 + the rule's place in the list (`#Name` counts 100; each `.tag`, `:state`, or `@query` 10; a class 1). More specific rules win and a later rule wins a tie, as in CSS; the report shows each rule's priority. Pass `priority` only for a deliberate override. A sheet's own rules beat the rules of the sheets it derives from.

**Variants are compound tags.** `.Panel >> .Buy` (20) beats a plain `.Sale` (10), so write `.Buy.Sale` (20, and later in the list). Each variant needs its own states too: `.Buy.Sale` outranks `.Buy:Hover`, so add `.Buy.Sale:Hover`.

**Nested `rules`** are relative to their parent: `> .Kid` and `>> .Kid` for its children and descendants, `:Hover` or `.Sale` for the same element, and `@Query > .X` under its query (§5).

**Transitions.** `transition` (seconds, or `{time, style, direction, delay}`) animates the props that change when rules start or stop applying; `transitions` `{Prop: …}` sets them per prop. Put it on the base rule (`.Buy`), which matches in every state: a transition only on `.Buy:Hover` animates the way in and snaps back.

**Base rules.** A new sheet without `derives` starts with base rules unless `base: false`: no borders, clear label and image backgrounds, `AutoButtonColor` off, and a 44×44 px `GuiButton::UISizeConstraint`. With AutoButtonColor off, every button (and variant) needs `:Hover` and `:Press` rules.

Part of a shop sheet that passes lint on all 7 screens (the full sheet also styles the header, cards, and texts):

```json
{ "sheet": "Shop",
  "tokens": { "Surface": "#1E2433", "Stroke": "#3A4460", "Text": "#F2F4F8", "Radius": [0.05, 0],
    "Primary": "#3B82F6", "PrimaryHover": "#60A5FA", "PrimaryText": "#FFFFFF",
    "Sale": "#22C55E", "SaleHover": "#4ADE80", "SaleText": "#052E16" },
  "rules": [
    { "selector": "TextLabel, TextButton", "props": { "FontFace": "GothamBold", "TextScaled": true, "TextColor3": "$Text" } },
    { "selector": "TextLabel::UITextSizeConstraint, TextButton::UITextSizeConstraint", "props": { "MinTextSize": 14, "MaxTextSize": 36 } },
    { "selector": "TextButton::UICorner", "props": { "CornerRadius": [1, 0] } },
    { "selector": ".Panel", "props": { "AnchorPoint": [0.5, 0.5], "Position": [0.5, 0, 0.5, 0], "Size": [0.8, 0, 0.9, 0], "BackgroundColor3": "$Surface" } },
    { "selector": ".Panel::UICorner", "props": { "CornerRadius": "$Radius" } },
    { "selector": ".Panel::UIStroke", "props": { "Color": "$Stroke", "Thickness": 1 } },
    { "selector": ".Panel::UIPadding", "props": { "PaddingTop": [0.05, 0], "PaddingBottom": [0.05, 0], "PaddingLeft": [0.03, 0], "PaddingRight": [0.03, 0] } },
    { "selector": ".Panel::UIListLayout", "props": { "Padding": [0.04, 0], "SortOrder": "LayoutOrder" } },
    { "selector": ".Panel::UIAspectRatioConstraint", "props": { "AspectRatio": 1.65 } },
    { "selector": ".Buy", "transition": 0.15, "props": { "AnchorPoint": [0.5, 0.5], "Size": [1, 0, 0.18, 0], "BackgroundColor3": "$Primary", "TextColor3": "$PrimaryText" } },
    { "selector": ".Buy:Hover", "props": { "BackgroundColor3": "$PrimaryHover" } },
    { "selector": ".Buy.Sale", "props": { "BackgroundColor3": "$Sale", "TextColor3": "$SaleText" } },
    { "selector": ".Buy.Sale:Hover", "props": { "BackgroundColor3": "$SaleHover" } },
    { "selector": ".Screen", "query": { "name": "Roomy", "min_size": [0, 700] },
      "rules": [ { "selector": "@Roomy > .Panel", "props": { "Size": [0.45, 0, 0.6, 0] } } ] } ] }
```

Read the report: each rule's priority and match count, selectors it fixed, props that don't exist or don't fit, and missing tokens.

## 5. Every screen size

The structure build wraps each ScreenGui's content in a full-size `Screen` frame (tag `Screen`). Size everything in Scale from there, design for the smallest screen first (`phone_small` is 640×360), and add container queries on `.Screen` where bigger screens have room:

- `query: {name, min_size: [w, h], max_size: [w, h], aspect_ratio: [min, max]}` holds while the container's size is inside those limits (`min_size [0, 700]`: at least 700 px tall, any width). Its nested rules (`@Roomy > .Panel`) apply only then.
- Roblox's built-in queries (display size class, preferred input, reduced motion) follow the real device, so lint's virtual screens can't preview them. Prefer container queries.

## 6. Build the structure

```json
{ "mode": "structure", "stylesheet": "Shop", "tree":
  { "class": "ScreenGui", "name": "ShopGui", "children": [
    { "class": "Frame", "name": "ShopPanel", "tags": ["Panel"], "children": [
      { "class": "Frame", "name": "Header", "tags": ["Header"], "children": [
        { "class": "TextLabel", "name": "Title", "tags": ["Title"], "Text": "Shop" },
        { "class": "TextButton", "name": "Close", "tags": ["Close"], "Text": "X" } ] },
      { "class": "Frame", "name": "Items", "tags": ["Row"], "children": [
        { "class": "Frame", "name": "Item1", "tags": ["Card"], "children": [
          { "class": "TextLabel", "name": "ItemName", "tags": ["ItemName"], "Text": "Speed Coil" },
          { "class": "TextLabel", "name": "Price", "tags": ["Price"], "Text": "100 Coins" },
          { "class": "TextButton", "name": "Buy", "tags": ["Buy"], "Text": "Buy" } ] } ] } ] } ] } }
```

- Structure mode sets class, name, `tags`, Text/Image, attributes, and LayoutOrder (children are numbered in spec order). A `"$"` in a text stays literal (`"$5"`). A sale item's button gets `"tags": ["Buy", "Sale"]`.
- Look props in the tree are still set, and reported: on an instance they block the sheet's rules. Shorthands (`corner`, `list`, …) are refused: write `::UICorner` and `::UIListLayout` rules instead.
- Every ScreenGui gets the `Screen` frame, a StyleLink to `stylesheet`, `ResetOnSpawn` false, and `ZIndexBehavior` Sibling. `ui style sheet=… link=["StarterGui.X"]` links an existing GUI.
- Tag by role (`Panel`, `Card`, `Buy`); give every element a script touches a unique name.
- **Patch, don't rebuild.** To change an existing structure GUI, send its tree again with `"merge": true`. Children match by name; props and attributes are set, `tags` replaces the tag list, and missing children are built. GuiObjects the tree doesn't list are reported in `extra`, and `"prune": true` deletes them. Scripts and other non-GUI children stay. A class change is refused: delete or rename that element first.

## 7. Scripts and styles

One LocalScript per ScreenGui (`StarterGui.<Gui>.<Gui>Controller`), written with `script write`. For a converted GUI it goes outside (`StarterPlayer.StarterPlayerScripts.<Gui>Controller`) and finds parts by their `data-ui` names: a new convert replaces the whole GUI, and refuses when something was added to it. The points on tags, rules and `GetStyled` are for styled GUIs.

- **States are tags.** For a state a script decides (selected tab, sold out, open or closed), add or remove a tag and style it with a rule (`.Tab.Selected`, `.Panel.Closed`); the base rule's `transition` animates the change. Hover and press are `:Hover`/`:Press` rules, with no script.
- **Scripts write only what the sheet doesn't style:** texts, images, a progress bar fill's `Size`. A property written from a script (or set in the Properties window) overrides every rule for it until `inst:ResetPropertyToDefault("Prop")`.
- **Read styled values with `GetStyled`.** `frame.BackgroundColor3` returns the instance's own value, not what's on screen: use `frame:GetStyled("BackgroundColor3")`, or `frame:GetStyled("CornerRadius", "::UICorner")` for a pseudo instance. Pseudo instances aren't children, so `FindFirstChild("UICorner")` doesn't find them. `AbsoluteSize` and `AbsolutePosition` are the styled layout.
- **Styles land a few frames later.** After changing tags or parents, `task.wait(0.1)` before measuring.
- Click sounds come from the audio skill (a UI SoundGroup, a verified sound id). Server-driven values (coins, timers) come through the RemoteEvents or attributes named in the plan's Contracts.

Closing the shop: `.Panel` gets `"transition": 0.25` and a rule `{ "selector": ".Panel.Closed", "props": { "Position": [0.5, 0, 1.5, 0] } }`, and the controller only toggles the tag:

```luau
--!strict
-- ShopController: opens and closes the shop. The Shop sheet styles both states.
local gui = script.Parent :: ScreenGui
local panel = gui:WaitForChild("Screen"):WaitForChild("ShopPanel") :: Frame
local closeButton = panel:WaitForChild("Header"):WaitForChild("Close") :: TextButton

closeButton.Activated:Connect(function()
	panel:AddTag("Closed") -- .Panel.Closed moves it off-screen; .Panel's transition animates it
end)
```

Lint the open state: a closed panel is off screen on purpose.

## 8. Traps: the engine fails silently

| Symptom | Cause | Fix |
|---|---|---|
| A rule changes nothing | the property is set on the instance (a classic build, the Properties window, a script) | lint `rule_blocked`; `ResetPropertyToDefault`, unless the override is deliberate |
| `.Panel .Buy` matches nothing | a bare space isn't a combinator in Roblox | `ui style` rewrites it to `>>` and reports `fixed` |
| A prop is ignored | a misspelled prop or a wrong value type is stored without an error | read the `ui style` report: it checks each prop against the classes the selector matches |
| A token does nothing | the sheet and its derives don't define it | the report and lint (`missing_token`) name it |
| A rule matches nothing | a typo in a tag or name, or the GUI isn't linked | the report says "matches nothing yet"; lint `rule_unmatched` |
| The winner can change | two rules set the same prop at the same priority | lint `priority_tie`: give one a higher priority |
| A variant loses | a longer selector is more specific | compound tags (`.Buy.Sale`) and states per variant (`.Buy.Sale:Hover`) |
| A fill, inner frame or inner border pokes out of its parent's rounded corners | `ClipsDescendants` on a Frame cuts to the rectangle, not the `UICorner` | the parent is a `CanvasGroup` (it clips to its rounded shape); put its colour or gradient on a child frame, since a gradient on the CanvasGroup tints all its children. Check progress bars at a 2-5 % fill |
| A script reads the old color | property reads return the instance's own value | `GetStyled` |

## 9. Shared styles: derives

- Several GUIs share one base: put the fonts, buttons, and tokens in a `Base` sheet, then `ui style sheet="Shop" derives=[{"sheet": "Base", "priority": 1}]`. A sheet's own rules and tokens win over what it derives; between derived sheets, the higher `priority` wins. `derives` replaces the whole list.
- A sheet with derives gets no base rules (the base sheet has them).
- A theme can be a sheet of tokens only, derived at a higher priority than the base.

## 10. Convert an existing GUI (`ui export`)

A GUI built the classic way, or by hand in Studio, keeps its look on the instances. `ui export path=StarterGui.<Gui>` reads it as a sheet and a structure tree and changes nothing:

- `sheet` is a `ui style` call. What every element of a class shares becomes a class rule (`TextLabel`), sizes and positions aside. What same-named elements share becomes a role rule: the name without its trailing number is the tag (`Slot3` → `.Slot`). The rest goes to `#Name`, or to a variant tag (`.Card.Card2`) when the name repeats. UI components become `::` rules, and `ui theme` tokens and colors used by two rules become tokens.
- `tree` is a `ui build mode="structure"` spec: classes, names, tags, texts, images, and LayoutOrder under layouts.
- `kept` lists components that stay instances, each with its reason: a script may look for it (renamed, doubled, named in a script, or carrying tags or attributes), or rules can't make it. `not_in_tree` lists scripts and other non-GUI children.

`"apply": true` converts the ScreenGui in place as one undo step: it adds the tags, writes the sheet (`sheet`, default the GUI's name) and links it, resets the moved props to their defaults, and replaces the components with `::` rules. Names and scripts stay. Then it compares what the player sees with before: a value the sheet doesn't reproduce (an existing rule that wins, for example) goes back on the instance and is listed in `restored`, and `moved` lists elements whose size or position changed. Only a whole ScreenGui converts; exporting one element is read-only.

After converting:

1. Scripts that read look props from the instances now get the defaults: switch them to `GetStyled` (§7).
2. Class rules also style elements that scripts add later; give those their own tags if they should look different.
3. Rename tokens that read badly (`BottomBorder` → `Danger`), and move pixel sizes to Scale (§3). Then `ui lint screens=["all"]`.

## 11. Classic mode

For existing classic UI, or when the user asks: store tokens with `ui theme` (`{"primary": "#F5B82E", "surface": "#1E2433", "text": "#F2F4F8", "radius": 12, "font": "GothamBold"}` in ReplicatedStorage.UITheme), then `ui build` with `"$primary"` values and shorthands (`corner`, `stroke`, `padding`, `list`, `grid`, `aspect`, `text_size`, `gradient`, `size_constraint`, `scale`). Tokens `font` and `text` become every text element's default. Changing a token restyles everything built with it (`ui theme` reports `restyled`), but sizes stay on each instance, so give containers Scale sizes and constraints yourself. Scripts read runtime colors from `ReplicatedStorage.UITheme:GetAttribute("primary")`. `ui lint screens=["all"]` works the same.

Classic builds also set defaults (explicit props win): no border on any GuiObject, a clear background on TextLabel, ImageLabel, and ImageButton, and `ResetOnSpawn` false and `ZIndexBehavior` Sibling on a ScreenGui. Children of an element with a `list` or `grid` shorthand get LayoutOrder in spec order unless they set their own.

## 12. Check it

1. `ui lint path=StarterGui.<Gui> screens=["all"]` lays the GUI out on 7 virtual screens and reports issues per screen, plus each screen's panel sizes, smallest button, and smallest text. The presets are the ScreenGui sizes of `phone_small` 640×360, `phone` 749×368 (iPhone 13 Pro), `tablet` 1024×768, `tablet_large` 1366×1024, `desktop` 1280×720, `desktop_hd` 1920×1080, and `vr` 687×678 (Quest 3). iPads differ by model: add the target's landscape size as `"WxH"` (`"1180x820"` iPad 10th gen and Air 11", `"1194x834"` iPad Pro 11", `"1133x744"` iPad mini). Fix until clean, or explain each remaining item (on a converted GUI `screen_insets` is expected). The spacing codes (`crowded`, `near_edge`, `lopsided`) measure what is drawn, and a deliberate design (a price chip that straddles a card's edge) can still trip them: judge each one from a screenshot.
2. `ui inspect` shows the layout as text (absolute sizes, styled colors, tags, `::` helpers): cheaper than a screenshot for checking alignment.
3. `view screenshot` once per screen, compared side by side with the approved reference (`design show`).
4. `look_by_eye` in the lint result lists what numbers can't show (hover and press colors, transitions, shadows, VR in Play mode). Ask the user to check those.
5. Real devices (notch, top bar, portrait, console overscan, a GUI built at runtime): `references/device-testing.md`, after `ui lint` is clean.

## 13. Done checklist

- [ ] Phone first: `phone_small` and `phone` pass every iron-rule check above (text ≥ 14 px, taps ≥ 44 px, all inside the safe area, nothing cut off or overlapping); the report gives the phone result first.
- [ ] The look traces to an approved reference or user direction (name it in your report).
- [ ] Every size, color, and font lives in the sheet as rules and tokens; the tree holds only structure (no `rule_blocked`). Converted GUI: instead, both compare pictures were looked at, and what `listed` still says is in your report.
- [ ] Scale everywhere; pixels only in constraints (not for a converted GUI).
- [ ] AnchorPoint `[0.5, 0.5]` everywhere, except elements whose other anchor has a written reason, and converted GUIs.
- [ ] `ui lint screens=["all"]` is clean (or exceptions are explained), and the user has checked the `look_by_eye` items.
- [ ] Buttons have `:Hover` and `:Press` rules (converted GUI: their hover and press look comes from the script) and do what the plan says.
- [ ] No default names (`Frame`, `TextLabel`); every element the scripts touch has a unique name.
