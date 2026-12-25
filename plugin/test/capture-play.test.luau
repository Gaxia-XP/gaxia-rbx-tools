-- The older screenshot route while a play test runs: Studio never hands the shot over,
-- so it must say so at once instead of waiting 10 s for it.
local asked = 0
game = { GetService = function(): any
    asked += 1
    error("the shot was asked for", 0)
end }
RunService = { IsRunning = function(): boolean return running end }

local function try(started: number, isRunning: boolean): (any, string?, number)
    playTestsStartedHere, running, asked = started, isRunning, 0
    local ok, frame, err = pcall(legacyFrame, {}, 1280)
    return if ok then frame else nil, if ok then err else "called", asked
end
local failed = 0
for _, case in { { 1, false }, { 0, true } } do
    local frame, err, calls = try(case[1] :: number, case[2] :: boolean)
    if frame ~= nil or err ~= "LEGACY_PLAY" or calls ~= 0 then
        failed += 1
        print(`FAIL started {case[1]}, running {case[2]}: {err}, {calls} service calls`)
    end
end
local _, _, calls = try(0, false)
if calls == 0 then
    failed += 1
    print("FAIL no test: the shot is still taken")
end
print(`capture-play: {3 - failed} passed, {failed} failed`)
if failed > 0 then
    error("capture-play tests failed", 0)
end
