-- ---------------------------------------------------------------------------
-- Input marks: the keycaps and the cursor drawn in the game view for input that
-- an agent sends, so whoever watches sees each key and click. `playtest input`
-- uses it here, and `playtest run virtual_pointer` through the copy that
-- plugin/build.mjs writes to server/lib/studio/input-marks.luau, so this function
-- uses only Roblox's own globals. The look is the panel's: paper, ink, blue, pink.
-- ---------------------------------------------------------------------------
local function inputMarks(player: Player, guiName: string): any
    local TweenService = game:GetService("TweenService")
    local TextService = game:GetService("TextService")
    local INK = Color3.fromRGB(17, 24, 39)
    local BLUE = Color3.fromRGB(44, 64, 167)
    local PAPER = Color3.fromRGB(255, 252, 245)
    local PINK = Color3.fromRGB(242, 55, 161)
    local WHITE = Color3.new(1, 1, 1)
    -- top and bottom of a cap's face and of the walls round it, at rest and pressed
    local REST = { face = { PAPER, Color3.fromRGB(240, 233, 219) }, wall = { Color3.fromRGB(226, 216, 197), Color3.fromRGB(197, 184, 160) }, text = INK }
    local LIT = { face = { Color3.fromRGB(255, 104, 190), PINK }, wall = { Color3.fromRGB(214, 38, 138), Color3.fromRGB(160, 22, 103) }, text = WHITE }
    local TAP = 0.16 -- seconds a press shows at least; the key itself may be down for less
    local STAY = 1.6 -- seconds a released cap stays
    local RUN = 1.2 -- seconds: clicks closer together than this are one run, numbered in order
    local CAPS = 9 -- caps in the row at most; the oldest released ones make room
    local LEGENDS: { [string]: string } = {
        LeftShift = "Shift", RightShift = "Shift", LeftControl = "Ctrl", RightControl = "Ctrl", LeftAlt = "Alt", RightAlt = "Alt",
        LeftMeta = "Win", RightMeta = "Win", LeftSuper = "Win", RightSuper = "Win", Return = "Enter", Escape = "Esc", Backspace = "Back",
        Delete = "Del", Insert = "Ins", PageUp = "PgUp", PageDown = "PgDn", CapsLock = "Caps", Zero = "0", One = "1", Two = "2",
        Three = "3", Four = "4", Five = "5", Six = "6", Seven = "7", Eight = "8", Nine = "9", Minus = "-", Equals = "=", Comma = ",",
        Period = ".", Slash = "/", BackSlash = "\\", Semicolon = ";", Quote = "'", Backquote = "`", LeftBracket = "[", RightBracket = "]",
    }
    -- mouse buttons pressed while a key is held get a cap too, so Ctrl + click reads as one thing
    local BUTTONS: { [string]: any } = { left = { Name = "MouseLeft" }, right = { Name = "MouseRight" }, middle = { Name = "MouseMiddle" } }
    -- arrow keys: the way the drawn arrow points
    local ARROWS: { [string]: Vector2 } = { Up = Vector2.new(0, -1), Down = Vector2.new(0, 1), Left = Vector2.new(-1, 0), Right = Vector2.new(1, 0) }

    local playerGui = player:WaitForChild("PlayerGui", 2) :: Instance
    -- marks of a call that has just ended would lie under this one's
    local before = playerGui:FindFirstChild(guiName)
    if before then before:Destroy() end
    local gui = Instance.new("ScreenGui")
    gui.Name = guiName
    gui.DisplayOrder = 10000
    gui.ResetOnSpawn = false
    gui.IgnoreGuiInset = true
    gui.ScreenInsets = Enum.ScreenInsets.None
    gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
    gui.Parent = playerGui
    local camera = workspace.CurrentCamera
    local view = if camera then camera.ViewportSize else Vector2.new(1280, 720)
    local scale = math.clamp(math.min(view.X, view.Y) / 720, 0.8, 1.5)
    local function px(n: number): number return math.max(1, math.round(n * scale)) end

    -- Every name starts with Gaxia: `gui` aiming searches PlayerGui by name, and must not find a mark.
    local function make(class: string, name: string, parent: Instance, props: { [string]: any }?): any
        local made: any = Instance.new(class :: any)
        made.Name = "Gaxia" .. name
        if made:IsA("GuiObject") then
            made.Active = false
            made.Interactable = false
            made.BorderSizePixel = 0
            made.BackgroundTransparency = if class == "Frame" then 0 else 1
            made.AnchorPoint = Vector2.new(0.5, 0.5)
        end
        for key, value in pairs(props or {}) do made[key] = value end
        made.Parent = parent
        return made
    end
    local function round(parent: Instance, radius: number)
        make("UICorner", "Corner", parent, { CornerRadius = if radius < 0 then UDim.new(0.5, 0) else UDim.new(0, radius) })
    end
    local function outline(parent: Instance, color: Color3, thickness: number): any
        return make("UIStroke", "Line", parent, { Color = color, Thickness = thickness, ApplyStrokeMode = Enum.ApplyStrokeMode.Border })
    end
    local function tone(parent: Instance): any
        return make("UIGradient", "Tone", parent, { Rotation = 90 })
    end
    -- a Studio without UIShadow leaves the shadow out
    local function shadow(parent: Instance, offset: number, blur: number, clear: number)
        pcall(function()
            make("UIShadow", "Shadow", parent, { Color = INK, Offset = UDim2.fromOffset(0, offset), BlurRadius = UDim.new(0, blur), Transparency = clear })
        end)
    end
    local function tween(target: Instance, seconds: number, goal: { [string]: any }, style: Enum.EasingStyle?, wait: number?)
        TweenService:Create(target, TweenInfo.new(seconds, style or Enum.EasingStyle.Quad, Enum.EasingDirection.Out, 0, false, wait or 0), goal):Play()
    end
    local function later(seconds: number, run: () -> ())
        task.delay(seconds, function() pcall(run) end)
    end

    -- -- Shapes of round-ended strokes -- drawn into an EditableImage, so nothing is uploaded and edges stay smooth.
    -- `layers` go bottom to top: { color, radius, strokes = { { a, b, color? } } }, in pixels of the image.
    -- Where Studio refuses the image, each stroke is a thin turned frame instead.
    local images: { any } = {}
    local function drawing(parent: Instance, name: string, width: number, height: number, layers: { any }): any
        local label = make("ImageLabel", name, parent, { Size = UDim2.fromOffset(width, height), AnchorPoint = Vector2.zero })
        local drawn = pcall(function()
            local image: any = (game:GetService("AssetService") :: any):CreateEditableImage({ Size = Vector2.new(width, height) })
            table.insert(images, image)
            local pixels = buffer.create(width * height * 4)
            for _, layer in layers do
                local reach = layer.radius + 1
                for _, s in layer.strokes do
                    local ax, ay, bx, by = s.a.X, s.a.Y, s.b.X, s.b.Y
                    local dx, dy = bx - ax, by - ay
                    local length2 = math.max(dx * dx + dy * dy, 1e-6)
                    local color: Color3 = s.color or layer.color
                    for y = math.max(0, math.floor(math.min(ay, by) - reach)), math.min(height - 1, math.ceil(math.max(ay, by) + reach)) do
                        for x = math.max(0, math.floor(math.min(ax, bx) - reach)), math.min(width - 1, math.ceil(math.max(ax, bx) + reach)) do
                            local ox, oy = x + 0.5 - ax, y + 0.5 - ay
                            local t = math.clamp((ox * dx + oy * dy) / length2, 0, 1)
                            local cover = math.clamp(layer.radius + 0.5 - math.sqrt((ox - dx * t) ^ 2 + (oy - dy * t) ^ 2), 0, 1)
                            if cover > 0 then
                                local at = (y * width + x) * 4
                                local under = buffer.readu8(pixels, at + 3) / 255
                                local alpha = cover + under * (1 - cover)
                                local mix = cover / alpha
                                for i, channel in { color.R, color.G, color.B } do
                                    local was = buffer.readu8(pixels, at + i - 1)
                                    buffer.writeu8(pixels, at + i - 1, math.round(was + (channel * 255 - was) * mix))
                                end
                                buffer.writeu8(pixels, at + 3, math.round(alpha * 255))
                            end
                        end
                    end
                end
            end
            image:WritePixelsBuffer(Vector2.zero, Vector2.new(width, height), pixels)
            label.ImageContent = (Content :: any).fromObject(image)
        end)
        if not drawn then
            for z, layer in layers do
                for _, s in layer.strokes do
                    local a, b = s.a, s.b
                    local thick = layer.radius * 2
                    round(make("Frame", "Stroke", label, {
                        Size = UDim2.fromOffset((b - a).Magnitude + thick, thick), Position = UDim2.fromOffset((a.X + b.X) / 2, (a.Y + b.Y) / 2),
                        Rotation = math.deg(math.atan2(b.Y - a.Y, b.X - a.X)), BackgroundColor3 = s.color or layer.color, ZIndex = z,
                    }), -1)
                end
            end
        end
        return label
    end
    local function tint(label: any, color: Color3)
        label.ImageColor3 = color
        for _, stroke in label:GetChildren() do stroke.BackgroundColor3 = color end -- the frames, when there is no image
    end

    -- a mouse with one part lit: "left", "right", "middle" or "wheel"
    local function mouseIcon(parent: Instance, height: number, lit: string): any
        local width = math.round(height * 0.7)
        local body = make("Frame", "Mouse", parent, { Size = UDim2.fromOffset(width, height), BackgroundColor3 = PAPER })
        round(body, math.round(width * 0.48))
        outline(body, INK, px(2))
        local seam = math.round(height * 0.44)
        if lit == "left" or lit == "right" then
            local button = make("Frame", "Button", body, {
                Size = UDim2.fromOffset(math.ceil(width / 2), seam), AnchorPoint = Vector2.zero, BackgroundColor3 = PINK,
                Position = UDim2.fromOffset(if lit == "left" then 0 else math.floor(width / 2), 0),
            })
            local corner = make("UICorner", "Corner", button, { CornerRadius = UDim.new(0, 0) })
            corner[if lit == "left" then "TopLeftRadius" else "TopRightRadius"] = UDim.new(0, math.round(width * 0.48))
        end
        make("Frame", "Seam", body, { Size = UDim2.new(1, 0, 0, px(1.5)), Position = UDim2.fromOffset(width / 2, seam), BackgroundColor3 = INK })
        make("Frame", "Split", body, { Size = UDim2.fromOffset(px(1.5), seam), Position = UDim2.fromOffset(width / 2, seam / 2), BackgroundColor3 = INK })
        local wheel = make("Frame", "Wheel", body, {
            Size = UDim2.fromOffset(math.round(width * 0.26), math.round(height * 0.26)), Position = UDim2.fromOffset(width / 2, seam * 0.52),
            BackgroundColor3 = if lit == "middle" or lit == "wheel" then PINK else PAPER,
        })
        round(wheel, -1)
        outline(wheel, INK, px(1.5))
        return body
    end

    -- -- The row of keycaps, bottom left --
    local HIGH, TRAVEL, GAP, JOIN, APART = px(46), px(5), px(10), px(22), px(16)
    local row = make("Frame", "Row", gui, {
        AnchorPoint = Vector2.new(0, 1), Position = UDim2.new(0, px(18), 1, -px(16)), Size = UDim2.new(1, -px(36), 0.5, 0), BackgroundTransparency = 1,
    })
    make("UIListLayout", "List", row, {
        FillDirection = Enum.FillDirection.Horizontal, VerticalAlignment = Enum.VerticalAlignment.Bottom, SortOrder = Enum.SortOrder.LayoutOrder,
        Padding = UDim.new(0, GAP), Wraps = true,
    })
    local placed = 0
    -- a place in the row, and what it holds: that part grows in and shrinks away, so the row's layout stays still
    local function slot(name: string, width: number): (any, any)
        placed += 1
        local holder = make("Frame", name, row, { Size = UDim2.fromOffset(width, HIGH), BackgroundTransparency = 1, LayoutOrder = placed })
        local body = make("Frame", "Body", holder, { Size = UDim2.fromOffset(width, HIGH), Position = UDim2.new(1, -width / 2, 1, 0), AnchorPoint = Vector2.new(0.5, 1), BackgroundTransparency = 1 })
        tween(make("UIScale", "Grow", body, { Scale = 0.7 }), 0.1, { Scale = 1 }, Enum.EasingStyle.Back)
        return holder, body
    end
    local function leave(holder: any)
        for _, grow in holder:GetDescendants() do
            if grow:IsA("UIScale") then tween(grow, 0.12, { Scale = 0 }) end
        end
        later(0.13, function() holder:Destroy() end)
    end
    local function textWidth(text: string, size: number): number
        local ok, bounds = pcall(function() return TextService:GetTextSize(text, size, Enum.Font.GothamBold, Vector2.new(4000, 200)) end)
        return if ok then bounds.X else (utf8.len(text) or #text) * size * 0.68
    end

    -- -- Keys held together --
    -- A hold runs from the first key down until none is. Its members stand next to each other with a sign between:
    -- "+" when the two were down at the same time, ">" when the second came after the first was let go (Ctrl + C > V).
    -- Keys pressed one after another are holds of their own, with no sign, and a joined hold stands a little apart.
    type Member = { holder: any, width: number, hold: { any }, with: { [any]: boolean }, sign: string?, mark: any, down: boolean, upAt: number, gone: boolean }
    type Cap = Member & { key: any, move: any, legend: any, faceTone: any, wallTone: any, count: any, pressed: number, downAt: number, lit: boolean, pinned: boolean, turn: number }
    local caps: { [any]: Cap } = {} -- the newest cap of each key
    local shown: { Cap } = {} -- every cap in the row, oldest first
    local hold: { any } = {}
    local function anyDown(members: { any }): boolean
        for _, member in members do if member.down then return true end end
        return false
    end
    local function sign(member: Member, kind: string?)
        if member.sign == kind then return end
        member.sign = kind
        if member.mark then member.mark:Destroy() end
        member.mark = nil
        member.holder.Size = UDim2.fromOffset(member.width + (if kind == "apart" then APART elseif kind then JOIN else 0), HIGH)
        if not kind or kind == "apart" then return end
        local side = px(18)
        local c, r = side / 2, side * (if kind == "+" then 0.3 else 0.26)
        local function at(x: number, y: number): Vector2 return Vector2.new(c + x * r, c + y * r) end
        local strokes = if kind == "+" then { { a = at(-1, 0), b = at(1, 0) }, { a = at(0, -1), b = at(0, 1) } }
            else { { a = at(-0.5, -1), b = at(0.5, 0) }, { a = at(-0.5, 1), b = at(0.5, 0) } }
        local mark = drawing(member.holder, if kind == "+" then "Plus" else "Then", side, side, { { color = INK, radius = side * 0.19, strokes = strokes }, { color = PAPER, radius = side * 0.085, strokes = strokes } })
        mark.AnchorPoint = Vector2.new(0.5, 0.5)
        mark.Position = UDim2.fromOffset(math.round((JOIN - GAP) / 2), math.round(HIGH / 2))
        make("UIScale", "Grow", mark, { Scale = 1 })
        member.mark = mark
    end
    local function signs(members: { any })
        for i, member in members do
            local at = if i == 1 then table.find(shown, member) else nil
            local previous = if at and at > 1 then shown[at - 1] else nil
            local apart = previous ~= nil and math.max(#members, #previous.hold) > 1
            sign(member, if i == 1 then (if apart then "apart" else nil) elseif member.with[members[i - 1]] then "+" else ">")
        end
    end
    local function joinHold(member: Member)
        if not anyDown(hold) then hold = {} end
        for _, other in hold do
            if other.down and other ~= member then member.with[other], other.with[member] = true, true end
        end
        if not table.find(hold, member) then table.insert(hold, member) end
        member.hold = hold
        signs(hold)
    end
    local function take(member: any, at_once: boolean?)
        if member.gone then return end
        member.gone = true
        if member.key and caps[member.key] == member then caps[member.key] = nil end
        local i, j = table.find(shown, member), table.find(member.hold, member)
        if i then table.remove(shown, i) end
        if j then table.remove(member.hold, j) end
        if at_once then member.holder:Destroy() else leave(member.holder) end
        if i == 1 and shown[1] then signs(shown[1].hold) end -- the row starts at its edge again
    end
    -- a member whose time is up leaves; once the whole hold is over, all of it leaves together with its last one
    local function expire(member: any)
        if member.gone then return end
        if anyDown(member.hold) then
            take(member)
            signs(member.hold)
            return
        end
        for _, other in member.hold do if other.upAt > member.upAt then return end end
        if #member.hold == 0 then take(member) end
        for _, other in table.clone(member.hold) do take(other) end
    end

    local function dress(cap: Cap, look: any, travel: number)
        cap.faceTone.Color = ColorSequence.new(look.face[1], look.face[2])
        cap.wallTone.Color = ColorSequence.new(look.wall[1], look.wall[2])
        if cap.legend:IsA("TextLabel") then cap.legend.TextColor3 = look.text elseif cap.legend:IsA("ImageLabel") then tint(cap.legend, look.text) end
        cap.move.Position = UDim2.fromOffset(0, travel)
    end
    local function newCap(kc: any, text: string?): Cap
        if #shown >= CAPS then
            for _, old in shown do
                if old.down or old.pinned then continue end
                if anyDown(old.hold) then
                    take(old, true)
                    signs(old.hold)
                else -- a hold that is over goes whole
                    take(old, true)
                    for _, other in table.clone(old.hold) do take(other, true) end
                end
                break
            end
        end

        local lit: string? = nil -- the mouse button this cap is for
        for button, key in BUTTONS do if key == kc then lit = button end end
        local arrow = if text then nil else ARROWS[kc.Name]
        local pad = string.match(kc.Name, "^Keypad(.+)$")
        local words = text or (if pad then "Num " .. (LEGENDS[pad] or pad) else LEGENDS[kc.Name] or kc.Name)
        local size = if #words == 1 then px(22) else px(17)
        local width = if arrow or lit or #words == 1 then HIGH + px(1) else math.max(px(58), math.ceil(textWidth(words, size)) + px(32))
        if kc.Name == "Space" and not text then width = px(140) end
        local holder, body = slot("Key", width)
        -- the block the cap stands on: its blue lip shows until the cap is pressed down onto it
        local base = make("Frame", "Base", body, { Size = UDim2.new(1, 0, 1, -px(10)), Position = UDim2.fromScale(0, 1), AnchorPoint = Vector2.new(0, 1), BackgroundColor3 = BLUE })
        round(base, px(11))
        outline(base, INK, px(2))
        shadow(base, px(3), px(8), 0.6)
        local move = make("Frame", "Cap", body, { Size = UDim2.new(1, 0, 1, -TRAVEL), Position = UDim2.fromOffset(0, 0), AnchorPoint = Vector2.zero, BackgroundColor3 = WHITE, ZIndex = 2 })
        round(move, px(11))
        outline(move, INK, px(2))
        local face = make("Frame", "Face", move, { Size = UDim2.new(1, -px(8), 1, -px(9)), Position = UDim2.new(0.5, 0, 0, px(2)), AnchorPoint = Vector2.new(0.5, 0), BackgroundColor3 = WHITE })
        round(face, px(8))
        local legend: any
        if lit then
            legend = mouseIcon(face, px(27), lit)
            legend.Position = UDim2.fromScale(0.5, 0.5)
        elseif arrow then
            local side, c, r = px(22), px(22) / 2, px(22) * 0.36
            local tip, tail = Vector2.new(c, c) + arrow * r, Vector2.new(c, c) - arrow * r
            local wing = Vector2.new(-arrow.Y, arrow.X) * r * 0.8
            local neck = tip - arrow * r * 0.8
            legend = drawing(face, "Legend", side, side, { { color = WHITE, radius = px(22) * 0.075, strokes = {
                { a = tail, b = tip }, { a = tip, b = neck + wing }, { a = tip, b = neck - wing },
            } } })
            legend.AnchorPoint = Vector2.new(0.5, 0.5)
            legend.Position = UDim2.fromScale(0.5, 0.5)
        else
            legend = make("TextLabel", "Legend", face, { Size = UDim2.fromScale(1, 1), Position = UDim2.fromScale(0.5, 0.5), Text = words, TextSize = size, Font = Enum.Font.GothamBold })
        end
        -- how often it was pressed, from the second press on
        local count = make("TextLabel", "Count", body, {
            Size = UDim2.fromOffset(px(24), px(16)), Position = UDim2.new(1, -px(4), 0, -px(1)), BackgroundTransparency = 0, BackgroundColor3 = INK,
            TextColor3 = WHITE, TextSize = px(11), Font = Enum.Font.GothamBold, Visible = false, ZIndex = 3,
        })
        round(count, -1)
        local cap: Cap = {
            key = kc, holder = holder, width = width, hold = {}, with = {}, upAt = 0, gone = false, lit = false, move = move, legend = legend, faceTone = tone(face), wallTone = tone(move), count = count, pressed = 0, downAt = 0, down = false, pinned = false, turn = 0,
        }
        dress(cap, REST, 0)
        caps[kc] = cap
        table.insert(shown, cap)
        return cap
    end

    local api: any = { gui = gui }
    -- a key's cap at rest that stays until the end (`playtest run`'s addKey)
    function api.addKey(kc: EnumItem, text: string?): any
        local cap = caps[kc] or newCap(kc, text)
        cap.pinned = true
        local i = table.find(cap.hold, cap)
        if i then -- it stands for itself from now on
            table.remove(cap.hold, i)
            signs(cap.hold)
            sign(cap, nil)
        end
        return cap.holder
    end
    -- the cap of a key let go comes back up
    local function lift(cap: Cap)
        if not cap.lit or cap.down then return end
        cap.lit = false
        dress(cap, REST, TRAVEL)
        tween(cap.move, 0.18, { Position = UDim2.fromOffset(0, 0) }, Enum.EasingStyle.Back)
    end
    -- The cap a press goes to. A key pressed again counts on (x2) within one hold, or right after itself; else it gets
    -- a new cap at the end, so the row reads in the order things were pressed.
    local function capFor(kc: any, text: string?): Cap
        local cap = caps[kc]
        if not cap then return newCap(kc, text) end
        if cap.pinned then return cap end
        if anyDown(hold) then return if cap.hold == hold then cap else newCap(kc, text) end
        return if #cap.hold == 1 and cap.holder.LayoutOrder == placed then cap else newCap(kc, text)
    end
    local function setCap(kc: any, down: boolean, text: string?)
        local cap = if down then capFor(kc, text) else caps[kc]
        if not cap then return end
        cap.turn += 1
        local turn = cap.turn
        if down then
            -- a tap still showing would look held together with this one
            for _, other in shown do lift(other) end
            if not cap.pinned then joinHold(cap) end
            cap.down, cap.lit = true, true
            cap.pressed += 1
            cap.downAt = os.clock()
            cap.count.Text = `x{cap.pressed}`
            cap.count.Visible = cap.pressed > 1
            dress(cap, LIT, TRAVEL)
            return
        end
        cap.down = false
        cap.upAt = os.clock()
        later(math.max(0, TAP - (os.clock() - cap.downAt)), function()
            if cap.turn == turn then lift(cap) end
        end)
        if cap.pinned then return end
        later(TAP + STAY, function()
            if cap.turn == turn then expire(cap) end
        end)
    end
    function api.key(kc: EnumItem, down: boolean, text: string?)
        pcall(setCap, kc, down, text)
    end
    -- a short note in the row for what isn't a key: typed text, or the wheel with its mouse
    local function note(name: string, text: string, icon: string?)
        local size, side = px(17), if icon then px(28) else px(12)
        local width = math.ceil(textWidth(text, size)) + px(28) + side
        local holder, body = slot(name, width)
        local pill = make("Frame", "Pill", body, { Size = UDim2.new(1, 0, 1, -px(6)), Position = UDim2.fromScale(0.5, 1), AnchorPoint = Vector2.new(0.5, 1), BackgroundColor3 = INK })
        round(pill, px(11))
        outline(pill, PAPER, px(1.5))
        shadow(pill, px(3), px(8), 0.6)
        local label = make("TextLabel", "Text", pill, {
            Size = UDim2.new(1, -px(28) - side, 1, 0), AnchorPoint = Vector2.new(0, 0.5), Position = UDim2.new(0, if icon then px(14) + side else px(14), 0.5, 0),
            Text = text, TextSize = size, Font = Enum.Font.GothamBold, TextColor3 = PAPER, TextXAlignment = Enum.TextXAlignment.Left, TextTruncate = Enum.TextTruncate.AtEnd,
        })
        if icon then
            mouseIcon(pill, px(25), icon).Position = UDim2.new(0, px(23), 0.5, 0)
        else -- the caret after the typed text
            round(make("Frame", "Caret", label, { Size = UDim2.fromOffset(px(3), px(18)), Position = UDim2.new(1, px(7), 0.5, 0), BackgroundColor3 = PINK }), -1)
        end
        -- while a key is held it is part of that hold: Ctrl + Scroll up
        local member: Member = { holder = holder, width = width, hold = {}, with = {}, down = false, upAt = os.clock(), gone = false }
        if anyDown(hold) then joinHold(member) end
        later(STAY, function() expire(member) end)
    end

    -- -- The cursor --
    local spot = make("Frame", "Pointer", gui, { Size = UDim2.fromOffset(0, 0), BackgroundTransparency = 1, Visible = false, ZIndex = 5 })
    local squash = make("UIScale", "Squash", spot, { Scale = 1 })
    -- An arrowhead on the axis `turn`, with a notch in its back: strokes from the tip to the back edge fill it.
    -- Ink under it, and a blue lip below like the caps'.
    local arrowFill: any
    do
        local REACH, NOTCH, HALF, turn = 25 * scale, 17 * scale, math.rad(25), math.rad(64)
        local pad = 6 * scale
        local tip = Vector2.new(pad, pad)
        local function out(angle: number, far: number): Vector2 return tip + Vector2.new(math.cos(angle), math.sin(angle)) * far end
        local left, notch, right = out(turn + HALF, REACH), out(turn, NOTCH), out(turn - HALF, REACH)
        local STEPS = 5
        local function arrowhead(down: number, shade: Color3?): { any }
            local strokes: { any } = {}
            local function stroke(a: Vector2, b: Vector2, color: Color3?) table.insert(strokes, { a = Vector2.new(a.X, a.Y + down), b = Vector2.new(b.X, b.Y + down), color = color }) end
            for i = 0, STEPS do stroke(tip, right:Lerp(notch, i / STEPS), shade) end
            stroke(notch, right, shade)
            for i = 0, STEPS do stroke(tip, left:Lerp(notch, i / STEPS)) end
            stroke(notch, left)
            return strokes
        end
        local side = math.ceil(pad * 2 + REACH + 4 * scale)
        local fill, line = 2 * scale, 4.2 * scale
        local under = drawing(spot, "Edge", side, side, {
            { color = INK, radius = line, strokes = arrowhead(2.5 * scale) }, { color = BLUE, radius = fill + 0.6 * scale, strokes = arrowhead(2.8 * scale) },
            { color = INK, radius = line, strokes = arrowhead(0) },
        })
        arrowFill = drawing(spot, "Fill", side, side, { { color = WHITE, radius = fill, strokes = arrowhead(0, Color3.fromRGB(222, 219, 226)) } })
        arrowFill.ZIndex = 2
        -- the frame's corner is the point: the ink's own tip lies on it
        local at = UDim2.fromOffset(-math.round(pad - 2.4 * scale), -math.round(pad - 3.6 * scale))
        under.Position, arrowFill.Position = at, at
    end
    local here: Vector2? = nil
    local dragFrom: Vector2? = nil
    local dragLine: any = nil
    local badge: any = nil
    local pressedAt, presses = 0, 0
    local badges = 0 -- counted apart from presses: a scroll right after a click must not stop the arrow coming back up

    -- a straight line from a to b: paper with pink inside
    local function lineBetween(line: any, a: Vector2, b: Vector2, thick: number)
        line.Size = UDim2.fromOffset((b - a).Magnitude + thick, thick)
        line.Position = UDim2.fromOffset((a.X + b.X) / 2, (a.Y + b.Y) / 2)
        line.Rotation = math.deg(math.atan2(b.Y - a.Y, b.X - a.X))
    end
    local function fade(target: any, seconds: number, wait: number?)
        tween(target, seconds, { BackgroundTransparency = 1 }, Enum.EasingStyle.Quad, wait)
        for _, line in target:GetDescendants() do
            if line:IsA("UIStroke") then tween(line, seconds, { Transparency = 1 }, Enum.EasingStyle.Quad, wait)
            elseif line:IsA("Frame") then tween(line, seconds, { BackgroundTransparency = 1 }, Enum.EasingStyle.Quad, wait) end
        end
        later(seconds + (wait or 0) + 0.05, function() target:Destroy() end)
    end
    local function dot(pos: Vector2, size: number): any
        local mark = make("Frame", "Dot", gui, { Size = UDim2.fromOffset(size, size), Position = UDim2.fromOffset(pos.X, pos.Y), BackgroundColor3 = PINK, ZIndex = 3 })
        round(mark, -1)
        outline(mark, PAPER, px(2))
        return mark
    end
    local function ripple(pos: Vector2)
        local rings: { any } = { { color = PAPER, line = px(6), z = 2 }, { color = PINK, line = px(3.5), z = 3 } }
        for _, ring in rings do
            local mark = make("Frame", "Ring", gui, { Size = UDim2.fromOffset(px(12), px(12)), Position = UDim2.fromOffset(pos.X, pos.Y), BackgroundTransparency = 1, ZIndex = ring.z })
            round(mark, -1)
            local line = outline(mark, ring.color, ring.line)
            tween(mark, 0.42, { Size = UDim2.fromOffset(px(52), px(52)) })
            tween(line, 0.42, { Transparency = 1, Thickness = 1 }, Enum.EasingStyle.Quad)
            later(0.45, function() mark:Destroy() end)
        end
    end
    -- The points of a run of quick clicks. One place keeps a plain dot; from the second place on each has its number,
    -- so the order can be read after the cursor has moved on. Clicks on one spot count up: x2.
    type Spot = { pos: Vector2, dot: any, order: number, times: number, tag: any }
    local run: { Spot } = {}
    local places, clickedAt = 0, -math.huge
    local function showOrder(clicked: Spot)
        local text = if places > 1 then tostring(clicked.order) else ""
        if clicked.times > 1 then text ..= (if text == "" then "" else " ") .. `x{clicked.times}` end
        if text == "" then return end
        local size = px(16)
        local width, high = math.max(px(27), math.ceil(textWidth(text, size)) + px(15)), px(27)
        if not clicked.tag then
            clicked.tag = make("TextLabel", "Order", gui, { BackgroundTransparency = 0, BackgroundColor3 = INK, TextColor3 = WHITE, TextSize = size, Font = Enum.Font.GothamBold, ZIndex = 4 })
            round(clicked.tag, -1)
            outline(clicked.tag, PAPER, px(2))
        end
        clicked.tag.Text = text
        clicked.tag.Size = UDim2.fromOffset(width, high)
        -- up and left of the point, away from the arrow; to the other side at the view's edge
        local x = if clicked.pos.X < width + px(8) then width / 2 + px(6) else -width / 2 - px(3)
        local y = if clicked.pos.Y < high + px(8) then high / 2 + px(6) else -high / 2 - px(3)
        clicked.tag.Position = UDim2.fromOffset(math.round(clicked.pos.X + x), math.round(clicked.pos.Y + y))
    end
    local function forget(clicked: Spot)
        fade(clicked.dot, 0.3)
        if clicked.tag then
            tween(clicked.tag, 0.3, { TextTransparency = 1 })
            fade(clicked.tag, 0.3)
        end
    end
    local function markClick(pos: Vector2)
        local now = os.clock()
        if now - clickedAt > RUN then
            for _, old in run do forget(old) end
            run, places = {}, 0
        end
        clickedAt = now
        local last = run[#run]
        if last and (last.pos - pos).Magnitude <= px(6) then
            last.times += 1
        else
            places += 1
            table.insert(run, { pos = pos, dot = dot(pos, px(8)), order = places, times = 1 })
            if #run > CAPS then forget(table.remove(run, 1) :: Spot) end
        end
        for _, clicked in run do showOrder(clicked) end
        local mine = run
        later(if places > 1 or run[1].times > 1 then STAY else 0.5, function()
            if clickedAt ~= now or run ~= mine then return end
            for _, clicked in run do forget(clicked) end
            run, places = {}, 0
        end)
    end
    local function point(pos: Vector2, glide: boolean?)
        local from = here
        here = pos
        local goal = UDim2.fromOffset(pos.X, pos.Y)
        if glide and from and spot.Visible and (pos - from).Magnitude > 12 then
            local trail = make("Frame", "Trail", gui, { BackgroundColor3 = PINK, BackgroundTransparency = 0.2 })
            lineBetween(trail, from, pos, px(4))
            round(trail, -1)
            make("UIGradient", "Tone", trail, { Transparency = NumberSequence.new(1, 0) })
            fade(trail, 0.35)
            tween(spot, 0.08, { Position = goal })
        else
            tween(spot, 0, { Position = goal })
        end
        spot.Visible = true
    end
    local function dropBadge()
        if badge then badge:Destroy() end
        badge = nil
        badges += 1
    end
    local function dropBadgeIn(seconds: number)
        local turn = badges
        later(seconds, function()
            if badges == turn then dropBadge() end
        end)
    end
    -- the mouse beside the cursor, for what an arrow alone can't show: another button, or the wheel
    local function showBadge(lit: string, up: boolean?)
        dropBadge()
        local pos = here :: Vector2
        local flip = Vector2.new(if pos.X > view.X - px(64) then -1 else 1, if pos.Y > view.Y - px(72) then -1 else 1)
        local mouse = mouseIcon(spot, px(30), lit)
        mouse.Position = UDim2.fromOffset(if flip.X > 0 then px(42) else -px(20), flip.Y * px(28))
        mouse.ZIndex = 3
        badge = mouse
        if up == nil then return end
        local side = px(16)
        local c, r = side / 2, side * 0.3
        local tipY = if up then c - r / 2 else c + r / 2
        local endY = if up then c + r / 2 else c - r / 2
        local tip = Vector2.new(c, tipY)
        local chevron = { { a = tip, b = Vector2.new(c - r, endY) }, { a = tip, b = Vector2.new(c + r, endY) } }
        local mark = drawing(mouse, "Way", side, side, { { color = INK, radius = side * 0.17, strokes = chevron }, { color = PINK, radius = side * 0.07, strokes = chevron } })
        mark.AnchorPoint = Vector2.new(0.5, 0.5)
        mark.Position = UDim2.new(0.5, 0, if up then 0 else 1, if up then -px(11) else px(11))
        tween(mark, 0.3, { Position = mark.Position + UDim2.fromOffset(0, if up then -px(4) else px(4)) })
    end

    function api.point(pos: Vector2)
        pcall(point, pos, true)
    end
    -- no glide: for a cursor that is moved every frame
    function api.move(pos: Vector2)
        pcall(point, pos)
    end
    -- button: "left", "right" or "middle"
    function api.press(pos: Vector2, button: string?)
        pcall(function()
            if not here or (here :: Vector2) ~= pos then point(pos, true) end
            presses += 1
            pressedAt = os.clock()
            tint(arrowFill, PINK)
            tween(squash, 0.05, { Scale = 0.84 })
            ripple(pos)
            markClick(pos)
            if button == "right" or button == "middle" then showBadge(button) else dropBadge() end
            if anyDown(hold) then setCap(BUTTONS[button or "left"], true) end
        end)
    end
    function api.release()
        pcall(function()
            local turn = presses
            for _, button in BUTTONS do
                if caps[button] and caps[button].down then setCap(button, false) end
            end
            if dragLine then
                fade(dragLine, 0.35, 0.25)
                dragLine, dragFrom = nil, nil
            end
            later(math.max(0, TAP - (os.clock() - pressedAt)), function()
                if presses ~= turn then return end
                tint(arrowFill, WHITE)
                tween(squash, 0.2, { Scale = 1 }, Enum.EasingStyle.Back)
                dropBadgeIn(0.6)
            end)
        end)
    end
    -- the cursor with its button held, moved on from where it was pressed
    function api.drag(from: Vector2, pos: Vector2)
        pcall(function()
            if not dragLine then
                dragFrom = from
                dragLine = make("Frame", "Drag", gui, { BackgroundColor3 = PINK, ZIndex = 2 })
                round(dragLine, -1)
                outline(dragLine, PAPER, px(2))
            end
            lineBetween(dragLine, dragFrom :: Vector2, pos, px(5))
            point(pos)
        end)
    end

    -- -- Fingers -- one pad for each that is down. Fingers down at the same time are linked with a "+", like keys
    -- held together; taps one after another are numbered, like clicks.
    type Finger = { pos: Vector2, from: Vector2, pad: any, path: any, links: { any }, alone: boolean, downAt: number }
    local fingers: { [number]: Finger } = {}
    local touched: { Finger } = {} -- those down, in the order they came
    local function place(link: any)
        local a: Vector2, b: Vector2 = link.a.pos, link.b.pos
        lineBetween(link.line, a, b, px(4))
        link.plus.Position = UDim2.fromOffset((a.X + b.X) / 2, (a.Y + b.Y) / 2)
    end
    local function linkUp(a: Finger, b: Finger)
        local line = make("Frame", "Link", gui, { BackgroundColor3 = PAPER, ZIndex = 2 })
        outline(line, INK, px(1.5))
        local plus = make("Frame", "Together", gui, { Size = UDim2.fromOffset(px(24), px(24)), BackgroundColor3 = INK, ZIndex = 3 })
        round(plus, -1)
        outline(plus, PAPER, px(2))
        make("Frame", "Bar", plus, { Size = UDim2.fromOffset(px(12), px(3)), Position = UDim2.fromScale(0.5, 0.5), BackgroundColor3 = PAPER })
        make("Frame", "Bar", plus, { Size = UDim2.fromOffset(px(3), px(12)), Position = UDim2.fromScale(0.5, 0.5), BackgroundColor3 = PAPER })
        local link = { a = a, b = b, line = line, plus = plus, over = false }
        table.insert(a.links, link)
        table.insert(b.links, link)
        place(link)
    end
    -- a finger comes down, or moves on
    function api.touch(id: number, pos: Vector2)
        pcall(function()
            local finger = fingers[id]
            if finger then
                finger.pos = pos
                finger.pad.Position = UDim2.fromOffset(pos.X, pos.Y)
                for _, link in finger.links do if not link.over then place(link) end end
                if (pos - finger.from).Magnitude < px(8) then return end
                if not finger.path then
                    finger.path = make("Frame", "Path", gui, { BackgroundColor3 = PINK, ZIndex = 2 })
                    round(finger.path, -1)
                    outline(finger.path, PAPER, px(2))
                end
                lineBetween(finger.path, finger.from, pos, px(5))
                return
            end
            local pad = make("Frame", "Finger", gui, { Size = UDim2.fromOffset(px(46), px(46)), Position = UDim2.fromOffset(pos.X, pos.Y), BackgroundColor3 = PINK, BackgroundTransparency = 0.35, ZIndex = 4 })
            round(pad, -1)
            outline(pad, INK, px(5))
            local ring = make("Frame", "Edge", pad, { Size = UDim2.fromScale(1, 1), Position = UDim2.fromScale(0.5, 0.5), BackgroundTransparency = 1 })
            round(ring, -1)
            outline(ring, PAPER, px(3))
            round(make("Frame", "Point", pad, { Size = UDim2.fromOffset(px(9), px(9)), Position = UDim2.fromScale(0.5, 0.5), BackgroundColor3 = PAPER }), -1)
            tween(make("UIScale", "Grow", pad, { Scale = 0.6 }), 0.12, { Scale = 1 }, Enum.EasingStyle.Back)
            local new: Finger = { pos = pos, from = pos, pad = pad, path = nil, links = {}, alone = #touched == 0, downAt = os.clock() }
            for _, other in touched do other.alone = false end
            if #touched > 0 then linkUp(touched[#touched], new) end
            fingers[id] = new
            table.insert(touched, new)
            ripple(pos)
        end)
    end
    function api.lift(id: number)
        pcall(function()
            local finger = fingers[id]
            if not finger then return end
            fingers[id] = nil
            table.remove(touched, table.find(touched, finger) :: number)
            later(math.max(0, TAP - (os.clock() - finger.downAt)), function()
                -- a tap by itself: its point stays, numbered when more follow
                if finger.alone and not finger.path then markClick(finger.pos) end
                fade(finger.pad, 0.35)
                if finger.path then fade(finger.path, 0.35, 0.15) end
                for _, link in finger.links do
                    if not link.over then
                        link.over = true
                        fade(link.line, 0.35)
                        fade(link.plus, 0.35)
                    end
                end
            end)
        end)
    end
    function api.typed(text: string)
        pcall(note, "Typed", text)
    end
    function api.scroll(pos: Vector2, notches: number)
        pcall(function()
            point(pos, true)
            showBadge("wheel", notches > 0)
            note("Scrolled", `Scroll {if notches > 0 then "up" else "down"} {math.abs(notches)}`, "wheel")
            dropBadgeIn(math.abs(notches) * 0.05 + 0.7)
        end)
    end
    -- everything leaves after `seconds`, so the last key or click is still seen
    function api.close(seconds: number)
        local function clear()
            pcall(function() gui:Destroy() end)
            for _, image in images do pcall(function() image:Destroy() end) end
        end
        if seconds <= 0 then
            clear()
            return
        end
        later(seconds, function()
            for _, item in row:GetChildren() do
                if item:IsA("GuiObject") then leave(item) end
            end
            tween(squash, 0.12, { Scale = 0 })
        end)
        task.delay(seconds + 0.15, clear)
    end
    return api
end
