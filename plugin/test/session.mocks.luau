-- Fakes for the Shared Studio tests (session.test.luau): an undo history with
-- names, a task library that runs spawned functions at once, and an
-- HttpService whose polls hand out queued commands and record what was sent.
-- task.wait ends a loop (errors "STOP_LOOP") once the poll queue is empty.
local studioId = "studio-1"
local studioLabel = "Place1"
-- GetAttribute: the loops skip polling in a `script test` Studio (GaxiaRbxToolsHeadless)
-- CoreGui's attributes outlive a plugin reload
local coreGui: { [string]: any } = {}
local game = {
    PlaceId = 0, Name = "Place1", GetAttribute = function(_self: any, _name: string): any return nil end,
    GetService = function(_self: any, name: string): any
        assert(name == "CoreGui", name)
        return {
            GetAttribute = function(_: any, key: string): any return coreGui[key] end,
            SetAttribute = function(_: any, key: string, value: any) coreGui[key] = value end,
        }
    end,
}
-- the wall clock and os.clock run together, as in one Studio process
local processStart = os.time() - os.clock()
local DateTime = { now = function(): any return { UnixTimestampMillis = (processStart + os.clock()) * 1000 } end }
local AUTH_TOKEN = ""
local SERVER_URL = "http://localhost:8765"
local POLL_INTERVAL, RETRY_INTERVAL, PAUSED_INTERVAL, CONTROL_POLL_INTERVAL = 0.5, 2, 1, 0.25
local running = true
-- The two servers the plugin polls; the cloud one is set up by the test that needs it.
local LINKS: any = {
    here = { name = "Local", server = { url = SERVER_URL, token = AUTH_TOKEN }, state = "connected" },
    cloud = { name = "Cloud", server = nil, state = "connecting" },
}
local function setLinkState(link: any, state: string, reason: string?)
    link.state, link.reason = state, reason
end

local Enum: any = {
    FinishRecordingOperation = { Commit = { Name = "Commit" }, Cancel = { Name = "Cancel" } },
    HttpContentType = { ApplicationJson = { Name = "ApplicationJson" } },
}

local fakePlaying, fakeServer = false, false
local RunService = {
    IsRunning = function(_self: any): boolean
        return fakePlaying
    end,
    IsServer = function(_self: any): boolean
        return fakeServer
    end,
}

-- plugin settings (user-global in Studio) and the Unloading signal's handlers.
local unloading: { () -> () } = {}
local settings: { [string]: any } = {}
local plugin = {
    GetSetting = function(_self: any, key: string): any
        return settings[key]
    end,
    SetSetting = function(_self: any, key: string, value: any)
        settings[key] = value
    end,
    Unloading = {
        Connect = function(_self: any, fn: () -> ())
            table.insert(unloading, fn)
        end,
    },
}
local StudioTestService = {
    EndTest = function(_self: any, _args: any) end,
}

-- history.undo / history.redo: step names, newest last. history.busy: another
-- recording is open, so TryBeginRecording refuses.
local history = { undo = {} :: { string }, redo = {} :: { string }, begun = {} :: { string }, canCalls = 0, busy = false }
local ChangeHistoryService = {
    TryBeginRecording = function(_self: any, name: string, _display: string?): number?
        if history.busy then
            return nil
        end
        table.insert(history.begun, name)
        return #history.begun
    end,
    IsRecordingInProgress = function(_self: any): boolean
        return history.busy
    end,
    FinishRecording = function(_self: any, id: number, op: any)
        if op.Name == "Commit" then
            table.insert(history.undo, history.begun[id])
            table.clear(history.redo)
        end
    end,
    Undo = function(_self: any)
        local step = table.remove(history.undo)
        if step then
            table.insert(history.redo, step)
        end
    end,
    Redo = function(_self: any)
        local step = table.remove(history.redo)
        if step then
            table.insert(history.undo, step)
        end
    end,
    GetCanUndo = function(_self: any): (boolean, string?)
        history.canCalls += 1
        return #history.undo > 0, history.undo[#history.undo]
    end,
    GetCanRedo = function(_self: any): (boolean, string?)
        history.canCalls += 1
        return #history.redo > 0, history.redo[#history.redo]
    end,
}

local loopStopping = false
local task = {
    spawn = function(fn: (...any) -> ...any, ...: any): thread
        local co = coroutine.create(fn)
        local ok, err = coroutine.resume(co, ...)
        if not ok then
            error(err)
        end
        return co
    end,
    wait = function(t: number?): number
        if loopStopping then
            error("STOP_LOOP", 0)
        end
        return t or 0
    end,
}

-- net.polls: commands the next GETs return (a table, or nil for an empty reply).
-- net.gets: { url, headers } per GET. net.posts: { url, result } per POST that went
-- through; net.postError makes the next POST fail with that text.
local net = { polls = {} :: { any }, gets = {} :: { any }, posts = {} :: { any }, postError = nil :: string?, encoded = nil :: any, decoding = nil :: any }
local HttpService = {
    GetAsync = function(_self: any, url: string, _nocache: boolean, headers: any): string
        table.insert(net.gets, { url = url, headers = headers })
        if #net.polls == 0 then
            loopStopping = true
            error("HttpError: ConnectFail", 0)
        end
        local cmd = table.remove(net.polls, 1)
        net.decoding = cmd
        return "json"
    end,
    JSONDecode = function(_self: any, _text: string): any
        return net.decoding
    end,
    JSONEncode = function(_self: any, value: any): string
        net.encoded = value
        return "json"
    end,
    PostAsync = function(_self: any, url: string, _body: string, _type: any, _compress: boolean, _headers: any): string
        if net.postError then
            local text = net.postError
            net.postError = nil
            error(text, 0)
        end
        table.insert(net.posts, { url = url, result = net.encoded })
        return ""
    end,
}

local activityLog: { any } = {}
local function noteActivity(tool: string, seconds: number, err: string?, who: string?)
    table.insert(activityLog, { tool = tool, seconds = seconds, err = err, who = who })
end
local function describePollError(err: any): (string, boolean)
    return tostring(err), false
end
local function warn(...: any) end

-- Runs one of the poll loops until it has served every queued command.
local function runLoop(fn: () -> ()): string
    loopStopping = false
    LINKS.here.state, LINKS.cloud.state = "connected", "connected"
    local ok, err = pcall(fn)
    return if ok then "returned" else tostring(err)
end
