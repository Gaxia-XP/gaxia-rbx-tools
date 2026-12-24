-- ---------------------------------------------------------------------------
-- Gaxia RBX Tools island: Gaxia Crew's look (its plugin/src/Panel.luau)
-- A pill over the viewport (logo, state dot, one line, chevron), in CoreGui. A
-- press opens or closes the panel under it; a drag moves it, and its spot is
-- kept. The panel has a head that stays (logo, name, Pause/Resume) and a
-- scrolling part: the connections card (the local server and the cloud, both at
-- once, and pairing the companion with the cloud), NOW (the command running), the AI sessions
-- this window can connect (several at once; click a session to connect it via
-- POST /studio/pair, click a connected one to disconnect it; the ones not
-- connected are folded behind a button), and recent
-- commands (failed ones open into an error card). Colors follow the Studio
-- theme: Crew's "Night print" in the dark, "Paper" in the light. While the panel
-- is open and connected, GET /studio/sessions refreshes the list every
-- SESSIONS_POLL_INTERVAL; rows are updated in place.
-- ---------------------------------------------------------------------------
-- The panel is an `if hasPanel then ... end` block, scoped like the tool
-- sections' do blocks (Luau's 200-local limit; the chunk can peak inside this
-- block, so widgets live in the `ui` table); these are the names the code after
-- it needs. A playtest's copies of the plugin skip the block, so panel,
-- pauseButton and panelLoop stay nil there.
local panel: ScreenGui
local pauseButton: TextButton
local sessionsDueAt = 0 -- os.clock() time of the next /studio/sessions fetch
local panelThread: thread? = nil
local panelLoop: () -> ()
if hasPanel then
-- Sizes in pixels: the island; the panel's width, padding, gap between parts, and head.
local IW, IH = 300, 48
local PW, PAD, GAP, HEAD = 340, 20, 12, 34
local INNER = PW - 2 * PAD -- the width of every card and row
-- A stroke is drawn outside its frame and a ScrollingFrame clips at its edge, so
-- the scrolling part reaches this far past its slot and pads it back; on the
-- right it also makes room for the scroll bar.
local BLEED, BAR = 4, 12

do
    local coreGui = game:GetService("CoreGui")
    local old = coreGui:FindFirstChild("GaxiaRbxToolsIsland")
    if old then old:Destroy() end -- left by an earlier load of the plugin
    panel = Instance.new("ScreenGui")
    panel.Name = "GaxiaRbxToolsIsland" -- capture_viewport hides it by this name
    panel.IgnoreGuiInset = true
    panel.ResetOnSpawn = false
    panel.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
    panel.DisplayOrder = 10
    panel.Archivable = false
    local ok, hidden = pcall(function() return plugin:GetSetting("GaxiaRbxTools_IslandHidden") end)
    panel.Enabled = not (ok and hidden == true)
    panel.Parent = coreGui
    plugin.Unloading:Connect(function() panel:Destroy() end)
end

-- Colors, corners and line widths of the two looks, picked again when the Studio
-- theme changes. Pink (primary) is for action and progress only.
local palette: { [string]: any } = {}

local function readPalette()
    local ok, bg = pcall(function()
        return (settings() :: any).Studio.Theme:GetColor(Enum.StudioStyleGuideColor.MainBackground, Enum.StudioStyleGuideModifier.Default)
    end)
    local dark = not ok or typeof(bg) ~= "Color3" or bg.R * 0.299 + bg.G * 0.587 + bg.B * 0.114 < 0.5
    local hex = Color3.fromHex
    if dark then
        palette = {
            sheet = hex("070B14"), card = hex("080B13"), hover = hex("141A2B"), paper = hex("F6F1E7"),
            text = hex("FFFFFF"), sub = hex("D5D9DF"), dim = hex("BCC2CB"), heading = hex("FFFFFF"),
            edge = hex("454961"), line = hex("33364A"), mark = hex("96A0D3"),
            red = hex("F85149"), amberText = hex("F4B860"),
            dots = hex("96A0D3"), dotsClear = 0.7, dotRing = 0, stroke = 1.5, sticker = 0,
            panelCorner = UDim.new(0, 22), cardCorner = UDim.new(0, 16), rowCorner = UDim.new(0, 12),
        }
    else
        palette = {
            sheet = hex("F6F1E7"), card = hex("FFFFFF"), hover = hex("E9ECF8"), paper = hex("FFFFFF"),
            text = hex("111827"), sub = hex("1F2937"), dim = hex("3A4150"), heading = hex("2C40A7"),
            edge = hex("2C40A7"), line = hex("2C40A7"), mark = hex("2C40A7"),
            red = hex("CF222E"), amberText = hex("8A4B00"),
            dots = hex("2C40A7"), dotsClear = 0.74, dotRing = 1.5, stroke = 2, sticker = 2,
            panelCorner = UDim.new(0, 10), cardCorner = UDim.new(0, 8), rowCorner = UDim.new(0, 8),
        }
    end
    palette.primary = hex("F237A1")
    palette.onPrimary = hex("111827")
    palette.blue = hex("2C40A7") -- the print shadow and the stickers' text
    palette.green = hex("16A34A")
    palette.amber = hex("D97706")
end
readPalette()

-- Static instances repainted on a theme change.
local themed: { { instance: Instance, property: string, key: string } } = {}

local function paint(instance: Instance, property: string, key: string)
    table.insert(themed, { instance = instance, property = property, key = key })
    local target: any = instance
    target[property] = palette[key]
end

local function tween(instance: Instance, seconds: number, style: Enum.EasingStyle, direction: Enum.EasingDirection, goal: { [string]: any }, repeats: number?): Tween
    local made = game:GetService("TweenService"):Create(instance, TweenInfo.new(seconds, style, direction, repeats or 0), goal)
    made:Play()
    return made
end

-- Montserrat and Roboto Mono, as in Gaxia Crew's plugin (Enum.Font lacks these weights).
local FONT = {
    bold = Font.new("rbxasset://fonts/families/Montserrat.json", Enum.FontWeight.Bold),
    body = Font.new("rbxasset://fonts/families/Montserrat.json", Enum.FontWeight.Medium),
    mono = Font.new("rbxasset://fonts/families/RobotoMono.json"),
    monoBold = Font.new("rbxasset://fonts/families/RobotoMono.json", Enum.FontWeight.Bold),
}

local function newLabel(parent: Instance?, textSize: number, font: Font): TextLabel
    local label = Instance.new("TextLabel")
    label.BackgroundTransparency = 1
    label.BorderSizePixel = 0
    label.FontFace = font
    label.TextSize = textSize
    label.TextXAlignment = Enum.TextXAlignment.Left
    label.TextTruncate = Enum.TextTruncate.AtEnd
    label.Text = ""
    label.Parent = parent
    return label
end

local function newFrame(parent: Instance?, size: UDim2): Frame
    local frame = Instance.new("Frame")
    frame.BackgroundTransparency = 1
    frame.BorderSizePixel = 0
    frame.Size = size
    frame.Parent = parent
    return frame
end

-- `radius` is pixels, or the palette key of a corner that follows the look.
local function newCorner(parent: Instance, radius: number | string)
    local corner = Instance.new("UICorner")
    if type(radius) == "string" then
        paint(corner, "CornerRadius", radius)
    else
        corner.CornerRadius = UDim.new(0, radius)
    end
    corner.Parent = parent
end

-- A border; `width` is the palette key of its thickness.
local function newStroke(parent: Instance, color: string, width: string?): UIStroke
    local stroke = Instance.new("UIStroke")
    stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
    paint(stroke, "Thickness", width or "stroke")
    paint(stroke, "Color", color)
    stroke.Parent = parent
    return stroke
end

local function newPadding(parent: Instance, top: number, right: number, bottom: number, left: number)
    local padding = Instance.new("UIPadding")
    padding.PaddingTop = UDim.new(0, top)
    padding.PaddingRight = UDim.new(0, right)
    padding.PaddingBottom = UDim.new(0, bottom)
    padding.PaddingLeft = UDim.new(0, left)
    padding.Parent = parent
end

-- A vertical list, children in LayoutOrder.
local function newList(parent: Instance, spacing: number): UIListLayout
    local layout = Instance.new("UIListLayout")
    layout.SortOrder = Enum.SortOrder.LayoutOrder
    layout.Padding = UDim.new(0, spacing)
    layout.Parent = parent
    return layout
end

-- A round state dot. On paper it gets a blue ring: green alone is too faint there.
local function newDot(parent: Instance): Frame
    local dot = newFrame(parent, UDim2.fromOffset(10, 10))
    dot.BackgroundTransparency = 0
    newCorner(dot, 5)
    newStroke(dot, "blue", "dotRing")
    return dot
end

