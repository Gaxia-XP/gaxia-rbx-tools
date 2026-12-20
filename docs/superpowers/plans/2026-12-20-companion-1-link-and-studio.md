# Companion, step 1: the link and Studio - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cloud session drives Studio through a companion program on the PC, paired once from the island, with no Claude session open on the PC.

**Architecture:** The companion long-polls the cloud and starts the existing `server/server.mjs` once per cloud session, passing MCP messages between the two. On the cloud, the MCP SDK's `Client` talks to that child over the link, behind the session's own MCP `Server`. The plugin pairs through the local broker, which keeps a small mailbox for the companion.

**Tech Stack:** Node 22+ ESM, `@modelcontextprotocol/sdk` (installed, 1.29), `node:test`, Luau plugin. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-20-companion-design.md` (this plan is step 1 of its "Order of work"; steps 2-4 get their own plans)

## Global Constraints

- Windows first. The companion opens no port to the network: loopback and a named pipe only.
- Default cloud address: `https://rbx.gaxia-studio.com`.
- At most 6 cloud sessions; a child ends after 30 minutes idle.
- At most once: no message is handed over twice, none is re-sent after its answer was lost.
- The device token never reaches the plugin, a child server or a log.
- Step 1 refuses every action that names a PC file, every Blender tool, and `monetize` writes.
- Local-only users see no change: `cd server && npm test` passes with the existing tests unedited, except where a task names one.
- Plugin source stays ASCII, under 200 live locals, with the checks in `CLAUDE.md` green.
- The existing direct link (plugin to cloud) keeps working for pairings made before.
- Commit only the files a task names, by path: other sessions work in this repository.

## Review Focus

- The PC sleeps while a command runs: the caller gets `OUTCOME_UNKNOWN`, the command isn't run again on wake, and the link comes back by itself. (Task 5, Task 6)
- The cloud server restarts under a running companion: old children end, new sessions work without pairing again. (Task 6)
- The broker port is held by an older local server without the companion routes: the island says the companion isn't reachable, nothing errors in a loop. (Task 8, Task 9)
- A second copy of the companion starts (double sign-in, manual start): it exits and the first keeps working. (Task 8)
- A Windows user name with Thai letters or spaces: install, start at sign-in and start of a child all work. (Task 10)

## File Structure

| File | Responsibility |
| --- | --- |
| `server/lib/companion-policy.mjs` (new) | Which tool actions a cloud session may use. Read by the cloud (what to list) and the companion (what to pass) |
| `server/lib/registry.mjs`, `server/lib/broker-client.mjs` | Cloud sessions: own kind, no effect on auto-pair, join by themselves; `holdBroker` |
| `server/lib/broker-core.mjs` | Companion mailbox routes |
| `server/cloud/companion-relay.mjs` (new) | The cloud end of the link |
| `server/cloud/companion-session.mjs` (new) | One cloud MCP session that runs through a companion |
| `server/cloud/app.mjs`, `store-*.mjs`, `pages.mjs`, `sql/002_companion.sql` | Device kinds, pairing, choosing the path |
| `companion/settings.mjs`, `child.mjs`, `link.mjs`, `pairing.mjs`, `main.mjs`, `install.mjs` (new) | The program on the PC |
| `plugin/GaxiaRbxTools.lua` | The Cloud row pairs the companion |

---

### Task 1: What a cloud session may do

**Files:**
- Create: `server/lib/companion-policy.mjs`
- Test: `server/test/companion-policy.test.mjs`

**Interfaces:**
- Produces: `POLICY: { roblox: {[tool]: {[action]: "ok"|"files"|"off"}}, blender: {...} }`; `checkCall(server: "roblox"|"blender", name: string, args: object) -> { ok: true } | { ok: false, code, message }`; `allowedTools(tools, server) -> tools` (each `action` enum cut to the "ok" ones, tools with none left out; `design` disappears).

