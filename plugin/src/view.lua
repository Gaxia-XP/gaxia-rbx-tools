-- ---------------------------------------------------------------------------
-- view: camera, selection, highlights, markers
-- ---------------------------------------------------------------------------
do

-- Camera directions. "front" looks at a model's front: Roblox models face -Z.
local CAMERA_DIRS: { [string]: Vector3 } = {
    front = Vector3.new(0, 0.15, -1).Unit,
    back = Vector3.new(0, 0.15, 1).Unit,
    left = Vector3.new(-1, 0.15, 0).Unit,
    right = Vector3.new(1, 0.15, 0).Unit,
    top = Vector3.new(0, 1, -0.001).Unit,
    bottom = Vector3.new(0, -1, -0.001).Unit,
    isometric = Vector3.new(1, 1, -1).Unit,
}

handlers.set_camera = function(payload)
    local cam = workspace.CurrentCamera
    if not cam then
        return { error = "no CurrentCamera" }
    end
    local pos = toVector3(payload.position)
    local look = toVector3(payload.look_at)
    local preset = payload.preset
    if preset ~= nil then
        local dir = CAMERA_DIRS[preset]
        if not dir then
            return { error = "preset must be front, back, left, right, top, bottom, or isometric" }
        end
        local center = look or Vector3.zero
        local radius = 10
        if payload.target_path then
            local t = resolvePath(payload.target_path)
            if not t then
                return { error = "target not found: " .. tostring(payload.target_path) }
            end
            local mn, mx = computeBounds(t)
            if mn and mx then
                center = (mn + mx) / 2
                radius = math.max((mx - mn).Magnitude / 2, 1)
            elseif t:IsA("Attachment") then
                center = (t :: Attachment).WorldPosition
            end
        end
        -- Distance that fits the bounding sphere in the vertical field of view.
        local fov = math.rad(cam.FieldOfView)
        local distance = tonumber(payload.distance) or (radius / math.sin(fov / 2)) * 1.1
        pos = center + dir * distance
        look = center
    end
    if not pos or not look then
        return { error = "camera needs `preset` (+ target) or `position` + `look_at`" }
    end
    cam.CFrame = CFrame.lookAt(pos, look)
    cam.Focus = CFrame.new(look)
    return { ok = true, position = v3list(pos), look_at = v3list(look) }
end

local cameraSnapshots: { [string]: CFrame } = {}

handlers.snapshot_camera = function(payload)
    local cam = workspace.CurrentCamera
    if not cam then
        return { error = "no CurrentCamera" }
    end
    local name = tostring(payload.name or "default")
    cameraSnapshots[name] = cam.CFrame
    return { ok = true, saved = name, position = v3list(cam.CFrame.Position) }
end

handlers.restore_camera = function(payload)
    local cam = workspace.CurrentCamera
    if not cam then
        return { error = "no CurrentCamera" }
    end
    local name = tostring(payload.name or "default")
    local cf = cameraSnapshots[name]
    if not cf then
        return { error = `no saved camera named "{name}"` }
    end
    cam.CFrame = cf
    return { ok = true, restored = name }
end

