---
name: studio-tools
description: How to drive Roblox Studio through the roblox-mcp tools correctly and cheaply. Covers the 15 tools and their actions, path and value formats, the cheapest action per question, batching writes, checking numbers before screenshots, play-mode rules, gotchas, and what to do about each error. The roblox-* subagents preload it. Load it before calling roblox-mcp Studio tools yourself.
user-invocable: false
---

# Studio Tools Playbook

Facts about how the `roblox` MCP tools behave, read from the server and Studio plugin source. Following them avoids failed calls, wasted round-trips, and context bloat.

Studio runs calls one at a time, and every result lands in your context. Ask the cheapest question, batch writes into one call, and read what a result already tells you before asking again.

## 1. The tools

Each tool is one discipline; `action` picks the operation. A call missing a parameter is refused before it reaches Studio, and the error names what's missing.

| Tool | Actions |
|---|---|
| `studio` | `status`, `list`, `attach`, `detach` (connection only; never changes the place) |
| `explore` (read-only) | `overview`, `tree`, `inspect`, `find`, `selection`, `read_script`, `grep`, `raycast`, `region`, `pathfind`, `snapshot`, `diff` |
| `instance` | `create`, `set`, `delete`, `clone`, `undo`, `redo` |
| `build` | `align`, `drop`, `pivot`, `group`, `csg`, `weld`, `collision`, `voxels`, `scatter` |
| `terrain` | `fill`, `replace`, `clear`, `generate` |
| `environment` | `apply` (presets + overrides), `inspect` |
| `script` | `write`, `edit`, `check`, `run` |
| `ui` | `build`, `style`, `theme`, `lint`, `inspect` |
| `animation` | `rig`, `joints`, `create`, `preview`, `stop`, `info`, `publish` |
| `vfx` | `create`, `emit`, `presets` |
| `audio` | `preview`, `create`, `inspect`, `stop` |
| `asset` | `search` (the Creator Store), `info`, `insert`, `upload`, `import` |
| `playtest` | `start`, `stop`, `run`, `console`, `input`, `player`, `move`, `walk`, `npc`, `give_tool`, `fire_remote`, `profile` |
| `view` | `screenshot`, `diff`, `camera`, `select`, `highlight`, `marker`, `clear` |
| `design` (local) | `fetch`, `generate`, `sketch`, `list`, `show` |

## 2. Paths

- Dotted from the DataModel: `Workspace.Map.Floor` (a leading `game.` is optional). The first segment can be any service.
- Each segment is an exact, case-sensitive `FindFirstChild`, and the first match wins. Duplicate sibling names make the later ones unreachable: give every instance you'll address a unique name.
- A name that contains a dot goes in brackets: `Workspace["v1.2"].Door`.
- Tools return full paths. Reuse them verbatim.

## 3. Values

Every property value is converted to the property's real type, so JSON works everywhere (`instance create/set`, `ui build` props, `ui style` rules and tokens, `vfx`/`audio`/`environment` overrides):

| Type | Write |
|---|---|
| Vector3 | `[x, y, z]` (one number = all three) |
| Color3 | `"#RRGGBB"`, `[r, g, b]` in 0–1, or 0–255 if any part is > 1, or a basic name (`"red"`) |
| UDim2 | `[xScale, xOffset, yScale, yOffset]`, `{scale: [x, y]}`, or `{offset: [x, y]}` |
| UDim | `[scale, offset]`, or a number of pixels |
| Vector2 | `[x, y]` |
| CFrame | `[x, y, z]` or `{position: [x,y,z], rotation: [rx,ry,rz]}` (degrees, same order as Orientation) or `{position, look_at}` |
| NumberRange | `n` or `[min, max]` |
| NumberSequence | `n`, `[start, end]`, or `[[time, value], …]` (ends at 0 and 1 are filled in) |
| ColorSequence | a color, `[c1, c2, …]` (spread evenly), or `[[time, color], …]` |
| Enum | the item name, case-insensitive (`"Neon"`, `"smoothplastic"`) |
| Font | an `Enum.Font` name or `{family, weight, style}` |
| Instance reference | a path; inside `instance create`, the name of a part in the same tree (`PrimaryPart: "Body"`); `""` clears it |
| Asset property (`Image`, `SoundId`, `MeshId`, `TextureID`, `AnimationId`, …) | a bare number id becomes `rbxassetid://id` |

