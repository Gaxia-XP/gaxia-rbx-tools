# Race gameplay systems and HUD

## Server-authoritative race
- **Checkpoints**: taken in order. The finish counts only after the last checkpoint.
- **KillZone and hazards** return the racer to their last checkpoint.
- **Live rank** = checkpoint index, then distance to the next checkpoint. Never use Z position, because routes curve.
- **Test mode**: MinPlayers 1.
- **Server-owned physics hazards**: spawn rolling balls on the server and call `SetNetworkOwner(nil)`.

## Moving obstacles
- **Clock**: run them on the client, deterministically from `workspace:GetServerTimeNow() % period`, all in one PreSimulation loop.
- **Moving**: use `workspace:BulkMoveTo`, then set `AssemblyLinearVelocity` to the motion's derivative so riders get carried.
- **Server-owned riders don't work.** An unanchored, server-owned platform held by an AlignPosition
  (riders "by friction") did not carry players (owner 2026-10-18, "moving part ไม่พา character ไปด้วย"):
  the character is simulated on its client. Fix used: the server moves the platform **anchored** on
  `workspace:GetServerTimeNow()` (for the anti-cheat) and sets `MoveStart`; a client LocalScript
  (`MovingPlatformsClient`) moves the same parts on the same clock in `PreSimulation` and sets
  `AssemblyLinearVelocity` to the path's derivative. Keep the formula identical on both sides.
- **Blink platforms** write only when their state changes.
- **Wave/blink phase** must travel with the runner: phase for platform i = −(i−1)·Δ (Δ = 0.4). With the wrong sign, CP5→CP6 was impossible.
- **Hits on CFrame-driven parts**: `Touched` is unreliable, so query a box (`GetPartBoundsInBox`) every frame.
- **Knockback**: PlatformStand for 0.6 s, +30 upward, 0.8 s debounce. Tune strength in playtests (a sweeper went from 55 to 40).
- **Dash, lunge, dodge**: the client runs it, the server keeps the cooldown; module and tests in the scripting skill's `references/dash.md`.
- **Pad trigger zones**: build them from the world AABB with a generous height. A rotated cylinder's local-axis zone was 0.4 studs tall and never fired.
- **Guided launches**: disable controls and drive `humanoid:Move(dir)` until landing.

## Default animations
Custom avatar animation packs can break movement; a custom swim animation made an underwater section impossible. Force the defaults:
```lua
player.CharacterAppearanceLoaded:Connect(function(char)
    local hum = char:FindFirstChildOfClass("Humanoid")
    local d = hum:GetAppliedDescription()
    for _, f in {"ClimbAnimation","FallAnimation","IdleAnimation","JumpAnimation",
                 "RunAnimation","SwimAnimation","WalkAnimation"} do d[f] = 0 end
    hum:ApplyDescription(d)
end)
```

## Rotating dances on display NPCs (obby-for-robux leaderboard dancers, 2026-11-16)
Each board's #1 dances in front of it; the owner wanted every board on a different dance, changing every ~10 s.
- Make one `Animation` per dance and `ContentProvider:PreloadAsync` each once, for every board together. When one arrives, give it to the dancers that have no dance yet.
- Each dancer loads its own tracks on demand and caches them per dance. Pick a downloaded dance that no other board is dancing and this board isn't dancing now, and prefer one other than its previous dance.
- Switch after a whole number of loops: 3 × 4 s = 12 s, so the switch lands on a loop end. Crossfade with `old:Stop(0.4)` and `new:Play(0.4)`.
- Chain the next switch with `task.delay`, guarded by the slot's swap token, so the timer of a replaced or unbound dancer dies. A LoadAnimation failure drops that dance from the pool and tries another.

## Libraries
Gaxia Packages, not hand-rolled code or separate copies of its parts: it holds Signal, Trove, timers (`Scheduler`), ZonePlus (`Zone`) and ProfileStore (`Data`). Record in `docs/packages.md` which package each system uses, and which systems go into Gaxia (standing rule 16).

## HUD
- **Game-neutral UI kit:** `ui-handbook` holds the general rules (sizes, the three screen areas, phone dead zones, short screens), the UI bugs that come back in every project with their fixes, and drop-in components (SafeArea, WindowStack, SideRail, CardGrid, Motion, Toast). This file keeps what was specific to one game.
- **Measure the core GUI first.** At 1280×720, chat covers x 8–484 and y 5–233, and the player list starts at x≈1110. Put the race HUD at top centre and the feed at bottom centre.
- **Results**: hide the race UI during Results, and hold 2 s (ALL_DONE_HOLD) before showing them so the finish banner is seen.
- **Layout and styling**:
  - a `Short` container query for screens under 500 px tall;
  - StyleSheets with a `Hidden` tag;
  - `ResetOnSpawn` off;
  - text capped at 100 px.
- **A full-screen menu over a small HUD**: disable the HUD ScreenGui while the menu is open. On phones the menu covered the HUD, yet taps reached HUD buttons nobody could see. Read the menu's real DisplayOrder in the place first: a review assumed 0, and it was 100 (cooking-battle 2026-11-08).
- **Next to Gaxia toasts** (GaxToasts: IgnoreGuiInset, DisplayOrder 2000, 290 px wide at 16 px from the right and top; an action toast is 104 high), a top-right HUD column sits at `UDim2.new(1, -(290 + 16 + 8), 0, 12)` (cooking-battle 2026-11-08).
- **Touch menus** (dragon-city 2026-10-26):
  - Only buttons sink input: set `Active = true` on a menu's Frames and labels, or taps fall through to the world (ghost jumps, ClickDetectors behind it).
  - Set `SortOrder = Enum.SortOrder.LayoutOrder` on every UIListLayout made with `Instance.new`; one sorted by Name.
  - Close buttons use "×" (U+00D7): "✕" (U+2715) renders as a box in GothamBold. Emoji ignore `TextColor3`, so check their contrast on the button colour.
  - A bottom-right bar (its own ScreenGui, `ScreenInsets = DeviceSafeInsets`, AnchorPoint (1, 1)) re-fits to the TouchGui `JumpButton`'s `AbsolutePosition` every 0.5 s: the button moves with no size signal.
  - Tap to place: a tap is press + release within 10 px and 0.3 s with `gameProcessed` false, aimed with `Camera:ScreenPointToRay(input.Position)` intersected with the walking plane rather than part raycasts. A ClickDetector on the building's Model makes the whole model clickable.

