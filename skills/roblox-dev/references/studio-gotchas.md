# Studio + roblox-mcp gotchas

## Tool shapes and limits
- **`script`** actions are `write`, `edit`, `check` and `run`.
  - `write` takes `items:[{parent,name,type,source}]`.
  - Read source with `explore read_script`.
- **`script check`** takes one `path` per call; a `paths` list is refused ("missing `source` or `path`").
- **`script run`** has a 30 s timeout. Keep `task.wait` and loops well under it; split long jobs.
  - A run that errors is rolled back whole: a half-done archive/build leaves nothing behind (2026-10-16). Do the one-time setup (archive, templates) in its own run, then the build.
  - Setting `.Source` from a string built at runtime trips the `remote_code` approval. For a big generator, `script write` it once as a ModuleScript in ServerStorage and run `require(module:Clone())()` (the clone dodges the require cache after a rewrite).
  - Plugin 7.14.3+: `script edit` works with `edits: [{find, replace}]` (or `start_line/end_line/text`); a bare `find`/`replace` at the top level is refused. Keys `old`/`new` are refused too.
  - A `find` that stops before a row's trailing `,` plus a `replace` that appends `-- comment` pushes the comma into the comment and breaks the table. Include the comma in `find`, and read `around_last_edit` after every edit.
  - **Big multi-file changes (2026-10-22: 13 scripts, one with 61 hunks)** use this pipeline:
    1. Keep `orig/` and `new/` copies of each script locally.
    2. Diff them with Python `difflib.SequenceMatcher(autojunk=False)` into `start_line/end_line/text` edits, ordered **bottom-up** so the original line numbers stay valid. An insert is `end_line = start_line - 1`; an empty `text` deletes. A hunk whose new text is only blank lines would delete, so widen it by one context line.
    3. Apply the edits to `orig` locally, and assert the result == `new` before you send anything.
    4. In `script run`, check that Studio's `#Source` and checksum (`h = (h*31 + byte) % 2147483647`) equal `orig`'s.
    5. Send one `script edit` with `expected_hash`.
    6. Re-checksum all files against `new/`, then run `script check` on each.
  - With an old plugin, `script edit` fails ("no script_edit_preview"): rewrite the whole file with `script write`. Don't route around it with `ScriptEditorService:UpdateSourceAsync` in `script run`: that trips `remote_code`, and this owner declined it (2026-10-17). Then `require(module:Clone())` it in a `script run` and print a few keys, including any non-ASCII ones (→, ·, emoji), to prove the copy survived.
  - `ui build mode:"structure" merge` gives a new row LayoutOrder 0, so under `SortOrder.LayoutOrder` it jumps to the top. Set `LayoutOrder` after the build.
  - `require` caches across `script run` calls for the whole Edit session: after rewriting a module, a plain `require` still returns the OLD code (2026-10-17: a ZoneData before/after diff showed no change). Clone it, parent the clone beside the original (so `script.Parent.Config` resolves), require the clone, then destroy it. The old "Requested module experienced an error" on a ZoneData clone came from the module itself, not the clone. Requiring the original on purpose gives you the pre-edit code for comparison.
  - Plugin 7.14.6: there is no `script create`. Make the instance (`script run` Instance.new or `instance create`), then `script write items=[{path, source}]`; a top-level `path`/`source` is refused. `script check` takes one `path` per call (`paths` errors).
  - `studio status` says `mode: "edit"` even while the owner is in Play: it reports the Edit DataModel. Before any screenshot, look for Client/Server tabs in a cheap check (or ask), because a screenshot during the owner's Play breaks the no-screenshot rule (2026-10-21). A test GUI cloned into StarterGui before the owner hits Play goes into their session, so remove test clones in the same `script run` that measures them.