-- A pill button; "main" is filled pink (the one action).
local function newPill(parent: Instance, text: string, main: boolean?): TextButton
    local button = Instance.new("TextButton")
    button.AutoButtonColor = false
    button.BorderSizePixel = 0
    button.Size = UDim2.fromOffset(0, 32)
    button.AutomaticSize = Enum.AutomaticSize.X
    button.FontFace = FONT.bold
    button.TextSize = 13
    button.Text = text
    newPadding(button, 0, 16, 0, 16)
    newCorner(button, 16)
    paint(button, "BackgroundColor3", if main then "primary" else "card")
    paint(button, "TextColor3", if main then "onPrimary" else "text")
    if main then
        button.MouseEnter:Connect(function() button.BackgroundTransparency = 0.15 end)
        button.MouseLeave:Connect(function() button.BackgroundTransparency = 0 end)
    else
        local stroke = newStroke(button, "edge")
        button.MouseEnter:Connect(function() stroke.Color = palette.primary end)
        button.MouseLeave:Connect(function() stroke.Color = palette.edge end)
    end
    button.Parent = parent
    return button
end

-- A section's name: small mono capitals on paper.
local function newSticker(parent: Instance, text: string): TextLabel
    local label = newLabel(parent, 11, FONT.monoBold)
    label.AutomaticSize = Enum.AutomaticSize.X
    label.Size = UDim2.fromOffset(0, 20)
    label.BackgroundTransparency = 0
    label.TextTruncate = Enum.TextTruncate.None
    label.Text = text
    newPadding(label, 0, 8, 0, 8)
    newCorner(label, 4)
    newStroke(label, "blue", "sticker")
    paint(label, "BackgroundColor3", "paper")
    paint(label, "TextColor3", "blue")
    return label
end

-- A card with a hard blue print shadow, 5 px down and right. The CanvasGroup cuts
-- what is in it to the round corners. Returns the card and the frame that holds both.
local function newShadowCard(parent: Instance, height: number): (CanvasGroup, Frame)
    local holder = newFrame(parent, UDim2.new(1, 0, 0, height + 5))
    local shadow = newFrame(holder, UDim2.new(1, -5, 1, -5))
    shadow.Position = UDim2.fromOffset(5, 5)
    shadow.BackgroundTransparency = 0
    newCorner(shadow, "cardCorner")
    paint(shadow, "BackgroundColor3", "blue")
    local card = Instance.new("CanvasGroup")
    card.Size = UDim2.new(1, -5, 1, -5)
    card.BorderSizePixel = 0
    card.ZIndex = 2
    newCorner(card, "cardCorner")
    newStroke(card, "edge")
    paint(card, "BackgroundColor3", "card")
    card.Parent = holder
    return card, holder
end

-- Widgets the render functions update, by name.
local ui: { [string]: any } = { open = false }

-- -- Images drawn in code, so nothing is uploaded: the cube logo and one tile of
-- the dot screen. Without them (Studio refused the image) their places stay plain --
do
    local function draw(size: number, pixel: (x: number, y: number) -> (number, number, number, number)): any
        local ok, image = pcall(function(): any
            local made: any = (AssetService :: any):CreateEditableImage({ Size = Vector2.new(size, size) })
            local pixels = buffer.create(size * size * 4)
            for y = 0, size - 1 do
                for x = 0, size - 1 do
                    local r, g, b, a = pixel(x, y)
                    local at = (y * size + x) * 4
                    buffer.writeu8(pixels, at, r)
                    buffer.writeu8(pixels, at + 1, g)
                    buffer.writeu8(pixels, at + 2, b)
                    buffer.writeu8(pixels, at + 3, a)
                end
            end
            made:WritePixelsBuffer(Vector2.zero, Vector2.new(size, size), pixels)
            return made
        end)
        return if ok then image else nil
    end

    -- Gaxia Crew's logo ("Crew cube") on its 64-unit square: paper top, blue left,
    -- pink right, an ink line with round joins, and a blue shadow down and right.
    local HEX = { { 32, 7 }, { 54, 19.5 }, { 54, 44.5 }, { 32, 57 }, { 10, 44.5 }, { 10, 19.5 } }
    local lines = {
        { { 32, 32 }, { 54, 19.5 } }, { { 32, 32 }, { 32, 57 } }, { { 32, 32 }, { 10, 19.5 } },
    }
    for i = 1, 6 do table.insert(lines, { HEX[i], HEX[i % 6 + 1] }) end
    local SLOPE = 12.5 / 22
    local function inCube(x: number, y: number): boolean
        local side = math.abs(x - 32)
        return side <= 22 and y >= 7 + side * SLOPE and y <= 57 - side * SLOPE
    end
    local function cubeColor(x: number, y: number): { number }?
        for _, line in lines do
            local a, b = line[1], line[2]
            local dx, dy = b[1] - a[1], b[2] - a[2]
            local t = math.clamp(((x - a[1]) * dx + (y - a[2]) * dy) / (dx * dx + dy * dy), 0, 1)
            if (a[1] + t * dx - x) ^ 2 + (a[2] + t * dy - y) ^ 2 <= 2.25 then return { 17, 24, 39 } end
        end
        if inCube(x, y) then
            if y <= 32 - math.abs(x - 32) * SLOPE then return { 246, 241, 231 } end
            return if x >= 32 then { 242, 55, 161 } else { 44, 64, 167 }
        end
        return if inCube(x - 3, y - 3) then { 44, 64, 167 } else nil
    end
    local LOGO = 48
    local logo = draw(LOGO, function(px, py)
        local r, g, b, n = 0, 0, 0, 0
        for sy = 0, 2 do
            for sx = 0, 2 do
                local c = cubeColor((px + (sx + 0.5) / 3) * 64 / LOGO, (py + (sy + 0.5) / 3) * 64 / LOGO)
                if c then
                    r += c[1]
                    g += c[2]
                    b += c[3]
                    n += 1
                end
            end
        end
        if n == 0 then return 0, 0, 0, 0 end
        return math.round(r / n), math.round(g / n), math.round(b / n), math.round(n * 255 / 9)
    end)
    local dots = draw(14, function(x, y)
        local distance = math.sqrt((x - 6.5) ^ 2 + (y - 6.5) ^ 2)
        return 255, 255, 255, math.round(math.clamp((1.3 - distance) / 0.3, 0, 1) * 255)
    end)

    local function newImage(parent: Instance, source: any, size: UDim2): ImageLabel
        local image = Instance.new("ImageLabel")
        image.BackgroundTransparency = 1
        image.Size = size
        if source then (image :: any).ImageContent = (Content :: any).fromObject(source) end
        image.Parent = parent
        return image
    end
    function ui.newLogo(parent: Instance, size: number): ImageLabel
        return newImage(parent, logo, UDim2.fromOffset(size, size))
    end
    -- The dots fade in down the sheet, clear to 36% of its height.
    function ui.dotScreen(parent: Instance, corner: string)
        if not dots then return end
        local image = newImage(parent, dots, UDim2.fromScale(1, 1))
        image.ScaleType = Enum.ScaleType.Tile
        image.TileSize = UDim2.fromOffset(14, 14)
        image.ZIndex = 0
        newCorner(image, corner)
        paint(image, "ImageColor3", "dots")
        paint(image, "ImageTransparency", "dotsClear")
        local fade = Instance.new("UIGradient")
        fade.Rotation = 90
        fade.Transparency = NumberSequence.new({
            NumberSequenceKeypoint.new(0, 1),
            NumberSequenceKeypoint.new(0.36, 1),
            NumberSequenceKeypoint.new(1, 0),
        })
        fade.Parent = image
    end
end

-- -- The island: a clear button takes the presses and drags, around a CanvasGroup
-- that draws the pill, so the working line is cut to its round ends --
do
    local island = Instance.new("TextButton")
    island.Name = "Island"
    island.AutoButtonColor = false
    island.Text = ""
    island.BackgroundTransparency = 1
    island.AnchorPoint = Vector2.new(0.5, 0)
    island.Size = UDim2.fromOffset(IW, IH)
    island.ZIndex = 5
    ui.island = island
    ui.islandScale = Instance.new("UIScale")
    ui.islandScale.Parent = island

    local sheet = Instance.new("CanvasGroup")
    sheet.Size = UDim2.fromScale(1, 1)
    sheet.BorderSizePixel = 0
    newCorner(sheet, IH / 2)
    paint(sheet, "BackgroundColor3", "sheet")
    ui.islandStroke = newStroke(sheet, "edge")
    sheet.Parent = island

    ui.newLogo(sheet, 30).Position = UDim2.fromOffset(12, 9)
    ui.islandDot = newDot(sheet)
    ui.islandDot.Position = UDim2.fromOffset(52, 19)
    ui.islandLine = newLabel(sheet, 14, FONT.bold)
    ui.islandLine.Position = UDim2.fromOffset(72, 0)
    ui.islandLine.Size = UDim2.fromOffset(IW - 72 - 44, IH)
    paint(ui.islandLine, "TextColor3", "text")

    -- The chevron is two short bars; each turns, since a Frame's Rotation doesn't
    -- turn its children.
    ui.chevron = {}
    for _, side in { -1, 1 } do
        local bar = newFrame(sheet, UDim2.fromOffset(8, 2))
        bar.AnchorPoint = Vector2.new(0.5, 0.5)
        bar.Position = UDim2.new(1, -26 + side * 2.6, 0.5, 0)
        bar.BackgroundTransparency = 0
        newCorner(bar, 1)
        paint(bar, "BackgroundColor3", "sub")
        table.insert(ui.chevron, { bar = bar, side = side })
    end

    ui.islandRunner = newFrame(sheet, UDim2.new(0.35, 0, 0, 3))
    ui.islandRunner.BackgroundTransparency = 0
    ui.islandRunner.Visible = false
    ui.islandRunner.ZIndex = 3
    paint(ui.islandRunner, "BackgroundColor3", "primary")
    island.Parent = panel