Values: every action of every tool is `"ok"` except
- `"files"`: `script` sync, sync_pull, sync_status, sync_release, test; `asset` upload, import; all of `design`
- `"off"`: `monetize` create, update, settings; all Blender tools (`blender_python` has no actions: use the key `"*"`)

- [ ] **Step 1: Write the failing tests**

```js
test("every action of every tool is classified", () => {
  for (const [server, tools] of [["roblox", TOOLS], ["blender", BLENDER_TOOLS]])
    for (const t of tools)
      for (const a of t.inputSchema.properties.action?.enum ?? ["*"])
        assert.ok(["ok", "files", "off"].includes(POLICY[server][t.name]?.[a]), `${t.name} ${a} is not classified`);
});
test("checkCall", () => {
  assert.deepEqual(checkCall("roblox", "explore", { action: "tree" }), { ok: true });
  assert.equal(checkCall("roblox", "asset", { action: "import", file: "C:/x.glb" }).code, "FILES_OFF");
  assert.equal(checkCall("roblox", "monetize", { action: "create" }).code, "ACTION_OFF");
  assert.equal(checkCall("blender", "blender_python", { code: "1" }).code, "ACTION_OFF");
  for (const bad of [["roblox", "nope", {}], ["roblox", "explore", { action: "__proto__" }], ["roblox", "explore", {}], ["other", "explore", { action: "tree" }]])
    assert.equal(checkCall(...bad).code, "ACTION_UNKNOWN");
});
test("allowedTools hides what is refused and stays Gemini-safe", () => {
  const tools = allowedTools(TOOLS, "roblox");
  assert.ok(!tools.some((t) => t.name === "design"));
  assert.deepEqual(tools.find((t) => t.name === "asset").inputSchema.properties.action.enum, ["search", "info", "insert", "scan", "kit_audit"]);
  assert.ok(tools.find((t) => t.name === "studio").inputSchema.properties.action.enum.includes("lease"));
  assert.equal(JSON.stringify(tools).match(/"(oneOf|anyOf|allOf|\$ref)"/), null);
});
```

- [ ] **Step 2: Run** `cd server && node --test test/companion-policy.test.mjs` - Expected: FAIL, module not found
- [ ] **Step 3: Implement.** Look actions up with `Object.hasOwn`. Messages: FILES_OFF "`<tool> <action>` works on files on the PC, which cloud sessions can't use yet."; ACTION_OFF "`<tool> <action>` is switched off for cloud sessions."
- [ ] **Step 4: Run it again** - Expected: 3 pass
- [ ] **Step 5: Commit** `feat(companion): what a cloud session may do`

### Task 2: Cloud sessions in the local broker

**Files:**
- Modify: `server/lib/registry.mjs` (`maybeAutoPair`, `resolveTarget`), `server/lib/broker-client.mjs` (`register`)
- Test: `server/test/cloud-kind.test.mjs` (new)

**Interfaces:**
- Produces: env `ROBLOX_MCP_SESSION_KIND=cloud` makes `register()` send `kind: "cloud"` (any other value: `"roblox"`). `ROBLOX_MCP_SESSION_NAME` (exists) sets the label. `holdBroker({ port, host, authToken, brandPrefix, retryMs = 5000 }) -> { stop(): Promise<void>, readonly holding: boolean }` in `broker-client.mjs`: binds the broker with `tryListenBroker`; while another process has the port, tries again every `retryMs`. It registers no session.

Rules: `maybeAutoPair` counts only sessions whose kind isn't `cloud`. In `resolveTarget`, after auto-pair fails: a `cloud` session with no pair and no join, when exactly one Studio (not a play copy) is live, calls `join(sessionId, studioId, t)` and returns `via: "join"`. A Studio the user disconnected it from (`blocked`) is not joined again.

