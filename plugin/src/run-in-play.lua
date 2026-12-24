-- ---------------------------------------------------------------------------
-- run_script_in_play_mode
-- Wraps user code in a test runner that captures logs, honors a timeout,
-- and calls StudioTestService:EndTest({...}) to surface results back to us.
-- The return value of ExecutePlayModeAsync IS the table passed to EndTest.
-- With client_code (gameplay-03), a LocalScript in StarterPlayerScripts runs
-- a second body on the player's client and reports over a RemoteEvent that
-- the runner makes at runtime; the report comes back as the result's `client`.
-- ---------------------------------------------------------------------------
do
-- safeText(v, max), pasted into both injected scripts: `v` as short, valid
-- UTF-8 text. At most `max` bytes, cut on a character boundary and never
-- inside an escape; bytes that aren't UTF-8 shown as \xHH; NaN and inf
-- spelled out; tables 3 levels deep.
local SAFE_TEXT_SOURCE = [==[
local function safeText(v, max)
    local function show(x, depth)
        local t = typeof(x)
        if t == "number" then
            if x ~= x then
                return "nan"
            elseif x == math.huge then
                return "inf"
            elseif x == -math.huge then
                return "-inf"
            end
            return tostring(x)
        elseif t == "string" then
            local s = string.sub(x, 1, max + 1)
            return if depth == 0 then s else string.format("%q", s)
        elseif t == "Instance" then
            return x:GetFullName()
        elseif t == "table" then
            if depth >= 3 then
                return "{...}"
            end
            local parts = {}
            local n = 0
            for k, item in x do
                n += 1
                if n > 20 then
                    table.insert(parts, "...")
                    break
                end
                table.insert(parts, (if k == n then "" else "[" .. show(k, depth + 1) .. "]=") .. show(item, depth + 1))
            end
            return "{" .. table.concat(parts, ", ") .. "}"
        end
        return tostring(x)
    end
    local ok, s = pcall(show, v, 0)
    if not ok or type(s) ~= "string" then
        s = "<unprintable>"
    end
    -- Escapes only add bytes, so the first max + 1 are all that can show
    s = string.sub(s, 1, max + 1)
    if not utf8.len(s) then
        local parts = {}
        local i = 1
        while i <= #s do
            local n, bad = utf8.len(s, i)
            if n or not bad then
                table.insert(parts, string.sub(s, i))
                break
            end
            table.insert(parts, string.sub(s, i, bad - 1))
            table.insert(parts, string.format("\\x%02X", string.byte(s, bad)))
            i = bad + 1
        end
        s = table.concat(parts)
    end
    if #s <= max then
        return s
    end
    -- max - 3 bytes and "...": back to the start of the character holding
    -- byte max - 2, or of a \xHH escape it would split
    local cut = utf8.offset(s, 0, max - 2) or (max - 2)
    for at = math.max(cut - 3, 1), cut - 1 do
        if string.sub(s, at, at + 1) == "\\x" then
            cut = at
            break
        end
    end
    return string.sub(s, 1, cut - 1) .. "..."
end
]==]