end

-- -- The panel: a head that stays and a scrolling part, in a CanvasGroup that it
-- grows, shrinks and fades with --
local content = Instance.new("ScrollingFrame")
do
    local clip = Instance.new("CanvasGroup")
    clip.Name = "PanelClip"
    clip.BackgroundTransparency = 1
    clip.Visible = false
    clip.Parent = panel
    ui.clip = clip
    ui.suck = Instance.new("UIScale")
    ui.suck.Parent = clip

    local sheet = newFrame(clip, UDim2.fromOffset(PW, 0))
    sheet.BackgroundTransparency = 0
    sheet.Active = true -- presses on the panel don't reach the viewport
    newCorner(sheet, "panelCorner")
    newStroke(sheet, "edge")
    paint(sheet, "BackgroundColor3", "sheet")
    ui.dotScreen(sheet, "panelCorner")
    ui.sheet = sheet

    local head = newFrame(sheet, UDim2.new(1, -2 * PAD, 0, HEAD))
    head.Position = UDim2.fromOffset(PAD, PAD)
    ui.newLogo(head, 28).Position = UDim2.fromOffset(0, 3)
    local title = newLabel(head, 17, FONT.bold)
    title.Position = UDim2.fromOffset(36, 0)
    title.Size = UDim2.new(1, -36 - 96, 1, 0)
    title.Text = "Gaxia RBX Tools"
    paint(title, "TextColor3", "heading")
    pauseButton = newPill(head, "Pause", true)
    pauseButton.AnchorPoint = Vector2.new(1, 0.5)
    pauseButton.Position = UDim2.fromScale(1, 0.5)

    content.BackgroundTransparency = 1
    content.BorderSizePixel = 0
    content.Position = UDim2.fromOffset(PAD - BLEED, PAD + HEAD + GAP - BLEED)
    content.ScrollBarThickness = 4
    content.ScrollingDirection = Enum.ScrollingDirection.Y
    content.CanvasSize = UDim2.new()
    content.Parent = sheet
    paint(content, "ScrollBarImageColor3", "edge")
    newPadding(content, BLEED, BAR, BLEED, BLEED)
    ui.contentList = newList(content, GAP)
end

-- -- Where the island and the panel sit, and how the panel moves --
do
    local TOP = 16 -- the island's gap from the viewport's top
    local SCROLL_MAX = 520 -- the most the panel's scrolling part takes
    local SUCKED = 0.12 -- the panel's scale inside the island
    local moves: { Tween } = {} -- the panel's way into or out of the island, while it plays
    local rest = UDim2.new() -- where the open panel sits
    local spot: { x: number, y: number }? = nil -- fractions of the viewport; nil until it is dragged
    local okSpot, saved = pcall(function() return plugin:GetSetting("GaxiaRbxTools_IslandSpot") end)
    if okSpot and type(saved) == "table" and type(saved.x) == "number" and type(saved.y) == "number" then
        spot = { x = saved.x, y = saved.y }
    end

    -- The island's centre x and top y, kept on screen. Unmoved, it sits at the top
    -- centre, or under Gaxia Crew's island when that plugin is there too.
    local function islandSpot(): (number, number)
        local view = panel.AbsoluteSize
        local x, y = view.X / 2, TOP
        if spot then
            x, y = spot.x * view.X, spot.y * view.Y
        elseif game:GetService("CoreGui"):FindFirstChild("GaxiaCrewIsland") then
            y = TOP + IH + 12
        end
        local half = IW / 2 + 8
        return math.clamp(x, half, math.max(half, view.X - half)), math.clamp(y, 8, math.max(8, view.Y - IH - 8))
    end

    local function opensDown(): boolean
        local _, y = islandSpot()
        return y + IH / 2 <= panel.AbsoluteSize.Y / 2
    end

    -- The chevron points the way the panel will move.
    local function pointChevron(seconds: number)
        local turn = if ui.open == opensDown() then 45 else -45
        for _, part in ui.chevron do
            tween(part.bar, seconds, Enum.EasingStyle.Quint, Enum.EasingDirection.Out, { Rotation = part.side * turn })
        end
    end

    local function fit()
        local view = panel.AbsoluteSize
        if view.X < 1 or view.Y < 1 then return end -- the viewport isn't shown
        local x, y = islandSpot()
        ui.island.Position = UDim2.fromOffset(x, y)
        if #moves > 0 then return end -- sizes are scaled while it moves; it fits again at the end
        local down = opensDown()
        local chrome = 2 * PAD + HEAD + GAP
        local room = (if down then view.Y - (y + IH + 12) else y - 12) - 16 - chrome
        local wanted = ui.contentList.AbsoluteContentSize.Y
        local height = math.max(math.min(wanted, room, SCROLL_MAX), 60)
        content.Size = UDim2.fromOffset(INNER + BLEED + BAR, height + 2 * BLEED)
        content.CanvasSize = UDim2.fromOffset(0, wanted + 2 * BLEED)
        ui.sheet.Size = UDim2.fromOffset(PW, chrome + height)
        ui.sheet.Position = UDim2.fromOffset(4, 4)
        -- The frame hangs from its side by the island, so it grows from that side.
        local half = PW / 2 + 12
        ui.clip.AnchorPoint = Vector2.new(0.5, if down then 0 else 1)
        ui.clip.Size = UDim2.fromOffset(PW + 8, chrome + height + 8)
        rest = UDim2.fromOffset(math.clamp(x, half, math.max(half, view.X - half)), if down then y + IH + 8 else y - 8)
        ui.clip.Position = rest
        ui.clip.Visible = ui.open
        pointChevron(0)
    end

    -- Opening, the panel grows out of the island's middle and settles; closing, it
    -- shrinks back into it.
    local function setOpen(open: boolean)
        for _, move in moves do move:Cancel() end
        table.clear(moves)
        ui.suck.Scale = 1
        ui.clip.GroupTransparency = 0
        ui.open = open
        if open then -- fresh sessions and companion state as soon as the panel opens
            sessionsDueAt = 0
            ui.companionDueAt = 0
        end
        fit()
        local okMotion, reduced = pcall(function() return game:GetService("GuiService").ReducedMotionEnabled end)
        if okMotion and reduced then return end
        local x, y = islandSpot()
        local inside = UDim2.fromOffset(x, y + IH / 2)
        ui.clip.Visible = true
        local last: Tween
        if open then
            ui.clip.Position = inside
            ui.clip.GroupTransparency = 1
            ui.suck.Scale = SUCKED
            table.insert(moves, tween(ui.clip, 0.36, Enum.EasingStyle.Quint, Enum.EasingDirection.Out, { Position = rest }))
            table.insert(moves, tween(ui.clip, 0.2, Enum.EasingStyle.Quad, Enum.EasingDirection.Out, { GroupTransparency = 0 }))
            last = tween(ui.suck, 0.42, Enum.EasingStyle.Back, Enum.EasingDirection.Out, { Scale = 1 })
        else
            table.insert(moves, tween(ui.clip, 0.26, Enum.EasingStyle.Quint, Enum.EasingDirection.In, { Position = inside }))
            table.insert(moves, tween(ui.clip, 0.26, Enum.EasingStyle.Quint, Enum.EasingDirection.In, { GroupTransparency = 1 }))
            last = tween(ui.suck, 0.26, Enum.EasingStyle.Quint, Enum.EasingDirection.In, { Scale = SUCKED })
        end
        table.insert(moves, last)
        last.Completed:Connect(function(state: Enum.PlaybackState)
            if state ~= Enum.PlaybackState.Completed then return end
            table.clear(moves)
            ui.clip.Visible = ui.open
            ui.suck.Scale = 1
            ui.clip.GroupTransparency = 0
            content.CanvasPosition = Vector2.zero -- the changing scale scrolls it
            fit()
        end)
        pointChevron(0.22)
    end

    -- A press that moves drags the island; one that doesn't opens or closes the
    -- panel. While pressed, a sheet over the viewport follows the mouse, so a fast
    -- drag can't leave the island behind.
    ui.island.InputBegan:Connect(function(input: InputObject)
        if input.UserInputType ~= Enum.UserInputType.MouseButton1 then return end
        local from = Vector2.new(input.Position.X, input.Position.Y)
        local startX, startY = islandSpot()
        local moved = false
        local drag = Instance.new("TextButton")
        drag.Name = "DragSheet"
        drag.Text = ""
        drag.AutoButtonColor = false
        drag.BackgroundTransparency = 1
        drag.Size = UDim2.fromScale(1, 1)
        drag.ZIndex = 50
        drag.Parent = panel
        drag.MouseMoved:Connect(function(x: number, y: number)
            local by = Vector2.new(x, y) - from
            if not moved and by.Magnitude < 4 then return end
            moved = true
            local view = panel.AbsoluteSize
            spot = { x = (startX + by.X) / view.X, y = (startY + by.Y) / view.Y }
            fit()
        end)
        drag.MouseButton1Up:Connect(function()
            drag:Destroy()
            if not moved then
                setOpen(not ui.open)
                return
            end
            local view = panel.AbsoluteSize
            local x, y = islandSpot()
            spot = { x = x / view.X, y = y / view.Y }
            pcall(function() plugin:SetSetting("GaxiaRbxTools_IslandSpot", spot) end)
        end)
    end)
    ui.island.MouseEnter:Connect(function()
        tween(ui.islandScale, 0.15, Enum.EasingStyle.Quint, Enum.EasingDirection.Out, { Scale = 1.03 })
    end)
    ui.island.MouseLeave:Connect(function()
        tween(ui.islandScale, 0.15, Enum.EasingStyle.Quint, Enum.EasingDirection.Out, { Scale = 1 })
    end)

    panel:GetPropertyChangedSignal("AbsoluteSize"):Connect(fit)
    ui.contentList:GetPropertyChangedSignal("AbsoluteContentSize"):Connect(fit)
    ui.fit = fit
    fit()
