# Multi-Studio Sessions (Broker Mode)

In `broker` mode (the default) a single long-lived **broker** owns `127.0.0.1:8765` and routes commands from every Claude Code session to the right Studio window. The first session to start hosts the broker in-process; later sessions connect to it.

A single session + single Studio **auto-pairs** with zero config. Read this only when there are several Studio windows or several sessions.

## Inspect and control pairing

- `studio list` — every studio + session + pairing (`origin:"auto"|"manual"`) + active claims.
- `studio status` — the connection, the plugin version, this session's pairing and claims. In a shared Studio also `you`, `members`, `my_leases`, `play`. Not paired or joined yet: with one live Studio it shows that Studio with `origin: "unpaired"`, its `owner`, `members` and `shared`, and a `hint` (`studio join studio:"<label>"`); with several, `candidates` lists each one's `studio_id`, `label`, `owner` and `members`.
- `studio attach { studio, claim? }` — manual pairing when auto-1:1 doesn't fire (≥2 studios or ≥2 sessions). `studio` is a studioId or studio label. `claim.mode`: `"soft"` (advisory, warns others) or `"exclusive"`.
- `studio detach { studio? }` — drop this session's pairing or membership and release its claim and leases.
- `studio join { studio }` — work in a Studio another session owns, as a member (below). On a Studio with no owner it pairs you.
- `studio name { name }` — set this session's label (≤ 40 characters).
- `studio lease { paths, note? }` / `studio release { paths?, force? }` — reserve or free the subtrees you will change.
- `studio who` — the owner, members, leases, running playtest, queue and the last changes in the Studio.

Each Studio window gets a fresh `studio_id` per plugin load, so two windows on one machine are distinct studios. Each window's **Gaxia RBX Tools** panel (click the island over the viewport) lets the user connect and disconnect the sessions that drive it. The first session connected owns the window; **Connect** on another one adds it beside the owner as a member (the same as that session calling `studio join`), so several can be connected at once and nobody is replaced. Every connected session shows as Connected. **Disconnect** on a session removes that session from the Studio entirely, and keeps it out until the user clicks Connect on it again (its calls there return `PANEL_DISCONNECTED`; `studio join`, `studio attach`, `studio_target` and auto-pair do not bring it back). When the owner leaves and members remain, the member who joined first becomes the owner (`PAIR_GIVEN`). Disconnect means: it is no longer owner or member, and its leases, claim and playtest ownership there are freed.

## Route a single call

Pass `studio_target` on any Studio tool to route that one call (`design` doesn't take it, and `playtest input` acts on the OS and ignores it; `view screenshot`/`view diff` use it to pick the window they capture). The target resolves in this order:
1. an exact `studioId`
2. an exact, case-sensitive label
3. a case-insensitive substring of a label

`studio_target: "all"` fans the call out to every live studio and returns one result per studio, for example `explore overview` across all windows. `script edit` can't fan out (its security check reads one script's text first): give each studio its own call.

Without `studio_target`, a call goes to the studio pinned by `ROBLOX_MCP_TARGET`, then to this session's pairing, then to the Studio it joined, then to the auto 1:1 pair. `studio_target: "all"` refuses playtest start/run/stop and undo/redo (`FANOUT_NOT_ALLOWED`).