- [ ] **Step 1: Write the failing tests** against `createRegistry({ now, thresholds: {} })`:
  - `a cloud session doesn't stop a local one from auto-pairing`: one live cloud session, one local, one Studio: `maybeAutoPair` pairs the local one
  - `a cloud session joins the only Studio`: with a local owner, `resolveTarget(cloudId)` gives `{ ok: true, via: "join" }` and the owner keeps `roleIn` `"owner"`
  - `with two Studios it must pick`: `error: "NO_TARGET"`, two candidates
  - `after the user disconnects it, it stays out`: `unpairStudio(studioId, t, cloudId)`, then `resolveTarget(cloudId)` has an `error`
  - `holdBroker takes the port over`: a plain broker on a free port, `holdBroker({ retryMs: 50 })` has `holding === false`; close the first; within 2 s `holding === true`, and `GET /studio/sessions` lists no session
- [ ] **Step 2: Run** `node --test test/cloud-kind.test.mjs` - Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `npm test` in `server/` - Expected: 0 fail
- [ ] **Step 5: Commit** `feat(broker): cloud sessions join by themselves and don't affect auto-pair`

### Task 3: The companion's mailbox in the broker

**Files:**
- Modify: `server/lib/broker-core.mjs` (`dispatch`, `brokerTokenGuarded`)
- Test: `server/test/broker-companion.test.mjs` (new)

**Interfaces:**
- Produces, all behind the machine token (`x-mcp-token`), kept in memory:
  - `POST /companion/report` body `Report = { state: "unpaired"|"pairing"|"connecting"|"connected"|"revoked"|"offline", version, server, device?, code?, pair_url?, expires_at?, message? }` -> `{ ok: true, requests: Request[] }`, emptied on read
  - `GET /studio/companion` -> `{ ok: true, running: false }`, or `{ ok: true, running: true, ...Report }` while the last report is under 10 s old
  - `POST /studio/companion` body `Request = { action: "pair"|"cancel"|"unpair", server? }` -> `{ ok: true }`; `409 { error, code: "COMPANION_NOT_RUNNING" }` when not running; `400` for another action

- [ ] **Step 1: Write the failing tests** with `startCore({ authToken: "t" })` as in `broker-core.test.mjs`: each route answers 401 without the token; not running before a report and again 10 s after one (advance the clock); a request reaches the next report exactly once; unknown report fields (add `token: "rbp_x"`) are not echoed by `GET /studio/companion`
- [ ] **Step 2: Run it** - Expected: FAIL with 404
- [ ] **Step 3: Implement.** Copy only the fields of `Report`, each cut to 300 characters.
- [ ] **Step 4: Run** `npm test` - Expected: 0 fail
- [ ] **Step 5: Commit** `feat(broker): a mailbox between the panel and the companion`

### Task 4: Device kinds on the cloud

**Files:**
- Create: `server/cloud/sql/002_companion.sql`
- Modify: `server/cloud/store-memory.mjs`, `store-postgres.mjs`, `app.mjs` (`routePairing`, `/pair`), `pages.mjs` (`pairPage`, `homePage`)
- Test: `server/test/cloud.test.mjs` (add)

**Interfaces:**
- Produces: `putPending({..., kind})`; `pendingByToken` and `deviceByToken` results, `listDevices` rows and `approvePending` carry `kind: "studio"|"companion"`; `pendingByCode(codeHash, now) -> { label, kind } | null`; `companionOf(userId) -> { id, name } | null`. `POST /studio/pair/start` takes `kind` (`"companion"`, anything else is `"studio"`).

SQL: `alter table rbx_cloud.plugin_devices add column if not exists kind text not null default 'studio' check (kind in ('studio','companion'));` and the same for `pair_requests`; a unique index on `plugin_devices(user_id) where kind = 'companion' and revoked_at is null`.

Approving a companion when one is active: the pair page shows `คอมเครื่อง "<name>" ใช้อยู่ จับคู่เครื่องนี้แทนไหม` and a checkbox `replace`; without it the POST answers 400 with that page. With it, the old one is revoked in the same transaction and `forgetDevice` is called.

