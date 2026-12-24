-- ---------------------------------------------------------------------------
-- Plugin UI: one toolbar button + the Gaxia RBX Tools island over the viewport
-- The plugin starts polling on load. The toolbar button's icon shows the live
-- state; clicking it shows/hides the island, whose panel holds Pause/Resume, the
-- AI sessions this window can pair with, and recent commands.
-- The island is Edit-mode only. A playtest loads the plugin again in its own
-- DataModels (RunService:IsRunning() is true there from load; the Edit copy's
-- stays false during a test). Those copies keep polling, since agents reach the
-- play session through them, but build no toolbar button and no island. The Edit
-- copy's is out of view while the viewport shows the game, and back on Stop.
-- ---------------------------------------------------------------------------

local hasPanel = not RunService:IsRunning()

local statusButton: PluginToolbarButton
if hasPanel then
    local toolbar = plugin:CreateToolbar("Gaxia RBX Tools")
    statusButton = toolbar:CreateButton(
        "Gaxia RBX Tools",
        "Show or hide the Gaxia RBX Tools island: connection, AI sessions and recent commands.",
        "rbxassetid://83497326633061"
    )
    statusButton.ClickableWhenViewportHidden = true
end

local running = false

-- Connection state for the toolbar icon and the panel. `state` is one of
-- "stopped" | "connecting" | "connected" | "waiting" (no MCP server yet) |
-- "disconnected" (polls failing). With two servers it is the better one's; each
-- one's own state, and why it is not connected, are in LINKS.
local ICON_CONNECTED    = "rbxassetid://98593193319832" -- green check
local ICON_DISCONNECTED = "rbxassetid://84462340885278" -- red X
local ICON_STOPPED      = "rbxassetid://83497326633061" -- pause

local STATE_ICONS = {
    stopped      = ICON_STOPPED,
    connecting   = ICON_DISCONNECTED,
    waiting      = ICON_DISCONNECTED,
    connected    = ICON_CONNECTED,
    disconnected = ICON_DISCONNECTED,
}

local statusState = "stopped"
local statusVersion = 0 -- bumped on every change; the panel redraws when it moves

local function setStatusVisual(state: string)
    statusState = state
    statusVersion += 1
    local icon = STATE_ICONS[state] or ICON_STOPPED
    if statusButton then
        pcall(function() statusButton.Icon = icon end)
    end
end

-- One server's state changed (or Pause/Resume): show the best of the two.
local function setLinkState(link: Link, state: string, reason: string?)
    local STATE_RANK = { connected = 4, connecting = 3, disconnected = 2, waiting = 1 }
    link.state = state
    link.reason = reason
    local best: Link = LINKS.here
    if LINKS.cloud.server and STATE_RANK[LINKS.cloud.state] > STATE_RANK[best.state] then
        best = LINKS.cloud
    end
    if running then setStatusVisual(best.state) end
end

-- Recent commands for the panel's activity list, newest last.
local ACTIVITY_LIMIT = 30
-- `expanded` is set by the panel when the user opens an error to read all of it.
local activity: { { tool: string, seconds: number, err: string?, at: number, who: string?, expanded: boolean? } } = {}
local activityVersion = 0
-- The command running now (os.clock() start, sender "label #tag"), for the
-- panel's Running strip; nil when idle.
local runningCommand: { tool: string, startedAt: number, who: string? }? = nil

-- `who` is the "label #tag" of the session that sent the command, if any.
local function noteActivity(tool: string, seconds: number, err: string?, who: string?)
    table.insert(activity, { tool = tool, seconds = seconds, err = err, at = os.time(), who = who })
    if #activity > ACTIVITY_LIMIT then table.remove(activity, 1) end
    activityVersion += 1
end