end

-- -- What the panel shows, top to bottom --
do
-- The connections card: this window, the version, and a row per server.
do
    local card = newFrame(content, UDim2.fromScale(1, 0))
    card.LayoutOrder = 1
    card.AutomaticSize = Enum.AutomaticSize.Y
    card.BackgroundTransparency = 0
    newCorner(card, "cardCorner")
    newStroke(card, "edge")
    paint(card, "BackgroundColor3", "card")
    newPadding(card, 14, 16, 14, 16)
    newList(card, 12)
    ui.card = card

    local line = newFrame(card, UDim2.new(1, 0, 0, 18))
    line.LayoutOrder = 1
    ui.window = newLabel(line, 14, FONT.bold)
    ui.window.Size = UDim2.new(1, -64, 1, 0)
    paint(ui.window, "TextColor3", "text")
    local version = newLabel(line, 12, FONT.mono)
    version.AnchorPoint = Vector2.new(1, 0)
    version.Position = UDim2.fromScale(1, 0)
    version.Size = UDim2.new(0, 60, 1, 0)
    version.TextXAlignment = Enum.TextXAlignment.Right
    version.Text = `v{PLUGIN_VERSION}`
    paint(version, "TextColor3", "dim")

    -- A server: its dot and name, what it is doing under them, and (cloud) its button.
    ui.links = {}
    for order, link in { LINKS.here, LINKS.cloud } do
        local row = newFrame(card, UDim2.fromScale(1, 0))
        row.LayoutOrder = 1 + order
        row.AutomaticSize = Enum.AutomaticSize.Y
        local dot = newDot(row)
        dot.Position = UDim2.fromOffset(0, 4)
        local room = INNER - 32 - 18 - (if link == LINKS.cloud then 100 else 0)
        local name = newLabel(row, 13, FONT.bold)
        name.Position = UDim2.fromOffset(18, 0)
        name.Size = UDim2.fromOffset(room, 18)
        name.Text = link.name
        paint(name, "TextColor3", "text")
        local detail = newLabel(row, 12, FONT.body)
        detail.Position = UDim2.fromOffset(18, 19)
        detail.Size = UDim2.fromOffset(room, 0)
        detail.AutomaticSize = Enum.AutomaticSize.Y
        detail.TextWrapped = true
        detail.TextTruncate = Enum.TextTruncate.None
        table.insert(ui.links, { link = link, dot = dot, detail = detail, row = row })
    end
end

-- A section heading: its sticker on the left of the returned row.
local function sectionHead(order: number, text: string): Frame
    local row = newFrame(content, UDim2.new(1, 0, 0, 24))
    row.LayoutOrder = order
    local sticker = newSticker(row, text)
    sticker.AnchorPoint = Vector2.new(0, 1)
    sticker.Position = UDim2.fromScale(0, 1)
    return row
end

local function note(order: number): TextLabel
    local label = newLabel(content, 13, FONT.body)
    label.LayoutOrder = order
    label.Size = UDim2.fromScale(1, 0)
    label.AutomaticSize = Enum.AutomaticSize.Y
    label.TextWrapped = true
    label.TextTruncate = Enum.TextTruncate.None
    paint(label, "TextColor3", "dim")
    return label
end

-- NOW: the command running, how long it has run and who sent it. The card stays
-- when idle: commands come several times a second, and the lists under it would jump.
do
    sectionHead(2, "NOW")
    local card, holder = newShadowCard(content, 64)
    holder.LayoutOrder = 3
    ui.nowRunner = newFrame(card, UDim2.new(0.38, 0, 0, 3))
    ui.nowRunner.BackgroundTransparency = 0
    ui.nowRunner.Visible = false
    paint(ui.nowRunner, "BackgroundColor3", "primary")
    ui.nowTool = newLabel(card, 14, FONT.bold)
    ui.nowTool.Position = UDim2.fromOffset(16, 13)
    ui.nowTool.Size = UDim2.new(1, -32 - 72, 0, 18)
    ui.nowTime = newLabel(card, 13, FONT.mono)
    ui.nowTime.AnchorPoint = Vector2.new(1, 0)
    ui.nowTime.Position = UDim2.new(1, -16, 0, 13)
    ui.nowTime.Size = UDim2.fromOffset(72, 18)
    ui.nowTime.TextXAlignment = Enum.TextXAlignment.Right
    paint(ui.nowTime, "TextColor3", "text")
    ui.nowWho = newLabel(card, 13, FONT.body)
    ui.nowWho.Position = UDim2.fromOffset(16, 34)
    ui.nowWho.Size = UDim2.new(1, -32, 0, 18)
    paint(ui.nowWho, "TextColor3", "dim")
end

-- SESSIONS and ACTIVITY.
do
    ui.sessionsCount = newLabel(sectionHead(4, "SESSIONS"), 12, FONT.mono)
    ui.sessionsCount.AnchorPoint = Vector2.new(1, 1)
    ui.sessionsCount.Position = UDim2.fromScale(1, 1)
    ui.sessionsCount.Size = UDim2.fromOffset(60, 20)
    ui.sessionsCount.TextXAlignment = Enum.TextXAlignment.Right
    paint(ui.sessionsCount, "TextColor3", "dim")
    ui.sessionsHint = note(5)
    ui.sessionsHint.Text = "No session is connected to this window."
    ui.sessionsList = newFrame(content, UDim2.fromScale(1, 0))
    ui.sessionsList.AutomaticSize = Enum.AutomaticSize.Y
    ui.sessionsList.LayoutOrder = 6
    newList(ui.sessionsList, GAP)
    -- The sessions that aren't connected here are folded behind this button.
    ui.others = newPill(ui.sessionsList, "")
    ui.others.LayoutOrder = 0 -- after the connected rows (below 0), before the others
    ui.others.Visible = false
    ui.others.Size = UDim2.fromOffset(0, 28)
    ui.others.TextSize = 12
    ui.others.Activated:Connect(function()
        ui.othersOpen = not ui.othersOpen
        ui.foldSessions()
    end)
    ui.sessionsEmpty = note(7)

    ui.clear = Instance.new("TextButton")
    ui.clear.AnchorPoint = Vector2.new(1, 1)
    ui.clear.Position = UDim2.fromScale(1, 1)
    ui.clear.Size = UDim2.fromOffset(44, 20)
    ui.clear.BackgroundTransparency = 1
    ui.clear.FontFace = FONT.bold
    ui.clear.TextSize = 12
    ui.clear.TextXAlignment = Enum.TextXAlignment.Right
    ui.clear.Text = "Clear"
    ui.clear.Parent = sectionHead(8, "ACTIVITY")
    paint(ui.clear, "TextColor3", "mark")
    ui.clear.Activated:Connect(function()
        table.clear(activity)
        activityVersion += 1
    end)
    ui.activityList = newFrame(content, UDim2.fromScale(1, 0))
    ui.activityList.AutomaticSize = Enum.AutomaticSize.Y
    ui.activityList.LayoutOrder = 9
    newList(ui.activityList, 8)
    ui.activityEmpty = note(10)
    ui.activityEmpty.Text = "Commands from your AI client show up here."
end
end

-- -- The state, on the island and in the connections card --
-- Set by fetchSessions: true when the server answered that it has no session
-- list (an inline, single-session server). Read by renderStatus.
local sessionsShown = { inline = false }