- **`explore grep` searches the whole place**: it ignores `path`, and a regex alternation `a|b` fails. Run one grep per word and filter the hits by path yourself (2026-10-26).
- **`instance create`** needs `items:[{class, name, properties?}]` plus `parent`; a bare `class`/`name` is refused.
- **`script write` with a new path makes a `Script`** unless the item says `type: "LocalScript"` (that worked on plugin 7.14.3, 2026-10-18: `StarterGui.HUD.RebirthController`; check the class with `explore inspect` after). Without `type` (2026-10-18: a "LocalScript" in StarterPlayerScripts came out as a server Script; the write warned "Server Scripts only run in Workspace…"). Create the LocalScript with `instance create items=[{class:"LocalScript"}]` first, then write; a re-created path needs `expected_hash` = the new empty script's hash.
- **Write batches**: keep each under ~60 instances. One huge batch stalled Studio and disconnected the plugin for 13 min. The user recovers it with Resume in the Roblox MCP panel.
- **`mesh info` / `mesh restore`** outputs run past 50k chars, so scope them by path. `mesh edit` works only on `mesh`-tool parts.
- **A `mesh` `run` op is sandboxed: `game` is nil**, so it can't `require` mesh data from a ModuleScript. Paste only the vertex list from Blender and rebuild the faces with loops (ring-bridge / lattice), which keeps each call small. `Random` is nil there too (use a small LCG). `kit.addFace` takes tris and quads only: fan anything bigger, or the n-gon is dropped (open edges). Its front face winds opposite to a naive ring loop: check one shot and use a `flip` op, or orient each face by a centroid/outward test.
- **`kit.blob(m, at, size, …)` takes full extents (a diameter), `kit.tube` knot `w` is a radius** (2026-10-17: burls built with "radius" sizes came out half as wide, and twigs off their rim floated). A mesh-tool part's code origin is its pivot: `PivotOffset = −McpMeshCenter`, so place clones of a base-origin mesh (cauldron, tree) with `PivotTo`, not `CFrame`.
  - **`PivotOffset` does not scale with `Size`** (2026-10-18): a resized clone placed with `PivotTo` lands off by the old half-height minus the new one (lap-3 BigTops floated 0.5–3.2 above their islands; scaled shrooms, poles and windows sit low). Place a resized piece by its centre (`CFrame`), or seat it afterwards on what holds it (bottom = holder top − 0.05).
  - `script run` already wraps the call in a recording, so `ChangeHistoryService:TryBeginRecording` can return nil there: guard `if rec then FinishRecording` (an unguarded `FinishRecording(nil)` errors and rolls the whole run back).
  - **A coloured moon** (2026-10-18 blood-moon preview): `Sky` has no moon tint, and a `ColorCorrection` tint strong enough to redden the moon floods the whole screen one colour. A Neon ball reads as a moon only within ~350 studs here: at 760 the Atmosphere (density 0.58, haze 2.8) washed it to a dull disc. Set `MoonAngularSize` 0 while it shows, and save every Lighting value you touch as an `Orig*` attribute first so the preview restores exactly.
  - More kit traps (2026-10-17): `kit.faceNormal` is unnormalized, so `.Unit` it before any threshold test (a gear painted all brown); blobs scattered with `kit.rng` can land on the same spot and z-fight (12 pairs in a brazier), so place them on a fixed golden-angle spiral; a raycast hits a MeshPart's collision box/hull, not the rendered mesh, so prove a flat walkable top by casting against the triangles from `CreateEditableMeshAsync`.
- **`asset import` with Open Cloud keys set uploads the .glb as a Model asset before inserting**: that is a publish, so ask first. On an old plugin the insert then fails ("unknown command: asset_insert"), leaving an orphan upload. Bring Blender meshes in through a `mesh` run op instead. A model made of parametric blocks (chamfered boxes, arc wedges, discs) is cheaper to regenerate in the run op from the Blender parameters than to paste (a 1.2k-vertex arch was 45 KB of data, 4 KB of code); orient each face by its centroid, or by a known outward normal for non-convex pieces. A `:Clone()` of a mesh-tool MeshPart shows the mesh in Edit, so one template per shape is enough until publish.
  - A helper called once per wall/segment builds the shared corner pieces (pillars, posts) once per call: exact duplicate faces inside one mesh, which flicker. Key built pieces by position and skip repeats. `mesh_overlap_check` shows it as 4 pairs per face direction at the corners (2026-10-16).
  - Publishing such a template gives *it* a new `McpMeshId` ("was a copy… now has its own mesh id"), while the clones keep the old id and stay boxes in Play. Map old id → template (from the rule that picked each template), then `ApplyMesh(template)`, restore Size/CFrame and CollisionFidelity, and copy the `McpMesh*` attributes. Check afterwards that no copy has an empty `MeshId`.