-- -- Command watchdog (anti-wedge) --------------------------------------------
-- Handlers run in their own scheduler-managed thread while THIS thread polls a
-- done flag. If a handler never completes (e.g. run_luau require()ing a
-- DataStore/MemoryStore-bound module in Edit mode - the 2026-09-05 wedge), the
-- watchdog returns a TIMEOUT result: the result still gets posted, the poll
-- loop survives, and the broker/MCP client unblocks. The orphaned thread may
-- still finish later - its late finish() is ignored. Control handlers never
-- yield, so there the watchdog is a pure safety net.
-- NOTE: deliberately a done-flag + task.wait poll, NOT a BindableEvent wakeup -
-- task.spawn runs a fast handler to completion BEFORE this thread reaches its
-- wait, so an event fired before anyone waits is LOST (lost-wakeup wedge, seen
-- live 2026-09-05). Polling is race-free; fast handlers never even enter the
-- loop because task.spawn already set done=true synchronously.
local HANDLER_TIMEOUT_S = 600 -- fallback when a command carries no timeout_s
local WATCHDOG_POLL_S = 0.05

local function executeWithTimeout(handler, payload, timeoutS, session: any?)
    local done = false
    local result = nil
    local function finish(r: any)
        if done then return end
        done = true
        result = r
    end
    task.spawn(function()
        if type(session) == "table" then
            sessionByThread[coroutine.running()] = session
        end
        local ok, r = pcall(handler, payload)
        if not ok and string.find(tostring(r), "RECORDING_BUSY", 1, true) then
            finish({ error = tostring(r), code = "RECORDING_BUSY" })
        elseif not ok then
            finish({ error = "handler crashed: " .. tostring(r) })
        elseif type(r) ~= "table" then
            finish({ ok = true })
        else
            finish(r)
        end
    end)
    if not done then
        local deadline = os.clock() + timeoutS
        while not done and os.clock() < deadline do
            task.wait(WATCHDOG_POLL_S)
        end
        if not done then
            finish({
                error = `command timed out after {timeoutS}s - handler still yielding (blocking API such as require/DataStore in Edit mode?). Executor recovered; the orphaned thread may still complete silently.`,
                code = "TIMEOUT",
                timed_out = true,
            })
        end
    end
    return result
end

-- `session` is the command's broker session; only the command loop passes it,
-- so a control command never acts as a session.
local function executeCommand(cmd, session: any?)
    local handler = handlers[cmd.type]
    if not handler then
        return { error = "unknown command: " .. tostring(cmd.type) }
    end
    local payload = cmd.payload or {}
    -- Per-command budget injected by the server (matches the tool's wall-clock
    -- deadline); clamped so a bogus value can neither stall (too long) nor cut
    -- legitimate work (too short).
    local timeoutS = math.clamp(tonumber(payload.timeout_s) or HANDLER_TIMEOUT_S, 10, 3600)
    return executeWithTimeout(handler, payload, timeoutS, session)
end

-- Why a poll failed, in words the user can act on. `isError` is false for "no
-- server yet", the normal state before an AI session starts.
local function describePollError(link: Link, server: Server, err: any): (string, boolean)
    local message = tostring(err)
    if link == LINKS.cloud then
        if string.find(message, "401", 1, true) then
            return "This PC is no longer paired with the cloud server (it was disconnected on the website). Pair it again.", true
        end
        if string.find(message, "ConnectFail", 1, true) or string.find(message, "HttpError", 1, true) then
            return `Can't reach {server.url}. It may be waking up; the plugin keeps trying.`, false
        end
        return message, true
    end
    if string.find(message, "401", 1, true) then
        return "Auth token mismatch: the MCP server rejected this plugin's token. Re-run the gaxia-rbx-tools setup, then reload this plugin.", true
    end
    if string.find(message, "ConnectFail", 1, true) or string.find(string.lower(message), "refused", 1, true) then
        return `No MCP server at {server.url} - it starts when an AI client with gaxia-rbx-tools opens a session.`, false
    end
    return message, true
end

