-- ---------------------------------------------------------------------------
-- virtual_input: `playtest input`, sent inside the test's client with
-- VirtualInput (no OS mouse or keyboard). Runs in the play_client (or
-- play_solo) copy; the broker routes it there. x/y are game-view pixels, the
-- same as a full-size `view screenshot` of the test.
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
    local view = cam.ViewportSize
    local marks = marksFor(Players.LocalPlayer :: Player)
    local function at(x: any, y: any): Vector2
        local px, py = tonumber(x), tonumber(y)
        if not px or not py then error("needs x and y", 0) end
        return Vector2.new(math.clamp(px, 0, view.X - 1), math.clamp(py, 0, view.Y - 1))
    end
    -- A GUI element by name (searched anywhere under PlayerGui) or by a dotted path
    -- from PlayerGui ("HUD.Shop.Buy"); returns the point at its centre in the same
    -- pixels as x/y. The inset is added as measured on 2026-10-22 (references/virtual-input.md).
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
        local inset = game:GetService("GuiService"):GetGuiInset()
        local c = g.AbsolutePosition + g.AbsoluteSize / 2 + inset
        return Vector2.new(math.clamp(c.X, 0, view.X - 1), math.clamp(c.Y, 0, view.Y - 1))
    end
    local function pointOf(a: any, i: number): Vector2
        if a.gui ~= nil then return guiPoint(a.gui, i) end
        return at(a.x, a.y)
    end
    local keysDown: { [EnumItem]: boolean } = {}
    local buttonDown: { [EnumItem]: Vector2 } = {}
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
    marks.close(0.8)
    local result: { [string]: any } = {
        ok = ok,
        steps_done = done,
        steps = #actions,
        seconds = math.floor((os.clock() - started) * 100 + 0.5) / 100,
        view = { width = view.X, height = view.Y },
    }
    if not ok then
        result.error = string.sub(tostring(err), 1, 500)
    end
    return result
end
end -- virtual_input