- [ ] **Step 1: Write the failing tests:** a companion pairing gives `deviceByToken(...).kind === "companion"`; a second one without `replace` is refused and the first still works; with `replace=1` the first token is refused (401) and `companionOf` is the second; a Studio pairing is unchanged and needs no confirmation
- [ ] **Step 2: Run** `node --test test/cloud.test.mjs` - Expected: the new ones FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run it again** - Expected: all pass
- [ ] **Step 5: Commit** `feat(cloud): companion devices, one active per account`

### Task 5: The cloud end of the link

**Files:**
- Create: `server/cloud/companion-relay.mjs`
- Test: `server/test/companion-relay.test.mjs`

**Interfaces:**
- Consumes: `store.deviceByToken` (Task 4), `sendJson` from `relay.mjs`, `createCommandQueue` and `readBody` from `http-bridge.mjs`
- Produces: `createCompanionRelay({ store, now, pollHoldMs = 20000, offlineMs = 45000, maxBodyBytes = 16 MiB, log }) -> { handle(req, res, path): Promise<boolean>, online(deviceId): { version } | null, open(deviceId, { session, server, client }): Channel, forgetDevice(deviceId), sweep(), close() }`
- `Channel` is an MCP SDK `Transport`: `start()`, `send(message)`, `close()`, `onmessage`, `onclose`, `onerror`
- Wire, with the device token in `x-mcp-token`:
  - `POST /companion/poll` body `{ boot, poll, ack, version }` -> `{ relay, events: Event[] }`. `boot`: an id the companion makes at start. `poll`: an integer from 1, one higher for each poll of that `boot`; one at or below the highest seen gets 409 `{ code: "OLD_POLL" }` and changes nothing, so a poll a proxy delivers late can't undo a newer one's answer. `relay`: an id this relay makes at start. `ack`: the highest `seq` received from this `relay` (0 for a new one); run nothing from the answer of a poll that was given up
  - `Event = { seq, session, server, type: "open", client } | { seq, session, server, type: "message", message } | { seq, session, server, type: "close" }`
  - `POST /companion/messages` body `{ boot, batch, items: ({ session, server, message } | { session, server, closed: true })[] }` -> `{ ok: true }`; a `batch` already seen from this `boot` is answered the same and ignored

What a waiting request gets, as a JSON-RPC error `{ code: -32000, message, data: { code } }` through `onmessage`:

| Case | `data.code` |
| --- | --- |
| Companion not polling for `offlineMs` when `send` is called | `COMPANION_OFFLINE` |
| Its event was written to a poll, but the next poll's `ack` is lower | `NOT_DELIVERED` (nothing ran) |
| Delivered, then a poll with another `boot`, or no poll for `offlineMs` | `OUTCOME_UNKNOWN` |

An event leaves the queue when it is written to a poll, whatever happens to that response.

- [ ] **Step 1: Write the failing tests** over real HTTP with a hand-written companion (`fetch`): an event arrives once, in order; the three rows of the table; a repeated `batch` reaches `onmessage` once; a token of kind `studio` gets 403 on both routes, a bad one 401; a message for another device's session is ignored; `forgetDevice` ends a parked poll with 401 and calls `onclose`. For the sleep case, set `offlineMs: 200`, deliver a request, stop polling, expect `OUTCOME_UNKNOWN`, poll again with the same `boot`: no event is repeated, and the late answer is dropped.
- [ ] **Step 2: Run it** - Expected: FAIL, module not found
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run it again** - Expected: all pass
- [ ] **Step 5: Commit** `feat(cloud): the link to a companion`

### Task 6: The PC end: children and link

**Files:**
- Create: `companion/settings.mjs`, `companion/child.mjs`, `companion/link.mjs`
- Test: `server/test/companion-link.test.mjs` (under `server/test` so `npm test` and CI run it)