- **Playtests**:
  - `playtest move` needs Play mode;
  - only one `playtest run` at a time;
  - `playtest walk` pathfinding needs static geometry, and a closed gate gives `NoPath`, so start past it.
  - **A jump bot jumps with `hum:ChangeState(Enum.HumanoidStateType.Jumping)`**, never `Humanoid.Jump = true`: the ControlModule rewrites `Jump` from input every frame, so a Heartbeat `Jump = true` comes too late or not at all (2026-10-26: the Sweeper bot was hit in round 1 and the one smoke test only covered the OUT path).
  - **The client half of `playtest run` comes back cut at ~2 KB.** Have the server `code` create a RemoteEvent (e.g. `ReplicatedStorage.SmokeLog`), have `client_code` `FireServer` each log line, collect them on the server and return them as one string (2026-10-26).
- **The computer-use `screenshot`/`zoom` can return a flat grey frame on this machine** (both monitors, 2026-10-17). Use Windows-MCP (`App` to switch windows, then `Screenshot`), or a full-resolution grab with `py -I -c "from PIL import ImageGrab; ImageGrab.grab(all_screens=True).save(p)"` and crop it.
- **Screenshots go stale while the PC is locked** (frames from the PIN screen). If a view hasn't changed, ask the user to unlock.
- **`studio status` says `mode: edit` even while the owner runs a LAN Client+Server test** in other windows, and `view screenshot` then grabs the owner's test client. Run `studio list` first; if a Client or Server studio is listed, the owner is playing: no camera moves, no screenshots (2026-10-21).
  - A plain Play inside the same Studio window lists no extra studio (2026-10-22: `studio list` showed only the edit studio, `script run` said IsEdit, yet the window was in Play). Before a camera move, `view camera save=<name>`; if the shot shows the game HUD or `NetworkClient` in Explorer, Play is on: `restore` the camera, take no more shots, and say so in the report.
- **`studio_target`** routes calls to a second open Studio, e.g. a reference .rbxl.
- **Two Studios open: check the pairing first.** A resumed session was auto-paired to the wrong Studio (2026-10-18). Run `studio status` before writing and compare `studio_label` with the project's Studio; if wrong, `studio attach <id>` and pass `studio_target` on writes and playtests. `view screenshot` also falls back to "the Studio using the most memory" when the target window is hidden or minimised: check `warning` and `window_title` before trusting the image.
  The `view` tool can stay on another project's Studio, including a play server: a play test registers as its own live Studio in `studio list`, and Studio ids change after a restart (2026-10-19, screenshots came from a Word Chain playtest). Re-run `studio list` and `studio attach` the project's Edit Studio before screenshots.