## Restyling a whole game UI (stud GUI "Style G", 2026-10-17)
- **Retheme through the tokens, not the instances.** Change the base sheet's token attributes, and remap rule colours (e.g. TextColor3 `$Iron`→`$Ink`) on every derived sheet.
  - Store the old values first: `OrigTokensJSON` on the base sheet, and `OrigTextColor3`/`OrigBackgroundColor3` on each rule. Then the old look comes back in one run.
  - Leave sheets with their own palette (AdSlides) alone.
  - WorldSigns derive the same base, so the 3D signs recolour too. Tell the owner to check them in Play.
- **Tiled studs on a surface:**
  - A Frame holding a UIListLayout can't take an overlay child, because the layout would place it as an item. Swap those Frames for ImageLabels tagged `Studs`: rule Image `$StudTile`, ScaleType Tile, TileSize 28 px, ImageTransparency 0.8. Decoration modules that bake overlay children (GingerDecor's HtDots, HtFoil, Icing and SnowCap) hit the same trap: keep the content in a child container that holds the list layout, and place its siblings explicitly (2026-11-09).
  - Archive the old Frames (`OrigParent` attribute) and mark the new ImageLabels `SkinnedFrom = "Frame"`.
  - Buttons and pills have no layout, so give them a child ImageLabel `Studs` tagged `Overlay` instead (full size, ImageTransparency 0.86). Add a corner rule per parent class (`.Btn > .Overlay::UICorner`).
  - **The parent's UIPadding pushes the overlay too**, so a "full size" overlay only covers the padded content box: a rail button with 0.55 top padding got studs on its bottom third. Cancel the padding with one rule per padded class.
    - Content size is `1 - padL - padR` wide and `1 - padT - padB` high.
    - Set `.Btn > .Overlay` Size = `(1/contentW, 1/contentH)` and Position = `(-padL/contentW, -padT/contentH)`.
    - Check it: in `script run`, compare each overlay's AbsolutePosition and AbsoluteSize with its parent's. They should match within 1.5 px.
    - Change a class's padding and its overlay rule together.
  - After the overlay fix, a VR-only `near_edge` at 0 px on a `Studs` overlay is the overlay sitting exactly on its button face. It is a false positive.
- **Row and title-bar widths must add up.** In a horizontal UIListLayout, the item scales plus `(n-1) × Padding` must fit in `1 - padL - padR`. A Boost row summed to 1.055 of a 0.94 box, so its last button hung past the edge (`near_edge`, then `lopsided` once trimmed).
  - Give the text column a `::UIFlexItem` with FlexMode Fill. It takes the slack, and the close X lands on the right edge.
  - A 3 px Border UIStroke draws outside the box. Leave about stroke + 4 px between a button and its bar's edge, and keep the 44 px touch floor in mind on phone_small.
- **Image icons** are ImageLabels tagged `Icon` with a `UIAspectRatioConstraint`.
  - Give both Size scales non-zero values (FitWithinMaxSize). An X scale of 0 renders 0×0.
  - Upload icons and tiles group-owned (`vfx/upload_group.py`).
- **Close buttons:**
  - A panel's close X becomes `.Danger` red.
  - An acknowledge button ("OK"/"Got it" on a lock/appeal notice) stays `.Ghost`.
- **`screen_insets` on a modal** (an `IgnoreGuiInset` + DeviceSafeInsets GUI whose panel dodges the top bar with a hand-made `-58` px offset). Switch the GUI to `IgnoreGuiInset = false` + `ScreenInsets = CoreUISafeInsets`, as the HUD has, and drop the offset from the panel.
  - Keep the dark backdrop full-bleed with an ID rule: Position `(0,0,0,-80)`, Size `(1,0,1,80)`. `ui lint` then reports `off_screen` on that backdrop only, which is intended.
  - When the panel is the backdrop's **child** (HUD `BoostDim > BoostPanel`), the bleed moves and grows it. Undo the bleed on the child (bleed `b`, height scale `h`): Position `(0.5,0,0.5,b/2)` and Size `(w,0,h,-round(h*b))`. Check with AbsolutePosition and AbsoluteSize before and after; they should be equal.
  - Store `OrigScreenInsets`/`OrigIgnoreGuiInset` on the ScreenGui before you switch (2026-10-17).