| Error | Meaning | Fix |
|---|---|---|
| `NO_TARGET` | Not paired, and auto-pairing is ambiguous. Right after a broker restart it says so (`the broker just restarted…`): your role and leases come back when Studio reconnects (up to 60 s) | `studio list`, then `studio attach`, or the `hint`'s `studio join` when the only Studio has an owner. With the restart hint: wait, then `studio status`; don't attach or join |
| `AMBIGUOUS_TARGET` | The target matched several studios (`candidates` lists them) | Use a studioId or a longer label |
| `UNKNOWN_TARGET` | Nothing matched | `studio list` for the live ids and labels |
| `PAIR_TARGET_GONE` | Your paired Studio closed or stopped polling (`candidates` lists the live ones) | `studio attach` to another one |
| `JOIN_TARGET_GONE` | The Studio you joined closed or stopped polling (`candidates` lists the live ones) | `studio join` one of them |
| `STUDIO_BUSY` | `studio attach` hit a Studio paired to another session | `studio join` it to work alongside the owner (below), or pick another Studio. `studio detach` with a `studio` force-frees one; use it only when the user asks. |
| `STUDIO_LOCKED` | Another session holds an exclusive claim | Wait for the claim's TTL (at most 10 min) or use another Studio |
| `STUDIO_STALE` | That Studio hasn't polled for about 30 s (closed, frozen, or paused in its panel); nothing was sent. A shorter hitch only queues the call, and `playtest stop` is never refused this way | `studio status`; ask the user to check Studio or press **Resume** in the **Gaxia RBX Tools** panel |
| `FANOUT_NOT_ALLOWED` | `studio_target: "all"` with a playtest start/run/stop or undo/redo | Send it to one Studio |
| `QUEUE_TIMEOUT` (`delivered: false`) | It waited in the Studio's queue too long and never reached Studio; `busy_with` names what held the queue | Safe to send again once `studio who` shows the queue moving |
| `TIMEOUT` with `delivered: true` | It reached Studio and may still finish | Check with `studio who` (`in_flight`, `recent`) or `explore` before you retry; never resend blindly. While Studio may still run it, `in_flight` keeps it with `timed_out: true`; `recent` shows its real outcome when it ends, or `outcome unknown` when Studio never answered. |
| `BROKER_TIMEOUT` (`delivered: "unknown"`) | The MCP server stopped waiting for the broker; the command may or may not have run | `studio who` before you retry |
| `NO_BROKER` | The broker connection dropped | `studio who` / `studio status` first; resend only if the change is absent |
| `BROKER_RESTARTED` (`delivered: "unknown"`) | The broker went away after the command was sent; it may or may not have reached Studio | `studio who` / `explore` to check whether the change landed before you retry |
| `BROKER_OUTDATED` | An older gaxia-rbx-tools broker holds the port and has no Shared Studio, so `studio join`/`name`/`lease`/`release`/`who` can't work (`studio status` shows a warning) | Tell the user: close the old sessions or restart Claude Code |

Studio also loads the plugin into a running play test. If a Play-only action reports Edit mode while a test runs, check `studio list` for the play session's studio and pass it as `studio_target`.

`view screenshot` and `view diff` capture the window of the Studio the call targets (`studio_target`, `ROBLOX_MCP_TARGET`, or the pairing), found by the place name in its label; `window_title` in the result names the captured window. A `studio_target` or `ROBLOX_MCP_TARGET` that doesn't resolve fails with the routing errors above. Otherwise, with no single target or no window found for it (an unsaved place, say), they capture the Studio process using the most memory, and `warning` says so (it's absent only for `"all"` and inline mode). `playtest input` doesn't route by studio: it focuses the first Studio window it finds, so with several windows open, close the others before a visual playtest.

## Several sessions in one Studio

Two or more Claude Code sessions can work in the same Studio window. The session paired with it is the **owner**; the others `studio join` it as **members**. Reads are never blocked. A write is refused only when its path is at or under a subtree another session has leased (a delete, move or rename also when it is above one).

**Who is who.** Every session shows as a label and a tag, for example `gaxia-rbx-tools · Otter #a1b2c3`: in `status`, `list`, `who`, notices, errors (`held_by`), Studio's undo history and the plugin panel. The default label is the Claude Code session's title (the name the app or `/rename` shows; the label follows it within about 10 s when it changes). A session with no title yet shows as `<folder> · <Handle>`, the Handle a word picked from your Claude Code session id; `studio name` or `ROBLOX_MCP_SESSION_NAME` replaces it, and a label another live session has gets ` 2`. The tag is the first 6 hex characters of the broker session id and never changes. The id is keyed by `CLAUDE_CODE_SESSION_ID` (Claude Code sets it), so two sessions in one folder are told apart and a resumed session keeps its id; without it, one per working folder. Subagents run through their parent's MCP server: they share its identity, leases and undo steps, so the orchestrator keeps them apart (separate roots, no undo or Play while siblings edit).