local renderStatus: () -> ()
local renderRunning: () -> ()
do
-- The words and hue of each state; `line` is the island's, when it differs.
local STATES: { [string]: { text: string, hue: string, line: string? } } = {
    connected = { text = "Connected", hue = "green" },
    connecting = { text = "Connecting", hue = "amber" },
    waiting = { text = "Waiting", hue = "amber", line = "Waiting for an AI client" },
    disconnected = { text = "Offline", hue = "red" },
    stopped = { text = "Paused", hue = "dim" },
}
local idleLine = ""
local working = false
local runTweens: { Tween } = {}

-- The Cloud row, fed by the companion (the program on this PC that links it with
-- the cloud). `reply` is a GET /studio/companion answer, nil when no broker
-- answers, or { older = true } when the one on the port is an older local server
-- without the route (404): the companion can't hold the port. `direct`: a pairing of
-- this plugin with the cloud made before the companion is still saved; with no
-- companion running it shows as before, with Disconnect. `form`: the pairing
-- form shows the reply's code and link.
local function companionRow(reply: any?, direct: boolean): { hue: string, detail: string, action: string?, form: boolean }
    local state = if type(reply) == "table" and reply.running == true then reply.state else nil
    -- the default is buildCloudPairing's OUR_SERVER, repeated so this stays self-contained (tested on its own)
    local server = if state and type(reply.server) == "string" then reply.server else "https://rbx.gaxia-studio.com"
    local host = string.match(server, "^%a[%w+.-]*://([^/?#]+)") or string.match(server, "^([^/?#]+)") or server
    local message = if state and type(reply.message) == "string" and reply.message ~= "" then reply.message else nil
    if state == "unpaired" then
        return { hue = "dim", detail = message or "Not connected", action = "Connect", form = false }
    elseif state == "pairing" then
        return { hue = "amber", detail = "Waiting for you to enter the code", action = "Cancel", form = true }
    elseif state == "revoked" then
        return { hue = "red", detail = "This PC was disconnected on the website.", action = "Pair again", form = false }
    elseif message then -- a Disconnect that failed
        return { hue = "amber", detail = message, action = "Disconnect", form = false }
    elseif state == "connecting" then
        return { hue = "amber", detail = "Connecting", action = "Disconnect", form = false }
    elseif state == "offline" then
        return { hue = "amber", detail = `No connection to {host}. Trying again.`, action = "Disconnect", form = false }
    elseif state == "connected" then
        return { hue = "green", detail = `Connected \u{B7} {host}`, action = "Disconnect", form = false }
    end
    local detail = if type(reply) == "table" and reply.older == true
        then "The companion isn't reachable: an older local server holds the port. Close or update the older Claude Code sessions."
        else "The companion isn't reachable on this PC. To install it, run the setup skill's companion step (/gaxia-rbx-tools:setup)."
    return { hue = "dim", detail = detail, action = if direct then "Disconnect" else nil, form = false }
end

function renderStatus()
    local state = STATES[statusState] or STATES.waiting
    local reply = ui.companionReply
    local companionRunning = type(reply) == "table" and reply.running == true
    local companionUp = companionRunning and reply.state == "connected"
    -- a direct pairing from before shows as it did while no companion runs
    local direct = LINKS.cloud.server ~= nil and not companionRunning
    local cloudRow = companionRow(reply, LINKS.cloud.server ~= nil)
    ui.islandDot.BackgroundColor3 = palette[state.hue]
    idleLine = state.line or state.text
    if statusState == "connected" and (LINKS.cloud.server or companionUp) then
        local names = {}
        if LINKS.here.state == "connected" then table.insert(names, LINKS.here.name) end
        if companionUp or (LINKS.cloud.server and LINKS.cloud.state == "connected") then table.insert(names, LINKS.cloud.name) end
        idleLine = `Connected \u{B7} {table.concat(names, " + ")}`
    end
    ui.islandStroke.Color = if working then palette.primary else palette.edge
    pauseButton.Text = if running then "Pause" else "Resume"
    ui.window.Text = studioLabel

    for _, part in ui.links do
        local link: Link = part.link
        local server = link.server
        local own = STATES[if running then link.state else "stopped"]
        local hue = if server then own.hue else "dim"
        local text = if not server then "Not connected"
            elseif not running then "Paused. AI clients can't use this window."
            elseif link.state == "connected" then `Connected \u{B7} {if link == LINKS.here and sessionsShown.inline then "single-session server" else string.gsub(server.url, "^https?://", "")}`
            else link.reason or own.text
        if link == LINKS.cloud and not direct then
            hue, text = cloudRow.hue, cloudRow.detail
            if not running then hue, text = "dim", "Paused. AI clients can't use this window." end
        end
        part.dot.BackgroundColor3 = palette[hue]
        part.detail.TextColor3 = if hue == "red" then palette.red else palette.dim
        part.detail.Text = text
    end
    ui.renderCloud(cloudRow)
end

-- The running command; called every panel tick so the time keeps moving. A
-- command started before Pause still runs to the end, so it shows as finishing.
function renderRunning()
    local current = runningCommand
    local show = current ~= nil
    if show ~= working then
        working = show
        for _, move in runTweens do move:Cancel() end
        table.clear(runTweens)
        ui.islandRunner.Visible = show
        ui.nowRunner.Visible = show
        ui.islandStroke.Color = if show then palette.primary else palette.edge
        if show then
            ui.islandRunner.Position = UDim2.new(-0.35, 0, 1, -3)
            ui.nowRunner.Position = UDim2.fromScale(-0.38, 0)
            for runner, goal in { [ui.islandRunner] = UDim2.new(1, 0, 1, -3), [ui.nowRunner] = UDim2.fromScale(1, 0) } do
                table.insert(runTweens, tween(runner, 1.3, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, { Position = goal }, -1))
            end
        end
    end
    ui.nowTool.TextColor3 = if show then palette.text else palette.dim
    if current then
        local seconds = os.clock() - current.startedAt
        ui.islandLine.Text = `Working \u{B7} {current.tool}`
        ui.nowTool.Text = current.tool
        ui.nowWho.Text = if not running then "Finishing, then paused" else current.who or "AI client"
        ui.nowTime.Text = if seconds < 60 then string.format("%.1f s", seconds)
            else `{math.floor(seconds / 60)}m {math.floor(seconds % 60)}s`
    else
        ui.islandLine.Text = idleLine
        ui.nowTool.Text = "Idle"
        ui.nowWho.Text = "No command is running."
        ui.nowTime.Text = ""
    end
end
end

-- -- AI sessions --
-- One row per session; the ones connected to this window come first.
type SessionRow = {
    id: string,
    name: string,
    path: string?,
    button: TextButton,
    corner: UICorner,
    stroke: UIStroke,
    dot: Frame,
    nameLabel: TextLabel,
    pathLabel: TextLabel,
    chip: TextLabel,
    chipStroke: UIStroke,
    active: boolean,
    inUse: boolean,
    hovered: boolean,
}

local sessionRows: { [string]: SessionRow } = {}
local pairedSessionId: string? = nil
-- The row waiting on a POST /studio/pair. `settledAt` is the os.clock() time the
-- POST returned; the first session list asked for after that clears it.
local pending: { id: string, settledAt: number? }? = nil

local function paintSessionRow(row: SessionRow)
    local CHIP = 100 -- the width of the row's action, whatever it says
    local waiting = pending ~= nil and pending.id == row.id
    local text, color, outline = "Connect", palette.text, if row.hovered then palette.primary else palette.edge
    if row.active then
        if waiting then
            text, color = "Leaving...", palette.dim
        elseif row.hovered then
            text, color, outline = "Disconnect", palette.red, palette.red
        else
            text, color, outline = "This window", palette.mark, palette.mark
        end
    elseif waiting then
        text, color, outline = "Connecting...", palette.amberText, palette.amber
    elseif row.inUse then
        text = "Take over"
    end
    row.chip.Text = text
    row.chip.TextColor3 = color
    row.chip.Size = UDim2.fromOffset(CHIP, 26)
    row.chipStroke.Color = outline

    -- The dot: amber = changing, green = connected here, gray = in another window.
    local dot = if waiting then palette.amber elseif row.active then palette.green elseif row.inUse then palette.dim else nil
    row.dot.Visible = dot ~= nil
    row.dot.BackgroundColor3 = dot or palette.dim
    local left = if dot then 34 else 14
    local room = INNER - left - CHIP - 12 - 10

    row.corner.CornerRadius = palette.rowCorner
    row.button.BackgroundColor3 = if row.hovered then palette.hover else palette.card
    row.stroke.Color = if row.active then palette.mark else palette.line
    row.nameLabel.Text = row.name
    row.nameLabel.TextColor3 = palette.text
    row.nameLabel.Position = UDim2.fromOffset(left, 7)
    row.nameLabel.Size = UDim2.fromOffset(room, 18)
    row.pathLabel.Text = if row.inUse then "In another window" else row.path or "AI session"
    row.pathLabel.TextColor3 = palette.dim
    row.pathLabel.Position = UDim2.fromOffset(left, 26)
    row.pathLabel.Size = UDim2.fromOffset(room, 16)
end

