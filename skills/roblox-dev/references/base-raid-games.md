# Base-building + raid games (Boom Beach-style)

Learned on base-battle (2026-10-26): a home island the player builds on, and raids on NPC
islands with boats of troops. Greybox prototype; the owner played and passed the battle loop,
then the home base. Paths below are that place's (`ServerScriptService.Services.*`,
`StarterPlayerScripts.*Client`, `ReplicatedStorage.Modules.*`).

## Layout and grid
- One grid for both islands: `Config.Battle` GRID 40 × TILE 4 studs. The first BEACH_ROWS (6)
  rows on the −Z edge are the beach, where boats land and Landing Crafts stand.
- Home island n sits at Z = `HOME_ORIGIN_Z − n·SLOT_SPACING` (−2600, −3200, …), battle areas on
  +Z, all far from the spawn. A slot is freed when its player leaves.
- A home building's (x, z) is its lowest-index corner tile (min x, min z). The code calls it
  bottom-left, but the camera looks toward +Z, so on screen it is the bottom-right corner. NPC
  layouts (`NpcBases`) give the tile under the building's centre and go through BattleService's
  own `tileToWorld`.
- Home records reach world space through one function, `BaseRules.centre`, which BaseService
  and the client ghost both call; `snap` is its inverse. Test that `snap(centre(x, z)) == (x, z)`
  for every in-zone tile of every kind (0 mismatches here).

## Shared rules: one pure module
`ReplicatedStorage.Modules.BaseRules` holds the build, move and boat-training rules as pure
functions: zones (`inZone`), overlap (tile AABB), limits per HQ level (`maxCount` / `countOf`),
`canAfford`, `placeProblem` / `moveProblem` (a reason string or nil), `boatCapacity` and
`trainPlan`, and `centre` / `snap`. Prices live in `Config`. The HQ upgrade check (price, top
level) reads `Config.Base.HQ_LEVELS` in BaseService and BaseClient.
- The client's ghost and the server handler call the same functions, so the place/move rule and
  its refusal text are identical. They can disagree only while the client's replicated
  attributes and models lag the server's data. The server still checks every request.
- Because it is pure, test it in Edit with the harness in roblox-official-skills.md "Unit tests
  in Edit" (`script run`, no DataStore). Cover zones, a corner overlap, island edges, NaN and
  half tiles, unknown kinds and prices (35 cases here).
- Accept whole tiles only: `x ~= math.floor(x)` also rejects NaN.

## Placing and moving (client)
- The ghost is one client Part, reused, with `CanQuery`, `CanCollide` and `CanTouch` off. It is
  green when the rules pass, and red with the reason in the hint.
- The island top is flat: meet the pointer ray with the plane `origin.Y + 1` instead of
  raycasting parts (buildings would block the ray), then `snap`.
- Mouse: the ghost follows the pointer and a click places it. Touch: a tap moves the ghost and
  the Place button confirms. Esc or Cancel stops. Send one remote, at confirm.
- Cache the island's building models by `BuildingId`, read from their attributes (`Building`,
  `BuildingId`, `X`, `Z`, `Troop`, `Count`); the HQ level comes from the player's `HQLevel`
  attribute. Rebuild on ChildAdded, ChildRemoved and AttributeChanged, coalesced into one
  `task.defer` per burst.
- On the home HUD a greyed-out button still answers a click with its reason: the build buttons
  on the client ("Upgrade the HQ to build more", "Not enough gold or wood"), Upgrade HQ and
  Train through the server's Notice.

## Home island streaming
- With StreamingEnabled the island is 2,600+ studs from the spawn, and no script moves the
  character there: it stays on the spawn baseplate (no avatar on the island, as in Boom Beach).
- Make the island Model and every building Model `ModelStreamingMode = PersistentPerPlayer` +
  `AddPersistentPlayer(owner)`. This is a deliberate exception to "containers keep Default" in
  roblox-official-skills.md "Streaming": the owner must always have the whole island, with no
  character near it.
- Set `player.ReplicationFocus` to the home Sea. A battle sets it to the battle Sea, and its
  cleanup sets it back to the home Sea, not to nil.
- The client finds its island by name (`Workspace.Homes.Home_{UserId}`) with
  `WaitForChild(name, math.huge)` inside a `task.spawn`, because the island appears only after
  the data loads. This is an exception to the ~10 s WaitForChild timeout in
  roblox-official-skills.md "Streaming"; the spawned thread keeps it off the startup path. The
  `HomeOrigin` player attribute says the island is ready.
