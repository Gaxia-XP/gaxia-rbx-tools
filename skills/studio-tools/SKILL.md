---
name: studio-tools
description: How to drive Roblox Studio through the roblox-mcp tools correctly and cheaply. Covers the path and value formats each tool accepts, the cheapest tool for each question, batching writes, checking numbers before screenshots, play-mode rules, tool gotchas, and what to do about each error. The roblox-* subagents preload it. Load it before calling roblox-mcp Studio tools yourself.
user-invocable: false
---

# Studio Tools Playbook

These are facts about how the `roblox` MCP tools behave, read from the server and Studio plugin source. Following them avoids failed calls, wasted round-trips, and context bloat.

Studio runs calls one at a time and pauses about 0.5 s between them, and every result lands in your context. So ask the cheapest question, batch writes into one call, and read what a result already tells you before asking again.

## 1. Paths

- Paths are dotted from the DataModel. `Workspace.Map.Floor` and `game.Workspace.Map.Floor` are the same. The first segment can be any service (`ServerScriptService`, `StarterGui`, `ReplicatedStorage`, …).
- Each segment is an exact, case-sensitive `FindFirstChild`, and the first match wins:
  - Duplicate sibling names make the later ones unreachable. Give every instance you'll address a unique name.
  - A name containing `.` can't be addressed. Rename it.
  - `path not found` usually means wrong case or a missing parent. Look it up rather than retrying.
- Tools return full paths (`GetFullName()`). Reuse them verbatim.

## 2. Values

`set_property`, `batch_set_property`, and `create_instance`'s `properties` convert only these:

| You pass | Converted for |
|---|---|
| `[x, y, z]` | `Position`, `Size`, `Orientation` (degrees), `Rotation`, `Velocity`, `RotVelocity` → Vector3 |
| `[r, g, b]` in **0–1** (not 0–255) | `Color` → Color3 |
| a name string, or `[r, g, b]` | `BrickColor` |
| an enum item name (`"Neon"`, `"Ball"`, `"GothamBold"`) | any enum property |
| a number, boolean, or string | used as-is |

Nothing else gets converted: UDim2 (GUI `Size`/`Position`), other Color3 properties (`BackgroundColor3`, `TextColor3`, `ImageColor3`, …), Vector2 (`AnchorPoint`), UDim, CFrame, sequences, and Instance references (`PrimaryPart`, `Part0`). `set_property`/`batch_set_property` return an error for those, and **`create_instance` skips them silently**. Set them with `run_luau`.

Other tools:
- `create_part` / `create_parts` take `position`, `size`, and `color` as lists, as above.
- `tween_property`, `tween_multi`, and `set_humanoid` convert to the property's current type, so UDim2, Color3, Vector2, CFrame, and enums all work.
- `set_attribute` needs `type` for lists (`"Vector3"`, `"Color3"`, `"UDim2"`, …). Numbers, strings, and booleans don't need it.
- `set_lighting` turns any 3-number list into a Color3. It skips properties it can't set without raising an error, so check `applied`.

## 3. Read with the cheapest tool

| Question | Use | Instead of |
|---|---|---|
| What's in this place? | `workspace_overview` | `get_tree` on `game` |
| What's under X? | `get_tree path=X depth=1` or `2` | `depth=6` on Workspace |
| Where is the thing named or classed Y? | `find_instances` with the narrowest `root`, plus `class_name` or `match_mode` | walking trees |
| Does this path exist? | `validate_path` | `get_properties` |
| Everything with a tag or an attribute | `get_tagged` / `find_by_attribute` | name searches |
| Where in the code is Z? | `script_grep` | reading every script |
| Part of a long script | `read_script` with `offset`/`limit` at the line `script_grep` found | whole-file reads |
| A few property values | `get_properties names=[…]` | the default dump |
| Size, edges, gaps | `get_bounds` | computing Position ± Size/2 by hand |
| What's under or near a point | `raycast` / `get_parts_in_region` | a screenshot |
| Can a character walk from A to B? | `find_path` (works in Edit mode) | a playtest |
| Errors after a run | `get_console_output channels=["Error","Warning"] lines=20`, plus `pattern` | 50 unfiltered lines |

- `find_instances` and `find_by_attribute` stop at `max_results` (50). `capped: true` means you may be missing some, so narrow the query.
- Send independent reads together in one message. Studio still runs them one by one, but you save turns.

## 4. Batch the writes

Each of these is one call and one undo step:

| Job | Use |
|---|---|
| The same object repeated in a line, grid, or circle | `array_clone` |
| Many different parts at known coordinates | `create_parts`. Name every entry, or they become `Part_1`, `Part_2`, … |
| Many property edits, including `Orientation` | `batch_set_property`. Errors are per item and the rest still apply. |
| Creating or rewriting several scripts | `multi_edit` (up to 50 ops) |
| Computed geometry, GUI trees, anything needing UDim2, Color3, or CFrame | one `run_luau` with the loop inside |
| A single property | `set_property` |

`run_luau`:
- `print` goes to `output`. A bare expression or `return x` goes to `return_value` through `tostring`, so a table comes back as `table: 0x…`. Return a string instead, e.g. `return game:GetService("HttpService"):JSONEncode(t)`.
- A loop that never yields wedges Studio. Put `task.wait()` in long loops.
- In Edit mode, don't `require` modules that touch DataStores, MemoryStores, or HTTP. The call hangs until the watchdog kills it. Test those in `run_script_in_play_mode`.

## 5. Verify, cheapest check first

1. **Results.** Write tools return `ok`, paths, and per-item errors. Read those before querying again.
2. **Numbers.** Use `get_bounds`, `raycast`, `get_parts_in_region`, `find_path`, or `get_properties names=[…]`. They're exact and cost a few hundred tokens.
3. **Structure.** Use `get_tree` (depth 1–2) or `diff_workspace`.
4. **Pixels.** Frame the shot with `set_camera preset=… target_path=…`, then call `capture_studio_window`. An image at the default width costs roughly 1–1.5k tokens. One well-framed shot per milestone beats several unframed ones. Don't raise `max_width`.

## 6. Screenshots and input

- `capture_studio_window` sees only the Studio window, even when Studio isn't focused. The image is shrunk to `max_width` (default 1280). The result also includes `window: {left, top, width, height}` in screen pixels.
- **Click mapping.** Let `img_w = min(window.width, max_width)` and `s = window.width / img_w`. Then `screen_x = window.left + x·s` and `screen_y = window.top + y·s`. With the default width and a 1920-px window, `s = 1.5`, so a click without scaling misses. Confirm where it landed with the next capture.
- `take_screenshot` with a `region` crops the real screen. It's the cheapest way to read a small HUD area, but Studio must be visible, not covered.
- `screenshot_diff` returns two full-size PNGs, at least twice the cost of one capture. Its delay is in whole seconds (0.5 becomes 0), and it takes both shots itself. It tells you whether something moves on its own, like a platform or a spinner. It can't tell you whether your last action changed anything. For that, capture, act, and capture again.
- `simulate_input` focuses Studio, then sends real OS input.
  - Key names: `A`–`Z`, `Zero`–`Nine`, `Space`, `Enter`/`Return`, `Tab`, `Escape`, `Backspace`, `Delete`, `LeftShift`/`RightShift`, `LeftControl`/`RightControl`, `LeftAlt`/`RightAlt`, `Up`/`Down`/`Left`/`Right`, and `F1`–`F12`. Any other name fails the whole call before anything is sent.
  - The whole sequence must finish within 120 s. Coordinates are absolute screen pixels.
  - Click the game viewport once before keyboard input, so keys don't land in a Studio panel.
- `set_camera` and `select_instance focus` move the Edit-mode camera. In a play test the camera follows the character. Turn it with a right-button `mouse_drag`.

## 7. Edit mode and Play mode

- Build and edit only while no play test is running. A running test doesn't see edits made after it started, and everything the test creates is thrown away when it stops.
- `run_script_in_play_mode` is a whole test in one call:
  - It starts Play (or `run_server`), runs `code` as the body of a function in a server Script, and ends the test.
  - It returns `{success, value, error, logs, errors, duration, isTimeout}`. `return x` becomes `value`, as a string.
  - With `start_play`, players join after the test starts: `local p = Players:GetPlayers()[1] or Players.PlayerAdded:Wait()`. `run_server` has no players.
  - Set `timeout` to what the test needs (default 30 s). While it runs, that Studio answers no other call.
- `start_stop_play start_play` returns at once, and the character appears 1–3 s later.
- Send `stop` exactly once, when you're done. A `stop` sent while nothing is playing is remembered, and it ends the **next** play test about 0.5 s after it starts. If a test ends instantly, or `run_script_in_play_mode` returns `{}`, run it again.
- These tools only work in a running play test: `npc_walk_path`, `humanoid_move`, `profile_play_mode`, `get_player_info`, `set_humanoid`, `teleport_player`, `respawn_player`, `give_tool`, and `fire_remote` for a RemoteEvent. If one says it needs Play mode, or finds no player, while your test is running, the call reached the Edit copy of the plugin:
  1. Run `list_studios`. If the play session shows up as its own studio, pass its id as `studio_target`.
  2. Otherwise, do the check in Luau inside `run_script_in_play_mode`.

  Error text that says "wrap in run_script_in_play_mode" means writing that Luau yourself. Tools can't be called from Luau.

