-- `playtest debug`: how the server's and the client's copy share one run.
local SSS, gui = game:GetService("ServerScriptService"), game:GetService("StarterGui")

-- Both copies armed for `cfg`; `stop(side)` is a breakpoint hit there.
local function start(cfg: any)
    cfg.nonce = "nonce-1"
    testArgs = { mcp_debug = cfg }
    table.clear(settings)
    table.clear(threads)
    SSS.attrs, side = {}, "server"
    debuggers = { server = newDebugger(), client = newDebugger() }
    for _, s in { "server", "client" } do
        side = s
        armPlayDebugger()
    end
end
local function stop(where: string): string
    side = where
    return (debuggers[where].OnStopped({ ThreadIds = { 1 }, Reason = enumItem("Breakpoint") })).Name
end
local function done(): boolean
    return SSS:GetAttribute("GaxiaDebugDone") == true
end

-- the run waits for the client's steps, as it does for the server's
start({ max_hits = 1, steps = 2, breakpoints = {} })
check("a hit with steps steps over", stop("client") == "StepOver")
for _ = 1, 5 do
    tick()
end
check("not done while the client is stepping", not done())
check("first step goes on", stop("client") == "StepOver")
check("last step resumes", stop("client") == "Resume")
for _ = 1, 3 do
    tick()
end
check("done once the client's steps are in", done())
local out = collectDebug({ nonce = "nonce-1", max_hits = 1, breakpoints = {} })
check("both steps are captured", #out.hits == 1 and #out.hits[1].steps == 2)

-- max_hits counts both sides: a copy that knows of the other's hit resumes
start({ max_hits = 1, steps = 3, breakpoints = {} })
stop("server")
for _ = 1, 3 do
    stop("server")
end
tick()
tick()
check("the other side's hit uses up the budget", stop("client") == "Resume")
tick()
out = collectDebug({ nonce = "nonce-1", max_hits = 1, breakpoints = {} })
check("one hit in all", #out.hits == 1 and out.hits[1].side == "server", #out.hits)
check("the other is counted as ignored", out.more_hits_ignored == 1, out.more_hits_ignored)

-- ... and two that land before either copy hears of the other are cut to the first
start({ max_hits = 1, breakpoints = {} })
stop("client")
local t = os.clock()
while os.clock() == t do
end
stop("server")
tick() -- starts both loops
tick()
out = collectDebug({ nonce = "nonce-1", max_hits = 1, breakpoints = {} })
check("raced hits are cut to max_hits, the first kept", #out.hits == 1 and out.hits[1].side == "client", #out.hits)
check("the cut hit is counted", out.more_hits_ignored == 1, out.more_hits_ignored)

-- names that hold dots reach the right script, not a look-alike nest
local dotted = new("Script", "Shop.server", SSS)
local nest = new("Script", "server", new("Folder", "Shop", SSS))
side = "server"
debuggers.server = newDebugger()
local cfg, why = debugConfig({ breakpoints = { { path = 'ServerScriptService["Shop.server"]', line = 3 } }, max_hits = 1 })
check("config accepts an escaped path", cfg ~= nil, why)
start(cfg)
check("the breakpoint is on the dotted script", debuggers.server.added[1] == dotted and debuggers.server.added[1] ~= nest)
side = "server"
collectDebug(cfg)
check("cleanup removes it from the same script", debuggers.server.removed[1] == dotted)

-- a Starter script's copy is found below PlayerGui, dots in its names included
local template = new("LocalScript", "Hud.client", new("ScreenGui", "Main.Gui", gui))
local player = new("Player", "P", game:GetService("Players"))
game:GetService("Players").LocalPlayer = player
local running = new("LocalScript", "Hud.client", new("ScreenGui", "Main.Gui", new("PlayerGui", "PlayerGui", player)))
side = "server"
cfg = debugConfig({ breakpoints = { { path = 'StarterGui["Main.Gui"]["Hud.client"]', line = 1 } } })
start(cfg)
check("a Starter script's breakpoint lands on the running copy", debuggers.client.added[1] == running and debuggers.client.added[1] ~= template)

print(`{passed} passed, {failed} failed`)
if failed > 0 then
    error("play-debug tests failed")
end