- On a **Model**, `Position`, `Orientation`, `CFrame`, and `Scale` move or scale the whole model. Any Part or Model also takes `Pivot`.
- Properties apply in a safe order: `Shape` and `Size` first, placement last.
- **Attributes**: numbers, strings, and booleans as-is; anything else as `{type, value}`, e.g. `{type: "Color3", value: "#ff8800"}` or `{type: "Vector3", value: [0, 5, 0]}`. Remove with `remove_attributes: ["Name"]`.
- A write reports each failure in `errors` (`"Door.Size: can't convert …"`) and applies the rest. Nothing fails silently.

## 4. Read with the cheapest action

| Question | Use | Instead of |
|---|---|---|
| What's in this place? | `explore overview` | a deep `tree` of `game` |
| What's under X? | `explore tree path=X depth=1` or `2` (repeated leaves collapse to `Name x40`) | `depth=6` |
| Where are things named / classed / tagged / attributed Y? | `explore find` with the narrowest `root` | walking trees |
| Details of a few instances | `explore inspect paths=[…]` (key properties, non-default extras, attributes, tags, bounds, children) | several reads |
| Specific properties | `explore inspect properties=[…]` | the default set |
| Size, edges, gaps | the `bounds` from `inspect` (true extent, rotation-aware) | Position ± Size/2 by hand |
| What's under or near a point | `explore raycast` / `explore region` | a screenshot |
| Can a character walk from A to B? | `explore pathfind` (Edit mode) | a playtest |
| Where in the code is Z? | `explore grep` | reading every script |
| Part of a long script | `explore read_script` with `offset`/`limit` | whole-file reads |
| Errors after a run | `playtest console channels=["Error","Warning"] lines=20` (+ `pattern`) | 50 unfiltered lines |
| What changed? | `explore snapshot` before, `explore diff` after (added/removed only) | before/after trees |

`find` stops at `max_results` (50); `truncated: true` means narrow the query. Send independent reads together in one message.

## 5. Batch the writes

| Job | Use |
|---|---|
| A model with parts, welds, attributes, tags | one `instance create` with nested `children` |
| Many different edits | one `instance set` with many items (each item can target `paths: [...]`) |
| Repeats in a line, grid, or circle | `instance clone pattern=linear|grid|radial` |
| Pixel art, voxel sprites | `build voxels` (equal neighbors merge into one part) |
| Trees, rocks, props over terrain | `build scatter` |
| Several scripts | `script write items=[…]` |
| A whole screen of UI | one `ui style` with every rule, then one `ui build mode="structure" tree=…` |
| Changes to that screen | the same `ui build` with `merge: true` (matches children by name) |
| An existing GUI with its look on the instances | `ui export` (read the sheet it proposes), then `ui export apply=true` |
| Anything the tools can't express | one `script run` with the loop inside |

Every write is one undo step.

## 6. Verify, cheapest check first

1. **Results.** Writes return paths, counts, and per-item `errors`/`warnings`. Read them first.
2. **Numbers.** `inspect` bounds, `raycast`, `region`, `pathfind`, `ui lint` (`screens=["all"]`: phone to VR sizes), `ui inspect` (absolute pixel layout). Exact and cheap.
3. **Structure.** `explore tree` (depth 1–2) or `explore diff`.
4. **Pixels.** Frame with `view camera preset=… target=…` (fits the target automatically), then `view screenshot`. About 1–1.5k tokens per image; one well-framed shot per milestone. `front` looks at a model's front (the −Z side, where characters face); `isometric` is front-right from above.

## 7. Screenshots and input

- `view screenshot` (source studio) captures only the window of the Studio the call targets, even unfocused; `window_title` names it, and `warning` says when that window wasn't found and another was captured. The result includes `window {left, top, width, height}` and `scale`: **screen_x = window.left + x·scale, screen_y = window.top + y·scale**. Clicking image pixels without scaling misses.
- `source: "screen"` with a `region` crops the real screen (Studio must be visible) — the cheapest way to read one HUD label.
- `view diff` shows whether something moves on its own (a spinner, a patrol). It can't show the effect of your last action: for that, screenshot, act, screenshot.
- `playtest input` sends real OS keys and mouse (Windows). Keys: `A`–`Z`, `Zero`–`Nine`, `Space`, `Enter`, `Tab`, `Escape`, `Backspace`, `Delete`, `Left/Right` + `Shift/Control/Alt`, `Up/Down/Left/Right`, `F1`–`F12`. Max 120 s. Click the game viewport once before keys so they don't land in a panel. Right-drag turns the play camera.

## 8. Edit mode and Play mode