-- POST /studio/pair connects the row's session to this window (beside the ones
-- already connected), or with `leave` disconnects it.
local function pairTo(row: SessionRow, leave: boolean)
    pending = { id = row.id }
    paintSessionRow(row)
    local mine = pending
    task.spawn(function()
        local payload = HttpService:JSONEncode({ session_id = row.id, leave = if leave then true else nil })
        pcall(function()
            HttpService:PostAsync(SERVER_URL .. "/studio/pair", payload, Enum.HttpContentType.ApplicationJson, false, requestHeaders(AUTH_TOKEN))
        end)
        if pending == mine and mine then mine.settledAt = os.clock() end
        sessionsDueAt = 0 -- show the new pairing on the next panel tick
    end)
end

-- A session's row. Not painted through paint(): rows go away with their session,
-- and paintSessionRow colors them again on a theme change.
local function sessionRow(id: string): SessionRow
    local existing = sessionRows[id]
    if existing then return existing end
    local function round(parent: Instance): (UICorner, UIStroke)
        local corner = Instance.new("UICorner")
        corner.CornerRadius = UDim.new(0.5, 0)
        corner.Parent = parent
        local stroke = Instance.new("UIStroke")
        stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
        stroke.Thickness = 1.5
        stroke.Parent = parent
        return corner, stroke
    end
    local button = Instance.new("TextButton")
    button.AutoButtonColor = false
    button.BorderSizePixel = 0
    button.Text = ""
    button.Size = UDim2.new(1, 0, 0, 50)
    local corner, stroke = round(button)
    local dot = newFrame(button, UDim2.fromOffset(10, 10))
    dot.Position = UDim2.fromOffset(14, 20)
    dot.BackgroundTransparency = 0
    local _, dotStroke = round(dot)
    dotStroke:Destroy()
    local chip = newLabel(button, 12, FONT.bold)
    chip.AnchorPoint = Vector2.new(1, 0.5)
    chip.Position = UDim2.new(1, -12, 0.5, 0)
    chip.TextXAlignment = Enum.TextXAlignment.Center
    chip.TextTruncate = Enum.TextTruncate.None
    local _, chipStroke = round(chip)
    local row: SessionRow = {
        id = id,
        name = id,
        path = nil,
        button = button,
        corner = corner,
        stroke = stroke,
        dot = dot,
        nameLabel = newLabel(button, 14, FONT.bold),
        pathLabel = newLabel(button, 12, FONT.body),
        chip = chip,
        chipStroke = chipStroke,
        active = false,
        inUse = false,
        hovered = false,
    }
    button.MouseEnter:Connect(function()
        row.hovered = true
        paintSessionRow(row)
    end)
    button.MouseLeave:Connect(function()
        row.hovered = false
        paintSessionRow(row)
    end)
    button.Activated:Connect(function()
        if pending then return end -- one pairing change at a time
        pairTo(row, row.active)
    end)
    button.Parent = ui.sessionsList
    sessionRows[id] = row
    return row
end

-- Session labels default to the MCP server's working directory: show the
-- folder name, with the full path beside or under it.
local function sessionName(label: string): (string, string?)
    local separators = "/" .. string.char(92)
    -- Only a full path is split: a session's title may hold a slash too.
    local first = string.sub(label, 1, 1)
    if first ~= "/" and first ~= string.char(92) and string.match(label, "^%a:[" .. separators .. "]") == nil then
        return label, nil
    end
    local base = string.match(label, "([^" .. separators .. "]+)[" .. separators .. "]*$")
    if base and base ~= label then return base, label end
    return label, nil
end

-- Connected rows (and one that is connecting) always show; the others only while
-- the list is unfolded.
function ui.foldSessions()
    local others = 0
    for _, row in sessionRows do
        local keep = row.active or (pending ~= nil and pending.id == row.id)
        if not keep then others += 1 end
        row.button.Visible = keep or ui.othersOpen == true
    end
    ui.others.Visible = others > 0
    ui.others.Text = if ui.othersOpen then "Hide other sessions"
        else `Show {others} other session{if others == 1 then "" else "s"}`
end

-- `data` is a GET /studio/sessions reply, or nil while not connected (or from
-- an inline server). `askedAt` is when it was requested, for `pending`.
local function renderSessions(data: any?, askedAt: number?)
    -- Settled by a list asked for after the POST returned, or dropped when there
    -- is no list (not connected) to settle it.
    local settledAt = pending and pending.settledAt
    if pending and (data == nil or (settledAt and askedAt and askedAt >= settledAt)) then
        pending = nil
    end
    local sessions = if data then data.sessions or {} else {}
    pairedSessionId = if data and data.you then data.you.paired_session_id else nil
    -- Sessions working in this window beside its owner (Shared Studio): a
    -- session's role, or the reply's members list (ids or { session_id }).
    local members: { [string]: boolean } = {}
    if data and type(data.members) == "table" then
        for _, m in data.members do
            members[tostring(if type(m) == "table" then m.session_id else m)] = true
        end
    end
    local seen: { [string]: boolean } = {}
    local anyActive = false
    for i, session in sessions do
        local id = tostring(session.session_id)
        seen[id] = true
        local row = sessionRow(id)
        local name, path = sessionName(tostring(session.label or id))
        row.name = if session.tag then `{name} #{session.tag}` else name
        row.path = path or (if type(session.cwd) == "string" and session.cwd ~= "" then session.cwd else nil)
        row.active = pairedSessionId == id or session.role ~= nil or members[id] == true
        row.inUse = not row.active and session.paired_studio_id ~= nil
        anyActive = anyActive or row.active
        row.button.LayoutOrder = if row.active then i - 1000 else i -- connected first
        paintSessionRow(row)
    end
    for id, row in sessionRows do
        if not seen[id] then
            row.button:Destroy()
            sessionRows[id] = nil
        end
    end
    ui.foldSessions()
    ui.sessionsCount.Text = if #sessions > 0 then tostring(#sessions) else ""
    ui.sessionsHint.Visible = #sessions > 0 and not anyActive
    ui.sessionsEmpty.Visible = #sessions == 0
    ui.sessionsEmpty.Text = if not running then "Paused. Resume to see AI sessions."
        elseif LINKS.here.state ~= "connected" then "AI sessions on this PC show up once an MCP server is running."
        elseif data == nil then "This MCP server runs in single-session (inline) mode, so there are no sessions to pick."
        else "No AI clients yet. Open one that has gaxia-rbx-tools and it shows up here."
end

local function fetchSessions()
    local askedAt = os.clock()
    local ok, response = pcall(function()
        return HttpService:GetAsync(SERVER_URL .. "/studio/sessions", true, requestHeaders(AUTH_TOKEN))
    end)
    local decoded
    if ok and response and response ~= "" then
        pcall(function() decoded = HttpService:JSONDecode(response) end)
    end
    local inline = not ok and string.find(tostring(response), "404", 1, true) ~= nil
    if type(decoded) == "table" and decoded.ok then
        renderSessions(decoded, askedAt)
    elseif inline then
        renderSessions(nil) -- an inline-mode server has no session list
    end
    if inline ~= sessionsShown.inline then
        sessionsShown.inline = inline
        statusVersion += 1
    end
end

-- -- Activity --
type ActivityRow = {
    frame: Frame,
    mark: Frame,
    title: TextLabel,
    time: TextLabel,
    card: Frame,
    errText: TextBox,
    toggle: TextButton,
    entry: any,
}

local activityRows: { ActivityRow } = {}

