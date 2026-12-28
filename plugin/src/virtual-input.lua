-- ---------------------------------------------------------------------------
-- virtual_input: `playtest input`, sent inside the test's client with
-- VirtualInput (no OS mouse or keyboard). Runs in the play_client (or
-- play_solo) copy; the broker routes it there. x/y are full-screen pixels, from
-- the corner of a ScreenInsets.None gui; the result's `view` is that screen's size.
-- ---------------------------------------------------------------------------
do
local DIGITS = { ["0"] = "Zero", ["1"] = "One", ["2"] = "Two", ["3"] = "Three", ["4"] = "Four",
    ["5"] = "Five", ["6"] = "Six", ["7"] = "Seven", ["8"] = "Eight", ["9"] = "Nine" }
local BUTTONS = { left = Enum.UserInputType.MouseButton1, right = Enum.UserInputType.MouseButton2, middle = Enum.UserInputType.MouseButton3 }

local function keyCodeOf(name: any): EnumItem?
    if type(name) ~= "string" or name == "" then return nil end
    local n = DIGITS[name] or (if #name == 1 then string.upper(name) else name)
    local ok, kc = pcall(function() return (Enum.KeyCode :: any)[n] end)
    return if ok then kc else nil
end

-- The marks for this call (input-marks.lua). Input still goes out when they can't be drawn.
local function marksFor(player: Player): any
    local ok, marks = pcall(inputMarks, player, "GaxiaInputOverlay")
    if ok then return marks end
    return setmetatable({}, { __index = function(_, name) return if name == "gui" then nil else function() end end })
end

handlers.virtual_input = function(payload)
    local UserInputService = game:GetService("UserInputService")
    if not Players.LocalPlayer or not RunService:IsRunning() then
        return { error = "input runs in a play test's client; start one with playtest start", code = "NOT_CLIENT" }
    end
    local cam = workspace.CurrentCamera
    if not cam or cam.ViewportSize.X <= 1 then
        return { error = "the game view has no size yet: click once inside the game view in Studio, then try again", code = "VIEW_NOT_READY" }
    end
    local okVi, vi: any = pcall(function(): any return (UserInputService :: any):CreateVirtualInput() end)
    if not okVi or not vi then
        return { error = "VirtualInput is not available here: " .. tostring(vi), code = "NO_VIRTUAL_INPUT" }
    end
    local actions = if type(payload.actions) == "table" then payload.actions else {}
    if #actions == 0 or #actions > 200 then
        return { error = "actions: give 1 to 200 steps" }
    end
    local marks = marksFor(Players.LocalPlayer :: Player)
    -- VirtualInput's pixels, for the mouse and for touches, start at the screen's corner, and so do the
    -- marks' in their full-screen gui: measure that. On a notched phone the camera's ViewportSize is only
    -- the safe area inside it. Without the gui, the safe area is all that is known.
    local full = marks.gui
    local view: Vector2 = if full then full.AbsoluteSize else cam.ViewportSize
    local corner: Vector2 = if full then full.AbsolutePosition else -game:GetService("GuiService"):GetGuiInset()
    local function at(x: any, y: any): Vector2
        local px, py = tonumber(x), tonumber(y)
        if not px or not py then error("needs x and y", 0) end
        return Vector2.new(math.clamp(px, 0, view.X - 1), math.clamp(py, 0, view.Y - 1))
    end
    -- A GUI element by name (searched anywhere under PlayerGui) or by a dotted path
    -- from PlayerGui ("HUD.Shop.Buy"); returns the point at its centre in the same
    -- pixels as x/y. AbsolutePosition counts from the safe area's corner, not the screen's.
    local playerGui = (Players.LocalPlayer :: Player):FindFirstChildOfClass("PlayerGui")
    local function guiPoint(ref: any, i: number): Vector2
        if type(ref) ~= "string" or ref == "" then error(`step {i}: gui needs a name or a path`, 0) end
        if not playerGui then error(`step {i}: the player has no PlayerGui yet`, 0) end
        local obj: Instance? = nil
        local trimmed = string.gsub(ref, "^PlayerGui%.", "")
        if string.find(trimmed, ".", 1, true) then
            obj = playerGui
            for part in string.gmatch(trimmed, "[^%.]+") do
                obj = obj and (obj :: Instance):FindFirstChild(part)
            end
        else
            obj = playerGui:FindFirstChild(trimmed, true)
        end
        if not obj or not obj:IsA("GuiObject") then error(`step {i}: no GUI element {ref} under PlayerGui`, 0) end
        local g = obj :: GuiObject
        if not g.Visible or g.AbsoluteSize.X <= 0 or g.AbsoluteSize.Y <= 0 then
            error(`step {i}: {ref} is hidden or has no size`, 0)
        end
        local c = g.AbsolutePosition + g.AbsoluteSize / 2 - corner
        return Vector2.new(math.clamp(c.X, 0, view.X - 1), math.clamp(c.Y, 0, view.Y - 1))
    end
    local function pointOf(a: any, i: number): Vector2
        if a.gui ~= nil then return guiPoint(a.gui, i) end
        return at(a.x, a.y)
    end
    local keysDown: { [EnumItem]: boolean } = {}
    local buttonDown: { [EnumItem]: Vector2 } = {}
    local touching: { [number]: Vector2 } = {}
    local noTouch, touchedAny = false, false
    -- Roblox's API pages don't describe SendTouch (2026-12-28), so it may change: say so plainly when it does.
    local function sendTouch(i: number, id: number, state: Enum.UserInputState, pos: Vector2)
        local sent, why = pcall(function() vi:SendTouch(id, state, pos) end)
        if sent then return end
        if string.find(tostring(why), "not a valid member", 1, true) then
            noTouch = true
            error(`step {i}: this Studio has no VirtualInput:SendTouch any more, so touch steps can't work until gaxia-rbx-tools is updated for it; mouse steps still do`, 0)
        end
        error(`step {i}: Studio refused the touch: {why}`, 0)
    end
    local function touchDown(i: number, id: number, pos: Vector2)
        sendTouch(i, id, Enum.UserInputState.Begin, pos)
        touching[id], touchedAny = pos, true
        marks.touch(id, pos)
    end
    local function touchTo(i: number, id: number, pos: Vector2)
        sendTouch(i, id, Enum.UserInputState.Change, pos)
        touching[id] = pos
        marks.touch(id, pos)
    end
    local function touchUp(i: number, id: number)
        sendTouch(i, id, Enum.UserInputState.End, touching[id])
        touching[id] = nil
        marks.lift(id)
    end
    local function fingerOf(a: any, i: number, down: boolean): number
        local id = if a.finger == nil then 1 else tonumber(a.finger)
        if not id or id % 1 ~= 0 or id < 1 or id > 10 then error(`step {i}: finger is a whole number from 1 to 10`, 0) end
        if (if touching[id] then true else false) ~= down then error(`step {i}: finger {id} is {if down then "not down; touch_down it first" else "already down"}`, 0) end
        return id
    end
    local function freeFinger(): number
        local id = 1
        while touching[id] do id += 1 end
        return id
    end
    local started = os.clock()
    local deadline = started + 120
    local function pause(sec: number)
        local w = math.min(math.max(sec, 0), deadline - os.clock())
        if w > 0 then task.wait(w) end
    end
    local done = 0
    local ok, err = pcall(function()
        for i, a in ipairs(actions) do
            if os.clock() > deadline then error("stopped at 120 s", 0) end
            if type(a) ~= "table" then error(`step {i}: not an object`, 0) end
            local kind = a.type
            if kind == "wait" then
                pause(tonumber(a.duration) or 0.5)
            elseif kind == "key_press" or kind == "key_hold" or kind == "key_down" or kind == "key_up" then
                local kc = keyCodeOf(a.key)
                if not kc then error(`step {i}: unknown key {tostring(a.key)}`, 0) end
                if kind ~= "key_up" and not keysDown[kc] then
                    vi:SendKey(true, kc)
                    keysDown[kc] = true
                    marks.key(kc, true)
                end
                if kind == "key_hold" then pause(tonumber(a.duration) or 0.5) elseif kind == "key_press" then task.wait(0.05) end
                if kind ~= "key_down" and keysDown[kc] then
                    vi:SendKey(false, kc)
                    keysDown[kc] = nil
                    marks.key(kc, false)
                end
            elseif kind == "mouse_move" then
                local pos = pointOf(a, i)
                vi:SendMousePosition(pos)
                marks.point(pos)
            elseif kind == "mouse_click" then
                local btn = BUTTONS[a.button or "left"]
                if not btn then error(`step {i}: button is left, right or middle`, 0) end
                local pos = pointOf(a, i)
                vi:SendMousePosition(pos)
                marks.point(pos)
                task.wait(0.03)
                vi:SendMouseButton(pos, btn, true, 0)
                marks.press(pos, a.button)
                buttonDown[btn] = pos
                task.wait(0.05)
                vi:SendMouseButton(pos, btn, false, 0)
                marks.release()
                buttonDown[btn] = nil
            elseif kind == "mouse_drag" then
                local btn = BUTTONS[a.button or "left"]
                if not btn then error(`step {i}: button is left, right or middle`, 0) end
                local from, to = at(a.from_x, a.from_y), at(a.to_x, a.to_y)
                local steps = 12
                local each = math.clamp(tonumber(a.duration) or 0.3, 0, 10) / steps
                vi:SendMousePosition(from)
                marks.point(from)
                vi:SendMouseButton(from, btn, true, 0)
                marks.press(from, a.button)
                buttonDown[btn] = from
                for k = 1, steps do
                    pause(each)
                    vi:SendMousePosition(from:Lerp(to, k / steps))
                    marks.drag(from, from:Lerp(to, k / steps))
                end
                vi:SendMouseButton(to, btn, false, 0)
                marks.release()
                buttonDown[btn] = nil
            elseif kind == "touch_tap" then
                local points = if a.points == nil then { a } else a.points
                if type(points) ~= "table" or #points < 1 or #points > 5 then error(`step {i}: points: give 1 to 5 of x and y, or gui`, 0) end
                local at_once, ids = {}, {}
                for _, p in points do table.insert(at_once, pointOf(p, i)) end
                for _, pos in at_once do
                    local id = freeFinger()
                    touchDown(i, id, pos)
                    table.insert(ids, id)
                end
                pause(math.max(0.05, tonumber(a.duration) or 0.08))
                for _, id in ids do touchUp(i, id) end
                task.wait(0.03)
            elseif kind == "touch_down" then
                touchDown(i, fingerOf(a, i, false), pointOf(a, i))
            elseif kind == "touch_move" then
                local id = fingerOf(a, i, true)
                local from, to = touching[id], pointOf(a, i)
                local seconds = math.clamp(tonumber(a.duration) or 0.3, 0, 10)
                local steps = math.max(1, math.ceil(seconds / 0.03))
                for k = 1, steps do
                    pause(seconds / steps)
                    touchTo(i, id, from:Lerp(to, k / steps))
                end
            elseif kind == "touch_up" then
                touchUp(i, fingerOf(a, i, true))
            elseif kind == "pinch" then
                local times = tonumber(a.amount) or 2
                if times < 0.1 or times > 10 or times == 1 then error(`step {i}: pinch amount is how many times as far apart the fingers end: 0.1 to 10, not 1`, 0) end
                local far = math.min(view.X, view.Y) * 0.5
                -- By default both fingers stay right of the safe area's lower left 40%: a finger that starts there is
                -- the thumbstick's on a phone, and the camera then sees no pinch.
                local middle = if a.gui ~= nil or a.x ~= nil then pointOf(a, i)
                    else Vector2.new(math.max(view.X / 2, cam.ViewportSize.X * 0.4 - corner.X + far / 2 + 12), view.Y / 2)
                local first, last = if times > 1 then far / times else far, if times > 1 then far else far * times
                local function points(apart: number): (Vector2, Vector2)
                    return at(middle.X - apart / 2, middle.Y), at(middle.X + apart / 2, middle.Y)
                end
                local a1, b1 = points(first)
                local one = freeFinger()
                touchDown(i, one, a1)
                local two = freeFinger()
                touchDown(i, two, b1)
                local seconds = math.clamp(tonumber(a.duration) or 0.4, 0.1, 10)
                local steps = math.ceil(seconds / 0.03)
                for k = 1, steps do
                    pause(seconds / steps)
                    local a2, b2 = points(first + (last - first) * k / steps)
                    touchTo(i, one, a2)
                    touchTo(i, two, b2)
                end
                touchUp(i, one)
                touchUp(i, two)
            elseif kind == "type_text" then
                local text = a.text
                if type(text) ~= "string" or text == "" then error(`step {i}: type_text needs text`, 0) end
                if a.gui ~= nil or a.x ~= nil then
                    -- click the box first so the text lands in it
                    local pos = pointOf(a, i)
                    vi:SendMousePosition(pos)
                    marks.press(pos)
                    vi:SendMouseButton(pos, Enum.UserInputType.MouseButton1, true, 0)
                    task.wait(0.05)
                    vi:SendMouseButton(pos, Enum.UserInputType.MouseButton1, false, 0)
                    marks.release()
                    task.wait(0.1)
                end
                local cut = utf8.offset(text, 25)
                marks.typed(if cut and cut <= #text then string.sub(text, 1, cut - 1) .. "..." else text)
                vi:SendTextInput(text)
                task.wait(0.05)
            elseif kind == "scroll" then
                local n = math.clamp(math.floor(tonumber(a.amount) or 1), -50, 50)
                if n == 0 then error(`step {i}: scroll amount can't be 0`, 0) end
                local pos = if a.gui ~= nil or a.x ~= nil then pointOf(a, i) else Vector2.new(view.X / 2, view.Y / 2)
                vi:SendMousePosition(pos)
                marks.scroll(pos, n)
                for _ = 1, math.abs(n) do
                    vi:SendPointerAction(pos, { Wheel = if n > 0 then 1 else -1, Pan = Vector2.zero, Pinch = 0 })
                    pause(0.05)
                end
            else
                error(`step {i}: unknown type {tostring(kind)}`, 0)
            end
            done = i
        end
    end)
    -- never leave a key or button held, even after an error
    for kc in pairs(keysDown) do pcall(function() vi:SendKey(false, kc) end) end
    for btn, pos in pairs(buttonDown) do pcall(function() vi:SendMouseButton(pos, btn, false, 0) end) end
    for id, pos in pairs(touching) do pcall(function() vi:SendTouch(id, Enum.UserInputState.End, pos) end) end
    marks.close(0.8)
    local result: { [string]: any } = {
        ok = ok,
        steps_done = done,
        steps = #actions,
        seconds = math.floor((os.clock() - started) * 100 + 0.5) / 100,
        view = { width = view.X, height = view.Y },
    }
    if touchedAny and not UserInputService.TouchEnabled then
        result.note = "This test has no touch screen: the touches arrive, but the game's thumbstick and mobile buttons aren't there. For those, set a phone in the Device Simulator before the test starts."
    end
    if not ok then
        if noTouch then result.code = "NO_TOUCH" end
        result.error = string.sub(tostring(err), 1, 500)
    end
    return result
end
end -- virtual_input