- **"Tail" means a coil-style line, not particles** (owner 2026-10-18, lobby portal: "ต้องเป็นเส้นสวยๆ
  เหมือนของ speed coil"). The first pass used particle streaks and was redone. Recipe = the coils'
  `CoilTrail` (texture 98298125240763, Stretch, FaceCamera, Transparency 0.15→1, WidthScale 1→0.25,
  2–3 stop gradient) on pooled attachment pairs (0.8 apart) a client LocalScript flies along paths:
  `StarterPlayerScripts.PortalPullFX` + tag `PortalPullFX` (inward spirals, ~150° turn, progress^1.6,
  9 comets, paused past 150 studs). In lavender fog LightEmission 1 washes the line out; 0.5 +
  Brightness 2 read better. Trails only draw while moving: preview them in Edit with a throwaway
  driven copy, then remove it.
  **Every Trail made in code sets `FaceCamera = true`** (owner 2026-10-21: the course clear-reward
  `CourseTrail`, top/bottom attachments on the HRP, was a vertical sheet that vanished seen from above).
  Scan with `explore grep "Instance.new(\"Trail\")"` as well as the instance tree; a static scan misses them.
- **Guide beam to a target** (owner 2026-10-21: the new-player line to the Easy portal "ยังไม่ดีพอ"; it was a
  straight, flat, untextured beam from the feet). Recipe in `StarterPlayerScripts.CoursePortals`:
  - Follow the walkable path, not an arc (owner 2026-10-21: "โค้งไปตามทางที่เดินได้เหมือน Pathfinding"; an
    upward arc read as "pointing at the sky"):
    - `PathfindingService:CreatePath` + `ComputeAsync` on the client, on its own thread. It works in Edit
      too, so you can preview it. Recompute after the player moves 3 studs; draw a straight line when no
      path is found.
    - Waypoint heights are the navmesh's guess (a spawn pad top read 1 stud low): raycast each one down
      to the floor, then lift it 0.35 studs.
    - Smooth the waypoints as Catmull-Rom with one Beam per segment. One Attachment per point, in
      `workspace.Terrain`, with its X axis along the tangent T = (P[i+1] − P[i−1]) / 2. Then
      `CurveSize0 = |T_i|/3` and `CurveSize1 = |T_i+1|/3`. Bezier: P1 = A0 + A0.Axis·CurveSize0,
      P2 = A1 − A1.Axis·CurveSize1.
    - Sample those Beziers into a polyline with lengths, so arrows can sit at a distance along the path.
  - Line: thin (0.3 studs) plus a soft glow (1.1). The owner asked for it narrower than 0.7/2.4. The first
    segment fades in, and everything fades out near the target.
  - Check where the spawn faces: this lobby's spawn looks away from the portals, so a line behind the player
    is never seen. Turn the camera to the target once, 0.3 s after spawning (Custom camera keeps it).
  - Preview it in Edit: build a throwaway copy, screenshot it from behind and from the side, then remove it.
    Remove the Terrain attachments too.
  - Arrows on the line, no image upload: draw a chevron as 4 rotated `Frame` bars (UICorner) in a
    `SurfaceGui` (Front face) on an invisible, non-query Part in the camera.
    - Space them every 3.5 studs along the path. Flow them toward the target, keeping each arrow's place on
      the path as the player walks. Start 2.5 studs ahead of the player. Pool up to 24.
    - Thin stroke: the owner asked for thinner and more of them. The bars are 0.13 of the canvas (colour) and
      0.06 (white); they were 0.27/0.14.
  - Lay each arrow on the floor: canvas `+Y` = the flat (XZ) tangent tilted up 30°, and the Front face (`-Z`)
    looks up and back toward the player. Two orientations failed on 2026-10-21:
    - lying in the curve's plane: edge-on from behind, nearly invisible
    - square to the camera: the tangent projects onto "up the screen", and the owner read it as "ชี้ขึ้นฟ้า"
      (pointing at the sky)
  - Size: the owner found 2.4–3.6 studs too small; now 3.4 → 5 studs (feet → target), not yet owner-confirmed.
- **Big balances must fit** (owner asked 2026-10-18: "หลักหมื่นหรือหลักแสน+ ใส่พอดีไหม"). `.Display` text is
  TextScaled with `MinTextSize` 14, so a long number doesn't shrink further: it overflows. Check it by
  measuring, not by eye: `TextService:GetTextBoundsAsync` with `Font.fromEnum(Enum.Font.FredokaOne)`
  (the label's own `FontFace` reads Legacy in Edit, since the sheet supplies it) against the label's box
  at desktop size × the phone_small factor from `ui lint` panels (LeftRail 120/175). The HUD coin pill
  (86×40, 59×27 on phone_small) fit "1,250 Gax" but not "98,765 Gax". Fix: `UIUtil.formatCompact`
  (9,999 · 12.3K · 999K · 1.2M; the shop header passes `fullBelow` 1e6), unit-tested on a clone.
- **Status chips belong in the topbar row** (owner 2026-10-18: "UI รกบังจอ… Label status ควรขึ้นไปสุดจอ").
  Move them to their own ScreenGui (+ a cloned `StyleLink`) with `ScreenInsets = DeviceSafeInsets`, pinned to
  the topbar's height. Not `TopbarSafeInsets`: that strip starts after Roblox's left buttons, so the
  chips centred ~110 px right of the stack below and the owner saw it at once ("เบี้ยว"). Check the
  chip pair's centre equals the stack's and the screen's (AbsolutePosition) before calling it done. `ui lint` can't model the strip
  (it lays the GUI out full-screen), and neither can Edit: there the strip is the whole screen, so a
  full-size row with a centred list put the chips mid-screen and the owner bounced it ("ต้องขึ้นไปอยู่
  ข้างบนสิ"). Pin the row: Size (1,1) + `UISizeConstraint` MaxSize (huge, 58), `UIPadding` top 12 /
  bottom 2, list `VerticalAlignment Top`, chips height 1 capped at 150×44: they then match Roblox's
  44 px buttons at y 12–56. In Edit they overlap the goal bar (no topbar pushes the HUD down there). The rest of the status (goal, quest, AFK)
  became one compact stack under the topbar; a `GuiButton` row keeps the 44 px touch floor, so size
  the stack so the rows' scales still sum under 1 on phone_small (360 px tall).
- **Rail button to 1:1** (owner 2026-10-18, Multiplier): the round look lives in the shared `.RailBtn` rules;
  the wide one came from six `#MultiplierButton` rules (size, aspect 2.5, padding, icon, text, overlay).
  Save them as JSON on the sheet (`OrigRules_MultiplierWide_2026_10_18`) and remove them: the button
  falls back to 70×70 with icon over text, and Rebirth slides into the rail beside it. Same for Earn
  (`OrigRules_EarnWide_2026_10_18`); "Gax on top" = the coin row's `LayoutOrder` 0 in the rail.
- **Timers off the middle of the screen** (owner 2026-10-18, "Play 45 Minutes… ไม่บังหรือรกจอ"): a quest
  bar under the goal bar reads as clutter. Make it a rail button: clone a styled `.RailBtn` (Gift),
  drop its Badge, emoji ⏱️, `Text` = the countdown or "Claim!", and fill the empty slot beside a lone
  button (Earn). Save the old `#QuestBar*` rules as JSON, archive the old bar, re-point the controller.
- **Rail grid N per row** (owner 2026-10-18: 3 per row, the coin pill = 2 slots, beside Multiplier): it's
  all sheet maths. Button scale `b` and gap `g` with `N·b + (N-1)·g < 1` (0.2865 / 0.0697 for 3×70 px +
  2×17 px = 244), the pill `2b + g` with its aspect re-set, rail MaxSize/aspect/row height from rows×70 +
  gaps. Scripts find buttons by row name (`child(rail, "RailRowN")`), so grep `RailRow` and re-point
  every controller you moved a button out of; archive a row left empty. A wider rail hit the goal
  stack on phone_small (`crowded` LeftRail↔TopCluster): trim the rail's width scale until it clears.
  A narrower coin pill wrapped "1,250 / Gax" onto two lines: `TextWrapped = false` on the amount, and
  measure the longest compact string at `MinTextSize` against the box. That holds only without TextScaled: TextScaled turns wrapping on by itself, whatever TextWrapped says (API docs; a "<glyph> 100" button wrapped, 2026-11-09).
- **One reward, one button** (owner 2026-10-18: "มีปุ่มซ้ำกับปุ่ม gift ลบมันทิ้งซะ"): a playtime-quest timer
  that opens the Gifts panel reads as a second Gift button. Before adding a HUD button, check that no
  existing one opens the same panel or counts the same playtime. Removing one = archive the button,
  drop its controller code and any helper it orphaned (`today()`), refill the grid, archive the empty row.
- **Shop card polish** (owner 2026-10-19: "การ์ด UGC… ทำให้สวยกว่านี้ทั้งปุ่มตั้งเป้าหมายและป้าย soon"): the item
  picture was 73 px in a 251×314 card, a flat "Soon" pill sat half off the picture, and the 🎯 goal button was a dark
  circle stuck to its side. Fix in the sheet only: picture 0.26 → 0.36 of the card (Roomy 0.42) on a `$Shade`
  showcase with a `$Primary` stroke; status badge = small tilted tag (Rotation −8) with an `$Iron` stroke, Soon = `$Pink`; goal button =
  white circle with an `$Iron` stroke. Owner follow-up: "Soon กับ Goal อย่าให้บัง UGC" — so both sit BESIDE the
  picture, never on it: badge AnchorPoint (1,0) at Position (0,-4,0,3), goal AnchorPoint (0,0) at (1,4,0,0); size the
  picture (0.31 on phones) so side space ≥ 44 px + gap and both stay inside the card. Verify with AbsolutePosition
  gaps (badge right < picture left, goal left > picture right) (priority above `.Btn.Ghost`, own :Hover/:Press, On = `$Accent`). Take the
  height from name/price/redeem so the list still sums < 1, and keep the stock line ≥ 0.09 or "123 left" overflows.
  Preview states with throwaway card clones (Soon / Goal tags), screenshot, then destroy them and re-disable the GUI.
- **Merge a button into a pill with a corner tag** (owner 2026-10-18: Gax pill = Multiplier button, "x1.0"
  tilted 30° top-right): a pill with a `UIListLayout` can't hold a free badge (the layout places it).
  Wrap it: a transparent `TextButton` slot takes the pill's size/aspect rules (`#CoinSlot`), the pill
  goes inside at Size (1,1), and the badge is the pill's sibling (`#MultBadge`, tag `Label`, Rotation 30,
  AnchorPoint 0.5, Position (0.93, 0.1), ZIndex 5). Owner wants no badge background: yellow text plus a
  thick `::UIStroke` (Contextual, 3.5, `$Iron`); `.Active` turns the text `$Success`.
  `script run` is one recording: an error mid-script rolls back everything before it, so re-check
  state and rerun the whole thing (a `SetProperties(nil)` killed the first try).
- **Don't show the AFK rate** (owner 2026-10-18, "afk ไม่ต้องบอก user ว่าได้เท่าไหร่ต่อ min"): the AFK bar says
  only "{today} / {cap} today".
- **"Hazy" lighting** (owner 2026-10-18, "แสงในแมพฟุ้งมาก"): Bloom 0.9/28/1.0 → 0.35/16/1.5,
  Atmosphere Density 0.58 → 0.42 and Haze 2.8 → 1.2, DepthOfField FarIntensity 0.45 → 0.12, Exposure
  0.5 → 0.2, ground-mist particles 40/s → 22/s and fainter. Old values in `Orig*` attributes.
- **A new panel from a styled one** (Rebirth from `BoostDim`, 2026-10-18): `#Id` rules match the
  instance Name, so a renamed clone loses its look. Clone the instances, then in one `script run`
  `:Clone()` each `#Boost…` StyleRule (and its `::UIListLayout`/`::UIPadding`/… rules) into the same
  sheet with the new selector; tokens like `$Primary` survive the clone. Copy class rules you need
  at a different size (`.BoostRow` -> `#RebirthRow`) and drop the class tag, instead of fighting rule
  priority. Keep shared classes (`.BoostInfo`, `.BoostStatus`, `.BoostAction`) as they are. Lint and
  screenshot with the `Hidden` tag removed, then put it back.

## Progress indicators (Cooking Battle)
- **A StyleLink with no StyleSheet leaves a GuiObject at 0×0.** The station ProgressBars were invisible until we checked `StyleLink.StyleSheet` first; if it is nil, set the size and colours in code.
- **Radial ring in pure UI**: two half-width clip frames (ClipsDescendants), each holding a full-size circle with a UIStroke and a UIGradient whose Transparency is `{0,0},{0.5,0},{0.501,1},{1,1}`, so only half of the stroke shows. For progress p in 0..1, set the right half's rotation to `math.min(p, 0.5) * 360` and the left half's to `math.max(p, 0.5) * 360`.
- **Carry the ring on the item, not the station.** A BillboardGui on the item follows it into the hand, onto another station and through the opponent mirror (two-team-arena.md). Measure its height offset while the item is still rigid (see the Motor6D note in studio-gotchas.md) and cache it as an attribute (`RingHeight`).

## Mobile thumbstick and jump zones (obby-for-robux, 2026-10-19)
- Source: PlayerModule `DynamicThumbstick` / `TouchJump` (Roblox-Client-Tracker). "Small screen" = min side ≤ 500 px.
  - Dynamic stick touch zone (landscape): left 40 % of the width, bottom 2/3 of the height.
  - Legacy resting stick (small): 74 px ring centred at (66, H−56) → y H−93..H−19.
  - Ability controls (`AvatarAbilitiesInterface`): ring 74 px (120 with the scaled override), inset 64 → centre (101..124, H−101..H−124), top edge as high as **H−184**.
  - Jump (small): legacy 70 px at (W−95, H−90); ability 72 px at (W−136, H−136).
- So on a 749×381 phone keep buttons out of x < 300, y > ~200 (left) and x > W−140, y > H−140 (right).
- **Pattern:** keep the PC layout; on `UserInputService.PreferredInput == Touch` the controller reparents the third rail row into a top-right `RightRail` and tags `LeftRail`/`RightRail`/`ToastStack` with `Touch`; `#LeftRail.Touch` rules switch to 2 rows (aspect 244/160, top-anchored at Y 0.2). Listen to `PreferredInput` changes. Other scripts that hold a row must find it with `Screen:FindFirstChild(row, true)` (wait on `DescendantAdded`), not a fixed parent path.
- Not on PC: the desktop PlayerList (leaderboard) sits at the top-right, so a top-right rail would hide under it.
- **Rows of two, grouped by purpose** (owner 2026-10-19, replaced 3-per-row): Gax pill (full row) / Earn+Rebirth / Gift+Daily / AFK+Music. Rail 157×340 design units (button 70, gap 17, row gap 20): `.RailBtn` width 70/157, row padding 17/157, `.RailRow` height 70/340, `#CoinSlot` (1,1). On touch the left rail keeps the Gax rows (157×160) and the rewards + menu rows move to a 157×160 `RightRail`; toasts sit left of it (X 0.795, Y 0.38) so the lower half stays free for stick and jump.
- Save every rail rule you replace as JSON on the sheet first (`OrigRules_<what>_<date>`) and look up moved buttons by name (`FindFirstChild(name, true)`), never by a row path.

### Horizontal card rows in a ScrollingFrame (owner: "scroll จนสุดแล้วดูได้ทั้งหมดแค่นี้", 2026-10-19)
- **Never centre an overflowing row.** With `HorizontalAlignment = Center` and more cards than fit,
  the row spills off both ends and the left cards can't be scrolled to: the first two shop cards
  were unreachable. Use `Left` alignment.
- **No scale paddings inside a canvas.** A `UIListLayout.Padding` or `UIPadding` scale is a fraction
  of the canvas, so `AutomaticCanvasSize X` came out short: 1,632 px for a 1,869 px row, and the last
  card was cut. Use offset paddings.
- **Size the canvas yourself, and take CanvasSize out of the sheet.** Two traps showed up in the owner's Play
  (2026-10-19). First, the sheet sizes freshly cloned cards several frames late: they are 0 wide for the
  first 2+ frames, so a one-frame `task.defer` fit measured 106 px. Second, a sheet rule that
  sets `AutomaticCanvasSize`/`CanvasSize` is re-applied after the script's value, which puts the short
  automatic size back. Fix: the sheet keeps only Size/ScrollingDirection on the frame. After a render,
  refit every frame (`AutomaticCanvasSize = None`,
  `CanvasSize = UDim2.fromOffset(maxCardRight + pad, 0)`) until every card is wider than 0 and the
  width has held for 3 frames, capped at 2 s. Card `AbsoluteSize` signals did not fire for the
  style resize. A Y scale here resized the
  aspect-limited cards: Y 1 → 515 px tall, so 393 px cards instead of 251.
- **The same trap hits vertical lists** (2026-10-21 admin panel, "can't scroll down"). Rows are scale-sized and aspect-limited, and the sheet's `AutomaticCanvasSize Y` made a 790 px canvas for 9 rows of 147 px.
  - Take CanvasSize and AutomaticCanvasSize out of the rule (`StyleRule:SetProperty(name, nil)`).
  - Refit in code: `CanvasSize = UDim2.new(0, 0, 1, max(0, contentBottom + pad - frameHeight))`. The Y scale of 1 keeps the canvas at least frame-high, so rows never shrink.
  - Run the same settle loop.
  - World boards too (2026-10-21 lobby leaderboards, SurfaceGui, "can't scroll"): 25 rows = 2,107 px, but the
    automatic canvas was 724 px. Two more traps there: a ScrollingFrame left `Active = false` lets the wheel
    zoom the camera, so set it true; and a board that rotates or resets `CanvasPosition` on a timer wipes the
    player's scroll, so pause the rotation while `CanvasPosition` changes not from the script.
  - Count shown rows by the `Hidden` tag, not `.Visible`: a sheet-driven Visible reads true on the instance.
  - Search this file for the widget before building: the canvas trap was already written down here.
  - An Edit preview of a ScreenGui stays unstyled (every size 0x0) until Studio renders a frame. Take one `view screenshot` before you measure.
- **Test it in Edit.** Clone the sample card up to 3, 7 and 9 cards, measure each card's right edge
  against `AbsoluteCanvasSize`, then destroy the clones. Properties you set in `script run` write the
  base value; `GetStyled(prop)` shows what the sheet applies.

## Emoji → drawn UI icon (obby-for-robux, 2026-10-20)
- Emoji render differently on each platform and break the owner's no-emoji rule. Draw the icon as an SVG in the game palette, using the sheet's Iron outline colour with a thick stroke so it reads at 44 px.
- Render the option sheet with headless Chrome, showing each icon on the real button colours (Off and On) at 72 px and 44 px. Get one option approved, together with the upload OK.
- Render the chosen icon to a transparent 512 PNG (`--default-background-color=00000000`). Upload it as a group Decal and resolve the image id: `art/ui-icons/upload_icons.mjs`, a copy of the shop-card uploader.
- In the GUI, add an ImageLabel child to the button (structure only, plus a tag) and a sheet rule `.Btn > .Icon` with Size 1,1, ScaleType Fit and ZIndex above the button. Set the button's text string to "", and also fix every hint string that quoted the emoji.

## Overhead currency plate (obby-for-robux, 2026-10-20)
- "Show each player's points over their head" is a client-only job. Every client clones one BillboardGui template per player into PlayerGui, adorned to the Head and sized in studs so it shrinks with distance. It reads the balance from a replicated player attribute, so the server sends nothing extra.
- It replaces the Roblox name tag (Humanoid.DisplayDistanceType = None on the client), so the plate also shows the DisplayName.
- Under StreamingEnabled, re-pick the Head and Humanoid on character.ChildAdded, and destroy the plate on CharacterRemoving and PlayerRemoving.
- Move other overhead billboards (titles) above it so they don't overlap.
- A styled template in ReplicatedStorage shows default grey in `ui inspect`, because it isn't rendered. Check GetStyled on a clone parented under StarterGui instead.

## Auto-rejoin countdown (obby-for-robux, 2026-10-20)
- A hidden feature isn't a selling point. Show auto-rejoin as an always-on HUD pill ("Auto Rejoin 14:59") that counts down to the idle threshold.
- Count from the last input the client sees (UserInputService InputBegan and InputChanged cover keys, clicks, touch, mouse and sticks), and re-sync with `Player.Idled(idleSeconds)`.
- Keep the pill display-only. Idled fires only about every 2 min, so the real trigger can lag the 0:00 shown by up to 2 min; at 0:00 show "soon..." instead of a negative time.

## Hide-UI toggle (obby-for-robux, 2026-10-21)
Owner asked for a button that hides the UI. Pattern that keeps every controller untouched:
- Its own ScreenGui (`HideUI`, DisplayOrder 0, BELOW the HUD (1) and every modal), so the button
  survives hiding the HUD. At 15 (above Shop 10 / Rewards 9) it floated over the open Shop (owner
  2026-10-21): a standalone rail button must sit under the windows like the rail it joins. Owner path (2026-10-21): topbar button, then squeezed between the AFK bar
  and Daily, then "make it stud UI, somewhere easy to see". Final: a CLONE of a rail button (Daily,
  minus emoji/badge, label Hide/Show; icon = Style E eye images from `vfx/make_hide_icons.py`,
  open / slashed swapped on `Icon.Image`; the first Frame-drawn eye looked plain next to the image
  icons and the owner asked for a new one) with a StyleLink to
  the HUD sheet, placed as one more slot of the HUD's button grid: touch = left of Gift in the
  top-right rows, desktop = a new row under Travel. Measure the slot from the real buttons
  (gap = Daily.X - Gift right edge). A slot under the touch rows sat on the small-phone jump button
  (min side <= 500: 70 px at (1,-95, 1,-90)); check that before using any bottom-right slot.
- Give that gui the HUD's inset settings (IgnoreGuiInset off, CoreUISafeInsets) so HUD
  AbsolutePositions are its own. While hidden, don't re-place (the disabled HUD's sizes are stale).
  `ui lint` flags `rule_blocked` / `offset_size` on the script-sized button: expected, say so.
- Hide = `Enabled = false` on the PlayerGui copies of StarterGui's ScreenGuis only (never Roblox's
  TouchGui), remembering each one's Enabled to restore it. Skip the ad overlay so a sim ad can't
  be hidden while it pays. Scripts keep running; Enabled beats every Visible/Hidden tag inside.
