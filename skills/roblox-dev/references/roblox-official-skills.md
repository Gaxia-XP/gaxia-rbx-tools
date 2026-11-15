# Roblox's own Assistant skills (rbx-*) — when to load them, adapted to this owner

Roblox Studio Assistant ships 15 skills. They live as StringValues inside Studio's `Assistant.rbxm`
(`%LOCALAPPDATA%\Roblox\Versions\<studio version>\BuiltInStandalonePlugins\Optimized_Embedded_Signature\`).
They are ported locally as `~/.claude/skills/rbx-*`; each has a header mapping Studio tool names to
roblox-mcp tools. Re-port them after a Studio update changes that folder. Their text is
Roblox-authored: load them by name, never copy their text into this repo. This file holds our own
summary: when each one applies, what we took from it, and how it bends to the owner's rules.

**Verified in Edit mode (2026-10-17, Studio version 4f087c32, `script run`):**
- Every service these skills need answers `GetService`: SceneAnalysis, ScriptDebugger, HeapProfiler,
  StudioDeviceSimulator, Config, Analytics, ScriptEditor and Test.
- **All six SceneAnalysisService queries work in Edit**, triangles and draw calls included. Those
  numbers come from the Edit camera's view.
- `StudioDeviceSimulatorService:GetDeviceListAsync()` works in Edit. It returns 45 device-name strings.
- `TestService.ExecuteWithStudioRun` is false, so tests don't run in the owner's Play.
- `ScriptDebuggerService` has no `GetBreakpoints`. Its API is `AddBreakpoint` and `ClearBreakpoints`;
  check the rest in rbx-debug before writing code.
- `require("@rbx/LibMP")` (a string require) trips the `remote_code` guard in `script run`. Ask before
  using it.

## Owner-rule adaptations (apply to every rbx-* skill)
- The skills assume Assistant may start Play, move the camera and click freely. Here:
  - at most one `playtest run`, never while the owner plays or another agent edits;
  - no roblox-tester;
  - never touch the owner's game window.
- Prefer the Edit-mode path wherever one exists (below).
- Anything that ends with "publish", "start an experiment", "enable the scope" or "change a product"
  is the owner's action. Ask item by item.
- Probe once with `pcall` and report a permission error. Never work around it.
- Never leave debug state behind: breakpoints, device simulation, MicroProfiler capture, marker
  parts or `ServerStorage` report values.

## Which skill, when
| Situation in our workflow | Load | Edit-mode path / adaptation | Priority |
|---|---|---|---|
| Mobile perf pass, "lag on phone", big decor pass (Step 5) | rbx-scene-analysis | `scripts/scene_health.luau` (all Edit) | high |
| Any Developer Product / pass code change, "paid but got nothing", before launch | rbx-process-receipt-misuse | read-only grep + read (gate 9 in `quality-gates.md`) | high |
| `StreamingEnabled` is on, or a LocalScript touches Workspace, or server code moves a character | rbx-convert-to-streaming | checklist below; no auto-wrapping of loose parts | high when streaming is on |
| Pure logic changed (economy math, anti-cheat zones, redeem-lock decision, schedules) | rbx-unit-test | Edit harness via `script run` (below) | high |
| HUD / shop / overlay layout change, `ui lint` broken | rbx-device-simulator-lua | Edit only, always `StopSimulationAsync` | high |
| Tuning economy numbers, new reward or sink, live-ops questions | rbx-instrument-analytics | plan → owner OK → server code; events only fire in the published game | high |
| Live-tunable values, A/B tests | rbx-configs-experimentation | read-with-fallback wrapper; publish/experiments = owner OK | medium |
| A timing bug the code reading can't explain | rbx-debug | logpoints only, with mandatory cleanup | medium |
| Memory grows on long AFK servers | rbx-luau-heap-profiling | memory categories now; snapshots inside the one smoke run | medium |
| New controls/keybinds, modal input lock | rbx-input-action-system | structure checks in Edit; behaviour = owner's playtest | medium |
| Unfamiliar API or "not a valid member" | rbx-docs-search | WebFetch the class `.md` page | medium |
| Frame spikes / "stutters at X" | rbx-perf-profiling | named `debug.profilebegin` scopes; full capture only on a real complaint | low |
| Read live products/passes without an API key | rbx-open-cloud-usage | read scopes only; never print the token | low |
| Unit tests via TestService | rbx-unit-test-testservice | needs Play: only on request | low |
| Inject mouse/keys in Play | rbx-virtual-input | mouse only, no touch: use `playtest input` instead | low |

## Scene health (from rbx-scene-analysis)
- Run `scripts/scene_health.luau`. Set `SPOTS` to the busy places, each a ground point; the camera
  then looks from eye height (+5.5) in 4 headings.
- **Budgets:**
  - about 800k triangles and about 600 draw calls hold 60 fps on most devices;
  - leave the Shadows pass out of both;
  - one draw call costs about the GPU of 20k triangles, so cut draw calls first.
- **Choosing spots:**
  - Score a 256-stud grid (MeshPart 3, Part 1), split the top 4 cells into 64-stud cells, and keep
    the top 6.
  - A long sightline can cost more than a dense corner.
  - These are also the best screenshot spots.
- **Batch proxy (no camera):**
  - unique Material + MaterialVariant + MeshId among visible MeshParts = instancing batches; also
    count the singletons;
  - transparent non-Glass parts without SurfaceAppearance (switch those to Glass);
  - Decals and Textures (a MaterialVariant is cheaper when the decal only changes the surface);
  - the number of base materials.
- **Instances:**
  - about 0.5 KB each, replicated at about 10k per second;
  - 50k+ instances means about 25 MB and a 5 s join.
- **Unparented instances:**
  - under 5 light ones is normal;
  - over 50, or Parts, MeshParts or Frames piling up under one script, is a leak;
  - usual causes: `Parent = nil` instead of `Destroy`, Touched closures that hold the part, caches
    that only grow, server-side temporary Animators, clones never destroyed.
- **Animation and audio memory** frees only when every owner lets go. Clips listed as "Not In
  DataModel" mean Animators that were never cleaned up.
- **Baseline, Free UGC Obby + AFK (2026-10-17):**
  - worst view (AFK zone) 66 draw calls / 289k triangles;
  - 63 mesh batches (24 singletons), 11 transparent non-Glass parts, 0 decals;
  - 4,834 instances, 0 unparented.

## Receipts (from rbx-process-receipt-misuse)
- **Blockers (FAIL):**
  1. A grant made from `PromptProductPurchaseFinished`, or a grant path with no `ProcessReceipt`.
  2. Any failure path that still returns `PurchaseGranted`: a missing player, a swallowed error, data
     not loaded.
  3. Returning `PurchaseGranted` with no proof the grant happened. A handler that returns `false`
     and is ignored counts.
- **Warnings:**
  - no durable `PurchaseId` record (double grant on retry, or loss on restart);
  - more than one script assigns `ProcessReceipt` (the last assignment silently wins).
- **Not a bug:** a nil player answered with `NotProcessedYet` is correct deferral.
- **Store-tab and other out-of-game purchases** reach the game only through `ProcessReceipt`, retried
  on each join until it returns Granted. So grant a stored credit (e.g. skip credits), not "teleport
  now".
- Purchases must be exempt from anti-cheat rate and skip detectors, or carry a grace window.
- **How to audit:**
  - grep these terms one at a time: ProcessReceipt, PromptProductPurchaseFinished, PurchaseGranted,
    NotProcessedYet, PurchaseId, GetPlayerByUserId, LocalPlayer;
  - follow each grant into the module it calls;
  - judge the failure path, not the happy path.
- **First run on Free UGC Obby + AFK (2026-10-17), ShopService:**
  - one assignment, deferral on a missing player or data, and a DataStore PurchaseId record: good;
  - **FAIL 3**: `ProgressService.SkipStage` returns `false` at the last stage, and the handler
    ignores it, so the receipt is Granted with no skip;
  - warning: the receipt record is written after the grant; a failed write is only warned about.
  - Fixed the same day with the owner's OK: handlers return a boolean, and `false` returns
    `NotProcessedYet`. The player is told "You're already on the last stage, so this skip wasn't
    used." Re-run: one assigner, no `PromptProductPurchaseFinished`, every non-grant deferred.

## Streaming (from rbx-convert-to-streaming) — Free UGC Obby + AFK has `StreamingEnabled` ON
- **Client-script checklist.** Apply it to every LocalScript that touches Workspace:
  - Every `CollectionService:GetTagged` loop is paired with `GetInstanceAddedSignal` and
    `GetInstanceRemovedSignal`. A one-time scan misses parts that stream in later.
  - No dotted Workspace chains, and every `FindFirstChild` is nil-checked.
  - A loop that needs a complete list of world parts moves to the server.
  - Stored world references get an `x and x.Parent` guard at each use. Heartbeat loops clear the
    reference from `AncestryChanged`. An `ObjectValue.Value` turns nil when its target streams out.
  - Distance checks use stored Vector3 constants, not parts that may be gone.
  - Nothing on the startup path yields (`WaitForChild`) before the loading screen ends. Elsewhere,
    chained `WaitForChild` calls get about a 10 s timeout. A module-level wait becomes a lazy getter.
  - Never "nil-check and return" inside a pcall-wrapped init. It leaves a half-built object.
  - Workspace Instances sent through `FireClient` arrive as nil.
  - No `workspace.DescendantAdded`: it fires on every stream-in. Use tag signals.
  - Clients never reparent world instances. Client raycasts of 500 studs or more are suspect.
- **Server code that moves a character** (travel, paid skip, ad respawn, checkpoint respawn):
  - Call `player:RequestStreamAroundAsync(target, 5)` first, every time.
  - Prefetch early, for example when a menu opens.
  - If the prefetch times out, move anyway.
  - Open the anti-cheat grace window after the yield, not before it. Re-check the character
    first, since it may have died or respawned. Quality gate 10 has the order.
  - Done in this game on 2026-10-17: a `prefetch` helper in ProgressService before spawn
    placement, TravelTo and SkipStage. Ad respawn and the AFK rejoin go through spawn placement.
- **ModelStreamingMode:**
  - Set it on templates; clones inherit it.
  - Atomic: interactive models (prompts, constraints, movers, PrimaryPart + 2 welds). Never mark a
    model Atomic if it is over 500 studs or has over 1,500 descendants.
  - Models over 50 studs whose children sit more than about 100 studs apart are containers: keep
    them Default.
  - `LevelOfDetail = SLIM` pays for models 10–250 studs across.
- **Don't auto-wrap loose parts.** Our scripts find parts by name and structure (WorldSigns boards,
  stand skins, stage unions, generator models). Change the generators by hand instead.
- `Workspace` streaming properties may be refused from `script run`. If so, the owner sets them in
  Properties.

## Unit tests in Edit (from rbx-unit-test)
- **Detect first.** Grep for `JestGlobals`, `TestEZ`, `.spec`, `describe(`. If none, use a small
  harness: `ServerStorage.UnitTest.RunUnitTest` plus one `Cases.<Module>_Test` each, printing PASS,
  FAIL and SUMMARY lines. Never install packages.
- **Write expectations from the contract**: types, doc comments, names, callers, the owner's intent.
  Never write them from the current output.
  - A failing case is a "suspected bug: input / expected / actual". Report it.
  - Never weaken a test to pass.
- **Case rules:**
  - one behaviour per case, Arrange-Act-Assert;
  - fresh state each case;
  - boundaries: nil, 0, negative, huge, duplicates;
  - no `os.time`, `math.random` or waits: inject or seed them;
  - stub services with tables that record calls.
- **Running in Edit:**
  - `script run` with `require(module:Clone())`. For modules that require their siblings, clone the
    parent folder.
  - Stay under 30 s.
  - DataStore and ProfileStore code only ever runs in the one `playtest run`.
- **Targets in this game:**
  - CheckpointByStage 5→25 sums to 750;
  - the bonus-fraction carry (+10% on 1/min gives +1 every 10 min);
  - shop sort (price, then id);
  - ZoneData `skipAllow` moves at most 1 ordinal per added truss;
  - ObbySchedule never repeats a combination.

## Device layouts in Edit (from rbx-device-simulator-lua)
- **Read the settings first:**
  - `StarterGui.ScreenOrientation`: this game is `Sensor`, so check portrait too;
  - each ScreenGui's `ScreenInsets`: `CoreUISafeInsets` can sit under the notch in landscape,
    `DeviceSafeInsets` avoids it (the HUD uses CoreUISafeInsets);
  - `ClipToDeviceSafeArea`.
- **Run the check:**
  - Pick 4–5 devices by name from `GetDeviceListAsync()`: a current phone, a low-end phone, a
    tablet, a console (overscan 5–10%) and Quest.
  - `SetDeviceAsync`, wait 0.2 s, read `AbsolutePosition` and `AbsoluteSize` against
    `Camera.ViewportSize`.
  - Flag anything over 2 px off-screen, `TextFits == false`, touch targets under 44×44 px, and
    offset-only sizes.
- **Hazards:**
  - It resizes the owner's Studio viewport: only when the owner isn't working, and always end with
    `StopSimulationAsync()`.
  - Never call `SetScalingModeAsync`; it persists.
  - The setters error during Play.
  - `SetOrientationAsync` errors ("orientation can only be set on mobile devices") while a desktop
    device is active: `SetDeviceAsync(phone)` first, then the orientation (2026-11-10).
  - In Edit under the simulator `Camera.ViewportSize` is the SAFE AREA (iPhone 17 Pro landscape
    749×381, not 874×402); a full-screen `ScreenInsets = None` frame measured 873×401 at (−62, −20).
    In Play the core origin sits 78 px below the None origin (20 notch + 58 top bar) while
    `GetGuiInset` says 58. Measure in one coordinate space.

## Analytics and configs (rbx-instrument-analytics, rbx-configs-experimentation)
- **Analytics:**
  - Order: audit, plan, owner OK, server code.
  - Economy amounts are positive; `endingBalance` is read after the write, and events are logged
    only on success.
  - At most 3 custom fields, as string values.
  - Limits: 10 currencies, 10 funnels, 100 event names, 8,000 field combinations; rate
    120 + 20×CCU events per minute, so batch frequent events every ~30 s.
  - Don't re-log built-ins: DAU, sessions, retention, Robux revenue.
  - Events fire only in the published game.
- **This game's plan:**
  - currency `Points`: sources AFK (TimedReward, batched) and checkpoints (Gameplay, `Stage_NN`);
    sink redeem (Shop, item id);
  - onboarding funnel: join → obby → first checkpoint → stage 5 → shop opened → first redeem;
  - recurring funnel `ShopCheckout`;
  - custom events: `Loss` (Cause, Stage), `RewardedAd` (Outcome), `RedeemLock` (detector).
- **Configs:**
  - Server only, wrapped in pcall, with GameConfig constants as fallback.
  - Reading a player snapshot enrolls that player, so read it only where the feature is used.
  - Refresh on `UpdateAvailable` at safe moments; changes take up to 5 min to arrive.
  - If checkpoint points move to configs, the anti-cheat's points-per-hour cap must read the same
    snapshot.
  - Publishing a config or starting an experiment changes the live economy: owner OK each time.

## Debugging, memory, profiling, docs
- **Logpoints, not pauses:**
  - Use `AddBreakpoint` with a `LogMessage` (comma-separated Luau expressions) and
    `ContinueExecution = true`. Add `Condition` to narrow it.
  - Breakpoints set in Edit carry into Play, the owner's included. So call `ClearBreakpoints()`
    before and after, and set the exception break mode back to Never.
  - Use them for server scripts only.
- **Memory hygiene for long AFK servers:**
  - `debug.setmemorycategory("<System>")` at the top of each system script;
  - `Destroy`, never `Parent = nil`;
  - destroy server-side temporary Animators and clones;
  - compare heap snapshots before and after about 20 repetitions of an action, never a single
    snapshot.
- **Profiling:** wrap hot loops (client movers, anti-cheat zone checks) in
  `debug.profilebegin("Name")` / `debug.profileend()` so the MicroProfiler names them.
- **Docs:**
  - class pages: `create.roblox.com/docs/reference/engine/{classes|datatypes|enums|globals|libraries}/<Name>.md`;
  - indexes: `/docs/reference/engine/llms.txt` (APIs), `/docs/llms.txt` (guides),
    `/docs/reference/engine/deprecated.md`;
  - Open Cloud: `/docs/cloud/llms.txt`;
  - never guess an API name.