**Interfaces:**
- Consumes: the wire of Task 5, `checkCall` (Task 1), the env of Task 2
- Produces:
  - `openSettings(file = %LOCALAPPDATA%/Roblox-MCP/companion.json) -> { get(): { server, token?, device? }, set(patch), clearPairing() }`; written to a temporary file and renamed, mode `0600`; a file that can't be parsed counts as empty
  - `startChild({ server, session, client, onMessage, onExit }) -> { send(message), stop() }`: spawns `process.execPath` with `[server/server.mjs]`, `windowsHide: true`, framed with `ReadBuffer` and `serializeMessage` of the SDK's `shared/stdio.js`. Env: `PATH`, `SystemRoot`, `TEMP`, `LOCALAPPDATA`, `USERPROFILE`, `APPDATA`, `ProgramFiles`, plus `CLAUDE_CODE_SESSION_ID=cloud-<session>`, `ROBLOX_MCP_SESSION_KIND=cloud`, `ROBLOX_MCP_SESSION_NAME="Cloud - <client>"`. `stop()` ends stdin, then kills after 3 s
  - `createLink({ server, token, version, fetch, spawnChild = startChild, maxSessions = 6, idleMs = 30 min, onState }) -> { start(), stop(): Promise<void> }`; `onState("connecting"|"connected"|"offline"|"revoked")`

Behaviour: a `tools/call` request that `checkCall` refuses is answered by the link as a tool result `{ isError: true, content: [{ type: "text", text: JSON.stringify({ error: message, code }) }] }` and never reaches the child. `server: "blender"` is refused at `open`. A seventh session ends the one idle longest that has no request waiting; when all are busy, its requests get `TOO_MANY_SESSIONS`. A changed `relay` id stops every child. 401 stops the link with `revoked`. Other failures back off from 1 s to 30 s. Answers are re-posted with the same `batch` until accepted, at most 100 waiting.

- [ ] **Step 1: Write the failing tests** with Task 5's relay on a real port and a fake child:
  - a request goes to the child and its answer back; a refused call never reaches the child
  - the environment given to a child contains no value equal to the device token
  - a seventh session ends the longest idle; with six busy it gets `TOO_MANY_SESSIONS`
  - the cloud restarts (close the relay, start another on the same port): children stopped, a new session works
  - `messages` fails twice with 503: the answer arrives once
  - 401: state `revoked`, children stopped, no more polls in the next second
- [ ] **Step 2: Run it** - Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `npm test` - Expected: 0 fail
- [ ] **Step 5: Commit** `feat(companion): child servers and the link`

### Task 7: Cloud sessions through a companion

**Files:**
- Create: `server/cloud/companion-session.mjs`
- Modify: `server/cloud/app.mjs` (`newSession`, `handle`, `sweep`, `close`, revoke routes)
- Test: `server/test/companion-session.test.mjs`

**Interfaces:**
- Consumes: `createCompanionRelay` (Task 5), `companionOf` (Task 4), `allowedTools` (Task 1)
- Produces: `createCompanionSession({ relay, deviceId, server, session, log, saveGif }) -> { tools(): Tool[], callTool(req): Promise<result>, close() }`

Behaviour: the path is chosen on each `tools/list` and `tools/call`: a companion device means the companion, else today's runner. When it changes, the server sends `tools/list_changed` (add that capability). The first call opens a channel and connects an SDK `Client` with the real client's name and, when it has it, the elicitation capability; `ElicitRequestSchema` is forwarded to `server.elicitInput`. Calls use a 20-minute timeout. A closed channel is reopened on the next call. Link errors become tool results `{ error, code }` with `isError`; texts:
- `COMPANION_OFFLINE`: "The companion on <device> isn't running or has no internet. Turn the PC on and sign in to Windows; it starts by itself."
- `NOT_DELIVERED`: "The command didn't reach the PC. Nothing ran; try again."
- `OUTCOME_UNKNOWN`: "The PC went away while this ran. It may have finished: check the place before trying again."