local function activityRow(index: number): ActivityRow
    local existing = activityRows[index]
    if existing then return existing end
    local frame = newFrame(nil, UDim2.fromScale(1, 0))
    frame.AutomaticSize = Enum.AutomaticSize.Y
    frame.LayoutOrder = index
    newList(frame, 6)
    local line = newFrame(frame, UDim2.new(1, 0, 0, 20))

    -- A small square, red when the command failed.
    local mark = newFrame(line, UDim2.fromOffset(6, 6))
    mark.AnchorPoint = Vector2.new(0, 0.5)
    mark.Position = UDim2.fromScale(0, 0.5)
    mark.BackgroundTransparency = 0
    newCorner(mark, 1)
    local title = newLabel(line, 13, FONT.bold)
    title.Position = UDim2.fromOffset(16, 0)
    title.Size = UDim2.new(1, -16 - 72, 1, 0)
    title.RichText = true
    local time = newLabel(line, 12, FONT.mono)
    time.AnchorPoint = Vector2.new(1, 0)
    time.Position = UDim2.fromScale(1, 0)
    time.Size = UDim2.new(0, 66, 1, 0)
    time.TextXAlignment = Enum.TextXAlignment.Right
    paint(time, "TextColor3", "dim")

    -- The error card; the text can be selected and copied.
    local card = newFrame(frame, UDim2.fromScale(1, 0))
    card.AutomaticSize = Enum.AutomaticSize.Y
    card.LayoutOrder = 1
    card.BackgroundTransparency = 0
    newCorner(card, "rowCorner")
    newStroke(card, "red")
    paint(card, "BackgroundColor3", "card")
    newPadding(card, 10, 12, 10, 12)
    newList(card, 4)
    local errText = Instance.new("TextBox")
    errText.BackgroundTransparency = 1
    errText.BorderSizePixel = 0
    errText.TextEditable = false
    errText.ClearTextOnFocus = false
    errText.FontFace = FONT.body
    errText.TextSize = 12
    errText.TextWrapped = true
    errText.TextXAlignment = Enum.TextXAlignment.Left
    errText.TextYAlignment = Enum.TextYAlignment.Top
    errText.Size = UDim2.fromScale(1, 0)
    errText.Parent = card
    paint(errText, "TextColor3", "text")
    local toggle = Instance.new("TextButton")
    toggle.LayoutOrder = 1
    toggle.BackgroundTransparency = 1
    toggle.FontFace = FONT.bold
    toggle.TextSize = 12
    toggle.Size = UDim2.fromOffset(0, 18)
    toggle.AutomaticSize = Enum.AutomaticSize.X
    toggle.Parent = card
    paint(toggle, "TextColor3", "mark")

    frame.Parent = ui.activityList
    local row: ActivityRow = {
        frame = frame, mark = mark, title = title, time = time, card = card,
        errText = errText, toggle = toggle, entry = nil,
    }
    -- While the user selects an error to copy, the list holds still (see panelLoop).
    errText.Focused:Connect(function() ui.errorFocused = true end)
    errText.FocusLost:Connect(function()
        ui.errorFocused = false
        activityVersion += 1
    end)
    toggle.Activated:Connect(function()
        local entry = row.entry
        if entry then
            entry.expanded = not entry.expanded
            activityVersion += 1
        end
    end)
    activityRows[index] = row
    return row
end

local renderActivity: () -> ()
do
-- RichText helpers: escape the markup characters; wrap text in a color.
local function richEscape(text: string): string
    return (string.gsub(text, "[&<>\"']", {
        ["&"] = "&amp;", ["<"] = "&lt;", [">"] = "&gt;", ['"'] = "&quot;", ["'"] = "&apos;",
    }))
end

local function richColor(text: string, color: Color3): string
    return `<font color="#{color:ToHex()}">{text}</font>`
end

local function formatDuration(seconds: number): string
    if seconds < 1 then return `{math.round(seconds * 1000)} ms` end
    if seconds < 10 then return string.format("%.1f s", seconds) end
    if seconds < 60 then return `{math.floor(seconds)} s` end
    return `{math.floor(seconds / 60)}m {math.floor(seconds % 60)}s`
end

