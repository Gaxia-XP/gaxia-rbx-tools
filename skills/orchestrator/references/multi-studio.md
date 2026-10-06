# Multi-Studio Sessions (Broker Mode)

In `broker` mode (the default) a single long-lived **broker** owns `127.0.0.1:8765` and routes commands from every Claude Code session to the right Studio window. The first session to start hosts the broker in-process; later sessions connect to it.

A single session + single Studio **auto-pairs** with zero config. Read this only when there are several Studio windows or several sessions.

## Inspect and control pairing

- `studio list` — every studio + session + pairing (`origin:"auto"|"manual"`) + active claims.
- `studio status` — the connection, the plugin version, this session's pairing and claims.
- `studio attach { studio, claim? }` — manual pairing when auto-1:1 doesn't fire (≥2 studios or ≥2 sessions). `studio` is a studioId or studio label. `claim.mode`: `"soft"` (advisory, warns others) or `"exclusive"`.
- `studio detach { studio? }` — drop this session's pairing and release its claim.

Each Studio window gets a fresh `studio_id` per plugin load, so two windows on one machine are distinct studios. Each window's **Roblox MCP** panel (toolbar button) lets the user pick / switch / disconnect which session drives it.

## Route a single call

Pass `studio_target` on any Studio tool to route that one call (`design` doesn't take it, and `playtest input` acts on the OS and ignores it; `view screenshot`/`view diff` use it to pick the window they capture). The target resolves in this order:
1. an exact `studioId`
2. an exact, case-sensitive label
3. a case-insensitive substring of a label

`studio_target: "all"` fans the call out to every live studio and returns one result per studio, for example `explore overview` across all windows. `script edit` can't fan out (its security check reads one script's text first): give each studio its own call.

Without `studio_target`, a call goes to the studio pinned by `ROBLOX_MCP_TARGET`, then to this session's pairing, then to the auto 1:1 pair.

| Error | Meaning | Fix |
|---|---|---|
| `NO_TARGET` | Not paired, and auto-pairing is ambiguous | `studio list`, then `studio attach` |
| `AMBIGUOUS_TARGET` | The target matched several studios (`candidates` lists them) | Use a studioId or a longer label |
| `UNKNOWN_TARGET` | Nothing matched | `studio list` for the live ids and labels |
| `PAIR_TARGET_GONE` | Your paired Studio closed or stopped polling | `studio attach` to another one |
| `STUDIO_BUSY` | `studio attach` hit a Studio paired to another session | Pick another Studio. `studio detach` with a `studio` force-frees one; use it only when the user asks. |
| `STUDIO_LOCKED` | Another session holds an exclusive claim | Wait for the claim's TTL (at most 10 min) or use another Studio |
| `NO_BROKER` | The broker connection dropped | Rerun the tool |

Studio also loads the plugin into a running play test. If a Play-only action reports Edit mode while a test runs, check `studio list` for the play session's studio and pass it as `studio_target`.

`view screenshot` and `view diff` capture the window of the Studio the call targets (`studio_target`, `ROBLOX_MCP_TARGET`, or the pairing), found by the place name in its label; `window_title` in the result names the captured window. A `studio_target` or `ROBLOX_MCP_TARGET` that doesn't resolve fails with the routing errors above. Otherwise, with no single target or no window found for it (an unsaved place, say), they capture the Studio process using the most memory, and `warning` says so (it's absent only for `"all"` and inline mode). `playtest input` doesn't route by studio: it focuses the first Studio window it finds, so with several windows open, close the others before a visual playtest.

## Auth

Auth is on by default: the broker auto-mints a machine token into `%LOCALAPPDATA%\Roblox-MCP\broker-token`, and `sync-plugin.ps1` (run by the `roblox-mcp:setup` skill) bakes it into the Studio plugin. If the plugin gets `401`, re-run setup and reload the plugin in Studio.

## Configuration

These env vars are read when the MCP server starts, so set them in the shell that launches Claude Code:

| Variable | Purpose |
|----------|---------|
| `ROBLOX_MCP_PORT` | Broker port (default `8765`). The Studio plugin must use the same port. |
| `ROBLOX_MCP_TOKEN` | Outer token. Unset → the machine token above. |
| `ROBLOX_MCP_MODE` | `broker` (default, multi-session) or `inline` (single-session, binds 8765, fatal on port conflict) |
| `ROBLOX_MCP_TARGET` | Pin one studio (by id/label) for ALL of this session's calls |
| `ROBLOX_MCP_TOOLSETS` | Expose only some tools: tool names (`studio`, `explore`, `instance`, `build`, `terrain`, `environment`, `script`, `ui`, `animation`, `vfx`, `audio`, `asset`, `mesh`, `playtest`, `view`, `design`, `monetize`) or presets (`core` = studio, explore, instance, script, view, playtest; `world` = + build, terrain, environment, asset, mesh; `art` = + ui, animation, vfx, audio, asset, mesh, design), comma-separated. Default `all`; `studio` is always on. |
| `ROBLOX_MCP_SESSION_NAME` | Overrides this session's display label |
| `ROBLOX_MCP_REQUIRE_EXPLICIT_PAIR` | `=1` disables auto-1:1 pairing; sessions must call `studio attach` |
| `ROBLOX_MCP_BROKER_IDLE_MS` | Broker self-exits after this long fully idle (default `90000`) |
| `ROBLOX_MCP_ALLOW_TOKENLESS` | `=1` opts out of the machine-token default |
| `ROBLOX_MCP_ELICIT` | `=0` stops the security check (studio-tools §14) from asking the user in an MCP elicitation dialog; a flagged call then needs the call's `approve` list |
| `ROBLOX_OPEN_CLOUD_API_KEY` / `ROBLOX_OPEN_CLOUD_CREATOR_ID` / `ROBLOX_OPEN_CLOUD_CREATOR_TYPE` | Open Cloud uploads (`asset upload`/`import`, `animation publish`); creator type `User` or `Group`. `monetize` needs only the key, with scopes `developer-product:read`/`write`, `game-pass:read`/`write`, and `universe.place:write` for the experience. `asset search` needs no key, but retries with the key (scope `creator-store-product:read`) if Roblox refuses an anonymous search |
| `ROBLOX_MCP_REFS_DIR` | Where `design` keeps references and concepts (default `%LOCALAPPDATA%/Roblox-MCP/refs`) |
| `OPENAI_API_KEY` / `GEMINI_API_KEY` | Enable `design generate` (either one) |
| `ROBLOX_MCP_IMAGE_PROVIDER` | `openai` or `gemini` when both keys are set |
| `ROBLOX_MCP_OPENAI_IMAGE_MODEL` / `ROBLOX_MCP_GEMINI_IMAGE_MODEL` | Override the image models (default `gpt-image-1` / `gemini-2.5-flash-image`) |
| `BLENDER_MCP_PORT` / `BLENDER_MCP_TOKEN` | Blender bridge port (default `8766`) and token |

`BLENDER_WORKSPACE_DIR` is read by the Blender add-on, not the MCP server, so set it in Blender's environment. It is the root for relative export paths (default `%LOCALAPPDATA%/Roblox-MCP/blender`).

Health probe: `GET http://127.0.0.1:8765/health` returns `{ ok, role:"broker", proto:1, brokerId }`.