- Put the button in a gap the HUD already leaves; then no other controller has to dodge it. The
  topbar version forced the centred goal bar to find and clear it, and that coupling was removed.

## World billboard strokes (obby-for-robux, 2026-10-21)
- A BillboardGui sized in studs shrinks with distance, but a UIStroke in pixels does not: an 8 px
  sign stroke looked like a huge dark outline from across the lobby ("stroke ของ dummy ใหญ่มาก").
  Use `StrokeSizingMode = ScaledSize` (Thickness becomes a fraction of the parent's size, e.g.
  0.04) via a tag rule (`.Sign.WorldScaled::UIStroke`) so screen signs keep their px stroke.
- **Priority trap (cost a round, 2026-10-21):** the override rule was made with Priority 10 while
  `.Sign::UIStroke` (Thickness 8) had 10003. Higher Priority wins, so the board got ScaledSize WITH
  Thickness 8 = a stroke 8x the board, covering the shop. Before adding an override rule, list the
  sheet (`ui style op=list`) and give it a Priority above every rule it must beat.
- Also cap the board in px: `.Sign.WorldScaled::UISizeConstraint` MaxSize (200x90 for a 6x2.7-stud
  board) plus AnchorPoint/Position 0.5 so the capped board stays centred; a studs billboard
  otherwise grows without limit when you walk up to it.