handlers.select_instance = function(payload)
    local found, missing = resolveMany(payload.paths)
    Selection:Set(found)
    if payload.focus and #found > 0 then
        handlers.set_camera({ preset = "isometric", target_path = pathOf(found[1]) })
    end
    return { ok = #found > 0, selected = #found, missing = if #missing > 0 then missing else nil }
end

local MARKER_FOLDER = "__MCP_Markers"
local HIGHLIGHT_FOLDER = "__MCP_Highlights"

-- Debug folders are not archivable: they are never saved with the place.
local function debugFolder(name: string): Instance
    local folder = workspace:FindFirstChild(name)
    if not folder then
        folder = Instance.new("Folder")
        folder.Name = name
        folder.Archivable = false
        folder.Parent = workspace
    end
    return folder :: Instance
end

handlers.view_highlight = function(payload)
    local found, missing = resolveMany(payload.paths)
    local color = toColor3(payload.color or "#00E5FF") or Color3.fromRGB(0, 229, 255)
    local folder = debugFolder(HIGHLIGHT_FOLDER)
    local made = 0
    for _, inst in ipairs(found) do
        if made >= 30 then
            break
        end
        local h = Instance.new("Highlight")
        h.Name = inst.Name
        h.Adornee = inst
        h.OutlineColor = color
        h.FillColor = color
        h.FillTransparency = 0.75
        h.DepthMode = Enum.HighlightDepthMode.AlwaysOnTop
        h.Parent = folder
        made += 1
    end
    local out: any = { ok = made > 0, highlighted = made, missing = if #missing > 0 then missing else nil }
    if #found > made then
        out.note = "Roblox shows at most 31 highlights at once"
    end
    return out
end

handlers.view_marker = function(payload)
    local label = tostring(payload.label or "Marker")
    local color = toColor3(payload.color or "#FF6400") or Color3.fromRGB(255, 100, 0)
    local position = toVector3(payload.position)
    if not position and payload.target then
        local t = resolvePath(payload.target)
        if not t then
            return { error = "target not found: " .. tostring(payload.target) }
        end
        local mn, mx = computeBounds(t)
        if mn and mx then
            position = Vector3.new((mn.X + mx.X) / 2, mx.Y + 3, (mn.Z + mx.Z) / 2)
        elseif t:IsA("Attachment") then
            position = (t :: Attachment).WorldPosition
        end
    end
    if not position then
        return { error = "marker needs `position` or a `target` with parts" }
    end
    local anchor = invisiblePart("Marker_" .. label, Vector3.new(1.5, 1.5, 1.5), position)
    anchor.Transparency = 0.3
    anchor.Shape = Enum.PartType.Ball
    anchor.Material = Enum.Material.Neon
    anchor.Color = color
    local bb = Instance.new("BillboardGui")
    bb.Size = UDim2.fromOffset(160, 36)
    bb.AlwaysOnTop = true
    bb.StudsOffset = Vector3.new(0, 2, 0)
    bb.Parent = anchor
    local tl = Instance.new("TextLabel")
    tl.Size = UDim2.fromScale(1, 1)
    tl.BackgroundColor3 = Color3.new(0, 0, 0)
    tl.BackgroundTransparency = 0.35
    tl.TextColor3 = Color3.new(1, 1, 1)
    tl.TextScaled = true
    tl.Font = Enum.Font.GothamBold
    tl.Text = label
    tl.Parent = bb
    anchor.Parent = debugFolder(MARKER_FOLDER)
    return { ok = true, path = pathOf(anchor), position = v3list(position) }
end

handlers.view_clear = function(_payload)
    local removed = 0
    for _, name in ipairs({ MARKER_FOLDER, HIGHLIGHT_FOLDER }) do
        local f = workspace:FindFirstChild(name)
        if f then
            removed += #f:GetChildren()
            f:Destroy()
        end
    end
    return { ok = true, removed = removed }
end

-- view screenshot / diff: the 3D view of THIS Studio, through StudioCaptureService,
-- so the image always comes from the Studio the call was routed to (local or cloud).
-- payload: format "png" | "rgba", max_width, region {x,y,width,height} in viewport
-- pixels, frames 1 or 2, delay_seconds between frames. Returns base64 frames.
local CAPTURE_WAIT_S = 15
-- Untyped: older type definitions lack the capture enums and service.
local CaptureEnum: any = Enum

local function waitCapture(cap: any): (boolean, string?)
    local deadline = os.clock() + CAPTURE_WAIT_S
    while os.clock() < deadline do
        local s = cap.BufferStatus
        if s == CaptureEnum.StudioCaptureBufferStatus.Ready then return true, nil end
        if s == CaptureEnum.StudioCaptureBufferStatus.Error then
            local okE, errs = pcall(function() return cap:GetErrors() end)
            return false, if okE and type(errs) == "table" and #errs > 0 then table.concat(errs, "; ") else "capture failed"
        end
        task.wait(0.03)
    end
    return false, "capture timed out"
end

local function captureOnce(svc: any, opts: any, maxWidth: number): (any, string?)
    local okC, cap = pcall(function() return svc:CaptureScreenshot(opts) end)
    if not okC then return nil, tostring(cap) end
    local ready, err = waitCapture(cap)
    if not ready then return nil, err end
    local res = cap.Resolution
    if maxWidth > 0 and res.X > maxWidth then
        local h = math.max(1, math.floor(res.Y * maxWidth / res.X + 0.5))
        local okS, scaled = pcall(function() return cap:ScaleAsync(CaptureEnum.ResamplerMode.Default, Vector2.new(maxWidth, h)) end)
        if not okS then return nil, "scale failed: " .. tostring(scaled) end
        local readyS, errS = waitCapture(scaled)
        if not readyS then return nil, errS end
        cap = scaled
    end
    return cap, nil
end

-- Studio refuses to post more than 1024 KB, so frames together stay under this
-- many bytes of base64 (the rest is for the JSON around them).
local FRAME_BUDGET = 960 * 1024

-- The width that should bring `bytes` at `width` under the budget: an image's size
-- goes with its area, and small images pack a little worse (hence the 0.95).
local function fitWidth(width: number, bytes: number): number
    return math.max(16, math.floor(width * math.sqrt(FRAME_BUDGET / bytes) * 0.95))
end

local function frameBytes(frames: { any }): number
    local total = 0
    for _, f in frames do total += #f.data end
    return total
end

-- The older route, when StudioCaptureService can't be used (Studio 0.751 still
-- answers "Feature not supported yet"): CaptureService takes the shot, an
-- EditableImage reads it, and the plugin cuts, shrinks and zstd-packs the
-- RGBA. It needs no permission. Studio doesn't hand plugins a shot while a
-- play test runs: LEGACY_PLAY, at once for a test known here, else after 10 s.
local function legacyFrame(payload: any, maxWidth: number): (any, string?)
    if playTestsStartedHere > 0 or RunService:IsRunning() then
        return nil, "LEGACY_PLAY"
    end
    local id: any = nil
    -- The plugin's own island (GaxiaRbxToolsIsland, below) stays out of the shot.
    local island: any = game:GetService("CoreGui"):FindFirstChild("GaxiaRbxToolsIsland")
    local hide = island ~= nil and island.Enabled
    if hide then
        island.Enabled = false
        task.wait(0.05) -- a frame without it
    end
    local okStart, startErr = pcall(function()
        game:GetService("CaptureService"):CaptureScreenshot(function(contentId: any) id = contentId end)
    end)
    local deadline = os.clock() + 10
    while okStart and id == nil and os.clock() < deadline do task.wait(0.03) end
    if hide and island.Parent then island.Enabled = true end
    if not okStart then return nil, tostring(startErr) end
    if id == nil then return nil, "LEGACY_PLAY" end
    local okI, img: any = pcall(function(): any return AssetService:CreateEditableImageAsync(Content.fromUri(id)) end)
    if not okI or not img then return nil, "couldn't read the shot: " .. tostring(img) end
    local full: Vector2 = img.Size
    local x, y, w, h = 0, 0, math.floor(full.X), math.floor(full.Y)
    local r = payload.region
    if type(r) == "table" and (tonumber(r.width) or 0) > 0 and (tonumber(r.height) or 0) > 0 then
        x = math.clamp(math.floor(tonumber(r.x) or 0), 0, w - 1)
        y = math.clamp(math.floor(tonumber(r.y) or 0), 0, h - 1)
        w = math.min(math.floor(tonumber(r.width) :: number), w - x)
        h = math.min(math.floor(tonumber(r.height) :: number), h - y)
    end
    local okR, src: any = pcall(function(): any return img:ReadPixelsBuffer(Vector2.new(x, y), Vector2.new(w, h)) end)
    pcall(function() img:Destroy() end)
    if not okR then return nil, "couldn't read the shot: " .. tostring(src) end
    local ow, oh = w, h
    if w > maxWidth then
        ow = maxWidth
        oh = math.max(1, math.floor(h * maxWidth / w + 0.5))
    end
    local out = src
    if ow ~= w then
        out = buffer.create(ow * oh * 4)
        for oy = 0, oh - 1 do
            local row = math.floor(oy * h / oh) * w
            for ox = 0, ow - 1 do
                buffer.writeu32(out, (oy * ow + ox) * 4, buffer.readu32(src, (row + math.floor(ox * w / ow)) * 4))
            end
        end
    end
    local enc: any = game:GetService("EncodingService")
    local packed = enc:CompressBuffer(out, Enum.CompressionAlgorithm.Zstd, 3)
    return { width = ow, height = oh, source = Vector2.new(full.X, full.Y), data = buffer.tostring(enc:Base64Encode(packed)) }, nil
end

local legacyCapture: (payload: any, why: string) -> any
function legacyCapture(payload: any, why: string): any
    local maxWidth = math.clamp(math.floor(tonumber(payload.max_width) or 1280), 16, 2048)
    local frames = math.clamp(math.floor(tonumber(payload.frames) or 1), 1, 16)
    local delay = math.clamp(tonumber(payload.interval) or tonumber(payload.delay_seconds) or 0, 0, 60)
    local out, source = {}, nil
    local t0 = os.clock()
    for i = 1, frames do
        local due = t0 + (i - 1) * delay
        if i > 1 and os.clock() < due then task.wait(due - os.clock()) end
        local started = os.clock()
        local f, err = legacyFrame(payload, maxWidth)
        if not f then
            if err == "LEGACY_PLAY" then
                return { error = "Studio gave the plugin no screenshot. While a play test runs, this Studio doesn't let plugins capture the view yet (" .. why .. "). On the user's PC, view screenshot source:\"window\" still captures the whole Studio window; or stop the test.", code = "CAPTURE_IN_PLAY" }
            end
            return { error = "screenshot failed: " .. tostring(err), code = "CAPTURE_FAILED" }
        end
        source = source or f.source
        table.insert(out, {
            width = f.width, height = f.height, encoding = "rgba-zstd", data = f.data,
            t = math.floor((started - t0) * 1000 + 0.5) / 1000,
            capture_ms = math.floor((os.clock() - started) * 1000 + 0.5),
        })
    end
    -- Too big to send: take it again, smaller (this route only runs outside a play test).
    local bytes = frameBytes(out)
    if bytes > FRAME_BUDGET and out[1].width > 16 then
        local smaller = table.clone(payload)
        smaller.max_width = fitWidth(out[1].width, bytes)
        smaller.fitted = true
        return legacyCapture(smaller, why)
    end
    return { ok = true, format = "rgba-zstd", route = "capture_service", frames = out, fitted = payload.fitted,
        source_width = source and source.X or nil, source_height = source and source.Y or nil,
        place = game.Name, studio_label = studioLabel }
end

handlers.capture_viewport = function(payload)
    local okSvc, svc: any = pcall(function(): any return game:GetService("StudioCaptureService" :: any) end)
    if not okSvc or not svc then
        return legacyCapture(payload, "no StudioCaptureService")
    end
    if not svc:CanCaptureScreenshot() then
        local okP, granted = pcall(function() return svc:RequestScreenshotPermissionAsync() end)
        if not okP then
            return legacyCapture(payload, string.sub(tostring(granted), 1, 120))
        end
        if not granted or not svc:CanCaptureScreenshot() then
            return legacyCapture(payload, "StudioCaptureService not allowed")
        end
    end
    local rgba = payload.format == "rgba"
    local maxWidth = math.clamp(math.floor(tonumber(payload.max_width) or 1280), 16, 4096)
    -- frames > 1: a burst. Each frame starts on a fixed beat (`interval`
    -- seconds apart from the first), so a slow capture doesn't stretch the
    -- whole burst; a frame that runs late starts at once. `t` and
    -- `capture_ms` show the real timing.
    local frames = math.clamp(math.floor(tonumber(payload.frames) or 1), 1, 16)
    local delay = math.clamp(tonumber(payload.interval) or tonumber(payload.delay_seconds) or 0, 0, 60)
    local opts: any = {
        Format = if rgba then CaptureEnum.StudioCaptureScreenshotFormat.RGBA8 else CaptureEnum.StudioCaptureScreenshotFormat.PNG,
    }
    local r = payload.region
    if type(r) == "table" and (tonumber(r.width) or 0) > 0 and (tonumber(r.height) or 0) > 0 then
        opts.Position = Vector2.new(math.max(0, math.floor(tonumber(r.x) or 0)), math.max(0, math.floor(tonumber(r.y) or 0)))
        opts.CaptureSize = Vector2.new(math.floor(tonumber(r.width) :: number), math.floor(tonumber(r.height) :: number))
    end
    local EncodingService = game:GetService("EncodingService")
    local out = {}
    local caps = {}
    local source: any = nil
    local t0 = os.clock()
    for i = 1, frames do
        local due = t0 + (i - 1) * delay
        if i > 1 and os.clock() < due then task.wait(due - os.clock()) end
        local started = os.clock()
        local cap, err = captureOnce(svc, opts, maxWidth)
        if not cap and i == 1 and not opts.CaptureSize then
            -- Some builds want an explicit size: use the 3D view's.
            local cam = workspace.CurrentCamera
            if cam then
                opts.CaptureSize = Vector2.new(math.floor(cam.ViewportSize.X), math.floor(cam.ViewportSize.Y))
                cap, err = captureOnce(svc, opts, maxWidth)
            end
        end
        if not cap then return { error = "screenshot failed: " .. tostring(err), code = "CAPTURE_FAILED" } end
        local okB, buf = pcall(function() return cap:GetBuffer() end)
        if not okB then return { error = "screenshot failed: " .. tostring(buf), code = "CAPTURE_FAILED" } end
        local res = cap.Resolution
        source = source or cap.OriginalSize
        caps[i] = cap
        table.insert(out, {
            width = res.X,
            height = res.Y,
            t = math.floor((started - t0) * 1000 + 0.5) / 1000,
            capture_ms = math.floor((os.clock() - started) * 1000 + 0.5),
            data = buffer.tostring(EncodingService:Base64Encode(buf)),
        })
    end
    -- Too big to send: shrink what was taken, all frames alike, so a burst keeps its moment.
    local fitted = nil
    while frameBytes(out) > FRAME_BUDGET and out[1].width > 16 do
        local w = fitWidth(out[1].width, frameBytes(out))
        local h = math.max(1, math.floor(out[1].height * w / out[1].width + 0.5))
        for i, cap in caps do
            local okS, scaled = pcall(function() return cap:ScaleAsync(CaptureEnum.ResamplerMode.Default, Vector2.new(w, h)) end)
            local ready: boolean, err: string? = false, tostring(scaled)
            if okS then ready, err = waitCapture(scaled) end
            if not ready then return { error = "screenshot failed: couldn't shrink it to what Studio can send: " .. tostring(err), code = "CAPTURE_FAILED" } end
            out[i].width, out[i].height = w, h
            out[i].data = buffer.tostring(EncodingService:Base64Encode(scaled:GetBuffer()))
        end
        fitted = true
    end
    return {
        ok = true,
        fitted = fitted,
        format = if rgba then "rgba" else "png",
        frames = out,
        source_width = source and source.X or nil,
        source_height = source and source.Y or nil,
        place = game.Name,
        studio_label = studioLabel,
    }
end
end -- view