- Camera: Scriptable, the same view for base and battle (`origin + (0, 120, −130)` looking at
  `origin + (0, 0, 12)`, FOV 55). Each client owns the camera in its own phases (BattlePhase
  "None" = BaseClient), and neither resets it to Custom.

## Fleet from buildings
- One Landing Craft = one boat. Each boat is trained with gold, instantly. The same troop type
  pays only for the missing troops. Another type replaces the ones aboard with no refund, so
  label that button "Swap to".
- Battle start copies the boats with troops aboard (`getFleet`, in id order) into
  `battle.boats`, and clears `Boat_i` / `BoatCount_i` above the new count.
- Deploying a boat sets its count in the profile data to 0 at once, so any save that runs before
  the battle ends (an auto-save mid-battle, or a release hook that fails) stores an empty boat.
  A hard crash with no save since the deploy still restores the last saved count.
- When the battle ends (win, loss, retreat or timeout, once), each landed boat gets back its
  living troops plus the ones still leaving it; boats that never landed are untouched. Only the
  fallen are trained again.
- Loot taken so far is kept however the battle ends: `endBattle` pays it once, through the data
  service (`addResources`), never by writing leaderstats.

## Saving (ProfileStore)
- One service owns the profile. Other services register `onLoaded` / `beforeRelease` hooks.
- Run the `beforeRelease` hooks from `profile.OnLastSave`, which fires synchronously before the
  final save reads `Data`: on leave (`EndSession`, "Manual"), on shutdown when DataStoreState is
  "Access" ("Shutdown"), and when another server asks for the session ("External"). It runs a
  hook only until its first yield, so write `Data` first (obby-ugc-patterns.md "A leave hook
  must refund before its first yield"). In mock mode ProfileStore's BindToClose only sets
  `IsClosing` and saves nothing, so OnLastSave doesn't fire at shutdown.
- Run them from `profile.OnSessionEnd` too, behind a once-flag: a save that finds the session
  owned by another server fires OnSessionEnd without OnLastSave. Kick "session lost" there,
  unless the player is leaving or `ProfileStore.IsClosing`.
- Don't add your own BindToClose for this. On a live server ProfileStore binds its BindToClose
  while it is being required (DataStoreState is "Access" at once). In Studio it binds only after
  an async SetAsync probe. So a Studio test can't show the live order.
- A player who leaves mid-battle: the battle's `beforeRelease` hook ends the battle as a retreat
  (loot kept, survivors back aboard) and cleans up, with no yield. It runs from OnLastSave inside
  the `EndSession` call that PlayerRemoving makes, before the last save reads `Data`.
  BattleService has no PlayerRemoving handler of its own.
- Sanitize on load: drop unknown kinds, clamp counts, set `nextId = max(nextId, maxId + 1)`, and
  re-add a missing HQ.

## Combat rules (battle prototype)
Rules marked (owner) are what the owner asked for after playing. The rest are the prototype's
own choices, which the owner passed with the whole loop.
- (owner) Ranges are edge to edge: from the building's real square box to the troop's body
  (`max(|dx| − half, 0)`, the same for z, minus the troop's half size), for troops attacking and
  for defenses. The old troop check (centre distance minus a circle of half the footprint) let
  troops sink into a building at its corners and ignored the troop's size; defenses measured
  centre to centre. The blind spot (`minRange`) is edge to edge too (ours).
- (owner) Boats land only what they carry. One button per boat, showing its troop type and
  count, is our UI for it.
- (owner) A flare on the ground: troops walk to it, then carry on to the nearest building; it
  doesn't hold them there. They hold fire on the way (the prototype's rule).
- (owner) A flare on a building: troops lock onto it until it falls or a newer flare replaces
  the lock. Ours: troops that land while it burns follow it too, and medics ignore flares.
- (owner) The HQ takes indirect damage: each other building that falls deals an equal share of
  70 % of the HQ's max HP, capped at 20 % per building. The HQ falling destroys the rest of the
  base (the prototype's rule).

## Testing with API access on
- Studio Play loads and saves the owner's real profile when ProfileStore prints "data will be
  saved" (as in obby-ugc-patterns.md "Libraries and code"). In `playtest run`, wait while
  `ProfileStore.DataStoreState == "NotReady"`, and fire data-changing remotes only when it isn't
  "Access". Pass the answer to `client_code` in a player attribute.
- When it is "Access", check only read-only state (the island, attributes, HUD texts, the
  camera), and test the rules module with the Edit harness instead.