## 8. Sharing a Studio

- A Studio runs calls one at a time. Parallel agents just wait in line.
- `undo`/`redo` act on Studio's shared history, which includes other agents' and the user's edits. Only undo your own last write, and only when nothing else is editing. Otherwise fix forward with `delete_instance` or `set_property`.
- Don't start Play while other agents are editing the same Studio.
- Debug helpers create real instances that get saved with the place. Remove them before you finish:
  - `add_highlight` puts outlines in `Workspace.__MCP_Highlights`. `add_highlight clear:true` removes the whole folder. Prefer it for pointing at things.
  - `add_marker` puts markers in `Workspace.__MCP_Markers`. `clear:true` only empties that folder (and creates it if it's missing), so remove it with `delete_instance Workspace.__MCP_Markers`.
  - `create_beam` also leaves its Attachments behind.
- Asset ids (models, sounds, animations, textures) must come from the user or be checked with `get_asset_info`. Never invent one.
- After `insert_model`, run `find_instances root=<inserted path> class_name="LuaSourceContainer"`. Free models can carry scripts you didn't ask for.

## 9. Gotchas

- `create_part` sets only name, position, size, color, material, and anchored. For `transparency` or `can_collide`, use `create_parts`. For Shape, Orientation, or CastShadow, follow up with `batch_set_property`.
- `align_to` puts `source` flush against the chosen side of `target` **and centers it on the other two axes**. Adjust afterwards if you need a different offset. The source must be a BasePart.
- `get_bounds`, `align_to`, and `drop_to_ground` use the axis-aligned `Size`, so edges of rotated parts come out wrong. Use `run_luau` with CFrame math for those.
- `get_bounds` edges: north = max Z, south = min Z, east = max X, west = min X, top = max Y, bottom = min Y.
- `array_clone`:
  - `linear` adds `count` clones after the source. The source stays, so you get count + 1 objects.
  - `grid` puts the first clone exactly on `origin`. Its default is the source position, so that clone overlaps the source.
  - `radial` rings around `center`, which also defaults to the source position.
  - Keep templates out of the way (for example in `ServerStorage`) and pass `parent` and `origin`/`center`.
- `duplicate_instance` applies `offset` along the clone's own axes. Those match world axes only if the source isn't rotated.
- In Edit mode, `tween_property` and `tween_multi` change the property permanently, and `undo` can't revert them. Runtime animation belongs in scripts.
- `weld_parts`: a `WeldConstraint` keeps the current offset. A `Motor6D` is created with identity C0/C1, so Part1 snaps onto Part0 once unanchored. Fix it with `run_luau`: `C0 = part0.CFrame:Inverse() * part1.CFrame`.
- `diff_workspace` compares paths and classes only, so moves and recolors don't show up. Snapshots live in plugin memory and are lost when the plugin reloads.
- `fire_remote` fires server → client (`FireAllClients`/`FireClient`) or fires a BindableEvent. It can't imitate a client calling `FireServer`.
- `humanoid_move` takes a world-space direction, not a camera-relative one.
- `find_path` and `npc_walk_path` use PathfindingService, which rarely routes across jump gaps. `NoPath` on an obby doesn't prove it's impossible. Check gaps with `get_bounds`: a default character jumps about 7 studs up and about 8 studs across.
- `luau_typecheck` checks syntax only, not `--!strict` types.
- `get_console_output since_seconds` has 1-second granularity. Prefer `clear_console_output` right before a run.

## 10. Errors

| Error | Next step |
|---|---|
| `path not found` / `parent not found` | Use `find_instances` or `validate_path`, and check case and duplicate names. |
| `Unable to assign property …` / `… expected, got table` | That value type isn't converted (§2). Use `run_luau`. |
| `timeout`, or `code: "TIMEOUT"` | Run `get_connection_status`. If Studio is connected, the handler hung (e.g. a `require` in Edit mode). Change the approach rather than resending. |
| `tool not enabled` | The user narrowed `ROBLOX_MCP_TOOLSETS`. Report which tool you need. Don't rebuild it with `run_luau`. |
| `requires Play mode` / no player | See §7. |
| `NO_TARGET`, `AMBIGUOUS_TARGET` (lists `candidates`), `PAIR_TARGET_GONE`, `STUDIO_BUSY`, `STUDIO_LOCKED` | Several Studios or sessions are connected. Run `list_studios`, then `attach_studio` or pass `studio_target`. |
| `NO_BROKER` | The broker connection dropped. Rerun the tool. |
| `unknown key: X` | Use a key name from §6. |
| `compile error` from `run_luau` | Fix the syntax. Run long code through `luau_typecheck` first. |