- **Generated modules over ~1 MB**: MCP calls can't carry ~3 MB of ModuleScripts. Push from disk with a broker client in ~350 KB batches (last-letter's `tools/studio-sync/sync.mjs push`: 71 modules in ~1 min).
- **Is someone playing?** `RunService:IsRunning()` in `script run` answers for the Edit DataModel, so it says nothing about a Play session. In Team Create, the Edit DataModel's `Players` holds the editing owner, with no Character: that is not a Play session. A Play session shows up as a second studio with the same place label in `studio list` (2026-10-17).
- **`playtest run` with `client_code` on an old plugin** started and stopped Play, but returned `[]`, with no value, logs or errors (2026-10-17). It still counts as the one smoke test. Next time, send server `code` only, and have the client side reported through a server-visible attribute.
- **Streaming properties** (`StreamingIntegrityMode`, `StreamingMinRadius`, `StreamingTargetRadius`, `ModelStreamingBehavior`...) can't be read from `script run` ("not a valid member"). Only `StreamingEnabled` can. Ask the owner to read the others from the Properties panel.
- **`asset upload` uploads under the Open Cloud creator, which is a user account here**, not the group. The image id also can't be resolved ("User is not authorized"), and a user-owned private image won't load in a group place. For group-owned images, POST to Open Cloud `assets/v1/assets` with `creationContext.creator.groupId`, then read the Image id from the Decal's asset-delivery content. The game repo's `vfx/upload_group.py` does both (2026-10-16). To verify an upload from `script run`: `MarketplaceService:GetProductInfo(decalId).Creator.CreatorType == "Group"`, then `ContentProvider:PreloadAsync({imageLabel})` and read `IsLoaded` (GC coin icon, 2026-10-17).
- **`asset search` for sounds** needs `category: "Audio"`; a `type` argument is ignored and you get Models. Prefer the licensed creators (APMOfficial, DistrokidOfficial, ProSoundEffects), and confirm each id with `audio preview` (`loaded: true`, length).
- **Ignorable / fallbacks**: `[VSC2RBX] ConnectFail` warnings are harmless. Without an image API key, `design generate` fails, so use `design fetch` or `design sketch`.
- `playtest run` serializes a flat return value only: a table holding nested tables came back as
  `"table: 0x…"`, wasting the task's one Play. Return one string built with `table.concat` (or print) instead.
  `HttpService:JSONEncode(t)` works too. The client half's string is cut off at about 2 KB, in the
  stored transcript as well, so keep the client's return short (counts and flags, not dumps) and log
  long details on the server (2026-10-26).

## Engine/API traps
- **`SceneAnalysisService` answers in Edit** (2026-10-17): all six queries work from `script run`.
  Triangle and draw-call counts come from the Edit camera. `scripts/scene_health.luau` uses this.
- **"Attempted to call require with invalid argument(s)" means the instance isn't a ModuleScript.** V3Kit had been written as a plain `Script` (`script write` defaults `type` to Script), so every require failed for a day while ZoneData worked; check `ClassName` first. Fixed 2026-10-18: archived the Script, re-wrote it with `type: "ModuleScript"`, and a run now loads it with `local m = X:Clone(); m.Parent = game.ServerScriptService; local K = require(m); m:Destroy()`. `loadstring(module.Source)` trips the `remote_code` guard, which this owner declined.
- **A string `require` such as `require("@rbx/LibMP")` trips the `remote_code` guard** in `script run`.
  Only require by instance path unless the owner approves.
- **Not writable from scripts**: `Lighting.Technology` and `Terrain.Decoration`. Ask the user to set them by hand. (`Terrain.Decoration` gives "not a valid member" in Edit; `workspace.GlobalWind` is scriptable. See `terrain-meadows.md`.)
- **"DepthOfField works sometimes"** has two causes (2026-10-18).
  - Roblox switches post effects off at low graphics quality. With Automatic graphics, FPS dips
    flip it on and off. Studio needs Quality Level 16 or higher to show it. No game code can force it.
  - `FocusDistance 0` focuses on the camera. Zoomed in, nothing blurs; zoomed out, the player's own
    character blurs. Fix: the client LocalScript `DepthOfFieldFocus` sets FocusDistance to the
    camera→head distance each frame (smoothed).
- `Terrain:ReadVoxels` errors with "Region is too large". Chunk the region.
  - "Remove the water/rock" with no matching part means terrain. Scan the map in 128×64×128 chunks at
    resolution 4, and print an X/Z grid per Y layer to see the shape. Before deleting, archive it:
    `Terrain:CopyRegion(Region3int16)` (in voxel units, so studs/4) into `ServerStorage.Archive_Terrain`.
    Then `ReplaceMaterial(region, 4, Water, Air)` and re-scan for 0 (2026-10-18: two floating L-shaped
    leftovers).
