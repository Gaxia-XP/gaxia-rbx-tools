-- ---------------------------------------------------------------------------
-- Helper: call fn() in background, return (result, timedOut) after `timeout` s
-- Mirrors Roblox's own callWithTimeout pattern for ExecutePlayModeAsync.
-- ---------------------------------------------------------------------------
do
local function callWithTimeout(fn, timeout, timeoutResult)
    local event = Instance.new("BindableEvent")
    local done = false
    local result = timeoutResult
    local timedOut = false

    task.spawn(function()
        local ok, r = pcall(fn)
        result = ok and r or tostring(r)
        if not done then done = true; event:Fire() end
    end)
    task.spawn(function()
        task.wait(timeout)
        if not done then done = true; timedOut = true; event:Fire() end
    end)
    if not done then event.Event:Wait() end
    event:Destroy()
    return result, timedOut
end

-- `start` (an Execute*ModeAsync call, which yields until the test ends) as a
-- function that counts its test in playTestsStartedHere while it runs.
local function countedTest(start: () -> any): () -> any
    return function(): any
        playTestsStartedHere += 1
        local ok, r = pcall(start)
        playTestsStartedHere -= 1
        if not ok then
            error(r, 0)
        end
        return r
    end
end

handlers.start_stop_play = function(payload)
    local mode = tostring(payload.mode or "")

    if (mode == "start_play" or mode == "run_server") and not RunService:IsRunning() then
        -- What an interrupted `playtest run` left in the place (it stays inert
        -- in this test, whose args carry no run nonce, but goes anyway)
        clearRunLeftovers()
    end

    if mode == "start_play" then
        local checkpoint = prePlaytestCheckpoint()
        -- ExecutePlayModeAsync yields until play ends; we fire-and-check with a
        -- short timeout to distinguish "started" from "already in play mode".
        local _, timedOut = callWithTimeout(countedTest(function()
            return StudioTestService:ExecutePlayModeAsync({ gaxia_parent = studioId })
        end), 0.15, "Started play mode")
        if not timedOut then
            return checkpoint({ result = "Already in play mode (or failed to start)" })
        end
        return checkpoint({ result = "Play mode started" })

    elseif mode == "run_server" then
        local checkpoint = prePlaytestCheckpoint()
        local _, timedOut = callWithTimeout(countedTest(function()
            return StudioTestService:ExecuteRunModeAsync({ gaxia_parent = studioId })
        end), 0.15, "Started run server mode")
        if not timedOut then
            return checkpoint({ result = "Already in run server mode (or failed to start)" })
        end
        return checkpoint({ result = "Run server mode started" })

    elseif mode == "stop" then
        -- Signal the play-mode server context monitor (see top of file).
        pcall(function() plugin:SetSetting(MCP_STOP_SIGNAL_KEY, true) end)
        task.wait(1.5)
        return { result = "Stop signal sent" }
    end

    return { error = "Invalid mode '" .. mode .. "'. Use: start_play | run_server | stop" }
end
end -- callWithTimeout
