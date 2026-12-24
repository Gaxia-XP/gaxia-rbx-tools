# Quality gates — how to check and fix

Every gate below came from a real owner complaint. Run the ones that apply to what you touched.

**Obby route decor:** after placing decor around route stages, run `scripts/route_clearance.luau`
(set `STAGES`). It lists decor inside the jump space above every platform, across laps too. It uses
AABBs because decor is CanQuery-false and a box query returns nothing.

## 1. Z-fighting (flicker)

**Between parts**
- `build lint` reports `z_fighting` for **block parts only**. Read its note: it lists how many
  wedges, cylinders, meshes and unions it skipped.
- Run `scripts/zfight_parts.luau` with `script run` to cover the skipped ones.
- Typical real hits:
  - a decorative pad or wall whose top equals the platform top
  - a glow cylinder whose cap equals a platform face
  - stacked tower modules whose bottoms match the inner pillar's bottom
  - neighbouring flat-topped rocks at the same height
- Fix by moving one face out of the shared plane by at least 0.05–0.1 studs. Usually trim the
  hidden part: shrink it along its axis and shift it half the amount so the other end stays put.
  Or drop one rock of each pair by 0.08 studs.
- Don't fix faces that nobody can see. Bottoms resting on an opaque floor and faces inside a
  solid don't flicker on screen.
- A bridge, ramp or deck that rests a few studs onto a floor with the same top height z-fights over
  the overlap. Butt it against the floor's edge instead (length = the gap): an end face pressed on an
  edge face faces the other way and never flickers (dragon-city 2026-10-26).
- Geometry a server script builds at runtime can't be gated in Edit. In one `playtest run`, render
  test copies of every stage combination through the real render function, run the gate logic on
  them, and prove the gate on the old geometry with an unparented `:Clone()` resized to the old size.
  Screenshots don't show z-fight flicker (one side wins each frame): trust the numbers.
- `zfight_parts.luau` reports each instance pair once (since 2026-11-09). Before that it deduped by
  `GetFullName`, so 110 bands named "Ground" showed as 1 hit instead of 88 pairs.

**Inside one mesh**
- Props sculpted from several `add` pieces, or exported from Blender, often have coplanar
  overlapping faces between pieces.
- Run `scripts/mesh_overlap_check.luau`. It reads the mesh with `CreateEditableMeshAsync`, which
  works in Edit mode.
