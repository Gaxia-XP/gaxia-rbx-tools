# Side-view 2.5D games

Patterns the owner approved on side-view prototypes (moved from the local-only `game-patterns.md`, 2026-10-19).

## Side-view 2.5D asymmetric games ("Wind-Up Panic [1v4]", 2026-10-17)
- Lock players to Z = 0 with a `PlaneConstraint`: Attachment0 on an anchored anchor part with Axis (0,0,1).
  Put the camera at +Z looking −Z, so screen right = +X.
- For movement, override `PlayerModule:GetControls().moveFunction` and keep only `dir.X`. That
  keeps thumbstick, keys and gamepad working, and frees W for an "up" prompt.
- A plane game can't walk around floor holes in its own lane. **Walkable stairs (the owner wants them
  T&J-style, never teleport)** go in a *back lane*:
  - The ramp sits at Z −5 (an invisible collision WedgePart plus one CSG "Visual").
  - Only the upper slab's back strip gets an opening, and it is re-laid per round. The front strip
    of the main lane stays whole.
  - A prompt at the foot (W) or the top (S) switches the character's PlaneConstraint.Attachment0 to a
    lane attachment and moves the root.
  - A server Heartbeat returns the walker to Z = 0 once it is past a ramp end.
  - A carried toy mirrors its hunter's attachment.
  - Vents are the only teleport.
  - WedgePart: rotating it Y = +90° puts its high side toward +X. Verify by raycast, because the
    obvious guess was backwards.
- Owner rule: **everything is randomized every round**. Gameplay pieces live as templates in
  `ServerStorage.MapTemplates` and are cloned into `Workspace.RoundObjects` by a MapRandomizer. It
  reserves back-wall space per floor and rejects spots that overlap Decor or Headers.
  - **Decor has CanQuery off**, so `GetPartBoundsInBox` never sees it. Read Decor and Header boxes
    from the parts' CFrame and Size instead.
  - Long pieces (stairs) can't avoid all of the dense back-wall Decor. Pick at random among spots
    within +1 displaced piece of the best one, and move the displaced Decor to
    `ServerStorage.HiddenDecor` for the round.
  - Spawns are unique. The hunter spawns at least 110 travel-studs from every toy (stair cost +8 over its run).
  - Builder rule: leave at least 60% of each room's back-wall band free, and keep floor ends clear for the exit.
- Small maps: turn `StreamingEnabled` off, because the server pivots players between floors and the lobby.
- Plugin v7.13: `playtest run` with `client_code` returns no `client` field. Check the client with
  `playtest start` plus a screenshot instead.
- Plugin v7.14 `client_code` works, with two quirks:
  - The client then has no `PlayerScripts.PlayerModule`, so a `require` of it hangs.
  - `Humanoid:Move` from client_code doesn't move the character (MoveDirection stays 0).
  - Trigger prompts with `prompt:InputHoldBegin()/InputHoldEnd()`. Test walking with real
    `playtest input` keys.
  - Keys the owner presses in the same Studio show up in the test too (UIS logged extra Space/S).
    If that happens, stop playtesting and hand over.
- **Big T&J rooms (owner approved 2026-10-17).** Spec in the repo: `docs/bigrooms-brief.md`.
  - Layout: storeys of 40, 3×3 slots each 118 wide inside. Each room is a Model with an `Origin` pivot,
    shuffled among the slots every round by PivotTo (100/100 unique layouts). When the stairs don't fit,
    the server re-shuffles: up to 12 arrangements.
  - Z zoning:

    | Z | Use |
    |---|---|
    | −10..−8 | back wall |
    | to −7.6 | flat decor |
    | −7.6..−2.5 | back lane, kept EMPTY |
    | −2.5..2.5 | furniture |
    | front | clutter ≤ 1.5 tall |

  - Climbing: tiers ≤ 5.5 apart. Toys-only gap: clear height 5–5.5. Each room keeps a ≥ 60 open band for stairs (run 50, rise 40).
  - Collision: invisible `Platform` collision parts carry the gameplay, and meshes go on top.
  - Spots are Attachments on Origin: `ItemSpot`, `HideSpot`, `TopplerSpot` (attribute `FallDir`).
- Room visibility: one client occluder panel per slot at Z 8.6, local under the Camera. LocalTransparencyModifier
  hides other rooms' characters. The camera locks onto the storey band and follows freely on the stair lane.
  The occluder panels run from slab bottom to slab bottom: slab-top bounds overlap and z-fight.
- Toppler spots need ≥ 16 clear studs on the fall side. With dense furniture, scan the room-part boxes for
  one-sided spots, then lean the toppler toward its only fall side.
- Quirks:
  - Edit-mode `require` returns a STALE cached copy of an edited ModuleScript (Config included). Test from
    a fresh clone and put the original back.
  - In a side-view game, `view camera preset=front` looks from −Z, so you see the back wall. Frame from +Z by hand.
- Perf of this layout, measured from the game camera: worst view 194 draw calls and 144k triangles (budget 600 and 800k).

