# Style: pixel UI

One visible art-pixel grid, the shared master palette, hard corners and held animation poses. Cover both **3D voxel** and **2D pixel** games. The owner's `out/pixel/CORE.md` v5 is the source of truth. Keep the `ui-design` design gate, safe areas, structure/style separation and server contracts. This reference overrides continuously scaled type and Scale-only detail geometry where necessary to preserve the art grid. It does not authorize replacing existing GUIs.

Numbers below are design choices, not Roblox defaults. Sources are linked next to API facts; repo paths refer to this worktree. No game artwork, layout or wording is copied; no media identifier is supplied.

## 1. Pixel scale: responsive shell, integer detail

- **CORE v5 rule 11:** a UI art pixel p is a whole number of screen pixels, set by screen size in the table below. It is independent of the detail voxel (v), camera distance and FOV. Use the same table in **3D voxel** and **2D pixel** games.
- Let **S=min(viewport width, viewport height)**, the shorter edge in Roblox UI coordinates. This is landscape-equivalent height: rotation does not change p. Compact phone sprites stay readable at p=2; tablets/720p use p=3; large/1080p screens use p=4. The thresholds are UI design choices, not Roblox breakpoints or physical display-density guarantees.

| Shorter viewport edge S | p | Examples |
|---|---|---|
| S < 600 px | 2 | 640x360 phone; 360x800 portrait |
| 600 <= S < 900 px | 3 | 1024x768 tablet; 1280x720 desktop |
| S >= 900 px | 4 | 1366x1024 tablet; 1920x1080 desktop |