-- Newest first, in a fixed pool of rows: only text, colors and sizes change.
function renderActivity()
    local ERROR_TEXT_LIMIT = 4000 -- characters shown when an error is opened
    local CLAMP_LINES = 3
    local count = #activity
    local textService = game:GetService("TextService")
    -- GetTextSize takes no Font object; Studio draws GothamMedium with Montserrat.
    local lineHeight = textService:GetTextSize("A", 12, Enum.Font.GothamMedium, Vector2.new(1e4, 1e4)).Y
    for index = 1, math.max(count, #activityRows) do
        local entry = activity[count - index + 1]
        if entry then
            local row = activityRow(index)
            row.entry = entry
            row.frame.Visible = true
            local failed = entry.err ~= nil
            row.mark.BackgroundColor3 = if failed then palette.red else palette.mark
            row.title.TextColor3 = palette.text
            -- who sent it ("label #tag"), when a broker session did
            local who = if entry.who then ` \u{B7} {entry.who}` else ""
            row.title.Text = `{richEscape(entry.tool)} {richColor(formatDuration(entry.seconds) .. richEscape(who), palette.dim)}`
            local t = os.date("*t", entry.at)
            row.time.Text = string.format("%02d:%02d:%02d", t.hour, t.min, t.sec)
            row.card.Visible = failed
            if entry.err then
                local err = entry.err
                if #err > ERROR_TEXT_LIMIT then err = string.sub(err, 1, ERROR_TEXT_LIMIT) .. "..." end
                -- measured at a row's width minus the card's padding
                local full = textService:GetTextSize(err, 12, Enum.Font.GothamMedium, Vector2.new(INNER - 24, 1e5)).Y
                local overflows = full > lineHeight * CLAMP_LINES + 1
                local collapsed = overflows and entry.expanded ~= true
                row.errText.Text = err
                row.errText.AutomaticSize = if collapsed then Enum.AutomaticSize.None else Enum.AutomaticSize.Y
                row.errText.Size = UDim2.new(1, 0, 0, if collapsed then lineHeight * CLAMP_LINES else 0)
                row.errText.TextTruncate = if collapsed then Enum.TextTruncate.AtEnd else Enum.TextTruncate.None
                row.toggle.Visible = overflows
                row.toggle.Text = if collapsed then "Show all" else "Show less"
            end
        else
            local row = activityRows[index]
            row.frame.Visible = false
            row.entry = nil
        end
    end
    ui.activityEmpty.Visible = count == 0
    ui.clear.Visible = count > 0
end
end

local function applyTheme()
    readPalette()
    for _, item in themed do
        local target: any = item.instance
        target[item.property] = palette[item.key]
    end
    for _, row in sessionRows do paintSessionRow(row) end
    statusVersion += 1
    activityVersion += 1
end
pcall(function()
    local studio: any = settings().Studio
    studio.ThemeChanged:Connect(applyTheme)
end)

-- Redraws only what changed, and only while the island shows. The closed panel
-- is kept up to date too, so it opens on what is true now; only the session
-- list, which asks the server, waits for the panel to open.
function panelLoop()
    local SESSIONS_POLL_INTERVAL = 1.5
    local COMPANION_POLL_OPEN, COMPANION_POLL_CLOSED = 1.5, 10 -- seconds between GET /studio/companion
    local PANEL_TICK = 0.25
    local shownStatus, shownActivity = -1, -1
    local lastError: string? = nil
    while true do
        if panel.Enabled then
            local ok, err = pcall(function()
                if ui.open and os.clock() >= sessionsDueAt then
                    sessionsDueAt = os.clock() + SESSIONS_POLL_INTERVAL
                    if running and LINKS.here.state == "connected" then fetchSessions() else renderSessions(nil) end
                    statusVersion += 1 -- the window label can change (place renamed or published)
                end
                if os.clock() >= (ui.companionDueAt or 0) then
                    ui.companionDueAt = os.clock() + (if ui.open then COMPANION_POLL_OPEN else COMPANION_POLL_CLOSED)
                    ui.fetchCompanion()
                end
                if statusVersion ~= shownStatus then
                    shownStatus = statusVersion
                    renderStatus()
                    ui.fit() -- Gaxia Crew's island may have come or gone
                end
                renderRunning()
                -- rows shift on every new command, so wait while an error is selected
                if activityVersion ~= shownActivity and not ui.errorFocused then
                    shownActivity = activityVersion
                    renderActivity()
                end
            end)
            if not ok and tostring(err) ~= lastError then
                lastError = tostring(err)
                warn(`[Gaxia RBX Tools] panel: {err}`)
            end
        end
        task.wait(PANEL_TICK)
    end
end

-- -- Pairing the companion, in the connections card. The companion (the program on
-- this PC that links it with the cloud) reports to the local broker; the plugin
-- reads that report (GET /studio/companion) and passes the row's button on (POST
-- /studio/companion: pair, cancel or unpair). Pairing: the cloud hands the companion
-- an 8-letter code and a link; the user signs in on the website with Roblox and
-- enters the code. The plugin makes no direct pairing with the cloud any more; one
-- made before (LINKS.cloud) still works, and its Disconnect is here. In a function
-- of its own for Luau's 200-local limit --
local function buildCloudPairing()
    local form = newFrame(ui.card, UDim2.fromScale(1, 0))
    form.LayoutOrder = 4
    form.AutomaticSize = Enum.AutomaticSize.Y
    form.Visible = false
    newList(form, 12)
    local function box(order: number, editable: boolean): TextBox
        local b = Instance.new("TextBox")
        b.LayoutOrder = order
        b.Size = UDim2.fromScale(1, 0)
        b.AutomaticSize = Enum.AutomaticSize.Y
        b.BorderSizePixel = 0
        b.Text = ""
        b.ClearTextOnFocus = false
        b.TextEditable = editable
        b.TextWrapped = true
        b.TextXAlignment = Enum.TextXAlignment.Left
        b.TextSize = 12
        b.FontFace = FONT.mono
        paint(b, "TextColor3", "text")
        paint(b, "PlaceholderColor3", "dim")
        paint(b, "BackgroundColor3", "sheet")
        newCorner(b, "rowCorner")
        newStroke(b, "edge")
        newPadding(b, 10, 12, 10, 12)
        b.Parent = form
        return b
    end
    local urlBox = box(1, true)
    -- Filled in with the last server paired, else ours, so a code is one press away.
    local OUR_SERVER = "https://rbx.gaxia-studio.com"
    urlBox.PlaceholderText = OUR_SERVER
    urlBox.Text = OUR_SERVER
    local okSaved, savedUrl = pcall(function() return plugin:GetSetting("GaxiaRbxTools_CloudUrl") end)
    if okSaved and type(savedUrl) == "string" and savedUrl ~= "" then urlBox.Text = savedUrl end
    local pairButton = newPill(form, "Get a pairing code", true)
    pairButton.LayoutOrder = 2
    local codeLabel = newLabel(form, 28, FONT.monoBold)
    codeLabel.LayoutOrder = 3
    codeLabel.Size = UDim2.new(1, 0, 0, 36)
    codeLabel.TextXAlignment = Enum.TextXAlignment.Center
    codeLabel.Visible = false
    paint(codeLabel, "TextColor3", "heading")
    local linkBox = box(4, false)
    linkBox.Visible = false
    local hintLabel = newLabel(ui.card, 12, FONT.body)
    hintLabel.LayoutOrder = 5
    hintLabel.Size = UDim2.fromScale(1, 0)
    hintLabel.AutomaticSize = Enum.AutomaticSize.Y
    hintLabel.TextWrapped = true
    hintLabel.TextTruncate = Enum.TextTruncate.None
    paint(hintLabel, "TextColor3", "dim")

    local action = newPill(ui.links[2].row, "Connect")
    action.AnchorPoint = Vector2.new(1, 0)
    action.Position = UDim2.fromScale(1, 0)
    action.Size = UDim2.fromOffset(0, 28)
    action.TextSize = 12

    local asking = false -- the address form is open (Connect or Pair again pressed)
    local posting = false -- a POST /studio/companion is on its way
    local shown: { action: string?, form: boolean } = { action = nil, form = false } -- the row as last drawn
    local shownReply = "" -- the last GET /studio/companion reply, encoded

    -- `brief`: news that goes away by itself, unless something else was said since.
    local function hint(text: string, brief: boolean?)
        hintLabel.Text = text
        hintLabel.Visible = text ~= ""
        if brief then
            task.delay(20, function()
                if hintLabel.Text == text then hintLabel.Visible = false end
            end)
        end
    end
    hint("")

    -- The Cloud row's button and form, from companionRow (see renderStatus).
    function ui.renderCloud(row: { action: string?, form: boolean })
        local HOW = "Open this link in your browser (click it, Ctrl+A, Ctrl+C), sign in with Roblox and enter the code."
        if row.form and not shown.form then
            hint(HOW)
        elseif shown.form and not row.form and hintLabel.Text == HOW then
            hint("")
        end
        shown = row
        if row.action ~= "Connect" and row.action ~= "Pair again" then asking = false end
        local reply = ui.companionReply
        form.Visible = asking or row.form
        codeLabel.Visible = row.form and type(reply.code) == "string"
        linkBox.Visible = row.form and type(reply.pair_url) == "string"
        if codeLabel.Visible then codeLabel.Text = string.sub(reply.code, 1, 4) .. "-" .. string.sub(reply.code, 5) end
        if linkBox.Visible then linkBox.Text = reply.pair_url end
        action.Visible = asking or row.action ~= nil
        action.Text = if asking then "Cancel" else row.action or ""
    end

    local function openForm(open: boolean)
        asking = open
        if open then hint("") end
        statusVersion += 1
    end

    -- What the companion is doing, asked of the local broker; one request at a time.
    -- No broker answers: nil. An older local server without the route (404): { older = true }.
    function ui.fetchCompanion()
        local here = LINKS.here.server
        if ui.companionAsking or not here then return end
        ui.companionAsking = true
        task.spawn(function()
            local ok, response = pcall(function()
                local options: any = { Url = here.url .. "/studio/companion", Method = "GET", Headers = requestHeaders(here.token) }
                return HttpService:RequestAsync(options)
            end)
            local reply: any = nil
            if ok and response.Success then
                pcall(function() reply = HttpService:JSONDecode(response.Body or "") end)
            end
            if type(reply) ~= "table" or reply.ok ~= true then reply = nil end
            if ok and response.StatusCode == 404 then reply = { older = true } end
            ui.companionAsking = false
            local encoded = if reply then HttpService:JSONEncode(reply) else ""
            if encoded ~= shownReply then
                shownReply = encoded
                ui.companionReply = reply
                statusVersion += 1
            end
        end)
    end

    -- Pass the button on to the companion through the local broker.
    local function post(what: string, server: string?)
        local here = LINKS.here.server
        if posting or not here then return end
        posting = true
        pairButton.Active = false
        task.spawn(function()
            local ok, response = pcall(function()
                local headers = requestHeaders(here.token)
                headers["Content-Type"] = "application/json"
                local options: any = { Url = here.url .. "/studio/companion", Method = "POST", Headers = headers,
                    Body = HttpService:JSONEncode({ action = what, server = server }) }
                return HttpService:RequestAsync(options)
            end)
            posting = false
            pairButton.Active = true
            if ok and response.Success then
                if what == "pair" then
                    asking = false
                    statusVersion += 1 -- redraw now: the companion may still report unpaired for a while
                    hint("Asking the cloud for a code... (the first request can take up to a minute while it wakes up)", true)
                end
            elseif ok and response.StatusCode == 409 then
                hint("The companion isn't running on this PC.", true)
            else
                hint(`Couldn't reach the MCP server on this PC: {if ok then `HTTP {response.StatusCode}` else tostring(response)}`)
            end
            ui.companionDueAt = 0 -- show what changed on the next panel tick
        end)
    end

    action.Activated:Connect(function()
        local reply = ui.companionReply
        if asking then
            openForm(false)
        elseif shown.action == "Cancel" then
            post("cancel")
        elseif shown.action == "Disconnect" and LINKS.cloud.server and not (type(reply) == "table" and reply.running == true) then
            -- the direct pairing from before
            pcall(function() plugin:SetSetting("GaxiaRbxTools_CloudToken", nil) end)
            LINKS.cloud.server = nil
            setLinkState(LINKS.cloud, "connecting")
            hint("Disconnected from the cloud server. To remove this PC there too, use the website's home page.", true)
        elseif shown.action == "Disconnect" then
            post("unpair")
        elseif shown.action == "Connect" or shown.action == "Pair again" then
            openForm(true)
        end
    end)

    -- "https://name.onrender.com/" -> "https://name.onrender.com"; nil when it isn't a server address.
    -- http is allowed only for this PC (a local trial of the cloud server).
    local function cleanUrl(text: string): string?
        local url = string.gsub(string.gsub(text, "^%s+", ""), "[%s/]+$", "")
        if string.match(url, "^https://[%w%.%-]+$") or string.match(url, "^https://[%w%.%-]+:%d+$") then return url end
        if string.match(url, "^http://127%.0%.0%.1:%d+$") or string.match(url, "^http://localhost:%d+$") then return url end
        return nil
    end

    pairButton.Activated:Connect(function()
        if string.match(urlBox.Text, "^%s*$") then urlBox.Text = OUR_SERVER end
        local url = cleanUrl(urlBox.Text)
        if not url then
            hint(`Enter the server's https address, for example {OUR_SERVER}`)
            return
        end
        post("pair", url)
    end)
end
buildCloudPairing()
end -- panel

local function startPolling()
    if running then return end
    running = true
    print(`[Gaxia RBX Tools] Plugin v{PLUGIN_VERSION} started - polling {SERVER_URL}{if LINKS.cloud.server then ` and {LINKS.cloud.server.url}` else ""}`)
    -- The loops idle while paused, so each runs once per plugin load; Resume
    -- respawns only a loop that died on an unexpected error.
    local function alive(thread: thread?): boolean
        return thread ~= nil and coroutine.status(thread) ~= "dead"
    end
    for _, link in { LINKS.here, LINKS.cloud } do
        setLinkState(link, "connecting")
        if not alive(link.pollThread) then link.pollThread = task.spawn(loop, link) end
        if not alive(link.controlThread) then link.controlThread = task.spawn(controlLoop, link) end
    end
    if hasPanel and not alive(panelThread) then panelThread = task.spawn(panelLoop) end
end

local function stopPolling()
    if not running then return end
    running = false
    for _, link in { LINKS.here, LINKS.cloud } do
        setLinkState(link, "connecting")
    end
    setStatusVisual("stopped")
    print("[Gaxia RBX Tools] Paused")
end

if hasPanel then
    statusButton.Click:Connect(function()
        panel.Enabled = not panel.Enabled
        pcall(function() plugin:SetSetting("GaxiaRbxTools_IslandHidden", not panel.Enabled) end)
    end)
    panel:GetPropertyChangedSignal("Enabled"):Connect(function()
        statusButton:SetActive(panel.Enabled)
    end)
    statusButton:SetActive(panel.Enabled)

    pauseButton.Activated:Connect(function()
        if running then stopPolling() else startPolling() end
    end)
end

-- -- Auto-start polling when the plugin loads (not in a `script test` Studio) --
if not game:GetAttribute("GaxiaRbxToolsHeadless") then
    startPolling()
end