-- The server runner (MCPTestScript). With CLIENT_TIMEOUT it also makes the
-- channel and waits for the client's report until CLIENT_TIMEOUT s after its
-- start. It stands down in a test that carries another run's nonce in its
-- test args, and never runs in a published game. Test args without a nonce
-- (or a GetTestArgs that fails) run as before: whether GetTestArgs hands a
-- server Script our args is unconfirmed until live-test step 1b, and failing
-- closed there would hang every `playtest run`.
local SERVER_RUNNER_SOURCE = [==[
local StudioTestService = game:GetService("StudioTestService")
local LogService       = game:GetService("LogService")
local RunService       = game:GetService("RunService")

if not RunService:IsStudio() or not RunService:IsRunning() then return end
do
    local argsOk, args = pcall(function() return StudioTestService:GetTestArgs() end)
    if argsOk and type(args) == "table" and type(args.mcp_run) == "string"
        and args.mcp_run ~= __RUN_NONCE__ then return end
end

-- The body comes before the runner's own locals, so a global it sets (say
-- `finished = true`) can't overwrite them
local __mcpBody = function()
__BODY__
end

local TIMEOUT = __TIMEOUT__
local RUN_NONCE = __RUN_NONCE__
local CLIENT_TIMEOUT = __CLIENT_TIMEOUT__

local TYPE_MAP = {
    [Enum.MessageType.MessageOutput]  = "output",
    [Enum.MessageType.MessageInfo]    = "info",
    [Enum.MessageType.MessageWarning] = "warning",
    [Enum.MessageType.MessageError]   = "error",
}

__SAFE_TEXT__

local logs = {}
local conn = LogService.MessageOut:Connect(function(msg, msgType)
    if msg:sub(1, 5) == "[MCP]" then return end
    table.insert(logs, { level = TYPE_MAP[msgType] or "output", message = msg })
end)

local startTime = os.clock()
local isTimeout = false
local finished = false

local channel = nil
local clientReport = nil
if CLIENT_TIMEOUT then
    channel = Instance.new("RemoteEvent")
    channel.Name = "__MCP_Chan_" .. RUN_NONCE
    channel.OnServerEvent:Connect(function(_, report)
        if clientReport ~= nil or type(report) ~= "table" then return end
        local clientLogs = {}
        if type(report.logs) == "table" then
            for i, e in ipairs(report.logs) do
                if i > 50 then break end
                if type(e) == "table" then
                    table.insert(clientLogs, { level = safeText(e.level, 20), message = safeText(e.message, 1000) })
                end
            end
        end
        clientReport = {
            ok = report.ok == true,
            value = if report.value ~= nil then safeText(report.value, 2000) else nil,
            error = if report.error ~= nil then safeText(report.error, 2000) else nil,
            logs = clientLogs,
        }
    end)
    channel.Parent = game:GetService("ReplicatedStorage")
end

local function awaitClient()
    if not channel then return nil end
    while clientReport == nil and os.clock() - startTime < CLIENT_TIMEOUT do
        task.wait(0.1)
    end
    channel:Destroy()
    return clientReport or {
        ok = false,
        error = "no report from the client within " .. CLIENT_TIMEOUT .. " s (no character spawned, the body still running, or a syntax error in it)",
        logs = {},
    }
end

local function finish(ok, val)
    if finished then return end
    finished = true
    local client = awaitClient()
    task.wait(0.05)
    conn:Disconnect()
    local errors = {}
    for _, e in ipairs(logs) do
        if e.level == "error" or e.level == "warning" then
            table.insert(errors, e)
        end
    end
    StudioTestService:EndTest({
        success    = ok,
        value      = if ok then safeText(val, 4000) else nil,
        error      = if ok then nil else safeText(val, 2000),
        logs       = logs,
        errors     = errors,
        duration   = os.clock() - startTime,
        isTimeout  = isTimeout,
        client     = client,
    })
end

task.spawn(function()
    task.wait(TIMEOUT)
    if finished then return end
    isTimeout = true
    finish(false, "timeout after " .. TIMEOUT .. " seconds")
end)

local ok, result = pcall(__mcpBody)
finish(ok, result)
]==]

-- The client runner (__MCP_Client_<nonce> in StarterPlayerScripts). It does
-- nothing outside a Studio test or unless its run's channel appears within
-- 10 s, so a copy saved by accident stays inert in a published game.
local CLIENT_RUNNER_SOURCE = [==[
local RunService = game:GetService("RunService")
if not RunService:IsStudio() then return end
local Players = game:GetService("Players")

-- The body comes before the runner's own locals, so a global it sets (say
-- `channel = nil`) can't overwrite them
local __mcpBody = function()
__BODY__
end

local channel = game:GetService("ReplicatedStorage"):WaitForChild("__MCP_Chan_" .. __NONCE__, 10)
if not channel or not channel:IsA("RemoteEvent") then return end
local LogService = game:GetService("LogService")

__SAFE_TEXT__

local player = Players.LocalPlayer
if not player.Character then
    player.CharacterAdded:Wait()
end

local logs = {}
local conn = LogService.MessageOut:Connect(function(msg, msgType)
    if #logs < 50 and string.sub(msg, 1, 5) ~= "[MCP]" then
        table.insert(logs, { level = string.lower((string.gsub(msgType.Name, "^Message", ""))), message = safeText(msg, 1000) })
    end
end)

local ok, result = pcall(__mcpBody)
task.wait(0.05)
conn:Disconnect()
channel:FireServer({
    ok = ok,
    value = if ok then safeText(result, 2000) else nil,
    error = if ok then nil else safeText(result, 2000),
    logs = logs,
})
]==]

