# Shared Studio: several AI sessions in one Studio window

Date: 2026-11-09. Status: design for implementation (branch `feat/multi-session-studio`), revised after three critics (code fit, races, AI usability).
Supersedes the "v2 deferred" notes on N:1 pairing in `2026-06-24-roblox-mcp-multisession-broker-design.md` §13–§14 and `2026-06-26-roblox-mcp-plugin-session-picker-design.md` §10.

## 1. Goal

Two or more Claude Code sessions (top-level sessions, each with its own MCP server process and broker session id) can work in the **same Studio window** at the same time without silently undoing, overwriting or derailing each other; each one can tell the sessions apart and see what the others are doing.

Non-goals (v1): inline mode (single session by definition); coordinating subagents of one session against each other (they share one session; the orchestrator splits their work); cross-process locks for OS input (`playtest input`) and screenshots (documented as a rule); snapshot namespacing (documented as a rule); persistence of shared state across a broker restart beyond what §6.3 replays.

## 2. Decisions (defaults chosen without the owner; easy to change)

| # | Question | v1 decision |
|---|---|---|
| D1 | Coordination unit | The broker session (one Claude Code session). |
| D2 | Join policy | Free join. The pairing (owner) is unchanged; joiners are *members*. `join` on a studio with no owner makes you the owner. The panel still pairs/steals the owner slot. |
| D3 | Granularity | **Leases on instance subtrees.** Reads are never blocked. A write is blocked only when its target path is at/under another session's live lease (destructive writes also when it is an ancestor). Leases expire after 10 min unused. |
| D4 | Playtest | The broker records who started a test and keeps it in sync with the plugin. Another session's start/run/stop is refused (`PLAYTEST_OWNED`); others' writes during a test pass with a notice. |
| D5 | Undo/redo | When the studio is *shared*, the plugin undoes/redoes only steps recorded by the caller (`UNDO_NOT_YOURS`). Solo use is unchanged. |
| D6 | Timeouts | The per-call timeout counts from **delivery** to the plugin; queue wait has its own budget. Every timeout says whether the command reached Studio. The front end never says "rerun" for a command that may still run. |
| D7 | Fairness | The studio queue delivers round-robin across sessions (order within one session kept). |
| D8 | Awareness | In a shared studio, every tool result carries a short `broker_notice` of what *other* sessions changed since your last call. |
| D9 | Compatibility | Additive. Old plugin: ignores `session`, sends no play header (broker falls back to a time backstop). Old front end: gets gate, fairness and notices from the broker. No version bump here (release decides). |

## 2a. Session identity (owner request 2026-11-09: "แยกออกด้วยว่าอันไหนเป็นของ session ไหน")

Today the broker session id is persisted **per working folder** (`loadOrMintSessionId(cwd)`, `broker-client.mjs:77`) and the label is the full `cwd` (`:243`), so two sessions in one folder look identical.

1. **Id**: when `CLAUDE_CODE_SESSION_ID` is set (Claude Code sets it for the processes it spawns; unique per Claude session, stable across resume), key the persisted file by it (`session-cs-<sha256(id).16>.json`). Otherwise keep the per-cwd file. The 409 `suggested` path stays as a fallback.
2. **Tag**: `tag` = first 6 hex chars of the broker session id (dashes removed). Unique in practice; the registry re-mints the session id on the 1-in-16M tag collision among live sessions.
3. **Default label**: the Claude Code session's title when it has one: the last `custom-title` line in the tail of its transcript (`<config>/projects/*/<CLAUDE_CODE_SESSION_ID>.jsonl`), re-read on each heartbeat, which renames the session when the title changed and `studio name` has not been used. Otherwise `"<folder basename> · <Handle>"`; Handle = a word from a fixed list of 64 short ASCII nouns, chosen by hashing `CLAUDE_CODE_SESSION_ID` (fallback: the broker id). Example `roblox-mcp · Otter`. `ROBLOX_MCP_SESSION_NAME` overrides.
4. **Uniqueness**: the registry keeps live labels unique: on register/rename, a label taken by another live session gets ` 2`, ` 3`, …; the response returns the final label.
5. **Rename**: `studio name { name }` → `POST /session/rename {session_id, label}` (cleaned, ≤ 40 chars, cut keeping the start). Agents name themselves after their task when they share a Studio.
6. **Display**: everywhere a session appears, show `label` and `tag` (`"HUD UI #a1b2c3"`): status, list, who, activity, notices, errors (`held_by`), undo step prefix, the plugin dock panel (picker rows, members, activity rows). Everything keyed internally by session id, never by label.