`studio status` results get a `hint` when the companion's version is older (`versionHint`). An `image/gif` block in a result is stored with `saveGif`, and `gif` in the JSON text becomes that link. Each call is audited as `{ type: "<tool> <action>", ok }` with the device id.

- [ ] **Step 1: Write the failing tests**, extending the helpers of `cloud.test.mjs`, with a real link (Task 6) and a fake child that serves two tools: paired with a companion the list has `studio lease` and no `design`; a call returns the child's result; a child's elicitation reaches the MCP client and the answer goes back; with only a Studio device the old path is used; each error text; revoking on the website fails the next call with `COMPANION_OFFLINE` or falls back to the Studio path when a Studio device is left; the audit row has no arguments
- [ ] **Step 2: Run it** - Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `npm test` - Expected: 0 fail
- [ ] **Step 5: Commit** `feat(cloud): sessions run through the companion`

### Task 8: The program: pairing, one copy, main

**Files:**
- Create: `companion/pairing.mjs`, `companion/main.mjs`
- Test: `server/test/companion-main.test.mjs`

**Interfaces:**
- Consumes: Tasks 2 (`holdBroker`), 3 (mailbox), 4 (pair routes), 6
- Produces: `createPairing({ settings, fetch, onPaired, onChange }) -> { start(server), cancel(), unpair(), report(): Partial<Report> }`; `runCompanion({ settings, brokerPort, pipeName, fetch, log }) -> { stop(): Promise<void> }`; pipe `\\.\pipe\gaxia-rbx-companion-<user name hash>` answering the lines `status` (JSON) and `stop`

