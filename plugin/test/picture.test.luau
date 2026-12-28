-- ui picture: which part of a page one picture holds, what is on screen while it is taken, and that nothing of it stays.
local passed, failed = 0, 0
local function check(name: string, cond: any, detail: any?)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (if detail ~= nil then ": " .. tostring(detail) else ""))
    end
end

-- pictureTile
do
    local function tile(name: string, want: { number }, ...: any)
        local w, h = pictureTile(...)
        check("tile: " .. name, w == want[1] and h == want[2], `{w}x{h}`)
    end
    local view = Vector2.new(1365, 768)
    tile("a page smaller than the view is one", { 750, 369 }, 750, 369, view, 0, 0, { scale = 1 })
    tile("no larger than the view", { 1365, 768 }, 1920, 1080, view, 0, 0, { scale = 1 })
    tile("the rest of the page", { 555, 312 }, 1920, 1080, view, 1365, 768, { scale = 1 })
    tile("a part of a px of the view isn't there", { 1365, 768 }, 1920, 1080, Vector2.new(1365.6, 768.4), 0, 0, { scale = 1 })
    tile("2048 picture px wide at most", { 1024, 768 }, 1280, 768, view, 0, 0, { scale = 2 })
    tile("also at a scale that isn't whole", { 1999, 768 }, 4000, 768, Vector2.new(2600, 1400), 0, 0, { scale = 1.0242 })
    tile("as small as the caller asks", { 640, 100 }, 1280, 720, view, 0, 0, { scale = 1, max_width = 640, max_height = 100 })
    tile("the caller's limit is no size", { 80, 20 }, 1280, 720, view, 1200, 700, { scale = 1, max_width = 640, max_height = 100 })
end

local function screen(name: string, props: any, kids: { any }): any
    return make("ScreenGui", name, props, kids)
end
local function asked(more: any?): any
    local payload: any = { paths = { "StarterGui.Main" }, width = 750, height = 369, backdrop = "#5B8C5A", x = 0, y = 0 }
    for key, value in more or {} do payload[key] = value end
    return payload
end
local function main(): any
    return screen("Main", { Enabled = true, DisplayOrder = 0 }, { make("Frame", "Card", nil, { make("ImageLabel", "Icon", { Image = "rbxassetid://1" }) }) })
end
-- Nothing of a picture is left, and what it changed is as before.
local function checkClean(name: string, shown: boolean?)
    check(name .. ": no copy left", starter:FindFirstChild("GaxiaRbxPicture") == nil)
    check(name .. ": the island is back", core:FindFirstChild("GaxiaRbxToolsIsland").Enabled == true)
    check(name .. ": ShowDevelopmentGui is as before", starter.ShowDevelopmentGui == (shown ~= false))
end