-- POST a command result. A result HttpService can't encode (invalid UTF-8, mixed
-- tables...) is swapped for an error, so the caller gets an answer instead of
-- waiting out its timeout; so is one over Studio's limit for a post (1024 KB).
local function postResult(server: Server, path: string, id: string, result: any): (boolean, any)
    local encodeOk, body = pcall(function() return HttpService:JSONEncode(result) end)
    if not encodeOk then
        local reason = string.gsub(tostring(body), "[\128-\255]", "?")
        body = HttpService:JSONEncode({
            error = `the result could not be sent as JSON ({reason}) - return valid UTF-8 strings, numbers, booleans and plain tables`,
            code = "UNENCODABLE_RESULT",
        })
    end
    local function post(text: string): (boolean, any)
        return pcall(function()
            HttpService:PostAsync(server.url .. path .. id, text, Enum.HttpContentType.ApplicationJson, false, requestHeaders(server.token))
        end)
    end
    local ok, err = post(body)
    if not ok and string.find(string.lower(tostring(err)), "too large", 1, true) then
        post(HttpService:JSONEncode({
            error = `the command ran, but its result is {math.ceil(#body / 1024)} KB and Studio can send at most 1024 KB. Ask for less: fewer items, a narrower path or line range, or a smaller max_width.`,
            code = "RESULT_TOO_LARGE",
        }))
    end
    return ok, err
end

-- The servers don't know of each other, so the plugin keeps their commands apart:
-- one runs at a time, whichever server sent it. `commandThread` is the loop whose
-- command runs now; a loop that died holding the turn doesn't keep it.
local commandThread: thread? = nil

-- Waits up to `seconds` for the turn; false when another command still has it.
local function takeTurn(seconds: number): boolean
    local deadline = os.clock() + seconds
    while commandThread and coroutine.status(commandThread) ~= "dead" do
        if os.clock() >= deadline then return false end
        task.wait(WATCHDOG_POLL_S)
    end
    commandThread = coroutine.running()
    return true
end

-- Run one command from `link` when its turn comes, and answer it.
local function serveCommand(link: Link, server: Server, cmd: any)
    local payload = if type(cmd.payload) == "table" then cmd.payload else {}
    local budget = tonumber(payload.timeout_s) or 30
    local askedAt = os.clock()
    local result, seconds = nil, 0
    local session = cmd.session
    if link == LINKS.cloud then session = { label = "Cloud", tag = "cloud" } end
    local who = if link == LINKS.cloud then "Cloud"
        elseif type(session) == "table" and session.label ~= nil then `{session.label} #{session.tag}`
        else nil
    if takeTurn(budget / 2) then
        if running and link.server == server then
            -- What the wait took comes off the command's time, which the server counts too.
            if payload.timeout_s ~= nil then payload.timeout_s = budget - (os.clock() - askedAt) end
            -- With both servers connected the Studio is shared: undo steps back only
            -- over the caller's own steps (see withRecording).
            local other = if link == LINKS.cloud then LINKS.here else LINKS.cloud
            if type(session) == "table" and other.server and other.state == "connected" then session.shared = true end
            local ranAt = os.clock()
            runningCommand = { tool = tostring(cmd.type), startedAt = ranAt, who = who }
            result = executeCommand(cmd, session)
            runningCommand = nil
            seconds = os.clock() - ranAt
        else
            -- Paused (or this server was disconnected) while the poll was in flight: answer, don't act.
            result = { error = "Paused in this Studio window - press Resume in the Gaxia RBX Tools panel, then retry.", code = "PAUSED" }
        end
        commandThread = nil
    else
        local current = runningCommand
        result = {
            error = `Studio is busy with a command from its other server ({if current then current.tool else "unknown"}). Nothing was run; retry when it is done.`,
            code = "STUDIO_BUSY",
        }
    end
    local postOk, postErr = postResult(server, "/result/", cmd.id, result)
    local problem = if result.error ~= nil then tostring(result.error) else nil
    if not postOk then
        problem = `result not delivered: {tostring(postErr)}`
        warn(`[Gaxia RBX Tools] {cmd.type}: {problem}`)
    end
    noteActivity(tostring(cmd.type), seconds, problem, who)
