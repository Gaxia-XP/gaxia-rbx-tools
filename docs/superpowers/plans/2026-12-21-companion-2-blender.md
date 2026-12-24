# Companion, step 2: Blender for several sessions, then from the cloud - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Several Blender servers (local sessions and cloud children) share the one Blender on port 8766, the companion keeps that port up, and a cloud session gets every Blender tool action that names no PC file.

**Architecture:** The Blender server stops exiting when 8766 is taken. Whoever binds the port is the *holder* (the companion, or the first local session); every other Gaxia Blender server is a *forwarder* that sends each command to the holder over `POST /bridge/forward`, guarded by the machine token, and binds the port itself when the holder ends. The add-on keeps polling `/poll` and posting `/result/<id>` as today. On the cloud, the companion session lists the Blender tools from `blender/tools.mjs` cut by the policy, and opens a second channel (`server: "blender"`) on the first Blender call; the companion starts `blender/server.mjs` for it, which forwards to the companion's bridge.

**Tech Stack:** Node 22+ ESM, `@modelcontextprotocol/sdk` (installed), `node:test`. No new dependencies. No plugin (Luau) or add-on (Python) change.

**Spec:** `docs/superpowers/specs/2026-12-20-companion-design.md` (step 2 of its "Order of work"). Step 1, built and released in v8.7.0: `docs/superpowers/plans/2026-12-20-companion-1-link-and-studio.md`.

## Decisions (for the owner to review)

