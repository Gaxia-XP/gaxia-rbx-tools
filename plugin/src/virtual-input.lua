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

-- On-screen marks for virtual_input, so whoever watches the game view sees each
-- key and click: keycaps bottom-left (lit while held) and a cursor ring that
-- moves to the point and pulses on a click. Drawn in the client's PlayerGui,
-- never interactable, gone shortly after the last step.
local function inputOverlay(player: Player): any
    local okG, gui: any = pcall(function()
        local g = Instance.new("ScreenGui")
        g.Name = "GaxiaInputOverlay"
        g.DisplayOrder = 10000
        g.ResetOnSpawn = false
        g.IgnoreGuiInset = true
        g.ScreenInsets = Enum.ScreenInsets.None
        g.Parent = player:WaitForChild("PlayerGui", 2)
        return g
    end)
    if not okG or not gui or not gui.Parent then
        return { key = function() end, point = function() end, click = function() end, flash = function() end, close = function() end }
    end
    local TweenService = game:GetService("TweenService")
    local panel = Instance.new("Frame")
    panel.Name = "Keys"
    panel.BackgroundTransparency = 1
    panel.Position = UDim2.new(0, 16, 1, -56)
    panel.Size = UDim2.new(1, -32, 0, 36)
    panel.Interactable = false
    panel.Parent = gui
    local layout = Instance.new("UIListLayout")
    layout.FillDirection = Enum.FillDirection.Horizontal
    layout.SortOrder = Enum.SortOrder.LayoutOrder
    layout.Padding = UDim.new(0, 5)
    layout.Parent = panel
    local ring = Instance.new("Frame")
    ring.Name = "Cursor"
    ring.AnchorPoint = Vector2.new(0.5, 0.5)
    ring.Size = UDim2.fromOffset(18, 18)
    ring.BackgroundColor3 = Color3.fromRGB(135, 232, 250)
    ring.BackgroundTransparency = 0.35
    ring.Interactable = false
    ring.Visible = false
    ring.Parent = gui
    Instance.new("UICorner", ring).CornerRadius = UDim.new(1, 0)
    local stroke = Instance.new("UIStroke")
    stroke.Color = Color3.new(1, 1, 1)
    stroke.Thickness = 2
    stroke.Parent = ring
    local caps: { [EnumItem]: TextLabel } = {}
    local function cap(kc: EnumItem): TextLabel
        local have = caps[kc]
        if have then return have end
        local c = Instance.new("TextLabel")
        c.Name = kc.Name
        c.Text = kc.Name
        c.Size = UDim2.fromOffset(math.max(36, 12 + #kc.Name * 9), 34)
        c.BackgroundColor3 = Color3.fromRGB(31, 80, 85)
        c.BackgroundTransparency = 0.8
        c.TextColor3 = Color3.new(1, 1, 1)
        c.TextTransparency = 0.8
        c.TextSize = 16
        c.Font = Enum.Font.GothamBold
        c.LayoutOrder = #panel:GetChildren()
        c.Interactable = false
        Instance.new("UICorner", c).CornerRadius = UDim.new(0, 7)
        c.Parent = panel
        caps[kc] = c
        return c
    end
    local api = { gui = gui }
    function api.key(kc: EnumItem, down: boolean)
        pcall(function()
            local c = cap(kc)
            c.BackgroundColor3 = if down then Color3.fromRGB(24, 137, 151) else Color3.fromRGB(31, 80, 85)
            TweenService:Create(c, TweenInfo.new(if down then 0 else 0.12), {
                BackgroundTransparency = if down then 0 else 0.8,
                TextTransparency = if down then 0 else 0.8,
            }):Play()
        end)
    end
    function api.point(pos: Vector2)
        pcall(function()
            ring.Position = UDim2.fromOffset(pos.X, pos.Y)
            ring.Visible = true
        end)
    end
    function api.click(pos: Vector2)
        pcall(function()
            api.point(pos)
            local pulse = Instance.new("Frame")
            pulse.AnchorPoint = Vector2.new(0.5, 0.5)
            pulse.Position = UDim2.fromOffset(pos.X, pos.Y)
            pulse.Size = UDim2.fromOffset(14, 14)
            pulse.BackgroundTransparency = 1
            pulse.Interactable = false
            Instance.new("UICorner", pulse).CornerRadius = UDim.new(1, 0)
            local s = Instance.new("UIStroke")
            s.Color = Color3.fromRGB(135, 232, 250)
            s.Thickness = 3
            s.Parent = pulse
            pulse.Parent = gui
            TweenService:Create(pulse, TweenInfo.new(0.3), { Size = UDim2.fromOffset(44, 44) }):Play()
            TweenService:Create(s, TweenInfo.new(0.3), { Transparency = 1 }):Play()
            game:GetService("Debris"):AddItem(pulse, 0.35)
        end)
    end
    -- a short-lived cap for steps that aren't one key (typed text, the wheel)
    function api.flash(label: string)
        pcall(function()
            local c = Instance.new("TextLabel")
            c.Name = "Note"
            c.Text = label
            c.Size = UDim2.fromOffset(math.max(36, 12 + ((utf8.len(label) or #label) :: number) * 9), 34)
            c.BackgroundColor3 = Color3.fromRGB(24, 137, 151)
            c.TextColor3 = Color3.new(1, 1, 1)
            c.TextSize = 16
            c.Font = Enum.Font.GothamBold
            c.LayoutOrder = #panel:GetChildren()
            c.Interactable = false
            Instance.new("UICorner", c).CornerRadius = UDim.new(0, 7)
            c.Parent = panel
            TweenService:Create(c, TweenInfo.new(0.6, Enum.EasingStyle.Quad, Enum.EasingDirection.In, 0, false, 0.6), {
                BackgroundTransparency = 0.8, TextTransparency = 0.8,
            }):Play()
        end)
    end
    function api.close()
        -- linger so the last key or click is still seen, then remove everything
        task.delay(0.8, function() pcall(function() gui:Destroy() end) end)
    end
    return api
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
    local marks = inputOverlay(Players.LocalPlayer :: Player)
    -- VirtualInput's pixels start at the screen's corner. On a notched phone the camera's
    -- ViewportSize is only the safe area inside it, so measure the full-screen overlay.
    local view: Vector2 = if marks.gui then marks.gui.AbsoluteSize else cam.ViewportSize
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
        local c = g.AbsolutePosition + g.AbsoluteSize / 2 - marks.gui.AbsolutePosition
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
                marks.click(pos)
                buttonDown[btn] = pos
                task.wait(0.05)
                vi:SendMouseButton(pos, btn, false, 0)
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
                marks.click(from)
                buttonDown[btn] = from
                for k = 1, steps do
                    pause(each)
                    vi:SendMousePosition(from:Lerp(to, k / steps))
                    marks.point(from:Lerp(to, k / steps))
                end
                vi:SendMouseButton(to, btn, false, 0)
                buttonDown[btn] = nil
            elseif kind == "type_text" then
                local text = a.text
                if type(text) ~= "string" or text == "" then error(`step {i}: type_text needs text`, 0) end
                if a.gui ~= nil or a.x ~= nil then
                    -- click the box first so the text lands in it
                    local pos = pointOf(a, i)
                    vi:SendMousePosition(pos)
                    marks.click(pos)
                    vi:SendMouseButton(pos, Enum.UserInputType.MouseButton1, true, 0)
                    task.wait(0.05)
                    vi:SendMouseButton(pos, Enum.UserInputType.MouseButton1, false, 0)
                    task.wait(0.1)
                end
                local cut = utf8.offset(text, 25)
                marks.flash("Type: " .. (if cut and cut <= #text then string.sub(text, 1, cut - 1) .. "..." else text))
                vi:SendTextInput(text)
                task.wait(0.05)
            elseif kind == "scroll" then
                local n = math.clamp(math.floor(tonumber(a.amount) or 1), -50, 50)
                if n == 0 then error(`step {i}: scroll amount can't be 0`, 0) end
                local pos = if a.gui ~= nil or a.x ~= nil then pointOf(a, i) else Vector2.new(view.X / 2, view.Y / 2)
                vi:SendMousePosition(pos)
                marks.point(pos)
                marks.flash(if n > 0 then `Wheel up {n}` else `Wheel down {-n}`)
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
    marks.close()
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