end

-- Each server's command loop runs for the plugin's lifetime and idles while paused,
-- so Pause/Resume never leaves two loops polling one server with one id (the broker
-- would call the window contested and reassign it).
local function loop(link: Link)
    local lastProblem: string? = nil
    local lastServer: Server? = nil
    while true do
        -- `script test` runs scripts in a separate Studio started from the
        -- command line; its harness sets this attribute so that copy of the
        -- plugin stays off the server (it would show up as another window).
        local server = link.server
        if not running or not server or game:GetAttribute("GaxiaRbxToolsHeadless") then
            task.wait(PAUSED_INTERVAL)
            continue
        end
        if server ~= lastServer then
            lastServer = server
            lastProblem = nil
        end
        -- A reply counts only while its server is still this link's.
        local function markConnected()
            lastProblem = nil
            if running and link.server == server and link.state ~= "connected" then
                setLinkState(link, "connected")
                print(`[Gaxia RBX Tools] Connected to {server.url}`)
            end
        end
        if link.state ~= "connected" then
            -- An idle long-poll only returns after ~10 s, so a quick token-checked
            -- request shows the connection first.
            local reachable = pcall(function()
                return HttpService:GetAsync(server.url .. "/studio/sessions", true, requestHeaders(server.token))
            end)
            if reachable then markConnected() end
            if not running or link.server ~= server then continue end
        end
        local startedAt = os.clock()
        local ok, response = pcall(function()
            return HttpService:GetAsync(server.url .. "/poll", true, requestHeaders(server.token, true))
        end)
        if ok then
            markConnected()
            local cmd
            if response and response ~= "" and response ~= "{}" then
                pcall(function() cmd = HttpService:JSONDecode(response) end)
            end
            if type(cmd) == "table" and cmd.id then
                serveCommand(link, server, cmd)
                -- No wait: fetch the next queued command right away.
            elseif os.clock() - startedAt < 1 then
                -- A quick empty reply rather than a long-poll timeout: don't spin.
                task.wait(POLL_INTERVAL)
            end
        else
            local problem, isError = describePollError(link, server, response)
            if running and link.server == server and problem ~= lastProblem then
                lastProblem = problem
                local wasConnected = link.state == "connected"
                local line = `[Gaxia RBX Tools] {if wasConnected then "Disconnected - " else ""}{problem}`
                if isError or wasConnected then warn(line) else print(line) end
                setLinkState(link, if isError then "disconnected" else "waiting", problem)
            end
            task.wait(RETRY_INTERVAL)
        end
    end
end

-- -- Control loop --
-- A SECOND, independent poll loop on a short interval. Unlike the command loop
-- (which yields for the full duration of a long handler such as
-- ExecutePlayModeAsync), the control loop only ever dispatches __assign_studio_id
-- / __stop_play - handlers that just SetSetting/mutate an upvalue and return - so
-- it stays responsive during play mode. This is the channel that delivers
-- cross-session play-stop and same-id collision reassignment. It never touches
-- the link's state. In inline mode the broker 404s
-- /studio/control-poll; the pcall swallows it and the loop idles harmlessly.
local function controlLoop(link: Link)
    while true do
        local server = link.server
        if running and server and not game:GetAttribute("GaxiaRbxToolsHeadless") then
            local ok, response = pcall(function()
                return HttpService:GetAsync(server.url .. "/studio/control-poll", true, requestHeaders(server.token))
            end)
            if ok and response and response ~= "" and response ~= "{}" then
                local decoded
                local decodeOk = pcall(function() decoded = HttpService:JSONDecode(response) end)
                if decodeOk and decoded and decoded.id and link.server == server then
                    postResult(server, "/studio/result/", decoded.id, executeCommand(decoded))
                end
            end
            task.wait(CONTROL_POLL_INTERVAL)
        else
            task.wait(PAUSED_INTERVAL)
        end
    end
end