- Stylesheet `::UIStroke` pseudo-instances are not children: FindFirstChildOfClass can't see them,
  so check the rule in the sheet, not the instance tree.
- **`DistanceLowerLimit` does nothing** (deprecated): clamp a stud-sized billboard's content with a wrapper Frame (AnchorPoint 0.5, 0.5; Position 0.5, 0.5; Size 1×1) holding a `UISizeConstraint` MaxSize in px. The MELTING FLOORS title (MaxSize 760×159) stayed 760×159 at 28 studs in Play while the billboard was 2430×509 (2026-11-09).
- Text on billboards: `UITextSizeConstraint` MinTextSize 1, and UIStroke `StrokeSizingMode = ScaledSize`. On text the thickness is relative to the font size (~0.06); on frames it is relative to the element (a rim ~0.035) (2026-11-09).
- `StudsOffset` is in camera space (+Z toward the viewer): (0, 4, 5) floats a sign in front of the pole it hangs on from every angle. `StudsOffsetWorldSpace` is world space (2026-11-09).
- **Under a high top-down camera** (offset 0, 52, 26, FOV 40) a sign's StudsOffset height moves it up the screen, onto the next item of a row that runs up the screen. Keep signs just above the item top (≈ top + half the sign height), space items at least the sign width + 1 stud apart, size signs in studs, and judge from the game camera, not a free Studio view (soul-knight 2026-10-26).

