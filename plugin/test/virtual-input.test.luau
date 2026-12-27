-- playtest input's aim: every point it sends is in full-screen pixels, counted from the corner of a
-- ScreenInsets.None gui. The devices' numbers were read in Studio's Device Simulator (landscape, 2026-12-27);
-- on a notched phone that gui is bigger than the camera's ViewportSize and starts left of and above it.
local DEVICES = {
    { name = "iPhone 17 Pro", origin = Vector2.new(-62, -78), full = Vector2.new(873, 401), view = Vector2.new(749, 381) },
    { name = "Galaxy A06", origin = Vector2.new(-47, -58), full = Vector2.new(799, 359), view = Vector2.new(705, 338) },
    { name = "iPhone 7", origin = Vector2.new(0, -58), full = Vector2.new(667, 375), view = Vector2.new(667, 375) },
}
getmetatable(Vector2.new()).Lerp = function(a: any, b: any, t: number): any
    return a + (b - a) * t
end

local device: any = nil
local sent: { any } = {} -- the positions VirtualInput was given
local rings: { any } = {} -- where the drawn cursor went

-- Instances with just what the handler touches; a full-screen gui gets the device's box.
local function fake(class: string, name: string, props: any?): any
    local data: any = props or {}
    data.ClassName, data.Name, data.Visible = class, name, true
    data.IsA = function(_: any, c: string): boolean return c == class or (c == "GuiObject" and class == "TextButton") end
    data.GetChildren = function(): any return {} end
    data.Destroy = function() end
    return setmetatable({}, { __index = data, __newindex = function(_: any, k: string, v: any)
        data[k] = v
        if k == "ScreenInsets" and v == "None" then
            data.AbsolutePosition, data.AbsoluteSize = device.origin, device.full
        elseif k == "Position" and data.Name == "Cursor" then
            table.insert(rings, Vector2.new(v.X.Offset, v.Y.Offset))
        end
    end })
end
Instance = { new = function(class: string): any return fake(class, class) end }

local virtualInput = {
    SendMousePosition = function(_: any, pos: any) table.insert(sent, pos) end,
    SendMouseButton = function(_: any, pos: any) table.insert(sent, pos) end,
    SendPointerAction = function(_: any, pos: any) table.insert(sent, pos) end,
    SendTextInput = function() end,
}
local services: any = {
    UserInputService = { CreateVirtualInput = function(): any return virtualInput end },
    TweenService = { Create = function(): any return { Play = function() end } end },
    Debris = { AddItem = function() end },
}
game = { GetService = function(_: any, name: string): any return services[name] end } :: any
task = { wait = function() end, delay = function() end } :: any
RunService = { IsRunning = function(): boolean return true end }
workspace = {} :: any

local button: any = nil
local playerGui: any = { FindFirstChild = function(_: any, name: string): any return if name == "Buy" then button else nil end }
Players = { LocalPlayer = {
    WaitForChild = function(): any return playerGui end,
    FindFirstChildOfClass = function(): any return playerGui end,
} }

local passed, failed = 0, 0
local function check(name: string, ok: boolean, got: any?)
    if ok then
        passed += 1
    else
        failed += 1
        print(`FAIL {device.name}: {name} (got {if got then `{got.X}, {got.Y}` else "nothing"})`)
    end
end
local function near(a: any, x: number, y: number): boolean
    return a ~= nil and math.abs(a.X - x) < 0.01 and math.abs(a.Y - y) < 0.01
end
local function run(step: any): any
    sent, rings = {}, {}
    return handlers.virtual_input({ actions = { step } })
end

for _, d in DEVICES do
    device = d
    workspace.CurrentCamera = { ViewportSize = d.view }
    local w, h = d.full.X, d.full.Y

    -- buttons by their centre on the full screen: middle, near the left edge, near the bottom right corner
    for _, at in { Vector2.new(w / 2, h / 2), Vector2.new(70, 150), Vector2.new(w - 40, h - 20) } do
        local size = Vector2.new(60, 24)
        button = fake("TextButton", "Buy", { AbsolutePosition = at - size / 2 + d.origin, AbsoluteSize = size })
        for _, kind in { "mouse_click", "mouse_move", "scroll", "type_text" } do
            local r = run({ type = kind, gui = "Buy", text = "hi" })
            check(`{kind} aims at a button's centre {at.X}, {at.Y}`, r.ok and near(sent[1], at.X, at.Y), sent[1])
        end
        run({ type = "mouse_click", gui = "Buy" })
        check("the cursor is drawn where the click lands", near(rings[1], at.X, at.Y), rings[1])
    end

    -- x/y reach the whole screen and stop at its edge
    local r = run({ type = "mouse_click", x = w - 5, y = h - 5 })
    check("x/y near the far corner stay as given", near(sent[1], w - 5, h - 5), sent[1])
    check("view is the full screen", near(Vector2.new(r.view.width, r.view.height), w, h), Vector2.new(r.view.width, r.view.height))
    run({ type = "mouse_click", x = w + 100, y = h + 100 })
    check("x/y past the screen stop at its edge", near(sent[1], w - 1, h - 1), sent[1])
    run({ type = "mouse_drag", from_x = 10, from_y = 10, to_x = w - 5, to_y = h - 5 })
    check("a drag starts as given", near(sent[1], 10, 10), sent[1])
    check("a drag ends near the far corner as given", near(sent[#sent], w - 5, h - 5), sent[#sent])
    run({ type = "scroll", amount = 1 })
    check("scroll without a point is at the middle of the screen", near(sent[1], w / 2, h / 2), sent[1])
end

print(`virtual-input: {passed} passed, {failed} failed`)
if failed > 0 then
    error("virtual-input tests failed", 0)
end