## Polar Pals (2-player side-view co-op obby, grey-box 2026-10-17)
- Level runs along +X, players Z-locked to 0 (client PreSimulation correction); camera Scriptable at +Z, so A/D map to ±X.
- Contracts under `Workspace.Map.Section{A,B,C}` (attrs SectionId, Order, NameTH, StartX, GoalX, ParS, ParA; helpers SpawnRed/SpawnBlue/Goal):
  tags `PolarPad` (Polarity, LaunchVelocity), `Zapper` (Polarity), `MagCeiling` (Polarity), `MetalCrate` (+ `C_CrateRail` MinX/MaxX), `PullerMarker`.
- Flight (pad launch, Yank) uses a Line-mode LinearVelocity on X until landing, because Humanoid air control kills horizontal momentum.
- Physics values come from `games/polar-pals/balancing-th.xlsx` CoreMechanic; Slingshot boost is applied as 10.5 × airtime ÷ remaining airtime so the landing distance matches the model's 22.7 studs.
- Side camera: clamp the view centre using halfH = dist·tan(FOV/2) and halfW = halfH·aspect, so the
  view edges stay inside the shell. Give the map a foundation block under F1 (and a base and roof
  mass for a short lobby), or empty sky shows below and beside the building.
- Plugin v7.13 refuses `script edit` (guard_failed: no script_edit_preview). Change scripts with a
  full `script write`, or update the plugin first.
- **Lanes + lobby (2026-10-17):** each pair gets a lane at planeZ = −150 − (k−1)·150 (max 30); the
  course is built at runtime under `Workspace.Lanes`, the lobby sits apart (around z 1200).
  - Player attributes are the contract: `PlaneZ` (nil = lobby; drives the Z-lock, instant turn and
    side camera on the client), `World`, `Role`, `Polarity`, `PPStatus`
    (loading/lobby/queue/paired/match), `PartnerUserId`, `Ready` (closes the join loading screen).
  - Lobby tags: `LobbySpawn`, `PairPad` (Station/Slot attrs; both pads held 2 s pair them), `BotPad`.
  - Remotes: `LobbyAction`(action, arg) client→server, `LobbyState` snapshot, `Transition`("in"/"out",
    info), `Coach`(text?).
  - **A client plane-lock fights server teleports:** the server moves the character lobby ↔ lane
    before the `PlaneZ` change reaches the client, and the client snapped it back onto the old lane
    (empty, so it fell to its death). Skip the snap when the character is more than ~30 studs off
    the plane (`TELEPORT_GAP` in Moves).
  - Test a whole flow solo with `playtest run`: `require` the server's Match module inside it and
    call `skipTutorial` / `start("level", …, player, nil)` / `leave`, sampling the HRP every 0.25 s.
- **Player-facing text is English** (owner, 2026-10-17): UIStrings, signs, prompts, section names, and the store descriptions. Only the chat with the owner stays Thai. The `nameTH` / `NameTH` identifiers are legacy names and now hold English. Check by scanning scripts, Text/ActionText/ObjectText and attributes for U+0E00–U+0E7F.
- **Server bot "landed" check:** the server's `FloorMaterial` can still read the pad a few frames after a pad launch. Ending the flight on it alone sometimes dropped PolarBot into the first gap. A landing also needs `vy ≤ 2`.
- **Store + art pass (2026-10-17):**
  - **Currency and shop:** Volts ⚡ is the currency. `ServerScriptService.PolarPals.Shop` holds the only ProcessReceipt, idempotent by PurchaseId and saved before Granted. The catalog is `ReplicatedStorage.PolarPals.Cosmetics`. The shop opens only from the lobby `ShopStall` → `OpenShop` prompt.
  - **Pass/product ids:** live in Config only (list in `games/polar-pals/store-ids.md`).
  - **Revive:** a 6 s offer after a death returns the pair to grounded spots from ≥0.75 s earlier, and that attempt saves no PB.
  - **Side-view scenery:** sculpted decor goes behind the plane, and the backdrop is pushed back to plane −46.5. Generated frost levels lay `ServerStorage.PolarPals.Decor.FrostTiles` every 58 studs: each tile is a 64-wide SnowBank plus the props already placed on it. Alternate the tiles' Z by 1.5 so banks never share faces, and lift them +6 so the hills show over floors 0..8. Cutting tiles from a hand-dressed course avoids re-solving prop heights on wavy meshes; raycasts hit their box.
  - **All three worlds now use tiles:** FrostTiles, JunkTiles and HalloweenTiles, set per theme with `scenery` and `backdropBack = 46.5`. A new world follows the same contract: each tile is a Model with a `Bank` (its PrimaryPart) plus props, `BankX`/`BankZ` attributes, props within ±24 of BankX and behind Z −10. Two builder agents worked in parallel without trouble because each had its own folders and its own preview Z (3000 / 4000).
  - **Edit-mode `require` cache shows stale text:** a CourseBuilder preview built from `script run` showed Thai signs after UIStrings had been rewritten in English. Play loads fresh modules, so check text in Play.