- Build and edit only while no test runs. A running test doesn't see later edits, and everything it creates is discarded.
- `playtest run` is a whole test in one call: starts Play, runs `code` as a server function body, stops, returns `{success, value, error, logs, errors}`. Players join after the start: `local p = Players:GetPlayers()[1] or Players.PlayerAdded:Wait()`. Set `timeout` to what the test needs; Studio answers nothing else meanwhile.
- `playtest start` returns at once; the character appears 1–3 s later. Send `playtest stop` exactly once. A stop sent with nothing playing ends the **next** test early.
- `playtest walk` is the opposite: call it in Edit mode. It starts its own Run session with an R15 NPC and errors while a test is running.
- `player`, `move`, `give_tool`, `fire_remote`, and `profile` need a running test. If one reports Edit mode while a test runs, the call reached the Edit copy of the plugin: pass the play session's studio (from `studio list`) as `studio_target`, or do the check inside `playtest run`.
- `script run` executes in **Edit** mode. Code that never yields wedges Studio; `require`s of DataStore/MemoryStore/HTTP modules hang. Test those with `playtest run`.

## 9. Sharing a Studio

- Calls queue per Studio; parallel agents wait in line.
- `instance undo/redo` step Studio's shared history, including other agents' and the user's edits. Only undo your own last write, and only when nothing else is editing. Otherwise fix forward.
- Don't start Play while other agents edit the same Studio.
- `view highlight` and `view marker` are debug-only (never saved with the place). `view clear` removes them; do it before you report done.
- Asset ids (models, sounds, images, animations) come from the user, `asset search` (the Creator Store), or an upload, and are checked with `asset info` or `audio preview`. Never invent one.
- `asset search` shows only free assets by verified creators unless you ask otherwise; a paid asset can't be inserted until the user buys it.
- `asset insert` takes the user's own assets and any free Creator Store model, mesh part, or decal. It lands where it was saved (move it with `build pivot`/`drop`) and lists every script inside. Its `flags` match about ten known risky patterns, so an unflagged script isn't a safe one. Put store assets through the `asset-vetting` skill's gates before any playtest.

## 10. Gotchas

- `build align` puts `source` flush against a side of `target`, centered on the other two axes unless you pass `keep`. Works for Parts and Models, rotated or not.
- `instance clone` grid: the source is the first cell unless you pass `origin`. Radial rings go around `center` (default: the source). Keep templates in `ServerStorage` and pass `parent`.
- `build csg` takes Parts and Unions only (not MeshParts). The union replaces the inputs unless `keep: ["originals"]`.
- `build weld` Motor6D joints keep the current placement (C0 is computed). WeldConstraints need unanchored parts to matter.
- `build scatter` raycasts down from `max.y` to `min.y`: the y range must span the ground.
- `terrain generate` over large areas takes a while (widened columns keep it under a few minutes).
- `explore diff` compares paths and classes only; moves and recolors don't show. Snapshots live in plugin memory.
- `playtest fire_remote` fires server → client (or a BindableEvent). It can't imitate a client's `FireServer`.
- `playtest move` takes a world-space direction.
- `explore pathfind` and `playtest walk` rarely route across jump gaps. `NoPath` on an obby isn't proof. A default character jumps ~7 studs up and ~8 across.
- `script check` catches syntax errors and a few deprecated patterns, not `--!strict` type errors.
- `playtest console since_seconds` has 1-second granularity; prefer `console clear:true` right before a run.
- Burst VFX presets show nothing until emitted (`vfx emit`).

## 11. Errors

| Error | Next step |
|---|---|
| `… missing \`x\`` / `unknown action` | The call was refused before Studio; the message lists what's needed or the valid actions. |
| `path not found` / `not found: …` | `explore find`; check case and duplicate names. |
| `X.Prop: can't convert …` / `no property` | Fix the value per §3, or check the property name with `explore inspect properties=[…]`. |
| `timeout` / `code: "TIMEOUT"` | `studio status`. If Studio is connected, the handler hung (often a `require` in Edit mode): change the approach, don't resend. |
| `unknown command: …` + hint | The Studio plugin is older than the server. Run `roblox-mcp:setup` to reinstall it, then reload the plugin. |
| `tool not enabled` | The user narrowed `ROBLOX_MCP_TOOLSETS`. Report the tool you need; don't rebuild it with `script run`. |
| needs Play mode / no player | §8. |
| `NO_TARGET`, `AMBIGUOUS_TARGET`, `PAIR_TARGET_GONE`, `STUDIO_BUSY`, `STUDIO_LOCKED` | Several Studios or sessions: `studio list`, then `studio attach` or pass `studio_target`. |
| `NO_BROKER` | The broker connection dropped. Retry the call. |
| `compile error` from `script run` | Fix the syntax; `script check` first for long code. |
