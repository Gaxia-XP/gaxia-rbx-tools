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
- **A joint attach lags by a frame for the other parts.** Right after a Motor6D or Weld attaches a model's root to the hand, the other parts' `CFrame` still read their old positions in that frame, so bounds measured then are wrong (a BillboardGui offset came out ~6 studs low). Measure while the model is still rigid and unmoved (e.g. in `SetModel`) and cache the result as an attribute.
- **Setting a welded part's CFrame moves the whole assembly.** Shortening a spinner's bar by moving its WeldConstraint-ed end caps snapped them straight back with the rotor. Set `Enabled = false` on the welds, move the parts, then re-enable them.
- **Instances renamed at runtime break name lookups.** Cooking Battle's `Stations.new` renames every station to `<Class>_<n>`, so a probe looking for "Kitchen sink" found nothing. Tests find stations by a stable attribute (`InteractionType`).
- **PathfindingService can't start a path flush against an edge.** With AgentRadius 1.5, a character pressed against a counter at the platform edge (root ~0.5 studs from the edge) got no path. Step it 2.5 studs inward with `Humanoid:MoveTo` and retry `ComputeAsync`.

## Play tests and sync
- **"Failed to start the test because a previous one is still in progress"** → Studio needs another 7–62 s after ExecutePlayModeAsync returns to stop a test (log: `[telemetryLog] State: PlaySoloIdle` … `State: PlaceIdle`). A test requested before `PlaceIdle` leaks its executor, never answers, and every later test is refused until the place is closed and reopened. `playtest stop` and `RunService:Stop()` don't clear it. Find the Studio's log by window title → pid (`for process '<pid>'` in `%LOCALAPPDATA%Robloxlogs*_Studio_*_last.log`) and start and finish every play test only at `PlaceIdle`. Run play tests one at a time per Studio (lock file).
- **In a play-server DataModel `loadstring` is off**, so `script run` fails there; built-in handlers (inspect, instance) still work. End a stuck test from its own server with `StudioTestService:EndTest()` in a script you create there.
- **Unattended Play Solo never shows client ProximityPrompts**, so `prompt:InputHoldBegin()` from a client does nothing. Give the game one server entry for interactions (e.g. `Interaction.Trigger(player, prompt)`) that `PromptTriggered` and tests both call.
- **Rojo 7.7 builds `*.legacy.luau` and `*.local.luau` as ModuleScripts** named `X.legacy`/`X.local`, even with `emitLegacyScripts: false`. Use `.server.luau` / `.client.luau`; `init.*` turns its folder into the script.
- **Studio's built-in Script Sync binds instances to files.** Deleting a bound script in Studio deletes the repo file, and rewriting the file recreates it as a Script with RunContext Client, not a LocalScript. Edit the file and let Script Sync mirror it.
- **The owner edits Team Create places directly.** Before pushing repo → Studio after a break, pull and diff first (hash each script's Source, normalise CRLF); adopt the owner's edits in their own commit and never overwrite them.
- **A timed-out scripted playtest leaves Studio in the play session.** Ask the owner to press Stop; don't close or reopen the place, which drops unsaved edits. Wait for `PlaceIdle` before the next test.
- **Place test characters by raycast, not a fixed offset.** A SafetyNet that kills falling characters killed one put at a fixed offset off the floor. Raycast down for the floor toward the area's centre, then call `Humanoid:MoveTo(root.Position)` to cancel any walk left over from the previous step.

## Machine
- **Bash heredocs with mixed quotes break** (`unexpected EOF while looking for matching '`). Write patch scripts to `%TEMP%\*.py` with the Write tool and run them with `py`. In those scripts, use `assert old in s` before each replace, so a stale anchor fails loudly.
- **Screenshots from `view screenshot`** are saved as `tool-results/mcp-plugin_roblox-mcp_roblox-blob-*.jpg` in the session folder. Crop them with PIL using `C:/` paths to build in-place sheets.
- On Windows use `py`, not `python`, which hits the Store stub. Use `py -I` for anything that reads downloaded data.