- Folders have no `GetBoundingBox`; group with Models.
- `ParticleEmitter.EmitDirection` doesn't exist. `loadstring` is unavailable.
- `PlayerGui` isn't readable from a server-side run.
- `x:Method and y` without call parentheses is a compile error.
- **Text stops at 100 px**: `TextScaled` and `TextSize` both cap there. On a SurfaceGui with a big canvas (800 px across a 2.4-stud medallion), the text can't grow past 1/8 of the board, whatever the StyleSheet or `UITextSizeConstraint` says. Shrink the canvas (`PixelsPerStud`) for small signs, and scale the stroke to match (2026-10-17: stage banner 800 → 150 px).
- **Clickable SurfaceGui gets no clicks** (2026-10-21 leaderboards: "can't press anything"). Input reaches a SurfaceGui only when the mouse ray hits its Adornee first. Two things broke it:
  - The adornee Screen part had `CanQuery = false`.
  - The frame MeshPart around the recessed screen used `CollisionFidelity = Box`, so its hull sat 0.8 studs in front of the screen face.
  - Check by raycasting from in front of the board toward points on the Screen face: every hit must be the Screen.
  - Fix:
    - Set the Screen's CanQuery to true.
    - Turn the frame's CanCollide and CanQuery off, keeping Orig* attributes.
    - Add invisible collider boxes that keep the old hull everywhere except in front of the screen: a back slab behind the screen face plus four border strips.
  - CanQuery can be false only while CanCollide is false, so a collider can't be made click-through.
- A StyleRule created from `script run` gets `Priority` 0 and loses to the sheet's numbered rules. Set `Priority` above the rule it should beat.
- **`StyleRule:SetProperties(t)` replaces the rule's whole property set**, it doesn't merge. Calling it with only `{Size = …}` on an existing rule dropped its AnchorPoint/Position/colours; `ui lint` then showed 0×0 text and grey rows (2026-10-17). To change one value on an existing rule, use `SetProperty(name, value)` per key. Token refs are the string `"$Token"`.
- `ui lint` takes `path` for the ScreenGui and `screens` for sizes (`["all"]`); a GUI path in `screens` is refused. A panel tagged `.Hidden` isn't measured, so drop the tag for the lint and put it back after.
  - A `path` below the ScreenGui (a frame or card) returns `checked: 0` and no issues. That is not
    a pass, so lint the whole ScreenGui (2026-10-18).
  - A preview value set on an instance in Edit (fill size, texts) is flagged `rule_blocked` and
    beats the sheet. Put it back with `inst:ResetPropertyToDefault("Size")` in `script run`.
- A `UIAspectRatioConstraint` on a box with zero width (`Size [0,0,1.2,0]`) draws nothing with the default
  `FitWithinMaxSize`. Give it a real box (`[0.3,0,1.3,0]`), so the constraint fits a square inside it.
- `CFrame.LookVector` points along local **−Z**. To push something along a part's local +Z (e.g. "away from the arch" in arch space), use `-LookVector`, or move in object space: `cf * CFrame.new(0, 0, d)`. Re-check the result in object space after the move.
- **CanQuery-false parts are invisible to Raycast and `GetPartBoundsInBox`**. This includes decor and EditableMesh/McpMesh parts. Set `CanQuery` true for the pass, then restore it, or use an AABB scan (see map-fixes.md).
  - **CanQuery only takes effect when CanCollide is false.** An invisible collision wall (CanCollide true, CanQuery false) is still hit by raycasts and spatial queries. Keep such walls clear of ProximityPrompt line of sight, or set `RequiresLineOfSight = false` on the prompts.
- **Tagged copies in ServerStorage are still returned by `CollectionService:GetTagged`.** Archives and templates of tagged gameplay parts (Checkpoint, KillBrick, PassStand...) get picked up by server services that don't filter on `IsDescendantOf(workspace)`. Strip the tags and keep them in an `ArchivedTags` attribute; templates get their tags back when cloned.
- **ZonePlus signals don't work with Trove**: Trove says "did not receive a signal", and they have no `:Once`. Connect to the signals directly and `trove:Add(zone)`.
- **A joint attach lags by a frame for the other parts.** Right after a Motor6D or Weld attaches a model's root to the hand, the other parts' `CFrame` still read their old positions in that frame, so bounds measured then are wrong (a BillboardGui offset came out ~6 studs low). Measure while the model is still rigid and unmoved (e.g. in `SetModel`) and cache the result as an attribute.
- **Setting a welded part's CFrame moves the whole assembly.** Shortening a spinner's bar by moving its WeldConstraint-ed end caps snapped them straight back with the rotor. Set `Enabled = false` on the welds, move the parts, then re-enable them.
- **Instances renamed at runtime break name lookups.** Cooking Battle's `Stations.new` renames every station to `<Class>_<n>`, so a probe looking for "Kitchen sink" found nothing. Tests find stations by a stable attribute (`InteractionType`).
- **PathfindingService can't start a path flush against an edge.** With AgentRadius 1.5, a character pressed against a counter at the platform edge (root ~0.5 studs from the edge) got no path. Step it 2.5 studs inward with `Humanoid:MoveTo` and retry `ComputeAsync`.
- **Never move a Motor6D or Weld into another model; create a new one.** A hand joint moved into the item's new model when its model swapped stayed `Active == false` on the client in 5 of 8 tries (Enabled true, Part0/Part1 set), so the item stayed behind while the server had it in the hand (2026-10-19). Make a new Motor6D (copy C0, C1, Part0, Enabled; new Part1) and let the old one be destroyed with the old model. Only a client-side check sees it: read `joint.Active` and the item root's distance to the hand.
- **CharacterAdded fires before the engine puts the character on its SpawnLocation**, so a `PivotTo` or anchor in the handler is undone. Wait until it is in the world, then one frame:

```lua
if not character:IsDescendantOf(workspace) then character.AncestryChanged:Wait() end
task.wait()
character:PivotTo(target)
```

- **Attribute strings**: keep values short; a JSON map pool over 50 characters threw in `SetAttribute` (2026-10-18). Publish one short attribute per value. **Changes to different attributes can reach the client out of order**: pair values that must agree in one attribute (`PhaseEnd = "<phase> <serverTime>"`) and ignore it on the client while it names another phase.
- **`ContentProvider:PreloadAsync` with a string content id fetches it as an image.** Mesh and sound ids fail ("Asset type does not match requested type"). Preload Instances: clone server-spawned models into a ReplicatedStorage folder (strip scripts and CollectionService tags), create temporary Sounds, and verify with `GetAssetFetchStatus(id) == Enum.AssetFetchStatus.Success`.
- **A UIScale doesn't lift the 100 px text cap**: TextBounds stays 100 under UIScale 2.2, and the screen shows the capped size. Huge countdown or VS text needs images.
- **A Luau long string drops a newline right after its opening bracket**: `[==[` + newline + `w1` starts with "w1". For a "\n"-delimited word list, emit two newlines after `[==[`.
- **`Humanoid.Jump = true` from a LocalScript doesn't stand a seated character up**: the ControlModule rewrites `Jump` every frame from input. Fire a RemoteEvent; on the server destroy the seat's `SeatWeld` and set `Humanoid.Sit = false`.
- **`ChatInputBarConfiguration.KeyboardKeyCode = Enum.KeyCode.Unknown` is rejected** and falls back to Slash. Set an unused key (`F15` sticks) to free "/" while the game captures typing.