- Use full viewport dimensions to choose p; safe insets only reduce layout space. Reflow/paginate rather than continuously shrinking controls. A phone/tablet is not selected by device name alone. Write down the chosen p; no camera-derived UI scale or separate 2D UI table.
- **CORE rule 12:** design-distance shots and sizing checks lock both camera zoom distances at **16 studs**. Building owns the camera and world voxel (W)/detail voxel (v); those world sizes do not determine p. The 2D side-view camera looks from +Z. [Building camera policy](../../building/references/style-pixel.md#11-camera-for-3d-voxel-games).
- **Scale-first shell:** panel bounds, anchoring and responsive regions use Scale and container queries. Quantize the resulting visible widths/heights to `p*floor(length/p)` and origins to `p*round(position/p)`; leave unused margins. An arbitrary Scale fraction alone cannot guarantee this. Keep layout slots large enough for the snapped result; never alternate pixel sizes within one screen.
- **Two coordinate systems; choose one per island.** In screen units, write multiples of p and leave UIScale at 1. Alternatively, author a fixed island in integer art units and set its `UIScale.Scale=p`; a one-unit border then draws p pixels. Never multiply its geometry by p again. UIScale is a multiplier, not a pixel filter. Do not add fractional ancestors or animate Scale through intermediate values. Its API is [UIScale](https://create.roblox.com/docs/reference/engine/classes/UIScale).
- **Narrow exception to Scale-only:** fixed art details, sprite rectangles, borders, grid cells and snapped positions may use integer Offset values. Keep the outer screen responsive. `offset_size` is an expected lint note on these deliberate details; explain it, do not disable lint or freeze an entire screen to silence it. This follows the UIScale mechanism and the fixed-source-pixel image APIs below, rather than arbitrary fixed desktop layout.

Touch floor, in **art units per axis**, is `ceil(44/p)`. A notched silhouette also needs at least 3 art pixels per axis to retain its middle strips. The touch requirement comes from this repo's `ui-design` skill and lint, not an alleged Roblox accessibility guarantee:

| p | Minimum art size | Rendered minimum | 16-art-pixel icon |
|---|---|---|---|
| 2 | 22x22 | 44x44 | 32x32; needs a larger hit box |
| 3 | 15x15 | 45x45 | 48x48 |
| 4 | 11x11 | 44x44 | 64x64 |

For an island scaled by p, set its local target floor to the art count above; for unscaled screen geometry use the rendered count. A small close glyph sits inside that target. Keep the hit box fixed while the face moves. Inspect the final result after all constraints/scales: an unadjusted 44-unit floor inside UIScale p would instead produce an oversized 44p target.

### What lint actually checks

Run `ui lint path=StarterGui.<OwnedGui> screens=["all","360x800"]`. The seven presets include phone, tablet, desktop and VR. In `plugin/GaxiaRbxTools.lua`, `SCREEN_PRESETS`, `lintView` and `virtualViews` show that lint reads each visible control's `AbsoluteSize` and emits `small_target` when either dimension is below 44. It also checks overflow, off-screen bounds, contrast and spacing. Constraints are a means; the measured bounds are the result.

Lint clones GUI trees into virtual viewports and waits for layout/style queries; it does **not** execute your LocalScript resize/state controller there. It has no art-grid, nearest-neighbour, atlas-bleed or glyph-crispness check. For each p either use matching container-query styles or stage the corresponding sheet state before checking that screen; do not claim that an unchanged controller-driven clone verified all breakpoints. Later inspect actual viewport screenshots and Play-mode input separately. No Studio session was opened to write this guide.

## 2. Images: preserve source pixels

Both [ImageLabel](https://create.roblox.com/docs/reference/engine/classes/ImageLabel) and [ImageButton](https://create.roblox.com/docs/reference/engine/classes/ImageButton) have `ResampleMode`, `ScaleType`, `SliceCenter`, `SliceScale`, `ImageRectOffset` and `ImageRectSize`. Use `ResampleMode = Enum.ResamplerMode.Pixelated`; the property is ResampleMode, the enum is **ResamplerMode**. [Enum reference](https://create.roblox.com/docs/reference/engine/enums/ResamplerMode).

- **Icons:** use an original N-by-M source cell, rendered at Np-by-Mp with snapped origin. Pixelated sampling prevents smoothing; it does not repair non-integer scaling. Do not stretch a square sprite to a different aspect ratio. Leave the image unset until the owner supplies authorized art; do not build empty image placeholders and call them finished.
- **9-slice border:** set `ScaleType=Enum.ScaleType.Slice`, `SliceCenter=Rect.new(left,top,right,bottom)` in **source-image coordinates**, and `SliceScale=p` for an unscaled GUI. With an art-unit island already scaled by p, use SliceScale=1. Example: original 16x16 frame with a one-source-pixel rim uses Rect.new(1,1,15,15); at p=4 the rim is 4 screen pixels. Keep the target large enough for both borders and an interior. Use solid edge/centre colour runs; stretching a detailed edge distorts its pattern. [9-slice guide](https://create.roblox.com/docs/ui/9-slice), [SliceScale](https://create.roblox.com/docs/reference/engine/classes/ImageButton#SliceScale).
- **Sprite sheet:** for original 16x16 cells, cell (column,row) uses `ImageRectOffset=Vector2.new(column*16,row*16)` and `ImageRectSize=Vector2.new(16,16)`. Index from zero. Add atlas padding if required and compute offsets from the real padded stride. Swap the rectangle for normal/hover/press/disabled/selected; keep all cells' drawn footprint and hit bounds identical. Use the ImageButton API above, or state StyleRules when all states share one image. Keep 9-sliced panels and atlas icons separate unless their combined cropping has been tested.

Tool-format example, **rule fragment only**, to apply to a real owner-supplied image:

```json
{"selector":".PxIcon","props":{"ResampleMode":"Pixelated","BackgroundTransparency":1,"ImageTransparency":0,"ImageRectOffset":[0,0],"ImageRectSize":[16,16],"Size":[0,64,0,64]}}
```

The `ui` decoder in `plugin/GaxiaRbxTools.lua` accepts enum names, Vector2 arrays, four-number Rect arrays and FontFace family names. Style support is documented in [styling compatibility](https://create.roblox.com/docs/ui/styling/compatibility). For a p=4 9-slice rule use `ScaleType:"Slice", SliceCenter:[1,1,15,15], SliceScale:4`. CORE v5 rule 3 allows pixel sprites drawn in the master palette at the art pixel: Pixelated ImageLabels, particles, Beams, Trails and a pixel skybox. The ban on parts is Decal, Texture, SurfaceAppearance and textured materials (and smooth terrain); a voxel mesh may carry its flat palette texture. UI imagery is allowed; Crew still lacks image build classes. Never invent media IDs.

## 3. Shapes and fonts without image assets

**Units inside an optional UIScale=p island:** every number below is then in art pixels: TextSize 8, titles 12, UIStroke Thickness 1, bevel 1, shadow offset (1,2), grid CellSize 24 and CellPadding 2. Its local touch floor is ceil(44/p). Do not write 8p, p, (p,2p) or 24p inside that island: UIScale already multiplies them. CORE v5 records the owner-supplied Studio check (2026-10-26): Thickness 2 under UIScale 3 drew as wide as an unscaled Thickness 6. Crew does not offer this island mode; its recipes use screen units only.

**Hard plates:** Frame, BorderSizePixel=0, Rotation=0; no UICorner. At screen dimensions width,height, overlap same-colour rectangles `(0,p,width,height-2p)` and `(p,0,width-2p,height)`; both dimensions must be >=3p. The missing p-by-p corners remain transparent against the world. Do not fake corners with background-coloured squares. A transparent rectangular TextButton owns both plates, a caption and its hit region. Do not outline overlapping plates separately: their internal seams would show. Width is not the world voxel (W).

**Stepped bevel and shadow:** top/left uses the face ramp's light, bottom/right its shadow; p thick, at most two art pixels of bevel. A solid sibling in the face ramp's shadow, offset `(p,2p)`, supplies the drop shadow. Duplicate the notched silhouette if needed. Flat UI sprites may have a one-art-pixel edge in their own ramp's shadow; never outline world geometry or solid 3D models. No diamonds, blur, smooth gradients or glowing rings. UIStroke `ApplyStrokeMode=Border`, `LineJoinMode=Miter`, integer Thickness is useful on square plates, but Frame strips give stricter coverage. [UIStroke](https://create.roblox.com/docs/reference/engine/classes/UIStroke). Miter does not guarantee antialiasing is off.

### Shipped type, verified against the actual list

The [Enum.Font list](https://create.roblox.com/docs/reference/engine/enums/Font) and the [Font family/mapping table](https://create.roblox.com/docs/reference/engine/datatypes/Font/Family) confirm these names:

| Enum.Font | Family | Role here |
|---|---|---|
| Arcade | Press Start 2P (family key PressStart2P) | Confirmed pixel-art face; short buttons, HUD numbers and titles |
| Code | Inconsolata | Monospaced reading fallback, not a bitmap/pixel font |
| RobotoMono | Roboto Mono | Monospaced body/counters fallback, not a bitmap/pixel font |
| SciFi | Zekton | Angular display alternative, not a bitmap/pixel font |

Arcade and Press Start 2P are **one face**, not two separate pixel fonts. This checked list establishes no second native bitmap face. Do not invent `Enum.Font.Pixel`, `PixelifySans` or `Pixellari`. A font from an external catalog would need separate selection/permission and is outside these recipes.

For new styled text use FontFace; the `ui` family string `"PressStart2P"` is decoded with `Font.fromName`. In Luau `Font.fromEnum(Enum.Font.Arcade)` avoids a numeric asset identifier. [Font datatype](https://create.roblox.com/docs/reference/engine/datatypes/Font). Use `TextScaled=false`, TextWrapped=true and explicit screen-pixel sizes: start `TextSize=8p` (16/24/32 screen px at p=2/3/4), titles `12p` (24/36/48). Font raster pixels are not a second art-pixel scale: native glyphs are engine-rendered text, whose strokes are not proven to match p. Disclose that limitation. If every glyph must be a strict p-grid sprite, use authorized original sprite lettering and enlarge/paginate the layout; Crew's ui lane cannot do that.

This overrides the parent skill's usual TextScaled policy: fitting each string independently changes its apparent pixel size. Wrap, paginate or enlarge the region instead. If an existing screen requires TextScaled, bound it with UITextSizeConstraint, call it a typography compromise and inspect every supported language. ResampleMode is an **image** property, not a text property. Roblox text rendering and fallback glyphs are not proven bitmap-perfect by a font name or UIScale. [TextLabel text properties](https://create.roblox.com/docs/reference/engine/classes/TextLabel).

## 4. One palette, legible states, stepped feel

**One master palette:** [building section 4](../../building/references/style-pixel.md#4-palette-ramps-per-material). Crew uses the same named ramps from PIXEL_WORLD_PLAYBOOK. This file defines no colours. Ramp steps are **shadow, shade, base, light**, in that order; a 3-step ramp drops shade. The library owns the L* 13-20 and hue-shift 10-17 degree gates. Choose 4-8 ramps per game, 3-5 in a world scene. **Screen UI ramps count toward the game's 4-8, not a scene's 3-5.** Resolve four roles: **plate** defaults to stone (neutral), **text** to plaster (light text), **selected** to water (accent), **marker** to gold accent. When a default ramp is not in the game, map that role onto a ramp the game already uses and check contrast again, including hover/press/disabled pairs. No extra UI ramp is silently added. If no existing mapping passes, report the palette decision needed. A new ramp must enter the master library and pass its gates first.

The table shows default role bindings; substitute each resolved role throughout the rules, rather than requiring those four defaults in every game.

| State | Face | Edge | Text | Other cue |
|---|---|---|---|---|
| Normal | stone shade | stone shadow | plaster light | Top/left stone light, lower stone shadow |
| Hover/focus | stone light | stone shadow | stone shadow | Immediate swap |
| Press | stone shadow | stone shadow | plaster light | Face down p, lower bevel reduced |
| Disabled | stone light | stone shadow | stone shadow | LOCKED/UNAVAILABLE, controller blocks action |
| Selected | water shade | water shadow | plaster light | gold accent light square marker and SELECTED |

Bars use the selected role's base/light (water by default); exact value text sits on its own opaque plate-role shadow background, outside the N fill pixels. Edges/shadows use the face ramp's shadow. Do not copy the ramp hexes into this guide or invent a UI master palette.

Use a distinct indicator for selected+hover. Disabled and pending take precedence over transient hover/press. Keep labels readable (target 4.5:1) and test their actual state/background pairs; light fills need dark labels. Text state plus colour prevents a colour-only lock/equip signal. Use Activated for the action, with gamepad/touch selection feedback; selection never authorizes a server grant (parent skill's contracts).

**Rule 15, opaque fills:** plates, bars, bevels, shadows, markers and flashes use palette steps at BackgroundTransparency=0; text and strokes use TextTransparency=0/Transparency=0. Empty layout shells, image holes and unfilled hit boxes may be fully transparent (1), never partial alpha. Drop modal dimmers and translucent overlays; use opaque panels. Hover/press/disabled swaps keep opacity 0; no flash, tint fade or backdrop blend creates an intermediate colour. Original sprite alpha is binary (opaque palette pixels or empty holes), not smoothed edges.

Default feel is **instant palette/pose swaps**, then a held pose. For longer effects sample 8-12 times/second, quantize displacement to art pixels, hold each sample, and restore on release outside/cancel/focus loss. Never move/scale the hit box. Reduced motion keeps a marker/tint change only. `Enum.EasingStyle.Linear` exists but a Linear tween alone is still continuous; quantize its sampled output if used. **Constant is a hold policy, not an Enum.EasingStyle item** in the checked [EasingStyle list](https://create.roblox.com/docs/reference/engine/enums/EasingStyle). No invented Constant tween. Omit StyleRule transitions for immediate swaps; the actual [StyleRule transition API](https://create.roblox.com/docs/reference/engine/classes/StyleRule) accepts TweenInfo. Avoid long Quad/Back/Elastic motion and unquantized tint fades.

## 5. Recipes: structure plus StyleSheet fragments

These are `ui style` rule sets for a **custom sheet**, not overrides on a uikit-owned GUI. Build named structure with `ui build mode="structure" stylesheet="Pixel"`. Visible elements get Px, text PxText, actions PxButton. Examples use p=4 **screen units**, UIScale=1, for a 1920x1080 viewport. Recompute dimensions/breakpoints for the actual p; do not merely multiply the whole screen. These are anatomy fragments, not a verified complete screen.

Resolve the plate/text/selected/marker roles against the game's 4-8 ramps first (section 4). Populate a tokens-only `PixelPalette` from that master lookup with PlateShadow/Shade/Base/Light, TextLight, SelectedShadow/Shade/Base/Light and MarkerLight. Defaults bind stone/plaster/water/gold accent; missing defaults map to existing game ramps and require contrast checks again. These are semantic tokens, not hard-coded Stone/Water requirements. The Pixel sheet derives from it; no private hex defaults or inherited decoration rules are supplied.

Shared foundation (explicit 44 px floor; no inherited rounded or animated sheet):

```json
{"sheet":"Pixel","derives":["PixelPalette"],"base":false,"tokens":{"Ink":"$PlateShadow","Surface":"$PlateShade","Hover":"$PlateLight","Text":"$TextLight","Muted":"$PlateShadow"},"rules":[
 {"selector":".Px","props":{"BorderSizePixel":0,"Rotation":0,"BackgroundColor3":"$Surface","BackgroundTransparency":0}},
 {"selector":".PxText, .PxButton","props":{"FontFace":"PressStart2P","TextScaled":false,"TextSize":32,"TextWrapped":true,"TextColor3":"$Text","TextTransparency":0}},
 {"selector":".PxText","props":{"BackgroundTransparency":1}},
 {"selector":".PxButton","props":{"AutoButtonColor":false,"BackgroundColor3":"$Surface"}},
 {"selector":".PxButton:Hover","props":{"BackgroundColor3":"$Hover","TextColor3":"$PlateShadow"}},
 {"selector":".PxButton:Press","props":{"BackgroundColor3":"$Ink","TextColor3":"$Text"}},
 {"selector":".PxButton.Disabled, .PxButton.Disabled:Hover, .PxButton.Disabled:Press","props":{"BackgroundColor3":"$PlateLight","TextColor3":"$Muted"}},
 {"selector":".PxButton.Selected, .PxButton.Selected:Hover","props":{"BackgroundColor3":"$SelectedShade","TextColor3":"$Text"}},
 {"selector":".PxButton.Selected:Press","props":{"BackgroundColor3":"$Ink","TextColor3":"$Text"}},
 {"selector":".PxButton.Disabled.Selected, .PxButton.Disabled.Selected:Hover, .PxButton.Disabled.Selected:Press","props":{"BackgroundColor3":"$PlateLight","TextColor3":"$Muted"}},
 {"selector":".PxButton::UISizeConstraint","props":{"MinSize":[44,44]}}
]}
```

Selected/Disabled are application tags, not engine pseudo-states; map pending to Disabled plus a PENDING caption. The controller updates markers/text and blocks actions. Compound rules keep disabled above selected/press. Selected plates switch edge/bevel to the resolved selected role, then restore the plate role for a press pose. Insets/shadows/markers need their own space. Add a square selected-marker Frame as needed.

### 1. HUD bar

Tree: HUD(Frame) contains Identity(TextLabel), HP(Frame), XP(Frame); each meter has its own Fill and Value. Keep above movement/jump regions. Use separate names/tags for HP/XP so their runtime values do not share a width rule.

```json
[
 {"selector":".PxHUD","props":{"Size":[0.92,0,0.20,0],"Position":[0.04,0,0.04,0],"BackgroundColor3":"$Ink"}},
 {"selector":".PxIdentity","props":{"Size":[0.30,0,1,0]}},
 {"selector":".PxHP","props":{"Position":[0.34,0,0.12,0],"Size":[0.62,0,0.30,0],"BackgroundColor3":"$Ink"}},
 {"selector":".PxXP","props":{"Position":[0.34,0,0.58,0],"Size":[0.62,0,0.30,0],"BackgroundColor3":"$Ink"}}
]
```

Check: low health, long identity, numeric values and labels survive portrait reflow.

### 2. Button

Tree: Action(TextButton) with Top/Left/Bottom/Right(Frame) bevel strips; caption may be the button's own Text. This is the square variant. For notches, make Action transparent with empty Text and add both silhouette plates plus a caption from section 3; state rules must paint both plates and the caption text colour explicitly. Move only the face group in its fixed action slot.

```json
[
 {"selector":".PxAction","props":{"Size":[0,288,0,96]}},
 {"selector":".PxAction > .PxTop","props":{"Size":[1,0,0,4],"BackgroundColor3":"$PlateLight"}},
 {"selector":".PxAction > .PxBottom","props":{"AnchorPoint":[0,1],"Position":[0,0,1,0],"Size":[1,0,0,4],"BackgroundColor3":"$PlateShadow"}},
 {"selector":".PxAction > .PxLeft","props":{"Size":[0,4,1,0],"BackgroundColor3":"$PlateLight"}},
 {"selector":".PxAction > .PxRight","props":{"AnchorPoint":[1,0],"Position":[1,0,0,0],"Size":[0,4,1,0],"BackgroundColor3":"$PlateShadow"}}
]
```

Check all five states, focus, touch, release outside and disabled activation. No UIScale hover pulse.

### 3. Panel with title

Tree: a transparent PanelSlot(Frame) with Shadow, Panel(Frame); Panel contains Title(TextLabel), Close(TextButton), Body(Frame/ScrollingFrame). Give Close PxButton and keep its hit box >=44. A title is a flat plate, not a rotated ribbon.

```json
[
 {"selector":".PxPanelSlot","props":{"AnchorPoint":[0.5,0.5],"Position":[0.5,0,0.5,0],"Size":[0.92,0,0.82,0],"BackgroundTransparency":1}},
 {"selector":".PxShadow","props":{"Position":[0,4,0,8],"Size":[1,0,1,0],"BackgroundColor3":"$Ink","ZIndex":1}},
 {"selector":".PxPanel","props":{"Size":[1,0,1,0],"BackgroundColor3":"$Surface","ZIndex":2}},
 {"selector":".PxTitle","props":{"Size":[0.78,0,0.18,0]}},
 {"selector":".PxClose","props":{"AnchorPoint":[1,0],"Position":[1,0,0,0],"Size":[0,48,0,48]}},
 {"selector":".PxBody","props":{"Position":[0.04,0,0.22,0],"Size":[0.92,0,0.72,0],"BackgroundTransparency":1}}
]
```

Check: longest title, close target and shadow all fit safe bounds. Resnap panel and title/body edges.

### 4. Inventory slot grid

Tree: Slots(ScrollingFrame), UIGridLayout and Slot(TextButton) children; decorative marks belong **inside** Slot so the grid cannot lay them out as extra items. Use an original PxIcon image when supplied, or an item abbreviation. Keep labels/state badges readable.

```json
[
 {"selector":".PxSlots","props":{"Size":[1,0,1,0],"AutomaticCanvasSize":"Y","ScrollingDirection":"Y","BackgroundTransparency":1,"ScrollBarThickness":4,"ScrollBarImageColor3":"$Ink","ScrollBarImageTransparency":0}},
 {"selector":".PxSlots::UIGridLayout","props":{"CellSize":[0,96,0,96],"CellPadding":[0,8,0,8],"FillDirectionMaxCells":4,"SortOrder":"LayoutOrder"}},
 {"selector":".PxSlot","props":{"BackgroundColor3":"$Surface"}},
 {"selector":".PxSlot.Selected > .PxMarker","props":{"Visible":true}},
 {"selector":".PxMarker","props":{"Visible":false,"Size":[0,8,0,8],"BackgroundColor3":"$MarkerLight"}}
]
```

Every ScrollingFrame, including panel/dialogue bodies, must set a palette ScrollBarImageColor3, ScrollBarImageTransparency=0 and thickness p, or hide its bar and paginate. The example bar is palette-coloured, fully opaque and p thick (4 here). The owner-provided Studio check (2026-10-26) found a new ScrollingFrame's default bar white (1,1,1), transparency 0 and thickness 12, with stock rounded top/middle/bottom images. Colour alone does not make those caps pixel art. **The strict option is pages:** ScrollBarThickness=0 and a fixed slot count per page, as Crew does.

Slots are 24 art pixels square with 2-art-pixel gaps: p=2/3/4 gives 48/72/96 screen-pixel cells and 4/6/8 gaps. Recompute column count; enlarge slots for state text. Check 0/1/many items, last row, selected+hover, LOCKED and equipped text.

### 5. Dialogue box

Tree: Dialogue(Frame) with Speaker/Message(TextLabel), Choices(Frame) and Continue(TextButton). Longer choices stack and the region grows/scrolls; no tiny text to keep a fixed box.

```json
[
 {"selector":".PxDialogue","props":{"AnchorPoint":[0.5,1],"Position":[0.5,0,0.92,0],"Size":[0.92,0,0.38,0],"BackgroundColor3":"$Surface"}},
 {"selector":".PxSpeaker","props":{"Position":[0.04,0,0.04,0],"Size":[0.92,0,0.20,0]}},
 {"selector":".PxMessage","props":{"Position":[0.04,0,0.26,0],"Size":[0.92,0,0.42,0],"TextXAlignment":"Left","TextYAlignment":"Top"}},
 {"selector":".PxChoices","props":{"Position":[0.04,0,0.72,0],"Size":[0.92,0,0.24,0],"BackgroundTransparency":1}},
 {"selector":".PxContinue","props":{"Size":[1,0,1,0]}}
]
```

Continue gets PxButton. Check a long localized message, fallback glyphs, gamepad choice and the touch floor; enlarge rather than overlap the next region.

### 6. Health/XP with stepped fill

Tree: Track(Frame) with Fill(Frame) and Band(Frame); Value(TextLabel) is on a separate dark plate so fill colour never changes text contrast. Tags identify each meter's live fill. Rules start at half of a 72-art-pixel track, not a gameplay binding.

```json
[
 {"selector":".PxTrack","props":{"Size":[0,288,0,24],"BackgroundColor3":"$SelectedShadow"}},
 {"selector":".PxFill","props":{"Size":[0,144,0,24],"BackgroundColor3":"$SelectedBase"}},
 {"selector":".PxBand","props":{"Size":[0,144,0,4],"BackgroundColor3":"$SelectedLight"}},
 {"selector":".PxValue","props":{"Size":[0,144,0,48],"BackgroundColor3":"$PlateShadow","BackgroundTransparency":0}}
]
```

Clamp finite fraction to 0..1, treat invalid numbers as zero, then `n=floor(fraction*N)` for N interior art pixels. Set fill/band width to n*p screen pixels (or n in a scaled art island), zero => hidden, full => N. Keep the exact numerical value even when geometry is quantized. A 10-segment meter can instead show/hide whole cells, with the count explicitly documented. Update a per-meter style rule/token on styled GUIs, not an instance Size that blocks its rule. Check 0, one step, half, full, negative, NaN and infinity.

### 7. Toast / a moment's banner

Tree: Toast(Frame), Message(TextLabel), Dismiss(TextButton). This is also a VFX moment's banner, such as level up (UI owns its screen pieces). Keep p fixed in up to 3 held steps: plate, then title, then text, or widen the plate by whole art pixels a tick. Never a UIScale or Size scale step. Use opaque ramp pieces and show/hide, not a fade/elastic slide. Queue rather than cover another message or close button.

```json
[
 {"selector":".PxToast","props":{"Position":[0.08,0,0.08,0],"Size":[0.84,0,0.16,0],"BackgroundColor3":"$Surface"}},
 {"selector":".PxToastMessage","props":{"Position":[0.04,0,0,0],"Size":[0.72,0,1,0]}},
 {"selector":".PxDismiss","props":{"AnchorPoint":[1,0.5],"Position":[1,0,0.5,0],"Size":[0,48,0,48]}}
]
```

Dismiss gets PxButton. Check a queue of three, a long message, safe top inset, touch/focus dismissal and no success claim before server acknowledgement.

## 6. Amateur tells and acceptance

| Tell | Repair |
|---|---|
| Blurry sprites or alternating pixel widths | Integer source-to-screen ratio, Pixelated sampling, snapped origin |
| One crisp icon beside a differently scaled one | One p across the whole visible UI |
| Rounded panel over a square-pixel world | Square or true notched plates; remove inherited corners |
| Notches filled with the wrong background | Transparent silhouette assembled from rectangles |
| Whole-screen desktop canvas squeezed on a phone | Scale-first regions, reflow, large independent hit areas |
| Smooth gradient bevel, glow or springy scale pulse | Flat strips, solid offset shadow, held poses |
| Different letter sizes for each button | Fixed type role sizes, wrap/enlarge text |
| Pixel-font claims from a monospace fallback | Name the actual face and document fallback glyphs |
| One shade for disabled and selected | State text plus different persistent markers |
| Thin hairlines or clipped thick strokes | p-unit frame borders and room reserved for them |

- [ ] Reference and named master ramps are recorded; no UI-specific palette or hex defaults.
- [ ] Chosen p follows the screen-size table: shorter edge <600/600-899/>=900 gives p=2/3/4, for both 3D voxel and 2D pixel.
- [ ] One p; integral rendered origins/sizes, sprite ratios, borders and grid gaps at every target viewport.
- [ ] Every recipe needed by the job has all states and a fixed >=44 px hit area after scaling.
- [ ] Opaque ramp fills/flashes and binary sprite alpha; no translucent dimmers, round helpers, soft gradients, blur, unquantized scaling or copied art/IDs. Native prompt and stock scrollbar fallbacks are disclosed as off-style.
- [ ] Typography is explicit; body type >=16 screen px, long/localized strings fit, fallback is disclosed.
- [ ] `ui lint screens=["all","360x800"]` checked in each relevant style state; deliberate fixed-detail notes explained.
- [ ] Later consistency shots lock both zoom distances at 16 studs (rule 12), at 1080p and phone, inspected at 1:1 pixels: world uses W/v, UI uses its own p, all use master ramps and the outline rule. Check atlases, slices and insets.
- [ ] Later mouse/touch/gamepad, press cancellation, reduced motion, live bars and server response states checked in Studio.

**Unchecked runtime evidence:** none of the recipe fragments has been rendered in Studio during this task. Font raster quality, non-Latin fallback, combined UIScale/slice/stroke rasterization and input/resize behaviour require those later checks. API existence is sourced; visual correctness is not asserted.

## 7. World-space UI: name tags, damage numbers and prompts

CORE v5 rule 9 assigns these to UI. Building owns signs and the camera; VFX owns the world's stepped motion. Coordinate the anchor and event, then build a custom UI view rather than adding outlined geometry to a solid model.

- **Name tags:** BillboardGui with Adornee pointing to the real target; put its anchor above the target in whole detail voxel (v) increments. Use `StudsOffsetWorldSpace` for a world-axis offset, `MaxDistance` for an explicit readable range and `AlwaysOnTop=false` for normal occlusion. The kit's existing `components/nameplate.mjs` demonstrates these properties, but is not a pixel theme. Use the same named ramps and p as screen UI. A screen-sized billboard can have `Size` with Offset components; keep its canvas/children on the integer screen grid. World projection can still move its screen origin by fractions: pixel-exact origins require a controller that projects and snaps a screen overlay instead. [BillboardGui](https://create.roblox.com/docs/reference/engine/classes/BillboardGui).
- **Damage numbers:** short authoritative damage text in that same view or a projected screen TextLabel; coalesce repeated events and cap concurrent labels. Hold rise poses at 8-12 steps/second, each an integer art pixel; remove on expiry, with no soft fade or shrinking type (so not `Gaxia.Effects.ShowWord`: it glides and fades). Damage numbers report a server-confirmed outcome, never choose damage. The screen-size p stays fixed during feedback; camera distance does not select UI scale.
- **BillboardGui prompts:** keep the same face/edge/text state roles, focus/touch cue and >=44 px final target. A world marker is not automatically an input surface: follow the existing scripting/UI input pattern, real interaction distance and server eligibility checks. The native ProximityPrompt is **off-style**: its engine-drawn widget is not palette-bound, opaque or square. Use it only when no custom prompt code is allowed, and say so in the answer. With code, set `Style=Enum.ProximityPromptStyle.Custom` and draw it from these recipes, retaining real range, hold/input and server checks. [ProximityPrompt](https://create.roblox.com/docs/reference/engine/classes/ProximityPrompt), [style enum](https://create.roblox.com/docs/reference/engine/enums/ProximityPromptStyle). `components/marker.mjs` demonstrates finite MaxDistance and explicit AlwaysOnTop choices. Do not show through walls unless the design calls for it.
- **Wall pictures and long signs:** a SurfaceGui picture or sign is world art: **one art pixel = detail voxel (v)**, independent of screen p. Use `SizingMode=Enum.SurfaceGuiSizingMode.PixelsPerStud` and `PixelsPerStud=m/v` for a whole m; for example 50 at v=0.5 gives m=25. Render each Pixelated ImageLabel so one source pixel covers m canvas pixels. A picture N art pixels wide spans N·v studs. Text too small to draw at v stays a building part sign (3 × 5 v letters) or moves to a BillboardGui at p. A **BillboardGui sized in pixels uses p**; do not turn a wall picture into a third world pixel size by matching it to p. Use opaque master-ramp art; check perspective separately at the rule-12 design distance. [SurfaceGui](https://create.roblox.com/docs/reference/engine/classes/SurfaceGui), [sizing enum](https://create.roblox.com/docs/reference/engine/enums/SurfaceGuiSizingMode).

Later lock both zoom distances at 16 studs for design checks; also check supplemental near/far views, occlusion, overlapping names, burst damage, streaming/removal, prompt range and actual mouse/touch/gamepad input. Screen `ui lint` alone does not validate these; the existing kit's world checks in `server/lib/uikit/world.mjs` provide useful footprint/range patterns, not validation of this custom sheet. Both 3D voxel and 2D pixel games use these rules; both use the same screen-size p table.

## 8. uikit pixel theme: proposal, not shipped

`server/lib/uikit/theme.mjs` discovers JSON themes and `server/test/uikit/uikit-theme.test.mjs` loops through them, but also asserts an exact three-theme list. More importantly, the loader accepts only fonts with measured advances in `metrics/fonts.json`; Arcade/PressStart2P is absent. `components/kit.mjs` computes responsive spacing/text sizes and `components/bar.mjs` draws a continuous fraction-based fill. A JSON palette/corner change would not establish the integer art grid or stepped meter behaviour. A full pixel theme therefore needs logic/metric work outside this assignment.

Propose a later `pixel` theme only with validated font measurements, shared palette/state ramps, zero corner radii, integer cell/border/origin policy, quantized meters and held feedback, plus tests over every theme and device breakpoint. Then update the theme-count expectation, docs/catalog and DESIGN.md choice path. Until then use this custom `ui` StyleSheet workflow; never patch a uikit-owned GUI by hand or pass an unimplemented `theme="pixel"`.
