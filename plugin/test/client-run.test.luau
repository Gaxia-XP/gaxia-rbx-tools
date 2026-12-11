-- playtest run client_code (gameplay-03): the injected scripts' guards, the
-- channel between them, the safe encoder, the leftover cleanup around a run,
-- and the refusal while a test that playtest start began still runs. The two templates run here as real code: each is compiled with the
-- luau CLI's loadstring (test-only) and given a fake game through setfenv.
-- Run with the fakes in client-run.mocks.luau.
local passed, failed = 0, 0
local function check(name: string, cond: any, detail: any?)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (if detail ~= nil then ": " .. tostring(detail) else ""))
    end
end

local function signal(): any
    local s: any = { fns = {} }
    function s.Connect(_self: any, fn: any): any
        local entry = { fn = fn, on = true }
        table.insert(s.fns, entry)
        return {
            Disconnect = function()
                entry.on = false
            end,
        }
    end
    function s.Fire(_self: any, ...: any)
        for _, entry in s.fns do
            if entry.on then
                entry.fn(...)
            end
        end
    end
    return s
end

local MessageType = {
    MessageOutput = { Name = "MessageOutput" },
    MessageInfo = { Name = "MessageInfo" },
    MessageWarning = { Name = "MessageWarning" },
    MessageError = { Name = "MessageError" },
}

-- One play test: a server and a client sharing ReplicatedStorage, a clock
-- that moves only when a script waits (then `onWait`, if set, runs), and
-- task.spawn that never runs its function (`spawned` keeps it, so the
-- timeout watchdog runs only on demand). The test args carry run "n1".
local function newWorld(studioFlag: boolean?): any
    local w: any = { now = 0, ended = {}, fired = {}, spawned = {}, made = {}, studio = studioFlag ~= false, testArgs = { mcp_run = "n1" } }
    w.rs = fakeInstance("ReplicatedStorage")
    w.serverLog = { MessageOut = signal() }
    w.clientLog = { MessageOut = signal() }
    local runService = {
        IsStudio = function(): boolean
            return w.studio
        end,
        IsRunning = function(): boolean
            return true
        end,
    }
    local player: any = { Name = "Player1", Character = {}, CharacterAdded = { Wait = function() end } }
    w.player = player
    local function newRemote(): any
        local ev = fakeInstance("RemoteEvent")
        ev.OnServerEvent = signal()
        ev.FireServer = function(_self: any, ...: any)
            table.insert(w.fired, { ... })
            ev.OnServerEvent:Fire(player, ...)
        end
        return ev
    end
    w.newRemote = newRemote
    local function env(services: { [string]: any }): any
        return setmetatable({
            game = {
                GetService = function(_self: any, name: string): any
                    return services[name] or error("no fake service " .. name)
                end,
            },
            Enum = { MessageType = MessageType },
            Instance = {
                new = function(class: string): any
                    local inst = if class == "RemoteEvent" then newRemote() else fakeInstance(class)
                    table.insert(w.made, inst)
                    return inst
                end,
            },
            task = {
                spawn = function(fn: any)
                    table.insert(w.spawned, fn)
                end,
                wait = function(t: number?)
                    w.now += t or 0.03
                    if w.onWait then
                        w.onWait()
                    end
                end,
            },
            os = {
                clock = function(): number
                    return w.now
                end,
            },
        }, { __index = _G })
    end
    w.serverEnv = env({
        StudioTestService = {
            EndTest = function(_self: any, result: any)
                table.insert(w.ended, result)
            end,
            GetTestArgs = function(_self: any): any
                if w.testArgsError then
                    error("GetTestArgs is not available")
                end
                return w.testArgs
            end,
        },
        LogService = w.serverLog,
        RunService = runService,
        ReplicatedStorage = w.rs,
    })
    w.clientEnv = env({
        RunService = runService,
        ReplicatedStorage = w.rs,
        Players = { LocalPlayer = player },
        LogService = w.clientLog,
    })
    return w
end

local function runTemplate(source: string, env: any)
    local fn, err = loadstring(source, "=template")
    if not fn then
        error("template doesn't compile: " .. tostring(err))
    end
    setfenv(fn, env)
    fn()
end

local function runClient(w: any, body: string, nonce: string)
    runTemplate(buildClientRunner(body, nonce), w.clientEnv)
end

local function channelIn(w: any, name: string, class: string?): any
    local ch = if class and class ~= "RemoteEvent" then fakeInstance(class, name) else w.newRemote()
    ch.Name = name
    ch.Parent = w.rs
    return ch
end

-- ── the client runner's guards ──

