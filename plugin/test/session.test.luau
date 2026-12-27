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
    local stop = runLoop(function() loop(LINKS.here) end)
    check("command loop ran until the queue emptied", stop == "STOP_LOOP", stop)
    check("command loop: two results posted", #net.posts == 2, #net.posts)
    check("command loop: the command runs as its session", net.posts[1] and net.posts[1].result.label == "HUD UI", net.posts[1] and net.posts[1].result.label)
    check("command loop: a command without a session runs as none", net.posts[2] and net.posts[2].result.label == "none")
    check("command loop: activity names the session", activityLog[1] and activityLog[1].who == "HUD UI #a1b2c3", activityLog[1] and activityLog[1].who)
    check("command loop: no session, no name", activityLog[2] and activityLog[2].who == nil)
    local first = net.gets[1]
    check("command poll goes to /poll", first and string.find(first.url, "/poll", 1, true) ~= nil, first and first.url)
    check("command poll: x-studio-play 0 with no test", first and first.headers["x-studio-play"] == "0", first and first.headers["x-studio-play"])
    check("command poll: x-studio-place-id 0 for an unsaved place", first and first.headers["x-studio-place-id"] == "0", first and first.headers["x-studio-place-id"])
    game.PlaceId = 91450160319739
    check("x-studio-place-id follows a place saved to the cloud later", requestHeaders("", true)["x-studio-place-id"] == "91450160319739", requestHeaders("", true)["x-studio-place-id"])
    game.PlaceId = 0
    check("other requests carry no x-studio-place-id", requestHeaders("")["x-studio-place-id"] == nil)
    check("every request carries x-studio-side", requestHeaders("")["x-studio-side"] == "edit", requestHeaders("")["x-studio-side"])
    check("no x-studio-parent in the edit window", requestHeaders("", true)["x-studio-parent"] == nil)

    -- x-studio-play 1 while a test this plugin started runs, or the DataModel runs
    table.clear(net.gets)
    playTestsStartedHere = 1
    net.polls = { { id = "c3", type = "probe", payload = {} } }
    runLoop(function() loop(LINKS.here) end)
    check("command poll: x-studio-play 1 while a started test runs", net.gets[1].headers["x-studio-play"] == "1")
    table.clear(net.gets)
    playTestsStartedHere, fakePlaying = 0, true
    net.polls = { { id = "c4", type = "probe", payload = {} } }
    runLoop(function() loop(LINKS.here) end)
    check("command poll: x-studio-play 1 while running", net.gets[1].headers["x-studio-play"] == "1")
    fakePlaying = false

    -- a test the user started: the Server copy's fresh "<time>|<window start>" in MultiAI_PlayRunning
    local here = string.match(STOP_SIGNAL.stamp(), "|(.*)$")
    game.Name = "Game" -- what Studio calls a local file's place inside its test
    check("the window's stamp is the same inside its test", string.match(STOP_SIGNAL.stamp(), "|(.*)$") == here)
    game.Name = "Place1"
    settings.MultiAI_PlayRunning = `{os.time() - 2}|{here}`
    check("x-studio-play 1 while MultiAI_PlayRunning is fresh", requestHeaders("", true)["x-studio-play"] == "1")
    settings.MultiAI_PlayRunning = `{os.time() - 10}|{here}`
    check("x-studio-play 1 at exactly 10 s old", requestHeaders("", true)["x-studio-play"] == "1")
    settings.MultiAI_PlayRunning = `{os.time() - 11}|{here}`
    check("x-studio-play 0 once MultiAI_PlayRunning is older than 10 s", requestHeaders("", true)["x-studio-play"] == "0")
    settings.MultiAI_PlayRunning = `{os.time() - 2}|{(tonumber(here) :: number) + 1}`
    check("x-studio-play 0 for a test in another window", requestHeaders("", true)["x-studio-play"] == "0")
    settings.MultiAI_PlayRunning = false
    check("x-studio-play 0 once MultiAI_PlayRunning is cleared", requestHeaders("", true)["x-studio-play"] == "0")
    settings.MultiAI_PlayRunning = "junk"
    check("x-studio-play 0 for a malformed MultiAI_PlayRunning", requestHeaders("", true)["x-studio-play"] == "0")
    settings.MultiAI_PlayRunning = os.time()
    check("x-studio-play 0 for the old bare-number form", requestHeaders("", true)["x-studio-play"] == "0")
    settings.MultiAI_PlayRunning = nil

    -- the cloud server: its own token and answers; with both connected, every command is a shared session's
    local sharedSeen: { any } = {}
    handlers.probe_shared = function(_payload)
        local s = sessionByThread[coroutine.running()]
        table.insert(sharedSeen, s and { tag = s.tag, shared = s.shared })
        return { ok = true }
    end
    LINKS.cloud.server = { url = "https://cloud.test", token = "rbp_x" }
    table.clear(net.gets)
    table.clear(net.posts)
    table.clear(activityLog)
    net.polls = { { id = "d1", type = "probe_shared", payload = {} } }
    runLoop(function() loop(LINKS.cloud) end)
    check("cloud loop: polls the cloud server with its token", net.gets[1].url == "https://cloud.test/poll" and net.gets[1].headers["x-mcp-token"] == "rbp_x", net.gets[1].url)
    check("cloud loop: answers the cloud server", net.posts[1] and net.posts[1].url == "https://cloud.test/result/d1", net.posts[1] and net.posts[1].url)
    check("cloud loop: a shared session of its own", sharedSeen[1] and sharedSeen[1].tag == "cloud" and sharedSeen[1].shared == true)
    check("cloud loop: activity says Cloud", activityLog[1] and activityLog[1].who == "Cloud", activityLog[1] and activityLog[1].who)
    net.polls = { { id = "d2", type = "probe_shared", payload = {}, session = { id = "s9", label = "HUD UI", tag = "a1b2c3" } } }
    runLoop(function() loop(LINKS.here) end)
    check("local loop beside the cloud: shared too", sharedSeen[2] and sharedSeen[2].tag == "a1b2c3" and sharedSeen[2].shared == true)
    LINKS.cloud.server = nil

    -- a result Studio can't post is answered at once, not left to time out
    table.clear(net.posts)
    table.clear(activityLog)
    net.polls = { { id = "big", type = "probe", payload = {} } }
    net.postError = "Post data too large. Limit: 1024 KB. Post size: 1471 KB"
    runLoop(function() loop(LINKS.here) end)
    check("too large: the caller gets an error", net.posts[1] and net.posts[1].result.code == "RESULT_TOO_LARGE", net.posts[1] and net.posts[1].result.code)
    check("too large: for the same command", net.posts[1] and string.find(net.posts[1].url, "/result/big", 1, true) ~= nil)
    check("too large: it says the command ran", net.posts[1] and string.find(net.posts[1].result.error, "the command ran", 1, true) ~= nil)
    check("too large: the activity list shows it", activityLog[1] and string.find(activityLog[1].err, "too large", 1, true) ~= nil)
    table.clear(net.posts)
    net.polls = { { id = "gone", type = "probe", payload = {} } }
    net.postError = "HttpError: ConnectFail"
    runLoop(function() loop(LINKS.here) end)
    check("another post failure sends nothing more", #net.posts == 0, #net.posts)

    -- control loop: a session on a control command never reaches the handler
    table.clear(net.gets)
    table.clear(net.posts)
    net.polls = { { id = "k1", type = "probe", payload = {}, session = HUD } }
    stop = runLoop(function() controlLoop(LINKS.here) end)
    check("control loop ran until the queue emptied", stop == "STOP_LOOP", stop)
    check("control loop: posted to /studio/result/", net.posts[1] and string.find(net.posts[1].url, "/studio/result/k1", 1, true) ~= nil)
    check("control loop: the command runs with no session", net.posts[1] and net.posts[1].result.label == "none", net.posts[1] and net.posts[1].result.label)
    check("control poll carries no x-studio-play", net.gets[1] and net.gets[1].headers["x-studio-play"] == nil)
    check("control loop: the poller thread has no session", sessionByThread[coroutine.running()] == nil)
end

-- the play-mode Server copy keeps MultiAI_PlayRunning fresh ----------------------
do
    local spawned: { thread } = {}
    local waits: { number } = {}
    local realSpawn, realWait = task.spawn, task.wait
    task.spawn = function(fn: (...any) -> ...any, ...: any): thread
        local co = coroutine.create(fn)
        table.insert(spawned, co)
        return co
    end
    task.wait = function(t: number?): number
        table.insert(waits, t or 0)
        return coroutine.yield()
    end

    table.clear(settings)
    table.clear(unloading)
    fakePlaying, fakeServer = false, false
    startServerCopy()
    check("the Edit copy starts no Server copy loops", #spawned == 0 and #unloading == 0, #spawned)

    fakePlaying, fakeServer = true, true
    startServerCopy()
    check("the Server copy starts its loops", #spawned == 3, #spawned)
    -- the edit window that started the test comes from the test args
    StudioTestService.GetTestArgs = function(_self: any): any
        return { gaxia_parent = "edit-window-7" }
    end
    coroutine.resume(spawned[2])
    check("the Server copy learns its edit window from the test args", playLink.parent == "edit-window-7", playLink.parent)
    check("requests then carry x-studio-parent", requestHeaders("")["x-studio-parent"] == "edit-window-7")
    playLink.parent = nil
    StudioTestService.GetTestArgs = nil
    coroutine.resume(spawned[1])
    local first = settings.MultiAI_PlayRunning
    check("the Server copy writes its window's stamp at once", math.abs((STOP_SIGNAL.stampedHere(first) or 0) - os.time()) <= 1, first)
    check("the Server copy refreshes every 3 s", waits[1] == 3, waits[1])
    settings.MultiAI_PlayRunning = 0
    coroutine.resume(spawned[1])
    check("the next tick refreshes the time", type(settings.MultiAI_PlayRunning) == "string" and string.match(settings.MultiAI_PlayRunning, "^%d+|") ~= nil)
    check("the Server copy clears it on close", #unloading == 1, #unloading)
    for _, fn in unloading do
        fn()
    end
    check("cleared on close", settings.MultiAI_PlayRunning == false, settings.MultiAI_PlayRunning)

    -- stop signals: every window's test reads the same settings, and only its own stop ends it
    local ended = 0
    StudioTestService.EndTest = function(_self: any, _args: any)
        ended += 1
    end
    -- one 0.5 s tick of this test's watch, as the test of edit window `parent` (nil: Studio's buttons)
    local function tick(parent: string?): number
        playLink.parent = parent
        local before = ended
        coroutine.resume(spawned[3], 0.5)
        playLink.parent = nil
        return ended - before
    end
    coroutine.resume(spawned[3]) -- up to its first wait
    -- `fn` as the edit window `id`, which started `count` tests that still run (each window has its own CoreGui)
    local coreGuis: { [string]: any } = {}
    local function as(id: string, count: number, fn: () -> ())
        local was = studioId
        studioId, playTestsStartedHere, coreGui = id, count, coreGuis[id] or {}
        coreGuis[id] = coreGui
        fakePlaying, fakeServer = false, false
        fn()
        fakePlaying, fakeServer = true, true
        studioId, playTestsStartedHere, coreGui = was, 0, {}
    end
    local function stop(id: string, count: number)
        as(id, count, function() handlers.__stop_play({}) end)
    end
    local function begin(id: string, count: number)
        as(id, count, STOP_SIGNAL.begin)
    end
    stop("window-A", 1)
    check("a stop leaves another window's test running", tick("window-B") == 0)
    check("a stop leaves a test from Studio's buttons running", tick(nil) == 0)
    check("a stop ends its own window's test", tick("window-A") == 1)
    check("and only once", tick("window-A") == 0)
    stop("window-A", 1)
    stop("window-B", 1)
    check("two windows' stops don't overwrite each other", tick("window-A") == 1 and tick("window-B") == 1)
    stop("window-A", 0)
    check("a stop with no test of its own spares a test another window started", tick("window-B") == 0)
    check("it ends a test started from Studio's buttons in its window", tick(nil) == 1)
    stop("window-A", 0)
    game.Name = "Game"
    check("also when the place has another name inside the test (a local file)", tick(nil) == 1)
    game.Name = "Place1"
    local mine = string.match(STOP_SIGNAL.stamp(), "|(.*)$")
    settings[STOP_SIGNAL.window] = `{os.time()}|{(tonumber(mine) :: number) + 1}`
    check("not one in another window, even with the same place open", tick(nil) == 0)
    settings[STOP_SIGNAL.window] = `{os.time() - 60}|{mine}`
    check("nor one that began after the stop", tick(nil) == 0)
    local before = ended
    handlers.__stop_play({})
    check("a stop that reaches the test's own copy ends that test at once", ended == before + 1)
    -- around a start
    settings[STOP_SIGNAL.window] = nil
    stop("window-A", 0)
    begin("window-A", 0)
    check("a stop sent before a start doesn't end the new test", tick("window-A") == 0)
    stop("window-A", 0) -- the pre-playtest snapshot runs: not counted yet
    check("a stop sent while the test is starting ends it", tick("window-A") == 1)
    stop("window-A", 1)
    begin("window-A", 1)
    check("a second start doesn't drop the stop of the test that runs", tick("window-A") == 1)
    as("window-A", 1, STOP_SIGNAL.ended)
    check("a stop the ending test no longer read doesn't end the next one", tick("window-A") == 0)
    -- the plugin reloads during the test: a new studio id, nothing counted, the same CoreGui
    begin("window-A", 0)
    coreGuis["window-A2"] = coreGuis["window-A"]
    stop("window-A2", 0)
    check("a stop after a plugin reload still ends the test", tick("window-A") == 1)
    begin("window-A2", 0) -- Studio refuses this start: the test from before the reload still runs
    as("window-A2", 1, STOP_SIGNAL.ended)
    stop("window-A2", 0)
    check("so does one after a start that was refused", tick("window-A") == 1)

    task.spawn, task.wait = realSpawn, realWait
    fakePlaying, fakeServer = false, false
    table.clear(settings)
end

-- RECORDING_BUSY: a recording this command did not open --------------------------
do
    table.clear(history.begun)
    reset({})
    local ran = false
    history.busy = true
    local r = as(HUD, function()
        return withRecording("MCP instance set", function()
            ran = true
            return { ok = true }
        end)
    end)
    check("shared: a recording this plugin does not hold lets the write run unrecorded", ran and r.ok == true and r.code == nil, r.code)
    history.busy = false

    -- another command of this plugin still has its step open
    ran = false
    as(HUD, function()
        return withRecording("MCP slow", function()
            history.busy = true -- Studio refuses a second recording while that one is open
            r = as(MAP, function()
                return withRecording("MCP instance set", function()
                    ran = true
                    return { ok = true }
                end)
            end)
            history.busy = false
            return { ok = true }
        end)
    end)
    check("shared: another command's open step refuses the write", r.code == "RECORDING_BUSY" and not ran, r.error)
    check("shared: RECORDING_BUSY says what to do", type(r.error) == "string" and string.find(r.error, "studio who", 1, true) ~= nil, r.error)
    check("shared: no step is left marked open", next(openRecordings) == nil)
    reset({})
    history.busy = true

    ran = false
    r = as(SOLO, function()
        return withRecording("MCP instance set", function()
            ran = true
            return { ok = true }
        end)
    end)
    check("solo session: still runs unrecorded", ran and r.ok == true and r.code == nil, r.code)
    ran = false
    r = as(nil, function()
        return withRecording("MCP instance set", function()
            ran = true
            return { ok = true }
        end)
    end)
    check("no session: still runs unrecorded", ran and r.ok == true, r.code)
    history.busy = false

    -- the command's own open step: a nested call runs inside it
    r = as(HUD, function()
        return withRecording("MCP outer", function()
            history.busy = true -- Studio refuses a second recording while ours is open
            local inner = withRecording("MCP inner", function()
                return { ok = true }
            end)
            history.busy = false
            return inner
        end)
    end)
    check("shared: a nested call inside its own step runs", r.ok == true and r.code == nil, r.error)
    check("shared: the own-step mark is cleared after", HUD.recording == nil)
    check("shared: one step recorded", names(history.undo) == "[HUD UI #a1b2c3] MCP outer", names(history.undo))
end

print(`{passed} passed, {failed} failed`)
if failed > 0 then
    error("tests failed")
end