## Play tests and sync
- **"Failed to start the test because a previous one is still in progress"** → Studio needs another 7–62 s after ExecutePlayModeAsync returns to stop a test (log: `[telemetryLog] State: PlaySoloIdle` … `State: PlaceIdle`). A test requested before `PlaceIdle` leaks its executor, never answers, and every later test is refused until the place is closed and reopened. `playtest stop` and `RunService:Stop()` don't clear it. Find the Studio's log by window title → pid (`for process '<pid>'` in `%LOCALAPPDATA%Robloxlogs*_Studio_*_last.log`) and start and finish every play test only at `PlaceIdle`. Run play tests one at a time per Studio (lock file).
- **In a play-server DataModel `loadstring` is off**, so `script run` fails there; built-in handlers (inspect, instance) still work. End a stuck test from its own server with `StudioTestService:EndTest()` in a script you create there.
- **Unattended Play Solo never shows client ProximityPrompts**, so `prompt:InputHoldBegin()` from a client does nothing. Give the game one server entry for interactions (e.g. `Interaction.Trigger(player, prompt)`) that `PromptTriggered` and tests both call.
- **Rojo 7.7 builds `*.legacy.luau` and `*.local.luau` as ModuleScripts** named `X.legacy`/`X.local`, even with `emitLegacyScripts: false`. Use `.server.luau` / `.client.luau`; `init.*` turns its folder into the script.
- **Studio's built-in Script Sync binds instances to files.** Deleting a bound script in Studio deletes the repo file, and rewriting the file recreates it as a Script with RunContext Client, not a LocalScript. Edit the file and let Script Sync mirror it.
- **The owner edits Team Create places directly.** Before pushing repo → Studio after a break, pull and diff first (hash each script's Source, normalise CRLF); adopt the owner's edits in their own commit and never overwrite them.
- **A timed-out scripted playtest leaves Studio in the play session.** Ask the owner to press Stop; don't close or reopen the place, which drops unsaved edits. Wait for `PlaceIdle` before the next test.
- **Place test characters by raycast, not a fixed offset.** A SafetyNet that kills falling characters killed one put at a fixed offset off the floor. Raycast down for the floor toward the area's centre, then call `Humanoid:MoveTo(root.Position)` to cancel any walk left over from the previous step.
- **Stub every side-effect dependency in Edit-mode sandboxes.** Sandboxes that load module sources with a stubbed `require` still load any module they don't stub for real: when Match began calling the real `Maps`, they cloned a whole map into the Edit Workspace (which the owner could have saved) and one test passed only because of it (2026-10-17). When a module gains such a dependency, grep the sandboxes for its name and stub it in each; shorten new wait settings there. Tests that need geometry clone their own copy with `TestCopy = true`, destroy stale copies first, and destroy theirs before returning.
- **Test character heights follow the character's size.** An anchored root held above standing height puts the Humanoid in Freefall: the fall animation raises the arms, and an item welded to the hand stands on end. Put the root at `floorTop + HipHeight + root.Size.Y / 2`. A floor raycast beside a station at the platform edge can hit the Baseplate under the water; accept only hits at the floor's own height (± 0.5).
- **Measure timers in a playtest.** A scheduler that kept the remainder while also passing the accumulated time ran a 5 s cook in ~3.6 s. Time a station from trigger to done with `os.clock()` and compare it with the config value.
- **Fast UI phases**: a playtest client half that `FireServer()`s the client's state on each phase change gives reliable numbers; screenshots miss phases, and Studio's game viewport runs ~15 % below the visible window.

## Machine
- **Bash heredocs with mixed quotes break** (`unexpected EOF while looking for matching '`). Write patch scripts to `%TEMP%\*.py` with the Write tool and run them with `py`. In those scripts, use `assert old in s` before each replace, so a stale anchor fails loudly.
- **A Studio window covered by another window doesn't redraw**: `view screenshot` and PrintWindow both return the last frame, and CopyFromScreen captures whatever is on top. To film a playtest, ask the owner first, then run `references/scripts/capture_studio_window.ps1 -Raise`. It brings the window to the top without focusing it and captures it by title with PrintWindow; afterwards put the window back where it was. Frames are timestamped so they can be matched to game events (2026-10-26).
- **Screenshots from `view screenshot`** are saved as `tool-results/mcp-plugin_roblox-mcp_roblox-blob-*.jpg` in the session folder. Crop them with PIL using `C:/` paths to build in-place sheets.
- On Windows use `py`, not `python`, which hits the Store stub. Use `py -I` for anything that reads downloaded data.
- Never `python - <<EOF ... || py -` in the Bash tool: the Store stub waits on stdin and the call hangs until killed (twice, 2026-10-17). Use the Edit tool for file edits.- **A backgrounded or locked Studio stops styling and layout.** New StyleRules (even via `ui style`, "matched: 1") don't apply, fresh frames named like a styled ID stay 0×0, `AbsoluteSize` keeps old values, `ui inspect` shows a stale desktop size for every GUI, `ui lint` reports 0×0 / text_overflow everywhere, and screenshots repeat the same frame. Check a control GUI you didn't touch: if it is stale too, verify by maths, report it, and re-check when the owner brings Studio to the front. Never "fix" the rules because of it.

- While Play runs, the Edit DataModel does not restyle: a new element under a StyleLink shows Size 0 and `GetStyled` returns the raw values, and `ui lint` reports off_screen/empty_image for it. Check `studio`/a screenshot for Play before trusting those numbers; verify styling in the next Play.