do -- one picture
    newPlace({ main() })
    place.scale = 1.024
    local r = handlers.ui_picture(asked())
    check("a picture: ok", r.ok == true and r.format == "rgba-zstd" and #r.frames == 1, r.error)
    check("a picture: its place on the page", r.x == 0 and r.y == 0 and r.width == 750 and r.height == 369)
    check("a picture: scale", math.abs(r.scale - 1.024) < 1e-9, r.scale)
    check("a picture: images", r.images.total == 1, r.images.total)
    check("a picture: the first capture, which can wait for a permission, has no copy to show", place.shots[1].gui == nil and place.shots[1].max_width == 16)
    local shot = place.shots[2]
    check("a picture: the region has every px of the tile", shot.region.width == 768 and shot.region.height == 378 and shot.max_width == 768, `{shot.region.width}x{shot.region.height}`)
    check("a picture: the island is hidden", shot.island == false)
    check("a picture: the copy is never saved", shot.guiArchivable == false)
    check("a picture: the copy has all of the screen, a notch too", shot.gui.ScreenInsets == "None" and shot.gui.ClipToDeviceSafeArea == false)
    checkClean("a picture")
    check("the GUI itself stays", #starter:GetChildren() == 1 and #starter:GetChildren()[1]:GetDescendants() == 2)
end

do -- a tile further on, and several GUIs
    newPlace({
        screen("Top", { Enabled = true, DisplayOrder = 5 }, { make("Frame", "T") }),
        screen("Main", { Enabled = true, DisplayOrder = 0 }, { make("Frame", "M") }),
        screen("Closed", { Enabled = false, DisplayOrder = 3 }, { make("Frame", "C") }),
    })
    local r = handlers.ui_picture(asked({ paths = { "StarterGui.Top", "StarterGui.Main", "StarterGui.Closed" }, width = 1280, height = 720, x = 1000, y = 500 }))
    check("the last tile", r.ok and r.x == 1000 and r.y == 500 and r.width == 280 and r.height == 220, r.error)
    local gui = place.shots[2].gui
    local page
    for _, one in gui:GetChildren() do
        if one.ClipsDescendants then page = one end
    end
    check("the page is moved by the tile", page.Position.offset[1] == -1000 and page.Position.offset[2] == -500 and page.Size.offset[1] == 1280)
    local at = {}
    for _, holder in page:GetChildren() do at[holder:GetChildren()[1].Name] = holder end
    check("in DisplayOrder", at.M.ZIndex < at.C.ZIndex and at.C.ZIndex < at.T.ZIndex)
    check("a GUI that isn't Enabled doesn't show", at.C.Visible == false and at.M.Visible == true and at.T.Visible == true)
end

do -- as small as the caller asks
    newPlace({ main() })
    place.scale = 1.024
    local r = handlers.ui_picture(asked({ x = 100, y = 50, max_width = 200, max_height = 100 }))
    check("the caller's limits: the tile", r.ok and r.x == 100 and r.y == 50 and r.width == 200 and r.height == 100, r.error)
    local region = place.shots[2].region
    check("the caller's limits: the region", region.width == 205 and region.height == 103, `{region.width}x{region.height}`)
end

do -- ShowDevelopmentGui is off
    newPlace({ main() })
    starter.ShowDevelopmentGui = false
    local r = handlers.ui_picture(asked())
    check("ShowDevelopmentGui: on for the shot", r.ok and place.shots[2].shown, r.error)
    checkClean("ShowDevelopmentGui", false)
end

do -- a phone with a notch: the picture is wider than the view
    newPlace({ main() })
    place.view, place.notch, place.scale = Vector2.new(832, 440), 124, 2
    workspace.CurrentCamera.ViewportSize = place.view
    local r = handlers.ui_picture(asked())
    check("the scale counts the notch", r.ok and r.scale == 2, r.scale)
end

do -- images
    newPlace({ main() })
    place.loadsAt = 6
    local r = handlers.ui_picture(asked())
    check("a slow image is waited for", r.ok and place.shots[2].at >= 6, r.error)

    -- Studio draws neither of these in the picture, and both have to load.
    local function icon(name: string, x: number): any
        return make("ImageLabel", name, { Image = "rbxassetid://1", Position = UDim2.fromOffset(x, 0), Size = UDim2.fromOffset(40, 40) })
    end
    newPlace({ screen("Main", { Enabled = true, DisplayOrder = 0 }, { icon("Near", 0), icon("Far", 1100) }), screen("Closed", { Enabled = false, DisplayOrder = 1 }, { icon("Inside", 0) }) })
    r = handlers.ui_picture(asked({ paths = { "StarterGui.Main", "StarterGui.Closed" }, width = 1280, height = 720 }))
    check("images in another tile and in a closed GUI load", r.ok and r.images.total == 3, r.error)
    local cover, standIns = nil, 0
    for _, one in place.shots[2].gui:GetChildren() do
        if one.Name == "Backdrop" then cover = one end
    end
    for _, one in place.shots[2].gui:GetChildren() do
        if one.ClassName == "ImageLabel" and (one.ZIndex or 1) < cover.ZIndex then standIns += 1 end
    end
    check("the backdrop lies over what loads them", standIns == 3 and cover.BackgroundTransparency == 0 and cover.Size.scale[1] == 1 and cover.Size.scale[2] == 1, standIns)

    newPlace({ screen("Main", { Enabled = true, DisplayOrder = 0 }, { make("Frame", "Card", nil, {
        make("ImageLabel", "Icon", { Image = "rbxassetid://1" }), make("ImageButton", "Buy", { Image = "rbxassetid://2" }), make("ImageLabel", "Empty"),
    }) }) })
    place.broken["rbxassetid://2"] = true
    r = handlers.ui_picture(asked())
    check("a broken image: no picture", r.code == "IMAGES_NOT_LOADED" and r.frames == nil and #place.shots == 1, r.code)
    check("a broken image: which", #r.failed == 1 and r.failed[1].path == "StarterGui.Main.Card.Buy" and r.failed[1].image == "rbxassetid://2", r.failed[1] and r.failed[1].path)
    check("a broken image: 15 s at most", now >= 15 and now < 20, now)
    checkClean("a broken image")
end

do -- the capture's own ways to fail
    local function fails(name: string, code: string, shot: (any, number) -> any): any
        newPlace({ main() })
        place.shot = shot
        local r = handlers.ui_picture(asked())
        check(name, r.code == code and r.frames == nil, r.code)
        checkClean(name)
        return r
    end
    local big = fails("shrunk to what Studio can send", "TILE_TOO_BIG", function(answer, n)
        answer.fitted = if n == 2 then true else nil
        return answer
    end)
    check("a tile that is too big says its size", big.width == 750 and big.height == 369)
    fails("narrower than asked", "TILE_TOO_BIG", function(answer, n)
        if n == 2 then answer.frames[1].width -= 1 end
        return answer
    end)
    fails("the first capture fails", "CAPTURE_FAILED", function() return { error = "no", code = "CAPTURE_FAILED" } end)
    fails("a play test starts meanwhile", "CAPTURE_IN_PLAY", function(answer, n) return if n == 2 then { error = "no", code = "CAPTURE_IN_PLAY" } else answer end)
    fails("the capture throws", "CAPTURE_FAILED", function() error("boom") end)
end

do -- the view gets another size while the picture is taken
    local function resizes(name: string, at: number, resize: () -> (), code: string?, own: string?)
        newPlace({ main() })
        place.shot = function(answer, n)
            if n == at then resize() end
            return if n == 2 and own then { error = "no", code = own } else answer
        end
        local r = handlers.ui_picture(asked())
        check(name, r.code == (code or "VIEW_CHANGED") and r.frames == nil and string.find(r.error, if code then "no" else "call again", 1, true) ~= nil, r.code or r.error)
        checkClean(name)
    end
    local function smaller()
        place.view = Vector2.new(900, 480)
        workspace.CurrentCamera.ViewportSize = place.view
    end
    resizes("resized after the first capture", 1, smaller)
    check("resized after the first capture: no other one is taken", #place.shots == 1, #place.shots)
    resizes("resized during the last capture", 2, smaller)
    resizes("resized, so that the last capture fails", 2, smaller, nil, "CAPTURE_FAILED")
    resizes("another notch during the last capture", 2, function() place.notch = 124 end)
    resizes("the camera is gone", 2, function() workspace.CurrentCamera = nil end)
    resizes("a play test starts, in a view of another size", 2, smaller, "CAPTURE_IN_PLAY", "CAPTURE_IN_PLAY")
end

do -- refused before anything changes
    local function refused(name: string, code: string?, more: any?, set: (() -> ())?)
        newPlace({ main(), make("Folder", "Old") })
        if set then set() end
        local r = handlers.ui_picture(asked(more))
        check(name, r.error ~= nil and r.code == code and #place.shots == 0, r.code or r.error)
        check(name .. ": no copy left", starter:FindFirstChild("GaxiaRbxPicture") == nil)
    end
    refused("a play test", "CAPTURE_IN_PLAY", nil, function() place.running = true end)
    refused("a play test begun here", "CAPTURE_IN_PLAY", nil, function() playTestsStartedHere = 1 end)
    refused("a view of 1 px", "VIEW_NOT_READY", nil, function() workspace.CurrentCamera.ViewportSize = Vector2.new(1, 1) end)
    refused("no camera", "VIEW_NOT_READY", nil, function() workspace.CurrentCamera = nil end)
    refused("Studio draws no frame", "VIEW_NOT_READY", nil, function() place.frames = false end)
    refused("no such GUI", nil, { paths = { "StarterGui.Nowhere" } })
    refused("not a ScreenGui", nil, { paths = { "StarterGui.Old" } })
    refused("no GUI", nil, { paths = {} })
    refused("no size", nil, { width = 0 })
    refused("no colour", nil, { backdrop = "green-ish" })
    refused("a tile outside the page", nil, { x = 750 })
end

do -- what a picture cut short left behind
    local left = screen("GaxiaRbxPicture", { Enabled = true }, {})
    left:SetAttribute("GaxiaRbxPicture", true)
    newPlace({ main(), left })
    local r = handlers.ui_picture(asked())
    check("a leftover goes", r.ok and starter:FindFirstChild("GaxiaRbxPicture") == nil, r.error)
    check("a picture says that it is one", place.shots[2].gui:GetAttribute("GaxiaRbxPicture") == true)
end

do -- a GUI of the game that has the picture's name
    local own = screen("GaxiaRbxPicture", { Enabled = true }, {})
    newPlace({ main(), own })
    local r = handlers.ui_picture(asked())
    check("a GUI of that name stays", r.ok and starter:FindFirstChild("GaxiaRbxPicture") == own and #starter:GetChildren() == 2, r.error)
end

print(`picture: {passed} passed, {failed} failed`)
if failed > 0 then
    error("picture tests failed", 0)
end