1. **How a server knows 8766 is held by a Gaxia Blender server.** `GET /health` (no token) answers `{ ok: true, role: "blender-bridge", proto: 1, holder: "session"|"companion", features: ["forward"], queued, inFlight }`. A server that loses the bind reads it: `role: "blender-bridge"` with `"forward"` means share; `role: "blender-bridge"` without it, or v8.7's `{ ok, queued, inFlight }` with no `role`, means a Gaxia server that can't share (`BRIDGE_NOT_SHARED`); anything else (no answer, 404, other JSON) is another program (`BRIDGE_TAKEN`). Same pattern as the broker's `probeHealth`.
2. **The forward route and its auth.** `POST /bridge/forward` `{ type, payload, timeout_ms }` -> the add-on's result as JSON, answered when the command ends. `x-mcp-token` must equal the machine token (`loadOrMintMachineToken()`, the broker's token file), never `BLENDER_MCP_TOKEN` (the add-on's optional token keeps guarding only the add-on routes). The holder uses `min(max(timeout_ms, 1000), 180000)` (30000 when it isn't a number). A holder without a machine token (`ROBLOX_MCP_ALLOW_TOKENLESS=1`) advertises no `"forward"` and answers 403 `NOT_SHARED`. The token goes in the header as broker clients already send it to whatever holds 8765.
3. **At most once across servers.** A forwarded command still queued when its HTTP request closes is removed and never runs. A forward that fails to connect (`ECONNREFUSED`, nothing was sent) is sent once more after the server re-elects; one cut after it was sent is `OUTCOME_UNKNOWN` and is never sent again. A command that times out while still queued behind other commands (add-on connected) is `QUEUE_TIMEOUT`, "nothing ran", and is removed; every other timeout keeps today's text.
4. **Takeover.** A forwarder keeps a bare socket to the port (as `holdBroker` does); when it closes it waits a random 200-700 ms and binds. The companion's `holdBridge` rebinds after 50 ms, so it usually wins and Blender stays with the long-lived holder. A loser of that race probes again and forwards. While a server is between roles, a call waits up to 5 s for one.
5. **A server never exits because the port is taken** (today it does, killing the session's Blender tools). With another program or a non-sharing Gaxia server on the port, calls answer at once with `BRIDGE_TAKEN` / `BRIDGE_NOT_SHARED`, and the server retries the bind every 5 s and on the watch socket's close.
6. **Cloud children never bind 8766** (`ROBLOX_MCP_SESSION_KIND=cloud`, as for the broker): they only forward, and answer `BRIDGE_DOWN` when no holder appears within 5 s.
7. **The companion keeps 8766 up** with `holdBridge({ port, addonToken, machineToken })` beside `holdBroker`, port from `BLENDER_MCP_PORT` (default 8766), add-on token from `BLENDER_MCP_TOKEN`. Children get `BLENDER_MCP_PORT`. `runCompanion` holds a bridge only when given `bridgePort` (existing tests pass none, so they never touch 8766). The install also installs `blender/`'s dependencies, since children run `blender/server.mjs` without `launch.mjs`.
8. **What cloud sessions get in Blender.** Every action except: `blender_scene save`, `blender_material texture`, `blender_view reference`, `blender_export export` (`"files"`, refused `FILES_OFF` until step 3's folder rules) and `blender_python` (`"off"`, `ACTION_OFF`, no switch in this step). Pictures (`blender_view screenshot`/`render`) are allowed, as the spec's exception says.
9. **How the cloud advertises and refuses.** The companion path lists `allowedTools(TOOLS, "roblox")` plus `allowedTools(BLENDER_TOOLS, "blender")` (hidden actions cut from the enums, `blender_python` absent). A call is routed by name (`BLENDER_TOOL_NAMES`) to the session's Blender channel. The PC stays the gate, as in step 1: a hidden action called anyway gets the link's `FILES_OFF`/`ACTION_OFF` tool result. A companion older than this step answers `SERVER_OFF`; the cloud turns that into `COMPANION_OUTDATED` with "run the install again". The direct-Studio path lists no Blender tool, as today.
10. **Session limit.** Unchanged from step 1: at most 6 *child processes*, so a cloud session using Studio and Blender takes two. (Open question 1.)
11. **Island and status.** The island doesn't change in this step (it shows no Blender today). `blender_scene status` gains `bridge: { role, holder? }` and a `hint` while another program or a non-sharing server holds the port. The companion's pipe `status` gains `holdingBridge`. `studio status` is unchanged. Task 7 adds `headless` and the add-on's `mode` to the bridge status.
12. **Local-only users.** Nothing to install or pair. One session behaves as today, add-on routes and messages included; a second session now shares Blender instead of losing its Blender tools. With Blender installed and no window open, a Blender call now starts a windowless Blender (Task 7; `BLENDER_HEADLESS=off` turns it off); without Blender installed nothing changes. `createBridge` (used by the Roblox inline mode) is not touched: the Blender bridge gets its own module built from the same `http-bridge.mjs` parts, as the broker is.
13. **Docs.** `skills/blender-modeling/SKILL.md` (several sessions share one Blender, one at a time, shared undo, the new codes), `CLAUDE.md` (a "Blender bridge sharing" line beside "Broker internals"), `server/cloud/README.md` (the Blender rows), `README.md` and `README.th.md` (companion section), `skills/setup/SKILL.md` (the companion keeps the Blender bridge up). Tasks 1-6 change no tool, action or schema. Task 7 adds one action, `blender_view dummy`: `blender/tools.mjs`, the policy, `skills/orchestrator/references/tools.md` and `skills/blender-modeling/SKILL.md` name it; no tool is added, so no toolsets, agent allowlists, tool table or badge change. No version bump here: the release PR bumps all versions together.
14. **Blender without a window (Task 7, owner-approved).** The holder of 8766 (the companion, or a local server when no companion runs) starts `blender --background --factory-startup --python blender/addon/headless_runner.py -- --addon <add-on file>` when a command arrives and no add-on has polled for 12 s. Blender is `BLENDER_EXE`, else the newest `C:\Program Files\Blender Foundation\Blender <version>\blender.exe`; `BLENDER_HEADLESS=off` turns it off. A command's own time limit starts once Blender polls, after at most 60 s of starting. The runner loads the add-on from this repository's copy (not the user's installed one), clears the scene, shows the scale dummy, and runs the add-on's `_drain` in a loop, since background mode runs no timers. It ends when its stdin closes: the holder closes it after 30 minutes without a command, when a window polls (after the windowless one's command in flight is answered), and by ending itself. Forwarders and cloud children never start one.
15. **A window wins.** The add-on sends `x-blender-mode: window|background` on each poll (one line in `_headers`; a poll without it counts as a window, so older add-ons keep working). While a window has polled in the last 12 s, background polls get no command.
16. **The scale dummy.** A grey blocky R15 figure, 5 studs tall, 4 studs left of the origin (centre x = -4), facing -Y, one mesh `Scale reference` in its own collection `Scale reference`, marked with the custom property `gaxia_scale_ref`. It is drawn in renders and never exported, checked, listed as an object, or changed: `_obj`/`_mesh` refuse it, so every action that names objects does; `scene clear` keeps it; `export check` and the default render targets skip or include it as stated in Task 7. `blender_view dummy` with `show: true|false` shows or hides it, creating it on the first show, with no undo step. Amended (owner, 2026-12-22): it stands beside the model, not at a fixed place: centre x = the rendered meshes' minX - 3, y = their middle, feet z = min(0, minZ), set again before each render and screenshot while shown; (-4, 0, 0) only with no other mesh; `location` in the result is the actual place.

## Open questions for the owner

1. **Six children or six cloud sessions?** The spec's "at most 6 at once" can be read either way; step 1 built six child processes. Keep it (a Studio+Blender session counts twice), or count cloud sessions (up to 12 processes)?
2. **Shared Blender undo and clear.** Blender has one undo stack and one scene: `blender_scene undo` may step back another session's work, and `clear` wipes everyone's. This plan documents it. Should a later step refuse `undo`/`clear` when another session made the last step, as Studio keeps undo apart?
3. **The `blender_python` switch.** It stays refused for cloud sessions with no way to turn it on. Should the PC command that switches it on come in step 3 with `allow <folder>` and the Roblox key, or earlier?
4. **CI for Blender's server.** `blender/` has no lockfile and CI installs only `server/`, so the end-to-end Blender test skips in CI and runs on Windows. Add a `blender` lockfile and an install step to CI?
5. **Deploy.** The spec says steps 1 and 3 need a cloud deploy; this step changes the cloud too (Task 5). It needs a deploy, and no SQL. OK to deploy after the tests pass?
6. **Fairness.** The holder runs commands first come, first served. A session sending many long commands makes others wait (they get `QUEUE_TIMEOUT`, nothing runs). Acceptable, or take turns by session as the broker does?

## Global Constraints

- Windows first. Nothing opens a port to the network: loopback only.
- Port 8766 (or `BLENDER_MCP_PORT`) is the only Blender bridge port. The add-on (`blender/addon/GaxiaRbxTools_Blender.py`) keeps its routes `GET /poll` and `POST /result/<id>`; Tasks 1-6 don't change it, and Task 7 changes it only by the `x-blender-mode` header, the `dummy` action and the scale-reference guard.
- A windowless Blender: Windows first, started only by the holder of 8766, 60 s to start, ends after 30 minutes idle or with the process that started it; `BLENDER_HEADLESS=off` turns it off.
- Forwarded time limits: at most 180 s (`blenderTimeoutMs` already gives export and render 180 s).
- At most once: no command is sent twice, none is re-sent after it may have reached the add-on.
- The machine token never goes in a log, a result, a status or the cloud; the device token never reaches a child (step 1's rule still holds).
- Cloud sessions in this step: no action that names a PC file, no `blender_python`.
- Local-only users see no change beyond sharing: `cd server && npm test` passes with existing tests unedited, except where a task names one.
- Tests use `freePort()` (`server/test/free-port.mjs`) or port 0; never 8765 or 8766. Tests live under `server/test` so `npm test` and CI run them.
- Tool schemas stay Gemini-safe (`schema-compat.test.mjs`).
- Commit only the files a task names, by path: other sessions work in this repository.

## Review Focus

- The holder ends (its Claude session closes) during a 180 s export: that caller gets `OUTCOME_UNKNOWN`, the export isn't sent again, and the next call works through the new holder within about a second. (Task 2)
- Port 8766 held by another program, or by a v8.7 Blender server: the new server stays up, every call answers at once with a code that says what to do, and it takes the port as soon as it frees. (Task 2)
- A caller goes away (session closed, process killed) while its command waits behind another: the command never runs. (Task 1)
- Three sessions at once: commands run one at a time in arrival order; a 30 s call waiting behind a 180 s render gets `QUEUE_TIMEOUT` and doesn't run later. (Task 1)
- The companion restarts while a local session holds 8766: cloud Blender calls go through the session, and the companion takes the port when that session ends. (Task 3)
- The owner opens a Blender window while the windowless one runs a command: that command's answer arrives, the windowless Blender quits, and the next command runs in the window. (Task 7)
- `BLENDER_EXE` names a file that isn't Blender, or Blender crashes at start: one `BLENDER_START_FAILED` with the reason, no start loop, and calls within the next 60 s fail at once. (Task 7)
- The holder that started a windowless Blender ends (its Claude session closes): that Blender quits with it, and the next holder starts its own on the next command. (Task 7)

## File Structure

| File | Responsibility |
| --- | --- |
| `blender/lib/bridge.mjs` (new) | The Blender bridge server (add-on routes, `/health`, `/bridge/*`), sharing between servers, `holdBridge` |
| `blender/server.mjs` | Uses the shared bridge; `status` reports its role |
| `blender/lib/headless.mjs` (new), `blender/addon/headless_runner.py` (new) | Finding and starting a windowless Blender; the loop that runs the add-on in it (Task 7) |
| `blender/addon/GaxiaRbxTools_Blender.py`, `blender/tools.mjs` | The `x-blender-mode` header, the scale dummy and its guard (Task 7) |
| `companion/main.mjs`, `companion/child.mjs`, `companion/install.mjs` | Keep 8766 up, start Blender children, install Blender's dependencies |
| `server/lib/companion-policy.mjs`, `companion/link.mjs` | What a cloud session may do in Blender; Blender channels open |
| `server/cloud/companion-session.mjs`, `server/cloud/app.mjs` | List and route Blender tools on the companion path |

---

### Task 1: A Blender bridge other servers can use

**Files:**
- Create: `blender/lib/bridge.mjs`
- Test: `server/test/blender-bridge.test.mjs`

**Interfaces:**
- Consumes: `createCommandQueue`, `readBody`, `makeHostSet`, `hostAllowed`, `attachClientError`, `tokenGuarded`, `watchdogBudget` from `server/lib/http-bridge.mjs`
- Produces:
  - `FORWARD_MAX_MS = 180_000`; `forwardTimeout(ms: unknown) -> number` (clamp to 1000..180000; 30000 when not a finite number)
  - `createBlenderBridge({ port, host = "127.0.0.1", addonToken = "", machineToken = "", holder = "session", brandPrefix = "[blender-mcp]", pollTimeoutMs = 10_000, addonStaleMs = 12_000, maxBodyBytes = 8 MiB, bodyTimeoutMs = 30_000 }) -> { listen(): Promise<{ won: true } | { won: false, errno: string }>, submit(type, payload, timeoutMs = 30_000): Promise<object>, getStatus(): { pluginConnected, ready, msSinceLastPoll, queued, inFlight }, close(): Promise<void>, httpServer }`
  - Routes: `/poll`, `/result/<id>`, `/submit`, `/connection_status` exactly as `createBridge` serves them (add-on token on the first three when set); `GET /health` as in Decision 1; `POST /bridge/forward` as in Decision 2 (400 for a body without a string `type`); `GET /bridge/status` (machine token) -> `{ ...getStatus(), holder }`
  - `submit` timeout results: still queued and the add-on polled within `addonStaleMs` -> `{ error: "Waited <s> s behind other Blender commands; nothing ran.", code: "QUEUE_TIMEOUT" }`; otherwise today's `{ error: "timeout after <ms>ms — is the [blender-mcp] plugin/addon connected?" }` unchanged
  - `close()` cuts open connections (`closeAllConnections`) and resolves when the port is free; its waiting callers resolve with `{ error: "The Blender bridge closed during this command. It may have run: blender_scene list before trying again.", code: "OUTCOME_UNKNOWN" }`

A listen error resolves `{ won: false, errno }`; nothing exits the process.

- [ ] **Step 1: Write the failing tests** with a fake add-on (`fetch` of `/poll`, then `/result/<id>`, one command at a time like the real add-on):
  - `the add-on routes work as before`: the polled command is `{ id, type, payload }` with `payload.timeout_s`; its posted result resolves `submit`; with `addonToken: "a"` a poll without `x-mcp-token: a` gets 401
  - `health says who holds the port`: `{ ok: true, role: "blender-bridge", proto: 1, holder: "companion", features: ["forward"] }` (plus counts); `machineToken: ""` gives `features: []`; no token needed
  - `forward needs the machine token`: none or wrong -> 401; with `machineToken: ""` -> 403 `{ code: "NOT_SHARED" }`; the add-on token alone -> 401
  - `forward runs a command and answers its result`; `forwardTimeout(999999) === 180000`, `forwardTimeout(10) === 1000`, `forwardTimeout("x") === 30000`
  - `commands run one at a time in arrival order`: local A, forwarded B, forwarded C; the add-on sees A, B, C, each after the previous result
  - `a queued forward whose caller hangs up never runs`: the add-on holds A; abort B's request; finish A; the next poll (`pollTimeoutMs: 100`) answers `{}`
  - `waiting behind another command is QUEUE_TIMEOUT`: the add-on holds A, B with 100 ms gets `code: "QUEUE_TIMEOUT"`, and is not polled after A; with no add-on polling, a timeout gives today's text
  - `a taken port is reported, not fatal`: a second bridge on the same port -> `{ won: false, errno: "EADDRINUSE" }`
  - `close settles waiting callers`: a delivered command's `submit` resolves `OUTCOME_UNKNOWN`; the port binds again afterwards
- [ ] **Step 2: Run** `cd server && node --test test/blender-bridge.test.mjs` - Expected: FAIL, module not found
- [ ] **Step 3: Implement** `blender/lib/bridge.mjs`. Removing a queued forward on hang-up uses `queue.removePending(id)` from the request's `close` (cleared once the result is written).
- [ ] **Step 4: Run it again** - Expected: all pass
- [ ] **Step 5: Commit** `feat(blender): a bridge other Blender servers can send commands through`

### Task 2: Several Blender servers on one port

**Files:**
- Modify: `blender/lib/bridge.mjs` (add `shareBlenderBridge`), `blender/server.mjs`, `skills/blender-modeling/SKILL.md`, `CLAUDE.md`
- Test: `server/test/blender-share.test.mjs`

**Interfaces:**
- Consumes: `createBlenderBridge`, `forwardTimeout` (Task 1); `loadOrMintMachineToken` from `server/lib/broker-client.mjs`
- Produces: `shareBlenderBridge({ port, host = "127.0.0.1", addonToken = "", machineToken, cloud = false, brandPrefix, retryMs = 5_000, jitterMs = [200, 700], settleMs = 5_000, probeTimeoutMs = 2_000, watchPort = true }) -> { submit(type, payload, timeoutMs): Promise<object>, status(): Promise<object>, readonly role: "starting"|"holder"|"forwarder"|"not_shared"|"taken", close(): Promise<void> }`

Election and the roles follow Decisions 1, 3-6. `submit` by role: holder runs it locally; forwarder posts `/bridge/forward` with an HTTP timeout of `timeoutMs + 10 s`; `starting` waits up to `settleMs`. `status()` is the holder's `getStatus()` (forwarders read `GET /bridge/status`) plus `bridge: { role, holder }`. Result codes and texts (`<port>` filled in):

| Code | When | Text |
| --- | --- | --- |
| `BRIDGE_TAKEN` | role `taken` | `Port <port> is used by another program, not a Gaxia Blender server. Close it, or set BLENDER_MCP_PORT for every session and the add-on.` |
| `BRIDGE_NOT_SHARED` | role `not_shared` | `Another Blender server holds port <port> and doesn't share it: an older Gaxia RBX Tools, or one without the machine token. Close the Claude session that started first, or update its plugin; this one takes the port over when it ends.` |
| `BRIDGE_TOKEN_MISMATCH` | the holder answers 401 | `The Blender server on port <port> has another machine token. Give every session the same ROBLOX_MCP_TOKEN, or none.` |
| `OUTCOME_UNKNOWN` | the forward was sent and its connection ended without an answer | `The Blender server that held port <port> ended during this command. It may have run: blender_scene list before trying again.` |
| `BRIDGE_DOWN` | `cloud` and no holder within `settleMs` | `No Blender bridge answers on port <port>. The companion keeps it up: check that it runs.` |

`blender/server.mjs`: `shareBlenderBridge({ port: HTTP_PORT, addonToken: BLENDER_MCP_TOKEN, machineToken: loadOrMintMachineToken(), cloud: process.env.ROBLOX_MCP_SESSION_KIND === "cloud" })` replaces `createBridge`; `blender_scene status` returns `addonConnected` etc. from `status()`, adds `bridge`, and adds the `BRIDGE_TAKEN`/`BRIDGE_NOT_SHARED` text as `hint` in those roles; `__info` and every call go through `submit`. Results with a `code` keep going through `toContent` (so `isError` is set).

Docs: `blender-modeling` gets a short "Several sessions" paragraph (one Blender for all sessions, commands one at a time, `QUEUE_TIMEOUT` means nothing ran, `blender_scene undo` and `clear` act on everyone's work, the codes above). `CLAUDE.md` gets one line on the holder/forwarder bridge and `/bridge/forward`.

- [ ] **Step 1: Write the failing tests**, all instances in this process on one `freePort()`, a fake add-on that keeps polling whoever holds the port:
  - `the second server forwards through the first`: A holder, B forwarder; `B.submit` reaches the add-on and returns its result
  - `three sessions take turns`: one submit each from A, B, C at once; the add-on sees them one at a time; all three get their own result
  - `the holder ends: a forwarder takes the port and the add-on follows`: close A; within 2 s `B.role === "holder"` and B's next command reaches the add-on
  - `the holder ends during a command`: the add-on holds B's forwarded command; close A; `B.submit` resolves `OUTCOME_UNKNOWN`; the add-on's late result to B is dropped and B's queue stays empty
  - `a connection refused is sent once more`: B is a forwarder; B started with `watchPort: false` (the option exists for this test) so it doesn't notice A close; close A; `B.submit` re-elects and its command runs exactly once
  - `another program on the port`: a plain HTTP server answering 404 -> `role === "taken"`, `submit` gives `BRIDGE_TAKEN` within 100 ms; it closes -> B holder within 2 s
  - `an older Gaxia server on the port`: `/health` answers `{ ok: true, queued: 0, inFlight: 0 }` -> `BRIDGE_NOT_SHARED`; a holder with `machineToken: ""` -> the same
  - `another machine token` -> `BRIDGE_TOKEN_MISMATCH`
  - `a cloud child never takes the port`: `cloud: true`, `settleMs: 300`, port free -> `BRIDGE_DOWN`, and nothing listens on the port
  - `status from a forwarder`: `addonConnected: true` while the add-on polls A, `bridge: { role: "forwarder", holder: "session" }`, and no field equals the machine token
- [ ] **Step 2: Run** `node --test test/blender-share.test.mjs` - Expected: FAIL
- [ ] **Step 3: Implement** `shareBlenderBridge`, then wire `blender/server.mjs` and write the docs
- [ ] **Step 4: Run** `npm test` in `server/` - Expected: 0 fail
- [ ] **Step 5: By hand, on a separate port:** with `BLENDER_MCP_PORT` set to a free port and `ROBLOX_MCP_TOKEN` to a made-up value (so the real token file isn't read) in two shells, start `node blender/server.mjs` twice (stdin held open): the second stays up, and `blender_scene status` (an `initialize` + `tools/call` line on its stdin) shows `bridge.role: "forwarder"`. Close the first: the second shows `"holder"`.
- [ ] **Step 6: Commit** `feat(blender): several sessions share one Blender`

### Task 3: The companion keeps the Blender bridge up

**Files:**
- Modify: `blender/lib/bridge.mjs` (add `holdBridge`), `companion/main.mjs` (`runCompanion`, `runMain`, `childBrokerEnv`, `status`), `companion/child.mjs` (`SCRIPTS`), `companion/install.mjs` (`installDependencies`), `skills/setup/SKILL.md`
- Test: `server/test/companion-main.test.mjs`, `server/test/companion-install.test.mjs` (add cases)

**Interfaces:**
- Consumes: `createBlenderBridge` (Task 1), the watch socket and election of Task 2
- Produces:
  - `holdBridge({ port, host = "127.0.0.1", addonToken = "", machineToken, retryMs = 5_000 }) -> { readonly holding: boolean, stop(): Promise<void> }`: holder `"companion"`; while another holds the port, binds 50 ms after the watched socket closes and every `retryMs`; never forwards; `stop()` frees the port
  - `runCompanion({ ..., bridgePort })`: holds a bridge only when `bridgePort` is given; `runMain` passes `BLENDER_MCP_PORT` (default 8766) and `BLENDER_MCP_TOKEN`
  - `childBrokerEnv(brokerPort, env, bridgePort?)` adds `BLENDER_MCP_PORT: String(bridgePort)` when given
  - pipe `status` gains `holdingBridge: boolean`
  - `export const CHILD_SCRIPTS = { roblox: ".../server/server.mjs", blender: ".../blender/server.mjs" }` (the existing `SCRIPTS`, exported and renamed)
  - `export const DEPENDENCY_ENTRIES = ["server/server.mjs", "blender/server.mjs"]` in `install.mjs`; `installDependencies` runs `launch.mjs <entry> --install-only` for each, failing on the first that fails with `Installing <entry>'s dependencies failed (exit <n>).`

Setup skill: the companion paragraph says it keeps the local broker and the Blender bridge up.

- [ ] **Step 1: Write the failing tests**
  - `the companion holds the Blender bridge, and gives it back on stop`: `runCompanion` with `bridgePort` = `freePort()`; `/health` there answers `holder: "companion"`; pipe `status` has `holdingBridge: true`; after `stop` the port binds
  - `a session that held the port first keeps it; the companion takes it when that one ends`: a `createBlenderBridge` holder on the port, then the companion (`holdingBridge: false`); close the first; within 1 s `holdingBridge: true`
  - `without bridgePort no bridge is held` (pipe `status.holdingBridge === false`)
  - `a child gets the bridge's port`: `childBrokerEnv(1, {}, 2).BLENDER_MCP_PORT === "2"`, absent without the third argument
  - `children run the server of their kind`: `CHILD_SCRIPTS.blender` ends with `blender/server.mjs` (path separators normalised) and the file exists
  - `install installs both servers' dependencies`: `DEPENDENCY_ENTRIES` deep-equals the two entries, and each exists under the repository root
- [ ] **Step 2: Run** `node --test test/companion-main.test.mjs test/companion-install.test.mjs` - Expected: the new ones FAIL
- [ ] **Step 3: Implement** and write the setup line
- [ ] **Step 4: Run** `npm test` - Expected: 0 fail
- [ ] **Step 5: Commit** `feat(companion): keep the Blender bridge up and start Blender children`

### Task 4: What a cloud session may do in Blender

**Files:**
- Modify: `server/lib/companion-policy.mjs` (`POLICY.blender`, header comment), `companion/link.mjs` (`opened`, `REFUSED`)
- Test: `server/test/companion-policy.test.mjs` (add), `server/test/companion-link.test.mjs` (replace the test `blender is refused at open, and a session id that isn't one is ignored` with the two below; keep its session-id half)

**Interfaces:**
- Produces: `POLICY.blender` per Decision 8 (every other Blender action `"ok"`); `checkCall("blender", ...)` and `allowedTools(BLENDER_TOOLS, "blender")` work unchanged on it. The link opens `server: "blender"` channels like `roblox` ones; `SERVER_OFF` leaves `link.mjs` (no longer used).

- [ ] **Step 1: Write the failing tests**
  - `blender in the policy`: `checkCall("blender", "blender_scene", { action: "list" })` ok; `blender_scene save`, `blender_material texture`, `blender_view reference`, `blender_export export` -> `FILES_OFF`; `blender_python` -> `ACTION_OFF`; `blender_view render` ok
  - `allowedTools for Blender`: names are the six tools without `blender_python`; `blender_scene` enum has `status` and not `save`; `blender_export` enum is `["check"]`; Gemini-safe as in the existing test
  - `a blender session gets a child of its own`: opening `server: "blender"` spawns a fake child with `server: "blender"`; `tools/call blender_scene list` reaches it; `blender_export export` is answered `FILES_OFF` and never reaches it
  - `one cloud session's Studio and Blender are two children`: both channels of one session run, and with `maxSessions: 2` a third channel ends the one idle longest (Decision 10)
- [ ] **Step 2: Run** `node --test test/companion-policy.test.mjs test/companion-link.test.mjs` - Expected: the new ones FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `npm test` - Expected: 0 fail
- [ ] **Step 5: Commit** `feat(companion): cloud sessions may use Blender, without files or Python`

### Task 5: The cloud serves Blender tools

**Files:**
- Modify: `server/cloud/companion-session.mjs` (`LISTED`, `open`, `connected`, `callTool`, `close`, `ERROR_TEXT`, `failure`), `server/cloud/app.mjs` (`callName`), `server/cloud/README.md`, `README.md`, `README.th.md`
- Test: `server/test/companion-session.test.mjs` (add)

**Interfaces:**
- Consumes: `allowedTools`, `POLICY.blender` (Task 4); `BLENDER_TOOLS`, `BLENDER_TOOL_NAMES` from `blender/tools.mjs`
- Produces: `createCompanionSession(...)` unchanged in signature; `tools()` returns the roblox list followed by the Blender list; one channel per server (`server: "roblox"|"blender"`), each opened on its first call and reopened after it closes; `close()` closes both, then `relay.endSession` once. `callName` finds Blender tools too (`blender_scene list`, `blender_python`).

Texts:
- `OUTCOME_UNKNOWN` on a Blender call: `The PC went away while this ran. It may have finished: check Blender (blender_scene list) before trying again.`
- `SERVER_OFF` from the companion on a Blender call becomes code `COMPANION_OUTDATED`: `The companion on <device> is older than the cloud and can't run Blender yet. Run its install command again on the PC (/gaxia-rbx-tools:setup).`

README rows: the Blender line of "Refused through the companion" lists only `blender_scene save`, `blender_material texture`, `blender_view reference`, `blender_export export` (`FILES_OFF`) and `blender_python` (`ACTION_OFF`); the README companion section says cloud sessions can use Blender too.

- [ ] **Step 1: Write the failing tests** with the helpers already in the file, the fake child serving a `blender_scene` tool when started with `server: "blender"`:
  - `paired with a companion the list has Blender`: `blender_scene` present without `save` in its enum, no `blender_python`; with only a Studio device no `blender_*` tool is listed
  - `a Blender call goes to a Blender child, a Studio call to a Studio child`: two channels with those `server` values; each returns its child's result
  - `an older companion that refuses Blender`: the link side answers `SERVER_OFF` -> `code: "COMPANION_OUTDATED"` with the text above
  - `a Blender call cut after it was sent`: the Blender `OUTCOME_UNKNOWN` text
  - `the audit row names the Blender action`: `type: "blender_scene list"`, no arguments
- [ ] **Step 2: Run** `node --test test/companion-session.test.mjs` - Expected: the new ones FAIL
- [ ] **Step 3: Implement** and update the READMEs
- [ ] **Step 4: Run** `npm test` - Expected: 0 fail
- [ ] **Step 5: Commit** `feat(cloud): Blender tools through the companion`

### Task 6: The whole path, then the real one

**Files:**
- Modify: `server/test/companion-e2e.test.mjs` (add)

- [ ] **Step 1: Write the test** `a cloud session drives Blender through the companion`, skipped with the reason "blender/ has no node_modules" when `blender/node_modules/@modelcontextprotocol/sdk` is missing: real cloud app (memory store), real `runCompanion` with `brokerPort` and `bridgePort` on free ports, real `blender/server.mjs` children, a fake add-on polling `bridgePort`, a real MCP client. Check: `blender_scene list` returns the add-on's answer with no local session; a local `shareBlenderBridge` on the same port forwards too, and its command and the cloud's both run once; `blender_export export` is refused `FILES_OFF` before the add-on sees anything
- [ ] **Step 2: Run** `npm test` on Windows (where `blender/node_modules` exists) - Expected: 0 fail, the new test not skipped
- [ ] **Step 3: Commit** `test(companion): Blender end to end`
Steps 4 and 5 run after Task 7 is built, so the real check covers it too.

- [ ] **Step 4: Ask the owner before each of these, in this order:** deploy the cloud server; run the companion's install command again (in their own PowerShell)
- [ ] **Step 5: Check with the owner, Blender open with the add-on on, no Claude session on the PC:** from claude.ai, `blender_scene status` (connected, `bridge.role: "forwarder"`, `holder: "companion"`), a primitive, a `blender_view render`. Then open a local Claude session too: both use Blender, one at a time; close the local session and the cloud one keeps working. Then, with Blender closed: a call from claude.ai starts a windowless Blender (first call under about 60 s), `blender_view render` shows the dummy beside the model; opening a Blender window makes the windowless one quit and the next call lands in the window.

### Task 7: Blender without a window (headless) and a scale dummy

The dummy's place in this task is amended by the last sentence of Decision 16 (owner, 2026-12-22).

Placed after Task 6 in this file; build it before Task 6's Steps 4-5, which then check it on the real PC too. Decisions 14-16.

**Files:**
- Create: `blender/lib/headless.mjs`, `blender/addon/headless_runner.py`, `server/test/fixtures/fake-headless-blender.mjs` (a Node stand-in for the runner)
- Modify: `blender/lib/bridge.mjs` (`createBlenderBridge` queue and `/poll`, `shareBlenderBridge` forward time limit, `holdBridge`), `blender/server.mjs`, `blender/addon/GaxiaRbxTools_Blender.py` (`_headers`, `_obj`, `scene_list`, `scene_clear`, `export_check`, new `view_dummy`, `HANDLERS`, `READ_ONLY`), `blender/tools.mjs` (`VIEW`, `REQUIRED`), `server/lib/companion-policy.mjs` (`blender_view dummy: "ok"`), `blender/test/addon_headless.py`, `skills/blender-modeling/SKILL.md`, `skills/orchestrator/references/tools.md`, `skills/orchestrator/references/multi-studio.md` (`BLENDER_EXE`, `BLENDER_HEADLESS`), `server/cloud/README.md`, `README.md`
- Test: `server/test/blender-headless.test.mjs`

**Interfaces:**
- Consumes: `createBlenderBridge`, `shareBlenderBridge`, `holdBridge` (Tasks 1-3)
- Produces, in `blender/lib/headless.mjs`:
  - `findBlender({ env = process.env, platform = process.platform, readdir, exists }) -> string | null`: `env.BLENDER_EXE` when it exists; else on Windows the `blender.exe` in the `Blender <version>` folder of `<env.ProgramFiles>\Blender Foundation` with the highest version (compared number by number); else null
  - `headlessCommand({ exe }) -> { exe, args }`, args exactly `["--background", "--factory-startup", "--python", <blender/addon/headless_runner.py>, "--", "--addon", <blender/addon/GaxiaRbxTools_Blender.py>]` (absolute paths of this copy)
  - `headlessFromEnv({ env, platform, readdir, exists }) -> { exe, args } | null`: null when `env.BLENDER_HEADLESS === "off"` (any case) or `findBlender` finds none
  - `createHeadless({ command, port, addonToken = "", spawn = child_process.spawn, startMs = 60_000, idleMs = 30 * 60_000, retryAfterMs = 60_000, stopGraceMs = 10_000, log }) -> { ensure(): void, readonly state: "stopped"|"starting"|"running"|"failed", readonly error: string | null, polled(): void, worked(): void, stop(): Promise<void> }`. Its environment: `PATH`, `SystemRoot`, `TEMP`, `TMP`, `LOCALAPPDATA`, `USERPROFILE`, `APPDATA`, `BLENDER_WORKSPACE_DIR` (when set), `BLENDER_MCP_PORT`, and `BLENDER_MCP_TOKEN` only when `addonToken` is set; stdin is a pipe, `windowsHide: true`. `stop()` ends stdin and kills after `stopGraceMs`
- `createBlenderBridge({ ..., headless = null })` (a `createHeadless` result or null):
  - `submit`: when no add-on polled within `addonStaleMs` and `headless` is given, `headless.ensure()`. A command's time limit starts when an add-on first polls after it was queued, or after `startMs`, whichever comes first. A start that fails (exit before the first poll, or no poll within `startMs`) answers every waiting command `{ error: "Blender didn't start without a window within 60 s (<exe>): <last stderr line>. Open Blender with the Gaxia RBX Tools add-on on, or set BLENDER_EXE.", code: "BLENDER_START_FAILED" }`; for `retryAfterMs` later calls get the same answer at once, then a call starts it again
  - `/poll` reads `x-blender-mode` (absent = `window`). A background poll calls `headless.polled()`; while a window polled in the last `addonStaleMs`, background polls are answered `{}` at once, and once no command handed to a background poll is waiting for its result, `headless.stop()`. Every command handed to a background poll calls `headless.worked()` (the idle clock)
  - `getStatus()` adds `headless: "off"|"stopped"|"starting"|"running"|"failed"` and `addonMode: "window"|"background"|null`; `close()` also stops the headless Blender
- `shareBlenderBridge({ ..., headless })`: the holder role passes it to its bridge; a forwarder never starts one, and its forward time limit becomes the command's plus `forwardGraceMs` plus 60 s. `holdBridge({ ..., headless })` passes it. `blender/server.mjs` and the companion's `holdBridge` call pass `createHeadless({ command: headlessFromEnv(), ... })` when that isn't null and the server isn't a cloud child
- `blender_view dummy`: param `show: boolean` (required; `REQUIRED.blender_view.dummy = ["show"]`), description line `• dummy: show (true) or hide (false) a grey 5-stud R15 figure 4 studs left of the origin, facing -Y, to judge scale in renders. It is never exported, checked or changed by other actions. A Blender started without a window shows it.`; result `{ ok: true, shown, height: 5, location: [-4, 0, 0] }`; policy `"ok"`
- Add-on: `_headers()` adds `"x-blender-mode": "background" if bpy.app.background else "window"`. The dummy is one mesh `Scale reference` in collection `Scale reference`, custom property `gaxia_scale_ref = True`, materials `ScaleRef_Grey` `#A3A2A5` and `ScaleRef_Face` `#1B2A35`, built from boxes (size x,y,z at centre x,y,z): legs 1,1,2 at (-4.5,0,1) and (-3.5,0,1); torso 2,1,2 at (-4,0,3); arms 1,1,2 at (-5.5,0,3) and (-2.5,0,3); head 1.2,1.2,1 at (-4,0,4.5); face plate (`ScaleRef_Face`) 0.6,0.05,0.3 at (-4,-0.625,4.6). Hidden = `hide_render` and `hide_viewport` on the collection. `_obj(name)` raises `UserError("<name> is the scale reference: show or hide it with blender_view dummy")` for it; `scene_list` leaves it out of `objects` and adds `scale_reference: "shown"|"hidden"|None`; `scene_clear` keeps it; `export_check` without `names` skips it; default render targets (visible meshes) include it while shown. `("blender_view", "dummy")` is in `READ_ONLY` (no undo step)
- `headless_runner.py`: reads `--addon` after `--`, loads that file as a module (`importlib.util`), `bpy.ops.wm.read_factory_settings(use_empty=True)`, `view_dummy({"show": True})`, `_start()`, then loops `time.sleep(module._drain())` until a thread reading `sys.stdin.buffer` sees EOF, then `_stop()` and exits 0

Known limits, written in `blender-modeling` and the cloud README: without a window there is no viewport screenshot (`blender_view render` only; it renders with Cycles on the CPU, so judge shape, not colour); the windowless scene starts empty at each start and its work is lost when it quits, until step 3 lets cloud sessions save and export.

- [ ] **Step 1: Write the failing tests** in `server/test/blender-headless.test.mjs`. The fake runner polls the bridge with `x-blender-mode: background`, answers each command `{ ok: true, mode: "background" }`, prints `ready` to stderr, and exits on stdin's end; `command = { exe: process.execPath, args: [fakeRunner] }`:
  - `findBlender picks BLENDER_EXE, else the newest Blender`: folders `["Blender 4.2", "Blender 4.10", "Blender 5.0", "notes"]` -> the `Blender 5.0\\blender.exe` path; without `Blender 5.0` -> `Blender 4.10`; `BLENDER_EXE` that exists wins; nothing found -> null; `platform: "linux"` without `BLENDER_EXE` -> null
  - `headlessFromEnv is off with BLENDER_HEADLESS=off`: `"off"` and `"OFF"` -> null
  - `headlessCommand`: args deep-equal the list above; both files exist
  - `a command with no add-on starts Blender and runs once it polls`: fake start delayed 500 ms, command limit 200 ms -> result `{ ok: true, mode: "background" }`; one spawn
  - `no start while an add-on polls`: a window poller (no header) polling -> zero spawns, the window gets the command
  - `a window wins`: the fake runner holds a command; a window poller starts; the held answer still resolves its caller; the runner's stdin ends and it exits within 2 s; the next command goes to the window; `getStatus().addonMode === "window"`
  - `it ends after idleMs` (`idleMs: 300`): exits within 1 s after its last command; `getStatus().headless === "stopped"`
  - `a failed start is told once, then retried later`: a runner that writes `boom` to stderr and exits 1 -> `code: "BLENDER_START_FAILED"`, text contains `boom`; with `retryAfterMs: 500` a call 100 ms later fails at once with no new spawn; a call after 600 ms spawns again
  - `closing the holder ends it`: `bridge.close()` -> the runner exits
  - `forwarders and cloud children never start Blender`: holder A and forwarder B each given a spawn spy; B's command starts Blender through A only (A's spy 1, B's 0); `shareBlenderBridge({ cloud: true, headless })` never spawns
  - `the machine token and the device token stay out of its environment`: no env value equals either; `BLENDER_MCP_PORT` is the bridge's port
  - `the dummy action`: `validateBlenderCall("blender_view", { action: "dummy" })` matches `/missing \`show\`/`; `{ action: "dummy", show: false }` -> null; `checkCall("blender", "blender_view", { action: "dummy", show: true })` -> ok
  - In `blender/test/addon_headless.py` (bpy wheel, not CI): `_headers()["x-blender-mode"] == "background"`; `view_dummy({"show": True})` gives height 5 (bounds z 0..5) at x centre -4; `scene_list` has no `Scale reference` object and `scale_reference == "shown"`; `scene_transform` naming it returns an error containing `scale reference`; `scene_clear` keeps it; `export_check` without names skips it; `export_export` naming it errors; `view_dummy({"show": False})` sets `hide_render`; a render with it shown returns an image
- [ ] **Step 2: Run** `node --test test/blender-headless.test.mjs` - Expected: FAIL, module not found
- [ ] **Step 3: Implement** `headless.mjs`, the bridge changes, the runner and the add-on changes; then the docs
- [ ] **Step 4: Run** `npm test` in `server/` - Expected: 0 fail (the plugin-contract test finds the `dummy` handler; the policy test finds `dummy` classified)
- [ ] **Step 5: Run** the add-on's headless test - Expected: all pass
- [ ] **Step 6: By hand, Blender installed, on a free port** (`BLENDER_MCP_PORT`, a made-up `ROBLOX_MCP_TOKEN`, no Blender window open): start `node blender/server.mjs`, call `blender_model primitive kind=cube`: a `blender.exe` without a window appears and the call answers within 60 s; `blender_view render` shows the cube and the dummy; open Blender with the add-on on that port: the windowless one quits after its command, and the next call runs in the window. With `BLENDER_HEADLESS=off`, nothing starts and the call times out as today
- [ ] **Step 7: Commit** `feat(blender): Blender without a window, and a scale dummy`