Behaviour: reports every 2 s to the broker on loopback, every 10 s after a 404 (older broker) or a refused connection, logging each such state once. Pairing accepts `https://host[:port]`, and `http` only for localhost; polls `pair/status` every 3 s; a code dies after 10 minutes. `unpair` forgets the token here and calls `POST /companion/unpair` on the cloud (add it to Task 5's `handle`: revokes the calling device). A pipe name already taken means a copy runs: log one line and exit 0. Log file `companion.log` beside the settings, cut to its last 1 MB at start, without tokens or codes.

- [ ] **Step 1: Write the failing tests** (cloud app and broker on free ports, a pipe name per test): pair end to end: request through `POST /studio/companion`, code in `GET /studio/companion`, approve on the web, state `connected`; the token appears in no report and not in the log; `unpair` makes the cloud refuse the token; an expired code gives state `unpaired` with a message; a second `runCompanion` on the same pipe exits and the first still answers `status`; against a broker that answers 404, one log line in 3 s
- [ ] **Step 2: Run it** - Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `npm test` - Expected: 0 fail
- [ ] **Step 5: Commit** `feat(companion): pairing and the program itself`

### Task 9: The island's Cloud row

**Files:**
- Modify: `plugin/GaxiaRbxTools.lua` (`buildCloudPairing`, `renderStatus`, `panelLoop`)
- Test: `plugin/test/companion-row.test.luau` (new), `plugin/test/run.mjs`

**Interfaces:**
- Consumes: `GET`/`POST /studio/companion` (Task 3)
- Produces: pure `companionRow(reply: any?, direct: boolean): { hue: string, detail: string, action: string?, form: boolean }`

| Reply | hue | detail | action |
| --- | --- | --- | --- |
| nil (no broker, or 404) or `running = false` | dim | `The companion isn't running on this PC.` | nil |
| `unpaired` | dim | `Not connected` or `message` | Connect |
| `pairing` | amber | `Waiting for you to enter the code` | Cancel |
| `connecting`, `offline` | amber | `Connecting` / `No connection to <host>. Trying again.` | Disconnect |
| `connected` | green | `Connected` middle dot `<host>` | Disconnect |
| `revoked` | red | `This PC was disconnected on the website.` | Pair again |

The form, code and link work as now, fed by the reply; the button posts `pair`, `cancel` or `unpair`. With a direct pairing from before and no companion running, the row shows that link as today with Disconnect and no new direct pairing can be made. Asked every 1.5 s while the panel is open, every 10 s otherwise. The island line counts Cloud when the companion is `connected`.

- [ ] **Step 1: Write the failing tests:** one check per table row, and `direct = true` with nil
- [ ] **Step 2: Run** `node plugin/test/run.mjs` - Expected: FAIL
- [ ] **Step 3: Implement**; remove the plugin's own calls to `/studio/pair/start` and `/studio/pair/status`
- [ ] **Step 4: Run** every plugin check in `CLAUDE.md` - Expected: green, at most 197 live locals
- [ ] **Step 5: Look at it in a separate Studio** on a blank place: not running, code shown, connected, revoked, in both themes
- [ ] **Step 6: Commit** `feat(plugin): the Cloud row pairs the companion`

### Task 10: Installing it

**Files:**
- Create: `companion/install.mjs`
- Modify: `skills/setup/SKILL.md`, `server/cloud/README.md`, `README.md`, `CLAUDE.md`, `server/server.mjs` (status hint)
- Test: `server/test/companion-install.test.mjs`

**Interfaces:**
- Produces: `node companion/install.mjs [install|status|stop|uninstall]`; `installPlan({ source, home, node, version }) -> { copy: string[], target, runValue }`

Behaviour: copies `server` (without `cloud`, `test`), `blender`, `companion`, `luau-lsp` and `launch.mjs` to `%USERPROFILE%\.gaxia-rbx-tools\<version>`, installs the server's dependencies with `launch.mjs server/server.mjs --install-only`, stops a running copy over the pipe, sets `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` value `GaxiaRbxCompanion` to `conhost.exe --headless "<node>" "<target>\companion\main.mjs"`, starts it, and removes older version folders once the new copy answers `status`. If it doesn't within 15 s, the old value is put back and the command fails saying so. `uninstall` unpairs, removes the value and the folders. It changes no file outside those.

The setup skill gives the command to the user to run in their own PowerShell, and never runs it itself: programs started by the Claude app can see a private copy of the registry. `studio status` gets a `hint` when the companion's reported version is older than the server.

- [ ] **Step 1: Write the failing tests:** `installPlan` for `home = "C:\\Users\\สมชาย ใจดี"` quotes both paths and leaves out `cloud` and `test`; a child server copied to a folder with that name starts and answers `initialize`; a failed start restores the old value (registry and process calls injected)
- [ ] **Step 2: Run it** - Expected: FAIL
- [ ] **Step 3: Implement and write the docs**
- [ ] **Step 4: Run** `npm test` and `claude plugin validate .claude-plugin/plugin.json` - Expected: green
- [ ] **Step 5: Commit** `feat(companion): install, start at sign-in, uninstall`

### Task 11: The whole path, then the real one

**Files:**
- Create: `server/test/companion-e2e.test.mjs`

- [ ] **Step 1: Write the test:** real cloud app (memory store), real `runCompanion`, real `server/server.mjs` children and broker on free ports, a fake plugin polling the broker, a real MCP client. Check: `explore tree` returns the fake plugin's answer with no local session; a local session's lease stops the cloud session's write (`isError`, names the holder); `asset import` is refused with `FILES_OFF`; two cloud sessions show as two sessions of the Studio
- [ ] **Step 2: Run** `npm test` on Windows - Expected: 0 fail
- [ ] **Step 3: Commit** `test(companion): end to end`
- [ ] **Step 4: Ask the owner before each of these, in this order:** run `002_companion.sql`; deploy the cloud server; run the install command; pair from the island
- [ ] **Step 5: Check with the owner, all Claude sessions on the PC closed:** from claude.ai, `studio status` and a small edit in an open place; sleep the PC during a call and wake it; restart the PC and call again without starting anything but Studio