- Fix with `mesh edit` plus the `scripts/mesh_recess_runop.luau` run op:
  - Overlaps between pieces: the face of the smaller piece is pushed 0.03 mesh units inward (mesh
    units follow the part's scale, so on a resized part this is not exactly 0.03 studs), and its
    shared vertices move with it, so no cracks open.
  - Overlaps inside one piece: the face gets its own vertices before it moves.
- Re-check, then `mesh publish`, then `scripts/apply_mesh_copies.luau`.
- The recess run op can find nothing when the overlapping quads are split along the other diagonal,
  as with neighbouring feather blades built by a `run` op (2026-10-15). Fix those in the generator:
  stagger the pieces 0.006–0.008 studs along their normal, or vary each piece's curve slightly.
- Remaining hits on faces hidden inside another solid (e.g. a tower shell's inner wall inside its
  pillar) are acceptable. Say so in the report.

### 1b. Tiled surface textures (prototype grid)
- One tile size for everything that stacks or nests. Terrace tiers 4 studs apart show only a 4-stud band
  per side, so an 8-stud tile there shows half cells (2026-11-16: 7.8 × 4 cells on the 46.5-wide tier).
  Keep a bigger tile for arena-scale pieces only, and set its threshold above the longest generated
  obstacle, measured over many seeds (Lune): there `BIG_FROM = 80` against a ~62-stud terrace base.
- Check a nested or stacked structure in Studio, not only a single part.
- WedgeParts: the slope is `Face = Top`, V spans `Size.Z` (studio-gotchas.md); judge cell shape on the
  slope length.

## 2. Flush joints
- Where two parts meet, their outer faces line up. No lip, no overhang, no sliver, no gap.
- Glass and translucent shells make overlaps very visible. Butt the panels: one panel runs full
  length, the other stops at its inner face.
- A glow column starts at the top of the pad it rises from. It must not pass through the pad.
- An inset pad keeps its walk-on top height. Sink the body, or add a flush trim ring.
- Never change tuned gameplay values to tidy a joint: platform tops, gaps between platforms,
  launch vectors, updraft volumes. Adjust the decor instead.
- Run `scripts/joint_check.luau` on the touched folders. It covers block parts only, and finds:
  - `steps`: a part butts into another part's face but runs past that part's end by 1.5 studs or
    less. Example: a lane wall 0.5 stud past the end of the wall it meets.
  - `edgeOnly`: a wall's end touches the other wall only along an edge, exactly at that wall's
    corner, which leaves an open notch.
  - `partialInfo`: bigger overhangs. These are usually intentional, such as a ledge running into a
    doorway. Look at them before changing anything.
- **Fixing corners and T-junctions:**
  - Extend the wall that should run through, so it covers the other wall's whole end.
  - Example: a front wall meets a lane wall corner-to-corner. Extend the front wall by the lane
    wall's thickness.
  - Example: a lane wall sticks out past a short wall. Extend the short wall to the lane wall's
    outer face.
  - Extending a wall narrows the opening next to it by the same amount. Tell the owner if that
    changes swim or walk widths (0.5–1 stud was OK on 2026-10-14).
- An end face covered by two stacked walls (a Low wall plus a High wall) is fine. The script sums
  the coverage on each face.
- For hand checks, use `explore inspect` bounds. Meeting faces should match within 0.01 studs.
- **CSG Unions made with a Negate** can keep collision where the render has no faces: raycasts and
  frame checks passed while the moon showed through a chamfered floor (human-vs-machine 2026-10-26).
  Screenshot unions from above, and rebuild them from plain pieces (boxes and WedgeParts) without a
  Negate, with CollisionFidelity PreciseConvexDecomposition.

## 3. Smooth sculpted shapes
- Faceted low-poly organic shapes look "rough and strange" to this owner. Apply these ops:
  `[{"op":"subdivide","levels":1,"smooth":true},{"op":"smooth","iterations":2,"factor":0.5,"keep_volume":true},{"op":"shade","smooth":true}]`
- Triangles grow about 4×. A ~1k-triangle clump becomes ~4.2k.
- Leave intentionally hard-edged pieces alone: crystals, jagged rocks, machinery.
- Every edited published mesh shows as a **box** in Play until you republish it, so ask the owner
  and `mesh publish` afterwards.

## 4. Mesh publishing
- `mesh publish` uploads the mesh as the place's owner: the group in a group-owned place, which is
  what loads there; uploads owned by the user's account fail with "not authorized".
- In a **user-owned** place (e.g. an "Assets" showcase place) whose meshes will end up in a group
  game, upload them to the group yourself: see "A mesh-tool part to a group asset" in
  `persistent-meshes.md`.
- Editing one copy gives it its own mesh id. Fix and publish one part, then propagate it with
  `apply_mesh_copies.luau`. Include the templates in ServerStorage.
- Verify the result:
  - every copy's MeshId points to the new asset id
  - `mesh info` shows `published.current: true`

## 5. UI
- A full-screen ScreenGui (dim backdrop, modal, ad overlay, death or fall offer) sets
  `IgnoreGuiInset = true`.
- Keep interactive elements below Roblox's top bar, about 58 px.
- An ad or modal disables input behind it: set `Interactable = false` on the root GuiObjects of
  every other ScreenGui, and restore them on close. Also set the backdrop's `Active = true`.
- Check with `ui lint screens=["all"]`, then `ui inspect` for pixel layout.
- After a UI build, list every element with a `UIAspectRatioConstraint` whose `AbsoluteSize` is 0 while its parent has a size. A zero scale on the free axis draws nothing under the default FitWithinMaxSize: the popup snow-cap drips were invisible from launch until 2026-11-09.
- On a HUD, shop or overlay change, also run the Device Simulator check from
  `roblox-official-skills.md`:
  - in Edit, read the notch insets and the orientation;
  - flag anything over 2 px off-screen, `TextFits` false, or touch targets under 44 px;
  - always end with `StopSimulationAsync`.
- If `ui lint` reports every element as 0x0 while `AbsoluteSize` is real, its virtual layout broke (seen on 2026-10-16 with an old plugin). Instead:
  - Measure the label with `TextService:GetTextBoundsAsync` at each screen's button size minus its padding.
  - A `TextWrapped` set in a style rule may not resolve (`GetStyled` returns false). Set it on the instance.
- **Modals on a landscape phone** (owner screenshot, 2026-10-20: the backpack hotbar and an Admin toggle covered the Daily Rewards cards and the X):
  - `ui lint screens=["WxH"]` does not subtract the top bar or the notch insets, so lint with the inset area the GUI really gets. CORRECTED 2026-10-20 after the 84 px hotbar offset broke the Shop on the owner's Android: use `750x344` (iPhone 17 Pro), `666x285` (a 20:9 Android, 2000x900 px), `640x302`, and `600x262` (worst case), plus `1920x1022` and `1024x710` for regressions. 756x344 and 667x317 were far too generous.
  - Don't make room for the Roblox hotbar with a pixel offset. While any modal is open, hide it: `UIUtil.setModal(key, open)` calls SetCoreGuiEnabled(Backpack, false) and restores the player's state when the last modal closes. Then the Short rules use scale only: a full-height panel, e.g. Size [0.96,0,0.96,0] centred.
  - The 44 px ToyBase button floor is a hidden pixel value. Make every button reach 44 from its own scale at the smallest screen, or leave room for the floor. Otherwise it grows, its wrapping list spills into a new column, and with HorizontalAlignment Center the first item is pushed out of the card. Use Left alignment and Wraps false where a spill is possible.
  - lint misses wrap spills. Also prove containment: set the Screen frame to an offset size (666x285, 600x262), walk the children, and check that every absolute box lies inside its parent. Then restore.
  - If lint returns all 0x0, Studio isn't rendering (the display is asleep). Report it and ask the owner to wake the screen. Don't change the machine's power state from an agent (one agent called SetThreadExecutionState on 2026-10-20).
  - A grid of cards on a short screen becomes one row of tall cards, because the 44 px button floor overflows short cards.
  - `UIGridLayout` can't make a cell span two columns. For a wide "Day 7" card, use `UIListLayout` with `Wraps=true`, `HorizontalAlignment=Center` and `VerticalFlex=SpaceEvenly`, and size the cards per tag.
  - Put the short-screen switch in one shared helper. In this game it is `UIUtil.bindShort(frames)` in ReplicatedStorage.Modules.UIUtil. Each controller calls it once, and each sheet adds `.X.Short` rules. Lint the Short variant by adding the tags temporarily in Edit, then remove them all; `explore find tag=Short` must return 0.
  - Parallel agents and `explore snapshot deep:true`: plugin memory keeps only a few deep snapshots, so each new one evicts the oldest. With 4 fixers and 4 verifiers, several baselines were gone before anyone diffed them (2026-10-20). Use one snapshot per GUI, diff right after editing, and keep verifiers from taking new snapshots. The plugin keeps 8 deep snapshots (LRU), shared by every agent on that Studio: run `explore snapshot list:true` first and snapshot one narrow root (2026-11-09: two new snapshots evicted another session's rollback points).
  - On a short layout, never put an overlay button (goal, favourite, badge) INSIDE the item picture: on a phone it covers the item (owner 2026-10-20). Put a smaller button (about 36 px, ShopPanel.Short) on the picture corner, half outside, so it covers only a sliver.
  - Any always-on overlay with a DisplayOrder above the modals (admin toggle, debug button) covers their close buttons. Give it a DisplayOrder below the modals.
  - Always-on HUD bars stacked in the screen centre (AFK bar, rejoin timer) cover the view on a phone (owner 2026-10-20). On Touch, move them to a corner. A style rule can't take a child out of its parent's `UIListLayout`, so add a static container, e.g. `HUDTop.TopRight`. The controller reparents into it inside its PreferredInput handler, and `#TopRight > #X` rules size the moved items. Check the width against the centred chips at 600x262. Drop redundant labels (the mode chip already says "AFK") instead of letting text fall under 10 px.
  - A bar in the Roblox topbar row (an IgnoreGuiInset + DeviceSafeInsets ScreenGui, centred like HUDTop's goal bar) collides with the Roblox menu buttons on narrow phones. After layout, compare its left edge (icon included) with `GuiService.TopbarInset.Min.X`, and shift it right only by the shortfall. Re-run that check when TopbarInset or AbsoluteSize changes. Lint that GUI at full device heights (750x381, 666x300, 600x290), not the inset sizes, because it ignores the inset.
  - A status pill on Touch goes left of the jump button. The default TouchGui JumpButton on a phone (min axis <= 500) is 70 px at (1,-95,1,-90), so put the pill at (1,-104,1,-24) with AnchorPoint (1,1).
  - Removing a HUD element the owner no longer wants: grep its name AND its script variable first. Remove the controller's `WaitForChild` and uses before you move it to an archive folder, or the controller yields forever and the whole HUD goes dead. When the owner says "hide", set Visible=false and keep an Orig* attribute.
  - `ui style` upserts by selector and MERGES props: a prop you leave out keeps its old value. To change a value, set it explicitly. An instance value (here `LayoutOrder=4` on the instance) overrides the rule, so match it.
  - `ui style` with `remove: true` did not delete the rule (plugin 7.14.6, 2026-10-21): a dead `#ShopPanel.Short > #ItemScroll` kept matching after ItemScroll moved. Destroy the StyleRule instance in the sheet with `script run`, then lint. After you reparent a styled element, grep the sheet for selectors with `>` that name it. A new ViewportFrame made with `BackgroundTransparency = 1` blocks its sheet rule (`rule_blocked`), so reset the value to the default (0).
  - A `#X::UISizeConstraint` / `#X::UIListLayout` rule does nothing when X already has a real child of that class. HUDTop.TopRight kept MaxSize INF, and lint showed it at 518x91 instead of 400x64 (2026-10-21). Use the pseudo rule only on frames with no such child; otherwise set the real child's props and drop the rule. Check the panel sizes in `ui lint` output against the MaxSize.
  - Two bars sharing the topbar row (goal centred, AFK at the right): clamp the centred one from both sides. The shift is `max(TopbarInset.Min.X + gap - left, min(0, afkLeft - gap - right))`, so the Roblox buttons win a conflict. Re-run it when the side bar shows or hides, and give the side bar shorter texts on Short ("{today} / {cap}"). Check the widths at 600 wide.
  - Sizing a modal by hand (when lint can't render): this HUD's `*Dim` frames are `H+80` tall at y −80, so a panel's scale is of `H+80`, not of the screen. At 600x262 a 0.86 panel is 294 px, taller than the screen. Keep a Short panel centred at y 0.61 with height ≤ 0.74 (Rebirth 0.72, the two-row coil popup 0.74), then check the 44 px buttons from the content box (panel minus its UIPadding).
  - A new class-tag rule (`.CoilRow`) gets a specificity priority around 10xxx, which loses to the sheet's older class rules at 100xxx that set the same props. Give new class rules an explicit priority in the sheet's band, then scan the sheet for tied priorities (2026-10-21).
- **Nothing styled, even new elements (0x0, default grey `#A3A2A5`) while old GUIs look fine:** Studio is not rendering (its window on a sleeping/hidden display). Check with a `script run` counting `RenderStepped` for 1 s: 0 means sheets don't apply and `GetStyled` returns defaults, so `ui lint`/`inspect` are meaningless. Don't re-link sheets or rebuild; finish code, then re-run the UI gates once it renders (seen 2026-10-18).
  - Text still checks while it's stalled: `TextService:GetTextSize(text, size, font, Vector2.new(9999, 9999))` in `script run` gives real widths. Measure the worst-case row (a 20-char display name + the longest item name) against the hand-math box. Width estimates from average character width hid a cut item name on the redeem sign (2026-10-21).
- **SurfaceGuis skip `ui lint`** ("lint checks ScreenGuis"): hand-math the canvas (studs x PixelsPerStud) and measure text with GetTextSize as above.

## 6. Screenshots and Play state
- A screenshot showing a moving character means the owner is in Play. Your camera move does
  nothing there, and your edits only appear in their next Play. The HUD alone proves nothing:
  StarterGui also draws over the Edit viewport (seen 2026-10-17). Its design-time values
  ("Stage 1", "1,250") are the giveaway.
- Check decor from the **player's approach view**: the camera on the path, at eye height, about
  20 studs out, looking along the way they walk. A prop behind a pillar or a post is hidden from
  every player, even if an isometric shot shows it (2026-10-17: arch pumpkins behind the pillars).
- Take screenshots only from Edit mode, framed with `view camera preset=isometric target=<path>`.
- With two Studios open, `view screenshot` can capture the wrong window when it finds no window
  for the target. It falls back to "the Studio using the most memory", which may be the owner's Play
  session. Read the `warning` and `window_title`; if they're wrong, pass `studio_target` for the
  right Studio.
- Wide-angle shots near the ground make upright props look tilted. Check `inspect` orientation
  before you call something broken.
- **Store media (icon / thumbnails / promo video)**, Edit mode only. Steps:
  1. Prepare the scene, recording every original value:
     - `StarterGui.ShowDevelopmentGui = false` hides the HUD from the viewport. Save the old value in an attribute and restore it after the shots.
     - `CoreGui.<plugin>.Enabled = false` hides plugin overlays such as "GaxiaCrewIsland Offline".
     - Thin the fog: Atmosphere Density/Haze, with the originals saved in `PhotoOrig*` attributes.
  2. Shoot with `view camera position/look_at`, then `view screenshot`. It captures only the
     Studio window, even when the window is covered.
  3. Crop the 1936×1096 window capture to the 16:9 viewport, `crop=1376:774:88:230`. Check the
     region on a contact sheet first.
  4. Run ffmpeg:
     - images: `scale=1920:1080:flags=lanczos`, light `eq`/`unsharp`, a dark band plus `drawtext`
       with `ariblk.ttf`
     - icon: a square crop scaled to 512
     - no video made from stills: the owner rejected a zoompan slideshow as "just the pictures
       replayed" (2026-10-18). A store video needs real gameplay footage, and only when asked.
  5. Restore every setting from step 1, then remove the `PhotoOrig*` attributes. Never write
     "Robux" on the art.
  - **Raw screenshots with a caption band FAIL with this owner** (2026-10-18). Match the top
    competitors' style:
    - a big 3D outlined logo
    - an avatar wearing the game's UGC
    - an item card with a green CLAIM button
    - vivid colors
  - **Avatar cut-out:**
    - Build the avatar with `Players:CreateHumanoidModelFromDescription` in Edit.
    - Its joints are AnimationConstraints that don't solve in Edit: place each part with
      `Att0.WorldCFrame * Att1.CFrame:Inverse()` and each accessory from its weld's C0/C1.
    - Pose it by rotating limb chains about their rig attachments.
    - Shoot it in front of Neon #00FF00 walls with Bloom/DOF off, then key it with
      `colorkey=0x00FF00:0.30:0.08,despill=type=green`.
  - **Compose:**
    - Use HTML/CSS: Luckiest Guy text, a gradient via `background-clip:text`, and a stroke and
      stacked text-shadow on a `::before` layer.
    - Render with `chrome --headless=new --window-size=1920,1080 --virtual-time-budget=8000 --screenshot`.
    - Never mirror an avatar whose shirt has text on it.
    - A render that exits at once with code 21 and writes no file means an earlier headless Chrome
      that hung still holds the `--user-data-dir`: Chrome hands the request to that process and quits.
      Kill only the chrome.exe processes whose command line contains that profile folder (never the
      user's own browser), then render again.
  - **Read every competitor thumbnail, not just the first one.** On a game page, collect each
    `img` with naturalWidth ≥ 700 into a temporary grid overlay, screenshot it, then remove the
    overlay. The free-UGC genre uses four formulas:
    - one huge item, CLAIM + a pointing-hand cursor, on a sunburst
    - a neon item card with a "!" badge beside a giant close-up
    - a before/after AFK split: a noob with an empty bar vs a drip avatar with a full bar
    - "PLAY X FOR FREE UGC": item card → arrow → avatar
  - **No emoji on store art** (owner 2026-10-19: "อย่าใช้อิโมจิ ให้วาดเอง"). Draw every icon (tap hand,
    sparkle, gift, pumpkin, trophy, calendar, arrow) as inline SVG in the UI-kit style: thick outline,
    flat fill, a darker lower band, a white highlight. Keep them as helpers in the composite
    (`svgHand()`, `svgSparkle()` ...), and grep the template for pictographs before rendering.
    Reviewers count any emoji as a fail. If Edge is missing, Chrome renders the same.
    The approved tap hand is a white cartoon glove with a rolled cuff (the game-UI tutorial hand), 2026-10-19.
  - **No small numbers on store art** (owner 2026-10-19: "+20 Gax / MIN" looks tiny and puts players off).
    Leave out earn rates, per-tick amounts and hours-needed, and use true claims with no number ("PLAY OR AFK!",
    "EARN GAX WHILE AFK"). Big true numbers such as the item price stay. Never print a false figure, and
    don't imply "unlimited" or "nonstop" when there's a cap.
  - **Hero avatar holding a long item:** render the blade diagonal, away from the head and wings, so
    it reads as a sword at 25% size. Held straight up from a fist aimed at the camera, a katana read
    as an antenna (2026-10-19). Check the hero at about 350 px tall before composing.
  - **Store art wears the game's own UI kit.** Read the Design sheets (`.Studs`/`.Overlay` Image +
    TileSize, the tokens, `.Btn` FontFace) and copy them into the composite: the same font, outline
    color, and stud tile as an inline SVG over buttons, cards, pills and logo letters (owner 2026-10-18).
  - **Real game content, or none** (owner 2026-11-15: "ภาพ mini game ทั้งหมดไม่ผ่าน", all the mini game
    pictures fail). Quick SVG stand-ins for the game's own places (clip-art tiles and block figures for
    three mini game arenas) failed wherever they appeared, and the owner chose to cut them rather than
    redraw them. Show the real thing (a Studio capture or a Blender render of the real model) or leave it
    out. A drawn symbol that carries a claim (a crossed prize wheel for "NO SPINS") goes through the
    single-element gate first: 2-3 numbered options alone and big, then onto the art.
  - **A see-through-by-angle item on a hero avatar** (aura-ugc.md C, half flip): render it with backface
    culling ON and from the side where it reads solid (from behind, azimuth about 155°). From the front it is
    nearly invisible in game, and a render without culling shows violet inner faces no player ever sees, so
    a front shot misrepresents the item either way.
  - **Badges and events:** badge icons are 512×512 and Roblox crops them to a circle, so keep the art inside it.
    Render them on a transparent background (`--default-background-color=00000000`). Each experience
    gets 5 free badges per day; each extra costs 100 R1 Award from player attributes in one server
    script, with id 0 = skip. Don't edit Studio while the owner is publishing: write the code to
    a file and insert it afterwards.
    Creating badges through Open Cloud (`legacy-badges` POST) is blocked by the auto-mode classifier as
    a transaction, even at expectedCost 0. Events need a key with `universe.event:write`, which the
    env key lacks. Hand the owner the Creator Hub steps instead.
  - Skip `despill` on cut-outs with yellow or green on them, such as the noob: it turns yellow
    orange and green brown.
- **Sightlines to a key screen or sign** (obby-for-robux 2026-11-09: a spec checked from a "spawn eye"
  passed, while the built arch hid most of the castle screen from the spawn camera):
  - Check from the real third-person camera. It sits `zoom` (default 12.5; players use 8–20+) behind
    the focus (root + 1.5) at the pitch the spawn script sets. Raycast a grid of points on the target
    from zoom 8, 12.5 and 20 and three avatar heights.
  - Work out where the target lands in the frame: % from the top = (1 − tan(angle above the look) /
    tan(FOV / 2)) / 2, with the vertical FOV 70. At pitch −19° the castle screen sat 1.5–12% from the
    top, under the HUD's top row; a level camera put it at 28–38%.
  - A camera that looks up past the player puts the head over the target unless it also yaws ~12°.
    Measure with a temporary R15 dummy (`Players:CreateHumanoidModelFromDescription` works in Edit;
    anchor it and hide its name), and remove it after.
- Raycasts hit a MeshPart's collision hull, not the visible mesh, so never centre art from a raycast
  mask (a sign title came out at X 0.54 from a hull bulge): centre by design and confirm with a
  screenshot (2026-11-09).

## 7. Saving the place (when the owner says "เซฟให้ด้วย")
- Use File > **Save to Roblox**. It saves without going live. Never use Publish (Alt+P), since
  publishing needs the owner's OK.
- The MCP has no save action, so use Windows-MCP:
  1. `App switch` to the Studio window.
  2. Click `File` at about (17,33).
  3. Hover the item with a 0-click `Click` at about (137,279).
  4. Take a screenshot and check that the tooltip reads "Save active document to Roblox".
  5. Click it.
- Do the click right after the hover. The Claude app takes focus back between tool calls and
  closes the menu.
- Verify by reading Studio's Output with UIAutomation. Look for `Saved new changes in "<place>" to
  Roblox.` The tab title also loses its `@ <date time>` suffix.
- If the Output panel is closed, grep the `%LOCALAPPDATA%\Roblox\logs\*_Studio_*_last.log` files for
  `FLog::CreatorOutput] Saved` and compare its UTC time with now.
  - Don't use `*Studio*`: it also matches `RobloxStudioInstaller_*.log`.
  - Don't trust LastWriteTime: Studio's log can show a timestamp hours old while it is still being
    written. Grep every Studio log.
  - Each Studio window writes its own log. With two places open, the newest log may belong to the
    other place, so match the place name in the `Saved new changes in "<place>"` line.
  - To find the menu on a second monitor, use `view screenshot` with a `region` around the
    window's top-left (window coordinates can be negative). An open menu is its own window and
    doesn't show in the capture. Save to Roblox is about
    46 px right and 246 px down from File at 100% scaling.
  - When you poll, wait for a `Saved` line whose timestamp is later than the click. An older save
    in the same log stops the loop early, and the check looks like a failure (2026-10-15).
  - If the owner is playing the Roblox client on the other monitor, File→Save still works. Leave
    the game window alone: never click or press keys in it.
- Before the hover, check the screenshot: the File menu must be open. If the pointer passes over
  `Edit`, the Edit menu opens instead. Press Esc and start again, and never click blind.
- If the File menu is still open after the Save click, the click didn't register: screenshot and
  click Save to Roblox again (seen twice, 2026-10-16). At 100% scale it sits about 46 px right of
  and 289 px below `File`.
- The coordinates above assume Studio is on the main display. With a monitor left of the main one,
  screenshots start at a negative x: screen x = image x × scale − that monitor's width. Hover first
  and check the tooltip.

## 8. Rendering and memory health (mobile)
- After a big world or decor pass, and on any "lag on phone" complaint, run
  `scripts/scene_health.luau` in Edit. Set `SPOTS` to the busiest places.
- **Budgets:**
  - about 600 draw calls and 800k triangles, Shadows left out;
  - fix draw calls first: one costs about 20k triangles;
  - 50k+ instances means a slow join;
  - more than 50 unparented instances means a leak.
- **Triangles over budget: check `RenderFidelity` first.** Mesh-tool parts come out `Precise`, which turns
  off distance LOD. On this obby 1,704 Precise MeshParts gave 2.06M triangles from stage 62; setting
  `Automatic` (old value in `OrigRenderFidelity`) cut it to 1.11M with no gameplay change (2026-10-18).
  Set `Automatic` on new mesh parts. Wait ~1.5 s after each camera move before measuring, so LOD settles.
- Report the worst view's numbers, with the baseline beside them. Details are in
  `roblox-official-skills.md`.

## 9. Developer Product receipts
- Run this gate on any change to product or pass code, and before launch. It is read-only.
- Grep the receipt terms one at a time, and follow every grant into its module.
- **FAIL** on any of these:
  - a grant made from `PromptProductPurchaseFinished`;
  - a failure path that returns `PurchaseGranted`;
  - `PurchaseGranted` returned without proof the grant happened, e.g. a handler's `false` that is
    ignored.
- **Warn** on:
  - no durable `PurchaseId` record;
  - more than one `ProcessReceipt` assignment.
- Fixes are money code: show them to the owner first.
- The fix pattern: every product handler returns a boolean, and `false` (nothing given, e.g. a
  skip bought just before the last stage) returns `NotProcessedYet`, never `PurchaseGranted`.
- **PurchaseGranted only after the save landed** (2026-10-21; lint said 0 issues and missed it):
  record the PurchaseId inside the ProfileStore data in the same step as the grant (capped list),
  keep an in-memory `processing[PurchaseId]` guard, then wait for a confirmed save
  (`profile:Save()` + `OnAfterSave`, id present in `LastSavedData`) before returning
  `PurchaseGranted`; a fire-and-forget `Save` + `PurchaseGranted` loses paid grants on a crash or a
  stale-session release. Write any extra receipt store after that.
- `script lint rules:["receipts"]` runs these checks on a current plugin. An old plugin answers
  "unknown command: asset_collect": grep by hand instead.
- See `roblox-official-skills.md` for the full list, and for this game's first result.

## 10. Streaming-safe client code (when `Workspace.StreamingEnabled` is on)
- Check every touched LocalScript against the streaming checklist in `roblox-official-skills.md`:
  - `GetTagged` paired with the Added and Removed signals;
  - world references guarded with `.Parent` checks;
  - no yields on the startup path;
  - no workspace `DescendantAdded`. Tag the target parts instead, and add the tag in the
    generator that builds them too, or a rebuild drops it.
- Every server-side character move calls `pcall(player.RequestStreamAroundAsync, player, pos, 5)`
  first. Order: prefetch, re-check that the character is still alive and the same, then
  GraceTeleport, pivot, and OnRespawn.
  - Don't open the grace window before the yield: it would blind the anti-cheat for up to 5 s.
  - A paid or progress move (a skip) changes the stage after the yield, in one step with the
    pivot. Otherwise the anti-cheat sees the new stage at the old spot.
- Small interactive models (prompts, rigs, signs on a stand) get `ModelStreamingMode = Atomic`,
  with the old value in `OrigModelStreamingMode`. Never use Atomic on a stage or a map folder.
- **Never bind a streamed model's parts with a one-shot `WaitForChild(name, timeout)`.** A non-atomic
  Model and its tag reach the client at join, but its parts only when streaming sends them
  (StreamingMinRadius first; nothing past StreamingTargetRadius). LeaderboardDancers waited 10 + 10 s
  from join, warned and never retried, so the #1 dancers were missing all session (2026-11-09).
  - Bind with a `tryBind()` (FindFirstChild + IsA checks) called once and again on
    `model.ChildAdded` (and `PlayerGui.ChildAdded` for its GUI); keep those connections per model and
    disconnect them on bind or untag.
  - When a streamed board or station moves (a lobby cleanup put these boards past StreamingMinRadius),
    re-check the client scripts that wait for its parts.
- **Styled GUIs inside streamed models get their StyleSheet rules one Heartbeat after they arrive.**
  A `GetStyled` read in the arrival frame (right after `WaitForChild` returns) shows defaults (Size
  {0,0}) and looks like a styling failure. `task.wait()` before reading, and poll per Heartbeat when
  measuring (Play check 2026-11-09: the MELTING FLOORS title, 5 Color Block screens and a non-Atomic
  control).
