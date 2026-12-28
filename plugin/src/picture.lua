-- ---------------------------------------------------------------------------
-- picture: GUIs as they look on a page of a given size, for ui convert
-- ---------------------------------------------------------------------------
do

local PICTURE_NAME = "GaxiaRbxPicture"
local IMAGE_WAIT_S = 15
-- The older capture route shrinks wider pictures to this without saying so.
local WIDEST_PICTURE = 2048

-- The size, in GUI px, of the part of a width x height page that one picture can hold from x, y on.
-- `limits`: scale (picture px per GUI px), and the caller's own max_width and max_height.
local function pictureTile(width: number, height: number, view: any, x: number, y: number, limits: any): (number, number)
    local w = math.min(width - x, math.floor(view.X), math.floor(WIDEST_PICTURE / limits.scale), limits.max_width or math.huge)
    local h = math.min(height - y, math.floor(view.Y), limits.max_height or math.huge)
    return w, h
end

-- A ScreenGui over all of the view, not parented yet: the backdrop, and on it the page, moved so that x, y is at the
-- view's corner, with a copy of what is in each GUI. Also the copy's images, each with its original's path.
local function pictureCopy(guis: { any }, width: number, height: number, x: number, y: number, backdrop: Color3): (any, { any })
    local gui: any = Instance.new("ScreenGui")
    gui.Name = PICTURE_NAME
    gui:SetAttribute(PICTURE_NAME, true) -- a game's GUI can have the name
    gui.Archivable = false -- never saved with the place
    gui.ScreenInsets = Enum.ScreenInsets.None
    gui.ClipToDeviceSafeArea = false
    gui.DisplayOrder = 2147483647
    gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
    local function layer(name: string, size: UDim2, z: number, parent: any): any
        local frame: any = Instance.new("Frame")
        frame.Name = name
        frame.Size = size
        frame.ZIndex = z
        frame.BorderSizePixel = 0
        frame.BackgroundTransparency = 1
        frame.Parent = parent
        return frame
    end
    local cover = layer("Backdrop", UDim2.fromScale(1, 1), 2, gui)
    cover.BackgroundColor3 = backdrop
    cover.BackgroundTransparency = 0
    local page = layer("Page", UDim2.fromOffset(width, height), 3, gui)
    page.Position = UDim2.fromOffset(-x, -y)
    page.ClipsDescendants = true

    local order: { any } = {}
    for i, one in guis do
        table.insert(order, { gui = one, i = i })
    end
    table.sort(order, function(a: any, b: any): boolean
        if a.gui.DisplayOrder ~= b.gui.DisplayOrder then
            return a.gui.DisplayOrder < b.gui.DisplayOrder
        end
        return a.i < b.i
    end)
    local images: { any } = {}
    for z, o in order do
        local holder = layer(o.gui.Name, UDim2.fromScale(1, 1), z, page)
        holder.Visible = o.gui.Enabled
        local copy: any = cloneOf(o.gui)
        for _, d in copy:GetDescendants() do
            if (d:IsA("ImageLabel") or d:IsA("ImageButton")) and d.Image ~= "" then
                table.insert(images, { label = d, image = d.Image, path = `{pathOf(o.gui.Parent)}.{pathOf(d)}` })
            end
        end
        for _, c in copy:GetChildren() do
            c.Parent = holder
        end
    end
    return gui, images
end

-- Waits until the sizes under `gui` stand still, 2 s at most (as virtualViews does): styles apply a few frames late.
local function settle(gui: any)
    local last, stable, deadline = -1, 0, os.clock() + 2
    while stable < 2 and os.clock() < deadline do
        task.wait(0.1)
        local sum = 0
        for _, d in gui:GetDescendants() do
            if d:IsA("GuiObject") then
                sum += d.AbsoluteSize.X + d.AbsoluteSize.Y * 1e-3
            end
        end
        stable = if sum == last then stable + 1 else 0
        last = sum
    end
end

