# Studio + roblox-mcp gotchas

## Tool shapes and limits
- **`script`** actions are `write`, `edit`, `check` and `run`.
  - `write` takes `items:[{parent,name,type,source}]`.
  - Read source with `explore read_script`.
- **`script run`** has a 30 s timeout. Keep `task.wait` and loops well under it; split long jobs.
- **Write batches**: keep each under ~60 instances. One huge batch stalled Studio and disconnected the plugin for 13 min. The user recovers it with Resume in the Roblox MCP panel.
- **`mesh info` / `mesh restore`** outputs run past 50k chars, so scope them by path. `mesh edit` works only on `mesh`-tool parts.
- **Playtests**:
  - `playtest move` needs Play mode;
  - only one `playtest run` at a time;
  - `playtest walk` pathfinding needs static geometry, and a closed gate gives `NoPath`, so start past it.
- **Screenshots go stale while the PC is locked** (frames from the PIN screen). If a view hasn't changed, ask the user to unlock.
- **`studio_target`** routes calls to a second open Studio, e.g. a reference .rbxl.
- **Ignorable / fallbacks**: `[VSC2RBX] ConnectFail` warnings are harmless. Without an image API key, `design generate` fails, so use `design fetch` or `design sketch`.

## Engine/API traps
- **Not writable from scripts**: `Lighting.Technology` and `Terrain.Decoration`. Ask the user to set them by hand.
- `Terrain:ReadVoxels` errors with "Region is too large". Chunk the region.
- Folders have no `GetBoundingBox`; group with Models.
- `ParticleEmitter.EmitDirection` doesn't exist. `loadstring` is unavailable.
- `PlayerGui` isn't readable from a server-side run.
- `x:Method and y` without call parentheses is a compile error.
- **CanQuery-false parts are invisible to Raycast and `GetPartBoundsInBox`**. This includes decor and EditableMesh/McpMesh parts. Set `CanQuery` true for the pass, then restore it, or use an AABB scan (see map-fixes.md).
  - **CanQuery only takes effect when CanCollide is false.** An invisible collision wall (CanCollide true, CanQuery false) is still hit by raycasts and spatial queries. Keep such walls clear of ProximityPrompt line of sight, or set `RequiresLineOfSight = false` on the prompts.
- **ZonePlus signals don't work with Trove**: Trove says "did not receive a signal", and they have no `:Once`. Connect to the signals directly and `trove:Add(zone)`.

## Play tests and sync
- **"Failed to start the test because a previous one is still in progress"** → Studio needs another 7–62 s after ExecutePlayModeAsync returns to stop a test (log: `[telemetryLog] State: PlaySoloIdle` … `State: PlaceIdle`). A test requested before `PlaceIdle` leaks its executor, never answers, and every later test is refused until the place is closed and reopened. `playtest stop` and `RunService:Stop()` don't clear it. Find the Studio's log by window title → pid (`for process '<pid>'` in `%LOCALAPPDATA%Robloxlogs*_Studio_*_last.log`) and start and finish every play test only at `PlaceIdle`. Run play tests one at a time per Studio (lock file).
- **In a play-server DataModel `loadstring` is off**, so `script run` fails there; built-in handlers (inspect, instance) still work. End a stuck test from its own server with `StudioTestService:EndTest()` in a script you create there.
- **Unattended Play Solo never shows client ProximityPrompts**, so `prompt:InputHoldBegin()` from a client does nothing. Give the game one server entry for interactions (e.g. `Interaction.Trigger(player, prompt)`) that `PromptTriggered` and tests both call.
- **Rojo 7.7 builds `*.legacy.luau` and `*.local.luau` as ModuleScripts** named `X.legacy`/`X.local`, even with `emitLegacyScripts: false`. Use `.server.luau` / `.client.luau`; `init.*` turns its folder into the script.
- **Studio's built-in Script Sync binds instances to files.** Deleting a bound script in Studio deletes the repo file, and rewriting the file recreates it as a Script with RunContext Client, not a LocalScript. Edit the file and let Script Sync mirror it.
- **The owner edits Team Create places directly.** Before pushing repo → Studio after a break, pull and diff first (hash each script's Source, normalise CRLF); adopt the owner's edits in their own commit and never overwrite them.

## Machine
- On Windows use `py`, not `python`, which hits the Store stub. Use `py -I` for anything that reads downloaded data.