## 3. Broker model (`server/lib/registry.mjs`)

Additions (nothing removed):

```
studio.members : Map<sessionId, { sessionId, joinedAt, origin: "join"|"demoted" }>  // excludes the owner
studio.leases  : Map<leaseId, { leaseId, sessionId, path, segs, note, acquiredAt, lastUsedAt }>
studio.play    : null | { sessionId|null, kind: "start"|"run", since, prev? }   // sessionId null = test seen running, owner unknown
studio.lastSharedAt : number   // last time ≥2 live sessions were owner/members
session.joinedStudioId : string|null
session.tag : string
session.notices : Array<{ t, code, message }>   // cap 20 (oldest dropped)
session.cursor : Map<studioId, journalSeq>       // D8 read cursor
```

`isShared(studio, t)` = owner + live members ≥ 2, or `t - lastSharedAt < 10 min`.

### 3.1 Roles and transitions

One helper `endRole(sessionId, studioId, reason)` used by every transition, so nothing dangles:

- `join(sessionId, target)`: resolves like `pair`. If the studio has no owner → behaves as `pair` (role owner). Else: if the caller is paired to a **different** studio, dissolve that pair (full leave there; returns `detached_from`); leave any previous joined studio; add to `members`; set `joinedStudioId`. Joining the studio you own → `{ok, role:"owner"}`. Returns `{ ok, studio_id, label, role, you:{label,tag}, owner:{label,tag}|null, members:[…] }`. Notice `MEMBER_JOINED` to the others.
- **Full leave** (self `detach`, `/fe/deregister`, pairing a different studio, `join` elsewhere): release the caller's leases on that studio, clear `play` it holds, release its claim, remove membership/pair, notice `MEMBER_LEFT` to the others.
- **Panel pick** (`pairStudioToSession`) connects and never replaces: with no owner the picked session becomes the owner; with an owner it is added as a member (as `join`). Either way it gets `PAIR_GIVEN`. To switch, the user disconnects the old session. **Attach** by a session to a studio whose owner is not live demotes that owner to member (`origin:"demoted"`, keeps leases and play) with `PAIR_TAKEN`. The new owner is removed from `members`. (Revised twice: the final review made a panel pick a hand-over, because demoting left a solo user in shared mode; the owner then asked for the panel to connect several sessions at once, so a pick now adds a member and the row's Disconnect is how one leaves.)
- **Panel disconnect** (`unpairStudio`, `POST /studio/pair {session_id, leave:true}`): full leave of that session, owner or member (`PAIR_FREED`); `{session_id:null}` still means the owner. The session goes into the studio's `blocked` set: `pair`, `join`, an explicit `studio_target` and auto-pair return `PANEL_DISCONNECTED` (or skip it) until a panel pick clears it; a session drop clears it too.
- **Owner leaves, members remain** (panel disconnect, self `detach`, moving to another studio, session drop): the live member who joined first becomes the owner (`pairs` origin `"promoted"`, `PAIR_GIVEN`). Not on a takeover (`attach` over a non-live owner, auto-pair) or a force free.
- **Force free** (`detach {studio}` = `detachStudio`): unchanged semantics (owner kicked) plus: that studio's leases and play cleared, all members get `PAIR_FREED`.
- **Studio drop** (tick) and **reassign** (`maybeReassign`): members/owner get `STUDIO_GONE {label}`; `joinedStudioId` cleared; leases/play/journal removed. broker-core `sweep` deletes per-studio maps (cmdQueues, ctrlQueues, recentConns, reassignAt, journal) for dropped ids.
- **Session drop** (tick): full leave everywhere (fixes the leaked-claim bug).
- `resolveTarget`: explicit > pair > **joined** (`via:"join"`; missing record → `JOIN_TARGET_GONE` with candidates) > auto > `NO_TARGET`.
- `NO_TARGET` lists live studios with `owner` and `members`; when exactly one live studio has an owner, `hint: 'studio join studio:"<label>"'`. `STUDIO_BUSY` hint: `use studio join to work in it alongside the owner`. Fix the stale `attach_studio` wording.
- Explicit `studio_target` to a shared studio you're not part of → `broker_notice` `TARGETING_SHARED_STUDIO` (uses the dormant `warnIfOwnedByOther`). Not an error.

### 3.2 Leases

- **Paths**: one exported `splitPath(p)`: strip a leading `game.` case-insensitively (also `Game.`), split on `.` honouring the `["a.b"]` bracket form used by `actions.mjs`/`script-hashes.mjs`; `"game"`/`""` → `[]` (whole place). Segments compare case-sensitively.
- **Write rule**: write path W is blocked by lease L iff L.segs is a prefix of W.segs, the holder ≠ caller, and the lease is *live*. **Destructive** writes are also blocked when W.segs is a prefix of L.segs.
- **Live lease** = holder session live (not stale) **and** `t - lastUsedAt < LEASE_IDLE_MS` (default 600 000, env `ROBLOX_MCP_LEASE_IDLE_MS`). `lastUsedAt` is refreshed when the holder re-leases it or sends a write whose path is under it.
- **Acquire** `acquireLeases(sessionId, studioId, paths[], note)`: caller must be owner or member (`NOT_A_MEMBER`, hint `studio join`). All-or-nothing. Conflict when another session's *live* lease M has M-prefix-of-N or N-prefix-of-M → `LEASE_CONFLICT {conflicts:[{path, held_by:{label,tag}, lease_path, note, idle_ms}]}`. An overlapping lease that is **not live** is revoked (deleted, holder gets `LEASE_REVOKED`). Own path → refresh. Max 32 per session per studio (`LEASE_LIMIT`).
- **Release** `releaseLeases(sessionId, studioId, paths?, force)`: no paths = all of yours. `force:true` releases another session's lease on those exact paths (tool description: only when the user asks); holder gets `LEASE_BROKEN`.
- The legacy `claim` stays; `actions.mjs` maps `claim.ttl_ms` → `ttlMs` (bug fix).

### 3.3 The gate

`gate(sessionId, studioId, type, payload, t)` runs in `/session/submit` for normal **and** `control:true` submissions and inside `fanoutSubmit`. It first runs the existing `enqueueGate`. It uses `classify(type, payload)` from `server/lib/effects.mjs` (§3.4):

- `read` → pass.
- Studio not polled for `STUDIO_STALE_GATE_MS` (30 s, longer than a long-poll gap plus a short Studio hitch) and nothing delivered in flight → `STUDIO_STALE` immediately, reads included. Control submissions (`playtest stop`) are never refused this way. A command enqueued while the studio has not polled for `PLUGIN_STALE_MS` gets no 120 s queue grace.
- `write`/`undo` → for each path: blocked by a live foreign lease → `LEASED {path, held_by:{label,tag}, lease_path, note, idle_ms, hint:"work elsewhere, or ask the user to free it (studio release force:true)"}`. A live foreign whole-place lease blocks every write. On pass: refresh the caller's own covering leases; in a shared studio, a write not covered by any lease of yours adds notice `UNLEASED_WRITE` (once per top-level segment pair per session); `run_luau`-style code (`paths:[]`, `code:true`) in a shared studio adds `FOREIGN_LEASES: [paths]`.
- `play_start`/`play_run` → `PLAYTEST_OWNED {held_by, since}` when `play.sessionId` is another live session. Else, only when `play` is null, set `play = {sessionId, kind, since, prev:null}`. If the command ends in `QUEUE_TIMEOUT`, an error result, or a result whose text starts with `Already in play mode` → restore `play` to `prev`. `play_run` result arrives → clear (unless a poll says a test still runs). Delivered `TIMEOUT` → keep; poll reconciliation clears.
- `play_stop` → `PLAYTEST_OWNED` when another live session holds `play`. Passing and caller holds it (or `play.sessionId` null) → clear `play` at enqueue (control commands have no result).
- During a test held by P, a `write` from another session passes with notice `PLAYTEST_RUNNING` ("<label #tag> is running a playtest; this edit went to the Edit place").
- `play_act` (commands that act on a running test: `give_tool`, `fire_remote`, `humanoid_move`, console `clear:true`) → `PLAYTEST_OWNED` when another live session holds `play`; otherwise passes with no lease check.
- `target:"all"` with `play_start`/`play_stop`/`play_run` or `undo` → `FANOUT_NOT_ALLOWED`.
- **Play reconciliation**: the plugin sends `x-studio-play: 0|1` on command polls (1 when `playTestsStartedHere > 0` or a test is detectably running). Poll with `1` and `play` null → `play = {sessionId:null, kind:"start", since:t}` (user started it). Poll with `0` more than 3 s after `play.since` → clear. With no header ever seen from that studio (old plugin), a 15-minute backstop from `since` applies.

Gate notes go to the result as `broker_notice` (array of strings), added only when the result is a plain object without that key.

### 3.4 `server/lib/effects.mjs` (pure)

`classify(type, payload) -> { effect: "read"|"write"|"play_start"|"play_stop"|"play_run"|"undo", paths: string[], destructive: boolean, code: boolean }`.

- A table keyed by **plugin handler name** with an explicit effect and an **extractor function** for paths. Coverage test: parse every `handlers.<name> =` in `plugin/RobloxMCP.lua` plus internal names (`__stop_play`, …) and require an explicit entry for each (no defaults for known handlers). Unknown names at runtime: `write`, generic extractor.
- Extractors walk `items[]` (`path`, `parent`, `parent`+`name`), top-level `path`/`paths`/`parent`(+`name`)/`root`/`source`/`target`/`model`, `tree.name` under `parent` (ui build). Creates/replaces use `parent.name` when the name is known, else `parent`.
- Fixed roots: `terrain_*` → `Workspace.Terrain`; `environment_*`/lighting → `Lighting`.
- Destructive: delete/destroy, `instance_set` whose properties include `Name` or `Parent` (and `Parent` value is a second write path), move/reparent, snapshot restore, terrain clear, ui build `replace:true`, clear-children ops. A destructive command with no extractable path → `paths:["game"]`-equivalent root (`Workspace` for workspace-only ops).
- `start_stop_play` → `play_stop` if `mode:"stop"` else `play_start`; `__stop_play` → `play_stop`; `run_script_in_play_mode` and `npc_walk_path` → `play_run`; `undo`/`redo` handlers → `undo`.
- Arbitrary code (`run_luau`/`execute_luau`-style) → `write`, `paths:[]`, `code:true`.
- Reads listed explicitly, including `plugin_info`, `read_script`, `script_grep`, `script_edit_preview`, `get_*`, `inspect`, `find`, `raycast`, `kit_probe`, `kit_check`, `get_asset_info`, `anim_serialize`, lint collectors, console output.
- Tests on real `translate()` payloads: every write that takes a path yields non-empty `paths`.

## 4. Envelope, scheduling, timeouts, journal (`broker-core.mjs`, `http-bridge.mjs`)

- Command to the plugin: `{ id, type, payload, session: { id, label, tag, shared } }` (`shared` = `isShared` at enqueue). inFlight entry: `{ resolve, timeout, studioId, sessionId, type, effect, paths, enqueuedAt, deliveredAt:null }`.
- `createCommandQueue({ onDeliver })` gains `take()`. **Every** removal for delivery goes through `take()` (both `q.pending.shift()` sites in `handleStudioPoll`) or the waiter path. `onDeliver(cmd)` fires only after a successful delivery (`w(cmd) === true`, or after `take()` + `sendJson`). A command re-queued at the front stays ahead of later commands of the same session.
- **Round-robin**: `take()` returns the first pending command whose `session.id` ≠ the last delivered session (set in `onDeliver`), else the head. Commands without `session` (inline) → plain FIFO.
- **Timers**: queued budget `timeoutMs + 120_000` → on expiry `removePending`, resolve `{code:"QUEUE_TIMEOUT", delivered:false, busy_with:{type, session:{label,tag}, running_ms}}`. `onDeliver` clears it and stores a delivered timer `timeoutMs` **in the inFlight entry**; expiry → `{code:"TIMEOUT", delivered:true, error:"… reached Studio and may still finish; check studio who / explore before retrying"}`. Every timer callback first checks `inFlight.get(id)` is still this entry.
- **Client abort**: `/session/submit` watches `res.on("close")` before answering; still pending → remove from queue, clear timer, drop inFlight, no journal entry. Already delivered → leave it (mark `orphaned`).
- **Keepalive**: `hasInFlight` for liveness (studioLive, tick, liveStudioIds) counts **delivered** entries only.
- **Journal**: per studio ring buffer (200), seq-numbered: finished non-read commands `{seq, t, session:{id,label,tag}, type, effect, paths, ok}` (from `handleStudioResult` and delivered timeouts). D8: when a result goes back to a session in a shared studio, entries from *other* sessions after that session's cursor become `broker_notice` lines (max 5 + "and N more"), and the cursor advances.

## 5. Session plane API (token-gated like today)

| Endpoint | Body | Returns |
|---|---|---|
| `POST /session/join` | `{session_id, target}` | §3.1 |
| `POST /session/rename` | `{session_id, label}` | `{ok, label, tag}` |
| `POST /session/lease` | `{session_id, target?, paths[], note?}` | §3.2 (target resolves like submit) |
| `POST /session/release` | `{session_id, target?, paths?, force?}` | `{ok, released:[paths]}` |
| `GET /session/who?target=` (header `x-session-id`) | – | `{studio_id, label, shared, you:{label,tag,role}, owner, members[], leases:[{path, held_by, note, idle_ms}], play, queue:{by_session:[{label,tag,pending}]}, in_flight:[{type, session, running_ms}], recent:[last 10 journal entries], unseen: n}`; advances the caller's cursor |
| `/fe/register` | adds `label` echo + `tag` in the response | |
| `/fe/heartbeat` | adds `notices` (drained) | |
| `/session/:id/status` | base computed from the studio `resolveTarget` picks (pair, then join); `origin:"paired"|"joined"|"unpaired"`; adds `you:{label,tag,role}`, `members`, `my_leases`, `play`, `shared`. Does **not** drain notices. | |
| `/session/list` | studios gain `owner`, `members`, `leases`, `play`, `shared`; sessions gain `tag`, `joinedStudioId` | |
| `GET /studio/sessions` (plugin) | sessions gain `tag`, `role` for this studio; adds `members` | |

## 6. Front end (`tools.mjs`, `actions.mjs`, `server.mjs`, `broker-client.mjs`)

### 6.1 `studio` tool

New actions (all `local`): `join {studio}`, `name {name}`, `lease {paths, note?}`, `release {paths?, force?}`, `who`. (`detach` now also leaves a joined studio.) Descriptions short; total added schema text ≤ 1 200 chars (`tools.test.mjs` cap 66 000, main at ~60 000). Gemini-safe.

### 6.2 Notices and status

- broker-client drains notices from heartbeat responses into one local buffer (cap 20). `server.mjs` is the only consumer: it appends them to the **next** tool result as `notices` (concat + dedupe with any existing key; non-object results get a trailing text block), then clears.
- `opStatus`: query `plugin_info` whenever `pluginConnected` (not only when `ready`); show `you`, role, members, leases, play.

### 6.3 Timeouts and broker restarts

- broker-client HTTP timeout for `submit`, `submitTo`, `submitControl`, `fanoutSubmit` = `2*timeoutMs + 130_000`. A client-side timeout returns `{code:"BROKER_TIMEOUT", delivered:"unknown", hint:"check studio who before retrying"}` — never "rerun the tool".
- broker-client mirrors broker truth from each heartbeat (`paired_studio_id`, `joined_studio_id`, live `my_leases`). After a re-register on a new brokerId, or one that returned `created:true`, it replays name → owned studio (`attach`) → joined studio (`join`) → leases, each with `replay:true` and `was_shared`. A replayed join never takes the owner slot; `was_shared` restores the shared linger. While Studio has not reconnected the replay stays pending (retried each heartbeat, up to 60 s); `BROKER_RESTARTED` is queued when it starts and routing errors carry a restart hint meanwhile. `LEASE_LOST {path, held_by}` for any lease that now conflicts.
- A submit is never resent after the connection drops mid-request (`BROKER_RESTARTED`, `delivered:"unknown"`); a 401 re-registers once and resends. `/health` advertises `features:["shared-studio"]`; an older broker gives `BROKER_OUTDATED`.

## 7. Plugin (`plugin/RobloxMCP.lua`)

1. **One** new chunk-level local before `withRecording` (chunk is at 194/200): `local sessionByThread = setmetatable({}, { __mode = "k" })`. `executeWithTimeout`'s spawned thread sets `sessionByThread[coroutine.running()] = cmd.session` for **command-loop** commands only (never control-loop). Helpers read `sessionByThread[coroutine.running()]`.
2. `withRecording(name, …)`: with a session, name = `"[" .. label .. " #" .. tag .. "] " .. name` (Studio truncation tolerated).
3. `undo`/`redo`: only when `session` and `session.shared`: before **each** step call `GetCanUndo()`/`GetCanRedo()` (returns `can, waypointName`); stop at the first step whose name does not contain `" #" .. tag .. "] "` → return `{ undone = n, error = "UNDO_NOT_YOURS", code = "UNDO_NOT_YOURS", newest_step = name }` (redo: `REDO_NOT_YOURS`). Otherwise unchanged.
4. Command polls send `x-studio-play: 1|0` (§3.3) via the existing request-header builder.
5. Dock panel: picker rows show `label #tag`; the window's owner and members listed; activity rows show the session label.
6. Respect the locals rule (helpers inside their section's `do … end`); run `node plugin/test/locals.mjs`, `node plugin/test/run.mjs`, selene, the type check.

## 8. Guidance

- `skills/orchestrator/references/multi-studio.md`: new section "Several sessions in one Studio": `studio status` shows others → `studio name` after your task → `studio who` → `studio lease` the roots you'll change → work → `studio release` when done; read `broker_notice`/`notices`; playtest only after `who` shows none, and only one session drives `playtest input`/screenshots; never undo outside your own steps; snapshots, `view clear`, camera and selection are shared. New error rows: `LEASED`, `LEASE_CONFLICT`, `NOT_A_MEMBER`, `PLAYTEST_OWNED`, `UNDO_NOT_YOURS`, `QUEUE_TIMEOUT`, `TIMEOUT delivered:true`, `BROKER_TIMEOUT`, `STUDIO_STALE`, `JOIN_TARGET_GONE`, `FANOUT_NOT_ALLOWED`. Document `ROBLOX_MCP_LEASE_IDLE_MS` and the `CLAUDE_CODE_SESSION_ID` identity.
- `skills/studio-tools/SKILL.md` §8–§9: short rules + pointer. `skills/orchestrator/SKILL.md`: one step. `README.md` studio row; `CLAUDE.md` Broker internals bullet "Shared Studio (2026-11-09)".

## 9. Tests

- `registry.test.mjs`: identity (tag, unique labels, rename); join (owner-less → owner, paired-elsewhere dissolve, notices); every transition in §3.1 (steal demotes, deregister leaves, drop releases claim); lease matrix (prefix, sibling, ancestor non-destructive pass, ancestor destructive blocked, whole place, idle expiry, stale holder revoke, force release); NO_TARGET hint.
- `effects.test.mjs`: plugin-handler coverage; extractors on real `translate()` payloads; play/undo/destructive classification.
- `broker-core.test.mjs`: envelope; gate (incl. control-path stop by holder/non-holder); play lifecycle (rollback on error/"Already in play mode", header reconciliation, backstop); delivery-time timer, `QUEUE_TIMEOUT`, delivered `TIMEOUT`, client abort while queued → never delivered; round-robin; keepalive only delivered; journal + D8 notice + cursor; `STUDIO_STALE`; sweep cleanup.
- `broker-client.test.mjs`: session-id keyed by `CLAUDE_CODE_SESSION_ID`; label default; HTTP timeout; `BROKER_TIMEOUT`; replay after broker restart.
- `actions.test.mjs`/`tools.test.mjs`: new actions; `ttl_ms` mapping; schema budget.
- Plugin Luau tests: recording prefix; undo/redo ownership loop; no change when not shared; thread-keyed session not leaking to the control loop.
- Full `npm test` on Windows (Node 24) and all plugin checks green.