## Loading screen (obby-for-robux, 2026-10-21)
- A LocalScript in ReplicatedFirst with its ScreenGui as a child. Parent the gui to PlayerGui,
  then `ReplicatedFirst:RemoveDefaultLoadingScreen()`. Use IgnoreGuiInset and a DisplayOrder above
  every game gui.
- Fade a CanvasGroup's GroupTransparency, then destroy the gui.
- Hard-code its text: ReplicatedStorage modules (UIStrings) may not exist yet.
- Leave when all three are ready: `game:IsLoaded()`, the character, and the save (the server's
  `DataReady` player attribute).
- Timing: a minimum time so it never flashes, a Skip button after about 8 s, and a give-up
  timeout so a slow save never traps the player.
- Bar: `ContentProvider.RequestQueueSize` against its largest value seen while loading, then
  fixed stages after that. Ease the drawn fill toward the target and hold it under 100 % until done.
- Anything the player must SEE on spawn (a one-time camera turn, a toast) would play behind the
  screen. Set a local `LoadingDone` player attribute when the screen is gone and make those wait
  for it, with a timeout.
- `ui lint` flags expected items here: `screen_insets` (a full-screen background) and the
  progress fill sitting at the track's left edge.

## Feed row with an image mid-sentence (obby-for-robux redeem sign, 2026-10-21)
The owner asked for "<avatar> Name got [item image] Item" instead of the item image at the left.
- A TextLabel can't hold an inline image. Split the sentence into labels in a horizontal
  `UIListLayout`, in this order:
  1. name: AutomaticSize X, `UISizeConstraint` MaxSize ~200, TextTruncate
  2. "got": its own label
  3. a square ImageLabel: Y-dominant aspect constraint
  4. item: `UIFlexItem` FlexMode Fill, TextTruncate
- If "got" stays in the name label, a long name cuts it off.
- Probe in Edit: clone the row template, remove `Hidden`, and fill the longest name and item. Every
  label must end before the next column, and "got" must stay whole.
- A person's picture needs their userId in the data. Add `u` to the entry. Keep old entries
  readable: missing `u` becomes 0, and the row falls back to the item image.

## Day/night cycle (obby-for-robux, 2026-10-22)
- **Client-only, one shared clock.** `ReplicatedStorage.Modules.DayNightMath.at(workspace:GetServerTimeNow())`
  returns (night 0..1, ClockTime). Every player and every server agrees without remotes, and the
  server and anti-cheat keep the place's own Lighting. A 1200 s cycle lines up with the wall clock
  (UTC epoch): night :00-:10, dawn to :11:30, day to :18:30, dusk to :20, so the owner can tell
  when to test.