**Flow.**
1. `studio status`. When it shows `members` or `shared: true`, or `origin: "unpaired"` with an `owner` and a join `hint`, or `studio attach` returns `STUDIO_BUSY`, follow these steps. Not in that Studio yet: `studio join studio=<label or id>`.
2. `studio name name=<your task>` (for example `HUD UI`), so the others and the user can tell you apart.
3. `studio who`: owner, members, leases (`held_by`, `note`, `idle_ms`), the running playtest, queue and the last 10 changes.
4. `studio lease paths=[…] note=<what you are doing>` on the roots you will change, as narrow as your work: `StarterGui.HUD`, not `StarterGui`. All or nothing; at most 32. A lease lasts 10 minutes without a write under it (`ROBLOX_MCP_LEASE_IDLE_MS`); a write under it or leasing it again refreshes it.
5. Work. A write outside your leases goes through with the notice `UNLEASED_WRITE`: lease that root. `script run` code can change anything; in a shared Studio its result lists the others' leases as `FOREIGN_LEASES`: keep your code out of them.
6. `studio release` (no `paths` = all of yours) when done; `studio detach` leaves the Studio.

**Notices.** Results in a shared Studio carry `broker_notice`: what other sessions changed since your last call, `PLAYTEST_RUNNING`, `UNLEASED_WRITE`, `FOREIGN_LEASES`, `TARGETING_SHARED_STUDIO`. The next result after an event carries `notices`: `MEMBER_JOINED`, `MEMBER_LEFT`, `PAIR_TAKEN` (names the new owner as `label #tag` and how: `studio attach`, so you are a member now; or an auto-pair while you were not responding, so you left that Studio), `PAIR_GIVEN` (the user connected you in the Studio's panel: as its owner, or as a member beside the owner it names; or the owner left and you, the first member, own it now), `PAIR_FREED`, `STUDIO_GONE`, `LEASE_REVOKED`, `LEASE_BROKEN`, `BROKER_RESTARTED`, `LEASE_LOST`. Read both. When one names a path you are working in, run `studio who` and read it again before your next write there. After `LEASE_LOST`, `LEASE_REVOKED` or `LEASE_BROKEN`, lease again before you write. `studio who` lists in `recent` another session's command whose outcome is unknown (it timed out and Studio never answered): check the path it names before you build on it.

**Broker restarts.** When the session hosting the broker exits, another session hosts a new one. Your MCP server then restores your label, the Studio you own (as its owner again), the Studio you joined and your leases by itself; while that Studio hasn't reconnected yet it keeps retrying for up to 60 s. The owner gets its Studio back as owner even when a member reconnects first, and undo protection carries over. `BROKER_RESTARTED` arrives as soon as the restore starts (`restoring: …; waiting for Studio to reconnect`); until it ends, `NO_TARGET`, `UNKNOWN_TARGET`, `STUDIO_STALE` and `JOIN_TARGET_GONE` carry a restart hint: wait, don't attach or join. A later `BROKER_RESTARTED` lists what it restored, and `LEASE_LOST` (or `BROKER_RESTARTED` naming what it could not restore) means part of it failed: `studio who`, then join or lease again. Playtest ownership is not restored.

**Rules.**
- Start a playtest only when `studio who` shows no `play`. Only the session that started a test can stop it, start another, or act on it: `playtest move`, `give_tool`, `fire_remote` and `console clear:true` (`PLAYTEST_OWNED`). Others may read it (`playtest player`, `console`). Others' edits during a test go to the Edit place, and the test doesn't see them.
- Only one session drives `playtest input` and screenshots at a time: the one running the test. They act on the OS window and focus, so leases don't cover them.
- Never undo or redo another session's steps. In a shared Studio `instance undo`/`redo` stop at the first step that isn't yours (`UNDO_NOT_YOURS`). Fix forward with a new write instead.
- Shared by everyone in the Studio: deep snapshots (give yours a name of its own, for example with your tag; a restore also reverts others' changes under its root), `view clear` (it removes every session's highlights and markers), the camera and the selection.
- `studio release force:true` (another session's lease) and `studio detach studio=…` (kicks the owner) only when the user asks.

| Error | Meaning | Fix |
|---|---|---|
| `LEASED` | The write's path is under another session's lease (`held_by`, `lease_path`, `note`, `idle_ms`); nothing was written | Work elsewhere or wait for it. `studio release force:true` only when the user asks. |
| `LEASE_CONFLICT` | Another session's live lease overlaps one of your paths (`conflicts`); nothing was leased | Lease other or narrower roots, or ask the user |
| `NOT_A_MEMBER` | `studio lease` in a Studio you haven't joined | `studio join`, then lease |
| `PLAYTEST_OWNED` | Another session's test is running (`held_by`, `since`) | Don't start, run, stop or act on tests (`move`, `give_tool`, `fire_remote`, `console clear:true`). Keep editing, or wait until `studio who` shows no `play`. |
| `UNDO_NOT_YOURS` / `REDO_NOT_YOURS` | The next step belongs to someone else (`newest_step`); `undone` counts your steps undone before it | Stop undoing. Fix forward with a new write, or `script revert` for a script. |
| `PANEL_DISCONNECTED` | The user disconnected this session from that Studio in its panel; nothing was sent | Tell the user. Only their Connect on this session in that Studio's panel lets it back in; do not retry or target another way. |
| `RECORDING_BUSY` | A command that timed out still holds an open undo step in this Studio, so your write would have been recorded under its name; nothing was changed | `studio who` to see what is still running, wait for it to finish, then send the write again. |

## Auth

Auth is on by default: the broker auto-mints a machine token into `%LOCALAPPDATA%\Roblox-MCP\broker-token`, and `sync-plugin.ps1` (run by the `gaxia-rbx-tools:setup` skill) bakes it into the Studio plugin. If the plugin gets `401`, re-run setup and reload the plugin in Studio.

## Configuration

These env vars are read when the MCP server starts, so set them in the shell that launches Claude Code:

| Variable | Purpose |
|----------|---------|
| `ROBLOX_MCP_PORT` | Broker port (default `8765`). The Studio plugin must use the same port. |
| `ROBLOX_MCP_TOKEN` | Outer token. Unset → the machine token above. |
| `ROBLOX_MCP_MODE` | `broker` (default, multi-session) or `inline` (single-session, binds 8765, fatal on port conflict) |
| `ROBLOX_MCP_TARGET` | Pin one studio (by id/label) for ALL of this session's calls |
| `ROBLOX_MCP_TOOLSETS` | Expose only some tools: tool names (`studio`, `explore`, `instance`, `build`, `terrain`, `environment`, `script`, `ui`, `animation`, `vfx`, `audio`, `asset`, `mesh`, `playtest`, `view`, `design`, `monetize`) or presets (`core` = studio, explore, instance, script, view, playtest; `world` = + build, terrain, environment, asset, mesh; `art` = + ui, animation, vfx, audio, asset, mesh, design), comma-separated. Default `all`; `studio` is always on. |
| `LUAU_LSP` | A luau-lsp binary for `script typecheck` to use instead of the bundled one (Windows) or a download (macOS, Linux). |
| `ROBLOX_MCP_SESSION_NAME` | Overrides this session's display label (default: the Claude Code session's title, else `<folder> · <Handle>`) |
| `ROBLOX_MCP_SESSION_KIND` | `cloud` marks a session the companion runs for a cloud client; the companion sets it, so don't set it yourself. Such a session doesn't count toward the auto 1:1 pair, joins the only live Studio by itself (only the place it worked in before, if any), and as a Studio's owner makes way for a local session. It never hosts the broker: it only connects, and waits while the companion takes a freed port. Unset = a local session. |
| `ROBLOX_MCP_LEASE_IDLE_MS` | A lease lapses after this long without a write under it (default `600000`, 10 min). Set it in the shell that starts Claude Code: any session may end up hosting the broker, and whichever hosts it applies it. |
| `ROBLOX_MCP_REQUIRE_EXPLICIT_PAIR` | `=1` disables auto-1:1 pairing; sessions must call `studio attach` |
| `ROBLOX_MCP_BROKER_IDLE_MS` | Broker self-exits after this long fully idle (default `90000`) |
| `ROBLOX_MCP_ALLOW_TOKENLESS` | `=1` opts out of the machine-token default |
| `ROBLOX_MCP_ELICIT` | `=0` stops the security check (studio-tools §14) from asking the user in an MCP elicitation dialog; a flagged call then needs the call's `approve` list |
| `ROBLOX_OPEN_CLOUD_API_KEY` / `ROBLOX_OPEN_CLOUD_CREATOR_ID` / `ROBLOX_OPEN_CLOUD_CREATOR_TYPE` | Open Cloud uploads (`asset upload`/`import`, `animation publish`); creator type `User` or `Group`. `monetize` needs only the key, with scopes `developer-product:read`/`write`, `game-pass:read`/`write`, and `universe.place:write` for the experience. `asset search` needs no key, but retries with the key (scope `creator-store-product:read`) if Roblox refuses an anonymous search. On Windows, when the server is started with none of the three, it reads them from the Windows user environment; setting one, even to an empty value, turns that off. |
| `ROBLOX_MCP_REFS_DIR` | Where `design` keeps references and concepts (default `%LOCALAPPDATA%/Roblox-MCP/refs`) |
| `ROBLOX_MCP_FLOW_CLI` | Path of the user's own Google Flow script. When set, `design generate` tries it first, then Codex, then agy (how it is run: README) |
| `OPENAI_API_KEY` / `GEMINI_API_KEY` | For `design generate` with `provider` `openai` or `gemini`, billed per image. Never used by themselves: the default is Flow when it is set up, then the Codex CLI on the user's ChatGPT plan, then agy on their Google plan |
| `ROBLOX_MCP_IMAGE_PROVIDER` | `flow`, `codex`, `agy`, `openai` or `gemini`: the only one `design generate` uses unless a call names another |
| `ROBLOX_MCP_OPENAI_IMAGE_MODEL` / `ROBLOX_MCP_GEMINI_IMAGE_MODEL` | Override the image models (default `gpt-image-2.6-flare` / `gemini-nano-banana-3`) |
| `BLENDER_MCP_PORT` / `BLENDER_MCP_TOKEN` | Blender bridge port (default `8766`) and token |
| `BLENDER_EXE` | The Blender started without a window when a Blender command finds none open (default: the newest under `C:\Program Files\Blender Foundation`) |
| `BLENDER_HEADLESS` | `off` never starts a Blender without a window |

When the companion runs, it holds the broker itself, so the broker settings (`ROBLOX_MCP_REQUIRE_EXPLICIT_PAIR`, `ROBLOX_MCP_ALLOW_TOKENLESS`, `ROBLOX_MCP_LEASE_IDLE_MS`, `ROBLOX_MCP_BROKER_IDLE_MS`) and the `ROBLOX_OPEN_CLOUD_*` values that a cloud session's `asset import` uploads with come from the companion's environment: the Windows user environment it gets at sign-in (System Properties → Environment Variables → User variables, or `setx NAME value`), not the shell or MCP config that starts Claude Code. Restart the companion after changing one (`node companion/install.mjs install` again, or sign out and in). It passes them on to the sessions it runs for cloud clients. The companion holds the Blender bridge the same way, so `BLENDER_EXE` and `BLENDER_HEADLESS` go there too.

`BLENDER_WORKSPACE_DIR` is read by the Blender add-on, not the MCP server, so set it in Blender's environment. It is the root for relative export paths (default `%LOCALAPPDATA%/Roblox-MCP/blender`).

Health probe: `GET http://127.0.0.1:8765/health` returns `{ ok, role:"broker", proto:1, brokerId, features:["shared-studio"] }`. A broker without `"shared-studio"` is an older one: Shared Studio actions return `BROKER_OUTDATED` until it exits.
