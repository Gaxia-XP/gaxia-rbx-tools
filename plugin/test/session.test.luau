-- Shared Studio (spec 2026-11-09 section 7) on the fakes in session.mocks.luau:
-- the session a command runs as, the "[label #tag]" undo step prefix, undo and
-- redo over the caller's own steps only, and the x-studio-play poll header.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or ""))
    end
end

local HUD = { id = "s-hud", label = "HUD UI", tag = "a1b2c3", shared = true }
local MAP = { id = "s-map", label = "Map", tag = "d4e5f6", shared = true }
local SOLO = { id = "s-solo", label = "Solo", tag = "0f0f0f", shared = false }

-- Runs fn as a command-loop command of `session` (nil = no session).
local function as(session: any, fn: () -> any): any
    return executeWithTimeout(fn, {}, 10, session)
end
local function step(session: any, name: string)
    as(session, function()
        return withRecording(name, function()
            return { ok = true }
        end)
    end)
end
local function reset(undo: { string }, redo: { string }?)
    history.undo = table.clone(undo)
    history.redo = table.clone(redo or {})
    history.canCalls = 0
end
local function names(list: { string }): string
    return table.concat(list, "|")
end

-- recording prefix ---------------------------------------------------------
do
    table.clear(history.begun)
    step(nil, "MCP instance set")
    step(HUD, "MCP instance set")
    check("no session: the step name is unchanged", history.begun[1] == "MCP instance set", history.begun[1])
    check("a session prefixes [label #tag]", history.begun[2] == "[HUD UI #a1b2c3] MCP instance set", history.begun[2])
    check("the prefixed step is on the undo stack", history.undo[#history.undo] == "[HUD UI #a1b2c3] MCP instance set")
    check("the poller thread itself has no session", sessionByThread[coroutine.running()] == nil)
    local caught = as(HUD, function()
        local seen = sessionByThread[coroutine.running()]
        return { label = if seen then seen.label else "none" }
    end)
    check("the handler's thread sees its session", caught.label == "HUD UI", caught.label)
    local after = as(nil, function()
        return { label = if sessionByThread[coroutine.running()] then "leaked" else "none" }
    end)
    check("the next command without a session sees none", after.label == "none", after.label)
    local junk = as("not a table", function()
        return { label = if sessionByThread[coroutine.running()] then "set" else "none" }
    end)
    check("a non-table session is ignored", junk.label == "none", junk.label)
end

-- undo / redo ownership ----------------------------------------------------
local A1, A2 = "[HUD UI #a1b2c3] MCP instance set", "[HUD UI #a1b2c3] MCP build group"
local B1 = "[Map #d4e5f6] MCP terrain fill"
local USER = "Move"

do
    reset({ B1, A1, A2 })
    local r = as(HUD, function()
        return handlers.undo({ count = 2 })
    end)
    check("shared: undo over two own steps", r.ok == true and r.undone == 2 and r.error == nil, r.error)
    check("shared: own steps moved to redo", names(history.undo) == B1 and names(history.redo) == A2 .. "|" .. A1, names(history.redo))
    check("shared: GetCanUndo before each step", history.canCalls == 2, history.canCalls)

    reset({ A1, B1, A2 })
    r = as(HUD, function()
        return handlers.undo({ count = 5 })
    end)
    check("shared: stops at a foreign step", r.error == "UNDO_NOT_YOURS" and r.code == "UNDO_NOT_YOURS" and r.undone == 1, r.error)
    check("shared: reports the foreign step", r.newest_step == B1, r.newest_step)
    check("shared: the foreign step stays", names(history.undo) == A1 .. "|" .. B1, names(history.undo))

    reset({ A1, USER })
    r = as(HUD, function()
        return handlers.undo({})
    end)
    check("shared: the user's own Studio step is not yours", r.code == "UNDO_NOT_YOURS" and r.undone == 0 and r.newest_step == USER, r.code)
    check("shared: nothing undone", names(history.undo) == A1 .. "|" .. USER)

    reset({})
    r = as(HUD, function()
        return handlers.undo({ count = 3 })
    end)
    check("shared: empty history undoes nothing", r.ok == true and r.undone == 0 and r.error == nil, r.error)

    reset({ A1, A2 })
    r = as(MAP, function()
        return handlers.undo({})
    end)
    check("shared: another session's tag does not match", r.code == "UNDO_NOT_YOURS" and r.newest_step == A2, r.code)

    reset({}, { B1, A1 })
    r = as(HUD, function()
        return handlers.redo({ count = 3 })
    end)
    check("shared: redo own step then stop at a foreign one", r.code == "REDO_NOT_YOURS" and r.error == "REDO_NOT_YOURS" and r.redone == 1, r.code)
    check("shared: redo reports the foreign step", r.newest_step == B1, r.newest_step)
    check("shared: redo left the foreign step", names(history.redo) == B1 and names(history.undo) == A1)

    reset({}, { A2, A1 })
    r = as(HUD, function()
        return handlers.redo({ count = 2 })
    end)
    check("shared: redo over own steps", r.ok == true and r.redone == 2, r.error)
end

-- no change without a shared session -----------------------------------------
do
    reset({ B1, USER, A1 })
    local r = as(nil, function()
        return handlers.undo({ count = 3 })
    end)
    check("no session: undo is unchanged", r.ok == true and r.undone == 3 and #history.undo == 0, r.error)
    check("no session: no GetCanUndo", history.canCalls == 0, history.canCalls)

    reset({ B1, USER, A1 })
    r = as(SOLO, function()
        return handlers.undo({ count = 2 })
    end)
    check("shared false: undo is unchanged", r.ok == true and r.undone == 2 and names(history.undo) == B1, r.error)
    check("shared false: no GetCanUndo", history.canCalls == 0, history.canCalls)

    reset({}, { B1, USER })
    r = as(SOLO, function()
        return handlers.redo({ count = 2 })
    end)
    check("shared false: redo is unchanged", r.ok == true and r.redone == 2 and #history.redo == 0, r.error)
end

-- the poll loops -------------------------------------------------------------
handlers.probe = function(_payload)
    local s = sessionByThread[coroutine.running()]
    return { ok = true, label = if s then s.label else "none" }
end

do
    -- command loop: a session's command runs as that session
    table.clear(net.gets)
    table.clear(net.posts)
    table.clear(activityLog)
    playTestsStartedHere, fakePlaying = 0, false
    net.polls = { { id = "c1", type = "probe", payload = {}, session = HUD }, { id = "c2", type = "probe", payload = {} } }
    local stop = runLoop(loop)
    check("command loop ran until the queue emptied", stop == "STOP_LOOP", stop)
    check("command loop: two results posted", #net.posts == 2, #net.posts)
    check("command loop: the command runs as its session", net.posts[1] and net.posts[1].result.label == "HUD UI", net.posts[1] and net.posts[1].result.label)
    check("command loop: a command without a session runs as none", net.posts[2] and net.posts[2].result.label == "none")
    check("command loop: activity names the session", activityLog[1] and activityLog[1].who == "HUD UI #a1b2c3", activityLog[1] and activityLog[1].who)
    check("command loop: no session, no name", activityLog[2] and activityLog[2].who == nil)
    local first = net.gets[1]
    check("command poll goes to /poll", first and string.find(first.url, "/poll", 1, true) ~= nil, first and first.url)
    check("command poll: x-studio-play 0 with no test", first and first.headers["x-studio-play"] == "0", first and first.headers["x-studio-play"])

    -- x-studio-play 1 while a test this plugin started runs, or the DataModel runs
    table.clear(net.gets)
    playTestsStartedHere = 1
    net.polls = { { id = "c3", type = "probe", payload = {} } }
    runLoop(loop)
    check("command poll: x-studio-play 1 while a started test runs", net.gets[1].headers["x-studio-play"] == "1")
    table.clear(net.gets)
    playTestsStartedHere, fakePlaying = 0, true
    net.polls = { { id = "c4", type = "probe", payload = {} } }
    runLoop(loop)
    check("command poll: x-studio-play 1 while running", net.gets[1].headers["x-studio-play"] == "1")
    fakePlaying = false

    -- control loop: a session on a control command never reaches the handler
    table.clear(net.gets)
    table.clear(net.posts)
    net.polls = { { id = "k1", type = "probe", payload = {}, session = HUD } }
    stop = runLoop(controlLoop)
    check("control loop ran until the queue emptied", stop == "STOP_LOOP", stop)
    check("control loop: posted to /studio/result/", net.posts[1] and string.find(net.posts[1].url, "/studio/result/k1", 1, true) ~= nil)
    check("control loop: the command runs with no session", net.posts[1] and net.posts[1].result.label == "none", net.posts[1] and net.posts[1].result.label)
    check("control poll carries no x-studio-play", net.gets[1] and net.gets[1].headers["x-studio-play"] == nil)
    check("control loop: the poller thread has no session", sessionByThread[coroutine.running()] == nil)
end

print(`{passed} passed, {failed} failed`)
if failed > 0 then
    error("tests failed")
end