- **One writer of Lighting.** `DayNightCycle` lerps night (the place's saved look) → day → a zone
  look. Other look scripts (BloodMoonSky) set a client attribute (`Lighting.BloodMoon`) instead
  of tweening Lighting. Two scripts tweening the same properties fight, and a script that
  snapshots "normal" at start restores a stale look.
- **Preview before the owner picks:** back up Lighting and the camera into a ServerStorage
  Configuration, apply each candidate, screenshot, restore, delete the backup. Midnight
  (ClockTime 0) looked the same as the approved 21.5, so the night can sweep 19 → 5.
- **Lamps:** toggle `Light.Enabled` at a random night level per lamp (0.15-0.85) so they switch
  on one by one. Catch streamed-in lights with `DescendantAdded`. Skip characters,
  hazard lights (PatrolGhost), script-owned lights (portals, cauldrons) and `DayNightIgnore`.
  Update at 2 Hz while day or night holds and 20 Hz in transitions.

## Custom hotbar / inventory (obby-for-robux 2026-10-22)
- Owner gave a reference picture (dark rounded slots, key number top-left, a white "+" slot on
  the ` key). Built as its own ScreenGui `Hotbar` + StyleSheet `Design.Hotbar`;
  `HotbarController` turns Roblox's backpack off (`SetCoreGuiEnabled` retried until the core
  scripts accept it), keeps tools in arrival order, binds 1-9 and ` with ContextActionService
  (Pass while a TextBox has focus), equips with `Humanoid:EquipTool`.
- Tool pictures without a TextureId: a ViewportFrame of the tool's parts, tilted 40 degrees and
  framed by the largest extent, so a long coil fills the square like the reference icons.
- Windows used to hide Roblox's hotbar through SetCoreGuiEnabled; now `UIUtil.setModal` sets the
  LocalPlayer attribute `ModalOpen` and the hotbar hides itself.
- **Instance-set properties beat StyleSheet rules**: `ui build` (structure) wrote LayoutOrder on
  each child, so a sheet rule `#PlusSlot { LayoutOrder = 100 }` did nothing; set it on the
  instance. Style FontFace values must be `Font.new(family, weight)` (a "family.json:Bold"
  string fails to load).

## Characters and avatar height (Cooking Battle)
Everyone plays at one height (5 studs) whatever their avatar.
- With `LoadCharacterWithHumanoidDescriptionAsync`, the parts present at CharacterAdded are defaults; the avatar's real parts replace them one by one, and CharacterAppearanceLoaded fires once all are in (still before the character is in the world). Measured at CharacterAdded the body read 4.82. Measure and `Model:ScaleTo` once, in CharacterAppearanceLoaded, and only while `GetScale() == 1`: the Humanoid sizes parts as their own size times the model scale.
- A direct `player:LoadCharacter()` also loads the avatar's body scales into the Humanoid (`BodyHeightScale` etc. NumberValues) and applies them once the character enters the world, so a body fixed at CharacterAppearanceLoaded later shrank to 4.56. Before measuring, set the scale values to defaults (1, 1, 1, 1; BodyType and Proportion 0): the Humanoid resizes the parts in the same frame. `Model:ScaleTo` multiplies those values by the scale too.
- Rigs from `Players:CreateHumanoidModelFromDescription` in Edit, and characters at load time, have no Motor6Ds. To measure them, link the parts through same-named `*RigAttachment` pairs and walk outward from HumanoidRootPart.
- Destroying an accessory inside `character.ChildAdded` fails ("Something unexpectedly tried to set the parent … to NULL"); `task.defer` the Destroy.
- `HumanoidDescription:SetAccessories` drops hand-built rigid entries. Set rigid accessories through the string properties (`HatAccessory` etc.) or with entries read from `GetAccessories(true)`.

## Turn loops (Last Letter)
- **Tag each turn; don't match on the waiting thread.** A loop where `waitForWord` sets `t.waiter = coroutine.running()` waits on the same match thread every turn, so `t.waiter == thread` can't tell turns apart: a bot still typing when its turn timed out resolved the next player's turn with its word. Capture a per-turn token (the turn number) and the current participant, and check both before resolving.
- **Typing without a TextBox**: on your turn, capture keys with ContextActionService (priority `Enum.ContextActionPriority.High.Value + 50`, return Sink), map physical keys to the layout in code (Thai Kedmanee in last-letter's `ReplicatedStorage.Modules.KeyLayouts`), swallow Space so the player stays seated, and repeat Backspace. Touch-only devices fall back to a TextBox.

## StyleSheets on world boards and popups (obby-for-robux, 2026-11-08 → 11-09)
- **A nested StyleRule's selector needs a combinator.** Under the host `.GWide`, a child rule `#Inventory` compounds onto the host itself and matches nothing; `> #Inventory` (child) or a top-level `.GWide >> #Inventory` (descendant) applies. Start every nested selector with `>` or `>>`.
- **A `::StyleQuery` child rule with MinSize did not gate its sibling rules** (MinSize 5000×5000 on a 1918×1080 viewport, and the sibling still applied). Until a query pattern is verified, switch layouts with a script-set tag (`UIUtil.bindShort` → `Short`) and `#X.Short` rules.
- **A sheet can't change ClassName.** To turn frame decor into an uploaded image, swap each instance to an ImageLabel (same name, tags and attributes; archive the frame) and change every code builder; the sheet then sets Image, ScaleType and BackgroundTransparency. A Stretch pattern keeps its repeat count, so very wide panels flatten it: ship a wide variant chosen by a tag rule (`.GSnowCap.Wide`). Slice can't tile, and Tile can't keep the aspect when the height varies.
- **Empty TextButtons drawn as boxes need `ApplyStrokeMode = Border`** on their UIStroke: the default Contextual strokes the (empty) text.
- **Hover and press `::UIScale` in a packed UIListLayout row** change AbsoluteSize, so the row reflows: neighbours slide outward (166 px tabs at 1.04: ~3.3 px) and the row overhangs its frame. Hover with a colour or a `::UIStroke` colour instead, or a smaller scale, and check it in Play with a mouse.
- **Portrait boards** (a 597×1569 px SurfaceGui): a header ribbon on a snow-capped top edge stays at ~0.5 of the panel width, tails ~0.13 W just outside it, the bow above, so the snow shows on both sides. Measure each panel's aspect before reusing a popup's header layout.
- **A ScrollingFrame that fits its rows** can still show a bar: `CanvasSize = UDim2.new(0, 0, 1, 0)` came out 0.00006 px taller than `AbsoluteWindowSize`. Use `UDim2.new(0, 0, 1, extra > 0 and extra or -1)`; AbsoluteCanvasSize still matches the window, so aspect-sized rows keep their size. Check by setting `CanvasPosition` to (0, 50) and reading it back (> 0 means it scrolls). `VerticalScrollBarInset = ScrollBar` insets only while the bar shows: use `Always` when a header row is padded to match.
- **SurfaceGuis on a part's Bottom face** read upright from one side only: find that side before placing a capture camera. A board inset deep in its screen part leaves a black bezel that reads as "smaller than before": fill the face like the neighbouring boards (~0.95 × 0.87, bottom-anchored), then check the stand's corner caps.

## Settings that override game properties (obby-for-robux, 2026-11-09)
- With Deferred SignalBehavior (the default), a re-entrancy flag (`writing = true; inst.Enabled = x; writing = false`) doesn't stop your own `GetPropertyChangedSignal` handler: it runs later and records your forced value as the game's wish, so a "restore" restores your own override. A game script that writes the same value fires no event, so a saved "wanted" value also goes stale.
- Keep an override layer per (instance, property): store the forced value, ignore change events equal to it, and treat any other value as the game's new value to restore later, then force again.
- Override properties that game scripts set only at creation (ParticleEmitter `TimeScale = 0` plus `Transparency = NumberSequence.new(1)`, Beam and Trail `Transparency`, `LocalTransparencyModifier`) rather than `Enabled`, which game scripts toggle.
- Saving: the client sends only the keys the player changed (never a snapshot of defaults) and never stops waiting for the saved attributes; the server coalesces throttled payloads on the trailing edge instead of dropping them.

## Spectating with the camera only (obby-for-robux, 2026-11-09)
- A spectate that moves only the camera (CameraSubject = the watched player's Humanoid, server ReplicationFocus on their root) leaves every client visual gated on "my character near the arena" switched off: lobby spectators saw the edit-time arena screens.
- Gate world-side redraws (arena screens, tile blink, bars) on `nearArena(root.Position) or nearArena(workspace.CurrentCamera.Focus.Position)`. Focus is the subject's position at any zoom; `camera.CFrame` can sit far away. Keep HUD-only parts (pills) on the character check, or the spectate UI shows them twice.
- Cost while nobody looks: one Focus read and one distance test per frame. Lookups stay streaming-safe through `GetTagged`/`FindFirstChild`.

## A HUD built by a Luau builder (human-vs-machine Arcade Pop, 2026-11-15)
- **One ModuleScript builds the structure and the StyleSheet** (about 450 rules). `Instance.new("StyleRule")`, `.Selector`, `.Priority = specificity * 1000 + ordinal` (#Name 100, .tag or :state 10, a bare class 1), `:SetProperty(name, value or "$Token")`, `:SetDefaultPropertyTransition(TweenInfo)`; tokens are attributes on the sheet, linked with a StyleLink. Write sizes as pixel boxes of the 1280×720 mockup (`box(pw, ph, x, y, w, h)` → Scale). Change the builder and re-run it (studio-gotchas.md: run it by literal path); never edit the built instances. `ui lint` and `ui style sheet=` still read the result.
- **`#Name` selectors are global**: a card child named `Ring` took the skill button's `#Ring` rule. Unique names for every `#`-styled element; style repeated templates by tag.
- **`ScrollingFrame.CanvasSize` scale is a share of the frame's PARENT**, and the rows scale with the canvas: for "no scrolling" set CanvasSize Y = list height / parent height.
- **Container buttons** (they only hold children): a TextButton with `Text = ""`; an ImageButton with no Image trips lint `empty_image`. Fill strokes take `ApplyStrokeMode = Border`.
- **Check a rewritten controller in Edit**: list every `WaitForChild` path it resolves, `FindFirstChild` each on the built tree, and compare the Studio script with the disk copy by hash.
- **Hide from the signal too**: a GUI shown or hidden only from RenderStepped stays visible one frame after a replicated phase attribute changes (2 of 1,813 frames in a playtest count); also hide it from the attribute's changed signal.
- **State that follows a panel**: panels open and close in many places (buttons, the round start, other panels), so a nav button's "open" look is a tag set from each panel's `GetPropertyChangedSignal("Visible")` (and once at start), with sheet rules on the tag (K2 nav: lift 14 px, `::UIScale` 1.08, the name on a white chip).
- **A count drawn on top of images needs its own child label**: with ZIndexBehavior Sibling a child always draws above its parent, so a TextLabel badge cannot sit on top of its burst images; make the badge an ImageLabel with the burst and a child TextLabel for the number, and write that child's Text.
- **Hide-by-tag helpers leave `Visible` true**: layout code must test `Visible and not HasTag("Hidden")` (obby-for-robux, 2026-11-10: a band shifted by −73 / −270 px).
- **A draw every player sees the same** (the round roll): the server picks the results and replicates them in one attribute with a server-time start and per-slot spin times; each client draws the spin as a pure function of `workspace:GetServerTimeNow()`, so late joiners see the rest and nothing drifts with ping.

## Billboards and builder re-runs (human-vs-machine, 2026-11-16)
- Stack a billboard over an existing name tag with the same offset property the tag uses. `StudsOffset`
  runs along the camera's up, so the order holds at any pitch; a world-space offset is foreshortened
  and crossed the tag from about 21° camera pitch.
- A billboard enlarged with distance grows from its lower edge: add half the extra height to the offset.
- `BillboardGui.AbsoluteSize` and `GetStyled` are sensible only after the gui has been drawn.
- A coloured shadow copy of a word shows only if its offset beats the word's outline (stroke 0.11 × height:
  12 px on 110 px, so a 12.8 px offset leaves 0.7 px).
- Before re-running a GUI + StyleSheet builder, serialize what it makes, run it, serialize again and return
  only the differences, all in one `script run`. Per instance: path with a sibling index, ClassName, sorted
  tags, Text/Image/Visible/LayoutOrder, attributes. Per StyleRule: `Selector`, `Priority // 1000` (the
  ordinal part shifts after any removed rule) and sorted `GetProperties()`. Don't rely on `explore diff`
  for destroyed-and-recreated trees. Clear tokens the builder no longer sets with `SetAttribute(name, nil)`.
- `ui lint` on a runtime-only state: snapshot `StarterGui.<Gui>` (`explore snapshot deep:true`), set the
  runtime Visible/tags/texts there, lint the WHOLE ScreenGui path (a sub-path lint checked 0 elements),
  then `instance restore` (dry_run first) and confirm an empty `explore diff`.