do
    local w = newWorld(false)
    channelIn(w, CHAN_PREFIX .. "n1")
    runClient(w, "bodyRan = true\nreturn 1", "n1")
    check("not Studio: the client doesn't look for the channel", #w.rs.waits == 0, #w.rs.waits)
    check("not Studio: the body doesn't run", w.clientEnv.bodyRan == nil)
    check("not Studio: nothing is sent", #w.fired == 0, #w.fired)
end

do
    local w = newWorld()
    channelIn(w, CHAN_PREFIX .. "n2")
    runClient(w, "bodyRan = true\nreturn 1", "n1")
    check("nonce mismatch: waits for its own channel", #w.rs.waits == 1 and w.rs.waits[1].name == CHAN_PREFIX .. "n1", w.rs.waits[1] and w.rs.waits[1].name)
    check("nonce mismatch: waits at most 10 s", w.rs.waits[1] and w.rs.waits[1].timeout == 10, w.rs.waits[1] and w.rs.waits[1].timeout)
    check("nonce mismatch: the body doesn't run", w.clientEnv.bodyRan == nil)
    check("nonce mismatch: nothing is sent", #w.fired == 0, #w.fired)
end

do
    local w = newWorld()
    channelIn(w, CHAN_PREFIX .. "n1", "Folder")
    runClient(w, "bodyRan = true\nreturn 1", "n1")
    check("channel not a RemoteEvent: the body doesn't run", w.clientEnv.bodyRan == nil)
    check("channel not a RemoteEvent: nothing is sent", #w.fired == 0, #w.fired)
end

do
    local w = newWorld()
    channelIn(w, CHAN_PREFIX .. "n1")
    runClient(w, "bodyRan = true\nreturn 6 * 7", "n1")
    local report = w.fired[1] and w.fired[1][1]
    check("matching channel: the body runs", w.clientEnv.bodyRan == true)
    check("matching channel: one report", #w.fired == 1, #w.fired)
    check("matching channel: ok and value", report and report.ok == true and report.value == "42", report and report.value)
end

do
    local w = newWorld()
    channelIn(w, CHAN_PREFIX .. "n1")
    runClient(w, 'error("boom")', "n1")
    local report = w.fired[1] and w.fired[1][1]
    check("body error: ok false", report and report.ok == false)
    check("body error: the message", report and type(report.error) == "string" and string.find(report.error, "boom", 1, true) ~= nil, report and report.error)
    check("body error: no value", report and report.value == nil)
end

do
    -- No character yet: the runner waits for CharacterAdded before the body.
    local w = newWorld()
    channelIn(w, CHAN_PREFIX .. "n1")
    local order = {}
    w.player.Character = nil
    w.player.CharacterAdded.Wait = function()
        table.insert(order, "wait")
        w.player.Character = { Name = "Player1" }
    end
    w.clientEnv.mark = function()
        table.insert(order, "body")
    end
    runClient(w, 'mark()\nreturn game:GetService("Players").LocalPlayer.Character.Name', "n1")
    local report = w.fired[1] and w.fired[1][1]
    check("no character yet: waits before the body", table.concat(order, ",") == "wait,body", table.concat(order, ","))
    check("no character yet: the body sees the character", report and report.ok == true and report.value == "Player1", report and (report.value or report.error))
end

do
    -- A body that sets globals named like the runner's locals still reports.
    local w = newWorld()
    channelIn(w, CHAN_PREFIX .. "n1")
    runClient(w, "channel = nil\nconn = nil\nlogs = nil\nplayer = nil\nreturn 1", "n1")
    local report = w.fired[1] and w.fired[1][1]
    check("client body sets channel = nil: still reports", #w.fired == 1 and report and report.ok == true and report.value == "1", report and report.error)
end

-- ── the safe encoder, on the client's value ──

local function clientValue(body: string): string?
    local w = newWorld()
    channelIn(w, CHAN_PREFIX .. "n1")
    runClient(w, body, "n1")
    local report = w.fired[1] and w.fired[1][1]
    return report and report.value
end

check("NaN as text", clientValue("return 0/0") == "nan", clientValue("return 0/0"))
check("inf as text", clientValue("return math.huge") == "inf")
check("-inf as text", clientValue("return -math.huge") == "-inf")
check("nil as text", clientValue("return nil") == "nil")
check("invalid UTF-8 escaped", clientValue('return "a\\255b"') == "a\\xFFb", clientValue('return "a\\255b"'))
local long = clientValue('return string.rep("\\195\\169", 5000)') or ""
check("long string cut to the cap", #long <= 2000 and string.sub(long, -3) == "...", #long)
check("long string cut on a character boundary", utf8.len(long) ~= nil and not string.find(long, "\\x", 1, true))
check("table shown", clientValue('return {1, 2, x = 0/0}') == '{1, 2, ["x"]=nan}', clientValue('return {1, 2, x = 0/0}'))
local cyclic = clientValue("local t = {}\nt.self = t\nreturn t") or ""
check("cyclic table stops at depth 3", string.find(cyclic, "{...}", 1, true) ~= nil, cyclic)

-- Escaped bytes count toward the cap, and a cut never splits a \xHH escape.
do
    local safeText = (loadstring(SAFE_TEXT_SOURCE .. "\nreturn safeText", "=safeText") :: any)()
    local function bodyOf(text: string): string
        return string.sub(text, 1, -4)
    end
    local bad = safeText(string.rep("\128", 3000), 2000)
    check("escaped bytes: within the cap", #bad <= 2000 and string.sub(bad, -3) == "...", #bad)
    check("escaped bytes: whole escapes only", string.gsub(bodyOf(bad), "\\x80", "") == "", string.sub(bad, -12))
    local shifted = safeText("a" .. string.rep("\128", 3000), 2000)
    check("escaped bytes after one character: within the cap", #shifted <= 2000, #shifted)
    check("escaped bytes after one character: whole escapes only", string.gsub(bodyOf(shifted), "\\x80", "") == "a", string.sub(shifted, -12))
    check("escaped bytes: valid UTF-8", utf8.len(bad) ~= nil and utf8.len(shifted) ~= nil)
    check("escaped text passes a second encoder unchanged", safeText(shifted, 2000) == shifted)
    check("short invalid text: escaped, not cut", safeText("ok\255", 2000) == "ok\\xFF")
    local mixed = safeText(string.rep("\195\169", 1500) .. string.rep("\128", 10), 2000)
    check("characters before escapes: cut on a character boundary", #mixed <= 2000 and utf8.len(mixed) ~= nil, #mixed)
end

-- ── client logs ──

do
    local w = newWorld()
    channelIn(w, CHAN_PREFIX .. "n1")
    w.clientEnv.say = function(text: string)
        w.clientLog.MessageOut:Fire(text, MessageType.MessageWarning)
    end
    runClient(w, 'say("from client")\nsay("[MCP] internal")\nreturn 1', "n1")
    local report = w.fired[1] and w.fired[1][1]
    local logs = report and report.logs or {}
    check("client logs: kept, [MCP] lines dropped", #logs == 1, #logs)
    check("client logs: level and message", logs[1] and logs[1].level == "warning" and logs[1].message == "from client", logs[1] and logs[1].level)
end

-- ── the server runner ──

do
    local w = newWorld(false)
    runTemplate(buildTestRunner("serverRan = true", 30, "n1", 15), w.serverEnv)
    check("server not Studio: no channel made", #w.made == 0, #w.made)
    check("server not Studio: the code doesn't run", w.serverEnv.serverRan == nil)
    check("server not Studio: no EndTest", #w.ended == 0, #w.ended)
end

do
    local w = newWorld()
    w.serverEnv.runClient = function()
        runClient(w, 'say("hi")\nreturn workspaceCamera ~= nil', "n1")
    end
    w.clientEnv.workspaceCamera = {}
    w.clientEnv.say = function(text: string)
        w.clientLog.MessageOut:Fire(text, MessageType.MessageOutput)
    end
    runTemplate(buildTestRunner("runClient()\nreturn 5", 30, "n1", 15), w.serverEnv)
    local channel = w.made[1]
    local ended = w.ended[1]
    check("server: makes the channel at runtime", channel and channel.ClassName == "RemoteEvent" and channel.Name == CHAN_PREFIX .. "n1", channel and channel.Name)
    check("server: one EndTest", #w.ended == 1, #w.ended)
    check("server: its own result", ended and ended.success == true and ended.value == "5", ended and ended.value)
    check("server: client merged", ended and ended.client and ended.client.ok == true and ended.client.value == "true", ended and ended.client and ended.client.value)
    check("server: client logs merged", ended and ended.client and #ended.client.logs == 1 and ended.client.logs[1].message == "hi")
    check("server: channel destroyed", channel and channel.destroyed == true)
    check("server: didn't wait out the client timeout", w.now < 1, w.now)
    -- the watchdog after the end: no second EndTest, no timeout flag
    for _, fn in w.spawned do
        fn()
    end
    check("server: the watchdog does nothing after the end", #w.ended == 1 and ended.isTimeout == false, #w.ended)
end

do
    local w = newWorld()
    runTemplate(buildTestRunner("return 1", 30, "n1", 15), w.serverEnv)
    local client = w.ended[1] and w.ended[1].client
    check("no report: client.ok false", client and client.ok == false)
    check("no report: says so", client and type(client.error) == "string" and string.find(client.error, "within 15 s", 1, true) ~= nil, client and client.error)
    check("no report: waited until the client timeout", w.now >= 15 and w.now < 16, w.now)
    check("no report: the server part still succeeds", w.ended[1] and w.ended[1].success == true)
end

do
    -- A junk report is ignored and the next one is cleaned again on the server.
    local w = newWorld()
    w.serverEnv.runClient = function()
        local ch = w.rs:FindFirstChild(CHAN_PREFIX .. "n1")
        ch:FireServer("junk")
        ch:FireServer({ ok = true, value = "a\255", logs = { { level = "output", message = "m\255" }, "junk" } })
        ch:FireServer({ ok = false, value = "second" })
    end
    runTemplate(buildTestRunner("runClient()", 30, "n1", 15), w.serverEnv)
    local client = w.ended[1] and w.ended[1].client
    check("server: first table report kept", client and client.ok == true and client.value == "a\\xFF", client and client.value)
    check("server: client logs cleaned", client and #client.logs == 1 and client.logs[1].message == "m\\xFF", client and #client.logs)
end

do
    local w = newWorld()
    runTemplate(buildTestRunner('return "__TIMEOUT__ %d"', 30, "n1"), w.serverEnv)
    local ended = w.ended[1]
    check("server without client: no channel", #w.made == 0, #w.made)
    check("server without client: no client field", ended and ended.client == nil)
    check("server without client: the code's text is kept", ended and ended.value == "__TIMEOUT__ %d", ended and ended.value)
end

do
    -- The real order: the server body (none here) ends at once, and the
    -- client joins, spawns and reports a couple of seconds later.
    local w = newWorld()
    local channelAtReport: any = nil
    w.onWait = function()
        if w.now >= 2 and not w.delivered then
            w.delivered = true
            local ch = w.rs:FindFirstChild(CHAN_PREFIX .. "n1")
            channelAtReport = { found = ch ~= nil, destroyed = ch and ch.destroyed == true }
            runClient(w, 'return "late"', "n1")
        end
    end
    runTemplate(buildTestRunner("", 30, "n1", 15), w.serverEnv)
    local ended = w.ended[1]
    local channel = w.made[1]
    check("late report: one EndTest", #w.ended == 1, #w.ended)
    check("late report: the channel was still there", channelAtReport and channelAtReport.found and not channelAtReport.destroyed)
    check("late report: merged", ended and ended.client and ended.client.ok == true and ended.client.value == "late", ended and ended.client and ended.client.error)
    check("late report: channel destroyed afterwards", channel and channel.destroyed == true)
    check("late report: waited about 2 s, not 15", w.now >= 2 and w.now < 3, w.now)
    check("late report: the server part succeeds", ended and ended.success == true)
end

do
    -- A body that sets globals named like the runner's locals can't keep it
    -- from ending the test.
    local w = newWorld()
    runTemplate(buildTestRunner("finished = true\nreturn 1", 30, "n1"), w.serverEnv)
    for _, fn in w.spawned do
        fn()
    end
    check("server body sets finished = true: one EndTest", #w.ended == 1, #w.ended)
    check("server body sets finished = true: its result", w.ended[1] and w.ended[1].success == true and w.ended[1].value == "1")
    local c = newWorld()
    c.serverEnv.runClient = function()
        runClient(c, "return 2", "n1")
    end
    runTemplate(buildTestRunner("runClient()\nchannel = nil\nclientReport = nil\nreturn 1", 30, "n1", 15), c.serverEnv)
    local ended = c.ended[1]
    check("server body sets channel = nil: client still merged", ended and ended.client and ended.client.ok == true and ended.client.value == "2", ended and ended.client and ended.client.error)
    check("server body sets channel = nil: channel destroyed", c.made[1] and c.made[1].destroyed == true)
end

-- A runner in a test that carries another run's nonce does nothing: no body,
-- no channel, no EndTest.
do
    local w = newWorld()
    w.testArgs = { mcp_run = "n2" }
    runTemplate(buildTestRunner("serverRan = true\nreturn 1", 30, "n1", 15), w.serverEnv)
    check("another run's nonce: the code doesn't run", w.serverEnv.serverRan == nil)
    check("another run's nonce: no channel made", #w.made == 0, #w.made)
    check("another run's nonce: no EndTest", #w.ended == 0, #w.ended)
end

-- Test args without a nonce, or a GetTestArgs that fails, run as before the
-- check: a server Script seeing our args is unconfirmed until the live test,
-- and standing down there would hang every run.
for _, case in { { "no test args", nil }, { "args without a nonce", {} }, { "args not a table", "n1" } } do
    local w = newWorld()
    w.testArgs = case[2]
    runTemplate(buildTestRunner("return 1", 30, "n1"), w.serverEnv)
    check(case[1] .. ": the runner still runs", #w.ended == 1 and w.ended[1].success == true, #w.ended)
end

do
    local w = newWorld()
    w.testArgsError = true
    runTemplate(buildTestRunner("return 1", 30, "n1"), w.serverEnv)
    check("GetTestArgs fails: the runner still runs", #w.ended == 1 and w.ended[1].success == true)
end

-- ── leftovers ──

local function plant(parent: any, class: string, name: string): any
    local x = fakeInstance(class, name)
    x.Parent = parent
    return x
end

do
    local oldClient = plant(place.sps, "LocalScript", CLIENT_PREFIX .. "OLD-1")
    local keep = plant(place.sps, "LocalScript", "Controls")
    local oldChan = plant(place.rs, "RemoteEvent", CHAN_PREFIX .. "OLD-1")
    local near = plant(place.rs, "RemoteEvent", "MCP_Chan_x")
    local oldRunner = plant(place.sss, "Script", TEST_SCRIPT_NAME)
    local otherScript = plant(place.sss, "Script", CLIENT_PREFIX .. "kept")
    local removed = clearRunLeftovers()
    check("leftovers: three removed", removed == 3, removed)
    check("leftovers: old runner, client and channel gone", oldRunner.destroyed == true and oldClient.destroyed == true and oldChan.destroyed == true)
    check("leftovers: other objects kept", keep.destroyed == nil and near.destroyed == nil and otherScript.destroyed == nil)
    near:Destroy()
    otherScript:Destroy()
    check("leftovers: only Controls left", #place.sps:GetChildren() == 1 and #place.rs:GetChildren() == 0 and #place.sss:GetChildren() == 0)
end

-- ── the handler: cleanup before and after, what it injects ──

local function names(container: any): { string }
    local out = {}
    for _, c in container:GetChildren() do
        table.insert(out, c.Name)
    end
    table.sort(out)
    return out
end
do
    plant(place.sps, "LocalScript", CLIENT_PREFIX .. "OLD-1")
    plant(place.rs, "RemoteEvent", CHAN_PREFIX .. "OLD-1")
    plant(place.sss, "Script", "MCPTestScript")
    local during: any = nil
    studio.play = function(mode: string): any
        local client = place.sps:FindFirstChild(CLIENT_PREFIX .. "GUID-1")
        local runner = place.sss:FindFirstChild("MCPTestScript")
        during = {
            mode = mode,
            sps = names(place.sps),
            rs = names(place.rs),
            runners = #place.sss:GetChildren(),
            client = client,
            runner = runner,
        }
        -- a copy of the channel lands in the Edit place (a save mid-run, say)
        plant(place.rs, "RemoteEvent", CHAN_PREFIX .. "GUID-1")
        return { success = true, value = "1", client = { ok = true, value = "2", logs = {} } }
    end
    local r = handlers.run_script_in_play_mode({ code = "return 1", client_code = "return 2", timeout = 5, client_timeout = 7 })
    check("run: the EndTest table comes back", r.success == true and r.client and r.client.value == "2", r.error)
    check("run: play mode", during and during.mode == "play")
    check("run: old client runner removed before the run", during and table.concat(during.sps, ",") == "Controls," .. CLIENT_PREFIX .. "GUID-1", during and table.concat(during.sps, ","))
    check("run: old channel removed before the run", during and #during.rs == 0, during and table.concat(during.rs, ","))
    check("run: one server runner", during and during.runners == 1, during and during.runners)
    check("run: client runner is an archivable LocalScript", during and during.client and during.client.ClassName == "LocalScript" and during.client.Archivable == true)
    check("run: client runner carries the body and its nonce", during and during.client and string.find(during.client.Source, "return 2", 1, true) ~= nil and string.find(during.client.Source, '"GUID-1"', 1, true) ~= nil)
    check("run: server runner carries the nonce and both timeouts", during and during.runner and string.find(during.runner.Source, 'local RUN_NONCE = "GUID-1"', 1, true) ~= nil
        and string.find(during.runner.Source, "local CLIENT_TIMEOUT = 7", 1, true) ~= nil and string.find(during.runner.Source, "local TIMEOUT = 5", 1, true) ~= nil)
    check("run: the test args carry the same nonce", studio.args and studio.args.mcp_run == "GUID-1"
        and during and during.runner and string.find(during.runner.Source, 'args.mcp_run ~= "GUID-1"', 1, true) ~= nil)
    check("run: server runner is archivable", during and during.runner and during.runner.Archivable == true)
    check("run: nothing of the run left in StarterPlayerScripts", table.concat(names(place.sps), ",") == "Controls", table.concat(names(place.sps), ","))
    check("run: no channel left in ReplicatedStorage", #place.rs:GetChildren() == 0, table.concat(names(place.rs), ","))
    check("run: no server runner left", #place.sss:GetChildren() == 0)
end

do
    -- Without client_code: leftovers still go, and nothing goes into StarterPlayerScripts.
    plant(place.sps, "LocalScript", CLIENT_PREFIX .. "OLD-2")
    local during: any = nil
    studio.play = function(): any
        during = { sps = names(place.sps), runner = place.sss:FindFirstChild("MCPTestScript") }
        return { success = true, value = "1" }
    end
    local r = handlers.run_script_in_play_mode({ code = "return 1" })
    check("server-only run: result", r.success == true and r.client == nil)
    check("server-only run: leftover removed, no client runner", during and table.concat(during.sps, ",") == "Controls", during and table.concat(during.sps, ","))
    check("server-only run: no client wait in the runner", during and during.runner and string.find(during.runner.Source, "local CLIENT_TIMEOUT = nil", 1, true) ~= nil)
    check("server-only run: still tied to its test", during and during.runner and studio.args and studio.args.mcp_run == "GUID-2"
        and string.find(during.runner.Source, 'local RUN_NONCE = "GUID-2"', 1, true) ~= nil)
end

do
    -- client_code alone is a whole call.
    local during: any = nil
    studio.play = function(): any
        during = { runner = place.sss:FindFirstChild("MCPTestScript"), client = place.sps:FindFirstChild(CLIENT_PREFIX .. "GUID-3") }
        return { success = true }
    end
    local r = handlers.run_script_in_play_mode({ client_code = "return 3" })
    check("client-only run: runs", r.success == true and during and during.runner and during.client, r.error)
    check("client-only run: default client timeout 15", during and during.runner and string.find(during.runner.Source, "local CLIENT_TIMEOUT = 15", 1, true) ~= nil)
end

do
    local plays = studio.plays
    local noCode = handlers.run_script_in_play_mode({ timeout = 5 })
    check("no code and no client_code: refused", type(noCode.error) == "string", noCode.error)
    local server = handlers.run_script_in_play_mode({ code = "return 1", client_code = "return 2", mode = "run_server" })
    check("client_code in run_server: refused", type(server.error) == "string" and string.find(server.error, "start_play", 1, true) ~= nil, server.error)
    RunService.running = true
    local running = handlers.run_script_in_play_mode({ code = "return 1", client_code = "return 2" })
    local runningPlain = handlers.run_script_in_play_mode({ code = "return 1" })
    RunService.running = false
    check("client_code during a test: refused", type(running.error) == "string" and string.find(running.error, "Edit mode", 1, true) ~= nil, running.error)
    check("plain code in a running copy: refused", type(runningPlain.error) == "string" and string.find(runningPlain.error, "Edit mode", 1, true) ~= nil, runningPlain.error)
    check("refusals start no play test and inject nothing", studio.plays == plays and #place.sss:GetChildren() == 0 and table.concat(names(place.sps), ",") == "Controls")
end

do
    -- Play fails to start: the error comes back and nothing of the run stays.
    studio.play = function(): any
        error("Studio is busy")
    end
    local r = handlers.run_script_in_play_mode({ code = "return 1", client_code = "return 2" })
    check("play fails: the error", type(r.error) == "string" and string.find(r.error, "Play mode failed", 1, true) ~= nil and string.find(r.error, "Studio is busy", 1, true) ~= nil, r.error)
    check("play fails: no client runner left", table.concat(names(place.sps), ",") == "Controls", table.concat(names(place.sps), ","))
    check("play fails: no server runner or channel left", #place.sss:GetChildren() == 0 and #place.rs:GetChildren() == 0)
end

do
    -- The test ends without the runner's table (a stale stop signal's
    -- EndTest({}), or a test that was already running): with client_code
    -- that is an error, since the client part may never have run.
    for _, case in { { "empty table", {} }, { "no table", nil }, { "a string", "ok" } } do
        studio.play = function(): any
            return case[2]
        end
        local r = handlers.run_script_in_play_mode({ client_code = "return 2" })
        check("no runner result (" .. case[1] .. "): an error", type(r.error) == "string" and string.find(r.error, "without the runner's result", 1, true) ~= nil, r.error)
        check("no runner result (" .. case[1] .. "): no client field", r.client == nil and r.success == nil)
    end
    studio.play = function(): any
        return {}
    end
    local plain = handlers.run_script_in_play_mode({ code = "return 1" })
    check("no runner result without client_code: passed on as before", plain.error == nil and next(plain) == nil)
end

-- ── a test that playtest start began, seen from the Edit copy ──

do
    -- playtest start leaves the test running in the background; the Edit
    -- copy's IsRunning() stays false, so the count is what refuses a run.
    local blocked: thread? = nil
    studio.play = function(): any
        blocked = coroutine.running()
        return coroutine.yield()
    end
    plant(place.sss, "Script", TEST_SCRIPT_NAME)
    plant(place.sps, "LocalScript", CLIENT_PREFIX .. "OLD-3")
    local started = handlers.start_stop_play({ mode = "start_play" })
    check("playtest start: started", started.result == "Play mode started", started.result)
    check("playtest start: its test args carry no run nonce", studio.args and studio.args.mcp_run == nil)
    check("playtest start: leftovers cleared before the test", #place.sss:GetChildren() == 0 and table.concat(names(place.sps), ",") == "Controls")
    check("playtest start: counted while it runs", playTestsStartedHere == 1, playTestsStartedHere)
    studio.play = function(): any
        return { success = true }
    end
    local plays = studio.plays
    local withClient = handlers.run_script_in_play_mode({ code = "return 1", client_code = "return 2" })
    local plain = handlers.run_script_in_play_mode({ code = "return 1" })
    check("run during playtest start (client_code): refused", type(withClient.error) == "string" and string.find(withClient.error, "Edit mode", 1, true) ~= nil, withClient.error)
    check("run during playtest start (code): refused", type(plain.error) == "string" and string.find(plain.error, "Edit mode", 1, true) ~= nil, plain.error)
    check("run during playtest start: no play call, nothing injected", studio.plays == plays and #place.sss:GetChildren() == 0 and table.concat(names(place.sps), ",") == "Controls")
    -- the test ends (playtest stop, or the user's Stop)
    if blocked then
        coroutine.resume(blocked, {})
    end
    check("test ended: no longer counted", playTestsStartedHere == 0, playTestsStartedHere)
    studio.play = function(): any
        return { success = true, value = "1" }
    end
    local after = handlers.run_script_in_play_mode({ code = "return 1" })
    check("test ended: run works again", after.success == true, after.error)
    -- run_server, and a start that returns at once (a test already running)
    blocked = nil
    studio.play = function(): any
        blocked = coroutine.running()
        return coroutine.yield()
    end
    local server = handlers.start_stop_play({ mode = "run_server" })
    check("run_server start: counted", server.result == "Run server mode started" and playTestsStartedHere == 1, server.result)
    if blocked then
        coroutine.resume(blocked, {})
    end
    studio.play = function(): any
        return {}
    end
    local again = handlers.start_stop_play({ mode = "start_play" })
    check("start that returns at once: not counted", again.result == "Already in play mode (or failed to start)" and playTestsStartedHere == 0, playTestsStartedHere)
    studio.play = function(): any
        error("no Studio")
    end
    handlers.start_stop_play({ mode = "start_play" })
    check("start that fails: not counted", playTestsStartedHere == 0, playTestsStartedHere)
end

-- ── `device`: set before the test, put back when it ends (set_device itself needs Studio) ──

do
    local calls: { any } = {}
    handlers.set_device = function(p: any): any
        table.insert(calls, { device = p.device, orientation = p.orientation })
        if p.device == "nokia" then
            return { error = "no device" }
        end
        return { ok = true, device = p.device, previous = { device = "average_windows", orientation = "landscape" } }
    end
    -- playtest start: the device is back only once the test ends
    local blocked: thread? = nil
    studio.play = function(): any
        blocked = coroutine.running()
        return coroutine.yield()
    end
    local started = handlers.start_stop_play({ mode = "start_play", device = "phone", orientation = "portrait" })
    check("start with device: set first", #calls == 1 and calls[1].device == "phone" and calls[1].orientation == "portrait")
    check("start with device: reported without `previous`", started.device ~= nil and started.device.device == "phone" and started.device.previous == nil)
    if blocked then
        coroutine.resume(blocked, {})
    end
    check("start with device: put back when the test ends", #calls == 2 and calls[2].device == "average_windows" and calls[2].orientation == "landscape")
    -- an unknown device: refused, no test
    local plays = studio.plays
    local bad = handlers.start_stop_play({ mode = "start_play", device = "nokia" })
    check("start with an unknown device: refused before play", bad.error == "no device" and studio.plays == plays)
    -- no device: set_device is never called
    table.clear(calls)
    studio.play = function(): any
        return {}
    end
    handlers.start_stop_play({ mode = "start_play" })
    check("start without device: the Simulator is left alone", #calls == 0)
    -- playtest run: set, the run, put back, and the result says which
    studio.play = function(): any
        check("run with device: set before the test", #calls == 1 and calls[1].device == "phone")
        return { success = true, value = "1" }
    end
    local r = handlers.run_script_in_play_mode({ code = "return 1", device = "phone" })
    check("run with device: put back after", #calls == 2 and calls[2].device == "average_windows")
    check("run with device: the result names it", r.success == true and r.device ~= nil and r.device.device == "phone" and r.device.previous == nil)
    table.clear(calls)
    plays = studio.plays
    local refused = handlers.run_script_in_play_mode({ code = "return 1", device = "nokia" })
    check("run with an unknown device: refused, nothing left behind", refused.error == "no device" and studio.plays == plays and #place.sss:GetChildren() == 0)
    handlers.set_device = nil
end

-- ── route_walk (playtest walk): the package, its cleanup, the handler's refusals and its answer ──

do
    local old = plant(place.rs, "Folder", "__MCP_Pkg_abc")
    local near = plant(place.rs, "Folder", "MCP_Pkg_x")
    local removed = clearRunLeftovers()
    check("clearRunLeftovers removes a package left in ReplicatedStorage", removed == 1 and old.destroyed == true and near.destroyed == nil, removed)
    near:Destroy()
end

do
    local goalPart = fakeInstance("BasePart", "Finish")
    local pkg = walkPackage("__MCP_Pkg_t", { runs = {} }, { Goal1 = goalPart })
    local function child(a: string, b: string): any
        local folder = pkg:FindFirstChild(a)
        return folder and folder:FindFirstChild(b)
    end
    check("package: in ReplicatedStorage, archivable", pkg.Parent == place.rs and pkg.Archivable == true and pkg.Name == "__MCP_Pkg_t")
    check("package: holds both libraries as archivable ModuleScripts", child("pathfinder", "A") and child("pathfinder", "B") and child("follower", "Follow")
        and child("follower", "Client").ClassName == "ModuleScript" and child("follower", "Client").Archivable == true and pkg:FindFirstChild("follower").Archivable == true)
    check("package: a core require is rewritten", child("pathfinder", "A").Source == "return require(script.Parent.B)", child("pathfinder", "A").Source)
    check("package: the follower's requires are rewritten, to the core too",
        child("follower", "Client").Source == "local P = require(script.Parent.Parent.pathfinder.A)\nlocal F = require(script.Parent.Follow)\nreturn 1", child("follower", "Client").Source)
    check("package: a ref is an archivable ObjectValue", child("refs", "Goal1").ClassName == "ObjectValue" and child("refs", "Goal1").Value == goalPart and child("refs", "Goal1").Archivable == true)
    check("package: the request is a StringValue", pkg:FindFirstChild("Request").ClassName == "StringValue" and HttpService:JSONDecode(pkg:FindFirstChild("Request").Value).runs ~= nil)
    pkg:Destroy()
end

do
    -- inject runs after the run's first cleanup, so what it places is there during the test and gone after it
    local during: any = nil
    studio.play = function(): any
        during = place.rs:FindFirstChild("__MCP_Pkg_inj") ~= nil
        return { success = true, value = "1" }
    end
    plant(place.rs, "Folder", "__MCP_Pkg_OLD")
    handlers.run_script_in_play_mode({ code = "return 1", inject = function()
        plant(place.rs, "Folder", "__MCP_Pkg_inj")
    end })
    check("inject runs after the first cleanup, so the package survives it", during == true)
    check("... and the cleanup after the run removes it", #place.rs:GetChildren() == 0, table.concat(names(place.rs), ","))
end

do
    walkPlace["Workspace.Obby.Finish"] = fakeInstance("BasePart", "Finish")
    walkPlace["Workspace.Obby"] = fakeInstance("Folder", "Obby")
    local played = 0
    studio.play = function(): any
        played += 1
        return { success = true, value = "1" }
    end
    local r = handlers.route_walk({ goal = "Workspace.Obby.Finish", timeout = 400 })
    check("a timeout of 400 is refused", r.error == "walk: timeout is 1 to 300 s", r.error)
    check("a timeout of 0 is refused", handlers.route_walk({ goal = "Workspace.Obby.Finish", timeout = 0 }).error == "walk: timeout is 1 to 300 s")
    r = handlers.route_walk({ goal = "Workspace.Nope" })
    check("a goal that isn't a part, a model or a point is refused", r.error == "walk: goal not found: Workspace.Nope", r.error)
    check("a folder is not a goal", handlers.route_walk({ goal = "Workspace.Obby" }).error == "walk: goal not found: Workspace.Obby")
    check("a start that isn't there is refused", handlers.route_walk({ goal = "Workspace.Obby.Finish", start = "Workspace.Gone" }).error == "walk: start not found: Workspace.Gone")
    check("a course that isn't there is refused", handlers.route_walk({ goal = "Workspace.Obby.Finish", course = "Workspace.Gone" }).error == "walk: course path not found: Workspace.Gone")
    check("no refusal starts a test", played == 0, played)
end

do
    -- one run: the package during the test, the timeouts, the report as the answer
    local killer = fakeInstance("BasePart", "Killer")
    plant(killer, "LuaSourceContainer", "Kill").Source = "kill"
    local plain = fakeInstance("BasePart", "Plain")
    plant(plain, "LuaSourceContainer", "Spin").Source = "spin"
    table.insert(walkHazards, killer)
    table.insert(walkHazards, plain)
    local during: any = nil
    studio.play = function(): any
        local pkg = nil
        for _, c in place.rs:GetChildren() do
            if string.sub(c.Name, 1, 10) == "__MCP_Pkg_" then
                pkg = c
            end
        end
        local runner = place.sss:FindFirstChild("MCPTestScript")
        local client = nil
        for _, c in place.sps:GetChildren() do
            if string.sub(c.Name, 1, #CLIENT_PREFIX) == CLIENT_PREFIX then
                client = c
            end
        end
        during = { pkg = pkg, runner = runner, client = client, request = pkg and HttpService:JSONDecode(pkg:FindFirstChild("Request").Value) }
        return { success = true, value = HttpService:JSONEncode({ reports = { { reached = true, followed = true, summary = "Reached Obby.Finish in 3.0 s: 1 moves, no jumps." } } }), client = { ok = true, value = "ok", logs = {} } }
    end
    local r = handlers.route_walk({ goal = "Workspace.Obby.Finish", start = { 1, 2, 3 }, course = "Workspace.Obby" })
    check("walk: the report is the answer", r.reached == true and r.summary == "Reached Obby.Finish in 3.0 s: 1 moves, no jumps.", r.error)
    check("walk: the package was in the place during the test", during and during.pkg ~= nil and during.pkg:FindFirstChild("follower") ~= nil)
    local run = during and during.request and during.request.runs[1]
    check("walk: the request names the goal by a ref and the start by its point", run and run.goal.ref == "Goal1" and run.goal.name == "Workspace.Obby.Finish" and run.start.point[1] == 1 and run.start.point[3] == 3 and run.timeout == 60)
    check("walk: the course is a list of refs", run and type(run.course) == "table" and run.course[1] == "Course1_1")
    local refs = during and during.pkg and during.pkg:FindFirstChild("refs")
    check("walk: the refs point at the instances", refs and refs:FindFirstChild("Goal1").Value == walkPlace["Workspace.Obby.Finish"] and refs:FindFirstChild("Course1_1").Value == walkPlace["Workspace.Obby"])
    check("walk: only the part a script reveals as a hazard is handed over", refs and refs:FindFirstChild("Hazard1").Value == killer and refs:FindFirstChild("Hazard2") == nil)
    check("walk: the server's timeout covers the run, the client's a little more", during and string.find(during.runner.Source, "local TIMEOUT = 125", 1, true) ~= nil and string.find(during.runner.Source, "local CLIENT_TIMEOUT = 135", 1, true) ~= nil)
    check("walk: the server waits for the plan as well as the run", during and string.find(during.runner.Source, "math.min(20, timeout / 3)", 1, true) ~= nil)
    check("walk: the server code and the client code name the package", during and string.find(during.runner.Source, string.format("%q", during.pkg.Name), 1, true) ~= nil and string.find(during.client.Source, string.format("%q", during.pkg.Name), 1, true) ~= nil)
    check("walk: nothing of the run is left", #place.rs:GetChildren() == 0 and #place.sss:GetChildren() == 0, table.concat(names(place.rs), ","))

    -- several runs (the bench): a list comes back
    studio.play = function(): any
        return { success = true, value = HttpService:JSONEncode({ reports = { { reached = true }, { reached = false } } }) }
    end
    r = handlers.route_walk({ runs = { { goal = "Workspace.Obby.Finish", timeout = 10 }, { goal = { 4, 5, 6 }, timeout = 20, agent = { walk_speed = 24 }, plan_agent = { walk_speed = 30 } } } })
    check("walk: runs give a list of reports", r.runs ~= nil and #r.runs == 2 and r.runs[1].reached == true and r.runs[2].reached == false, r.error)

    -- a run that fails, and one that returns no report
    studio.play = function(): any
        return { success = false, error = "boom" }
    end
    check("walk: a failed run says so", handlers.route_walk({ goal = "Workspace.Obby.Finish" }).error == "walk: the run failed: boom")
    studio.play = function(): any
        return { success = true, value = "not json" }
    end
    check("walk: a run without a report says so", handlers.route_walk({ goal = "Workspace.Obby.Finish" }).error == "walk: the run returned no report")
    RunService.running = true
    check("walk: refused while a test runs, as run is", string.find(handlers.route_walk({ goal = "Workspace.Obby.Finish" }).error or "", "a test is running", 1, true) ~= nil)
    RunService.running = false
end

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then
    error("tests failed")
end