-- `template` with each __KEY__ of `fields` replaced, then __BODY__ by `body`
-- (last, so the body's own text is never touched).
local function fillTemplate(template: string, fields: { [string]: string }, body: string): string
    local text = template
    for key, value in fields do
        text = string.gsub(text, "__" .. key .. "__", function(): string
            return value
        end)
    end
    local at = string.find(text, "__BODY__", 1, true)
    if not at then
        return text
    end
    return string.sub(text, 1, at - 1) .. body .. string.sub(text, at + #"__BODY__")
end

-- The server runner of run `nonce`; with `clientTimeout` it also waits for
-- that run's client runner.
local function buildTestRunner(userCode: string, timeout: number, nonce: string, clientTimeout: number?): string
    return fillTemplate(SERVER_RUNNER_SOURCE, {
        TIMEOUT = tostring(timeout),
        RUN_NONCE = string.format("%q", nonce),
        CLIENT_TIMEOUT = if clientTimeout then tostring(clientTimeout) else "nil",
        SAFE_TEXT = SAFE_TEXT_SOURCE,
    }, userCode)
end

local function buildClientRunner(clientCode: string, nonce: string): string
    return fillTemplate(CLIENT_RUNNER_SOURCE, { NONCE = string.format("%q", nonce), SAFE_TEXT = SAFE_TEXT_SOURCE }, clientCode)
end

-- -- playtest debug: breakpoints that never leave a test frozen --
-- The Edit copy starts a `playtest run` whose test args carry the run's
-- breakpoints (`mcp_debug`). The play copies of this plugin read them at
-- load: each installs ScriptDebuggerService.OnStopped FIRST and only then
-- adds the breakpoints, so a stop never lands where nobody handles it. The
-- handler reads the stack, locals and watch expressions, steps `steps` lines
-- and resumes; nothing waits on an agent. A loop writes the captures to a
-- plugin setting (shared by every DataModel of this Studio, like the stop
-- signal) that the Edit copy reads after the test. While stopped the handler
-- touches no Instance and never yields (the debugger forbids both).
local DEBUG_OUT_KEY = "GaxiaDebug_Out_" -- .. "server" | "client"

local function scriptDebugger(): any
    local ok, service = pcall(function()
        return game:GetService("ScriptDebuggerService")
    end)
    return if ok then service else nil
end

-- `v` as text of at most `max` bytes, valid UTF-8 (plugin settings are JSON).
local function clip(v: any, max: number): string
    local s = tostring(v)
    if not utf8.len(s) then
        s = (string.gsub(s, "[\128-\255]", "?"))
    end
    if #s > max then
        s = string.sub(s, 1, (utf8.offset(s, 0, max - 2) or (max - 2)) - 1) .. "..."
    end
    return s
end

local function isLogpoint(bp: any): boolean
    return type(bp.log) == "string" and bp.log ~= ""
end

-- The names from a service down to `inst`: GetFullName joins them with dots, so
-- a name that holds a dot can't be read back from it.
local function namesOf(inst: Instance): { string }
    local names = {}
    local cur: Instance? = inst
    while cur and cur ~= game do
        table.insert(names, 1, cur.Name)
        cur = cur.Parent
    end
    return names
end

-- The instance `names[from]`, `names[from + 1]`, ... below `root`.
local function findByNames(root: Instance, names: { string }, from: number): Instance?
    local node: Instance? = root
    for i = from, #names do
        node = node and node:FindFirstChild(names[i])
    end
    return node
end

-- Up to `cap` of the debugger's variables, globals left out; tables opened
-- `depth` levels. `budget.n` caps the whole tree.
local function readVars(dbg: any, list: any, depth: number, cap: number, budget: { n: number }): { any }
    local out = {}
    for _, v in (if type(list) == "table" then list else {}) do
        if #out >= cap or budget.n <= 0 then
            break
        end
        local scope = if typeof(v.Scope) == "EnumItem" then v.Scope.Name else tostring(v.Scope)
        if scope == "Global" then
            continue
        end
        budget.n -= 1
        local entry: { [string]: any } = { name = clip(v.Name, 80), type = clip(v.Type, 40), value = clip(v.Value, 200) }
        if scope == "Upvalue" then
            entry.upvalue = true
        end
        local ref = tonumber(v.VariablesReference) or 0
        -- an Instance's value already names it; its properties are noise
        if depth > 0 and ref > 0 and v.Type ~= "Instance" then
            local ok, kids = pcall(function()
                return dbg:GetVariables(ref)
            end)
            if ok then
                entry.children = readVars(dbg, kids, depth - 1, 20, budget)
            end
        end
        table.insert(out, entry)
    end
    return out
end

-- A play copy of the plugin: arm the debugger when this test is a
-- `playtest debug` run. Its test args (`mcp_debug`) reach only the server,
-- which passes them on to the client in a ReplicatedStorage attribute.
local function armPlayDebugger()
    local okArgs, args = pcall(function()
        return StudioTestService:GetTestArgs()
    end)
    local cfg = if okArgs and type(args) == "table" then args.mcp_debug else nil
    if cfg == nil and studioMode() == "play_client" then
        local ReplicatedStorage = game:GetService("ReplicatedStorage")
        local deadline = os.clock() + 15
        repeat
            local raw = ReplicatedStorage:GetAttribute("GaxiaDebugCfg")
            if type(raw) == "string" then
                local okJson, decoded = pcall(function()
                    return HttpService:JSONDecode(raw)
                end)
                cfg = if okJson then decoded else nil
                break
            end
            task.wait(0.25)
        until os.clock() > deadline
    end
    if type(cfg) ~= "table" or type(cfg.nonce) ~= "string" then
        return
    end
    local dbg = scriptDebugger()
    if not dbg then
        return
    end
    local side = if studioMode() == "play_client" then "client" else "server"
    local maxHits = math.clamp(math.floor(tonumber(cfg.max_hits) or 1), 1, 10)
    local steps = math.clamp(math.floor(tonumber(cfg.steps) or 0), 0, 20)
    local depth = math.clamp(math.floor(tonumber(cfg.depth) or 1), 0, 2)
    local watch: { string } = {}
    for _, w in listOf(cfg.watch) do
        if type(w) == "string" and w ~= "" and #watch < 10 then
            table.insert(watch, w)
        end
    end
    local state = {
        hits = {} :: { any },
        placed = {} :: { any },
        otherHits = 0, -- the other side's, as of its last write
        ignored = 0,
        dirty = true,
        stepping = nil :: { hit: any, left: number }?,
        err = nil :: string?,
    }

    local function framesOf(tid: number): { any }
        local trace = dbg:GetStackTrace(tid)
        local frames = {}
        for i, f in (if type(trace) == "table" and type(trace.Frames) == "table" then trace.Frames else {}) do
            if i > 8 then
                break
            end
            table.insert(frames, { name = clip(f.Name, 80), script = clip(f.ScriptPath, 200), line = f.Line, id = f.Id })
        end
        return frames
    end

    local function onStopped(info: any): (any, any)
        local tid = if type(info.ThreadIds) == "table" then info.ThreadIds[1] else nil
        local reason = if typeof(info.Reason) == "EnumItem" then info.Reason.Name else tostring(info.Reason)
        local cur = state.stepping
        -- Studio reports the stop after a step as a Breakpoint, not a Step
        if cur and tid and reason ~= "Exception" then
            local top = framesOf(tid)[1]
            table.insert(cur.hit.steps, {
                script = top and top.script,
                line = top and top.line,
                ["function"] = top and top.name,
                locals = if top then readVars(dbg, dbg:GetRootVariables(top.id), 0, 15, { n = 15 }) else nil,
            })
            state.dirty = true
            cur.left -= 1
            if cur.left > 0 then
                return Enum.DebuggerResumeType.StepOver, tid
            end
            state.stepping = nil
            return Enum.DebuggerResumeType.Resume, nil
        end
        state.stepping = nil
        if #state.hits + state.otherHits >= maxHits then
            state.ignored += 1
            state.dirty = true
            return Enum.DebuggerResumeType.Resume, nil
        end
        local hit: { [string]: any } = { side = side, reason = reason, clock = os.clock() }
        if info.ExceptionText then
            hit.error = clip(info.ExceptionText, 500)
        end
        if tid then
            local frames = framesOf(tid)
            local top = frames[1]
            if top then
                hit.script, hit.line, hit["function"] = top.script, top.line, top.name
                hit.locals = readVars(dbg, dbg:GetRootVariables(top.id), depth, 40, { n = 120 })
                if #watch > 0 then
                    -- a list: plugin settings rewrite dots in table keys
                    local values = {}
                    for _, w in watch do
                        local ok, r = pcall(function()
                            return dbg:Evaluate(w, top.id)
                        end)
                        table.insert(values, if ok and type(r) == "table"
                            then { expr = w, value = clip(r.Result, 200), type = clip(r.Type, 40) }
                            else { expr = w, error = clip(r, 200) })
                    end
                    hit.watch = values
                end
            end
            for _, f in frames do
                f.id = nil
            end
            hit.stack = frames
        end
        table.insert(state.hits, hit)
        state.dirty = true
        if steps > 0 and tid then
            hit.steps = {}
            state.stepping = { hit = hit, left = steps }
            return Enum.DebuggerResumeType.StepOver, tid
        end
        return Enum.DebuggerResumeType.Resume, nil
    end

    -- The handler first: a breakpoint added below may fire at once.
    dbg.OnStopped = function(info)
        local ok, resume, tid = pcall(onStopped, info)
        if ok and resume then
            return resume, tid
        end
        if not ok then
            state.err = clip(resume, 300)
            state.dirty = true
        end
        state.stepping = nil
        return Enum.DebuggerResumeType.Resume
    end

    -- A Starter* script's template never runs: the client runs its copy in
    -- PlayerScripts, PlayerGui or the character, which appears after the
    -- player joins (10 s at most).
    local function clientCopy(names: { string }): Instance?
        local player = game:GetService("Players").LocalPlayer
        local holder = if names[1] == "StarterPlayer" then names[2] else names[1]
        if holder ~= "StarterGui" and holder ~= "StarterPlayerScripts" and holder ~= "StarterCharacterScripts" then
            return findByNames(game, names, 1)
        end
        local deadline = os.clock() + 10
        repeat
            local root: Instance? = if holder == "StarterGui" then player:FindFirstChild("PlayerGui")
                elseif holder == "StarterPlayerScripts" then player:FindFirstChild("PlayerScripts")
                else player.Character
            local found = if root then findByNames(root, names, if holder == "StarterGui" then 2 else 3) else nil
            if found then
                return found
            end
            task.wait(0.2)
        until os.clock() > deadline
        return nil
    end

    -- Breakpoints added during a test reach the script's other copies too
    -- (server and client). The client adds the ones it runs as well, after
    -- its own handler, in case one set by the server reached it first. The
    -- server leaves LocalScripts to the client.
    for i, bp in listOf(cfg.breakpoints) do
        if i > 20 then
            break
        end
        local target = if side == "client" then clientCopy(bp.names) else findByNames(game, bp.names, 1)
        if side == "server" and target and target:IsA("LocalScript") then
            continue
        end
        if not target or not target:IsA("LuaSourceContainer") then
            if side == "server" or string.sub(bp.path, 1, 7) == "Starter" then
                table.insert(state.placed, { path = bp.path, line = bp.line, side = side, verified = false, message = `not found in the play {side}` })
            end
            continue
        end
        local spec: { [string]: any } = { Line = math.floor(tonumber(bp.line) or 0) }
        if type(bp.condition) == "string" and bp.condition ~= "" then
            spec.Condition = bp.condition
        end
        if isLogpoint(bp) then
            spec.LogMessage = bp.log
            spec.ContinueExecution = true
        end
        local rec: { [string]: any } = { path = bp.path, line = bp.line, side = side }
        -- A client's debugger refuses breakpoints for about 2 s after its
        -- scripts arrive ("Failed to execute AddBreakpoint request")
        local ok, r
        for _ = 1, 10 do
            ok, r = pcall(function()
                return dbg:AddBreakpoint(target, spec)
            end)
            if ok or side == "server" then
                break
            end
            task.wait(0.5)
        end
        if ok and type(r) == "table" then
            rec.verified = r.Verified == true
            if r.Line ~= spec.Line then
                rec.placed_line = r.Line
            end
            if r.Message and r.Message ~= "" then
                rec.message = clip(r.Message, 200)
            end
        else
            rec.verified = false
            rec.message = clip(r, 200)
        end
        table.insert(state.placed, rec)
    end
    local ServerScriptService = game:GetService("ServerScriptService")
    if side == "server" then
        local mode = if cfg.break_on == "error"
            then Enum.DebugBreakModeType.Always
            elseif cfg.break_on == "unhandled_error" then Enum.DebugBreakModeType.Unhandled
            else nil
        if mode then
            pcall(function()
                dbg:SetExceptionBreakMode(mode)
            end)
        end
        -- the runner waits for this before it runs the body; the client's copy for the other
        pcall(function()
            ServerScriptService:SetAttribute("GaxiaDebugArmed", cfg.nonce)
            game:GetService("ReplicatedStorage"):SetAttribute("GaxiaDebugCfg", HttpService:JSONEncode(cfg))
        end)
    end

    -- Captures out to the Edit copy, the other side's hit count in; on the
    -- server, the run's end once max_hits is reached (both sides together) and
    -- neither side is stepping: the pausing breakpoints go (logpoints keep
    -- printing) and the runner's default body stops waiting.
    task.spawn(function()
        local done = false
        while true do
            task.wait(0.2)
            if state.dirty then
                state.dirty = false
                pcall(function()
                    plugin:SetSetting(DEBUG_OUT_KEY .. side, {
                        nonce = cfg.nonce, placed = state.placed, hits = state.hits,
                        ignored = state.ignored, handler_error = state.err, stepping = state.stepping ~= nil,
                    })
                end)
            end
            if not done then
                local otherStepping = false
                local okOther, other = pcall(function()
                    return plugin:GetSetting(DEBUG_OUT_KEY .. (if side == "server" then "client" else "server"))
                end)
                if okOther and type(other) == "table" and other.nonce == cfg.nonce then
                    state.otherHits = #listOf(other.hits)
                    otherStepping = other.stepping == true
                end
                if side == "server" and state.stepping == nil and not otherStepping and #state.hits + state.otherHits >= maxHits then
                    done = true
                    for _, bp in listOf(cfg.breakpoints) do
                        local target = if isLogpoint(bp) then nil else findByNames(game, bp.names, 1)
                        if target then
                            pcall(function()
                                dbg:RemoveBreakpoint(target, math.floor(tonumber(bp.line) or 0))
                            end)
                        end
                    end
                    pcall(function()
                        ServerScriptService:SetAttribute("GaxiaDebugDone", true)
                    end)
                end
            end
        end
    end)
end

-- In a task: a client's copy waits for the player's scripts to arrive.
if RunService:IsRunning() then
    task.spawn(function()
        local ok, err = pcall(function(): string?
            armPlayDebugger()
            return nil
        end)
        if not ok then
            warn("[Gaxia RBX Tools] playtest debug: arming failed: " .. tostring(err))
        end
    end)
end

-- The run's debug settings from the payload, or nil and why not. Every
-- breakpoint must name a script in the Edit place.
local function debugConfig(spec: any): (any, string?)
    local breakpoints = {}
    local bad = {}
    for _, bp in listOf(spec.breakpoints) do
        local target = if type(bp) == "table" then resolvePath(bp.path) else nil
        if type(bp) ~= "table" or not target then
            table.insert(bad, `{if type(bp) == "table" then tostring(bp.path) else "?"}: not found`)
        elseif not target:IsA("LuaSourceContainer") then
            table.insert(bad, `{bp.path}: a {target.ClassName}, not a script`)
        else
            table.insert(breakpoints, { path = target:GetFullName(), names = namesOf(target), line = math.floor(tonumber(bp.line) or 0), condition = bp.condition, log = bp.log })
        end
    end
    if #bad > 0 then
        return nil, "playtest debug: " .. table.concat(bad, "; ")
    end
    if #breakpoints == 0 and spec.break_on == nil then
        return nil, "playtest debug: give `breakpoints` or `break_on`"
    end
    if not scriptDebugger() then
        return nil, "playtest debug: ScriptDebuggerService isn't available in this Studio"
    end
    return {
        nonce = HttpService:GenerateGUID(false),
        breakpoints = breakpoints,
        watch = spec.watch,
        steps = spec.steps,
        max_hits = spec.max_hits,
        depth = spec.depth,
        break_on = spec.break_on,
    }, nil
end

-- The runner's body for a debug run, kept on the body's first line so error
-- line numbers still match the agent's code: wait for the play copy to arm
-- (10 s at most), then the agent's code, or without it wait for max_hits.
-- A last pause lets the play copy write its captures before the test ends.
local function debugBody(code: string, nonce: string, timeout: number): string
    local prelude = `local __gaxSSS = game:GetService("ServerScriptService") local __gaxEnd = os.clock() + {math.max(timeout - 1.5, 1)} `
        .. `do local t0 = os.clock() while __gaxSSS:GetAttribute("GaxiaDebugArmed") ~= {string.format("%q", nonce)} and os.clock() - t0 < 10 and os.clock() < __gaxEnd do task.wait(0.05) end end `
    if code == "" then
        return prelude
            .. "while not __gaxSSS:GetAttribute(\"GaxiaDebugDone\") and os.clock() < __gaxEnd do task.wait(0.1) end task.wait(0.4) "
            .. "return if __gaxSSS:GetAttribute(\"GaxiaDebugDone\") then \"max_hits reached\" else \"timeout: fewer hits than max_hits\""
    end
    return prelude
        .. "local __gaxOk, __gaxR = pcall(function() return table.pack((function() " .. code
        .. "\nend)()) end) task.wait(0.5) if not __gaxOk then error(__gaxR, 0) end return table.unpack(__gaxR, 1, __gaxR.n)"
end

-- After the test: what the play copies captured, with the debugger state put
-- back in Edit (our breakpoints removed, exception breaks off).
local function collectDebug(cfg: any): { [string]: any }
    local out: { [string]: any } = { breakpoints = {}, hits = {} }
    local armed = false
    for _, side in { "server", "client" } do
        local ok, o = pcall(function()
            return plugin:GetSetting(DEBUG_OUT_KEY .. side)
        end)
        if ok and type(o) == "table" and o.nonce == cfg.nonce then
            armed = armed or side == "server"
            for _, p in listOf(o.placed) do
                table.insert(out.breakpoints, p)
            end
            for _, h in listOf(o.hits) do
                table.insert(out.hits, h)
            end
            if (tonumber(o.ignored) or 0) > 0 then
                out.more_hits_ignored = (out.more_hits_ignored or 0) + o.ignored
            end
            if o.handler_error then
                out.handler_error = o.handler_error
            end
        end
        pcall(function()
            plugin:SetSetting(DEBUG_OUT_KEY .. side, nil)
        end)
    end
    local dbg = scriptDebugger()
    for _, bp in cfg.breakpoints do
        local target = findByNames(game, bp.names, 1)
        if target then
            pcall(function()
                dbg:RemoveBreakpoint(target, bp.line)
            end)
        end
    end
    if cfg.break_on then
        pcall(function()
            dbg:SetExceptionBreakMode(Enum.DebugBreakModeType.Never)
        end)
    end
    -- in order, with `at` = seconds after the first hit
    table.sort(out.hits, function(a, b)
        return (tonumber(a.clock) or 0) < (tonumber(b.clock) or 0)
    end)
    -- a side hears of the other's hits within about 0.2 s: what both recorded
    -- before that is cut here
    for _ = math.max(cfg.max_hits or 1, 1) + 1, #out.hits do
        table.remove(out.hits)
        out.more_hits_ignored = (out.more_hits_ignored or 0) + 1
    end
    local first = out.hits[1] and tonumber(out.hits[1].clock) or 0
    for _, h in out.hits do
        h.at = math.floor(((tonumber(h.clock) or first) - first) * 100 + 0.5) / 100
        h.clock = nil
    end
    out.armed = armed
    if not armed then
        out.note = "The play test's copy of the plugin never armed the debugger, so no breakpoint was set: reload the Gaxia RBX Tools plugin in Studio (it may be older than the server)."
    elseif #out.hits == 0 and not cfg.break_on and #cfg.breakpoints > 0 and (function(): boolean
        for _, bp in cfg.breakpoints do
            if not isLogpoint(bp) then
                return false
            end
        end
        return true
    end)() then
        out.note = "Logpoints only: what they printed is in `logs`."
    elseif #out.hits == 0 then
        out.note = "No breakpoint was hit: the game never ran those lines during the test. Drive it with `code` or `client_code`, and check `breakpoints[].verified`."
    end
    return out
end

handlers.run_script_in_play_mode = function(payload)
    local clientCode = if type(payload.client_code) == "string" and payload.client_code ~= "" then payload.client_code else nil
    local debugSpec = if type(payload.debug) == "table" then payload.debug else nil
    if (type(payload.code) ~= "string" or payload.code == "") and not clientCode and not debugSpec then
        return { error = "Missing 'code' argument" }
    end
    local code = if type(payload.code) == "string" then payload.code else ""

    local timeout = (type(payload.timeout) == "number" and payload.timeout > 0)
        and payload.timeout or 30
    local debugCfg = nil
    if debugSpec then
        local cfg, why = debugConfig(debugSpec)
        if not cfg then
            return { error = why }
        end
        debugCfg = cfg
        code = debugBody(code, cfg.nonce, timeout)
    end
    local runMode = tostring(payload.mode or "start_play")
    STOP_SIGNAL.begin()
    local checkpoint: (any) -> any = if payload.checkpoint == false
        then function(r: any): any
            return r
        end
        else prePlaytestCheckpoint()

    if clientCode and runMode == "run_server" then
        return { error = "client_code needs a player: use mode start_play, not run_server" }
    end
    -- A run starts its own test from the Edit copy of the plugin. That copy's
    -- IsRunning() stays false during a test, so count the ones started here.
    if RunService:IsRunning() or playTestsStartedHere > 0 then
        return { error = "playtest run starts its own test from Edit mode, and a test is running: stop it (playtest stop), then call run again" }
    end
    local starterScripts = game:GetService("StarterPlayer"):FindFirstChildOfClass("StarterPlayerScripts")
    if clientCode and not starterScripts then
        return { error = "StarterPlayer has no StarterPlayerScripts to hold the client runner" }
    end

    -- Remove any leftovers from a previous run
    clearRunLeftovers()
    -- A caller inside the plugin (route_walk) places what its run needs now, after that cleanup; the cleanup
    -- after the run removes it. A payload from outside is JSON and can't carry a function.
    if type(payload.inject) == "function" then
        payload.inject()
    end

    -- Inject the test runner (and the client runner) with no undo entry; both
    -- are removed again below. The run's nonce goes in the test args too: the
    -- runner runs only in a test that carries it.
    local nonce = HttpService:GenerateGUID(false)
    local clientTimeout = nil
    if clientCode then
        clientTimeout = (type(payload.client_timeout) == "number" and payload.client_timeout > 0)
            and payload.client_timeout or 15
    end
    local testScript = Instance.new("Script")
    testScript.Name = TEST_SCRIPT_NAME
    testScript.Archivable = true
    testScript.Source = buildTestRunner(code, timeout, nonce, clientTimeout)
    testScript.Parent = game:GetService("ServerScriptService")
    if clientCode and starterScripts then
        local clientScript = Instance.new("LocalScript")
        clientScript.Name = CLIENT_PREFIX .. nonce
        clientScript.Archivable = true
        clientScript.Source = buildClientRunner(clientCode, nonce)
        clientScript.Parent = starterScripts
    end

    -- A debug run: no captures left from an earlier one
    if debugCfg then
        for _, side in { "server", "client" } do
            pcall(function()
                plugin:SetSetting(DEBUG_OUT_KEY .. side, nil)
            end)
        end
    end

    -- Start play; this yields until EndTest (or natural stop). A debug run's
    -- settings ride in the test args (armPlayDebugger reads them).
    local testArgs: { [string]: any } = { mcp_run = nonce, mcp_debug = debugCfg, gaxia_parent = studioId }
    playTestsStartedHere += 1
    local success, result = pcall(function()
        if runMode == "run_server" then
            return StudioTestService:ExecuteRunModeAsync(testArgs)
        else
            return StudioTestService:ExecutePlayModeAsync(testArgs)
        end
    end)
    playTestsStartedHere -= 1

    -- Cleanup
    clearRunLeftovers()
    local debugOut = if debugCfg then collectDebug(debugCfg) else nil
    if debugOut then
        local withDebug = checkpoint
        checkpoint = function(r: any): any
            r = withDebug(r)
            if type(r) == "table" then
                r.debug = debugOut
            end
            return r
        end
    end

    if not success then
        return checkpoint({ error = "Play mode failed: " .. tostring(result) })
    end
    if clientCode and (type(result) ~= "table" or result.success == nil) then
        -- EndTest({}) from a stop signal, or a test that was already running
        return checkpoint({ error = "The play test ended without the runner's result, so client_code may not have run (a stop signal ended it, or another test was running). Run it again." })
    end

    -- result is the table passed to EndTest by the test runner
    if type(result) == "table" then
        return checkpoint(result)
    end
    return checkpoint({ result = tostring(result) })
end

-- Console output. The plugin's own "[Gaxia RBX Tools]" lines (and older "[MultiAI]" ones) are left out.
handlers.get_console_output = function(payload)
    if payload.clear then
        local ok, err = pcall(function()
            LogService:ClearOutput()
        end)
        if not ok then
            return { error = "ClearOutput failed: " .. tostring(err) }
        end
        return { ok = true, cleared = true }
    end
    local history = LogService:GetLogHistory()
    local maxLines = math.clamp(math.floor(tonumber(payload.lines) or 30), 1, 500)
    local sinceSeconds = tonumber(payload.since_seconds)
    local cutoff = if sinceSeconds then os.time() - sinceSeconds else nil
    local pattern = if type(payload.pattern) == "string" and payload.pattern ~= "" then string.lower(payload.pattern) else nil
    local allowed: { [string]: boolean } = {}
    for _, c in ipairs(listOf(payload.channels)) do
        allowed[string.lower(tostring(c))] = true
    end
    local hasFilter = next(allowed) ~= nil

    local results = {}
    local counts = { Output = 0, Info = 0, Warning = 0, Error = 0 }
    local scanned = 0
    for i = #history, 1, -1 do
        local entry = history[i]
        scanned += 1
        if (cutoff and entry.timestamp < cutoff) or scanned > 5000 then
            break
        end
        local short = string.gsub(entry.messageType.Name, "^Message", "")
        local msg = entry.message
        if string.sub(msg, 1, 17) == "[Gaxia RBX Tools]" or string.sub(msg, 1, 9) == "[MultiAI]" then
            continue
        end
        if hasFilter and not allowed[string.lower(short)] then
            continue
        end
        if pattern and not string.find(string.lower(msg), pattern, 1, true) then
            continue
        end
        counts[short] = (counts[short] or 0) + 1
        if #results < maxLines then
            table.insert(results, 1, { type = short, message = string.sub(msg, 1, 1000), t = entry.timestamp })
        end
    end
    -- During a test the server's copy answers: its log has no client lines.
    return { messages = results, counts = counts, from = if RunService:IsRunning() then "play server" else nil }
end
end -- run_script_in_play_mode
