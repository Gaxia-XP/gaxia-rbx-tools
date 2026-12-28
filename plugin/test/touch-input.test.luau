-- The touch steps of `playtest input` (plugin/src/virtual-input.lua), on a VirtualInput that keeps Studio's own rules
-- as measured in a play test on 2026-12-28: an id is down once, only a down one moves or lifts, and Roblox's own UI throws.
local v2 = getmetatable(Vector2.new()) :: any
v2.Lerp = function(a: any, b: any, t: number): any return a + (b - a) * t end
local now, sent, drawn, down = 0, {} :: { string }, {} :: { string }, {} :: { [number]: any }
local has, hasScreen = true, true
os = { clock = function(): number return now end } :: any
task = { wait = function(seconds: number) now += seconds end } :: any
local function send(_: any, id: number, state: string, pos: any)
    if pos.Y < 58 and pos.X < 100 then error("VirtualInput::SendTouch: position hits CoreGUI.") end
    if state == "Begin" then assert(not down[id], `touchId {id} is already down.`) else assert(down[id], `touchId {id} is not down.`) end
    down[id] = if state == "End" then nil else pos
    table.insert(sent, `{id} {state} {math.round(pos.X)},{math.round(pos.Y)}`)
end
local vi = setmetatable({}, { __index = function(_: any, name: string): any
    if name == "SendTouch" and has then return send end
    return error(`{name} is not a valid member of VirtualInput`)
end })
local button = { Visible = true, AbsoluteSize = Vector2.new(100, 60), AbsolutePosition = Vector2.new(1000, 342), IsA = function(): boolean return true end }
local playerGui = { FindFirstChild = function(_: any, name: string): any return if name == "Jump" then button else nil end }
Players = { LocalPlayer = { FindFirstChildOfClass = function(): any return playerGui end } }
RunService = { IsRunning = function(): boolean return true end }
workspace = { CurrentCamera = { ViewportSize = Vector2.new(1280, 720) } } :: any
local services: any = {
    UserInputService = setmetatable({ CreateVirtualInput = function(): any return vi end }, { __index = function(_: any, key: string): any return if key == "TouchEnabled" then hasScreen else nil end }),
    GuiService = { GetGuiInset = function(): any return Vector2.new(0, 58) end },
}
game = { GetService = function(_: any, name: string): any return services[name] end } :: any
-- marks with no gui, as when they can't be drawn: aim then falls back to the top bar's inset (virtual-input.test.luau has the gui)
inputMarks = function(): any
    return {
        touch = function(id: number, pos: any) table.insert(drawn, `{id} {math.round(pos.X)},{math.round(pos.Y)}`) end,
        lift = function(id: number) table.insert(drawn, `{id} up`) end, close = function() end,
    }
end

local passed, failed = 0, 0
local function check(name: string, ok: boolean, got: any?)
    if ok then passed += 1 else
        failed += 1
        print(`FAIL {name} (got {tostring(got)})`)
    end
end
local function play(actions: any): any
    sent, drawn, down = {}, {}, {}
    return handlers.virtual_input({ actions = actions })
end
local function all(): string return table.concat(sent, " | ") end

local r = play({ { type = "touch_tap", x = 300, y = 200 } })
check("a tap goes down and up", r.ok and all() == "1 Begin 300,200 | 1 End 300,200" and r.note == nil, all())
r = play({ { type = "touch_tap", points = { { x = 300, y = 200 }, { gui = "Jump" }, { x = 500, y = 200 } } } })
check("points go down together, then up", r.ok and all() == "1 Begin 300,200 | 2 Begin 1050,430 | 3 Begin 500,200 | 1 End 300,200 | 2 End 1050,430 | 3 End 500,200", all())
r = play({
    { type = "touch_down", x = 200, y = 500 }, { type = "touch_move", x = 200, y = 440, duration = 0.06 },
    { type = "touch_tap", gui = "Jump" }, { type = "touch_up" },
})
check("one finger holds while another taps", r.ok and all() == "1 Begin 200,500 | 1 Change 200,470 | 1 Change 200,440 | 2 Begin 1050,430 | 2 End 1050,430 | 1 End 200,440", all())
check("and is drawn that way", table.concat(drawn, " | ") == "1 200,500 | 1 200,470 | 1 200,440 | 2 1050,430 | 2 up | 1 up", table.concat(drawn, " | "))
r = play({ { type = "pinch" } })
check("a pinch ends twice as far apart, clear of the thumbstick's side", r.ok and sent[1] == "1 Begin 614,360" and sent[2] == "2 Begin 794,360" and sent[#sent - 1] == "1 End 524,360" and sent[#sent] == "2 End 884,360", all())
r = play({ { type = "pinch", amount = 0.5, x = 640, y = 300 } })
check("or half as far, round a point", r.ok and sent[1] == "1 Begin 460,300" and sent[#sent] == "2 End 730,300", all())
r = play({ { type = "touch_down", x = 5, y = 500 }, { type = "wait", duration = 0.1 } })
check("a finger left down is lifted at the end", r.ok and sent[#sent] == "1 End 5,500" and next(down) == nil, all())
r = play({ { type = "touch_down", finger = 2, x = 300, y = 300 }, { type = "touch_down", x = 20, y = 20 } })
check("also after an error, which names the step", not r.ok and r.steps_done == 1 and string.find(r.error, "step 2: Studio refused the touch", 1, true) ~= nil and string.find(r.error, "CoreGUI") ~= nil and next(down) == nil, r.error)
for _, wrong in {
    { steps = { { type = "touch_up" } }, says = "finger 1 is not down" },
    { steps = { { type = "touch_down", x = 300, y = 300 }, { type = "touch_down", x = 300, y = 300 } }, says = "finger 1 is already down" },
    { steps = { { type = "touch_down", finger = 1.5, x = 300, y = 300 } }, says = "whole number" },
    { steps = { { type = "touch_tap", points = {} } }, says = "1 to 5" },
    { steps = { { type = "pinch", amount = 1 } }, says = "not 1" },
} :: { any } do
    r = play(wrong.steps)
    check(`refused: {wrong.says}`, not r.ok and string.find(r.error, wrong.says, 1, true) ~= nil and r.code == nil, r.error)
end
hasScreen = false
r = play({ { type = "touch_tap", x = 300, y = 200 } })
check("a test with no touch screen says what is missing", r.ok and string.find(r.note, "Device Simulator", 1, true) ~= nil, r.note)
has = false
r = play({ { type = "touch_tap", x = 300, y = 200 } })
check("a Studio without the call says so, with a code", not r.ok and r.code == "NO_TOUCH" and string.find(r.error, "gaxia-rbx-tools is updated", 1, true) ~= nil, r.error)

print(`{passed} passed, {failed} failed`)
if failed > 0 then error("touch input tests failed") end