-- payload: paths of ScreenGuis, width and height of the page, backdrop "#RRGGBB", x and y of the tile in it, max_width
-- and max_height of a tile; all in GUI px. One tile a call, and nothing of it stays in the place. The answer's frame
-- shows width x height GUI px from x, y on, at `scale` picture px each (a part of a px at the end counts as one).
handlers.ui_picture = function(payload)
    local width, height = tonumber(payload.width) or 0, tonumber(payload.height) or 0
    local x, y = tonumber(payload.x) or 0, tonumber(payload.y) or 0
    local backdrop = toColor3(payload.backdrop)
    if width < 1 or height < 1 or x < 0 or y < 0 or x >= width or y >= height then
        return { error = `no part of a {width}x{height} page is at {x}, {y}` }
    end
    if not backdrop then
        return { error = "backdrop must be a colour such as #5B8C5A" }
    end
    local guis: { any } = {}
    for _, path in listOf(payload.paths) do
        local gui = resolvePath(tostring(path))
        if not gui or not gui:IsA("ScreenGui") then
            return { error = `{path} is not a ScreenGui in this place` }
        end
        table.insert(guis, gui)
    end
    if #guis == 0 then
        return { error = "paths must name at least one ScreenGui" }
    end
    if playTestsStartedHere > 0 or RunService:IsRunning() then
        return { error = "a play test runs, and Studio gives plugins no picture then: stop it and try again", code = "CAPTURE_IN_PLAY" }
    end
    local drawn = false
    local frame = RunService.RenderStepped:Once(function()
        drawn = true
    end)
    local deadline = os.clock() + 1
    while not drawn and os.clock() < deadline do
        task.wait(0.03)
    end
    frame:Disconnect()
    local cam = workspace.CurrentCamera
    if not drawn or not cam or cam.ViewportSize.X <= 1 then
        return { error = "Studio isn't drawing its view: its window is minimized or covered by others, or the display is off", code = "VIEW_NOT_READY" }
    end

    local starter: any = game:GetService("StarterGui")
    for _, leftover in starter:GetChildren() do
        if leftover.Name == PICTURE_NAME and leftover:GetAttribute(PICTURE_NAME) == true then
            leftover:Destroy() -- of a picture that a reload of the plugin cut short
        end
    end
    local island: any = game:GetService("CoreGui"):FindFirstChild("GaxiaRbxToolsIsland")
    local hide = island ~= nil and island.Enabled
    local wasShown = starter.ShowDevelopmentGui
    local copy: any = nil
    -- Whether the view has another size than now: `scale` and the tile are of one size.
    local seen = cam.ViewportSize
    local function isResized(): boolean
        local now = workspace.CurrentCamera
        return not now or now.ViewportSize.X ~= seen.X or now.ViewportSize.Y ~= seen.Y
    end
    local resized = { error = "Studio's view changed size while the picture was taken: call again", code = "VIEW_CHANGED" }
    -- No recording, so undo knows nothing of the copy.
    local ok, result = pcall(function(): any
        -- Before the copy is there: the first capture can wait for the user to allow screenshots.
        local small = handlers.capture_viewport({ format = "png", max_width = 16 })
        if small.error then
            return small
        end
        local images
        copy, images = pictureCopy(guis, width, height, x, y, backdrop)
        copy.Parent = starter -- a plugin's picture leaves CoreGui out
        if not wasShown then
            starter.ShowDevelopmentGui = true
        end
        settle(copy)

        -- Studio loads only the images it draws, so each one is also drawn whole under the backdrop: one in another tile
        -- or in a closed GUI would never load.
        for _, one in images do
            local standIn: any = Instance.new("ImageLabel")
            standIn.Size = UDim2.fromOffset(math.max(1, one.label.AbsoluteSize.X), math.max(1, one.label.AbsoluteSize.Y))
            standIn.Image = one.image
            standIn.Parent = copy
            one.standIn = standIn
        end
        local failed: { any } = {}
        local imagesBy = os.clock() + IMAGE_WAIT_S
        repeat
            task.wait(0.1)
            table.clear(failed)
            for _, one in images do
                if not one.standIn.IsLoaded then
                    table.insert(failed, { path = one.path, image = one.image })
                end
            end
        until #failed == 0 or os.clock() >= imagesBy
        if #failed > 0 then
            return { error = `{#failed} of {#images} images didn't load within {IMAGE_WAIT_S} s`, code = "IMAGES_NOT_LOADED", failed = failed }
        end

        if hide then
            island.Enabled = false
            task.wait(0.05) -- a frame without it
        end
        if isResized() then
            return resized
        end
        -- A picture has the whole screen, a phone's notch too, as this ScreenGui does; ViewportSize leaves the notch out.
        local view = copy.AbsoluteSize
        local scale = small.source_width / view.X
        local w, h = pictureTile(width, height, view, x, y, { scale = scale, max_width = tonumber(payload.max_width), max_height = tonumber(payload.max_height) })
        local region = {
            x = 0, y = 0,
            width = math.min(small.source_width, math.ceil(w * scale - 0.001)),
            height = math.min(small.source_height, math.ceil(h * scale - 0.001)),
        }
        local shot = handlers.capture_viewport({ format = "png", region = region, max_width = region.width })
        local isSame = not isResized() and copy.AbsoluteSize.X == view.X and copy.AbsoluteSize.Y == view.Y
        if not isSame and shot.code ~= "CAPTURE_IN_PLAY" then
            return resized
        end
        if shot.error then
            return shot
        end
        local got = shot.frames[1]
        if shot.fitted or got.width < region.width or got.height < region.height then
            return { error = `a picture of {w}x{h} GUI px is more than Studio can send: ask for a smaller max_width or max_height`, code = "TILE_TOO_BIG", width = w, height = h }
        end
        return { ok = true, format = shot.format, frames = shot.frames, x = x, y = y, width = w, height = h, scale = scale, images = { total = #images } }
    end)
    if copy then
        copy:Destroy()
    end
    if hide and island.Parent then
        island.Enabled = true
    end
    if not wasShown then
        starter.ShowDevelopmentGui = false
    end
    if not ok then
        return { error = `the picture failed: {result}`, code = "CAPTURE_FAILED" }
    end
    return result
end
end -- picture
