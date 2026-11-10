--!strict
-- RobloxMCP.lua
-- Roblox Studio plugin that bridges Studio with the local MCP server.
-- Install path (Windows): %LOCALAPPDATA%\Roblox\Plugins\RobloxMCP.lua
--
-- Requires: HTTP requests must be enabled in Studio
--   File > Studio Settings > Security > Allow HTTP Requests = ON
--
-- This plugin polls http://127.0.0.1:8765/poll for commands and executes them
-- against the running Studio instance.
--
-- Layout: each tool's section (explore ... playtest) is a `do ... end` block, so
-- its private helpers go out of scope at its end. Luau allows 200 live locals
-- per function and this whole file is one function: keep new helpers inside
-- their section, and put the ones several sections need in "Shared helpers".
-- CI compiles the file (luau-compile), which is what enforces the limit.

local HttpService = game:GetService("HttpService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")
local StudioTestService = game:GetService("StudioTestService")
local RunService = game:GetService("RunService")
local CollectionService = game:GetService("CollectionService")
local Selection = game:GetService("Selection")
local PathfindingService = game:GetService("PathfindingService")
local PhysicsService = game:GetService("PhysicsService")
local Players = game:GetService("Players")
local InsertService = game:GetService("InsertService")
local MarketplaceService = game:GetService("MarketplaceService")
local LogService = game:GetService("LogService")
local SoundService = game:GetService("SoundService")
local AssetService = game:GetService("AssetService")
local KeyframeSequenceProvider = game:GetService("KeyframeSequenceProvider")
local SerializationService = game:GetService("SerializationService")
-- Script reads and writes go through it; pcall so a DataModel without it can't stop the plugin loading.
local ScriptEditorService: any = nil
pcall(function()
    ScriptEditorService = game:GetService("ScriptEditorService")
end)

-- Must match the MCP server's version (server/server.mjs SERVER_VERSION); the
-- server's studio status reports a mismatch as "plugin outdated".
local PLUGIN_VERSION = "7.15.0"

local SERVER_URL = "http://127.0.0.1:8765"
local POLL_INTERVAL = 0.5
local MCP_STOP_SIGNAL_KEY = "MultiAI_StopPlaySignal"
local STUDIO_ID_KEY = "MultiAI_StudioId"
local CONTROL_POLL_INTERVAL = 1.0
local RETRY_INTERVAL = 2.5 -- after a failed poll
local PAUSED_INTERVAL = 0.25 -- how often a paused loop checks for Resume

-- ---------------------------------------------------------------------------
-- Studio identity: a stable per-Studio-window id the broker uses for routing.
-- Minted via HttpService:GenerateGUID (32 hex, no braces), persisted with
-- plugin:SetSetting (the same cross-session persistence class proven by
-- MultiAI_StopPlaySignal). NOT PlaceId (0 for unsaved / identical across
-- windows) nor JobId ("" in Edit). All persistence is pcall-guarded: if
-- SetSetting/GetSetting fail, the id is still minted per-load (a non-persistent
-- fallback - strictly no worse than today, which carries no identity at all).
-- `studioId` is a mutable upvalue: the __assign_studio_id handler reassigns it
-- in place so the next poll's requestHeaders() carries the new id.
-- ---------------------------------------------------------------------------
-- Per-window identity: mint a FRESH id on every plugin load and never reuse a
-- persisted one for routing. plugin:SetSetting is per-plugin USER-GLOBAL (shared
-- by every Studio window on the machine), so persisting+reusing the id made all
-- windows send the same x-studio-id -> the broker saw them as ONE contested studio
-- and could not address them separately. Minting fresh per load gives each window
-- a unique id from its first poll. `studioId` stays a mutable upvalue so the
-- (now dormant) __assign_studio_id handler can still reassign it in place.
local studioId: string = HttpService:GenerateGUID(false)

-- Advisory display label (never a routing key). DataModel.Name is often Place1
-- even for published places; resolve marketplace metadata off the poll path.
local studioLabel: string = ""
local labelGeneration = 0
local resolvedPlaceId: number? = nil
local resolvedPlaceName: string? = nil

local function cleanPlaceName(value: any): string
    if typeof(value) ~= "string" then return "" end
    return (value:gsub("[%z\1-\31\127]", ""):match("^%s*(.-)%s*$") or "")
end

local function setStudioLabel(name: string)
    studioLabel = `{name} #{string.sub(studioId, 1, 4)}`
end

local function fallbackPlaceName(): string
    local name = cleanPlaceName(game.Name)
    if name ~= "" and name ~= "Studio" and not name:match("^Place%d*$") then return name end
    return game.PlaceId > 0 and `Place {game.PlaceId}` or "Unsaved Place"
end

local function refreshStudioLabel()
    labelGeneration += 1
    local generation = labelGeneration
    local placeId = game.PlaceId
    if resolvedPlaceId == placeId and resolvedPlaceName then
        setStudioLabel(resolvedPlaceName)
        return
    end
    setStudioLabel(fallbackPlaceName())
    if placeId <= 0 then return end
    task.spawn(function()
        local ok, info = pcall(function()
            return game:GetService("MarketplaceService"):GetProductInfo(placeId, Enum.InfoType.Asset)
        end)
        -- A slow response for a previously opened place must never rename this one.
        if generation ~= labelGeneration or game.PlaceId ~= placeId then return end
        local name = ok and typeof(info) == "table" and cleanPlaceName(info.Name) or ""
        if name ~= "" then
            resolvedPlaceId = placeId
            resolvedPlaceName = name
            setStudioLabel(name)
        else
            -- Retry transient API failures, never on every 0.5s poll.
            task.delay(30, function()
                if generation == labelGeneration and game.PlaceId == placeId then refreshStudioLabel() end
            end)
        end
    end)
end

game:GetPropertyChangedSignal("PlaceId"):Connect(refreshStudioLabel)
game:GetPropertyChangedSignal("Name"):Connect(refreshStudioLabel)
refreshStudioLabel()

-- Optional shared secret. Leave "" for the default (no auth). To require auth,
-- set this to the same value as the server's ROBLOX_MCP_TOKEN env var, then
-- re-sync the plugin (sync-plugin.ps1). When set, it is sent as the
-- `x-mcp-token` header on every /poll and /result request.
local AUTH_TOKEN = ""

-- Play tests that `playtest start` started from this copy of the plugin and
-- that still run. This is the Edit copy, whose RunService:IsRunning() stays
-- false during a test, so `playtest run` reads this to refuse a second test.
local playTestsStartedHere = 0

-- Header table for every broker request. ALWAYS carries x-studio-id (re-reading
-- the LIVE studioId upvalue on each call - never a load-time capture, so an
-- __assign_studio_id reassignment is reflected on the very next poll). Adds
-- x-mcp-token only when AUTH_TOKEN is configured. Command polls always carry the
-- label, so a restarted broker learns it on its first poll, and x-studio-play
-- ("1" while a test runs), so the broker knows when play ends. A test the user
-- started is seen through the "MultiAI_PlayRunning" time (and place) the play-mode
-- Server copy keeps fresh (see the play-mode server context below); older than 10 s means the
-- test is over. HttpService refuses a
-- header value with non-ASCII bytes or "%" (and the whole request with it), so a
-- name outside a plain character set travels as hex-encoded UTF-8 instead.
local function requestHeaders(includeLabel: boolean?): { [string]: string }
    local headers: { [string]: string } = { ["x-studio-id"] = studioId }
    if AUTH_TOKEN ~= "" then
        headers["x-mcp-token"] = AUTH_TOKEN
    end
    if includeLabel then
        local playing = playTestsStartedHere > 0 or RunService:IsRunning()
        if not playing then
            -- "<time>|<place>": the setting is shared by every Studio window, so only
            -- a test of this window's place counts.
            local ok, val = pcall(function() return plugin:GetSetting("MultiAI_PlayRunning") end)
            local at, place = string.match(if ok and type(val) == "string" then val else "", "^(%d+)|(.*)$")
            playing = at ~= nil and place == `{game.PlaceId}:{game.Name}` and os.time() - (tonumber(at) or 0) <= 10
        end
        headers["x-studio-play"] = if playing then "1" else "0"
        if string.find(studioLabel, "^[%w %.#%-]*$") then
            headers["x-studio-label"] = studioLabel
        else
            headers["x-studio-label-hex"] = (string.gsub(studioLabel, ".", function(c: string): string
                return string.format("%02x", string.byte(c))
            end))
        end
    end
    return headers
end

-- ---------------------------------------------------------------------------
-- Play-mode server context: monitor for stop signals sent from edit mode.
-- When ExecutePlayModeAsync is running, only plugin code in the Server context
-- can call EndTest to terminate it. We poll a plugin setting as a cross-context
-- signal (plugin:SetSetting persists across edit <-> play boundaries).
-- The same channel runs the other way: this copy keeps "MultiAI_PlayRunning" set to
-- the time (refreshed every 3 s, cleared when the test closes), so the Edit copy's
-- x-studio-play also reports a test the user started from Studio's own buttons.
-- ---------------------------------------------------------------------------
if RunService:IsRunning() and RunService:IsServer() then
    task.spawn(function()
        while true do
            pcall(function() plugin:SetSetting("MultiAI_PlayRunning", `{os.time()}|{game.PlaceId}:{game.Name}`) end)
            task.wait(3)
        end
    end)
    plugin.Unloading:Connect(function()
        pcall(function() plugin:SetSetting("MultiAI_PlayRunning", false) end)
    end)
    task.spawn(function()
        while task.wait(0.5) do
            local ok, val = pcall(function() return plugin:GetSetting(MCP_STOP_SIGNAL_KEY) end)
            if ok and val then
                pcall(function() plugin:SetSetting(MCP_STOP_SIGNAL_KEY, false) end)
                pcall(function() StudioTestService:EndTest({}) end)
            end
        end
    end)
end

-- ---------------------------------------------------------------------------
-- Path resolution: "game.Workspace.Foo", "Workspace.Foo", 'Workspace["a.b"]'
-- ---------------------------------------------------------------------------

-- Split a dotted path into names. A segment written as ["..."] or ['...'] may
-- contain dots.
local function splitPath(path: string): { string }
    local parts = {}
    local buf = {}
    local i, n = 1, #path
    while i <= n do
        local c = string.sub(path, i, i)
        local q = string.sub(path, i + 1, i + 1)
        if c == "[" and (q == '"' or q == "'") then
            local close = string.find(path, q .. "]", i + 2, true)
            if not close then
                table.insert(buf, string.sub(path, i))
                break
            end
            if #buf > 0 then
                table.insert(parts, table.concat(buf))
                buf = {}
            end
            table.insert(parts, string.sub(path, i + 2, close - 1))
            i = close + 2
            if string.sub(path, i, i) == "." then
                i += 1
            end
        elseif c == "." then
            if #buf > 0 then
                table.insert(parts, table.concat(buf))
                buf = {}
            end
            i += 1
        else
            table.insert(buf, c)
            i += 1
        end
    end
    if #buf > 0 then
        table.insert(parts, table.concat(buf))
    end
    return parts
end

local function resolvePath(path: any): Instance?
    if typeof(path) == "Instance" then
        return path
    end
    if type(path) ~= "string" or path == "" then
        return game
    end
    local node: Instance = game
    local first = true
    for _, part in ipairs(splitPath(path)) do
        if first and (part == "game" or part == "Game") then
            first = false
            continue
        end
        first = false
        local nextNode: Instance? = nil
        if node == game then
            local ok, svc = pcall(function()
                return game:GetService(part)
            end)
            if ok and svc then
                nextNode = svc
            end
        end
        if not nextNode then
            nextNode = node:FindFirstChild(part)
        end
        if not nextNode then
            return nil
        end
        node = nextNode
    end
    return node
end

local function pathOf(inst: Instance?): string?
    if not inst then
        return nil
    end
    local ok, full = pcall(function()
        return inst:GetFullName()
    end)
    return ok and full or inst.Name
end

-- Resolve a dotted path below `root` ("Body" or "Wheels.FL").
local function resolveRelative(root: Instance, path: string): Instance?
    local node: Instance = root
    for _, part in ipairs(splitPath(path)) do
        local nextNode = node:FindFirstChild(part)
        if not nextNode then
            return nil
        end
        node = nextNode
    end
    return node
end

-- Resolve an instance reference given as text: relative to `context` first
-- (a child path, then any descendant with that name), then as a full path.
local function resolveRef(raw: string, context: Instance?): Instance?
    if context then
        local rel = resolveRelative(context, raw) or context:FindFirstChild(raw, true)
        if rel then
            return rel
        end
    end
    local abs = resolvePath(raw)
    if abs == game and raw ~= "game" and raw ~= "Game" then
        return nil
    end
    return abs
end

local function r3(n: number): number
    return math.round(n * 1000) / 1000
end

-- ---------------------------------------------------------------------------
-- Value coercion: JSON values -> the property's real Roblox type
-- ---------------------------------------------------------------------------

local function num(v: any): number?
    if type(v) == "number" then
        return v
    end
    if type(v) == "string" then
        return tonumber(v)
    end
    return nil
end

local NAMED_COLORS = {
    white = "#FFFFFF", black = "#000000", red = "#E53935", green = "#43A047", blue = "#1E88E5",
    yellow = "#FDD835", orange = "#FB8C00", purple = "#8E24AA", pink = "#EC407A", brown = "#6D4C41",
    gray = "#9E9E9E", grey = "#9E9E9E", cyan = "#00ACC1", magenta = "#D81B60",
}

local function parseHex(s: string): Color3?
    local hex = string.match(s, "^%s*#?(%x+)%s*$")
    if not hex then
        return nil
    end
    if #hex == 3 then
        local a, b, c = string.sub(hex, 1, 1), string.sub(hex, 2, 2), string.sub(hex, 3, 3)
        hex = a .. a .. b .. b .. c .. c
    end
    if #hex ~= 6 and #hex ~= 8 then
        return nil
    end
    local r = tonumber(string.sub(hex, 1, 2), 16)
    local g = tonumber(string.sub(hex, 3, 4), 16)
    local b = tonumber(string.sub(hex, 5, 6), 16)
    if not (r and g and b) then
        return nil
    end
    return Color3.fromRGB(r, g, b)
end

local function toColor3(v: any): Color3?
    if typeof(v) == "Color3" then
        return v
    end
    if typeof(v) == "BrickColor" then
        return v.Color
    end
    if type(v) == "string" then
        return parseHex(NAMED_COLORS[string.lower(v)] or v)
    end
    if type(v) == "table" then
        local r = num(v[1] or v.r or v.R)
        local g = num(v[2] or v.g or v.G)
        local b = num(v[3] or v.b or v.B)
        if not (r and g and b) then
            return nil
        end
        if r > 1 or g > 1 or b > 1 then
            return Color3.fromRGB(r, g, b)
        end
        return Color3.new(r, g, b)
    end
    return nil
end

local function toVector3(v: any): Vector3?
    if typeof(v) == "Vector3" then
        return v
    end
    if type(v) == "number" then
        return Vector3.new(v, v, v)
    end
    if type(v) == "table" then
        local x, y, z = num(v[1] or v.x or v.X), num(v[2] or v.y or v.Y), num(v[3] or v.z or v.Z)
        if x and y and z then
            return Vector3.new(x, y, z)
        end
    end
    return nil
end

local function toVector2(v: any): Vector2?
    if typeof(v) == "Vector2" then
        return v
    end
    if type(v) == "number" then
        return Vector2.new(v, v)
    end
    if type(v) == "table" then
        local x, y = num(v[1] or v.x or v.X), num(v[2] or v.y or v.Y)
        if x and y then
            return Vector2.new(x, y)
        end
    end
    return nil
end

local function toUDim(v: any): UDim?
    if typeof(v) == "UDim" then
        return v
    end
    if type(v) == "number" then
        return UDim.new(0, v)
    end
    if type(v) == "table" then
        local s, o = num(v[1] or v.scale), num(v[2] or v.offset)
        if s or o then
            return UDim.new(s or 0, o or 0)
        end
    end
    return nil
end

local function toUDim2(v: any): UDim2?
    if typeof(v) == "UDim2" then
        return v
    end
    if type(v) ~= "table" then
        return nil
    end
    if v.scale ~= nil or v.offset ~= nil then
        local s = type(v.scale) == "table" and v.scale or { 0, 0 }
        local o = type(v.offset) == "table" and v.offset or { 0, 0 }
        return UDim2.new(num(s[1]) or 0, num(o[1]) or 0, num(s[2]) or 0, num(o[2]) or 0)
    end
    if #v == 4 then
        local a, b, c, d = num(v[1]), num(v[2]), num(v[3]), num(v[4])
        if a and b and c and d then
            return UDim2.new(a, b, c, d)
        end
    end
    return nil
end

local function toCFrame(v: any): CFrame?
    if typeof(v) == "CFrame" then
        return v
    end
    if type(v) ~= "table" then
        return nil
    end
    if v.position ~= nil or v.rotation ~= nil or v.look_at ~= nil then
        local pos = toVector3(v.position) or Vector3.zero
        local look = toVector3(v.look_at)
        if look then
            return CFrame.lookAt(pos, look)
        end
        local rot = toVector3(v.rotation) or Vector3.zero
        return CFrame.new(pos) * CFrame.fromOrientation(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z))
    end
    if #v == 12 then
        local c = {}
        for i = 1, 12 do
            c[i] = num(v[i]) or 0
        end
        return CFrame.new(table.unpack(c))
    end
    local p = toVector3(v)
    return p and CFrame.new(p) or nil
end

local function toNumberRange(v: any): NumberRange?
    if typeof(v) == "NumberRange" then
        return v
    end
    if type(v) == "number" then
        return NumberRange.new(v)
    end
    if type(v) == "table" then
        local a, b = num(v[1] or v.min), num(v[2] or v.max)
        if a and b then
            return NumberRange.new(math.min(a, b), math.max(a, b))
        end
        if a then
            return NumberRange.new(a)
        end
    end
    return nil
end

-- Keypoints must start at t=0 and end at t=1; missing ends are filled in.
local function toNumberSequence(v: any): NumberSequence?
    if typeof(v) == "NumberSequence" then
        return v
    end
    if type(v) == "number" then
        return NumberSequence.new(v)
    end
    if type(v) ~= "table" or #v == 0 then
        return nil
    end
    if type(v[1]) == "number" then
        if #v == 1 then
            return NumberSequence.new(v[1])
        end
        local kps = {}
        for i, value in ipairs(v) do
            local val = num(value)
            if not val then
                return nil
            end
            table.insert(kps, NumberSequenceKeypoint.new((i - 1) / (#v - 1), val))
        end
        return NumberSequence.new(kps)
    end
    local kps = {}
    for _, kp in ipairs(v) do
        if type(kp) ~= "table" then
            return nil
        end
        local t, val, env = num(kp[1] or kp.time), num(kp[2] or kp.value), num(kp[3] or kp.envelope)
        if not (t and val) then
            return nil
        end
        table.insert(kps, { t = math.clamp(t, 0, 1), v = val, e = env or 0 })
    end
    table.sort(kps, function(a, b)
        return a.t < b.t
    end)
    if kps[1].t > 0 then
        table.insert(kps, 1, { t = 0, v = kps[1].v, e = kps[1].e })
    end
    if kps[#kps].t < 1 then
        table.insert(kps, { t = 1, v = kps[#kps].v, e = kps[#kps].e })
    end
    local out = {}
    for _, kp in ipairs(kps) do
        table.insert(out, NumberSequenceKeypoint.new(kp.t, kp.v, kp.e))
    end
    return NumberSequence.new(out)
end

local function toColorSequence(v: any): ColorSequence?
    if typeof(v) == "ColorSequence" then
        return v
    end
    local single = toColor3(v)
    if single and not (type(v) == "table" and type(v[1]) == "table") then
        return ColorSequence.new(single)
    end
    if type(v) ~= "table" or #v == 0 then
        return nil
    end
    local kps = {}
    local isPairs = type(v[1]) == "table" and type(v[1][1]) == "number" and v[1][2] ~= nil and #v[1] == 2
    if isPairs then
        for _, kp in ipairs(v) do
            local t, c = num(kp[1]), toColor3(kp[2])
            if not (t and c) then
                return nil
            end
            table.insert(kps, { t = math.clamp(t, 0, 1), c = c })
        end
        table.sort(kps, function(a, b)
            return a.t < b.t
        end)
    else
        for i, entry in ipairs(v) do
            local c = toColor3(entry)
            if not c then
                return nil
            end
            table.insert(kps, { t = #v == 1 and 0 or (i - 1) / (#v - 1), c = c })
        end
    end
    if #kps == 1 then
        return ColorSequence.new(kps[1].c)
    end
    if kps[1].t > 0 then
        table.insert(kps, 1, { t = 0, c = kps[1].c })
    end
    if kps[#kps].t < 1 then
        table.insert(kps, { t = 1, c = kps[#kps].c })
    end
    local out = {}
    for _, kp in ipairs(kps) do
        table.insert(out, ColorSequenceKeypoint.new(kp.t, kp.c))
    end
    return ColorSequence.new(out)
end

local function toRect(v: any): Rect?
    if typeof(v) == "Rect" then
        return v
    end
    if type(v) == "table" and #v == 4 then
        local a, b, c, d = num(v[1]), num(v[2]), num(v[3]), num(v[4])
        if a and b and c and d then
            return Rect.new(a, b, c, d)
        end
    end
    return nil
end

local function enumFrom(enumType: any, v: any): EnumItem?
    if typeof(v) == "EnumItem" then
        return v
    end
    if type(v) == "string" then
        local ok, item = pcall(function()
            return enumType[v]
        end)
        if ok and item then
            return item
        end
        local want = string.lower(v)
        for _, it in ipairs(enumType:GetEnumItems()) do
            if string.lower(it.Name) == want then
                return it
            end
        end
    elseif type(v) == "number" then
        for _, it in ipairs(enumType:GetEnumItems()) do
            if it.Value == v then
                return it
            end
        end
    end
    return nil
end

local function toFont(v: any): Font?
    if typeof(v) == "Font" then
        return v
    end
    if typeof(v) == "EnumItem" then
        return Font.fromEnum(v)
    end
    if type(v) == "string" then
        local item = enumFrom(Enum.Font, v)
        if item then
            return Font.fromEnum(item)
        end
        if string.find(v, "rbxasset", 1, true) then
            return Font.new(v)
        end
        local okName, f = pcall(function()
            return Font.fromName(v)
        end)
        return okName and f or nil
    end
    if type(v) == "table" and type(v.family) == "string" then
        local base = toFont(v.family)
        if not base then
            return nil
        end
        local weight = v.weight and enumFrom(Enum.FontWeight, v.weight) or base.Weight
        local style = v.style and enumFrom(Enum.FontStyle, v.style) or base.Style
        return Font.new(base.Family, weight :: any, style :: any)
    end
    return nil
end

local function toBrickColor(v: any): BrickColor?
    if typeof(v) == "BrickColor" then
        return v
    end
    if type(v) == "string" and not string.match(v, "^#") then
        return BrickColor.new(v)
    end
    local c = toColor3(v)
    return c and BrickColor.new(c) or nil
end

local function toPhysicalProperties(v: any): PhysicalProperties?
    if typeof(v) == "PhysicalProperties" then
        return v
    end
    if type(v) == "string" then
        local mat = enumFrom(Enum.Material, v)
        return mat and PhysicalProperties.new(mat :: any) or nil
    end
    if type(v) == "table" then
        local d, f, e = num(v[1] or v.density), num(v[2] or v.friction), num(v[3] or v.elasticity)
        if d and f and e then
            return PhysicalProperties.new(d, f, e, num(v[4] or v.friction_weight) or 1, num(v[5] or v.elasticity_weight) or 1)
        end
    end
    return nil
end

local ASSET_PROPS = {
    Image = true, Texture = true, TextureID = true, TextureId = true, SoundId = true, MeshId = true,
    AnimationId = true, SkyboxBk = true, SkyboxDn = true, SkyboxFt = true, SkyboxLf = true,
    SkyboxRt = true, SkyboxUp = true, SunTextureId = true, MoonTextureId = true, ColorMap = true,
    NormalMap = true, RoughnessMap = true, MetalnessMap = true, HoverImage = true, PressedImage = true,
    ShirtTemplate = true, PantsTemplate = true, Graphic = true, LinkedSource = true,
}

local function assetUrl(v: any): string?
    if type(v) == "number" then
        return "rbxassetid://" .. tostring(math.floor(v))
    end
    if type(v) == "string" and string.match(v, "^%d+$") then
        return "rbxassetid://" .. v
    end
    return nil
end

local CONVERTERS: { [string]: (any) -> any } = {
    Vector3 = toVector3,
    Vector2 = toVector2,
    Color3 = toColor3,
    UDim = toUDim,
    UDim2 = toUDim2,
    CFrame = toCFrame,
    NumberRange = toNumberRange,
    NumberSequence = toNumberSequence,
    ColorSequence = toColorSequence,
    Rect = toRect,
    Font = toFont,
    BrickColor = toBrickColor,
    PhysicalProperties = toPhysicalProperties,
}

-- Convert `raw` to the type of inst[prop]. Returns (value, nil) or (nil, error).
local function coerceForProperty(inst: Instance, prop: string, raw: any, context: Instance?): (any, string?)
    local okRead, current = pcall(function()
        return (inst :: any)[prop]
    end)
    if not okRead then
        return nil, `{inst.ClassName} has no property "{prop}"`
    end
    local t = typeof(current)
    if t == "number" then
        local n = num(raw)
        if n == nil then
            return nil, "expected a number"
        end
        return n, nil
    elseif t == "boolean" then
        if type(raw) == "boolean" then
            return raw, nil
        end
        if raw == "true" or raw == 1 then
            return true, nil
        end
        if raw == "false" or raw == 0 then
            return false, nil
        end
        return nil, "expected true or false"
    elseif t == "string" then
        if ASSET_PROPS[prop] then
            local url = assetUrl(raw)
            if url then
                return url, nil
            end
        end
        if type(raw) == "table" then
            return nil, "expected a string"
        end
        return tostring(raw), nil
    elseif t == "EnumItem" then
        local item = enumFrom((current :: any).EnumType, raw)
        if not item then
            return nil, `no {tostring((current :: any).EnumType)} named {tostring(raw)}`
        end
        return item, nil
    elseif t == "Instance" or t == "nil" then
        if raw == "" or raw == false then
            return nil, nil -- clear the reference
        end
        if type(raw) == "string" then
            local target = resolveRef(raw, context)
            if target then
                return target, nil
            end
            return nil, `no instance at {raw}`
        end
        return raw, nil
    end
    local conv = CONVERTERS[t]
    if conv then
        local v = conv(raw)
        if v == nil then
            return nil, `can't convert {typeof(raw) == "table" and "that list/object" or tostring(raw)} to {t}`
        end
        return v, nil
    end
    return raw, nil
end

-- Set inst[prop] from a JSON value. Returns (true) or (false, error).
local function setProperty(inst: Instance, prop: string, raw: any, context: Instance?): (boolean, string?)
    if prop == "Source" and inst:IsA("LuaSourceContainer") and inst.Parent ~= nil then
        -- A raw .Source write skips the hash guard and can drop an editor tab's unsaved typing.
        return false, "use script write or script edit to change an existing script"
    end
    local value, err = coerceForProperty(inst, prop, raw, context)
    if err then
        return false, err
    end
    local ok, setErr = pcall(function()
        (inst :: any)[prop] = value
    end)
    if not ok then
        return false, tostring(setErr)
    end
    return true, nil
end

-- Attribute values: primitives as-is; everything else as {type, value}.
local ATTRIBUTE_CONVERTERS: { [string]: (any) -> any } = {
    Vector3 = toVector3,
    Vector2 = toVector2,
    Color3 = toColor3,
    UDim = toUDim,
    UDim2 = toUDim2,
    CFrame = toCFrame,
    NumberRange = toNumberRange,
    NumberSequence = toNumberSequence,
    ColorSequence = toColorSequence,
    Rect = toRect,
    BrickColor = toBrickColor,
    Font = toFont,
}

local function coerceAttribute(raw: any): (any, string?)
    local tr = type(raw)
    if tr == "number" or tr == "string" or tr == "boolean" then
        return raw, nil
    end
    if tr == "table" and type(raw.type) == "string" then
        local kind = raw.type
        if kind == "number" then
            local n = num(raw.value)
            return n, n == nil and "expected a number" or nil
        elseif kind == "string" then
            return tostring(raw.value), nil
        elseif kind == "boolean" then
            return raw.value == true or raw.value == "true", nil
        end
        local conv = ATTRIBUTE_CONVERTERS[kind]
        if not conv then
            return nil, `unsupported attribute type {kind}`
        end
        local v = conv(raw.value)
        if v == nil then
            return nil, `can't convert the value to {kind}`
        end
        return v, nil
    end
    return nil, "list/object attribute values need {type, value}, e.g. {type=\"Color3\", value=\"#ff8800\"}"
end

local function serializeValue(v: any): any
    local t = typeof(v)
    if t == "Vector3" then
        return { r3(v.X), r3(v.Y), r3(v.Z) }
    elseif t == "Vector2" then
        return { r3(v.X), r3(v.Y) }
    elseif t == "Color3" then
        return string.format("#%02X%02X%02X", math.round(v.R * 255), math.round(v.G * 255), math.round(v.B * 255))
    elseif t == "BrickColor" then
        return v.Name
    elseif t == "UDim2" then
        return { v.X.Scale, v.X.Offset, v.Y.Scale, v.Y.Offset }
    elseif t == "UDim" then
        return { v.Scale, v.Offset }
    elseif t == "CFrame" then
        local rx, ry, rz = v:ToOrientation()
        return {
            position = { r3(v.X), r3(v.Y), r3(v.Z) },
            rotation = { r3(math.deg(rx)), r3(math.deg(ry)), r3(math.deg(rz)) },
        }
    elseif t == "EnumItem" then
        return v.Name
    elseif t == "Instance" then
        return v:GetFullName()
    elseif t == "NumberRange" then
        return { v.Min, v.Max }
    elseif t == "NumberSequence" then
        local out = {}
        for _, kp in ipairs(v.Keypoints) do
            table.insert(out, { kp.Time, kp.Value })
        end
        return out
    elseif t == "ColorSequence" then
        local out = {}
        for _, kp in ipairs(v.Keypoints) do
            table.insert(out, { kp.Time, string.format("#%02X%02X%02X", math.round(kp.Value.R * 255), math.round(kp.Value.G * 255), math.round(kp.Value.B * 255)) })
        end
        return out
    elseif t == "Font" then
        return { family = v.Family, weight = v.Weight.Name, style = v.Style.Name }
    elseif t == "number" then
        if v ~= v or v == math.huge or v == -math.huge then
            return tostring(v) -- keep the result valid JSON
        end
        return v
    elseif t == "string" or t == "boolean" or v == nil then
        return v
    end
    return tostring(v)
end

-- ---------------------------------------------------------------------------
-- Undo recording helper
-- TryBeginRecording / FinishRecording is the modern API. All writes made
-- between Begin and Finish become ONE undo step. SetWaypoint alone does NOT
-- reliably register changes on the undo stack (especially for run_luau).
-- If `fn` throws, the recording is cancelled, which reverts its changes.
-- A command from a broker session names its steps "[label #tag] name", so a
-- shared Studio's undo can tell whose step is whose.
-- ---------------------------------------------------------------------------

-- The broker `session` ({ id, label, tag, shared }) of the command each thread
-- runs; executeWithTimeout sets it for command-loop commands only.
local sessionByThread: { [thread]: any } = setmetatable({}, { __mode = "k" }) :: any

-- The undo steps this plugin has open (recording id -> true).
local openRecordings: { [any]: boolean } = {}

local function withRecording(name: string, fn: () -> any): any
    local session = sessionByThread[coroutine.running()]
    if session then
        name = "[" .. tostring(session.label) .. " #" .. tostring(session.tag) .. "] " .. name
    end
    local recordingId
    pcall(function()
        recordingId = ChangeHistoryService:TryBeginRecording(name, name)
    end)
    -- In a shared Studio a step another command of this plugin still has open
    -- (one that timed out and is still running) would take these writes into
    -- it, under that session's name: refuse instead of writing unrecorded.
    -- session.recording marks the command's own open step, so nested calls
    -- still run inside it. A recording this plugin does not hold (another
    -- plugin's, or one left open by a plugin reload) can't be waited out: the
    -- write runs unrecorded, as it does for a solo session.
    if not recordingId and session and session.shared == true and not session.recording then
        if next(openRecordings) ~= nil then
            error("RECORDING_BUSY: another command's undo step is still open in this Studio (a command that timed out may still be running). Nothing was changed; check studio who, wait for it to finish, then retry.", 0)
        end
    end
    local own = recordingId ~= nil and session ~= nil and not session.recording
    if own then
        session.recording = true
    end
    if recordingId then
        openRecordings[recordingId] = true
    end

    local success, result = pcall(fn)

    if own then
        session.recording = nil
    end
    if recordingId then
        openRecordings[recordingId] = nil
        pcall(function()
            local op
            if success then
                op = Enum.FinishRecordingOperation.Commit
            else
                op = Enum.FinishRecordingOperation.Cancel
            end
            ChangeHistoryService:FinishRecording(recordingId, op)
        end)
    end

    if not success then
        error(result, 2)
    end
    return result
end

-- A reload kills the command threads; a step one of them had open would stay
-- open until Studio restarts and refuse every later recording. Cancel them.
plugin.Unloading:Connect(function()
    for recordingId in openRecordings do
        pcall(function()
            ChangeHistoryService:FinishRecording(recordingId, Enum.FinishRecordingOperation.Cancel)
        end)
    end
end)

-- ---------------------------------------------------------------------------
-- Command handlers
-- ---------------------------------------------------------------------------

local handlers: { [string]: (any) -> any } = {}

-- -- Broker control commands (delivered on the control loop; never user tools) --

-- Reassign this Studio's id when the broker detects two windows sharing the same
-- persisted MultiAI_StudioId (the "contested" case). The broker hands the second
-- window a fresh GUID; we validate, persist, and mutate the live studioId upvalue
-- so the very next poll's requestHeaders() carries the new id.
handlers.__assign_studio_id = function(payload)
    local newId = payload.studio_id
    if typeof(newId) ~= "string" or not string.match(newId, "^[0-9a-fA-F%-]+$") then
        return { ok = false, error = "invalid studio_id" }
    end
    local len = string.len(newId)
    if len < 8 or len > 64 then
        return { ok = false, error = "studio_id length out of range" }
    end
    pcall(function()
        plugin:SetSetting(STUDIO_ID_KEY, newId)
    end)
    studioId = newId
    refreshStudioLabel()
    return { ok = true, studio_id = studioId }
end

-- Arm the Server-context StopPlaySignal watcher (the RunService:IsServer block
-- near the top of this file) so a second session can stop a play test even while
-- THIS plugin's command loop is yielded inside ExecutePlayModeAsync. Only
-- SetSetting - returns immediately, never blocks the control loop.
handlers.__stop_play = function(_payload)
    pcall(function()
        plugin:SetSetting(MCP_STOP_SIGNAL_KEY, true)
    end)
    return { ok = true }
end

-- -- Undo / redo (Studio's history is shared by every agent and the user) --
-- In a shared Studio a session steps back only over its own "[label #tag]"
-- steps: it stops at the first step that is someone else's.

handlers.undo = function(payload)
    local count = math.clamp(math.floor(tonumber(payload.count) or 1), 1, 50)
    local session = sessionByThread[coroutine.running()]
    local mine = if session and session.shared then " #" .. tostring(session.tag) .. "] " else nil
    local done = 0
    for _ = 1, count do
        if mine then
            local ok, can, step = pcall(function()
                return ChangeHistoryService:GetCanUndo()
            end)
            if not ok or not can then
                break
            end
            if not string.find(tostring(step), mine, 1, true) then
                return { undone = done, error = "UNDO_NOT_YOURS", code = "UNDO_NOT_YOURS", newest_step = step }
            end
        end
        if not pcall(function()
            ChangeHistoryService:Undo()
        end) then
            break
        end
        done += 1
    end
    return { ok = true, undone = done }
end

handlers.redo = function(payload)
    local count = math.clamp(math.floor(tonumber(payload.count) or 1), 1, 50)
    local session = sessionByThread[coroutine.running()]
    local mine = if session and session.shared then " #" .. tostring(session.tag) .. "] " else nil
    local done = 0
    for _ = 1, count do
        if mine then
            local ok, can, step = pcall(function()
                return ChangeHistoryService:GetCanRedo()
            end)
            if not ok or not can then
                break
            end
            if not string.find(tostring(step), mine, 1, true) then
                return { redone = done, error = "REDO_NOT_YOURS", code = "REDO_NOT_YOURS", newest_step = step }
            end
        end
        if not pcall(function()
            ChangeHistoryService:Redo()
        end) then
            break
        end
        done += 1
    end
    return { ok = true, redone = done }
end

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

local function isList(v: any): boolean
    return type(v) == "table" and #v > 0
end

-- A value or a list of values -> a list.
local function listOf(v: any): { any }
    if v == nil then
        return {}
    end
    if type(v) == "table" and (#v > 0 or next(v) == nil) then
        return v
    end
    return { v }
end

-- Resolve many paths. Returns (found instances, missing paths).
local function resolveMany(paths: any): ({ Instance }, { string })
    local found, missing = {}, {}
    for _, p in ipairs(listOf(paths)) do
        local inst = if type(p) == "string" and p ~= "" then resolvePath(p) else nil
        if inst then
            table.insert(found, inst)
        else
            table.insert(missing, tostring(p))
        end
    end
    return found, missing
end

local function v3list(v: Vector3): { number }
    return { r3(v.X), r3(v.Y), r3(v.Z) }
end

-- World-space axis-aligned bounds of a part, a model, or any container.
-- Rotated parts contribute their true extent. Returns (min, max, partCount).
local function computeBounds(inst: Instance): (Vector3?, Vector3?, number)
    local minV: Vector3? = nil
    local maxV: Vector3? = nil
    local count = 0
    local function addPart(p: BasePart)
        if p:IsA("Terrain") then
            return
        end
        count += 1
        local cf, size = p.CFrame, p.Size
        local hx, hy, hz = size.X / 2, size.Y / 2, size.Z / 2
        local xv, yv, zv = cf.XVector, cf.YVector, cf.ZVector
        local ext = Vector3.new(
            math.abs(xv.X) * hx + math.abs(yv.X) * hy + math.abs(zv.X) * hz,
            math.abs(xv.Y) * hx + math.abs(yv.Y) * hy + math.abs(zv.Y) * hz,
            math.abs(xv.Z) * hx + math.abs(yv.Z) * hy + math.abs(zv.Z) * hz
        )
        local lo, hi = cf.Position - ext, cf.Position + ext
        if minV and maxV then
            minV = minV:Min(lo)
            maxV = maxV:Max(hi)
        else
            minV, maxV = lo, hi
        end
    end
    if inst:IsA("BasePart") then
        addPart(inst)
    end
    for _, d in ipairs(inst:GetDescendants()) do
        if d:IsA("BasePart") then
            addPart(d)
        end
    end
    return minV, maxV, count
end

local function boundsTable(inst: Instance): any
    local mn, mx, count = computeBounds(inst)
    if not (mn and mx) then
        return nil
    end
    local size = mx - mn
    return { min = v3list(mn), max = v3list(mx), size = v3list(size), center = v3list(mn + size / 2), parts = count }
end

-- Tables, Instances, and Roblox values -> JSON-safe data (depth- and size-capped).
local function serializeDeep(v: any, depth: number?, budget: { n: number }?): any
    local d = depth or 0
    local b = budget or { n = 0 }
    if type(v) ~= "table" then
        return serializeValue(v)
    end
    if d >= 5 then
        return "{...}"
    end
    local n = #v
    local count = 0
    local isArray = true
    for k in pairs(v) do
        count += 1
        if type(k) ~= "number" or k < 1 or k > n or k % 1 ~= 0 then
            isArray = false
        end
    end
    local out = {}
    if isArray and count == n then
        for i = 1, n do
            b.n += 1
            if b.n > 400 then
                table.insert(out, "...")
                break
            end
            out[i] = serializeDeep(v[i], d + 1, b)
        end
        return out
    end
    for k, val in pairs(v) do
        b.n += 1
        if b.n > 400 then
            out["..."] = "truncated"
            break
        end
        out[tostring(k)] = serializeDeep(val, d + 1, b)
    end
    return out
end

-- Property application order: shape and size before placement, so a Ball's
-- resize or a new Size doesn't move what was just positioned.
local PROP_RANK: { [string]: number } = {
    Shape = 1,
    Size = 2,
    CFrame = 4,
    Pivot = 4,
    Position = 5,
    Orientation = 6,
    Rotation = 6,
}

local function orderedKeys(props: any): { string }
    local keys = {}
    for k in pairs(props) do
        if type(k) == "string" then
            table.insert(keys, k)
        end
    end
    table.sort(keys, function(a, b)
        local ra, rb = PROP_RANK[a] or 3, PROP_RANK[b] or 3
        if ra ~= rb then
            return ra < rb
        end
        return a < b
    end)
    return keys
end

-- Set one property, with conveniences for placement: `Pivot` on any Part or
-- Model, and Position / Orientation / CFrame / Scale on a Model (which has no
-- such properties) move or scale the whole model.
local function setSmart(inst: Instance, key: string, raw: any, context: Instance?): (boolean, string?)
    local isModel = inst:IsA("Model")
    if key == "Pivot" or (isModel and key == "CFrame") then
        if not inst:IsA("PVInstance") then
            return false, `{inst.ClassName} has no pivot`
        end
        local cf = toCFrame(raw)
        if not cf then
            return false, "expected [x,y,z] or {position, rotation}"
        end
        (inst :: any):PivotTo(cf)
        return true, nil
    end
    if isModel and key == "Position" then
        local p = toVector3(raw)
        if not p then
            return false, "expected [x,y,z]"
        end
        local cur = (inst :: any):GetPivot()
        ;(inst :: any):PivotTo(cur.Rotation + p)
        return true, nil
    end
    if isModel and (key == "Orientation" or key == "Rotation") then
        local r = toVector3(raw)
        if not r then
            return false, "expected [rx,ry,rz] degrees"
        end
        local cur = (inst :: any):GetPivot()
        ;(inst :: any):PivotTo(
            CFrame.new(cur.Position) * CFrame.fromOrientation(math.rad(r.X), math.rad(r.Y), math.rad(r.Z))
        )
        return true, nil
    end
    if isModel and key == "Scale" then
        local s = num(raw)
        if not s or s <= 0 then
            return false, "expected a positive number"
        end
        (inst :: any):ScaleTo(s)
        return true, nil
    end
    return setProperty(inst, key, raw, context)
end

-- A string value for a property that currently holds an Instance (or nil) is a
-- reference; references are applied after the whole tree exists.
local function isRefProp(inst: Instance, key: string, raw: any): boolean
    if type(raw) ~= "string" or raw == "" or key == "Pivot" then
        return false
    end
    local ok, cur = pcall(function()
        return (inst :: any)[key]
    end)
    return ok and (cur == nil or typeof(cur) == "Instance")
end

-- Apply a {Prop = value} map. Failures are appended to `errors`. With a
-- `deferred` list, reference properties are queued there instead of set now.
local function applyProps(inst: Instance, props: any, errors: { string }, label: string, context: Instance?, deferred: { any }?)
    if type(props) ~= "table" then
        return
    end
    for _, key in ipairs(orderedKeys(props)) do
        local raw = props[key]
        if key == "Parent" then
            table.insert(errors, `{label}.Parent: use the parent field instead`)
        elseif deferred and isRefProp(inst, key, raw) then
            table.insert(deferred, { inst = inst, key = key, raw = raw, label = label })
        else
            local ok, err = setSmart(inst, key, raw, context)
            if not ok then
                table.insert(errors, `{label}.{key}: {err}`)
            end
        end
    end
end

local function applyDeferred(deferred: { any }, errors: { string }, context: Instance?)
    for _, d in ipairs(deferred) do
        local ok, err = setProperty(d.inst, d.key, d.raw, context)
        if not ok then
            table.insert(errors, `{d.label}.{d.key}: {err}`)
        end
    end
end

local function applyAttributes(inst: Instance, attrs: any, errors: { string }, label: string)
    if type(attrs) ~= "table" then
        return
    end
    for name, raw in pairs(attrs) do
        local v, err = coerceAttribute(raw)
        if err then
            table.insert(errors, `{label}@{name}: {err}`)
        else
            local ok, setErr = pcall(function()
                inst:SetAttribute(tostring(name), v)
            end)
            if not ok then
                table.insert(errors, `{label}@{name}: {setErr}`)
            end
        end
    end
end

local function applyTags(inst: Instance, add: any, remove: any)
    for _, t in ipairs(listOf(add)) do
        inst:AddTag(tostring(t))
    end
    for _, t in ipairs(listOf(remove)) do
        inst:RemoveTag(tostring(t))
    end
end

-- Find a child by class (and optional name) or create it.
local function ensureChild(parent: Instance, className: string, name: string?): Instance
    local existing: Instance? = nil
    for _, c in ipairs(parent:GetChildren()) do
        if c.ClassName == className and (name == nil or c.Name == name) then
            existing = c
            break
        end
    end
    if existing then
        return existing
    end
    local inst = Instance.new(className)
    if name then
        inst.Name = name
    end
    inst.Parent = parent
    return inst
end

-- Result helper: attach `errors` only when there are some.
local function withErrors(result: any, errors: { string }): any
    if #errors > 0 then
        result.errors = errors
        if result.ok == nil then
            result.ok = false
        end
    elseif result.ok == nil then
        result.ok = true
    end
    return result
end

local function studioMode(): string
    if not RunService:IsRunning() then
        return "edit"
    end
    if RunService:IsServer() and RunService:IsClient() then
        return "play_solo"
    end
    return if RunService:IsServer() then "play_server" else "play_client"
end

-- playtest run and start first take a deep snapshot of Workspace named
-- pre-playtest (a playtest wipes the undo history), when it fits the snapshot
-- caps without pushing out one of the agent's own snapshots. Call it before
-- play starts; the returned function adds what happened to the call's result.
local function prePlaytestCheckpoint(): (any) -> any
    local extra: { [string]: any } = {}
    if studioMode() == "edit" then
        -- a snapshot that throws must not keep the playtest from starting
        local ok, r = pcall(handlers.diff_workspace, { action = "snapshot", deep = true, root = "Workspace", name = "pre-playtest", auto = true })
        extra = if not ok
            then { note = `no pre-playtest snapshot: {r}` }
            elseif r.ok
            then { checkpoint = {
                snapshot = "pre-playtest", count = r.count, ms = r.ms,
                skipped = r.skipped, not_restorable = r.not_restorable, evicted = r.evicted,
            } }
            elseif r.error == "too_large"
            then { note = `no pre-playtest snapshot: Workspace holds {r.count} instances, over the {r.max} a deep snapshot takes` }
            elseif r.error == "no_room"
            then { note = `no pre-playtest snapshot: {r.hint}` }
            else { note = `no pre-playtest snapshot: {r.error}` }
    end
    return function(result: any): any
        for k, v in extra do
            result[k] = v
        end
        return result
    end
end

local function vec3FromList3(t: any, default: Vector3?): Vector3?
    if typeof(t) == "table" and #t == 3 then
        return Vector3.new(tonumber(t[1]) or 0, tonumber(t[2]) or 0, tonumber(t[3]) or 0)
    end
    return default
end

local function serializeVec(v: Vector3): { number }
    return v3list(v)
end

local function lineCount(source: string): number
    local _, n = string.gsub(source, "\n", "\n")
    return n + 1
end

local function readProp(inst: Instance, name: string): (boolean, any)
    return pcall(function()
        return (inst :: any)[name]
    end)
end

local MAX_CREATE = 5000

-- Copy `src`, forcing Archivable so Clone() doesn't return nil.
local function cloneOf(src: Instance): Instance?
    local wasArchivable = src.Archivable
    src.Archivable = true
    local copy = src:Clone()
    src.Archivable = wasArchivable
    return copy
end

local function invisiblePart(name: string, size: Vector3, position: Vector3): Part
    local p = Instance.new("Part")
    p.Name = name
    p.Anchored = true
    p.CanCollide = false
    p.CanQuery = false
    p.CanTouch = false
    p.Transparency = 1
    p.Size = size
    p.Position = position
    return p
end

-- -- Script text: one reader, a hash, and the snapshots script revert uses --

-- CRLF -> LF, for every script text that is hashed, compared or written.
local function lfText(s: string): string
    return (string.gsub(s, "\r\n", "\n"))
end

-- A script's text as the agent should see it. GetEditorSource returns the open
-- editor's text (unsaved typing and drafts included); .Source is the fallback.
-- Nil when neither can be read.
local function readScriptSource(s: Instance): string?
    local ok, text = pcall(function()
        return ScriptEditorService:GetEditorSource(s :: any)
    end)
    if not ok or type(text) ~= "string" then
        ok, text = readProp(s, "Source")
    end
    return if ok and type(text) == "string" then lfText(text) else nil
end

local function openInEditor(s: Instance): boolean
    local ok, doc = pcall(function(): any
        return ScriptEditorService:FindScriptDocument(s :: any)
    end)
    return ok and doc ~= nil
end

-- FNV-1a 32-bit of `text`, as 8 lowercase hex digits. The prime 16777619 is
-- 2^24 + 403, so h * prime mod 2^32 = (h << 24) + h * 403, exact in a double.
local function fnv1a(text: string): string
    local h = 2166136261
    local n = #text
    for i = 1, n, 4096 do
        for _, b in { string.byte(text, i, math.min(i + 4095, n)) } do
            h = bit32.bxor(h, b)
            h = (bit32.lshift(h, 24) + h * 403) % 4294967296
        end
    end
    return string.format("%08x", h)
end

-- Script texts keyed by path and hash, least recently used dropped first once
-- there are more than `maxEntries` or they hold more than `maxBytes`.
local function newSnapshotCache(maxEntries: number, maxBytes: number)
    local entries: { { path: string, hash: string, text: string } } = {}
    local bytes = 0
    local function find(path: string, hash: string): number?
        for i, e in entries do
            if e.path == path and e.hash == hash then
                return i
            end
        end
        return nil
    end
    return {
        put = function(path: string, hash: string, text: string)
            if #text > maxBytes then
                return
            end
            local at = find(path, hash)
            if at then
                bytes -= #entries[at].text
                table.remove(entries, at)
            end
            table.insert(entries, { path = path, hash = hash, text = text })
            bytes += #text
            while #entries > maxEntries or bytes > maxBytes do
                bytes -= #entries[1].text
                table.remove(entries, 1)
            end
        end,
        get = function(path: string, hash: string): string?
            local at = find(path, hash)
            if not at then
                return nil
            end
            local e = entries[at]
            table.remove(entries, at)
            table.insert(entries, e)
            return e.text
        end,
        hashes = function(path: string): { string }
            local out = {}
            for i = #entries, 1, -1 do
                if entries[i].path == path then
                    table.insert(out, entries[i].hash)
                end
            end
            return out
        end,
        size = function(): (number, number)
            return #entries, bytes
        end,
    }
end

-- read_script and every script write store texts here; script revert restores them.
local scriptSnapshots = newSnapshotCache(32, 2 * 1024 * 1024)

local WRITE_SECONDS = 15 -- UpdateSourceAsync waits while Studio's Script Injection prompt is up
local RETRY_DELAYS = { 0.1, 0.25, 0.5 }
local PERMISSION_HINT = "Click Allow on Studio's Script Injection prompt for this plugin, then retry"

-- Write a script through ScriptEditorService:UpdateSourceAsync, which also
-- reaches an open editor tab, drafts and Team Create. computeNew(current)
-- returns the new text, or nil and an error result; it runs inside the
-- callback, which must not yield and may run more than once. With `expected`
-- (a hash) the write is refused when the script holds anything else. Returns
-- {before, after, warning?}, {conflict = the current text}, or an error result.
local function writeScriptSource(s: Instance, computeNew: (string) -> (string?, any), expected: string?, deadline: number): any
    if deadline - os.clock() < 1 then
        -- Not tried: waiting on UpdateSourceAsync now would read as the injection prompt.
        return { error = "out_of_time", hint = "Nothing was written: the call ran out of time before this write (earlier ones took it). Retry it." }
    end
    local refusal: any = nil
    local before: string? = nil
    local intended: string? = nil
    local cancelled = false
    local function callback(oldContent: any): string?
        refusal, before, intended = nil, nil, nil
        if cancelled then
            return nil -- the call already gave up waiting; a late Allow must not write
        end
        local old = lfText(tostring(oldContent))
        if expected and fnv1a(old) ~= expected then
            refusal = { conflict = old }
            return nil
        end
        local new, err = computeNew(old)
        if new == nil then
            refusal = err or { error = "nothing to write" }
            return nil
        end
        before, intended = old, new
        return new
    end
    local lastErr = "UpdateSourceAsync failed"
    local wrote = false
    for attempt = 1, #RETRY_DELAYS + 1 do
        if attempt > 1 then
            task.wait(RETRY_DELAYS[attempt - 1]) -- a script Studio just opened can be busy
        end
        refusal, before, intended = nil, nil, nil
        local done, ok, err = false, false, nil
        task.spawn(function()
            ok, err = pcall(function()
                ScriptEditorService:UpdateSourceAsync(s :: any, callback)
            end)
            done = true
        end)
        while not done and os.clock() < deadline do
            task.wait(0.05)
        end
        if not done then
            cancelled = true
            if intended ~= nil then
                -- Studio already took the new text from the callback: a late Allow can still store it.
                return {
                    error = "write_pending",
                    intended_hash = fnv1a(intended),
                    hint = "Studio has the new text but hasn't stored it yet (its Script Injection prompt may be up). It can still land after Allow: explore read_script before you retry.",
                }
            end
            return { error = "permission_pending", hint = PERMISSION_HINT }
        end
        if refusal then
            return refusal
        end
        if ok and intended ~= nil then
            wrote = true
            break
        end
        lastErr = if ok then "UpdateSourceAsync didn't call back" else tostring(err)
        if os.clock() >= deadline then
            break
        end
    end
    local warning: string? = nil
    if not wrote then
        if openInEditor(s) then
            -- Setting .Source under an open tab is the data-loss bug this guards against.
            return {
                error = `couldn't write through the script editor ({lastErr}); the script is open in an editor tab, so .Source was left alone`,
                hint = "Retry. If it keeps failing, ask the user to close the script's tab.",
            }
        end
        local current = readScriptSource(s) or ""
        if expected and fnv1a(current) ~= expected then
            return { conflict = current }
        end
        local new, err = computeNew(current)
        if new == nil then
            return err
        end
        local okSet, setErr = pcall(function()
            (s :: any).Source = new
        end)
        if not okSet then
            return { error = `couldn't write the script: {lastErr}; setting .Source: {setErr}` }
        end
        before, intended = current, new
        warning = `the script editor refused the write ({lastErr}), so .Source was set instead`
    end
    local after = readScriptSource(s)
    if after ~= intended then
        task.wait(0.1) -- in case an open tab takes a moment to show the new text
        after = readScriptSource(s)
    end
    if after == nil or after ~= intended then
        return {
            error = "write_mismatch",
            stored_hash = if after then fnv1a(after) else nil,
            intended_hash = fnv1a(intended or ""),
            hint = "The script holds different text than was written: explore read_script to see what it holds.",
        }
    end
    return { before = before, after = after, warning = warning }
end

-- What `playtest run` injects (gameplay-03): the server runner, and with
-- client_code a client runner `__MCP_Client_<nonce>` in StarterPlayerScripts
-- and its channel `__MCP_Chan_<nonce>` in ReplicatedStorage.
local TEST_SCRIPT_NAME = "MCPTestScript"
local CLIENT_PREFIX = "__MCP_Client_"
local CHAN_PREFIX = "__MCP_Chan_"

-- Deletes what earlier runs left in the open place (a crash or a plugin
-- reload mid-run, a copy saved mid-run); returns how many. `playtest run`
-- calls it before and after each run, and `playtest start` before its test.
local function clearRunLeftovers(): number
    local removed = 0
    for _, child in game:GetService("ServerScriptService"):GetChildren() do
        if child.Name == TEST_SCRIPT_NAME then
            child:Destroy()
            removed += 1
        end
    end
    local containers: { Instance } = { game:GetService("ReplicatedStorage") }
    local starterScripts = game:GetService("StarterPlayer"):FindFirstChildOfClass("StarterPlayerScripts")
    if starterScripts then
        table.insert(containers, starterScripts)
    end
    for _, container in containers do
        for _, child in container:GetChildren() do
            local name = child.Name
            if string.sub(name, 1, #CLIENT_PREFIX) == CLIENT_PREFIX or string.sub(name, 1, #CHAN_PREFIX) == CHAN_PREFIX then
                child:Destroy()
                removed += 1
            end
        end
    end
    return removed
end

-- `s` cut to at most `cap` bytes, never inside a UTF-8 sequence; true when cut.
local function vetCut(s: string, cap: number): (string, boolean)
    if #s <= cap then
        return s, false
    end
    local j = cap
    local k = j
    while k > 1 and k > j - 3 do
        local b = string.byte(s, k)
        if b < 0x80 or b >= 0xC0 then
            break
        end
        k -= 1
    end
    local lead = string.byte(s, k)
    local need = if lead >= 0xF0 then 4 elseif lead >= 0xE0 then 3 elseif lead >= 0xC0 then 2 else 1
    if k + need - 1 > j then
        j = k - 1
    end
    return string.sub(s, 1, j), true
end

-- `s` with every byte that isn't valid UTF-8 shown as \xHH, newlines kept so
-- line numbers hold; true when anything was escaped.
local function vetEscape(s: string): (string, boolean)
    if utf8.len(s) then
        return s, false
    end
    local parts = {}
    local i = 1
    while i <= #s do
        local n, bad = utf8.len(s, i)
        if n or not bad then
            table.insert(parts, string.sub(s, i))
            break
        end
        table.insert(parts, string.sub(s, i, bad - 1))
        table.insert(parts, string.format("\\x%02X", string.byte(s, bad)))
        i = bad + 1
    end
    return table.concat(parts), true
end

-- Bytes of a text the server scans for lures before any display cut (ui
-- inspect texts, asset info's Description), sent when the payload asks (scan).
local TEXT_SCAN_CAP = 4096

-- The third-party mark (security-03): `inst` or an ancestor has the
-- SourceAssetId attribute an asset insert stamps, or sits in a
-- ServerStorage.Quarantine_<digits> folder. Never the native
-- Instance.SourceAssetId property: it is hidden from plugins.
local function isThirdParty(inst: Instance): boolean
    local node: Instance? = inst
    while node and node ~= game do
        if node:GetAttribute("SourceAssetId") ~= nil then
            return true
        end
        local parent = node.Parent
        if parent and parent.ClassName == "ServerStorage" and string.match(node.Name, "^Quarantine_%d+$") then
            return true
        end
        node = parent
    end
    return false
end

-- ---------------------------------------------------------------------------
-- explore: read-only views of the place
-- ---------------------------------------------------------------------------
do

local function pathFromList(list: any): { Instance }
    local out = {}
    if typeof(list) == "table" then
        for _, p in ipairs(list) do
            local inst = resolvePath(tostring(p))
            if inst then
                table.insert(out, inst)
            end
        end
    end
    return out
end

handlers.plugin_info = function(_payload)
    return {
        version = PLUGIN_VERSION,
        mode = studioMode(),
        place = game.Name,
        place_id = game.PlaceId,
        -- the place's owner (0 while unpublished): asset kit_audit compares place ids' creators with it
        -- ("Enum.CreatorType.User" / "...Group"; the server keeps the last part)
        creator_id = game.CreatorId,
        creator_type = tostring(game.CreatorType),
        studio_label = studioLabel,
    }
end

-- Children of `parent` as "Name [Class]" lines; repeated leaves collapse into
-- "Name [Class] x N" so a folder of 200 coins stays one line.
local function childSummary(parent: Instance, cap: number): ({ string }, number)
    local groups: { [string]: number } = {}
    local order: { string } = {}
    local kids = parent:GetChildren()
    for _, c in ipairs(kids) do
        local key = `{c.Name} [{c.ClassName}]`
        if not groups[key] then
            groups[key] = 0
            table.insert(order, key)
        end
        groups[key] += 1
    end
    local out = {}
    for i, key in ipairs(order) do
        if i > cap then
            table.insert(out, `... +{#order - cap} more`)
            break
        end
        table.insert(out, if groups[key] > 1 then `{key} x{groups[key]}` else key)
    end
    return out, #kids
end

handlers.workspace_overview = function(_payload)
    local function countBy(parent: Instance): { [string]: number }
        local counts = { Parts = 0, Models = 0, Scripts = 0, LocalScripts = 0, ModuleScripts = 0, Guis = 0, Sounds = 0, Lights = 0, Emitters = 0 }
        for _, d in ipairs(parent:GetDescendants()) do
            if d:IsA("BasePart") then
                counts.Parts += 1
            elseif d:IsA("Model") then
                counts.Models += 1
            elseif d:IsA("LocalScript") then
                counts.LocalScripts += 1
            elseif d:IsA("Script") then
                counts.Scripts += 1
            elseif d:IsA("ModuleScript") then
                counts.ModuleScripts += 1
            elseif d:IsA("LayerCollector") then
                counts.Guis += 1
            elseif d:IsA("Sound") then
                counts.Sounds += 1
            elseif d:IsA("Light") then
                counts.Lights += 1
            elseif d:IsA("ParticleEmitter") then
                counts.Emitters += 1
            end
        end
        for k, v in pairs(counts) do
            if v == 0 then
                counts[k] = nil
            end
        end
        return counts
    end

    local services = {}
    for _, name in ipairs({
        "Workspace", "ServerScriptService", "ServerStorage", "ReplicatedStorage", "ReplicatedFirst",
        "StarterGui", "StarterPlayer", "StarterPack", "Lighting", "SoundService", "Teams",
    }) do
        local ok, svc = pcall(function()
            return game:GetService(name)
        end)
        if ok and svc then
            local children, total = childSummary(svc, 40)
            if total > 0 then
                services[name] = { counts = countBy(svc), children = children }
            end
        end
    end

    local tagCounts = {}
    for _, tag in ipairs(CollectionService:GetAllTags()) do
        tagCounts[tag] = #CollectionService:GetTagged(tag)
    end

    local Lighting = game:GetService("Lighting")
    return {
        place = game.Name,
        mode = studioMode(),
        services = services,
        tags = tagCounts,
        lighting = {
            ClockTime = r3(Lighting.ClockTime),
            atmosphere = Lighting:FindFirstChildOfClass("Atmosphere") ~= nil,
            sky = Lighting:FindFirstChildOfClass("Sky") ~= nil,
        },
    }
end

handlers.get_tree = function(payload)
    local node = resolvePath(payload.path or "game.Workspace")
    if not node then
        return { error = "path not found: " .. tostring(payload.path) }
    end
    local depth = math.clamp(math.floor(tonumber(payload.depth) or 2), 1, 6)
    local lines = {}
    local truncated = false

    local function label(inst: Instance): string
        local s = `{inst.Name} [{inst.ClassName}]`
        if inst:IsA("LuaSourceContainer") then
            local src = readScriptSource(inst)
            if src then
                s ..= ` ({lineCount(src)} lines)`
            end
            if inst:IsA("BaseScript") and not (inst :: any).Enabled then
                s ..= " disabled"
            end
        end
        return s
    end

    local function walk(inst: Instance, indent: number, remaining: number)
        if #lines >= 400 then
            truncated = true
            return
        end
        table.insert(lines, string.rep("  ", indent) .. label(inst))
        if remaining <= 0 then
            local n = #inst:GetChildren()
            if n > 0 then
                lines[#lines] ..= ` +{n} children`
            end
            return
        end
        -- Collapse repeated leaves (same name + class, no children).
        local seen: { [string]: number } = {}
        local kids = inst:GetChildren()
        for _, c in ipairs(kids) do
            if #c:GetChildren() == 0 then
                local key = c.Name .. "\0" .. c.ClassName
                seen[key] = (seen[key] or 0) + 1
            end
        end
        local printed: { [string]: boolean } = {}
        for _, c in ipairs(kids) do
            local key = c.Name .. "\0" .. c.ClassName
            if (seen[key] or 0) > 2 then
                if not printed[key] then
                    printed[key] = true
                    table.insert(lines, string.rep("  ", indent + 1) .. `{label(c)} x{seen[key]}`)
                end
            else
                walk(c, indent + 1, remaining - 1)
            end
            if truncated then
                return
            end
        end
    end
    walk(node, 0, depth)
    return { tree = table.concat(lines, "\n"), truncated = truncated or nil }
end

-- -- inspect ----------------------------------------------------------------

-- Always shown for these classes (when the instance IsA the class).
local KEY_PROPS: { { any } } = {
    { "BasePart", { "Size", "Position", "Orientation", "Anchored", "CanCollide", "Material", "Color", "Transparency" } },
    { "MeshPart", { "MeshId", "TextureID" } },
    { "Model", { "PrimaryPart" } },
    { "GuiObject", { "Size", "Position", "AnchorPoint", "Visible", "BackgroundColor3", "BackgroundTransparency", "ZIndex", "LayoutOrder" } },
    { "TextLabel", { "Text", "TextColor3", "TextSize", "TextScaled", "FontFace" } },
    { "TextButton", { "Text", "TextColor3", "TextSize", "TextScaled", "FontFace" } },
    { "TextBox", { "Text", "PlaceholderText", "TextColor3", "TextSize", "FontFace" } },
    { "ImageLabel", { "Image", "ImageColor3", "ImageTransparency", "ScaleType" } },
    { "ImageButton", { "Image", "ImageColor3", "ImageTransparency", "ScaleType" } },
    { "LayerCollector", { "Enabled", "ZIndexBehavior" } },
    { "ScreenGui", { "ResetOnSpawn", "IgnoreGuiInset", "DisplayOrder" } },
    { "BillboardGui", { "Adornee", "AlwaysOnTop", "StudsOffset", "MaxDistance" } },
    { "SurfaceGui", { "Adornee", "Face", "SizingMode", "PixelsPerStud" } },
    { "BaseScript", { "Enabled" } },
    { "Script", { "RunContext" } },
    { "Sound", { "SoundId", "Volume", "Looped", "Playing", "PlaybackSpeed", "SoundGroup", "TimeLength" } },
    { "SoundGroup", { "Volume" } },
    { "ParticleEmitter", { "Enabled", "Rate", "Lifetime", "Speed", "Size", "Color", "Texture" } },
    { "Light", { "Enabled", "Brightness", "Range", "Color", "Shadows" } },
    { "Humanoid", { "Health", "MaxHealth", "WalkSpeed", "JumpPower", "RigType", "HipHeight" } },
    { "JointInstance", { "Part0", "Part1", "C0", "C1" } },
    { "WeldConstraint", { "Part0", "Part1" } },
    { "Constraint", { "Attachment0", "Attachment1", "Enabled" } },
    { "Attachment", { "Position", "Orientation", "WorldPosition" } },
    { "Camera", { "CFrame", "FieldOfView" } },
    { "KeyframeSequence", { "Loop", "Priority" } },
    { "Animation", { "AnimationId" } },
    { "ValueBase", { "Value" } },
    { "Beam", { "Attachment0", "Attachment1", "Color", "Width0", "Width1", "Texture" } },
    { "Trail", { "Attachment0", "Attachment1", "Color", "Lifetime" } },
    { "Decal", { "Texture", "Face", "Color3", "Transparency" } },
    { "ProximityPrompt", { "ActionText", "ObjectText", "HoldDuration", "KeyboardKeyCode", "MaxActivationDistance" } },
    { "ClickDetector", { "MaxActivationDistance" } },
    { "Tool", { "RequiresHandle", "CanBeDropped", "ToolTip" } },
    { "SpawnLocation", { "Neutral", "TeamColor" } },
    { "SurfaceAppearance", { "ColorMap", "NormalMap", "RoughnessMap", "MetalnessMap" } },
}

-- Shown only when they differ from a fresh instance of the same class.
local EXTRA_PROPS = {
    "Locked", "CastShadow", "Reflectance", "CanTouch", "CanQuery", "Massless", "CollisionGroup",
    "CustomPhysicalProperties", "Shape", "RenderFidelity", "CollisionFidelity", "DoubleSided",
    "AutomaticSize", "ClipsDescendants", "Rotation", "BorderSizePixel", "Active", "Interactable",
    "Selectable", "SizeConstraint", "TextXAlignment", "TextYAlignment", "TextWrapped", "RichText",
    "TextTransparency", "TextStrokeTransparency", "TextStrokeColor3", "LineHeight", "TextTruncate",
    "SliceCenter", "SliceScale", "TileSize", "ImageRectOffset", "ImageRectSize", "ResampleMode",
    "CanvasSize", "AutomaticCanvasSize", "ScrollBarThickness", "ScrollingDirection", "ClearTextOnFocus",
    "MultiLine", "AutoButtonColor", "Modal", "MaxVisibleGraphemes", "LightEmission", "LightInfluence",
    "ZOffset", "RotSpeed", "SpreadAngle", "Acceleration", "Drag", "EmissionDirection", "Squash",
    "Angle", "RollOffMinDistance", "RollOffMaxDistance", "RollOffMode", "PlayOnRemove",
    "ExtentsOffset", "AutoRotate", "UseJumpPower", "JumpHeight", "MaxSlopeAngle", "Sit",
    "PlatformStand", "DisplayName", "TextureID", "Style", "Value",
}

local defaultInstances: { [string]: any } = {}

local function defaultOf(className: string): Instance?
    local cached = defaultInstances[className]
    if cached == nil then
        local ok, inst = pcall(function()
            return Instance.new(className)
        end)
        cached = if ok and inst then inst else false
        defaultInstances[className] = cached
    end
    return if cached then cached else nil
end

local function inspectOne(inst: Instance, only: { string }?): any
    local props: { [string]: any } = {}
    local seen: { [string]: boolean } = {}
    local function add(name: string)
        if seen[name] then
            return
        end
        seen[name] = true
        local ok, v = readProp(inst, name)
        if ok and v ~= nil then
            props[name] = serializeValue(v)
        end
    end

    if only and #only > 0 then
        for _, name in ipairs(only) do
            local ok, v = readProp(inst, name)
            if ok then
                props[name] = serializeValue(v)
            else
                props[name] = "(no such property)"
            end
        end
    else
        for _, entry in ipairs(KEY_PROPS) do
            if inst:IsA(entry[1]) then
                for _, name in ipairs(entry[2]) do
                    add(name)
                end
            end
        end
        local base = defaultOf(inst.ClassName)
        if base then
            for _, name in ipairs(EXTRA_PROPS) do
                if not seen[name] then
                    local ok, v = readProp(inst, name)
                    local okBase, bv = readProp(base, name)
                    if ok and okBase and v ~= bv then
                        seen[name] = true
                        props[name] = serializeValue(v)
                    end
                end
            end
        end
    end

    local out: any = { path = pathOf(inst), class = inst.ClassName, props = props, third_party = isThirdParty(inst) or nil }

    local attrs = inst:GetAttributes()
    if next(attrs) ~= nil then
        local a = {}
        for k, v in pairs(attrs) do
            a[k] = serializeValue(v)
        end
        out.attributes = a
    end
    local tags = inst:GetTags()
    if #tags > 0 then
        out.tags = tags
    end

    local children, total = childSummary(inst, 15)
    if total > 0 then
        out.children = children
        out.child_count = total
    end

    if inst:IsA("PVInstance") or inst:IsA("Folder") then
        out.bounds = boundsTable(inst)
    end
    if inst:IsA("Model") then
        out.pivot = serializeValue((inst :: any):GetPivot())
        local s = (inst :: any):GetScale()
        if math.abs(s - 1) > 1e-4 then
            out.scale = r3(s)
        end
    end
    if inst:IsA("LuaSourceContainer") then
        local src = readScriptSource(inst)
        if src then
            out.lines = lineCount(src)
        end
    end
    if inst:IsA("GuiBase2d") then
        local ap, as = (inst :: any).AbsolutePosition, (inst :: any).AbsoluteSize
        out.absolute = { position = serializeValue(ap), size = serializeValue(as) }
    end
    return out
end

handlers.inspect = function(payload)
    local items = {}
    for _, p in ipairs(listOf(payload.paths)) do
        local inst = if type(p) == "string" and p ~= "" then resolvePath(p) else nil
        if inst then
            table.insert(items, inspectOne(inst, payload.properties))
        else
            table.insert(items, { path = tostring(p), exists = false })
        end
    end
    return { items = items }
end

-- -- find -------------------------------------------------------------------

local function sameValue(actual: any, want: any): boolean
    if type(want) ~= "table" then
        return actual == want or tostring(serializeValue(actual)) == tostring(want)
    end
    local okA, a = pcall(function()
        return HttpService:JSONEncode(serializeValue(actual))
    end)
    local okB, b = pcall(function()
        return HttpService:JSONEncode(want)
    end)
    return okA and okB and a == b
end

handlers.find = function(payload)
    local root = resolvePath(payload.root or "game")
    if not root then
        return { error = "root not found: " .. tostring(payload.root) }
    end
    local maxResults = math.clamp(math.floor(tonumber(payload.max_results) or 50), 1, 500)
    local nameRaw = payload.name
    local classFilter = payload.class_name
    local attr = payload.attribute
    local matchMode = payload.match or "substring"

    local nameMatcher: ((string) -> boolean)? = nil
    if type(nameRaw) == "string" and nameRaw ~= "" then
        if matchMode == "exact" then
            nameMatcher = function(s)
                return s == nameRaw
            end
        elseif matchMode == "pattern" then
            if not pcall(string.find, "", nameRaw) then
                return { error = "invalid Luau pattern: " .. nameRaw }
            end
            nameMatcher = function(s)
                return string.find(s, nameRaw) ~= nil
            end
        else
            local lower = string.lower(nameRaw)
            nameMatcher = function(s)
                return string.find(string.lower(s), lower, 1, true) ~= nil
            end
        end
    end

    local candidates: { Instance }
    if type(payload.tag) == "string" and payload.tag ~= "" then
        candidates = {}
        for _, inst in ipairs(CollectionService:GetTagged(payload.tag)) do
            if root == game or inst:IsDescendantOf(root) then
                table.insert(candidates, inst)
            end
        end
    else
        candidates = root:GetDescendants()
    end

    local results = {}
    local truncated = false
    for _, inst in ipairs(candidates) do
        local ok = true
        if nameMatcher and not nameMatcher(inst.Name) then
            ok = false
        end
        if ok and type(classFilter) == "string" and classFilter ~= "" then
            local okIsA, isA = pcall(function()
                return inst:IsA(classFilter)
            end)
            ok = okIsA and isA
        end
        if ok and type(attr) == "string" and attr ~= "" then
            local v = inst:GetAttribute(attr)
            ok = v ~= nil and (not payload.has_value or sameValue(v, payload.value))
        end
        if ok then
            if #results >= maxResults then
                truncated = true
                break
            end
            table.insert(results, { path = pathOf(inst), class = inst.ClassName })
        end
    end
    return { results = results, count = #results, truncated = truncated or nil }
end

handlers.get_selection = function(_payload)
    local items = {}
    for _, item in ipairs(Selection:Get()) do
        table.insert(items, { path = pathOf(item), class = item.ClassName })
    end
    return { selection = items, count = #items }
end

handlers.read_script = function(payload)
    local inst = resolvePath(payload.path)
    if not inst then
        return { error = "path not found: " .. tostring(payload.path) }
    end
    if not inst:IsA("LuaSourceContainer") then
        return { error = inst.ClassName .. " is not a Script/LocalScript/ModuleScript" }
    end
    local source = readScriptSource(inst)
    if not source then
        return { error = "can't read the source of " .. tostring(pathOf(inst)) }
    end
    local hash = fnv1a(source)
    scriptSnapshots.put(pathOf(inst) :: string, hash, source)
    local lines = string.split(source, "\n")
    local total = #lines
    local offset = tonumber(payload.offset)
    local limit = tonumber(payload.limit)
    local text = source
    local startIdx, endIdx = 1, total
    if offset or limit then
        startIdx = math.clamp(math.floor(offset or 1), 1, math.max(total, 1))
        endIdx = math.min(total, startIdx + math.max(1, math.floor(limit or total)) - 1)
        text = table.concat(lines, "\n", startIdx, endIdx)
    end
    return {
        path = pathOf(inst),
        class = inst.ClassName,
        source = text,
        total_lines = total,
        from_line = if offset or limit then startIdx else nil,
        to_line = if offset or limit then endIdx else nil,
        hash = hash,
        open_in_editor = openInEditor(inst),
        third_party = isThirdParty(inst) or nil,
    }
end

-- script_grep: plain-text (default) or Luau-pattern search across every script.
-- Each hit says whether its script is third-party (isThirdParty).
handlers.script_grep = function(payload)
    local pattern = payload.pattern
    if typeof(pattern) ~= "string" or pattern == "" then
        return { error = "pattern is required" }
    end
    local mode = tostring(payload.pattern_mode or "plain")
    if mode ~= "plain" and mode ~= "pattern" then
        return { error = "pattern_mode must be 'plain' or 'pattern'" }
    end
    if mode == "pattern" and not pcall(string.find, "", pattern) then
        return { error = "invalid Luau pattern: " .. tostring(pattern) }
    end
    local plainText = mode == "plain"
    local maxResults = math.clamp(math.floor(tonumber(payload.max_results) or 50), 1, 200)
    local matches = {}
    local truncated = false

    local function searchContainer(container: Instance)
        for _, inst in ipairs(container:GetDescendants()) do
            if truncated then
                break
            end
            if inst:IsA("LuaSourceContainer") then
                local src = readScriptSource(inst)
                if src then
                    local thirdParty: boolean? = nil
                    for lineNo, line in ipairs(string.split(src, "\n")) do
                        if string.find(line, pattern, 1, plainText) then
                            if thirdParty == nil then
                                thirdParty = isThirdParty(inst)
                            end
                            table.insert(matches, { path = pathOf(inst), line = lineNo, text = string.sub(line, 1, 200), third_party = thirdParty or nil })
                            if #matches >= maxResults then
                                truncated = true
                                break
                            end
                        end
                    end
                end
            end
        end
    end

    for _, svcName in ipairs({
        "Workspace", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui",
        "StarterPack", "StarterPlayer", "Lighting", "SoundService", "ReplicatedFirst",
    }) do
        local ok, svc = pcall(function()
            return game:GetService(svcName)
        end)
        if ok and svc then
            searchContainer(svc)
        end
        if truncated then
            break
        end
    end
    return { matches = matches, count = #matches, truncated = truncated or nil }
end

handlers.raycast = function(payload)
    local from = vec3FromList3(payload.from)
    local to = vec3FromList3(payload.to)
    if not from then
        return { error = "missing `from` [x,y,z]" }
    end
    local direction: Vector3
    if to then
        direction = to - from
    else
        local dir = vec3FromList3(payload.direction)
        local distance = tonumber(payload.distance) or 100
        if not dir or dir.Magnitude == 0 then
            return { error = "need either `to` or `direction` [+ distance]" }
        end
        direction = dir.Unit * distance
    end
    local params = RaycastParams.new()
    local mode = string.lower(tostring(payload.filter_mode or "exclude"))
    params.FilterType = if mode == "include" then Enum.RaycastFilterType.Include else Enum.RaycastFilterType.Exclude
    params.FilterDescendantsInstances = pathFromList(payload.filter)
    params.IgnoreWater = payload.ignore_water == true

    local result = workspace:Raycast(from, direction, params)
    if not result then
        return { hit = false }
    end
    return {
        hit = true,
        path = pathOf(result.Instance),
        position = serializeVec(result.Position),
        normal = serializeVec(result.Normal),
        distance = r3(result.Distance),
        material = result.Material.Name,
    }
end

handlers.get_parts_in_region = function(payload)
    local params = OverlapParams.new()
    local mode = string.lower(tostring(payload.filter_mode or "exclude"))
    params.FilterType = if mode == "include" then Enum.RaycastFilterType.Include else Enum.RaycastFilterType.Exclude
    params.FilterDescendantsInstances = pathFromList(payload.filter)
    params.MaxParts = math.clamp(math.floor(tonumber(payload.max_parts) or 200), 1, 2000)

    local parts: { BasePart }
    if payload.center and payload.radius then
        local c = vec3FromList3(payload.center)
        local r = tonumber(payload.radius)
        if not c or not r then
            return { error = "bad center/radius" }
        end
        parts = workspace:GetPartBoundsInRadius(c, r, params)
    elseif payload.min and payload.max then
        local mn = vec3FromList3(payload.min)
        local mx = vec3FromList3(payload.max)
        if not mn or not mx then
            return { error = "bad min/max" }
        end
        parts = workspace:GetPartBoundsInBox(CFrame.new((mn + mx) * 0.5), (mx - mn):Abs(), params)
    else
        return { error = "need either {center, radius} or {min, max}" }
    end

    local results = {}
    for _, p in ipairs(parts) do
        table.insert(results, { path = pathOf(p), class = p.ClassName, position = serializeVec(p.Position), size = serializeVec(p.Size) })
    end
    return { count = #results, results = results }
end

handlers.find_path = function(payload)
    local start = vec3FromList3(payload.start)
    local goal = vec3FromList3(payload.goal)
    if not start or not goal then
        return { error = "need `start` and `goal` as [x,y,z]" }
    end
    local agent = if type(payload.agent) == "table" then payload.agent else {}
    local path = PathfindingService:CreatePath({
        AgentRadius = tonumber(agent.radius) or 2,
        AgentHeight = tonumber(agent.height) or 5,
        AgentCanJump = agent.can_jump ~= false,
        AgentJumpHeight = tonumber(agent.jump_height) or 7.2,
        AgentMaxSlope = tonumber(agent.max_slope) or 45,
        WaypointSpacing = tonumber(agent.waypoint_spacing) or math.huge,
    })
    local ok, err = pcall(function()
        path:ComputeAsync(start, goal)
    end)
    if not ok then
        return { error = "ComputeAsync failed: " .. tostring(err) }
    end
    local serial = {}
    for _, wp in ipairs(path:GetWaypoints()) do
        table.insert(serial, { position = serializeVec(wp.Position), action = wp.Action.Name })
    end
    return { status = path.Status.Name, success = path.Status == Enum.PathStatus.Success, count = #serial, waypoints = serial }
end
end -- explore

-- ---------------------------------------------------------------------------
-- instance: generic create / set / delete / clone
-- ---------------------------------------------------------------------------
do

-- Build one spec (and its children) without parenting it. Reference
-- properties are queued in `deferred` and set once the whole tree exists.
local function buildFromSpec(spec: any, errors: { string }, deferred: { any }, counter: { n: number }, label: string): Instance?
    if type(spec) ~= "table" then
        table.insert(errors, `{label}: expected an object`)
        return nil
    end
    local className = spec.class or spec.className or spec.ClassName
    if type(className) ~= "string" or className == "" then
        table.insert(errors, `{label}: missing class`)
        return nil
    end
    if counter.n >= MAX_CREATE then
        table.insert(errors, `{label}: skipped (more than {MAX_CREATE} instances in one call)`)
        return nil
    end
    local ok, inst = pcall(function()
        return Instance.new(className)
    end)
    if not ok or not inst then
        table.insert(errors, `{label}: can't create "{className}" ({inst})`)
        return nil
    end
    counter.n += 1
    if spec.name ~= nil then
        inst.Name = tostring(spec.name)
    end
    local here = if spec.name ~= nil then tostring(spec.name) else label
    applyProps(inst, spec.properties or spec.props, errors, here, nil, deferred)
    applyAttributes(inst, spec.attributes, errors, here)
    applyTags(inst, spec.tags, nil)
    for i, child in ipairs(listOf(spec.children)) do
        local c = buildFromSpec(child, errors, deferred, counter, `{here}.children[{i}]`)
        if c then
            c.Parent = inst
        end
    end
    return inst
end

-- Shallow-merge `defaults` into a top-level spec (the item wins).
local function mergeDefaults(item: any, defaults: any): any
    if type(defaults) ~= "table" or type(item) ~= "table" then
        return item
    end
    local out = table.clone(item)
    if out.class == nil and out.className == nil and out.ClassName == nil then
        out.class = defaults.class
    end
    if out.parent == nil then
        out.parent = defaults.parent
    end
    local dprops = defaults.properties or defaults.props
    if type(dprops) == "table" then
        local merged = table.clone(dprops)
        for k, v in pairs(out.properties or out.props or {}) do
            merged[k] = v
        end
        out.properties = merged
        out.props = nil
    end
    return out
end

handlers.instance_create = function(payload)
    local items = payload.items
    if type(items) ~= "table" or #items == 0 then
        return { error = "items must be a non-empty list" }
    end
    local defaultParent = payload.parent or "Workspace"
    return withRecording("MCP instance create", function()
        local errors: { string } = {}
        local created: { string } = {}
        local counter = { n = 0 }
        for i, raw in ipairs(items) do
            local spec = mergeDefaults(raw, payload.defaults)
            local label = if type(spec) == "table" and spec.name then tostring(spec.name) else `items[{i}]`
            local parentPath = if type(spec) == "table" and spec.parent then spec.parent else defaultParent
            local parent = resolvePath(parentPath)
            if not parent then
                table.insert(errors, `{label}: parent not found: {parentPath}`)
                continue
            end
            local deferred = {}
            local inst = buildFromSpec(spec, errors, deferred, counter, label)
            if inst then
                applyDeferred(deferred, errors, inst)
                local okParent, perr = pcall(function()
                    inst.Parent = parent
                end)
                if okParent then
                    table.insert(created, pathOf(inst) :: string)
                else
                    table.insert(errors, `{label}: can't parent to {parentPath}: {perr}`)
                    inst:Destroy()
                end
            end
        end
        return withErrors({ created = created, count = counter.n }, errors)
    end)
end

handlers.instance_set = function(payload)
    local items = payload.items
    if type(items) ~= "table" or #items == 0 then
        return { error = "items must be a non-empty list" }
    end
    return withRecording("MCP instance set", function()
        local errors: { string } = {}
        local updated = 0
        for i, item in ipairs(items) do
            if type(item) ~= "table" then
                table.insert(errors, `items[{i}]: expected an object`)
                continue
            end
            local targets = listOf(item.paths or item.path)
            if #targets == 0 then
                table.insert(errors, `items[{i}]: missing path`)
                continue
            end
            local newParent: Instance? = nil
            if item.parent ~= nil then
                newParent = resolvePath(item.parent)
                if not newParent then
                    table.insert(errors, `items[{i}]: parent not found: {item.parent}`)
                    continue
                end
            end
            for _, p in ipairs(targets) do
                local inst = if type(p) == "string" and p ~= "" then resolvePath(p) else nil
                if not inst then
                    table.insert(errors, `not found: {p}`)
                    continue
                end
                local label = tostring(p)
                applyProps(inst, item.properties or item.props, errors, label, inst, nil)
                applyAttributes(inst, item.attributes, errors, label)
                for _, name in ipairs(listOf(item.remove_attributes)) do
                    inst:SetAttribute(tostring(name), nil)
                end
                applyTags(inst, item.tags_add, item.tags_remove)
                if item.name ~= nil then
                    inst.Name = tostring(item.name)
                end
                if newParent then
                    local ok, err = pcall(function()
                        inst.Parent = newParent
                    end)
                    if not ok then
                        table.insert(errors, `{label}: can't move: {err}`)
                    end
                end
                updated += 1
            end
        end
        return withErrors({ updated = updated }, errors)
    end)
end

-- Paths resolve with FindFirstChild, so of several same-named siblings only the
-- first is ever reached, and two paths can land on the same instance. Returns
-- each instance once, with warnings for repeats and for shared names on the way.
local function distinctTargets(found: { Instance }): ({ Instance }, { string })
    local unique: { Instance } = {}
    local hits: { [Instance]: number } = {}
    local warnings: { string } = {}
    local checked: { [Instance]: boolean } = {}
    local names: { [Instance]: { [string]: number } } = {} -- parent -> child name -> count
    for _, inst in ipairs(found) do
        hits[inst] = (hits[inst] or 0) + 1
        if hits[inst] > 1 then
            continue
        end
        table.insert(unique, inst)
        local node = inst
        while not checked[node] do
            local parent = node.Parent
            if not parent or parent == game then
                break
            end
            checked[node] = true
            if not names[parent] then
                local counts: { [string]: number } = {}
                for _, child in ipairs(parent:GetChildren()) do
                    counts[child.Name] = (counts[child.Name] or 0) + 1
                end
                names[parent] = counts
            end
            local shared = names[parent][node.Name]
            if shared > 1 then
                table.insert(warnings, `{pathOf(node)}: {shared} siblings share this name and a path reaches only the first; explore find (root + class_name) lists them all, and a script run loop reaches each one`)
            end
            node = parent
        end
    end
    for _, inst in ipairs(unique) do
        if hits[inst] > 1 then
            table.insert(warnings, `{pathOf(inst)}: {hits[inst]} paths resolved to this one instance, counted once`)
        end
    end
    return unique, warnings
end

handlers.instance_delete = function(payload)
    local found, missing = resolveMany(payload.paths)
    local targets, warnings = distinctTargets(found)
    return withRecording("MCP instance delete", function()
        local errors: { string } = {}
        local deleted = 0
        for _, inst in ipairs(targets) do
            if inst == game or inst.Parent == game or inst:IsA("Terrain") or inst == workspace.CurrentCamera then
                table.insert(errors, `{pathOf(inst)}: services, Terrain, and the camera can't be deleted`)
                continue
            end
            local path = pathOf(inst)
            local ok, err = pcall(function()
                inst:Destroy()
            end)
            if ok then
                deleted += 1
            else
                table.insert(errors, `{path}: {err}`)
            end
        end
        for _, p in ipairs(missing) do
            table.insert(errors, `not found: {p}`)
        end
        return withErrors({ deleted = deleted, warnings = if #warnings > 0 then warnings else nil }, errors)
    end)
end

handlers.instance_clone = function(payload)
    local src = resolvePath(payload.path)
    if not src then
        return { error = "source not found: " .. tostring(payload.path) }
    end
    local parent = if payload.parent then resolvePath(payload.parent) else src.Parent
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    local pattern = payload.pattern
    local isPV = src:IsA("PVInstance")
    if (pattern ~= nil or payload.offset ~= nil) and not isPV then
        return { error = `{src.ClassName} can't be positioned; clone a Part or Model to use offset or a pattern` }
    end

    -- Placement (pivot) for each copy.
    local placements: { CFrame } = {}
    local pivot: CFrame = if isPV then (src :: any):GetPivot() else CFrame.new()
    if pattern == nil then
        local off = toVector3(payload.offset)
        table.insert(placements, if off then pivot + off else pivot)
    elseif pattern == "linear" then
        local count = math.clamp(math.floor(tonumber(payload.count) or 0), 1, 1000)
        local off = toVector3(payload.offset)
        if not off then
            return { error = "linear needs `offset` [dx,dy,dz]" }
        end
        for i = 1, count do
            table.insert(placements, pivot + off * i)
        end
    elseif pattern == "grid" then
        local cx = math.clamp(math.floor(tonumber(payload.count_x) or 1), 1, 100)
        local cz = math.clamp(math.floor(tonumber(payload.count_z) or 1), 1, 100)
        local mn, mx = computeBounds(src)
        local size = if mn and mx then mx - mn else Vector3.new(4, 4, 4)
        local sx = tonumber(payload.spacing_x) or size.X
        local sz = tonumber(payload.spacing_z) or size.Z
        local origin = toVector3(payload.origin)
        local base = if origin then pivot.Rotation + origin else pivot
        for ix = 0, cx - 1 do
            for iz = 0, cz - 1 do
                if origin or ix > 0 or iz > 0 then
                    table.insert(placements, base + Vector3.new(ix * sx, 0, iz * sz))
                end
            end
        end
    elseif pattern == "radial" then
        local count = math.clamp(math.floor(tonumber(payload.count) or 0), 1, 1000)
        local radius = tonumber(payload.radius)
        if not radius then
            return { error = "radial needs `radius`" }
        end
        local center = toVector3(payload.center) or pivot.Position
        local y = if payload.center then center.Y else pivot.Position.Y
        for i = 1, count do
            local a = (i - 1) / count * math.pi * 2
            local pos = Vector3.new(center.X + math.cos(a) * radius, y, center.Z + math.sin(a) * radius)
            if payload.rotate_to_face then
                local facing = CFrame.lookAt(pos, Vector3.new(center.X, y, center.Z))
                table.insert(placements, facing * pivot.Rotation)
            else
                table.insert(placements, pivot.Rotation + pos)
            end
        end
    else
        return { error = "pattern must be linear, grid, or radial" }
    end
    if #placements == 0 then
        return { error = "nothing to place (a 1x1 grid is the source itself)" }
    end

    return withRecording("MCP instance clone", function()
        local paths = {}
        local nameTemplate = payload.name
        for i, cf in ipairs(placements) do
            local copy = cloneOf(src)
            if not copy then
                error("the source can't be cloned")
            end
            if type(nameTemplate) == "string" and nameTemplate ~= "" then
                copy.Name = (string.gsub(nameTemplate, "{i}", tostring(i)))
            end
            if cf and isPV then
                (copy :: any):PivotTo(cf)
            end
            copy.Parent = parent
            if #paths < 20 then
                table.insert(paths, pathOf(copy))
            end
        end
        local out: any = { ok = true, count = #placements, paths = paths }
        if #placements > #paths then
            out.note = `showing the first {#paths} paths`
        end
        return out
    end)
end
end -- instance

-- ---------------------------------------------------------------------------
-- checkpoints: explore snapshot / diff and instance restore (studio-infra-01)
-- A shallow snapshot keeps path -> class. A deep one clones each of its
-- root's children into a bin held at Parent = nil (never saved, never in the
-- undo history, kept until the plugin reloads, so a playtest doesn't touch
-- it), keeps the root's own property values, and maps every copy to the live
-- instance it was made from. Diff and restore compare live against the bin at
-- call time, value by value with ==.
-- ---------------------------------------------------------------------------
do

local CP_MAX_ONE = 20000 -- instances in one deep snapshot, counted before cloning
local CP_MAX_ALL = 60000 -- in all deep snapshots together
local CP_MAX_SNAPS = 8 -- deep snapshots kept; the least recently used goes first
local CP_MAX_ENTRIES = 200 -- entries in a diff; its counts stay exact
local CP_SLICE = 0.008 -- seconds of work between yields, so Studio keeps drawing
local CP_SCRIPT_SECONDS = 90 -- for a restore's script writes (the server waits 120 s)
local CP_PERSISTS = "until plugin reload"
local CP_LIFETIME = "Kept in plugin memory: it survives playtests, but a plugin reload (sync-plugin.ps1 too), closing the place or restarting Studio drops it."
local CP_MESH_HINT = "a snapshot doesn't keep EditableMesh/EditableImage content: run mesh restore on mesh-tool parts"
local CP_GONE = table.freeze({}) -- a reference to a bin node with no live match: equal to nothing live
local CP_NIL = table.freeze({}) -- a root property whose value was nil

-- Properties a deep checkpoint never compares or writes, by the class that has
-- them: aliases and values derived from another property (writing both undoes
-- one with the other: BrickColor rounds Color, Position drops the rotation),
-- the script text (compared through readScriptSource), the camera, and the
-- security settings only the user changes. plugin/test checks it.
local CHECKPOINT_ALIASES: { [string]: { string } } = {
    Instance = { "Capabilities", "Sandboxed" },
    PVInstance = { "WorldPivot", "Origin Position", "Origin Orientation", "Pivot Offset Position", "Pivot Offset Orientation" },
    BasePart = { "BrickColor", "brickColor", "Color3uint8", "Position", "Orientation", "Rotation", "size" },
    Attachment = { "Position", "Orientation", "Axis", "SecondaryAxis", "WorldCFrame", "WorldPosition", "WorldOrientation", "WorldAxis", "WorldSecondaryAxis" },
    Tool = { "GripPos", "GripForward", "GripRight", "GripUp" },
    GuiObject = { "BackgroundColor", "BorderColor", "TextColor", "Font" },
    Lighting = { "TimeOfDay" },
    LuaSourceContainer = { "Source" },
    Workspace = { "CurrentCamera" },
    HttpService = { "HttpEnabled" },
    ServerScriptService = { "LoadStringEnabled" },
}

local cpProps: { [string]: any } = {}

-- What a checkpoint compares on `inst`'s class, cached per class. `list`: the
-- properties ReflectionService permits writing, not deprecated, not Parent or
-- an alias above, that a fresh instance of the class takes back (shape and
-- size before placement, as orderedKeys sorts them). One that can't be read
-- is left out when compared (readProp fails). `content`: the Content
-- properties, which may hold an EditableMesh or EditableImage.
local function checkpointProps(inst: Instance): any
    local cls = inst.ClassName
    local cached = cpProps[cls]
    if cached then
        return cached
    end
    local skip: { [string]: boolean } = { Parent = true }
    for base, names in CHECKPOINT_ALIASES do
        if inst:IsA(base) then
            for _, n in names do
                skip[n] = true
            end
        end
    end
    local okR, props = pcall(function()
        return (game :: any):GetService("ReflectionService"):GetPropertiesOfClass(cls)
    end)
    local okP, probe = pcall(function()
        return Instance.new(cls :: any)
    end)
    local keep: { [string]: boolean } = {}
    local content = {}
    for _, p in (if okR and type(props) == "table" then props else {}) do
        local permits = p.Permits or {}
        local deprecated = p.Display and p.Display.DeprecationMessage
        if p.Type and (p.Type.ScriptType == "Content" or p.Type.Name == "Content") then
            table.insert(content, p.Name)
        end
        if permits.Write == nil or skip[p.Name] or (deprecated ~= nil and deprecated ~= "") then
            continue
        end
        if okP and probe and not pcall(function()
            (probe :: any)[p.Name] = (probe :: any)[p.Name]
        end) then
            continue
        end
        keep[p.Name] = true
    end
    if okP and probe then
        probe:Destroy()
    end
    cached = { list = orderedKeys(keep), content = content }
    cpProps[cls] = cached
    return cached
end

-- Live instances a checkpoint leaves alone: non-Archivable ones (Clone skips
-- them too), the MCP debug folders, Terrain and the Workspace camera.
local function checkpointSkips(inst: Instance): boolean
    if not inst.Archivable or string.sub(inst.Name, 1, 6) == "__MCP_" or inst:IsA("Terrain") then
        return true
    end
    local parent = inst.Parent
    return inst:IsA("Camera") and parent ~= nil and parent:IsA("Workspace")
end

-- Yield every CP_SLICE seconds of work; `cx.t` is when the slice began.
local function checkpointSlice(cx: any)
    if os.clock() - cx.t > CP_SLICE then
        task.wait()
        cx.t = os.clock()
    end
end

-- A model's WorldPivot when it is its own value (a Model with no
-- PrimaryPart; WorldPivot is left out of the property list because a
-- PrimaryPart derives it), else nil.
local function checkpointPivot(inst: Instance): any
    if not inst:IsA("Model") or inst:IsA("WorldRoot") then
        return nil
    end
    local okP, primary = readProp(inst, "PrimaryPart")
    local okW, pivot = readProp(inst, "WorldPivot")
    return if okP and primary == nil and okW then pivot else nil
end

-- Clear object-backed Content (an EditableMesh or EditableImage) in bin copy
-- `copy`, so snapshots don't keep editables alive against Studio's memory
-- budget. s.cleared[copy] lists the properties: the node isn't restorable.
local function checkpointClearContent(s: any, copy: Instance)
    for _, prop in checkpointProps(copy).content do
        local ok, v = readProp(copy, prop)
        if ok and typeof(v) == "Content" and (v :: any).SourceType == Enum.ContentSourceType.Object then
            pcall(function()
                (copy :: any)[prop] = Content.none
            end)
            s.cleared[copy] = s.cleared[copy] or {}
            table.insert(s.cleared[copy], prop)
        end
    end
end

-- Copy `copy` of skipped instance `live` (an MCP folder inside the root) is
-- destroyed, but references inside the bin may point at it or at what it
-- holds: s.ext maps those copies to the live instances, which they stand for.
local function checkpointExt(s: any, live: Instance, copy: Instance, cx: any)
    s.ext[copy] = live
    local kids = {}
    for _, kid in live:GetChildren() do
        if kid.Archivable then
            table.insert(kids, kid)
        end
    end
    for i, k in copy:GetChildren() do
        if kids[i] then
            checkpointExt(s, kids[i], k, cx)
        end
    end
    checkpointSlice(cx)
end

-- Pair bin copy `copy` (a Clone of `live`) with `live`, node by node. Clone
-- keeps the Archivable children in order, so this is exact; a mismatch (a
-- change while copying) takes the first unused copy with the name and class.
-- Copies of skipped instances are destroyed, and a script's copy takes the
-- text its editor shows. Yields through `cx` (checkpointSlice). Returns how
-- many pairs it made.
local function checkpointMap(s: any, live: Instance, copy: Instance, cx: any): number
    s.toLive[copy] = live
    s.toClone[live] = copy
    if live:IsA("LuaSourceContainer") then
        local text = readScriptSource(live)
        if text then
            pcall(function()
                (copy :: any).Source = text
            end)
        end
    end
    checkpointClearContent(s, copy)
    local n = 1
    local copies = copy:GetChildren()
    local used: { [Instance]: boolean } = {}
    local j = 1
    for _, kid in live:GetChildren() do
        checkpointSlice(cx)
        if not kid.Archivable then
            continue
        end
        while copies[j] and used[copies[j]] do
            j += 1
        end
        local found: Instance? = copies[j]
        if not (found and found.Name == kid.Name and found.ClassName == kid.ClassName) then
            found = nil
            for _, other in copies do
                if not used[other] and other.Name == kid.Name and other.ClassName == kid.ClassName then
                    found = other
                    break
                end
            end
        end
        if found then
            used[found] = true
            if checkpointSkips(kid) then
                checkpointExt(s, kid, found, cx)
                found:Destroy()
            else
                n += checkpointMap(s, kid, found, cx)
            end
        end
    end
    for _, other in copies do
        if not used[other] then
            other:Destroy()
        end
    end
    return n
end

-- Where bin copy `copy` was in the place when the snapshot was taken.
local function checkpointPath(s: any, copy: Instance): string
    return `{s.path}.{copy:GetFullName()}`
end

-- A reply's not_restorable: the paths, 20 at most, then "... +N more".
local function checkpointLost(lost: { string }): { string }
    local out = table.move(lost, 1, math.min(#lost, 20), 1, {})
    if #lost > 20 then
        table.insert(out, `... +{#lost - 20} more`)
    end
    return out
end

local deepSnaps: { [string]: any } = {}
local shallowSnaps: { [string]: any } = {}
local cpUse = 0 -- bumped by every take, diff and restore: the least recently used goes first

local function checkpointDrop(name: string)
    local s = deepSnaps[name]
    deepSnaps[name] = nil
    if s then
        for _, copy in s.clones do
            copy:Destroy()
        end
    end
end

-- Room for a snapshot of `count` instances: fewer than CP_MAX_SNAPS
-- snapshots and at most CP_MAX_ALL instances in all, dropping the least
-- recently used. Returns the names it dropped.
local function checkpointEvict(count: number): { string }
    local evicted = {}
    while true do
        local n, total, oldest = 0, count, nil
        for name, s in deepSnaps do
            n += 1
            total += s.count
            if oldest == nil or s.used < deepSnaps[oldest].used then
                oldest = name
            end
        end
        if oldest == nil or (n < CP_MAX_SNAPS and total <= CP_MAX_ALL) then
            return evicted
        end
        checkpointDrop(oldest)
        table.insert(evicted, oldest)
    end
end

-- explore snapshot deep:true. Over CP_MAX_ONE instances (counted before
-- anything is cloned) it returns too_large with the largest children, so the
-- agent can narrow the root. `auto` (pre-playtest) never pushes out another
-- snapshot: without room it returns no_room instead.
local function checkpointTake(name: string, root: Instance, auto: boolean?): any
    if root == game then
        return { error = "a deep snapshot's root is a service or an instance, not game" }
    end
    if root:IsA("Terrain") then
        return { error = "a deep snapshot doesn't cover Terrain (its voxels aren't copied)", hint = "Put terrain back with the terrain tools; deep-snapshot the instances you build." }
    end
    local up: Instance? = root
    while up and up ~= game do
        if checkpointSkips(up) then
            return {
                error = `{pathOf(root)} is left out of deep snapshots: {pathOf(up)} is non-Archivable, an __MCP_ folder or the Workspace camera`,
                hint = "Deep-snapshot the instance that holds your work.",
            }
        end
        up = up.Parent
    end
    if studioMode() ~= "edit" then
        return { error = "deep snapshots are taken in Edit mode: stop the playtest first" }
    end
    local started = os.clock()
    local kids, sizes, total = {}, {}, 0
    for _, kid in root:GetChildren() do
        if not checkpointSkips(kid) then
            local n = 1 + #kid:GetDescendants()
            total += n
            table.insert(kids, kid)
            table.insert(sizes, { path = pathOf(kid), count = n })
        end
    end
    if total > CP_MAX_ONE then
        table.sort(sizes, function(a, b)
            return a.count > b.count
        end)
        return {
            error = "too_large",
            count = total,
            max = CP_MAX_ONE,
            ms = math.round((os.clock() - started) * 1000),
            largest = table.move(sizes, 1, math.min(#sizes, 8), 1, {}),
            hint = `{pathOf(root)} holds {total} instances and a deep snapshot takes at most {CP_MAX_ONE}: snapshot one of largest instead`,
        }
    end
    checkpointDrop(name)
    shallowSnaps[name] = nil
    if auto then
        local n, all = 0, total
        for _, other in deepSnaps do
            n += 1
            all += other.count
        end
        if n >= CP_MAX_SNAPS or all > CP_MAX_ALL then
            return {
                error = "no_room",
                count = total,
                hint = `{pathOf(root)} ({total} instances) doesn't fit next to the {n} kept deep snapshots (at most {CP_MAX_SNAPS}, and {CP_MAX_ALL} instances in all), and it never pushes one of them out`,
            }
        end
    end
    local evicted = checkpointEvict(total)
    cpUse += 1
    local s: any = {
        name = name, root = root, path = pathOf(root), at = os.clock(), used = cpUse, count = 0,
        clones = {}, toLive = {}, toClone = {}, cleared = {}, ext = {}, skip = {}, props = {},
        attrs = root:GetAttributes(), tags = CollectionService:GetTags(root),
    }
    local skipped = {}
    local cx = { t = os.clock() }
    for _, kid in kids do
        local ok, copy = pcall(function()
            return kid:Clone()
        end)
        if ok and copy then
            table.insert(s.clones, copy)
            s.count += checkpointMap(s, kid, copy, cx)
        else
            -- left out of diff and restore too, as non-Archivable instances are
            s.skip[kid] = true
            table.insert(skipped, `{pathOf(kid)}: can't be cloned, so diff and restore leave it alone; snapshot it as its own root`)
        end
        checkpointSlice(cx)
    end
    local lost = {}
    for _, prop in checkpointProps(root).list do
        local ok, v = readProp(root, prop)
        if ok and typeof(v) == "Content" and (v :: any).SourceType == Enum.ContentSourceType.Object then
            -- an EditableMesh/EditableImage: not kept, so the root isn't restorable
            if #lost == 0 then
                table.insert(lost, s.path)
            end
            s.rootLost = true
        elseif ok then
            s.props[prop] = if v == nil then CP_NIL elseif typeof(v) == "Instance" and s.toClone[v] then s.toClone[v] else v
        end
    end
    s.pivot = checkpointPivot(root)
    deepSnaps[name] = s
    for copy in s.cleared do
        table.insert(lost, checkpointPath(s, copy))
    end
    table.sort(lost)
    return {
        ok = true,
        snapshot = name,
        deep = true,
        root = s.path,
        count = s.count,
        ms = math.round((os.clock() - started) * 1000),
        persists = CP_PERSISTS,
        hint = CP_LIFETIME,
        evicted = if #evicted > 0 then evicted else nil,
        skipped = if #skipped > 0 then skipped else nil,
        not_restorable = if #lost > 0 then checkpointLost(lost) else nil,
        not_restorable_hint = if #lost > 0 then CP_MESH_HINT else nil,
    }
end

-- explore snapshot list:true
local function checkpointList(): any
    local out = {}
    for name, s in deepSnaps do
        table.insert(out, { name = name, deep = true, roots = { s.path }, count = s.count, age_s = math.floor(os.clock() - s.at) })
    end
    for name, s in shallowSnaps do
        table.insert(out, { name = name, deep = false, roots = { s.root }, count = s.count, age_s = math.floor(os.clock() - s.at) })
    end
    table.sort(out, function(a, b)
        return a.age_s < b.age_s
    end)
    return { ok = true, snapshots = out, persists = CP_PERSISTS }
end

-- Pair the unmatched copies among `copies` (a matched copy's children, or the
-- bin's top level) with the unclaimed live children of `parent`: by name,
-- class and order ("heuristic"), then by name and order with another class
-- ("class": restore replaces it). The live children are indexed once, so a
-- parent with thousands of them stays linear.
local function checkpointPairKids(cx: any, copies: { Instance }, parent: Instance)
    local free: { [string]: { Instance } } = {} -- name and class -> unclaimed live children, in order
    local named: { [string]: { Instance } } = {} -- name -> the same, any class
    local found = false
    for _, l in parent:GetChildren() do
        if cx.seen[l] and not cx.claimed[l] then
            local name = l.Name
            local key = `{name}\0{l.ClassName}`
            free[key] = free[key] or {}
            table.insert(free[key], l)
            named[name] = named[name] or {}
            table.insert(named[name], l)
            found = true
        end
        checkpointSlice(cx)
    end
    if not found then
        return
    end
    local rest = {}
    local atFree: { [string]: number } = {}
    for _, c in copies do
        if cx.match[c] == nil and not cx.hidden[c] then
            local key = `{c.Name}\0{c.ClassName}`
            local list, i = free[key], atFree[key] or 1
            if list and list[i] then
                atFree[key] = i + 1
                cx.match[c], cx.claimed[list[i]], cx.how[c] = list[i], c, "heuristic"
            else
                table.insert(rest, c)
            end
        end
        checkpointSlice(cx)
    end
    local atName: { [string]: number } = {}
    for _, c in rest do
        local name = c.Name
        local list, i = named[name], atName[name] or 1
        while list and list[i] and cx.claimed[list[i]] do
            i += 1
        end
        atName[name] = i + 1
        local l = if list then list[i] else nil
        if l then
            cx.match[c], cx.claimed[l], cx.how[c] = l, c, "class"
        end
        checkpointSlice(cx)
    end
end

-- Match the bin to the live tree under the snapshot's root: identity through
-- the map first (it survives renames, moves and playtests), then
-- checkpointPairKids under each matched parent. An instance moved out of the
-- root still matches where it is now (restore moves it back), and one that is
-- still in the place but non-Archivable or in an MCP folder now is `hidden`:
-- neither removed nor re-created. The context lists the live instances and
-- the copies (parents first), the matches both ways, and how each match that
-- isn't identity was made.
local function checkpointMatch(s: any): any
    local root: Instance = s.root
    if root.Parent == nil then
        -- deleted: an instance of its class at its path stands in
        local again = resolvePath(s.path)
        if not again or again == game or again.ClassName ~= root.ClassName then
            return { error = `the snapshot's root {s.path} no longer exists`, hint = "Re-create it (same path and class), then diff or restore again." }
        end
        root = again
    end
    local cx: any = { s = s, root = root, live = {}, seen = {}, bin = {}, match = {}, claimed = {}, how = {}, hidden = {}, t = os.clock() }
    local now = pathOf(root)
    if now ~= s.path then
        cx.note = `the snapshot's root moved from {s.path} to {now}: diff and restore work on it where it is now, and restore doesn't move it back`
    end
    local function walkLive(parent: Instance)
        for _, l in parent:GetChildren() do
            if not cx.seen[l] and not checkpointSkips(l) and not s.skip[l] then
                cx.seen[l] = true
                table.insert(cx.live, l)
                walkLive(l)
            end
        end
        checkpointSlice(cx)
    end
    local function walkBin(copy: Instance)
        table.insert(cx.bin, copy)
        for _, kid in copy:GetChildren() do
            walkBin(kid)
        end
        checkpointSlice(cx)
    end
    walkLive(root)
    for _, copy in s.clones do
        walkBin(copy)
    end
    for _, c in cx.bin do
        local l = s.toLive[c]
        if l and cx.seen[l] then
            if not cx.claimed[l] then
                cx.match[c], cx.claimed[l] = l, c
            end
        elseif l and l:IsDescendantOf(game) then
            if l:IsDescendantOf(root) or checkpointSkips(l) then
                cx.hidden[c] = l
            else
                cx.match[c], cx.claimed[l], cx.seen[l] = l, c, true
                table.insert(cx.live, l)
                walkLive(l)
            end
        end
        checkpointSlice(cx)
    end
    checkpointPairKids(cx, s.clones, root)
    for _, c in cx.bin do
        local l = cx.match[c]
        if l then
            checkpointPairKids(cx, c:GetChildren(), l)
        end
        checkpointSlice(cx)
    end
    return cx
end

-- The live instance bin value `v` stands for now: a copy's match, or a
-- snapshotted live instance's (CP_GONE when it has none), the live instance
-- for a destroyed copy of a skipped one (s.ext). Other values, references
-- outside the root among them, stand for themselves.
local function checkpointTarget(cx: any, v: any): any
    if typeof(v) ~= "Instance" then
        return v
    end
    local s = cx.s
    if s.ext[v] then
        return s.ext[v]
    end
    local copy = if s.toLive[v] ~= nil then v else s.toClone[v]
    if copy == nil then
        return v
    end
    return cx.match[copy] or CP_GONE
end

-- A value in a diff entry, as serializeValue writes it: a bin copy or a
-- snapshotted instance (`fromBin`) as its snapshot path, nil as "(none)",
-- long strings cut.
local function checkpointShow(cx: any, v: any, fromBin: boolean): any
    if v == nil then
        return "(none)"
    end
    if typeof(v) == "Instance" then
        local s = cx.s
        local copy = if s.toLive[v] ~= nil then v elseif fromBin then s.toClone[v] else nil
        return if copy then checkpointPath(s, copy) else pathOf(s.ext[v] or v)
    end
    if type(v) == "string" and #v > 120 then
        return `{string.sub(v, 1, 120)}... ({#v} chars)`
    end
    return serializeValue(v)
end

local function checkpointSameTags(a: { string }, b: { string }): boolean
    if #a ~= #b then
        return false
    end
    for _, t in a do
        if not table.find(b, t) then
            return false
        end
    end
    return true
end

-- How live `l` differs from bin copy `c` (with `c` nil: the root from its
-- stored values). A list of {prop, want, have}, {attr, want, have},
-- {tags = true, want, have}, {pivot = true, want, have} (the WorldPivot of a
-- model without a PrimaryPart) and {source = true, want, have}, or nil.
local function checkpointDelta(cx: any, c: Instance?, l: Instance): { any }?
    local s = cx.s
    local d: { any } = {}
    local cleared = if c then s.cleared[c] else nil
    for _, prop in checkpointProps(l).list do
        local okL, have = readProp(l, prop)
        local okC: boolean, want: any = false, nil
        if c then
            okC, want = readProp(c, prop)
        else
            want = s.props[prop]
            okC = want ~= nil
            if want == CP_NIL then
                want = nil
            end
        end
        if okC and okL and checkpointTarget(cx, want) ~= have and not (cleared and table.find(cleared, prop)) then
            table.insert(d, { prop = prop, want = want, have = have })
        end
    end
    local wantA: { [string]: any } = if c then c:GetAttributes() else s.attrs
    local haveA = l:GetAttributes()
    for k, v in wantA do
        if haveA[k] ~= v then
            table.insert(d, { attr = k, want = v, have = haveA[k] })
        end
    end
    for k, v in haveA do
        if wantA[k] == nil then
            table.insert(d, { attr = k, have = v })
        end
    end
    local wantT: { string } = if c then CollectionService:GetTags(c) else s.tags
    local haveT = CollectionService:GetTags(l)
    if not checkpointSameTags(wantT, haveT) then
        table.insert(d, { tags = true, want = wantT, have = haveT })
    end
    local wantP = if c then checkpointPivot(c) else s.pivot
    if wantP ~= nil and l:IsA("Model") then
        local okP, haveP = readProp(l, "WorldPivot")
        if okP and haveP ~= wantP then
            table.insert(d, { pivot = true, want = wantP, have = haveP })
        end
    end
    if c and l:IsA("LuaSourceContainer") then
        local okS, text = readProp(c, "Source")
        local now = readScriptSource(l)
        if okS and type(text) == "string" and now ~= nil and lfText(text) ~= now then
            table.insert(d, { source = true, want = lfText(text), have = now })
        end
    end
    return if #d > 0 then d else nil
end

-- A delta as a diff entry's props: {Prop = [before, after]}, attributes as
-- "@Name", tags as Tags, a script's text as Source {hash, lines}.
local function checkpointShowDelta(cx: any, d: { any }): { [string]: any }
    local out = {}
    for _, e in d do
        if e.prop then
            out[e.prop] = { checkpointShow(cx, e.want, true), checkpointShow(cx, e.have, false) }
        elseif e.attr then
            out["@" .. e.attr] = { checkpointShow(cx, e.want, true), checkpointShow(cx, e.have, false) }
        elseif e.tags then
            out.Tags = { e.want, e.have }
        elseif e.pivot then
            out.WorldPivot = { checkpointShow(cx, e.want, true), checkpointShow(cx, e.have, false) }
        elseif e.source then
            out.Source = { { hash = fnv1a(e.want), lines = lineCount(e.want) }, { hash = fnv1a(e.have), lines = lineCount(e.have) } }
        elseif e.class then
            out.ClassName = { e.want, e.have }
        end
    end
    return out
end

-- `paths` as GetFullName writes them (a leading game dropped), and for each
-- whether it names `root` or one of its ancestors: all of the snapshot.
local function checkpointWants(root: Instance, paths: { any }): ({ string }, { boolean })
    local want: { string } = {}
    local covers: { boolean } = {}
    for i, p in paths do
        local parts = splitPath(tostring(p))
        if parts[1] == "game" or parts[1] == "Game" then
            table.remove(parts, 1)
        end
        local w = table.concat(parts, ".")
        want[i] = w
        covers[i] = w == ""
        local a: Instance? = root
        while a and a ~= game and not covers[i] do
            covers[i] = pathOf(a) == w
            a = a.Parent
        end
    end
    return want, covers
end

-- With `paths`, what restore may touch: the instances a path names (by
-- snapshot path or live path, so a renamed or moved one is found by either)
-- and everything under them in the snapshot or in the place now, followed
-- through the matches rather than by name, so a sibling whose name only
-- starts the same ("Rock.001") stays out. A path naming the root or above it
-- is all of the snapshot (`whole`). `unknown` lists the paths nothing was
-- found at.
local function checkpointScope(cx: any, paths: { any }): any
    local s = cx.s
    local want, covers = checkpointWants(cx.root, paths)
    local whole = table.find(covers, true) ~= nil
    local hit: { boolean } = table.clone(covers)
    local inC: { [Instance]: boolean } = {}
    local inL: { [Instance]: boolean } = {}
    if not whole then
        local index: { [string]: { number } } = {}
        for i, w in want do
            index[w] = index[w] or {}
            table.insert(index[w], i)
        end
        local queue: { any } = {}
        -- a copy and its match (or a lone copy or live instance) are in scope together
        local function mark(c: Instance?, l: Instance?)
            if c then
                l = cx.match[c]
            elseif l then
                local k = cx.claimed[l]
                c = if k and cx.match[k] == l then k else nil
            end
            if (c and inC[c]) or (l and inL[l]) then
                return
            end
            if c then
                inC[c] = true
            end
            if l then
                inL[l] = true
            end
            table.insert(queue, { c = c, l = l })
        end
        local function seed(path: string?, c: Instance?, l: Instance?)
            local at = if path then index[path] else nil
            if at then
                for _, i in at do
                    hit[i] = true
                end
                mark(c, l)
            end
        end
        for _, c in cx.bin do
            seed(checkpointPath(s, c), c, nil)
            checkpointSlice(cx)
        end
        for _, l in cx.live do
            seed(pathOf(l), nil, l)
            checkpointSlice(cx)
        end
        local i = 1
        while queue[i] do
            local u = queue[i]
            i += 1
            if u.c then
                for _, k in u.c:GetChildren() do
                    mark(k, nil)
                end
            end
            if u.l then
                for _, k in u.l:GetChildren() do
                    if cx.seen[k] then
                        mark(nil, k)
                    end
                end
            end
            checkpointSlice(cx)
        end
    end
    return {
        whole = whole,
        test = function(c: Instance?, l: Instance?): boolean
            return whole or (c ~= nil and inC[c] == true) or (l ~= nil and inL[l] == true)
        end,
        unknown = function(): { string }
            local out = {}
            for i, w in want do
                if not hit[i] then
                    table.insert(out, `{w}: nothing at this path in the snapshot or under its root`)
                end
            end
            return out
        end,
    }
end

-- What changed, for the instances `scope` keeps (all without it): exact
-- counts of instances, entries in the diff's format (CP_MAX_ENTRIES in all),
-- and restore's work: `pairs` (matched), `recreate` (topmost bin copies with
-- no live match), `destroy` (topmost live-only instances, except ones that
-- hold a snapshotted instance restore can't put back), and `notes` on what
-- it leaves alone.
local function checkpointPlan(cx: any, scope: any): any
    local s, root = cx.s, cx.root
    local plan: any = {
        counts = { added = 0, removed = 0, moved = 0, changed = 0 },
        added = {}, removed = {}, moved = {}, changed = {},
        pairs = {}, touched = {}, recreate = {}, destroy = {}, notes = {}, lost = {},
        kept = 0, patched = 0, replaced = 0, recreated = 0, destroyed = 0, entries = 0, truncated = false,
    }
    local function room(): boolean
        if plan.entries < CP_MAX_ENTRIES then
            plan.entries += 1
            return true
        end
        plan.truncated = true
        return false
    end
    if not scope or scope.whole then
        if s.rootLost then
            table.insert(plan.lost, s.path)
        end
        local d = checkpointDelta(cx, nil, root)
        plan.rootDelta = d
        if d then
            plan.counts.changed += 1
            plan.patched += 1
            if room() then
                table.insert(plan.changed, { path = pathOf(root), props = checkpointShowDelta(cx, d) })
            end
        end
    end
    local tops: { [Instance]: any } = {}
    local stay: { [Instance]: boolean } = {} -- snapshotted live instances restore leaves where they are
    for _, c in cx.bin do
        checkpointSlice(cx)
        local l = cx.match[c]
        if scope and not scope.test(c, l) then
            continue
        end
        local parent = c.Parent
        local hidden = cx.hidden[c]
        if hidden then
            stay[hidden] = true
            if not (parent and cx.hidden[parent]) then
                table.insert(plan.notes, `{checkpointPath(s, c)}: left alone, it is non-Archivable or in an MCP folder now ({pathOf(hidden)})`)
            end
            continue
        end
        if s.cleared[c] then
            table.insert(plan.lost, checkpointPath(s, c))
        end
        if l == nil then
            plan.counts.removed += 1
            local top = if parent then tops[parent] else nil
            if top then
                top.descendants = (top.descendants or 0) + 1
                tops[c] = top
                plan.recreated += 1
            elseif parent and cx.match[parent] == nil then
                table.insert(plan.notes, `{checkpointPath(s, c)}: its parent isn't restored with it; add the parent to paths`)
            else
                local e = { path = checkpointPath(s, c), class = c.ClassName }
                tops[c] = e
                plan.recreated += 1
                table.insert(plan.recreate, c)
                if room() then
                    table.insert(plan.removed, e)
                end
            end
            continue
        end
        local how = cx.how[c]
        local expected = if parent then cx.match[parent] else root
        local moved = how == nil and l.Parent ~= expected
        -- its snapshot parent is neither matched nor re-created: it can't go back
        local orphan = parent ~= nil and expected == nil and tops[parent] == nil
        if orphan then
            stay[l] = true
            table.insert(plan.notes, `{checkpointPath(s, c)}: its parent isn't restored with it, so it stays at {pathOf(l)}; add the parent to paths`)
        end
        local d = if how == "class" then { { class = true, want = c.ClassName, have = l.ClassName } } else checkpointDelta(cx, c, l)
        if moved then
            plan.counts.moved += 1
            if room() then
                table.insert(plan.moved, { path = pathOf(l), from = checkpointPath(s, c), to = pathOf(l) })
            end
        end
        if d then
            plan.counts.changed += 1
            if room() then
                table.insert(plan.changed, { path = pathOf(l), props = checkpointShowDelta(cx, d), matched = if how then "heuristic" else nil })
            end
        end
        if how == "class" then
            plan.replaced += 1
        elseif (moved and not orphan) or d then
            plan.patched += 1
            plan.touched[c] = true
        elseif not orphan then
            plan.kept += 1
        end
        table.insert(plan.pairs, c)
    end
    local topOf: { [Instance]: Instance } = {} -- a live-only instance -> the topmost live-only one it is in
    local entryOf: { [Instance]: any } = {}
    for _, l in cx.live do
        checkpointSlice(cx)
        if cx.claimed[l] ~= nil or (scope and not scope.test(nil, l)) then
            continue
        end
        plan.counts.added += 1
        plan.destroyed += 1
        local top = if l.Parent then topOf[l.Parent] else nil
        if top then
            local e = entryOf[top]
            e.descendants = (e.descendants or 0) + 1
            topOf[l] = top
        else
            local e = { path = pathOf(l), class = l.ClassName }
            topOf[l], entryOf[l] = l, e
            table.insert(plan.destroy, l)
            if room() then
                table.insert(plan.added, e)
            end
        end
    end
    -- a live-only instance that holds one restore leaves where it is stays too
    local keep: { [Instance]: Instance } = {}
    for l in stay do
        local a = l.Parent
        while a and a ~= root do
            local top = topOf[a]
            if top and not keep[top] then
                keep[top] = l
            end
            a = a.Parent
        end
    end
    if next(keep) then
        local left = {}
        for _, top in plan.destroy do
            if keep[top] then
                plan.destroyed -= 1 + (entryOf[top].descendants or 0)
                table.insert(plan.notes, `{pathOf(top)}: not removed, it holds {pathOf(keep[top])}, which the snapshot has`)
            else
                table.insert(left, top)
            end
        end
        plan.destroy = left
    end
    table.sort(plan.lost)
    return plan
end

-- The diff's fields of `plan`, added to `out`.
local function checkpointReport(plan: any, out: any): any
    out.added, out.removed, out.moved, out.changed = plan.added, plan.removed, plan.moved, plan.changed
    out.counts = plan.counts
    out.truncated = if plan.truncated then true else nil
    if #plan.lost > 0 then
        out.not_restorable = checkpointLost(plan.lost)
        out.not_restorable_hint = CP_MESH_HINT
    end
    return out
end

local function checkpointDiff(s: any): any
    local started = os.clock()
    local cx = checkpointMatch(s)
    if cx.error then
        return cx
    end
    local plan = checkpointPlan(cx, nil)
    return checkpointReport(plan, { ok = true, snapshot = s.name, deep = true, root = pathOf(cx.root), note = cx.note, ms = math.round((os.clock() - started) * 1000) })
end

-- Restore `plan`, inside the caller's recording, never through
-- ChangeHistoryService:Undo. Structure first: replace class changes,
-- re-create bin copies by cloning them again (the bin stays whole for later
-- restores), move matched instances back, destroy live-only ones. Then each
-- pair's properties, attributes, tags and script text against the final
-- tree, so references into the bin land on their live or re-created
-- counterparts; a property that won't take escalates the node to a replace,
-- and references to a replaced node are repointed to its replacement. Part
-- CFrames go last, with the WeldConstraints on those parts off while they are
-- written (a CFrame write moves a whole welded assembly), then the pivots of
-- models without a PrimaryPart.
local function checkpointApply(cx: any, plan: any): any
    local s, root = cx.s, cx.root
    local errors: { string } = {}
    local scripts: { any } = {}
    local made: { [Instance]: Instance } = {} -- bin copy -> its new live instance
    local swapped: { [Instance]: Instance } = {} -- replaced live instance -> its replacement
    local todo: { [Instance]: boolean } = {}
    local fresh: { [Instance]: boolean } = {}
    local escalated: { [Instance]: boolean } = {}
    local doomed: { Instance } = {}
    local moves: { any } = {} -- {inst, value}: part CFrames, written after everything else
    local pivots: { any } = {} -- {inst, value}: model WorldPivots, written after the CFrames
    local replaced, destroyed = 0, 0
    local callEnd = os.clock() + CP_SCRIPT_SECONDS
    local pending: string? = nil

    -- A new live copy of bin node `c` under `parent`. Copies of bin nodes that
    -- still have a live match are left out: those instances move in instead.
    local function rebuild(c: Instance, parent: Instance): Instance?
        local new = c:Clone()
        local function walk(b: Instance, copy: Instance)
            made[b], fresh[b], todo[b] = copy, true, true
            cx.match[b], cx.claimed[copy] = copy, b
            local copies = copy:GetChildren()
            for i, kid in b:GetChildren() do
                local k = copies[i]
                if k and cx.match[kid] then
                    k:Destroy()
                elseif k then
                    walk(kid, k)
                end
            end
            checkpointSlice(cx)
        end
        walk(c, new)
        local ok, err = pcall(function()
            new.Parent = parent
        end)
        if not ok then
            new:Destroy()
            table.insert(errors, `{checkpointPath(s, c)}: can't put it back under {pathOf(parent)}: {err}`)
            return nil
        end
        return new
    end
    local function parentOf(c: Instance): Instance?
        local p = c.Parent
        if p == nil then
            return root
        end
        return cx.match[p]
    end
    -- Replace live `old` with a new copy of `c`: old's matched children go
    -- where the snapshot has them, every other child moves to the new copy
    -- (live-only ones are destroyed from there, unless they hold an instance
    -- restore leaves alone), and old goes now, or with `later` once the
    -- live-only instances are destroyed.
    local function replace(c: Instance, old: Instance, later: boolean): Instance?
        local parent = parentOf(c) or old.Parent
        local new = if parent then rebuild(c, parent) else nil
        if not new then
            return nil
        end
        for _, kid in old:GetChildren() do
            local kc = cx.claimed[kid]
            pcall(function()
                kid.Parent = if kc and cx.match[kc] == kid then parentOf(kc) or new else new
            end)
        end
        swapped[old] = new
        cx.claimed[old] = nil
        replaced += 1
        if later then
            table.insert(doomed, old)
        else
            pcall(function()
                old.Parent = nil
                old:Destroy()
            end)
        end
        return new
    end
    local function writeSource(l: Instance, want: string, have: string)
        local path = pathOf(l) :: string
        if pending then
            table.insert(errors, `{path}: not written ({pending})`)
            return
        end
        local r = writeScriptSource(l, function()
            return want, nil
        end, fnv1a(have), math.min(os.clock() + WRITE_SECONDS, callEnd))
        if r.conflict then
            table.insert(errors, `{path}: its text changed while restoring, so it wasn't written; explore read_script, then restore it again`)
        elseif r.error then
            table.insert(errors, `{path}: {r.error}{if r.hint then " (" .. r.hint .. ")" else ""}`)
            if r.error == "permission_pending" or r.error == "write_pending" then
                pending = r.error
            end
        else
            scriptSnapshots.put(path, fnv1a(r.before), r.before)
            scriptSnapshots.put(path, fnv1a(r.after), r.after)
            table.insert(scripts, { path = path, hash = fnv1a(r.after), previous_hash = fnv1a(r.before) })
        end
    end
    -- Write what differs. False when a property won't take on a node that
    -- can still be replaced (a new one reports it instead).
    local function patch(c: Instance?, l: Instance): boolean
        local d: { any } = checkpointDelta(cx, c, l) or {}
        for _, e in d do
            if e.prop then
                local v = checkpointTarget(cx, e.want)
                if v == CP_GONE then
                    table.insert(errors, `{pathOf(l)}.{e.prop}: points at {checkpointShow(cx, e.want, true)}, which isn't restored`)
                    if c and fresh[c] then
                        -- a new copy would point into the bin
                        pcall(function()
                            (l :: any)[e.prop] = nil
                        end)
                    end
                elseif e.prop == "CFrame" and l:IsA("BasePart") then
                    table.insert(moves, { inst = l, value = v })
                elseif not pcall(function()
                    (l :: any)[e.prop] = v
                end) then
                    if c and not fresh[c] then
                        return false
                    end
                    table.insert(errors, `{pathOf(l)}.{e.prop}: can't be written`)
                end
            elseif e.attr then
                pcall(function()
                    l:SetAttribute(e.attr, e.want)
                end)
            elseif e.tags then
                for _, t in e.have do
                    if not table.find(e.want, t) then
                        CollectionService:RemoveTag(l, t)
                    end
                end
                for _, t in e.want do
                    if not table.find(e.have, t) then
                        CollectionService:AddTag(l, t)
                    end
                end
            elseif e.pivot then
                table.insert(pivots, { inst = l, value = e.want })
            elseif e.source then
                writeSource(l, e.want, e.have)
            end
        end
        return true
    end
    -- References to a replaced instance follow it.
    local function repoint(inst: Instance)
        for _, prop in checkpointProps(inst).list do
            local ok, v = readProp(inst, prop)
            if ok and typeof(v) == "Instance" and swapped[v] then
                pcall(function()
                    (inst :: any)[prop] = swapped[v]
                end)
            end
        end
        checkpointSlice(cx)
    end
    -- What live-only `l` holds that restore must not destroy: an instance it
    -- leaves alone (`skip`), or one the snapshot has (`keep`, a move back
    -- that failed or wasn't asked for).
    local function holding(l: Instance): (string?, string?)
        for _, d in l:GetDescendants() do
            if checkpointSkips(d) or s.skip[d] then
                return pathOf(d), nil
            end
            local dc = cx.claimed[d]
            if dc and cx.match[dc] == d then
                return nil, pathOf(d)
            end
        end
        return nil, nil
    end

    -- structure: class changes, re-created copies, moves back, live-only instances
    for _, c in plan.pairs do
        todo[c] = true
        if cx.how[c] == "class" then
            replace(c, cx.match[c], true)
        end
    end
    for _, c in plan.recreate do
        local parent = parentOf(c)
        if made[c] then
            continue -- it came back with a replaced parent
        elseif parent then
            rebuild(c, parent)
        else
            table.insert(errors, `{checkpointPath(s, c)}: its parent is gone`)
        end
        checkpointSlice(cx)
    end
    for _, c in plan.pairs do
        local l, parent = cx.match[c], parentOf(c)
        if l and parent and l.Parent ~= parent and not fresh[c] then
            local ok, err = pcall(function()
                l.Parent = parent
            end)
            if not ok then
                table.insert(errors, `{pathOf(l)}: can't move it back to {pathOf(parent)}: {err}`)
            end
        end
        checkpointSlice(cx)
    end
    for _, l in plan.destroy do
        local holds, keeps = holding(l)
        checkpointSlice(cx)
        if holds then
            table.insert(errors, `{pathOf(l)}: not removed, it holds {holds} (non-Archivable or an MCP folder)`)
            continue
        elseif keeps then
            table.insert(errors, `{pathOf(l)}: not removed, it holds {keeps}, which the snapshot has`)
            continue
        end
        local n = 1 + #l:GetDescendants()
        local ok, err = pcall(function()
            l.Parent = nil
            l:Destroy()
        end)
        if ok then
            destroyed += n
        else
            table.insert(errors, `{pathOf(l)}: {err}`)
        end
    end
    for _, old in doomed do
        pcall(function()
            old.Parent = nil
            old:Destroy()
        end)
    end
    -- values: the root, then every pair and new instance, parents first
    if plan.rootDelta and not patch(nil, root) then
        table.insert(errors, `{pathOf(root)}: a property of the root can't be written`)
    end
    for _, c in cx.bin do
        local l = cx.match[c]
        if todo[c] and l and not patch(c, l) then
            escalated[c] = true
            local new = replace(c, l, false)
            if new then
                patch(c, new)
            end
        end
        checkpointSlice(cx)
    end
    if #moves > 0 then
        local off: { [Instance]: boolean } = {}
        for _, m in moves do
            local okJ, joints = pcall(function()
                return (m.inst :: any):GetJoints()
            end)
            for _, j in (if okJ and type(joints) == "table" then joints else {}) do
                if not off[j] and typeof(j) == "Instance" and j:IsA("WeldConstraint") and (j :: any).Enabled == true then
                    off[j] = pcall(function()
                        (j :: any).Enabled = false
                    end)
                end
            end
            checkpointSlice(cx)
        end
        for _, m in moves do
            if not swapped[m.inst] and not pcall(function()
                m.inst.CFrame = m.value
            end) then
                table.insert(errors, `{pathOf(m.inst)}.CFrame: can't be written`)
            end
        end
        for j, was in off do
            if was then
                pcall(function()
                    (j :: any).Enabled = true
                end)
            end
        end
    end
    for _, p in pivots do
        if not pcall(function()
            p.inst.WorldPivot = p.value
        end) then
            table.insert(errors, `{pathOf(p.inst)}.WorldPivot: can't be written`)
        end
    end
    if next(swapped) then
        repoint(root)
        for _, l in cx.live do
            if l.Parent ~= nil then
                repoint(l)
            end
        end
        for _, n in made do
            repoint(n)
        end
    end
    -- what is matched or made now becomes the snapshot's identity map, so the next diff matches it exactly
    for c in todo do
        local l = cx.match[c]
        if l then
            s.toLive[c] = l
            s.toClone[l] = c
        end
    end
    s.root = root
    local recreated, patched = 0, if plan.rootDelta then 1 else 0
    for b, n in made do
        recreated += 1
        if n:IsA("LuaSourceContainer") then
            local okS, text = readProp(n, "Source")
            if okS and type(text) == "string" then
                table.insert(scripts, { path = pathOf(n), hash = fnv1a(lfText(text)), created = true })
            end
        end
        if s.cleared[b] then
            table.insert(errors, `{pathOf(n)}: back without its EditableMesh/EditableImage content ({CP_MESH_HINT})`)
        end
    end
    for c in plan.touched do
        if not escalated[c] then
            patched += 1
        end
    end
    for _, o in plan.notes do
        table.insert(errors, o)
    end
    return {
        ok = #errors == 0,
        kept = plan.kept,
        patched = patched,
        replaced = replaced,
        recreated = recreated - replaced,
        destroyed = destroyed,
        scripts = if #scripts > 0 then scripts else nil,
        errors = if #errors > 0 then errors else nil,
    }
end

-- explore snapshot (shallow): every descendant's path -> class.
local function snapshotTree(root: Instance): { [string]: string }
    local result: { [string]: string } = {}
    for _, d in ipairs(root:GetDescendants()) do
        result[d:GetFullName()] = d.ClassName
    end
    return result
end

-- explore snapshot / diff. A name holds the last snapshot taken under it,
-- shallow or deep; a deep one diffs against its own root.
handlers.diff_workspace = function(payload)
    local name = tostring(payload.name or "default")
    if payload.action == "list" then
        return checkpointList()
    end
    if payload.action ~= "snapshot" and deepSnaps[name] then
        local s = deepSnaps[name]
        cpUse += 1
        s.used = cpUse
        return checkpointDiff(s)
    end
    local rootPath = payload.root or "Workspace"
    local root = resolvePath(rootPath)
    if not root then
        return { error = "root not found: " .. tostring(rootPath) }
    end
    if payload.action == "snapshot" then
        if payload.deep == true then
            local r = checkpointTake(name, root, payload.auto == true)
            if r.error and payload.auto == true then
                checkpointDrop(name) -- an older automatic snapshot would read as this one
            end
            return r
        end
        local snap = snapshotTree(root)
        local wasDeep = deepSnaps[name] ~= nil
        checkpointDrop(name)
        local count = 0
        for _ in pairs(snap) do
            count += 1
        end
        shallowSnaps[name] = { names = snap, root = pathOf(root), count = count, at = os.clock() }
        return {
            ok = true,
            snapshot = name,
            count = count,
            note = if wasDeep then `this replaced the deep snapshot "{name}", which can't be restored now: give deep snapshots names of their own` else nil,
        }
    end
    local entry = shallowSnaps[name]
    if not entry then
        return { error = `no snapshot "{name}" - take one first (explore snapshot)` }
    end
    local before = entry.names
    local after = snapshotTree(root)
    local added, removed, changed = {}, {}, {}
    for path, className in pairs(after) do
        if not before[path] then
            table.insert(added, `{path} [{className}]`)
        elseif before[path] ~= className then
            table.insert(changed, `{path}: {before[path]} -> {className}`)
        end
    end
    for path, className in pairs(before) do
        if not after[path] then
            table.insert(removed, `{path} [{className}]`)
        end
    end
    table.sort(added)
    table.sort(removed)
    local function cap(list: { string }): { string }
        if #list <= 100 then
            return list
        end
        local out = table.move(list, 1, 100, 1, {})
        table.insert(out, `... +{#list - 100} more`)
        return out
    end
    return {
        ok = true,
        snapshot = name,
        added = cap(added),
        removed = cap(removed),
        changed = if #changed > 0 then cap(changed) else nil,
        counts = { added = #added, removed = #removed, changed = #changed },
    }
end

-- instance restore: the live tree back to a deep snapshot, as one undo step.
handlers.instance_restore = function(payload)
    local name = tostring(payload.snapshot or "")
    local s = deepSnaps[name]
    if not s then
        return {
            error = `no deep snapshot "{name}"`,
            hint = (if shallowSnaps[name] then "That one is shallow (paths and classes only); restore needs explore snapshot deep:true. " else "")
                .. "explore snapshot list:true lists the snapshots; they last until the plugin reloads.",
        }
    end
    if studioMode() ~= "edit" then
        return { error = "restore runs in Edit mode: stop the playtest first" }
    end
    local paths = if type(payload.paths) == "table" and #payload.paths > 0 then payload.paths else nil
    local dry = payload.dry_run == true
    -- a path naming the root (or above it) is all of it, as no paths are
    local whole = paths == nil
    if paths then
        local _, covers = checkpointWants(s.root, paths)
        whole = table.find(covers, true) ~= nil
    end
    if whole and not dry and payload.force ~= true and s.root.Parent == game then
        return {
            error = "force_required",
            hint = `{s.path} is a whole service (no paths, or a path naming all of it): run a dry_run first, show the user what it reverts, then restore the narrowest paths (force:true only when the user wants all of it back)`,
        }
    end
    local started = os.clock()
    cpUse += 1
    s.used = cpUse
    local cx = checkpointMatch(s)
    if cx.error then
        return cx
    end
    local scope = if paths then checkpointScope(cx, paths) else nil
    local plan = checkpointPlan(cx, scope)
    local notes: { string } = if scope then scope.unknown() else {}
    for _, o in plan.notes do
        table.insert(notes, o)
    end
    if dry then
        local out = checkpointReport(plan, {
            ok = #notes == 0, dry_run = true, snapshot = name, root = pathOf(cx.root), note = cx.note,
            kept = plan.kept, patched = plan.patched, replaced = plan.replaced, recreated = plan.recreated, destroyed = plan.destroyed,
            errors = if #notes > 0 then notes else nil,
            hint = if plan.truncated
                then `over {CP_MAX_ENTRIES} entries: dry run narrower paths until truncated is gone, so the user sees all of what it reverts`
                else nil,
            ms = math.round((os.clock() - started) * 1000),
        })
        out.not_restorable = checkpointLost(plan.lost)
        return out
    end
    local label = `MCP restore {name}`
    local out = withRecording(label, function()
        return checkpointApply(cx, plan)
    end)
    if scope then
        for _, n in scope.unknown() do
            out.errors = out.errors or {}
            table.insert(out.errors, n)
            out.ok = false
        end
    end
    out.snapshot = name
    out.note = cx.note
    out.not_restorable = checkpointLost(plan.lost)
    out.not_restorable_hint = if #plan.lost > 0 then CP_MESH_HINT else nil
    out.undo = label
    out.ms = math.round((os.clock() - started) * 1000)
    return out
end
end -- checkpoints





-- ---------------------------------------------------------------------------
-- build: construction helpers
-- ---------------------------------------------------------------------------
do

local function rotationFromDegrees(v: Vector3): CFrame
    return CFrame.fromOrientation(math.rad(v.X), math.rad(v.Y), math.rad(v.Z))
end

local AXIS_INDEX = { x = 1, y = 2, z = 3 }

handlers.build_align = function(payload)
    local src = resolvePath(payload.source)
    local tgt = resolvePath(payload.target)
    if not src or not src:IsA("PVInstance") then
        return { error = "source must be a Part or Model: " .. tostring(payload.source) }
    end
    if not tgt then
        return { error = "target not found: " .. tostring(payload.target) }
    end
    local side = string.lower(tostring(payload.side or ""))
    local axis = AXIS_INDEX[string.sub(side, 2, 2)]
    local sign = string.sub(side, 1, 1)
    if not axis or (sign ~= "+" and sign ~= "-") then
        return { error = "side must be +x, -x, +y, -y, +z, or -z" }
    end
    local tMin, tMax = computeBounds(tgt)
    local sMin, sMax = computeBounds(src)
    if not (tMin and tMax) then
        return { error = "target has no parts to align against" }
    end
    if not (sMin and sMax) then
        return { error = "source has no parts" }
    end
    local gap = tonumber(payload.gap) or 0
    local keep: { [number]: boolean } = {}
    for _, a in ipairs(listOf(payload.keep)) do
        local idx = AXIS_INDEX[string.lower(tostring(a))]
        if idx then
            keep[idx] = true
        end
    end
    local sSize = sMax - sMin
    local sCenter = sMin + sSize / 2
    local tCenter = (tMin + tMax) / 2
    local cur = { sCenter.X, sCenter.Y, sCenter.Z }
    local want = { tCenter.X, tCenter.Y, tCenter.Z }
    local half = { sSize.X / 2, sSize.Y / 2, sSize.Z / 2 }
    for i = 1, 3 do
        if keep[i] then
            want[i] = cur[i]
        end
    end
    local tMinA = { tMin.X, tMin.Y, tMin.Z }
    local tMaxA = { tMax.X, tMax.Y, tMax.Z }
    if sign == "+" then
        want[axis] = tMaxA[axis] + gap + half[axis]
    else
        want[axis] = tMinA[axis] - gap - half[axis]
    end
    local delta = Vector3.new(want[1] - cur[1], want[2] - cur[2], want[3] - cur[3])
    return withRecording("MCP build align", function()
        (src :: any):PivotTo((src :: any):GetPivot() + delta)
        return { ok = true, moved_by = v3list(delta), bounds = boundsTable(src) }
    end)
end

handlers.build_drop = function(payload)
    local found, missing = resolveMany(payload.paths)
    return withRecording("MCP build drop", function()
        local errors: { string } = {}
        local results = {}
        for _, inst in ipairs(found) do
            local label = pathOf(inst) :: string
            if not inst:IsA("PVInstance") then
                table.insert(errors, `{label}: not a Part or Model`)
                continue
            end
            local mn, mx = computeBounds(inst)
            if not (mn and mx) then
                table.insert(errors, `{label}: no parts`)
                continue
            end
            local params = RaycastParams.new()
            params.FilterType = Enum.RaycastFilterType.Exclude
            params.FilterDescendantsInstances = { inst }
            params.IgnoreWater = true
            -- Five rays over the footprint; the highest hit is where it rests.
            local size = mx - mn
            local inset = size * 0.4
            local cx, cz = mn.X + size.X / 2, mn.Z + size.Z / 2
            local bestY: number? = nil
            local landedOn: Instance? = nil
            for _, o in ipairs({ { 0, 0 }, { -1, -1 }, { -1, 1 }, { 1, -1 }, { 1, 1 } }) do
                local origin = Vector3.new(cx + o[1] * inset.X, mx.Y, cz + o[2] * inset.Z)
                local hit = workspace:Raycast(origin, Vector3.new(0, -2000, 0), params)
                if hit and (bestY == nil or hit.Position.Y > bestY) then
                    bestY = hit.Position.Y
                    landedOn = hit.Instance
                end
            end
            if bestY == nil then
                table.insert(errors, `{label}: nothing below it`)
                continue
            end
            local dy = bestY - mn.Y
            ;(inst :: any):PivotTo((inst :: any):GetPivot() + Vector3.new(0, dy, 0))
            table.insert(results, { path = label, moved_y = r3(dy), landed_on = pathOf(landedOn) })
        end
        for _, p in ipairs(missing) do
            table.insert(errors, `not found: {p}`)
        end
        return withErrors({ results = results }, errors)
    end)
end

handlers.build_pivot = function(payload)
    local found, missing = resolveMany(payload.paths)
    local position = toVector3(payload.position)
    local rotation = toVector3(payload.rotation)
    local lookAt = toVector3(payload.look_at)
    local offset = toVector3(payload.offset)
    local rotate = toVector3(payload.rotate)
    return withRecording("MCP build pivot", function()
        local errors: { string } = {}
        local moved = 0
        for _, inst in ipairs(found) do
            if not inst:IsA("PVInstance") then
                table.insert(errors, `{pathOf(inst)}: not a Part or Model`)
                continue
            end
            local cf: CFrame = (inst :: any):GetPivot()
            if position then
                cf = cf.Rotation + position
            end
            if rotation then
                cf = CFrame.new(cf.Position) * rotationFromDegrees(rotation)
            end
            if lookAt then
                if (lookAt - cf.Position).Magnitude < 1e-3 then
                    table.insert(errors, `{pathOf(inst)}: look_at is the object's own position`)
                else
                    cf = CFrame.lookAt(cf.Position, lookAt)
                end
            end
            if offset then
                cf += offset
            end
            if rotate then
                cf *= rotationFromDegrees(rotate)
            end
            ;(inst :: any):PivotTo(cf)
            moved += 1
        end
        for _, p in ipairs(missing) do
            table.insert(errors, `not found: {p}`)
        end
        return withErrors({ moved = moved }, errors)
    end)
end

handlers.build_group = function(payload)
    local found, missing = resolveMany(payload.paths)
    if #found == 0 then
        return { error = "none of the paths exist" }
    end
    local className = if payload.class == "Folder" then "Folder" else "Model"
    local parent = if payload.parent then resolvePath(payload.parent) else found[1].Parent
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    return withRecording("MCP build group", function()
        local container = Instance.new(className)
        container.Name = tostring(payload.name or className)
        for _, inst in ipairs(found) do
            inst.Parent = container
        end
        container.Parent = parent
        local out: any = { path = pathOf(container), count = #found }
        if className == "Model" and payload.primary then
            local primary = resolveRef(payload.primary, container)
            if primary and primary:IsA("BasePart") and primary:IsDescendantOf(container) then
                (container :: any).PrimaryPart = primary
            else
                out.warning = "primary must be a part inside the group: " .. tostring(payload.primary)
            end
        end
        local errors = {}
        for _, p in ipairs(missing) do
            table.insert(errors, `not found: {p}`)
        end
        return withErrors(out, errors)
    end)
end

handlers.build_csg = function(payload)
    local found, missing = resolveMany(payload.paths)
    if #missing > 0 then
        return { error = "not found: " .. table.concat(missing, ", ") }
    end
    if #found < 2 then
        return { error = "csg needs at least two parts" }
    end
    for _, p in ipairs(found) do
        if not p:IsA("BasePart") then
            return { error = `{pathOf(p)} is a {p.ClassName}; csg works on Parts and Unions` }
        end
    end
    local base = found[1] :: BasePart
    local others = table.move(found, 2, #found, 1, {})
    local mode = payload.mode
    -- The operation yields; run it outside the undo recording.
    local ok, result = pcall(function(): Instance
        if mode == "subtract" then
            return base:SubtractAsync(others)
        elseif mode == "intersect" then
            return base:IntersectAsync(others)
        end
        return base:UnionAsync(others)
    end)
    if not ok or typeof(result) ~= "Instance" then
        return { error = `{mode} failed: {result}` }
    end
    local union = result :: BasePart
    return withRecording("MCP build csg", function()
        union.Name = tostring(payload.name or base.Name)
        union.Anchored = base.Anchored
        union.Parent = base.Parent
        if not payload.keep_originals then
            for _, p in ipairs(found) do
                p:Destroy()
            end
        end
        return { ok = true, path = pathOf(union), bounds = boundsTable(union) }
    end)
end

handlers.build_weld = function(payload)
    local root = resolvePath(payload.root)
    if not root then
        return { error = "root not found: " .. tostring(payload.root) }
    end
    local rootPart: BasePart? = nil
    if root:IsA("BasePart") then
        rootPart = root
    elseif root:IsA("Model") then
        rootPart = (root :: Model).PrimaryPart or root:FindFirstChildWhichIsA("BasePart", true) :: BasePart?
    end
    if not rootPart then
        return { error = "root must be a part, or a model with parts" }
    end
    local parts: { BasePart } = {}
    local seen: { [Instance]: boolean } = { [rootPart] = true }
    local function addFrom(inst: Instance)
        if inst:IsA("BasePart") and not seen[inst] then
            seen[inst] = true
            table.insert(parts, inst)
        end
        for _, d in ipairs(inst:GetDescendants()) do
            if d:IsA("BasePart") and not seen[d] then
                seen[d] = true
                table.insert(parts, d)
            end
        end
    end
    local errors: { string } = {}
    if isList(payload.paths) then
        local found, missing = resolveMany(payload.paths)
        for _, inst in ipairs(found) do
            addFrom(inst)
        end
        for _, p in ipairs(missing) do
            table.insert(errors, `not found: {p}`)
        end
    else
        addFrom(root)
    end
    local weldType = payload.weld_type or "WeldConstraint"
    if weldType ~= "WeldConstraint" and weldType ~= "Weld" and weldType ~= "Motor6D" then
        return { error = "weld_type must be WeldConstraint, Weld, or Motor6D" }
    end
    local r = rootPart :: BasePart
    return withRecording("MCP build weld", function()
        local made = 0
        for _, part in ipairs(parts) do
            local exists = false
            for _, j in ipairs(part:GetChildren()) do
                if (j:IsA("WeldConstraint") or j:IsA("JointInstance")) and (j :: any).Part0 == r and (j :: any).Part1 == part then
                    exists = true
                    break
                end
            end
            if not exists then
                local joint: Instance
                if weldType == "WeldConstraint" then
                    local w = Instance.new("WeldConstraint")
                    w.Part0 = r
                    w.Part1 = part
                    joint = w
                else
                    local j = Instance.new(weldType) :: any
                    j.Part0 = r
                    j.Part1 = part
                    j.C0 = r.CFrame:ToObjectSpace(part.CFrame)
                    j.C1 = CFrame.new()
                    j.Name = if weldType == "Motor6D" then part.Name else "Weld"
                    joint = j
                end
                joint.Parent = part
                made += 1
            end
        end
        return withErrors({ welded = made, root = pathOf(r) }, errors)
    end)
end

local function ensureCollisionGroup(name: string)
    if not PhysicsService:IsCollisionGroupRegistered(name) then
        PhysicsService:RegisterCollisionGroup(name)
    end
end

handlers.build_collision = function(payload)
    return withRecording("MCP build collision", function()
        local errors: { string } = {}
        local assigned = 0
        if type(payload.group) == "string" and payload.group ~= "" then
            ensureCollisionGroup(payload.group)
            local found, missing = resolveMany(payload.paths)
            for _, inst in ipairs(found) do
                if inst:IsA("BasePart") then
                    inst.CollisionGroup = payload.group
                    assigned += 1
                end
                for _, d in ipairs(inst:GetDescendants()) do
                    if d:IsA("BasePart") then
                        d.CollisionGroup = payload.group
                        assigned += 1
                    end
                end
            end
            for _, p in ipairs(missing) do
                table.insert(errors, `not found: {p}`)
            end
        end
        local rules = 0
        for i, rule in ipairs(listOf(payload.rules)) do
            if type(rule) ~= "table" or type(rule.a) ~= "string" or type(rule.b) ~= "string" then
                table.insert(errors, `rules[{i}]: needs a, b, collide`)
                continue
            end
            ensureCollisionGroup(rule.a)
            ensureCollisionGroup(rule.b)
            PhysicsService:CollisionGroupSetCollidable(rule.a, rule.b, rule.collide == true)
            rules += 1
        end
        local groups = {}
        for _, g in ipairs(PhysicsService:GetRegisteredCollisionGroups()) do
            table.insert(groups, g.name)
        end
        return withErrors({ parts = assigned, rules = rules, groups = groups }, errors)
    end)
end

-- -- voxels -----------------------------------------------------------------

local function parsePalette(palette: any): ({ [string]: any }, { string })
    local out: { [string]: any } = {}
    local errors: { string } = {}
    if type(palette) ~= "table" then
        return out, { "palette must be an object" }
    end
    for key, v in pairs(palette) do
        local k = tostring(key)
        if #k ~= 1 then
            table.insert(errors, `palette key "{k}" must be one character`)
            continue
        end
        local spec = if type(v) == "table" and v.color ~= nil then v else { color = v }
        local color = toColor3(spec.color)
        if not color then
            table.insert(errors, `palette "{k}": bad color {tostring(spec.color)}`)
            continue
        end
        local material = if spec.material then enumFrom(Enum.Material, spec.material) else Enum.Material.SmoothPlastic
        out[k] = {
            color = color,
            material = material or Enum.Material.SmoothPlastic,
            transparency = tonumber(spec.transparency) or 0,
            reflectance = tonumber(spec.reflectance) or 0,
        }
    end
    return out, errors
end

-- Greedy-merge voxel grids into boxes: runs of one character on a row, then
-- equal runs on consecutive rows, then (for layers) equal boxes on consecutive
-- layers. Returns (boxes, cell count, set of characters missing from the palette).
local function planVoxels(layers: { any }, palette: { [string]: any }, upright: boolean): ({ any }, number, { [string]: boolean })
    local unknown: { [string]: boolean } = {}
    local cells = 0
    -- Rectangles per layer: greedy merge of horizontal runs, then of equal runs
    -- on consecutive rows. key = "c,x0,w,y0" -> rect
    local rects: { any } = {}
    for li, rows in ipairs(layers) do
        if type(rows) ~= "table" then
            rows = { tostring(rows) }
        end
        local nRows = #rows
        local open: { [string]: any } = {} -- runs still growing, keyed by "c,x0,w"
        for ri = 1, nRows do
            local row = tostring(rows[ri])
            local runs: { any } = {}
            local x = 1
            while x <= #row do
                local c = string.sub(row, x, x)
                if c == " " or c == "." then
                    x += 1
                else
                    local x0 = x
                    while x + 1 <= #row and string.sub(row, x + 1, x + 1) == c do
                        x += 1
                    end
                    if palette[c] then
                        table.insert(runs, { c = c, x0 = x0, w = x - x0 + 1 })
                        cells += x - x0 + 1
                    else
                        unknown[c] = true
                    end
                    x += 1
                end
            end
            local nextOpen: { [string]: any } = {}
            for _, run in ipairs(runs) do
                local key = `{run.c},{run.x0},{run.w}`
                local rect = open[key]
                if rect then
                    rect.h += 1
                    rect.r1 = ri
                else
                    rect = { c = run.c, x0 = run.x0, w = run.w, r0 = ri, r1 = ri, h = 1, layer = li, rows = nRows, d = 1 }
                    table.insert(rects, rect)
                end
                nextOpen[key] = rect
            end
            open = nextOpen
        end
    end

    -- Merge identical rectangles on consecutive layers into taller parts.
    local merged: { any } = {}
    local byKey: { [string]: any } = {}
    table.sort(rects, function(a, b)
        return a.layer < b.layer
    end)
    for _, rect in ipairs(rects) do
        local key = `{rect.c},{rect.x0},{rect.w},{rect.r0},{rect.h},{rect.rows}`
        local prev = byKey[key]
        if not upright and prev and prev.layer + prev.d == rect.layer then
            prev.d += 1
        else
            table.insert(merged, rect)
            byKey[key] = rect
        end
    end
    return merged, cells, unknown
end

-- Size and center of one merged box. `origin` is the center of the bottom-left
-- voxel as seen from the front. Columns run toward -X so the art reads
-- correctly from the front (the -Z side, where the "front" camera looks from).
local function voxelBox(rect: any, size: number, origin: Vector3, upright: boolean): (Vector3, Vector3)
    local w, h = rect.w * size, rect.h * size
    local xCenter = origin.X - (rect.x0 - 1) * size - w / 2 + size / 2
    if upright then
        -- rows: top row first -> highest Y
        local yTop = origin.Y + (rect.rows - rect.r0) * size
        return Vector3.new(w, h, size), Vector3.new(xCenter, yTop - h / 2 + size / 2, origin.Z)
    end
    -- rows: top row = back (+Z), bottom row = front (-Z); layers stack upward
    local d = rect.d * size
    local zBack = origin.Z + (rect.rows - rect.r0) * size
    return Vector3.new(w, d, h), Vector3.new(xCenter, origin.Y + (rect.layer - 1) * size + d / 2 - size / 2, zBack - h / 2 + size / 2)
end

handlers.build_voxels = function(payload)
    local palette, errors = parsePalette(payload.palette)
    if #errors > 0 then
        return { error = table.concat(errors, "; ") }
    end
    local size = math.max(tonumber(payload.size) or 1, 0.05)
    local origin = toVector3(payload.origin) or Vector3.zero
    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end

    -- Normalise to layers of rows. A single grid in plane "xy" is an upright
    -- sprite; `layers` and plane "xz" are horizontal slices stacked upward.
    local layers: { { string } }
    local upright = false
    if isList(payload.layers) then
        layers = payload.layers
    elseif isList(payload.grid) then
        layers = { payload.grid }
        upright = payload.plane ~= "xz"
    else
        return { error = "grid or layers required" }
    end

    local merged, cells, unknown = planVoxels(layers, palette, upright)
    if cells > 100000 then
        return { error = `{cells} voxels is too many (max 100000); use a bigger size or fewer cells` }
    end
    if #merged > 5000 then
        return { error = `{#merged} parts after merging is too many (max 5000)` }
    end

    return withRecording("MCP build voxels", function()
        local model = Instance.new("Model")
        model.Name = tostring(payload.name or "VoxelModel")
        for _, rect in ipairs(merged) do
            local spec = palette[rect.c]
            local part = Instance.new("Part")
            part.Name = "Voxel"
            part.Anchored = true
            part.TopSurface = Enum.SurfaceType.Smooth
            part.BottomSurface = Enum.SurfaceType.Smooth
            part.Color = spec.color
            part.Material = spec.material
            part.Transparency = spec.transparency
            part.Reflectance = spec.reflectance
            local boxSize, boxCenter = voxelBox(rect, size, origin, upright)
            part.Size = boxSize
            part.Position = boxCenter
            part.Parent = model
        end
        model.Parent = parent
        local out: any = { ok = true, path = pathOf(model), parts = #merged, voxels = cells, bounds = boundsTable(model) }
        local missingKeys = {}
        for c in pairs(unknown) do
            table.insert(missingKeys, c)
        end
        if #missingKeys > 0 then
            out.warning = "characters not in the palette were left empty: " .. table.concat(missingKeys, " ")
        end
        return out
    end)
end

-- -- scatter ----------------------------------------------------------------

handlers.build_scatter = function(payload)
    local templates, missing = resolveMany(payload.templates)
    if #missing > 0 then
        return { error = "templates not found: " .. table.concat(missing, ", ") }
    end
    for _, t in ipairs(templates) do
        if not t:IsA("PVInstance") then
            return { error = `template {pathOf(t)} must be a Part or Model` }
        end
    end
    local mn = toVector3(payload.min)
    local mx = toVector3(payload.max)
    if not (mn and mx) then
        return { error = "min and max are required" }
    end
    local lo, hi = mn:Min(mx), mn:Max(mx)
    local count = math.clamp(math.floor(tonumber(payload.count) or 0), 1, 2000)
    local rng = Random.new(tonumber(payload.seed) or os.clock() * 1e6)
    local spacing = tonumber(payload.spacing) or 0
    local maxSlope = tonumber(payload.max_slope)
    local scaleRange = if type(payload.scale_range) == "table" then payload.scale_range else nil
    local randomYaw = payload.random_rotation ~= false
    local surfaces: { [string]: boolean }? = nil
    if isList(payload.surfaces) then
        local set: { [string]: boolean } = {}
        for _, s in ipairs(payload.surfaces) do
            set[string.lower(tostring(s))] = true
        end
        surfaces = set
    end

    return withRecording("MCP build scatter", function()
        local parent: Instance
        if payload.parent then
            local p = resolvePath(payload.parent)
            if not p then
                error("parent not found: " .. tostring(payload.parent))
            end
            parent = p
        else
            parent = ensureChild(workspace, "Folder", "Scatter")
        end
        local params = RaycastParams.new()
        params.FilterType = Enum.RaycastFilterType.Exclude
        local exclude: { Instance } = { parent }
        for _, t in ipairs(templates) do
            table.insert(exclude, t)
        end
        params.FilterDescendantsInstances = exclude
        params.IgnoreWater = false

        local placed: { Vector3 } = {}
        local skipped = { miss = 0, water = 0, slope = 0, surface = 0, spacing = 0 }
        local attempts = 0
        while #placed < count and attempts < count * 12 do
            attempts += 1
            local x = rng:NextNumber(lo.X, hi.X)
            local z = rng:NextNumber(lo.Z, hi.Z)
            local hit = workspace:Raycast(Vector3.new(x, hi.Y, z), Vector3.new(0, lo.Y - hi.Y - 0.01, 0), params)
            if not hit then
                skipped.miss += 1
                continue
            end
            if hit.Material == Enum.Material.Water then
                skipped.water += 1
                continue
            end
            if maxSlope and math.deg(math.acos(math.clamp(hit.Normal.Y, -1, 1))) > maxSlope then
                skipped.slope += 1
                continue
            end
            if surfaces and not surfaces[string.lower(hit.Material.Name)] then
                skipped.surface += 1
                continue
            end
            local tooClose = false
            if spacing > 0 then
                for _, p in ipairs(placed) do
                    if (Vector3.new(p.X - hit.Position.X, 0, p.Z - hit.Position.Z)).Magnitude < spacing then
                        tooClose = true
                        break
                    end
                end
            end
            if tooClose then
                skipped.spacing += 1
                continue
            end

            local template = templates[rng:NextInteger(1, #templates)]
            local copy = cloneOf(template) :: any
            if scaleRange and #scaleRange == 2 then
                local s = rng:NextNumber(tonumber(scaleRange[1]) or 1, tonumber(scaleRange[2]) or 1)
                if copy:IsA("Model") then
                    copy:ScaleTo(copy:GetScale() * s)
                else
                    copy.Size *= s
                end
            end
            -- Height of the pivot above the object's lowest point, upright.
            local pivot: CFrame = copy:GetPivot()
            copy:PivotTo(CFrame.new(pivot.Position))
            local bmin = computeBounds(copy)
            local lift = if bmin then pivot.Position.Y - bmin.Y else 0
            local rot = CFrame.new()
            local up = Vector3.yAxis
            if payload.align_normal then
                local axis = up:Cross(hit.Normal)
                if axis.Magnitude > 1e-4 then
                    rot = CFrame.fromAxisAngle(axis.Unit, math.acos(math.clamp(up:Dot(hit.Normal), -1, 1)))
                    up = hit.Normal
                end
            end
            if randomYaw then
                rot *= CFrame.Angles(0, rng:NextNumber(0, math.pi * 2), 0)
            end
            copy:PivotTo(CFrame.new(hit.Position + up * lift) * rot)
            copy.Parent = parent
            table.insert(placed, hit.Position)
        end
        for k, v in pairs(skipped) do
            if v == 0 then
                skipped[k] = nil
            end
        end
        local out: any = { ok = #placed > 0, placed = #placed, attempts = attempts, parent = pathOf(parent), skipped = skipped }
        if #placed < count then
            out.note = "placed fewer than asked; loosen spacing/max_slope/surfaces or widen min..max (y range must span the ground)"
        end
        return out
    end)
end

-- -- lint -------------------------------------------------------------------
-- Read-only checks of a 3D scene. The geometry below is plain Luau (the unit
-- tests run it with datatype mocks); build_lint feeds it the place's parts and
-- casts rays only to ask what lies under a part (terrain, meshes, any shape).

-- Thresholds. [Choice] marks a number picked here, not measured; change it
-- with the test that pins it.
local LINT = {
    TOUCH = 0.05, -- studs: a gap this small still touches [Choice]
    HOVER_MAX = 0.5, -- studs: a group whose nearest surface below is farther floats on purpose [Choice]
    PLANE_EPS = 0.05, -- studs: faces closer than this flicker against each other (depth precision ~300 studs away) [Choice]
    MIN_AREA = 0.01, -- square studs of shared face before z-fighting counts [Choice]
    SHADOW_STACK = 4, -- shadow-casting lights that may reach one spot [Choice]
    SMALL_PARTS = 5000, -- building skill, section 8
    LARGE_PARTS = 20000,
    CELL = 8, -- studs per grid cell when pairing boxes
    BIG_CELLS = 512, -- a box over this many cells (a baseplate) is paired directly
    CROWD = 32, -- a cell holding more boxes than this is split into smaller cells [Choice]
    MAX_ISSUES = 60,
    MID_LIGHTS = 300, -- up to this many shadow lights, spots between them are measured too [Choice]
    PATH_SECONDS = 60, -- pathfinding stops after this, well inside the 120 s reply budget [Choice]
    SOLID = 0.5, -- terrain occupancy at a part's centre that counts as buried in it [Choice]
    -- Overlaps. Parts this transparent or more are unseen (barriers, touch
    -- triggers) and never overlap anything; only parts this opaque or less
    -- hide what is inside them [Choice]
    SEEN = 0.9,
    HIDE_ALPHA = 0.2,
    HIDDEN_SHARE = 0.9, -- share of a part inside opaque parts that hides it [Choice]
    CLIP_MIN = 0.2, -- studs two structures may go into each other [Choice]
    CLIP_FLAT = 0.7, -- a way out steeper than this (|y|) is sinking into what is under or over [Choice]
    SLAB = 0.25, -- a slab's thinnest side is at most this share of its next [Choice]
    POKE_RATIO = 0.4, -- the far side sticks out at most this share of the near side [Choice]
    POKE_MAX = 1, -- studs: past this the far side is meant to show (a chimney through a roof) [Choice]
    -- Words in a floating structure's names (or its folders') that say it
    -- floats on purpose: sky decor, flying things, obby courses [Choice]
    FLOAT_WORDS = {
        cloud = true, sky = true, star = true, sun = true, moon = true, planet = true, bird = true,
        balloon = true, kite = true, blimp = true, airship = true, airplane = true, jet = true,
        drone = true, ufo = true, orb = true, halo = true, rainbow = true,
        float = true, floating = true, hover = true, hovering = true, fly = true, flying = true,
        obby = true, stage = true, checkpoint = true, platform = true, parkour = true, jump = true,
        kill = true, lava = true,
    } :: { [string]: boolean },
}

-- A part's oriented box: center `c`, unit axes `ax`, half sizes `h`, and the
-- world-aligned box `mn`..`mx` around it.
local function lintBox(cf: CFrame, size: Vector3): any
    local x, y, z = cf:VectorToWorldSpace(Vector3.xAxis), cf:VectorToWorldSpace(Vector3.yAxis), cf:VectorToWorldSpace(Vector3.zAxis)
    local h = { size.X / 2, size.Y / 2, size.Z / 2 }
    local e = Vector3.new(
        math.abs(x.X) * h[1] + math.abs(y.X) * h[2] + math.abs(z.X) * h[3],
        math.abs(x.Y) * h[1] + math.abs(y.Y) * h[2] + math.abs(z.Y) * h[3],
        math.abs(x.Z) * h[1] + math.abs(y.Z) * h[2] + math.abs(z.Z) * h[3]
    )
    local c = cf.Position
    return { c = c, ax = { x, y, z }, h = h, mn = c - e, mx = c + e }
end

-- Pairs {i, j} (i < j, sorted) of boxes whose world boxes, grown by eps,
-- overlap. A uniform grid finds the candidates; a box spanning more than
-- LINT.BIG_CELLS cells is tested against every box instead of filling the grid.
local function lintPairs(boxes: { any }, eps: number): { { number } }
    local count = #boxes
    local grid: { [string]: { list: { number }, x: number, y: number, z: number } } = {}
    local big: { number } = {}
    for i, bx in ipairs(boxes) do
        local x0, x1 = math.floor((bx.mn.X - eps) / LINT.CELL), math.floor((bx.mx.X + eps) / LINT.CELL)
        local y0, y1 = math.floor((bx.mn.Y - eps) / LINT.CELL), math.floor((bx.mx.Y + eps) / LINT.CELL)
        local z0, z1 = math.floor((bx.mn.Z - eps) / LINT.CELL), math.floor((bx.mx.Z + eps) / LINT.CELL)
        if (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > LINT.BIG_CELLS then
            table.insert(big, i)
        else
            for gx = x0, x1 do
                for gy = y0, y1 do
                    for gz = z0, z1 do
                        local key = `{gx},{gy},{gz}`
                        local cell = grid[key]
                        if not cell then
                            cell = { list = {}, x = gx, y = gy, z = gz }
                            grid[key] = cell
                        end
                        table.insert(cell.list, i)
                    end
                end
            end
        end
    end
    local seen: { [number]: boolean } = {}
    local out: { { number } } = {}
    local function consider(i: number, j: number)
        if i == j then
            return
        end
        if i > j then
            i, j = j, i
        end
        local key = i * (count + 1) + j
        if seen[key] then
            return
        end
        seen[key] = true
        local a, b = boxes[i], boxes[j]
        if a.mn.X - eps <= b.mx.X and b.mn.X - eps <= a.mx.X
            and a.mn.Y - eps <= b.mx.Y and b.mn.Y - eps <= a.mx.Y
            and a.mn.Z - eps <= b.mx.Z and b.mn.Z - eps <= a.mx.Z then
            table.insert(out, { i, j })
        end
    end
    -- A crowded cell (thousands of sub-stud parts) is split into the 4 x 4 x 4
    -- cells a quarter its size, each box only into the ones inside the crowded
    -- cell (a long rod isn't split along its whole length in every cell it
    -- crosses).
    local function pairCell(list: { number }, size: number, cx: number, cy: number, cz: number)
        if #list <= LINT.CROWD or size < 0.5 then
            for p = 1, #list do
                for q = p + 1, #list do
                    consider(list[p], list[q])
                end
            end
            return
        end
        local sub: { [string]: { list: { number }, x: number, y: number, z: number } } = {}
        for _, i in ipairs(list) do
            local bx = boxes[i]
            local x0, x1 = math.max(math.floor((bx.mn.X - eps) / size), cx * 4), math.min(math.floor((bx.mx.X + eps) / size), cx * 4 + 3)
            local y0, y1 = math.max(math.floor((bx.mn.Y - eps) / size), cy * 4), math.min(math.floor((bx.mx.Y + eps) / size), cy * 4 + 3)
            local z0, z1 = math.max(math.floor((bx.mn.Z - eps) / size), cz * 4), math.min(math.floor((bx.mx.Z + eps) / size), cz * 4 + 3)
            for gx = x0, x1 do
                for gy = y0, y1 do
                    for gz = z0, z1 do
                        local key = `{gx},{gy},{gz}`
                        local cell = sub[key]
                        if not cell then
                            cell = { list = {}, x = gx, y = gy, z = gz }
                            sub[key] = cell
                        end
                        table.insert(cell.list, i)
                    end
                end
            end
        end
        for _, cell in pairs(sub) do
            pairCell(cell.list, size / 4, cell.x, cell.y, cell.z)
        end
    end
    for _, cell in pairs(grid) do
        pairCell(cell.list, LINT.CELL / 4, cell.x, cell.y, cell.z)
    end
    for _, i in ipairs(big) do
        for j = 1, count do
            consider(i, j)
        end
    end
    table.sort(out, function(p, q)
        return p[1] < q[1] or (p[1] == q[1] and p[2] < q[2])
    end)
    return out
end

-- Do two oriented boxes overlap or come within eps of each other? Separating
-- axis test over both boxes' face axes and the cross products of their edges.
local function boxesTouch(a: any, b: any, eps: number): boolean
    local d = b.c - a.c
    local axes: { Vector3 } = { a.ax[1], a.ax[2], a.ax[3], b.ax[1], b.ax[2], b.ax[3] }
    for i = 1, 3 do
        for j = 1, 3 do
            local cross = a.ax[i]:Cross(b.ax[j])
            if cross.Magnitude > 1e-6 then
                table.insert(axes, cross.Unit)
            end
        end
    end
    for _, l in ipairs(axes) do
        local ra = a.h[1] * math.abs(a.ax[1]:Dot(l)) + a.h[2] * math.abs(a.ax[2]:Dot(l)) + a.h[3] * math.abs(a.ax[3]:Dot(l))
        local rb = b.h[1] * math.abs(b.ax[1]:Dot(l)) + b.h[2] * math.abs(b.ax[2]:Dot(l)) + b.h[3] * math.abs(b.ax[3]:Dot(l))
        if math.abs(d:Dot(l)) > ra + rb + eps then
            return false
        end
    end
    return true
end

-- The part of a convex polygon (a list of {x, y}) where nx*x + ny*y <= c.
local function clipHalf(poly: { { number } }, nx: number, ny: number, c: number): { { number } }
    local out: { { number } } = {}
    local count = #poly
    for i = 1, count do
        local p, q = poly[i], poly[i % count + 1]
        local dp, dq = nx * p[1] + ny * p[2] - c, nx * q[1] + ny * q[2] - c
        if dp <= 0 then
            table.insert(out, p)
        end
        if (dp < 0 and dq > 0) or (dp > 0 and dq < 0) then
            local t = dp / (dp - dq)
            table.insert(out, { p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t })
        end
    end
    return out
end

local function polyArea(poly: { { number } }): number
    local sum = 0
    for i = 1, #poly do
        local p, q = poly[i], poly[i % #poly + 1]
        sum += p[1] * q[2] - q[1] * p[2]
    end
    return math.abs(sum) / 2
end

-- Centroid {x, y} of a polygon; {0, 0} when it has no area.
local function polyCentroid(poly: { { number } }): (number, number)
    local twice, cx, cy = 0, 0, 0
    for i = 1, #poly do
        local p, q = poly[i], poly[i % #poly + 1]
        local cross = p[1] * q[2] - q[1] * p[2]
        twice += cross
        cx += (p[1] + q[1]) * cross
        cy += (p[2] + q[2]) * cross
    end
    if twice == 0 then
        return 0, 0
    end
    return cx / (3 * twice), cy / (3 * twice)
end

-- Shared area of face `ka` of box a and face `kb` of box b, both facing `n`
-- and lying in one plane (b's face clipped to a's face rectangle), and the
-- world point at the middle of that shared area.
local function faceOverlapArea(a: any, ka: number, b: any, kb: number, n: Vector3): (number, Vector3)
    local i1, i2 = ka % 3 + 1, (ka + 1) % 3 + 1
    local j1, j2 = kb % 3 + 1, (kb + 1) % 3 + 1
    local e1, e2 = a.ax[i1], a.ax[i2]
    local fa = a.c + n * a.h[ka]
    local fb = b.c + n * b.h[kb]
    local poly: { { number } } = {}
    for _, s in ipairs({ { 1, 1 }, { -1, 1 }, { -1, -1 }, { 1, -1 } }) do
        local p = fb + b.ax[j1] * (s[1] * b.h[j1]) + b.ax[j2] * (s[2] * b.h[j2]) - fa
        table.insert(poly, { p:Dot(e1), p:Dot(e2) })
    end
    local hx, hy = a.h[i1], a.h[i2]
    poly = clipHalf(poly, 1, 0, hx)
    poly = clipHalf(poly, -1, 0, hx)
    poly = clipHalf(poly, 0, 1, hy)
    poly = clipHalf(poly, 0, -1, hy)
    local cx, cy = polyCentroid(poly)
    return polyArea(poly), fa + e1 * cx + e2 * cy
end

-- Every place where a face of box a and a face of box b lie in one plane and
-- face the same way (they z-fight there), largest first, as {area, normal,
-- center, depth}. Faces that meet back to back face away and don't count.
local function coplanarFaces(a: any, b: any, eps: number): { any }
    local out: { any } = {}
    for ka = 1, 3 do
        for _, sa in ipairs({ 1, -1 }) do
            local n = a.ax[ka] * sa
            local planeA = n:Dot(a.c) + a.h[ka]
            for kb = 1, 3 do
                if math.abs(n:Dot(b.ax[kb])) > 1 - 1e-4 then
                    local planeB = n:Dot(b.c) + b.h[kb]
                    if math.abs(planeA - planeB) < eps then
                        local area, center = faceOverlapArea(a, ka, b, kb, n)
                        if area > 0 then
                            -- depth: how far in from the face both parts still are
                            table.insert(out, { area = area, normal = n, center = center, depth = math.min(a.h[ka], b.h[kb]) })
                        end
                    end
                end
            end
        end
    end
    table.sort(out, function(p, q)
        return p.area > q.area
    end)
    return out
end

-- Parts with equal keys have the same kind (class plus shape or mesh), size
-- and placement, to a thousandth of a stud.
local function dupKey(kind: string, cf: CFrame, size: Vector3): string
    local x, y, p = cf:VectorToWorldSpace(Vector3.xAxis), cf:VectorToWorldSpace(Vector3.yAxis), cf.Position
    local function q(v: number): number
        return math.round(v * 1000)
    end
    return string.format("%s|%d,%d,%d|%d,%d,%d|%d,%d,%d|%d,%d,%d", kind,
        q(p.X), q(p.Y), q(p.Z), q(size.X), q(size.Y), q(size.Z), q(x.X), q(x.Y), q(x.Z), q(y.X), q(y.Y), q(y.Z))
end

-- Union-find over `count` items: each item's group id is the smallest index
-- among the items its links join.
local function lintGroups(count: number, links: { { number } }): { number }
    local parent: { number } = table.create(count, 0)
    for i = 1, count do
        parent[i] = i
    end
    local function find(i: number): number
        while parent[i] ~= i do
            parent[i] = parent[parent[i]]
            i = parent[i]
        end
        return i
    end
    for _, link in ipairs(links) do
        local a, b = find(link[1]), find(link[2])
        if a < b then
            parent[b] = a
        elseif b < a then
            parent[a] = b
        end
    end
    local out: { number } = table.create(count, 0)
    for i = 1, count do
        out[i] = find(i)
    end
    return out
end

-- Which of `count` assemblies are held: those linked, directly or through
-- other assemblies, to a seed (an anchored one, a vehicle, a mover). Two
-- loose assemblies on one hinge hold nothing.
local function lintHeld(count: number, links: { { number } }, seeds: { boolean }): { boolean }
    local groupOf = lintGroups(count, links)
    local seeded: { [number]: boolean } = {}
    for i = 1, count do
        if seeds[i] then
            seeded[groupOf[i]] = true
        end
    end
    local out: { boolean } = table.create(count, false)
    for i = 1, count do
        out[i] = seeded[groupOf[i]] == true
    end
    return out
end

-- Where to cast rays down from under a box: its lowest corners (pulled 10%
-- toward the middle so a ray doesn't graze an edge) and, under a flat bottom,
-- its middle; all at the lowest corner's height.
local function footPoints(b: any): { Vector3 }
    local corners: { Vector3 } = {}
    for _, s in ipairs({ { 1, 1, 1 }, { 1, 1, -1 }, { 1, -1, 1 }, { 1, -1, -1 }, { -1, 1, 1 }, { -1, 1, -1 }, { -1, -1, 1 }, { -1, -1, -1 } }) do
        table.insert(corners, b.c + b.ax[1] * (s[1] * b.h[1]) + b.ax[2] * (s[2] * b.h[2]) + b.ax[3] * (s[3] * b.h[3]))
    end
    local low = math.huge
    for _, p in ipairs(corners) do
        low = math.min(low, p.Y)
    end
    local out: { Vector3 } = {}
    local sx, sz = 0, 0
    for _, p in ipairs(corners) do
        if p.Y <= low + LINT.TOUCH then
            table.insert(out, Vector3.new(p.X + (b.c.X - p.X) * 0.1, low, p.Z + (b.c.Z - p.Z) * 0.1))
            sx += p.X
            sz += p.Z
        end
    end
    local k = #out
    if k >= 3 then
        table.insert(out, Vector3.new(sx / k, low, sz / k))
    end
    return out
end

-- From the drops under a group's lowest parts: "rests" when one meets a
-- surface within LINT.TOUCH, "hovers" with the gap when the nearest surface is
-- within LINT.HOVER_MAX, else nil (nothing near below: it floats on purpose).
local function hoverVerdict(dists: { number }): (string?, number?)
    local nearest = math.huge
    for _, d in ipairs(dists) do
        if d <= LINT.TOUCH then
            return "rests", d
        end
        nearest = math.min(nearest, d)
    end
    if nearest <= LINT.HOVER_MAX then
        return "hovers", nearest
    end
    return nil, nil
end

-- The gap under a structure that floats: the nearest surface below, when it is
-- farther than LINT.HOVER_MAX. Nil when it rests or hovers (hover_gap's job)
-- or when nothing is below at all (it is the ground of its area).
local function floatVerdict(dists: { number }): number?
    local nearest: number? = nil
    for _, d in ipairs(dists) do
        if d <= LINT.HOVER_MAX then
            return nil
        end
        nearest = math.min(nearest or d, d)
    end
    return nearest
end

-- A name's whole words in lower case: "FloatingIsland2" -> floating, island;
-- "UFO_Ship" -> ufo, ship.
local function nameWords(name: string): { string }
    local out: { string } = {}
    local spaced = string.gsub(string.gsub(name, "(%u)(%u%l)", "%1 %2"), "(%l)(%u)", "%1 %2")
    for word in string.gmatch(spaced, "%a+") do
        table.insert(out, string.lower(word))
    end
    return out
end

-- Why a floating structure looks intended, or nil: the FloatsOnPurpose
-- attribute, or a name in LINT.FLOAT_WORDS (plurals too). Collision says
-- nothing: the building skill makes all decor non-colliding.
local function floatReason(marked: boolean, words: { string }): string?
    if marked then
        return "FloatsOnPurpose"
    end
    for _, w in ipairs(words) do
        local single = if string.sub(w, -1) == "s" then string.sub(w, 1, -2) else w
        if LINT.FLOAT_WORDS[w] then
            return `named "{w}"`
        elseif LINT.FLOAT_WORDS[single] then
            return `named "{single}"`
        end
    end
    return nil
end

-- Rays from a box's centre that reach just past each face and each corner:
-- terrain a part touches lies on one of them (a ray never sees terrain it
-- starts inside, so a buried centre is checked apart).
local function terrainProbes(b: any): { Vector3 }
    local out: { Vector3 } = {}
    for k = 1, 3 do
        local v = b.ax[k] * (b.h[k] + LINT.TOUCH)
        table.insert(out, v)
        table.insert(out, -v)
    end
    for _, s in ipairs({ { 1, 1, 1 }, { 1, 1, -1 }, { 1, -1, 1 }, { 1, -1, -1 }, { -1, 1, 1 }, { -1, 1, -1 }, { -1, -1, 1 }, { -1, -1, -1 } }) do
        local v = b.ax[1] * (s[1] * b.h[1]) + b.ax[2] * (s[2] * b.h[2]) + b.ax[3] * (s[3] * b.h[3])
        table.insert(out, v + v.Unit * LINT.TOUCH)
    end
    return out
end

-- How deep boxes a and b go into each other (the smallest overlap over the
-- separating axes) and the unit way b gets out of a there; nil when they
-- don't overlap.
local function penetration(a: any, b: any): (number?, Vector3?)
    local d = b.c - a.c
    local axes: { Vector3 } = { a.ax[1], a.ax[2], a.ax[3], b.ax[1], b.ax[2], b.ax[3] }
    for i = 1, 3 do
        for j = 1, 3 do
            local cross = a.ax[i]:Cross(b.ax[j])
            if cross:Dot(cross) > 1e-12 then -- (parallel edges add no axis)
                table.insert(axes, cross.Unit)
            end
        end
    end
    local best, way = math.huge, nil
    for _, l in ipairs(axes) do
        local ra = a.h[1] * math.abs(a.ax[1]:Dot(l)) + a.h[2] * math.abs(a.ax[2]:Dot(l)) + a.h[3] * math.abs(a.ax[3]:Dot(l))
        local rb = b.h[1] * math.abs(b.ax[1]:Dot(l)) + b.h[2] * math.abs(b.ax[2]:Dot(l)) + b.h[3] * math.abs(b.ax[3]:Dot(l))
        local overlap = ra + rb - math.abs(d:Dot(l))
        if overlap <= 0 then
            return nil, nil
        end
        if overlap < best then
            best, way = overlap, if d:Dot(l) < 0 then -l else l
        end
    end
    return best, way
end

-- Does box a pass through slab b (a box whose thinnest side is at most
-- LINT.SLAB of its next), inside b's face, and stick out the far side a
-- little: more than LINT.TOUCH, at most LINT.POKE_RATIO of the near side and
-- at most LINT.POKE_MAX?
-- An even pass-through (a post through a deck) is meant. Returns {far, near,
-- normal (toward the far side), tip (the middle of what sticks out)} or nil.
local function pokeThrough(a: any, b: any): any
    local thin = 1
    for k = 2, 3 do
        if b.h[k] < b.h[thin] then
            thin = k
        end
    end
    local next = math.huge
    for k = 1, 3 do
        if k ~= thin then
            next = math.min(next, b.h[k])
        end
    end
    if b.h[thin] > LINT.SLAB * next then
        return nil
    end
    local d = a.c - b.c
    local function reach(l: Vector3): number
        return a.h[1] * math.abs(a.ax[1]:Dot(l)) + a.h[2] * math.abs(a.ax[2]:Dot(l)) + a.h[3] * math.abs(a.ax[3]:Dot(l))
    end
    for k = 1, 3 do
        if k ~= thin and math.abs(d:Dot(b.ax[k])) + reach(b.ax[k]) > b.h[k] + LINT.TOUCH then
            return nil
        end
    end
    local n = b.ax[thin]
    local t, ra = d:Dot(n), reach(n)
    local above, below = t + ra - b.h[thin], -b.h[thin] - (t - ra)
    if above <= LINT.TOUCH or below <= LINT.TOUCH then
        return nil
    end
    local far, near, side = above, below, 1
    if below < above then
        far, near, side = below, above, -1
    end
    if far > near * LINT.POKE_RATIO or far > LINT.POKE_MAX then
        return nil
    end
    return { far = far, near = near, normal = n * side, tip = a.c + n * (side * (b.h[thin] + far / 2) - t) }
end

-- The share of box a inside any of the boxes `hiders`, from 27 points spread
-- through it out to LINT.TOUCH inside its faces (a part sticking out more
-- than that shows).
local function insideShare(a: any, hiders: { any }): number
    if #hiders == 0 then
        return 0
    end
    local inside = 0
    local s1, s2, s3 = a.h[1] - math.min(0.1 * a.h[1], LINT.TOUCH), a.h[2] - math.min(0.1 * a.h[2], LINT.TOUCH), a.h[3] - math.min(0.1 * a.h[3], LINT.TOUCH)
    for x = -1, 1 do
        for y = -1, 1 do
            for z = -1, 1 do
                local p = a.c + a.ax[1] * (x * s1) + a.ax[2] * (y * s2) + a.ax[3] * (z * s3)
                for _, h in ipairs(hiders) do
                    local q = p - h.c
                    if math.abs(q:Dot(h.ax[1])) <= h.h[1] + 1e-3 and math.abs(q:Dot(h.ax[2])) <= h.h[2] + 1e-3
                        and math.abs(q:Dot(h.ax[3])) <= h.h[3] + 1e-3 then
                        inside += 1
                        break
                    end
                end
            end
        end
    end
    return inside / 27
end

-- Where a walking path may end to reach a goal with bounds mn..mx: a part is a
-- place to stand, so its top; a model or folder is reached at its top or at
-- its base (a house through its door). Pathfinding drops each point onto the
-- surface below it.
local function goalTargets(standOn: boolean, mn: Vector3, mx: Vector3): { Vector3 }
    local x, z = (mn.X + mx.X) / 2, (mn.Z + mx.Z) / 2
    local top = Vector3.new(x, mx.Y + 3, z)
    if standOn then
        return { top }
    end
    return { top, Vector3.new(x, mn.Y + 3, z) }
end

-- "x,y,z" (spaces and brackets allowed) as a point, else nil: goals and
-- `start` take a point where no part marks the spot.
local function lintPoint(s: any): Vector3?
    if type(s) ~= "string" then
        return nil
    end
    local x, y, z = string.match(s, "^%s*%[?%s*([%-%d%.]+)%s*,%s*([%-%d%.]+)%s*,%s*([%-%d%.]+)%s*%]?%s*$")
    if not x then
        return nil
    end
    local px, py, pz = tonumber(x), tonumber(y), tonumber(z)
    if px and py and pz then
        return Vector3.new(px, py, pz)
    end
    return nil
end

-- For each light {pos, range}: the most lights that reach one spot it reaches
-- (itself included), and that spot. A crowded spot renders every one of their
-- shadow maps. Spots are the lights' positions and, up to LINT.MID_LIGHTS
-- lights, the middle of each overlap between two lights and the average
-- position of each light with the lights it overlaps (a ring of lamps stacks
-- in its center, where no lamp stands).
local function lightStacks(lights: { any }): ({ number }, { Vector3 })
    local spots: { Vector3 } = {}
    for _, a in ipairs(lights) do
        table.insert(spots, a.pos)
    end
    if #lights <= LINT.MID_LIGHTS then
        local sum: { Vector3 } = {}
        local with: { number } = table.create(#lights, 1)
        for i, a in ipairs(lights) do
            sum[i] = a.pos
        end
        for i = 1, #lights do
            for j = i + 1, #lights do
                local a, b = lights[i], lights[j]
                local d = (b.pos - a.pos).Magnitude
                if d > 0 and d <= a.range + b.range then
                    local from, to = math.max(0, d - b.range), math.min(d, a.range)
                    table.insert(spots, a.pos + (b.pos - a.pos) * ((from + to) / 2 / d))
                    sum[i] += b.pos
                    sum[j] += a.pos
                    with[i] += 1
                    with[j] += 1
                end
            end
        end
        for i = 1, #lights do
            if with[i] > 2 then
                table.insert(spots, sum[i] / with[i])
            end
        end
    end
    local stacks: { number } = table.create(#lights, 0)
    local worst: { Vector3 } = {}
    for _, at in ipairs(spots) do
        local reach: { number } = {}
        for i, l in ipairs(lights) do
            if (at - l.pos).Magnitude <= l.range then
                table.insert(reach, i)
            end
        end
        for _, i in ipairs(reach) do
            if #reach > stacks[i] then
                stacks[i] = #reach
                worst[i] = at
            end
        end
    end
    return stacks, worst
end

-- Up to `max` of `all` issues, taken in turn from each kind so one noisy check
-- can't hide the others, grouped by kind in first-seen order; and how many
-- were left out.
local function lintPick(all: { any }, max: number): ({ any }, number)
    local kinds: { string } = {}
    local byKind: { [string]: { any } } = {}
    for _, it in ipairs(all) do
        local list = byKind[it.issue]
        if not list then
            list = {}
            byKind[it.issue] = list
            table.insert(kinds, it.issue)
        end
        table.insert(list, it)
    end
    local take: { [string]: number } = {}
    local total, round = 0, 1
    while total < math.min(max, #all) do
        for _, k in ipairs(kinds) do
            if total < max and #byKind[k] >= round then
                take[k] = round
                total += 1
            end
        end
        round += 1
    end
    local out: { any } = {}
    for _, k in ipairs(kinds) do
        for n = 1, take[k] or 0 do
            table.insert(out, byKind[k][n])
        end
    end
    return out, #all - #out
end

-- build lint: report what looks or plays wrong in the scene, with the fix.
-- Every part in Workspace takes part in touching and light stacking, so a sign
-- on a wall outside `paths` still holds it up; issues are reported only for
-- what lies under `paths` (default: all of Workspace).
handlers.build_lint = function(payload)
    local errors: { string } = {}
    local isRoot: { [Instance]: boolean } = {}
    if payload.paths == nil then
        isRoot[workspace] = true
    else
        local found, missing = resolveMany(payload.paths)
        for _, p in ipairs(missing) do
            table.insert(errors, `not found: {p}`)
        end
        for _, inst in ipairs(found) do
            if inst == workspace or inst:IsDescendantOf(workspace) then
                isRoot[inst] = true
            else
                table.insert(errors, `not in Workspace: {pathOf(inst)}`)
            end
        end
        if next(isRoot) == nil then
            return { error = "nothing to check (" .. table.concat(errors, "; ") .. "): give `paths` in Workspace, or none for all of it" }
        end
    end
    -- Goals: paths, or "x,y,z" points where no part marks the spot
    local goalPaths: { any } = {}
    local pointGoals: { any } = {}
    for _, g in ipairs(listOf(payload.goals)) do
        local point = lintPoint(g)
        if point then
            table.insert(pointGoals, { label = g, at = { point } })
        else
            table.insert(goalPaths, g)
        end
    end
    local goalsFound, missingGoals = resolveMany(goalPaths)
    for _, p in ipairs(missingGoals) do
        table.insert(errors, `goal not found: {p}`)
    end
    local goals: { Instance } = {}
    for _, goal in ipairs(goalsFound) do
        if goal == workspace or goal:IsDescendantOf(workspace) then
            table.insert(goals, goal)
        else
            table.insert(errors, `goal not in Workspace: {pathOf(goal)}`)
        end
    end

    -- Collect. Left out: what moves with a player or isn't scenery (models with
    -- a Humanoid, tools, accessories, the camera, Terrain) and the MCP debug
    -- folders.
    local parts: { BasePart } = {}
    local inRoots: { boolean } = {}
    local lights: { any } = {}
    local spawns: { SpawnLocation } = {}
    local seats: { BasePart } = {}
    local constraints: { Constraint } = {}
    local characters = 0
    local stack: { any } = { { inst = workspace, inside = isRoot[workspace] == true } }
    while #stack > 0 do
        local top = table.remove(stack) :: any
        local inst: Instance, inside: boolean = top.inst, top.inside
        if inst:IsA("Terrain") or inst:IsA("Camera") or inst:IsA("Tool") or inst:IsA("Accoutrement")
            or (inst.Parent == workspace and string.sub(inst.Name, 1, 6) == "__MCP_") then
            continue
        end
        -- (Workspace is a Model too: a stray Humanoid in it doesn't make the
        -- whole scene a character)
        if inst ~= workspace and inst:IsA("Model") and inst:FindFirstChildOfClass("Humanoid") then
            if inside then
                characters += 1
            end
            continue
        end
        if inst:IsA("BasePart") then
            table.insert(parts, inst)
            table.insert(inRoots, inside)
            if inst:IsA("SpawnLocation") and inst.Enabled then
                table.insert(spawns, inst)
            elseif inst:IsA("VehicleSeat") then
                table.insert(seats, inst)
            end
        elseif inst:IsA("Light") then
            table.insert(lights, { light = inst, inside = inside })
        elseif inst:IsA("Constraint") and inst.Enabled then
            table.insert(constraints, inst)
        end
        local kids = inst:GetChildren()
        for k = #kids, 1, -1 do
            table.insert(stack, { inst = kids[k], inside = inside or isRoot[kids[k]] == true })
        end
    end

    local allIssues: { any } = {}
    local counts: { [string]: number } = {}
    local notes: { string } = {}
    local function report(code: string, inst: Instance | string, detail: string)
        counts[code] = (counts[code] or 0) + 1
        table.insert(allIssues, { issue = code, path = if type(inst) == "string" then inst else pathOf(inst), detail = detail })
    end
    -- Is `inst` at or under one of `paths`?
    local function underRoots(inst: Instance): boolean
        local at: Instance? = inst
        while at do
            if isRoot[at] then
                return true
            end
            at = at.Parent
        end
        return false
    end

    local n = #parts
    local boxes: { any } = table.create(n)
    local fixed: { boolean } = table.create(n, false)
    local shown: { boolean } = table.create(n, false)
    local block: { boolean } = table.create(n, false)
    local byClass: { [string]: number } = {}
    local checked, unanchored, otherShapes = 0, 0, 0
    local noQuery: { string } = {} -- visible parts rays pass through (CanQuery only counts with CanCollide off), wherever they are
    local indexOf: { [BasePart]: number } = {}
    for i, p in ipairs(parts) do
        boxes[i] = lintBox(p.CFrame, p.Size)
        -- (a part welded to an anchored part stays put too)
        local root = p.AssemblyRootPart
        fixed[i] = p.Anchored or (if root then root.Anchored else false)
        shown[i] = p.Transparency < 1
        block[i] = p:IsA("Part") and p.Shape == Enum.PartType.Block
        indexOf[p] = i
        if not p.CanQuery and not p.CanCollide and p.Transparency < 1 then
            table.insert(noQuery, pathOf(p) :: string)
        end
        if inRoots[i] then
            checked += 1
            byClass[p.ClassName] = (byClass[p.ClassName] or 0) + 1
            if not p.Anchored then
                unanchored += 1
            end
            if not block[i] then
                otherShapes += 1
            end
        end
    end
    -- part_budget (building skill, section 8): a budget for the whole place,
    -- whatever `paths` checks
    if n > LINT.SMALL_PARTS then
        local over = if n > LINT.LARGE_PARTS
            then `over the large-map budget ({LINT.LARGE_PARTS})`
            else `over the small-map budget ({LINT.SMALL_PARTS}); fine for a large map (up to {LINT.LARGE_PARTS})`
        local stream = if workspace.StreamingEnabled then "" else "; Workspace.StreamingEnabled is off, so every part loads at once"
        local here = if payload.paths == nil then "" else ` ({checked} under \`paths\`)`
        report("part_budget", workspace, `{n} parts in Workspace{here}: {over}. Merge repeated detail into unions, meshes or voxels{stream}`)
    end

    -- unreachable: walking paths from each SpawnLocation (or `start`) to each
    -- goal
    local hint: string? = nil
    local targets: { any } = {}
    for _, goal in ipairs(goals) do
        local mn, mx = computeBounds(goal)
        if mn and mx then
            table.insert(targets, { label = goal, at = goalTargets(goal:IsA("BasePart"), mn, mx) })
        else
            table.insert(errors, `goal has no parts: {pathOf(goal)}`)
        end
    end
    for _, t in ipairs(pointGoals) do
        table.insert(targets, t)
    end
    local starts: { any } = {}
    if payload.start ~= nil then
        local point = lintPoint(payload.start)
        local from = if point then nil else resolvePath(tostring(payload.start))
        local mn: Vector3?, mx: Vector3? = nil, nil
        if from then
            mn, mx = computeBounds(from)
        end
        if point then
            table.insert(starts, { label = tostring(payload.start), at = point })
        elseif from and mn and mx then
            table.insert(starts, { label = pathOf(from), at = goalTargets(true, mn, mx)[1] })
        elseif from then
            table.insert(errors, `start has no parts: {pathOf(from)}`)
        else
            table.insert(errors, `start not found: {payload.start}`)
        end
    else
        for _, spawn in ipairs(spawns) do
            table.insert(starts, { label = pathOf(spawn), at = spawn.Position + Vector3.new(0, spawn.Size.Y / 2 + 3, 0) })
        end
    end
    if payload.goals == nil then
        hint = "pass goals (parts to stand on, models to reach, or \"x,y,z\" points) to check walking paths from each SpawnLocation"
    elseif #targets > 0 and #starts == 0 and payload.start == nil then
        table.insert(notes, "unreachable: no enabled SpawnLocation in Workspace, so walking paths were not checked; pass `start`")
    end
    -- Up to 3 names from `list` (labels or instances), and how many more.
    local function some(list: { any }, from: number): string
        local names: { string } = {}
        for k = from, math.min(#list, from + 2) do
            local label = list[k]
            table.insert(names, if type(label) == "string" then label else pathOf(label) :: string)
        end
        local more = #list - from + 1 - #names
        return table.concat(names, ", ") .. (if more > 0 then `, and {more} more` else "")
    end
    if #targets > 10 then
        local labels: { any } = {}
        for _, t in ipairs(targets) do
            table.insert(labels, t.label)
        end
        table.insert(notes, `unreachable: checked the first 10 goals; not checked: {some(labels, 11)}`)
    end
    if #targets > 0 and #starts > 3 then
        table.insert(notes, "unreachable: checked from the first 3 SpawnLocations")
    end
    local pathStart = os.clock()
    local skipped: { string } = {}
    for si = 1, math.min(#starts, 3) do
        local from = starts[si]
        for ti = 1, math.min(#targets, 10) do
            local t = targets[ti]
            if os.clock() - pathStart >= LINT.PATH_SECONDS then
                table.insert(skipped, `{from.label} -> {if type(t.label) == "string" then t.label else pathOf(t.label)}`)
                continue
            end
            local status: string? = nil
            for _, at in ipairs(t.at) do
                local path = PathfindingService:CreatePath({ AgentRadius = 2, AgentHeight = 5, AgentCanJump = true, AgentJumpHeight = 7.2, AgentMaxSlope = 89 })
                local ok = pcall(function()
                    path:ComputeAsync(from.at, at)
                end)
                if ok and path.Status == Enum.PathStatus.Success then
                    status = nil
                    break
                end
                status = if ok then path.Status.Name else "ComputeAsync failed"
            end
            if status then
                report("unreachable", t.label, `no walking path from {from.label} ({status}); pathfinding rarely routes jumps, so check each gap on the way by hand (a jump is about 7 studs up and 8 across)`)
            end
        end
    end
    if #skipped > 0 then
        table.insert(notes, `unreachable: pathfinding stopped after {LINT.PATH_SECONDS} s; not checked: {some(skipped, 1)}`)
    end

    -- hover_gap: groups of touching anchored, visible parts whose lowest parts
    -- stop just short of the surface under them
    local pairList = lintPairs(boxes, LINT.TOUCH)
    local links: { { number } } = {}
    for _, pr in ipairs(pairList) do
        local i, j = pr[1], pr[2]
        if fixed[i] and fixed[j] and shown[i] and shown[j] and boxesTouch(boxes[i], boxes[j], LINT.TOUCH) then
            table.insert(links, pr)
        end
    end
    local groupOf = lintGroups(n, links)
    local members: { [number]: { number } } = {}
    local order: { number } = {}
    for i = 1, n do
        if fixed[i] and shown[i] then
            local list = members[groupOf[i]]
            if not list then
                list = {}
                members[groupOf[i]] = list
                table.insert(order, groupOf[i])
            end
            table.insert(list, i)
        end
    end
    local params = RaycastParams.new()
    params.FilterType = Enum.RaycastFilterType.Exclude
    params.IgnoreWater = true
    -- How far below `at` the first visible surface is, or nil when there is
    -- none within reach. Rays pass through invisible parts and through the
    -- group's own parts (a thin plate under a floating top holds nothing up).
    -- (`owner` maps each part to its group, `reach` is how far down to look,
    -- `rays` says whether water is a surface)
    local function surfaceBelow(at: Vector3, ignore: BasePart, owner: { number }, gid: number, reach: number, rays: RaycastParams): (number?, Instance?)
        local skip: { Instance } = { ignore }
        local origin = at + Vector3.new(0, 0.01, 0)
        for _ = 1, 8 do
            rays.FilterDescendantsInstances = skip
            local hit = workspace:Raycast(origin, Vector3.new(0, -reach, 0), rays)
            if not hit then
                return nil, nil
            end
            local hp = hit.Instance
            local k = if hp:IsA("BasePart") then indexOf[hp] else nil
            if (hp:IsA("BasePart") and hp.Transparency >= 1) or (k and fixed[k] and shown[k] and owner[k] == gid) then
                table.insert(skip, hp)
            else
                return at.Y - hit.Position.Y, hp
            end
        end
        return nil, nil
    end
    -- Does the part, or a folder or model it is in, carry FloatsOnPurpose?
    local markMemo: { [Instance]: boolean } = {}
    local function markedOn(inst: Instance): boolean
        local known = markMemo[inst]
        if known ~= nil then
            return known
        end
        local parent = inst.Parent
        local marked = inst ~= workspace
            and (inst:GetAttribute("FloatsOnPurpose") == true or (if parent then markedOn(parent) else false))
        markMemo[inst] = marked
        return marked
    end
    -- A group's name in issues: the model it makes up, else its biggest part
    -- under `paths`.
    local partsIn: { [Instance]: number } = {} -- BaseParts per Model, counted once
    local function nameGroup(list: { number }): Instance
        local biggest, volume = list[1], -1
        for _, i in ipairs(list) do
            local s = parts[i].Size
            if inRoots[i] and s.X * s.Y * s.Z > volume then
                biggest, volume = i, s.X * s.Y * s.Z
            end
        end
        local model = parts[biggest]:FindFirstAncestorWhichIsA("Model")
        if model and model ~= workspace and underRoots(model) then
            local inModel = partsIn[model]
            if inModel == nil then
                local count = 0
                for _, d in ipairs(model:GetDescendants()) do
                    if d:IsA("BasePart") then
                        count += 1
                    end
                end
                partsIn[model] = count
                inModel = count
            end
            local whole = inModel == #list
            for _, i in ipairs(list) do
                whole = whole and parts[i]:IsDescendantOf(model)
            end
            if whole then
                return model
            end
        end
        return parts[biggest]
    end
    for _, gid in ipairs(order) do
        local list = members[gid]
        local reported, marked = false, false
        for _, i in ipairs(list) do
            reported = reported or inRoots[i]
            marked = marked or markedOn(parts[i])
        end
        if not reported or marked then
            continue
        end
        local low = math.huge
        for _, i in ipairs(list) do
            low = math.min(low, boxes[i].mn.Y)
        end
        local dists: { number } = {}
        local nearest, under = math.huge, nil
        local feet = 0
        for _, i in ipairs(list) do
            if boxes[i].mn.Y <= low + LINT.TOUCH and feet < 64 then
                feet += 1
                for _, at in ipairs(footPoints(boxes[i])) do
                    local d, hp = surfaceBelow(at, parts[i], groupOf, gid, LINT.HOVER_MAX + 0.11, params)
                    if d then
                        table.insert(dists, d)
                        if d < nearest then
                            nearest, under = d, hp
                        end
                    end
                end
            end
        end
        local verdict, gap = hoverVerdict(dists)
        if verdict == "hovers" and gap then
            local target = nameGroup(list)
            local g3 = r3(gap)
            local others = if target:IsA("Model") or #list == 1 then "" else ` with its {#list - 1} touching part(s)`
            report("hover_gap", target, `sits {g3} studs above {pathOf(under) or "the surface below"}: move it down {g3}{others} (build pivot offset [0, -{g3}, 0]); ignore this if it floats on purpose`)
        end
    end

    -- floating: anchored structures (visible parts joined by touch, or by a
    -- constraint between two of them) that never reach the ground: there is a
    -- surface somewhere below, they don't rest on it, and no part of them
    -- touches terrain. Nothing at all below makes a structure the ground of
    -- its area (a baseplate, a sky obby's start). Ones that look intended are
    -- left out and named in `notes`.
    local meant: { string } = {}
    do
        local ropeLinks = table.clone(links)
        for _, c in ipairs(constraints) do
            local pa = if c.Attachment0 then c.Attachment0.Parent else nil
            local pb = if c.Attachment1 then c.Attachment1.Parent else nil
            local i = if pa and pa:IsA("BasePart") then indexOf[pa] else nil
            local j = if pb and pb:IsA("BasePart") then indexOf[pb] else nil
            if i and j and i ~= j and fixed[i] and fixed[j] and shown[i] and shown[j] then
                table.insert(ropeLinks, { i, j })
            end
        end
        local floatOf = lintGroups(n, ropeLinks)
        local structures: { [number]: { number } } = {}
        local sorder: { number } = {}
        for i = 1, n do
            if fixed[i] and shown[i] then
                local list = structures[floatOf[i]]
                if not list then
                    list = {}
                    structures[floatOf[i]] = list
                    table.insert(sorder, floatOf[i])
                end
                table.insert(list, i)
            end
        end
        local terrain = workspace.Terrain
        local onlyTerrain = RaycastParams.new()
        onlyTerrain.FilterType = Enum.RaycastFilterType.Include
        onlyTerrain.FilterDescendantsInstances = { terrain }
        onlyTerrain.IgnoreWater = false
        -- (water is a surface too: a boat or a dock on a lake doesn't float)
        local wet = RaycastParams.new()
        wet.FilterType = Enum.RaycastFilterType.Exclude
        wet.IgnoreWater = false
        local nudge = Vector3.new(0.1, 0.1, 0.1)
        -- Does a part of the structure touch terrain or water, or sit with its
        -- centre buried in it? Its feet are checked first (posts sunk into a
        -- hill), then its biggest parts, 64 in all.
        local function onTerrain(list: { number }, feet: { number }): boolean
            local bySize = table.clone(list)
            table.sort(bySize, function(a, b)
                local sa, sb = parts[a].Size, parts[b].Size
                return sa.X * sa.Y * sa.Z > sb.X * sb.Y * sb.Z
            end)
            local probeOrder = table.clone(feet)
            local isFoot: { [number]: boolean } = {}
            for _, i in ipairs(feet) do
                isFoot[i] = true
            end
            for _, i in ipairs(bySize) do
                if not isFoot[i] then
                    table.insert(probeOrder, i)
                end
            end
            for k = 1, math.min(#probeOrder, 64) do
                local b = boxes[probeOrder[k]]
                for _, v in ipairs(terrainProbes(b)) do
                    if workspace:Raycast(b.c, v, onlyTerrain) then
                        return true
                    end
                end
                local mats, occ = terrain:ReadVoxels(Region3.new(b.c - nudge, b.c + nudge):ExpandToGrid(4), 4)
                for x = 1, occ.Size.X do
                    for y = 1, occ.Size.Y do
                        for z = 1, occ.Size.Z do
                            local m = mats[x][y][z]
                            if m ~= Enum.Material.Air and occ[x][y][z] >= LINT.SOLID then
                                return true
                            end
                        end
                    end
                end
            end
            return false
        end
        -- The words of the structure's part names and of the folders and
        -- models they are in.
        local wordsOf: { [Instance]: { string } } = {}
        local function structureWords(list: { number }): { string }
            local out: { string } = {}
            local seen: { [Instance]: boolean } = {}
            for _, i in ipairs(list) do
                local at: Instance? = parts[i]
                while at and at ~= workspace and not seen[at] do
                    seen[at] = true
                    local words = wordsOf[at]
                    if not words then
                        words = nameWords(at.Name)
                        wordsOf[at] = words
                    end
                    table.move(words, 1, #words, #out + 1, out)
                    at = at.Parent
                end
            end
            return out
        end
        local floor = workspace.FallenPartsDestroyHeight
        local floaters: { any } = {}
        for _, sid in ipairs(sorder) do
            local list = structures[sid]
            local reported, marked = false, false
            for _, i in ipairs(list) do
                reported = reported or inRoots[i]
                marked = marked or markedOn(parts[i])
            end
            if not reported then
                continue
            end
            local low = math.huge
            for _, i in ipairs(list) do
                low = math.min(low, boxes[i].mn.Y)
            end
            local dists: { number } = {}
            local nearest, under = math.huge, nil
            local feet: { number } = {}
            for _, i in ipairs(list) do
                if boxes[i].mn.Y <= low + LINT.TOUCH and #feet < 64 then
                    table.insert(feet, i)
                    for _, at in ipairs(footPoints(boxes[i])) do
                        local d, hp = surfaceBelow(at, parts[i], floatOf, sid, math.max(at.Y - floor, LINT.HOVER_MAX + 0.11), wet)
                        if d then
                            table.insert(dists, d)
                            if d < nearest then
                                nearest, under = d, hp
                            end
                        end
                    end
                end
            end
            local gap = floatVerdict(dists)
            if gap and not onTerrain(list, feet) then
                local why = floatReason(marked, structureWords(list))
                if why then
                    table.insert(meant, `{pathOf(nameGroup(list))} ({why})`)
                else
                    table.insert(floaters, { list = list, gap = gap, under = under, first = list[1] })
                end
            end
        end
        -- lowest gap first: a small gap is usually a mistake, a big one often
        -- on purpose
        table.sort(floaters, function(a, b)
            return a.gap < b.gap or (a.gap == b.gap and a.first < b.first)
        end)
        for _, f in ipairs(floaters) do
            local target = nameGroup(f.list)
            local g3 = r3(f.gap)
            local others = if target:IsA("Model") or #f.list == 1 then "" else ` with its {#f.list - 1} attached part(s)`
            report("floating", target, `floats {g3} studs above {pathOf(f.under) or "the surface below"}, and nothing holds it up: lower it {g3}{others} (build drop, or build pivot offset [0, -{g3}, 0]); if it floats on purpose, set the attribute FloatsOnPurpose = true on it`)
        end
    end

    -- will_fall: unanchored assemblies that nothing anchored holds, directly or
    -- through enabled constraints (a door on a hinge in an anchored frame). A
    -- vehicle seat, or a constraint on one attachment (a mover), makes its
    -- assemblies a mechanism.
    local rootIndex: { [BasePart]: number } = {}
    local roots: { BasePart } = {}
    local seeds: { boolean } = {}
    local function rootOf(host: Instance?): number?
        local root = if host and host:IsA("BasePart") then host.AssemblyRootPart else nil
        if not root then
            return nil
        end
        local known = rootIndex[root]
        if known then
            return known
        end
        table.insert(roots, root)
        local k = #roots
        rootIndex[root] = k
        seeds[k] = root.Anchored
        return k
    end
    local candidates: { number } = {}
    local firstIn: { [number]: BasePart } = {} -- an assembly's first loose part under `paths`
    for i, p in ipairs(parts) do
        local k = if inRoots[i] and not p.Anchored then rootOf(p) else nil
        if k then
            table.insert(candidates, k)
            firstIn[k] = firstIn[k] or p
        end
    end
    for _, seat in ipairs(seats) do
        local k = rootOf(seat)
        if k then
            seeds[k] = true
        end
    end
    local holdLinks: { { number } } = {}
    local linked: { [number]: boolean } = {}
    for _, c in ipairs(constraints) do
        local a = rootOf(if c.Attachment0 then c.Attachment0.Parent else nil)
        local b = rootOf(if c.Attachment1 then c.Attachment1.Parent else nil)
        if a and b then
            table.insert(holdLinks, { a, b })
            linked[a], linked[b] = true, true
        elseif a or b then
            seeds[(a or b) :: number] = true
        end
    end
    local heldBy = lintHeld(#roots, holdLinks, seeds)
    local looseCount: { [number]: number } = {}
    local looseOrder: { number } = {}
    for _, k in ipairs(candidates) do
        if not heldBy[k] then
            if not looseCount[k] then
                looseCount[k] = 0
                table.insert(looseOrder, k)
            end
            looseCount[k] += 1
        end
    end
    for _, k in ipairs(looseOrder) do
        local c = looseCount[k]
        local fix = if linked[k]
            then "anchor the part its constraints should hang from"
            else "anchor it"
        report("will_fall", if underRoots(roots[k]) then roots[k] else firstIn[k], `unanchored, and nothing anchored holds it{if linked[k] then ", not even through its constraints" else ""} ({c} part{if c == 1 then "" else "s"}): it falls or gets pushed when the game runs; {fix} (instance set Anchored true) unless it should move`)
    end

    -- duplicate: same kind, size and placement
    local firstAt: { [string]: number } = {}
    for i, p in ipairs(parts) do
        local kind = p.ClassName
        if p:IsA("Part") then
            kind ..= ":" .. p.Shape.Name
        elseif p:IsA("MeshPart") then
            kind ..= ":" .. p.MeshId
        end
        local key = dupKey(kind, p.CFrame, p.Size)
        local first = firstAt[key]
        if not first then
            firstAt[key] = i
        elseif inRoots[i] or inRoots[first] then
            local keep, extra = if inRoots[i] then first else i, if inRoots[i] then i else first
            report("duplicate", parts[extra], `same size and place as {pathOf(parts[keep])}: delete one (instance delete)`)
        end
    end

    -- z_fighting: two visible block parts with a face in one plane that look
    -- different there
    local function looksDifferent(p: BasePart, q: BasePart): boolean
        if p.Material ~= q.Material or p.MaterialVariant ~= q.MaterialVariant then
            return true
        end
        if math.abs(p.Transparency - q.Transparency) > 0.001 or math.abs(p.Reflectance - q.Reflectance) > 0.001 then
            return true
        end
        local a, b = p.Color, q.Color
        if math.abs(a.R - b.R) + math.abs(a.G - b.G) + math.abs(a.B - b.B) > 0.006 then
            return true
        end
        return p:FindFirstChildWhichIsA("Decal") ~= nil or q:FindFirstChildWhichIsA("Decal") ~= nil
    end
    -- A shared face pressed against something visible is hidden (two parts on
    -- one floor share their bottom face), so its flicker never shows. Block
    -- parts press where their box is. Terrain, meshes and other shapes are
    -- found by a ray from inside both parts out through the face: box queries
    -- never return terrain, and a ray never sees what it starts inside.
    local probe = OverlapParams.new()
    probe.FilterType = Enum.RaycastFilterType.Exclude
    local reach = RaycastParams.new()
    reach.FilterType = Enum.RaycastFilterType.Exclude
    reach.IgnoreWater = true
    local function hidden(face: any, p: BasePart, q: BasePart): boolean
        local at, normal = face.center, face.normal
        probe.FilterDescendantsInstances = { p, q }
        for _, other in ipairs(workspace:GetPartBoundsInBox(CFrame.new(at + normal * (LINT.PLANE_EPS + 0.03)), Vector3.new(0.02, 0.02, 0.02), probe)) do
            if other.Transparency < 1 and other:IsA("Part") and other.Shape == Enum.PartType.Block then
                return true
            end
        end
        local skip: { Instance } = { p, q }
        for _ = 1, 3 do
            reach.FilterDescendantsInstances = skip
            local hit = workspace:Raycast(at - normal * face.depth, normal * (face.depth + 0.05), reach)
            if not hit then
                return false
            end
            local hp = hit.Instance
            if hp:IsA("Terrain") or not hp:IsA("BasePart") or hp.Transparency < 1 then
                return true
            end
            table.insert(skip, hp)
        end
        return false
    end
    for _, pr in ipairs(pairList) do
        local i, j = pr[1], pr[2]
        if (inRoots[i] or inRoots[j]) and block[i] and block[j] and shown[i] and shown[j] and looksDifferent(parts[i], parts[j]) then
            for _, face in ipairs(coplanarFaces(boxes[i], boxes[j], LINT.PLANE_EPS)) do
                if face.area > LINT.MIN_AREA and not hidden(face, parts[i], parts[j]) then
                    -- Name the smaller part (the one to move or trim) when both
                    -- are under `paths`.
                    local si, sj = parts[i].Size, parts[j].Size
                    local smaller = if si.X * si.Y * si.Z <= sj.X * sj.Y * sj.Z then i else j
                    local here = if inRoots[i] and inRoots[j] then smaller elseif inRoots[i] then i else j
                    local there = if here == i then j else i
                    local facing = string.format("[%.2f, %.2f, %.2f]", face.normal.X, face.normal.Y, face.normal.Z)
                    -- A part thinner than the fix (a rug on a floor) would
                    -- leave a gap if moved, so it grows instead.
                    local hereBox = boxes[here]
                    local thick = 0
                    for k = 1, 3 do
                        thick += 2 * hereBox.h[k] * math.abs(face.normal:Dot(hereBox.ax[k]))
                    end
                    local step = LINT.PLANE_EPS * 2
                    local fix = if thick < step
                        then `make it at least {step} studs thick, keeping the side that lies on the other where it is`
                        else `move one at least {step} studs out along that face`
                    report("z_fighting", parts[here], `a face lies in one plane with {pathOf(parts[there])}'s, overlapping {r3(face.area)} sq studs (facing {facing}): they flicker; {fix}, or trim the overlap`)
                    break
                end
            end
        end
    end

    -- Overlaps: hidden_part, poke_through, clipping. Parts LINT.SEEN
    -- transparent or more (barriers, touch triggers) never count, and only
    -- nearly opaque block parts hide what is inside them. OverlapsOnPurpose on
    -- a part, or on a folder or model it is in, leaves it out.
    do
        local overlapMemo: { [Instance]: boolean } = {}
        local function overlapMarked(inst: Instance): boolean
            local known = overlapMemo[inst]
            if known ~= nil then
                return known
            end
            local parent = inst.Parent
            local marked = inst ~= workspace
                and (inst:GetAttribute("OverlapsOnPurpose") == true or (if parent then overlapMarked(parent) else false))
            overlapMemo[inst] = marked
            return marked
        end
        local seen: { boolean } = table.create(n, false)
        local solid: { boolean } = table.create(n, false) -- a block whose box is its shape (no SpecialMesh)
        local hides: { boolean } = table.create(n, false)
        for i, p in ipairs(parts) do
            seen[i] = p.Transparency < LINT.SEEN and not overlapMarked(p)
            solid[i] = block[i] and p:FindFirstChildWhichIsA("DataModelMesh") == nil
            hides[i] = solid[i] and p.Transparency <= LINT.HIDE_ALPHA
                and p.Material ~= Enum.Material.Glass and p.Material ~= Enum.Material.ForceField
        end
        -- Is point p inside box b?
        local function holds(b: any, p: Vector3): boolean
            local q = p - b.c
            return math.abs(q:Dot(b.ax[1])) <= b.h[1] + 1e-3 and math.abs(q:Dot(b.ax[2])) <= b.h[2] + 1e-3
                and math.abs(q:Dot(b.ax[3])) <= b.h[3] + 1e-3
        end
        local function vec(v: Vector3): string
            local function r2(x: number): number
                local r = math.round(x * 100) / 100
                return if r == 0 then 0 else r -- no "-0.00"
            end
            return string.format("[%.2f, %.2f, %.2f]", r2(v.X), r2(v.Y), r2(v.Z))
        end

        -- hidden_part: a visible part almost wholly inside opaque block parts.
        -- Left out: a part that works from inside (a light, an effect, a
        -- sound, a prompt, a script), holds a joint (a rig's or a hinge's) or
        -- a tag scripts find it by, a model's PrimaryPart, spawns and seats.
        local busy = { "Light", "ParticleEmitter", "Beam", "Trail", "Fire", "Smoke", "Sparkles", "Sound",
            "ProximityPrompt", "ClickDetector", "LuaSourceContainer", "SurfaceGui", "BillboardGui" }
        local function working(p: BasePart): boolean
            if p:IsA("SpawnLocation") or p:IsA("Seat") or p:IsA("VehicleSeat") or #p:GetJoints() > 0 or #p:GetTags() > 0 then
                return true
            end
            local at = p.Parent
            while at and at ~= workspace do
                if at:IsA("Model") and at.PrimaryPart == p then
                    return true
                end
                at = at.Parent
            end
            for _, d in ipairs(p:GetDescendants()) do
                for _, class in ipairs(busy) do
                    if d:IsA(class) then
                        return true
                    end
                end
            end
            return false
        end
        local hidersOf: { [number]: { number } } = {}
        for _, pr in ipairs(pairList) do
            for _, o in ipairs({ { pr[1], pr[2] }, { pr[2], pr[1] } }) do
                local i, j = o[1], o[2]
                if inRoots[i] and seen[i] and hides[j] then
                    local list = hidersOf[i] or {}
                    hidersOf[i] = list
                    table.insert(list, j)
                end
            end
        end
        -- A face that lies on a hider's surface, looks different and isn't
        -- pressed against anything shows (z_fighting names it).
        local function showsAFace(i: number, list: { number }): boolean
            for _, j in ipairs(list) do
                if looksDifferent(parts[i], parts[j]) then
                    for _, face in ipairs(coplanarFaces(boxes[i], boxes[j], LINT.PLANE_EPS)) do
                        if face.area > LINT.MIN_AREA and not hidden(face, parts[i], parts[j]) then
                            return true
                        end
                    end
                end
            end
            return false
        end
        local hiddenPart: { [number]: boolean } = {}
        for i = 1, n do
            local list = hidersOf[i]
            if not list then
                continue
            end
            -- (cheap first: a part whose middle is out in the open shows)
            local covered = false
            for _, j in ipairs(list) do
                covered = covered or holds(boxes[j], boxes[i].c)
            end
            if not covered then
                continue
            end
            -- (a part in the same place as this one is a duplicate's or
            -- z-fighting's business)
            local hb: { any } = {}
            local main, mainSize = nil, -1
            for _, j in ipairs(list) do
                if insideShare(boxes[j], { boxes[i] }) < LINT.HIDDEN_SHARE then
                    table.insert(hb, boxes[j])
                    local s = parts[j].Size
                    if s.X * s.Y * s.Z > mainSize then
                        main, mainSize = j, s.X * s.Y * s.Z
                    end
                end
            end
            local share = insideShare(boxes[i], hb)
            if main and share >= LINT.HIDDEN_SHARE and not working(parts[i]) and not showsAFace(i, list) then
                hiddenPart[i] = true
                local more = if #hb > 1 then ` and {#hb - 1} more part(s)` else ""
                report("hidden_part", parts[i], `{math.round(share * 100)}% inside {pathOf(parts[main])}{more}, so nobody sees it, yet it costs a part: delete it (instance delete); if it must stay, set the attribute OverlapsOnPurpose = true on it`)
            end
        end

        -- poke_through: a part through a slab (a wall, a floor, a tabletop)
        -- that sticks out a little on the far side, where it shows: not
        -- inside an opaque part or terrain there (a leg that ends in the
        -- ground).
        local terrain = workspace.Terrain
        local nudge = Vector3.new(0.1, 0.1, 0.1)
        local around = OverlapParams.new()
        around.FilterType = Enum.RaycastFilterType.Exclude
        local function tipHidden(tip: Vector3, a: BasePart, b: BasePart): boolean
            around.FilterDescendantsInstances = { a, b }
            for _, other in ipairs(workspace:GetPartBoundsInBox(CFrame.new(tip), Vector3.new(0.02, 0.02, 0.02), around)) do
                local k = indexOf[other]
                if other.Transparency <= LINT.HIDE_ALPHA then
                    -- (inside a block part's box exactly; other shapes are
                    -- given the benefit of the doubt)
                    if not (k and solid[k]) or holds(boxes[k], tip) then
                        return true
                    end
                end
            end
            local mats, occ = terrain:ReadVoxels(Region3.new(tip - nudge, tip + nudge):ExpandToGrid(4), 4)
            for x = 1, occ.Size.X do
                for y = 1, occ.Size.Y do
                    for z = 1, occ.Size.Z do
                        if mats[x][y][z] ~= Enum.Material.Air and occ[x][y][z] >= LINT.SOLID then
                            return true
                        end
                    end
                end
            end
            return false
        end
        local function boxShaped(p: BasePart): boolean
            return p:IsA("Part") and p.Shape ~= Enum.PartType.Wedge and p.Shape ~= Enum.PartType.CornerWedge
                and p:FindFirstChildWhichIsA("DataModelMesh") == nil
        end
        -- clipping: the structure of a part is the outermost model below a
        -- folder or Workspace; loose parts have none
        local structOf: { [Instance]: Instance } = {}
        local loose: { [Instance]: boolean } = {}
        local function structureOf(p: BasePart): Instance?
            local parent = p.Parent
            if not parent or loose[parent] then
                return nil
            end
            local known = structOf[parent]
            if known then
                return known
            end
            local found: Instance? = nil
            local at: Instance? = parent
            while at and at ~= workspace do
                if at:IsA("Model") then
                    found = at
                elseif found then
                    break
                end
                at = at.Parent
            end
            if found then
                structOf[parent] = found
            else
                loose[parent] = true
            end
            return found
        end
        -- A structure's size: its part count, then the volume of its parts.
        local sizeOf: { [Instance]: { number } } = {}
        local function sizeOfModel(model: Instance): { number }
            local known = sizeOf[model]
            if known then
                return known
            end
            local count, volume = 0, 0
            for _, d in ipairs(model:GetDescendants()) do
                if d:IsA("BasePart") then
                    count += 1
                    volume += d.Size.X * d.Size.Y * d.Size.Z
                end
            end
            sizeOf[model] = { count, volume }
            return sizeOf[model]
        end
        local function smaller(a: Instance, b: Instance): boolean
            local sa, sb = sizeOfModel(a), sizeOfModel(b)
            if sa[1] ~= sb[1] then
                return sa[1] < sb[1]
            elseif sa[2] ~= sb[2] then
                return sa[2] < sb[2]
            end
            return pathOf(a) < pathOf(b)
        end
        local within = OverlapParams.new()
        within.FilterType = Enum.RaycastFilterType.Include
        local clips: { [Instance]: { [Instance]: any } } = {}
        local clipOrder: { any } = {}
        for _, pr in ipairs(pairList) do
            local i, j = pr[1], pr[2]
            if not (inRoots[i] or inRoots[j]) or not seen[i] or not seen[j] or hiddenPart[i] or hiddenPart[j] then
                continue
            end
            local poked = false
            for _, o in ipairs({ { i, j }, { j, i } }) do
                local a, b = o[1], o[2]
                if inRoots[a] and solid[b] and boxShaped(parts[a]) then
                    local poke = pokeThrough(boxes[a], boxes[b])
                    if poke and not tipHidden(poke.tip, parts[a], parts[b]) then
                        local step = poke.far + LINT.TOUCH
                        report("poke_through", parts[a], `goes through {pathOf(parts[b])} and sticks out {r3(poke.far)} studs on the far side: pull it back {r3(step)} (build pivot offset {vec(-poke.normal * step)}) or shorten it; if it is meant, set the attribute OverlapsOnPurpose = true on it`)
                        poked = true
                        break
                    end
                end
            end
            if poked then
                continue
            end
            local si, sj = structureOf(parts[i]), structureOf(parts[j])
            if not si or not sj or si == sj then
                continue
            end
            local depth, way = penetration(boxes[i], boxes[j])
            if not depth or not way or depth < LINT.CLIP_MIN or math.abs(way.Y) > LINT.CLIP_FLAT then
                continue
            end
            -- Same look overlaps without a seam (kit walls, fence posts,
            -- canopies), and one box inside the other is hidden_part's or
            -- duplicate's business.
            if not looksDifferent(parts[i], parts[j]) or insideShare(boxes[i], { boxes[j] }) >= LINT.HIDDEN_SHARE
                or insideShare(boxes[j], { boxes[i] }) >= LINT.HIDDEN_SHARE then
                continue
            end
            -- (a box is exact for a block; other shapes are checked in the engine)
            if not solid[i] or not solid[j] then
                within.FilterDescendantsInstances = { parts[j] }
                if #workspace:GetPartsInPart(parts[i], within) == 0 then
                    continue
                end
            end
            local lo, hi = si, sj
            local flip = false
            if smaller(sj, si) then
                lo, hi, flip = sj, si, true
            end
            local row = clips[lo] or {}
            clips[lo] = row
            local known = row[hi]
            if not known then
                known = { lo = lo, hi = hi, depth = 0 }
                row[hi] = known
                table.insert(clipOrder, known)
            end
            if depth > known.depth then
                -- lo moves out: `way` is how j gets out of i
                known.depth = depth
                known.mine, known.theirs = if flip then parts[j] else parts[i], if flip then parts[i] else parts[j]
                known.way = if flip then way else -way
            end
        end
        for _, c in ipairs(clipOrder) do
            -- The smaller structure moves, unless only the other is under `paths`.
            local step = c.depth + LINT.TOUCH
            local actor, mine, other, theirs, move
            if underRoots(c.lo) or underRoots(c.mine) then
                actor = if underRoots(c.lo) then c.lo else c.mine
                mine, other, theirs, move = c.mine, c.hi, c.theirs, c.way * step
            else
                actor = if underRoots(c.hi) then c.hi else c.theirs
                mine, other, theirs, move = c.theirs, c.lo, c.mine, -c.way * step
            end
            report("clipping", actor, `goes {r3(c.depth)} studs into {pathOf(other)} ({pathOf(mine)} into {pathOf(theirs)}): move it out (build pivot offset {vec(move)}) or reshape it; if it is meant, set the attribute OverlapsOnPurpose = true on it`)
        end
    end

    -- shadow_lights: every shadow-casting light in Workspace counts toward a
    -- spot's stack; only lights under `paths` are reported
    local shadow: { any } = {}
    local litInside = 0
    for _, entry in ipairs(lights) do
        local light = entry.light :: any
        local host = (entry.light :: Instance).Parent
        local pos: Vector3? = nil
        if host and host:IsA("BasePart") then
            pos = host.Position
        elseif host and host:IsA("Attachment") then
            pos = host.WorldPosition
        end
        if entry.inside then
            litInside += 1
        end
        if pos and light.Enabled and light.Shadows and light.Brightness > 0 and light.Range > 0 then
            table.insert(shadow, { light = entry.light, inside = entry.inside, pos = pos, range = light.Range })
        end
    end
    local stacks, spotOf = lightStacks(shadow)
    if #shadow > LINT.MID_LIGHTS then
        table.insert(notes, `shadow_lights: {#shadow} shadow lights, so stacks were measured only where a light stands`)
    end
    local byStack: { number } = {}
    for i = 1, #shadow do
        table.insert(byStack, i)
    end
    table.sort(byStack, function(a, b)
        return stacks[a] > stacks[b] or (stacks[a] == stacks[b] and a < b)
    end)
    local covered: { boolean } = table.create(#shadow, false)
    local worst, shadowInside = 0, 0
    for _, i in ipairs(byStack) do
        if shadow[i].inside then
            shadowInside += 1
            worst = math.max(worst, stacks[i])
            if stacks[i] > LINT.SHADOW_STACK and not covered[i] then
                local spot = spotOf[i]
                local around = if (spot - shadow[i].pos).Magnitude > 0.01
                    then string.format(" around [%.1f, %.1f, %.1f]", spot.X, spot.Y, spot.Z)
                    else ""
                report("shadow_lights", shadow[i].light, `{stacks[i]} shadow-casting lights reach one spot{around} (budget {LINT.SHADOW_STACK}): turn Shadows off on the ones that matter least`)
                for j, other in ipairs(shadow) do
                    if (spot - other.pos).Magnitude <= other.range then
                        covered[j] = true
                    end
                end
            end
        end
    end

    -- triangles (stats only): unions report their own count; each distinct mesh
    -- is read once through EditableMesh, within 3 seconds
    local unionTris, meshTris, unread = 0, 0, 0
    local meshSeen: { [string]: boolean } = {}
    local started = os.clock()
    for i, p in ipairs(parts) do
        if not inRoots[i] then
            continue
        end
        if p:IsA("UnionOperation") then
            local ok, tris = pcall(function()
                return (p :: any).TriangleCount
            end)
            if ok and type(tris) == "number" then
                unionTris += tris
            else
                unread += 1
            end
        elseif p:IsA("MeshPart") then
            local id = if p.MeshId ~= "" then p.MeshId else pathOf(p) :: string
            if not meshSeen[id] then
                meshSeen[id] = true
                local ok, mesh = false, nil
                if os.clock() - started < 3 then
                    ok, mesh = pcall(function()
                        return AssetService:CreateEditableMeshAsync(p.MeshContent)
                    end)
                end
                if ok and mesh then
                    meshTris += #mesh:GetFaces()
                    mesh:Destroy()
                else
                    unread += 1
                end
            end
        end
    end

    if payload.paths == nil then
        table.insert(notes, 1, "checked all of Workspace: pass `paths` to check one zone")
    end
    if otherShapes > 0 then
        table.insert(notes, `z_fighting: only block parts are compared; {otherShapes} other part(s) (wedges, cylinders, meshes, unions) were not`)
    end
    if #noQuery > 0 then
        local named = table.concat(noQuery, ", ", 1, math.min(#noQuery, 3)) .. (if #noQuery > 3 then `, and {#noQuery - 3} more` else "")
        table.insert(notes, `hover_gap: rays pass through the {#noQuery} part(s) with CanQuery off ({named}), so a gap above one of those is measured to what lies under it, or missed`)
    end
    if #meant > 0 then
        table.insert(notes, `floating: left out {#meant} structure(s) that look like they float on purpose: {some(meant, 1)}`)
    end
    if characters > 0 then
        table.insert(notes, `{characters} model(s) with a Humanoid were left out`)
    end
    if unread > 0 then
        table.insert(notes, `triangles: {unread} mesh(es) or union(s) couldn't be read (another creator's asset, or past the 3 s budget)`)
    end
    local issues, cut = lintPick(allIssues, LINT.MAX_ISSUES)
    local out: any = {
        checked = checked,
        issues = issues,
        truncated = if cut > 0 then cut else nil,
        counts = counts,
        stats = {
            parts = checked,
            by_class = byClass,
            unanchored = unanchored,
            lights = litInside,
            shadow_lights = shadowInside,
            max_shadow_stack = worst,
            union_triangles = unionTris,
            unique_mesh_triangles = meshTris,
            meshes_unread = unread,
            streaming = workspace.StreamingEnabled,
        },
    }
    if #notes > 0 then
        out.notes = notes
    end
    if hint then
        out.hint = hint
    end
    return withErrors(out, errors)
end

end -- build

-- ---------------------------------------------------------------------------
-- terrain
-- ---------------------------------------------------------------------------
do

local TERRAIN_MATERIALS: { [string]: boolean } = {
    Air = true, Asphalt = true, Basalt = true, Brick = true, Cobblestone = true, Concrete = true,
    CrackedLava = true, Glacier = true, Grass = true, Ground = true, Ice = true, LeafyGrass = true,
    Limestone = true, Mud = true, Pavement = true, Rock = true, Salt = true, Sand = true,
    Sandstone = true, Slate = true, Snow = true, WoodPlanks = true, Water = true,
}

local function terrainMaterial(name: any): (EnumItem?, string?)
    local item = enumFrom(Enum.Material, name)
    if not item or not TERRAIN_MATERIALS[item.Name] then
        return nil, `"{tostring(name)}" is not a terrain material`
    end
    return item, nil
end

local function fillShape(shape: any): string?
    local terrain = workspace.Terrain
    local kind = string.lower(tostring(shape.shape or "block"))
    local material, err = terrainMaterial(shape.material or "Grass")
    if not material then
        return err
    end
    local rot = toVector3(shape.rotation)
    local rotCf = if rot then CFrame.fromOrientation(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z)) else CFrame.new()
    local center = toVector3(shape.center)
    local size = toVector3(shape.size)
    local mn, mx = toVector3(shape.min), toVector3(shape.max)
    if mn and mx then
        center = (mn + mx) / 2
        size = (mx - mn):Abs()
    end
    if kind == "block" or kind == "wedge" then
        if not (center and size) then
            return `{kind} needs center + size (or min + max)`
        end
        if kind == "block" then
            terrain:FillBlock(CFrame.new(center) * rotCf, size, material :: any)
        else
            terrain:FillWedge(CFrame.new(center) * rotCf, size, material :: any)
        end
    elseif kind == "ball" then
        local radius = tonumber(shape.radius)
        if not (center and radius) then
            return "ball needs center + radius"
        end
        terrain:FillBall(center, radius, material :: any)
    elseif kind == "cylinder" then
        local radius = tonumber(shape.radius)
        local height = tonumber(shape.height)
        if not (center and radius and height) then
            return "cylinder needs center + radius + height"
        end
        terrain:FillCylinder(CFrame.new(center) * rotCf, height, radius, material :: any)
    else
        return `unknown shape "{kind}" (block, ball, cylinder, wedge)`
    end
    return nil
end

handlers.terrain_fill = function(payload)
    return withRecording("MCP terrain fill", function()
        local errors: { string } = {}
        local filled = 0
        for i, shape in ipairs(listOf(payload.shapes)) do
            if type(shape) ~= "table" then
                table.insert(errors, `shapes[{i}]: expected an object`)
                continue
            end
            local ok, err = pcall(fillShape, shape)
            if ok and not err then
                filled += 1
            else
                table.insert(errors, `shapes[{i}]: {err}`)
            end
        end
        return withErrors({ filled = filled }, errors)
    end)
end

local function regionOf(minRaw: any, maxRaw: any): Region3?
    local mn, mx = toVector3(minRaw), toVector3(maxRaw)
    if not (mn and mx) then
        return nil
    end
    return Region3.new(mn:Min(mx), mn:Max(mx)):ExpandToGrid(4)
end

handlers.terrain_replace = function(payload)
    local region = regionOf(payload.min, payload.max)
    if not region then
        return { error = "min and max are required" }
    end
    local from, err1 = terrainMaterial(payload.material)
    local to, err2 = terrainMaterial(payload.to_material)
    if not from or not to then
        return { error = err1 or err2 }
    end
    return withRecording("MCP terrain replace", function()
        workspace.Terrain:ReplaceMaterial(region, 4, from :: any, to :: any)
        return { ok = true }
    end)
end

handlers.terrain_clear = function(payload)
    return withRecording("MCP terrain clear", function()
        if payload.all then
            workspace.Terrain:Clear()
            return { ok = true, cleared = "all" }
        end
        local region = regionOf(payload.min, payload.max)
        if not region then
            error("min and max are required (or all:true)")
        end
        workspace.Terrain:FillBlock(region.CFrame, region.Size, Enum.Material.Air)
        return { ok = true, cleared = { min = v3list(region.CFrame.Position - region.Size / 2), max = v3list(region.CFrame.Position + region.Size / 2) } }
    end)
end

-- Rolling landscape from layered noise, written as terrain columns.
handlers.terrain_generate = function(payload)
    local mn, mx = toVector3(payload.min), toVector3(payload.max)
    if not (mn and mx) then
        return { error = "min and max are required" }
    end
    local lo, hi = mn:Min(mx), mn:Max(mx)
    local base = tonumber(payload.base_height) or 0
    local amplitude = tonumber(payload.amplitude) or 20
    local feature = math.max(tonumber(payload.feature_size) or 120, 8)
    local seed = tonumber(payload.seed) or 1
    local water = tonumber(payload.water_level)
    local bottom = math.min(lo.Y, base - amplitude - 8)
    local res = math.max(tonumber(payload.resolution) or 4, 4)
    local width, depth = hi.X - lo.X, hi.Z - lo.Z
    while (width / res) * (depth / res) > 40000 do
        res *= 2
    end

    local bands: { any } = {}
    if isList(payload.bands) then
        for i, b in ipairs(payload.bands) do
            local mat, err = terrainMaterial(b.material)
            if not mat then
                return { error = `bands[{i}]: {err}` }
            end
            table.insert(bands, { below = tonumber(b.below) or math.huge, material = mat })
        end
    else
        local sandTop = if water then water + 2 else base - amplitude * 0.35
        bands = {
            { below = sandTop, material = Enum.Material.Sand },
            { below = base + amplitude * 0.55, material = Enum.Material.Grass },
            { below = math.huge, material = Enum.Material.Rock },
        }
    end
    local function materialAt(h: number): any
        for _, b in ipairs(bands) do
            if h < b.below then
                return b.material
            end
        end
        return bands[#bands].material
    end

    local so = (seed % 997) * 13.37 + 0.5
    local function heightAt(x: number, z: number): number
        local total, amp, freq, norm = 0, 1, 1 / feature, 0
        for _ = 1, 4 do
            total += math.noise(x * freq + so, z * freq - so, so * 0.5) * amp
            norm += amp
            amp *= 0.5
            freq *= 2
        end
        return base + (total / norm) * amplitude * 2
    end

    return withRecording("MCP terrain generate", function()
        local terrain = workspace.Terrain
        local columns = 0
        local minH, maxH = math.huge, -math.huge
        local x = lo.X + res / 2
        while x < hi.X do
            local z = lo.Z + res / 2
            while z < hi.Z do
                local h = heightAt(x, z)
                minH, maxH = math.min(minH, h), math.max(maxH, h)
                if h > bottom then
                    terrain:FillBlock(CFrame.new(x, (bottom + h) / 2, z), Vector3.new(res, h - bottom, res), materialAt(h))
                end
                if water and h < water then
                    terrain:FillBlock(CFrame.new(x, (h + water) / 2, z), Vector3.new(res, water - h, res), Enum.Material.Water)
                end
                columns += 1
                if columns % 800 == 0 then
                    task.wait()
                end
                z += res
            end
            x += res
        end
        return {
            ok = true,
            columns = columns,
            resolution = res,
            height_range = { r3(minH), r3(maxH) },
        }
    end)
end
end -- terrain

-- ---------------------------------------------------------------------------
-- environment: lighting, atmosphere, sky, clouds, post effects
-- ---------------------------------------------------------------------------
do

local EFFECT_CLASSES: { [string]: string } = {
    bloom = "BloomEffect",
    color_correction = "ColorCorrectionEffect",
    sun_rays = "SunRaysEffect",
    depth_of_field = "DepthOfFieldEffect",
    blur = "BlurEffect",
}

local ENV_PRESETS: { [string]: any } = {
    day = {
        lighting = { ClockTime = 14, Brightness = 3, Ambient = "#464646", OutdoorAmbient = "#808080", ExposureCompensation = 0, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 1, GlobalShadows = true },
        atmosphere = { Density = 0.3, Offset = 0.25, Color = "#C7CED6", Decay = "#6A7480", Glare = 0, Haze = 0.5 },
        clouds = { Cover = 0.5, Density = 0.7, Color = "#FFFFFF" },
        sky = { StarCount = 3000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.4, Size = 24, Threshold = 1.8 }, color_correction = { Brightness = 0, Contrast = 0.05, Saturation = 0.05, TintColor = "#FFFFFF" }, sun_rays = { Intensity = 0.05, Spread = 0.6 } },
    },
    morning = {
        lighting = { ClockTime = 7.2, Brightness = 2, Ambient = "#3C3A3A", OutdoorAmbient = "#8A7F74", ExposureCompensation = 0.1, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 1, GlobalShadows = true },
        atmosphere = { Density = 0.35, Offset = 0.3, Color = "#E8D6BC", Decay = "#A07052", Glare = 0.4, Haze = 1.2 },
        clouds = { Cover = 0.45, Density = 0.6, Color = "#FFEBD6" },
        sky = { StarCount = 3000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.5, Size = 28, Threshold = 1.6 }, color_correction = { Brightness = 0, Contrast = 0.05, Saturation = 0.08, TintColor = "#FFF4E6" }, sun_rays = { Intensity = 0.12, Spread = 0.8 } },
    },
    sunset = {
        lighting = { ClockTime = 17.8, Brightness = 2, Ambient = "#3C2A28", OutdoorAmbient = "#8C5E4A", ExposureCompensation = 0.1, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 1, GlobalShadows = true },
        atmosphere = { Density = 0.4, Offset = 0.2, Color = "#FFB27A", Decay = "#9A4F3A", Glare = 1, Haze = 2 },
        clouds = { Cover = 0.55, Density = 0.6, Color = "#FFC7A0" },
        sky = { StarCount = 3000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.6, Size = 30, Threshold = 1.4 }, color_correction = { Brightness = 0, Contrast = 0.08, Saturation = 0.12, TintColor = "#FFE6D2" }, sun_rays = { Intensity = 0.15, Spread = 0.9 } },
    },
    night = {
        lighting = { ClockTime = 0, Brightness = 1, Ambient = "#1E2230", OutdoorAmbient = "#2A3148", ExposureCompensation = 0.2, EnvironmentDiffuseScale = 0.6, EnvironmentSpecularScale = 0.6, GlobalShadows = true },
        atmosphere = { Density = 0.35, Offset = 0.1, Color = "#3A4660", Decay = "#1C2233", Glare = 0, Haze = 0.5 },
        clouds = { Cover = 0.3, Density = 0.5, Color = "#5A6480" },
        sky = { StarCount = 5000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.8, Size = 24, Threshold = 1.2 }, color_correction = { Brightness = -0.02, Contrast = 0.1, Saturation = -0.1, TintColor = "#D6E0FF" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
    },
    overcast = {
        lighting = { ClockTime = 13, Brightness = 1.2, Ambient = "#4A4C50", OutdoorAmbient = "#8A8E94", ExposureCompensation = 0, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 0.5, GlobalShadows = true },
        atmosphere = { Density = 0.45, Offset = 0.1, Color = "#B8BEC4", Decay = "#8A9096", Glare = 0, Haze = 2.5 },
        clouds = { Cover = 0.9, Density = 0.8, Color = "#B0B4B8" },
        sky = { StarCount = 3000, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 0.2, Size = 20, Threshold = 2 }, color_correction = { Brightness = 0, Contrast = 0, Saturation = -0.15, TintColor = "#F0F4F8" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
    },
    foggy = {
        lighting = { ClockTime = 10, Brightness = 1, Ambient = "#505458", OutdoorAmbient = "#8C9094", ExposureCompensation = 0, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 0.5, GlobalShadows = true },
        atmosphere = { Density = 0.7, Offset = 0, Color = "#C8CCD0", Decay = "#9AA0A6", Glare = 0, Haze = 3 },
        clouds = { Cover = 0.8, Density = 0.7, Color = "#C0C4C8" },
        sky = { StarCount = 3000, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 0.2, Size = 20, Threshold = 2 }, color_correction = { Brightness = 0, Contrast = -0.05, Saturation = -0.2, TintColor = "#F4F6F8" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
    },
    horror = {
        lighting = { ClockTime = 0.5, Brightness = 0.3, Ambient = "#101010", OutdoorAmbient = "#1A1414", ExposureCompensation = -0.2, EnvironmentDiffuseScale = 0.3, EnvironmentSpecularScale = 0.5, GlobalShadows = true },
        atmosphere = { Density = 0.6, Offset = 0, Color = "#2A2020", Decay = "#100808", Glare = 0, Haze = 2 },
        clouds = { Cover = 0.85, Density = 0.9, Color = "#2A2424" },
        sky = { StarCount = 0, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 0.3, Size = 18, Threshold = 1.5 }, color_correction = { Brightness = -0.05, Contrast = 0.25, Saturation = -0.5, TintColor = "#FFE0D8" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
    },
    space = {
        lighting = { ClockTime = 0, Brightness = 2, Ambient = "#202028", OutdoorAmbient = "#101018", ExposureCompensation = 0, EnvironmentDiffuseScale = 0.2, EnvironmentSpecularScale = 1, GlobalShadows = true },
        sky = { StarCount = 5000, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 1, Size = 24, Threshold = 1 }, color_correction = { Brightness = 0, Contrast = 0.15, Saturation = 0.05, TintColor = "#E8ECFF" }, sun_rays = { Intensity = 0, Spread = 0.5 } },
        remove = { "atmosphere", "clouds" },
    },
    underwater = {
        lighting = { ClockTime = 12, Brightness = 1, Ambient = "#1F4E5F", OutdoorAmbient = "#2B6F8A", ExposureCompensation = 0, EnvironmentDiffuseScale = 1, EnvironmentSpecularScale = 0.5, GlobalShadows = true },
        atmosphere = { Density = 0.8, Offset = 0, Color = "#2B7A9A", Decay = "#0D3A4E", Glare = 0, Haze = 2.5 },
        sky = { StarCount = 0, CelestialBodiesShown = false },
        effects = { bloom = { Intensity = 0.5, Size = 30, Threshold = 1.5 }, color_correction = { Brightness = 0, Contrast = 0, Saturation = -0.1, TintColor = "#A8E0FF" }, sun_rays = { Intensity = 0.1, Spread = 1 }, blur = { Size = 3 } },
        remove = { "clouds" },
    },
    cartoon = {
        lighting = { ClockTime = 13, Brightness = 3, Ambient = "#7A7A7A", OutdoorAmbient = "#A0A0A0", ExposureCompensation = 0, EnvironmentDiffuseScale = 0.5, EnvironmentSpecularScale = 0.2, GlobalShadows = true },
        atmosphere = { Density = 0.2, Offset = 0.3, Color = "#D8EEFF", Decay = "#A8C8FF", Glare = 0, Haze = 0 },
        clouds = { Cover = 0.55, Density = 0.4, Color = "#FFFFFF" },
        sky = { StarCount = 3000, CelestialBodiesShown = true },
        effects = { bloom = { Intensity = 0.3, Size = 24, Threshold = 1.5 }, color_correction = { Brightness = 0.02, Contrast = 0.1, Saturation = 0.35, TintColor = "#FFFFFF" }, sun_rays = { Intensity = 0.05, Spread = 0.5 } },
    },
}

local SKY_FACES = { "SkyboxBk", "SkyboxDn", "SkyboxFt", "SkyboxLf", "SkyboxRt", "SkyboxUp" }

local function removeEnvironmentPart(name: string)
    local Lighting = game:GetService("Lighting")
    if name == "clouds" then
        for _, c in ipairs(workspace.Terrain:GetChildren()) do
            if c:IsA("Clouds") then
                c:Destroy()
            end
        end
        return
    end
    local className = EFFECT_CLASSES[name] or (if name == "atmosphere" then "Atmosphere" elseif name == "sky" then "Sky" else nil)
    if not className then
        return
    end
    for _, c in ipairs(Lighting:GetChildren()) do
        if c.ClassName == className then
            c:Destroy()
        end
    end
end

-- Apply one layer (a preset or the caller's overrides).
local function applyEnvironmentLayer(layer: any, errors: { string }): number
    local Lighting = game:GetService("Lighting")
    local changed = 0
    local function setAll(inst: Instance, props: any, label: string)
        if type(props) ~= "table" then
            return
        end
        for _, key in ipairs(orderedKeys(props)) do
            local ok, err = setProperty(inst, key, props[key])
            if ok then
                changed += 1
            else
                table.insert(errors, `{label}.{key}: {err}`)
            end
        end
    end
    for _, name in ipairs(listOf(layer.remove)) do
        removeEnvironmentPart(tostring(name))
    end
    setAll(Lighting, layer.lighting, "lighting")
    if type(layer.atmosphere) == "table" then
        setAll(ensureChild(Lighting, "Atmosphere"), layer.atmosphere, "atmosphere")
    end
    if type(layer.sky) == "table" then
        local sky = ensureChild(Lighting, "Sky")
        local props = table.clone(layer.sky)
        local box = props.skybox
        props.skybox = nil
        if box ~= nil then
            for _, face in ipairs(SKY_FACES) do
                props[face] = box
            end
        end
        setAll(sky, props, "sky")
    end
    if type(layer.clouds) == "table" then
        setAll(ensureChild(workspace.Terrain, "Clouds"), layer.clouds, "clouds")
    end
    if type(layer.effects) == "table" then
        for name, props in pairs(layer.effects) do
            local className = EFFECT_CLASSES[name]
            if not className then
                table.insert(errors, `effects.{name}: unknown effect (bloom, color_correction, sun_rays, depth_of_field, blur)`)
            else
                setAll(ensureChild(Lighting, className), props, `effects.{name}`)
            end
        end
    end
    return changed
end

handlers.environment_apply = function(payload)
    local preset = nil
    if payload.preset ~= nil then
        preset = ENV_PRESETS[payload.preset]
        if not preset then
            return { error = "unknown preset: " .. tostring(payload.preset) }
        end
    end
    return withRecording("MCP environment", function()
        local errors: { string } = {}
        local changed = 0
        if preset then
            changed += applyEnvironmentLayer(preset, errors)
        end
        changed += applyEnvironmentLayer({
            lighting = payload.lighting,
            atmosphere = payload.atmosphere,
            sky = payload.sky,
            clouds = payload.clouds,
            effects = payload.effects,
            remove = payload.remove,
        }, errors)
        return withErrors({ preset = payload.preset, changed = changed }, errors)
    end)
end

local function propsOf(inst: Instance?, names: { string }): any
    if not inst then
        return nil
    end
    local out = {}
    for _, n in ipairs(names) do
        local ok, v = readProp(inst, n)
        if ok then
            out[n] = serializeValue(v)
        end
    end
    return out
end

handlers.environment_inspect = function(_payload)
    local Lighting = game:GetService("Lighting")
    local effects = {}
    local function collect(parent: Instance?)
        if not parent then
            return
        end
        for _, c in ipairs(parent:GetChildren()) do
            if c:IsA("PostEffect") then
                local names = { "Enabled" }
                for _, n in ipairs({ "Intensity", "Size", "Threshold", "Brightness", "Contrast", "Saturation", "TintColor", "Spread", "FarIntensity", "FocusDistance", "InFocusRadius", "NearIntensity" }) do
                    table.insert(names, n)
                end
                table.insert(effects, { path = pathOf(c), class = c.ClassName, props = propsOf(c, names) })
            end
        end
    end
    collect(Lighting)
    collect(workspace.CurrentCamera)
    local sky = Lighting:FindFirstChildOfClass("Sky")
    return {
        lighting = propsOf(Lighting, {
            "ClockTime", "Brightness", "Ambient", "OutdoorAmbient", "ExposureCompensation", "EnvironmentDiffuseScale",
            "EnvironmentSpecularScale", "GlobalShadows", "ShadowSoftness", "Technology", "FogStart", "FogEnd", "FogColor",
            "GeographicLatitude",
        }),
        atmosphere = propsOf(Lighting:FindFirstChildOfClass("Atmosphere"), { "Density", "Offset", "Color", "Decay", "Glare", "Haze" }),
        sky = propsOf(sky, { "SkyboxBk", "SkyboxDn", "SkyboxFt", "SkyboxLf", "SkyboxRt", "SkyboxUp", "SunTextureId", "MoonTextureId", "StarCount", "CelestialBodiesShown", "SunAngularSize", "MoonAngularSize" }),
        clouds = propsOf(workspace.Terrain:FindFirstChildOfClass("Clouds"), { "Enabled", "Cover", "Density", "Color" }),
        effects = effects,
    }
end
end -- environment

-- ---------------------------------------------------------------------------
-- script: write / edit / check / run
-- ---------------------------------------------------------------------------
do

-- Syntax check with the Luau compiler. Returns (ok, message, line).
local function syntaxCheck(source: string, chunkName: string): (boolean, string?, number?)
    local fn, err = loadstring(source, chunkName)
    if fn then
        return true, nil, nil
    end
    local line = if err then tonumber(string.match(err, ":(%d+):")) else nil
    return false, tostring(err), line
end

-- A few lines around `line` so a syntax error can be fixed without re-reading.
local function contextLines(source: string, line: number?): string?
    if not line then
        return nil
    end
    local lines = string.split(source, "\n")
    local out = {}
    for i = math.max(1, line - 2), math.min(#lines, line + 2) do
        table.insert(out, `{i}: {lines[i]}`)
    end
    return table.concat(out, "\n")
end

-- Cheap checks for common Roblox mistakes.
local LINT_RULES = {
    { pattern = "%f[%w_%.:]wait%s*%(", message = "wait() is deprecated; use task.wait()" },
    { pattern = "%f[%w_%.:]spawn%s*%(", message = "spawn() is deprecated; use task.spawn()" },
    { pattern = "%f[%w_%.:]delay%s*%(", message = "delay() is deprecated; use task.delay()" },
    { pattern = ":connect%s*%(", message = ":connect is deprecated; use :Connect" },
    { pattern = "Instance%.new%s*%(%s*[\"'][%w_]+[\"']%s*,", message = "Instance.new(class, parent) is slow; set Parent after the properties" },
    { pattern = "%f[%w_]getfenv%s*%(", message = "getfenv disables Luau optimizations" },
    { pattern = "%f[%w_]setfenv%s*%(", message = "setfenv disables Luau optimizations" },
    { pattern = ":InvokeClient%s*%(", message = "InvokeClient: a client can hang the server; use a RemoteEvent" },
}

local function lintSource(source: string): { string }
    local warnings = {}
    for lineNo, line in ipairs(string.split(source, "\n")) do
        local code = string.gsub(line, "%-%-.*$", "")
        for _, rule in ipairs(LINT_RULES) do
            if string.find(code, rule.pattern) then
                table.insert(warnings, `line {lineNo}: {rule.message}`)
                if #warnings >= 20 then
                    return warnings
                end
            end
        end
    end
    return warnings
end

-- Where scripts actually run. A script in the wrong container silently does nothing.
local function placementWarning(inst: Instance): string?
    local function under(name: string): boolean
        local ok, svc = pcall(function()
            return game:GetService(name)
        end)
        return ok and svc ~= nil and inst:IsDescendantOf(svc)
    end
    if inst:IsA("LocalScript") then
        if under("ServerScriptService") or under("ServerStorage") then
            return "LocalScripts don't run on the server; put it in StarterPlayerScripts, StarterCharacterScripts, StarterGui, StarterPack, or ReplicatedFirst"
        end
        if under("Workspace") and not inst:FindFirstAncestorWhichIsA("Tool") then
            return "LocalScripts in Workspace only run inside the player's character; use StarterPlayer.StarterPlayerScripts"
        end
        if under("ReplicatedStorage") then
            return "LocalScripts don't run in ReplicatedStorage (use a ModuleScript there, required by a LocalScript)"
        end
    elseif inst:IsA("Script") then
        local ctx = (inst :: any).RunContext
        if ctx == Enum.RunContext.Legacy or ctx == nil then
            if under("ReplicatedStorage") or under("ServerStorage") or under("StarterPlayer") or under("StarterGui") or under("ReplicatedFirst") or under("StarterPack") then
                return "Server Scripts only run in Workspace or ServerScriptService (or set RunContext)"
            end
        end
    end
    return nil
end

local SCRIPT_CLASSES = { Script = true, LocalScript = true, ModuleScript = true }

-- -- Guarded writes --------------------------------------------------------
-- Every write to an existing script goes through writeScriptSource. It carries
-- the hash of the text the agent last read (its expected_hash, or the one the
-- server remembers for this session) and is refused with source_conflict when
-- the script holds something else by now, so nobody's newer text is lost.

-- Plain-text replace (no patterns). Returns (new text, count).
local function plainReplace(s: string, find: string, repl: string, all: boolean): (string, number)
    local out = {}
    local count = 0
    local pos = 1
    while true do
        local a, b = string.find(s, find, pos, true)
        if not a or (count >= 1 and not all) then
            break
        end
        table.insert(out, string.sub(s, pos, a - 1))
        table.insert(out, repl)
        count += 1
        pos = (b :: number) + 1
    end
    table.insert(out, string.sub(s, pos))
    return table.concat(out), count
end

local function countPlain(s: string, find: string): number
    local n, pos = 0, 1
    while true do
        local a, b = string.find(s, find, pos, true)
        if not a then
            return n
        end
        n += 1
        pos = (b :: number) + 1
    end
end

local CONFLICT_HINT = "The script changed since you read it: explore read_script again and redo your change on its text. Only when the user wants their copy replaced, pass current_hash as expected_hash."
local NEAR_SECONDS = 0.2 -- a find that misses runs nearLines before any yield: keep Studio responsive

-- Lines of `now` that differ from `before`, with 3 lines of context, at most
-- 40 entries: {line, now} for context, {line, now, was} for a changed line
-- (`was` is that line in `before`; false where a text has no such line).
local function differingLines(before: string, now: string): { any }
    local a, b = string.split(before, "\n"), string.split(now, "\n")
    local p = 1
    while p <= #a and p <= #b and a[p] == b[p] do
        p += 1
    end
    local qa, qb = #a, #b
    while qa >= p and qb >= p and a[qa] == b[qb] do
        qa -= 1
        qb -= 1
    end
    local last = math.max(qa, qb)
    local changed: { [number]: boolean } = {}
    local shown: { [number]: boolean } = {}
    for i = p, last do
        if a[i] ~= b[i] then
            changed[i] = true
            for c = i - 3, i + 3 do
                shown[c] = true
            end
        end
    end
    local out: { any } = {}
    for i = math.max(1, p - 3), math.min(math.max(#a, #b), last + 3) do
        if #out >= 40 then
            break
        end
        if changed[i] then
            table.insert(out, { line = i, now = if b[i] ~= nil then b[i] else false, was = if a[i] ~= nil then a[i] else false })
        elseif shown[i] and b[i] ~= nil then
            table.insert(out, { line = i, now = b[i] })
        end
    end
    return out
end

-- At most the first `n` bytes of `s`, never cutting a UTF-8 character in two
-- (JSONEncode fails on broken UTF-8, and the whole result would be lost).
local function clip(s: string, n: number): string
    if #s <= n then
        return s
    end
    local cut = n
    while cut > 0 do
        local b = string.byte(s, cut + 1) :: number
        if b < 0x80 or b >= 0xC0 then
            break
        end
        cut -= 1
    end
    return string.sub(s, 1, cut)
end

-- Lines from .. from + count - 1 of `text`, as {line, text}.
local function linesAround(text: string, from: number, count: number): { any }
    local lines = string.split(text, "\n")
    local out: { any } = {}
    for i = math.max(1, from), math.min(#lines, from + count - 1) do
        table.insert(out, { line = i, text = clip(lines[i], 200) })
    end
    return out
end

-- The source_conflict refusal. With the expected text still cached,
-- `differing` shows what changed since; otherwise `around` shows the current
-- lines at `line` (the first 20 without one).
local function conflictResult(path: string, current: string, expected: string, expectedSource: string?, line: number?): any
    local out: any = {
        error = "source_conflict",
        path = path,
        current_hash = fnv1a(current),
        expected_hash = expected,
        expected_hash_source = expectedSource,
        hint = CONFLICT_HINT,
    }
    local cached = scriptSnapshots.get(path, expected)
    if cached then
        out.differing = differingLines(cached, current)
    else
        out.around = if line then linesAround(current, line - 3, 10) else linesAround(current, 1, 20)
    end
    return out
end

-- source_conflict for a write with no expected hash while the script's
-- editor tab holds unsaved typing (its text differs from .Source).
local function unsavedConflict(s: Instance, path: string): any
    if not openInEditor(s) then
        return nil
    end
    local editorText = readScriptSource(s)
    local ok, saved = readProp(s, "Source")
    if not editorText or not ok or type(saved) ~= "string" or lfText(saved) == editorText then
        return nil
    end
    return {
        error = "source_conflict",
        path = path,
        current_hash = fnv1a(editorText),
        differing = differingLines(lfText(saved), editorText),
        hint = "The script has unsaved typing in an editor tab (differing compares it with the saved text). explore read_script returns the tab's text and hash: redo your change on it. Only when the user wants their typing replaced, pass current_hash as expected_hash.",
    }
end

-- The hash a write must find and where it came from: the call's
-- expected_hash ("argument") or the server's memory of the last hash this
-- session saw ("session"). force drops only the session's: a hash the agent
-- passed itself is always checked.
local function expectedOf(t: any, force: boolean): (string?, string?)
    if type(t.expected_hash) ~= "string" or t.expected_hash == "" then
        return nil, nil
    end
    local source = if t.expected_hash_source == "session" then "session" else "argument"
    if force and source == "session" then
        return nil, nil
    end
    return string.lower(t.expected_hash), source
end

-- A line with its ends trimmed and runs of spaces and tabs collapsed.
local function squash(line: string): string
    local trimmed = string.match(line, "^[ \t]*(.-)[ \t]*$") or line
    return (string.gsub(trimmed, "[ \t]+", " "))
end

local function indentOf(line: string): string
    return string.match(line, "^[ \t]*") or ""
end

-- The lines of a find or replace text; a final newline adds no line.
local function blockLines(text: string): { string }
    local out = string.split(text, "\n")
    if #out > 1 and out[#out] == "" then
        table.remove(out)
    end
    return out
end

-- Where `findLines` match runs of `lines` after squash, line by line: the
-- first match's line and how many there are (counting stops at 2).
local function whitespaceMatches(lines: { string }, findLines: { string }): (number?, number)
    local n = #findLines
    local want = table.create(n)
    local blank = true
    for k, l in findLines do
        want[k] = squash(l)
        if want[k] ~= "" then
            blank = false
        end
    end
    if blank then
        return nil, 0
    end
    local squashed: { [number]: string } = {}
    local first: number? = nil
    local count = 0
    for i = 1, #lines - n + 1 do
        local hit = true
        for k = 1, n do
            local j = i + k - 1
            local s = squashed[j]
            if s == nil then
                s = squash(lines[j])
                squashed[j] = s
            end
            if s ~= want[k] then
                hit = false
                break
            end
        end
        if hit then
            count += 1
            if count > 1 then
                break
            end
            first = i
        end
    end
    return first, count
end

-- The replacement lines of a whitespace match in the file's indentation: an
-- indent the find used becomes the file's indent on that matched line, and a
-- deeper one keeps its extra depth on top of the first line's. A find that
-- flattened the file's nesting (one of its indents stands for two of the
-- file's) can't be mapped that way: a replacement with as many lines then
-- takes each matched line's own indent.
local function reindent(replaceLines: { string }, findLines: { string }, fileLines: { string }): { string }
    local map: { [string]: string } = {}
    local baseFind: string? = nil
    local baseFile = ""
    local flattened = false
    for k, l in findLines do
        if string.find(l, "%S") then
            local fi = indentOf(l)
            if map[fi] == nil then
                map[fi] = indentOf(fileLines[k])
            elseif map[fi] ~= indentOf(fileLines[k]) then
                flattened = true
            end
            if baseFind == nil then
                baseFind, baseFile = fi, map[fi]
            end
        end
    end
    local perLine = flattened and #replaceLines == #findLines
    local out = table.create(#replaceLines)
    for k, r in replaceLines do
        local ri = indentOf(r)
        local body = string.sub(r, #ri + 1)
        if body == "" then
            table.insert(out, "")
        elseif perLine then
            table.insert(out, indentOf(fileLines[k]) .. body)
        elseif map[ri] then
            table.insert(out, map[ri] .. body)
        elseif baseFind and string.sub(ri, 1, #baseFind) == baseFind then
            table.insert(out, baseFile .. string.sub(ri, #baseFind + 1) .. body)
        else
            table.insert(out, r)
        end
    end
    return out
end

-- Levenshtein distance of `a` and `b`, or limit + 1 as soon as it must
-- exceed `limit` (only cells within `limit` of the diagonal are computed).
local function boundedDistance(a: string, b: string, limit: number): number
    local la, lb = #a, #b
    if math.abs(la - lb) > limit then
        return limit + 1
    end
    local big = limit + 1
    local prev: { number } = table.create(lb + 2, big)
    local cur: { number } = table.create(lb + 2, big)
    for j = 0, math.min(lb, limit) do
        prev[j + 1] = j
    end
    for i = 1, la do
        local lo, hi = math.max(0, i - limit), math.min(lb, i + limit)
        if lo > 0 then
            cur[lo] = big
        end
        local ca = string.byte(a, i)
        local rowMin = big
        for j = lo, hi do
            local v: number
            if j == 0 then
                v = i
            else
                v = prev[j] + (if string.byte(b, j) == ca then 0 else 1)
                v = math.min(v, prev[j + 1] + 1, cur[j] + 1)
            end
            v = math.min(v, big)
            cur[j + 1] = v
            rowMin = math.min(rowMin, v)
        end
        cur[hi + 2] = big
        if rowMin > limit then
            return big
        end
        prev, cur = cur, prev
    end
    return math.min(prev[lb + 1], big)
end

-- The 3 lines of `lines` closest to `find`, compared after squash and capped
-- at 200 characters, as {line, text}; for a multi-line find, windows of as
-- many lines. Candidates are ranked by their edit distance to one line of the
-- find, likeliest first: the bag distance (bytes one line has and the other
-- lacks), a cheap lower bound of the edit distance, orders them and ends the
-- search. That line is the find's longest (for a single line, the line
-- itself), so a common first line such as `end` can't crowd the ranking. A
-- multi-line find then ranks the windows of the 10 best by up to 20 more of
-- its lines. Scans at most 20,000 lines. It runs before any yield, so once it
-- has its results it stops after `seconds` (NEAR_SECONDS) with the best so far.
local function nearLines(lines: { string }, find: string, seconds: number?): { any }
    local deadline = os.clock() + (seconds or NEAR_SECONDS)
    local fl = string.split(find, "\n")
    local s, e = 1, #fl
    while s <= e and not string.find(fl[s], "%S") do
        s += 1
    end
    while e >= s and not string.find(fl[e], "%S") do
        e -= 1
    end
    local want: { string } = {}
    for k = s, e do
        table.insert(want, string.sub(squash(fl[k]), 1, 200))
    end
    local n = #want
    local scan = math.min(#lines, 20000)
    local last = scan - n + 1
    if n == 0 or last < 1 then
        return {}
    end
    local squashed: { string } = table.create(scan)
    local function lineAt(j: number): string
        local sq = squashed[j]
        if sq == nil then
            sq = string.sub(squash(lines[j]), 1, 200)
            squashed[j] = sq
        end
        return sq
    end
    -- Window starts bucketed by the bag distance of their line facing the anchor.
    local a = 1
    for k, w in want do
        if #w > #want[a] then
            a = k
        end
    end
    local anchor = want[a]
    local wantCount: { number } = table.create(256, 0)
    for _, b in { string.byte(anchor, 1, -1) } do
        wantCount[b + 1] += 1
    end
    local used: { number } = table.create(256, 0)
    local buckets: { [number]: { number } } = {}
    local worst = 0
    for i = 1, last do
        if i % 256 == 0 and os.clock() > deadline then
            break
        end
        local sq = lineAt(i + a - 1)
        local bytes = { string.byte(sq, 1, -1) }
        local common = 0
        for _, b in bytes do
            local c = used[b + 1] + 1
            used[b + 1] = c
            if c <= wantCount[b + 1] then
                common += 1
            end
        end
        for _, b in bytes do
            used[b + 1] = 0
        end
        local bag = math.max(#anchor, #sq) - common
        local bucket = buckets[bag]
        if bucket == nil then
            bucket = {}
            buckets[bag] = bucket
        end
        table.insert(bucket, i)
        worst = math.max(worst, bag)
    end
    -- Keep `size` hits in `list`, lowest score first (then lowest line).
    local function keep(list: { { line: number, score: number } }, line: number, score: number, size: number)
        local at = #list + 1
        while at > 1 and (list[at - 1].score > score or (list[at - 1].score == score and list[at - 1].line > line)) do
            at -= 1
        end
        table.insert(list, at, { line = line, score = score })
        if #list > size then
            table.remove(list)
        end
    end
    local size = if n > 1 then 10 else 3
    local kept: { { line: number, score: number } } = {}
    local stop = false
    local none: { number } = {}
    for bag = 0, worst do
        for _, i in buckets[bag] or none do
            local full = #kept >= size
            if full and (bag >= kept[size].score or os.clock() > deadline) then
                stop = true -- nothing left can beat the kept lines (or time is up)
                break
            end
            local limit = if full then kept[size].score - 1 else 200
            local d = boundedDistance(anchor, squashed[i + a - 1], limit)
            if d <= limit then
                keep(kept, i, d, size)
            end
        end
        if stop then
            break
        end
    end
    local best = kept
    if n > 1 then
        best = {}
        for _, c in kept do
            local full = #best >= 3
            if full and os.clock() > deadline then
                break
            end
            local cap = if full then best[3].score - 1 else math.huge
            local total = c.score
            for k = 1, math.min(n, 21) do
                if total > cap then
                    break
                end
                if k ~= a then
                    total += boundedDistance(want[k], lineAt(c.line + k - 1), math.min(200, cap - total))
                end
            end
            if total <= cap then
                keep(best, c.line, total, 3)
            end
        end
    end
    local out: { any } = {}
    for _, hit in best do
        local text = {}
        for k = hit.line, hit.line + n - 1 do
            table.insert(text, clip(lines[k], 200))
        end
        table.insert(out, { line = hit.line, text = table.concat(text, "\n") })
    end
    return out
end

-- Apply `edits` to `source`. Pure: script edit runs it again on the newer
-- text when the script changed while it was writing.
-- Returns the new text and {line = the last edit's line, matched = how each
-- edit matched, only when one needed whitespace matching}, or nil and the
-- error result (nothing changed).
local function applyEdits(source: string, edits: { any }): (string?, any)
    local lastLine = 1
    local matched: { string } = {}
    local loose = false
    for i, edit in ipairs(edits) do
        if type(edit) ~= "table" then
            return nil, { error = `edits[{i}]: expected an object` }
        end
        if type(edit.find) == "string" then
            local find = lfText(edit.find)
            if find == "" then
                return nil, { error = `edits[{i}]: find is empty` }
            end
            local replace = lfText(tostring(edit.replace or ""))
            local n = countPlain(source, find)
            if n > 1 and not edit.all then
                return nil, { error = `edits[{i}]: text matches {n} times; include more surrounding text or set all:true (nothing was changed)` }
            end
            if n > 0 then
                local at = string.find(source, find, 1, true) :: number
                lastLine = lineCount(string.sub(source, 1, at))
                source = plainReplace(source, find, replace, edit.all == true)
                matched[i] = "exact"
            else
                -- Not found as written: one match that differs only in whitespace is applied.
                local lines = string.split(source, "\n")
                local findLines = blockLines(find)
                local first, count = whitespaceMatches(lines, findLines)
                if not first or count ~= 1 then
                    local why = if count > 1 then "; ignoring whitespace, it matches more than one place" else ""
                    return nil, { error = `edits[{i}]: text not found{why} (nothing was changed): {clip(find, 80)}`, near = nearLines(lines, find) }
                end
                local fileLines = table.move(lines, first, first + #findLines - 1, 1, {})
                local out = table.move(lines, 1, first - 1, 1, {})
                if replace ~= "" then
                    for _, l in reindent(blockLines(replace), findLines, fileLines) do
                        table.insert(out, l)
                    end
                end
                for k = first + #findLines, #lines do
                    table.insert(out, lines[k])
                end
                source = table.concat(out, "\n")
                lastLine = first
                matched[i] = "whitespace"
                loose = true
            end
        elseif edit.start_line ~= nil then
            local lines = string.split(source, "\n")
            local s = math.floor(tonumber(edit.start_line) or 0)
            local e = math.floor(tonumber(edit.end_line) or s)
            if s < 1 or s > #lines + 1 or e < s - 1 or e > #lines then
                return nil, { error = `edits[{i}]: line range {s}-{e} is outside 1-{#lines} (nothing was changed)` }
            end
            local newLines = if edit.text == nil or edit.text == "" then {} else string.split(lfText(tostring(edit.text)), "\n")
            local out = table.move(lines, 1, s - 1, 1, {})
            for _, l in ipairs(newLines) do
                table.insert(out, l)
            end
            for k = e + 1, #lines do
                table.insert(out, lines[k])
            end
            source = table.concat(out, "\n")
            lastLine = s
            matched[i] = "lines"
        else
            return nil, { error = `edits[{i}]: needs find/replace or start_line/end_line/text` }
        end
    end
    return source, { line = lastLine, matched = if loose then matched else nil }
end

-- The line the first edit aims at in `text`, to centre a conflict's `around`.
local function editTarget(text: string, edits: { any }): number?
    local edit = edits[1]
    if type(edit) ~= "table" then
        return nil
    end
    if type(edit.find) == "string" and edit.find ~= "" then
        local at = string.find(text, lfText(edit.find), 1, true)
        return if at then lineCount(string.sub(text, 1, at)) else nil
    end
    return tonumber(edit.start_line)
end

-- Keep both texts of a write for script revert, and describe it.
local function recordWrite(path: string, r: any, entry: any): any
    entry.hash = fnv1a(r.after)
    entry.previous_hash = fnv1a(r.before)
    entry.lines = lineCount(r.after)
    scriptSnapshots.put(path, entry.previous_hash, r.before)
    scriptSnapshots.put(path, entry.hash, r.after)
    return entry
end

-- The entry for a script script write just created (given Source before it
-- was parented, so no editor could hold other text).
local function newScriptEntry(s: Instance, src: string): any
    local path = pathOf(s) :: string
    local stored = readScriptSource(s)
    if stored ~= src then
        return { path = path, error = "write_mismatch", stored_hash = if stored then fnv1a(stored) else nil, intended_hash = fnv1a(src) }
    end
    local hash = fnv1a(src)
    scriptSnapshots.put(path, hash, src)
    return { path = path, lines = lineCount(src), hash = hash, created = true }
end

handlers.script_write = function(payload)
    local items = payload.items
    if type(items) ~= "table" or #items == 0 then
        return { error = "items must be a non-empty list" }
    end
    local force = payload.force == true
    local callEnd = os.clock() + 25 -- inside the server's 30 s budget
    local pending: any = nil -- once the injection prompt blocks one write, skip waiting on the rest
    return withRecording("MCP script write", function()
        local written = {}
        local errors = {}
        local warnings = {}
        -- Replace an existing script's text; returns its entry or an error result.
        local function overwrite(inst: Instance, src: string, item: any): any
            local path = pathOf(inst) :: string
            if pending then
                return table.clone(pending)
            end
            local expected, expectedSource = expectedOf(item, force)
            local current = readScriptSource(inst)
            if expected then
                if current and fnv1a(current) ~= expected then
                    return conflictResult(path, current, expected, expectedSource, nil)
                end
            elseif not force then
                local unsaved = unsavedConflict(inst, path)
                if unsaved then
                    return unsaved
                end
                if current then
                    -- No hash known: hold the write to the text just read, so
                    -- typing that lands while it waits on Studio isn't overwritten.
                    expected, expectedSource = fnv1a(current), "read"
                end
            end
            local r = writeScriptSource(inst, function()
                return src, nil
            end, expected, math.min(os.clock() + WRITE_SECONDS, callEnd))
            if r.conflict then
                if expectedSource == "read" then
                    scriptSnapshots.put(path, expected :: string, current :: string)
                end
                return conflictResult(path, r.conflict, expected :: string, expectedSource, nil)
            end
            if r.error then
                if r.error == "permission_pending" or r.error == "write_pending" then
                    pending = { error = "permission_pending", hint = PERMISSION_HINT }
                end
                return r
            end
            if r.warning then
                table.insert(warnings, `{path}: {r.warning}`)
            end
            return recordWrite(path, r, { path = path })
        end
        for i, item in ipairs(items) do
            if type(item) ~= "table" or type(item.source) ~= "string" then
                table.insert(errors, { index = i, error = "needs source" })
                continue
            end
            local src = lfText(item.source)
            local okSyntax, msg, line = syntaxCheck(src, tostring(item.name or item.path or "script"))
            if not okSyntax and not force then
                table.insert(errors, { index = i, path = item.path, error = msg, line = line, context = contextLines(src, line) })
                continue
            end
            local inst: Instance? = nil
            local entry: any = nil
            if type(item.path) == "string" and item.path ~= "" then
                inst = resolvePath(item.path)
                if not inst then
                    -- Create it: the last path segment is the name.
                    local parts = splitPath(item.path)
                    local name = table.remove(parts)
                    local parentPath = table.concat(parts, ".")
                    local parent = if parentPath ~= "" then resolvePath(parentPath) else nil
                    if not parent or not name then
                        table.insert(errors, { index = i, path = item.path, error = "parent not found: " .. parentPath })
                        continue
                    end
                    local className = item.type or "Script"
                    if not SCRIPT_CLASSES[className] then
                        table.insert(errors, { index = i, error = "type must be Script, LocalScript, or ModuleScript" })
                        continue
                    end
                    local s = Instance.new(className)
                    s.Name = name
                    ;(s :: any).Source = src
                    s.Parent = parent
                    inst = s
                    entry = newScriptEntry(s, src)
                elseif not inst:IsA("LuaSourceContainer") then
                    table.insert(errors, { index = i, path = item.path, error = inst.ClassName .. " is not a script" })
                    continue
                elseif item.type and inst.ClassName ~= item.type then
                    table.insert(errors, { index = i, path = item.path, error = `exists as a {inst.ClassName}, not a {item.type}; delete it first to change its type` })
                    continue
                else
                    entry = overwrite(inst, src, item)
                end
            else
                local parent = resolvePath(item.parent or "ServerScriptService")
                if not parent then
                    table.insert(errors, { index = i, error = "parent not found: " .. tostring(item.parent) })
                    continue
                end
                local className = item.type or "Script"
                if not SCRIPT_CLASSES[className] then
                    table.insert(errors, { index = i, error = "type must be Script, LocalScript, or ModuleScript" })
                    continue
                end
                local name = tostring(item.name or className)
                local existing = parent:FindFirstChild(name)
                if existing and existing:IsA("LuaSourceContainer") and existing.ClassName == className then
                    inst = existing
                    entry = overwrite(existing, src, item)
                else
                    local s = Instance.new(className)
                    s.Name = name
                    ;(s :: any).Source = src
                    s.Parent = parent
                    inst = s
                    entry = newScriptEntry(s, src)
                end
            end
            if entry.error then
                entry.index = i
                table.insert(errors, entry)
                continue
            end
            if inst then
                if not okSyntax then
                    entry.syntax_error = msg
                end
                table.insert(written, entry)
                local where = placementWarning(inst)
                if where then
                    table.insert(warnings, `{pathOf(inst)}: {where}`)
                end
                for _, w in ipairs(lintSource(src)) do
                    if #warnings < 30 then
                        table.insert(warnings, `{pathOf(inst)} {w}`)
                    end
                end
            end
        end
        return {
            ok = #errors == 0,
            written = written,
            errors = if #errors > 0 then errors else nil,
            warnings = if #warnings > 0 then warnings else nil,
        }
    end)
end

-- `preview` (script_edit_preview): the edited text without writing it.
handlers.script_edit = function(payload, preview: boolean?)
    local inst = resolvePath(payload.path)
    if not inst or not inst:IsA("LuaSourceContainer") then
        return { error = "script not found: " .. tostring(payload.path) }
    end
    local path = pathOf(inst) :: string
    local edits = listOf(payload.edits)
    local force = payload.force == true
    local expected, expectedSource = expectedOf(payload, force)
    -- The script's text now and the edits applied to it, syntax-checked:
    -- (text, new text, applyEdits' info) or (nil, nil, the refusal).
    local function prepare(): (string?, string?, any)
        local base = readScriptSource(inst)
        if not base then
            return nil, nil, { error = "can't read the source of " .. path }
        end
        if expected and fnv1a(base) ~= expected then
            return nil, nil, conflictResult(path, base, expected, expectedSource, editTarget(base, edits))
        end
        local source, info = applyEdits(base, edits)
        if not source then
            return nil, nil, info
        end
        local okSyntax, msg, line = syntaxCheck(source, inst.Name)
        if not okSyntax and not force then
            return nil, nil, { error = `syntax error after the edits, nothing was written: {msg}`, line = line, context = contextLines(source, line) }
        end
        info.syntax_error = if okSyntax then nil else msg
        return base, source, info
    end
    local base, source, info = prepare()
    if not base then
        return info
    end
    if preview == true then
        -- The server's security check (security-04) judges the edited text
        -- against the text it edits, then sends the real edit with
        -- expected_hash = base_hash. Nothing is written or recorded here.
        -- class and run_context: script lint's write hook reads a LocalScript or a client RunContext as client code (gameplay-02).
        local okCtx, ctx = readProp(inst, "RunContext")
        local runContext = if okCtx and typeof(ctx) == "EnumItem" then ctx.Name else nil
        return { dry_run = true, path = path, class = inst.ClassName, run_context = runContext, source = source, base = base, base_hash = fnv1a(base :: string) }
    end
    -- Line ranges count lines of the text read here, so they can't follow a change made while writing.
    local byLines = false
    for _, edit in edits do
        byLines = byLines or (type(edit) == "table" and type(edit.find) ~= "string")
    end
    return withRecording("MCP script edit", function()
        local deadline = os.clock() + WRITE_SECONDS
        local merged = false
        local r: any = nil
        for attempt = 1, 3 do
            local text = source :: string
            -- The callback only writes over the text the edits were applied to.
            r = writeScriptSource(inst, function()
                return text, nil
            end, fnv1a(base :: string), deadline)
            if not r.conflict or expected or byLines or attempt == 3 then
                break
            end
            -- Changed while writing, with no hash to hold the call to: redo
            -- the find/replace edits on the newer text, checked like the first.
            base, source, info = prepare()
            if not base then
                return info
            end
            merged = true
        end
        if r.conflict then
            if expected then
                return conflictResult(path, r.conflict, expected, expectedSource, editTarget(r.conflict, edits))
            end
            local read = fnv1a(base :: string)
            scriptSnapshots.put(path, read, base :: string)
            return conflictResult(path, r.conflict, read, "read", editTarget(r.conflict, edits))
        end
        if r.error then
            return r
        end
        local out = recordWrite(path, r, { ok = true, path = path })
        local lines = string.split(r.after, "\n")
        local snippet = {}
        for k = math.max(1, info.line - 2), math.min(#lines, info.line + 6) do
            table.insert(snippet, `{k}: {lines[k]}`)
        end
        out.around_last_edit = table.concat(snippet, "\n")
        out.syntax_error = info.syntax_error
        out.matched = info.matched
        -- the same warnings as script_write: the write's own, then lintSource's on the new text
        local warnings = if r.warning then { r.warning } else {}
        for _, w in ipairs(lintSource(r.after)) do
            if #warnings < 30 then
                table.insert(warnings, `{path} {w}`)
            end
        end
        out.warnings = if #warnings > 0 then warnings else nil
        out.note = if merged then "the script changed while writing; the edits were applied to its newer text" else nil
        return out
    end)
end

-- script edit's preview for the server's security check: the same guard and
-- edit semantics, and any refusal exactly as the edit would give it, but
-- nothing is written. A separate command, so a plugin that predates it
-- answers "unknown command" and edits nothing.
handlers.script_edit_preview = function(payload)
    return (handlers.script_edit :: any)(payload, true)
end

-- Put back a text this plugin read or wrote earlier (the snapshot cache),
-- guarded like any other write.
handlers.script_revert = function(payload)
    local inst = resolvePath(payload.path)
    if not inst or not inst:IsA("LuaSourceContainer") then
        return { error = "script not found: " .. tostring(payload.path) }
    end
    local path = pathOf(inst) :: string
    local toHash = string.lower(tostring(payload.to_hash or ""))
    local known = scriptSnapshots.hashes(path) -- most recently used first; get() below moves to_hash up
    local text = scriptSnapshots.get(path, toHash)
    if not text then
        return {
            error = "not_cached",
            path = path,
            cached_hashes = known,
            hint = "The plugin keeps the last 32 texts (2 MB) it read or wrote, until the plugin reloads or Studio closes. Revert to one of cached_hashes, or write the text with script write.",
        }
    end
    local restore: string = text
    local current = readScriptSource(inst) or ""
    local currentHash = fnv1a(current)
    local expected, expectedSource = expectedOf(payload, false)
    if not expected then
        -- No hash from the call or the session (a new server process has
        -- none): the script must still hold a text this plugin read or wrote.
        expected, expectedSource = if table.find(known, currentHash) then currentHash else known[1], "snapshot"
    end
    if currentHash ~= expected then
        return conflictResult(path, current, expected :: string, expectedSource, nil)
    end
    if current == restore then
        return { ok = true, path = path, hash = toHash, previous_hash = toHash, lines = lineCount(restore), unchanged = true }
    end
    return withRecording("MCP script revert", function()
        local r = writeScriptSource(inst, function()
            return restore, nil
        end, expected, os.clock() + WRITE_SECONDS)
        if r.conflict then
            return conflictResult(path, r.conflict, expected :: string, expectedSource, nil)
        end
        if r.error then
            return r
        end
        local out = recordWrite(path, r, { ok = true, path = path })
        out.warnings = if r.warning then { r.warning } else nil
        return out
    end)
end

handlers.script_check = function(payload)
    local source = payload.source
    local name = "source"
    if type(source) ~= "string" then
        local inst = resolvePath(payload.path)
        if not inst or not inst:IsA("LuaSourceContainer") then
            return { error = "script not found: " .. tostring(payload.path) }
        end
        source = readScriptSource(inst)
        if not source then
            return { error = "can't read the source of " .. tostring(pathOf(inst)) }
        end
        name = inst.Name
    end
    local okSyntax, msg, line = syntaxCheck(source, name)
    local warnings = lintSource(source)
    return {
        ok = true,
        valid = okSyntax,
        error = nil,
        syntax_error = msg,
        line = line,
        context = contextLines(source, line),
        warnings = if #warnings > 0 then warnings else nil,
    }
end

-- Globals for run_luau code. Listed explicitly: getfenv() would disable Luau's
-- fast global access for the whole plugin, and _G holds no built-ins.
local RUN_LUAU_GLOBALS = setmetatable({
    Instance = Instance, Vector3 = Vector3, Vector2 = Vector2, Vector3int16 = Vector3int16,
    Vector2int16 = Vector2int16, CFrame = CFrame, Color3 = Color3, BrickColor = BrickColor,
    ColorSequence = ColorSequence, ColorSequenceKeypoint = ColorSequenceKeypoint,
    NumberRange = NumberRange, NumberSequence = NumberSequence, NumberSequenceKeypoint = NumberSequenceKeypoint,
    UDim = UDim, UDim2 = UDim2, Rect = Rect, Region3 = Region3, Region3int16 = Region3int16, Ray = Ray,
    RaycastParams = RaycastParams, OverlapParams = OverlapParams, TweenInfo = TweenInfo,
    PhysicalProperties = PhysicalProperties, Random = Random, Enum = Enum, Font = Font, Content = Content,
    DateTime = DateTime, Axes = Axes, Faces = Faces, PathWaypoint = PathWaypoint,
    task = task, math = math, string = string, table = table, os = os, buffer = buffer, utf8 = utf8,
    bit32 = bit32, coroutine = coroutine, debug = debug, pairs = pairs, ipairs = ipairs, next = next,
    unpack = unpack, tostring = tostring, tonumber = tonumber, type = type, typeof = typeof,
    select = select, pcall = pcall, xpcall = xpcall, error = error, assert = assert,
    setmetatable = setmetatable, getmetatable = getmetatable, rawget = rawget, rawset = rawset,
    rawequal = rawequal, rawlen = rawlen, require = require, tick = tick, time = time,
    elapsedTime = elapsedTime, loadstring = loadstring, newproxy = newproxy, gcinfo = gcinfo,
    settings = settings, UserSettings = UserSettings, wait = wait, spawn = spawn, delay = delay,
}, {
    -- selene: allow(global_usage)
    __index = _G, -- globals the user's own scripts shared through _G
})

handlers.run_luau = function(payload)
    local code = payload.code
    if type(code) ~= "string" or code == "" then
        return { error = "code is required" }
    end
    local outputs = {}
    local function capture(prefix: string)
        return function(...)
            local parts = {}
            for i = 1, select("#", ...) do
                parts[i] = tostring(select(i, ...))
            end
            table.insert(outputs, prefix .. table.concat(parts, "\t"))
        end
    end
    local env = setmetatable({
        print = capture(""),
        warn = capture("[warn] "),
        game = game,
        workspace = workspace,
        plugin = plugin,
    }, { __index = RUN_LUAU_GLOBALS })

    -- A single expression is evaluated REPL-style: `workspace.Gravity` returns its value.
    local fn, err = loadstring(`return ({code})`, "MCPCommand")
    local isExpr = fn ~= nil
    if not fn then
        fn, err = loadstring(code, "MCPCommand")
    end
    if not fn then
        return { error = "compile error: " .. tostring(err) }
    end
    setfenv(fn, env)

    local results: any = nil
    local ok, runErr = pcall(function()
        return withRecording("MCP run_luau", function()
            local packed = table.pack(xpcall(fn :: any, function(ex)
                return debug.traceback(tostring(ex), 2)
            end))
            if not packed[1] then
                error(packed[2], 0)
            end
            results = packed
        end)
    end)
    if not ok then
        return { error = tostring(runErr), output = table.concat(outputs, "\n") }
    end
    local out: any = { ok = true, output = table.concat(outputs, "\n") }
    if results and (isExpr or results.n >= 2) then
        if results.n <= 2 then
            out.return_value = serializeDeep(results[2])
        else
            local values = {}
            for i = 2, results.n do
                values[i - 1] = serializeDeep(results[i])
            end
            out.return_value = values
        end
    end
    return out
end
end -- script

-- ---------------------------------------------------------------------------
-- ui: build from specs, theme tokens, lint, inspect
-- ---------------------------------------------------------------------------
do

local THEME_NAME = "UITheme"
local THEME_ATTR_PREFIX = "theme_"

local function themeContainer(create: boolean): Instance?
    local rs = game:GetService("ReplicatedStorage")
    local cfg = rs:FindFirstChild(THEME_NAME)
    if not cfg and create then
        cfg = Instance.new("Configuration")
        cfg.Name = THEME_NAME
        cfg.Parent = rs
    end
    return cfg
end

local function themeTokens(): { [string]: any }
    local cfg = themeContainer(false)
    return if cfg then cfg:GetAttributes() else {}
end

-- Replace "$token" strings (at any depth) with theme values.
local function resolveTokens(v: any, tokens: { [string]: any }, errors: { string }, label: string): any
    if type(v) == "string" and string.sub(v, 1, 1) == "$" then
        local t = tokens[string.sub(v, 2)]
        if t == nil then
            table.insert(errors, `{label}: unknown theme token {v} (set it with ui theme)`)
        end
        return t
    elseif type(v) == "table" then
        local out = {}
        for k, x in pairs(v) do
            out[k] = resolveTokens(x, tokens, errors, label)
        end
        return out
    end
    return v
end

-- Set props on `inst`; "$token" values are resolved and remembered as
-- theme_<Prop> attributes so a later theme change can restyle the element.
local function applyThemedProps(inst: Instance, props: any, tokens: { [string]: any }, errors: { string }, label: string, deferred: { any }?)
    if type(props) ~= "table" then
        return
    end
    local resolved = {}
    local used: { [string]: string } = {}
    for k, v in pairs(props) do
        if type(v) == "string" and string.sub(v, 1, 1) == "$" then
            local name = string.sub(v, 2)
            if tokens[name] == nil then
                table.insert(errors, `{label}.{k}: unknown theme token {v} (set it with ui theme)`)
            else
                resolved[k] = tokens[name]
                used[k] = name
            end
        else
            resolved[k] = resolveTokens(v, tokens, errors, `{label}.{k}`)
        end
    end
    applyProps(inst, resolved, errors, label, nil, deferred)
    for k, name in pairs(used) do
        pcall(function()
            inst:SetAttribute(THEME_ATTR_PREFIX .. k, name)
        end)
    end
end

local SPEC_KEYS: { [string]: boolean } = {
    class = true, className = true, ClassName = true, name = true, props = true, properties = true,
    children = true, attributes = true, tags = true, corner = true, stroke = true, padding = true,
    list = true, grid = true, aspect = true, text_size = true, gradient = true, size_constraint = true,
    scale = true,
}

local function isTextObject(inst: Instance): boolean
    return inst:IsA("TextLabel") or inst:IsA("TextButton") or inst:IsA("TextBox")
end

-- Helpers used only by applyShorthands live in their own block: Luau allows 200 live locals per function.
local applyShorthands: (inst: Instance, spec: any, tokens: { [string]: any }, errors: { string }, label: string) -> ()
do
local function udimOf(v: any): UDim?
    if v == "full" or v == "pill" then
        return UDim.new(0.5, 0)
    end
    return toUDim(v)
end

-- UDim2 from [w,h]: values <= 1 are scale, larger ones are pixels.
local function sizeOf(v: any): UDim2?
    local vec = toVector2(v)
    if not vec then
        return nil
    end
    if math.abs(vec.X) <= 1 and math.abs(vec.Y) <= 1 then
        return UDim2.fromScale(vec.X, vec.Y)
    end
    return UDim2.fromOffset(vec.X, vec.Y)
end

local ALIGN_H = { left = Enum.HorizontalAlignment.Left, center = Enum.HorizontalAlignment.Center, right = Enum.HorizontalAlignment.Right }
local ALIGN_V = { top = Enum.VerticalAlignment.Top, center = Enum.VerticalAlignment.Center, bottom = Enum.VerticalAlignment.Bottom }

-- Add a helper child (UICorner, UIStroke, ...) and set its props with tokens.
local function addHelper(parent: Instance, className: string, props: { [string]: any }, tokens: { [string]: any }, errors: { string }, label: string): Instance
    local helper = Instance.new(className)
    applyThemedProps(helper, props, tokens, errors, `{label}.{className}`, nil)
    helper.Parent = parent
    return helper
end

function applyShorthands(inst: Instance, spec: any, tokens: { [string]: any }, errors: { string }, label: string)
    if spec.corner ~= nil then
        local raw = spec.corner
        if type(raw) == "string" and string.sub(raw, 1, 1) == "$" then
            addHelper(inst, "UICorner", { CornerRadius = raw }, tokens, errors, label)
        else
            local u = udimOf(raw)
            if u then
                addHelper(inst, "UICorner", { CornerRadius = u }, tokens, errors, label)
            else
                table.insert(errors, `{label}.corner: expected pixels, [scale, offset], or "full"`)
            end
        end
    end
    if spec.stroke ~= nil then
        local s = spec.stroke
        if type(s) ~= "table" then
            s = if type(s) == "number" then { thickness = s } else { color = s }
        end
        local props: { [string]: any } = {
            Color = s.color or "#000000",
            Thickness = s.thickness or 1,
            Transparency = s.transparency or 0,
        }
        local mode = string.lower(tostring(s.mode or "border"))
        props.ApplyStrokeMode = if mode == "text" or mode == "contextual" then "Contextual" else "Border"
        if s.join then
            props.LineJoinMode = s.join
        end
        addHelper(inst, "UIStroke", props, tokens, errors, label)
    end
    if spec.padding ~= nil then
        local p = spec.padding
        local t, r, b, l
        if type(p) == "table" then
            if #p == 4 then
                t, r, b, l = p[1], p[2], p[3], p[4]
            elseif #p == 2 then
                t, r, b, l = p[1], p[2], p[1], p[2]
            else
                t, r, b, l = p[1], p[1], p[1], p[1]
            end
        else
            t, r, b, l = p, p, p, p
        end
        addHelper(inst, "UIPadding", { PaddingTop = t, PaddingRight = r, PaddingBottom = b, PaddingLeft = l }, tokens, errors, label)
    end
    if spec.list ~= nil then
        local o = if type(spec.list) == "table" then spec.list else {}
        local layout = addHelper(inst, "UIListLayout", {
            FillDirection = if string.lower(tostring(o.direction or "vertical")) == "horizontal" then "Horizontal" else "Vertical",
            Padding = o.padding or 0,
            SortOrder = "LayoutOrder",
        }, tokens, errors, label) :: any
        if o.align then
            layout.HorizontalAlignment = ALIGN_H[string.lower(tostring(o.align))] or layout.HorizontalAlignment
        end
        if o.valign then
            layout.VerticalAlignment = ALIGN_V[string.lower(tostring(o.valign))] or layout.VerticalAlignment
        end
        if o.wraps then
            pcall(function()
                layout.Wraps = true
            end)
        end
    end
    if spec.grid ~= nil then
        local o = if type(spec.grid) == "table" then spec.grid else {}
        local layout = addHelper(inst, "UIGridLayout", { SortOrder = "LayoutOrder" }, tokens, errors, label) :: any
        local cell = sizeOf(resolveTokens(o.cell, tokens, errors, label))
        if cell then
            layout.CellSize = cell
        end
        local gap = sizeOf(resolveTokens(o.gap, tokens, errors, label))
        if gap then
            layout.CellPadding = gap
        end
        if o.fill then
            layout.FillDirection = if string.lower(tostring(o.fill)) == "vertical" then Enum.FillDirection.Vertical else Enum.FillDirection.Horizontal
        end
        if o.align then
            layout.HorizontalAlignment = ALIGN_H[string.lower(tostring(o.align))] or layout.HorizontalAlignment
        end
        if o.valign then
            layout.VerticalAlignment = ALIGN_V[string.lower(tostring(o.valign))] or layout.VerticalAlignment
        end
    end
    if spec.aspect ~= nil then
        addHelper(inst, "UIAspectRatioConstraint", { AspectRatio = spec.aspect }, tokens, errors, label)
    end
    if spec.text_size ~= nil then
        if not isTextObject(inst) then
            table.insert(errors, `{label}.text_size: only for text objects`)
        else
            local ts = spec.text_size
            local minS, maxS = 8, 48
            if type(ts) == "table" then
                minS, maxS = tonumber(ts[1]) or minS, tonumber(ts[2]) or maxS
            elseif type(ts) == "number" then
                maxS = ts
            end
            (inst :: any).TextScaled = true
            addHelper(inst, "UITextSizeConstraint", { MinTextSize = minS, MaxTextSize = maxS }, tokens, errors, label)
        end
    end
    if spec.gradient ~= nil then
        local g = spec.gradient
        if type(g) == "table" and g.colors == nil and #g > 0 then
            g = { colors = g }
        end
        local props: { [string]: any } = { Color = resolveTokens(g.colors, tokens, errors, label), Rotation = g.rotation or 0 }
        if g.transparency ~= nil then
            props.Transparency = g.transparency
        end
        addHelper(inst, "UIGradient", props, tokens, errors, label)
    end
    if spec.size_constraint ~= nil then
        local c = spec.size_constraint
        local props: { [string]: any } = {}
        if c.min then
            props.MinSize = c.min
        end
        if c.max then
            props.MaxSize = c.max
        end
        addHelper(inst, "UISizeConstraint", props, tokens, errors, label)
    end
    if spec.scale ~= nil then
        addHelper(inst, "UIScale", { Scale = spec.scale }, tokens, errors, label)
    end
end
end -- applyShorthands

-- Style sheets live in ReplicatedStorage.Design, where Studio's Style Editor keeps them.
local DESIGN_FOLDER = "Design"

-- A sheet name (ReplicatedStorage.Design, then anywhere in ReplicatedStorage) or a path.
local function findSheet(ref: string): Instance?
    if string.find(ref, "[%.%[]") then
        local inst = resolvePath(ref)
        return if inst and inst:IsA("StyleSheet") then inst else nil
    end
    local rs = game:GetService("ReplicatedStorage")
    local design = rs:FindFirstChild(DESIGN_FOLDER)
    local found = design and design:FindFirstChild(ref)
    if found and found:IsA("StyleSheet") then
        return found
    end
    for _, d in ipairs(rs:GetDescendants()) do
        if d:IsA("StyleSheet") and d.Name == ref then
            return d
        end
    end
    return nil
end

-- The look, not the structure: set on an instance, these block style rules.
local LOOK_PROPS: { [string]: boolean } = {
    Size = true, Position = true, AnchorPoint = true, BackgroundColor3 = true, BackgroundTransparency = true,
    BorderSizePixel = true, BorderColor3 = true, TextColor3 = true, TextSize = true, TextScaled = true,
    FontFace = true, Font = true, TextXAlignment = true, TextYAlignment = true, TextTransparency = true,
    TextStrokeColor3 = true, TextStrokeTransparency = true, TextWrapped = true, ImageColor3 = true,
    ImageTransparency = true, ScaleType = true, Rotation = true, AutomaticSize = true, AutoButtonColor = true,
    ScrollBarThickness = true, ClipsDescendants = true,
}
local SHORTHAND_KEYS = { "corner", "stroke", "padding", "list", "grid", "aspect", "text_size", "gradient", "size_constraint", "scale" }

-- Structure mode: a full-size `Screen` frame (tag Screen) holds the GuiObjects,
-- so rules and container queries size everything from one element, and lint
-- can lay the GUI out again at any screen size.
local function wrapScreen(sg: Instance)
    for _, c in ipairs(sg:GetChildren()) do
        if c:IsA("GuiObject") and (c:HasTag("Screen") or c.Name == "Screen") then
            c:AddTag("Screen")
            return
        end
    end
    local screen = Instance.new("Frame")
    screen.Name = "Screen"
    screen.Size = UDim2.fromScale(1, 1)
    screen.BackgroundTransparency = 1
    screen:AddTag("Screen")
    for _, c in ipairs(sg:GetChildren()) do
        if c:IsA("GuiObject") then
            c.Parent = screen
        end
    end
    screen.Parent = sg
end

local function buildGui(spec: any, tokens: { [string]: any }, errors: { string }, deferred: { any }, counter: any, label: string): Instance?
    if type(spec) ~= "table" then
        table.insert(errors, `{label}: expected an object`)
        return nil
    end
    local className = spec.class or spec.className or spec.ClassName
    if type(className) ~= "string" then
        table.insert(errors, `{label}: missing class`)
        return nil
    end
    if counter.n >= MAX_CREATE then
        table.insert(errors, `{label}: skipped (too many instances in one call)`)
        return nil
    end
    local ok, inst = pcall(function()
        return Instance.new(className)
    end)
    if not ok or not inst then
        table.insert(errors, `{label}: can't create "{className}"`)
        return nil
    end
    counter.n += 1
    if spec.name ~= nil then
        inst.Name = tostring(spec.name)
    end
    local here = if spec.name ~= nil then tostring(spec.name) else label

    local g = inst :: any
    if inst:IsA("ScreenGui") then
        g.ResetOnSpawn = false
        g.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
    end

    -- Properties: `props`, plus any unrecognised top-level key (e.g. Text = "Play").
    local props: { [string]: any } = {}
    for k, v in pairs(spec) do
        if type(k) == "string" and not SPEC_KEYS[k] then
            props[k] = v
        end
    end
    for k, v in pairs(spec.props or spec.properties or {}) do
        props[k] = v
    end
    if counter.structure then
        -- The style sheet owns the look: content and order only, and "$" is plain text.
        for k in pairs(props) do
            if LOOK_PROPS[k] then
                table.insert(counter.look, `{here}.{k}`)
            end
        end
        applyProps(inst, props, errors, here, nil, deferred)
        for _, key in ipairs(SHORTHAND_KEYS) do
            if spec[key] ~= nil then
                table.insert(errors, `{here}.{key}: structure mode builds no helpers; style them with ui style (for example ".Tag::UICorner")`)
            end
        end
    else
        -- Modern defaults (explicit props win).
        if inst:IsA("GuiObject") then
            g.BorderSizePixel = 0
        end
        if inst:IsA("TextLabel") or inst:IsA("ImageLabel") or inst:IsA("ImageButton") then
            g.BackgroundTransparency = 1
        end
        if inst:IsA("ScrollingFrame") then
            g.ScrollBarThickness = 6
        end
        if isTextObject(inst) then
            if tokens.font ~= nil and props.FontFace == nil then
                props.FontFace = "$font"
            end
            if tokens.text ~= nil and props.TextColor3 == nil then
                props.TextColor3 = "$text"
            end
        end
        applyThemedProps(inst, props, tokens, errors, here, deferred)
    end
    applyAttributes(inst, spec.attributes, errors, here)
    applyTags(inst, spec.tags, nil)
    if not counter.structure then
        applyShorthands(inst, spec, tokens, errors, here)
    end

    -- Structure mode numbers every child: layouts come from the sheet, later.
    local hasLayout = spec.list ~= nil or spec.grid ~= nil or counter.structure == true
    for i, child in ipairs(listOf(spec.children)) do
        local c = buildGui(child, tokens, errors, deferred, counter, `{here}.children[{i}]`)
        if c then
            if hasLayout and c:IsA("GuiObject") then
                local explicit = type(child) == "table" and (child.LayoutOrder ~= nil or (type(child.props) == "table" and child.props.LayoutOrder ~= nil))
                if not explicit then
                    (c :: any).LayoutOrder = i
                end
            end
            c.Parent = inst
        end
    end
    return inst
end

-- A GUI child of `parent` named `name` that no spec has claimed yet.
local function guiChild(parent: Instance, name: string, claimed: { [Instance]: boolean }): Instance?
    for _, c in ipairs(parent:GetChildren()) do
        if not claimed[c] and c.Name == name and (c:IsA("GuiObject") or c:IsA("LayerCollector") or c:IsA("Folder") or c:IsA("UIComponent")) then
            return c
        end
    end
    return nil
end

-- Structure merge: `spec` patches `inst` in place. Props and attributes are
-- set, `tags` (when given) becomes the tag list, and children match existing
-- ones by name (the rest are built). GuiObjects the spec doesn't list are
-- reported, or deleted with prune.
local function mergeGui(inst: Instance, spec: any, tokens: { [string]: any }, errors: { string }, deferred: { any }, counter: any, label: string)
    local here = if spec.name ~= nil then tostring(spec.name) else label
    local props: { [string]: any } = {}
    for k, v in pairs(spec) do
        if type(k) == "string" and not SPEC_KEYS[k] then
            props[k] = v
        end
    end
    for k, v in pairs(spec.props or spec.properties or {}) do
        props[k] = v
    end
    for k in pairs(props) do
        if LOOK_PROPS[k] then
            table.insert(counter.look, `{here}.{k}`)
        end
    end
    applyProps(inst, props, errors, here, nil, deferred)
    applyAttributes(inst, spec.attributes, errors, here)
    if spec.tags ~= nil then
        local want: { [string]: boolean } = {}
        for _, t in ipairs(listOf(spec.tags)) do
            want[tostring(t)] = true
        end
        for _, t in ipairs(inst:GetTags()) do
            if not want[t] then
                inst:RemoveTag(t)
            end
        end
        for t in pairs(want) do
            inst:AddTag(t)
        end
    end
    for _, key in ipairs(SHORTHAND_KEYS) do
        if spec[key] ~= nil then
            table.insert(errors, `{here}.{key}: structure mode builds no helpers; style them with ui style (for example ".Tag::UICorner")`)
        end
    end
    counter.updated += 1
    local children = listOf(spec.children)
    -- A structure ScreenGui keeps its elements in the Screen frame, which specs may leave out.
    local container = inst
    if inst:IsA("ScreenGui") then
        local listsScreen = false
        for _, child in ipairs(children) do
            listsScreen = listsScreen or (type(child) == "table" and child.name == "Screen")
        end
        for _, c in ipairs(inst:GetChildren()) do
            if not listsScreen and c:IsA("GuiObject") and (c:HasTag("Screen") or c.Name == "Screen") then
                container = c
                break
            end
        end
    end
    local claimed: { [Instance]: boolean } = {}
    for i, child in ipairs(children) do
        local childLabel = `{here}.children[{i}]`
        local className = if type(child) == "table" then child.class or child.className or child.ClassName else nil
        local match = if type(child) == "table" and child.name ~= nil then guiChild(container, tostring(child.name), claimed) else nil
        local node: Instance? = nil
        if match and match.ClassName ~= className then
            claimed[match] = true
            table.insert(errors, if type(className) == "string"
                then `{pathOf(match)} is a {match.ClassName}, the spec says {className}: delete or rename it, then merge again`
                else `{childLabel}: missing class`)
            continue
        elseif match then
            claimed[match] = true
            mergeGui(match, child, tokens, errors, deferred, counter, childLabel)
            node = match
        else
            local built = buildGui(child, tokens, errors, deferred, counter, childLabel)
            if built then
                built.Parent = container
                claimed[built] = true
                table.insert(counter.added, pathOf(built) :: string)
            end
            node = built
        end
        if node and node:IsA("GuiObject") then
            local explicit = type(child) == "table" and (child.LayoutOrder ~= nil or (type(child.props) == "table" and child.props.LayoutOrder ~= nil))
            if not explicit then
                (node :: any).LayoutOrder = i
            end
        end
    end
    for _, c in ipairs(container:GetChildren()) do
        if c:IsA("GuiObject") and not claimed[c] then
            if counter.prune then
                table.insert(counter.pruned, pathOf(c) :: string)
                c:Destroy()
            else
                table.insert(counter.extra, pathOf(c) :: string)
            end
        end
    end
end

handlers.ui_build = function(payload)
    local parent = resolvePath(payload.parent or "StarterGui")
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    local specs = payload.tree
    if type(specs) ~= "table" then
        return { error = "tree must be a spec object or a list of specs" }
    end
    if specs.class or specs.className or specs.ClassName then
        specs = { specs }
    end
    local tokens = themeTokens()
    local topIsGuiRoot = parent:IsA("StarterGui") or parent:IsA("PlayerGui")
    local structure = payload.mode == "structure"
    local merge = payload.merge == true
    if merge and not structure then
        return { error = "merge patches structure builds: pass mode:\"structure\"" }
    elseif merge and payload.replace then
        return { error = "pass merge or replace, not both" }
    end
    local sheet: Instance? = nil
    if payload.stylesheet ~= nil then
        sheet = if type(payload.stylesheet) == "string" then findSheet(payload.stylesheet) else nil
        if not sheet then
            return { error = `no StyleSheet "{tostring(payload.stylesheet)}"; create it with ui style first` }
        end
    end
    return withRecording("MCP ui build", function()
        local errors: { string } = {}
        local created: { string } = {}
        local merged: { string } = {}
        local counter = { n = 0, structure = structure, look = {}, updated = 0, added = {}, extra = {}, pruned = {}, prune = payload.prune == true }
        local claimed: { [Instance]: boolean } = {}
        local unlinked = false
        for i, spec in ipairs(specs) do
            local label = if type(spec) == "table" and spec.name then tostring(spec.name) else `tree[{i}]`
            local className = if type(spec) == "table" then spec.class or spec.className or spec.ClassName else nil
            if topIsGuiRoot and type(className) == "string" and className ~= "ScreenGui" and className ~= "Folder" then
                table.insert(errors, `{label}: a {className} directly in {parent.Name} won't show; wrap it in a ScreenGui`)
                continue
            end
            local existing = if merge and type(spec) == "table" and spec.name ~= nil then guiChild(parent, tostring(spec.name), claimed) else nil
            if existing and existing.ClassName ~= className then
                table.insert(errors, if type(className) == "string"
                    then `{pathOf(existing)} is a {existing.ClassName}, the spec says {className}: delete or rename it, then merge again`
                    else `{label}: missing class`)
                continue
            elseif existing then
                claimed[existing] = true
                local deferred = {}
                mergeGui(existing, spec, tokens, errors, deferred, counter, label)
                applyDeferred(deferred, errors, existing)
                if sheet then
                    local link = existing:FindFirstChildOfClass("StyleLink") or Instance.new("StyleLink");
                    (link :: any).StyleSheet = sheet
                    link.Parent = existing
                else
                    local link = existing:FindFirstChildOfClass("StyleLink")
                    unlinked = unlinked or not (link and (link :: any).StyleSheet)
                end
                table.insert(merged, pathOf(existing) :: string)
                continue
            end
            if payload.replace and type(spec) == "table" and spec.name then
                local old = parent:FindFirstChild(tostring(spec.name))
                if old then
                    old:Destroy()
                end
            end
            local deferred = {}
            local inst = buildGui(spec, tokens, errors, deferred, counter, label)
            if inst then
                applyDeferred(deferred, errors, inst)
                if structure and inst:IsA("ScreenGui") then
                    wrapScreen(inst)
                end
                if sheet then
                    local link = inst:FindFirstChildOfClass("StyleLink") or Instance.new("StyleLink");
                    (link :: any).StyleSheet = sheet
                    link.Parent = inst
                end
                inst.Parent = parent
                table.insert(created, pathOf(inst) :: string)
            end
        end
        local out: any = { created = created, count = counter.n }
        if structure then
            local warnings = {}
            if #counter.look > 0 then
                local shown = table.concat(counter.look, ", ", 1, math.min(8, #counter.look))
                table.insert(warnings, `set on instances, these block style rules (move them to ui style): {shown}{if #counter.look > 8 then ", ..." else ""}`)
            end
            if merge then
                out.merged = merged
                out.updated = counter.updated
                out.added = if #counter.added > 0 then counter.added else nil
                out.pruned = if #counter.pruned > 0 then counter.pruned else nil
                out.extra = if #counter.extra > 0 then counter.extra else nil
                if #counter.extra > 0 then
                    table.insert(warnings, `{#counter.extra} element(s) the tree doesn't list stayed (see extra); prune:true deletes them`)
                end
            end
            out.warnings = if #warnings > 0 then warnings else nil
            out.linked = if sheet then pathOf(sheet) else nil
            out.note = if sheet or (merge and #created == 0 and not unlinked) then nil else "not styled yet: link a sheet with ui style {sheet, link} or pass stylesheet"
        elseif sheet then
            out.warnings = { "classic builds set borders, backgrounds, and fonts on the instances, which block style rules; build with mode:\"structure\"" }
        end
        return withErrors(out, errors)
    end)
end

-- Re-apply theme tokens to every element built with them.
local function restyle(tokens: { [string]: any }): number
    local count = 0
    local roots: { Instance } = { game:GetService("StarterGui"), game:GetService("ReplicatedStorage") }
    for _, root in ipairs(roots) do
        for _, inst in ipairs(root:GetDescendants()) do
            for attr, tokenName in pairs(inst:GetAttributes()) do
                if string.sub(attr, 1, #THEME_ATTR_PREFIX) == THEME_ATTR_PREFIX and type(tokenName) == "string" then
                    local value = tokens[tokenName]
                    if value ~= nil then
                        local prop = string.sub(attr, #THEME_ATTR_PREFIX + 1)
                        if setProperty(inst, prop, value) then
                            count += 1
                        end
                    end
                end
            end
        end
    end
    return count
end

handlers.ui_theme = function(payload)
    local theme = payload.theme
    if type(theme) == "table" and next(theme) ~= nil then
        return withRecording("MCP ui theme", function()
            local cfg = themeContainer(true) :: Instance
            local errors: { string } = {}
            for name, raw in pairs(theme) do
                local value: any = raw
                if type(raw) == "string" then
                    local c = if string.match(raw, "^#") or NAMED_COLORS[string.lower(raw)] then toColor3(raw) else nil
                    value = if c then c else raw
                elseif type(raw) == "table" then
                    local v, err = coerceAttribute(raw)
                    if err then
                        table.insert(errors, `{name}: {err}`)
                        continue
                    end
                    value = v
                end
                local ok, err = pcall(function()
                    cfg:SetAttribute(tostring(name), value)
                end)
                if not ok then
                    table.insert(errors, `{name}: {err}`)
                end
            end
            local tokens = cfg:GetAttributes()
            local serialized = {}
            for k, v in pairs(tokens) do
                serialized[k] = serializeValue(v)
            end
            return withErrors({ path = pathOf(cfg), tokens = serialized, restyled = restyle(tokens) }, errors)
        end)
    end
    local cfg = themeContainer(false)
    local serialized = {}
    for k, v in pairs(themeTokens()) do
        serialized[k] = serializeValue(v)
    end
    return { path = if cfg then pathOf(cfg) else nil, tokens = serialized, note = if cfg then nil else "no theme yet; set tokens with ui theme" }
end

-- -- style selectors --------------------------------------------------------
-- Roblox UI Styling selectors, parsed just enough to catch the mistakes the
-- engine accepts without an error, to score CSS-like specificity for Priority,
-- and to turn a rule into a selector QueryDescendants accepts (match counts).
-- A compound is Class.tag#Name:State::Pseudo@Query[attr]; compounds join with
-- `>` (child) or `>>` (descendant) and `,` separates groups. A bare space is no
-- combinator to the engine: the rule matches nothing and reports no error.
-- "::StyleQuery #Roomy" names a pseudo-instance; a nested rule with no leading
-- combinator refines the parent's own elements (".Pane" + ".Paper").

local COMPOUND_LISTS = { "tags", "names", "states", "queries", "attrs" }

local function newCompound(comb: string?): any
    return { comb = comb, tags = {}, names = {}, states = {}, queries = {}, attrs = {} }
end

-- (groups, nil, spaces) or (nil, error, spaces). `spaces` holds the {from, to}
-- ranges of bare-space combinators, for fixSelectorSpaces.
local function parseSelector(text: string): ({ any }?, string?, { { number } })
    local groups: { any } = {}
    local spaces: { { number } } = {}
    local parts: { any } = {}
    local cur: any = nil
    local comb: string? = nil
    local spaceFrom: number? = nil
    local i, n = 1, #text
    local function ident(from: number): (string?, number)
        local s, e = string.find(text, "^[%w_%-]+", from)
        if not s or not e then
            return nil, from
        end
        return string.sub(text, s, e), e + 1
    end
    while i <= n do
        local c = string.sub(text, i, i)
        if string.find(c, "^%s") then
            spaceFrom = spaceFrom or i
            i += 1
            continue
        end
        local afterSpace = spaceFrom
        spaceFrom = nil
        if c == "," then
            if #parts == 0 or comb then
                return nil, "empty selector in a comma list", spaces
            end
            table.insert(groups, parts)
            parts, cur = {}, nil
            i += 1
        elseif c == ">" then
            if comb then
                return nil, "two combinators in a row", spaces
            end
            if string.sub(text, i + 1, i + 1) == ">" then
                comb, i = ">>", i + 2
            else
                comb, i = ">", i + 1
            end
            if string.sub(text, i, i) == ">" then
                return nil, "`>>>` is not a combinator (use > or >>)", spaces
            end
        elseif c == ":" then
            -- States and pseudo-instances attach to the current compound, even after a space.
            if not cur or comb then
                cur = newCompound(comb)
                table.insert(parts, cur)
                comb = nil
            end
            if string.sub(text, i + 1, i + 1) == ":" then
                local j = i + 2
                while j <= n and string.find(string.sub(text, j, j), "^%s") do
                    j += 1
                end
                local id, nexti = ident(j)
                if not id then
                    return nil, "expected a class name after `::`", spaces
                end
                if cur.pseudo then
                    return nil, "only one ::pseudo-instance per compound", spaces
                end
                cur.pseudo, i = id, nexti
            else
                local id, nexti = ident(i + 1)
                if not id then
                    return nil, "expected a state after `:` (Hover, Press)", spaces
                end
                table.insert(cur.states, id)
                i = nexti
            end
        elseif c == "#" and cur and cur.pseudo and not comb then
            local id, nexti = ident(i + 1)
            if not id then
                return nil, "expected a name after `#`", spaces
            end
            cur.pseudoName, i = id, nexti
        else
            local starts = cur == nil or comb ~= nil or afterSpace ~= nil
            if starts then
                if cur ~= nil and comb == nil then
                    table.insert(spaces, { afterSpace :: number, i - 1 })
                    comb = " "
                end
                cur = newCompound(comb)
                table.insert(parts, cur)
                comb = nil
            end
            if c == "." or c == "#" or c == "@" then
                local id, nexti = ident(i + 1)
                if not id then
                    return nil, `expected a name after "{c}"`, spaces
                end
                table.insert(if c == "." then cur.tags elseif c == "#" then cur.names else cur.queries, id)
                i = nexti
            elseif c == "[" then
                local close = string.find(text, "]", i, true)
                if not close then
                    return nil, "`[` without `]`", spaces
                end
                table.insert(cur.attrs, string.sub(text, i + 1, close - 1))
                i = close + 1
            elseif string.find(c, "^[%a_]") and starts then
                local id, nexti = ident(i)
                cur.class, i = id, nexti
            else
                return nil, `unexpected "{c}" at {i}`, spaces
            end
        end
    end
    if comb then
        return nil, "the selector ends with a combinator", spaces
    end
    if #parts == 0 then
        return nil, if #groups == 0 then "empty selector" else "empty selector in a comma list", spaces
    end
    table.insert(groups, parts)
    return groups, nil, spaces
end

-- Rewrite bare-space combinators as ">>" (what a CSS descendant space means).
local function fixSelectorSpaces(text: string, spaces: { { number } }): string
    local out = text
    for k = #spaces, 1, -1 do
        local r = spaces[k]
        out = string.sub(out, 1, r[1] - 1) .. " >> " .. string.sub(out, r[2] + 1)
    end
    return out
end

-- CSS-like: #Name 100, .tag / :State / @Query / [attr] 10, Class 1, each capped
-- at 9; a comma list takes its most specific group.
local function selectorSpecificity(groups: { any }): number
    local best = 0
    for _, parts in ipairs(groups) do
        local ids, mid, low = 0, 0, 0
        for _, p in ipairs(parts) do
            ids += #p.names
            mid += #p.tags + #p.states + #p.queries + #p.attrs
            if p.class then
                low += 1
            end
        end
        best = math.max(best, math.min(ids, 9) * 100 + math.min(mid, 9) * 10 + math.min(low, 9))
    end
    return best
end

local function copyCompound(p: any): any
    local c = newCompound(p.comb)
    c.class, c.pseudo, c.pseudoName = p.class, p.pseudo, p.pseudoName
    for _, key in ipairs(COMPOUND_LISTS) do
        c[key] = table.clone(p[key])
    end
    return c
end

-- The groups a rule nested under `parent` stands for.
local function nestSelector(parent: { any }, child: { any }): { any }
    local out = {}
    for _, pp in ipairs(parent) do
        for _, cp in ipairs(child) do
            local parts = {}
            for _, p in ipairs(pp) do
                table.insert(parts, copyCompound(p))
            end
            local first, from = cp[1], 1
            if first.comb == nil then
                local last = parts[#parts]
                last.class = first.class or last.class
                last.pseudo = first.pseudo or last.pseudo
                last.pseudoName = first.pseudoName or last.pseudoName
                for _, key in ipairs(COMPOUND_LISTS) do
                    table.move(first[key], 1, #first[key], #last[key] + 1, last[key])
                end
                from = 2
            end
            for k = from, #cp do
                table.insert(parts, copyCompound(cp[k]))
            end
            table.insert(out, parts)
        end
    end
    return out
end

-- The selector without states, pseudo-instances, and queries (QueryDescendants
-- rejects them), or nil when a compound has nothing left to match.
local function querySelectorOf(groups: { any }): string?
    local out = {}
    for _, parts in ipairs(groups) do
        local text = ""
        for k, p in ipairs(parts) do
            local body = p.class or ""
            for _, t in ipairs(p.tags) do
                body ..= "." .. t
            end
            for _, nm in ipairs(p.names) do
                body ..= "#" .. nm
            end
            for _, a in ipairs(p.attrs) do
                body ..= "[" .. a .. "]"
            end
            if body == "" or (k == 1 and p.comb) then
                return nil
            end
            text = if k == 1 then body elseif p.comb == " " then `{text} {body}` else `{text} {p.comb} {body}`
        end
        table.insert(out, text)
    end
    return table.concat(out, ", ")
end

-- -- style ------------------------------------------------------------------
-- ui style writes Roblox StyleSheets and checks what the engine won't: it
-- stores unknown props and wrong types without an error, a missing token
-- fails silently, and SelectorError fills in a few frames later. Styles apply
-- ~5 frames after a change. A sheet's own rules beat its derives' at any
-- Priority; between derives the higher StyleDerive.Priority wins.

local TOKEN_REF = "^%$([%a_][%w_]*)$"
local BUILTIN_QUERIES = { "ViewportDisplaySize", "PreferredInput", "ReducedMotion" }
local PROBE_FALLBACK = { "Frame", "TextLabel", "TextButton", "TextBox", "ImageLabel", "ImageButton", "ScrollingFrame", "CanvasGroup" }
local ABSTRACT_PROBES: { [string]: string } = {
    GuiObject = "Frame", GuiButton = "TextButton", GuiBase2d = "Frame", GuiBase = "Frame", GuiLabel = "TextLabel", LayerCollector = "ScreenGui",
}
local QUERY_CONDITIONS: { [string]: (any) -> any } = { MinSize = toVector2, MaxSize = toVector2, AspectRatioRange = toNumberRange }
local STYLE_SCAN = { "StarterGui", "ReplicatedStorage", "Workspace", "StarterPlayer", "ReplicatedFirst", "ServerStorage" }
-- What classic builds set on every instance, as rules instead.
local BASE_RULES: { any } = {
    { selector = "GuiObject", props = { BorderSizePixel = 0 } },
    { selector = "TextLabel, ImageLabel, ImageButton", props = { BackgroundTransparency = 1 } },
    { selector = "GuiButton", props = { AutoButtonColor = false } },
    { selector = "GuiButton::UISizeConstraint", props = { MinSize = { 44, 44 } } },
}

-- Unparented instances whose property values give each class's types and defaults.
local probeCache: { [string]: any } = {}
local function probeOf(className: string): Instance?
    local key = ABSTRACT_PROBES[className] or className
    if probeCache[key] == nil then
        local ok, inst = pcall(function()
            return Instance.new(key :: any)
        end)
        probeCache[key] = if ok then inst else false
    end
    return probeCache[key] or nil
end

-- The first of `classes` that has `prop`, and the prop's type ("Color3", "UDim2", "Enum:FillDirection", ...).
local function propTypeIn(classes: { string }, prop: string): (Instance?, string?)
    for _, cls in ipairs(classes) do
        local probe = probeOf(cls)
        if probe then
            local ok, v = pcall(function()
                return (probe :: any)[prop]
            end)
            if ok then
                local t = typeof(v)
                if t == "EnumItem" then
                    t = "Enum:" .. tostring((v :: any).EnumType)
                end
                return probe, t
            end
        end
    end
    return nil, nil
end

-- Every StyleLink and StyleDerive where GUIs and sheets live.
local function styleGraph(): ({ Instance }, { Instance })
    local links: { Instance }, derives: { Instance } = {}, {}
    for _, name in ipairs(STYLE_SCAN) do
        local ok, svc = pcall(function()
            return game:GetService(name :: any)
        end)
        if ok and svc then
            for _, d in ipairs(svc:GetDescendants()) do
                if d:IsA("StyleLink") then
                    table.insert(links, d)
                elseif d:IsA("StyleDerive") then
                    table.insert(derives, d)
                end
            end
        end
    end
    return links, derives
end

-- `sheet` and every sheet that derives from it, directly or not.
local function sheetFamily(sheet: Instance, derives: { Instance }): { [Instance]: boolean }
    local family = { [sheet] = true }
    local grew = true
    while grew do
        grew = false
        for _, d in ipairs(derives) do
            local target, owner = (d :: any).StyleSheet, d.Parent
            if target and family[target] and owner and owner:IsA("StyleSheet") and not family[owner] then
                family[owner] = true
                grew = true
            end
        end
    end
    return family
end

-- The GUI roots a sheet styles: parents of StyleLinks to it or to a sheet deriving from it.
local function styledRoots(sheet: Instance): { Instance }
    local links, derives = styleGraph()
    local family = sheetFamily(sheet, derives)
    local roots, seen = {}, {}
    for _, l in ipairs(links) do
        local target, root = (l :: any).StyleSheet, l.Parent
        if target and family[target] and root and not seen[root] then
            seen[root] = true
            table.insert(roots, root)
        end
    end
    return roots
end

-- What a QueryDescendants selector matches under `roots`, roots included (styles
-- apply to a StyleLink's parent too). Queried from each root's parent so the
-- root counts as an ancestor, as it does for the engine. nil if the query fails.
local function matchesUnder(qsel: string, roots: { Instance }): { Instance }?
    local out = {}
    for _, root in ipairs(roots) do
        local scope: Instance = root.Parent or root
        local ok, found = pcall(function()
            return (scope :: any):QueryDescendants(qsel)
        end)
        if not ok then
            return nil
        end
        for _, inst in ipairs(found) do
            if inst == root or inst:IsDescendantOf(root) then
                table.insert(out, inst)
            end
        end
    end
    return out
end

-- Tokens a sheet can use: its derives' (lowest priority first), then its own.
local function sheetTokens(sheet: Instance, seen: { [Instance]: boolean }?): { [string]: any }
    local visited = seen or {}
    local out = {}
    if visited[sheet] then
        return out
    end
    visited[sheet] = true
    local derives = {}
    for _, d in ipairs(sheet:GetChildren()) do
        if d:IsA("StyleDerive") and (d :: any).StyleSheet then
            table.insert(derives, d)
        end
    end
    table.sort(derives, function(a, b)
        return (a :: any).Priority < (b :: any).Priority
    end)
    for _, d in ipairs(derives) do
        for name, v in pairs(sheetTokens((d :: any).StyleSheet, visited)) do
            out[name] = v
        end
    end
    for name, v in pairs(sheet:GetAttributes()) do
        out[name] = v
    end
    return out
end

-- A token's value with "$Alias" chains followed (nil if one is missing).
local function resolveToken(tokens: { [string]: any }, name: string): any
    local v = tokens[name]
    for _ = 1, 10 do
        local alias = if type(v) == "string" then string.match(v, TOKEN_REF) else nil
        if not alias then
            return v
        end
        v = tokens[alias]
    end
    return nil
end

-- Every rule under `container` with its effective (nested) selector groups.
local function collectRules(container: Instance, parentGroups: { any }?, out: { any }): { any }
    for _, r in ipairs(container:GetChildren()) do
        if r:IsA("StyleRule") then
            local own, err = parseSelector((r :: any).Selector)
            local groups = if own and parentGroups then nestSelector(parentGroups, own) else own
            table.insert(out, { rule = r, groups = groups, err = err, parent = container })
            collectRules(r, groups, out)
        end
    end
    return out
end

-- The classes a rule's props belong to: its ::pseudo-instance or class, else
-- the classes it matches (or the common GUI classes when it matches nothing).
local function ruleClasses(groups: { any }, matched: { Instance }?): { string }
    local classes, seen = {}, {}
    local open = false
    local function add(cls: string)
        if not seen[cls] then
            seen[cls] = true
            table.insert(classes, cls)
        end
    end
    for _, parts in ipairs(groups) do
        local last = parts[#parts]
        local cls = last.pseudo or last.class
        if cls then
            add(cls)
        else
            open = true
        end
    end
    if open then
        for _, inst in ipairs(matched or {}) do
            add(inst.ClassName)
        end
        if #classes == 0 then
            for _, cls in ipairs(PROBE_FALLBACK) do
                add(cls)
            end
        end
    end
    return classes
end

-- JSON props -> typed values for `classes`. "$Token" strings pass through, and
-- `needs` records the type each token must have.
local function convertRuleProps(props: any, classes: { string }, label: string, errors: { string }, needs: { [string]: string }): { [string]: any }
    local out: { [string]: any } = {}
    if type(props) ~= "table" then
        if props ~= nil then
            table.insert(errors, `{label}: props must be an object`)
        end
        return out
    end
    local isQuery = classes[1] == "StyleQuery"
    for prop, raw in pairs(props) do
        if type(prop) ~= "string" then
            continue
        end
        local token = if type(raw) == "string" then string.match(raw, TOKEN_REF) else nil
        if isQuery then
            local conv = QUERY_CONDITIONS[prop]
            local v = if conv then conv(raw) else nil
            if v == nil then
                table.insert(errors, `{label}.{prop}: query conditions are MinSize/MaxSize [w,h] and AspectRatioRange [min,max]`)
            else
                out[prop] = v
            end
            continue
        end
        local probe, t = propTypeIn(classes, prop)
        if not probe then
            table.insert(errors, `{label}: {prop} is not a property of {table.concat(classes, "/")}`)
        elseif token then
            needs[token] = needs[token] or t :: string
            out[prop] = raw
        else
            local v, err = coerceForProperty(probe, prop, raw, nil)
            if err then
                table.insert(errors, `{label}.{prop}: {err}`)
            else
                out[prop] = v
            end
        end
    end
    return out
end

-- A token's attribute value: typed like the props that use it, else by its look.
local function tokenValue(raw: any, need: string?): (any, string?)
    if type(raw) == "string" and string.match(raw, TOKEN_REF) then
        return raw, nil -- an alias of another token
    end
    if need == "number" then
        local n = num(raw)
        return n, if n == nil then "expected a number" else nil
    elseif need == "boolean" then
        return if type(raw) == "boolean" then raw else nil, if type(raw) == "boolean" then nil else "expected true or false"
    elseif need == "string" then
        return if type(raw) == "table" then nil else tostring(raw), if type(raw) == "table" then "expected a string" else nil
    elseif need and string.sub(need, 1, 5) == "Enum:" then
        local ok, enumType = pcall(function()
            return (Enum :: any)[string.sub(need, 6)]
        end)
        local item = if ok and enumType then enumFrom(enumType, raw) else nil
        return item, if item then nil else `expected a {string.sub(need, 6)} name`
    elseif need and CONVERTERS[need] then
        local v = CONVERTERS[need](raw)
        return v, if v == nil then `can't convert it to {need}` else nil
    end
    if type(raw) == "string" then
        local c = if string.match(raw, "^#") or NAMED_COLORS[string.lower(raw)] then toColor3(raw) else nil
        return c or raw, nil
    elseif type(raw) == "number" or type(raw) == "boolean" then
        return raw, nil
    elseif type(raw) == "table" and type(raw.type) == "string" then
        return coerceAttribute(raw)
    end
    return nil, "no rule uses this token yet, so its type is unknown: use it in a rule in the same call, or pass {type, value}"
end

local function tweenInfoOf(v: any): TweenInfo?
    if type(v) == "number" then
        return TweenInfo.new(v)
    elseif type(v) == "table" then
        local style = enumFrom(Enum.EasingStyle, v.style or "Quad") or Enum.EasingStyle.Quad
        local dir = enumFrom(Enum.EasingDirection, v.direction or "Out") or Enum.EasingDirection.Out
        return TweenInfo.new(tonumber(v.time) or 0.15, style :: any, dir :: any, 0, false, tonumber(v.delay) or 0)
    end
    return nil
end

local function upsertRule(parent: Instance, selector: string): (Instance, boolean)
    for _, c in ipairs(parent:GetChildren()) do
        if c:IsA("StyleRule") and (c :: any).Selector == selector then
            return c, false
        end
    end
    local r = Instance.new("StyleRule")
    r.Name = string.sub(selector, 1, 100)
    r.Selector = selector
    r.Parent = parent
    return r, true
end

-- Auto priorities are specificity * 1000 + order among siblings: CSS order, and never a tie.
local function nextOrdinal(parent: Instance): number
    local top = 0
    for _, c in ipairs(parent:GetChildren()) do
        local p = if c:IsA("StyleRule") then (c :: any).Priority else -1
        if p >= 0 then
            top = math.max(top, p % 1000)
        end
    end
    return math.min(top + 1, 999)
end

-- Write one rule spec (with its query and nested rules) under `parent`.
local function writeRule(ctx: any, parent: Instance, parentGroups: { any }?, spec: any, label: string)
    if type(spec) ~= "table" or type(spec.selector) ~= "string" then
        table.insert(ctx.errors, `{label}: each rule needs a selector`)
        return
    end
    local text: string = spec.selector
    local groups, err, spaces = parseSelector(text)
    if not groups then
        table.insert(ctx.errors, `{label} "{text}": {err}`)
        return
    end
    local report: any = { selector = text }
    if #spaces > 0 then
        local fixed = fixSelectorSpaces(text, spaces)
        report.fixed = `was "{text}": a bare space matches nothing in Roblox, >> is the descendant combinator`
        report.selector, text = fixed, fixed
        groups = parseSelector(fixed)
    end
    local eff = if parentGroups then nestSelector(parentGroups, groups :: any) else groups :: any
    local qsel = querySelectorOf(eff)
    -- Unlinked sheets have nothing to match yet; their props are typed from common GUI classes.
    local matched = if qsel and #ctx.roots > 0 then matchesUnder(qsel, ctx.roots) else nil
    local props = convertRuleProps(spec.props, ruleClasses(eff, matched), text, ctx.errors, ctx.needs)
    local rule, created = upsertRule(parent, text)
    local r = rule :: any
    if spec.priority ~= nil then
        local p = tonumber(spec.priority)
        if p then
            r.Priority = math.floor(p)
        else
            table.insert(ctx.errors, `{text}: priority must be a number`)
        end
    elseif created then
        r.Priority = selectorSpecificity(eff) * 1000 + nextOrdinal(parent)
    end
    if spec.replace then
        r:SetProperties(props)
    else
        for k, v in pairs(props) do
            r:SetProperty(k, v)
        end
    end
    if spec.transition ~= nil then
        local info = tweenInfoOf(spec.transition)
        if info then
            r:SetDefaultPropertyTransition(info)
        else
            table.insert(ctx.errors, `{text}.transition: seconds, or time/style/direction/delay fields`)
        end
    end
    if type(spec.transitions) == "table" then
        for prop, t in pairs(spec.transitions) do
            local info = tweenInfoOf(t)
            if info then
                r:SetPropertyTransition(prop, info)
            end
        end
    end
    local q = spec.query
    if q ~= nil then
        local conds = {}
        if type(q) == "table" then
            conds.MinSize = if q.min_size then toVector2(q.min_size) else nil
            conds.MaxSize = if q.max_size then toVector2(q.max_size) else nil
            conds.AspectRatioRange = if q.aspect_ratio then toNumberRange(q.aspect_ratio) else nil
        end
        if type(q) ~= "table" or type(q.name) ~= "string" or not string.match(q.name, "^[%a_][%w_]*$") or next(conds) == nil then
            table.insert(ctx.errors, `{text}.query: needs a name (letters, digits, _) and min_size, max_size, or aspect_ratio`)
        else
            local qrule = upsertRule(rule, "::StyleQuery #" .. q.name);
            (qrule :: any):SetProperties(conds)
            ctx.queries[q.name] = true
            report.query = q.name
        end
    end
    report.priority = r.Priority
    report.matched = if matched then #matched else nil
    report.created = created or nil
    if not ctx.quiet then
        table.insert(ctx.reports, { rule = rule, report = report, groups = eff })
    end
    for i, child in ipairs(listOf(spec.rules)) do
        writeRule(ctx, rule, eff, child, `{text} rules[{i}]`)
    end
end

-- A JSON value without float32 noise: a stored 0.8 reads back as 0.800000011920929.
local function tidyValue(v: any): any
    if type(v) == "number" then
        return math.round(v * 1e6) / 1e6
    elseif type(v) == "table" then
        local out = {}
        for k, x in pairs(v) do
            out[k] = tidyValue(x)
        end
        return out
    end
    return v
end

-- A sheet as JSON: tokens, derives, links, and rules in the ui style format.
local function describeSheet(sheet: Instance): any
    -- Seconds, or the table form when the easing isn't tweenInfoOf's default.
    local function transitionOf(info: TweenInfo): any
        if info.EasingStyle == Enum.EasingStyle.Quad and info.EasingDirection == Enum.EasingDirection.Out and info.DelayTime == 0 then
            return tidyValue(info.Time)
        end
        return { time = tidyValue(info.Time), style = info.EasingStyle.Name, direction = info.EasingDirection.Name, delay = tidyValue(info.DelayTime) }
    end
    local tokens = {}
    for k, v in pairs(sheet:GetAttributes()) do
        tokens[k] = tidyValue(serializeValue(v))
    end
    local derives = {}
    for _, d in ipairs(sheet:GetChildren()) do
        if d:IsA("StyleDerive") then
            table.insert(derives, { sheet = pathOf((d :: any).StyleSheet), priority = (d :: any).Priority })
        end
    end
    local function rulesOf(container: Instance): { any }
        local out = {}
        for _, r in ipairs(container:GetChildren()) do
            if r:IsA("StyleRule") then
                local rr = r :: any
                local props = {}
                for k, v in pairs(rr:GetProperties()) do
                    props[k] = tidyValue(serializeValue(v))
                end
                local entry: any = { selector = rr.Selector, priority = rr.Priority, props = if next(props) then props else nil }
                local ok, trans = pcall(function()
                    return rr:GetPropertyTransitions()
                end)
                if ok then
                    for k, info in pairs(trans) do
                        if k == "*" then -- the default transition
                            entry.transition = transitionOf(info)
                        else
                            entry.transitions = entry.transitions or {}
                            entry.transitions[k] = transitionOf(info)
                        end
                    end
                end
                local nested = rulesOf(r)
                if #nested > 0 then
                    entry.rules = nested
                end
                table.insert(out, entry)
            end
        end
        return out
    end
    local links = {}
    for _, root in ipairs(styledRoots(sheet)) do
        table.insert(links, pathOf(root))
    end
    return { sheet = pathOf(sheet), tokens = tokens, derives = derives, links = links, rules = rulesOf(sheet) }
end

handlers.ui_style = function(payload)
    -- No sheet: list them. A sheet alone: describe it.
    if type(payload.sheet) ~= "string" or payload.sheet == "" then
        local list = {}
        for _, name in ipairs(STYLE_SCAN) do
            local ok, svc = pcall(function()
                return game:GetService(name :: any)
            end)
            if ok and svc then
                for _, d in ipairs(svc:GetDescendants()) do
                    if d:IsA("StyleSheet") then
                        local nTokens = 0
                        for _ in pairs(d:GetAttributes()) do
                            nTokens += 1
                        end
                        local roots = {}
                        for _, root in ipairs(styledRoots(d)) do
                            table.insert(roots, pathOf(root))
                        end
                        table.insert(list, { sheet = pathOf(d), rules = #collectRules(d, nil, {}), tokens = nTokens, links = roots })
                    end
                end
            end
        end
        return { sheets = list, note = if #list == 0 then "no StyleSheets yet; create one with ui style {sheet, tokens, rules}" else nil }
    end
    local writes = payload.tokens ~= nil or payload.rules ~= nil or payload.remove ~= nil or payload.derives ~= nil or payload.link ~= nil
    local existing = findSheet(payload.sheet)
    if not writes then
        if not existing then
            return { error = `no StyleSheet "{payload.sheet}"; pass tokens or rules to create it` }
        end
        return describeSheet(existing)
    end
    if payload.rules ~= nil and (type(payload.rules) ~= "table" or (next(payload.rules) ~= nil and #payload.rules == 0)) then
        return { error = "rules must be a list of {selector, props, ...}" }
    end

    local ctx: any = { errors = {}, warnings = {}, needs = {}, reports = {}, queries = {}, roots = {} }
    local sheet: Instance
    local created = false
    local result = withRecording("MCP ui style", function()
        if existing then
            sheet = existing
        else
            local parent: Instance?
            local name = payload.sheet
            if string.find(name, "[%.%[]") then
                local segs = splitPath(name)
                name = table.remove(segs) :: string
                parent = resolvePath(table.concat(segs, "."))
            else
                local rs = game:GetService("ReplicatedStorage")
                parent = rs:FindFirstChild(DESIGN_FOLDER)
                if not parent then
                    local folder = Instance.new("Folder")
                    folder.Name = DESIGN_FOLDER
                    folder.Parent = rs
                    parent = folder
                end
            end
            if not parent then
                error(`parent of {payload.sheet} not found`, 0)
            end
            sheet = Instance.new("StyleSheet")
            sheet.Name = name
            sheet.Parent = parent
            created = true
        end

        -- Derives first, so their tokens count; declarative: the list replaces the current one.
        if payload.derives ~= nil then
            local _, allDerives = styleGraph()
            local family = sheetFamily(sheet, allDerives)
            local want = {}
            for i, item in ipairs(listOf(payload.derives)) do
                local ref = if type(item) == "table" then item.sheet else item
                local target = if type(ref) == "string" then findSheet(ref) else nil
                if not target then
                    table.insert(ctx.errors, `derives[{i}]: no StyleSheet "{tostring(ref)}"`)
                elseif family[target] then
                    table.insert(ctx.errors, `derives[{i}]: {target.Name} already derives from {sheet.Name} (a cycle)`)
                else
                    table.insert(want, { target = target, priority = if type(item) == "table" then tonumber(item.priority) or 0 else 0 })
                end
            end
            local keep = {}
            for _, w in ipairs(want) do
                local d: Instance? = nil
                for _, c in ipairs(sheet:GetChildren()) do
                    if c:IsA("StyleDerive") and (c :: any).StyleSheet == w.target and not keep[c] then
                        d = c
                        break
                    end
                end
                if not d then
                    local nd = Instance.new("StyleDerive")
                    nd.Name = "Derive from " .. w.target.Name
                    nd.StyleSheet = w.target :: any
                    nd.Parent = sheet
                    d = nd
                end
                (d :: any).Priority = math.floor(w.priority)
                keep[d :: Instance] = true
            end
            for _, c in ipairs(sheet:GetChildren()) do
                if c:IsA("StyleDerive") and not keep[c] then
                    c:Destroy()
                end
            end
        end

        -- Roots to count matches in: the sheet's current GUIs plus the ones being linked.
        ctx.roots = styledRoots(sheet)
        local linkTargets = {}
        for _, p in ipairs(listOf(payload.link)) do
            local root = resolvePath(p)
            if not root then
                table.insert(ctx.errors, `link: {tostring(p)} not found`)
            else
                table.insert(linkTargets, root)
                if not table.find(ctx.roots, root) then
                    table.insert(ctx.roots, root)
                end
            end
        end

        local hasDerives = #listOf(payload.derives) > 0
        if created and payload.base ~= false and not hasDerives then
            ctx.quiet = true
            for _, b in ipairs(BASE_RULES) do
                writeRule(ctx, sheet, nil, b, "base")
            end
            ctx.quiet = false
            ctx.base = #BASE_RULES
        end
        for i, spec in ipairs(listOf(payload.rules)) do
            writeRule(ctx, sheet, nil, spec, `rules[{i}]`)
        end

        -- Tokens, typed by the rules that use them here or in sheets deriving from this one.
        if type(payload.tokens) == "table" then
            local _, allDerives = styleGraph()
            local family = sheetFamily(sheet, allDerives)
            local familyRules = {}
            for s in pairs(family) do
                collectRules(s, nil, familyRules)
            end
            ctx.tokens = {}
            for name, raw in pairs(payload.tokens) do
                name = tostring(name)
                local need = ctx.needs[name]
                if not need then
                    for _, e in ipairs(familyRules) do
                        for prop, v in pairs((e.rule :: any):GetProperties()) do
                            if v == "$" .. name and e.groups then
                                local _, t = propTypeIn(ruleClasses(e.groups, nil), prop)
                                need = t
                            end
                        end
                        if need then
                            break
                        end
                    end
                end
                local value, terr = tokenValue(raw, need)
                if terr then
                    table.insert(ctx.errors, `tokens.{name}: {terr}`)
                    continue
                end
                local ok, setErr = pcall(function()
                    sheet:SetAttribute(name, value)
                end)
                if ok then
                    ctx.tokens[name] = if type(value) == "string" and string.match(value, TOKEN_REF) then value else typeof(value)
                else
                    table.insert(ctx.errors, `tokens.{name}: {setErr}`)
                end
            end
        end

        local removed = 0
        for _, item in ipairs(listOf(payload.remove)) do
            local s = tostring(item)
            local tok = string.match(s, TOKEN_REF)
            if tok then
                if sheet:GetAttribute(tok) ~= nil then
                    sheet:SetAttribute(tok, nil)
                    removed += 1
                else
                    table.insert(ctx.warnings, `remove: no token {s}`)
                end
            else
                local count = 0
                for _, d in ipairs(sheet:GetDescendants()) do
                    if d:IsA("StyleRule") and d.Parent and (d :: any).Selector == s then
                        d:Destroy()
                        count += 1
                    end
                end
                removed += count
                if count == 0 then
                    table.insert(ctx.warnings, `remove: no rule "{s}"`)
                end
            end
        end
        ctx.removed = removed

        ctx.linked = {}
        for _, root in ipairs(linkTargets) do
            local link: Instance? = root:FindFirstChildOfClass("StyleLink")
            if not link then
                local newLink = Instance.new("StyleLink")
                newLink.Parent = root
                link = newLink
            end
            (link :: any).StyleSheet = sheet
            table.insert(ctx.linked, pathOf(root))
        end
        return true
    end)
    if not result then
        return { error = "ui style failed" }
    end

    -- SelectorError and applied styles show up a few frames later.
    task.wait(0.2)
    local tokens = sheetTokens(sheet)
    local defined: { [string]: boolean } = {}
    for name in pairs(ctx.queries) do
        defined[name] = true
    end
    local _, allDerives = styleGraph()
    local lineage = { sheet }
    for _, d in ipairs(allDerives) do
        if d.Parent == sheet and (d :: any).StyleSheet then
            table.insert(lineage, (d :: any).StyleSheet)
        end
    end
    for _, s in ipairs(lineage) do
        for _, e in ipairs(collectRules(s, nil, {})) do
            local last = e.groups and e.groups[1][#e.groups[1]]
            if last and last.pseudo == "StyleQuery" and last.pseudoName then
                defined[last.pseudoName] = true
            end
        end
    end
    local reports = {}
    for _, entry in ipairs(ctx.reports) do
        local report, r = entry.report, entry.rule :: any
        local notes = {}
        if r.SelectorError ~= "" then
            report.error = r.SelectorError
        end
        for prop, v in pairs(r:GetProperties()) do
            local tok = if type(v) == "string" then string.match(v, TOKEN_REF) else nil
            if tok then
                local value = resolveToken(tokens, tok)
                local need = ctx.needs[tok]
                if value == nil then
                    table.insert(notes, `{prop}: token ${tok} is missing (in this sheet and its derives)`)
                elseif need and typeof(value) ~= need and not (string.sub(need, 1, 5) == "Enum:" and typeof(value) == "EnumItem") then
                    table.insert(notes, `{prop}: token ${tok} is a {typeof(value)}, the prop needs {need}`)
                end
            end
        end
        for _, parts in ipairs(entry.groups) do
            for _, p in ipairs(parts) do
                for _, qname in ipairs(p.queries) do
                    local builtin = false
                    for _, prefix in ipairs(BUILTIN_QUERIES) do
                        builtin = builtin or string.sub(qname, 1, #prefix) == prefix
                    end
                    if builtin then
                        table.insert(notes, `@{qname} follows the real Studio window and input, so virtual screens can't preview it (PC 1080p reads Medium); prefer a container query on .Screen`)
                    elseif not defined[qname] then
                        table.insert(notes, `@{qname}: no query with that name (give the container's rule a query named {qname})`)
                    end
                end
            end
        end
        if report.matched == 0 then
            table.insert(notes, "matches nothing yet (check tags and names, or build the GUI)")
        end
        if #notes > 0 then
            report.warnings = notes
        end
        table.insert(reports, report)
    end
    local out: any = {
        sheet = pathOf(sheet),
        created = created or nil,
        rules = reports,
        base_rules = ctx.base,
        tokens = ctx.tokens,
        removed = if ctx.removed > 0 then ctx.removed else nil,
        linked = if #ctx.linked > 0 then ctx.linked else nil,
        warnings = if #ctx.warnings > 0 then ctx.warnings else nil,
    }
    if #ctx.roots == 0 then
        out.note = "not linked to any GUI yet: pass link, or build with mode:\"structure\" and stylesheet"
    end
    return withErrors(out, ctx.errors)
end

-- -- lint -------------------------------------------------------------------

local contrastRatio: (a: Color3, b: Color3) -> number
do
local function luminance(c: Color3): number
    local function ch(x: number): number
        return if x <= 0.03928 then x / 12.92 else ((x + 0.055) / 1.055) ^ 2.4
    end
    return 0.2126 * ch(c.R) + 0.7152 * ch(c.G) + 0.0722 * ch(c.B)
end

function contrastRatio(a: Color3, b: Color3): number
    local la, lb = luminance(a), luminance(b)
    if la < lb then
        la, lb = lb, la
    end
    return (la + 0.05) / (lb + 0.05)
end
end -- contrastRatio

-- A property as the player sees it: the styled value when a rule sets it.
local function styled(inst: Instance, prop: string): any
    local ok, v = pcall(function()
        return (inst :: any):GetStyled(prop)
    end)
    if ok then
        return v
    end
    return (inst :: any)[prop]
end

-- A helper a style rule may supply as a ::pseudo-instance instead of a child.
local HELPER_PROBE: { [string]: string } = {
    UITextSizeConstraint = "MaxTextSize", UIStroke = "Thickness", UIListLayout = "FillDirection", UIGridLayout = "CellSize",
    UISizeConstraint = "MinSize", UIAspectRatioConstraint = "AspectRatio", UICorner = "CornerRadius", UIPadding = "PaddingTop",
}
local function hasHelper(inst: Instance, className: string): boolean
    if inst:FindFirstChildOfClass(className) then
        return true
    end
    local prop = HELPER_PROBE[className]
    return prop ~= nil and (pcall(function()
        return (inst :: any):GetStyled(prop, "::" .. className)
    end))
end

-- The solid color behind a text element, or nil if it sits over the world or an image.
local function backgroundBehind(inst: Instance): Color3?
    local node: Instance? = inst
    while node and node:IsA("GuiObject") do
        if node:IsA("ImageLabel") or node:IsA("ImageButton") then
            if styled(node, "Image") ~= "" and styled(node, "ImageTransparency") < 0.5 then
                return nil
            end
        end
        if styled(node, "BackgroundTransparency") < 0.3 then
            return styled(node, "BackgroundColor3")
        end
        node = node.Parent
    end
    return nil
end

local function isVisibleChain(inst: Instance): boolean
    local node: Instance? = inst
    while node do
        if node:IsA("GuiObject") and not styled(node, "Visible") then
            return false
        end
        if node:IsA("LayerCollector") then
            return (node :: any).Enabled
        end
        node = node.Parent
    end
    return true
end

local function hex(c: Color3): string
    return serializeValue(c)
end

local spacingChecks: (view: any, add: (string, Instance, string?) -> ()) -> ()
do
-- Spacing is measured on what is drawn, not on the layout boxes: a Border UIStroke draws
-- outside its box, text draws its glyphs inside TextBounds, a rotated element draws past its box.
local SPACING = {
    gap = 12, -- px between drawn edges at 1080p, scaled with the screen height
    floor = 4, -- px: the smallest gap on any screen (phone_small)
    touch = 4, -- px: an edge closer than this to its box's rim reads as touching it
    breakOut = 0.25, -- a deliberate overlap or break-out covers at least this much of the element
    listGap = 6, -- px at 1080p between siblings of one list or grid that each draw their own fill or stroke
    listFloor = 2, -- px: the smallest such gap on any screen (phone_small)
}

-- Edge-to-edge distance of two rects {l, t, r, b} (negative: they overlap by that much).
local function rectGap(a: any, b: any): number
    return math.max(a.l - b.r, b.l - a.r, a.t - b.b, b.t - a.b)
end

local function rectContains(a: any, b: any): boolean
    return a.l <= b.l + 1 and a.t <= b.t + 1 and a.r >= b.r - 1 and a.b >= b.b - 1
end

-- Two sibling blocks as drawn: the gap in px when they are closer than minGap, or nil when they
-- keep it, one sits inside the other, or they overlap on purpose (a badge on a card: the overlap
-- covers at least SPACING.breakOut of the smaller block on both axes).
local function crowdedGap(a: any, b: any, minGap: number): number?
    if rectContains(a, b) or rectContains(b, a) then
        return nil
    end
    local g = rectGap(a, b)
    if g >= minGap then
        return nil
    end
    local ox = math.min(a.r, b.r) - math.max(a.l, b.l)
    local oy = math.min(a.b, b.b) - math.max(a.t, b.t)
    local w = math.min(a.r - a.l, b.r - b.l)
    local h = math.min(a.b - a.t, b.b - b.t)
    if ox >= SPACING.breakOut * w and oy >= SPACING.breakOut * h then
        return nil
    end
    return g
end

-- How a drawn element `d` meets a box it sits in. `box` is the layout box, `inner` the box less
-- an Inner stroke, `outer` the box plus an Outer stroke. Each edge the element spans must be
-- clearly inside (at least `touch` px from the inner rim) or clearly outside (at least
-- SPACING.breakOut of the element past the outer edge). An element wholly beside the box keeps
-- minGap from it. `scroll`: the box is a scrolling window and this is its ScrollingDirection
-- ("X", "Y" or "XY"); the sides along it don't count, since scrolled content runs under them.
-- Returns what is wrong, or nil.
local function nearEdge(box: any, inner: any, outer: any, d: any, touch: number, minGap: number, scroll: string?): string?
    local function same(a: any, b: any): boolean
        return math.abs(a.l - b.l) <= 1 and math.abs(a.t - b.t) <= 1 and math.abs(a.r - b.r) <= 1 and math.abs(a.b - b.b) <= 1
    end
    if same(d, box) or same(d, inner) or same(d, outer) then
        return nil -- a layer that fills the box (an overlay), not an edge
    end
    local w, h = d.r - d.l, d.b - d.t
    local spansX, spansY = d.l < box.r and d.r > box.l, d.t < box.b and d.b > box.t
    local sides = {}
    for _, s in ipairs({
        { name = "left", axis = "X", inside = d.l - inner.l, past = outer.l - d.l, size = w, spans = spansY, clear = outer.l - d.r },
        { name = "top", axis = "Y", inside = d.t - inner.t, past = outer.t - d.t, size = h, spans = spansX, clear = outer.t - d.b },
        { name = "right", axis = "X", inside = inner.r - d.r, past = d.r - outer.r, size = w, spans = spansY, clear = d.l - outer.r },
        { name = "bottom", axis = "Y", inside = inner.b - d.b, past = d.b - outer.b, size = h, spans = spansX, clear = d.t - outer.b },
    }) do
        if not (scroll and string.find(scroll, s.axis, 1, true)) then
            table.insert(sides, s)
        end
    end
    for _, s in ipairs(sides) do
        if s.clear >= 0 then
            -- Wholly beside the box: a neighbour, so the gap rule applies.
            return if s.clear < minGap then string.format("sits %.0f px beside its %s edge (keep %.0f px)", s.clear, s.name, minGap) else nil
        end
    end
    for _, s in ipairs(sides) do
        if not s.spans or s.inside >= touch then
            continue
        elseif s.inside >= 0 then
            return string.format("touches the %s edge from inside (%.0f px): keep %.0f px inside, or break out by %d%% of its size", s.name, s.inside, touch, SPACING.breakOut * 100)
        elseif s.past < SPACING.breakOut * s.size then
            return string.format("grazes the %s edge (%.0f px past it, %d%% of its size): move it %.0f px inside, or break out by %d%%", s.name, s.past, math.floor(100 * s.past / math.max(s.size, 1)), touch, SPACING.breakOut * 100)
        end
    end
    return nil
end

-- Padding inside a drawn box: `content` is what its children draw (text by its caps, deliberate
-- break-outs by their part inside), `inner` the box less an Inner stroke. `band`: the box spans
-- its container (a title bar), so a narrow centred title is fine.
local function paddingIssues(inner: any, content: any, minGap: number, band: boolean): { string }
    local found = {}
    local w, h = inner.r - inner.l, inner.b - inner.t
    local L, R, T, B = content.l - inner.l, inner.r - content.r, content.t - inner.t, inner.b - content.b
    if math.max(L, R) > 0.25 * w and math.abs(L - R) > 0.12 * w then
        table.insert(found, string.format("%.0f px empty on the left, %.0f px on the right of %.0f px", L, R, w))
    end
    if math.max(T, B) > 0.3 * h and math.abs(T - B) > 0.15 * h then
        table.insert(found, string.format("%.0f px empty above, %.0f px below of %.0f px", T, B, h))
    end
    -- Opposite paddings that are both small should match.
    local function even(a: number, b: number, size: number, axis: string)
        if a >= 0 and b >= 0 and math.max(a, b) < 0.25 * size and math.abs(a - b) > math.max(minGap / 2, 0.4 * math.max(a, b)) then
            table.insert(found, string.format("%s padding %.0f / %.0f px", axis, a, b))
        end
    end
    even(L, R, w, "left/right")
    even(T, B, h, "top/bottom")
    if #found == 0 and not band and w > 2 * h and content.r - content.l < 0.5 * w then
        table.insert(found, string.format("the content fills %d%% of the width", math.floor(100 * (content.r - content.l) / w)))
    end
    return found
end

-- The px a set of UIStrokes draws: (outside the box, inside the box, around the glyphs). Every
-- stroke counts: a button may outline its box and its text at once, and a frame may stack
-- strokes. Each entry is {th, mode, where, text}: mode "Border" or "Contextual", where "Outer",
-- "Inner" or "Center", text when the element shows text.
local function strokeSpan(strokes: { any }): (number, number, number)
    local out, inn, around = 0, 0, 0
    for _, st in ipairs(strokes) do
        if st.text and st.mode ~= "Border" then
            around = math.max(around, st.th)
        elseif st.where == "Inner" then
            inn = math.max(inn, st.th)
        elseif st.where == "Center" then
            out = math.max(out, st.th / 2)
            inn = math.max(inn, st.th / 2)
        else
            out = math.max(out, st.th)
        end
    end
    return out, inn, around
end

-- The gap two siblings need as drawn on a screen h px tall: SPACING.listGap when both sit in one
-- list or grid and each draws its own fill or stroke (rows, slots, cells), else SPACING.gap.
local function siblingGap(h: number, listed: boolean, aDraws: boolean, bDraws: boolean): number
    if listed and aDraws and bDraws then
        return math.max(SPACING.listFloor, SPACING.listGap * h / 1080)
    end
    return math.max(SPACING.floor, SPACING.gap * h / 1080)
end

-- The spacing checks on one laid-out view (see lintView): siblings closer than the minimum gap
-- as drawn (`crowded`), edges that touch or graze a box they sit in (`near_edge`), and padding
-- that leaves one side of a box empty or uneven (`lopsided`).
function spacingChecks(view: any, add: (string, Instance, string?) -> ())
    local screen: Vector2, origin: Vector2 = view.screen, view.origin
    local area = { l = origin.X, t = origin.Y, r = origin.X + screen.X, b = origin.Y + screen.Y }
    local minGap = math.max(SPACING.floor, SPACING.gap * screen.Y / 1080)
    local touch = math.max(SPACING.touch, SPACING.touch * screen.Y / 1080)

    local function rectOf(g: Instance): any
        local p, s = (g :: any).AbsolutePosition, (g :: any).AbsoluteSize
        return { l = p.X, t = p.Y, r = p.X + s.X, b = p.Y + s.Y }
    end
    local function grown(r: any, by: number): any
        return { l = r.l - by, t = r.t - by, r = r.r + by, b = r.b + by }
    end
    local function union(a: any, b: any): any
        if not a or not b then
            return a or b
        end
        return { l = math.min(a.l, b.l), t = math.min(a.t, b.t), r = math.max(a.r, b.r), b = math.max(a.b, b.b) }
    end
    local function clipped(a: any, by: any): any
        if not a then
            return nil
        end
        local r = { l = math.max(a.l, by.l), t = math.max(a.t, by.t), r = math.min(a.r, by.r), b = math.min(a.b, by.b) }
        return if r.l < r.r and r.t < r.b then r else nil
    end
    local function meets(a: any, b: any): boolean
        return a.l < b.r and b.l < a.r and a.t < b.b and b.t < a.b
    end
    -- A helper's value from a real child, else from a ::pseudo rule, else nil.
    local function helper(g: Instance, className: string, prop: string): any
        local real = g:FindFirstChildWhichIsA(className)
        local ok, v = pcall(function()
            return if real then (real :: any)[prop] else (g :: any):GetStyled(prop, "::" .. className)
        end)
        return if ok then v else nil
    end
    -- The UIStrokes' px: (outside the box, inside the box, around the glyphs). Every real UIStroke
    -- child counts; without one, a ::UIStroke rule's.
    local function strokeOf(g: Instance): (number, number, number)
        local function read(s: Instance?, prop: string): any
            local ok, v = pcall(function()
                return if s then (s :: any)[prop] else (g :: any):GetStyled(prop, "::UIStroke")
            end)
            return if ok then v else nil
        end
        local found: { Instance? } = {}
        for _, c in ipairs(g:GetChildren()) do
            if c:IsA("UIStroke") then
                table.insert(found, c)
            end
        end
        local strokes = {}
        local text = isTextObject(g)
        for i = 1, math.max(#found, 1) do
            local s = found[i]
            local th = read(s, "Thickness")
            if type(th) ~= "number" or th <= 0 or (read(s, "Transparency") or 0) >= 1 or read(s, "Enabled") == false then
                continue
            end
            local mode = read(s, "ApplyStrokeMode")
            local border = mode == Enum.ApplyStrokeMode.Border
            if not (text and not border) and read(s, "StrokeSizingMode") == Enum.StrokeSizingMode.ScaledSize then
                th *= math.min((g :: any).AbsoluteSize.X, (g :: any).AbsoluteSize.Y)
            end
            local where = read(s, "BorderStrokePosition")
            table.insert(strokes, { th = th, mode = if border then "Border" else "Contextual", where = if typeof(where) == "EnumItem" then where.Name else "Outer", text = text })
        end
        return strokeSpan(strokes)
    end
    local function drawsBox(g: Instance): boolean
        local out, inn = strokeOf(g)
        return styled(g, "BackgroundTransparency") < 0.95 or out > 0 or inn > 0
    end
    local function isText(g: Instance): boolean
        return isTextObject(g) and (g :: any).Text ~= ""
    end
    -- Where a text object's ink is: TextBounds placed by its alignment inside the padding, less
    -- the empty band above the caps and below the baseline (18% each, measured on FredokaOne and
    -- BuilderSans), unless the text has descenders. optical: the caps box, for balance.
    local function glyphs(g: Instance, optical: boolean?): any
        local box = rectOf(g)
        local w, h = box.r - box.l, box.b - box.t
        local function pad(side: string, base: number): number
            local u = helper(g, "UIPadding", "Padding" .. side)
            return if typeof(u) == "UDim" then u.Scale * base + u.Offset else 0
        end
        box = { l = box.l + pad("Left", w), r = box.r - pad("Right", w), t = box.t + pad("Top", h), b = box.b - pad("Bottom", h) }
        local tb: Vector2 = (g :: any).TextBounds
        local xa, ya = styled(g, "TextXAlignment"), styled(g, "TextYAlignment")
        local x = if xa == Enum.TextXAlignment.Center then box.l + (box.r - box.l - tb.X) / 2 elseif xa == Enum.TextXAlignment.Right then box.r - tb.X else box.l
        local y = if ya == Enum.TextYAlignment.Center then box.t + (box.b - box.t - tb.Y) / 2 elseif ya == Enum.TextYAlignment.Bottom then box.b - tb.Y else box.t
        local descends = not optical and string.find((g :: any).ContentText, "[gjpqy,;Q_]") ~= nil
        local _, _, around = strokeOf(g)
        return grown({ l = x, t = y + 0.18 * tb.Y, r = x + tb.X, b = y + (if descends then 1 else 0.82) * tb.Y }, around)
    end
    -- What an element draws by itself: its box and outer stroke, its image (Fit: a centred
    -- square), its glyphs, turned by its Rotation.
    local function drawnSelf(g: Instance, optical: boolean?): any
        local box = rectOf(g)
        local out = strokeOf(g)
        local acc = if drawsBox(g) then grown(box, out) else nil
        if (g:IsA("ImageLabel") or g:IsA("ImageButton")) and styled(g, "Image") ~= "" and styled(g, "ImageTransparency") < 0.95 then
            local img = box
            if styled(g, "ScaleType") == Enum.ScaleType.Fit then
                local side, cx, cy = math.min(box.r - box.l, box.b - box.t), (box.l + box.r) / 2, (box.t + box.b) / 2
                img = { l = cx - side / 2, t = cy - side / 2, r = cx + side / 2, b = cy + side / 2 }
            end
            acc = union(acc, img)
        end
        if isText(g) then
            acc = union(acc, glyphs(g, optical))
        end
        local turn = styled(g, "Rotation")
        if acc and type(turn) == "number" and turn % 360 ~= 0 then
            local a, cx, cy = math.rad(turn), (box.l + box.r) / 2, (box.t + box.b) / 2
            local c, s = math.abs(math.cos(a)), math.abs(math.sin(a))
            local hw, hh = (acc.r - acc.l) / 2, (acc.b - acc.t) / 2
            local mx, my = (acc.l + acc.r) / 2 - cx, (acc.t + acc.b) / 2 - cy
            local nx, ny = cx + mx * math.cos(a) - my * math.sin(a), cy + mx * math.sin(a) + my * math.cos(a)
            local rw, rh = hw * c + hh * s, hw * s + hh * c
            acc = { l = nx - rw, t = ny - rh, r = nx + rw, b = ny + rh }
        end
        return acc
    end
    local function clips(g: Instance): boolean
        return g:IsA("ScrollingFrame") or styled(g, "ClipsDescendants") == true
    end
    -- An element and its shown descendants as drawn, clipped where a clipping element cuts them.
    local plain, optic: { [Instance]: any } = {}, {}
    local function drawnTree(g: Instance, optical: boolean?): any
        local slot = if optical then optic else plain
        if slot[g] ~= nil then
            return slot[g] or nil
        end
        local acc = drawnSelf(g, optical)
        local window = if clips(g) then rectOf(g) else nil
        for _, c in ipairs(g:GetChildren()) do
            if c:IsA("GuiObject") and styled(c, "Visible") then
                local r = drawnTree(c, optical)
                acc = union(acc, if window then clipped(r, window) else r)
            end
        end
        slot[g] = acc or false
        return acc
    end
    -- Cut off by a clipping ancestor or the screen: its balance can't be judged from what shows.
    local function cutOff(g: Instance): boolean
        local box = rectOf(g)
        if not rectContains(area, box) then
            return true
        end
        local a = g.Parent
        while a and a:IsA("GuiObject") and a ~= view.root do
            if clips(a) and not rectContains(rectOf(a), box) then
                return true
            end
            a = a.Parent
        end
        return false
    end

    local parents: { Instance } = { view.root }
    for _, d in ipairs(view.root:GetDescendants()) do
        if d:IsA("GuiObject") and isVisibleChain(d) then
            table.insert(parents, d)
        end
    end
    for _, p in ipairs(parents) do
        local listed = helper(p, "UIListLayout", "FillDirection") ~= nil or helper(p, "UIGridLayout", "FillDirection") ~= nil
        local kids = {}
        for _, c in ipairs(p:GetChildren()) do
            local r = if c:IsA("GuiObject") and styled(c, "Visible") then drawnTree(c) else nil
            -- A panel parked off-screen (a closed state) is not drawn.
            if r and meets(r, area) then
                table.insert(kids, { c = c, r = r })
            end
        end
        for i = 1, #kids do
            for j = i + 1, #kids do
                local need = siblingGap(screen.Y, listed, drawsBox(kids[i].c), drawsBox(kids[j].c))
                local g = crowdedGap(kids[i].r, kids[j].r, need)
                if g then
                    add("crowded", kids[i].c, string.format("%.0f px from %s as drawn (strokes, text and icons included); keep %.0f px, or overlap on purpose by %d%%", g, kids[j].c.Name, need, SPACING.breakOut * 100))
                end
            end
        end
        if p == view.root or not drawsBox(p) or (p :: any).AbsoluteSize.X <= 24 then
            continue
        end
        -- The element's own text against its children (a coin icon beside a price) and its rim.
        if isText(p) then
            local ink = glyphs(p)
            for _, k in ipairs(kids) do
                local g = crowdedGap(k.r, ink, minGap)
                if g then
                    add("crowded", k.c, string.format("%.0f px from %s's text as drawn; keep %.0f px", g, p.Name, minGap))
                end
            end
            local out, inn = strokeOf(p)
            local box = rectOf(p)
            local msg = nearEdge(box, grown(box, -inn), grown(box, out), ink, touch, minGap)
            if msg then
                add("near_edge", p, "its text " .. msg)
            end
        end
        if p:IsA("ScrollingFrame") or cutOff(p) then
            continue
        end
        local out, inn = strokeOf(p)
        local box = rectOf(p)
        local inner, outer = grown(box, -inn), grown(box, out)
        local content = if isText(p) then glyphs(p, true) else nil
        for _, k in ipairs(kids) do
            local o, r = drawnTree(k.c, true), k.r
            local breaks = outer.l - r.l >= SPACING.breakOut * (r.r - r.l) or r.r - outer.r >= SPACING.breakOut * (r.r - r.l)
                or outer.t - r.t >= SPACING.breakOut * (r.b - r.t) or r.b - outer.b >= SPACING.breakOut * (r.b - r.t)
            content = union(content, if breaks then clipped(o, box) else o)
        end
        if content then
            local parent = p.Parent
            local band = parent ~= nil and parent:IsA("GuiObject") and (p :: any).AbsoluteSize.X >= 0.9 * (parent :: any).AbsoluteSize.X
            local issues = paddingIssues(inner, content, minGap, band)
            if #issues > 0 then
                add("lopsided", p, table.concat(issues, "; ") .. ": centre the content or size the box to it")
            end
        end
    end
    -- Near-miss edges: each drawn element against every box it sits in, up to the root.
    for _, g in ipairs(parents) do
        local r = if g ~= view.root then drawnSelf(g) else nil
        local a = g.Parent
        while r and a and a:IsA("GuiObject") and a ~= view.root do
            if clips(a) then
                r = clipped(r, rectOf(a))
            end
            a = a.Parent
        end
        if not r or not meets(r, area) then
            continue
        end
        a = g.Parent
        while a and a:IsA("GuiObject") do
            if drawsBox(a) and (a :: any).AbsoluteSize.X > 24 then
                local out, inn = strokeOf(a)
                local box = rectOf(a)
                local scroll = if a:IsA("ScrollingFrame") then (a :: any).ScrollingDirection.Name else nil
                local msg = nearEdge(box, grown(box, -inn), grown(box, out), r, touch, minGap, scroll)
                if msg then
                    add("near_edge", g, `{a.Name}: {msg}`)
                    break
                end
            end
            if a == view.root then
                break
            end
            a = a.Parent
        end
    end
end
end -- spacingChecks

-- Check the GuiObjects under view.root as laid out on a view.screen-sized
-- screen whose top-left is view.origin. `add(code, inst, detail)` records.
local function lintView(view: any, add: (string, Instance, string?) -> (), stats: any)
    local screen: Vector2 = view.screen
    local origin: Vector2 = view.origin
    if view.real and view.gui:IsA("ScreenGui") and (view.gui :: any).ResetOnSpawn then
        add("reset_on_spawn", view.gui, "the UI is rebuilt on every respawn; set ResetOnSpawn = false unless that is intended")
    end
    for _, inst in ipairs(view.root:GetDescendants()) do
        if not inst:IsA("GuiObject") or not isVisibleChain(inst) then
            continue
        end
        stats.checked += 1
        local g = inst :: any
        local pos: Vector2, size: Vector2 = g.AbsolutePosition - origin, g.AbsoluteSize
        if view.names and inst.Name == inst.ClassName then
            table.insert(stats.defaultNames, pathOf(inst) :: string)
        end
        if isTextObject(inst) and g.Text ~= "" then
            if not g.TextFits then
                add("text_overflow", inst, `"{string.sub(g.Text, 1, 40)}" doesn't fit {math.floor(size.X)}x{math.floor(size.Y)} px`)
            end
            local scaled = styled(inst, "TextScaled")
            if scaled and not hasHelper(inst, "UITextSizeConstraint") then
                add("scaled_text_unbounded", inst, "TextScaled without a UITextSizeConstraint: huge on big screens")
            end
            local bg = backgroundBehind(inst)
            if bg and styled(inst, "TextStrokeTransparency") > 0.5 and not hasHelper(inst, "UIStroke") then
                local color = styled(inst, "TextColor3")
                local ratio = contrastRatio(color, bg)
                local need = if scaled or styled(inst, "TextSize") >= 18 then 3 else 4.5
                if ratio < need then
                    add("low_contrast", inst, string.format("%.1f:1 (%s on %s), needs %.1f:1", ratio, hex(color), hex(bg), need))
                end
            end
        end
        if inst:IsA("GuiButton") or inst:IsA("TextBox") then
            if math.min(size.X, size.Y) < 44 then
                add("small_target", inst, `{math.floor(size.X)}x{math.floor(size.Y)} px; touch targets need 44 px (a GuiButton::UISizeConstraint MinSize rule sets a floor)`)
            end
        end
        if (inst:IsA("ImageLabel") or inst:IsA("ImageButton")) and styled(inst, "Image") == "" then
            add("empty_image", inst, nil)
        end
        if not inst:FindFirstAncestorWhichIsA("ScrollingFrame") then
            if pos.X < -2 or pos.Y < -2 or pos.X + size.X > screen.X + 2 or pos.Y + size.Y > screen.Y + 2 then
                add("off_screen", inst, `at {math.floor(pos.X)},{math.floor(pos.Y)} size {math.floor(size.X)}x{math.floor(size.Y)} on a {math.floor(screen.X)}x{math.floor(screen.Y)} screen`)
            end
        end
        -- Scale-first: an axis sized in pixels keeps its size on every screen.
        local s: UDim2 = styled(inst, "Size")
        local auto = styled(inst, "AutomaticSize")
        local fixedX = s.X.Scale == 0 and math.abs(s.X.Offset) >= 20 and auto ~= Enum.AutomaticSize.X and auto ~= Enum.AutomaticSize.XY
        local fixedY = s.Y.Scale == 0 and math.abs(s.Y.Offset) >= 20 and auto ~= Enum.AutomaticSize.Y and auto ~= Enum.AutomaticSize.XY
        if fixedX or fixedY then
            local big = fixedX and fixedY and (s.X.Offset > 400 or s.Y.Offset > 300)
            add("offset_size", inst, if big
                then `{s.X.Offset}x{s.Y.Offset} px overflows phone screens; use Scale with a UIAspectRatioConstraint or UISizeConstraint`
                else `{if fixedX then s.X.Offset .. " px wide" else ""}{if fixedX and fixedY then ", " else ""}{if fixedY then s.Y.Offset .. " px tall" else ""} on every screen; prefer Scale (px only for limits like UISizeConstraint)`)
        end
    end
    -- Overlapping interactive siblings (outside layouts) steal each other's clicks.
    local parents: { [Instance]: boolean } = {}
    for _, inst in ipairs(view.root:GetDescendants()) do
        if (inst:IsA("GuiButton") or inst:IsA("TextBox")) and inst.Parent then
            parents[inst.Parent :: Instance] = true
        end
    end
    for parent in pairs(parents) do
        if hasHelper(parent, "UIListLayout") or hasHelper(parent, "UIGridLayout") then
            continue
        end
        local buttons = {}
        for _, c in ipairs(parent:GetChildren()) do
            if (c:IsA("GuiButton") or c:IsA("TextBox")) and isVisibleChain(c) then
                table.insert(buttons, c)
            end
        end
        for i = 1, #buttons do
            for j = i + 1, #buttons do
                local a, b = buttons[i] :: any, buttons[j] :: any
                local ax, ay, aw, ah = a.AbsolutePosition.X, a.AbsolutePosition.Y, a.AbsoluteSize.X, a.AbsoluteSize.Y
                local bx, by, bw, bh = b.AbsolutePosition.X, b.AbsolutePosition.Y, b.AbsoluteSize.X, b.AbsoluteSize.Y
                if ax < bx + bw - 1 and bx < ax + aw - 1 and ay < by + bh - 1 and by < ay + ah - 1 then
                    add("overlap", a, `overlaps {b.Name}`)
                end
            end
        end
    end
    spacingChecks(view, add)
end

-- Style rules that can't do their job on `sg`: blocked by values set on the
-- instances, matching nothing, missing tokens, or tied in Priority. Also notes
-- what numbers can't check (shadows, hover, transitions) in `eye`.
local function styleChecks(sg: Instance, add: (string, Instance, string?) -> (), eye: { [string]: boolean })
    local _, allDerives = styleGraph()
    for _, link in ipairs(sg:GetDescendants()) do
        local sheet = if link:IsA("StyleLink") then (link :: any).StyleSheet else nil
        local root = link.Parent
        if not sheet or not root then
            continue
        end
        -- This sheet's rules, then its derives' (their rules only fill gaps).
        local entries, sheets, seen = {}, { sheet }, { [sheet] = true }
        local k = 1
        while k <= #sheets do
            for _, d in ipairs(allDerives) do
                local target = (d :: any).StyleSheet
                if d.Parent == sheets[k] and target and not seen[target] then
                    seen[target] = true
                    table.insert(sheets, target)
                end
            end
            for _, e in ipairs(collectRules(sheets[k], nil, {})) do
                e.own = k == 1
                e.sheet = sheets[k]
                table.insert(entries, e)
            end
            k += 1
        end
        local tokens = sheetTokens(sheet)
        for _, e in ipairs(entries) do
            local r = e.rule :: any
            if not e.groups then
                continue
            end
            local last = e.groups[1][#e.groups[1]]
            if last.pseudo == "StyleQuery" then
                continue
            end
            if last.pseudo == "UIShadow" then
                eye.shadow = true
            end
            for _, parts in ipairs(e.groups) do
                for _, p in ipairs(parts) do
                    if #p.states > 0 then
                        eye.states = true
                    end
                end
            end
            local okT, trans = pcall(function()
                return r:GetPropertyTransitions()
            end)
            if okT and next(trans) then
                eye.transitions = true
            end
            local qsel = querySelectorOf(e.groups)
            local matched = if qsel then matchesUnder(qsel, { root }) else nil
            e.matched = matched
            if e.own and matched and #matched == 0 then
                add("rule_unmatched", link, `"{r.Selector}" in {e.sheet.Name} matches nothing in this GUI (tags and names right?)`)
            end
            local props = r:GetProperties()
            for prop, value in pairs(props) do
                local tok = if type(value) == "string" then string.match(value, TOKEN_REF) else nil
                local want = if tok then resolveToken(tokens, tok) else value
                if tok and want == nil then
                    add("missing_token", link, `"{r.Selector}" {prop} uses ${tok}, which {sheet.Name} and its derives don't define`)
                end
                -- A value on the instance other than the class default blocks the rule.
                if matched and not last.pseudo and want ~= nil then
                    local blocked, example, own = 0, nil, nil
                    for _, inst in ipairs(matched) do
                        local probe = probeOf(inst.ClassName)
                        local okOwn, v = pcall(function()
                            return (inst :: any)[prop]
                        end)
                        local okDef, default = pcall(function()
                            return (probe :: any)[prop]
                        end)
                        if probe and okOwn and okDef and v ~= default and v ~= want then
                            blocked += 1
                            example, own = example or inst, own or v
                        end
                    end
                    if example then
                        add("rule_blocked", example, `{prop} = {tostring(serializeValue(own))} on the instance overrides "{r.Selector}"{if blocked > 1 then ` (and {blocked - 1} more)` else ""}; reset it to the default unless it is a deliberate override`)
                    end
                end
            end
        end
        -- Equal priorities under one parent: the engine's pick can flip.
        for a = 1, #entries do
            for b = a + 1, #entries do
                local ea, eb = entries[a], entries[b]
                local ra, rb = ea.rule :: any, eb.rule :: any
                if ea.parent ~= eb.parent or ra.Priority ~= rb.Priority or not ea.matched or not eb.matched then
                    continue
                end
                local pa, pb = ra:GetProperties(), rb:GetProperties()
                local shared: string? = nil
                for prop, v in pairs(pa) do
                    if pb[prop] ~= nil and pb[prop] ~= v then
                        shared = prop
                        break
                    end
                end
                local both: Instance? = nil
                if shared then
                    local inA = {}
                    for _, inst in ipairs(ea.matched) do
                        inA[inst] = true
                    end
                    for _, inst in ipairs(eb.matched) do
                        if inA[inst] then
                            both = inst
                            break
                        end
                    end
                end
                if shared and both then
                    add("priority_tie", both, `"{ra.Selector}" and "{rb.Selector}" both set {shared} at Priority {ra.Priority}; which one wins can change, so give one a higher Priority`)
                end
            end
        end
    end
end

-- Landscape logical sizes a ScreenGui gets (safe area), measured in Studio's
-- Device Simulator where noted; iPads from Apple's point sizes.
local SCREEN_PRESETS = {
    { name = "phone_small", size = { 640, 360 } }, -- small Android, 360 dp tall
    { name = "phone", size = { 749, 368 } }, -- iPhone 13 Pro (measured)
    { name = "tablet", size = { 1024, 768 } }, -- iPad 5th-9th gen, older minis
    { name = "tablet_large", size = { 1366, 1024 } }, -- iPad Pro 12.9"/13", Air 13"
    { name = "desktop", size = { 1280, 720 } },
    { name = "desktop_hd", size = { 1920, 1080 } },
    { name = "vr", size = { 687, 678 } }, -- Meta Quest 3 (measured, Edit mode)
}

local function screenList(raw: any): ({ any }, { string })
    local out, errs, seen = {}, {}, {}
    local function add(p: any)
        if not seen[p.name] then
            seen[p.name] = true
            table.insert(out, p)
        end
    end
    for _, item in ipairs(listOf(raw)) do
        local s = string.lower(tostring(item))
        if s == "all" then
            for _, p in ipairs(SCREEN_PRESETS) do
                add(p)
            end
            continue
        end
        local found: any = nil
        for _, p in ipairs(SCREEN_PRESETS) do
            if p.name == s then
                found = p
            end
        end
        local w, h = string.match(s, "^(%d+)%s*x%s*(%d+)$")
        if not found and w and h then
            found = { name = `{w}x{h}`, size = { tonumber(w), tonumber(h) } }
        end
        if found then
            add(found)
        else
            table.insert(errs, `unknown screen "{tostring(item)}" (all, phone_small, phone, tablet, tablet_large, desktop, desktop_hd, vr, or WxH)`)
        end
    end
    return out, errs
end

-- Clones of `sg` in CoreGui, one per screen, with the `Screen` root (or a
-- wrapper around the GuiObjects) sized to it, once styles and layout settle.
local function virtualViews(sg: Instance, screens: { any }): { any }
    local views: { any } = {}
    for i, s in ipairs(screens) do
        local clone = sg:Clone()
        local root: Instance? = nil
        for _, c in ipairs(clone:GetChildren()) do
            if c:IsA("GuiObject") and (c:HasTag("Screen") or c.Name == "Screen") then
                root = c
                break
            end
        end
        local wrapped = root == nil
        if not root then
            local frame = Instance.new("Frame")
            frame.Name = "MCPVirtualScreen"
            frame.BackgroundTransparency = 1
            for _, c in ipairs(clone:GetChildren()) do
                if c:IsA("GuiObject") then
                    c.Parent = frame
                end
            end
            frame.Parent = clone
            root = frame
        end
        local r = root :: any
        r.AnchorPoint = Vector2.zero
        r.Size = UDim2.fromOffset(s.size[1], s.size[2])
        r.Position = UDim2.fromOffset(100000 + i * 4000, 0);
        (clone :: any).Enabled = true
        clone.Parent = game:GetService("CoreGui")
        table.insert(views, { screen = s, clone = clone, root = root, wrapped = wrapped })
    end
    -- Styles apply a few frames after the clones appear, and container queries after that.
    local last, stable, waited = -1, 0, 0
    while waited < 2 and stable < 2 do
        task.wait(0.1)
        waited += 0.1
        local sig = 0
        for _, v in ipairs(views) do
            for _, d in ipairs(v.root:GetDescendants()) do
                if d:IsA("GuiObject") then
                    sig += (d :: any).AbsoluteSize.X + (d :: any).AbsoluteSize.Y * 1e-3
                end
            end
        end
        stable = if sig == last then stable + 1 else 0
        last = sig
    end
    return views
end

-- Panel sizes, the smallest button, and the smallest text on one virtual screen.
local function screenSummary(v: any): any
    local panels = {}
    for _, c in ipairs(v.root:GetChildren()) do
        if c:IsA("GuiObject") and isVisibleChain(c) then
            local a = (c :: any).AbsoluteSize
            panels[c.Name] = { math.floor(a.X), math.floor(a.Y) }
        end
    end
    local button, text = nil, nil
    for _, d in ipairs(v.root:GetDescendants()) do
        if d:IsA("GuiObject") and isVisibleChain(d) then
            local g = d :: any
            if d:IsA("GuiButton") then
                local m = math.min(g.AbsoluteSize.X, g.AbsoluteSize.Y)
                if not button or m < button.px then
                    button = { px = math.floor(m), name = d.Name }
                end
            end
            if isTextObject(d) and g.Text ~= "" and g.TextBounds.Y > 0 then
                local h = g.TextBounds.Y
                if not text or h < text.px then
                    text = { px = math.floor(h), name = d.Name }
                end
            end
        end
    end
    return { size = v.screen.size, panels = panels, smallest_button = button, smallest_text = text }
end

handlers.ui_lint = function(payload)
    local roots: { Instance } = {}
    if payload.path then
        local inst = resolvePath(payload.path)
        if not inst then
            return { error = "path not found: " .. tostring(payload.path) }
        end
        roots = { inst }
    else
        roots = { game:GetService("StarterGui") }
    end
    local screens, screenErrors = screenList(payload.screens)
    if #screenErrors > 0 then
        return { error = table.concat(screenErrors, "; ") }
    end
    local issues, counts = {}, {}
    local byKey: { [string]: any } = {}
    -- One entry per issue and element; virtual screens add their names to it.
    local function record(code: string, path: string, detail: string?, screenName: string?)
        local key = code .. "|" .. path
        local item = byKey[key]
        if item then
            if screenName and item.screens and not table.find(item.screens, screenName) then
                table.insert(item.screens, screenName)
            end
            return
        end
        counts[code] = (counts[code] or 0) + 1
        item = { issue = code, path = path, detail = detail, screens = if screenName then { screenName } else nil }
        byKey[key] = item
        if #issues < 60 then
            table.insert(issues, item)
        end
    end
    local stats = { checked = 0, defaultNames = {} }
    local skipped = {}
    local eye: { [string]: boolean } = {}
    local sizes = {}
    local guis: { Instance } = {}
    for _, root in ipairs(roots) do
        if root:IsA("LayerCollector") then
            table.insert(guis, root)
        else
            for _, d in ipairs(root:GetDescendants()) do
                if d:IsA("LayerCollector") then
                    table.insert(guis, d)
                end
            end
            if root:IsA("StarterGui") then
                for _, c in ipairs(root:GetChildren()) do
                    if c:IsA("GuiObject") then
                        record("outside_screengui", pathOf(c) :: string, "GuiObjects directly in StarterGui don't render")
                    end
                end
            end
        end
    end
    local linted, world = 0, 0
    for _, sg in ipairs(guis) do
        -- Virtual screens lay out enabled clones, so a menu that starts hidden
        -- can be checked by pointing `path` at it.
        local direct = #screens > 0 and sg == roots[1]
        if not (sg :: any).Enabled and not direct then
            table.insert(skipped, pathOf(sg))
            continue
        end
        if not sg:IsA("ScreenGui") then
            if sg:IsA("BillboardGui") or sg:IsA("SurfaceGui") then
                world += 1
            end
            continue
        end
        linted += 1
        -- Without the safe area, buttons and text can sit under the notch or the Roblox top bar.
        local insets = (sg :: any).ScreenInsets
        if insets == Enum.ScreenInsets.None or insets == Enum.ScreenInsets.DeviceSafeInsets then
            for _, d in ipairs(sg:GetDescendants()) do
                if d:IsA("GuiButton") or d:IsA("TextBox") or (d:IsA("TextLabel") and (d :: any).Text ~= "") then
                    record("screen_insets", pathOf(sg) :: string, if insets == Enum.ScreenInsets.None
                        then "ScreenInsets = None: buttons and text can end up under the notch, the rounded corners, and the Roblox top bar; keep CoreUISafeInsets (the default) unless this is a full-screen background"
                        else "DeviceSafeInsets (IgnoreGuiInset = true): buttons and text can end up under the Roblox top bar buttons; keep them below GuiService.TopbarInset, or use CoreUISafeInsets")
                    break
                end
            end
        end
        styleChecks(sg, function(code, inst, detail)
            record(code, pathOf(inst) :: string, detail)
        end, eye)
        if #screens == 0 then
            lintView({ gui = sg, root = sg, screen = (sg :: any).AbsoluteSize, origin = Vector2.zero, real = true, names = true }, function(code, inst, detail)
                record(code, pathOf(inst) :: string, detail)
            end, stats)
            continue
        end
        local views = {}
        local ok, err = pcall(function()
            views = virtualViews(sg, screens)
            for i, v in ipairs(views) do
                local prefix, original = v.clone:GetFullName(), pathOf(sg) :: string
                local function mapped(inst: Instance): string
                    local p = original .. string.sub(inst:GetFullName(), #prefix + 1)
                    return if v.wrapped then (string.gsub(p, "%.MCPVirtualScreen", "", 1)) else p
                end
                local view = { gui = sg, root = v.root, screen = Vector2.new(v.screen.size[1], v.screen.size[2]), origin = (v.root :: any).AbsolutePosition, names = i == 1 }
                lintView(view, function(code, inst, detail)
                    record(code, mapped(inst), detail, v.screen.name)
                end, stats)
                local summary = screenSummary(v)
                summary.approximate = if v.wrapped then "no Screen root: GuiObjects were wrapped, so rules using ScreenGui > may not match" else nil
                sizes[`{sg.Name}@{v.screen.name}`] = summary
            end
        end)
        for _, v in ipairs(views) do
            pcall(function()
                v.clone:Destroy()
            end)
        end
        if not ok then
            return { error = `virtual screens failed: {err}` }
        end
    end
    local out: any = { ok = true, checked = stats.checked, issues = issues, counts = counts }
    if #stats.defaultNames > 0 then
        out.default_names = { count = #stats.defaultNames, examples = table.move(stats.defaultNames, 1, math.min(5, #stats.defaultNames), 1, {}) }
    end
    if #skipped > 0 then
        out.skipped_disabled = skipped
    end
    if world > 0 then
        out.world_guis = `skipped {world} BillboardGui/SurfaceGui: lint checks ScreenGuis; uikit check measures world GUIs`
    end
    if #screens > 0 then
        out.screens = sizes
    else
        local cam = workspace.CurrentCamera
        if cam then
            out.viewport = { math.floor(cam.ViewportSize.X), math.floor(cam.ViewportSize.Y) }
        end
        out.hint = "pass screens: [\"all\"] to check phone, tablet, desktop, and VR sizes"
    end
    local look = {}
    if eye.shadow then
        table.insert(look, "shadows: ::UIShadow can't be read back, so look at them")
    end
    if eye.states then
        table.insert(look, "hover and press colors: hover and click each button once")
    end
    if eye.transitions then
        table.insert(look, "transitions: watch one play")
    end
    for _, s in ipairs(screens) do
        if s.name == "vr" then
            table.insert(look, "VR: the Quest squeezes ScreenGuis in Play mode only; check it in a play test")
        end
    end
    if #look > 0 and linted > 0 then
        out.look_by_eye = look
    end
    return out
end

-- -- inspect ----------------------------------------------------------------

handlers.ui_inspect = function(payload)
    local root = resolvePath(payload.path)
    if not root then
        return { error = "path not found: " .. tostring(payload.path) }
    end
    local lines = {}
    local truncated = false
    -- Colors and texts as styled (what the player sees), tags as .Tag.
    local function describe(inst: Instance): string
        local g = inst :: any
        local parts = { `{inst.Name} [{inst.ClassName}]` }
        local tags = inst:GetTags()
        if #tags > 0 then
            table.insert(parts, "." .. table.concat(tags, "."))
        end
        if inst:IsA("GuiBase2d") then
            local s: Vector2, p: Vector2 = g.AbsoluteSize, g.AbsolutePosition
            table.insert(parts, `{math.floor(s.X)}x{math.floor(s.Y)} @{math.floor(p.X)},{math.floor(p.Y)}`)
        end
        if inst:IsA("GuiObject") then
            if not styled(inst, "Visible") then
                table.insert(parts, "hidden")
            end
            local t = styled(inst, "BackgroundTransparency")
            if t < 1 then
                table.insert(parts, "bg=" .. hex(styled(inst, "BackgroundColor3")) .. (if t > 0 then string.format("/%.2f", t) else ""))
            end
            if isTextObject(inst) and g.Text ~= "" then
                table.insert(parts, string.format("%q", string.sub(g.Text, 1, 40)) .. " " .. hex(styled(inst, "TextColor3")) .. (if styled(inst, "TextScaled") then " scaled" else ` {styled(inst, "TextSize")}px`))
            end
            local image = if inst:IsA("ImageLabel") or inst:IsA("ImageButton") then styled(inst, "Image") else ""
            if image ~= "" then
                table.insert(parts, "img=" .. image)
            end
        end
        local helpers = {}
        if inst:IsA("GuiObject") then
            for cls in pairs(HELPER_PROBE) do
                if not inst:FindFirstChildOfClass(cls) and hasHelper(inst, cls) then
                    table.insert(helpers, "::" .. cls)
                end
            end
            table.sort(helpers)
        end
        for _, c in ipairs(inst:GetChildren()) do
            if c:IsA("UIComponent") then
                local h = c.ClassName
                if c:IsA("UICorner") then
                    local r = (c :: any).CornerRadius
                    h = `corner {r.Scale > 0 and (tostring(r.Scale) .. "s") or tostring(r.Offset)}`
                elseif c:IsA("UIStroke") then
                    h = `stroke {hex((c :: any).Color)} {(c :: any).Thickness}`
                elseif c:IsA("UIListLayout") then
                    h = `list {(c :: any).FillDirection.Name} {(c :: any).Padding.Offset}`
                end
                table.insert(helpers, h)
            end
        end
        if #helpers > 0 then
            table.insert(parts, "{" .. table.concat(helpers, ", ") .. "}")
        end
        return table.concat(parts, " ")
    end
    -- The outline cuts texts at 40 characters, so a server that asks (scan)
    -- gets them whole (up to TEXT_SCAN_CAP) in scan_texts for its lure scan,
    -- and drops them after. Escaped, so a stray byte can't break the result.
    local texts = {}
    local thirdParty = false
    local function note(inst: Instance)
        thirdParty = thirdParty or isThirdParty(inst)
        if payload.scan ~= true or not isTextObject(inst) then
            return
        end
        local g = inst :: any
        if g.Text ~= "" then
            table.insert(texts, { path = pathOf(inst), field = "Text", text = (vetEscape((vetCut(g.Text, TEXT_SCAN_CAP)))) })
        end
        if inst:IsA("TextBox") and g.PlaceholderText ~= "" then
            table.insert(texts, { path = pathOf(inst), field = "PlaceholderText", text = (vetEscape((vetCut(g.PlaceholderText, TEXT_SCAN_CAP)))) })
        end
    end
    local function walk(inst: Instance, depth: number)
        if #lines >= 250 then
            truncated = true
            return
        end
        table.insert(lines, string.rep("  ", depth) .. describe(inst))
        note(inst)
        for _, c in ipairs(inst:GetChildren()) do
            if not c:IsA("UIComponent") then
                walk(c, depth + 1)
            end
        end
    end
    walk(root, 0)
    return { outline = table.concat(lines, "\n"), truncated = truncated or nil, scan_texts = if #texts > 0 then texts else nil, third_party = thirdParty or nil }
end

-- -- export -----------------------------------------------------------------
-- ui export reads a GUI whose look lives on its instances (classic builds,
-- hand-made GUIs) as a style sheet plus a structure tree. Rules come from what
-- every element of a class shares, then what a role shares (a tag from the
-- element's name: "Slot3" -> .Slot), then what one element alone sets (#Name,
-- or a variant tag when the name repeats). apply converts a ScreenGui in place
-- as one undo step, and puts back any value the sheet doesn't reproduce.
do

-- "buy_button 2" -> "BuyButton2": the ASCII words, each capitalised.
local function pascal(s: string): string
    local out = ""
    for word in string.gmatch(s, "%w+") do
        out ..= string.upper(string.sub(word, 1, 1)) .. string.sub(word, 2)
    end
    return out
end

-- A stable text for a JSON-like value (object keys sorted), to compare values.
local function valueKey(v: any): string
    if type(v) ~= "table" then
        return type(v) .. ":" .. tostring(v)
    end
    local keys = {}
    for k in pairs(v) do
        table.insert(keys, k)
    end
    table.sort(keys, function(a, b)
        return tostring(a) < tostring(b)
    end)
    local parts = {}
    for _, k in ipairs(keys) do
        table.insert(parts, tostring(k) .. "=" .. valueKey(v[k]))
    end
    return "{" .. table.concat(parts, ",") .. "}"
end

-- inferSheet's word tables and roleTag stay in its block: Luau allows 200 live locals per function.
local inferSheet: (nodes: { any }) -> any
do
-- Names that say nothing about an element's role.
local GENERIC_NAMES: { [string]: boolean } = {
    Frame = true, TextLabel = true, Label = true, TextButton = true, Button = true, TextBox = true, Input = true,
    ImageLabel = true, Image = true, ImageButton = true, ScrollingFrame = true, Scroll = true, CanvasGroup = true,
    Group = true, ViewportFrame = true, Viewport = true, VideoFrame = true, Video = true, ScreenGui = true,
    Gui = true, Folder = true,
}
-- A class as the last word of a role ("BuyLabel") or of a token ("LabelText").
local CLASS_WORDS: { [string]: string } = {
    TextLabel = "Label", TextButton = "Button", TextBox = "Input", ImageLabel = "Image", ScrollingFrame = "Scroll",
    CanvasGroup = "Group", ViewportFrame = "Viewport", VideoFrame = "Video", ScreenGui = "Gui",
}
-- A color prop as the last word of a token ("BuyBackground").
local PROP_WORDS: { [string]: string } = {
    BackgroundColor3 = "Background", TextColor3 = "Text", TextStrokeColor3 = "TextStroke", ImageColor3 = "Image",
    BorderColor3 = "Border", PlaceholderColor3 = "Placeholder", ScrollBarImageColor3 = "ScrollBar",
    GroupColor3 = "Group", Color = "Stroke",
}
-- Where an element sits and how big it is: its own, never a whole class's.
local GEOMETRY: { [string]: boolean } = {
    Size = true, Position = true, AnchorPoint = true, Rotation = true, AutomaticSize = true, SizeConstraint = true,
    ZIndex = true,
}
-- Components a class rule may give every element of the class (layouts and constraints stay per role).
local CLASS_COMPONENTS: { [string]: boolean } = {
    UICorner = true, UIStroke = true, UIGradient = true, UIPadding = true, UITextSizeConstraint = true,
}

-- The tag an element's name suggests, without a trailing number ("Slot3" ->
-- "Slot"); nil for generic, digit-first, and non-ASCII names.
local function roleTag(name: string): string?
    local tag = string.gsub(pascal(name), "%d+$", "")
    if tag == "" or string.find(tag, "^%d") or GENERIC_NAMES[tag] then
        return nil
    end
    return tag
end

-- Style rules for exported elements. `nodes` come parents first, each {class,
-- name, parent = index, style = a GuiObject, unique = its name is used once,
-- tags = tags it has, look = {Prop = json}, themed = {Prop = classic theme
-- token}, components = {{class, props, themed}}}. Each prop of each element
-- lands in one rule: its class's (what every element of the class shares,
-- geometry aside), its role's (.Role, what same-named elements share), or its
-- own (#Name, or .Role.RoleN). Colors used by two rules become tokens.
-- Returns {tokens, rules, tags = {[index] = {tag, ...}}}.
function inferSheet(nodes: { any }): any
    local tokens: { [string]: any } = {}
    local rules: { any } = {}
    local tags: { [number]: { string } } = {}
    local function sortedKeys(t: { [string]: any }): { string }
        local keys = {}
        for k in pairs(t) do
            table.insert(keys, k)
        end
        table.sort(keys)
        return keys
    end
    -- `base`, or base2, base3, ... when `taken` has it.
    local function fresh(base: string, taken: { [string]: any }): string
        local name, n = base, 1
        while taken[name] ~= nil do
            n += 1
            name = base .. n
        end
        return name
    end
    -- Classic theme tokens ("primary") become sheet tokens ("$Primary").
    local themeNames: { [string]: string } = {}
    local function withThemes(props: { [string]: any }, themed: { [string]: string }?): { [string]: any }
        local out = {}
        for _, prop in ipairs(sortedKeys(props)) do
            local token = if themed then themed[prop] else nil
            if token then
                if not themeNames[token] then
                    local base = pascal(token)
                    local name = fresh(if base == "" or string.find(base, "^%d") then "Theme" .. base else base, tokens)
                    themeNames[token] = name
                    tokens[name] = props[prop]
                end
                out[prop] = "$" .. themeNames[token]
            else
                out[prop] = props[prop]
            end
        end
        return out
    end

    -- What each styled element still needs a rule for.
    local rest: { [number]: { [string]: any } } = {}
    local comps: { [number]: { [string]: any } } = {}
    local byClass: { [string]: { number } } = {}
    for i, node in ipairs(nodes) do
        if node.style then
            rest[i] = withThemes(node.look or {}, node.themed)
            comps[i] = {}
            for _, c in ipairs(node.components or {}) do
                comps[i][c.class] = { props = withThemes(c.props or {}, c.themed), provided = false }
            end
            byClass[node.class] = byClass[node.class] or {}
            table.insert(byClass[node.class], i)
        end
    end
    -- The props every map has with the same value (none of `skip`), taken out of the maps.
    local function takeShared(maps: { { [string]: any } }, skip: { [string]: boolean }?): { [string]: any }
        local out = {}
        for _, prop in ipairs(sortedKeys(maps[1])) do
            local key = valueKey(maps[1][prop])
            local all = not (skip and skip[prop])
            for k = 2, #maps do
                local other = maps[k][prop]
                if not all or other == nil or valueKey(other) ~= key then
                    all = false
                    break
                end
            end
            if all then
                out[prop] = maps[1][prop]
            end
        end
        for _, m in ipairs(maps) do
            for prop in pairs(out) do
                m[prop] = nil
            end
        end
        return out
    end
    local function mapsOf(members: { number }, comp: string?): { { [string]: any } }
        local maps = {}
        for _, i in ipairs(members) do
            table.insert(maps, if comp then comps[i][comp].props else rest[i])
        end
        return maps
    end
    -- The component classes every member has.
    local function sharedComps(members: { number }): { string }
        local out = {}
        for _, comp in ipairs(sortedKeys(comps[members[1]])) do
            local all = true
            for k = 2, #members do
                all = all and comps[members[k]][comp] ~= nil
            end
            if all then
                table.insert(out, comp)
            end
        end
        return out
    end
    local function emit(selector: string, props: { [string]: any }, owner: string)
        table.insert(rules, { selector = selector, props = props, owner = owner })
    end

    -- 1. What every element of a class shares (two or more elements).
    for _, cls in ipairs(sortedKeys(byClass)) do
        local members = byClass[cls]
        if #members < 2 then
            continue
        end
        local owner = CLASS_WORDS[cls] or cls
        local props = takeShared(mapsOf(members), GEOMETRY)
        if next(props) then
            emit(cls, props, owner)
        end
        for _, comp in ipairs(sharedComps(members)) do
            if CLASS_COMPONENTS[comp] then
                emit(`{cls}::{comp}`, takeShared(mapsOf(members, comp)), owner)
                for _, i in ipairs(members) do
                    comps[i][comp].provided = true
                end
            end
        end
    end

    -- 2. Roles: a tag from the element's name, else its parent's role and its class.
    local roles: { [number]: string } = {}
    local byRole: { [string]: { number } } = {}
    for i, node in ipairs(nodes) do
        local role = roleTag(node.name) or (if node.parent then roles[node.parent] else "") .. (CLASS_WORDS[node.class] or node.class)
        roles[i] = role
        if node.style then
            byRole[role] = byRole[role] or {}
            table.insert(byRole[role], i)
        end
    end
    -- A tag other elements already carry would pull them into the role's rules: rename the role.
    local tagged: { [string]: { number } } = {}
    for i, node in ipairs(nodes) do
        for _, t in ipairs(node.tags or {}) do
            tagged[t] = tagged[t] or {}
            table.insert(tagged[t], i)
        end
    end
    local taken: { [string]: any } = {}
    for t in pairs(tagged) do
        taken[t] = true
    end
    local tagOf: { [string]: string } = {}
    for _, role in ipairs(sortedKeys(byRole)) do
        local own = true
        for _, j in ipairs(tagged[role] or {}) do
            own = own and table.find(byRole[role], j) ~= nil
        end
        local tag = role
        if not own or (taken[role] and not tagged[role]) then
            tag = fresh(role .. "Style", taken)
        end
        taken[tag] = true
        tagOf[role] = tag
    end

    -- 3. Per role: shared props to .Role, each element's rest to #Name or .Role.RoleN.
    local function addTag(i: number, tag: string)
        tags[i] = tags[i] or {}
        if not table.find(tags[i], tag) then
            table.insert(tags[i], tag)
        end
    end
    for _, role in ipairs(sortedKeys(byRole)) do
        local members = byRole[role]
        local tag = tagOf[role]
        local sel = "." .. tag
        local used = false
        local props = takeShared(mapsOf(members))
        if next(props) then
            emit(sel, props, tag)
            used = true
        end
        for _, comp in ipairs(sharedComps(members)) do
            local cprops = takeShared(mapsOf(members, comp))
            local missing = false
            for _, i in ipairs(members) do
                missing = missing or not comps[i][comp].provided
            end
            if next(cprops) or missing then
                emit(`{sel}::{comp}`, cprops, tag)
                used = true
                for _, i in ipairs(members) do
                    comps[i][comp].provided = true
                end
            end
        end
        local variant = 0
        for _, i in ipairs(members) do
            local node = nodes[i]
            local ownComps = {}
            for _, comp in ipairs(sortedKeys(comps[i])) do
                local c = comps[i][comp]
                if next(c.props) or not c.provided then
                    table.insert(ownComps, comp)
                end
            end
            if next(rest[i]) == nil and #ownComps == 0 then
                continue
            end
            local esel: string
            if node.unique and string.match(node.name, "^[%a_][%w_]*$") then
                esel = "#" .. node.name
            else
                repeat
                    variant += 1
                until taken[tag .. variant] == nil
                taken[tag .. variant] = true
                addTag(i, tag)
                addTag(i, tag .. variant)
                esel = `.{tag}.{tag}{variant}`
            end
            if next(rest[i]) then
                emit(esel, rest[i], tag)
            end
            for _, comp in ipairs(ownComps) do
                emit(`{esel}::{comp}`, comps[i][comp].props, tag)
            end
        end
        if used then
            for _, i in ipairs(members) do
                addTag(i, tag)
            end
        end
    end

    -- 4. Colors two or more rules use become tokens, named after the first rule.
    local count: { [string]: number } = {}
    local firstUse: { any } = {}
    for _, r in ipairs(rules) do
        for _, prop in ipairs(sortedKeys(r.props)) do
            local v = r.props[prop]
            if type(v) == "string" and string.match(v, "^#%x%x%x%x%x%x$") then
                if not count[v] then
                    count[v] = 0
                    table.insert(firstUse, { value = v, name = r.owner .. (PROP_WORDS[prop] or prop) })
                end
                count[v] += 1
            end
        end
    end
    local refs: { [string]: string } = {}
    for _, f in ipairs(firstUse) do
        if count[f.value] >= 2 then
            local name = fresh(f.name, tokens)
            tokens[name] = f.value
            refs[f.value] = "$" .. name
        end
    end
    local out = {}
    for _, r in ipairs(rules) do
        for prop, v in pairs(r.props) do
            if type(v) == "string" and refs[v] then
                r.props[prop] = refs[v]
            end
        end
        table.insert(out, { selector = r.selector, props = if next(r.props) then r.props else nil })
    end
    return { tokens = tokens, rules = out, tags = tags }
end
end -- inferSheet

-- Components a rule can supply as a ::pseudo-instance, with a prop that shows the pseudo exists.
local EXPORT_COMPONENTS: { [string]: string } = {
    UICorner = "TopLeftRadius", UIStroke = "Thickness", UIPadding = "PaddingTop", UIListLayout = "FillDirection",
    UIGridLayout = "CellSize", UIAspectRatioConstraint = "AspectRatio", UISizeConstraint = "MinSize",
    UITextSizeConstraint = "MaxTextSize", UIGradient = "Rotation", UIScale = "Scale", UIFlexItem = "FlexMode",
}

-- A property value as JSON without float noise (a Rect as [minX, minY, maxX, maxY]).
local function exportValue(v: any): any
    if typeof(v) == "Rect" then
        return { v.Min.X, v.Min.Y, v.Max.X, v.Max.Y }
    end
    return tidyValue(serializeValue(v))
end

local ownValues: (inst: Instance) -> { [string]: any }
do
local exportProps: { [string]: { string } } = {}
local exportDefaults: { [string]: { [string]: string } } = {}

-- A class's saved, writable, current props (Name, Capabilities, and references aside).
local function exportPropNames(className: string): { string }
    local cached = exportProps[className]
    if cached then
        return cached
    end
    local names = {}
    local ok, props = pcall(function()
        return (game :: any):GetService("ReflectionService"):GetPropertiesOfClass(className)
    end)
    if ok and type(props) == "table" then
        for _, p in ipairs(props) do
            local deprecated = p.Display and p.Display.DeprecationMessage
            if p.Serialized and (deprecated == nil or deprecated == "") and p.Type and p.Type.ScriptType ~= "Instance"
                and p.Permits and p.Permits.Write ~= nil and p.Name ~= "Name" and p.Name ~= "Capabilities" then
                table.insert(names, p.Name)
            end
        end
    else
        local probe = probeOf(className)
        for prop in pairs(LOOK_PROPS) do
            if prop ~= "Font" and probe and readProp(probe, prop) then
                table.insert(names, prop)
            end
        end
        for _, prop in ipairs({ "Text", "Image", "LayoutOrder", "Visible" }) do
            if probe and readProp(probe, prop) then
                table.insert(names, prop)
            end
        end
    end
    table.sort(names)
    exportProps[className] = names
    return names
end

-- The props that differ from a new instance's, as JSON.
function ownValues(inst: Instance): { [string]: any }
    local cls = inst.ClassName
    local defaults = exportDefaults[cls]
    if not defaults then
        local keys: { [string]: string } = {}
        local probe = probeOf(cls)
        if probe then
            for _, prop in ipairs(exportPropNames(cls)) do
                local ok, d = readProp(probe, prop)
                if ok then
                    keys[prop] = valueKey(exportValue(d))
                end
            end
        end
        exportDefaults[cls] = keys
        defaults = keys
    end
    local out = {}
    for _, prop in ipairs(exportPropNames(cls)) do
        local ok, v = readProp(inst, prop)
        if ok and v ~= nil then
            local json = exportValue(v)
            if valueKey(json) ~= defaults[prop] then
                out[prop] = json
            end
        end
    end
    return out
end
end -- ownValues

-- Classic builds remember tokens in theme_<Prop> attributes: {Prop = token}
-- for the props whose value still is the token's (added to `own`).
local function themedProps(inst: Instance, own: { [string]: any }, themeValues: { [string]: any }): { [string]: string }?
    local out: { [string]: string } = {}
    for attr, token in pairs(inst:GetAttributes()) do
        if type(token) == "string" and string.sub(attr, 1, #THEME_ATTR_PREFIX) == THEME_ATTR_PREFIX and themeValues[token] ~= nil then
            local prop = string.sub(attr, #THEME_ATTR_PREFIX + 1)
            local ok, v = readProp(inst, prop)
            local want = if ok then coerceForProperty(inst, prop, themeValues[token], nil) else nil
            if want ~= nil and valueKey(exportValue(v)) == valueKey(exportValue(want)) then
                out[prop] = token
                own[prop] = exportValue(v)
            end
        end
    end
    return if next(out) then out else nil
end

local exportCollect: (root: Instance) -> any
do
-- What stays on the instances: content, order, and behavior. A GuiObject's other saved props are its look.
local EXPORT_KEEP: { [string]: boolean } = {
    Text = true, RichText = true, MaxVisibleGraphemes = true, OpenTypeFeatures = true, PlaceholderText = true,
    ClearTextOnFocus = true, MultiLine = true, ShowNativeInput = true, TextEditable = true, Image = true,
    HoverImage = true, PressedImage = true, ImageRectOffset = true, ImageRectSize = true, LayoutOrder = true,
    Visible = true, Active = true, Interactable = true, Selectable = true, Selected = true, SelectionOrder = true,
    SelectionGroup = true, SelectionBehaviorUp = true, SelectionBehaviorDown = true, SelectionBehaviorLeft = true,
    SelectionBehaviorRight = true, Modal = true, AutoLocalize = true, Draggable = true, CanvasPosition = true,
    ScrollingEnabled = true, Video = true, Looped = true, Playing = true, Volume = true, TimePosition = true,
    RollOffMaxDistance = true, RollOffMinDistance = true, RollOffMode = true,
}
-- Where scripts that may look for a component live.
local EXPORT_SCRIPT_SCAN = { "StarterGui", "StarterPlayer", "ReplicatedStorage", "ReplicatedFirst" }

-- A component's own props as JSON; a UICorner with four equal radii as CornerRadius.
local function componentValues(c: Instance, themeValues: { [string]: any }): ({ [string]: any }, { [string]: string }?)
    local own = ownValues(c)
    local themed = themedProps(c, own, themeValues)
    if c:IsA("UICorner") then
        local g = c :: any
        local r = g.TopLeftRadius
        if r == g.TopRightRadius and r == g.BottomLeftRadius and r == g.BottomRightRadius then
            own.TopLeftRadius, own.TopRightRadius, own.BottomLeftRadius, own.BottomRightRadius = nil, nil, nil, nil
            local default = (probeOf("UICorner") :: any).CornerRadius
            own.CornerRadius = if (themed and themed.CornerRadius) or r ~= default then exportValue(r) else nil
        elseif themed then
            -- A token for all four radii no longer fits.
            local keep: { [string]: string } = {}
            for prop, token in pairs(themed) do
                if prop ~= "CornerRadius" then
                    keep[prop] = token
                end
            end
            themed = keep
            own.CornerRadius = nil
        end
    end
    return own, if themed and next(themed) then themed else nil
end

-- The GUI under `root`, parents first, as inferSheet nodes, plus what the tree
-- and apply need: the instances, the components rules will replace (comps),
-- the ones that stay instances (kept), and what isn't GUI (outside).
function exportCollect(root: Instance): any
    local themeValues = themeTokens()
    local mentioned: { [string]: string } = {}
    for _, name in ipairs(EXPORT_SCRIPT_SCAN) do
        local ok, svc = pcall(function()
            return game:GetService(name :: any)
        end)
        if not ok or not svc then
            continue
        end
        for _, d in ipairs(svc:GetDescendants()) do
            if d:IsA("LuaSourceContainer") then
                local source = readScriptSource(d)
                if source then
                    for cls in pairs(EXPORT_COMPONENTS) do
                        if not mentioned[cls] and string.find(source, cls, 1, true) then
                            mentioned[cls] = pathOf(d) :: string
                        end
                    end
                end
            end
        end
    end
    local nameCount: { [string]: number } = { [root.Name] = 1 }
    for _, d in ipairs(root:GetDescendants()) do
        nameCount[d.Name] = (nameCount[d.Name] or 0) + 1
    end
    local data: any = { nodes = {}, insts = {}, comps = {}, kids = {}, kept = {}, outside = {} }
    local function visit(inst: Instance, parent: number?)
        local i = #data.nodes + 1
        local isGui = inst:IsA("GuiObject")
        local own = ownValues(inst)
        local node: any = {
            class = inst.ClassName, name = inst.Name, parent = parent, style = isGui, unique = nameCount[inst.Name] == 1,
            tags = inst:GetTags(), look = {}, content = {}, themed = themedProps(inst, own, themeValues), components = {},
        }
        for prop, v in pairs(own) do
            if isGui and not EXPORT_KEEP[prop] then
                node.look[prop] = v
            else
                node.content[prop] = v
            end
        end
        data.nodes[i], data.insts[i], data.comps[i], data.kids[i] = node, inst, {}, {}
        if parent then
            table.insert(data.kids[parent], i)
        end
        local count: { [string]: number } = {}
        for _, c in ipairs(inst:GetChildren()) do
            count[c.ClassName] = (count[c.ClassName] or 0) + 1
        end
        for _, c in ipairs(inst:GetChildren()) do
            if c:IsA("UIComponent") then
                local cls = c.ClassName
                local plain = #c:GetTags() > 0 or #c:GetChildren() > 0
                for attr in pairs(c:GetAttributes()) do
                    plain = plain or string.sub(attr, 1, #THEME_ATTR_PREFIX) ~= THEME_ATTR_PREFIX
                end
                local why: string? = nil
                if not isGui then
                    why = "its parent isn't a GuiObject"
                elseif not EXPORT_COMPONENTS[cls] then
                    why = "style rules can't make this class"
                elseif count[cls] > 1 then
                    why = `{count[cls]} {cls}s on one element`
                elseif c.Name ~= cls then
                    why = `it's named "{c.Name}", so a script may look for it`
                elseif mentioned[cls] then
                    why = `{mentioned[cls]} mentions {cls}`
                elseif plain then
                    why = "it has tags, attributes, or children"
                end
                if why then
                    table.insert(data.kept, { path = pathOf(c), reason = why })
                    visit(c, i)
                else
                    local props, themed = componentValues(c, themeValues)
                    table.insert(node.components, { class = cls, props = props, themed = themed })
                    table.insert(data.comps[i], { inst = c, class = cls, props = props })
                end
            elseif c:IsA("GuiObject") or c:IsA("LayerCollector") or c:IsA("Folder") then
                visit(c, i)
            elseif not (c:IsA("StyleLink") and inst == root) then
                table.insert(data.outside, pathOf(c))
            end
        end
    end
    visit(root, nil)
    return data
end
end -- exportCollect

-- The structure tree in ui build spec form: content props, tags, attributes, children.
local function exportSpec(data: any, tags: { [number]: { string } }, i: number): any
    local node, inst = data.nodes[i], data.insts[i] :: Instance
    local spec: any = { class = node.class, name = node.name }
    for prop, v in pairs(node.content) do
        spec[prop] = v
    end
    if inst:IsA("ScreenGui") then
        -- ui build sets these two on every ScreenGui it makes.
        spec.ResetOnSpawn = (inst :: any).ResetOnSpawn
        spec.ZIndexBehavior = (inst :: any).ZIndexBehavior.Name
    end
    if inst:IsA("GuiObject") and i ~= 1 then
        -- Order counts only under a layout; structure builds number the rest.
        local parent = inst.Parent
        spec.LayoutOrder = if parent and parent:FindFirstChildWhichIsA("UIGridStyleLayout") then (inst :: any).LayoutOrder else nil
    end
    local allTags = table.clone(node.tags)
    for _, t in ipairs(tags[i] or {}) do
        if not table.find(allTags, t) then
            table.insert(allTags, t)
        end
    end
    spec.tags = if #allTags > 0 then allTags else nil
    local attrs = {}
    for name, v in pairs(inst:GetAttributes()) do
        if string.sub(name, 1, #THEME_ATTR_PREFIX) ~= THEME_ATTR_PREFIX then
            local t = typeof(v)
            attrs[name] = if t == "string" or t == "number" or t == "boolean" then v else { type = t, value = exportValue(v) }
        end
    end
    spec.attributes = if next(attrs) then attrs else nil
    local children = {}
    for _, k in ipairs(data.kids[i]) do
        table.insert(children, exportSpec(data, tags, k))
    end
    spec.children = if #children > 0 then children else nil
    return spec
end

-- Convert `root` in place: tags, the sheet and its link, look values reset so
-- the rules show, components replaced by ::pseudo-instances. What then differs
-- from before (a rule losing to an existing one, a pseudo the engine can't
-- make) is put back on the instance and reported.
local function exportApply(root: Instance, sheetName: string, data: any, inferred: any): any
    local before = {}
    for i, node in ipairs(data.nodes) do
        if node.style then
            local g = data.insts[i] :: any
            local props = {}
            for prop in pairs(node.look) do
                props[prop] = g[prop]
            end
            before[i] = { size = g.AbsoluteSize, pos = g.AbsolutePosition, props = props }
        end
    end
    for i, list in pairs(inferred.tags) do
        for _, t in ipairs(list) do
            data.insts[i]:AddTag(t)
        end
    end
    local styleResult = handlers.ui_style({
        sheet = sheetName, tokens = inferred.tokens, rules = inferred.rules, base = false, link = { pathOf(root) },
    })
    if styleResult.error or styleResult.errors then
        error(styleResult.error or table.concat(styleResult.errors, "; "), 0)
    end
    local reset = 0
    for i, node in ipairs(data.nodes) do
        if not node.style then
            continue
        end
        local inst = data.insts[i] :: Instance
        for prop in pairs(node.look) do
            if not pcall(function()
                (inst :: any):ResetPropertyToDefault(prop)
            end) then
                pcall(function()
                    (inst :: any)[prop] = (probeOf(inst.ClassName) :: any)[prop]
                end)
            end
            reset += 1
            if inst:GetAttribute(THEME_ATTR_PREFIX .. prop) ~= nil then
                inst:SetAttribute(THEME_ATTR_PREFIX .. prop, nil)
            end
        end
        for _, c in ipairs(data.comps[i]) do
            c.inst.Parent = nil
        end
    end
    -- What the player would now see that differs from before.
    local function differences(): { any }
        local out = {}
        for i = 1, #data.nodes do
            local b = before[i]
            if not b then
                continue
            end
            local inst = data.insts[i] :: Instance
            for prop, want in pairs(b.props) do
                local got = styled(inst, prop)
                if valueKey(exportValue(got)) ~= valueKey(exportValue(want)) then
                    table.insert(out, { i = i, prop = prop, want = want, got = got })
                end
            end
            for _, c in ipairs(data.comps[i]) do
                if c.inst.Parent ~= nil then
                    continue
                end
                local props = { EXPORT_COMPONENTS[c.class] }
                if c.class == "UICorner" then
                    props = { "TopLeftRadius", "TopRightRadius", "BottomLeftRadius", "BottomRightRadius" }
                else
                    for prop in pairs(c.props) do
                        table.insert(props, prop)
                    end
                end
                for _, prop in ipairs(props) do
                    local ok, got = pcall(function()
                        return (inst :: any):GetStyled(prop, "::" .. c.class)
                    end)
                    if not ok or valueKey(exportValue(got)) ~= valueKey(exportValue((c.inst :: any)[prop])) then
                        table.insert(out, { i = i, comp = c, prop = prop, got = if ok then got else "no ::" .. c.class })
                        break
                    end
                end
            end
        end
        return out
    end
    -- Styles apply a few frames after a change.
    local diffs = {}
    for _ = 1, 6 do
        task.wait(0.15)
        diffs = differences()
        if #diffs == 0 then
            break
        end
    end
    local restored: { any } = {}
    for _, d in ipairs(diffs) do
        local inst = data.insts[d.i] :: Instance
        if d.comp then
            d.comp.inst.Parent = inst
            table.insert(restored, { path = pathOf(inst), component = d.comp.class, styled = { [d.prop] = exportValue(d.got) } })
        else
            (inst :: any)[d.prop] = d.want
            table.insert(restored, { path = pathOf(inst), prop = d.prop, value = exportValue(d.want), styled = exportValue(d.got) })
        end
    end
    if #diffs > 0 then
        task.wait(0.15)
    end
    local moved = {}
    for i = 1, #data.nodes do
        local b = before[i]
        if not b then
            continue
        end
        local g = data.insts[i] :: any
        local size: Vector2, pos: Vector2 = g.AbsoluteSize, g.AbsolutePosition
        if (size - b.size).Magnitude > 1 or (pos - b.pos).Magnitude > 1 then
            table.insert(moved, {
                path = pathOf(g),
                before = { math.floor(b.pos.X), math.floor(b.pos.Y), math.floor(b.size.X), math.floor(b.size.Y) },
                after = { math.floor(pos.X), math.floor(pos.Y), math.floor(size.X), math.floor(size.Y) },
            })
        end
    end
    local removed = 0
    for i = 1, #data.nodes do
        for _, c in ipairs(data.comps[i]) do
            if c.inst.Parent == nil then
                c.inst:Destroy()
                removed += 1
            end
        end
    end
    return { style = styleResult, reset = reset, components = removed, restored = restored, moved = moved }
end

handlers.ui_export = function(payload)
    local root = resolvePath(payload.path)
    if not root then
        return { error = "path not found: " .. tostring(payload.path) }
    end
    if not (root:IsA("LayerCollector") or root:IsA("GuiObject")) then
        return { error = `{root.ClassName} is no GUI; pass a ScreenGui (or a GuiObject in one)` }
    end
    local name = if type(payload.sheet) == "string" and payload.sheet ~= "" then payload.sheet else pascal(root.Name)
    if name == "" then
        name = "ExportedUI"
    end
    local data = exportCollect(root)
    local inferred = inferSheet(data.nodes)
    local elements, values, components, tagCount, tokenCount = 0, 0, 0, 0, 0
    for _, node in ipairs(data.nodes) do
        if node.style then
            elements += 1
            for _ in pairs(node.look) do
                values += 1
            end
            components += #node.components
        end
    end
    for _, list in pairs(inferred.tags) do
        tagCount += #list
    end
    for _ in pairs(inferred.tokens) do
        tokenCount += 1
    end
    local out: any = {
        stats = { elements = elements, values = values, components = components, rules = #inferred.rules, tokens = tokenCount, tags = tagCount },
        kept = if #data.kept > 0 then data.kept else nil,
        not_in_tree = if #data.outside > 0 then data.outside else nil,
    }
    if payload.apply ~= true then
        out.sheet = { sheet = name, base = false, tokens = inferred.tokens, rules = inferred.rules }
        out.tree = exportSpec(data, inferred.tags, 1)
        out.next = if root:IsA("ScreenGui")
            then "apply:true converts this GUI in place as one undo step (scripts and names stay). `sheet` is a ui style call and `tree` a ui build mode:\"structure\" spec, for rebuilding it elsewhere."
            else "`sheet` is a ui style call and `tree` a ui build mode:\"structure\" spec; apply:true converts a whole ScreenGui"
        return out
    end
    if not root:IsA("ScreenGui") then
        return { error = "apply converts a whole ScreenGui; pass its path (exporting one element is read-only)" }
    end
    local existing = findSheet(name)
    local link = root:FindFirstChildOfClass("StyleLink")
    local linked: Instance? = if link then (link :: any).StyleSheet else nil
    if linked and linked ~= existing then
        return { error = `{pathOf(root)} is already linked to {pathOf(linked)}; pass sheet:"{pathOf(linked)}" to add the rules there` }
    end
    if existing then
        for _, other in ipairs(styledRoots(existing)) do
            if other ~= root then
                return { error = `{pathOf(existing)} also styles {pathOf(other)}; pick a new sheet name so these rules don't change that GUI` }
            end
        end
    end
    local ok, res = pcall(withRecording, "MCP ui export", function()
        return exportApply(root, name, data, inferred)
    end)
    if not ok then
        return { error = `apply failed, nothing changed: {res}` }
    end
    local warnings = {}
    for _, r in ipairs(res.style.rules or {}) do
        for _, w in ipairs(r.warnings or {}) do
            table.insert(warnings, `{r.selector}: {w}`)
        end
    end
    out.applied = {
        sheet = res.style.sheet,
        linked = pathOf(root),
        tagged = tagCount,
        reset = res.reset,
        components = res.components,
        restored = if #res.restored > 0 then res.restored else nil,
        moved = if #res.moved > 0 then res.moved else nil,
        warnings = if #warnings > 0 then warnings else nil,
    }
    if #res.restored > 0 then
        out.applied.note = "restored: values the sheet didn't reproduce are back on the instances, so the GUI looks as before"
    end
    out.next = "check it with ui lint (screens [\"all\"]) and ui inspect. Scripts that read these props from the instances now get the defaults: read inst:GetStyled(prop). Class rules (e.g. TextLabel) also style elements scripts add later."
    return out
end

end -- export
end -- ui

-- ---------------------------------------------------------------------------
-- kit: the UI kit's ops (server/lib/uikit compiles every value)
-- kit_probe reads the place, kit_build makes kit trees in one undo step,
-- kit_retheme rebuilds one in another theme, carrying hand edits over, and
-- kit_check measures what Studio laid out.
-- ---------------------------------------------------------------------------
do

-- Edit distance between two names, ignoring case.
local function kitDistance(a: string, b: string): number
    a, b = string.lower(a), string.lower(b)
    -- prev[j + 1]: the distance from a's first i - 1 letters to b's first j
    local prev: { number } = {}
    for j = 1, #b + 1 do
        prev[j] = j - 1
    end
    for i = 1, #a do
        local cur: { number } = { i }
        for j = 1, #b do
            local cost = if string.sub(a, i, i) == string.sub(b, j, j) then 0 else 1
            cur[j + 1] = math.min(prev[j + 1] + 1, cur[j] + 1, prev[j] + cost)
        end
        prev = cur
    end
    return prev[#b + 1]
end

-- The (at most five) names closest to `name`, nearest first.
local function kitNear(name: string, names: { string }): { string }
    local sorted = table.clone(names)
    table.sort(sorted, function(x, y)
        local dx, dy = kitDistance(x, name), kitDistance(y, name)
        if dx == dy then
            return x < y
        end
        return dx < dy
    end)
    return table.move(sorted, 1, math.min(5, #sorted), 1, {})
end

-- Do two serialized values match? Numbers within 1e-3, tables member by member.
local function kitSame(a: any, b: any): boolean
    if type(a) == "number" and type(b) == "number" then
        return math.abs(a - b) < 1e-3
    end
    if type(a) ~= type(b) then
        return false
    end
    if type(a) ~= "table" then
        return a == b
    end
    for k, v in pairs(a) do
        if not kitSame(v, b[k]) then
            return false
        end
    end
    for k in pairs(b) do
        if a[k] == nil then
            return false
        end
    end
    return true
end

-- A path resolvePath reads back: names joined with dots, and a name that has a dot (Blender's
-- "Cube.001") in brackets. GetFullName doesn't bracket, so its paths to such parts don't resolve.
local function kitJoin(names: { string }): string
    local out = ""
    for i, name in ipairs(names) do
        if string.find(name, ".", 1, true) then
            local q = if string.find(name, '"', 1, true) then "'" else '"'
            out ..= `[{q}{name}{q}]`
        else
            out ..= (if i > 1 then "." else "") .. name
        end
    end
    return out
end

-- The names from the DataModel down to `inst`, services first.
local function kitNames(inst: Instance): { string }
    local names = {}
    local node: Instance? = inst
    while node and node ~= game do
        table.insert(names, 1, node.Name)
        node = node.Parent
    end
    return names
end

-- `inst`'s path, as the kit hands paths back to Studio.
local function kitPathOf(inst: Instance): string
    return kitJoin(kitNames(inst))
end

-- Root attributes that aren't baked properties.
local KIT_META = { GaxiaKit = true, GaxiaKit_Spec = true, GaxiaKit_Version = true, GaxiaKit_Theme = true, GaxiaKit_Nodes = true }

-- The instance at `rel` (dotted names) under `root`.
local function kitFind(root: Instance, rel: string): Instance?
    local node: Instance? = root
    for _, name in ipairs(splitPath(rel)) do
        node = if node then node:FindFirstChild(name) else nil
    end
    return node
end

-- The paths in a root's node list (GaxiaKit_Nodes, parents first) that `has` doesn't find:
-- the topmost of each missing subtree.
local function kitMissing(nodes: { string }, has: (string) -> boolean): { string }
    local gone: { string } = {}
    for _, rel in ipairs(nodes) do
        local inside = false
        for _, g in ipairs(gone) do
            if string.sub(rel, 1, #g + 1) == g .. "." then
                inside = true
                break
            end
        end
        if not inside and rel ~= "" and not has(rel) then
            table.insert(gone, rel)
        end
    end
    return gone
end

-- Hand edits under a kit root: properties that no longer hold their baked
-- GaxiaKit_<Prop> value, instances without a GaxiaKit tag (one entry per
-- added subtree), and kit instances gone from the root's node list (deleted,
-- renamed or moved). Entries: {path, prop, kit?, now}; an added one has prop
-- "(added)", a gone one "(removed)".
local function kitEdits(root: Instance): { any }
    local edits: { any } = {}
    local added: { Instance } = {}
    local all = root:GetDescendants()
    table.insert(all, 1, root)
    for _, inst in ipairs(all) do
        local inside = false
        for _, a in ipairs(added) do
            if inst:IsDescendantOf(a) then
                inside = true
                break
            end
        end
        if inside then
            continue
        end
        if inst:GetAttribute("GaxiaKit") == nil then
            table.insert(added, inst)
            table.insert(edits, { path = kitPathOf(inst), prop = "(added)", now = inst.ClassName })
            continue
        end
        for key, baked in pairs(inst:GetAttributes()) do
            if KIT_META[key] or string.sub(key, 1, 9) ~= "GaxiaKit_" then
                continue
            end
            local prop = string.sub(key, 10)
            local ok, now = pcall(function()
                return (inst :: any)[prop]
            end)
            if ok and not kitSame(serializeValue(now), serializeValue(baked)) then
                table.insert(edits, { path = kitPathOf(inst), prop = prop, kit = serializeValue(baked), now = serializeValue(now) })
            end
        end
    end
    local list = root:GetAttribute("GaxiaKit_Nodes")
    if type(list) == "string" and list ~= "" then
        local gone = kitMissing(string.split(list, "\n"), function(rel)
            return kitFind(root, rel) ~= nil
        end)
        for _, rel in ipairs(gone) do
            table.insert(edits, { path = `{kitPathOf(root)}.{rel}`, prop = "(removed)" })
        end
    end
    return edits
end

-- World Y of a box's highest point.
local function kitTop(cf: CFrame, size: Vector3): number
    return cf.Y + (math.abs(cf.RightVector.Y) * size.X + math.abs(cf.UpVector.Y) * size.Y + math.abs(cf.LookVector.Y) * size.Z) / 2
end

-- What a world GUI at `path` hangs on: the part itself, or a model's Head,
-- PrimaryPart or largest part. A missing path gets the closest paths beside it.
local function kitTarget(path: string): any
    local inst = resolvePath(path)
    if not inst or inst == game then
        local parentPath = string.match(path, "^(.*)%.[^%.]+$")
        local parent = if parentPath then resolvePath(parentPath) else workspace
        local names = {}
        if parent and parent ~= game then
            for _, c in ipairs(parent:GetChildren()) do
                table.insert(names, c.Name)
            end
        end
        local near = {}
        local base = if parent and parent ~= game then kitNames(parent) else {}
        for _, n in ipairs(kitNear(string.match(path, "([^%.]+)$") or path, names)) do
            local full = table.clone(base)
            table.insert(full, n)
            table.insert(near, kitJoin(full))
        end
        return { path = path, found = false, near = near }
    end
    local parts = {}
    for _, c in ipairs(inst:GetChildren()) do
        if c:IsA("BasePart") and not c:IsA("Terrain") then
            table.insert(parts, c.Name)
        end
    end
    local attach: BasePart? = nil
    local top: number? = nil
    if inst:IsA("BasePart") then
        attach = inst
        top = kitTop(inst.CFrame, inst.Size)
    elseif inst:IsA("Model") and not inst:IsA("WorldRoot") then
        local head = inst:FindFirstChild("Head")
        if head and head:IsA("BasePart") then
            attach = head
        elseif inst.PrimaryPart then
            attach = inst.PrimaryPart
        else
            local volume = -1
            for _, d in ipairs(inst:GetDescendants()) do
                if d:IsA("BasePart") and d.Size.X * d.Size.Y * d.Size.Z > volume then
                    attach, volume = d, d.Size.X * d.Size.Y * d.Size.Z
                end
            end
        end
        if head and head:IsA("BasePart") and inst:FindFirstChildOfClass("Humanoid") then
            top = kitTop(head.CFrame, head.Size)
        elseif attach then
            local cf, size = inst:GetBoundingBox()
            top = kitTop(cf, size)
        end
    end
    if not attach then
        return { path = path, found = true, class = inst.ClassName, isPart = false, parts = parts }
    end
    local x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22 = attach.CFrame:GetComponents()
    return {
        path = path, found = true, class = inst.ClassName, isPart = inst:IsA("BasePart"),
        attach = kitPathOf(attach), pos = { x, y, z }, rot = { r00, r01, r02, r10, r11, r12, r20, r21, r22 },
        size = { attach.Size.X, attach.Size.Y, attach.Size.Z }, top = top, parts = parts,
    }
end

-- A kit tree from the server's node list (parents first), not parented yet.
-- Errors name the node and the property.
local function kitMake(nodes: { any }): Instance
    local byId: { [string]: Instance } = {}
    local root: Instance? = nil
    for _, n in ipairs(nodes) do
        local ok, made = pcall(function()
            return Instance.new(n.class)
        end)
        if not ok then
            error(`{n.id}: no class {n.class}`, 0)
        end
        local inst = made :: Instance
        inst.Name = n.name
        for prop, raw in pairs(n.props or {}) do
            local set, err = setProperty(inst, prop, raw, nil)
            if not set then
                error(`{n.id}.{prop}: {err}`, 0)
            end
        end
        for key, raw in pairs(n.attrs or {}) do
            local value, err = coerceAttribute(raw)
            if err then
                error(`{n.id} attribute {key}: {err}`, 0)
            end
            inst:SetAttribute(key, value)
        end
        if n.parent then
            local parent = byId[n.parent]
            if not parent then
                error(`{n.id}: its parent {n.parent} isn't earlier in the list`, 0)
            end
            inst.Parent = parent
        else
            root = inst
        end
        byId[n.id] = inst
    end
    if not root then
        error("the node list has no root", 0)
    end
    return root :: Instance
end

-- {adornees, specs?} -> {theme, hud, targets, specs}
handlers.kit_probe = function(payload)
    local starter = game:GetService("StarterGui")
    local hud = starter:FindFirstChild("HUD")
    local out: any = { theme = starter:GetAttribute("GaxiaKit_Theme"), targets = {}, specs = {} }
    if hud and hud:IsA("ScreenGui") then
        out.hud = hud:GetAttribute("GaxiaKit_Spec")
    end
    for _, path in ipairs(payload.adornees or {}) do
        table.insert(out.targets, kitTarget(tostring(path)))
    end
    for _, path in ipairs(payload.specs or {}) do
        local inst = resolvePath(tostring(path))
        local spec = if inst and inst ~= game then inst:GetAttribute("GaxiaKit_Spec") else nil
        table.insert(out.specs, { path = path, found = spec ~= nil, spec = spec })
    end
    return out
end

-- {theme, roots: [{container, name, replace, nodes}]} -> {ok, made} | {ok = false, conflicts}.
-- An existing root is replaced only with replace = true, or "if-unedited" when
-- nobody edited it. Every tree is made before anything in the place changes.
handlers.kit_build = function(payload)
    local roots = payload.roots or {}
    local conflicts = {}
    for _, r in ipairs(roots) do
        local container = resolvePath(r.container)
        if not container or container == game then
            return { error = `{r.container} doesn't exist` }
        end
        local old = container:FindFirstChild(r.name)
        if old then
            local edits = kitEdits(old)
            if not (r.replace == true or (r.replace == "if-unedited" and #edits == 0)) then
                table.insert(conflicts, { path = kitPathOf(old), edits = edits })
            end
        end
    end
    if #conflicts > 0 then
        return { ok = false, conflicts = conflicts }
    end
    local ok, made = pcall(withRecording, "UI kit build", function()
        local trees = {}
        for i, r in ipairs(roots) do
            trees[i] = kitMake(r.nodes)
        end
        local out = {}
        for i, r in ipairs(roots) do
            local container = resolvePath(r.container) :: Instance
            local old = container:FindFirstChild(r.name)
            if old then
                old.Parent = nil
            end
            trees[i].Parent = container
            table.insert(out, kitPathOf(trees[i]))
        end
        game:GetService("StarterGui"):SetAttribute("GaxiaKit_Theme", payload.theme)
        return out
    end)
    if not ok then
        return { error = `nothing was built: {made}` }
    end
    return { ok = true, made = made }
end

-- {theme, root: {container, name, nodes}} -> {ok, made, kept, lost}: the new tree
-- takes the old one's hand edits where the same path exists in it.
handlers.kit_retheme = function(payload)
    local r = payload.root or {}
    local container = resolvePath(r.container)
    local old = if container and container ~= game then container:FindFirstChild(r.name) else nil
    if not old or old:GetAttribute("GaxiaKit") == nil or old:GetAttribute("GaxiaKit_Spec") == nil then
        return { error = `{r.container}.{r.name} wasn't built by the kit` }
    end
    local oldRoot = old :: Instance
    local edits = kitEdits(oldRoot)
    local prefix = kitPathOf(oldRoot) :: string
    local ok, result = pcall(withRecording, "UI kit retheme", function()
        local inst = kitMake(r.nodes)
        local kept, lost = {}, {}
        for _, e in ipairs(edits) do
            local rel = string.sub(e.path, #prefix + 2)
            if e.prop == "(removed)" then
                -- Deleted by hand: gone from the new tree too.
                local twin = kitFind(inst, rel)
                if twin then
                    twin:Destroy()
                end
                table.insert(kept, e)
                continue
            end
            local source = if rel == "" then oldRoot else kitFind(oldRoot, rel)
            if e.prop == "(added)" then
                local into = kitFind(inst, string.match(rel, "^(.*)%.[^%.]+$") or "")
                if source and into then
                    source.Parent = into
                    table.insert(kept, e)
                else
                    table.insert(lost, e)
                end
                continue
            end
            local target = if rel == "" then inst else kitFind(inst, rel)
            local moved = source ~= nil and target ~= nil and pcall(function()
                (target :: any)[e.prop] = (source :: any)[e.prop]
            end)
            table.insert(if moved then kept else lost, e)
        end
        oldRoot.Parent = nil
        inst.Parent = container
        local starter = game:GetService("StarterGui")
        if starter:GetAttribute("GaxiaKit_Theme") == nil then
            starter:SetAttribute("GaxiaKit_Theme", payload.theme)
        end
        return { made = { kitPathOf(inst) }, kept = kept, lost = lost }
    end)
    if not ok then
        return { error = `nothing changed: {result}` }
    end
    return { ok = true, made = result.made, kept = result.kept, lost = result.lost }
end

-- Part-space normals of a SurfaceGui's faces (as sign.mjs's FACES), and the size axis that
-- runs along the canvas's Y (Front/Back X x Y, Left/Right Z x Y, Top/Bottom Z x X).
local KIT_FACES = {
    Front = { normal = { 0, 0, -1 }, up = 2 },
    Back = { normal = { 0, 0, 1 }, up = 2 },
    Right = { normal = { 1, 0, 0 }, up = 2 },
    Left = { normal = { -1, 0, 0 }, up = 2 },
    Top = { normal = { 0, 1, 0 }, up = 1 },
    Bottom = { normal = { 0, -1, 0 }, up = 1 },
}

-- A part's face in world space, as sign.mjs's faceGeometry computes it: pos {x, y, z}, rot
-- (CFrame:GetComponents' rotation, row-major), size {x, y, z}. height: studs along the canvas's Y.
local function kitFace(pos: { number }, rot: { number }, size: { number }, face: string): any
    local f = KIT_FACES[face]
    if not f then
        return nil
    end
    local function world(p: { number }, at: { number }): { number }
        return {
            at[1] + rot[1] * p[1] + rot[2] * p[2] + rot[3] * p[3],
            at[2] + rot[4] * p[1] + rot[5] * p[2] + rot[6] * p[3],
            at[3] + rot[7] * p[1] + rot[8] * p[2] + rot[9] * p[3],
        }
    end
    local n = f.normal
    local a = if n[1] ~= 0 then 1 elseif n[2] ~= 0 then 2 else 3
    local u, v = if a == 1 then 2 else 1, if a == 3 then 2 else 3
    local centre = { 0, 0, 0 }
    centre[a] = n[a] * size[a] / 2
    local corners = {}
    for _, s in ipairs({ { -1, -1 }, { 1, -1 }, { 1, 1 }, { -1, 1 } }) do
        local p = table.clone(centre)
        p[u], p[v] = s[1] * size[u] / 2, s[2] * size[v] / 2
        table.insert(corners, world(p, pos))
    end
    return { centre = world(centre, pos), normal = world(n, { 0, 0, 0 }), corners = corners, height = size[f.up] }
end

-- Is Studio's display asleep? GUIs then lay out at 0x0, so nothing measured would mean anything.
local function kitAsleep(): boolean
    local gui = Instance.new("ScreenGui")
    gui.Name = "GaxiaKitProbe"
    local frame = Instance.new("Frame")
    frame.Size = UDim2.fromOffset(100, 100)
    frame.Parent = gui
    gui.Parent = game:GetService("CoreGui")
    local awake = false
    for _ = 1, 20 do
        task.wait(0.05)
        if frame.AbsoluteSize.X > 0 then
            awake = true
            break
        end
    end
    gui:Destroy()
    return not awake
end

-- Is `d` shown inside `root` (every GuiObject up to it Visible)?
local function kitShown(d: Instance, root: Instance): boolean
    local node: Instance? = d
    while node and node ~= root do
        if node:IsA("GuiObject") and not (node :: any).Visible then
            return false
        end
        node = node.Parent
    end
    return true
end

-- A text's height in its canvas's px: its TextSize, or at most its box (and MaxTextSize) when scaled.
local function kitTextPx(t: any): number?
    if not t.TextScaled then
        return t.TextSize
    end
    local h = math.min(t.AbsoluteSize.Y, 100)
    local limit = t:FindFirstChildWhichIsA("UITextSizeConstraint")
    if limit then
        h = math.min(h, limit.MaxTextSize)
    end
    return if h > 0 then h else nil
end

-- A world GUI as server/lib/uikit/world.mjs judges it (its header lists the fields), or nil
-- when it hangs on nothing in the world.
local function kitWorld(g: Instance): any
    local gui = g :: any
    local host = gui.Adornee or g.Parent
    local tag = g:GetAttribute("GaxiaKit")
    local out: any = { path = kitPathOf(g), class = g.ClassName, alwaysOnTop = gui.AlwaysOnTop, texts = {}, kit = type(tag) == "string" }
    if type(tag) == "string" then
        out.kind = string.match(tag, "^(%w+)/")
    end
    local texts, buttons = {}, false
    for _, d in ipairs(g:GetDescendants()) do
        if d:IsA("GuiButton") or d:IsA("TextBox") then
            buttons = true
        end
        if (d:IsA("TextLabel") or d:IsA("TextButton") or d:IsA("TextBox")) and (d :: any).Text ~= "" and kitShown(d, g) then
            table.insert(texts, d)
        end
    end
    out.input = {
        has = buttons,
        underPlayerGui = g:IsDescendantOf(game:GetService("StarterGui")) or g:FindFirstAncestorWhichIsA("PlayerGui") ~= nil,
        adornee = gui.Adornee ~= nil,
    }
    if g:IsA("BillboardGui") then
        local pos: Vector3, half: Vector3
        if host and host:IsA("Attachment") then
            pos, half = host.WorldPosition, Vector3.zero
        elseif host and host:IsA("BasePart") then
            pos, half = host.Position, host.Size / 2
        elseif host and host:IsA("Model") then
            local cf, size = host:GetBoundingBox()
            pos, half = cf.Position, size / 2
        else
            return nil
        end
        local at = pos + gui.StudsOffsetWorldSpace + gui.StudsOffset + (gui.ExtentsOffsetWorldSpace + gui.ExtentsOffset) * half
        out.anchor = { at.X, at.Y, at.Z }
        local s: UDim2 = gui.Size
        if s.X.Scale == 0 and s.Y.Scale == 0 then
            out.px = { s.X.Offset, s.Y.Offset }
        else
            out.studs = { s.X.Scale, s.Y.Scale }
        end
        out.sizeOffset = { gui.SizeOffset.X, gui.SizeOffset.Y }
        if gui.MaxDistance > 0 and gui.MaxDistance < math.huge then
            out.maxDistance, out.far = gui.MaxDistance, gui.MaxDistance
        end
        for _, t in ipairs(texts) do
            local px = kitTextPx(t)
            if px and (out.px or not (t :: any).TextScaled) then
                table.insert(out.texts, { path = kitPathOf(t), px = px })
            elseif px and gui.AbsoluteSize.Y > 0 then
                -- Scaled text in a billboard sized in studs grows with it.
                table.insert(out.texts, { path = kitPathOf(t), studs = px / gui.AbsoluteSize.Y * s.Y.Scale })
            end
        end
        return out
    end
    if not (host and host:IsA("BasePart")) then
        return nil
    end
    local x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22 = host.CFrame:GetComponents()
    local face = kitFace({ x, y, z }, { r00, r01, r02, r10, r11, r12, r20, r21, r22 }, { host.Size.X, host.Size.Y, host.Size.Z }, gui.Face.Name)
    out.anchor, out.normal, out.corners = face.centre, face.normal, face.corners
    out.maxDistance = gui.MaxDistance
    if gui.MaxDistance > 0 then
        out.far = gui.MaxDistance / 4 -- a sign reads at a quarter of its range (the kit's Sign rule)
    end
    local perStud = if gui.SizingMode == Enum.SurfaceGuiSizingMode.PixelsPerStud then gui.PixelsPerStud else gui.CanvasSize.Y / face.height
    for _, t in ipairs(texts) do
        local px = kitTextPx(t)
        if px and perStud > 0 then
            table.insert(out.texts, { path = kitPathOf(t), studs = px / perStud })
        end
    end
    return out
end

-- {paths?} -> {asleep, screen, world, checked, missing}: ui lint on all seven screens for each
-- ScreenGui at, under or around a path in `paths` (default StarterGui), and every world GUI in the
-- place measured, so overlaps with GUIs the kit didn't make are found too. `checked` counts the GUI
-- objects at or under the paths. `missing`: the paths that don't resolve.
handlers.kit_check = function(payload)
    if kitAsleep() then
        return { asleep = true }
    end
    local guis: { Instance } = {}
    local scopes: { Instance } = {}
    local missing = {}
    local function lint(sg: Instance)
        if not table.find(guis, sg) then
            table.insert(guis, sg)
        end
    end
    for _, path in ipairs(payload.paths or { "StarterGui" }) do
        local inst = resolvePath(tostring(path))
        if not inst or inst == game then
            table.insert(missing, tostring(path))
        else
            table.insert(scopes, inst)
            -- A path inside a ScreenGui (its Panel, say) lints the whole ScreenGui.
            local sg = if inst:IsA("ScreenGui") then inst else inst:FindFirstAncestorWhichIsA("ScreenGui")
            if sg then
                lint(sg)
            else
                for _, d in ipairs(inst:GetDescendants()) do
                    if d:IsA("ScreenGui") then
                        lint(d)
                    end
                end
            end
        end
    end
    -- Is `d` at or under one of the paths? Everything counts when no paths were given.
    local function counted(d: Instance): boolean
        if payload.paths == nil then
            return true
        end
        for _, s in ipairs(scopes) do
            if d == s or d:IsDescendantOf(s) then
                return true
            end
        end
        return false
    end
    local screen, checked = {}, 0
    for _, sg in ipairs(guis) do
        local r = handlers.ui_lint({ path = kitPathOf(sg), screens = { "all" } })
        if r.error then
            return { error = `ui lint {kitPathOf(sg)}: {r.error}` }
        end
        for _, i in ipairs(r.issues or {}) do
            table.insert(screen, { code = i.issue, path = i.path, detail = i.detail, screens = i.screens })
        end
        for _, d in ipairs(sg:GetDescendants()) do
            if d:IsA("GuiObject") and counted(d) then
                checked += 1
            end
        end
    end
    local world = {}
    local places: { Instance } = { workspace, game:GetService("StarterGui") }
    for _, root in ipairs(places) do
        for _, d in ipairs(root:GetDescendants()) do
            if (d:IsA("BillboardGui") or d:IsA("SurfaceGui")) and (d :: any).Enabled then
                local w = kitWorld(d)
                if w then
                    table.insert(world, w)
                    for _, e in ipairs(d:GetDescendants()) do
                        if e:IsA("GuiObject") and counted(e) then
                            checked += 1
                        end
                    end
                end
            end
        end
    end
    return { asleep = false, screen = screen, world = world, checked = checked, missing = missing }
end

end -- kit

-- ---------------------------------------------------------------------------
-- animation: rigs, KeyframeSequences, Edit-mode preview, publishing
-- ---------------------------------------------------------------------------
do

-- Humanoid / AnimationController (or a Model holding one) -> its Animator.
local function getOrCreateAnimator(target: Instance): (Animator?, string?)
    local host: Instance? = nil
    if target:IsA("Humanoid") or target:IsA("AnimationController") then
        host = target
    elseif target:IsA("Model") then
        host = target:FindFirstChildOfClass("Humanoid") or target:FindFirstChildOfClass("AnimationController")
    end
    if not host then
        return nil, "the rig needs a Humanoid or AnimationController (build one with animation rig)"
    end
    local animator = host:FindFirstChildOfClass("Animator")
    if not animator then
        animator = Instance.new("Animator")
        animator.Parent = host
    end
    return animator :: Animator, nil
end

-- Build an R15/R6 character from an avatar (or a plain default body).
local function buildCharacter(kind: string, userId: number?): (Model?, string?)
    local rigType = if kind == "R6" then Enum.HumanoidRigType.R6 else Enum.HumanoidRigType.R15
    local desc: HumanoidDescription
    if userId then
        local ok, d = pcall(function()
            return Players:GetHumanoidDescriptionFromUserIdAsync(userId)
        end)
        if not ok then
            ok, d = pcall(function()
                return Players:GetHumanoidDescriptionFromUserId(userId)
            end)
        end
        if not ok or not d then
            return nil, "couldn't load that avatar: " .. tostring(d)
        end
        desc = d
    else
        desc = Instance.new("HumanoidDescription")
    end
    local ok, model = pcall(function()
        return Players:CreateHumanoidModelFromDescriptionAsync(desc, rigType)
    end)
    if not ok then
        ok, model = pcall(function()
            return Players:CreateHumanoidModelFromDescription(desc, rigType)
        end)
    end
    if not ok or not model then
        return nil, "couldn't build the character (is Studio signed in and online?): " .. tostring(model)
    end
    return model, nil
end

-- Stand a model on `pos` (its lowest point at pos.Y), facing -Z.
local function standAt(model: Model, pos: Vector3)
    model:PivotTo(CFrame.new(pos))
    local mn = computeBounds(model)
    if mn then
        model:PivotTo(model:GetPivot() + Vector3.new(0, pos.Y - mn.Y, 0))
    end
end

-- Animated joints: Motor6Ds, and AnimationConstraints (which characters built
-- by Players:CreateHumanoidModelFromDescriptionAsync use instead of Motor6Ds
-- since the avatar joint upgrade). An AnimationConstraint joins the parts that
-- hold its Attachment0 (parent side) and Attachment1 (child side).
local function jointsOf(rig: Instance): { any }
    local out = {}
    for _, d in ipairs(rig:GetDescendants()) do
        if d:IsA("Motor6D") then
            local m = d :: Motor6D
            if m.Part0 and m.Part1 then
                table.insert(out, { joint = m.Name, part0 = (m.Part0 :: BasePart).Name, part1 = (m.Part1 :: BasePart).Name })
            end
        elseif d:IsA("AnimationConstraint") then
            local c = d :: AnimationConstraint
            local a0, a1 = c.Attachment0, c.Attachment1
            local p0 = if a0 then a0.Parent else nil
            local p1 = if a1 then a1.Parent else nil
            if p0 and p1 and p0:IsA("BasePart") and p1:IsA("BasePart") then
                table.insert(out, { joint = c.Name, part0 = p0.Name, part1 = p1.Name })
            end
        end
    end
    return out
end

-- Indented part tree ("LowerTorso (Root)") from the joint list.
local function jointTree(joints: { any }): string
    local children: { [string]: { any } } = {}
    local isChild: { [string]: boolean } = {}
    for _, j in ipairs(joints) do
        children[j.part0] = children[j.part0] or {}
        table.insert(children[j.part0], j)
        isChild[j.part1] = true
    end
    local lines = {}
    local function walk(part: string, depth: number, via: string?)
        if depth > 40 then
            return
        end
        table.insert(lines, string.rep("  ", depth) .. part .. (if via then `  ({via})` else ""))
        for _, j in ipairs(children[part] or {}) do
            walk(j.part1, depth + 1, j.joint)
        end
    end
    local roots = {}
    for p in pairs(children) do
        if not isChild[p] then
            table.insert(roots, p)
        end
    end
    table.sort(roots)
    for _, r in ipairs(roots) do
        walk(r, 0, nil)
    end
    return table.concat(lines, "\n")
end

local function boneTree(rig: Instance): string?
    local lines = {}
    local function walk(inst: Instance, depth: number)
        for _, c in ipairs(inst:GetChildren()) do
            if c:IsA("Bone") then
                table.insert(lines, string.rep("  ", depth) .. c.Name)
                walk(c, depth + 1)
            end
        end
    end
    for _, d in ipairs(rig:GetDescendants()) do
        if d:IsA("BasePart") and d:FindFirstChildOfClass("Bone") then
            table.insert(lines, d.Name .. " (mesh)")
            walk(d, 1)
        end
    end
    return if #lines > 0 then table.concat(lines, "\n") else nil
end

-- Remove rigid joints between two parts (they would fight a Motor6D).
local function removeRigidJoints(a: BasePart, b: BasePart)
    for _, holder in ipairs({ a, b }) do
        for _, j in ipairs(holder:GetChildren()) do
            if j:IsA("WeldConstraint") or j:IsA("Weld") then
                local p0, p1 = (j :: any).Part0, (j :: any).Part1
                if (p0 == a and p1 == b) or (p0 == b and p1 == a) then
                    j:Destroy()
                end
            end
        end
    end
end

-- Parts not connected to `root` through joints (they fall in a play test).
local function unconnectedParts(model: Model, root: BasePart): { string }
    local adj: { [Instance]: { Instance } } = {}
    local function link(a: Instance?, b: Instance?)
        if a and b then
            adj[a] = adj[a] or {}
            adj[b] = adj[b] or {}
            table.insert(adj[a], b)
            table.insert(adj[b], a)
        end
    end
    for _, d in ipairs(model:GetDescendants()) do
        if d:IsA("JointInstance") or d:IsA("WeldConstraint") then
            link((d :: any).Part0, (d :: any).Part1)
        end
    end
    local seen: { [Instance]: boolean } = { [root] = true }
    local queue = { root :: Instance }
    while #queue > 0 do
        local p = table.remove(queue) :: Instance
        for _, n in ipairs(adj[p] or {}) do
            if not seen[n] then
                seen[n] = true
                table.insert(queue, n)
            end
        end
    end
    local out = {}
    for _, d in ipairs(model:GetDescendants()) do
        if d:IsA("BasePart") and not seen[d] and not d.Anchored then
            table.insert(out, d.Name)
        end
    end
    return out
end

handlers.anim_rig = function(payload)
    local kind = payload.kind or "R15"
    if kind == "custom" then
        local rootPart = resolvePath(payload.root)
        if not rootPart or not rootPart:IsA("BasePart") then
            return { error = "root must be a part: " .. tostring(payload.root) }
        end
        local model = rootPart:FindFirstAncestorOfClass("Model")
        if not model then
            return { error = "the root part must be inside a Model" }
        end
        return withRecording("MCP animation rig", function()
            local errors: { string } = {}
            local made = {}
            for i, j in ipairs(listOf(payload.joints)) do
                local p0 = if type(j) == "table" and type(j.part0) == "string" then resolveRef(j.part0, model) else nil
                local p1 = if type(j) == "table" and type(j.part1) == "string" then resolveRef(j.part1, model) else nil
                if not (p0 and p0:IsA("BasePart") and p1 and p1:IsA("BasePart")) then
                    table.insert(errors, `joints[{i}]: part0 and part1 must be parts in {model.Name}`)
                    continue
                end
                local a, b = p0 :: BasePart, p1 :: BasePart
                removeRigidJoints(a, b)
                local old = b:FindFirstChild(j.name or b.Name)
                if old and old:IsA("Motor6D") then
                    old:Destroy()
                end
                local pivotPos = toVector3(j.pivot) or b.Position
                local pivotCf = CFrame.new(pivotPos)
                local m = Instance.new("Motor6D")
                m.Name = tostring(j.name or b.Name)
                m.Part0 = a
                m.Part1 = b
                m.C0 = a.CFrame:ToObjectSpace(pivotCf)
                m.C1 = b.CFrame:ToObjectSpace(pivotCf)
                m.Parent = b
                table.insert(made, { joint = m.Name, part0 = a.Name, part1 = b.Name })
            end
            for _, d in ipairs(model:GetDescendants()) do
                if d:IsA("BasePart") then
                    d.Anchored = d == rootPart
                end
            end
            if not model.PrimaryPart then
                model.PrimaryPart = rootPart :: BasePart
            end
            if not model:FindFirstChildOfClass("Humanoid") and not model:FindFirstChildOfClass("AnimationController") then
                local ac = Instance.new("AnimationController")
                ac.Parent = model
            end
            getOrCreateAnimator(model)
            local loose = unconnectedParts(model, rootPart :: BasePart)
            local out: any = { rig = pathOf(model), kind = "custom", joints = made, tree = jointTree(jointsOf(model)) }
            if #loose > 0 then
                out.warning = "not connected to the root (they will fall in a play test; weld them): " .. table.concat(loose, ", ")
            end
            return withErrors(out, errors)
        end)
    end

    if kind ~= "R15" and kind ~= "R6" then
        return { error = "kind must be R15, R6, or custom" }
    end
    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    -- Building the character loads avatar data over the network: do it outside the recording.
    local model, err = buildCharacter(kind, tonumber(payload.user_id))
    if not model then
        return { error = err }
    end
    if #jointsOf(model) == 0 then
        local classes: { [string]: number } = {}
        for _, d in ipairs(model:GetDescendants()) do
            if d:IsA("JointInstance") or d:IsA("Constraint") then
                classes[d.ClassName] = (classes[d.ClassName] or 0) + 1
            end
        end
        local found = {}
        for cn, n in pairs(classes) do
            table.insert(found, `{n} {cn}`)
        end
        model:Destroy()
        return {
            error = "the built character has no Motor6D or AnimationConstraint joints to animate (found: "
                .. (if #found > 0 then table.concat(found, ", ") else "none")
                .. "); build a custom rig instead (kind custom)",
        }
    end
    return withRecording("MCP animation rig", function()
        local m = model :: Model
        m.Name = tostring(payload.name or "Rig")
        standAt(m, toVector3(payload.position) or Vector3.zero)
        local hrp = m:FindFirstChild("HumanoidRootPart")
        if hrp and hrp:IsA("BasePart") then
            hrp.Anchored = true
        end
        m.Parent = parent
        getOrCreateAnimator(m)
        local joints = jointsOf(m)
        return { ok = true, rig = pathOf(m), kind = kind, tree = jointTree(joints), joint_count = #joints }
    end)
end

handlers.anim_joints = function(payload)
    local rig = resolvePath(payload.rig)
    if not rig then
        return { error = "rig not found: " .. tostring(payload.rig) }
    end
    local joints = jointsOf(rig)
    local out: any = { rig = pathOf(rig), joint_count = #joints, tree = jointTree(joints) }
    out.bones = boneTree(rig)
    if #joints == 0 and not out.bones then
        out.note = "no Motor6D joints, AnimationConstraints, or Bones; build them with animation rig (kind custom)"
    end
    return out
end

-- -- KeyframeSequence authoring ----------------------------------------------

local function animSaveEntry(rig: Instance): Instance
    local ss = game:GetService("ServerStorage")
    local saves = ss:FindFirstChild("RBX_ANIMSAVES")
    if not saves then
        saves = Instance.new("Model")
        saves.Name = "RBX_ANIMSAVES"
        saves.Parent = ss
    end
    for _, c in ipairs((saves :: Instance):GetChildren()) do
        if c:IsA("ObjectValue") and (c.Value == rig or c.Name == rig.Name) then
            c.Value = rig
            return c
        end
    end
    local entry = Instance.new("ObjectValue")
    entry.Name = rig.Name
    entry.Value = rig
    entry.Parent = saves
    return entry
end

local function angleBetween(a: CFrame, b: CFrame): number
    local _, angle = a.Rotation:ToObjectSpace(b.Rotation):ToAxisAngle()
    return math.abs(angle)
end

local function poseCFrame(spec: any): CFrame?
    if type(spec) ~= "table" then
        return nil
    end
    local pos = toVector3(spec.position) or Vector3.zero
    local rot = toVector3(spec.rotation) or Vector3.zero
    return CFrame.new(pos) * CFrame.fromOrientation(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z))
end

-- Shoulder lift (R15). Pro emotes turn the arm at the real joint and lift the
-- shoulder as the arm rises past level (High Wave: +0.19 studs at 149 degrees).
-- Pose name (upper arm) -> the joint's up axis and the most it lifts.
local function shoulderLifts(rig: Instance): { [string]: { up: Vector3, most: number } }
    local out: { [string]: { up: Vector3, most: number } } = {}
    if not rig:FindFirstChild("UpperTorso") then
        return out
    end
    for _, d in ipairs(rig:GetDescendants()) do
        if d.Name ~= "LeftShoulder" and d.Name ~= "RightShoulder" then
            continue
        end
        local c0: CFrame?, p1: Instance?
        if d:IsA("Motor6D") then
            c0, p1 = d.C0, d.Part1
        elseif d:IsA("AnimationConstraint") and d.Attachment0 and d.Attachment1 then
            c0, p1 = d.Attachment0.CFrame, d.Attachment1.Parent
        end
        if c0 and p1 and p1:IsA("BasePart") then
            out[p1.Name] = { up = c0:VectorToObjectSpace(Vector3.yAxis), most = 0.2 * p1.Size.X }
        end
    end
    return out
end

-- Lift for an arm turned by `cf`: none up to level, easing to the most at 150 degrees.
local function shoulderLift(cf: CFrame, lift: { up: Vector3, most: number }): Vector3
    local down = -lift.up
    local raised = math.deg(math.acos(math.clamp(cf.Rotation:VectorToWorldSpace(down):Dot(down), -1, 1)))
    local t = math.clamp((raised - 90) / 60, 0, 1)
    return lift.up * (lift.most * t * t * (3 - 2 * t))
end

handlers.anim_create = function(payload)
    local rig = resolvePath(payload.rig)
    if not rig then
        return { error = "rig not found: " .. tostring(payload.rig) }
    end
    -- Pose hierarchy: each pose sits under the pose of its joint's Part0.
    local parentOf: { [string]: string } = {}
    local known: { [string]: boolean } = {}
    for _, j in ipairs(jointsOf(rig)) do
        parentOf[j.part1] = j.part0
        known[j.part1] = true
        known[j.part0] = true
    end
    for _, d in ipairs(rig:GetDescendants()) do
        if d:IsA("Bone") then
            known[d.Name] = true
            local p = d.Parent
            if p then
                parentOf[d.Name] = p.Name
                known[p.Name] = true
            end
        end
    end
    if next(known) == nil then
        return { error = "the rig has no Motor6D joints, AnimationConstraints, or Bones; build them with animation rig" }
    end

    local specs = listOf(payload.keyframes)
    local unknown: { [string]: boolean } = {}
    local warnings: { string } = {}
    for i, kf in ipairs(specs) do
        if type(kf) ~= "table" or tonumber(kf.time) == nil then
            return { error = `keyframes[{i}]: needs time` }
        end
        for name, pose in pairs(kf.poses or {}) do
            if not known[name] then
                unknown[name] = true
            end
            local rot = if type(pose) == "table" then toVector3(pose.rotation) else nil
            if rot and (math.abs(rot.X) > 170 or math.abs(rot.Y) > 170 or math.abs(rot.Z) > 170) then
                table.insert(warnings, `keyframes[{i}].{name}: a {math.floor(math.max(math.abs(rot.X), math.abs(rot.Y), math.abs(rot.Z)))} degree rotation; rotations are in degrees`)
            end
        end
    end
    if next(unknown) ~= nil then
        local bad, valid = {}, {}
        for n in pairs(unknown) do
            table.insert(bad, n)
        end
        for n in pairs(known) do
            table.insert(valid, n)
        end
        table.sort(valid)
        return { error = "unknown pose names: " .. table.concat(bad, ", ") .. ". Pose names are the rig's part names: " .. table.concat(valid, ", ") }
    end
    table.sort(specs, function(a, b)
        return (tonumber(a.time) or 0) < (tonumber(b.time) or 0)
    end)

    local defaultStyle = enumFrom(Enum.PoseEasingStyle, payload.easing or "CubicV2") or Enum.PoseEasingStyle.CubicV2
    local defaultDir = enumFrom(Enum.PoseEasingDirection, payload.direction or "InOut") or Enum.PoseEasingDirection.InOut

    return withRecording("MCP animation create", function()
        local ks = Instance.new("KeyframeSequence")
        ks.Name = tostring(payload.name or "Animation")
        ks.Loop = payload.looped == true
        ks.Priority = enumFrom(Enum.AnimationPriority, payload.priority or "Action") or Enum.AnimationPriority.Action
        local keyframes: { Keyframe } = {}
        local keyed: { { [string]: CFrame } } = {}
        local lifts = shoulderLifts(rig)
        local lifted = 0
        for _, spec in ipairs(specs) do
            local kf = Instance.new("Keyframe")
            kf.Time = tonumber(spec.time) :: number
            local poses: { [string]: Pose } = {}
            local function getPose(name: string, depth: number): Pose
                local existing = poses[name]
                if existing then
                    return existing
                end
                local pose = Instance.new("Pose")
                pose.Name = name
                pose.Weight = 0
                pose.CFrame = CFrame.new()
                local parentName = parentOf[name]
                if parentName and depth < 40 then
                    pose.Parent = getPose(parentName, depth + 1)
                else
                    pose.Parent = kf
                end
                poses[name] = pose
                return pose
            end
            local kfStyle = if spec.easing then enumFrom(Enum.PoseEasingStyle, spec.easing) else nil
            local kfDir = if spec.direction then enumFrom(Enum.PoseEasingDirection, spec.direction) else nil
            local set: { [string]: CFrame } = {}
            for name, poseSpec in pairs(spec.poses or {}) do
                local cf = poseCFrame(poseSpec)
                local lift = lifts[name]
                if cf and lift and poseSpec.position == nil then
                    local up = shoulderLift(cf, lift)
                    if up.Magnitude > 1e-3 then
                        cf = CFrame.new(up) * cf
                        lifted += 1
                    end
                end
                if cf then
                    local pose = getPose(name, 0)
                    pose.Weight = 1
                    pose.CFrame = cf
                    local style = if type(poseSpec) == "table" and poseSpec.easing then enumFrom(Enum.PoseEasingStyle, poseSpec.easing) else nil
                    local dir = if type(poseSpec) == "table" and poseSpec.direction then enumFrom(Enum.PoseEasingDirection, poseSpec.direction) else nil
                    pose.EasingStyle = (style or kfStyle or defaultStyle) :: any
                    pose.EasingDirection = (dir or kfDir or defaultDir) :: any
                    set[name] = cf
                end
            end
            kf.Parent = ks
            table.insert(keyframes, kf)
            table.insert(keyed, set)
        end

        local markerCount = 0
        for i, m in ipairs(listOf(payload.markers)) do
            local t = if type(m) == "table" then tonumber(m.time) else nil
            if t == nil or type(m.name) ~= "string" then
                table.insert(warnings, `markers[{i}]: needs time and name`)
                continue
            end
            local target: Keyframe? = nil
            for _, kf in ipairs(keyframes) do
                if math.abs(kf.Time - t) < 1e-4 then
                    target = kf
                    break
                end
            end
            if not target then
                local kf = Instance.new("Keyframe")
                kf.Time = t
                kf.Parent = ks
                target = kf
            end
            local marker = Instance.new("KeyframeMarker")
            marker.Name = m.name
            marker.Value = if m.value ~= nil then tostring(m.value) else ""
            ;(target :: Keyframe):AddMarker(marker)
            markerCount += 1
        end

        if ks.Loop and #keyed >= 2 then
            local first, last = keyed[1], keyed[#keyed]
            local mismatched = {}
            for name, cf in pairs(first) do
                local other = last[name]
                if other and ((cf.Position - other.Position).Magnitude > 0.01 or angleBetween(cf, other) > math.rad(1)) then
                    table.insert(mismatched, name)
                end
            end
            if #mismatched > 0 then
                table.insert(warnings, "looped, but the last keyframe differs from the first for " .. table.concat(mismatched, ", ") .. " (the loop will pop)")
            end
        end

        local parent: Instance
        if payload.save_to then
            local p = resolvePath(payload.save_to)
            if not p then
                error("save_to not found: " .. tostring(payload.save_to))
            end
            parent = p
        else
            parent = animSaveEntry(rig)
        end
        local old = parent:FindFirstChild(ks.Name)
        if old and old:IsA("KeyframeSequence") then
            old:Destroy()
        end
        ks.Parent = parent
        local length = if #keyframes > 0 then keyframes[#keyframes].Time else 0
        return {
            ok = true,
            path = pathOf(ks),
            length = r3(length),
            keyframes = #keyframes,
            markers = markerCount,
            shoulder_lifts = if lifted > 0 then lifted else nil,
            warnings = if #warnings > 0 then warnings else nil,
        }
    end)
end

-- -- preview ----------------------------------------------------------------

local previews: { [Instance]: { track: AnimationTrack, anim: Animation, animator: Animator } } = {}

local function resetRigPose(rig: Instance, animator: Animator?)
    local p = previews[rig]
    if p then
        pcall(function()
            p.track:Stop(0)
        end)
        p.anim:Destroy()
        previews[rig] = nil
    end
    for _, d in ipairs(rig:GetDescendants()) do
        if d:IsA("Motor6D") then
            (d :: Motor6D).Transform = CFrame.new()
        elseif d:IsA("AnimationConstraint") then
            (d :: AnimationConstraint).Transform = CFrame.new()
        elseif d:IsA("Bone") then
            (d :: Bone).Transform = CFrame.new()
        end
    end
    -- In Edit mode nothing re-solves the joints on its own: step once, after the
    -- reset, so the parts move back to the rest pose (and the place isn't saved posed).
    if animator and not RunService:IsRunning() then
        pcall(function()
            animator:StepAnimations(0)
        end)
    end
end

handlers.anim_preview = function(payload)
    local rig = resolvePath(payload.rig)
    if not rig then
        return { error = "rig not found: " .. tostring(payload.rig) }
    end
    local animator, err = getOrCreateAnimator(rig)
    if not animator then
        return { error = err }
    end
    local id: string
    if payload.animation then
        local a = resolvePath(payload.animation)
        if not a then
            return { error = "animation not found: " .. tostring(payload.animation) }
        end
        if a:IsA("KeyframeSequence") then
            id = KeyframeSequenceProvider:RegisterKeyframeSequence(a)
        elseif a:IsA("Animation") then
            id = (a :: Animation).AnimationId
        else
            return { error = "animation must be a KeyframeSequence or an Animation" }
        end
    else
        id = "rbxassetid://" .. tostring(math.floor(tonumber(payload.asset_id) or 0))
    end
    resetRigPose(rig, animator)

    local anim = Instance.new("Animation")
    anim.AnimationId = id
    local okLoad, trackOrErr = pcall(function()
        return (animator :: Animator):LoadAnimation(anim)
    end)
    if not okLoad then
        anim:Destroy()
        return { error = "LoadAnimation failed: " .. tostring(trackOrErr) }
    end
    local track = trackOrErr :: AnimationTrack
    previews[rig] = { track = track, anim = anim, animator = animator :: Animator }
    local deadline = os.clock() + 5
    while track.Length == 0 and os.clock() < deadline do
        task.wait()
    end
    local editMode = not RunService:IsRunning()
    local speed = tonumber(payload.speed) or 1
    if payload.time ~= nil then
        track:Play(0, 1, 0)
        track.TimePosition = math.clamp(tonumber(payload.time) or 0, 0, math.max(track.Length, 0))
        if editMode then
            (animator :: Animator):StepAnimations(0)
        end
    else
        local secs = math.clamp(tonumber(payload.play_seconds) or (if track.Length > 0 then track.Length else 2), 0.1, 30)
        track:Play(0.1, 1, speed)
        local t0 = os.clock()
        while os.clock() - t0 < secs do
            local dt = task.wait()
            if editMode then
                (animator :: Animator):StepAnimations(dt)
            end
        end
        track:AdjustSpeed(0)
    end
    return {
        ok = true,
        length = r3(track.Length),
        time = r3(track.TimePosition),
        looped = track.Looped,
        note = "the rig holds this pose now; take a screenshot (view screenshot), then animation stop restores the rest pose",
    }
end

handlers.anim_stop = function(payload)
    local rig = resolvePath(payload.rig)
    if not rig then
        return { error = "rig not found: " .. tostring(payload.rig) }
    end
    local animator = getOrCreateAnimator(rig)
    local stopped = 0
    if animator then
        for _, t in ipairs(animator:GetPlayingAnimationTracks()) do
            pcall(function()
                t:Stop(0)
            end)
            stopped += 1
        end
    end
    resetRigPose(rig, animator)
    return { ok = true, stopped = stopped }
end

local function findKeyframeSequence(path: any): (KeyframeSequence?, string?)
    local ks = resolvePath(path)
    if not ks then
        return nil, "animation not found: " .. tostring(path)
    end
    if not ks:IsA("KeyframeSequence") then
        return nil, `{pathOf(ks)} is a {ks.ClassName}, not a KeyframeSequence`
    end
    return ks :: KeyframeSequence, nil
end

handlers.anim_info = function(payload)
    local ks, err = findKeyframeSequence(payload.animation)
    if not ks then
        return { error = err }
    end
    local times, markers = {}, {}
    local jointSet: { [string]: boolean } = {}
    local length = 0
    for _, kf in ipairs(ks:GetKeyframes()) do
        local k = kf :: Keyframe
        table.insert(times, r3(k.Time))
        length = math.max(length, k.Time)
        for _, d in ipairs(k:GetDescendants()) do
            if d:IsA("Pose") and (d :: Pose).Weight > 0 then
                jointSet[d.Name] = true
            end
        end
        for _, m in ipairs(k:GetMarkers()) do
            table.insert(markers, { time = r3(k.Time), name = m.Name, value = (m :: KeyframeMarker).Value })
        end
    end
    table.sort(times)
    local joints = {}
    for n in pairs(jointSet) do
        table.insert(joints, n)
    end
    table.sort(joints)
    return {
        path = pathOf(ks),
        length = r3(length),
        looped = ks.Loop,
        priority = ks.Priority.Name,
        keyframe_times = times,
        animated_joints = joints,
        markers = markers,
    }
end

local B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local B64_BYTES = { string.byte(B64, 1, 64) }

local function base64(buf: buffer): string
    local len = buffer.len(buf)
    local parts = table.create(math.ceil(len / 3))
    for i = 0, len - 1, 3 do
        local a = buffer.readu8(buf, i)
        local b = if i + 1 < len then buffer.readu8(buf, i + 1) else 0
        local c = if i + 2 < len then buffer.readu8(buf, i + 2) else 0
        local n = a * 65536 + b * 256 + c
        local c1 = B64_BYTES[bit32.extract(n, 18, 6) + 1]
        local c2 = B64_BYTES[bit32.extract(n, 12, 6) + 1]
        local c3 = if i + 1 < len then B64_BYTES[bit32.extract(n, 6, 6) + 1] else 61 -- "="
        local c4 = if i + 2 < len then B64_BYTES[bit32.extract(n, 0, 6) + 1] else 61
        table.insert(parts, string.char(c1, c2, c3, c4))
    end
    return table.concat(parts)
end

-- Serialize a KeyframeSequence to .rbxm bytes (base64) for an Open Cloud upload.
handlers.anim_serialize = function(payload)
    local ks, err = findKeyframeSequence(payload.animation)
    if not ks then
        return { error = err }
    end
    local ok, buf = pcall(function()
        return SerializationService:SerializeInstancesAsync({ ks })
    end)
    if not ok or typeof(buf) ~= "buffer" then
        return { error = "SerializeInstancesAsync failed: " .. tostring(buf) }
    end
    return { ok = true, name = ks.Name, bytes = buffer.len(buf), base64 = base64(buf) }
end

-- Without Open Cloud: select the sequence and open Studio's publish dialog.
handlers.anim_publish_dialog = function(payload)
    local ks, err = findKeyframeSequence(payload.animation)
    if not ks then
        return { error = err }
    end
    Selection:Set({ ks })
    task.spawn(function()
        pcall(function()
            plugin:SaveSelectedToRoblox()
        end)
    end)
    return { ok = true, opened = true, animation = pathOf(ks) }
end

-- playtest npc: spawn a character model (an avatar, or a plain default body).
handlers.create_humanoid_model = function(payload)
    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        return { error = "parent not found" }
    end
    local model, err = buildCharacter("R15", tonumber(payload.user_id))
    if not model then
        return { error = err }
    end
    return withRecording("MCP npc", function()
        local m = model :: Model
        m.Name = tostring(payload.name or "NPC")
        standAt(m, toVector3(payload.position) or Vector3.zero)
        m.Parent = parent
        return { ok = true, path = pathOf(m) }
    end)
end
end -- animation

-- ---------------------------------------------------------------------------
-- vfx: tuned effect presets built from Roblox's built-in particle textures
-- ---------------------------------------------------------------------------
do

local TEX_SPARKLE = "rbxasset://textures/particles/sparkles_main.dds"
local TEX_FIRE = "rbxasset://textures/particles/fire_main.dds"
local TEX_SPARK = "rbxasset://textures/particles/fire_sparks_main.dds"
local TEX_SMOKE = "rbxasset://textures/particles/smoke_main.dds"

-- kind: point (Attachment), area (emits from a part's volume), beam, trail.
-- Emitters with `burst` have Rate 0 and an EmitCount attribute: play them with
-- vfx emit, or in a script: emitter:Emit(emitter:GetAttribute("EmitCount")).
local VFX_PRESETS: { [string]: any } = {
    sparkles = {
        kind = "point",
        about = "twinkling gold sparkles (pickups, rare items)",
        emitters = {
            Sparkles = { Texture = TEX_SPARKLE, Rate = 12, Lifetime = { 0.6, 1.2 }, Speed = { 0.5, 2 }, SpreadAngle = { 180, 180 }, Size = { { 0, 0 }, { 0.2, 0.35 }, { 1, 0 } }, Transparency = { { 0, 0.2 }, { 1, 1 } }, LightEmission = 1, LightInfluence = 0, Color = { "#FFF6C8", "#FFD54A" }, Rotation = { 0, 360 }, RotSpeed = { -90, 90 }, Drag = 2 },
        },
    },
    fire = {
        kind = "point",
        about = "campfire / torch flame with embers and a warm light",
        emitters = {
            Flames = { Texture = TEX_FIRE, Rate = 30, Lifetime = { 0.5, 0.9 }, Speed = { 2, 4 }, SpreadAngle = { 10, 10 }, EmissionDirection = "Top", Size = { { 0, 1.2 }, { 0.6, 0.9 }, { 1, 0.2 } }, Transparency = { { 0, 0.6 }, { 0.2, 0.1 }, { 1, 1 } }, Color = { { 0, "#FFE08A" }, { 0.5, "#FF7A1A" }, { 1, "#8A1A00" } }, LightEmission = 1, LightInfluence = 0, Acceleration = { 0, 3, 0 }, Rotation = { -30, 30 }, RotSpeed = { -30, 30 } },
            Embers = { Texture = TEX_SPARK, Rate = 6, Lifetime = { 1, 2 }, Speed = { 3, 6 }, SpreadAngle = { 25, 25 }, EmissionDirection = "Top", Size = { { 0, 0.15 }, { 1, 0 } }, Color = "#FFB347", LightEmission = 1, Acceleration = { 0, 2, 0 }, Drag = 1 },
        },
        light = { Color = "#FF9A3C", Brightness = 2, Range = 12, Shadows = true },
    },
    smoke = {
        kind = "point",
        about = "slow rising gray smoke (chimneys, wreckage)",
        emitters = {
            Smoke = { Texture = TEX_SMOKE, Rate = 6, Lifetime = { 3, 5 }, Speed = { 1, 2 }, SpreadAngle = { 15, 15 }, EmissionDirection = "Top", Size = { { 0, 1 }, { 1, 5 } }, Transparency = { { 0, 0.6 }, { 0.3, 0.5 }, { 1, 1 } }, Color = "#6E6E6E", LightInfluence = 1, Rotation = { 0, 360 }, RotSpeed = { -15, 15 }, Acceleration = { 0, 0.5, 0 }, Drag = 0.5 },
        },
    },
    embers = {
        kind = "point",
        about = "glowing embers drifting upward (forges, lava, ambience)",
        emitters = {
            Embers = { Texture = TEX_SPARK, Rate = 15, Lifetime = { 2, 4 }, Speed = { 1, 3 }, SpreadAngle = { 40, 40 }, EmissionDirection = "Top", Size = { { 0, 0.2 }, { 1, 0 } }, Color = { { 0, "#FFD27A" }, { 1, "#FF4A1A" } }, LightEmission = 1, Acceleration = { 0, 1.5, 0 }, Drag = 0.5 },
        },
    },
    explosion = {
        kind = "point",
        about = "burst: flash, fireball, sparks, and smoke",
        emitters = {
            Flash = { burst = 2, Texture = TEX_FIRE, Lifetime = { 0.15, 0.25 }, Speed = 0, Size = { { 0, 2 }, { 1, 10 } }, Transparency = { { 0, 0 }, { 1, 1 } }, Color = "#FFF1C1", LightEmission = 1, LightInfluence = 0 },
            Fireball = { burst = 20, Texture = TEX_FIRE, Lifetime = { 0.4, 0.8 }, Speed = { 8, 16 }, SpreadAngle = { 180, 180 }, Size = { { 0, 3 }, { 1, 6 } }, Transparency = { { 0, 0 }, { 0.5, 0.3 }, { 1, 1 } }, Color = { { 0, "#FFE08A" }, { 0.4, "#FF6A00" }, { 1, "#3A1A0A" } }, LightEmission = 0.8, LightInfluence = 0, Drag = 4, Rotation = { 0, 360 } },
            Sparks = { burst = 30, Texture = TEX_SPARK, Lifetime = { 0.5, 1.2 }, Speed = { 30, 60 }, SpreadAngle = { 180, 180 }, Size = { { 0, 0.4 }, { 1, 0 } }, Color = "#FFC060", LightEmission = 1, Drag = 3, Acceleration = { 0, -20, 0 }, Orientation = "VelocityParallel" },
            Smoke = { burst = 12, Texture = TEX_SMOKE, Lifetime = { 2, 3.5 }, Speed = { 4, 10 }, SpreadAngle = { 180, 180 }, Size = { { 0, 3 }, { 1, 9 } }, Transparency = { { 0, 0.3 }, { 1, 1 } }, Color = "#3C3C3C", Drag = 2, Acceleration = { 0, 2, 0 }, Rotation = { 0, 360 } },
        },
    },
    hit = {
        kind = "point",
        about = "burst: small impact sparks and flash (melee, bullets)",
        emitters = {
            Sparks = { burst = 12, Texture = TEX_SPARK, Lifetime = { 0.2, 0.4 }, Speed = { 15, 30 }, SpreadAngle = { 60, 60 }, Size = { { 0, 0.3 }, { 1, 0 } }, Color = "#FFFFFF", LightEmission = 1, Drag = 5, Orientation = "VelocityParallel" },
            Flash = { burst = 1, Texture = TEX_SPARKLE, Lifetime = { 0.08, 0.12 }, Speed = 0, Size = { { 0, 1 }, { 1, 2.5 } }, Transparency = { { 0, 0 }, { 1, 1 } }, LightEmission = 1, LightInfluence = 0 },
        },
    },
    dust = {
        kind = "point",
        about = "burst: dust puff (landing, footsteps, sliding)",
        emitters = {
            Dust = { burst = 10, Texture = TEX_SMOKE, Lifetime = { 0.6, 1.2 }, Speed = { 3, 6 }, SpreadAngle = { 80, 80 }, EmissionDirection = "Top", Size = { { 0, 0.8 }, { 1, 2.5 } }, Transparency = { { 0, 0.5 }, { 1, 1 } }, Color = "#B8A58A", Drag = 4, Acceleration = { 0, 0.5, 0 }, LightInfluence = 1, Rotation = { 0, 360 } },
        },
    },
    heal = {
        kind = "point",
        about = "rising green sparkles (healing, buffs)",
        emitters = {
            Heal = { Texture = TEX_SPARKLE, Rate = 10, Lifetime = { 1, 1.6 }, Speed = { 2, 3.5 }, SpreadAngle = { 15, 15 }, EmissionDirection = "Top", Size = { { 0, 0.3 }, { 0.5, 0.45 }, { 1, 0 } }, Color = { "#B6FFB0", "#3DDC84" }, LightEmission = 1, LightInfluence = 0, Drag = 1 },
        },
    },
    magic_aura = {
        kind = "point",
        about = "swirling purple-blue motes with a soft light (magic items, portals)",
        emitters = {
            Aura = { Texture = TEX_SPARKLE, Rate = 20, Lifetime = { 1, 2 }, Speed = { 0.5, 1.5 }, SpreadAngle = { 180, 180 }, Size = { { 0, 0.25 }, { 0.5, 0.4 }, { 1, 0 } }, Color = { "#C79BFF", "#5B8CFF" }, LightEmission = 1, LightInfluence = 0, RotSpeed = { -180, 180 }, Drag = 1, Acceleration = { 0, 1, 0 } },
        },
        light = { Color = "#9B7BFF", Brightness = 1, Range = 8 },
    },
    confetti = {
        kind = "point",
        about = "burst: colorful confetti shower (wins, rewards)",
        emitters = {
            Confetti = { burst = 60, Texture = TEX_SPARKLE, Lifetime = { 2, 3 }, Speed = { 20, 35 }, SpreadAngle = { 35, 35 }, EmissionDirection = "Top", Size = 0.3, Color = { { 0, "#FF4D6D" }, { 0.25, "#FFD23F" }, { 0.5, "#3BCEAC" }, { 0.75, "#4D96FF" }, { 1, "#B15EFF" } }, Acceleration = { 0, -15, 0 }, Drag = 1.5, Rotation = { 0, 360 }, RotSpeed = { -360, 360 }, LightEmission = 0.3 },
        },
    },
    rain = {
        kind = "area",
        about = "rain falling from an 80x80 stud area (place it above the play area)",
        emitters = {
            Rain = { Texture = TEX_SPARKLE, Rate = 400, Lifetime = { 1, 1.5 }, Speed = { 60, 80 }, EmissionDirection = "Bottom", Shape = "Box", ShapeStyle = "Volume", Size = 0.2, Squash = 3, Orientation = "VelocityParallel", Color = "#AFC8E0", Transparency = 0.4, LightInfluence = 1, Acceleration = { 0, -10, 0 } },
        },
    },
    snow = {
        kind = "area",
        about = "snow drifting down from an 80x80 stud area",
        emitters = {
            Snow = { Texture = TEX_SPARKLE, Rate = 120, Lifetime = { 6, 10 }, Speed = { 3, 6 }, EmissionDirection = "Bottom", Shape = "Box", ShapeStyle = "Volume", Size = { { 0, 0.25 }, { 1, 0.2 } }, Color = "#FFFFFF", Transparency = { { 0, 0.1 }, { 0.9, 0.2 }, { 1, 1 } }, RotSpeed = { -60, 60 }, Acceleration = { 1, -1, 0.5 }, Drag = 0.3, LightInfluence = 1 },
        },
    },
    bubbles = {
        kind = "point",
        about = "rising bubbles (underwater, potions)",
        emitters = {
            Bubbles = { Texture = TEX_SPARKLE, Rate = 6, Lifetime = { 2, 4 }, Speed = { 2, 4 }, SpreadAngle = { 15, 15 }, EmissionDirection = "Top", Size = { { 0, 0.2 }, { 1, 0.45 } }, Transparency = { { 0, 0.3 }, { 0.8, 0.4 }, { 1, 1 } }, Color = "#CFF6FF", LightEmission = 0.3, Acceleration = { 0, 1, 0 }, Drag = 0.8, RotSpeed = { -40, 40 } },
        },
    },
    light_flash = {
        kind = "point",
        about = "burst: a bright flash sprite (muzzle flash, spell cast); pair with a PointLight tween in scripts",
        emitters = {
            Flash = { burst = 1, Texture = TEX_SPARKLE, Lifetime = { 0.1, 0.15 }, Speed = 0, Size = { { 0, 2 }, { 1, 6 } }, Transparency = { { 0, 0 }, { 1, 1 } }, Color = "#FFFFFF", LightEmission = 1, LightInfluence = 0 },
        },
    },
    beam = {
        kind = "beam",
        about = "glowing beam between two parts (lasers, links, tethers)",
        beam = { Color = { "#7FDBFF", "#B388FF" }, Width0 = 0.6, Width1 = 0.6, LightEmission = 1, LightInfluence = 0, FaceCamera = true, Segments = 12, Transparency = 0.1 },
    },
    trail = {
        kind = "trail",
        about = "motion trail on a moving part (swords, projectiles, dashes)",
        trail = { Lifetime = 0.35, MinLength = 0.05, Color = { "#FFFFFF", "#7FDBFF" }, Transparency = { { 0, 0.2 }, { 1, 1 } }, WidthScale = { { 0, 1 }, { 1, 0 } }, LightEmission = 0.6, FaceCamera = true },
    },
}

-- Scale sizes, speeds, and ranges of an effect by `f`.
local function scaleEffect(inst: Instance, f: number)
    local function scaleSeq(seq: NumberSequence): NumberSequence
        local kps = {}
        for _, kp in ipairs(seq.Keypoints) do
            table.insert(kps, NumberSequenceKeypoint.new(kp.Time, kp.Value * f, kp.Envelope * f))
        end
        return NumberSequence.new(kps)
    end
    if inst:IsA("ParticleEmitter") then
        inst.Size = scaleSeq(inst.Size)
        inst.Speed = NumberRange.new(inst.Speed.Min * f, inst.Speed.Max * f)
        inst.Acceleration *= f
    elseif inst:IsA("Light") then
        (inst :: any).Range *= f
    elseif inst:IsA("Beam") then
        inst.Width0 *= f
        inst.Width1 *= f
    end
end

local function buildEmitter(name: string, props: any, errors: { string }): ParticleEmitter
    local e = Instance.new("ParticleEmitter")
    e.Name = name
    local p = table.clone(props)
    local burst = p.burst
    p.burst = nil
    applyProps(e, p, errors, name, nil, nil)
    if burst then
        e.Rate = 0
        e:SetAttribute("EmitCount", burst)
    end
    return e
end

-- Apply caller overrides to every created instance that has the property.
local function applyOverrides(created: { Instance }, overrides: any, errors: { string })
    if type(overrides) ~= "table" then
        return
    end
    local props = table.clone(overrides)
    local scale = tonumber(props.scale)
    props.scale = nil
    for key, raw in pairs(props) do
        local used = false
        for _, inst in ipairs(created) do
            if readProp(inst, key) then
                local ok, err = setProperty(inst, key, raw)
                if ok then
                    used = true
                else
                    table.insert(errors, `{inst.Name}.{key}: {err}`)
                end
            end
        end
        if not used then
            table.insert(errors, `properties.{key}: no part of this effect has that property`)
        end
    end
    if scale and scale > 0 then
        for _, inst in ipairs(created) do
            scaleEffect(inst, scale)
        end
    end
end

-- The attachment an effect is built into on `parent` (a Part, Attachment, or Model).
local function effectHost(parent: Instance): BasePart?
    if parent:IsA("BasePart") then
        return parent
    end
    if parent:IsA("Model") then
        return (parent :: Model).PrimaryPart or parent:FindFirstChildWhichIsA("BasePart", true) :: BasePart?
    end
    return nil
end

handlers.vfx_create = function(payload)
    local preset = VFX_PRESETS[payload.preset]
    if not preset then
        return { error = "unknown preset: " .. tostring(payload.preset) }
    end
    local name = tostring(payload.name or payload.preset)
    return withRecording("MCP vfx create", function()
        local errors: { string } = {}
        local created: { Instance } = {}
        local root: Instance

        if preset.kind == "beam" then
            local function endpoint(path: any, attName: string): Attachment
                local inst = resolvePath(path)
                if not inst then
                    error("beam end not found: " .. tostring(path))
                end
                if inst:IsA("Attachment") then
                    return inst
                end
                local host = effectHost(inst)
                if not host then
                    error(`{pathOf(inst)} can't hold a beam end (use a Part, Model, or Attachment)`)
                end
                local att = Instance.new("Attachment")
                att.Name = attName
                att.Parent = host
                return att
            end
            local beam = Instance.new("Beam")
            beam.Name = name
            applyProps(beam, preset.beam, errors, name, nil, nil)
            table.insert(created, beam)
            applyOverrides(created, payload.properties, errors)
            if payload.template then
                beam.Parent = ensureChild(game:GetService("ReplicatedStorage"), "Folder", "VFX")
                return withErrors({ path = pathOf(beam), preset = payload.preset, template = true, note = "set Attachment0/Attachment1 in the script that uses it" }, errors)
            end
            local a0 = endpoint(payload.from, name .. "_A0")
            local a1 = endpoint(payload.to, name .. "_A1")
            beam.Attachment0 = a0
            beam.Attachment1 = a1
            beam.Parent = a0.Parent
            return withErrors({ path = pathOf(beam), preset = payload.preset }, errors)
        end

        if preset.kind == "trail" then
            local trail = Instance.new("Trail")
            trail.Name = name
            applyProps(trail, preset.trail, errors, name, nil, nil)
            table.insert(created, trail)
            applyOverrides(created, payload.properties, errors)
            if payload.template then
                trail.Parent = ensureChild(game:GetService("ReplicatedStorage"), "Folder", "VFX")
                return withErrors({ path = pathOf(trail), preset = payload.preset, template = true, note = "the script adds two Attachments to the moving part and sets Attachment0/Attachment1" }, errors)
            end
            local parentInst = resolvePath(payload.parent)
            local host = if parentInst then effectHost(parentInst) else nil
            if not host then
                error("trail needs `parent`: the moving Part (or a Model with parts)")
            end
            local h = host :: BasePart
            local top = Instance.new("Attachment")
            top.Name = name .. "_Top"
            top.Position = Vector3.new(0, h.Size.Y / 2, 0)
            top.Parent = h
            local bottom = Instance.new("Attachment")
            bottom.Name = name .. "_Bottom"
            bottom.Position = Vector3.new(0, -h.Size.Y / 2, 0)
            bottom.Parent = h
            trail.Attachment0 = top
            trail.Attachment1 = bottom
            trail.Parent = h
            return withErrors({ path = pathOf(trail), preset = payload.preset, note = "trails only draw while the part moves" }, errors)
        end

        -- Particle presets.
        local isArea = preset.kind == "area"
        local container: Instance
        if payload.template then
            local folder = ensureChild(game:GetService("ReplicatedStorage"), "Folder", "VFX")
            local old = folder:FindFirstChild(name)
            if old then
                old:Destroy()
            end
            if isArea then
                local part = invisiblePart(name, Vector3.new(80, 1, 80), Vector3.zero)
                container = part
            else
                local att = Instance.new("Attachment")
                att.Name = name
                container = att
            end
            root = container
        else
            local parentInst = if payload.parent then resolvePath(payload.parent) else nil
            if payload.parent and not parentInst then
                error("parent not found: " .. tostring(payload.parent))
            end
            local position = toVector3(payload.position)
            if isArea then
                if parentInst and parentInst:IsA("BasePart") then
                    container = parentInst
                    root = parentInst
                else
                    local pos = position or (if parentInst then (effectHost(parentInst) or workspace.Terrain).Position + Vector3.new(0, 60, 0) else Vector3.new(0, 60, 0))
                    local part = invisiblePart(name, Vector3.new(80, 1, 80), pos)
                    part.Parent = workspace
                    container = part
                    root = part
                end
            elseif parentInst and parentInst:IsA("Attachment") then
                container = parentInst
                root = parentInst
            else
                local host: BasePart
                if parentInst then
                    local h = effectHost(parentInst)
                    if not h then
                        error(`{pathOf(parentInst)} can't hold an effect (use a Part, Model, or Attachment)`)
                    end
                    host = h :: BasePart
                else
                    if not position then
                        error("give `parent` or `position`")
                    end
                    local holder = invisiblePart(name .. "Holder", Vector3.one, position :: Vector3)
                    holder.Parent = workspace
                    host = holder
                end
                local att = Instance.new("Attachment")
                att.Name = name
                att.Parent = host
                container = att
                root = att
            end
        end

        local names = {}
        for emitterName in pairs(preset.emitters) do
            table.insert(names, emitterName)
        end
        table.sort(names)
        for _, emitterName in ipairs(names) do
            local e = buildEmitter(emitterName, preset.emitters[emitterName], errors)
            e.Parent = container
            table.insert(created, e)
        end
        if preset.light then
            local light = Instance.new("PointLight")
            light.Name = name .. "Light"
            applyProps(light, preset.light, errors, "light", nil, nil)
            light.Parent = container
            table.insert(created, light)
        end
        applyOverrides(created, payload.properties, errors)
        if payload.template then
            root.Parent = ensureChild(game:GetService("ReplicatedStorage"), "Folder", "VFX")
        end
        local bursts = 0
        for _, inst in ipairs(created) do
            if inst:GetAttribute("EmitCount") then
                bursts += 1
            end
        end
        local out: any = { path = pathOf(root), preset = payload.preset, emitters = #created, template = payload.template or nil }
        if bursts > 0 then
            out.note = "burst effect: nothing shows until emitted; preview with vfx emit, and in scripts call emitter:Emit(emitter:GetAttribute(\"EmitCount\"))"
        end
        return withErrors(out, errors)
    end)
end

handlers.vfx_emit = function(payload)
    local found, missing = resolveMany(payload.paths)
    local emitters, particles = 0, 0
    for _, inst in ipairs(found) do
        local list: { Instance } = {}
        if inst:IsA("ParticleEmitter") then
            table.insert(list, inst)
        end
        for _, d in ipairs(inst:GetDescendants()) do
            if d:IsA("ParticleEmitter") then
                table.insert(list, d)
            end
        end
        for _, e in ipairs(list) do
            local count = math.clamp(math.floor(tonumber(payload.count) or tonumber(e:GetAttribute("EmitCount")) or 20), 1, 500)
            ;(e :: ParticleEmitter):Emit(count)
            emitters += 1
            particles += count
        end
    end
    local out: any = { ok = emitters > 0, emitters = emitters, particles = particles }
    if #missing > 0 then
        out.errors = { "not found: " .. table.concat(missing, ", ") }
    end
    if emitters == 0 then
        out.error = "no ParticleEmitters under those paths"
    end
    return out
end

handlers.vfx_presets = function(_payload)
    local list = {}
    for name, p in pairs(VFX_PRESETS) do
        local parts = {}
        for emitterName, e in pairs(p.emitters or {}) do
            table.insert(parts, emitterName .. (if e.burst then ` (burst {e.burst})` else ""))
        end
        table.sort(parts)
        table.insert(list, { name = name, kind = p.kind, about = p.about, emitters = if #parts > 0 then parts else nil })
    end
    table.sort(list, function(a, b)
        return a.name < b.name
    end)
    return { presets = list }
end
end -- vfx

-- ---------------------------------------------------------------------------
-- audio
-- ---------------------------------------------------------------------------
do

local audioPreviews: { Instance } = {}

handlers.audio_preview = function(payload)
    local id = math.floor(tonumber(payload.sound_id) or 0)
    if id <= 0 then
        return { error = "sound_id must be a numeric asset id" }
    end
    local sound = Instance.new("Sound")
    sound.Name = "MCP_AudioPreview"
    sound.Archivable = false
    sound.SoundId = "rbxassetid://" .. tostring(id)
    sound.Volume = math.clamp(tonumber(payload.volume) or 0.5, 0, 10)
    local pos = toVector3(payload.position)
    local holder: Instance = sound
    if pos then
        local part = invisiblePart("MCP_AudioPreview", Vector3.one, pos)
        part.Archivable = false
        part.Parent = workspace
        sound.Parent = part
        holder = part
    else
        sound.Parent = SoundService
    end
    local logs = {}
    local conn = LogService.MessageOut:Connect(function(msg)
        if string.find(msg, tostring(id), 1, true) then
            table.insert(logs, msg)
        end
    end)
    local deadline = os.clock() + 8
    while not sound.IsLoaded and os.clock() < deadline and #logs == 0 do
        task.wait(0.1)
    end
    conn:Disconnect()
    if not sound.IsLoaded then
        holder:Destroy()
        return {
            ok = false,
            loaded = false,
            error = if #logs > 0 then logs[1] else "didn't load within 8 s: wrong id, not an audio asset, or not shared with this experience",
        }
    end
    local duration = math.clamp(tonumber(payload.duration) or 3, 0.1, 60)
    -- PlayLocalSound works in Edit mode; a positioned preview plays in 3D instead.
    local playedLocal = not pos and pcall(function()
        SoundService:PlayLocalSound(sound)
    end)
    if not playedLocal then
        sound:Play()
    end
    table.insert(audioPreviews, holder)
    task.delay(duration, function()
        if holder.Parent then
            holder:Destroy()
        end
    end)
    local info: any = nil
    pcall(function()
        info = MarketplaceService:GetProductInfoAsync(id)
    end)
    return {
        ok = true,
        loaded = true,
        length = r3(sound.TimeLength),
        name = if info then info.Name else nil,
        creator = if info and info.Creator then info.Creator.Name else nil,
        playing_for = duration,
    }
end

handlers.audio_stop = function(_payload)
    local stopped = 0
    for _, inst in ipairs(audioPreviews) do
        if inst.Parent then
            inst:Destroy()
            stopped += 1
        end
    end
    table.clear(audioPreviews)
    return { ok = true, stopped = stopped }
end

local SOUND_EFFECTS: { [string]: string } = {
    reverb = "ReverbSoundEffect",
    equalizer = "EqualizerSoundEffect",
    compressor = "CompressorSoundEffect",
    echo = "EchoSoundEffect",
    chorus = "ChorusSoundEffect",
    distortion = "DistortionSoundEffect",
    flange = "FlangeSoundEffect",
    pitchshift = "PitchShiftSoundEffect",
    pitch_shift = "PitchShiftSoundEffect",
    tremolo = "TremoloSoundEffect",
}

local function addSoundEffects(parent: Instance, effects: any, errors: { string }, label: string)
    for i, fx in ipairs(listOf(effects)) do
        local className = if type(fx) == "table" then SOUND_EFFECTS[string.lower(tostring(fx.type))] else nil
        if not className then
            table.insert(errors, `{label}.effects[{i}]: type must be Reverb, Equalizer, Compressor, Echo, Chorus, Distortion, Flange, PitchShift, or Tremolo`)
            continue
        end
        local e = Instance.new(className)
        local props = table.clone(fx)
        props.type = nil
        applyProps(e, props, errors, `{label}.{className}`, nil, nil)
        e.Parent = parent
    end
end

local function soundGroup(name: string): Instance
    local existing = SoundService:FindFirstChild(name)
    if existing and existing:IsA("SoundGroup") then
        return existing
    end
    local g = Instance.new("SoundGroup")
    g.Name = name
    g.Parent = SoundService
    return g
end

handlers.audio_create = function(payload)
    return withRecording("MCP audio create", function()
        local errors: { string } = {}
        local groups, sounds = {}, {}
        for i, gs in ipairs(listOf(payload.groups)) do
            if type(gs) ~= "table" or type(gs.name) ~= "string" then
                table.insert(errors, `groups[{i}]: needs name`)
                continue
            end
            local g = soundGroup(gs.name)
            if gs.volume ~= nil then
                setProperty(g, "Volume", gs.volume)
            end
            if gs.effects then
                addSoundEffects(g, gs.effects, errors, gs.name)
            end
            table.insert(groups, pathOf(g))
        end
        for i, item in ipairs(listOf(payload.items)) do
            if type(item) ~= "table" or item.sound_id == nil then
                table.insert(errors, `items[{i}]: needs sound_id`)
                continue
            end
            local parent = resolvePath(item.parent or "SoundService")
            if not parent then
                table.insert(errors, `items[{i}]: parent not found: {item.parent}`)
                continue
            end
            local s = Instance.new("Sound")
            local label = tostring(item.name or `items[{i}]`)
            s.Name = tostring(item.name or "Sound")
            local props: { [string]: any } = { SoundId = item.sound_id, Volume = item.volume or 0.5, Looped = item.looped == true }
            if item.playback_speed ~= nil then
                props.PlaybackSpeed = item.playback_speed
            end
            if type(item.rolloff) == "table" then
                props.RollOffMinDistance = item.rolloff.min
                props.RollOffMaxDistance = item.rolloff.max
                props.RollOffMode = item.rolloff.mode
            end
            applyProps(s, props, errors, label, nil, nil)
            applyProps(s, item.properties, errors, label, nil, nil)
            if type(item.group) == "string" then
                s.SoundGroup = soundGroup(item.group) :: SoundGroup
            end
            addSoundEffects(s, item.effects, errors, label)
            s.Parent = parent
            local spatial = parent:IsA("BasePart") or parent:IsA("Attachment")
            table.insert(sounds, { path = pathOf(s), spatial = spatial })
        end
        return withErrors({ sounds = sounds, groups = groups }, errors)
    end)
end

handlers.audio_inspect = function(payload)
    local root = resolvePath(payload.root or "game")
    if not root then
        return { error = "root not found: " .. tostring(payload.root) }
    end
    local sounds, groups = {}, {}
    local total = 0
    for _, d in ipairs(root:GetDescendants()) do
        if d:IsA("Sound") then
            total += 1
            if #sounds < 150 then
                local s = d :: Sound
                local parent = s.Parent
                table.insert(sounds, {
                    path = pathOf(s),
                    id = string.match(s.SoundId, "%d+"),
                    volume = r3(s.Volume),
                    looped = s.Looped or nil,
                    playing = s.Playing or nil,
                    group = if s.SoundGroup then s.SoundGroup.Name else nil,
                    spatial = if parent and (parent:IsA("BasePart") or parent:IsA("Attachment")) then true else nil,
                })
            end
        elseif d:IsA("SoundGroup") then
            local fx = {}
            for _, c in ipairs(d:GetChildren()) do
                if c:IsA("SoundEffect") then
                    table.insert(fx, c.ClassName)
                end
            end
            table.insert(groups, { path = pathOf(d), volume = r3((d :: SoundGroup).Volume), effects = if #fx > 0 then fx else nil })
        end
    end
    return { sounds = sounds, total = total, groups = groups }
end
end -- audio

-- ---------------------------------------------------------------------------
-- asset: info, insert and scan (collected for the server's vetting judge),
-- image ids, EditableMesh import
-- ---------------------------------------------------------------------------
do

handlers.get_asset_info = function(payload)
    local id = tonumber(payload.asset_id)
    if not id then
        return { error = "asset_id must be a number" }
    end
    local infoType = if payload.info_type == "Bundle" then Enum.InfoType.Bundle else Enum.InfoType.Asset
    local ok, info = pcall(function()
        return MarketplaceService:GetProductInfoAsync(id, infoType)
    end)
    if not ok then
        ok, info = pcall(function()
            return MarketplaceService:GetProductInfo(id, infoType)
        end)
    end
    if not ok then
        return { error = "GetProductInfo failed: " .. tostring(info) }
    end
    local typeName: string? = nil
    for _, item in ipairs(Enum.AssetType:GetEnumItems()) do
        if item.Value == info.AssetTypeId then
            typeName = item.Name
            break
        end
    end
    return {
        ok = true,
        id = id,
        name = info.Name,
        -- whole (up to TEXT_SCAN_CAP) when the server asks (scan): it scans it for lures, then cuts it to 300 bytes
        description = if type(info.Description) == "string" then (vetCut(info.Description, if payload.scan == true then TEXT_SCAN_CAP else 300)) else nil,
        creator = if info.Creator then info.Creator.Name else nil,
        -- "User" or "Group" and the user or group id, for comparing with plugin_info's
        creator_id = if info.Creator then info.Creator.CreatorTargetId else nil,
        creator_type = if info.Creator and info.Creator.CreatorType ~= nil then tostring(info.Creator.CreatorType) else nil,
        asset_type = typeName or info.AssetTypeId,
        price = info.PriceInRobux,
        is_for_sale = info.IsForSale,
    }
end

-- -- Vetting (security-01): collect, plan, insert, release, scan --
-- The plugin holds no rules. It collects plain data (classes, names,
-- attributes, a few properties, script sources) and the server judges it
-- (server/lib/vet.mjs). Collection fails closed: what a cap or the byte budget
-- cuts is marked, and an error fails the whole command.

local VET_BUDGET = 6 * 1024 * 1024 -- encoded JSON bytes per collect; the bridge takes 8 MB
local VET_MAX_NODES = 20000
local VET_STRING_CAP = 4096 -- names, attribute strings, Value, Text
local VET_SOURCE_CAP = 256 * 1024

-- What strip removes: scripts and the pieces that serve them (the
-- asset-vetting skill's SCRIPT_PARTS), and PackageLinks. IsA matches subclasses.
local SCRIPT_PARTS = {
    "LuaSourceContainer", "ProximityPrompt", "ClickDetector", "Sound",
    "BaseRemoteEvent", "RemoteFunction", "BindableEvent", "BindableFunction", "PackageLink",
}

-- A string for the judge: capped, then escaped. Returns text, cut, escaped.
local function vetString(s: string, cap: number): (string, boolean, boolean)
    local cut, truncated = vetCut(s, cap)
    local text, invalid = vetEscape(cut)
    return text, truncated, invalid
end

-- An instance's full path for a result, with invalid UTF-8 in a name shown as
-- \xHH so the result still encodes.
local function vetPath(inst: Instance?): string?
    local p = pathOf(inst)
    return if p then (vetEscape(p)) else nil
end

-- A property or attribute value as plain JSON data (NaN and inf as strings),
-- with vetString's flags.
local function vetValue(v: any): (any, boolean, boolean)
    local t = typeof(v)
    if t == "string" then
        return vetString(v, VET_STRING_CAP)
    elseif t == "number" then
        if v ~= v or v == math.huge or v == -math.huge then
            return tostring(v), false, false
        end
        return v, false, false
    elseif t == "boolean" or v == nil then
        return v, false, false
    elseif t == "EnumItem" then
        return v.Name, false, false
    elseif t == "Instance" then
        return vetString(v:GetFullName(), VET_STRING_CAP)
    end
    return vetString(tostring(v), VET_STRING_CAP)
end

-- One collector node: {i, parent_i, class, name, attributes?, props?, source?}
-- plus flags for what was cut (truncated, source_truncated), unreadable
-- (source_unreadable) or escaped (invalid_utf8).
local function vetRecord(inst: Instance, i: number, parentI: number?, isRoot: boolean): any
    local node: any = { i = i, parent_i = parentI, class = inst.ClassName }
    local cut, bad = false, false
    local function keep(value: any, c: boolean, b: boolean): any
        cut = cut or c
        bad = bad or b
        return value
    end
    node.name = keep(vetString(inst.Name, VET_STRING_CAP))
    local attrs = inst:GetAttributes()
    if next(attrs) ~= nil then
        local out = {}
        for k, v in attrs do
            out[keep(vetString(k, VET_STRING_CAP))] = keep(vetValue(v))
        end
        node.attributes = out
    end
    local names: { string } = if inst:IsA("LuaSourceContainer") then { "RunContext", "Enabled" }
        elseif inst:IsA("ValueBase") then { "Value", "MinValue", "MaxValue" }
        elseif inst:IsA("GuiObject") then { "Text", "PlaceholderText" }
        elseif inst:IsA("BasePart") then { "Transparency", "CanCollide" }
        elseif inst:IsA("PackageLink") then { "AutoUpdate", "PackageId" }
        elseif inst:IsA("ProximityPrompt") then { "ActionText", "ObjectText" }
        elseif inst:IsA("Tool") then { "ToolTip" }
        else {}
    local props: { [string]: any } = {}
    for _, p in names do
        local ok, v = readProp(inst, p)
        if ok then
            props[p] = keep(vetValue(v))
        end
    end
    local okBox, boxed = readProp(inst, "Sandboxed")
    if okBox and (boxed == true or isRoot) then
        props.Sandboxed = boxed
    end
    if next(props) ~= nil then
        node.props = props
    end
    if inst:IsA("LuaSourceContainer") then
        local src = readScriptSource(inst)
        if src then
            local text, srcCut, srcBad = vetString(src, VET_SOURCE_CAP)
            node.source = text
            node.source_truncated = if srcCut then true else nil
            bad = bad or srcBad
        else
            node.source_unreadable = true
        end
    end
    node.truncated = if cut then true else nil
    node.invalid_utf8 = if bad then true else nil
    return node
end

-- A collect: nodes counted against the byte budget as `encode` writes them.
-- Only scans cap the node count (they page); an insert stops at the budget.
local function newVetCollect(encode: (any) -> string, budget: number?, maxNodes: number?): any
    return { nodes = {}, bytes = 2, budget = budget or VET_BUDGET, maxNodes = maxNodes or math.huge, encode = encode, full = false }
end

-- Adds `node` when it fits the budget and the node cap; false, with `full` set, when not.
local function vetAddNode(c: any, node: any): boolean
    if c.full then
        return false
    end
    local size = #c.encode(node) + 1
    if #c.nodes >= c.maxNodes or c.bytes + size > c.budget then
        c.full = true
        return false
    end
    c.bytes += size
    table.insert(c.nodes, node)
    return true
end

-- Collects a loaded (unparented) asset for the judge, and lists every instance
-- for planInsert as {i, parent_i, class, script_part, code}. Each script is stamped
-- MCP_ScriptId = i first, so findings name it even when names repeat. The
-- collect stops at the budget (`full`: too large to vet); the list doesn't.
local function vetCollectRoots(roots: { Instance }, base: string): (any, { any }, { Instance })
    local c = newVetCollect(function(v: any): string
        return HttpService:JSONEncode(v)
    end)
    local list: { any } = {}
    local byI: { Instance } = {}
    local indexOf: { [Instance]: number } = {}
    for _, root in roots do
        local all = root:GetDescendants()
        table.insert(all, 1, root)
        for _, inst in all do
            local i = #byI + 1
            byI[i] = inst
            indexOf[inst] = i
            local parentI = if inst == root then nil else indexOf[inst.Parent :: Instance]
            local part = false
            for _, cls in SCRIPT_PARTS do
                if inst:IsA(cls) then
                    part = true
                    break
                end
            end
            list[i] = { i = i, parent_i = parentI, class = inst.ClassName, script_part = part, code = inst:IsA("LuaSourceContainer") }
            if inst:IsA("LuaSourceContainer") then
                inst:SetAttribute("MCP_ScriptId", i)
            end
            if not c.full then
                local node = vetRecord(inst, i, parentI, inst == root)
                if inst == root then
                    node.base = base
                end
                vetAddNode(c, node)
            end
        end
    end
    return c, list, byI
end

-- What an insert does to an asset, from vetCollectRoots' list (parents first).
-- mode: "strip" | "quarantine" | "keep". Returns {place = "target" |
-- "quarantine" | "none", destroy, reparent = {{i, to}}, orphaned, disable,
-- inert, release}. strip removes the script parts after moving their other
-- children up to the nearest ancestor that stays (orphaned: none stays);
-- quarantine, and keep for an asset the user doesn't own, disables Scripts and
-- LocalScripts and removes PackageLinks and any other code that has no Enabled
-- (AuroraScript); keep for an owned asset changes nothing.
local function planInsert(nodes: { any }, mode: string, owned: boolean): any
    local plan = { place = "target", destroy = {}, reparent = {}, orphaned = {}, disable = {}, inert = {}, release = false }
    if mode == "keep" and owned then
        return plan
    end
    if mode ~= "strip" then
        plan.place = "quarantine"
        plan.release = mode == "keep"
        for _, n in nodes do
            if n.class == "Script" or n.class == "LocalScript" then
                table.insert(plan.disable, n.i)
            elseif n.class == "ModuleScript" then
                table.insert(plan.inert, n.i)
            elseif n.class == "PackageLink" or n.code then
                table.insert(plan.destroy, n.i)
            end
        end
        return plan
    end
    local gone: { [number]: boolean } = {}
    local lost: { [number]: boolean } = {}
    local parentOf: { [number]: number } = {}
    local rootLeft = false
    for _, n in nodes do
        local p = n.parent_i
        if p then
            parentOf[n.i] = p
        end
        if n.script_part then
            gone[n.i] = true
            table.insert(plan.destroy, n.i)
        elseif p == nil then
            rootLeft = true
        elseif lost[p] then
            lost[n.i] = true
        elseif gone[p] then
            local to = parentOf[p]
            while to and gone[to] do
                to = parentOf[to]
            end
            if to then
                table.insert(plan.reparent, { i = n.i, to = to })
            else
                table.insert(plan.orphaned, n.i)
                lost[n.i] = true
            end
        end
    end
    plan.place = if rootLeft then "target" else "none"
    return plan
end

-- Product info per asset id; successes are cached.
local productInfoCache: { [number]: any } = {}
local function assetProductInfo(assetId: number): any
    if productInfoCache[assetId] then
        return productInfoCache[assetId]
    end
    local ok, info = pcall(function()
        return MarketplaceService:GetProductInfoAsync(assetId)
    end)
    if ok and type(info) == "table" then
        productInfoCache[assetId] = info
        return info
    end
    return nil
end

-- Owned: loaded through LoadAsset (it takes only the user's or Roblox's assets)
-- and made by the user, the place's owning group, or Roblox (user 1; group 1
-- is not Roblox). GetObjects, or a creator that can't be read, is not owned.
local function assetOwned(info: any, via: string?, userId: number?, groupId: number?): boolean
    if via ~= "LoadAsset" or type(info) ~= "table" or type(info.Creator) ~= "table" then
        return false
    end
    local creatorId = info.Creator.CreatorTargetId
    if info.Creator.CreatorType == "User" then
        return creatorId == 1 or (userId ~= nil and creatorId == userId)
    elseif info.Creator.CreatorType == "Group" then
        return groupId ~= nil and creatorId == groupId
    end
    return false
end

-- An asset's top-level instances, unparented, and how they came: "LoadAsset"
-- or "GetObjects". LoadAsset only loads assets the user or Roblox owns; a free
-- Creator Store asset by anyone else comes through GetObjects, which a plugin
-- may call for any asset the user can take.
local function loadAssetRoots(assetId: number): ({ Instance }?, string?, string?)
    local okLoad, container = pcall(function()
        return InsertService:LoadAsset(assetId)
    end)
    if okLoad and container then
        local roots = container:GetChildren()
        for _, root in ipairs(roots) do
            root.Parent = nil
        end
        container:Destroy()
        if #roots > 0 then
            return roots, "LoadAsset", nil
        end
    end
    -- GetObjects would also load a Studio plugin's script into the place.
    local info = assetProductInfo(assetId)
    if info and info.AssetTypeId == Enum.AssetType.Plugin.Value then
        return nil, nil, "it's a Studio plugin, which the user installs from the Creator Store"
    end
    local okGet, objects = pcall(function()
        return game:GetObjects("rbxassetid://" .. assetId)
    end)
    if okGet and #objects > 0 then
        return objects, "GetObjects", nil
    end
    local loadErr = if okLoad then "no instances" else tostring(container)
    local getErr = if okGet then "no instances" else tostring(objects)
    return nil, nil, `LoadAsset: {loadErr}; GetObjects: {getErr}`
end

-- asset_insert {assetId, parent, scripts?, uploaded?, retry?, name?}: loads the
-- asset unparented, collects it for the judge, applies the scripts mode (strip,
-- quarantine, keep; the default is keep for uploads and owned assets, strip
-- otherwise), stamps its provenance, and parents it in one recording. uploaded
-- and retry wait out moderation (~10 s). The server judges `collect`, then
-- stamps the verdict or releases the asset from quarantine with asset_release
-- (server/lib/asset-vet.mjs). An error before anything is placed carries
-- placed = "none". Paths are escaped (vetPath) so the result always encodes.
handlers.asset_insert = function(payload)
    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent), placed = "none" }
    end
    local id = tonumber(payload.assetId)
    if not id then
        return { error = "asset id must be numeric", placed = "none" }
    end
    local mode = payload.scripts
    if mode ~= nil and mode ~= "strip" and mode ~= "quarantine" and mode ~= "keep" then
        return { error = "scripts must be strip, quarantine or keep", placed = "none" }
    end
    local retries = if payload.uploaded or payload.retry then 6 else 1
    local roots: { Instance }? = nil
    local via: string? = nil
    local lastErr: string? = nil
    for attempt = 1, retries do
        roots, via, lastErr = loadAssetRoots(id)
        if roots then
            break
        end
        if attempt < retries then
            task.wait(1.5)
        end
    end
    if not roots then
        return {
            error = `couldn't load asset {id} ({lastErr}). It may be paid and not owned (only the user can buy it on the Creator Store), private, still in moderation, or not an instance: use Audio ids with audio create, Video ids in a VideoFrame, fonts in a FontFace.`,
            placed = "none",
        }
    end
    local loaded = roots :: { Instance }
    local info = assetProductInfo(id)
    local okUser, userId = pcall(function(): number
        return (game:GetService("StudioService") :: any):GetUserId()
    end)
    local groupId = if game.CreatorType == Enum.CreatorType.Group then game.CreatorId else nil
    local owned = assetOwned(info, via, if okUser then userId else nil, groupId)
    local chosen: string = mode or (if payload.uploaded or owned then "keep" else "strip")
    local quarantined = chosen == "quarantine" or (chosen == "keep" and not owned)
    local base = if quarantined then `ServerStorage.Quarantine_{id}` else (vetPath(parent) or "")
    if type(payload.name) == "string" and payload.name ~= "" then
        for _, child in loaded do
            if child:IsA("BasePart") then
                child.Name = payload.name
            end
        end
    end
    local collect, list, byI = vetCollectRoots(loaded, base)
    local plan = planInsert(list, chosen, owned)
    local function under(inst: Instance): string
        return (vetEscape(if base == "" then inst:GetFullName() else `{base}.{inst:GetFullName()}`))
    end

    -- strip and quarantine edit the unparented asset, outside the recording
    local orphaned: { string } = {}
    for _, m in plan.reparent do
        if not pcall(function()
            byI[m.i].Parent = byI[m.to]
        end) then
            table.insert(orphaned, under(byI[m.i]))
        end
    end
    for _, i in plan.orphaned do
        table.insert(orphaned, under(byI[i]))
    end
    local removed: { [string]: number } = {}
    local removedPaths: { string } = {}
    local gone: { [number]: boolean } = {}
    for _, i in plan.destroy do
        local inst = byI[i]
        gone[i] = true
        local node = collect.nodes[i]
        if node and node.i == i then
            node.removed = true -- the judge reports a removed PackageLink as package_link
        end
        removed[inst.ClassName] = (removed[inst.ClassName] or 0) + 1
        if #removedPaths < 100 then
            table.insert(removedPaths, under(inst))
        end
    end
    for k = #plan.destroy, 1, -1 do
        byI[plan.destroy[k]]:Destroy()
    end
    for _, i in plan.disable do
        local s = byI[i] :: any
        s:SetAttribute("MCP_WasEnabled", s.Enabled == true)
        s.Enabled = false
    end

    -- provenance, then parenting in one recording
    local survivors: { Instance } = {}
    for _, n in list do
        if n.parent_i == nil and not gone[n.i] then
            table.insert(survivors, byI[n.i])
        end
    end
    local token = HttpService:GenerateGUID(false)
    local creator = if info and type(info.Creator) == "table" then info.Creator.Name else nil
    for _, root in survivors do
        root:SetAttribute("SourceAssetId", id)
        if type(creator) == "string" then
            root:SetAttribute("SourceCreator", creator)
        end
        root:SetAttribute("VetVerdict", "pending")
        root:SetAttribute("MCP_InsertToken", token)
    end
    local container: Instance? = nil
    if #survivors > 0 then
        container = withRecording("MCP asset insert", function()
            local into = parent
            if quarantined then
                local storage = game:GetService("ServerStorage")
                local found = storage:FindFirstChild(`Quarantine_{id}`)
                if found and found:IsA("Folder") then
                    into = found
                else
                    local folder = Instance.new("Folder")
                    folder.Name = `Quarantine_{id}`
                    folder.Parent = storage
                    into = folder
                end
            end
            for _, root in survivors do
                root.Parent = into
            end
            return into
        end)
    end

    local paths: { string } = {}
    local image: string? = nil
    for _, root in survivors do
        table.insert(paths, vetPath(root) :: string)
        if root:IsA("Decal") and (root :: Decal).Texture ~= "" then
            image = (vetEscape((root :: Decal).Texture))
        end
    end
    local inert: { string } = {}
    for _, i in plan.inert do
        if #inert < 100 then
            table.insert(inert, vetPath(byI[i]) :: string)
        end
    end
    return {
        ok = true,
        asset_id = id,
        via = via,
        owned = owned,
        creator = creator,
        scripts = chosen,
        placed = if #survivors == 0 then "none" elseif quarantined then "quarantine" else "target",
        container = vetPath(container),
        target = vetPath(parent),
        token = token,
        inserted = paths,
        image = image,
        removed = if next(removed) then removed else nil,
        removed_paths = if #removedPaths > 0 then removedPaths else nil,
        orphaned = if #orphaned > 0 then orphaned else nil,
        disabled = if #plan.disable > 0 then #plan.disable else nil,
        inert = if #inert > 0 then inert else nil,
        release = plan.release and #survivors > 0,
        note = if #survivors == 0 then "the asset's root is a script or a part that only serves scripts, so nothing was inserted" else nil,
        collect = { root = base, nodes = collect.nodes, too_large_to_vet = if collect.full then true else nil },
    }
end

-- asset_release {container, token, verdict, parent?}: stamps VetVerdict on the
-- roots one insert placed in `container` (found by their MCP_InsertToken).
-- With `parent`, also moves them there out of quarantine and restores the
-- Enabled values stamped at quarantine time. One recording.
handlers.asset_release = function(payload)
    local container = resolvePath(payload.container)
    if not container or container == game then
        return { error = "container not found: " .. tostring(payload.container) }
    end
    if type(payload.token) ~= "string" or payload.token == "" then
        return { error = "token is required" }
    end
    local target: Instance? = nil
    if payload.parent ~= nil then
        target = resolvePath(payload.parent)
        if not target then
            return { error = "parent not found: " .. tostring(payload.parent) }
        end
    end
    local roots: { Instance } = {}
    for _, child in (container :: Instance):GetChildren() do
        if child:GetAttribute("MCP_InsertToken") == payload.token then
            table.insert(roots, child)
        end
    end
    if #roots == 0 then
        return { error = `no asset from that insert under {payload.container}` }
    end
    local verdict = tostring(payload.verdict or "")
    return withRecording("MCP asset release", function()
        local paths: { string } = {}
        for _, root in roots do
            root:SetAttribute("VetVerdict", verdict)
            root:SetAttribute("MCP_InsertToken", nil)
            if target then
                root.Parent = target
                local all = root:GetDescendants()
                table.insert(all, root)
                for _, d in all do
                    local was = d:GetAttribute("MCP_WasEnabled")
                    if type(was) == "boolean" and (d:IsA("Script") or d:IsA("LocalScript")) then
                        (d :: any).Enabled = was
                        d:SetAttribute("MCP_WasEnabled", nil)
                    end
                end
            end
            table.insert(paths, vetPath(root) :: string)
        end
        local folder = container :: Instance
        if target and string.sub(folder.Name, 1, 11) == "Quarantine_" and #folder:GetChildren() == 0 then
            folder:Destroy()
        end
        return { ok = true, roots = paths, released = target ~= nil, verdict = verdict }
    end)
end

-- -- script lint's feed (gameplay-01): asset_collect with scripts_only --
-- Every script under the roots (path, class, where it runs, its text) and every
-- remote, for the server's rules (server/lib/luau-lint.mjs), with a collect's
-- budget, node cap, string escaping and paging. Nothing here judges the code.
local collectScriptsOnly: (any) -> any
do

-- The roots when the call names none: script_grep's services and four more.
local LINT_ROOTS = {
    "Workspace", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer",
    "Lighting", "SoundService", "ReplicatedFirst", "Teams", "Chat", "TextChatService",
}

-- Where a script runs: "module", "inert" (disabled, or where placementWarning
-- says it can't run), "client" or "server", from its container, RunContext and Enabled.
local function scriptRuns(inst: Instance): string
    if inst:IsA("ModuleScript") then
        return "module"
    end
    local okEnabled, enabled = readProp(inst, "Enabled")
    if okEnabled and enabled == false then
        return "inert"
    end
    local function under(name: string): boolean
        local ok, svc = pcall(function()
            return game:FindService(name)
        end)
        if not ok or not svc then
            return false
        end
        return inst:IsDescendantOf(svc)
    end
    if inst:IsA("LocalScript") then
        if under("ServerScriptService") or under("ServerStorage") or under("ReplicatedStorage") then
            return "inert"
        end
        if under("Workspace") and not inst:FindFirstAncestorWhichIsA("Tool") then
            return "inert"
        end
        return "client"
    end
    local okCtx, ctx = readProp(inst, "RunContext")
    if okCtx and ctx == Enum.RunContext.Server then
        return "server"
    elseif okCtx and ctx == Enum.RunContext.Client then
        return if under("ServerScriptService") or under("ServerStorage") then "inert" else "client"
    end
    if under("ReplicatedStorage") or under("ServerStorage") or under("StarterPlayer") or under("StarterGui") or under("ReplicatedFirst") or under("StarterPack") then
        return "inert"
    end
    return "server"
end

-- The script's place among its siblings of the same name (1-based), or nil when the name is unique.
local function siblingOrdinal(inst: Instance): number?
    local parent = inst.Parent
    if not parent then
        return nil
    end
    local n, at = 0, nil
    for _, sib in parent:GetChildren() do
        if sib.Name == inst.Name then
            n += 1
            if sib == inst then
                at = n
            end
        end
    end
    return if n > 1 then at else nil
end

-- One node: {i, class, path} for a remote; a script adds run_context, enabled,
-- runs, script_id (MCP_ScriptId), ordinal and source, or source_unreadable;
-- source_truncated and invalid_utf8 mark what the cap cut or escaped.
local function lintNode(inst: Instance, i: number): any
    local node: any = { i = i, class = inst.ClassName, path = vetPath(inst) }
    if not inst:IsA("LuaSourceContainer") then
        return node
    end
    local okCtx, ctx = readProp(inst, "RunContext")
    node.run_context = if okCtx and typeof(ctx) == "EnumItem" then ctx.Name else nil
    local okEnabled, enabled = readProp(inst, "Enabled")
    node.enabled = if okEnabled and type(enabled) == "boolean" then enabled else nil
    node.runs = scriptRuns(inst)
    local id = inst:GetAttribute("MCP_ScriptId")
    node.script_id = if type(id) == "number" then id elseif type(id) == "string" then (vetString(id, 64)) else nil
    node.ordinal = siblingOrdinal(inst)
    local src = readScriptSource(inst)
    if src then
        local text, cut, bad = vetString(src, VET_SOURCE_CAP)
        node.source = text
        node.source_truncated = if cut then true else nil
        node.invalid_utf8 = if bad then true else nil
    else
        node.source_unreadable = true
    end
    return node
end

-- The scripts and remotes under the roots (payload.roots, else LINT_ROOTS),
-- depth first and each once, and the roots that didn't resolve.
local function lintTargets(payload: any): ({ Instance }, { string })
    local roots: { Instance } = {}
    local missing: { string } = {}
    if type(payload.roots) == "table" and #payload.roots > 0 then
        for _, p in payload.roots do
            local inst = if type(p) == "string" then resolvePath(p) else nil
            if inst and inst ~= game then
                table.insert(roots, inst)
            else
                table.insert(missing, tostring(p))
            end
        end
    else
        for _, name in LINT_ROOTS do
            local ok, svc = pcall(function()
                return game:FindService(name)
            end)
            if ok and svc then
                table.insert(roots, svc)
            end
        end
    end
    local list: { Instance } = {}
    local seen: { [Instance]: boolean } = {}
    for _, root in roots do
        local all = root:GetDescendants()
        table.insert(all, 1, root)
        for _, inst in all do
            if not seen[inst] and (inst:IsA("LuaSourceContainer") or inst:IsA("BaseRemoteEvent") or inst:IsA("RemoteFunction")) then
                seen[inst] = true
                table.insert(list, inst)
            end
        end
    end
    return list, missing
end

-- asset_collect {scripts_only: true, roots?, cursor?, mark?}: one page of the
-- feed, paged by `cursor` and `mark` as a collect is.
local function collectScripts(payload: any): any
    local list, missing = lintTargets(payload)
    local start = 1
    if payload.cursor ~= nil then
        local n = tonumber(payload.cursor)
        local prev = if n and n == math.floor(n) and n >= 2 and n <= #list then list[n - 1] else nil
        if not prev or type(payload.mark) ~= "string" or prev:GetDebugId() ~= payload.mark then
            return { error = "the cursor doesn't match the place's scripts (they changed since the last page): lint again" }
        end
        start = n :: number
    end
    local c = newVetCollect(function(v: any): string
        return HttpService:JSONEncode(v)
    end, nil, VET_MAX_NODES)
    local nextCursor: number? = nil
    local i = start
    while i <= #list do
        local node = lintNode(list[i], i)
        if not vetAddNode(c, node) then
            if #c.nodes == 0 then
                -- one script over the whole budget: send it unread, and go on after it
                table.insert(c.nodes, {
                    i = i, class = node.class, path = (vetCut(node.path or "", 1000)), runs = node.runs,
                    source_unreadable = if node.runs then true else nil, truncated = true,
                })
                i += 1
            end
            nextCursor = if i <= #list then i else nil
            break
        end
        i += 1
    end
    local mark = if nextCursor then list[nextCursor - 1]:GetDebugId() else nil
    return { ok = true, scripts_only = true, nodes = c.nodes, total = #list, cursor = nextCursor, mark = mark, missing = if #missing > 0 then missing else nil }
end

collectScriptsOnly = collectScripts
end

-- asset_collect {path, cursor?, mark?}: collects the subtree at `path` in place
-- for the judge, depth first. A page stops at the byte budget or the node cap;
-- `cursor` is the index of the first node not sent (nil when done) and `mark`
-- the debug id of the last node sent. A next page whose mark no longer matches
-- (the subtree changed) is an error. Nodes whose parent is in an earlier page
-- carry `base`, their parent's path.
handlers.asset_collect = function(payload)
    if payload.scripts_only == true then
        return collectScriptsOnly(payload)
    end
    local root = resolvePath(payload.path)
    if not root then
        return { error = "path not found: " .. tostring(payload.path) }
    elseif root == game then
        return { error = "path is required: a service or an instance, not the whole game" }
    end
    local list = root:GetDescendants()
    table.insert(list, 1, root)
    local indexOf: { [Instance]: number } = {}
    for i, inst in list do
        indexOf[inst] = i
    end
    local c = newVetCollect(function(v: any): string
        return HttpService:JSONEncode(v)
    end, nil, VET_MAX_NODES)
    local start = 1
    if payload.cursor ~= nil then
        local n = tonumber(payload.cursor)
        local prev = if n and n == math.floor(n) and n >= 2 and n <= #list then list[n - 1] else nil
        if not prev or type(payload.mark) ~= "string" or prev:GetDebugId() ~= payload.mark then
            return { error = "the cursor doesn't match this subtree (it changed since the last page): scan again without a cursor" }
        end
        start = n :: number
    end
    local nextCursor: number? = nil
    local i = start
    while i <= #list do
        local inst = list[i]
        local parentI = if i == 1 then nil else indexOf[inst.Parent :: Instance]
        local node = vetRecord(inst, i, parentI, i == 1)
        if i == 1 then
            node.base = if root.Parent and root.Parent ~= game then vetPath(root.Parent) else ""
        elseif parentI == nil or parentI < start then
            node.base = vetPath(inst.Parent)
        end
        if not vetAddNode(c, node) then
            if #c.nodes == 0 then
                -- one instance over the whole budget: send it cut, and go on after it
                local stub: any = { i = i, parent_i = node.parent_i, base = node.base, class = node.class, name = (vetCut(node.name, 200)), truncated = true }
                if inst:IsA("LuaSourceContainer") then
                    stub.source_unreadable = true -- a script cut whole was not read
                end
                table.insert(c.nodes, stub)
                i += 1
            end
            nextCursor = if i <= #list then i else nil
            break
        end
        i += 1
    end
    local mark = if nextCursor then list[nextCursor - 1]:GetDebugId() else nil
    return { ok = true, root = vetPath(root), nodes = c.nodes, total = #list, cursor = nextCursor, mark = mark }
end

-- A Decal asset id -> the image id that ImageLabel.Image / Texture need.
handlers.resolve_image_id = function(payload)
    local decalId = tonumber(payload.decal_id)
    if not decalId then
        return { error = "decal_id must be numeric" }
    end
    local lastErr: any = nil
    for attempt = 1, 6 do
        local ok, model = pcall(function()
            return InsertService:LoadAsset(decalId)
        end)
        if ok and model then
            local decal = model:FindFirstChildWhichIsA("Decal", true)
            local texture = if decal then (decal :: Decal).Texture else nil
            model:Destroy()
            local imageId = if texture then string.match(texture, "%d+$") or string.match(texture, "id=(%d+)") else nil
            if imageId then
                return { ok = true, decal_id = decalId, image_id = tonumber(imageId) }
            end
            lastErr = "the asset has no Decal texture"
            break
        end
        lastErr = model
        if attempt < 6 then
            task.wait(2)
        end
    end
    return { error = "couldn't resolve the image id: " .. tostring(lastErr) }
end

-- Module-level EditableMesh batch sessions.
local emSessions: { [string]: { em: any, vertMap: { [number]: number } } } = {}

-- editable_mesh_build: assemble an AssetService EditableMesh across batches,
-- then CreateMeshPartAsync it into the workspace (asset import without Open Cloud).
handlers.editable_mesh_build = function(payload)
    local sessionId = tostring(payload.sessionId)
    local session = emSessions[sessionId]
    if not session then
        local ok, em = pcall(function()
            return AssetService:CreateEditableMesh()
        end)
        if not ok then
            return { error = "CreateEditableMesh failed: " .. tostring(em) }
        end
        session = { em = em, vertMap = {} }
        emSessions[sessionId] = session
    end
    local em = session.em

    local okAppend, appendErr = pcall(function()
        for i, v in ipairs(payload.vertices or {}) do
            local globalIndex = (payload.vertexBase or 0) + (i - 1)
            session.vertMap[globalIndex] = em:AddVertex(Vector3.new(v[1], v[2], v[3]))
        end
        for _, t in ipairs(payload.triangles or {}) do
            local a, b, c = session.vertMap[t[1]], session.vertMap[t[2]], session.vertMap[t[3]]
            if a and b and c then
                em:AddTriangle(a, b, c)
            end
        end
    end)
    if not okAppend then
        emSessions[sessionId] = nil
        return { error = "editable_mesh append failed: " .. tostring(appendErr) }
    end

    if not payload.finalize then
        return { ok = true, sessionId = sessionId, received = #(payload.vertices or {}) }
    end

    emSessions[sessionId] = nil
    -- The mesh tool stores an editable source with the place and bakes the part.
    local result = handlers.mesh_create({ _editable = em, name = payload.name or "BlenderMesh", parent = payload.parent or "Workspace" })
    em:Destroy()
    if result.error then
        return { error = "EditableMesh import failed: " .. tostring(result.error) }
    end
    return {
        ok = true,
        path = result.path,
        note = "EditableMesh import: geometry only (no materials), editable with the mesh tool; it shows in live games only after mesh publish (or an Open Cloud upload)",
    }
end
end -- asset

-- ---------------------------------------------------------------------------
-- mesh: EditableMesh modeling and sculpting
-- ---------------------------------------------------------------------------
do

-- ---------------------------------------------------------------------------
-- Mesh kit: plain-Luau geometry behind the mesh tool
-- ---------------------------------------------------------------------------
-- A kit mesh is the source of truth while a mesh is edited; the EditableMesh is
-- only how it is shown. P = vertex positions (studs, model space). F = faces of
-- 3 or 4 vertex indices, counter-clockwise seen from the front, so
-- (P[b] - P[a]):Cross(P[c] - P[a]) points out. C and UV hold per-corner colors
-- and UVs parallel to F (nil = none). smooth = auto-smooth angle in degrees
-- (0 = flat shading, 180 = fully smooth). Nothing here touches a service, so
-- plugin/test/run.mjs runs this section under plain Luau.

type KMesh = {
    P: { Vector3 },
    F: { { number } },
    C: { { Color3 } }?,
    UV: { { Vector2 } }?,
    smooth: number,
}
type Weights = { [number]: number }
type FaceSet = { [number]: boolean }

local MeshKit = {}
MeshKit.MAX_TRIS = 20000
MeshKit.MAX_VERTS = 60000
MeshKit.WHITE = Color3.new(1, 1, 1)
-- The color of new color lists and of faces added to a colored mesh.
MeshKit.fill = MeshKit.WHITE
MeshKit.UV0 = Vector2.new(0, 0)

function MeshKit.new(smooth: number?): KMesh
    return { P = {}, F = {}, smooth = smooth or 30 }
end

function MeshKit.copy(m: KMesh): KMesh
    local F = table.create(#m.F)
    for i, f in m.F do
        F[i] = table.clone(f)
    end
    local out: KMesh = { P = table.clone(m.P), F = F, smooth = m.smooth }
    local mc, muv = m.C, m.UV
    if mc then
        local C = table.create(#mc)
        for i, c in mc do
            C[i] = table.clone(c)
        end
        out.C = C
    end
    if muv then
        local U = table.create(#muv)
        for i, u in muv do
            U[i] = table.clone(u)
        end
        out.UV = U
    end
    return out
end

function MeshKit.triCount(m: KMesh): number
    local n = 0
    for _, f in m.F do
        n += #f - 2
    end
    return n
end

function MeshKit.quadCount(m: KMesh): number
    local n = 0
    for _, f in m.F do
        if #f == 4 then
            n += 1
        end
    end
    return n
end

-- Axis-aligned bounds of all vertices (or of the weighted ones).
function MeshKit.bounds(m: KMesh, w: Weights?): (Vector3, Vector3)
    local lo = Vector3.new(math.huge, math.huge, math.huge)
    local hi = -lo
    for i, p in m.P do
        if not w or w[i] then
            lo = lo:Min(p)
            hi = hi:Max(p)
        end
    end
    if lo.X > hi.X then
        return Vector3.zero, Vector3.zero
    end
    return lo, hi
end

-- Twice the area vector of a face; for a quad (p3 - p1) x (p4 - p2), the Newell normal.
function MeshKit.faceNormal(P: { Vector3 }, f: { number }): Vector3
    if #f == 4 then
        return (P[f[3]] - P[f[1]]):Cross(P[f[4]] - P[f[2]])
    end
    local a = P[f[1]]
    return (P[f[2]] - a):Cross(P[f[3]] - a)
end

function MeshKit.faceCenter(P: { Vector3 }, f: { number }): Vector3
    local s = Vector3.zero
    for _, v in f do
        s += P[v]
    end
    return s / #f
end

function MeshKit.unit(v: Vector3, fallback: Vector3?): Vector3
    local len = v.Magnitude
    if len < 1e-12 then
        return fallback or Vector3.new(0, 1, 0)
    end
    return v / len
end

-- Area-weighted vertex normals.
function MeshKit.vertexNormals(m: KMesh): { Vector3 }
    local P = m.P
    local N = table.create(#P, Vector3.zero)
    local faceNormal = MeshKit.faceNormal
    for _, f in m.F do
        local n = faceNormal(P, f)
        for _, v in f do
            N[v] += n
        end
    end
    local unit = MeshKit.unit
    for i, n in N do
        N[i] = unit(n)
    end
    return N
end

-- Unique neighbors of every vertex along face edges.
function MeshKit.neighbors(m: KMesh): { { number } }
    local count = #m.P
    local nb: { { number } } = table.create(count)
    local seen: { { [number]: boolean } } = table.create(count)
    for i = 1, count do
        nb[i] = {}
        seen[i] = {}
    end
    for _, f in m.F do
        local n = #f
        for k = 1, n do
            local a, b = f[k], f[k % n + 1]
            if not seen[a][b] then
                seen[a][b] = true
                table.insert(nb[a], b)
            end
            if not seen[b][a] then
                seen[b][a] = true
                table.insert(nb[b], a)
            end
        end
    end
    return nb
end

-- Undirected edge key; exact because a mesh has fewer than 65536 vertices.
function MeshKit.edgeKey(a: number, b: number): number
    return if a < b then a * 65536 + b else b * 65536 + a
end

-- Edge key -> the faces using that edge.
function MeshKit.edgeFaces(m: KMesh): { [number]: { number } }
    local E: { [number]: { number } } = {}
    local edgeKey = MeshKit.edgeKey
    for fi, f in m.F do
        local n = #f
        for k = 1, n do
            local key = edgeKey(f[k], f[k % n + 1])
            local list = E[key]
            if list then
                table.insert(list, fi)
            else
                E[key] = { fi }
            end
        end
    end
    return E
end

-- Vertices on an open edge (an edge with one face).
function MeshKit.boundaryVerts(m: KMesh): { [number]: boolean }
    local out: { [number]: boolean } = {}
    for key, faces in MeshKit.edgeFaces(m) do
        if #faces == 1 then
            out[key // 65536] = true
            out[key % 65536] = true
        end
    end
    return out
end

-- Fills per-corner colors (white) or UVs (0, 0) for faces that have none yet.
function MeshKit.ensureColors(m: KMesh, fill: Color3?): { { Color3 } }
    local C: { { Color3 } } = m.C or table.create(#m.F)
    m.C = C
    local c = fill or MeshKit.fill
    for i = #C + 1, #m.F do
        C[i] = table.create(#m.F[i], c)
    end
    return C
end

function MeshKit.ensureUV(m: KMesh): { { Vector2 } }
    local U: { { Vector2 } } = m.UV or table.create(#m.F)
    m.UV = U
    for i = #U + 1, #m.F do
        U[i] = table.create(#m.F[i], MeshKit.UV0)
    end
    return U
end

-- Adds a face, dropping repeated corners (collapsed poles and rows). Returns the
-- face index, or nil when fewer than 3 distinct corners remain.
function MeshKit.addFace(m: KMesh, vs: { number }, uvs: { Vector2 }?, colors: { Color3 }?): number?
    local keepV: { number } = {}
    local keepU: { Vector2 } = {}
    local keepC: { Color3 } = {}
    for k, v in vs do
        if not table.find(keepV, v) then
            table.insert(keepV, v)
            if uvs then
                table.insert(keepU, uvs[k])
            end
            if colors then
                table.insert(keepC, colors[k])
            end
        end
    end
    if #keepV < 3 or #keepV > 4 then
        return nil
    end
    if uvs and not m.UV then
        MeshKit.ensureUV(m)
    end
    if colors and not m.C then
        MeshKit.ensureColors(m)
    end
    table.insert(m.F, keepV)
    local mu, mc = m.UV, m.C
    if mu then
        table.insert(mu, if uvs then keepU else table.create(#keepV, MeshKit.UV0))
    end
    if mc then
        table.insert(mc, if colors then keepC else table.create(#keepV, MeshKit.fill))
    end
    return #m.F
end

-- Keeps only the faces for which keep(faceIndex) is true (attributes follow).
function MeshKit.filterFaces(m: KMesh, keep: (number) -> boolean)
    local F: { { number } } = {}
    local C: { { Color3 } }? = if m.C then {} else nil
    local U: { { Vector2 } }? = if m.UV then {} else nil
    local mc, mu = m.C, m.UV
    for i, f in m.F do
        if keep(i) then
            table.insert(F, f)
            if C and mc then
                table.insert(C, mc[i])
            end
            if U and mu then
                table.insert(U, mu[i])
            end
        end
    end
    m.F, m.C, m.UV = F, C, U
end

-- Drops unused vertices and renumbers faces.
function MeshKit.compact(m: KMesh)
    local used = table.create(#m.P, false)
    for _, f in m.F do
        for _, v in f do
            used[v] = true
        end
    end
    local remap = table.create(#m.P, 0)
    local P: { Vector3 } = {}
    for i, p in m.P do
        if used[i] then
            table.insert(P, p)
            remap[i] = #P
        end
    end
    for _, f in m.F do
        for k, v in f do
            f[k] = remap[v]
        end
    end
    m.P = P
end

-- Removes repeated corners and faces without area. Studio crashed on
-- AddTriangle(v, v, v) in 2024, so nothing degenerate reaches EditableMesh.
-- Returns how many faces were dropped.
function MeshKit.clean(m: KMesh): number
    local P = m.P
    local mc, mu = m.C, m.UV
    local before = #m.F
    for i, f in m.F do
        local n = #f
        local k = 1
        while k <= n and n >= 3 do
            if f[k] == f[k % n + 1] then
                table.remove(f, k)
                if mc then
                    table.remove(mc[i], k)
                end
                if mu then
                    table.remove(mu[i], k)
                end
                n -= 1
            else
                k += 1
            end
        end
    end
    local faceNormal = MeshKit.faceNormal
    local lo, hi = MeshKit.bounds(m)
    local scale = math.max((hi - lo).Magnitude, 1e-3)
    local minArea = (scale * 1e-7) ^ 2
    MeshKit.filterFaces(m, function(i)
        local f = m.F[i]
        if #f < 3 or #f > 4 then
            return false
        end
        if #f == 4 and (f[1] == f[3] or f[2] == f[4]) then
            return false
        end
        return faceNormal(P, f).Magnitude > minArea
    end)
    return before - #m.F
end

-- Appends another kit mesh (positions mapped through xf when given).
function MeshKit.append(m: KMesh, other: KMesh, xf: ((Vector3) -> Vector3)?)
    local base = #m.P
    for _, p in other.P do
        table.insert(m.P, if xf then xf(p) else p)
    end
    local oc, ou = other.C, other.UV
    if oc and not m.C then
        MeshKit.ensureColors(m)
    end
    if ou and not m.UV then
        MeshKit.ensureUV(m)
    end
    local mc, mu = m.C, m.UV
    for i, f in other.F do
        local g = table.create(#f)
        for k, v in f do
            g[k] = v + base
        end
        table.insert(m.F, g)
        if mc then
            table.insert(mc, if oc then table.clone(oc[i]) else table.create(#f, MeshKit.fill))
        end
        if mu then
            table.insert(mu, if ou then table.clone(ou[i]) else table.create(#f, MeshKit.UV0))
        end
    end
end

-- Deterministic random numbers in [0, 1) (Park-Miller), same in Studio and tests.
function MeshKit.rng(seed: number?): () -> number
    local s = math.floor(math.abs(seed or 1)) % 2147483646 + 1
    return function()
        s = (s * 48271) % 2147483647
        return (s - 1) / 2147483646
    end
end

-- Fractal noise in about [-0.5, 0.5]; feature size = 1 / freq studs.
function MeshKit.fbm(p: Vector3, freq: number, octaves: number, seed: number): number
    local ox, oy, oz = seed * 0.1234 + 0.5, seed * 0.3217 + 0.25, seed * 0.7131 + 0.75
    local x, y, z = p.X * freq + ox, p.Y * freq + oy, p.Z * freq + oz
    local sum, amp, norm = 0, 1, 0
    for _ = 1, octaves do
        sum += amp * math.noise(x, y, z)
        norm += amp
        amp *= 0.5
        x, y, z = x * 2 + 19.19, y * 2 + 7.31, z * 2 + 3.77
    end
    return sum / norm
end

-- Rotates v about a unit axis through the origin (Rodrigues).
function MeshKit.rotate(v: Vector3, axis: Vector3, angle: number): Vector3
    local c, s = math.cos(angle), math.sin(angle)
    return v * c + axis:Cross(v) * s + axis * (axis:Dot(v) * (1 - c))
end

-- Degrees [rx, ry, rz] applied like Roblox Orientation (Z, then X, then Y).
function MeshKit.orient(v: Vector3, r: Vector3): Vector3
    local rot = MeshKit.rotate
    local d = math.pi / 180
    if r.Z ~= 0 then
        v = rot(v, Vector3.new(0, 0, 1), r.Z * d)
    end
    if r.X ~= 0 then
        v = rot(v, Vector3.new(1, 0, 0), r.X * d)
    end
    if r.Y ~= 0 then
        v = rot(v, Vector3.new(0, 1, 0), r.Y * d)
    end
    return v
end

MeshKit.AXES = {
    x = Vector3.new(1, 0, 0),
    y = Vector3.new(0, 1, 0),
    z = Vector3.new(0, 0, 1),
} :: { [string]: Vector3 }

-- "x" | "-y" | "+z" (or a direction Vector3) -> unit vector, or nil.
function MeshKit.axis(name: any): Vector3?
    if typeof(name) == "Vector3" then -- world-space axes arrive as mesh-space directions
        return if name.Magnitude > 1e-9 then name.Unit else nil
    end
    if type(name) ~= "string" then
        return nil
    end
    local sign, letter = string.match(string.lower(name), "^([+-]?)([xyz])$")
    if not letter then
        return nil
    end
    local v = MeshKit.AXES[letter]
    return if sign == "-" then -v else v
end

-- Falloff curves over p = 1 - d / r (Blender's brush presets).
MeshKit.FALLOFF = {
    smooth = function(p: number): number
        return p * p * (3 - 2 * p)
    end,
    sphere = function(p: number): number
        return math.sqrt(math.max(p * (2 - p), 0))
    end,
    root = function(p: number): number
        return math.sqrt(p)
    end,
    sharp = function(p: number): number
        return p * p
    end,
    linear = function(p: number): number
        return p
    end,
    constant = function(_p: number): number
        return 1
    end,
} :: { [string]: (number) -> number }

-- Weight of distance d inside radius r (0 outside).
function MeshKit.falloff(kind: string?, d: number, r: number): number
    if d >= r then
        return 0
    end
    local curve = MeshKit.FALLOFF[kind or "smooth"] or MeshKit.FALLOFF.smooth
    return curve(1 - d / r)
end

-- Spatial hash for radius queries: cells of `size` studs.
function MeshKit.grid(P: { Vector3 }, size: number)
    local cells: { [number]: { number } } = {}
    local inv = 1 / math.max(size, 1e-6)
    local function key(ix: number, iy: number, iz: number): number
        return ((ix % 131072) * 131072 + (iy % 131072)) * 131072 + (iz % 131072)
    end
    for i, p in P do
        local k = key(math.floor(p.X * inv), math.floor(p.Y * inv), math.floor(p.Z * inv))
        local list = cells[k]
        if list then
            table.insert(list, i)
        else
            cells[k] = { i }
        end
    end
    -- Calls fn(i, distance) for every point within r of c.
    local function query(c: Vector3, r: number, fn: (number, number) -> ())
        local x0, x1 = math.floor((c.X - r) * inv), math.floor((c.X + r) * inv)
        local y0, y1 = math.floor((c.Y - r) * inv), math.floor((c.Y + r) * inv)
        local z0, z1 = math.floor((c.Z - r) * inv), math.floor((c.Z + r) * inv)
        for ix = x0, x1 do
            for iy = y0, y1 do
                for iz = z0, z1 do
                    local list = cells[key(ix, iy, iz)]
                    if list then
                        for _, i in list do
                            local d = (P[i] - c).Magnitude
                            if d <= r then
                                fn(i, d)
                            end
                        end
                    end
                end
            end
        end
    end
    return query
end

-- Merges vertices closer than dist. Returns how many were merged.
function MeshKit.weld(m: KMesh, dist: number): number
    local P = m.P
    local target = table.create(#P, 0)
    local kept: { Vector3 } = {}
    local merged = 0
    -- Greedy: each vertex joins the first kept vertex within dist.
    local cells: { [string]: { number } } = {}
    local inv = 1 / math.max(dist, 1e-9)
    for i, p in P do
        -- + 0 turns -0 into 0, so stored keys match the (ix + dx) lookups
        local ix, iy, iz = math.floor(p.X * inv) + 0, math.floor(p.Y * inv) + 0, math.floor(p.Z * inv) + 0
        local found = 0
        for dx = -1, 1 do
            for dy = -1, 1 do
                for dz = -1, 1 do
                    local list = cells[(ix + dx) .. "," .. (iy + dy) .. "," .. (iz + dz)]
                    if list and found == 0 then
                        for _, j in list do
                            if (kept[j] - p).Magnitude <= dist then
                                found = j
                                break
                            end
                        end
                    end
                end
            end
        end
        if found > 0 then
            target[i] = found
            merged += 1
        else
            table.insert(kept, p)
            local j = #kept
            target[i] = j
            local key = ix .. "," .. iy .. "," .. iz
            local list = cells[key]
            if list then
                table.insert(list, j)
            else
                cells[key] = { j }
            end
        end
    end
    if merged == 0 then
        return 0
    end
    for _, f in m.F do
        for k, v in f do
            f[k] = target[v]
        end
    end
    m.P = kept
    MeshKit.clean(m)
    return merged
end

-- Welding vertex factory for generators: equal positions share one vertex, so
-- seams, poles and box edges come out connected.
function MeshKit.welder(m: KMesh, eps: number): (Vector3) -> number
    local index: { [string]: number } = {}
    local P = m.P
    local inv = 1 / eps
    return function(p: Vector3): number
        local key = string.format("%d,%d,%d", math.floor(p.X * inv + 0.5), math.floor(p.Y * inv + 0.5), math.floor(p.Z * inv + 0.5))
        local i = index[key]
        if not i then
            table.insert(P, p)
            i = #P
            index[key] = i
        end
        return i
    end
end

-- Adds an ns x nt grid patch G(s, t) as quads. s runs to the viewer's right and
-- t downward, seen from the front, which makes every quad face the viewer.
function MeshKit.patch(m: KMesh, vert: (Vector3) -> number, G: (number, number) -> Vector3, ns: number, nt: number)
    local row = ns + 1
    local ids = table.create(row * (nt + 1), 0)
    for j = 0, nt do
        for i = 0, ns do
            ids[j * row + i + 1] = vert(G(i / ns, j / nt))
        end
    end
    for j = 0, nt - 1 do
        for i = 0, ns - 1 do
            local s0, s1, t0, t1 = i / ns, (i + 1) / ns, j / nt, (j + 1) / nt
            MeshKit.addFace(m, {
                ids[j * row + i + 1],
                ids[(j + 1) * row + i + 1],
                ids[(j + 1) * row + i + 2],
                ids[j * row + i + 2],
            }, { Vector2.new(s0, t0), Vector2.new(s0, t1), Vector2.new(s1, t1), Vector2.new(s1, t0) })
        end
    end
end

-- The six box sides as {normal, right, down}, each seen from outside.
MeshKit.BOX_SIDES = {
    { Vector3.new(1, 0, 0), Vector3.new(0, 0, -1), Vector3.new(0, -1, 0) },
    { Vector3.new(-1, 0, 0), Vector3.new(0, 0, 1), Vector3.new(0, -1, 0) },
    { Vector3.new(0, 1, 0), Vector3.new(1, 0, 0), Vector3.new(0, 0, 1) },
    { Vector3.new(0, -1, 0), Vector3.new(1, 0, 0), Vector3.new(0, 0, -1) },
    { Vector3.new(0, 0, 1), Vector3.new(1, 0, 0), Vector3.new(0, -1, 0) },
    { Vector3.new(0, 0, -1), Vector3.new(-1, 0, 0), Vector3.new(0, -1, 0) },
} :: { { Vector3 } }

local function comp(v: Vector3, axis: Vector3): number
    return math.abs(v.X * axis.X + v.Y * axis.Y + v.Z * axis.Z)
end

-- Grid coordinates from -half to half: `seg` even steps in the flat middle and
-- `bseg` steps in each rounded band (angle-uniform once rounded).
local function boxCoords(half: number, seg: number, r: number, bseg: number): { number }
    local out: { number } = {}
    if r <= 0 or bseg <= 0 then
        for k = 0, seg do
            table.insert(out, -half + 2 * half * k / seg)
        end
        return out
    end
    local inner = half - r
    for k = bseg, 1, -1 do
        table.insert(out, -(inner + r * math.tan(math.pi / 4 * k / bseg)))
    end
    if inner > 1e-6 then
        for k = 0, seg do
            table.insert(out, -inner + 2 * inner * k / seg)
        end
    else
        table.insert(out, 0)
    end
    for k = 1, bseg do
        table.insert(out, inner + r * math.tan(math.pi / 4 * k / bseg))
    end
    return out
end

-- Box of `size`, `seg` = segments per axis, optional rounded edges (`bevel`
-- radius in studs, `bseg` segments per 45 degrees of the round).
function MeshKit.box(size: Vector3, seg: Vector3, bevel: number?, bseg: number?): KMesh
    local m = MeshKit.new(30)
    local half = size / 2
    local r = math.clamp(bevel or 0, 0, math.min(half.X, half.Y, half.Z))
    local b = if r > 0 then math.clamp(math.round(bseg or 2), 1, 16) else 0
    local coords = {
        x = boxCoords(half.X, math.clamp(math.round(seg.X), 1, 140), r, b),
        y = boxCoords(half.Y, math.clamp(math.round(seg.Y), 1, 140), r, b),
        z = boxCoords(half.Z, math.clamp(math.round(seg.Z), 1, 140), r, b),
    }
    local function axisName(v: Vector3): string
        return if v.X ~= 0 then "x" elseif v.Y ~= 0 then "y" else "z"
    end
    local vert = MeshKit.welder(m, math.max(size.X, size.Y, size.Z) * 1e-6)
    for _, side in MeshKit.BOX_SIDES do
        local n, right, down = side[1], side[2], side[3]
        local cr, cd = coords[axisName(right)], coords[axisName(down)]
        local offset = n * comp(half, n)
        local ns, nt = #cr - 1, #cd - 1
        MeshKit.patch(m, vert, function(s, t)
            return offset + right * cr[math.round(s * ns) + 1] + down * cd[math.round(t * nt) + 1]
        end, ns, nt)
    end
    if r > 0 then
        local inner = Vector3.new(half.X - r, half.Y - r, half.Z - r):Max(Vector3.zero)
        for i, p in m.P do
            local q = p:Max(-inner):Min(inner)
            local d = p - q
            if d.Magnitude > 1e-9 then
                m.P[i] = q + d.Unit * r
            end
        end
        m.smooth = 50
    end
    return m
end

-- Sphere (ellipsoid) fitting `size`. kind "quad" (spherified cube, even quads,
-- best for sculpting), "uv" (latitude/longitude) or "ico" (triangles).
function MeshKit.sphere(size: Vector3, kind: string?, detail: number?): KMesh
    local half = size / 2
    local m: KMesh
    if kind == "ico" then
        m = MeshKit.new(180)
        local t = (1 + math.sqrt(5)) / 2
        local base = {
            { -1, t, 0 }, { 1, t, 0 }, { -1, -t, 0 }, { 1, -t, 0 }, { 0, -1, t }, { 0, 1, t },
            { 0, -1, -t }, { 0, 1, -t }, { t, 0, -1 }, { t, 0, 1 }, { -t, 0, -1 }, { -t, 0, 1 },
        }
        for _, c in base do
            table.insert(m.P, Vector3.new(c[1], c[2], c[3]).Unit)
        end
        local faces = {
            { 0, 11, 5 }, { 0, 5, 1 }, { 0, 1, 7 }, { 0, 7, 10 }, { 0, 10, 11 }, { 1, 5, 9 }, { 5, 11, 4 },
            { 11, 10, 2 }, { 10, 7, 6 }, { 7, 1, 8 }, { 3, 9, 4 }, { 3, 4, 2 }, { 3, 2, 6 }, { 3, 6, 8 },
            { 3, 8, 9 }, { 4, 9, 5 }, { 2, 4, 11 }, { 6, 2, 10 }, { 8, 6, 7 }, { 9, 8, 1 },
        }
        for _, f in faces do
            table.insert(m.F, { f[1] + 1, f[2] + 1, f[3] + 1 })
        end
        for _ = 1, math.clamp(math.round(detail or 2), 0, 4) do
            local mid: { [number]: number } = {}
            local function midpoint(a: number, b: number): number
                local key = MeshKit.edgeKey(a, b)
                local i = mid[key]
                if not i then
                    table.insert(m.P, ((m.P[a] + m.P[b]) / 2).Unit)
                    i = #m.P
                    mid[key] = i
                end
                return i
            end
            local F: { { number } } = {}
            for _, f in m.F do
                local a, b, c = f[1], f[2], f[3]
                local ab, bc, ca = midpoint(a, b), midpoint(b, c), midpoint(c, a)
                table.insert(F, { a, ab, ca })
                table.insert(F, { ab, b, bc })
                table.insert(F, { ca, bc, c })
                table.insert(F, { ab, bc, ca })
            end
            m.F = F
        end
        for i, p in m.P do
            m.P[i] = p * half
        end
        MeshKit.uvProject(m, "sphere")
        return m
    end
    m = MeshKit.new(180)
    if kind == "uv" then
        local rings = math.clamp(math.round(detail or 12), 3, 64)
        local vert = MeshKit.welder(m, 1e-6)
        MeshKit.patch(m, vert, function(s, t)
            local phi, theta = 2 * math.pi * s, math.pi * t
            return Vector3.new(math.sin(theta) * math.cos(phi), math.cos(theta), -math.sin(theta) * math.sin(phi))
        end, rings * 2, rings)
    else
        local n = math.clamp(math.round(detail or 8), 1, 40)
        local cube = MeshKit.box(Vector3.new(2, 2, 2), Vector3.new(n, n, n))
        m.P, m.F, m.UV = cube.P, cube.F, cube.UV
        for i, p in m.P do
            local x2, y2, z2 = p.X * p.X, p.Y * p.Y, p.Z * p.Z
            m.P[i] = Vector3.new(
                p.X * math.sqrt(math.max(1 - y2 / 2 - z2 / 2 + y2 * z2 / 3, 0)),
                p.Y * math.sqrt(math.max(1 - z2 / 2 - x2 / 2 + z2 * x2 / 3, 0)),
                p.Z * math.sqrt(math.max(1 - x2 / 2 - y2 / 2 + x2 * y2 / 3, 0))
            )
        end
    end
    for i, p in m.P do
        m.P[i] = p * half
    end
    return m
end

-- Cylinder along Y fitting `size` (X/Z = diameters, Y = height). topScale 0
-- makes a cone; caps close the ends with `capRings` rings.
function MeshKit.cylinder(size: Vector3, sides: number?, segs: number?, topScale: number?, caps: boolean?, capRings: number?): KMesh
    local m = MeshKit.new(30)
    local ns = math.clamp(math.round(sides or 16), 3, 128)
    local nh = math.clamp(math.round(segs or 1), 1, 128)
    local rings = math.clamp(math.round(capRings or 1), 1, 32)
    local rx, rz, h = size.X / 2, size.Z / 2, size.Y
    local top = math.max(topScale or 1, 0)
    local vert = MeshKit.welder(m, math.max(size.X, size.Y, size.Z) * 1e-6)
    local function ring(scale: number, phi: number, y: number): Vector3
        return Vector3.new(rx * scale * math.cos(phi), y, -rz * scale * math.sin(phi))
    end
    MeshKit.patch(m, vert, function(s, t)
        return ring(top + (1 - top) * t, 2 * math.pi * s, h / 2 - t * h)
    end, ns, nh)
    if caps ~= false then
        for _, cap in { { top, h / 2, 1 }, { 1, -h / 2, -1 } } do
            local scale, y, dir = cap[1], cap[2], cap[3]
            if scale > 1e-6 then
                local center = vert(Vector3.new(0, y, 0))
                for i = 0, ns - 1 do
                    local p0, p1 = 2 * math.pi * i / ns, 2 * math.pi * (i + 1) / ns
                    for k = 1, rings do
                        local a0, a1 = scale * (k - 1) / rings, scale * k / rings
                        local in0, in1 = if k == 1 then center else vert(ring(a0, p0, y)), if k == 1 then center else vert(ring(a0, p1, y))
                        local out0, out1 = vert(ring(a1, p0, y)), vert(ring(a1, p1, y))
                        local function uv(v: number): Vector2
                            local p = m.P[v]
                            return Vector2.new(0.5 + p.X / (2 * rx), 0.5 + dir * p.Z / (2 * rz))
                        end
                        local face = if dir > 0 then { in0, out0, out1, in1 } else { in0, in1, out1, out0 }
                        MeshKit.addFace(m, face, { uv(face[1]), uv(face[2]), uv(face[3]), uv(face[4]) })
                    end
                end
            end
        end
    end
    return m
end

-- Torus in the XZ plane: size.X = outer diameter, size.Y = tube thickness.
function MeshKit.torus(size: Vector3, sides: number?, rings: number?): KMesh
    local m = MeshKit.new(180)
    local r = size.Y / 2
    local R = math.max(size.X / 2 - r, r * 0.05)
    local zs = size.Z / math.max(size.X, 1e-6)
    local vert = MeshKit.welder(m, math.max(size.X, size.Y, size.Z) * 1e-6)
    MeshKit.patch(m, vert, function(s, t)
        local phi, psi = 2 * math.pi * s, 2 * math.pi * t
        local d = R + r * math.cos(psi)
        return Vector3.new(d * math.cos(phi), -r * math.sin(psi), -d * math.sin(phi) * zs)
    end, math.clamp(math.round(sides or 24), 3, 128), math.clamp(math.round(rings or 12), 3, 64))
    return m
end

-- Flat grid facing +Y: size.X by size.Z.
function MeshKit.plane(size: Vector3, seg: Vector3): KMesh
    local m = MeshKit.new(180)
    local vert = MeshKit.welder(m, math.max(size.X, size.Z) * 1e-6)
    MeshKit.patch(m, vert, function(s, t)
        return Vector3.new(-size.X / 2 + s * size.X, 0, -size.Z / 2 + t * size.Z)
    end, math.clamp(math.round(seg.X), 1, 140), math.clamp(math.round(seg.Z), 1, 140))
    return m
end

-- Capsule along Y: size.X/Z = diameters, size.Y = total height.
function MeshKit.capsule(size: Vector3, sides: number?, rings: number?): KMesh
    local m = MeshKit.new(180)
    local rx, rz = size.X / 2, size.Z / 2
    local r = math.min(rx, size.Y / 2)
    local hc = math.max(size.Y - 2 * r, 0)
    local hem = math.clamp(math.round(rings or 6), 2, 32)
    local nt = 2 * hem + 1
    local vert = MeshKit.welder(m, math.max(size.X, size.Y, size.Z) * 1e-6)
    MeshKit.patch(m, vert, function(s, t)
        local j = math.round(t * nt)
        local theta, y
        if j <= hem then
            theta = math.pi / 2 * j / hem
            y = hc / 2 + r * math.cos(theta)
        else
            theta = math.pi / 2 + math.pi / 2 * (j - hem - 1) / hem
            y = -hc / 2 + r * math.cos(theta)
        end
        local phi = 2 * math.pi * s
        local rho = math.sin(theta)
        return Vector3.new(rx * rho * math.cos(phi), y, -rz * rho * math.sin(phi))
    end, math.clamp(math.round(sides or 16), 3, 128), nt)
    return m
end

-- Roblox-style wedge: the slope faces front (-Z) and up; the tall side is +Z.
function MeshKit.wedge(size: Vector3): KMesh
    local m = MeshKit.new(0)
    local x, y, z = size.X / 2, size.Y / 2, size.Z / 2
    m.P = {
        Vector3.new(-x, -y, -z), Vector3.new(x, -y, -z), Vector3.new(x, -y, z), Vector3.new(-x, -y, z),
        Vector3.new(x, y, z), Vector3.new(-x, y, z),
    }
    local q = { Vector2.new(0, 0), Vector2.new(0, 1), Vector2.new(1, 1), Vector2.new(1, 0) }
    local tri = { Vector2.new(0, 0), Vector2.new(0, 1), Vector2.new(1, 1) }
    MeshKit.addFace(m, { 1, 2, 3, 4 }, q)
    MeshKit.addFace(m, { 3, 5, 6, 4 }, q)
    MeshKit.addFace(m, { 1, 6, 5, 2 }, q)
    MeshKit.addFace(m, { 2, 5, 3 }, tri)
    MeshKit.addFace(m, { 1, 4, 6 }, tri)
    return m
end

-- One entry point for the mesh tool. opts: size (Vector3), segments (Vector3),
-- bevel, bevel_segments, sides, rings, detail, kind, top_scale, caps.
function MeshKit.primitive(shape: string, opts: any): (KMesh?, string?)
    local size: Vector3 = opts.size or Vector3.new(4, 4, 4)
    -- (the cast stops the type checker from narrowing shape to "plane" below)
    if size.X <= 0 or size.Y < 0 or size.Z <= 0 or (size.Y == 0 and (shape :: string) ~= "plane") then
        return nil, "size must be positive (only a plane may have size.Y = 0)"
    end
    local seg: Vector3 = opts.segments or Vector3.new(1, 1, 1)
    if shape == "box" or shape == "block" then
        return MeshKit.box(size, seg, opts.bevel, opts.bevel_segments)
    elseif shape == "sphere" or shape == "ball" then
        return MeshKit.sphere(size, opts.kind, opts.detail)
    elseif shape == "cylinder" then
        return MeshKit.cylinder(size, opts.sides, seg.Y, opts.top_scale, opts.caps, opts.rings)
    elseif shape == "cone" then
        return MeshKit.cylinder(size, opts.sides, seg.Y, opts.top_scale or 0, opts.caps, opts.rings)
    elseif shape == "torus" then
        return MeshKit.torus(size, opts.sides, opts.rings)
    elseif shape == "plane" then
        return MeshKit.plane(size, seg)
    elseif shape == "capsule" then
        return MeshKit.capsule(size, opts.sides, opts.rings)
    elseif shape == "wedge" then
        return MeshKit.wedge(size)
    end
    return nil, "unknown shape " .. tostring(shape) .. " (box, sphere, cylinder, cone, torus, plane, capsule, wedge)"
end

-- Named directions for `where.side` (models face -Z in Roblox).
MeshKit.SIDES = {
    top = Vector3.new(0, 1, 0),
    bottom = Vector3.new(0, -1, 0),
    front = Vector3.new(0, 0, -1),
    back = Vector3.new(0, 0, 1),
    right = Vector3.new(1, 0, 0),
    left = Vector3.new(-1, 0, 0),
} :: { [string]: Vector3 }

-- Weight of one point against a `where` spec (already converted to Roblox
-- types by the handler): sphere {center, radius}, box {min, max}, above/below
-- (number, along `axis`, default y), normal {dir, angle} or side (top, bottom,
-- front, back, left, right, sides), with `blend` studs of soft edge for
-- box/above/below and `falloff` (curve name) for sphere. Returns 0..1.
-- Optional (mesh space): axisDir replaces the named axis for above/below,
-- upDir replaces +Y for sides, and box.frame maps p into the box's space.
function MeshKit.weightAt(where: any, p: Vector3, n: Vector3?): number
    local w = 1
    local blend = where.blend or 0
    local function edge(inside: number): number -- inside = signed distance into the region
        if inside >= 0 then
            return 1
        elseif blend > 0 and inside > -blend then
            return MeshKit.FALLOFF.smooth(1 + inside / blend)
        end
        return 0
    end
    local sphere = where.sphere
    if sphere then
        local d = (p - sphere.center).Magnitude
        if where.falloff then
            w *= MeshKit.falloff(where.falloff, d, sphere.radius)
        elseif d > sphere.radius then
            w = 0
        end
    end
    local box = where.box
    if box then
        local lo, hi = box.min, box.max
        local q: Vector3 = if box.frame then box.frame * p else p
        w *= edge(math.min(q.X - lo.X, hi.X - q.X, q.Y - lo.Y, hi.Y - q.Y, q.Z - lo.Z, hi.Z - q.Z))
    end
    local ax: Vector3 = where.axisDir or MeshKit.axis(where.axis or "y") or Vector3.new(0, 1, 0)
    local h = p:Dot(ax)
    if where.above then
        w *= edge(h - where.above)
    end
    if where.below then
        w *= edge(where.below - h)
    end
    if n and (where.normal or where.side) then
        local dir: Vector3?, angle = nil, where.angle or 45
        if where.normal then
            dir = where.normal.Unit
        elseif where.side == "sides" then
            local up = if where.upDir then n:Dot(where.upDir) else n.Y
            if math.abs(up) > math.cos(math.rad(90 - angle)) then
                w = 0
            end
        else
            dir = MeshKit.SIDES[where.side]
        end
        if dir and n:Dot(dir) < math.cos(math.rad(angle)) then
            w = 0
        end
    end
    if where.invert then
        w = 1 - w
    end
    return w
end

-- Vertex weights for `where` (nil = every vertex at weight 1).
function MeshKit.selectVerts(m: KMesh, where: any?): Weights
    local out: Weights = {}
    if not where then
        for i in m.P do
            out[i] = 1
        end
        return out
    end
    local N = if where.normal or where.side then MeshKit.vertexNormals(m) else nil
    local rand = if where.random then MeshKit.rng(where.seed or 1) else nil
    for i, p in m.P do
        local w = MeshKit.weightAt(where, p, if N then N[i] else nil)
        if rand and rand() >= where.random then
            w = if where.invert then 1 else 0 -- dropped before invert
        end
        if w > 1e-4 then
            out[i] = w
        end
    end
    return out
end

-- Faces whose center (and normal) pass `where` (nil = all faces).
function MeshKit.selectFaces(m: KMesh, where: any?): FaceSet
    local out: FaceSet = {}
    local P = m.P
    local rand = if where and where.random then MeshKit.rng(where.seed or 1) else nil
    for i, f in m.F do
        if not where then
            out[i] = true
        else
            local w = MeshKit.weightAt(where, MeshKit.faceCenter(P, f), MeshKit.unit(MeshKit.faceNormal(P, f)))
            if rand and rand() >= where.random then
                w = if where.invert then 1 else 0 -- dropped before invert
            end
            if w >= 0.5 then
                out[i] = true
            end
        end
    end
    return out
end

-- Weighted center of the selection.
function MeshKit.center(m: KMesh, w: Weights): Vector3
    local s, t = Vector3.zero, 0
    for i, wi in w do
        s += m.P[i] * wi
        t += wi
    end
    return if t > 0 then s / t else Vector3.zero
end

local function axisRange(m: KMesh, w: Weights, ax: Vector3): (number, number)
    local lo, hi = math.huge, -math.huge
    for i in w do
        local h = m.P[i]:Dot(ax)
        lo = math.min(lo, h)
        hi = math.max(hi, h)
    end
    if lo > hi then
        return 0, 0
    end
    return lo, hi
end

-- Moves each weighted vertex toward fn(p) by its weight.
local function blendMap(m: KMesh, w: Weights, fn: (Vector3, number) -> Vector3)
    local P = m.P
    for i, wi in w do
        local p = P[i]
        local q = fn(p, i)
        P[i] = if wi >= 1 then q else p:Lerp(q, wi)
    end
end

-- Laplacian smoothing of the weighted vertices. Taubin's lambda/mu pairs keep
-- the volume when keepVolume is set; open-edge vertices stay put unless
-- moveBoundary is set.
function MeshKit.smooth(m: KMesh, w: Weights, iterations: number, factor: number, keepVolume: boolean?, moveBoundary: boolean?)
    local nb = MeshKit.neighbors(m)
    local fixed = if moveBoundary then {} else MeshKit.boundaryVerts(m)
    local P = m.P
    local function pass(lambda: number)
        local next: { [number]: Vector3 } = {}
        for i, wi in w do
            local list = nb[i]
            if #list > 0 and not fixed[i] then
                local s = Vector3.zero
                for _, j in list do
                    s += P[j]
                end
                next[i] = P[i] + (s / #list - P[i]) * (lambda * wi)
            end
        end
        for i, p in next do
            P[i] = p
        end
    end
    for _ = 1, math.clamp(math.round(iterations), 1, 200) do
        if keepVolume then
            -- a lambda/mu pair diverges above lambda ~0.7: cap it at 0.6 and blend the
            -- rest toward a second 0.6 pair (factor 1 = two full pairs)
            local lambda = math.min(factor, 0.6)
            pass(lambda)
            pass(-lambda * 1.06)
            if factor > 0.6 then
                local t = math.min((factor - 0.6) / 0.4, 1)
                local before: { [number]: Vector3 } = {}
                for i in w do
                    before[i] = P[i]
                end
                pass(0.6)
                pass(-0.6 * 1.06)
                for i, p in before do
                    P[i] = p + (P[i] - p) * t
                end
            end
        else
            pass(factor)
        end
    end
end

-- Global and regional deformers. `op` names the deformer; `o` holds its
-- parameters (Roblox types); `w` = vertex weights from `where`.
function MeshKit.deform(m: KMesh, op: string, o: any, w: Weights): string?
    local P = m.P
    if next(w) == nil then
        return nil
    end
    local d2r = math.pi / 180
    if op == "move" then
        local off: Vector3 = o.offset or Vector3.zero
        blendMap(m, w, function(p)
            return p + off
        end)
    elseif op == "rotate" then
        local c: Vector3 = o.about or MeshKit.center(m, w)
        local r: Vector3 = o.rotation or Vector3.zero
        blendMap(m, w, function(p)
            return c + MeshKit.orient(p - c, r)
        end)
    elseif op == "scale" then
        local c: Vector3 = o.about or MeshKit.center(m, w)
        local s: Vector3 = o.factor or Vector3.one
        local B: CFrame? = o.basis -- the factor's axes (a rotation), else the mesh's own
        blendMap(m, w, function(p)
            if B then
                return c + B:VectorToObjectSpace(B:VectorToWorldSpace(p - c) * s)
            end
            return c + (p - c) * s
        end)
        if s.X * s.Y * s.Z < 0 then
            -- a mirror turns the fully moved faces inside out: restore their winding
            local sel: FaceSet = {}
            for fi, f in m.F do
                local all = true
                for _, v in f do
                    if (w[v] or 0) < 1 then
                        all = false
                        break
                    end
                end
                if all then
                    sel[fi] = true
                end
            end
            MeshKit.flip(m, sel)
        end
    elseif op == "twist" or op == "taper" or op == "bend" then
        local ax: Vector3 = MeshKit.axis(o.axis or "y") or Vector3.new(0, 1, 0)
        local lo, hi = axisRange(m, w, ax)
        local len = math.max(hi - lo, 1e-6)
        local c: Vector3 = o.about or MeshKit.center(m, w)
        local base = c - ax * c:Dot(ax) + ax * lo -- the axis line at the low end
        if op == "twist" then
            local angle = (o.angle or 90) * d2r
            blendMap(m, w, function(p)
                local t = (p:Dot(ax) - lo) / len
                return base + MeshKit.rotate(p - base, ax, angle * t)
            end)
        elseif op == "taper" then
            local f = o.factor or 0.5
            blendMap(m, w, function(p)
                local rel = p - base
                local h = rel:Dot(ax)
                local t = h / len
                return base + ax * h + (rel - ax * h) * (1 + (f - 1) * t)
            end)
        else
            local toward: Vector3 = MeshKit.axis(o.toward or (if ax.X ~= 0 then "y" else "x")) or Vector3.new(1, 0, 0)
            toward = MeshKit.unit(toward - ax * toward:Dot(ax), Vector3.new(1, 0, 0))
            local theta = (o.angle or 45) * d2r
            if math.abs(theta) < 1e-6 then
                return nil
            end
            local R = len / theta
            blendMap(m, w, function(p)
                local rel = p - base
                local h = rel:Dot(ax)
                local y = rel:Dot(toward)
                local rest = rel - ax * h - toward * y
                local hc = math.clamp(h, 0, len)
                local th = theta * hc / len
                local nh = (R - y) * math.sin(th)
                local ny = R - (R - y) * math.cos(th)
                local extra = h - hc
                nh += extra * math.cos(th)
                ny += extra * math.sin(th)
                return base + ax * nh + toward * ny + rest
            end)
        end
    elseif op == "noise" or op == "jitter" then
        local amount = o.amount or 0.2
        local seed = o.seed or 1
        if op == "jitter" then
            local rand = MeshKit.rng(seed)
            blendMap(m, w, function(p)
                local v = Vector3.new(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1)
                return p + v * amount
            end)
        else
            local freq = 1 / math.max(o.scale or 2, 1e-3)
            local oct = math.clamp(math.round(o.octaves or 3), 1, 6)
            local N = if o.along == "xyz" then nil else MeshKit.vertexNormals(m)
            local F: CFrame? = o.frame -- samples the noise field at F * p (world space)
            blendMap(m, w, function(p, i)
                local q = if F then F * p else p
                if N then
                    return p + N[i] * (amount * 2 * MeshKit.fbm(q, freq, oct, seed))
                end
                local v = Vector3.new(
                    MeshKit.fbm(q, freq, oct, seed),
                    MeshKit.fbm(q, freq, oct, seed + 17.3),
                    MeshKit.fbm(q, freq, oct, seed + 41.7)
                ) * (amount * 2)
                return p + (if F then F:VectorToObjectSpace(v) else v)
            end)
        end
    elseif op == "inflate" then
        local N = MeshKit.vertexNormals(m)
        local amount = o.amount or 0.2
        blendMap(m, w, function(p, i)
            return p + N[i] * amount
        end)
    elseif op == "spherify" then
        local c: Vector3 = o.about or MeshKit.center(m, w)
        local total, count = 0, 0
        for i in w do
            total += (P[i] - c).Magnitude
            count += 1
        end
        local radius = o.radius or total / math.max(count, 1)
        local f = math.clamp(o.factor or 1, 0, 1)
        blendMap(m, w, function(p)
            return p:Lerp(c + MeshKit.unit(p - c) * radius, f)
        end)
    elseif op == "smooth" then
        MeshKit.smooth(m, w, o.iterations or 5, math.clamp(o.factor or 0.5, 0, 1), o.keep_volume ~= false, o.move_boundary)
    elseif op == "flatten" then
        local ax: Vector3 = MeshKit.axis(o.axis or "y") or Vector3.new(0, 1, 0)
        local value = o.value
        if value == nil then
            value = MeshKit.center(m, w):Dot(ax)
        end
        local f = math.clamp(o.factor or 1, 0, 1)
        blendMap(m, w, function(p)
            return p + ax * ((value - p:Dot(ax)) * f)
        end)
    elseif op == "wave" then
        local disp: Vector3 = MeshKit.axis(o.axis or "y") or Vector3.new(0, 1, 0)
        local along: Vector3 = MeshKit.axis(o.along or "x") or Vector3.new(1, 0, 0)
        local amp, wl, phase = o.amplitude or 0.5, math.max(o.wavelength or 4, 1e-3), (o.phase or 0) * d2r
        blendMap(m, w, function(p)
            return p + disp * (amp * math.sin(2 * math.pi * p:Dot(along) / wl + phase))
        end)
    else
        return "unknown deformer " .. op
    end
    return nil
end

-- Closest point to p on triangle abc (Ericson, Real-Time Collision Detection 5.1.5).
function MeshKit.closestOnTri(p: Vector3, a: Vector3, b: Vector3, c: Vector3): Vector3
    local ab, ac, ap = b - a, c - a, p - a
    local d1, d2 = ab:Dot(ap), ac:Dot(ap)
    if d1 <= 0 and d2 <= 0 then
        return a
    end
    local bp = p - b
    local d3, d4 = ab:Dot(bp), ac:Dot(bp)
    if d3 >= 0 and d4 <= d3 then
        return b
    end
    local vc = d1 * d4 - d3 * d2
    if vc <= 0 and d1 >= 0 and d3 <= 0 then
        return a + ab * (d1 / (d1 - d3))
    end
    local cp = p - c
    local d5, d6 = ab:Dot(cp), ac:Dot(cp)
    if d6 >= 0 and d5 <= d6 then
        return c
    end
    local vb = d5 * d2 - d1 * d6
    if vb <= 0 and d2 >= 0 and d6 <= 0 then
        return a + ac * (d2 / (d2 - d6))
    end
    local va = d3 * d6 - d5 * d4
    if va <= 0 and (d4 - d3) >= 0 and (d5 - d6) >= 0 then
        return b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6)))
    end
    local denom = 1 / (va + vb + vc)
    return a + ab * (vb * denom) + ac * (vc * denom)
end

-- Closest point on the surface to each of `points`: returns the snapped points.
function MeshKit.project(m: KMesh, points: { Vector3 }): { Vector3 }
    local P = m.P
    if #P == 0 or #m.F == 0 then
        return points
    end
    local vf: { { number } } = table.create(#P)
    for i = 1, #P do
        vf[i] = {}
    end
    local maxEdge = 0
    for fi, f in m.F do
        local n = #f
        for k = 1, n do
            table.insert(vf[f[k]], fi)
            maxEdge = math.max(maxEdge, (P[f[k]] - P[f[k % n + 1]]).Magnitude)
        end
    end
    local closestOnTri = MeshKit.closestOnTri
    local out = table.create(#points)
    for pi, p in points do
        local best, bestD = 1, math.huge
        for i, q in P do
            local d = (q - p).Magnitude
            if d < bestD then
                best, bestD = i, d
            end
        end
        local reach = bestD + maxEdge
        local checked: { [number]: boolean } = {}
        local hit, hitD = P[best], bestD
        for i, q in P do
            if (q - p).Magnitude <= reach then
                for _, fi in vf[i] do
                    if not checked[fi] then
                        checked[fi] = true
                        local f = m.F[fi]
                        for k = 2, #f - 1 do
                            local c = closestOnTri(p, P[f[1]], P[f[k]], P[f[k + 1]])
                            local d = (c - p).Magnitude
                            if d < hitD then
                                hit, hitD = c, d
                            end
                        end
                    end
                end
            end
        end
        out[pi] = hit
    end
    return out
end

-- Points every `step` studs along a polyline (the dabs of a stroke).
function MeshKit.resample(path: { Vector3 }, step: number): { Vector3 }
    local out = { path[1] }
    local carry = 0
    for k = 2, #path do
        local a, b = path[k - 1], path[k]
        local seg = (b - a).Magnitude
        local t = step - carry
        while t <= seg do
            table.insert(out, a:Lerp(b, t / seg))
            t += step
        end
        carry = seg - (t - step)
    end
    if #path > 1 and (out[#out] - path[#path]).Magnitude > step * 0.25 then
        table.insert(out, path[#path])
    end
    return out
end

-- Mirror functions for a symmetry spec such as "x" or "xz" (identity first).
function MeshKit.mirrors(sym: any): { (Vector3) -> Vector3 }
    local list: { (Vector3) -> Vector3 } = {
        function(v: Vector3): Vector3
            return v
        end,
    }
    if type(sym) ~= "string" then
        return list
    end
    for _, letter in { "x", "y", "z" } do
        if string.find(string.lower(sym), letter, 1, true) then
            local s = Vector3.new(if letter == "x" then -1 else 1, if letter == "y" then -1 else 1, if letter == "z" then -1 else 1)
            local count = #list
            for k = 1, count do
                local f = list[k]
                table.insert(list, function(v: Vector3): Vector3
                    return f(v) * s
                end)
            end
        end
    end
    return list
end

MeshKit.BRUSHES = {
    draw = "union", layer = "union", inflate = "union", crease = "union", blob = "union", clay = "union",
    smooth = "step", flatten = "step", scrape = "step", fill = "step", pinch = "step", nudge = "step", grab = "grab",
} :: { [string]: string }

-- One sculpt stroke. o: brush, points {Vector3} (model space), radius,
-- strength 0..1, amount (studs, raise height for draw/layer/inflate/crease/
-- blob/clay), falloff, spacing (fraction of radius between dabs), symmetry
-- ("x", "xz", ...), invert, project (snap points to the surface, default
-- true), offset (grab), normal (fixed push direction), backfaces (also move
-- vertices facing away). Raise-type brushes take the strongest dab per vertex,
-- so a stroke never piles up past `amount`. Returns the number of vertices moved.
function MeshKit.stroke(m: KMesh, o: any): (number, string?)
    local brush = o.brush or "draw"
    local family = MeshKit.BRUSHES[brush]
    if not family then
        return 0, "unknown brush " .. tostring(brush)
    end
    local P = m.P
    local points: { Vector3 } = o.points or {}
    if #points == 0 or #P == 0 then
        return 0, "stroke needs points and a mesh"
    end
    local r = math.max(o.radius or 1, 1e-3)
    local s = math.clamp(o.strength or (if family == "grab" then 1 else 0.5), 0, 1)
    local sign = if o.invert then -1 else 1
    local amount = (o.amount or r * 0.5 * s) * sign
    local curve = o.falloff or "smooth"
    local raw = points -- grab drags by the unprojected points
    if o.project ~= false then
        points = MeshKit.project(m, points)
    end
    local N = MeshKit.vertexNormals(m)
    local query = MeshKit.grid(P, r)
    local mirrors = MeshKit.mirrors(o.symmetry)
    local moved: { [number]: boolean } = {}
    local fixedNormal: Vector3? = if o.normal then MeshKit.unit(o.normal) else nil
    local nbCache: { { number } }? = nil

    -- Area normal and center around c from the current positions.
    local function area(c: Vector3): (Vector3, Vector3)
        local n, sum, tw = Vector3.zero, Vector3.zero, 0
        query(c, r * 1.25, function(i)
            local d = (P[i] - c).Magnitude
            local wf = MeshKit.falloff(curve, d, r)
            if wf > 0 then
                n += N[i] * wf
                sum += P[i] * wf
                tw += wf
            end
        end)
        return fixedNormal or MeshKit.unit(n), if tw > 0 then sum / tw else c
    end

    if family == "grab" then
        local origin = points[1]
        local offset: Vector3 = o.offset or (if #raw > 1 then raw[#raw] - raw[1] else Vector3.zero)
        local shift: { [number]: Vector3 } = {}
        for _, mf in mirrors do
            local c = mf(origin)
            local off = mf(offset)
            query(c, r, function(i, d)
                local wf = MeshKit.falloff(curve, d, r) * s
                if wf > 0 then
                    shift[i] = (shift[i] or Vector3.zero) + off * wf
                end
            end)
        end
        for i, v in shift do
            P[i] += v
            moved[i] = true
        end
    else
        local dabs = MeshKit.resample(points, math.max((o.spacing or 0.25) * r, r * 0.05))
        if family == "union" then
            local W: { [number]: number } = {}
            local D: { [number]: Vector3 } = {} -- push direction per vertex
            local Cn: { [number]: Vector3 } = {} -- center of the dab that won
            for _, dab in dabs do
                local n0 = area(dab)
                for _, mf in mirrors do
                    local c, n = mf(dab), mf(n0)
                    query(c, r, function(i, d)
                        if o.backfaces or N[i]:Dot(n) > -0.2 then
                            local wf = MeshKit.falloff(curve, d, r)
                            if wf > (W[i] or 0) then
                                W[i], D[i], Cn[i] = wf, n, c
                            end
                        end
                    end)
                end
            end
            for i, wf in W do
                local p, n, c = P[i], D[i], Cn[i]
                local delta: Vector3
                if brush == "inflate" then
                    delta = N[i] * (amount * wf)
                elseif brush == "clay" then
                    -- fills up to the dab's plane; inverted, carves down to it
                    local rise = (c + n * amount - p):Dot(n)
                    delta = n * ((if amount < 0 then math.min(rise, 0) else math.max(rise, 0)) * wf)
                elseif brush == "crease" or brush == "blob" then
                    local toward = c - p
                    toward -= n * toward:Dot(n)
                    local pinch = if brush == "crease" then 0.5 * s else -0.25 * s
                    local depth = if brush == "crease" then -amount else amount
                    delta = n * (depth * wf) + toward * (pinch * wf)
                else -- draw, layer
                    delta = n * (amount * wf)
                end
                if delta.Magnitude > 0 then
                    P[i] = p + delta
                    moved[i] = true
                end
            end
        else
            for k, dab in dabs do
                local tangent = if k < #dabs then dabs[k + 1] - dab elseif k > 1 then dab - dabs[k - 1] else Vector3.zero
                for _, mf in mirrors do
                    local c = mf(dab)
                    local n, ca = area(c)
                    local t = mf(tangent)
                    local hits: { number } = {}
                    local wts: { number } = {}
                    query(c, r * 1.25, function(i)
                        local d = (P[i] - c).Magnitude
                        if d <= r and (o.backfaces or N[i]:Dot(n) > -0.2) then
                            table.insert(hits, i)
                            table.insert(wts, MeshKit.falloff(curve, d, r))
                        end
                    end)
                    if brush == "smooth" then
                        local nb = nbCache or MeshKit.neighbors(m)
                        nbCache = nb
                        local snap = table.create(#hits)
                        for h, i in hits do
                            local list = (nb :: { { number } })[i]
                            if #list > 0 then
                                local sum = Vector3.zero
                                for _, j in list do
                                    sum += P[j]
                                end
                                snap[h] = P[i] + (sum / #list - P[i]) * (s * wts[h])
                            else
                                snap[h] = P[i]
                            end
                        end
                        for h, i in hits do
                            P[i] = snap[h]
                            moved[i] = true
                        end
                    else
                        for h, i in hits do
                            local p, wf = P[i], wts[h] * s
                            if brush == "pinch" then
                                local v = c - p
                                v -= n * v:Dot(n)
                                P[i] = p + v * (0.5 * wf * sign)
                            elseif brush == "nudge" then
                                local tv = t - n * t:Dot(n)
                                P[i] = p + tv * wf
                            else
                                local z = (p - ca):Dot(n)
                                if brush == "flatten" or (brush == "scrape" and z > 0) or (brush == "fill" and z < 0) then
                                    P[i] = p - n * (z * wf)
                                end
                            end
                            moved[i] = true
                        end
                    end
                end
            end
        end
    end
    local count = 0
    for _ in moved do
        count += 1
    end
    return count, nil
end

-- Averages of per-corner attributes used when faces are split.
local function mixColor(a: Color3, b: Color3): Color3
    return a:Lerp(b, 0.5)
end
local function avgColor(list: { Color3 }): Color3
    local r, g, b = 0, 0, 0
    for _, c in list do
        r += c.R
        g += c.G
        b += c.B
    end
    return Color3.new(r / #list, g / #list, b / #list)
end
local function avgUV(list: { Vector2 }): Vector2
    local s = Vector2.new(0, 0)
    for _, u in list do
        s += u
    end
    return s / #list
end

-- Catmull-Clark (smooth) or linear (smooth = false) subdivision, `levels`
-- times. Every face becomes quads. Edges between faces bent more than
-- creaseAngle degrees stay sharp, like open edges. Refuses to pass the
-- triangle budget.
function MeshKit.subdivide(m: KMesh, levels: number, smooth: boolean, creaseAngle: number?): string?
    local creaseCos = if creaseAngle then math.cos(math.rad(creaseAngle)) else nil
    for _ = 1, math.clamp(math.round(levels), 1, 4) do
        local P, F = m.P, m.F
        local corners = 0
        for _, f in F do
            corners += #f
        end
        if 2 * corners > MeshKit.MAX_TRIS then
            return string.format("subdivide would make %d triangles (max %d)", 2 * corners, MeshKit.MAX_TRIS)
        end
        local V = #P
        local FP = table.create(#F)
        local FN = table.create(#F)
        for i, f in F do
            FP[i] = MeshKit.faceCenter(P, f)
            FN[i] = MeshKit.unit(MeshKit.faceNormal(P, f))
        end
        local edges: { [number]: { a: number, b: number, faces: { number }, index: number, sharp: boolean } } = {}
        local order: { number } = {}
        for fi, f in F do
            local n = #f
            for k = 1, n do
                local a, b = f[k], f[k % n + 1]
                local key = MeshKit.edgeKey(a, b)
                local e = edges[key]
                if e then
                    table.insert(e.faces, fi)
                else
                    edges[key] = { a = a, b = b, faces = { fi }, index = 0, sharp = false }
                    table.insert(order, key)
                end
            end
        end
        if V + #order + #F > MeshKit.MAX_VERTS then
            return string.format("subdivide would make %d vertices (max %d)", V + #order + #F, MeshKit.MAX_VERTS)
        end
        local newP = table.create(V + #order + #F)
        for idx, key in order do
            local e = edges[key]
            e.index = V + idx
            local mid = (P[e.a] + P[e.b]) / 2
            local sharp = #e.faces ~= 2
            if not sharp and creaseCos and FN[e.faces[1]]:Dot(FN[e.faces[2]]) < creaseCos then
                sharp = true
            end
            e.sharp = sharp
            newP[V + idx] = if smooth and not sharp then (P[e.a] + P[e.b] + FP[e.faces[1]] + FP[e.faces[2]]) / 4 else mid
        end
        for i, c in FP do
            newP[V + #order + i] = c
        end
        if smooth then
            local fsum = table.create(V, Vector3.zero)
            local fcount = table.create(V, 0)
            local esum = table.create(V, Vector3.zero)
            local ecount = table.create(V, 0)
            local ssum = table.create(V, Vector3.zero)
            local scount = table.create(V, 0)
            for i, f in F do
                for _, v in f do
                    fsum[v] += FP[i]
                    fcount[v] += 1
                end
            end
            for _, key in order do
                local e = edges[key]
                local mid = (P[e.a] + P[e.b]) / 2
                esum[e.a] += mid
                esum[e.b] += mid
                ecount[e.a] += 1
                ecount[e.b] += 1
                if e.sharp then
                    ssum[e.a] += P[e.b]
                    ssum[e.b] += P[e.a]
                    scount[e.a] += 1
                    scount[e.b] += 1
                end
            end
            for v = 1, V do
                local p = P[v]
                local ks = scount[v]
                if ks >= 3 or fcount[v] == 0 then
                    newP[v] = p
                elseif ks == 2 then
                    newP[v] = (ssum[v] + p * 6) / 8
                else
                    local n = fcount[v]
                    local Q = fsum[v] / n
                    local R = esum[v] / math.max(ecount[v], 1)
                    newP[v] = (Q + R * 2 + p * (n - 3)) / n
                end
            end
        else
            for v = 1, V do
                newP[v] = P[v]
            end
        end
        local mc, mu = m.C, m.UV
        local newF: { { number } } = {}
        local newC: { { Color3 } }? = if mc then {} else nil
        local newU: { { Vector2 } }? = if mu then {} else nil
        for fi, f in F do
            local n = #f
            local fp = V + #order + fi
            for k = 1, n do
                local prev, nxt = f[(k - 2) % n + 1], f[k % n + 1]
                table.insert(newF, {
                    f[k],
                    edges[MeshKit.edgeKey(f[k], nxt)].index,
                    fp,
                    edges[MeshKit.edgeKey(prev, f[k])].index,
                })
                if newC and mc then
                    local cc = mc[fi]
                    table.insert(newC, { cc[k], mixColor(cc[k], cc[k % n + 1]), avgColor(cc), mixColor(cc[(k - 2) % n + 1], cc[k]) })
                end
                if newU and mu then
                    local uu = mu[fi]
                    table.insert(newU, { uu[k], (uu[k] + uu[k % n + 1]) / 2, avgUV(uu), (uu[(k - 2) % n + 1] + uu[k]) / 2 })
                end
            end
        end
        m.P, m.F, m.C, m.UV = newP, newF, newC, newU
    end
    return nil
end

local function reverseFace(m: KMesh, i: number)
    local f = m.F[i]
    local n = #f
    local function rev(t: { any })
        -- keep the first corner, reverse the rest: {1, 2, 3, 4} -> {1, 4, 3, 2}
        for k = 2, math.floor((n + 1) / 2) do
            t[k], t[n - k + 2] = t[n - k + 2], t[k]
        end
    end
    rev(f)
    local mc, mu = m.C, m.UV
    if mc then
        rev(mc[i])
    end
    if mu then
        rev(mu[i])
    end
end

function MeshKit.flip(m: KMesh, sel: FaceSet)
    for i in sel do
        reverseFace(m, i)
    end
end

-- Extrudes the selected faces `distance` studs. Connected faces move as one
-- region (along their average normal, or each vertex along its own averaged
-- normal with along = "normal", or along a vector); individual = true
-- extrudes each face on its own. New side walls join the old rim.
function MeshKit.extrude(m: KMesh, sel: FaceSet, distance: number, individual: boolean?, along: any): (number, string?)
    local P, F = m.P, m.F
    local groups: { { number } } = {}
    if individual then
        for i in sel do
            table.insert(groups, { i })
        end
    else
        local list: { number } = {}
        for i in sel do
            table.insert(list, i)
        end
        table.sort(list)
        -- one group per edge-connected island of the selection
        local byEdge: { [number]: { number } } = {}
        for _, fi in list do
            local f = F[fi]
            for k = 1, #f do
                local key = MeshKit.edgeKey(f[k], f[k % #f + 1])
                local faces = byEdge[key]
                if faces then
                    table.insert(faces, fi)
                else
                    byEdge[key] = { fi }
                end
            end
        end
        local seen: { [number]: boolean } = {}
        for _, start in list do
            if not seen[start] then
                seen[start] = true
                local group = { start }
                local q = 1
                while q <= #group do
                    local f = F[group[q]]
                    for k = 1, #f do
                        for _, fi in byEdge[MeshKit.edgeKey(f[k], f[k % #f + 1])] do
                            if not seen[fi] then
                                seen[fi] = true
                                table.insert(group, fi)
                            end
                        end
                    end
                    q += 1
                end
                table.sort(group)
                table.insert(groups, group)
            end
        end
    end
    local added = 0
    for _, group in groups do
        local directed: { [number]: boolean } = {}
        local areaN = Vector3.zero
        local areaSum = 0
        local vnorm: { [number]: Vector3 } = {}
        for _, fi in group do
            local f = F[fi]
            local fn = MeshKit.faceNormal(P, f)
            areaN += fn
            areaSum += fn.Magnitude
            for k = 1, #f do
                directed[f[k] * 65536 + f[k % #f + 1]] = true
                vnorm[f[k]] = (vnorm[f[k]] or Vector3.zero) + MeshKit.unit(fn)
            end
        end
        local dirFor: (number) -> Vector3
        if typeof(along) == "Vector3" then
            local d = MeshKit.unit(along)
            dirFor = function(_v)
                return d
            end
        elseif along == "normal" or areaN.Magnitude < 1e-3 * areaSum then
            -- also when the region's normals cancel out (a ring, a closed shell)
            dirFor = function(v)
                return MeshKit.unit(vnorm[v])
            end
        else
            local d = MeshKit.unit(areaN)
            dirFor = function(_v)
                return d
            end
        end
        local dup: { [number]: number } = {}
        for v in vnorm do
            table.insert(P, P[v] + dirFor(v) * distance)
            dup[v] = #P
        end
        if #P > MeshKit.MAX_VERTS then
            return added, "extrude would pass the vertex limit"
        end
        local mc, mu = m.C, m.UV
        for _, fi in group do
            local f = F[fi]
            local n = #f
            for k = 1, n do
                local a, b = f[k], f[k % n + 1]
                if not directed[b * 65536 + a] then
                    local len = (P[b] - P[a]).Magnitude
                    local cols = if mc then { mc[fi][k], mc[fi][k % n + 1], mc[fi][k % n + 1], mc[fi][k] } else nil
                    local uvs = if mu then { Vector2.new(0, 0), Vector2.new(len / 4, 0), Vector2.new(len / 4, math.abs(distance) / 4), Vector2.new(0, math.abs(distance) / 4) } else nil
                    -- faces out for both signs: the wall's normal follows the extrusion
                    MeshKit.addFace(m, { a, b, dup[b], dup[a] }, uvs, cols)
                    added += 1
                end
            end
            for k, v in f do
                f[k] = dup[v]
            end
        end
    end
    MeshKit.compact(m)
    if MeshKit.triCount(m) > MeshKit.MAX_TRIS then
        return added, "extrude passed the triangle limit"
    end
    return added, nil
end

-- Insets each selected face by `amount` studs (optionally raised `depth`),
-- leaving a ring of quads around a smaller copy of the face.
function MeshKit.inset(m: KMesh, sel: FaceSet, amount: number, depth: number?): number
    local P = m.P
    local count = 0
    local ids: { number } = {}
    for i in sel do
        table.insert(ids, i)
    end
    table.sort(ids)
    local mc, mu = m.C, m.UV
    for _, fi in ids do
        local f = m.F[fi]
        local n = #f
        local nrm = MeshKit.unit(MeshKit.faceNormal(P, f))
        -- lim = distance from the center to the nearest edge line; for a
        -- triangle that is below the inradius, where the inset would flip
        local c = MeshKit.faceCenter(P, f)
        local minEdge, lim = math.huge, math.huge
        for k = 1, n do
            local a = P[f[k]]
            local e = P[f[k % n + 1]] - a
            minEdge = math.min(minEdge, e.Magnitude)
            lim = math.min(lim, (c - a):Cross(MeshKit.unit(e)).Magnitude)
        end
        local t = math.min(amount, minEdge * 0.45, lim * 0.9)
        local inner: { number } = table.create(n, 0)
        for k = 1, n do
            local p = P[f[k]]
            local dp = MeshKit.unit(p - P[f[(k - 2) % n + 1]])
            local dn = MeshKit.unit(P[f[k % n + 1]] - p)
            local mp, mn = nrm:Cross(dp), nrm:Cross(dn)
            local denom = math.max(1 + mp:Dot(mn), 0.2)
            table.insert(P, p + (mp + mn) * (t / denom) + nrm * (depth or 0))
            inner[k] = #P
        end
        local cc = if mc then mc[fi] else nil
        local uu = if mu then mu[fi] else nil
        for k = 1, n do
            local k2 = k % n + 1
            MeshKit.addFace(m, { f[k], f[k2], inner[k2], inner[k] },
                if uu then { uu[k], uu[k2], uu[k2], uu[k] } else nil,
                if cc then { cc[k], cc[k2], cc[k2], cc[k] } else nil)
        end
        for k = 1, n do
            f[k] = inner[k]
        end
        count += 1
    end
    return count
end

-- Splits quads into triangles along the shorter diagonal.
function MeshKit.triangulate(m: KMesh, sel: FaceSet?)
    local P = m.P
    local F: { { number } } = {}
    local mc, mu = m.C, m.UV
    local C: { { Color3 } }? = if mc then {} else nil
    local U: { { Vector2 } }? = if mu then {} else nil
    for i, f in m.F do
        if #f == 4 and (not sel or sel[i]) then
            local a, b, c, d = 1, 2, 3, 4
            if (P[f[2]] - P[f[4]]).Magnitude < (P[f[1]] - P[f[3]]).Magnitude then
                a, b, c, d = 2, 3, 4, 1
            end
            table.insert(F, { f[a], f[b], f[c] })
            table.insert(F, { f[c], f[d], f[a] })
            if C and mc then
                local cc = mc[i]
                table.insert(C, { cc[a], cc[b], cc[c] })
                table.insert(C, { cc[c], cc[d], cc[a] })
            end
            if U and mu then
                local uu = mu[i]
                table.insert(U, { uu[a], uu[b], uu[c] })
                table.insert(U, { uu[c], uu[d], uu[a] })
            end
        else
            table.insert(F, f)
            if C and mc then
                table.insert(C, mc[i])
            end
            if U and mu then
                table.insert(U, mu[i])
            end
        end
    end
    m.F, m.C, m.UV = F, C, U
end

-- Merges triangle t2 into t1 when they share an edge: returns the quad corner
-- order as {i1, i2, i3} indices into t1 plus the index of t2's extra corner.
local function quadFromPair(t1: { number }, t2: { number }): ({ number }?, number?)
    local extra2 = 0
    for k, v in t2 do
        if not table.find(t1, v) then
            if extra2 ~= 0 then
                return nil, nil
            end
            extra2 = k
        end
    end
    local lone = 0
    for k, v in t1 do
        if not table.find(t2, v) then
            lone = k
        end
    end
    if extra2 == 0 or lone == 0 then
        return nil, nil
    end
    -- rotate t1 so its lone corner is second: (a, b, c), shared edge c -> a
    local a = (lone - 2) % 3 + 1
    local c = lone % 3 + 1
    -- t2 must run a -> c for consistent winding
    local ia, ic = table.find(t2, t1[a]), table.find(t2, t1[c])
    if not ia or not ic or ic ~= ia % 3 + 1 then
        return nil, nil
    end
    return { a, lone, c }, extra2
end

-- Pairs neighbouring triangles into quads when they are nearly coplanar
-- (within `angle` degrees) and form a reasonably square quad.
function MeshKit.quadify(m: KMesh, angle: number?): number
    local P, F = m.P, m.F
    local cosLimit = math.cos(math.rad(angle or 40))
    local E = MeshKit.edgeFaces(m)
    local cand: { { number } } = {}
    for _, faces in E do
        if #faces == 2 then
            local f1, f2 = faces[1], faces[2]
            if #F[f1] == 3 and #F[f2] == 3 then
                local n1 = MeshKit.unit(MeshKit.faceNormal(P, F[f1]))
                local n2 = MeshKit.unit(MeshKit.faceNormal(P, F[f2]))
                local dot = n1:Dot(n2)
                if dot >= cosLimit then
                    local order, extra = quadFromPair(F[f1], F[f2])
                    if order and extra then
                        local q = { F[f1][order[1]], F[f1][order[2]], F[f1][order[3]], F[f2][extra] }
                        -- squareness: corners near 90 degrees; every corner must
                        -- be convex (a dart puts its face point on a corner)
                        local score = dot
                        local nq = MeshKit.unit(MeshKit.faceNormal(P, q))
                        local convex = true
                        for k = 1, 4 do
                            local p = P[q[k]]
                            local u = MeshKit.unit(P[q[k % 4 + 1]] - p)
                            local v = MeshKit.unit(P[q[(k - 2) % 4 + 1]] - p)
                            score -= math.abs(u:Dot(v)) * 0.5
                            if u:Cross(v):Dot(nq) <= 1e-6 then
                                convex = false
                            end
                        end
                        if convex then
                            table.insert(cand, { score, f1, f2 })
                        end
                    end
                end
            end
        end
    end
    table.sort(cand, function(x, y)
        return x[1] > y[1]
    end)
    local used: { [number]: boolean } = {}
    local drop: { [number]: boolean } = {}
    local mc, mu = m.C, m.UV
    local merged = 0
    for _, c in cand do
        local f1, f2 = c[2], c[3]
        if not used[f1] and not used[f2] then
            local order, extra = quadFromPair(F[f1], F[f2])
            if order and extra then
                used[f1], used[f2] = true, true
                local t1, t2 = F[f1], F[f2]
                F[f1] = { t1[order[1]], t1[order[2]], t1[order[3]], t2[extra] }
                if mc then
                    mc[f1] = { mc[f1][order[1]], mc[f1][order[2]], mc[f1][order[3]], mc[f2][extra] }
                end
                if mu then
                    mu[f1] = { mu[f1][order[1]], mu[f1][order[2]], mu[f1][order[3]], mu[f2][extra] }
                end
                drop[f2] = true
                merged += 1
            end
        end
    end
    if merged > 0 then
        MeshKit.filterFaces(m, function(i)
            return not drop[i]
        end)
    end
    return merged
end

-- Makes the mesh symmetric across the plane axis = 0: keeps the `side` half
-- ("+" or "-") and mirrors it over (cut = true), or adds a mirrored copy
-- (cut = false). Vertices within `tolerance` of the plane are snapped and shared.
function MeshKit.mirror(m: KMesh, axisName: string?, side: string?, cut: boolean?, tolerance: number?): string?
    local ax = MeshKit.axis(axisName or "x")
    if not ax then
        return "axis must be x, y or z"
    end
    if side ~= nil and side ~= "+" and side ~= "-" then
        return 'mirror side must be "+" or "-"'
    end
    ax = Vector3.new(math.abs(ax.X), math.abs(ax.Y), math.abs(ax.Z))
    local lo, hi = MeshKit.bounds(m)
    local tol = tolerance or math.max((hi - lo).Magnitude * 1e-4, 1e-4)
    local P = m.P
    for i, p in P do
        if math.abs(p:Dot(ax)) <= tol then
            P[i] = p - ax * p:Dot(ax)
        end
    end
    local keepSign = if side == "-" then -1 else 1
    if cut ~= false then
        -- Cut faces that cross the plane (snapped vertices are exactly on it),
        -- so the kept half ends on the plane. Cut points are shared per edge.
        local cutAt: { [number]: number } = {}
        local mc, mu = m.C, m.UV
        for fi = 1, #m.F do
            local f = m.F[fi]
            local n = #f
            local d = table.create(n, 0)
            local pos, neg = false, false
            for k, v in f do
                d[k] = P[v]:Dot(ax) * keepSign
                pos = pos or d[k] > 0
                neg = neg or d[k] < 0
            end
            if pos and neg then
                local vs: { number } = {}
                local us: { Vector2 } = {}
                local cs: { Color3 } = {}
                for k = 1, n do
                    local k2 = k % n + 1
                    if d[k] >= 0 then
                        table.insert(vs, f[k])
                        if mu then
                            table.insert(us, mu[fi][k])
                        end
                        if mc then
                            table.insert(cs, mc[fi][k])
                        end
                    end
                    if (d[k] > 0 and d[k2] < 0) or (d[k] < 0 and d[k2] > 0) then
                        local t = d[k] / (d[k] - d[k2])
                        local key = MeshKit.edgeKey(f[k], f[k2])
                        local v = cutAt[key]
                        if not v then
                            local p = P[f[k]]:Lerp(P[f[k2]], t)
                            table.insert(P, p - ax * p:Dot(ax))
                            v = #P
                            cutAt[key] = v
                        end
                        table.insert(vs, v)
                        if mu then
                            table.insert(us, mu[fi][k]:Lerp(mu[fi][k2], t))
                        end
                        if mc then
                            table.insert(cs, mc[fi][k]:Lerp(mc[fi][k2], t))
                        end
                    end
                end
                -- the kept part (3 to 5 corners) as a fan of quads from corner 1
                local a = 2
                while a < #vs do
                    local b = math.min(a + 2, #vs)
                    local g, gu, gc = { vs[1] }, { us[1] }, { cs[1] }
                    for j = a, b do
                        table.insert(g, vs[j])
                        if mu then
                            table.insert(gu, us[j])
                        end
                        if mc then
                            table.insert(gc, cs[j])
                        end
                    end
                    if a == 2 then
                        m.F[fi] = g
                        if mu then
                            mu[fi] = gu
                        end
                        if mc then
                            mc[fi] = gc
                        end
                    else
                        MeshKit.addFace(m, g, if mu then gu else nil, if mc then gc else nil)
                    end
                    a = b
                end
            end
        end
        MeshKit.filterFaces(m, function(i)
            for _, v in m.F[i] do
                if P[v]:Dot(ax) * keepSign < 0 then
                    return false
                end
            end
            return true
        end)
        MeshKit.compact(m)
        P = m.P
    end
    local s = Vector3.one - ax * 2
    local map: { [number]: number } = {}
    local count = #P
    for i = 1, count do
        local p = P[i]
        if math.abs(p:Dot(ax)) <= tol then
            map[i] = i
        else
            table.insert(P, p * s)
            map[i] = #P
        end
    end
    local faces = #m.F
    local mc, mu = m.C, m.UV
    for i = 1, faces do
        local f = m.F[i]
        local g = table.create(#f, 0)
        for k, v in f do
            g[k] = map[v]
        end
        local fi = MeshKit.addFace(m, g, if mu then table.clone(mu[i]) else nil, if mc then table.clone(mc[i]) else nil)
        if fi then
            reverseFace(m, fi)
        end
    end
    MeshKit.clean(m)
    if MeshKit.triCount(m) > MeshKit.MAX_TRIS then
        return "mirror passed the triangle limit"
    end
    return nil
end

-- Gives an open surface thickness: an inner copy (reversed) `thickness`
-- studs behind it and walls along the open edges.
function MeshKit.solidify(m: KMesh, thickness: number): string?
    local P = m.P
    local N = MeshKit.vertexNormals(m)
    local count, faces = #P, #m.F
    for i = 1, count do
        table.insert(P, P[i] - N[i] * thickness)
    end
    local E = MeshKit.edgeFaces(m)
    local mc, mu = m.C, m.UV
    for i = 1, faces do
        local f = m.F[i]
        local g = table.create(#f, 0)
        for k, v in f do
            g[k] = v + count
        end
        local fi = MeshKit.addFace(m, g, if mu then table.clone(mu[i]) else nil, if mc then table.clone(mc[i]) else nil)
        if fi then
            reverseFace(m, fi)
        end
        local n = #f
        for k = 1, n do
            local a, b = f[k], f[k % n + 1]
            if #E[MeshKit.edgeKey(a, b)] == 1 then
                MeshKit.addFace(m, { b, a, a + count, b + count }, nil, if mc then { mc[i][k % n + 1], mc[i][k], mc[i][k], mc[i][k % n + 1] } else nil)
            end
        end
    end
    if thickness < 0 then
        -- the copy lies in front, so the whole slab is inside out
        for fi = 1, #m.F do
            reverseFace(m, fi)
        end
    end
    if MeshKit.triCount(m) > MeshKit.MAX_TRIS then
        return "solidify passed the triangle limit"
    end
    return nil
end

-- Paints flat face colors on the selected faces.
function MeshKit.paintFaces(m: KMesh, sel: FaceSet, color: Color3): number
    local C = MeshKit.ensureColors(m)
    local count = 0
    for i in sel do
        C[i] = table.create(#m.F[i], color)
        count += 1
    end
    return count
end

-- Blends vertex colors toward `color` by each vertex's weight (smooth paint).
function MeshKit.paintVerts(m: KMesh, w: Weights, color: Color3): number
    local C = MeshKit.ensureColors(m)
    local count = 0
    for fi, f in m.F do
        local cc = C[fi]
        for k, v in f do
            local wi = w[v]
            if wi then
                cc[k] = cc[k]:Lerp(color, math.clamp(wi, 0, 1))
                count += 1
            end
        end
    end
    return count
end

-- Color ramp along an axis: stops = {{t, Color3}} with t in 0..1 across
-- [lo, hi] (default: the mesh bounds along the axis).
function MeshKit.gradient(m: KMesh, w: Weights, axisName: string?, stops: { { any } }, lo: number?, hi: number?)
    local ax = MeshKit.axis(axisName or "y") or Vector3.new(0, 1, 0)
    local blo, bhi = math.huge, -math.huge
    for _, p in m.P do
        local h = p:Dot(ax)
        blo, bhi = math.min(blo, h), math.max(bhi, h)
    end
    local a, b = lo or blo, hi or bhi
    local span = math.max(b - a, 1e-6)
    -- ties keep their given order (table.sort isn't stable): equal t = a hard edge
    for i, s in stops do
        s[3] = i
    end
    table.sort(stops, function(x, y)
        return x[1] < y[1] or (x[1] == y[1] and x[3] < y[3])
    end)
    local function sample(t: number): Color3
        if t <= stops[1][1] then
            return stops[1][2]
        end
        for k = 2, #stops do
            if t <= stops[k][1] then
                local t0, t1 = stops[k - 1][1], stops[k][1]
                return (stops[k - 1][2] :: Color3):Lerp(stops[k][2], (t - t0) / math.max(t1 - t0, 1e-6))
            end
        end
        return stops[#stops][2]
    end
    local C = MeshKit.ensureColors(m)
    for fi, f in m.F do
        for k, v in f do
            local wi = w[v]
            if wi then
                local c = sample(math.clamp((m.P[v]:Dot(ax) - a) / span, 0, 1))
                C[fi][k] = if wi >= 1 then c else C[fi][k]:Lerp(c, wi)
            end
        end
    end
end

-- Random brightness variation: per face (scale = nil or 0) or smooth noise
-- with features `scale` studs across, sampled at frame * p when given.
function MeshKit.colorNoise(m: KMesh, amount: number, scale: number?, seed: number?, sel: FaceSet?, frame: CFrame?)
    local C = MeshKit.ensureColors(m)
    local rand = MeshKit.rng(seed or 1)
    local freq = if scale and scale > 0 then 1 / scale else nil
    for fi, f in m.F do
        if not sel or sel[fi] then
            local cc = C[fi]
            local faceShift = rand() * 2 - 1
            for k, v in f do
                local q = if frame then frame * m.P[v] else m.P[v]
                local shift = if freq then MeshKit.fbm(q, freq, 2, seed or 1) * 2 else faceShift
                local c = cc[k]
                local f2 = 1 + shift * amount
                cc[k] = Color3.new(math.clamp(c.R * f2, 0, 1), math.clamp(c.G * f2, 0, 1), math.clamp(c.B * f2, 0, 1))
            end
        end
    end
end

-- Darkens creases (Blender's "dirty vertex colors"); flat and convex areas
-- keep their color.
function MeshKit.cavity(m: KMesh, strength: number, blur: number?)
    local P = m.P
    local N = MeshKit.vertexNormals(m)
    local nb = MeshKit.neighbors(m)
    local tone = table.create(#P, 0)
    for i, p in P do
        local list = nb[i]
        if #list > 0 then
            local v = Vector3.zero
            for _, j in list do
                v += MeshKit.unit(P[j] - p)
            end
            -- > 0 when neighbors rise above the tangent plane (a crease)
            tone[i] = N[i]:Dot(v / #list)
        end
    end
    for _ = 1, math.clamp(math.round(blur or 1), 0, 10) do
        local nextTone = table.create(#P, 0)
        for i in P do
            local list = nb[i]
            local s = tone[i]
            for _, j in list do
                s += tone[j]
            end
            nextTone[i] = s / (#list + 1)
        end
        tone = nextTone
    end
    -- the deepest crease gets the full strength; the floor keeps shallow dents light
    local peak = 0.1
    for _, t in tone do
        peak = math.max(peak, t)
    end
    local C = MeshKit.ensureColors(m)
    for fi, f in m.F do
        for k, v in f do
            local shade = 1 - strength * (math.max(tone[v], 0) / peak)
            local c = C[fi][k]
            C[fi][k] = Color3.new(math.clamp(c.R * shade, 0, 1), math.clamp(c.G * shade, 0, 1), math.clamp(c.B * shade, 0, 1))
        end
    end
end

-- UV projection per face corner: box (by each face's main axis), planar
-- (along `axis`), cylinder or sphere (around `axis` through the center).
-- `scale` = studs per UV unit (default: the mesh size, so UVs span 0..1).
function MeshKit.uvProject(m: KMesh, mode: string, scale: number?, axisName: string?): string?
    local P = m.P
    local lo, hi = MeshKit.bounds(m)
    local c = (lo + hi) / 2
    local size = math.max(hi.X - lo.X, hi.Y - lo.Y, hi.Z - lo.Z, 1e-6)
    local s = scale or size
    local U = MeshKit.ensureUV(m)
    local ax = MeshKit.axis(axisName or "y") or Vector3.new(0, 1, 0)
    ax = Vector3.new(math.abs(ax.X), math.abs(ax.Y), math.abs(ax.Z))
    local function frame(n: Vector3): (Vector3, Vector3)
        local best, bestDot = MeshKit.BOX_SIDES[1], -math.huge
        for _, side in MeshKit.BOX_SIDES do
            local d = n:Dot(side[1])
            if d > bestDot then
                best, bestDot = side, d
            end
        end
        return best[2], best[3]
    end
    for fi, f in m.F do
        local uv = table.create(#f, MeshKit.UV0)
        if mode == "box" or mode == "planar" then
            local right, down = frame(if mode == "box" then MeshKit.faceNormal(P, f) else ax)
            for k, v in f do
                local d = P[v] - c
                uv[k] = Vector2.new(d:Dot(right) / s + 0.5, d:Dot(down) / s + 0.5)
            end
        elseif mode == "cylinder" or mode == "sphere" then
            local right = if ax.Y > 0.5 then Vector3.new(1, 0, 0) else Vector3.new(0, 1, 0)
            local back = ax:Cross(right)
            local onAxis: { [number]: boolean } = {}
            local umin, umax = math.huge, -math.huge
            for k, v in f do
                local d = P[v] - c
                local h = d:Dot(ax)
                -- a corner on the axis (pole, cap center) has no angle: it gets its face's mean u below
                local u = 0.5
                if (d - ax * h).Magnitude < 1e-6 * size then
                    onAxis[k] = true
                else
                    u = (math.atan2(-d:Dot(back), d:Dot(right)) / (2 * math.pi)) % 1
                    umin, umax = math.min(umin, u), math.max(umax, u)
                end
                local vv = if mode == "sphere"
                    then math.acos(math.clamp(h / math.max(d.Magnitude, 1e-9), -1, 1)) / math.pi
                    else 0.5 - h / s
                uv[k] = Vector2.new(u, vv)
            end
            -- seam: keep a face from wrapping across u = 0/1
            local sum, n = 0, 0
            for k, q in uv do
                if not onAxis[k] then
                    local x = if umax - umin > 0.5 and q.X < 0.5 then q.X + 1 else q.X
                    uv[k] = Vector2.new(x, q.Y)
                    sum += x
                    n += 1
                end
            end
            if n > 0 then
                for k in onAxis do
                    uv[k] = Vector2.new(sum / n, uv[k].Y)
                end
            end
        else
            return "uv mode must be box, planar, cylinder or sphere"
        end
        U[fi] = uv
    end
    return nil
end

-- Normal groups for auto-smooth: corners of faces that meet across an edge
-- bent less than m.smooth degrees share one (engine-computed) normal.
-- Returns group ids parallel to F, and the group count.
function MeshKit.normalGroups(m: KMesh): ({ { number } }, number)
    local F = m.F
    local offset = table.create(#F, 0)
    local total = 0
    for i, f in F do
        offset[i] = total
        total += #f
    end
    local parent = table.create(total, 0)
    for i = 1, total do
        parent[i] = i
    end
    local function find(x: number): number
        while parent[x] ~= x do
            parent[x] = parent[parent[x]]
            x = parent[x]
        end
        return x
    end
    local angle = m.smooth
    if angle > 0 then
        local P = m.P
        local cosLimit = math.cos(math.rad(math.min(angle, 180)))
        local FN = table.create(#F)
        for i, f in F do
            FN[i] = MeshKit.unit(MeshKit.faceNormal(P, f))
        end
        for _, faces in MeshKit.edgeFaces(m) do
            if #faces == 2 then
                local f1, f2 = faces[1], faces[2]
                if angle >= 180 or FN[f1]:Dot(FN[f2]) >= cosLimit then
                    local a, b = F[f1], F[f2]
                    for k1, v in a do
                        local k2 = table.find(b, v)
                        if k2 then
                            local r1, r2 = find(offset[f1] + k1), find(offset[f2] + k2)
                            if r1 ~= r2 then
                                parent[r1] = r2
                            end
                        end
                    end
                end
            end
        end
    end
    local ids: { [number]: number } = {}
    local count = 0
    local out: { { number } } = table.create(#F)
    for i, f in F do
        local g = table.create(#f, 0)
        for k = 1, #f do
            local root = find(offset[i] + k)
            local id = ids[root]
            if not id then
                count += 1
                id = count
                ids[root] = id
            end
            g[k] = id
        end
        out[i] = g
    end
    return out, count
end

-- Face kinds in order as a run-length string ("q96", "t20q4"): baked and
-- published meshes turn each quad into two triangles in face order, so this
-- is enough to rebuild the quads after loading.
function MeshKit.faceKinds(m: KMesh): string
    local parts: { string } = {}
    local last, run = "", 0
    for _, f in m.F do
        local kind = if #f == 4 then "q" else "t"
        if kind == last then
            run += 1
        else
            if run > 0 then
                table.insert(parts, last .. run)
            end
            last, run = kind, 1
        end
    end
    if run > 0 then
        table.insert(parts, last .. run)
    end
    return table.concat(parts)
end

-- Rebuilds quads in a triangulated mesh from faceKinds(). Returns false (and
-- leaves the mesh alone) when the triangles don't match the record.
function MeshKit.requadify(m: KMesh, kinds: string): boolean
    local F = m.F
    local plan: { string } = {}
    for kind, n in string.gmatch(kinds, "([qt])(%d+)") do
        for _ = 1, tonumber(n) or 0 do
            table.insert(plan, kind)
        end
    end
    local need = 0
    for _, kind in plan do
        need += if kind == "q" then 2 else 1
    end
    if need ~= #F then
        return false
    end
    local newF: { { number } } = {}
    local mc, mu = m.C, m.UV
    if (mc and #mc ~= #F) or (mu and #mu ~= #F) then
        return false
    end
    local newC: { { Color3 } }? = if mc then {} else nil
    local newU: { { Vector2 } }? = if mu then {} else nil
    local i = 1
    for _, kind in plan do
        if kind == "q" then
            local t1, t2 = F[i], F[i + 1]
            if #t1 ~= 3 or #t2 ~= 3 then
                return false
            end
            local order, extra = quadFromPair(t1, t2)
            if not order or not extra then
                return false
            end
            table.insert(newF, { t1[order[1]], t1[order[2]], t1[order[3]], t2[extra] })
            if newC and mc then
                table.insert(newC, { mc[i][order[1]], mc[i][order[2]], mc[i][order[3]], mc[i + 1][extra] })
            end
            if newU and mu then
                table.insert(newU, { mu[i][order[1]], mu[i][order[2]], mu[i][order[3]], mu[i + 1][extra] })
            end
            i += 2
        else
            table.insert(newF, F[i])
            if newC and mc then
                table.insert(newC, mc[i])
            end
            if newU and mu then
                table.insert(newU, mu[i])
            end
            i += 1
        end
    end
    m.F, m.C, m.UV = newF, newC, newU
    return true
end

-- Compact JSON-ready form (sidecar backups): positions rounded to 0.1 mm.
function MeshKit.encode(m: KMesh): any
    local v = table.create(#m.P * 3, 0)
    for i, p in m.P do
        v[i * 3 - 2] = math.round(p.X * 10000) / 10000
        v[i * 3 - 1] = math.round(p.Y * 10000) / 10000
        v[i * 3] = math.round(p.Z * 10000) / 10000
    end
    local f: { number } = {}
    for _, face in m.F do
        table.insert(f, #face)
        for _, i in face do
            table.insert(f, i)
        end
    end
    local out: any = { v = v, f = f, smooth = m.smooth }
    local mc, mu = m.C, m.UV
    -- C/UV are written per corner of F: missing entries become white / (0, 0), extras are dropped
    if mc then
        local function byte(x: number): number
            return math.clamp(math.round(x * 255), 0, 255)
        end
        local c: { string } = {}
        for fi, face in m.F do
            local cc = mc[fi]
            for k = 1, #face do
                local col = if cc and cc[k] then cc[k] else MeshKit.WHITE
                table.insert(c, string.format("%02x%02x%02x", byte(col.R), byte(col.G), byte(col.B)))
            end
        end
        out.c = c
    end
    if mu then
        local u: { number } = {}
        for fi, face in m.F do
            local uu = mu[fi]
            for k = 1, #face do
                local q = if uu and uu[k] then uu[k] else MeshKit.UV0
                table.insert(u, math.round(q.X * 10000) / 10000)
                table.insert(u, math.round(q.Y * 10000) / 10000)
            end
        end
        out.uv = u
    end
    return out
end

function MeshKit.decode(t: any): (KMesh?, string?)
    if type(t) ~= "table" or type(t.v) ~= "table" or type(t.f) ~= "table" then
        return nil, "not an encoded mesh"
    end
    local m = MeshKit.new(tonumber(t.smooth) or 30)
    local v = t.v
    for i = 1, #v // 3 do
        m.P[i] = Vector3.new(v[i * 3 - 2], v[i * 3 - 1], v[i * 3])
    end
    local f = t.f
    local k = 1
    while k <= #f do
        local n = f[k]
        if n ~= 3 and n ~= 4 then
            return nil, "bad face size in encoded mesh"
        end
        local face = table.create(n, 0)
        for j = 1, n do
            face[j] = f[k + j]
        end
        table.insert(m.F, face)
        k += n + 1
    end
    -- C/UV are read per corner of F: a short list (older sources) ends in white / (0, 0), extras are ignored
    if type(t.c) == "table" then
        local C: { { Color3 } } = {}
        local idx = 1
        for _, face in m.F do
            local cc = table.create(#face)
            for j = 1, #face do
                local hex = t.c[idx]
                cc[j] = if type(hex) == "string"
                    then Color3.fromRGB(tonumber(string.sub(hex, 1, 2), 16) or 255, tonumber(string.sub(hex, 3, 4), 16) or 255, tonumber(string.sub(hex, 5, 6), 16) or 255)
                    else MeshKit.WHITE
                idx += 1
            end
            table.insert(C, cc)
        end
        m.C = C
    end
    if type(t.uv) == "table" then
        local U: { { Vector2 } } = {}
        local idx = 1
        for _, face in m.F do
            local uu = table.create(#face)
            for j = 1, #face do
                uu[j] = Vector2.new(tonumber(t.uv[idx]) or 0, tonumber(t.uv[idx + 1]) or 0)
                idx += 2
            end
            table.insert(U, uu)
        end
        m.UV = U
    end
    return m, nil
end

-- Counts for results: vertices, faces, quads, triangles (quads count 2),
-- open edges and non-manifold edges.
function MeshKit.stats(m: KMesh): any
    local open, nonManifold = 0, 0
    for _, faces in MeshKit.edgeFaces(m) do
        if #faces == 1 then
            open += 1
        elseif #faces > 2 then
            nonManifold += 1
        end
    end
    local lo, hi = MeshKit.bounds(m)
    return {
        vertices = #m.P,
        faces = #m.F,
        quads = MeshKit.quadCount(m),
        triangles = MeshKit.triCount(m),
        open_edges = open,
        non_manifold_edges = nonManifold,
        size = { math.round((hi.X - lo.X) * 1000) / 1000, math.round((hi.Y - lo.Y) * 1000) / 1000, math.round((hi.Z - lo.Z) * 1000) / 1000 },
        colors = m.C ~= nil,
        uvs = m.UV ~= nil,
        smooth = m.smooth,
    }
end

-- Creature kit: tubes swept along curves, blobs, spikes, membranes, posing and
-- mirroring, for `run` code that builds creatures and other organic models
-- (skills/mesh-modeling/creatures.md). Builders append faces with a color per
-- corner. A color argument is a Color3, a function (its arguments depend on the
-- builder), or nil for MeshKit.fill, which is the part's color inside `run`.

local function kitColor(c: any, ...: any): Color3
    local col = if c == nil then MeshKit.fill elseif type(c) == "function" then c(...) else c
    if typeof(col) ~= "Color3" then
        error(`a kit color must be a Color3 or a function that returns one, got {typeof(col)}`, 0)
    end
    if col.R ~= col.R or col.G ~= col.G or col.B ~= col.B then
        error("a kit color came out NaN: check its math for 0/0 (a Lerp or smoothstep fed nan or math.huge)", 0)
    end
    return col
end

local function catmullRom(a: any, b: any, c: any, d: any, t: number): any
    local t2, t3 = t * t, t * t * t
    return (b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t2 + (b * 3 - a - c * 3 + d) * t3) * 0.5
end

-- 0 below e0, 1 above e1, a smooth ramp between (e0 > e1 ramps downward;
-- e0 = e1 is a step).
function MeshKit.smoothstep(e0: number, e1: number, x: number): number
    if e0 == e1 then
        return if x < e0 then 0 else 1
    end
    local t = math.clamp((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)
end

-- Samples a Catmull-Rom curve through knots {p = Vector3, w = half width,
-- h = half height} (w defaults to 0.5, h to w) about every `step` studs, at
-- least twice per span. Returns the samples {p, w, h, s = arc length,
-- u = s / length} and the length.
function MeshKit.curve(knots: { any }, step: number?): ({ any }, number)
    local n = #knots
    assert(n >= 2, "a curve needs at least 2 knots")
    local st = math.max(step or 0.3, 0.01)
    local S: { any } = {}
    for i = 1, n - 1 do
        local k0, k1, k2, k3 = knots[math.max(i - 1, 1)], knots[i], knots[i + 1], knots[math.min(i + 2, n)]
        local w0, w1, w2, w3 = k0.w or 0.5, k1.w or 0.5, k2.w or 0.5, k3.w or 0.5
        local h0, h1, h2, h3 = k0.h or w0, k1.h or w1, k2.h or w2, k3.h or w3
        local count = math.max(2, math.ceil((k2.p - k1.p).Magnitude / st))
        for j = 0, count - 1 do
            local t = j / count
            table.insert(S, {
                p = catmullRom(k0.p, k1.p, k2.p, k3.p, t),
                w = math.max(catmullRom(w0, w1, w2, w3, t), 0.02),
                h = math.max(catmullRom(h0, h1, h2, h3, t), 0.02),
            })
        end
    end
    local last = knots[n]
    local lastW = last.w or 0.5
    table.insert(S, { p = last.p, w = math.max(lastW, 0.02), h = math.max(last.h or lastW, 0.02) })
    local s = 0
    S[1].s = 0
    for i = 2, #S do
        s += (S[i].p - S[i - 1].p).Magnitude
        S[i].s = s
    end
    for _, smp in S do
        smp.u = if s > 0 then smp.s / s else 0
    end
    return S, s
end

-- Frames along curve samples: t = tangent, x = side, n = t x x (the section's
-- up). The side is carried from sample to sample, so the frames don't twist.
-- Carried frames roll on a curve that bends in 3D (a neck that drops, then a
-- tail that curls): with lockUp, n stays on the `up` side wherever the curve is
-- more than ~12 degrees from vertical, so a spine's top stays on top. A curve
-- that starts upright takes its side from the first sample within ~45 degrees
-- of level (not from the first that leans: a Catmull-Rom curve overshoots the
-- other way before it bends). The side turns to the locked one by at most 30
-- degrees a sample, and not at all where the curve has turned back over itself
-- (more than 120 degrees: a tail curled up and over keeps its top on the
-- inside of the curl), so the tube never twists shut.
function MeshKit.frames(S: { any }, up: Vector3?, lockUp: boolean?)
    local n = #S
    local upDir = up or Vector3.yAxis
    for i = 1, n do
        S[i].t = MeshKit.unit(S[math.min(i + 1, n)].p - S[math.max(i - 1, 1)].p, Vector3.zAxis)
    end
    local side = upDir:Cross(S[1].t)
    if lockUp then
        for i = 1, n do
            local locked = upDir:Cross(S[i].t)
            if locked.Magnitude > 0.7 then
                side = locked
                break
            end
        end
    end
    if side.Magnitude < 1e-3 then
        side = Vector3.xAxis
    end
    for i = 1, n do
        local T: Vector3 = S[i].t
        if lockUp then
            local locked = upDir:Cross(T)
            if locked.Magnitude > 0.2 then
                locked = locked.Unit
                local carried = side - T * side:Dot(T)
                local c = if carried.Magnitude > 1e-6 then carried.Unit:Dot(locked) else 1
                if c >= 0.866 then
                    side = locked
                elseif c > -0.5 then
                    local s0 = carried.Unit
                    side = s0 * 0.866 + s0:Cross(locked).Unit:Cross(s0) * 0.5
                end
            end
        end
        side -= T * side:Dot(T)
        if side.Magnitude < 1e-6 then
            side = T:Cross(if math.abs(T.Y) < 0.9 then Vector3.yAxis else Vector3.xAxis)
        end
        side = side.Unit
        S[i].x = side
        S[i].n = T:Cross(side)
    end
end

-- The point at u (0..1 of the length) along samples from MeshKit.curve.
function MeshKit.curveAt(S: { any }, u: number): Vector3
    local n = #S
    if u <= 0 then
        return S[1].p
    elseif u >= 1 then
        return S[n].p
    end
    local lo, hi = 1, n
    while hi - lo > 1 do
        local mid = (lo + hi) // 2
        if S[mid].u < u then
            lo = mid
        else
            hi = mid
        end
    end
    local a, b = S[lo], S[hi]
    return a.p:Lerp(b.p, (u - a.u) / math.max(b.u - a.u, 1e-9))
end

-- A curve from a to b, pushed by `offset` at its middle (offset * sin(pi * s)):
-- scalloped membrane edges, arches.
function MeshKit.bow(a: Vector3, b: Vector3, offset: Vector3): (number) -> Vector3
    return function(s: number): Vector3
        return a:Lerp(b, s) + offset * math.sin(math.pi * s)
    end
end

local function flipRange(m: KMesh, first: number, last: number)
    for i = first, last do
        reverseFace(m, i)
    end
end

-- Sweeps an ellipse (half width w along the side x, half height h along n)
-- along a Catmull-Rom curve through knots {p, w, h}. opts: sides (12), step
-- (0.3 studs between rings), up, lockUp (see MeshKit.frames), color (Color3,
-- or function(sample, cos, sin) with sin = +1 on the section's top and -1
-- underneath), startCap and endCap ("flat" or "point"), tipColor (the color of
-- a pointed end: a Color3, or function(end sample)). The wall faces out by
-- construction: (x, n, t) is right-handed. Returns the framed samples (for
-- placing things along the tube) and the length.
function MeshKit.tube(m: KMesh, knots: { any }, opts: any?): ({ any }, number)
    local o = if type(opts) == "table" then opts else {}
    local S, len = MeshKit.curve(knots, o.step)
    MeshKit.frames(S, o.up, o.lockUp)
    local sides = math.max(3, math.floor(o.sides or 12))
    local P = m.P
    local rings: { { any } } = table.create(#S)
    for i, smp in S do
        local ring: { any } = table.create(sides)
        for j = 0, sides - 1 do
            local th = j / sides * 2 * math.pi
            local c, s = math.cos(th), math.sin(th)
            table.insert(P, smp.p + smp.x * (smp.w * c) + smp.n * (smp.h * s))
            ring[j + 1] = { id = #P, col = kitColor(o.color, smp, c, s) }
        end
        rings[i] = ring
    end
    for i = 1, #S - 1 do
        local r0, r1 = rings[i], rings[i + 1]
        for j = 1, sides do
            local j2 = j % sides + 1
            local a, b, c, d = r0[j], r0[j2], r1[j2], r1[j]
            MeshKit.addFace(m, { a.id, b.id, c.id, d.id }, nil, { a.col, b.col, c.col, d.col })
        end
    end
    local function cap(ring: { any }, center: Vector3, outward: Vector3, col: Color3)
        local c0 = #m.F + 1
        table.insert(P, center)
        local cid = #P
        for j = 1, sides do
            local j2 = j % sides + 1
            MeshKit.addFace(m, { ring[j].id, ring[j2].id, cid }, nil, { ring[j].col, ring[j2].col, col })
        end
        if c0 <= #m.F and MeshKit.faceNormal(P, m.F[c0]):Dot(outward) < 0 then
            flipRange(m, c0, #m.F)
        end
    end
    if o.startCap then
        local s1 = S[1]
        local tip = if o.startCap == "point" then s1.p - s1.t * math.min(s1.w, s1.h) * 1.2 else s1.p
        cap(rings[1], tip, -s1.t, if o.tipColor ~= nil and o.startCap == "point" then kitColor(o.tipColor, s1) else rings[1][1].col)
    end
    if o.endCap then
        local sn = S[#S]
        local tip = if o.endCap == "point" then sn.p + sn.t * math.min(sn.w, sn.h) * 1.2 else sn.p
        cap(rings[#S], tip, sn.t, if o.tipColor ~= nil and o.endCap == "point" then kitColor(o.tipColor, sn) else rings[#S][1].col)
    end
    return S, len
end

-- An ellipsoid of full `size` at `at` (a CFrame, or a Vector3 for no turn),
-- from MeshKit.sphere with `detail` (8). color: Color3, or function(point,
-- normal) in the part's space.
function MeshKit.blob(m: KMesh, at: any, size: Vector3, detail: number?, color: any?)
    local cf: CFrame = if typeof(at) == "Vector3" then CFrame.new(at) else at
    local s = MeshKit.sphere(size, "quad", detail or 8)
    local base = #m.P
    for _, p in s.P do
        table.insert(m.P, cf * p)
    end
    local inv = Vector3.new(1 / (size.X * size.X), 1 / (size.Y * size.Y), 1 / (size.Z * size.Z))
    local flat = if type(color) == "function" then nil else kitColor(color)
    for _, f in s.F do
        local vs: { number }, cs: { Color3 } = table.create(#f), table.create(#f)
        for k, v in f do
            vs[k] = v + base
            local lp = s.P[v]
            cs[k] = flat or kitColor(color, cf * lp, cf:VectorToWorldSpace(MeshKit.unit(lp * inv)))
        end
        MeshKit.addFace(m, vs, nil, cs)
    end
end

-- A cone from the base center `base` to `tip` (spikes, horns, teeth, claws),
-- `sides` (6) around, colored from baseColor to tipColor (Color3s; nil is the
-- part's color at the base, the base color at the tip).
function MeshKit.spike(m: KMesh, base: Vector3, tip: Vector3, radius: number, sides: number?, baseColor: any?, tipColor: any?)
    local len = (tip - base).Magnitude
    if len < 1e-6 then
        return
    end
    local c = MeshKit.cylinder(Vector3.new(radius * 2, len, radius * 2), sides or 6, 1, 0, true)
    local dir = (tip - base) / len
    local right = dir:Cross(Vector3.yAxis)
    if right.Magnitude < 1e-3 then
        right = Vector3.xAxis - dir * dir.X
    end
    local cf = CFrame.fromMatrix((base + tip) / 2, right.Unit, dir)
    local b0 = #m.P
    for _, p in c.P do
        table.insert(m.P, cf * p)
    end
    local c0 = kitColor(baseColor)
    local c1 = if tipColor ~= nil then kitColor(tipColor) else c0
    for _, f in c.F do
        local vs: { number }, cs: { Color3 } = table.create(#f), table.create(#f)
        for k, v in f do
            vs[k] = v + b0
            cs[k] = c0:Lerp(c1, math.clamp((c.P[v].Y + len / 2) / len, 0, 1) ^ 1.6)
        end
        MeshKit.addFace(m, vs, nil, cs)
    end
end

local function boundary(c: any, name: string): (number) -> Vector3
    if typeof(c) == "Vector3" then
        return function(_: number): Vector3
            return c
        end
    elseif type(c) == "table" and #c >= 2 and type(c[1]) == "table" and typeof(c[1].p) == "Vector3" then
        local u0, u1 = c[1].u, c[#c].u
        if type(u0) ~= "number" or type(u1) ~= "number" then
            error(`kit.membrane: {name} is a list of knots; pass kit.curve(knots) (or the samples kit.tube returns) instead`, 0)
        end
        local S = c
        if u1 < u0 then -- a list turned around: search it in rising u
            S = table.clone(c)
            for i = 1, #S // 2 do
                S[i], S[#S + 1 - i] = S[#S + 1 - i], S[i]
            end
        end
        return function(u: number): Vector3 -- a slice of samples runs 0..1 over its own length
            return MeshKit.curveAt(S, u0 + u * (u1 - u0))
        end
    elseif type(c) == "function" then
        return c
    end
    error(`kit.membrane: {name} must be samples from kit.curve or kit.tube, a function of 0..1, or a Vector3; got {typeof(c)}`, 0)
end

-- A sheet between four boundaries (a Coons patch): left(u) at s = 0, right(u)
-- at s = 1, bottom(s) at u = 0, top(s) at u = 1. A boundary is a function of
-- 0..1, samples from MeshKit.curve or MeshKit.tube, or a Vector3 (a corner the
-- sheet fans out from). opts: ns and nu (8 x 8 cells), sag (studs of billow at
-- the middle), toward (the side the billow and the front face point to),
-- thickness (0.07: two sheets that far apart facing opposite ways, so it shows
-- from both sides; 0 = one sheet), color (Color3, or function(s, u, back)).
-- Left and right run from bottom to top, bottom and top from left to right, and
-- the four meet at the corners; boundaries that don't meet raise an error.
function MeshKit.membrane(m: KMesh, left: any, right: any, bottom: any, top: any, opts: any?)
    local o = if type(opts) == "table" then opts else {}
    local L, R, B, T = boundary(left, "left"), boundary(right, "right"), boundary(bottom, "bottom"), boundary(top, "top")
    local ns, nu = math.max(1, math.floor(o.ns or 8)), math.max(1, math.floor(o.nu or 8))
    local P00, P10, P01, P11 = B(0), B(1), T(0), T(1)
    -- each corner may miss by a quarter of the shorter boundary meeting there
    -- (a point boundary doesn't count), so a short side listed the wrong way fails
    local cL, cR, cB, cT = (L(1) - L(0)).Magnitude, (R(1) - R(0)).Magnitude, (P10 - P00).Magnitude, (P11 - P01).Magnitude
    local worst = 0
    local function corner(p: Vector3, q: Vector3, a: number, b: number)
        local short = if a > 1e-6 and b > 1e-6 then math.min(a, b) elseif a > 1e-6 then a else b
        local miss = (p - q).Magnitude
        if miss > 0.25 * short + 1e-3 then
            worst = math.max(worst, miss)
        end
    end
    corner(L(0), P00, cL, cB)
    corner(R(0), P10, cR, cB)
    corner(L(1), P01, cL, cT)
    corner(R(1), P11, cR, cT)
    if worst > 0 then
        error(`kit.membrane: the boundaries don't meet at the corners ({math.round(worst * 100) / 100} studs apart). left and right run from bottom to top, bottom and top from left to right: left starts where bottom starts, right where bottom ends; list a curve's knots in reverse to turn it`, 0)
    end
    -- The normal from the corners, or from the sides' middles where the two
    -- disagree by more than 45 degrees: where two corners (nearly) meet (a lens
    -- or a leaf), the corners' normal lies in the sheet.
    local cn = ((P10 - P00) + (P11 - P01)):Cross((P01 - P00) + (P11 - P10))
    local mn = (R(0.5) - L(0.5)):Cross(T(0.5) - B(0.5))
    if mn.Magnitude > 1e-9 and (cn.Magnitude < 1e-9 or math.abs(cn:Dot(mn)) < 0.707 * cn.Magnitude * mn.Magnitude) then
        cn = mn
    end
    local nrm = MeshKit.unit(cn, Vector3.zAxis)
    if o.toward and nrm:Dot(o.toward) < 0 then
        nrm = -nrm
    end
    local sag = o.sag or 0
    local row = ns + 1
    local grid: { Vector3 } = table.create(row * (nu + 1))
    for j = 0, nu do
        local u = j / nu
        for i = 0, ns do
            local s = i / ns
            local p = L(u) * (1 - s) + R(u) * s + B(s) * (1 - u) + T(s) * u
                - (P00 * ((1 - s) * (1 - u)) + P10 * (s * (1 - u)) + P01 * ((1 - s) * u) + P11 * (s * u))
            grid[j * row + i + 1] = p + nrm * (sag * math.sin(math.pi * s) * math.sin(math.pi * u))
        end
    end
    -- which way the grid's corner order faces, from a middle cell's diagonals
    -- (they stay apart when a row collapses to a fan corner)
    local mi, mj = ns // 2, nu // 2
    local g0 = grid[mj * row + mi + 1]
    local natural = (grid[(mj + 1) * row + mi + 2] - g0):Cross(grid[(mj + 1) * row + mi + 1] - grid[mj * row + mi + 2]):Dot(nrm) >= 0
    local thick = if o.thickness == nil then 0.07 else o.thickness
    for side = 1, if thick > 0 then 2 else 1 do
        local back = side == 2
        local off = nrm * (if back then -thick / 2 else thick / 2)
        local reversed = if back then natural else not natural
        local vert = MeshKit.welder(m, 1e-4)
        local ids: { number } = table.create(#grid)
        for k, p in grid do
            ids[k] = vert(p + off)
        end
        for j = 0, nu - 1 do
            for i = 0, ns - 1 do
                local ks = { j * row + i + 1, j * row + i + 2, (j + 1) * row + i + 2, (j + 1) * row + i + 1 }
                if reversed then
                    ks = { ks[4], ks[3], ks[2], ks[1] }
                end
                local vs: { number }, cs: { Color3 } = table.create(4), table.create(4)
                for q, k in ks do
                    vs[q] = ids[k]
                    cs[q] = kitColor(o.color, ((k - 1) % row) / ns, ((k - 1) // row) / nu, back)
                end
                MeshKit.addFace(m, vs, nil, cs)
            end
        end
    end
end

-- A rigid move for MeshKit.transform: scales by `scale` about `pivot`, turns
-- by `rot` and puts the pivot at `to`. Build a head or a wing at rest, then
-- pose it; pass the knots that must follow it (a neck's top) through it too.
function MeshKit.pose(pivot: Vector3, to: Vector3, rot: CFrame, scale: number?): (Vector3) -> Vector3
    local k = scale or 1
    return function(p: Vector3): Vector3
        return to + rot:VectorToWorldSpace((p - pivot) * k)
    end
end

-- Moves vertices first..last (default: 1 .. the last vertex) through fn.
function MeshKit.transform(m: KMesh, fn: (Vector3) -> Vector3, first: number?, last: number?)
    local P = m.P
    for i = first or 1, last or #P do
        P[i] = fn(P[i])
    end
end

-- Adds mirrored copies of faces first..last (default: to the last face) across
-- x = 0, wound to face out, with their colors and UVs. Build the right side
-- (+X), then mirror it for the left.
function MeshKit.mirrorFaces(m: KMesh, first: number, last: number?)
    local P, C, U = m.P, m.C, m.UV
    local map: { [number]: number } = {}
    local f0 = #m.F + 1
    for i = first, last or #m.F do
        local f = m.F[i]
        local vs: { number } = table.create(#f)
        for k, v in f do
            local nv = map[v]
            if not nv then
                local p = P[v]
                table.insert(P, Vector3.new(-p.X, p.Y, p.Z))
                nv = #P
                map[v] = nv
            end
            vs[k] = nv
        end
        MeshKit.addFace(m, vs, if U and U[i] then table.clone(U[i]) else nil, if C and C[i] then table.clone(C[i]) else nil)
    end
    flipRange(m, f0, #m.F)
end

-- ---------------------------------------------------------------------------
-- Mesh handlers: kit meshes shown through EditableMesh
-- ---------------------------------------------------------------------------
-- A mesh-tool part is a MeshPart tagged McpMesh. Its kit mesh (quads, colors,
-- UVs, smoothing) is the source of truth and is stored in
-- ServerStorage.McpMeshes.<id> as compressed JSON, so it is saved with the
-- place. The part shows a DataModel content baked from it: that survives undo
-- but not a reload (mesh restore rebakes it, mesh publish uploads it for good).
-- Each call is one undo step that changes the mesh, the part's size and
-- placement, its attributes and the stored source together; after Ctrl+Z the
-- part's McpMeshRev no longer matches the cached mesh, so the next call reads
-- the stored source again. The mesh origin (the part's pivot) stays put while
-- the part itself sits at the center of the geometry.

local ServerStorage = game:GetService("ServerStorage")
local DEFAULT_PART_COLOR = Color3.fromRGB(163, 162, 165)
local MESH_TAG = "McpMesh"
local SOURCE_CHUNK = 190000 -- StringValue.Value must stay under 200,000 characters
local meshLive: { [string]: { m: KMesh, rev: number, part: Instance } } = {}

local EncodingService: any = nil
pcall(function()
    EncodingService = game:GetService("EncodingService")
end)

-- Kit mesh <-> stored text: JSON, Zstd-compressed and base64'd when possible.
local function packSource(m: KMesh): (string, string)
    local json = HttpService:JSONEncode(MeshKit.encode(m))
    if EncodingService then
        local ok, packed = pcall(function()
            local z = EncodingService:CompressBuffer(buffer.fromstring(json), Enum.CompressionAlgorithm.Zstd, 3)
            return buffer.tostring(EncodingService:Base64Encode(z))
        end)
        if ok and type(packed) == "string" then
            return packed, "z1"
        end
    end
    return json, "j1"
end

local function unpackSource(text: string, format: any): (KMesh?, string?)
    local json = text
    if format == "z1" then
        local ok, res = pcall(function()
            local raw = EncodingService:Base64Decode(buffer.fromstring(text))
            return buffer.tostring(EncodingService:DecompressBuffer(raw, Enum.CompressionAlgorithm.Zstd))
        end)
        if not ok then
            return nil, "couldn't unpack the stored mesh: " .. tostring(res)
        end
        json = res
    end
    local ok, data = pcall(function()
        return HttpService:JSONDecode(json)
    end)
    if not ok then
        return nil, "the stored mesh is corrupt"
    end
    return MeshKit.decode(data)
end

-- Stored sources live in ServerStorage.McpMeshes (never replicated to players).
local function sourceHolder(id: string): Instance?
    local root = ServerStorage:FindFirstChild("McpMeshes")
    return if root then root:FindFirstChild(id) else nil
end

-- Call inside the edit's recording, so undo restores the previous source.
local function writeSource(id: string, m: KMesh, rev: number): number
    local root = ServerStorage:FindFirstChild("McpMeshes")
    if not root then
        local folder = Instance.new("Folder")
        folder.Name = "McpMeshes"
        folder.Parent = ServerStorage
        root = folder
    end
    local old = (root :: Instance):FindFirstChild(id)
    if old then
        old.Parent = nil -- not Destroy(): undo has to be able to put it back
    end
    local text, format = packSource(m)
    local holder = Instance.new("Folder")
    holder.Name = id
    holder:SetAttribute("Rev", rev)
    holder:SetAttribute("Format", format)
    for i = 1, math.max(1, math.ceil(#text / SOURCE_CHUNK)) do
        local sv = Instance.new("StringValue")
        sv.Name = tostring(i)
        sv.Value = string.sub(text, (i - 1) * SOURCE_CHUNK + 1, i * SOURCE_CHUNK)
        sv.Parent = holder
    end
    holder.Parent = root
    return #text
end

local function readSource(id: string): (KMesh?, number?, string?)
    local holder = sourceHolder(id)
    if not holder then
        return nil, nil, "no stored source"
    end
    local chunks = holder:GetChildren()
    table.sort(chunks, function(a, b)
        return (tonumber(a.Name) or 0) < (tonumber(b.Name) or 0)
    end)
    local parts = table.create(#chunks)
    for i, sv in chunks do
        parts[i] = if sv:IsA("StringValue") then sv.Value else ""
    end
    local m, err = unpackSource(table.concat(parts), holder:GetAttribute("Format"))
    local rev = holder:GetAttribute("Rev")
    return m, if type(rev) == "number" then rev else nil, err
end

-- JSON -> Roblox values for op parameters.
local function numOf(v: any, default: number?): number?
    return if type(v) == "number" then v else default
end

local function vecOf(v: any): Vector3?
    return if v == nil then nil else toVector3(v)
end

-- Points and directions arrive in mesh space, or in world space with
-- space = "world" (converted through the mesh origin).
local function pointOf(ctx: any, v: any): Vector3?
    local p = vecOf(v)
    if p and ctx.world then
        return (ctx.origin :: CFrame):PointToObjectSpace(p)
    end
    return p
end

local function dirOf(ctx: any, v: any): Vector3?
    local d = vecOf(v)
    if d and ctx.world then
        return (ctx.origin :: CFrame):VectorToObjectSpace(d)
    end
    return d
end

-- An axis name ("x", "-z"); in world space, the mesh-space direction of that
-- world axis (MeshKit.axis takes either).
local function axisOf(ctx: any, name: any, default: string): any
    local ax = if ctx.world then MeshKit.axis(name or default) else nil
    return if ax then (ctx.origin :: CFrame):VectorToObjectSpace(ax) else name
end

-- World orientation angles (degrees, applied like Orientation) in mesh space:
-- for a rotation about world axes (`about` true), or of a world-aligned frame.
local function meshOrientation(ctx: any, deg: Vector3, about: boolean): Vector3
    local d = math.pi / 180
    local R = (ctx.origin :: CFrame).Rotation
    local rm = R:Inverse() * CFrame.fromOrientation(deg.X * d, deg.Y * d, deg.Z * d)
    local x, y, z = (if about then rm * R else rm):ToOrientation()
    return Vector3.new(x, y, z) / d
end

-- A `where` selection in JSON -> the kit's form (see MeshKit.weightAt).
local function whereOf(ctx: any, w: any): (any, string?)
    if w == nil then
        return nil, nil
    end
    if type(w) ~= "table" then
        return nil, "where must be an object"
    end
    local out: any = {
        blend = numOf(w.blend), falloff = w.falloff, axis = w.axis, angle = numOf(w.angle), side = w.side,
        invert = w.invert == true, random = numOf(w.random), seed = numOf(w.seed),
        above = numOf(w.above), below = numOf(w.below),
    }
    local origin: CFrame = ctx.origin
    if ctx.world and (out.above or out.below) then
        -- (origin * p):Dot(ax) = origin.Position:Dot(ax) + p:Dot(axisDir)
        local ax = MeshKit.axis(out.axis or "y") or Vector3.yAxis
        local shift = origin.Position:Dot(ax)
        out.axisDir = origin:VectorToObjectSpace(ax)
        out.above = if out.above then out.above - shift else nil
        out.below = if out.below then out.below - shift else nil
    end
    if w.sphere ~= nil then
        local s = w.sphere
        local c = if type(s) == "table" then pointOf(ctx, s.center) else nil
        local r = if type(s) == "table" then numOf(s.radius) else nil
        if not (c and r) then
            return nil, "where.sphere needs center [x,y,z] and radius"
        end
        out.sphere = { center = c, radius = r }
    end
    if w.box ~= nil then
        -- A world box stays in world space and is tested through the origin (a
        -- rotated part would skew it in mesh space).
        local b = w.box
        local lo, hi
        if type(b) == "table" and b.min ~= nil then
            lo, hi = vecOf(b.min), vecOf(b.max)
        elseif type(b) == "table" and b.center ~= nil then
            local c, s = vecOf(b.center), vecOf(b.size)
            if c and s then
                lo, hi = c - s / 2, c + s / 2
            end
        end
        if not (lo and hi) then
            return nil, "where.box needs min and max (or center and size)"
        end
        out.box = { min = lo:Min(hi), max = lo:Max(hi), frame = if ctx.world then origin else nil }
    end
    if w.normal ~= nil then
        local n = dirOf(ctx, w.normal)
        if not n or n.Magnitude < 1e-9 then
            return nil, "where.normal must be a direction [x,y,z]"
        end
        out.normal = n
    end
    if out.side and out.side ~= "sides" and not MeshKit.SIDES[out.side] then
        return nil, "where.side must be top, bottom, front, back, left, right or sides"
    end
    if ctx.world and out.side then
        -- World sides: "top" faces world up, "sides" are walls to world up.
        if out.side == "sides" then
            out.upDir = origin:VectorToObjectSpace(Vector3.yAxis)
        elseif out.normal == nil then
            out.normal = origin:VectorToObjectSpace(MeshKit.SIDES[out.side])
            out.side = nil
        end
    end
    return out, nil
end

-- Primitive options shared by create and the add op.
local function primOpts(o: any): any
    local seg = o.segments
    return {
        size = vecOf(o.size),
        segments = if type(seg) == "number" then Vector3.new(seg, seg, seg) else vecOf(seg),
        bevel = numOf(o.bevel), bevel_segments = numOf(o.bevel_segments), sides = numOf(o.sides),
        rings = numOf(o.rings), detail = numOf(o.detail), kind = o.kind, top_scale = numOf(o.top_scale),
        caps = if o.caps == nil then nil else o.caps == true,
    }
end

-- A Part, a MeshPart or a whole model -> one kit mesh in `origin` space.
local ROBLOX_CYLINDER = CFrame.Angles(0, 0, math.pi / 2) -- kit cylinders stand on Y; Roblox's lie along X

-- An EditableMesh -> kit mesh (vertices welded, quads rebuilt from `faces`).
local function readEditable(em: any, faces: any): KMesh
    local m = MeshKit.new(30)
    local index: { [number]: number } = {}
    for i, v in em:GetVertices() do
        index[v] = i
        m.P[i] = em:GetPosition(v)
    end
    local C: { { Color3 } } = {}
    local U: { { Vector2 } } = {}
    local colored, mapped = false, false
    for _, f in em:GetFaces() do
        local fv = em:GetFaceVertices(f)
        local face = table.create(#fv, 0)
        for k, v in fv do
            face[k] = index[v]
        end
        local cc = table.create(#fv, MeshKit.WHITE)
        for k, id in em:GetFaceColors(f) do
            local c = em:GetColor(id)
            if c then
                cc[k] = c
                colored = colored or c ~= MeshKit.WHITE
            end
        end
        local uu = table.create(#fv, MeshKit.UV0)
        for k, id in em:GetFaceUVs(f) do
            local uv = em:GetUV(id)
            if uv then
                uu[k] = uv
                mapped = mapped or uv ~= MeshKit.UV0
            end
        end
        table.insert(m.F, face)
        table.insert(C, cc)
        table.insert(U, uu)
    end
    m.C = if colored then C else nil
    m.UV = if mapped then U else nil
    if type(faces) == "string" then
        MeshKit.requadify(m, faces)
    end
    MeshKit.weld(m, 1e-4) -- baked meshes split vertices wherever normals or UVs differ
    return m
end

local function engineMesh(content: any, faces: any): (KMesh?, string?)
    local ok, em = pcall(function()
        return AssetService:CreateEditableMeshAsync(content, { FixedSize = false })
    end)
    if not ok or not em then
        return nil, "couldn't read the mesh: " .. tostring(em)
    end
    local okR, m = pcall(readEditable, em, faces)
    em:Destroy()
    if not okR then
        return nil, "couldn't read the mesh: " .. tostring(m)
    end
    return m, nil
end

-- One part -> a kit mesh in `origin` space. Lossy conversions add a line to `warnings`.
local function partMesh(part: BasePart, origin: CFrame, warnings: { string }): (KMesh?, string?)
    local m: KMesh?
    local rel = origin:ToObjectSpace(part.CFrame)
    local special = part:FindFirstChildWhichIsA("DataModelMesh")
    if special then
        table.insert(warnings, `{pathOf(part)}: its {special.ClassName} is ignored; converted by the part's shape`)
    end
    if part:IsA("MeshPart") then
        local id = part:GetAttribute("McpMeshId")
        local c = part:GetAttribute("McpMeshCenter")
        -- The stored source (mesh-origin space, so minus McpMeshCenter) when its
        -- revision matches, else the shown mesh, else a stale source.
        local stored: KMesh?, srcRev: number?, err: string? = nil, nil, nil
        if type(id) == "string" then
            stored, srcRev, err = readSource(id)
        end
        local sub: KMesh? = nil
        if not (stored and srcRev == part:GetAttribute("McpMeshRev")) then
            local shown, serr = engineMesh(part.MeshContent, part:GetAttribute("McpMeshFaces"))
            if shown then
                local lo, hi = MeshKit.bounds(shown)
                local mid = (lo + hi) / 2
                for i, p in shown.P do
                    shown.P[i] = p - mid
                end
                sub = shown
            elseif stored then
                table.insert(warnings, `{pathOf(part)}: used its stored source, which is at another revision than the part`)
            else
                return nil, err or serr
            end
        end
        if not sub then
            local src = stored :: KMesh
            if typeof(c) == "Vector3" then
                for i, p in src.P do
                    src.P[i] = p - c
                end
            end
            sub = src
        end
        local ms = part.MeshSize
        local s = Vector3.new(
            if ms.X > 1e-6 then part.Size.X / ms.X else 1,
            if ms.Y > 1e-6 then part.Size.Y / ms.Y else 1,
            if ms.Z > 1e-6 then part.Size.Z / ms.Z else 1
        )
        m = sub
        for i, p in (sub :: KMesh).P do
            (sub :: KMesh).P[i] = p * s
        end
    elseif part:IsA("Part") and part.Shape ~= Enum.PartType.CornerWedge then
        local shape = part.Shape
        local size = part.Size
        if shape == Enum.PartType.Ball then
            m = MeshKit.sphere(Vector3.one * math.min(size.X, size.Y, size.Z), "quad", 8) -- Roblox draws the inscribed ball
        elseif shape == Enum.PartType.Cylinder then
            local d = math.min(size.Y, size.Z) -- and a round cylinder along X
            m = MeshKit.cylinder(Vector3.new(d, size.X, d), 24, 1, 1, true, 1)
            rel *= ROBLOX_CYLINDER
        elseif shape == Enum.PartType.Wedge then
            m = MeshKit.wedge(size)
        else
            m = MeshKit.box(size, Vector3.one)
        end
    elseif part:IsA("WedgePart") then
        m = MeshKit.wedge(part.Size)
    else
        -- Unions, corner wedges, trusses: their shape isn't readable here.
        table.insert(warnings, `{pathOf(part)}: a {part.ClassName} converts as its bounding box`)
        m = MeshKit.box(part.Size, Vector3.one)
    end
    if part.Transparency > 0 then
        table.insert(warnings, `{pathOf(part)}: its Transparency ({part.Transparency}) isn't kept; the mesh is opaque`)
    end
    if (part:IsA("MeshPart") and (part :: MeshPart).TextureID ~= "") or part:FindFirstChildWhichIsA("SurfaceAppearance") or part:FindFirstChildWhichIsA("Decal") then
        table.insert(warnings, `{pathOf(part)}: its textures and decals aren't carried; only colors are`)
    end
    local out = m :: KMesh
    if not out.C then
        MeshKit.paintFaces(out, MeshKit.selectFaces(out, nil), part.Color)
    elseif part.Color ~= MeshKit.WHITE then
        -- a MeshPart's Color tints its vertex colors: keep the look
        local t = part.Color
        for _, cc in out.C :: { { Color3 } } do
            for k, c in cc do
                cc[k] = Color3.new(c.R * t.R, c.G * t.G, c.B * t.B)
            end
        end
    end
    local moved = MeshKit.new(out.smooth)
    MeshKit.append(moved, out, function(p)
        return rel:PointToWorldSpace(p)
    end)
    return moved, nil
end

-- The parts to convert: `inst` itself and its visible descendant parts.
local function instanceParts(inst: Instance, warnings: { string }): { BasePart }
    local list: { BasePart } = {}
    if inst:IsA("BasePart") then
        table.insert(list, inst)
    end
    local hidden = 0
    for _, d in inst:GetDescendants() do
        if d:IsA("BasePart") then
            if d.Transparency >= 1 then
                hidden += 1
            else
                table.insert(list, d)
            end
        end
    end
    if hidden > 0 then
        table.insert(warnings, `{pathOf(inst)}: skipped {hidden} invisible part(s) (Transparency 1)`)
    end
    return list
end

-- The frame of a piece spanning a -> b: its Y axis along the span, its X level
-- (perpendicular to up; along xAxis when the span is upright).
local function spanFrame(a: Vector3, b: Vector3, up: Vector3, xAxis: Vector3): CFrame
    local dir = (b - a).Unit
    local right = dir:Cross(up)
    if right.Magnitude < 1e-3 then
        right = xAxis - dir * xAxis:Dot(dir)
    end
    return CFrame.fromMatrix((a + b) / 2, right.Unit, dir)
end

-- floatingNote checks meshes of up to this many separate pieces.
local FLOAT_MAX_PIECES = 2000
-- A move floatingNote plans for one group: its vertices and the world vector
-- that moves them. `own` is its move without that of the group it sinks
-- into, when that one moves too; `main` marks the main body.
type FloatMove = { verts: { number }, by: Vector3, own: Vector3?, main: boolean? }
-- What floatingNote needs of a part around a mesh, kept while its origin
-- stays (settle's rounds and the final check of one call): its bounds in the
-- mesh's frame and in the world (low and high are its lowest and highest
-- world points), whether a point isn't finite (`bad`: the part is left out),
-- and its faces binned in 2-stud cells of its frame (`big` holds the faces
-- that span more than 64 cells; c0 and c1 are the lowest and highest cells
-- in use). A part without faces (a Studio part far from the mesh, as its 8
-- corners) is its box: center, axes, and half sizes. `cols` holds its
-- lowest and highest world point in each 0.5-stud column of the world's x
-- and z (from its faces' bounds); `wide` the faces that span more than 1,024
-- columns, as {x0, x1, z0, z1, low, high}; `rim` its points on open edges
-- (edges of one face only: the rim of an open tube) in each column, whose
-- world places are wx, wy and wz.
type AnchorPrep = {
    at: CFrame,
    mn: Vector3,
    mx: Vector3,
    wmn: Vector3,
    wmx: Vector3,
    cols: { [number]: { number } },
    wide: { { number } },
    rim: { [number]: { number } },
    wx: { number },
    wy: { number },
    wz: { number },
    low: number,
    high: number,
    bad: boolean,
    cells: { [number]: { number } },
    big: { number },
    c0: { number },
    c1: { number },
    box: { c: Vector3, ax: { Vector3 }, h: { number } }?,
}
local anchorPreps: { [any]: AnchorPrep } = setmetatable({}, { __mode = "k" }) :: any
local ANCHOR_CELL = 2
local FOOT_CELL = 0.5
local function anchorCell(x: number, y: number, z: number): number
    return (x + 50000) * 1e10 + (y + 50000) * 1e5 + (z + 50000)
end
local function anchorPrep(a: KMesh, origin: CFrame, fresh: boolean?): AnchorPrep
    local prep = anchorPreps[a]
    if prep and prep.at == origin and not fresh then
        return prep
    end
    local P = a.P
    -- a point's world place, from its place in the part's frame
    local rx = origin:VectorToObjectSpace(Vector3.new(1, 0, 0))
    local up = origin:VectorToObjectSpace(Vector3.new(0, 1, 0))
    local bz = origin:VectorToObjectSpace(Vector3.new(0, 0, 1))
    local o = origin.Position
    local x0, y0, z0, x1, y1, z1 = math.huge, math.huge, math.huge, -math.huge, -math.huge, -math.huge
    local wx0, wy0, wz0, wx1, wy1, wz1 = math.huge, math.huge, math.huge, -math.huge, -math.huge, -math.huge
    local bad = false
    local WX, WY, WZ = table.create(#P, 0), table.create(#P, 0), table.create(#P, 0)
    for i, p in P do
        local px, py, pz = p.X, p.Y, p.Z
        local sum = px + py + pz
        if sum == sum and math.abs(sum) ~= math.huge then
            x0, y0, z0 = math.min(x0, px), math.min(y0, py), math.min(z0, pz)
            x1, y1, z1 = math.max(x1, px), math.max(y1, py), math.max(z1, pz)
            local wx = o.X + px * rx.X + py * rx.Y + pz * rx.Z
            local wy = o.Y + px * up.X + py * up.Y + pz * up.Z
            local wz = o.Z + px * bz.X + py * bz.Y + pz * bz.Z
            wx0, wy0, wz0 = math.min(wx0, wx), math.min(wy0, wy), math.min(wz0, wz)
            wx1, wy1, wz1 = math.max(wx1, wx), math.max(wy1, wy), math.max(wz1, wz)
            WX[i], WY[i], WZ[i] = wx, wy, wz
        else
            bad = true
        end
    end
    local cells: { [number]: { number } } = {}
    local big: { number } = {}
    local c0x, c0y, c0z, c1x, c1y, c1z = math.huge, math.huge, math.huge, -math.huge, -math.huge, -math.huge
    local box: { c: Vector3, ax: { Vector3 }, h: { number } }? = nil
    if bad or #P == 0 then
        bad = true
    elseif #a.F == 0 and #P == 8 then
        -- the corners aroundParts gives, x outermost: 1 (-,-,-), 2 (-,-,+),
        -- 3 (-,+,-), 5 (+,-,-), 8 (+,+,+)
        local ex, ey, ez = P[5] - P[1], P[3] - P[1], P[2] - P[1]
        local function axis(e: Vector3, fallback: Vector3): Vector3
            return if e.Magnitude > 1e-9 then e.Unit else fallback
        end
        box = {
            c = (P[1] + P[8]) / 2,
            ax = { axis(ex, Vector3.new(1, 0, 0)), axis(ey, Vector3.new(0, 1, 0)), axis(ez, Vector3.new(0, 0, 1)) },
            h = { ex.Magnitude / 2, ey.Magnitude / 2, ez.Magnitude / 2 },
        }
    elseif #a.F == 0 then
        box = {
            c = Vector3.new(x0 + x1, y0 + y1, z0 + z1) / 2,
            ax = { Vector3.new(1, 0, 0), Vector3.new(0, 1, 0), Vector3.new(0, 0, 1) },
            h = { (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2 },
        }
    end
    local cols: { [number]: { number } } = {}
    local wide: { { number } } = {}
    local function mark(x0c: number, x1c: number, z0c: number, z1c: number, lo: number, hi: number)
        local ax, bx = math.floor(x0c / FOOT_CELL), math.floor(x1c / FOOT_CELL)
        local az, bz2 = math.floor(z0c / FOOT_CELL), math.floor(z1c / FOOT_CELL)
        if (bx - ax + 1) * (bz2 - az + 1) > 1024 then
            table.insert(wide, { x0c, x1c, z0c, z1c, lo, hi })
            return
        end
        for cx = ax, bx do
            for cz = az, bz2 do
                local key = anchorCell(cx, 0, cz)
                local c = cols[key]
                if c then
                    c[1], c[2] = math.min(c[1], lo), math.max(c[2], hi)
                else
                    cols[key] = { lo, hi }
                end
            end
        end
    end
    local rim: { [number]: { number } } = {}
    if box and not bad then
        mark(wx0, wx1, wz0, wz1, wy0, wy1)
    elseif not bad then
        local edges: { [number]: number } = {}
        local n = #P + 1
        for _, f in a.F do
            for q = 1, #f do
                local i, j = f[q], f[q % #f + 1]
                local key = if i < j then i * n + j else j * n + i
                edges[key] = (edges[key] or 0) + 1
            end
        end
        local onRim: { [number]: boolean } = {}
        for key, count in edges do
            if count == 1 then
                onRim[key // n] = true
                onRim[key % n] = true
            end
        end
        for i in onRim do
            local key = anchorCell(math.floor(WX[i] / FOOT_CELL), 0, math.floor(WZ[i] / FOOT_CELL))
            local list = rim[key]
            if list then
                table.insert(list, i)
            else
                rim[key] = { i }
            end
        end
    end
    local faceList: { { number } } = if bad then {} else a.F
    for fi, f in faceList do
        do
            local v1 = f[1]
            local ax0, ay0, az0, ax1, ay1, az1 = WX[v1], WY[v1], WZ[v1], WX[v1], WY[v1], WZ[v1]
            for q = 2, #f do
                local v = f[q]
                ax0, ay0, az0 = math.min(ax0, WX[v]), math.min(ay0, WY[v]), math.min(az0, WZ[v])
                ax1, ay1, az1 = math.max(ax1, WX[v]), math.max(ay1, WY[v]), math.max(az1, WZ[v])
            end
            mark(ax0, ax1, az0, az1, ay0, ay1)
        end
        local p1 = P[f[1]]
        local fx0, fy0, fz0, fx1, fy1, fz1 = p1.X, p1.Y, p1.Z, p1.X, p1.Y, p1.Z
        for q = 2, #f do
            local pq = P[f[q]]
            fx0, fy0, fz0 = math.min(fx0, pq.X), math.min(fy0, pq.Y), math.min(fz0, pq.Z)
            fx1, fy1, fz1 = math.max(fx1, pq.X), math.max(fy1, pq.Y), math.max(fz1, pq.Z)
        end
        local cx0, cy0, cz0 = math.floor(fx0 / ANCHOR_CELL), math.floor(fy0 / ANCHOR_CELL), math.floor(fz0 / ANCHOR_CELL)
        local cx1, cy1, cz1 = math.floor(fx1 / ANCHOR_CELL), math.floor(fy1 / ANCHOR_CELL), math.floor(fz1 / ANCHOR_CELL)
        if not ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) * (cz1 - cz0 + 1) <= 64) then
            table.insert(big, fi)
        else
            c0x, c0y, c0z = math.min(c0x, cx0), math.min(c0y, cy0), math.min(c0z, cz0)
            c1x, c1y, c1z = math.max(c1x, cx1), math.max(c1y, cy1), math.max(c1z, cz1)
            for x = cx0, cx1 do
                for y = cy0, cy1 do
                    for z = cz0, cz1 do
                        local key = anchorCell(x, y, z)
                        local list = cells[key]
                        if list then
                            table.insert(list, fi)
                        else
                            cells[key] = { fi }
                        end
                    end
                end
            end
        end
    end
    local made: AnchorPrep = {
        at = origin,
        mn = Vector3.new(x0, y0, z0),
        mx = Vector3.new(x1, y1, z1),
        wmn = Vector3.new(wx0, wy0, wz0),
        wmx = Vector3.new(wx1, wy1, wz1),
        cols = cols,
        wide = wide,
        rim = rim,
        wx = WX,
        wy = WY,
        wz = WZ,
        low = wy0,
        high = wy1,
        bad = bad,
        cells = cells,
        big = big,
        c0 = { c0x, c0y, c0z },
        c1 = { c1x, c1y, c1z },
        box = box,
    }
    if not fresh then
        anchorPreps[a] = made
    end
    return made
end
-- Ray directions for the inside test: X, Y and Z, each skewed a little.
local RAY_DIRS = { Vector3.new(1, 0.00053, 0.00071), Vector3.new(0.00061, 1, 0.00047), Vector3.new(0.00043, 0.00067, 1) }

-- p minus the point of the triangle abc nearest to it, so its squared length
-- is the squared distance (Ericson, Real-Time Collision Detection 5.1.5).
local function pointTriangleOffset(p: Vector3, a: Vector3, b: Vector3, c: Vector3): Vector3
    local ab, ac, ap = b - a, c - a, p - a
    local d1, d2 = ab:Dot(ap), ac:Dot(ap)
    if d1 <= 0 and d2 <= 0 then
        return ap
    end
    local bp = p - b
    local d3, d4 = ab:Dot(bp), ac:Dot(bp)
    if d3 >= 0 and d4 <= d3 then
        return bp
    end
    local vc = d1 * d4 - d3 * d2
    if vc <= 0 and d1 >= 0 and d3 <= 0 then
        return ap - ab * (d1 / (d1 - d3))
    end
    local cp = p - c
    local d5, d6 = ab:Dot(cp), ac:Dot(cp)
    if d6 >= 0 and d5 <= d6 then
        return cp
    end
    local vb = d5 * d2 - d1 * d6
    if vb <= 0 and d2 >= 0 and d6 <= 0 then
        return ap - ac * (d2 / (d2 - d6))
    end
    local va = d3 * d6 - d5 * d4
    if va <= 0 and d4 - d3 >= 0 and d5 - d6 >= 0 then
        return bp - (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6)))
    end
    local den = 1 / (va + vb + vc)
    return ap - ab * (vb * den) - ac * (vc * den)
end

-- Where the segment pq crosses the triangle abc, as a fraction of the way
-- from p to q (Moller-Trumbore), or nil.
local function segmentTriangleHit(p: Vector3, q: Vector3, a: Vector3, b: Vector3, c: Vector3): number?
    local d, e1, e2 = q - p, b - a, c - a
    local h = d:Cross(e2)
    local det = e1:Dot(h)
    if math.abs(det) < 1e-12 then
        return nil
    end
    local inv = 1 / det
    local s = p - a
    local u = s:Dot(h) * inv
    if u < 0 or u > 1 then
        return nil
    end
    local qv = s:Cross(e1)
    local v = d:Dot(qv) * inv
    if v < 0 or u + v > 1 then
        return nil
    end
    local t = e2:Dot(qv) * inv
    return if t >= 0 and t <= 1 then t else nil
end

-- Whether the segment pq crosses the triangle abc.
local function segmentCrossesTriangle(p: Vector3, q: Vector3, a: Vector3, b: Vector3, c: Vector3): boolean
    return segmentTriangleHit(p, q, a, b, c) ~= nil
end

-- Pieces (face-connected islands) that, alone or through the pieces they touch,
-- never reach the part's lowest level: something floats. A warning or nil.
-- Overlapping bounds alone don't make two pieces touch (a head beside a neck, a
-- leg beside a body): a vertex of one must lie within reach of the other's
-- surface, an edge of one must cross a face of the other, or one must lie
-- inside the other. When the main body (the biggest group of touching
-- pieces) floats while other pieces of the part stand on the ground (or while
-- it is most of the part and parts around it stand), the warning names what
-- stands and gives the main body's own move. The contact tests are capped; past the
-- cap, overlapping bounds count as touching. Each named piece comes with the
-- move that sinks its group 15% into the nearest piece that can hold it; a
-- group on the part's middle plane (x) moves in that plane, and a main body
-- above what stands on the ground drops straight down onto it. Options:
-- `inPart` gives centers and moves in the part's frame (the numbers its code
-- and ops use) instead of the world; `plan` gets every floating group's
-- vertices and move (a world vector), the way the note says to move them;
-- `anchors` is the other parts around it, each in its frame: what touches one
-- is held (a leg that joins the body part, eyes set in the head) when that
-- part is held up: it reaches the ground, touches a part that does, or
-- touches a grounded piece of this part (parts that float don't hold each
-- other, whatever their size). The ground is the lowest point of what this
-- part belongs to (below); `settled` says a settle op already ran on it.
local function floatingNote(
    m: KMesh,
    origin: CFrame,
    opts: { inPart: boolean?, plan: { FloatMove }?, anchors: { KMesh }?, settled: boolean? }?
): string?
    local inPart = opts ~= nil and opts.inPart == true
    local plan = if opts then opts.plan else nil
    local anchorParts = if opts and opts.anchors and #opts.anchors > 0 then opts.anchors else nil
    type FloatPiece = {
        mn: Vector3,
        mx: Vector3,
        verts: { number },
        tris: { { number } },
        edge: number,
        cell: number?,
        grid: { [number]: { { number } } }?,
        big: { { number } }?,
        closed: boolean?,
        anchor: boolean?,
        part: number?,
        strong: boolean?,
    }
    local nP = #m.P
    local W: { Vector3 } = table.create(nP)
    local omn, omx = Vector3.one * math.huge, -Vector3.one * math.huge
    for i, p in m.P do
        local w = origin * p
        -- a point at inf or nan (a division by zero in run code) has no place
        local sum = w.X + w.Y + w.Z
        if sum ~= sum or math.abs(sum) == math.huge then
            return nil
        end
        W[i] = w
        omn, omx = omn:Min(w), omx:Max(w)
    end
    -- The parts around it, and this part as part 0: each part's bounds and
    -- faces (AnchorPrep). Which parts are held up:
    -- - Two parts meet when a point of one lies within 0.3 studs of the
    --   other's surface or inside it (not by their bounds).
    -- - Parts that meet, and a part with the one it hovers over (straight
    --   above it on a vertical line, closer than half the smaller one's
    --   size, 1.5 to 8 studs: a body over its Legs part), form groups. A
    --   part near another group belongs with it when that group reaches
    --   below its own: well below (0.15 studs and half its group's height,
    --   up to 1.5) for a group beside it (eyes off a head part, a tail part
    --   behind a body), at all for one that lies under it (a Legs part under
    --   a body lifted high, with a Tail part hanging from it). The lowest
    --   point of what this part belongs to is its ground (a creature on its
    --   legs beside a boulder sunk into the ground belongs to nothing of it).
    -- - A part is held up when it reaches that ground (within 0.15 studs,
    --   and 5% of its height up to 0.35 more), meets a part that is, or
    --   (found below) touches a piece of this part that stands on the ground.
    --   So parts that float never hold each other up.
    -- Their faces near the part (its bounds in its frame, padded by a quarter
    -- of its size, 1.5 to 8 studs) are numbered after its own vertices, with
    -- each kept vertex's part (aPart).
    local faces: { { number } } = m.F
    local nAll = nP
    local aPart: { [number]: number } = {}
    local preps: { [number]: AnchorPrep } = {}
    local meshes: { [number]: KMesh } = {}
    local supported: { [number]: boolean } = {}
    -- the parts each part around it meets
    local touching: { [number]: { number } } = {}
    -- {upper, lower, gap}: a part that hovers over another
    local over: { { number } } = {}
    -- the ground: the lowest point of what this part belongs to
    local ground = omn.Y
    -- Whether point q (in the part's frame) lies within `reach` of part u's
    -- surface (or its box).
    local function nearSurface(u: number, q: Vector3, reach: number): boolean
        local b, B = preps[u], meshes[u]
        local box = b.box
        if box then
            local d = q - box.c
            return math.abs(d:Dot(box.ax[1])) <= box.h[1] + reach
                and math.abs(d:Dot(box.ax[2])) <= box.h[2] + reach
                and math.abs(d:Dot(box.ax[3])) <= box.h[3] + reach
        end
        local P = B.P
        local r2 = reach * reach
        local qx, qy, qz = q.X, q.Y, q.Z
        local function face(fi: number): boolean
            local f = B.F[fi]
            local a = P[f[1]]
            local fx0, fy0, fz0, fx1, fy1, fz1 = a.X, a.Y, a.Z, a.X, a.Y, a.Z
            for t = 2, #f do
                local c = P[f[t]]
                fx0, fy0, fz0 = math.min(fx0, c.X), math.min(fy0, c.Y), math.min(fz0, c.Z)
                fx1, fy1, fz1 = math.max(fx1, c.X), math.max(fy1, c.Y), math.max(fz1, c.Z)
            end
            if qx < fx0 - reach or qx > fx1 + reach or qy < fy0 - reach or qy > fy1 + reach or qz < fz0 - reach or qz > fz1 + reach then
                return false
            end
            for t = 2, #f - 1 do
                local off = pointTriangleOffset(q, a, P[f[t]], P[f[t + 1]])
                if off:Dot(off) <= r2 then
                    return true
                end
            end
            return false
        end
        for _, fi in b.big do
            if face(fi) then
                return true
            end
        end
        for x = math.floor((q.X - reach) / ANCHOR_CELL), math.floor((q.X + reach) / ANCHOR_CELL) do
            for y = math.floor((q.Y - reach) / ANCHOR_CELL), math.floor((q.Y + reach) / ANCHOR_CELL) do
                for z = math.floor((q.Z - reach) / ANCHOR_CELL), math.floor((q.Z + reach) / ANCHOR_CELL) do
                    local list = b.cells[anchorCell(x, y, z)]
                    if list then
                        for _, fi in list do
                            if face(fi) then
                                return true
                            end
                        end
                    end
                end
            end
        end
        return false
    end
    -- Whether q lies inside part u: an odd number of its faces crossed on
    -- the way up from q.
    local function insidePart(u: number, q: Vector3): boolean
        local b, B = preps[u], meshes[u]
        if b.box then
            return nearSurface(u, q, 0)
        end
        local P = B.P
        local to = q + RAY_DIRS[2] * (b.mx.Y - q.Y + 1)
        local seenFace: { [number]: boolean } = {}
        local hits = 0
        local function cross(fi: number)
            if seenFace[fi] then
                return
            end
            seenFace[fi] = true
            local f = B.F[fi]
            local a = P[f[1]]
            for t = 2, #f - 1 do
                if segmentTriangleHit(q, to, a, P[f[t]], P[f[t + 1]]) then
                    hits += 1
                end
            end
        end
        for _, fi in b.big do
            cross(fi)
        end
        local cx, cz = math.floor(q.X / ANCHOR_CELL), math.floor(q.Z / ANCHOR_CELL)
        for y = math.floor(q.Y / ANCHOR_CELL), b.c1[2] do
            local list = b.cells[anchorCell(cx, y, cz)]
            if list then
                for _, fi in list do
                    cross(fi)
                end
            end
        end
        return hits % 2 == 1
    end
    -- Whether parts i and j meet: a point of one (up to 1,024 of them)
    -- within 0.3 studs of the other's surface, or inside it.
    local function meets(i: number, j: number): boolean
        for pass = 1, 2 do
            local u, v = if pass == 1 then i else j, if pass == 1 then j else i
            local b = preps[v]
            local lo, hi = b.mn - Vector3.one * 0.3, b.mx + Vector3.one * 0.3
            local P = meshes[u].P
            local insides = 0
            for x = 1, #P, math.max(1, #P // 1024) do
                local q = P[x]
                if q.X >= lo.X and q.X <= hi.X and q.Y >= lo.Y and q.Y <= hi.Y and q.Z >= lo.Z and q.Z <= hi.Z then
                    if nearSurface(v, q, 0.3) then
                        return true
                    end
                    if insides < 4 and q.X > b.mn.X and q.X < b.mx.X and q.Y > b.mn.Y and q.Y < b.mx.Y and q.Z > b.mn.Z and q.Z < b.mx.Z then
                        insides += 1
                        if insidePart(v, q) then
                            return true
                        end
                    end
                end
            end
        end
        return false
    end
    -- every part that meets a part held up is held up too
    local function spread()
        local queue: { number } = {}
        for i in preps do
            if supported[i] then
                table.insert(queue, i)
            end
        end
        local q = 1
        while q <= #queue do
            local j = queue[q]
            q += 1
            local list = touching[j]
            if list then
                for _, i in list do
                    if not supported[i] then
                        supported[i] = true
                        table.insert(queue, i)
                    end
                end
            end
        end
    end
    -- How close part u comes to landing on a part held up: the gap below it
    -- where it hovers over one, else huge.
    local function hover(u: number): number
        local best = math.huge
        for _, e in over do
            if e[1] == u and e[2] ~= 0 and supported[e[2]] then
                best = math.min(best, e[3])
            end
        end
        return best
    end
    -- Where the world's vertical line through (x, z) meets part u between
    -- heights y0 and y1: its lowest and highest points there, or nil.
    local function lineSpan(u: number, x: number, z: number, y0: number, y1: number): (number?, number?)
        local b, B = preps[u], meshes[u]
        local p = origin:PointToObjectSpace(Vector3.new(x, y1, z))
        local q = origin:PointToObjectSpace(Vector3.new(x, y0, z))
        local t0, t1 = math.huge, -math.huge
        local box = b.box
        if box then
            -- the slabs of its box
            local d = q - p
            t0, t1 = 0, 1
            for k = 1, 3 do
                local ax = box.ax[k]
                local at, v = (p - box.c):Dot(ax), d:Dot(ax)
                if math.abs(v) < 1e-9 then
                    if math.abs(at) > box.h[k] then
                        return nil, nil
                    end
                else
                    local ta, tb = (-box.h[k] - at) / v, (box.h[k] - at) / v
                    t0, t1 = math.max(t0, math.min(ta, tb)), math.min(t1, math.max(ta, tb))
                end
            end
        else
            local P = B.P
            local sx0, sy0, sz0 = math.min(p.X, q.X), math.min(p.Y, q.Y), math.min(p.Z, q.Z)
            local sx1, sy1, sz1 = math.max(p.X, q.X), math.max(p.Y, q.Y), math.max(p.Z, q.Z)
            local function cross(fi: number)
                local f = B.F[fi]
                local a = P[f[1]]
                local fx0, fy0, fz0, fx1, fy1, fz1 = a.X, a.Y, a.Z, a.X, a.Y, a.Z
                for t = 2, #f do
                    local c = P[f[t]]
                    fx0, fy0, fz0 = math.min(fx0, c.X), math.min(fy0, c.Y), math.min(fz0, c.Z)
                    fx1, fy1, fz1 = math.max(fx1, c.X), math.max(fy1, c.Y), math.max(fz1, c.Z)
                end
                if fx1 < sx0 or fx0 > sx1 or fy1 < sy0 or fy0 > sy1 or fz1 < sz0 or fz0 > sz1 then
                    return
                end
                for t = 2, #f - 1 do
                    local h = segmentTriangleHit(p, q, a, P[f[t]], P[f[t + 1]])
                    if h then
                        t0, t1 = math.min(t0, h), math.max(t1, h)
                    end
                end
            end
            for _, fi in b.big do
                cross(fi)
            end
            local c0, c1 = b.c0, b.c1
            for cx = math.max(math.floor(sx0 / ANCHOR_CELL), c0[1]), math.min(math.floor(sx1 / ANCHOR_CELL), c1[1]) do
                for cy = math.max(math.floor(sy0 / ANCHOR_CELL), c0[2]), math.min(math.floor(sy1 / ANCHOR_CELL), c1[2]) do
                    for cz = math.max(math.floor(sz0 / ANCHOR_CELL), c0[3]), math.min(math.floor(sz1 / ANCHOR_CELL), c1[3]) do
                        local list = b.cells[anchorCell(cx, cy, cz)]
                        if list then
                            for _, fi in list do
                                cross(fi)
                            end
                        end
                    end
                end
            end
        end
        if t0 > t1 then
            return nil, nil
        end
        -- t runs from y1 (0) down to y0 (1)
        return y1 - t1 * (y1 - y0), y1 - t0 * (y1 - y0)
    end
    -- How far part u hovers over part l: the least drop, within `reach`, from
    -- u's lowest point on a vertical line to l's highest below it (huge when
    -- u lies over l nowhere). The lines run 0.25 studs apart through the
    -- columns where both have faces (up to 48 of them), and through the
    -- points of their open rims there (a line down the middle of an open
    -- tube meets nothing of it).
    local function hoverGap(u: number, l: number, reach: number): number
        local U, L = preps[u], preps[l]
        local best = math.huge
        -- {column, u's lowest there, l's lowest and highest there}
        local found: { { number } } = {}
        local function inside(key: number, r: { number }): boolean
            local cz = key % 1e5 - 50000
            local cx = (key - (key % 1e10)) / 1e10 - 50000
            local x, z = (cx + 0.5) * FOOT_CELL, (cz + 0.5) * FOOT_CELL
            return x >= r[1] and x <= r[2] and z >= r[3] and z <= r[4]
        end
        local function consider(key: number, ulo: number, llo: number, lhi: number)
            if ulo > llo and ulo - lhi <= reach then
                table.insert(found, { key, ulo, llo, lhi })
            end
        end
        for key, c in U.cols do
            local o = L.cols[key]
            if o then
                consider(key, c[1], o[1], o[2])
            end
        end
        -- the faces too wide for columns
        for _, r in L.wide do
            for key, c in U.cols do
                if inside(key, r) then
                    consider(key, c[1], r[5], r[6])
                end
            end
            for _, q in U.wide do
                if q[1] <= r[2] and r[1] <= q[2] and q[3] <= r[4] and r[3] <= q[4] and q[5] >= r[6] - 0.05 then
                    best = math.min(best, math.max(q[5] - r[6], 0))
                end
            end
        end
        for _, q in U.wide do
            for key, c in L.cols do
                if inside(key, q) then
                    consider(key, q[5], c[1], c[2])
                end
            end
        end
        local step = math.max(1, math.ceil(#found / 48))
        for k = 1, #found, step do
            local e = found[k]
            local key = e[1]
            local cz = key % 1e5 - 50000
            local cx = (key - (key % 1e10)) / 1e10 - 50000
            for _, o in { { 0.5, 0.5 }, { 0.25, 0.25 }, { 0.75, 0.25 }, { 0.25, 0.75 }, { 0.75, 0.75 } } do
                local x, z = (cx + o[1]) * FOOT_CELL, (cz + o[2]) * FOOT_CELL
                local ul = lineSpan(u, x, z, e[2] - 0.05, e[2] + 2)
                if ul then
                    local _, lh = lineSpan(l, x, z, math.max(ul - reach - 0.05, e[3] - 0.05), math.min(ul + 0.05, e[4] + 0.05))
                    if lh then
                        best = math.min(best, math.max(ul - lh, 0))
                    end
                end
            end
            -- l's rim near its top here, under u; u's rim near its bottom, over l
            local lr, ur = L.rim[key], U.rim[key]
            if lr then
                for r = 1, #lr, math.max(1, math.ceil(#lr / 4)) do
                    local i = lr[r]
                    local y = L.wy[i]
                    if y >= e[4] - 0.5 then
                        local ul = lineSpan(u, L.wx[i], L.wz[i], y - 0.05, y + reach + 0.05)
                        if ul then
                            best = math.min(best, math.max(ul - y, 0))
                        end
                    end
                end
            end
            if ur then
                for r = 1, #ur, math.max(1, math.ceil(#ur / 4)) do
                    local i = ur[r]
                    local y = U.wy[i]
                    if y <= e[2] + 0.5 then
                        local _, lh = lineSpan(l, U.wx[i], U.wz[i], y - reach - 0.05, y + 0.05)
                        if lh then
                            best = math.min(best, math.max(y - lh, 0))
                        end
                    end
                end
            end
            if best <= 0 then
                break
            end
        end
        return best
    end
    -- A part's weight: the volume of its bounds times its faces (a body, big
    -- and detailed, outweighs the arms, wings, eyes or tail on it).
    local function weight(u: number): number
        local e = preps[u].mx - preps[u].mn + Vector3.one * 0.1
        return e.X * e.Y * e.Z * math.max(#meshes[u].F, 12)
    end
    -- Whether a piece of this part that touches part a (which floats) waits
    -- for it: a outweighs it more than twice (a body, for the wings, arms,
    -- eyes or tail on it), or weighs as much and is nearer to landing on what
    -- holds it up, or as near and lower. So of two parts one waits for the
    -- other, and eyes set in a head never hold the head's part back.
    local function waitsFor(a: number): boolean
        local sa, s0 = weight(a), weight(0)
        if sa > 2 * s0 or s0 > 2 * sa then
            return sa > s0
        end
        local ha, h0 = hover(a), hover(0)
        return ha < h0 or (ha == h0 and preps[a].low < preps[0].low)
    end
    if anchorParts then
        preps[0], meshes[0] = anchorPrep(m, origin, true), m
        local units: { number } = { 0 }
        for i, a in anchorParts do
            local prep = anchorPrep(a, origin)
            if not prep.bad then
                preps[i], meshes[i] = prep, a
                table.insert(units, i)
            end
        end
        local up: { [number]: number } = {}
        local function rootOf(x: number): number
            while up[x] ~= nil and up[x] ~= x do
                x = up[x]
            end
            return x
        end
        local function join(x: number, y: number)
            local rx, ry = rootOf(x), rootOf(y)
            if rx ~= ry then
                up[ry] = rx
            end
        end
        -- a part near another that may belong with it (under: all of the
        -- lower one lies below it, some of it straight below)
        local near: { { upper: number, lower: number, under: boolean } } = {}
        for ii = 1, #units do
            for jj = ii + 1, #units do
                local i, j = units[ii], units[jj]
                local a, b = preps[i], preps[j]
                local ea, eb = a.wmx - a.wmn, b.wmx - b.wmn
                local xa, xb = math.max(ea.X, ea.Y, ea.Z), math.max(eb.X, eb.Y, eb.Z)
                local gap = (b.wmn - a.wmx):Max(a.wmn - b.wmx):Max(Vector3.zero).Magnitude
                if gap <= math.clamp(0.5 * math.max(xa, xb), 1.5, 8) then
                    if gap <= 0.3 and meets(i, j) then
                        join(i, j)
                        if i > 0 then
                            touching[i] = touching[i] or {}
                            touching[j] = touching[j] or {}
                            table.insert(touching[i], j)
                            table.insert(touching[j], i)
                        end
                    else
                        local reach = math.clamp(0.5 * math.min(xa, xb), 1.5, 8)
                        for pass = 1, 2 do
                            local hi, lo = if pass == 1 then i else j, if pass == 1 then j else i
                            local U, L = preps[hi], preps[lo]
                            local g = hoverGap(hi, lo, reach)
                            if g <= reach then
                                -- hovering over it, close
                                join(hi, lo)
                                table.insert(over, { hi, lo, math.max(g, 0) })
                            elseif L.high <= U.low + 0.05 then
                                -- all of it below, not straight under it close by, but
                                -- within its bounds (legs outside a body's width, a head
                                -- far under a horn) or close beside them (a head below eyes
                                -- in front of it)
                                local side = math.max(U.wmn.X - L.wmx.X, L.wmn.X - U.wmx.X, U.wmn.Z - L.wmx.Z, L.wmn.Z - U.wmx.Z)
                                if side < 0 or side <= reach and U.low - L.high <= reach then
                                    -- under it: straight below some point of it (not a ring
                                    -- of stones around it)
                                    local under = side < 0 and hoverGap(hi, lo, U.low - L.low + 1) < math.huge
                                    table.insert(near, { upper = hi, lower = lo, under = under })
                                end
                            else
                                -- beside it
                                table.insert(near, { upper = hi, lower = lo, under = false })
                            end
                        end
                    end
                end
            end
        end
        -- a part near another belongs with it when the other's group reaches
        -- below its own, well below unless it lies under it (eyes off a head
        -- part, a horn above it, a body lifted high over its Legs part with a
        -- Tail part hanging from it; not a creature on its legs beside a
        -- boulder sunk into the ground)
        local groupOf: { [number]: number } = {}
        local gLow: { [number]: number } = {}
        local gHigh: { [number]: number } = {}
        for _, u in units do
            local r = rootOf(u)
            groupOf[u] = r
            gLow[r] = math.min(gLow[r] or math.huge, preps[u].low)
            gHigh[r] = math.max(gHigh[r] or -math.huge, preps[u].high)
        end
        for _, e in near do
            local gu, gl = groupOf[e.upper], groupOf[e.lower]
            local depth = if e.under then 0.15 else 0.15 + math.min(0.5 * (gHigh[gu] - gLow[gu]), 1.5)
            if gu ~= gl and gLow[gl] < gLow[gu] - depth then
                join(e.upper, e.lower)
            end
        end
        local lowOf: { [number]: number } = {}
        for _, u in units do
            local r = rootOf(u)
            lowOf[r] = math.min(lowOf[r] or math.huge, preps[u].low)
        end
        ground = lowOf[rootOf(0)]
        for _, u in units do
            if u ~= 0 then
                local b = preps[u]
                supported[u] = b.low <= lowOf[rootOf(u)] + 0.15 + math.min(0.05 * (b.high - b.low), 0.35)
            end
        end
        spread()
        -- the part's bounds in its frame, padded by a quarter of its size
        local lmn, lmx = preps[0].mn, preps[0].mx
        local ext = lmx - lmn
        local pad = math.clamp(0.25 * math.max(ext.X, ext.Y, ext.Z), 1.5, 8)
        local x0, y0, z0 = lmn.X - pad, lmn.Y - pad, lmn.Z - pad
        local x1, y1, z1 = lmx.X + pad, lmx.Y + pad, lmx.Z + pad
        faces = table.clone(m.F)
        for ai, a in anchorParts do
            local at = nAll
            local P = a.P
            local prep = preps[ai]
            if prep then
                local picked: { [number]: boolean } = {}
                local function take(fi: number)
                    if picked[fi] then
                        return
                    end
                    picked[fi] = true
                    local f = a.F[fi]
                    local p1 = P[f[1]]
                    local fx0, fy0, fz0, fx1, fy1, fz1 = p1.X, p1.Y, p1.Z, p1.X, p1.Y, p1.Z
                    for q = 2, #f do
                        local pq = P[f[q]]
                        fx0, fy0, fz0 = math.min(fx0, pq.X), math.min(fy0, pq.Y), math.min(fz0, pq.Z)
                        fx1, fy1, fz1 = math.max(fx1, pq.X), math.max(fy1, pq.Y), math.max(fz1, pq.Z)
                    end
                    if fx1 >= x0 and fx0 <= x1 and fy1 >= y0 and fy0 <= y1 and fz1 >= z0 and fz0 <= z1 then
                        local g = table.create(#f)
                        for q, v in f do
                            local at_v = at + v
                            g[q] = at_v
                            if aPart[at_v] == nil then
                                W[at_v] = origin * P[v]
                                aPart[at_v] = ai
                            end
                        end
                        table.insert(faces, g)
                    end
                end
                for _, fi in prep.big do
                    take(fi)
                end
                -- the cells of the padded bounds that the part uses; every
                -- face instead when those cells outnumber its faces
                local cx0, cx1 = math.max(math.floor(x0 / ANCHOR_CELL), prep.c0[1]), math.min(math.floor(x1 / ANCHOR_CELL), prep.c1[1])
                local cy0, cy1 = math.max(math.floor(y0 / ANCHOR_CELL), prep.c0[2]), math.min(math.floor(y1 / ANCHOR_CELL), prep.c1[2])
                local cz0, cz1 = math.max(math.floor(z0 / ANCHOR_CELL), prep.c0[3]), math.min(math.floor(z1 / ANCHOR_CELL), prep.c1[3])
                if cx0 <= cx1 and cy0 <= cy1 and cz0 <= cz1 then
                    if (cx1 - cx0 + 1) * (cy1 - cy0 + 1) * (cz1 - cz0 + 1) > #a.F then
                        for fi in a.F do
                            take(fi)
                        end
                    else
                        for x = cx0, cx1 do
                            for y = cy0, cy1 do
                                for z = cz0, cz1 do
                                    local list = prep.cells[anchorCell(x, y, z)]
                                    if list then
                                        for _, fi in list do
                                            take(fi)
                                        end
                                    end
                                end
                            end
                        end
                    end
                end
            end
            nAll += #P
        end
    end
    local parent: { number } = table.create(nAll, 0)
    for i = 1, nAll do
        parent[i] = i
    end
    local function find(x: number): number
        while parent[x] ~= x do
            parent[x] = parent[parent[x]]
            x = parent[x]
        end
        return x
    end
    for _, f in faces do
        local a = find(f[1])
        for k = 2, #f do
            local b = find(f[k])
            if b ~= a then
                parent[b] = a
            end
        end
    end
    local pieces: { [number]: FloatPiece } = {}
    local roots: { number } = {}
    local seen: { [number]: boolean } = {}
    local edgeSum: { [number]: number } = {}
    local edgeCount: { [number]: number } = {}
    local lowest = math.huge
    local base = Vector3.one * math.huge
    local ownPieces = 0
    for _, f in faces do
        local r = find(f[1])
        local pc = pieces[r]
        if not pc then
            local isAnchor = f[1] > nP
            pc = {
                mn = W[f[1]],
                mx = W[f[1]],
                verts = {},
                tris = {},
                edge = 0,
                anchor = isAnchor,
                part = if isAnchor then aPart[f[1]] else nil,
            }
            if not isAnchor then
                ownPieces += 1
            end
            pieces[r] = pc
            table.insert(roots, r)
            edgeSum[r], edgeCount[r] = 0, 0
        end
        local n = #f
        for q, v in f do
            local w = W[v]
            pc.mn, pc.mx = pc.mn:Min(w), pc.mx:Max(w)
            base = base:Min(w)
            if v <= nP then
                lowest = math.min(lowest, w.Y)
            end
            if not seen[v] then
                seen[v] = true
                table.insert(pc.verts, v)
            end
            edgeSum[r] += (W[f[q % n + 1]] - w).Magnitude
        end
        edgeCount[r] += n
        for q = 2, n - 1 do
            table.insert(pc.tris, { f[1], f[q], f[q + 1] })
        end
    end
    -- the ground: the lowest point of what the part belongs to
    if ground < lowest then
        lowest = ground
    end
    local k = #roots
    if ownPieces < (if anchorParts then 1 else 2) then
        return nil
    elseif ownPieces > FLOAT_MAX_PIECES then
        return `float check skipped: {ownPieces} separate pieces (it checks up to {FLOAT_MAX_PIECES}); look for floating pieces in the views`
    end
    for _, r in roots do
        pieces[r].edge = edgeSum[r] / math.max(edgeCount[r], 1)
    end
    local budget = 400000
    -- Cells count from the part's lowest corner, so every index is >= 0.
    local function cellKey(x: number, y: number, z: number): number
        return x * 1e10 + y * 1e5 + z
    end
    -- A piece's triangles, binned in cells of about two edge lengths; the few
    -- that span more than 64 cells stay in one list tested every time.
    local function gridOf(pc: FloatPiece): ({ [number]: { { number } } }, number, { { number } })
        local done = pc.grid
        if done then
            return done, pc.cell :: number, pc.big :: { { number } }
        end
        local size = math.max(0.25, 2 * pc.edge)
        local grid: { [number]: { { number } } } = {}
        local big: { { number } } = {}
        for _, t in pc.tris do
            local a, b, c = W[t[1]], W[t[2]], W[t[3]]
            local lo, hi = (a:Min(b):Min(c) - base) / size, (a:Max(b):Max(c) - base) / size
            local x0, y0, z0 = math.floor(lo.X), math.floor(lo.Y), math.floor(lo.Z)
            local x1, y1, z1 = math.floor(hi.X), math.floor(hi.Y), math.floor(hi.Z)
            if (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 64 then
                table.insert(big, t)
            else
                for x = x0, x1 do
                    for y = y0, y1 do
                        for z = z0, z1 do
                            local key = cellKey(x, y, z)
                            local list = grid[key]
                            if list then
                                table.insert(list, t)
                            else
                                grid[key] = { t }
                            end
                        end
                    end
                end
            end
        end
        pc.grid, pc.cell, pc.big = grid, size, big
        return grid, size, big
    end
    -- b's bounds lie inside a's, give or take t.
    local function holds(a: FloatPiece, b: FloatPiece, t: number): boolean
        return b.mn.X >= a.mn.X - t
            and b.mn.Y >= a.mn.Y - t
            and b.mn.Z >= a.mn.Z - t
            and b.mx.X <= a.mx.X + t
            and b.mx.Y <= a.mx.Y + t
            and b.mx.Z <= a.mx.Z + t
    end
    -- Calls fn on each triangle of b in the grid cells from world point lo to
    -- hi (clamped to b's own cells), once each, until it returns true. Every
    -- cell and triangle visited is charged to the budget.
    local function scan(b: FloatPiece, lo: Vector3, hi: Vector3, fn: ({ number }) -> boolean): boolean
        local grid, size, big = gridOf(b)
        for _, t in big do
            budget -= 1
            if fn(t) then
                return true
            end
        end
        local b0, b1 = (b.mn - base) / size, (b.mx - base) / size
        local g0, g1 = (lo - base) / size, (hi - base) / size
        local x0, y0, z0 = math.max(math.floor(g0.X), math.floor(b0.X)), math.max(math.floor(g0.Y), math.floor(b0.Y)), math.max(math.floor(g0.Z), math.floor(b0.Z))
        local x1, y1, z1 = math.min(math.floor(g1.X), math.floor(b1.X)), math.min(math.floor(g1.Y), math.floor(b1.Y)), math.min(math.floor(g1.Z), math.floor(b1.Z))
        if x1 < x0 or y1 < y0 or z1 < z0 then
            return false
        end
        if (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > #b.tris then
            for _, t in b.tris do -- more cells than triangles: test the triangles
                budget -= 1
                if fn(t) then
                    return true
                end
            end
            return false
        end
        local seenT: { [{ number }]: boolean } = {}
        for x = x0, x1 do
            for y = y0, y1 do
                for z = z0, z1 do
                    budget -= 1
                    local list = grid[cellKey(x, y, z)]
                    if list then
                        for _, t in list do
                            if not seenT[t] then
                                seenT[t] = true
                                budget -= 1
                                if fn(t) then
                                    return true
                                end
                            end
                        end
                    end
                end
            end
        end
        return false
    end
    -- Whether every edge of a piece is shared by two of its triangles.
    local function closedPiece(pc: FloatPiece): boolean
        if pc.closed == nil then
            local uses: { [number]: number } = {}
            for _, t in pc.tris do
                for q = 1, 3 do
                    local i, j = t[q], t[q % 3 + 1]
                    local key = if i < j then i * 1e7 + j else j * 1e7 + i
                    uses[key] = (uses[key] or 0) + 1
                end
            end
            local closed = true
            for _, count in uses do
                if count == 1 then
                    closed = false
                    break
                end
            end
            pc.closed = closed
        end
        return pc.closed :: boolean
    end
    -- b lies inside a: along rays from one of b's vertices (along X, Y and Z,
    -- each skewed a little so it doesn't run along an edge), a's surface is
    -- crossed an odd number of times: on two of the three rays for a closed
    -- piece, on all three for an open one (a ground sheet that rises on two
    -- sides doesn't hold a rock above it).
    local function inside(b: FloatPiece, a: FloatPiece): boolean
        local p = W[b.verts[1]]
        local odd = 0
        for axis, dir in RAY_DIRS do
            local along = if axis == 1 then a.mx.X - p.X elseif axis == 2 then a.mx.Y - p.Y else a.mx.Z - p.Z
            local q = p + dir * (math.max(along, 0) + 1)
            local hits = 0
            scan(a, p:Min(q), p:Max(q), function(t: { number }): boolean
                if segmentCrossesTriangle(p, q, W[t[1]], W[t[2]], W[t[3]]) then
                    hits += 1
                end
                return false
            end)
            if hits % 2 == 1 then
                odd += 1
            end
        end
        return odd >= (if closedPiece(a) then 2 else 3)
    end
    -- A vertex of a within reach of b's surface: 0.6 of a's mean edge plus
    -- 0.05, from 0.15 to 0.3 studs. (A coarse piece sunk into another is caught
    -- by its edges crossing that surface, not by this reach.)
    -- (Only a's triangles in the cells near b are visited, so a small piece
    -- against a big body costs little.)
    local function reaches(a: FloatPiece, b: FloatPiece): boolean
        local reach = math.clamp(0.6 * a.edge + 0.05, 0.15, 0.3)
        local reach2 = reach * reach
        local pad = Vector3.one * reach
        local lo, hi = b.mn - pad, b.mx + pad
        local tested: { [number]: boolean } = {}
        return scan(a, lo, hi, function(t: { number }): boolean
            for q = 1, 3 do
                local v = t[q]
                if not tested[v] then
                    tested[v] = true
                    local p = W[v]
                    if p.X >= lo.X and p.Y >= lo.Y and p.Z >= lo.Z and p.X <= hi.X and p.Y <= hi.Y and p.Z <= hi.Z then
                        if
                            scan(b, p - pad, p + pad, function(u: { number }): boolean
                                local o = pointTriangleOffset(p, W[u[1]], W[u[2]], W[u[3]])
                                return o:Dot(o) < reach2
                            end)
                        then
                            return true
                        end
                        if budget <= 0 then
                            return true
                        end
                    end
                end
            end
            return false
        end)
    end
    -- An edge of a crossing a face of b.
    local function crosses(a: FloatPiece, b: FloatPiece): boolean
        local done: { [number]: boolean } = {}
        return scan(a, b.mn, b.mx, function(t: { number }): boolean
            for q = 1, 3 do
                local i, j = t[q], t[q % 3 + 1]
                local key = if i < j then i * 1e7 + j else j * 1e7 + i
                if not done[key] then
                    done[key] = true
                    local p, r = W[i], W[j]
                    local lo, hi = p:Min(r), p:Max(r)
                    if hi.X >= b.mn.X and hi.Y >= b.mn.Y and hi.Z >= b.mn.Z and lo.X <= b.mx.X and lo.Y <= b.mx.Y and lo.Z <= b.mx.Z then
                        if
                            scan(b, lo, hi, function(u: { number }): boolean
                                return segmentCrossesTriangle(p, r, W[u[1]], W[u[2]], W[u[3]])
                            end)
                        then
                            return true
                        end
                        if budget <= 0 then
                            return true
                        end
                    end
                end
            end
            return false
        end)
    end
    local group: { number } = table.create(k, 0)
    for i = 1, k do
        group[i] = i
    end
    local function top(x: number): number
        while group[x] ~= x do
            group[x] = group[group[x]]
            x = group[x]
        end
        return x
    end
    local tol = Vector3.one * 0.05
    -- pairs whose bounds overlap, swept along x
    local order: { number } = table.create(k, 0)
    for i = 1, k do
        order[i] = i
    end
    table.sort(order, function(x: number, y: number): boolean
        return pieces[roots[x]].mn.X < pieces[roots[y]].mn.X
    end)
    -- "own": its own pieces join; "support": a part around it that touches
    -- a piece of it on the ground is held up; "anchors": each group still
    -- off the ground joins a piece of a part around it that is held up, until
    -- one holds it (they never join each other), and a piece that touches a
    -- part that isn't held up rests on it (`onFloating`)
    local held: { [number]: boolean } = {}
    local onFloating: { [number]: boolean } = {}
    local function joinTouching(mode: string)
        for oi = 1, k do
            local i = order[oi]
            local a = pieces[roots[i]]
            local amn, amx = a.mn - tol, a.mx + tol
            for oj = oi + 1, k do
                local j = order[oj]
                local b = pieces[roots[j]]
                if b.mn.X > amx.X then
                    break
                end
                local ownOf, anchorOf = if a.anchor then j else i, if a.anchor then i else j
                local part = pieces[roots[anchorOf]].part
                local pair = if mode == "own"
                    then not (a.anchor or b.anchor)
                    elseif a.anchor == b.anchor then false
                    elseif mode == "support" then held[top(ownOf)] == true and not supported[part :: number]
                    else not held[top(ownOf)] and (supported[part :: number] == true or not onFloating[ownOf])
                if
                    pair
                    and amn.X <= b.mx.X
                    and amn.Y <= b.mx.Y
                    and b.mn.Y <= amx.Y
                    and amn.Z <= b.mx.Z
                    and b.mn.Z <= amx.Z
                    and top(i) ~= top(j)
                    and (
                        budget <= 0
                        or (holds(a, b, 0.05) and inside(b, a))
                        or (holds(b, a, 0.05) and inside(a, b))
                        or reaches(a, b)
                        or reaches(b, a)
                        or crosses(a, b)
                        or crosses(b, a)
                    )
                then
                    if mode == "own" then
                        group[top(j)] = top(i)
                    elseif mode == "support" then
                        supported[part :: number] = true
                    elseif supported[part :: number] then
                        local g = top(ownOf)
                        group[top(anchorOf)] = g
                        held[g] = true
                    elseif waitsFor(part :: number) then
                        onFloating[ownOf] = true
                    end
                end
            end
        end
    end
    joinTouching("own")
    if anchorParts then
        for i = 1, k do
            local pc = pieces[roots[i]]
            if not pc.anchor and pc.mn.Y <= lowest + 0.15 then
                held[top(i)] = true
            end
        end
        joinTouching("support")
        spread()
        for i = 1, k do
            local pc = pieces[roots[i]]
            if pc.anchor then
                pc.strong = supported[pc.part :: number] == true
            end
        end
        joinTouching("anchors")
    end
    -- grounded: a group that reaches the ground, or touches a part around it
    -- that is held up; a stray: one that reaches the ground on its own;
    -- fixed: pieces of the parts around it that touch nothing of this part
    -- (they never move, and hold only when their part is held up)
    local grounded: { [number]: boolean } = {}
    local stray: { [number]: boolean } = {}
    local fixed: { [number]: boolean } = {}
    local holdsUp: { [number]: boolean } = {}
    local tris: { [number]: number } = {}
    -- each group's own pieces (indices into roots)
    local members: { [number]: { number } } = {}
    local firstOwn: number? = nil
    for i = 1, k do
        local g = top(i)
        local pc = pieces[roots[i]]
        tris[g] = tris[g] or 0
        if pc.anchor then
            if pc.strong then
                holdsUp[g] = true
            end
        else
            firstOwn = firstOwn or g
            tris[g] += #pc.tris
            members[g] = members[g] or {}
            table.insert(members[g], i)
            if pc.mn.Y <= lowest + 0.15 then
                stray[g] = true
            end
        end
    end
    -- a group that rests on a part around it that floats
    local function restsOnFloating(g: number): boolean
        local list = members[g]
        if list then
            for _, i in list do
                if onFloating[i] then
                    return true
                end
            end
        end
        return false
    end
    for g in tris do
        if not members[g] then
            fixed[g] = true
            grounded[g] = holdsUp[g]
        elseif holdsUp[g] then
            grounded[g], stray[g] = true, nil
        elseif stray[g] then
            grounded[g] = true
        end
    end
    -- the main body: the group with the most triangles of its own
    local main = firstOwn :: number
    for g, n in tris do
        if members[g] and n > tris[main] then
            main = g
        end
    end
    local noPieces: { number } = {}
    -- A group's bounds (its own pieces).
    local boundsCache: { [number]: { Vector3 } } = {}
    local function boundsOf(g: number): (Vector3, Vector3)
        local b = boundsCache[g]
        if not b then
            local lo, hi = Vector3.one * math.huge, -Vector3.one * math.huge
            for _, i in members[g] or noPieces do
                lo, hi = lo:Min(pieces[roots[i]].mn), hi:Max(pieces[roots[i]].mx)
            end
            b = { lo, hi }
            boundsCache[g] = b
        end
        return b[1], b[2]
    end
    -- The part's middle plane along its own x (a creature is built around
    -- it), and whether a group's center lies on it.
    local midX = 0
    local function spanX(list: { number }): (number, number)
        local lo, hi = math.huge, -math.huge
        for _, i in list do
            for _, v in pieces[roots[i]].verts do
                local x = m.P[v].X
                lo, hi = math.min(lo, x), math.max(hi, x)
            end
        end
        return lo, hi
    end
    do
        local all: { number } = {}
        for i = 1, k do
            if not pieces[roots[i]].anchor then
                table.insert(all, i)
            end
        end
        local lo, hi = spanX(all)
        midX = (lo + hi) / 2
    end
    local function centered(g: number): boolean
        local lo, hi = spanX(members[g] or noPieces)
        return math.abs((lo + hi) / 2 - midX) < 0.05
    end
    -- Whether grounded groups stand on both sides of the middle plane (the
    -- legs of a body with a tail curled to one side).
    local function heldBothSides(): boolean
        local left, right = false, false
        for i = 1, k do
            if grounded[top(i)] then
                local pc = pieces[roots[i]]
                local x = origin:PointToObjectSpace((pc.mn + pc.mx) / 2).X
                left = left or x < midX - 0.05
                right = right or x > midX + 0.05
            end
        end
        return left and right
    end
    -- How far each group is from what holds it up: the bounds gap to the
    -- nearest grounded piece.
    local groundedPieces: { number } = {}
    for i = 1, k do
        if grounded[top(i)] then
            table.insert(groundedPieces, i)
        end
    end
    -- The gap between two pieces' bounds, or `cap` when it is at least that
    -- along x alone.
    local function boxGap(a: FloatPiece, b: FloatPiece, cap: number): number
        local dx = math.max(b.mn.X - a.mx.X, a.mn.X - b.mx.X, 0)
        if dx >= cap then
            return cap
        end
        local dy = math.max(b.mn.Y - a.mx.Y, a.mn.Y - b.mx.Y, 0)
        local dz = math.max(b.mn.Z - a.mx.Z, a.mn.Z - b.mx.Z, 0)
        return math.sqrt(dx * dx + dy * dy + dz * dz)
    end
    local gapOf: { [number]: number } = {}
    local function groundGap(g: number): number
        local known = gapOf[g]
        if known then
            return known
        end
        local d = if grounded[g] then 0 else math.huge
        if not grounded[g] then
            for _, i in members[g] or noPieces do
                local a = pieces[roots[i]]
                for _, j in groundedPieces do
                    d = math.min(d, boxGap(a, pieces[roots[j]], d))
                end
            end
        end
        gapOf[g] = d
        return d
    end
    -- The gap between two groups' bounds.
    local function groupGap(g: number, t: number): number
        local amn, amx = boundsOf(g)
        local bmn, bmx = boundsOf(t)
        local d = (bmn - amx):Max(amn - bmx):Max(Vector3.zero)
        return d.Magnitude
    end
    -- Whether group t can hold group g: a grounded group, or a floating one
    -- nearer the ground than g that is bigger than g or on its way there
    -- (nearer by more than the gap between them). So no two hold each other,
    -- a head sinks into the neck that leads to the body, and an eye sinks
    -- into the head, not into the other eye.
    local function outranks(t: number, g: number): boolean
        if grounded[t] then
            return true
        elseif fixed[t] then
            return false
        end
        local tg, gg = groundGap(t), groundGap(g)
        return tg < gg and (tris[t] > tris[g] or groupGap(g, t) + tg < gg)
    end
    -- How far the vertices of pieces `list` (indices into roots) reach along u.
    local function extentAlong(list: { number }, u: Vector3): number
        local lo, hi = math.huge, -math.huge
        for _, i in list do
            for _, v in pieces[roots[i]].verts do
                local d = W[v]:Dot(u)
                lo, hi = math.min(lo, d), math.max(hi, d)
            end
        end
        return if hi >= lo then hi - lo else 0
    end
    -- How deep a group sinks into its holder along u: 15% of the thinner of
    -- the two along it, at least 0.02 (so a flat sheet still overlaps).
    local function sinkAlong(list: { number }, holder: { number }, u: Vector3): number
        return math.max(0.15 * math.min(extentAlong(list, u), extentAlong(holder, u)), 0.02)
    end
    -- The move searches share one budget; past it, pieces get no move.
    local moveBudget = 4000000
    -- The point of piece b's surface nearest to p, if one lies within r of it.
    local function nearestOn(b: FloatPiece, p: Vector3, r: number): Vector3?
        local best, at = r * r, nil
        local pad = Vector3.one * r
        scan(b, p - pad, p + pad, function(t: { number }): boolean
            local o = pointTriangleOffset(p, W[t[1]], W[t[2]], W[t[3]])
            local d2 = o:Dot(o)
            if d2 <= best then
                best, at = d2, p - o
            end
            return false
        end)
        return at
    end
    -- The move that sinks group g into the nearest piece of a group `into`
    -- accepts: the gap between the closest points of the pieces with the
    -- nearest bounds (the closest pair of sampled vertices, then each point
    -- moved onto the other's surface in turn), plus the sink (sinkAlong), and
    -- the group it sinks into. It never takes g below the part's lowest
    -- point. Nil when no piece qualifies or the budget is spent.
    local function moveFor(g: number, into: (number) -> boolean): (Vector3?, number?)
        local own: { number }, other: { number } = members[g], {}
        local gmn, gmx = boundsOf(g)
        for i = 1, k do
            local t = top(i)
            if t ~= g and into(t) then
                table.insert(other, i)
            end
        end
        if #other == 0 or #own * #other > 250000 or moveBudget <= 0 then
            return nil
        end
        -- the pairs of pieces with the nearest bounds, up to 12: a big
        -- piece's bounds take in small pieces far from its surface (a hoof
        -- under its leg lies inside the torso's bounds), so they are read
        -- nearest first until their bounds lie farther than the best found
        local cands: { { number } } = {}
        for _, i in own do
            local a = pieces[roots[i]]
            for _, j in other do
                local gap = boxGap(a, pieces[roots[j]], if #cands < 12 then math.huge else cands[12][3])
                if #cands < 12 or gap < cands[12][3] then
                    cands[math.min(#cands + 1, 12)] = { i, j, gap }
                    table.sort(cands, function(x: { number }, y: { number }): boolean
                        return x[3] < y[3]
                    end)
                end
            end
        end
        -- each pair's closest sampled vertices, the one of B moved onto B's
        -- surface, and the sampled vertices of A nearest B's surface (a coarse
        -- holder has few vertices); then the nearest pair's points moved onto
        -- each other's surfaces in turn
        local best, from, to, hold, holdPiece = math.huge, Vector3.zero, Vector3.zero, 0, cands[1][2]
        local A, B = pieces[roots[cands[1][1]]], pieces[roots[cands[1][2]]]
        for _, c in cands do
            if c[3] >= best then
                break
            end
            local a0, b0 = pieces[roots[c[1]]], pieces[roots[c[2]]]
            local sa, sb = math.max(1, #a0.verts // 48), math.max(1, #b0.verts // 256)
            moveBudget -= (#a0.verts // sa + 1) * (#b0.verts // sb + 1) + 1500
            local d2, p, q = math.huge, W[a0.verts[1]], W[b0.verts[1]]
            local samples: { { number } } = {}
            for x = 1, #a0.verts, sa do
                local a = W[a0.verts[x]]
                local near = math.huge
                for y = 1, #b0.verts, sb do
                    local e = W[b0.verts[y]] - a
                    local n = e:Dot(e)
                    near = math.min(near, n)
                    if n < d2 then
                        d2, p, q = n, a, a + e
                    end
                end
                table.insert(samples, { math.sqrt(near), x })
            end
            q = nearestOn(b0, p, (q - p).Magnitude + 1e-3) or q
            local n = (q - p).Magnitude
            table.sort(samples, function(x: { number }, y: { number }): boolean
                return x[1] < y[1]
            end)
            for _, sm in samples do
                if sm[1] - 2 * b0.edge >= n or moveBudget <= 0 then
                    break
                end
                moveBudget -= 200
                local a = W[a0.verts[sm[2]]]
                local on = nearestOn(b0, a, n + 1e-3)
                if on and (on - a).Magnitude < n then
                    n, p, q = (on - a).Magnitude, a, on
                end
            end
            if n < best then
                best, from, to, hold, holdPiece, A, B = n, p, q, top(c[2]), c[2], a0, b0
            end
        end
        if best < math.huge then
            for _ = 1, 2 do
                from = nearestOn(A, to, (to - from).Magnitude + 1e-3) or from
                to = nearestOn(B, from, (to - from).Magnitude + 1e-3) or to
            end
            best = (to - from).Magnitude
        end
        if best == math.huge then
            return nil, nil
        end
        local u: Vector3
        if best > 1e-6 then
            u = (to - from) / best
        else
            -- surfaces that meet without the contact tests seeing it: sink
            -- toward the contact point
            local d = to - (gmn + gmx) / 2
            if d.Magnitude < 1e-6 then
                return nil, nil
            end
            u = d.Unit
        end
        local mv = to - from + u * sinkAlong(own, { holdPiece }, u)
        return Vector3.new(mv.X, math.max(mv.Y, lowest - gmn.Y), mv.Z), hold
    end
    -- How far group g travels along the unit vector dir before it meets a
    -- piece of a group `into` accepts, if that is less than `limit`: rays
    -- along dir from up to 96 vertices of each of g's pieces, and back from as
    -- many of each piece in its way. Also that piece (an index into roots),
    -- and its group.
    local function castFor(g: number, into: (number) -> boolean, dir: Vector3, limit: number): (number?, number, number)
        local best, hitPiece, hit = limit, 0, 0
        local function cast(from: FloatPiece, onto: FloatPiece, d: Vector3, j: number, t: number)
            local step = math.max(1, #from.verts // 96)
            moveBudget -= (#from.verts // step + 1) * 20
            for x = 1, #from.verts, step do
                local p = W[from.verts[x]]
                local len = best
                local q = p + d * len
                scan(onto, p:Min(q), p:Max(q), function(tri: { number }): boolean
                    local at = segmentTriangleHit(p, q, W[tri[1]], W[tri[2]], W[tri[3]])
                    if at and at * len < best then
                        best, hitPiece, hit = at * len, j, t
                    end
                    return false
                end)
            end
        end
        if moveBudget <= 0 then
            return nil, 0, 0
        end
        local targets: { number } = {}
        for j = 1, k do
            local t = top(j)
            if t ~= g and into(t) then
                table.insert(targets, j)
            end
        end
        local sweep = dir * limit
        for _, i in members[g] do
            local a = pieces[roots[i]]
            local lo, hi = a.mn:Min(a.mn + sweep), a.mx:Max(a.mx + sweep)
            for _, j in targets do
                local b = pieces[roots[j]]
                if lo.X <= b.mx.X and b.mn.X <= hi.X and lo.Y <= b.mx.Y and b.mn.Y <= hi.Y and lo.Z <= b.mx.Z and b.mn.Z <= hi.Z then
                    cast(a, b, dir, j, top(j))
                    cast(b, a, -dir, j, top(j))
                end
            end
        end
        if best < limit then
            return best, hitPiece, hit
        end
        return nil, 0, 0
    end
    -- moveFor once per group, for one kind of holder, plus the move `carry`
    -- gives the holder (nil when it stays), so a chain of floating pieces
    -- moves at once; `alone` keeps a carried group's own part of it. A group
    -- on the part's middle plane moves in that plane when it meets a holder
    -- that way, so it stays centered (and no lower than the ground). With
    -- `stop`, it doesn't move at all when it meets none that way (a sideways
    -- move would leave the other side apart), or when it rests on a part
    -- around it that floats itself (that part comes first): `why` says
    -- "outside" or "resting".
    local function cached(
        into: (number, number) -> boolean,
        carry: (number, (number) -> Vector3?) -> Vector3?,
        stop: boolean
    ): ((number) -> Vector3?, { [number]: Vector3 }, { [number]: string })
        local done: { [number]: Vector3 } = {}
        local none: { [number]: boolean } = {}
        local alone: { [number]: Vector3 } = {}
        local why: { [number]: string } = {}
        local function get(g: number): Vector3?
            if done[g] or none[g] then
                return done[g]
            end
            local function intoG(t: number): boolean
                return into(g, t)
            end
            local resting = false
            if stop then
                for _, i in members[g] or noPieces do
                    resting = resting or onFloating[i] == true
                end
            end
            local mv: Vector3?, h: number?, reason: string? = nil, nil, "resting"
            if not resting then
                mv, h = moveFor(g, intoG)
                reason = nil
            end
            if mv then
                local l = origin:VectorToObjectSpace(mv)
                if math.abs(l.X) > 0.005 and centered(g) then
                    local flat = origin:VectorToWorldSpace(Vector3.new(0, l.Y, l.Z))
                    local d: number?, j, t = nil, 0, 0
                    if flat.Magnitude > 1e-3 then
                        d, j, t = castFor(g, intoG, flat.Unit, 2 * mv.Magnitude)
                    end
                    if d then
                        local u = flat.Unit
                        local lo = boundsOf(g)
                        local v = u * (d + sinkAlong(members[g], { j }, u))
                        mv, h = Vector3.new(v.X, math.max(v.Y, lowest - lo.Y), v.Z), t
                    elseif stop then
                        mv, reason = nil, "outside"
                    end
                end
            end
            if mv and h then
                local hm = carry(h, get)
                if hm then
                    -- carried, but no lower than the ground (a tail hanging
                    -- from a body that comes down)
                    local total = mv + hm
                    total = Vector3.new(total.X, math.max(total.Y, lowest - boundsOf(g).Y), total.Z)
                    alone[g] = total - hm
                    mv = total
                end
            end
            if mv then
                done[g] = mv
            else
                none[g] = true
                if reason then
                    why[g] = reason
                end
            end
            return mv
        end
        return get, alone, why
    end
    local function vec(v: Vector3): string
        local s = if inPart then origin:VectorToObjectSpace(v) else v
        local function r(x: number): number
            return if math.abs(x) < 0.005 then 0 else x
        end
        return string.format("[%.2f, %.2f, %.2f]", r(s.X), r(s.Y), r(s.Z))
    end
    -- Bounds of pieces (indices into roots) as the note gives them.
    local function shownBounds(list: { number }): (Vector3, Vector3)
        local lo, hi = Vector3.one * math.huge, -Vector3.one * math.huge
        for _, i in list do
            local pc = pieces[roots[i]]
            if inPart then
                for _, v in pc.verts do
                    lo, hi = lo:Min(m.P[v]), hi:Max(m.P[v])
                end
            else
                lo, hi = lo:Min(pc.mn), hi:Max(pc.mx)
            end
        end
        return lo, hi
    end
    local named = if inPart then "centers in the part's frame" else "world centers"
    local groundTris, ownTris, partsHold = 0, 0, false
    for g, n in tris do
        if stray[g] then
            groundTris += n
        end
        if members[g] then
            ownTris += n
        elseif grounded[g] then
            partsHold = true
        end
    end
    -- the main body floats while what stands on the ground stands apart from
    -- it: pieces of the part, or the parts around it (when it is most of the
    -- part)
    local mainAbove = not grounded[main]
        and (groundTris > 0 or (partsHold and tris[main] > 0.5 * ownTris))
        and not restsOnFloating(main)
    -- the move of a main body that floats, onto what stands on the ground
    local mainMove: Vector3? = nil
    -- into a group that outranks it (which moves too, unless it is grounded
    -- or the main body of such a note)
    local intoHolder, carried, whyNot = cached(function(g: number, t: number): boolean
        return outranks(t, g)
    end, function(h: number, get: (number) -> Vector3?): Vector3?
        if grounded[h] or fixed[h] then
            return nil
        elseif mainAbove and h == main then
            return mainMove
        end
        return get(h)
    end, true)
    -- each group of touching pieces as its center and height range (and how
    -- many pieces it has), the biggest first, so the gap between it and what
    -- it should sit on shows, and the move that closes it
    local bySize: { number } = {}
    for i = 1, k do
        table.insert(bySize, i)
    end
    table.sort(bySize, function(x: number, y: number): boolean
        local nx, ny = #pieces[roots[x]].tris, #pieces[roots[y]].tris
        return if nx ~= ny then nx > ny else x < y
    end)
    -- The pieces `pick` takes, and up to 4 of their groups, with each one's
    -- move when `moveOf` is given (or why it has none, from `why`; `afterMain`
    -- when the main body moves first), whether any has a move, and whether
    -- every one rests on a part that floats.
    local function centers(pick: (number) -> boolean, moveOf: ((number) -> Vector3?)?, why: { [number]: string }?, afterMain: boolean?): (number, string, boolean, boolean)
        local where: { string } = {}
        local listed: { [string]: boolean } = {}
        local taken: { [number]: boolean } = {}
        local count, more, moved, allResting = 0, false, false, moveOf ~= nil
        for _, i in bySize do
            local g = top(i)
            if pick(i) and not pieces[roots[i]].anchor then
                count += 1
                if not taken[g] then
                    taken[g] = true
                    local list = members[g]
                    local lo, hi = shownBounds(list)
                    local c = (lo + hi) / 2
                    local entry = string.format("[%.1f, %.1f, %.1f] y %.1f to %.1f", c.X, c.Y, c.Z, lo.Y, hi.Y)
                        .. (if #list > 1 then ` ({#list} pieces)` else "")
                    if not listed[entry] then
                        -- a piece made twice in one place is listed once
                        listed[entry] = true
                        if #where < 4 then
                            if moveOf then
                                local mv = moveOf(g)
                                local reason = if why then why[g] else nil
                                allResting = allResting and not mv and reason == "resting"
                                if mv then
                                    moved = true
                                    entry ..= " move " .. vec(mv)
                                elseif reason == "outside" and afterMain then
                                    entry ..= " (no move yet: run again after the main body moves)"
                                elseif reason == "outside" then
                                    entry ..= " (no move: what can hold it stands only to its sides, off its middle plane; move them in the code until they meet)"
                                elseif reason == "resting" then
                                    entry ..= " (no move: it rests on another part that floats itself; fix that part first, then run this one again)"
                                else
                                    entry ..= " (no move found: in the code, sink it 15% into what should hold it)"
                                end
                            end
                            table.insert(where, entry)
                        else
                            more = true
                        end
                    end
                end
            end
        end
        return count, table.concat(where, "; ") .. (if more then "; ..." else ""), moved, allResting
    end
    -- every group `pick` takes, the biggest first, with its move (and its
    -- own part of it, from `alone`; `isMain` for the main body's move), into
    -- `plan`
    local function planMoves(pick: (number) -> boolean, moveOf: (number) -> Vector3?, alone: { [number]: Vector3 }?, isMain: boolean?)
        if not plan then
            return
        end
        local taken: { [number]: boolean } = {}
        for _, i in bySize do
            local g = top(i)
            if not taken[g] and members[g] and pick(g) then
                taken[g] = true
                local mv = moveOf(g)
                if mv then
                    local verts: { number } = {}
                    for _, j in members[g] do
                        local own = pieces[roots[j]].verts
                        table.move(own, 1, #own, #verts + 1, verts)
                    end
                    table.insert(plan, { verts = verts, by = mv, own = if alone then alone[g] else nil, main = isMain })
                end
            end
        end
    end
    local function again(moved: boolean, resting: boolean?): string
        if resting then
            return "Edit the part it rests on first (its whole code, with a settle op), then run this one again: you are not done while a piece floats"
        elseif not moved then
            return "Change them in the code, then run again: you are not done while a piece floats"
        elseif opts and opts.settled then
            return "The settle op could not move these: move them by hand, then run again: you are not done while a piece floats"
        end
        return "Then run again: you are not done while a piece floats (a {op: \"settle\"} after your other ops makes these moves for you)"
    end
    if mainAbove then
        -- what stands on the ground (pieces of the part, or the parts around
        -- it) stands apart from the main body: it floats beside or above
        -- them, and comes to them (what stands stays)
        local lo = boundsOf(main)
        local slo, shi = shownBounds(members[main])
        local c = (slo + shi) / 2
        local function isGrounded(t: number): boolean
            return grounded[t] == true
        end
        local downOf = cached(function(_g: number, t: number): boolean
            return isGrounded(t)
        end, function(_h: number, _get: (number) -> Vector3?): Vector3?
            return nil
        end, false)
        local down = downOf(main)
        local drop, landing = nil, 0
        if down then
            drop, landing = castFor(main, isGrounded, Vector3.new(0, -1, 0), math.max(2 * down.Magnitude, lo.Y - lowest + 1))
        end
        local n, low = centers(function(i: number): boolean
            return stray[top(i)] == true
        end, nil)
        local head = string.format(
            "the main body (the biggest group of touching pieces: center [%.1f, %.1f, %.1f], y %.1f to %.1f) floats: ",
            c.X,
            c.Y,
            c.Z,
            slo.Y,
            shi.Y
        ) .. (if n > 0
            then string.format("the part's lowest point is on %d other piece(s) that touch nothing of it (%s %s). ", n, named, low)
            else "it touches nothing that holds it up; what stands on the ground is in the parts around it. ")
        local them = if n > 0 then "them" else "what stands below it"
        local note
        if drop then
            -- it stands over them (a body over its legs): it comes straight
            -- down, but no lower than the ground (a tail hanging below it
            -- stops it); when that stops it before it meets them, it stays
            local sink = sinkAlong(members[main], { landing }, Vector3.new(0, 1, 0))
            local fall, room = drop + sink, lo.Y - lowest
            -- (stopped within 0.05 of them, it touches them)
            if fall <= room or room >= drop - 0.05 then
                fall = math.min(fall, room)
                mainMove = Vector3.new(0, -fall, 0)
                note = `{head}Move the main body by {vec(mainMove :: Vector3)} (straight down onto {them}, sunk `
                    .. (if fall < drop + sink then "less than 15%: its own lowest piece reaches the ground)" else "15%)")
            else
                note = string.format(
                    "%sIt would have to come down %.2f studs to meet %s, but its own lowest piece reaches the ground %.2f studs down: make them meet in the code (what it stands on %.2f studs taller, which reaches 15%% into it; or its lowest piece raised %.2f studs when that piece hangs below the rest, like a tail, and a settle op then brings it down onto %s, sunk 15%%)",
                    head,
                    drop,
                    them,
                    room,
                    math.ceil((drop + sink) * 100) / 100,
                    math.ceil((drop + sink - room) * 100) / 100,
                    them
                )
            end
        elseif down and (centered(main) or heldBothSides()) and math.abs(origin:VectorToObjectSpace(down).X) > 0.005 then
            -- on the middle plane with nothing of them straight below it (legs
            -- outside its width): a sideways move would leave the other side's
            -- apart, so it stays
            note = head
                .. (if n > 0
                    then "Nothing of them lies straight below it: they stand outside it."
                    else "Nothing that stands on the ground lies straight below it: it stands outside it (legs outside its width).")
                .. " Move them in under it (or widen it) until they reach into it"
        elseif down then
            -- beside them (legs beside it, a tail behind it): onto the nearest
            mainMove = down
            note = `{head}Move the main body by {vec(down)} (onto the nearest of {them}, sunk 15%)`
        else
            note = `{head}Move the main body onto what it should stand on, sunk 15%`
        end
        local by = mainMove
        if by then
            planMoves(function(g: number): boolean
                return g == main
            end, function(_g: number): Vector3?
                return by
            end, nil, true)
        end
        local function floatsToo(g: number): boolean
            return g ~= main and not grounded[g]
        end
        planMoves(floatsToo, intoHolder, carried)
        local more, rest, movedToo = centers(function(i: number): boolean
            return floatsToo(top(i))
        end, intoHolder, whyNot, mainMove ~= nil)
        if more > 0 then
            note ..= `. {more} other piece(s) float too ({named} {rest}): move each by the vector after it`
                .. (if mainMove then " (these expect the main body to move as above)" else "")
        end
        return `{note}. {again(mainMove ~= nil or movedToo)}`
    end
    local count, where, moved, resting = centers(function(i: number): boolean
        return not grounded[top(i)]
    end, intoHolder, whyNot)
    if count == 0 then
        return nil
    end
    planMoves(function(g: number): boolean
        return not grounded[g]
    end, intoHolder, carried)
    local how = if moved
        then "Move each by the vector after it: that sinks it 15% into the nearest piece that can hold it (pieces with the same vector move together). "
        else ""
    return `{count} piece(s) float: they touch nothing that reaches the part's bottom ({named} {where}). {how}{again(moved, resting)}`
end

-- Edit operations. Each gets (mesh, op params, ctx) and returns (info, error).
local MESH_OPS: { [string]: (KMesh, any, any) -> (any, string?) } = {}

MESH_OPS.add = function(m, o, ctx)
    if o.from ~= nil then
        local count = 0
        for _, p in listOf(o.from) do
            local inst = resolvePath(p)
            if not inst or inst == game then
                return nil, "not found: " .. tostring(p)
            end
            for _, part in instanceParts(inst :: Instance, ctx.warnings) do
                local sub, err = partMesh(part, ctx.origin, ctx.warnings)
                if not sub then
                    table.insert(ctx.warnings, `{pathOf(part)}: {err}`)
                else
                    MeshKit.append(m, sub)
                    count += 1
                end
            end
        end
        return { parts = count }, nil
    end
    local opts = primOpts(o)
    -- span: the shape's Y axis runs from one point to the other, its X stays level
    local frame: CFrame? = nil
    if o.span ~= nil then
        local a = if type(o.span) == "table" then pointOf(ctx, o.span[1]) else nil
        local b = if type(o.span) == "table" then pointOf(ctx, o.span[2]) else nil
        if not a or not b or (b - a).Magnitude < 1e-4 then
            return nil, "span needs two different points: [[x,y,z], [x,y,z]]"
        end
        if o.position ~= nil or o.rotation ~= nil then
            return nil, "span sets the piece's position and rotation: leave out position and rotation"
        end
        local R = if ctx.world then (ctx.origin :: CFrame).Rotation else CFrame.identity
        local s = opts.size or Vector3.one
        opts.size = Vector3.new(s.X, (b - a).Magnitude, s.Z)
        frame = spanFrame(a, b, R:VectorToObjectSpace(Vector3.yAxis), R:VectorToObjectSpace(Vector3.xAxis))
    end
    local prim, err = MeshKit.primitive(o.shape or "box", opts)
    if not prim then
        return nil, err
    end
    -- uncolored additions to a colored mesh take its base color: the seed color
    -- (see paintsColors), else its most common color
    local color = if o.color ~= nil then toColor3(o.color) else nil
    if not color and m.C then
        color = ctx.baseColor
        if not color then
            local counts: { [string]: number } = {}
            local best = 0
            for _, cc in m.C :: { { Color3 } } do
                for _, c in cc do
                    local key = c:ToHex()
                    counts[key] = (counts[key] or 0) + 1
                    if counts[key] > best then
                        color, best = c, counts[key]
                    end
                end
            end
        end
    end
    if color then
        MeshKit.paintFaces(prim, MeshKit.selectFaces(prim, nil), color)
    end
    if frame then
        local f = frame :: CFrame
        MeshKit.append(m, prim, function(p)
            return f:PointToWorldSpace(p)
        end)
        return { faces = #prim.F }, nil
    end
    local pos = pointOf(ctx, o.position) or Vector3.zero
    local rot = vecOf(o.rotation)
    if ctx.world then
        -- size and rotation along world axes, whatever the part's rotation
        rot = meshOrientation(ctx, rot or Vector3.zero, false)
    end
    MeshKit.append(m, prim, function(p)
        return pos + (if rot then MeshKit.orient(p, rot) else p)
    end)
    return { faces = #prim.F }, nil
end

for _, name in { "move", "rotate", "scale", "twist", "taper", "bend", "noise", "jitter", "inflate", "spherify", "smooth", "flatten", "wave" } do
    MESH_OPS[name] = function(m, o, ctx)
        local where, werr = whereOf(ctx, o.where)
        if werr then
            return nil, werr
        end
        local params = table.clone(o)
        params.offset = dirOf(ctx, o.offset)
        params.about = pointOf(ctx, o.about)
        params.rotation = vecOf(o.rotation)
        if name == "scale" then
            params.factor = vecOf(o.factor or 1)
        end
        if ctx.world then
            local R = (ctx.origin :: CFrame).Rotation
            if params.rotation then
                params.rotation = meshOrientation(ctx, params.rotation, true)
            end
            if name == "scale" then
                params.basis = R
            elseif name == "noise" then
                params.frame = ctx.origin
            elseif name == "wave" then
                -- the phase of the world position, so neighboring parts line up
                local wa = MeshKit.axis(o.along or "x") or Vector3.xAxis
                params.phase = (o.phase or 0) + 360 * (ctx.origin :: CFrame).Position:Dot(wa) / math.max(o.wavelength or 4, 1e-3)
            end
            params.axis = axisOf(ctx, o.axis, "y")
            if name == "bend" then -- the kit's default direction, picked in world axes
                local wax = MeshKit.axis(o.axis or "y") or Vector3.yAxis
                params.toward = axisOf(ctx, o.toward or (if wax.X ~= 0 then "y" else "x"), "x")
            end
            params.along = if o.along ~= nil or name == "wave" then axisOf(ctx, o.along, "x") else nil
            if name == "flatten" and type(o.value) == "number" then
                -- a world height -> a height along the mesh-space axis
                local ax = MeshKit.axis(o.axis or "y") or Vector3.yAxis
                params.value = o.value - (ctx.origin :: CFrame).Position:Dot(ax)
            end
        end
        local w = MeshKit.selectVerts(m, where)
        local err = MeshKit.deform(m, name, params, w)
        if err then
            return nil, err
        end
        local n = 0
        for _ in w do
            n += 1
        end
        return { vertices = n }, nil
    end
end

MESH_OPS.stroke = function(m, o, ctx)
    local points: { Vector3 } = {}
    for _, p in listOf(o.points) do
        local v = pointOf(ctx, p)
        if not v then
            return nil, "stroke points must be [x,y,z] positions"
        end
        table.insert(points, v)
    end
    local params = table.clone(o)
    params.points = points
    params.offset = dirOf(ctx, o.offset)
    params.normal = dirOf(ctx, o.normal)
    local n, err = MeshKit.stroke(m, params)
    if err then
        return nil, err
    end
    return { vertices = n }, nil
end

MESH_OPS.subdivide = function(m, o)
    local err = MeshKit.subdivide(m, math.clamp(math.round(numOf(o.levels, 1) :: number), 1, 4), o.smooth ~= false, numOf(o.crease_angle))
    return nil, err
end

local function facesFor(m: KMesh, o: any, ctx: any): (FaceSet?, number, string?)
    local where, err = whereOf(ctx, o.where)
    if err then
        return nil, 0, err
    end
    local sel = MeshKit.selectFaces(m, where)
    local n = 0
    for _ in sel do
        n += 1
    end
    return sel, n, nil
end

MESH_OPS.extrude = function(m, o, ctx)
    local sel, n, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    if n == 0 then
        return nil, "extrude: `where` selected no faces"
    end
    local along = if type(o.along) == "table" then dirOf(ctx, o.along) else o.along
    local _, xerr = MeshKit.extrude(m, sel, numOf(o.distance, 1) :: number, o.individual == true, along)
    return { faces = n }, xerr
end

MESH_OPS.inset = function(m, o, ctx)
    local sel, n, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    if n == 0 then
        return nil, "inset: `where` selected no faces"
    end
    MeshKit.inset(m, sel, numOf(o.amount, 0.2) :: number, numOf(o.depth))
    return { faces = n }, nil
end

MESH_OPS.flip = function(m, o, ctx)
    local sel, n, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    MeshKit.flip(m, sel)
    return { faces = n }, nil
end

MESH_OPS.delete = function(m, o, ctx)
    if o.where == nil then
        return nil, "delete needs `where` (it removes the selected faces)"
    end
    local sel, n, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    MeshKit.filterFaces(m, function(i)
        return not sel[i]
    end)
    MeshKit.compact(m)
    return { faces = n }, nil
end

MESH_OPS.triangulate = function(m, o, ctx)
    local sel = nil
    if o.where ~= nil then
        local s, _, err = facesFor(m, o, ctx)
        if not s then
            return nil, err
        end
        sel = s
    end
    MeshKit.triangulate(m, sel)
    return nil, nil
end

MESH_OPS.quadify = function(m, o)
    return { quads = MeshKit.quadify(m, numOf(o.angle)) }, nil
end

MESH_OPS.mirror = function(m, o)
    return nil, MeshKit.mirror(m, o.axis, o.side, o.cut ~= false, numOf(o.tolerance))
end

MESH_OPS.solidify = function(m, o)
    return nil, MeshKit.solidify(m, numOf(o.thickness, 0.2) :: number)
end

MESH_OPS.weld = function(m, o)
    return { merged = MeshKit.weld(m, numOf(o.distance, 0.001) :: number) }, nil
end

MESH_OPS.clean = function(m)
    return { removed = MeshKit.clean(m) }, nil
end

MESH_OPS.paint = function(m, o, ctx)
    local color = toColor3(o.color)
    if not color then
        return nil, "paint needs a color"
    end
    if o.mode == "verts" or o.mode == "vertices" then
        local where, err = whereOf(ctx, o.where)
        if err then
            return nil, err
        end
        return { corners = MeshKit.paintVerts(m, MeshKit.selectVerts(m, where), color) }, nil
    end
    local sel, _, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    return { faces = MeshKit.paintFaces(m, sel, color) }, nil
end

MESH_OPS.gradient = function(m, o, ctx)
    local stops: { { any } } = {}
    local list = listOf(o.stops)
    for i, s in list do
        local t, c
        if type(s) == "table" and #s == 2 and type(s[1]) == "number" then
            t, c = s[1], toColor3(s[2])
        else
            t, c = if #list > 1 then (i - 1) / (#list - 1) else 0, toColor3(s)
        end
        if not c then
            return nil, "gradient stops are colors or [t, color] pairs"
        end
        table.insert(stops, { t, c })
    end
    if #stops == 0 then
        return nil, "gradient needs stops"
    end
    local where, err = whereOf(ctx, o.where)
    if err then
        return nil, err
    end
    local lo, hi = numOf(o.from), numOf(o.to)
    if ctx.world then
        local shift = (ctx.origin :: CFrame).Position:Dot(MeshKit.axis(o.axis or "y") or Vector3.yAxis)
        lo = if lo then lo - shift else nil
        hi = if hi then hi - shift else nil
    end
    MeshKit.gradient(m, MeshKit.selectVerts(m, where), axisOf(ctx, o.axis, "y"), stops, lo, hi)
    return nil, nil
end

MESH_OPS.color_noise = function(m, o, ctx)
    local sel = nil
    if o.where ~= nil then
        local s, _, err = facesFor(m, o, ctx)
        if not s then
            return nil, err
        end
        sel = s
    end
    MeshKit.colorNoise(m, numOf(o.amount, 0.15) :: number, numOf(o.scale), numOf(o.seed), sel, if ctx.world then ctx.origin else nil)
    return nil, nil
end

MESH_OPS.cavity = function(m, o)
    MeshKit.cavity(m, numOf(o.strength, 0.5) :: number, numOf(o.blur))
    return nil, nil
end

MESH_OPS.uv = function(m, o)
    return nil, MeshKit.uvProject(m, o.mode or "box", numOf(o.scale), o.axis)
end

MESH_OPS.shade = function(m, o)
    local s = o.smooth
    if s == "flat" or s == false then
        m.smooth = 0
    elseif s == "smooth" or s == true then
        m.smooth = 180
    elseif type(s) == "number" then
        m.smooth = math.clamp(s, 0, 180)
    else
        return nil, "shade needs smooth: \"flat\", \"smooth\" or an angle in degrees"
    end
    return nil, nil
end

-- Moves the mesh origin (the part's pivot) without moving the geometry.
MESH_OPS.origin = function(m, o, ctx)
    local lo, hi = MeshKit.bounds(m)
    local mid = (lo + hi) / 2
    local target: Vector3?
    if o.to == "center" or o.to == nil then
        target = mid
    elseif o.to == "bottom" then
        target = Vector3.new(mid.X, lo.Y, mid.Z)
    elseif o.to == "top" then
        target = Vector3.new(mid.X, hi.Y, mid.Z)
    else
        target = pointOf(ctx, o.to)
    end
    if not target then
        return nil, "origin.to must be center, bottom, top or a point [x,y,z]"
    end
    local shift = target :: Vector3
    for i, p in m.P do
        m.P[i] = p - shift
    end
    ctx.origin = (ctx.origin :: CFrame) * CFrame.new(shift)
    return nil, nil
end

-- Moves each floating piece by the move the float check gives it: into the
-- nearest piece that can hold it, sunk 15% (a main body over what stands on
-- the ground comes straight down onto it). Then checks again, up to 3 rounds.
-- Reports what moved, in the frame the float warning uses: a piece that rides
-- on another that moves too gets its own part of the move as well.
MESH_OPS.settle = function(m, _o, ctx)
    local origin: CFrame = ctx.origin
    local inPart = ctx.partFrame ~= false
    local anchors = if ctx.anchorsFor then ctx.anchorsFor(m) else nil
    local function shown(v: Vector3): string
        local l = if inPart then origin:VectorToObjectSpace(v) else v
        local function r(x: number): number
            return if math.abs(x) < 0.005 then 0 else x
        end
        return string.format("[%.2f, %.2f, %.2f]", r(l.X), r(l.Y), r(l.Z))
    end
    local moved: { string } = {}
    local count = 0
    for _ = 1, 3 do
        local plan: { FloatMove } = {}
        floatingNote(m, origin, { inPart = inPart, plan = plan, anchors = anchors })
        if #plan == 0 then
            break
        end
        for _, s in plan do
            local by = origin:VectorToObjectSpace(s.by)
            local lo, hi = Vector3.one * math.huge, -Vector3.one * math.huge
            for _, v in s.verts do
                lo, hi = lo:Min(m.P[v]), hi:Max(m.P[v])
                m.P[v] += by
            end
            count += 1
            if #moved < 8 then
                local c = if inPart then (lo + hi) / 2 else origin * ((lo + hi) / 2)
                local entry = string.format("[%.1f, %.1f, %.1f] by %s", c.X, c.Y, c.Z, shown(s.by))
                if s.main then
                    entry ..= " (the main body)"
                elseif s.own then
                    entry ..= ` (its own move {shown(s.own)}, the rest with what holds it)`
                end
                table.insert(moved, entry)
            end
        end
    end
    return { moved = count, pieces = if #moved > 0 then moved else nil }, nil
end

-- Custom Luau: `mesh` (the kit mesh, edit it in place or return a new one),
-- `kit` (every generator and operation above) and plain Luau libraries.
MESH_OPS.run = function(m, o, ctx)
    if type(o.code) ~= "string" or o.code == "" then
        return nil, "run needs code"
    end
    local fn, cerr = loadstring(o.code, "MeshRun")
    if not fn then
        return nil, "compile error: " .. tostring(cerr)
    end
    local printed: { string } = {}
    local env = {
        mesh = m, kit = MeshKit, Vector3 = Vector3, Vector2 = Vector2, Color3 = Color3, CFrame = CFrame,
        math = math, table = table, string = string, buffer = buffer, ipairs = ipairs, pairs = pairs,
        next = next, select = select, type = type, typeof = typeof, tonumber = tonumber,
        tostring = tostring, error = error, assert = assert, pcall = pcall, unpack = table.unpack,
        print = function(...)
            local out = table.pack(...)
            for i = 1, out.n do
                out[i] = tostring(out[i])
            end
            table.insert(printed, table.concat(out :: any, "\t"))
        end,
    }
    setfenv(fn :: any, env)
    -- Colors that code creates start from the part's color, as ops seed them
    -- (see paintsColors): new color lists and padding use MeshKit.fill.
    -- A create whose later ops paint seeds the part color before the run
    -- (ctx.baseColor): kit builders given no color still take the part color.
    -- An edit of a colored mesh has neither: it takes the fill its create used.
    local seed = if m.C == nil then ctx.partColor else nil
    local base = seed or ctx.baseColor or ctx.fill
    local fill = MeshKit.fill
    MeshKit.fill = base or fill
    -- An error raised inside a kit function names a plugin line: add the line
    -- of the user's code that called it.
    local ok, res = xpcall(fn :: any, function(e: any): string
        local msg = tostring(e)
        if not string.find(msg, "MeshRun", 1, true) then
            local line = string.match(debug.traceback(), 'MeshRun"%]:(%d+)')
            if line then
                msg ..= ` (called from line {line} of your code)`
            end
        end
        return msg
    end)
    MeshKit.fill = fill
    if not ok then
        return nil, "run failed: " .. tostring(res)
    end
    if type(res) == "table" and type(res.P) == "table" and type(res.F) == "table" then
        m.P, m.F, m.C, m.UV = res.P, res.F, res.C, res.UV
        m.smooth = if type(res.smooth) == "number" then res.smooth else m.smooth
    end
    if seed and m.C ~= nil then
        ctx.baseColor = ctx.baseColor or seed
    end
    if #m.P > 0 and typeof(m.P[1]) ~= "Vector3" then
        return nil, "run left mesh.P with values that aren't Vector3s"
    end
    for i, p in m.P do
        if p.X ~= p.X or p.Y ~= p.Y or p.Z ~= p.Z or math.abs(p.X) == math.huge or math.abs(p.Y) == math.huge or math.abs(p.Z) == math.huge then
            return nil, `run left mesh.P[{i}] = ({p.X}, {p.Y}, {p.Z}), which isn't a finite point (a division by zero?)`
        end
    end
    local nP = #m.P
    for i, f in m.F do
        if type(f) ~= "table" or #f < 3 or #f > 4 then
            return nil, `run left mesh.F[{i}] that isn't a list of 3 or 4 vertex indices`
        end
        for _, v in f do
            if type(v) ~= "number" or v < 1 or v > nP or v % 1 ~= 0 then
                return nil, `run left mesh.F[{i}] pointing at vertex {v}, but mesh.P has {nP}`
            end
        end
    end
    -- Colors and UVs are per face corner: they must follow F (short lists are padded).
    for _, key in { "C", "UV" } do
        local list = (m :: any)[key]
        if list ~= nil then
            local bad = type(list) ~= "table" or #list > #m.F
            for i, entry in (if bad then {} else list) do
                if type(entry) ~= "table" or #entry ~= #m.F[i] then
                    bad = true
                    break
                end
            end
            if bad then
                return nil, `run left mesh.{key} out of step with mesh.F (one list per face, one entry per corner); use kit.addFace / kit.filterFaces, or set mesh.{key} = nil`
            end
            if key == "C" then
                MeshKit.ensureColors(m, base)
            else
                MeshKit.ensureUV(m)
            end
        end
    end
    return if #printed > 0 then { output = table.concat(printed, "\n") } else nil, nil
end

-- Runs `ops` in order on `m`; stops at the first failure. Returns per-op info.
local function applyMeshOps(m: KMesh, ops: any, ctx: any): ({ any }, string?)
    local report: { any } = {}
    for i, o in listOf(ops) do
        if type(o) ~= "table" or type(o.op) ~= "string" then
            return report, `ops[{i}]: each op is an object with an "op" name`
        end
        local fn = MESH_OPS[o.op]
        if not fn then
            local names = {}
            for k in MESH_OPS do
                table.insert(names, k)
            end
            table.sort(names)
            return report, `ops[{i}]: unknown op "{o.op}" ({table.concat(names, ", ")})`
        end
        local ok, info, err = pcall(fn, m, o, ctx)
        if not ok then
            return report, `ops[{i}] {o.op} failed: {info}`
        end
        if err then
            return report, `ops[{i}] {o.op}: {err}`
        end
        local tris = MeshKit.triCount(m)
        if tris > MeshKit.MAX_TRIS or #m.P > MeshKit.MAX_VERTS then
            return report, `ops[{i}] {o.op} made {tris} triangles and {#m.P} vertices (limits: {MeshKit.MAX_TRIS} triangles, {MeshKit.MAX_VERTS} vertices)`
        end
        if info ~= nil then
            info.op = o.op
            table.insert(report, info)
        end
        if i % 4 == 0 then
            task.wait() -- keep Studio responsive through long op lists
        end
    end
    return report, nil
end

-- Quads first (stable): baking keeps the engine's face order, which lists
-- quads before triangles, so McpMeshFaces can rebuild the quads later.
local function quadsFirst(m: KMesh)
    local order: { number } = {}
    for i, f in m.F do
        if #f == 4 then
            table.insert(order, i)
        end
    end
    if #order == 0 or #order == #m.F then
        return
    end
    for i, f in m.F do
        if #f ~= 4 then
            table.insert(order, i)
        end
    end
    local F, C, U = table.create(#order), if m.C then table.create(#order) else nil, if m.UV then table.create(#order) else nil
    local mc, mu = m.C, m.UV
    for k, i in order do
        F[k] = m.F[i]
        if C and mc then
            C[k] = mc[i]
        end
        if U and mu then
            U[k] = mu[i]
        end
    end
    m.F, m.C, m.UV = F, C, U
end

local quadsSupported: boolean? = nil

-- Kit mesh -> EditableMesh, positions relative to `center`. Normals are auto
-- normals shared within each smoothing group; colors and UVs are per corner.
local function toEditable(m: KMesh, center: Vector3): (any, string?)
    local em: any = AssetService:CreateEditableMesh()
    if not em then
        return nil, "CreateEditableMesh returned nothing (Studio's EditableMesh memory budget may be used up)"
    end
    local MA = Enum.MeshAttribute
    local P = table.create(#m.P)
    for i, p in m.P do
        P[i] = p - center
    end
    local vids = em:BatchAdd(MA.Vertex, P)
    local faces = m.F
    if quadsSupported == nil and MeshKit.quadCount(m) > 0 then
        local probe = AssetService:CreateEditableMesh()
        local a, b, c, d = probe:AddVertex(Vector3.zero), probe:AddVertex(Vector3.xAxis), probe:AddVertex(Vector3.new(1, 1, 0)), probe:AddVertex(Vector3.yAxis)
        quadsSupported = pcall(function()
            probe:AddFace({ a, b, c, d })
        end)
        probe:Destroy()
    end
    local src = m
    if quadsSupported == false and MeshKit.quadCount(m) > 0 then
        src = MeshKit.copy(m)
        MeshKit.triangulate(src, nil)
        faces = src.F
    end
    local ids = table.create(#faces)
    for i, f in faces do
        local t = table.create(#f, 0)
        for k, v in f do
            t[k] = vids[v]
        end
        ids[i] = t
    end
    local fids = em:BatchAdd(MA.Face, ids)
    -- Smoothing groups -> one auto normal each.
    local groups, count = MeshKit.normalGroups(src)
    local nids = table.create(count, 0)
    for i = 1, count do
        nids[i] = em:AddNormal()
    end
    local per = table.create(#faces)
    for i, g in groups do
        local t = table.create(#g, 0)
        for k, gi in g do
            t[k] = nids[gi]
        end
        per[i] = t
    end
    em:BatchSetFaceAttributes(fids, per)
    local sc, su = src.C, src.UV
    if sc then
        local keys: { [string]: number } = {}
        local list: { Color3 } = {}
        local refs = table.create(#faces)
        for i, cc in sc do
            local t = table.create(#cc, 0)
            for k, c in cc do
                local key = c:ToHex()
                local idx = keys[key]
                if not idx then
                    table.insert(list, c)
                    idx = #list
                    keys[key] = idx
                end
                t[k] = idx
            end
            refs[i] = t
        end
        local cids = em:BatchAdd(MA.Color, list, table.create(#list, 1))
        for _, t in refs do
            for k, idx in t do
                t[k] = cids[idx]
            end
        end
        em:BatchSetFaceAttributes(fids, refs)
    end
    if su then
        local keys: { [string]: number } = {}
        local list: { Vector2 } = {}
        local refs = table.create(#faces)
        for i, uu in su do
            local t = table.create(#uu, 0)
            for k, uv in uu do
                local key = string.format("%.5f,%.5f", uv.X, uv.Y)
                local idx = keys[key]
                if not idx then
                    table.insert(list, uv)
                    idx = #list
                    keys[key] = idx
                end
                t[k] = idx
            end
            refs[i] = t
        end
        local uids = em:BatchAdd(MA.UV, list)
        for _, t in refs do
            for k, idx in t do
                t[k] = uids[idx]
            end
        end
        em:BatchSetFaceAttributes(fids, refs)
    end
    em:RemoveUnused()
    return em, nil
end

local FIDELITY: { [string]: Enum.CollisionFidelity } = {
    box = Enum.CollisionFidelity.Box,
    hull = Enum.CollisionFidelity.Hull,
    default = Enum.CollisionFidelity.Default,
    precise = Enum.CollisionFidelity.PreciseConvexDecomposition,
}

-- The collision and render fidelity of a bake: `collision` when given, else
-- what the part already has (restore and edit keep the user's setting).
local function fidelityOf(part: MeshPart?, collision: any): (Enum.CollisionFidelity, Enum.RenderFidelity)
    local chosen = if collision ~= nil then FIDELITY[string.lower(tostring(collision))] else nil
    local default = if part then part.CollisionFidelity else Enum.CollisionFidelity.Default
    return chosen or default, if part then part.RenderFidelity else Enum.RenderFidelity.Precise
end

-- What gets shown: a cleaned copy of `m` (the editable source keeps its
-- zero-area faces for later ops), checked against the limits, quads first.
local function shownOf(m: KMesh): (KMesh?, string?)
    local shown = MeshKit.copy(m)
    MeshKit.clean(shown)
    if #shown.F == 0 then
        return nil, "the mesh has no faces left"
    end
    local tris = MeshKit.triCount(shown)
    if tris > MeshKit.MAX_TRIS or #shown.P > MeshKit.MAX_VERTS then
        return nil, `the mesh has {tris} triangles and {#shown.P} vertices (limits: {MeshKit.MAX_TRIS} and {MeshKit.MAX_VERTS}); split it into several parts`
    end
    local lo, hi = MeshKit.bounds(shown)
    local ext = hi - lo
    if math.max(ext.X, ext.Y, ext.Z) > 2048 then
        return nil, string.format("the mesh is %.0f x %.0f x %.0f studs; a part is at most 2048 studs on each axis, so scale it down or split it", ext.X, ext.Y, ext.Z)
    end
    quadsFirst(shown)
    return shown, nil
end

-- Everything of a bake that doesn't change the place: the shown mesh as a new
-- MeshPart from DataModel content, with its size, center and face kinds.
local function prepareBake(m: KMesh, fidelity: Enum.CollisionFidelity, render: Enum.RenderFidelity): (any, string?)
    local shown, serr = shownOf(m)
    if not shown then
        return nil, serr
    end
    local lo, hi = MeshKit.bounds(shown)
    local center = (lo + hi) / 2
    local ok, em, err = pcall(toEditable, shown, center)
    if not ok or not em then
        return nil, "couldn't build the EditableMesh: " .. tostring(if ok then err else em)
    end
    local okD, result, content = pcall(function()
        return AssetService:CreateDataModelContentAsync(Content.fromObject(em))
    end)
    em:Destroy()
    if not okD or result ~= Enum.CreateContentResult.Success or not content then
        return nil, "CreateDataModelContentAsync failed: " .. tostring(result)
    end
    local okP, fresh = pcall(function()
        return AssetService:CreateMeshPartAsync(content, { CollisionFidelity = fidelity, RenderFidelity = render })
    end)
    if not okP or typeof(fresh) ~= "Instance" then
        return nil, "CreateMeshPartAsync failed: " .. tostring(fresh)
    end
    return { fresh = fresh, size = (hi - lo):Max(Vector3.one * 0.001), center = center, faces = MeshKit.faceKinds(shown) }, nil
end

-- The joints and weld constraints holding `part`.
local function jointsOf(part: BasePart): { Instance }
    local joints: { Instance } = part:GetJoints()
    if not part:IsDescendantOf(workspace) then
        -- GetJoints finds nothing outside Workspace (a Tool in StarterPack, a
        -- template in storage): search the part's top-level container
        local scope: Instance = part
        while scope.Parent and scope.Parent ~= game and scope.Parent.Parent ~= game do
            scope = scope.Parent :: Instance
        end
        for _, d in scope:GetDescendants() do
            if (d:IsA("JointInstance") or d:IsA("WeldConstraint")) and ((d :: any).Part0 == part or (d :: any).Part1 == part)
                and not table.find(joints, d) then
                table.insert(joints, d)
            end
        end
    end
    return joints
end

-- The place side of a bake; runs inside a recording. When an existing part's
-- frame moves (its center follows the bounds), attachments, joints, welded
-- parts and a Tool grip keep their place in the world.
local function applyBake(part: MeshPart?, prep: any, m: KMesh, o: any): MeshPart
    local target: MeshPart = part or prep.fresh
    local cf = (o.origin :: CFrame) * CFrame.new(prep.center)
    local welds: { WeldConstraint } = {}
    if part then
        local rel = cf:Inverse() * part.CFrame -- old part space -> new part space
        if rel.Position.Magnitude > 1e-6 or rel.XVector:Dot(Vector3.xAxis) < 1 - 1e-9 or rel.YVector:Dot(Vector3.yAxis) < 1 - 1e-9 then
            for _, a in part:GetChildren() do
                if a:IsA("Attachment") then
                    a.CFrame = rel * a.CFrame
                end
            end
            for _, j in jointsOf(part) do
                if j:IsA("JointInstance") then
                    local ji = j :: JointInstance
                    if ji.Part0 == part then
                        ji.C0 = rel * ji.C0
                    end
                    if ji.Part1 == part then
                        ji.C1 = rel * ji.C1
                    end
                elseif j:IsA("WeldConstraint") and (j :: WeldConstraint).Enabled then
                    (j :: WeldConstraint).Enabled = false -- re-enabled below at the new offset
                    table.insert(welds, j :: WeldConstraint)
                end
            end
            local tool = part.Parent
            if part.Name == "Handle" and tool and tool:IsA("Tool") then
                (tool :: Tool).Grip = rel * (tool :: Tool).Grip
            end
        end
        part:ApplyMesh(prep.fresh)
    else
        target.Name = o.name or "Mesh"
        target.Anchored = true
    end
    target.Size = prep.size
    target.CFrame = cf
    for _, j in welds do
        j.Enabled = true
    end
    target.PivotOffset = CFrame.new(-prep.center)
    target:SetAttribute("McpMeshId", o.id)
    target:SetAttribute("McpMeshRev", o.rev)
    target:SetAttribute("McpMeshCenter", prep.center)
    target:SetAttribute("McpMeshSize", target.Size)
    target:SetAttribute("McpMeshFaces", prep.faces)
    target:SetAttribute("McpMeshSmooth", m.smooth)
    target:SetAttribute("McpMeshPublishedRev", nil) -- session content, not the published asset
    CollectionService:AddTag(target, MESH_TAG)
    writeSource(o.id, m, o.rev)
    if o.setup then
        o.setup(target)
    end
    if not part then
        target.Parent = o.parent
    end
    return target
end

-- Bakes `m` into a MeshPart (a new one when `part` is nil) as one undo step.
-- o: origin (CFrame of the mesh origin), id, rev, label, collision, setup
-- (called on the part inside the recording), and for new parts name, parent.
local function bakeMesh(part: MeshPart?, m: KMesh, o: any): (MeshPart?, string?)
    local fidelity, render = fidelityOf(part, o.collision)
    local prep, err = prepareBake(m, fidelity, render)
    if not prep then
        return nil, err
    end
    local target: MeshPart? = nil
    local okR, rerr = pcall(withRecording, o.label, function()
        target = applyBake(part, prep, m, o)
        return true
    end)
    if part or not okR then
        prep.fresh:Destroy()
    end
    if not okR or not target then
        return nil, tostring(rerr)
    end
    meshLive[o.id] = { m = m, rev = o.rev, part = target }
    return target, nil
end

-- Another live part carrying the same id (a Ctrl+D or clone copy).
local function idShared(part: Instance, id: string): boolean
    for _, other in CollectionService:GetTagged(MESH_TAG) do
        if other ~= part and other:GetAttribute("McpMeshId") == id and other:IsDescendantOf(game) then
            return true
        end
    end
    return false
end

-- The editable kit mesh behind a mesh-tool part (a copy), its id, and notes.
local function loadMesh(part: Instance): (KMesh?, string?, string?)
    if not part:IsA("MeshPart") then
        return nil, nil, `{pathOf(part)} is a {part.ClassName}, not a MeshPart made by the mesh tool (mesh create from=... converts parts)`
    end
    local id = part:GetAttribute("McpMeshId")
    if type(id) ~= "string" then
        return nil, nil, `{pathOf(part)} wasn't made by the mesh tool; convert it with mesh create from="{pathOf(part)}"`
    end
    local rev = part:GetAttribute("McpMeshRev")
    local entry = meshLive[id]
    if entry and entry.rev == rev then
        return MeshKit.copy(entry.m), id, nil
    end
    local m, srcRev, err = readSource(id)
    if m and srcRev == rev then
        return m, id, nil
    end
    -- The stored source doesn't match what the part shows: read the part itself.
    local c = part:GetAttribute("McpMeshCenter")
    if part.MeshContent.SourceType ~= Enum.ContentSourceType.None then
        local shown, serr = engineMesh(part.MeshContent, part:GetAttribute("McpMeshFaces"))
        if shown then
            local smooth = part:GetAttribute("McpMeshSmooth")
            shown.smooth = if type(smooth) == "number" then smooth else shown.smooth
            if typeof(c) == "Vector3" then
                for i, p in shown.P do
                    shown.P[i] = p + c
                end
            end
            return shown, id, "the stored source didn't match this part; reloaded the shown mesh (its quads and smoothing may be simplified)"
        end
        err = serr
    end
    if m then
        return m, id, `the part's revision ({rev}) differs from the stored source ({srcRev}); loaded the stored source`
    end
    return nil, id, `no editable source for {pathOf(part)} ({err})`
end

local function newMeshId(): string
    return (string.gsub(HttpService:GenerateGUID(false), "-", ""))
end

local function meshSummary(part: Instance, m: KMesh): any
    local s = MeshKit.stats(m)
    s.path = pathOf(part)
    s.rev = part:GetAttribute("McpMeshRev")
    return s
end

-- If the user resized the part in Studio, bake that scale into the mesh.
local function adoptResize(part: MeshPart, m: KMesh): boolean
    local stored = part:GetAttribute("McpMeshSize")
    if typeof(stored) ~= "Vector3" or (part.Size - stored).Magnitude < 1e-4 then
        return false
    end
    local c = part:GetAttribute("McpMeshCenter")
    local center = if typeof(c) == "Vector3" then c else Vector3.zero
    local s = Vector3.new(
        if stored.X > 1e-6 then part.Size.X / stored.X else 1,
        if stored.Y > 1e-6 then part.Size.Y / stored.Y else 1,
        if stored.Z > 1e-6 then part.Size.Z / stored.Z else 1
    )
    for i, p in m.P do
        m.P[i] = center + (p - center) * s
    end
    return true
end

-- The mesh origin is the part's pivot (bakes set it there).
local function originOf(part: BasePart): CFrame
    return part:GetPivot()
end

-- If the user moved the pivot in Studio (Edit Pivot), re-express the source
-- around it so the pivot stays the mesh origin. Call after adoptResize.
local function adoptPivot(part: MeshPart, m: KMesh): boolean
    local c = part:GetAttribute("McpMeshCenter")
    local center = if typeof(c) == "Vector3" then c else Vector3.zero
    local po = part.PivotOffset
    if (po.Position + center).Magnitude < 1e-4 and po.XVector:Dot(Vector3.xAxis) > 1 - 1e-6 and po.YVector:Dot(Vector3.yAxis) > 1 - 1e-6 then
        return false
    end
    -- source space = part.CFrame * CFrame.new(-center); pivot = part.CFrame * po
    local rel = po:Inverse() * CFrame.new(-center)
    for i, p in m.P do
        m.P[i] = rel * p
    end
    return true
end

-- True when `ops` write vertex colors. A mesh without colors on a default-grey
-- part is then seeded grey first, so the part can turn white (colors show as
-- painted) without the unpainted faces turning white too.
local function paintsColors(ops: any): boolean
    for _, o in listOf(ops) do
        if type(o) == "table" and (o.op == "paint" or o.op == "gradient" or o.op == "color_noise" or o.op == "cavity"
            or (o.op == "add" and (o.color ~= nil or o.from ~= nil))) then
            return true
        end
    end
    return false
end

-- Whether a mesh call's ops include one named `name`.
local function hasMeshOp(payload: any, name: string): boolean
    for _, o in listOf(payload.ops) do
        if type(o) == "table" and o.op == name then
            return true
        end
    end
    return false
end

-- Whether a mesh call's numbers are in the part's frame: local ops, or code
-- (a run op works in the part's frame whatever `space` says).
local function inPartFrame(payload: any): boolean
    return payload.space ~= "world" or hasMeshOp(payload, "run")
end

-- The other parts of a mesh's Model or Folder, each as a mesh in its frame:
-- the float check counts what touches one as held when that part is held up.
-- The ones in reach of the check (the mesh's bounds padded by a quarter of
-- its size, 1.5 to 8 studs; up to 60,000 triangles, nearest first) come
-- with their faces, up to 30 others as their box only, so the check sees
-- what holds those up. Leaves out the parts in `skip` (the part itself, the one it
-- replaces), parts of the same name (an older copy of it would hold
-- everything), and invisible parts (a HumanoidRootPart or hitbox around a
-- creature would hold all of it).
local function aroundParts(parent: Instance?, name: string?, skip: { Instance }, m: KMesh, origin: CFrame): { KMesh }?
    if not parent or parent == workspace or parent.Parent == game then
        return nil
    end
    local lo, hi = Vector3.one * math.huge, -Vector3.one * math.huge
    for _, p in m.P do
        local w = origin * p
        lo, hi = lo:Min(w), hi:Max(w)
    end
    if lo.X > hi.X then
        return nil
    end
    local ext = hi - lo
    local pad = Vector3.one * (math.clamp(0.25 * math.max(ext.X, ext.Y, ext.Z), 1.5, 8) + 0.5)
    lo -= pad
    hi += pad
    local found: { { part: BasePart, d: number, near: boolean } } = {}
    for _, other in parent:GetChildren() do
        if
            other:IsA("BasePart")
            and other.Name ~= name
            and other.Name ~= "HumanoidRootPart"
            and other.Transparency < 1
            and not table.find(skip, other)
        then
            local cf, half = other.CFrame, other.Size / 2
            local e = Vector3.new(
                math.abs(cf.XVector.X) * half.X + math.abs(cf.YVector.X) * half.Y + math.abs(cf.ZVector.X) * half.Z,
                math.abs(cf.XVector.Y) * half.X + math.abs(cf.YVector.Y) * half.Y + math.abs(cf.ZVector.Y) * half.Z,
                math.abs(cf.XVector.Z) * half.X + math.abs(cf.YVector.Z) * half.Y + math.abs(cf.ZVector.Z) * half.Z
            )
            local omn, omx = cf.Position - e, cf.Position + e
            local near = omn.X <= hi.X and lo.X <= omx.X and omn.Y <= hi.Y and lo.Y <= omx.Y and omn.Z <= hi.Z and lo.Z <= omx.Z
            table.insert(found, { part = other, d = (cf.Position - (lo + hi) / 2).Magnitude, near = near })
        end
    end
    table.sort(found, function(a: { part: BasePart, d: number, near: boolean }, b: { part: BasePart, d: number, near: boolean }): boolean
        return a.d < b.d
    end)
    local out: { KMesh } = {}
    local tris, boxes = 0, 0
    for _, entry in found do
        local sub: KMesh? = nil
        if entry.near and tris < 60000 then
            local ok, got = pcall(function(): KMesh?
                return (partMesh(entry.part, origin, {}))
            end)
            if ok and got then
                local n = MeshKit.triCount(got)
                if tris + n <= 60000 then
                    tris += n
                    sub = got
                end
            end
        end
        if not sub and boxes < 30 then
            boxes += 1
            local box = MeshKit.new()
            local cf, half = entry.part.CFrame, entry.part.Size / 2
            for _, sx in { -1, 1 } do
                for _, sy in { -1, 1 } do
                    for _, sz in { -1, 1 } do
                        table.insert(box.P, origin:PointToObjectSpace(cf * Vector3.new(sx * half.X, sy * half.Y, sz * half.Z)))
                    end
                end
            end
            sub = box
        end
        if sub then
            table.insert(out, sub)
        end
    end
    return if #out > 0 then out else nil
end

-- The anchors of a mesh call, read again only when the part's origin moves (a
-- create without a placement is set down on the ground after its ops). `skip`
-- is read each time: a create adds the part it made.
local function anchorsOnce(parent: Instance?, name: string?, skip: { Instance }, origin: () -> CFrame): (KMesh) -> { KMesh }?
    local at: CFrame?, anchors = nil, nil
    return function(m: KMesh): { KMesh }?
        local now = origin()
        if at ~= now then
            at = now
            anchors = aroundParts(parent, name, skip, m, now)
        end
        return anchors
    end
end

handlers.mesh_create = function(payload)
    local errors: { string } = {}
    local ctx: any = { world = payload.space == "world", partFrame = inPartFrame(payload), warnings = {} }
    local m: KMesh
    local placed = false
    local src: Instance? = nil
    if payload.span ~= nil and (payload.from ~= nil or payload._editable ~= nil) then
        return { error = "span places a primitive shape; place a converted mesh with position, rotation, or cframe" }
    end
    if payload.from ~= nil then
        src = resolvePath(payload.from)
        if not src or src == game then
            return { error = "from not found: " .. tostring(payload.from) }
        end
    end
    -- A converted model goes next to its source by default (and keeps its name with replace).
    local parent = if payload.parent ~= nil then resolvePath(payload.parent)
        elseif src and src.Parent and src.Parent ~= game then src.Parent
        else workspace
    if not parent or parent == game then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    local rot = vecOf(payload.rotation)
    local rotCF = if rot then CFrame.fromOrientation(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z)) else CFrame.identity
    local cf = if payload.cframe ~= nil then toCFrame(payload.cframe) else nil
    local pos = vecOf(payload.position)
    local physics: { [string]: any }? = nil
    local srcMaterial: Enum.Material? = nil
    local converted: { BasePart } = {}
    if src then
        local s = src :: Instance
        -- The origin is the source's pivot; a Folder has none, so its bounds center.
        local origin = CFrame.identity
        if s:IsA("PVInstance") then
            origin = (s :: PVInstance):GetPivot()
        else
            local mn, mx = computeBounds(s)
            if mn and mx then
                origin = CFrame.new((mn + mx) / 2)
            end
        end
        local parts = instanceParts(s, ctx.warnings)
        if #parts == 0 then
            return { error = `{pathOf(s)} has no visible parts to convert` }
        end
        converted = parts
        -- The mesh keeps the source's physics: one part's settings, or for a
        -- model anchored if any part is (the merged mesh is one rigid body;
        -- applied with replace), and colliding if any part does.
        local first = parts[1]
        physics = {
            Anchored = false, CanCollide = false, CanQuery = false, CanTouch = false,
            CastShadow = first.CastShadow, Massless = first.Massless, CollisionGroup = first.CollisionGroup,
        }
        local materials: { [Enum.Material]: boolean } = {}
        local nMaterials = 0
        for _, part in parts do
            local ph = physics :: { [string]: any }
            ph.Anchored = ph.Anchored or part.Anchored
            ph.CanCollide = ph.CanCollide or part.CanCollide
            ph.CanQuery = ph.CanQuery or part.CanQuery
            ph.CanTouch = ph.CanTouch or part.CanTouch
            if not materials[part.Material] then
                materials[part.Material] = true
                nMaterials += 1
                srcMaterial = part.Material
            end
        end
        if nMaterials > 1 then
            srcMaterial = first.Material
            if payload.material == nil then
                table.insert(ctx.warnings, `{pathOf(s)}: its parts use {nMaterials} materials; the mesh has one ({first.Material.Name}), set it with material`)
            end
        end
        if payload.replace == true then
            -- what goes away with the source beyond its geometry
            -- (joints to other parts are moved onto the new part, see setup)
            local structural = { "BasePart", "Model", "Folder", "JointInstance", "WeldConstraint", "NoCollisionConstraint",
                "DataModelMesh", "Decal", "SurfaceAppearance", "TouchTransmitter" }
            local others = 0
            for _, d in s:GetDescendants() do
                local plain = false
                for _, class in structural do
                    if d:IsA(class) then
                        plain = true
                        break
                    end
                end
                if not plain then
                    others += 1
                end
            end
            if others > 0 then
                table.insert(ctx.warnings, `{pathOf(s)}: replace removed it with its {others} other descendant(s) (scripts, attachments, ...); move any you need onto the new part, or undo`)
            end
        end
        m = MeshKit.new(30)
        for _, part in parts do
            local sub, err = partMesh(part, origin, ctx.warnings)
            if not sub then
                return { error = `{pathOf(part)}: {err}` }
            end
            MeshKit.append(m, sub)
        end
        MeshKit.weld(m, 1e-4)
        -- It stays where the source is unless placed: cframe, or position and/or rotation.
        if cf then
            origin = cf * rotCF
        elseif pos or rot then
            origin = CFrame.new(pos or origin.Position) * (if rot then rotCF else origin.Rotation)
        end
        ctx.origin = origin
        placed = true
    elseif payload._editable ~= nil then
        -- asset import without Open Cloud hands over the EditableMesh it assembled
        local ok, res = pcall(readEditable, payload._editable, nil)
        if not ok then
            return { error = "couldn't read the imported mesh: " .. tostring(res) }
        end
        m = res
        ctx.origin = CFrame.identity
    else
        local opts = primOpts(payload)
        if payload.span ~= nil then
            -- span (world points) places the part: its Y axis from one point to the other
            local sp = payload.span
            local a = if type(sp) == "table" then vecOf(sp[1]) else nil
            local b = if type(sp) == "table" then vecOf(sp[2]) else nil
            if not a or not b or (b - a).Magnitude < 1e-4 then
                return { error = "span needs two different points: [[x,y,z], [x,y,z]]" }
            end
            if pos or rot or cf then
                return { error = "span sets the part's position and rotation: leave out position, rotation, and cframe" }
            end
            local s = opts.size or Vector3.one
            opts.size = Vector3.new(s.X, (b - a).Magnitude, s.Z)
            cf = spanFrame(a, b, Vector3.yAxis, Vector3.xAxis)
        end
        local prim, err = MeshKit.primitive(payload.shape or "box", opts)
        if not prim then
            return { error = err }
        end
        m = prim
        if cf then
            placed = true
        elseif pos then
            cf = CFrame.new(pos)
            placed = true
        end
        ctx.origin = (cf or CFrame.identity) * rotCF
    end
    if payload.smooth ~= nil then
        local _, serr = MESH_OPS.shade(m, { smooth = payload.smooth }, ctx)
        if serr then
            return { error = serr }
        end
    end
    local color = if payload.color ~= nil then toColor3(payload.color) else nil
    ctx.partColor = color or DEFAULT_PART_COLOR
    if m.C == nil and paintsColors(payload.ops) then
        ctx.baseColor = ctx.partColor
        MeshKit.ensureColors(m, ctx.baseColor)
    end
    -- Without a placement the mesh rests on the ground (its lowest point at y = 0).
    -- World-space ops see it there; after local ops it is set down again.
    local function restOnGround()
        local minY = math.huge
        for _, p in m.P do
            minY = math.min(minY, ((ctx.origin :: CFrame) * p).Y)
        end
        if minY < math.huge then
            ctx.origin = (ctx.origin :: CFrame) + Vector3.new(0, -minY, 0)
        end
    end
    if not placed then
        restOnGround()
    end
    -- what nil kit colors are in a run: the part's color on a mesh without
    -- colors (or seeded from it), white on a converted mesh that has colors
    local fill = if m.C == nil then ctx.partColor else ctx.baseColor or MeshKit.fill
    local name = payload.name
    if name == nil and src then
        name = if payload.replace == true then src.Name else src.Name .. "Mesh"
    end
    local notAnchors: { Instance } = if src then { src } else {}
    ctx.anchorsFor = anchorsOnce(parent, name or "Mesh", notAnchors, function(): CFrame
        return ctx.origin
    end)
    local report, opErr = applyMeshOps(m, payload.ops, ctx)
    if opErr then
        return { error = opErr, done = report }
    end
    local seeded = ctx.baseColor ~= nil -- by paintsColors, or by colors a run made
    if not placed and not ctx.world then
        restOnGround()
    end
    local material = if payload.material ~= nil then enumFrom(Enum.Material, payload.material) else srcMaterial
    if payload.material ~= nil and not material then
        table.insert(errors, "unknown material " .. tostring(payload.material))
    end
    local part, err = bakeMesh(nil, m, {
        origin = ctx.origin, id = newMeshId(), rev = 1, label = "MCP mesh create",
        collision = payload.collision, name = name, parent = parent,
        setup = function(p: MeshPart)
            p:SetAttribute("McpMeshFill", fill) -- what nil kit colors are in later edits
            p.Color = if seeded then MeshKit.WHITE elseif color then color elseif m.C then MeshKit.WHITE else p.Color
            if material then
                p.Material = material :: Enum.Material
            end
            if physics then
                for k, v in physics do
                    -- a copy next to its source stays anchored so the two don't collide
                    if k ~= "Anchored" or payload.replace == true then
                        (p :: any)[k] = v
                    end
                end
            end
            if payload.properties then
                applyProps(p :: Instance, payload.properties, errors, "properties")
            end
            if payload.replace == true and src then
                -- joints between the source and other parts now hold the mesh
                local inSource: { [Instance]: boolean } = {}
                for _, cp in converted do
                    inSource[cp] = true
                end
                local moved = 0
                for _, cp in converted do
                    for _, j in jointsOf(cp) do
                        local a, b = (j :: any).Part0, (j :: any).Part1
                        if a and b and not (inSource[a] and inSource[b]) then
                            if j:IsA("JointInstance") then
                                local ji = j :: JointInstance
                                if inSource[a] then
                                    ji.C0 = p.CFrame:Inverse() * (a :: BasePart).CFrame * ji.C0
                                    ji.Part0 = p
                                end
                                if inSource[b] then
                                    ji.C1 = p.CFrame:Inverse() * (b :: BasePart).CFrame * ji.C1
                                    ji.Part1 = p
                                end
                            elseif j:IsA("WeldConstraint") then
                                local wc = j :: WeldConstraint
                                local was = wc.Enabled
                                wc.Enabled = false
                                if inSource[a] then
                                    wc.Part0 = p
                                end
                                if inSource[b] then
                                    wc.Part1 = p
                                end
                                wc.Enabled = was
                            end
                            if j:IsDescendantOf(src :: Instance) then
                                j.Parent = p
                            end
                            moved += 1
                        end
                    end
                end
                if moved > 0 then
                    table.insert(ctx.warnings, `moved {moved} joint(s) between {pathOf(src :: Instance)} and other parts onto the new part`)
                end
                src.Parent = nil -- undoable, unlike Destroy()
            end
        end,
    })
    if not part then
        return { error = err }
    end
    table.insert(notAnchors, part)
    local floats = floatingNote(m, ctx.origin, { inPart = ctx.partFrame, anchors = ctx.anchorsFor(m), settled = hasMeshOp(payload, "settle") })
    if floats then
        table.insert(ctx.warnings, floats)
    end
    local out = meshSummary(part, m)
    out.ops = if #report > 0 then report else nil
    out.warnings = if #ctx.warnings > 0 then ctx.warnings else nil
    return withErrors(out, errors)
end

handlers.mesh_edit = function(payload)
    local part = resolvePath(payload.path)
    if not part or part == game then
        return { error = "not found: " .. tostring(payload.path) }
    end
    local m, id, note = loadMesh(part)
    if not m or not id then
        return { error = note }
    end
    local mp = part :: MeshPart
    local warnings: { string } = {}
    if note then
        table.insert(warnings, note)
    end
    local newId = id
    if idShared(mp, id) then
        newId = newMeshId() -- a duplicate: from now on it has its own source
        table.insert(warnings, "this part was a copy of another mesh-tool part; it now has its own mesh id")
    end
    if adoptResize(mp, m) then
        table.insert(warnings, "kept the size you gave the part in Studio")
    end
    if adoptPivot(mp, m) then
        table.insert(warnings, "the pivot you set in Studio is now the mesh origin")
    end
    local fill = mp:GetAttribute("McpMeshFill")
    local ctx: any = { origin = originOf(mp), world = payload.space == "world", partFrame = inPartFrame(payload), warnings = warnings, partColor = mp.Color, fill = if typeof(fill) == "Color3" then fill else nil }
    local hadColors = m.C ~= nil
    if not hadColors and paintsColors(payload.ops) then
        -- first colors: start from the part's color, then the part turns white
        ctx.baseColor = mp.Color
        MeshKit.ensureColors(m, mp.Color)
    end
    ctx.anchorsFor = anchorsOnce(mp.Parent, mp.Name, { mp }, function(): CFrame
        return ctx.origin
    end)
    local report, opErr = applyMeshOps(m, payload.ops, ctx)
    if opErr then
        return { error = opErr, done = report }
    end
    local rev = mp:GetAttribute("McpMeshRev")
    local asset = mp:GetAttribute("McpMeshAsset")
    local wasPublished = asset ~= nil and rev ~= nil and mp:GetAttribute("McpMeshPublishedRev") == rev
    local done, err = bakeMesh(mp, m, {
        origin = ctx.origin, id = newId, rev = (if type(rev) == "number" then rev else 0) + 1,
        label = "MCP mesh edit", collision = payload.collision,
        setup = function(p: MeshPart)
            if m.C and not hadColors then
                p:SetAttribute("McpMeshFill", ctx.partColor) -- what nil kit colors are in later edits
            end
            -- First colors: show them as painted (seeded parts already carry their color).
            if m.C and not hadColors and (ctx.baseColor or p.Color == DEFAULT_PART_COLOR) then
                p.Color = MeshKit.WHITE
            end
        end,
    })
    if not done then
        return { error = err }
    end
    if wasPublished then
        table.insert(warnings, `this part showed its published asset {asset}; the edit shows only in this Studio session (playtests and live games show a box) until mesh publish runs again`)
    end
    if m.C and mp.Color ~= MeshKit.WHITE then
        table.insert(warnings, `vertex colors are multiplied by the part's Color ({mp.Color:ToHex()}); set it to white to see them as painted`)
    end
    local floats = floatingNote(m, ctx.origin, { inPart = ctx.partFrame, anchors = ctx.anchorsFor(m), settled = hasMeshOp(payload, "settle") })
    if floats then
        table.insert(warnings, floats)
    end
    local out = meshSummary(mp, m)
    out.ops = if #report > 0 then report else nil
    out.warnings = if #warnings > 0 then warnings else nil
    return out
end

-- Mesh-tool parts to act on: `paths`, or every tagged part.
local function meshTargets(payload: any): ({ Instance }, { string })
    if payload.paths ~= nil or payload.path ~= nil then
        return resolveMany(payload.paths or payload.path)
    end
    local list: { Instance } = {}
    local coreGui = game:GetService("CoreGui")
    for _, p in CollectionService:GetTagged(MESH_TAG) do
        if p:IsDescendantOf(game) and not p:IsDescendantOf(coreGui) then
            table.insert(list, p)
        end
    end
    return list, {}
end

handlers.mesh_info = function(payload)
    local parts, missing = meshTargets(payload)
    local detail = payload.paths ~= nil or payload.path ~= nil
    local items = {}
    local ids: { [string]: boolean } = {}
    for _, p in parts do
        local id = p:GetAttribute("McpMeshId")
        local item: any = { path = pathOf(p), rev = p:GetAttribute("McpMeshRev") }
        if type(id) ~= "string" or not p:IsA("MeshPart") then
            item.error = "not a mesh-tool part"
        else
            ids[id] = true
            local holder = sourceHolder(id)
            item.source = if holder then (if holder:GetAttribute("Rev") == item.rev then "ok" else "stale") else "missing"
            item.shown = (p :: MeshPart).MeshContent.SourceType ~= Enum.ContentSourceType.None
            local asset = p:GetAttribute("McpMeshAsset")
            if asset then
                item.published = { asset_id = asset, current = p:GetAttribute("McpMeshPublishedRev") == item.rev }
            end
            if detail then
                local m = loadMesh(p)
                if m then
                    -- what the next edit works on: with a Studio resize or pivot move taken in
                    adoptResize(p :: MeshPart, m)
                    adoptPivot(p :: MeshPart, m)
                    local s = MeshKit.stats(m)
                    for k, v in s do
                        item[k] = v
                    end
                end
                item.origin = serializeVec(originOf(p :: BasePart).Position)
            end
        end
        table.insert(items, item)
    end
    local out: any = { items = items, missing = if #missing > 0 then missing else nil }
    local root = ServerStorage:FindFirstChild("McpMeshes")
    if root and not detail then
        local orphans = {}
        for _, h in root:GetChildren() do
            if not ids[h.Name] then
                table.insert(orphans, h.Name)
            end
        end
        out.orphan_sources = if #orphans > 0 then #orphans else nil
    end
    return out
end

-- Rebakes parts whose shown mesh was lost (reopened place) from their source,
-- all in one undo step. Parts showing their published asset are left alone.
handlers.mesh_restore = function(payload)
    local parts, missing = meshTargets(payload)
    local skipped, errors, notes = {}, {}, {}
    local jobs = {}
    for _, p in parts do
        if not p:IsA("MeshPart") or type(p:GetAttribute("McpMeshId")) ~= "string" then
            table.insert(skipped, pathOf(p))
            continue
        end
        local mp = p :: MeshPart
        local shown = mp.MeshContent.SourceType ~= Enum.ContentSourceType.None
        local rev = mp:GetAttribute("McpMeshRev")
        local published = shown and mp:GetAttribute("McpMeshAsset") ~= nil and mp:GetAttribute("McpMeshPublishedRev") == rev
        if shown and (payload.force ~= true or published) then
            table.insert(skipped, pathOf(mp))
            continue
        end
        local id = mp:GetAttribute("McpMeshId") :: string
        local m, srcRev, err = readSource(id)
        if not m then
            table.insert(errors, `{pathOf(mp)}: {err}`)
            continue
        end
        local bakeId, bakeRev = id, if type(rev) == "number" then rev else 0
        if srcRev ~= rev then
            if idShared(mp, id) then
                -- an older copy of a part that was edited since: it gets its own id
                bakeId, bakeRev = newMeshId(), 1
                table.insert(notes, `{pathOf(mp)}: was a copy at revision {rev}; it now shows the latest stored mesh under its own id`)
            else
                bakeRev = srcRev or bakeRev
                table.insert(notes, `{pathOf(mp)}: showed revision {rev}; restored the stored revision {srcRev}`)
            end
        end
        local adopted = adoptResize(mp, m)
        if adopted then
            table.insert(notes, `{pathOf(mp)}: kept the size you gave the part in Studio`)
        end
        adopted = adoptPivot(mp, m) or adopted
        if adopted and bakeId == id and idShared(mp, id) then
            -- this copy's own resize/pivot: the other copies keep the shared source
            bakeId, bakeRev = newMeshId(), 1
            table.insert(notes, `{pathOf(mp)}: was a copy of another mesh-tool part; it now has its own mesh id`)
        end
        local fidelity, render = fidelityOf(mp, nil)
        local prep, berr = prepareBake(m, fidelity, render)
        if not prep then
            table.insert(errors, `{pathOf(mp)}: {berr}`)
            continue
        end
        table.insert(jobs, { part = mp, m = m, prep = prep, adopted = adopted, o = { origin = originOf(mp), id = bakeId, rev = bakeRev } })
    end
    local restored = {}
    if #jobs > 0 then
        local ok, rerr = pcall(withRecording, "MCP mesh restore", function()
            for _, j in jobs do
                applyBake(j.part, j.prep, j.m, j.o)
            end
            return true
        end)
        for _, j in jobs do
            j.prep.fresh:Destroy()
            if ok then
                -- An adopted resize/pivot kept the revision, so after an undo the
                -- cache would match again and adopt twice: read the source instead.
                if j.adopted then
                    meshLive[j.o.id] = nil
                else
                    meshLive[j.o.id] = { m = j.m, rev = j.o.rev, part = j.part }
                end
                table.insert(restored, pathOf(j.part))
            end
        end
        if not ok then
            table.insert(errors, tostring(rerr))
        end
    end
    for _, p in missing do
        table.insert(errors, "not found: " .. p)
    end
    return withErrors({
        restored = restored,
        skipped = if #skipped > 0 then skipped else nil,
        notes = if #notes > 0 then notes else nil,
    }, errors)
end

-- Uploads the mesh as a Mesh asset (moderated, owned by the place's creator)
-- and switches the part to it, so it shows in live games and after reloads.
handlers.mesh_publish = function(payload)
    local part = resolvePath(payload.path)
    if not part or part == game then
        return { error = "not found: " .. tostring(payload.path) }
    end
    local m, id, note = loadMesh(part)
    if not m or not id then
        return { error = note }
    end
    local mp = part :: MeshPart
    local notes: { string } = if note then { note } else {}
    local newId = id
    if idShared(mp, id) then
        newId = newMeshId()
        table.insert(notes, "this part was a copy of another mesh-tool part; it now has its own mesh id")
    end
    local adopted = adoptResize(mp, m)
    if adopted then
        table.insert(notes, "kept the size you gave the part in Studio")
    end
    adopted = adoptPivot(mp, m) or adopted
    local shown, serr = shownOf(m)
    if not shown then
        return { error = serr }
    end
    local lo, hi = MeshKit.bounds(shown)
    local center = (lo + hi) / 2
    local em, err = toEditable(shown, center)
    if not em then
        return { error = err }
    end
    local params: { [string]: any } = {
        Name = string.sub(tostring(payload.name or mp.Name), 1, 50),
        Description = tostring(payload.description or "Made with the Roblox-MCP mesh tool"),
    }
    if game.CreatorType == Enum.CreatorType.Group and game.CreatorId ~= 0 then
        params.CreatorId = game.CreatorId
        params.CreatorType = Enum.AssetCreatorType.Group
    end
    local ok, result, assetId = pcall(function()
        return AssetService:CreateAssetAsync(em, Enum.AssetType.Mesh, params)
    end)
    em:Destroy()
    if not ok then
        return { error = "CreateAssetAsync failed: " .. tostring(result) }
    end
    if result ~= Enum.CreateAssetResult.Success then
        return { error = `upload failed: {result} {assetId}` }
    end
    local fidelity, render = fidelityOf(mp, payload.collision)
    local fresh, lastErr = nil, nil
    for attempt = 1, 6 do
        local okP, res = pcall(function()
            return AssetService:CreateMeshPartAsync(Content.fromAssetId(assetId), { CollisionFidelity = fidelity, RenderFidelity = render })
        end)
        if okP and typeof(res) == "Instance" then
            fresh = res
            break
        end
        lastErr = res
        task.wait(math.min(2 ^ attempt, 16))
    end
    if not fresh then
        return { error = `uploaded as asset {assetId}, but it didn't load yet ({lastErr}); run mesh publish again later or insert rbxassetid://{assetId}`, asset_id = assetId }
    end
    local revAttr = mp:GetAttribute("McpMeshRev")
    local rev: number = if type(revAttr) == "number" then revAttr else 0
    local prep = { fresh = fresh, size = (hi - lo):Max(Vector3.one * 0.001), center = center, faces = MeshKit.faceKinds(shown) }
    local okR, rerr = pcall(withRecording, "MCP mesh publish", function()
        return applyBake(mp, prep, m, {
            origin = originOf(mp), id = newId, rev = rev,
            setup = function(p: MeshPart)
                p:SetAttribute("McpMeshAsset", assetId)
                p:SetAttribute("McpMeshPublishedRev", rev)
            end,
        })
    end)
    fresh:Destroy()
    if not okR then
        return { error = `uploaded as asset {assetId}, but switching the part to it failed: {rerr}`, asset_id = assetId }
    end
    if adopted then -- see mesh_restore
        meshLive[newId] = nil
    else
        meshLive[newId] = { m = m, rev = rev, part = mp }
    end
    return { ok = true, path = pathOf(mp), asset_id = assetId, notes = if #notes > 0 then notes else nil }
end
end -- mesh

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
end -- view

-- ---------------------------------------------------------------------------
-- playtest: play mode, players, NPCs, remotes, profiling
-- ---------------------------------------------------------------------------
do

local function findPlayer(name: string?): Player?
    local list = Players:GetPlayers()
    if #list == 0 then return nil end
    if not name or name == "" then return list[1] end
    -- exact match first
    for _, p in ipairs(list) do if p.Name == name then return p end end
    -- case-insensitive
    local lower = name:lower()
    for _, p in ipairs(list) do if p.Name:lower() == lower then return p end end
    return nil
end

handlers.give_tool = function(payload)
    local source = resolvePath(payload.toolPath)
    if not source then return { error = "tool_path not found: " .. tostring(payload.toolPath) } end
    if not source:IsA("Tool") then return { error = "tool_path must point to a Tool, got " .. source.ClassName } end

    local player = findPlayer(payload.playerName)
    if not player then
        return { error = `no player {payload.playerName and "named '" .. payload.playerName .. "'" or ""} - is Play mode running with at least one player?` }
    end

    local dest = payload.destination or "Backpack"
    return withRecording("MCP give_tool", function()
        local clone = source:Clone()
        if dest == "Character" then
            if not player.Character then return { error = "player has no character yet" } end
            clone.Parent = player.Character
        else
            local backpack = player:FindFirstChildOfClass("Backpack")
            if not backpack then return { error = "player has no Backpack" } end
            clone.Parent = backpack
        end
        return {
            ok = true,
            toolPath = clone:GetFullName(),
            player = player.Name,
            destination = dest,
        }
    end)
end

handlers.fire_remote = function(payload)
    local inst = resolvePath(payload.path)
    if not inst then return { error = "path not found: " .. tostring(payload.path) } end

    local args = payload.args or {}
    if typeof(args) ~= "table" then return { error = "args must be an array" } end

    if inst:IsA("RemoteEvent") then
        if payload.playerName and payload.playerName ~= "" then
            local player = findPlayer(payload.playerName)
            if not player then return { error = "player not found: " .. payload.playerName } end
            local ok, err = pcall(function() inst:FireClient(player, table.unpack(args)) end)
            if not ok then return { error = "FireClient failed: " .. tostring(err) } end
            return { ok = true, fired = "FireClient", target = player.Name, path = inst:GetFullName() }
        else
            local ok, err = pcall(function() inst:FireAllClients(table.unpack(args)) end)
            if not ok then return { error = "FireAllClients failed: " .. tostring(err) } end
            return { ok = true, fired = "FireAllClients", path = inst:GetFullName() }
        end
    elseif inst:IsA("BindableEvent") then
        local ok, err = pcall(function() inst:Fire(table.unpack(args)) end)
        if not ok then return { error = "Fire failed: " .. tostring(err) } end
        return { ok = true, fired = "Fire", path = inst:GetFullName() }
    else
        return { error = "path must be a RemoteEvent or BindableEvent, got " .. inst.ClassName }
    end
end

local function playerCharBundle(player: Player): { [string]: any }?
    local char = player.Character
    if not char then return nil end
    local humanoid = char:FindFirstChildOfClass("Humanoid")
    local hrp = char:FindFirstChild("HumanoidRootPart")
    local out: { [string]: any } = {
        characterPath = char:GetFullName(),
    }
    if humanoid then
        out.humanoid = {
            health = humanoid.Health,
            maxHealth = humanoid.MaxHealth,
            walkSpeed = humanoid.WalkSpeed,
            jumpPower = humanoid.JumpPower,
            state = humanoid:GetState().Name,
            isDead = humanoid.Health <= 0,
        }
    end
    if hrp and hrp:IsA("BasePart") then
        out.hrp = {
            position = serializeValue(hrp.Position),
            velocity = serializeValue(hrp.AssemblyLinearVelocity),
            cframe = serializeValue(hrp.CFrame),
        }
    end
    -- Leaderstats (if any)
    local stats = player:FindFirstChild("leaderstats")
    if stats then
        local ls: { [string]: any } = {}
        for _, v in ipairs(stats:GetChildren()) do
            local ok, val = pcall(function() return (v :: any).Value end)
            if ok then ls[v.Name] = val end
        end
        out.leaderstats = ls
    end
    return out
end

handlers.get_player_info = function(payload)
    local player = findPlayer(payload.playerName)
    if not player then
        return { exists = false, hint = "no player matched - is Play mode running with at least one player?" }
    end
    return {
        exists = true,
        name = player.Name,
        userId = player.UserId,
        team = player.Team and player.Team.Name or nil,
        character = playerCharBundle(player),
    }
end

handlers.humanoid_move = function(payload)
    if not RunService:IsRunning() then
        return { error = "humanoid_move requires Play/Run mode" }
    end
    local waitFor = tonumber(payload.wait_for_character) or 10

    -- Resolve a Player object (or nil for direct NPC path)
    local playerObj: Player?
    local target: Instance?
    if payload.path then
        target = resolvePath(payload.path)
    elseif payload.player then
        playerObj = Players:FindFirstChild(payload.player) :: Player?
    else
        playerObj = Players:GetPlayers()[1]
        -- If no player yet, wait up to waitFor seconds for one to join
        local deadline = os.clock() + waitFor
        while not playerObj and os.clock() < deadline do
            task.wait(0.2)
            playerObj = Players:GetPlayers()[1]
        end
    end

    -- If we have a Player, wait for their Character + Humanoid + HRP to exist
    if playerObj then
        local deadline = os.clock() + waitFor
        target = playerObj.Character
        while os.clock() < deadline do
            target = playerObj.Character
            if target then
                local h = target:FindFirstChildOfClass("Humanoid")
                local r = target:FindFirstChild("HumanoidRootPart")
                if h and r and h.Health > 0 then break end
            end
            task.wait(0.15)
        end
    end

    if not target then return { error = `no character after waiting {waitFor}s` } end
    local hum = target:FindFirstChildOfClass("Humanoid")
    if not hum then return { error = "no Humanoid under target" } end

    local dir = vec3FromList3(payload.direction)
    if not dir then return { error = "missing direction [x,y,z]" } end
    local duration = tonumber(payload.duration) or 1
    local jump = payload.jump == true

    -- Drive Move in world space (relativeToCamera = false)
    hum:Move(dir, false)
    if jump then hum.Jump = true end
    task.wait(duration)
    hum:Move(Vector3.zero, false)

    local hrp = target:FindFirstChild("HumanoidRootPart")
    return {
        ok = true,
        duration = duration,
        final_position = hrp and serializeVec(hrp.Position) or nil,
    }
end

-- npc_walk_path: walk an R15 NPC from `start` to `goal` along a
-- PathfindingService path. Physics only run in a running game, so this starts
-- its own Run session through the run_script_in_play_mode runner and returns
-- what the NPC did there. NPC_WALK_SOURCE runs as the runner's user code, with
-- the walk arguments in PAYLOAD_JSON.

local NPC_WALK_SOURCE = [==[
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local PathfindingService = game:GetService("PathfindingService")
local RunService = game:GetService("RunService")
local payload = HttpService:JSONDecode(PAYLOAD_JSON)
local start = Vector3.new(payload.start[1], payload.start[2], payload.start[3])
local goal = Vector3.new(payload.goal[1], payload.goal[2], payload.goal[3])

local npc = Players:CreateHumanoidModelFromDescription(Instance.new("HumanoidDescription"), Enum.HumanoidRigType.R15)
npc.Name = "MCP_NPC"
npc:PivotTo(CFrame.new(start + Vector3.new(0, 5, 0)))
npc.Parent = workspace
local hum = npc:FindFirstChildOfClass("Humanoid")
local root = npc.HumanoidRootPart
-- Let it land, then plan from where it actually stands.
local landBy = os.clock() + 3
while hum.FloorMaterial == Enum.Material.Air and os.clock() < landBy do
    task.wait()
end

local path = PathfindingService:CreatePath({
    AgentRadius = tonumber(payload.radius) or 2,
    AgentHeight = tonumber(payload.height) or 5,
    AgentCanJump = true,
    AgentJumpHeight = 7.2,
})
local computed = pcall(function() path:ComputeAsync(root.Position, goal) end)
if not computed or path.Status ~= Enum.PathStatus.Success then
    return HttpService:JSONEncode({ error = "path compute failed: " .. path.Status.Name })
end

local params = RaycastParams.new()
params.FilterType = Enum.RaycastFilterType.Exclude
params.FilterDescendantsInstances = { npc }
local DOWN = Vector3.new(0, -8, 0)

-- A Jump waypoint marks where the NPC lands. Taking off from the previous
-- waypoint falls short, so jump at the edge: once the floor just ahead drops
-- away or steps up.
local function atEdge(target)
    local flat = (target - root.Position) * Vector3.new(1, 0, 1)
    if hum.FloorMaterial == Enum.Material.Air or flat.Magnitude < 0.5 then
        return false
    end
    local here = workspace:Raycast(root.Position, DOWN, params)
    local ahead = workspace:Raycast(root.Position + flat.Unit * 1.5, DOWN, params)
    return not here or not ahead or ahead.Position.Y > here.Position.Y + 1
end

local function walkTo(waypoint)
    local finished, reached = false, false
    local conn = hum.MoveToFinished:Connect(function(ok)
        finished, reached = true, ok
    end)
    hum:MoveTo(waypoint.Position)
    while not finished do
        if waypoint.Action == Enum.PathWaypointAction.Jump and atEdge(waypoint.Position) then
            hum.Jump = true
        end
        RunService.Heartbeat:Wait()
    end
    conn:Disconnect()
    return reached
end

local waypoints = path:GetWaypoints()
local startedAt = os.clock()
local waypointsReached = 0
for i, waypoint in waypoints do
    if os.clock() - startedAt > payload.timeout or not walkTo(waypoint) then
        break
    end
    waypointsReached = i
end

local finalPosition = root.Position
return HttpService:JSONEncode({
    reached = (finalPosition - goal).Magnitude < 6,
    waypoints_total = #waypoints,
    waypoints_reached = waypointsReached,
    final_position = { finalPosition.X, finalPosition.Y, finalPosition.Z },
    duration = os.clock() - startedAt,
})
]==]

handlers.npc_walk_path = function(payload)
    if RunService:IsRunning() then
        return { error = "npc_walk_path starts its own Run session: stop Play/Run and call it on the Edit Studio." }
    end
    if not vec3FromList3(payload.start) or not vec3FromList3(payload.goal) then
        return { error = "need `start` and `goal`" }
    end
    local timeout = tonumber(payload.timeout) or 30
    local walk = {
        start = payload.start, goal = payload.goal, timeout = timeout,
        radius = payload.radius, height = payload.height,
    }
    local run = handlers.run_script_in_play_mode({
        code = "local PAYLOAD_JSON = " .. string.format("%q", HttpService:JSONEncode(walk)) .. "\n" .. NPC_WALK_SOURCE,
        -- On top of the walk: session start, rig build, path compute.
        timeout = timeout + 15,
        mode = "run_server",
        checkpoint = false, -- a walk doesn't change the place
    })
    if run.success == nil then
        -- The session failed to start, or ended without reporting back.
        return { error = run.error or ("Run session ended without a result: " .. tostring(run.result)) }
    end
    if not run.success then
        return { error = run.error, errors = run.errors }
    end
    return HttpService:JSONDecode(run.value)
end

handlers.profile_play_mode = function(payload)
    if not RunService:IsRunning() then
        return { error = "profile_play_mode must be called during Play mode (wrap in run_script_in_play_mode)" }
    end
    local Stats = game:GetService("Stats")
    local duration = tonumber(payload.duration) or 3
    local samples = {}
    local sampleInterval = 0.25
    local count = math.max(1, math.floor(duration / sampleInterval))
    local frameStart = tick()
    local frameCount = 0
    local heartbeatConn
    heartbeatConn = RunService.Heartbeat:Connect(function() frameCount += 1 end)

    for _ = 1, count do
        task.wait(sampleInterval)
        table.insert(samples, {
            memMB    = Stats:GetTotalMemoryUsageMb(),
            heartbeatHz = frameCount / (tick() - frameStart),
        })
    end
    if heartbeatConn then heartbeatConn:Disconnect() end

    local elapsed = tick() - frameStart
    local avgFPS = frameCount / elapsed
    local memCurrent = Stats:GetTotalMemoryUsageMb()
    return {
        ok = true,
        duration = elapsed,
        avg_fps = avgFPS,
        frame_count = frameCount,
        memory_mb = memCurrent,
        samples = samples,
    }
end
end -- playtest

-- ---------------------------------------------------------------------------
-- Helper: call fn() in background, return (result, timedOut) after `timeout` s
-- Mirrors Roblox's own callWithTimeout pattern for ExecutePlayModeAsync.
-- ---------------------------------------------------------------------------
do
local function callWithTimeout(fn, timeout, timeoutResult)
    local event = Instance.new("BindableEvent")
    local done = false
    local result = timeoutResult
    local timedOut = false

    task.spawn(function()
        local ok, r = pcall(fn)
        result = ok and r or tostring(r)
        if not done then done = true; event:Fire() end
    end)
    task.spawn(function()
        task.wait(timeout)
        if not done then done = true; timedOut = true; event:Fire() end
    end)
    if not done then event.Event:Wait() end
    event:Destroy()
    return result, timedOut
end

-- `start` (an Execute*ModeAsync call, which yields until the test ends) as a
-- function that counts its test in playTestsStartedHere while it runs.
local function countedTest(start: () -> any): () -> any
    return function(): any
        playTestsStartedHere += 1
        local ok, r = pcall(start)
        playTestsStartedHere -= 1
        if not ok then
            error(r, 0)
        end
        return r
    end
end

handlers.start_stop_play = function(payload)
    local mode = tostring(payload.mode or "")

    if (mode == "start_play" or mode == "run_server") and not RunService:IsRunning() then
        -- What an interrupted `playtest run` left in the place (it stays inert
        -- in this test, whose args carry no run nonce, but goes anyway)
        clearRunLeftovers()
    end

    if mode == "start_play" then
        local checkpoint = prePlaytestCheckpoint()
        -- ExecutePlayModeAsync yields until play ends; we fire-and-check with a
        -- short timeout to distinguish "started" from "already in play mode".
        local _, timedOut = callWithTimeout(countedTest(function()
            return StudioTestService:ExecutePlayModeAsync({})
        end), 0.15, "Started play mode")
        if not timedOut then
            return checkpoint({ result = "Already in play mode (or failed to start)" })
        end
        return checkpoint({ result = "Play mode started" })

    elseif mode == "run_server" then
        local checkpoint = prePlaytestCheckpoint()
        local _, timedOut = callWithTimeout(countedTest(function()
            return StudioTestService:ExecuteRunModeAsync({})
        end), 0.15, "Started run server mode")
        if not timedOut then
            return checkpoint({ result = "Already in run server mode (or failed to start)" })
        end
        return checkpoint({ result = "Run server mode started" })

    elseif mode == "stop" then
        -- Signal the play-mode server context monitor (see top of file).
        pcall(function() plugin:SetSetting(MCP_STOP_SIGNAL_KEY, true) end)
        task.wait(1.5)
        return { result = "Stop signal sent" }
    end

    return { error = "Invalid mode '" .. mode .. "'. Use: start_play | run_server | stop" }
end
end -- callWithTimeout

-- ---------------------------------------------------------------------------
-- run_script_in_play_mode
-- Wraps user code in a test runner that captures logs, honors a timeout,
-- and calls StudioTestService:EndTest({...}) to surface results back to us.
-- The return value of ExecutePlayModeAsync IS the table passed to EndTest.
-- With client_code (gameplay-03), a LocalScript in StarterPlayerScripts runs
-- a second body on the player's client and reports over a RemoteEvent that
-- the runner makes at runtime; the report comes back as the result's `client`.
-- ---------------------------------------------------------------------------
do
-- safeText(v, max), pasted into both injected scripts: `v` as short, valid
-- UTF-8 text. At most `max` bytes, cut on a character boundary and never
-- inside an escape; bytes that aren't UTF-8 shown as \xHH; NaN and inf
-- spelled out; tables 3 levels deep.
local SAFE_TEXT_SOURCE = [==[
local function safeText(v, max)
    local function show(x, depth)
        local t = typeof(x)
        if t == "number" then
            if x ~= x then
                return "nan"
            elseif x == math.huge then
                return "inf"
            elseif x == -math.huge then
                return "-inf"
            end
            return tostring(x)
        elseif t == "string" then
            local s = string.sub(x, 1, max + 1)
            return if depth == 0 then s else string.format("%q", s)
        elseif t == "Instance" then
            return x:GetFullName()
        elseif t == "table" then
            if depth >= 3 then
                return "{...}"
            end
            local parts = {}
            local n = 0
            for k, item in x do
                n += 1
                if n > 20 then
                    table.insert(parts, "...")
                    break
                end
                table.insert(parts, (if k == n then "" else "[" .. show(k, depth + 1) .. "]=") .. show(item, depth + 1))
            end
            return "{" .. table.concat(parts, ", ") .. "}"
        end
        return tostring(x)
    end
    local ok, s = pcall(show, v, 0)
    if not ok or type(s) ~= "string" then
        s = "<unprintable>"
    end
    -- Escapes only add bytes, so the first max + 1 are all that can show
    s = string.sub(s, 1, max + 1)
    if not utf8.len(s) then
        local parts = {}
        local i = 1
        while i <= #s do
            local n, bad = utf8.len(s, i)
            if n or not bad then
                table.insert(parts, string.sub(s, i))
                break
            end
            table.insert(parts, string.sub(s, i, bad - 1))
            table.insert(parts, string.format("\\x%02X", string.byte(s, bad)))
            i = bad + 1
        end
        s = table.concat(parts)
    end
    if #s <= max then
        return s
    end
    -- max - 3 bytes and "...": back to the start of the character holding
    -- byte max - 2, or of a \xHH escape it would split
    local cut = utf8.offset(s, 0, max - 2) or (max - 2)
    for at = math.max(cut - 3, 1), cut - 1 do
        if string.sub(s, at, at + 1) == "\\x" then
            cut = at
            break
        end
    end
    return string.sub(s, 1, cut - 1) .. "..."
end
]==]

-- The server runner (MCPTestScript). With CLIENT_TIMEOUT it also makes the
-- channel and waits for the client's report until CLIENT_TIMEOUT s after its
-- start. It stands down in a test that carries another run's nonce in its
-- test args, and never runs in a published game. Test args without a nonce
-- (or a GetTestArgs that fails) run as before: whether GetTestArgs hands a
-- server Script our args is unconfirmed until live-test step 1b, and failing
-- closed there would hang every `playtest run`.
local SERVER_RUNNER_SOURCE = [==[
local StudioTestService = game:GetService("StudioTestService")
local LogService       = game:GetService("LogService")
local RunService       = game:GetService("RunService")

if not RunService:IsStudio() or not RunService:IsRunning() then return end
do
    local argsOk, args = pcall(function() return StudioTestService:GetTestArgs() end)
    if argsOk and type(args) == "table" and type(args.mcp_run) == "string"
        and args.mcp_run ~= __RUN_NONCE__ then return end
end

-- The body comes before the runner's own locals, so a global it sets (say
-- `finished = true`) can't overwrite them
local __mcpBody = function()
__BODY__
end

local TIMEOUT = __TIMEOUT__
local RUN_NONCE = __RUN_NONCE__
local CLIENT_TIMEOUT = __CLIENT_TIMEOUT__

local TYPE_MAP = {
    [Enum.MessageType.MessageOutput]  = "output",
    [Enum.MessageType.MessageInfo]    = "info",
    [Enum.MessageType.MessageWarning] = "warning",
    [Enum.MessageType.MessageError]   = "error",
}

__SAFE_TEXT__

local logs = {}
local conn = LogService.MessageOut:Connect(function(msg, msgType)
    if msg:sub(1, 5) == "[MCP]" then return end
    table.insert(logs, { level = TYPE_MAP[msgType] or "output", message = msg })
end)

local startTime = os.clock()
local isTimeout = false
local finished = false

local channel = nil
local clientReport = nil
if CLIENT_TIMEOUT then
    channel = Instance.new("RemoteEvent")
    channel.Name = "__MCP_Chan_" .. RUN_NONCE
    channel.OnServerEvent:Connect(function(_, report)
        if clientReport ~= nil or type(report) ~= "table" then return end
        local clientLogs = {}
        if type(report.logs) == "table" then
            for i, e in ipairs(report.logs) do
                if i > 50 then break end
                if type(e) == "table" then
                    table.insert(clientLogs, { level = safeText(e.level, 20), message = safeText(e.message, 1000) })
                end
            end
        end
        clientReport = {
            ok = report.ok == true,
            value = if report.value ~= nil then safeText(report.value, 2000) else nil,
            error = if report.error ~= nil then safeText(report.error, 2000) else nil,
            logs = clientLogs,
        }
    end)
    channel.Parent = game:GetService("ReplicatedStorage")
end

local function awaitClient()
    if not channel then return nil end
    while clientReport == nil and os.clock() - startTime < CLIENT_TIMEOUT do
        task.wait(0.1)
    end
    channel:Destroy()
    return clientReport or {
        ok = false,
        error = "no report from the client within " .. CLIENT_TIMEOUT .. " s (no character spawned, the body still running, or a syntax error in it)",
        logs = {},
    }
end

local function finish(ok, val)
    if finished then return end
    finished = true
    local client = awaitClient()
    task.wait(0.05)
    conn:Disconnect()
    local errors = {}
    for _, e in ipairs(logs) do
        if e.level == "error" or e.level == "warning" then
            table.insert(errors, e)
        end
    end
    StudioTestService:EndTest({
        success    = ok,
        value      = ok and tostring(val) or nil,
        error      = (not ok) and tostring(val) or nil,
        logs       = logs,
        errors     = errors,
        duration   = os.clock() - startTime,
        isTimeout  = isTimeout,
        client     = client,
    })
end

task.spawn(function()
    task.wait(TIMEOUT)
    if finished then return end
    isTimeout = true
    finish(false, "timeout after " .. TIMEOUT .. " seconds")
end)

local ok, result = pcall(__mcpBody)
finish(ok, result)
]==]

-- The client runner (__MCP_Client_<nonce> in StarterPlayerScripts). It does
-- nothing outside a Studio test or unless its run's channel appears within
-- 10 s, so a copy saved by accident stays inert in a published game.
local CLIENT_RUNNER_SOURCE = [==[
local RunService = game:GetService("RunService")
if not RunService:IsStudio() then return end
local Players = game:GetService("Players")

-- The body comes before the runner's own locals, so a global it sets (say
-- `channel = nil`) can't overwrite them
local __mcpBody = function()
__BODY__
end

local channel = game:GetService("ReplicatedStorage"):WaitForChild("__MCP_Chan_" .. __NONCE__, 10)
if not channel or not channel:IsA("RemoteEvent") then return end
local LogService = game:GetService("LogService")

__SAFE_TEXT__

local player = Players.LocalPlayer
if not player.Character then
    player.CharacterAdded:Wait()
end

local logs = {}
local conn = LogService.MessageOut:Connect(function(msg, msgType)
    if #logs < 50 and string.sub(msg, 1, 5) ~= "[MCP]" then
        table.insert(logs, { level = string.lower((string.gsub(msgType.Name, "^Message", ""))), message = safeText(msg, 1000) })
    end
end)

local ok, result = pcall(__mcpBody)
task.wait(0.05)
conn:Disconnect()
channel:FireServer({
    ok = ok,
    value = if ok then safeText(result, 2000) else nil,
    error = if ok then nil else safeText(result, 2000),
    logs = logs,
})
]==]

-- `template` with each __KEY__ of `fields` replaced, then __BODY__ by `body`
-- (last, so the body's own text is never touched).
local function fillTemplate(template: string, fields: { [string]: string }, body: string): string
    local text = template
    for key, value in fields do
        text = string.gsub(text, "__" .. key .. "__", function(): string
            return value
        end)
    end
    local at = string.find(text, "__BODY__", 1, true)
    if not at then
        return text
    end
    return string.sub(text, 1, at - 1) .. body .. string.sub(text, at + #"__BODY__")
end

-- The server runner of run `nonce`; with `clientTimeout` it also waits for
-- that run's client runner.
local function buildTestRunner(userCode: string, timeout: number, nonce: string, clientTimeout: number?): string
    return fillTemplate(SERVER_RUNNER_SOURCE, {
        TIMEOUT = tostring(timeout),
        RUN_NONCE = string.format("%q", nonce),
        CLIENT_TIMEOUT = if clientTimeout then tostring(clientTimeout) else "nil",
        SAFE_TEXT = SAFE_TEXT_SOURCE,
    }, userCode)
end

local function buildClientRunner(clientCode: string, nonce: string): string
    return fillTemplate(CLIENT_RUNNER_SOURCE, { NONCE = string.format("%q", nonce), SAFE_TEXT = SAFE_TEXT_SOURCE }, clientCode)
end

handlers.run_script_in_play_mode = function(payload)
    local clientCode = if type(payload.client_code) == "string" and payload.client_code ~= "" then payload.client_code else nil
    if (type(payload.code) ~= "string" or payload.code == "") and not clientCode then
        return { error = "Missing 'code' argument" }
    end
    local code = if type(payload.code) == "string" then payload.code else ""

    local timeout = (type(payload.timeout) == "number" and payload.timeout > 0)
        and payload.timeout or 30
    local runMode = tostring(payload.mode or "start_play")
    local checkpoint: (any) -> any = if payload.checkpoint == false
        then function(r: any): any
            return r
        end
        else prePlaytestCheckpoint()

    if clientCode and runMode == "run_server" then
        return { error = "client_code needs a player: use mode start_play, not run_server" }
    end
    -- A run starts its own test from the Edit copy of the plugin. That copy's
    -- IsRunning() stays false during a test, so count the ones started here.
    if RunService:IsRunning() or playTestsStartedHere > 0 then
        return { error = "playtest run starts its own test from Edit mode, and a test is running: stop it (playtest stop), then call run again" }
    end
    local starterScripts = game:GetService("StarterPlayer"):FindFirstChildOfClass("StarterPlayerScripts")
    if clientCode and not starterScripts then
        return { error = "StarterPlayer has no StarterPlayerScripts to hold the client runner" }
    end

    -- Remove any leftovers from a previous run
    clearRunLeftovers()

    -- Inject the test runner (and the client runner) with no undo entry; both
    -- are removed again below. The run's nonce goes in the test args too: the
    -- runner runs only in a test that carries it.
    local nonce = HttpService:GenerateGUID(false)
    local clientTimeout = nil
    if clientCode then
        clientTimeout = (type(payload.client_timeout) == "number" and payload.client_timeout > 0)
            and payload.client_timeout or 15
    end
    local testScript = Instance.new("Script")
    testScript.Name = TEST_SCRIPT_NAME
    testScript.Archivable = true
    testScript.Source = buildTestRunner(code, timeout, nonce, clientTimeout)
    testScript.Parent = game:GetService("ServerScriptService")
    if clientCode and starterScripts then
        local clientScript = Instance.new("LocalScript")
        clientScript.Name = CLIENT_PREFIX .. nonce
        clientScript.Archivable = true
        clientScript.Source = buildClientRunner(clientCode, nonce)
        clientScript.Parent = starterScripts
    end

    -- Start play; this yields until EndTest (or natural stop)
    local testArgs = { mcp_run = nonce }
    local success, result = pcall(function()
        if runMode == "run_server" then
            return StudioTestService:ExecuteRunModeAsync(testArgs)
        else
            return StudioTestService:ExecutePlayModeAsync(testArgs)
        end
    end)

    -- Cleanup
    clearRunLeftovers()

    if not success then
        return checkpoint({ error = "Play mode failed: " .. tostring(result) })
    end
    if clientCode and (type(result) ~= "table" or result.success == nil) then
        -- EndTest({}) from a stop signal, or a test that was already running
        return checkpoint({ error = "The play test ended without the runner's result, so client_code may not have run (a stop signal ended it, or another test was running). Run it again." })
    end

    -- result is the table passed to EndTest by the test runner
    if type(result) == "table" then
        return checkpoint(result)
    end
    return checkpoint({ result = tostring(result) })
end

-- Console output. The plugin's own "[Roblox MCP]" lines (and older "[MultiAI]" ones) are left out.
handlers.get_console_output = function(payload)
    if payload.clear then
        local ok, err = pcall(function()
            LogService:ClearOutput()
        end)
        if not ok then
            return { error = "ClearOutput failed: " .. tostring(err) }
        end
        return { ok = true, cleared = true }
    end
    local history = LogService:GetLogHistory()
    local maxLines = math.clamp(math.floor(tonumber(payload.lines) or 30), 1, 500)
    local sinceSeconds = tonumber(payload.since_seconds)
    local cutoff = if sinceSeconds then os.time() - sinceSeconds else nil
    local pattern = if type(payload.pattern) == "string" and payload.pattern ~= "" then string.lower(payload.pattern) else nil
    local allowed: { [string]: boolean } = {}
    for _, c in ipairs(listOf(payload.channels)) do
        allowed[string.lower(tostring(c))] = true
    end
    local hasFilter = next(allowed) ~= nil

    local results = {}
    local counts = { Output = 0, Info = 0, Warning = 0, Error = 0 }
    local scanned = 0
    for i = #history, 1, -1 do
        local entry = history[i]
        scanned += 1
        if (cutoff and entry.timestamp < cutoff) or scanned > 5000 then
            break
        end
        local short = string.gsub(entry.messageType.Name, "^Message", "")
        local msg = entry.message
        if string.sub(msg, 1, 12) == "[Roblox MCP]" or string.sub(msg, 1, 9) == "[MultiAI]" then
            continue
        end
        if hasFilter and not allowed[string.lower(short)] then
            continue
        end
        if pattern and not string.find(string.lower(msg), pattern, 1, true) then
            continue
        end
        counts[short] = (counts[short] or 0) + 1
        if #results < maxLines then
            table.insert(results, 1, { type = short, message = string.sub(msg, 1, 1000), t = entry.timestamp })
        end
    end
    return { messages = results, counts = counts }
end
end -- run_script_in_play_mode

-- ---------------------------------------------------------------------------
-- Plugin UI: one toolbar button + the Roblox MCP dock panel
-- The plugin starts polling on load. The toolbar button's icon shows the live
-- state; clicking it shows/hides the panel, which holds Pause/Resume, the AI
-- sessions this window can pair with, and recent commands.
-- ---------------------------------------------------------------------------

local toolbar = plugin:CreateToolbar("Roblox MCP")

local statusButton = toolbar:CreateButton(
    "Roblox MCP",
    "Show or hide the Roblox MCP panel: connection, AI sessions and recent commands.",
    "rbxassetid://83497326633061"
)
statusButton.ClickableWhenViewportHidden = true

local running = false
local connected = false
local connectionThread: thread? = nil

-- Connection state for the toolbar icon and the panel. `state` is one of
-- "stopped" | "connecting" | "connected" | "waiting" (no MCP server yet) |
-- "disconnected" (polls failing); `reason` says why when not connected.
local ICON_CONNECTED    = "rbxassetid://98593193319832" -- green check
local ICON_DISCONNECTED = "rbxassetid://84462340885278" -- red X
local ICON_STOPPED      = "rbxassetid://83497326633061" -- pause

local STATE_ICONS = {
    stopped      = ICON_STOPPED,
    connecting   = ICON_DISCONNECTED,
    waiting      = ICON_DISCONNECTED,
    connected    = ICON_CONNECTED,
    disconnected = ICON_DISCONNECTED,
}

local statusState = "stopped"
local statusReason: string? = nil
local statusVersion = 0 -- bumped on every change; the panel redraws when it moves

local function setStatusVisual(state: string, reason: string?)
    statusState = state
    statusReason = reason
    statusVersion += 1
    local icon = STATE_ICONS[state] or ICON_STOPPED
    pcall(function() statusButton.Icon = icon end)
end

-- Recent commands for the panel's activity list, newest last.
local ACTIVITY_LIMIT = 30
-- `expanded` is set by the panel when the user opens an error to read all of it.
local activity: { { tool: string, seconds: number, err: string?, at: number, who: string?, expanded: boolean? } } = {}
local activityVersion = 0
-- The command running now (os.clock() start, sender "label #tag"), for the
-- panel's Running strip; nil when idle.
local runningCommand: { tool: string, startedAt: number, who: string? }? = nil

-- `who` is the "label #tag" of the session that sent the command, if any.
local function noteActivity(tool: string, seconds: number, err: string?, who: string?)
    table.insert(activity, { tool = tool, seconds = seconds, err = err, at = os.time(), who = who })
    if #activity > ACTIVITY_LIMIT then table.remove(activity, 1) end
    activityVersion += 1
end

-- -- Command watchdog (anti-wedge) --------------------------------------------
-- Handlers run in their own scheduler-managed thread while THIS thread polls a
-- done flag. If a handler never completes (e.g. run_luau require()ing a
-- DataStore/MemoryStore-bound module in Edit mode - the 2026-09-05 wedge), the
-- watchdog returns a TIMEOUT result: the result still gets posted, the poll
-- loop survives, and the broker/MCP client unblocks. The orphaned thread may
-- still finish later - its late finish() is ignored. Control handlers never
-- yield, so there the watchdog is a pure safety net.
-- NOTE: deliberately a done-flag + task.wait poll, NOT a BindableEvent wakeup -
-- task.spawn runs a fast handler to completion BEFORE this thread reaches its
-- wait, so an event fired before anyone waits is LOST (lost-wakeup wedge, seen
-- live 2026-09-05). Polling is race-free; fast handlers never even enter the
-- loop because task.spawn already set done=true synchronously.
local HANDLER_TIMEOUT_S = 600 -- fallback when a command carries no timeout_s
local WATCHDOG_POLL_S = 0.05

local function executeWithTimeout(handler, payload, timeoutS, session: any?)
    local done = false
    local result = nil
    local function finish(r: any)
        if done then return end
        done = true
        result = r
    end
    task.spawn(function()
        if type(session) == "table" then
            sessionByThread[coroutine.running()] = session
        end
        local ok, r = pcall(handler, payload)
        if not ok and string.find(tostring(r), "RECORDING_BUSY", 1, true) then
            finish({ error = tostring(r), code = "RECORDING_BUSY" })
        elseif not ok then
            finish({ error = "handler crashed: " .. tostring(r) })
        elseif type(r) ~= "table" then
            finish({ ok = true })
        else
            finish(r)
        end
    end)
    if not done then
        local deadline = os.clock() + timeoutS
        while not done and os.clock() < deadline do
            task.wait(WATCHDOG_POLL_S)
        end
        if not done then
            finish({
                error = `command timed out after {timeoutS}s - handler still yielding (blocking API such as require/DataStore in Edit mode?). Executor recovered; the orphaned thread may still complete silently.`,
                code = "TIMEOUT",
                timed_out = true,
            })
        end
    end
    return result
end

-- `session` is the command's broker session; only the command loop passes it,
-- so a control command never acts as a session.
local function executeCommand(cmd, session: any?)
    local handler = handlers[cmd.type]
    if not handler then
        return { error = "unknown command: " .. tostring(cmd.type) }
    end
    local payload = cmd.payload or {}
    -- Per-command budget injected by the server (matches the tool's wall-clock
    -- deadline); clamped so a bogus value can neither stall (too long) nor cut
    -- legitimate work (too short).
    local timeoutS = math.clamp(tonumber(payload.timeout_s) or HANDLER_TIMEOUT_S, 10, 3600)
    return executeWithTimeout(handler, payload, timeoutS, session)
end

-- Why a poll failed, in words the user can act on. `isError` is false for "no
-- server yet", the normal state before an AI session starts.
local function describePollError(err: any): (string, boolean)
    local message = tostring(err)
    if string.find(message, "401", 1, true) then
        return "Auth token mismatch: the MCP server rejected this plugin's token. Re-run the roblox-mcp setup, then reload this plugin.", true
    end
    if string.find(message, "ConnectFail", 1, true) or string.find(string.lower(message), "refused", 1, true) then
        return `No MCP server at {SERVER_URL} - it starts when an AI client with roblox-mcp opens a session.`, false
    end
    return message, true
end

-- POST a command result. A result HttpService can't encode (invalid UTF-8, mixed
-- tables...) is swapped for an error, so the caller gets an answer instead of
-- waiting out its timeout.
local function postResult(path: string, id: string, result: any): (boolean, any)
    local encodeOk, body = pcall(function() return HttpService:JSONEncode(result) end)
    if not encodeOk then
        local reason = string.gsub(tostring(body), "[\128-\255]", "?")
        body = HttpService:JSONEncode({
            error = `the result could not be sent as JSON ({reason}) - return valid UTF-8 strings, numbers, booleans and plain tables`,
            code = "UNENCODABLE_RESULT",
        })
    end
    return pcall(function()
        HttpService:PostAsync(SERVER_URL .. path .. id, body, Enum.HttpContentType.ApplicationJson, false, requestHeaders(false))
    end)
end

-- The command loop runs for the plugin's lifetime and idles while paused, so
-- Pause/Resume never leaves two loops polling with one id (the broker would call
-- the window contested and reassign it).
local function loop()
    local lastProblem: string? = nil
    local function markConnected()
        lastProblem = nil
        if running and not connected then
            connected = true
            setStatusVisual("connected")
            print(`[Roblox MCP] Connected to {SERVER_URL}`)
        end
    end
    while true do
        if not running then
            task.wait(PAUSED_INTERVAL)
            continue
        end
        if not connected then
            -- An idle long-poll only returns after ~10 s, so a quick token-checked
            -- request shows the connection first.
            local reachable = pcall(function()
                return HttpService:GetAsync(SERVER_URL .. "/studio/sessions", true, requestHeaders(false))
            end)
            if reachable then markConnected() end
            if not running then continue end
        end
        local startedAt = os.clock()
        local ok, response = pcall(function()
            return HttpService:GetAsync(SERVER_URL .. "/poll", true, requestHeaders(true))
        end)
        if ok then
            markConnected()
            local cmd
            if response and response ~= "" and response ~= "{}" then
                pcall(function() cmd = HttpService:JSONDecode(response) end)
            end
            if type(cmd) == "table" and cmd.id then
                local ranAt = os.clock()
                local result
                if running then
                    local sender = cmd.session
                    runningCommand = {
                        tool = tostring(cmd.type),
                        startedAt = ranAt,
                        who = if type(sender) == "table" and sender.label ~= nil then `{sender.label} #{sender.tag}` else nil,
                    }
                    result = executeCommand(cmd, cmd.session)
                    runningCommand = nil
                else
                    -- Paused while this poll was in flight: answer, don't act.
                    result = { error = "Paused in this Studio window - press Resume in the Roblox MCP panel, then retry.", code = "PAUSED" }
                end
                local seconds = os.clock() - ranAt
                local postOk, postErr = postResult("/result/", cmd.id, result)
                local problem = if result.error ~= nil then tostring(result.error) else nil
                if not postOk then
                    problem = `result not delivered: {tostring(postErr)}`
                    warn(`[Roblox MCP] {cmd.type}: {problem}`)
                end
                local session = cmd.session
                local who = if type(session) == "table" and session.label ~= nil then `{session.label} #{session.tag}` else nil
                noteActivity(tostring(cmd.type), seconds, problem, who)
                -- No wait: fetch the next queued command right away.
            elseif os.clock() - startedAt < 1 then
                -- A quick empty reply rather than a long-poll timeout: don't spin.
                task.wait(POLL_INTERVAL)
            end
        else
            local problem, isError = describePollError(response)
            if running and problem ~= lastProblem then
                lastProblem = problem
                local line = `[Roblox MCP] {connected and "Disconnected - " or ""}{problem}`
                if isError or connected then warn(line) else print(line) end
                connected = false
                setStatusVisual(if isError then "disconnected" else "waiting", problem)
            end
            task.wait(RETRY_INTERVAL)
        end
    end
end

-- -- Control loop --
-- A SECOND, independent poll loop on a short interval. Unlike the command loop
-- (which yields for the full duration of a long handler such as
-- ExecutePlayModeAsync), the control loop only ever dispatches __assign_studio_id
-- / __stop_play - handlers that just SetSetting/mutate an upvalue and return - so
-- it stays responsive during play mode. This is the channel that delivers
-- cross-session play-stop and same-id collision reassignment. It never touches
-- the command loop's `connected` visual. In inline mode the broker 404s
-- /studio/control-poll; the pcall swallows it and the loop idles harmlessly.
local controlThread: thread? = nil

local function controlLoop()
    while true do
        if running then
            local ok, response = pcall(function()
                return HttpService:GetAsync(SERVER_URL .. "/studio/control-poll", true, requestHeaders(false))
            end)
            if ok and response and response ~= "" and response ~= "{}" then
                local decoded
                local decodeOk = pcall(function() decoded = HttpService:JSONDecode(response) end)
                if decodeOk and decoded and decoded.id then
                    postResult("/studio/result/", decoded.id, executeCommand(decoded))
                end
            end
            task.wait(CONTROL_POLL_INTERVAL)
        else
            task.wait(PAUSED_INTERVAL)
        end
    end
end

-- ---------------------------------------------------------------------------
-- Roblox MCP dock panel ("Run Console" design)
-- A header (status pill, Live dot, Pause/Resume, this window's label and why it
-- is not connected), a Running strip while a command runs, the AI sessions this
-- window can connect (several at once; connected ones are cards; click a session
-- to connect it via POST /studio/pair, click a card to disconnect that one), and
-- recent commands on a timeline rail (failed ones open into an error card). Colors follow the
-- Studio theme. While the panel is open and connected, GET /studio/sessions
-- refreshes the list every SESSIONS_POLL_INTERVAL; rows are updated in place.
-- ---------------------------------------------------------------------------
-- The panel is a do ... end block like the tool sections (Luau's 200-local
-- limit; the chunk can peak inside this block, so widgets live in the `ui`
-- table); these are the names the code after it needs.
local panel: DockWidgetPluginGui
local pauseButton: TextButton
local sessionsDueAt = 0 -- os.clock() time of the next /studio/sessions fetch
local panelThread: thread? = nil
local panelLoop: () -> ()
do
local SESSIONS_POLL_INTERVAL = 1.5
local PANEL_TICK = 0.25

-- selene: allow(deprecated) -- the Async variant yields; keep the synchronous call Studio still supports
-- The widget id stays "MultiAISessionPicker" so Studio keeps its saved dock
-- position. It opens on first use; after that Studio restores whether it was open.
panel = plugin:CreateDockWidgetPluginGui(
    "MultiAISessionPicker",
    DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Right, true, false, 300, 480, 240, 320)
)
panel.Title = `Roblox MCP v{PLUGIN_VERSION}`
panel.Name = "RobloxMCPPanel"

-- Theme colors, re-read when the Studio theme changes. Text colors come from
-- the Studio theme; surfaces are mixed from its background, and the status hues
-- are fixed per light/dark so they stay readable on both.
local function themeColor(name: string, fallback: Color3): Color3
    local ok, color = pcall(function()
        return (settings() :: any).Studio.Theme:GetColor(
            (Enum.StudioStyleGuideColor :: any)[name],
            Enum.StudioStyleGuideModifier.Default
        )
    end)
    return if ok and typeof(color) == "Color3" then color else fallback
end

local palette: { [string]: Color3 } = {}

local function readPalette()
    local bg = themeColor("MainBackground", Color3.fromRGB(46, 46, 46))
    local dark = bg.R * 0.299 + bg.G * 0.587 + bg.B * 0.114 < 0.5
    local white, black = Color3.new(1, 1, 1), Color3.new(0, 0, 0)
    local surface = if dark then bg else bg:Lerp(black, 0.03)
    local blue = if dark then Color3.fromRGB(68, 147, 248) else Color3.fromRGB(9, 105, 218)
    palette = {
        surface = surface,
        raised = if dark then bg:Lerp(white, 0.05) else bg,
        hover = if dark then bg:Lerp(white, 0.08) else bg:Lerp(black, 0.06),
        stroke = if dark then bg:Lerp(white, 0.13) else Color3.fromRGB(216, 222, 228),
        text = themeColor("MainText", Color3.fromRGB(230, 230, 230)),
        sub = themeColor("SubText", Color3.fromRGB(170, 170, 170)),
        dim = themeColor("DimmedText", Color3.fromRGB(125, 125, 125)),
        blue = blue,
        green = if dark then Color3.fromRGB(63, 185, 80) else Color3.fromRGB(26, 127, 55),
        amber = if dark then Color3.fromRGB(210, 153, 34) else Color3.fromRGB(154, 103, 0),
        red = if dark then Color3.fromRGB(248, 81, 73) else Color3.fromRGB(207, 34, 46),
        blueTint = surface:Lerp(blue, 0.12),
        white = white,
    }
end
readPalette()

-- Static instances repainted on a theme change.
local themed: { { instance: Instance, property: string, key: string } } = {}

local function paint(instance: Instance, property: string, key: string)
    table.insert(themed, { instance = instance, property = property, key = key })
    local target: any = instance
    target[property] = palette[key]
end

local function newLabel(parent: Instance?, textSize: number, font: Enum.Font): TextLabel
    local label = Instance.new("TextLabel")
    label.BackgroundTransparency = 1
    label.BorderSizePixel = 0
    label.Font = font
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

local function newCorner(parent: Instance, radius: number)
    local corner = Instance.new("UICorner")
    corner.CornerRadius = UDim.new(0, radius)
    corner.Parent = parent
end

local function newStroke(parent: Instance): UIStroke
    local stroke = Instance.new("UIStroke")
    stroke.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
    stroke.Thickness = 1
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

-- A list layout: vertical unless `horizontal`, children in LayoutOrder.
local function newList(parent: Instance, spacing: number, horizontal: boolean?): UIListLayout
    local layout = Instance.new("UIListLayout")
    layout.SortOrder = Enum.SortOrder.LayoutOrder
    layout.Padding = UDim.new(0, spacing)
    if horizontal then
        layout.FillDirection = Enum.FillDirection.Horizontal
        layout.VerticalAlignment = Enum.VerticalAlignment.Center
    end
    layout.Parent = parent
    return layout
end

-- A small round dot.
local function newDot(parent: Instance, size: number): Frame
    local dot = newFrame(parent, UDim2.fromOffset(size, size))
    dot.BackgroundTransparency = 0
    newCorner(dot, math.ceil(size / 2))
    return dot
end

-- Width in pixels of one line of `text`.
local function textWidth(text: string, size: number, font: Enum.Font): number
    return math.ceil(game:GetService("TextService"):GetTextSize(text, size, font, Vector2.new(4000, 100)).X)
end

-- RichText helpers: escape the markup characters; wrap text in a color.
local function richEscape(text: string): string
    return (string.gsub(text, "[&<>\"']", {
        ["&"] = "&amp;", ["<"] = "&lt;", [">"] = "&gt;", ['"'] = "&quot;", ["'"] = "&apos;",
    }))
end

local function richColor(text: string, color: Color3): string
    return `<font color="#{color:ToHex()}">{text}</font>`
end

-- Widgets the render functions update, by name.
local ui: { [string]: any } = {}

ui.root = newFrame(panel, UDim2.fromScale(1, 1))
ui.root.BackgroundTransparency = 0
paint(ui.root, "BackgroundColor3", "surface")

-- -- Top: header, window label, reason, Running strip (fixed; the rest scrolls) --
local top = newFrame(ui.root, UDim2.fromScale(1, 0))
top.AutomaticSize = Enum.AutomaticSize.Y
newPadding(top, 10, 10, 0, 10)
newList(top, 6)

do
    local header = newFrame(top, UDim2.new(1, 0, 0, 28))
    header.LayoutOrder = 1

    -- Status pill: a dot and the state in capitals, tinted with the state's hue.
    local pill = newFrame(header, UDim2.fromOffset(0, 20))
    pill.AnchorPoint = Vector2.new(0, 0.5)
    pill.Position = UDim2.fromScale(0, 0.5)
    pill.AutomaticSize = Enum.AutomaticSize.X
    pill.BackgroundTransparency = 0
    newCorner(pill, 4)
    newPadding(pill, 0, 7, 0, 7)
    newList(pill, 5, true)
    ui.pill = pill
    ui.pillStroke = newStroke(pill)
    ui.pillDot = newDot(pill, 6)
    ui.pillDotStroke = newStroke(ui.pillDot)
    ui.pillText = newLabel(pill, 10, Enum.Font.BuilderSansBold)
    ui.pillText.LayoutOrder = 1
    ui.pillText.Size = UDim2.fromScale(0, 1)
    ui.pillText.AutomaticSize = Enum.AutomaticSize.X
    ui.pillText.TextTruncate = Enum.TextTruncate.None

    -- Right side: the Live dot and Pause/Resume.
    local right = newFrame(header, UDim2.fromScale(0, 1))
    right.AnchorPoint = Vector2.new(1, 0)
    right.Position = UDim2.fromScale(1, 0)
    right.AutomaticSize = Enum.AutomaticSize.X
    local rightLayout = newList(right, 8, true)
    rightLayout.HorizontalAlignment = Enum.HorizontalAlignment.Right

    local live = newFrame(right, UDim2.fromScale(0, 1))
    live.AutomaticSize = Enum.AutomaticSize.X
    newList(live, 5, true)
    ui.liveDot = newDot(live, 6)
    ui.livePulse = game:GetService("TweenService"):Create(
        ui.liveDot,
        TweenInfo.new(0.9, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true),
        { BackgroundTransparency = 0.65 }
    )
    ui.liveText = newLabel(live, 11, Enum.Font.BuilderSans)
    ui.liveText.LayoutOrder = 1
    ui.liveText.Size = UDim2.fromScale(0, 1)
    ui.liveText.AutomaticSize = Enum.AutomaticSize.X
    ui.liveText.TextTruncate = Enum.TextTruncate.None
    paint(ui.liveText, "TextColor3", "sub")

    -- Pause is a square icon button (two bars); Resume is a filled blue button.
    pauseButton = Instance.new("TextButton")
    pauseButton.LayoutOrder = 1
    pauseButton.Size = UDim2.fromOffset(24, 24)
    pauseButton.AutomaticSize = Enum.AutomaticSize.X
    pauseButton.AutoButtonColor = false
    pauseButton.BorderSizePixel = 0
    pauseButton.Text = ""
    pauseButton.Parent = right
    newCorner(pauseButton, 6)
    ui.pausePadding = Instance.new("UIPadding")
    ui.pausePadding.Parent = pauseButton
    ui.pauseStroke = newStroke(pauseButton)
    local pauseLayout = newList(pauseButton, 0, true)
    pauseLayout.HorizontalAlignment = Enum.HorizontalAlignment.Center
    ui.pauseBars = newFrame(pauseButton, UDim2.fromOffset(8, 10))
    ui.pauseBarLeft = newFrame(ui.pauseBars, UDim2.fromOffset(3, 10))
    ui.pauseBarLeft.BackgroundTransparency = 0
    ui.pauseBarRight = newFrame(ui.pauseBars, UDim2.fromOffset(3, 10))
    ui.pauseBarRight.Position = UDim2.fromOffset(5, 0)
    ui.pauseBarRight.BackgroundTransparency = 0
    ui.pauseLabel = newLabel(pauseButton, 12, Enum.Font.BuilderSansBold)
    ui.pauseLabel.LayoutOrder = 1
    ui.pauseLabel.Size = UDim2.fromOffset(0, 24)
    ui.pauseLabel.AutomaticSize = Enum.AutomaticSize.X
    ui.pauseLabel.TextTruncate = Enum.TextTruncate.None
    ui.pauseLabel.Text = "Resume"
    pauseButton.MouseEnter:Connect(function() ui.pauseHover = true; ui.renderPause() end)
    pauseButton.MouseLeave:Connect(function() ui.pauseHover = false; ui.renderPause() end)

    ui.window = newLabel(top, 11, Enum.Font.BuilderSans)
    ui.window.LayoutOrder = 2
    ui.window.Size = UDim2.new(1, 0, 0, 14)
    paint(ui.window, "TextColor3", "dim")

    ui.reason = newLabel(top, 11, Enum.Font.BuilderSans)
    ui.reason.LayoutOrder = 3
    ui.reason.Size = UDim2.fromScale(1, 0)
    ui.reason.AutomaticSize = Enum.AutomaticSize.Y
    ui.reason.TextWrapped = true
    ui.reason.TextTruncate = Enum.TextTruncate.None
end

-- Running strip: a spinner, the command running now, and how long it has run.
do
    local strip = newFrame(top, UDim2.new(1, 0, 0, 28))
    strip.BackgroundTransparency = 0
    strip.LayoutOrder = 4
    strip.Visible = false
    newCorner(strip, 4)
    paint(strip, "BackgroundColor3", "blueTint")
    ui.run = strip
    local bar = newFrame(strip, UDim2.new(0, 2, 1, 0))
    bar.BackgroundTransparency = 0
    newCorner(bar, 1)
    paint(bar, "BackgroundColor3", "blue")

    -- The spinner is a ring whose stroke gradient is bright on one half; turning
    -- the gradient turns the bright arc.
    local ring = newFrame(strip, UDim2.fromOffset(12, 12))
    ring.AnchorPoint = Vector2.new(0, 0.5)
    ring.Position = UDim2.new(0, 11, 0.5, 0)
    newCorner(ring, 6)
    local ringStroke = newStroke(ring)
    ringStroke.Thickness = 2
    paint(ringStroke, "Color", "blue")
    local arc = Instance.new("UIGradient")
    arc.Transparency = NumberSequence.new({
        NumberSequenceKeypoint.new(0, 0),
        NumberSequenceKeypoint.new(0.5, 0),
        NumberSequenceKeypoint.new(0.501, 0.8),
        NumberSequenceKeypoint.new(1, 0.8),
    })
    arc.Parent = ringStroke
    ui.runArc = arc
    ui.runSpin = game:GetService("TweenService"):Create(
        arc,
        TweenInfo.new(0.9, Enum.EasingStyle.Linear, Enum.EasingDirection.In, -1, false),
        { Rotation = 360 }
    )

    ui.runTool = newLabel(strip, 12, Enum.Font.BuilderSansBold)
    ui.runTool.Position = UDim2.fromOffset(31, 0)
    ui.runTool.Size = UDim2.new(1, -96, 1, 0)
    ui.runTool.RichText = true
    paint(ui.runTool, "TextColor3", "text")

    ui.runElapsed = newLabel(strip, 12, Enum.Font.BuilderSans)
    ui.runElapsed.AnchorPoint = Vector2.new(1, 0)
    ui.runElapsed.Position = UDim2.new(1, -10, 0, 0)
    ui.runElapsed.Size = UDim2.new(0, 56, 1, 0)
    ui.runElapsed.TextXAlignment = Enum.TextXAlignment.Right
    ui.runElapsed.RichText = true
    paint(ui.runElapsed, "TextColor3", "text")
end

-- -- Scrolling content: sessions and activity --
local content = Instance.new("ScrollingFrame")
content.BackgroundTransparency = 1
content.BorderSizePixel = 0
content.ScrollBarThickness = 4
content.ScrollingDirection = Enum.ScrollingDirection.Y
content.CanvasSize = UDim2.new()
content.AutomaticCanvasSize = Enum.AutomaticSize.Y
content.Parent = ui.root
paint(content, "ScrollBarImageColor3", "dim")
newList(content, 6)
newPadding(content, 10, 10, 12, 10)

-- Keep the scrolling content right under the top, whose height follows the status.
do
    local function layoutContent()
        local height = top.AbsoluteSize.Y
        content.Position = UDim2.fromOffset(0, height)
        content.Size = UDim2.new(1, 0, 1, -height)
    end
    top:GetPropertyChangedSignal("AbsoluteSize"):Connect(layoutContent)
    layoutContent()
end

-- A section heading in small capitals; returns the label on its right.
local function sectionHead(order: number, text: string): TextLabel
    local row = newFrame(content, UDim2.new(1, 0, 0, 22))
    row.LayoutOrder = order
    local heading = newLabel(row, 10, Enum.Font.BuilderSansBold)
    heading.Size = UDim2.fromScale(0.6, 1)
    heading.TextYAlignment = Enum.TextYAlignment.Bottom
    heading.Text = text
    paint(heading, "TextColor3", "dim")
    local right = newLabel(row, 11, Enum.Font.BuilderSansMedium)
    right.AnchorPoint = Vector2.new(1, 0)
    right.Position = UDim2.fromScale(1, 0)
    right.Size = UDim2.fromScale(0.4, 1)
    right.TextXAlignment = Enum.TextXAlignment.Right
    right.TextYAlignment = Enum.TextYAlignment.Bottom
    paint(right, "TextColor3", "blue")
    return right
end

local function note(order: number): TextLabel
    local label = newLabel(content, 12, Enum.Font.BuilderSans)
    label.LayoutOrder = order
    label.Size = UDim2.fromScale(1, 0)
    label.AutomaticSize = Enum.AutomaticSize.Y
    label.TextWrapped = true
    label.TextTruncate = Enum.TextTruncate.None
    paint(label, "TextColor3", "dim")
    return label
end

ui.sessionsCount = sectionHead(1, "SESSIONS")
ui.sessionsHint = note(2)
ui.sessionsHint.Text = "Click a session to connect it. Several can work in this window at once."
ui.sessionsList = newFrame(content, UDim2.fromScale(1, 0))
ui.sessionsList.AutomaticSize = Enum.AutomaticSize.Y
ui.sessionsList.LayoutOrder = 3
newList(ui.sessionsList, 2)
ui.sessionsEmpty = note(4)

newFrame(content, UDim2.new(1, 0, 0, 6)).LayoutOrder = 5

do
    local clearLabel = sectionHead(6, "ACTIVITY")
    clearLabel.Text = "Clear"
    local clear = Instance.new("TextButton")
    clear.BackgroundTransparency = 1
    clear.Text = ""
    clear.Size = UDim2.fromScale(1, 1)
    clear.Parent = clearLabel
    clear.Activated:Connect(function()
        table.clear(activity)
        activityVersion += 1
    end)
    ui.clear = clearLabel

    -- The rail: a vertical line behind the round badges of the activity rows.
    local wrap = newFrame(content, UDim2.fromScale(1, 0))
    wrap.AutomaticSize = Enum.AutomaticSize.Y
    wrap.LayoutOrder = 7
    ui.railLine = newFrame(wrap, UDim2.new(0, 1, 1, -14))
    ui.railLine.Position = UDim2.fromOffset(9, 7)
    ui.railLine.BackgroundTransparency = 0
    paint(ui.railLine, "BackgroundColor3", "stroke")
    ui.activityList = newFrame(wrap, UDim2.fromScale(1, 0))
    ui.activityList.AutomaticSize = Enum.AutomaticSize.Y
    newPadding(ui.activityList, 0, 0, 0, 24)
    newList(ui.activityList, 6)
    ui.activityEmpty = note(8)
    ui.activityEmpty.Text = "Commands from your AI client show up here."
end

-- -- Header and Running strip --
-- Set by fetchSessions: true when the server answered that it has no session
-- list (an inline, single-session server). Read by renderStatus.
local sessionsShown = { inline = false }

local renderStatus: () -> ()
do
-- Pill text and hue per state; `ring` draws the dot as an outline.
local STATES: { [string]: { text: string, hue: string, ring: boolean? } } = {
    connected = { text = "CONNECTED", hue = "green" },
    connecting = { text = "CONNECTING", hue = "amber", ring = true },
    waiting = { text = "WAITING", hue = "amber", ring = true },
    disconnected = { text = "OFFLINE", hue = "red" },
    stopped = { text = "PAUSED", hue = "dim" },
}

function ui.renderPause()
    local hover = ui.pauseHover == true
    ui.pauseBars.Visible = running
    ui.pauseLabel.Visible = not running
    ui.pausePadding.PaddingLeft = UDim.new(0, if running then 0 else 10)
    ui.pausePadding.PaddingRight = UDim.new(0, if running then 0 else 10)
    pauseButton.BackgroundColor3 = if not running then palette.blue elseif hover then palette.hover else palette.raised
    ui.pauseStroke.Color = if running then palette.stroke else palette.blue
    ui.pauseBarLeft.BackgroundColor3 = palette.sub
    ui.pauseBarRight.BackgroundColor3 = palette.sub
    ui.pauseLabel.TextColor3 = palette.white
    pauseButton.BackgroundTransparency = if not running and hover then 0.15 else 0
end

function renderStatus()
    local state = STATES[statusState] or STATES.waiting
    local hue = palette[state.hue]
    ui.pill.BackgroundColor3 = palette.surface:Lerp(hue, 0.15)
    ui.pillStroke.Color = palette.surface:Lerp(hue, 0.45)
    ui.pillText.Text = state.text
    ui.pillText.TextColor3 = hue
    ui.pillDot.BackgroundTransparency = if state.ring then 1 else 0
    ui.pillDot.BackgroundColor3 = hue
    ui.pillDotStroke.Enabled = state.ring == true
    ui.pillDotStroke.Color = hue

    local live = statusState == "connected"
    ui.liveText.Text = if live then "Live" elseif statusState == "stopped" then "Paused" else "Idle"
    ui.liveDot.BackgroundColor3 = if live then palette.green else palette.dim
    if live ~= (ui.livePlaying == true) then
        ui.livePlaying = live
        ui.liveDot.BackgroundTransparency = 0
        if live then ui.livePulse:Play() else ui.livePulse:Cancel() end
    end
    ui.renderPause()

    ui.window.Text = `This window \u{B7} {studioLabel}`
    local reason = if statusState == "stopped" then "AI clients can't use this window until you resume."
        elseif statusState == "connected" and sessionsShown.inline then "Single-session server: every AI request comes to this window."
        else statusReason
    ui.reason.Visible = reason ~= nil
    ui.reason.Text = reason or ""
    ui.reason.TextColor3 = if statusState == "disconnected" then palette.red else palette.sub
end
end

-- The Running strip; called every panel tick so the time keeps moving. A
-- command started before Pause still runs to the end, so it shows as finishing.
local function renderRunning()
    local current = runningCommand
    local show = current ~= nil
    if show ~= ui.run.Visible then
        ui.run.Visible = show
        if show then
            ui.runArc.Rotation = 0
            ui.runSpin:Play()
        else
            ui.runSpin:Cancel()
        end
    end
    if current then
        local tool = richEscape(current.tool)
        local suffix = if not running then "finishing" elseif current.who then richEscape(current.who) else nil
        ui.runTool.Text = if suffix then `{tool} {richColor(suffix, palette.dim)}` else tool
        local seconds = os.clock() - current.startedAt
        ui.runElapsed.Text = if seconds < 60 then `{string.format("%.1f", seconds)}{richColor(" s", palette.dim)}`
            else `{math.floor(seconds / 60)}m {math.floor(seconds % 60)}{richColor("s", palette.dim)}`
    end
end

-- -- AI sessions --
-- Sessions connected to this window are cards; the others are compact rows.
type SessionRow = {
    id: string,
    name: string,
    path: string?,
    button: TextButton,
    stroke: UIStroke,
    tile: TextLabel,
    badge: Frame,
    badgeStroke: UIStroke,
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

local paintSessionRow: (row: SessionRow) -> ()
do
-- Tile colors with white letters, one per session (picked from its label).
local TILE_COLORS = {
    Color3.fromRGB(217, 130, 43), Color3.fromRGB(122, 92, 214), Color3.fromRGB(43, 158, 107),
    Color3.fromRGB(194, 71, 122), Color3.fromRGB(59, 130, 196), Color3.fromRGB(138, 109, 59),
    Color3.fromRGB(64, 148, 148), Color3.fromRGB(181, 84, 58),
}

function paintSessionRow(row: SessionRow)
    local waiting = pending ~= nil and pending.id == row.id
    local width = row.button.AbsoluteSize.X
    if width <= 0 then width = math.max(ui.sessionsList.AbsoluteSize.X, 200) end
    local hash = 0
    for index = 1, #row.id do hash = (hash * 31 + string.byte(row.id, index)) % 65521 end
    row.tile.BackgroundColor3 = TILE_COLORS[hash % #TILE_COLORS + 1]
    row.tile.Text = string.upper(string.match(row.name, utf8.charpattern) or "?")
    row.nameLabel.Text = row.name
    row.nameLabel.TextColor3 = palette.text
    row.pathLabel.TextColor3 = palette.dim

    -- chip: text, size, font, text color, fill (nil = none), outline (nil = none)
    local text: string, size: number, font: Enum.Font, color: Color3, fill: Color3?, outline: Color3?
    if row.active then
        if waiting then
            text, color, outline = "DISCONNECTING", palette.dim, palette.stroke
        elseif row.hovered then
            text, color, outline = "DISCONNECT", palette.red, palette.raised:Lerp(palette.red, 0.5)
        else
            text, color, outline = "THIS WINDOW", palette.blue, palette.raised:Lerp(palette.blue, 0.5)
        end
        size, font = 9, Enum.Font.BuilderSansBold
    elseif waiting then
        text, size, font, color = "Connecting...", 11, Enum.Font.BuilderSansMedium, palette.amber
    elseif row.inUse then
        text, size, font, color, fill = "In use \u{B7} Take over", 11, Enum.Font.BuilderSans, palette.sub, palette.hover
        if width < 270 then text = "Take over" end
    else
        text, size, font, color = "Connect", 11, Enum.Font.BuilderSansMedium, palette.text
        outline = palette.stroke
        fill = if row.hovered then palette.raised else nil
    end
    local chipWidth = textWidth(text, size, font) + (if fill or outline then 16 else 2)
    row.chip.Text = text
    row.chip.TextSize = size
    row.chip.Font = font
    row.chip.TextColor3 = color
    row.chip.BackgroundTransparency = if fill then 0 else 1
    row.chip.BackgroundColor3 = fill or palette.surface
    row.chip.Size = UDim2.fromOffset(chipWidth, if row.active then 18 else 22)
    row.chipStroke.Enabled = outline ~= nil
    row.chipStroke.Color = outline or palette.stroke

    -- Corner badge on the tile: green = driving here, amber = connecting, grey = in use.
    local badge = if row.active then palette.green elseif waiting then palette.amber elseif row.inUse then palette.dim else nil
    row.badge.Visible = badge ~= nil
    row.badge.BackgroundColor3 = badge or palette.dim
    row.badgeStroke.Color = if row.active then palette.raised else palette.surface

    if row.active then
        -- Card: 22 px tile, name over path, tag on the right.
        row.button.Size = UDim2.new(1, 0, 0, 50)
        row.button.BackgroundTransparency = 0
        row.button.BackgroundColor3 = palette.raised
        row.stroke.Enabled = true
        row.stroke.Color = palette.blue
        row.tile.Size = UDim2.fromOffset(22, 22)
        row.tile.Position = UDim2.new(0, 10, 0.5, 0)
        row.tile.TextSize = 11
        local textWidthLeft = width - 40 - chipWidth - 18
        row.nameLabel.Font = Enum.Font.BuilderSansBold
        row.nameLabel.TextSize = 13
        row.nameLabel.Position = UDim2.fromOffset(40, 8)
        row.nameLabel.Size = UDim2.fromOffset(textWidthLeft, 18)
        row.pathLabel.Visible = true
        row.pathLabel.Text = row.path or "AI session"
        row.pathLabel.Position = UDim2.fromOffset(40, 27)
        row.pathLabel.Size = UDim2.fromOffset(textWidthLeft, 14)
        row.chip.Position = UDim2.new(1, -10, 0.5, 0)
    else
        -- Row: 18 px tile, name then path on one line, action on the right.
        row.button.Size = UDim2.new(1, 0, 0, 30)
        row.button.BackgroundTransparency = if row.hovered then 0 else 1
        row.button.BackgroundColor3 = palette.hover
        row.stroke.Enabled = false
        row.tile.Size = UDim2.fromOffset(18, 18)
        row.tile.Position = UDim2.new(0, 4, 0.5, 0)
        row.tile.TextSize = 10
        local available = width - 30 - chipWidth - 10
        local nameWidth = math.min(textWidth(row.name, 12, Enum.Font.BuilderSansMedium) + 2, math.max(available * 0.6, 60))
        row.nameLabel.Font = Enum.Font.BuilderSansMedium
        row.nameLabel.TextSize = 12
        row.nameLabel.Position = UDim2.fromOffset(30, 7)
        row.nameLabel.Size = UDim2.fromOffset(nameWidth, 16)
        local pathWidth = available - nameWidth - 6
        row.pathLabel.Visible = pathWidth >= 30 and row.path ~= nil
        row.pathLabel.Text = row.path or ""
        row.pathLabel.Position = UDim2.fromOffset(30 + nameWidth + 6, 8)
        row.pathLabel.Size = UDim2.fromOffset(pathWidth, 14)
        row.chip.Position = UDim2.new(1, -4, 0.5, 0)
    end
end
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
            HttpService:PostAsync(SERVER_URL .. "/studio/pair", payload, Enum.HttpContentType.ApplicationJson, false, requestHeaders(false))
        end)
        if pending == mine and mine then mine.settledAt = os.clock() end
        sessionsDueAt = 0 -- show the new pairing on the next panel tick
    end)
end

local function sessionRow(id: string): SessionRow
    local existing = sessionRows[id]
    if existing then return existing end
    local button = Instance.new("TextButton")
    button.AutoButtonColor = false
    button.BorderSizePixel = 0
    button.Text = ""
    newCorner(button, 6)
    local tile = newLabel(button, 10, Enum.Font.BuilderSansBold)
    tile.AnchorPoint = Vector2.new(0, 0.5)
    tile.BackgroundTransparency = 0
    tile.TextXAlignment = Enum.TextXAlignment.Center
    tile.TextTruncate = Enum.TextTruncate.None
    tile.TextColor3 = Color3.new(1, 1, 1)
    newCorner(tile, 5)
    local badge = newDot(tile, 8)
    badge.AnchorPoint = Vector2.new(0.5, 0.5)
    badge.Position = UDim2.fromScale(1, 1)
    local badgeStroke = newStroke(badge)
    badgeStroke.Thickness = 2
    local chip = newLabel(button, 11, Enum.Font.BuilderSansMedium)
    chip.AnchorPoint = Vector2.new(1, 0.5)
    chip.TextXAlignment = Enum.TextXAlignment.Center
    chip.TextTruncate = Enum.TextTruncate.None
    newCorner(chip, 4)
    local row: SessionRow = {
        id = id,
        name = id,
        path = nil,
        button = button,
        stroke = newStroke(button),
        tile = tile,
        badge = badge,
        badgeStroke = badgeStroke,
        nameLabel = newLabel(button, 12, Enum.Font.BuilderSansMedium),
        pathLabel = newLabel(button, 11, Enum.Font.BuilderSans),
        chip = chip,
        chipStroke = newStroke(chip),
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
    button:GetPropertyChangedSignal("AbsoluteSize"):Connect(function()
        if button.AbsoluteSize.X > 0 then paintSessionRow(row) end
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
    ui.sessionsCount.Text = if #sessions > 0 then tostring(#sessions) else ""
    ui.sessionsHint.Visible = #sessions > 0 and not anyActive
    ui.sessionsEmpty.Visible = #sessions == 0
    ui.sessionsEmpty.Text = if not running then "Paused. Resume to see AI sessions."
        elseif not connected then "AI sessions show up once an MCP server is running."
        elseif data == nil then "This MCP server runs in single-session (inline) mode, so there are no sessions to pick."
        else "No AI clients yet. Open one that has roblox-mcp and it shows up here."
end

local function fetchSessions()
    local askedAt = os.clock()
    local ok, response = pcall(function()
        return HttpService:GetAsync(SERVER_URL .. "/studio/sessions", true, requestHeaders(false))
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
    badge: Frame,
    badgeStroke: UIStroke,
    okMark: Frame,
    failMark: TextLabel,
    title: TextLabel,
    time: TextLabel,
    card: Frame,
    errText: TextBox,
    toggle: TextButton,
    entry: any,
    overflows: boolean,
}

local activityRows: { ActivityRow } = {}

local function activityRow(index: number): ActivityRow
    local existing = activityRows[index]
    if existing then return existing end
    local frame = newFrame(nil, UDim2.fromScale(1, 0))
    frame.AutomaticSize = Enum.AutomaticSize.Y
    frame.LayoutOrder = index
    newList(frame, 4)
    local line = newFrame(frame, UDim2.new(1, 0, 0, 20))

    -- The badge on the rail: a small dot when it worked, "!" when it failed.
    local badge = newDot(line, 18)
    badge.AnchorPoint = Vector2.new(0, 0.5)
    badge.Position = UDim2.new(0, -24, 0.5, 0)
    local badgeStroke = newStroke(badge)
    local okMark = newDot(badge, 6)
    okMark.AnchorPoint = Vector2.new(0.5, 0.5)
    okMark.Position = UDim2.fromScale(0.5, 0.5)
    local failMark = newLabel(badge, 12, Enum.Font.BuilderSansBold)
    failMark.Size = UDim2.fromScale(1, 1)
    failMark.TextXAlignment = Enum.TextXAlignment.Center
    failMark.TextTruncate = Enum.TextTruncate.None
    failMark.Text = "!"

    local title = newLabel(line, 12, Enum.Font.BuilderSansBold)
    title.Size = UDim2.new(1, -64, 1, 0)
    title.RichText = true
    local time = newLabel(line, 11, Enum.Font.BuilderSans)
    time.AnchorPoint = Vector2.new(1, 0)
    time.Position = UDim2.fromScale(1, 0)
    time.Size = UDim2.new(0, 60, 1, 0)
    time.TextXAlignment = Enum.TextXAlignment.Right
    time.RichText = true

    -- The error card: a red bar on the left; the text can be selected and copied.
    local card = newFrame(frame, UDim2.fromScale(1, 0))
    card.AutomaticSize = Enum.AutomaticSize.Y
    card.LayoutOrder = 1
    card.BackgroundTransparency = 0
    newCorner(card, 6)
    local cardStroke = newStroke(card)
    paint(card, "BackgroundColor3", "raised")
    paint(cardStroke, "Color", "stroke")
    local bar = newFrame(card, UDim2.new(0, 2, 1, 0))
    bar.BackgroundTransparency = 0
    newCorner(bar, 1)
    paint(bar, "BackgroundColor3", "red")
    local body = newFrame(card, UDim2.fromScale(1, 0))
    body.AutomaticSize = Enum.AutomaticSize.Y
    newPadding(body, 6, 8, 6, 10)
    newList(body, 3)
    local errText = Instance.new("TextBox")
    errText.BackgroundTransparency = 1
    errText.BorderSizePixel = 0
    errText.TextEditable = false
    errText.ClearTextOnFocus = false
    errText.Font = Enum.Font.BuilderSans
    errText.TextSize = 11
    errText.TextWrapped = true
    errText.TextXAlignment = Enum.TextXAlignment.Left
    errText.TextYAlignment = Enum.TextYAlignment.Top
    errText.Size = UDim2.fromScale(1, 0)
    errText.Parent = body
    paint(errText, "TextColor3", "text")
    local toggle = Instance.new("TextButton")
    toggle.LayoutOrder = 1
    toggle.BackgroundTransparency = 1
    toggle.Font = Enum.Font.BuilderSansMedium
    toggle.TextSize = 11
    toggle.Size = UDim2.fromOffset(0, 14)
    toggle.AutomaticSize = Enum.AutomaticSize.X
    toggle.Parent = body
    paint(toggle, "TextColor3", "blue")

    frame.Parent = ui.activityList
    local row: ActivityRow = {
        frame = frame, badge = badge, badgeStroke = badgeStroke, okMark = okMark, failMark = failMark,
        title = title, time = time, card = card, errText = errText, toggle = toggle,
        entry = nil, overflows = false,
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
local ERROR_TEXT_LIMIT = 4000 -- characters shown when an error is opened
local CLAMP_LINES = 3

local function formatDuration(seconds: number): string
    if seconds < 1 then return `{math.round(seconds * 1000)} ms` end
    if seconds < 10 then return string.format("%.1f s", seconds) end
    if seconds < 60 then return `{math.floor(seconds)} s` end
    return `{math.floor(seconds / 60)}m {math.floor(seconds % 60)}s`
end

-- Newest first, in a fixed pool of rows: only text, colors and sizes change.
function renderActivity()
    local count = #activity
    local textService = game:GetService("TextService")
    local listWidth = ui.activityList.AbsoluteSize.X
    -- the error text width: the list minus the rail column and the card padding
    local textWidthAvailable = math.max((if listWidth > 0 then listWidth else 240) - 24 - 18, 40)
    local lineHeight = textService:GetTextSize("A", 11, Enum.Font.BuilderSans, Vector2.new(1e4, 1e4)).Y
    for index = 1, math.max(count, #activityRows) do
        local entry = activity[count - index + 1]
        if entry then
            local row = activityRow(index)
            row.entry = entry
            row.frame.Visible = true
            local failed = entry.err ~= nil
            row.badge.BackgroundColor3 = palette.surface
            row.badgeStroke.Color = if failed then palette.red else palette.stroke
            row.okMark.Visible = not failed
            row.okMark.BackgroundColor3 = palette.sub
            row.failMark.Visible = failed
            row.failMark.TextColor3 = palette.red
            row.title.TextColor3 = palette.text
            -- who sent it ("label #tag"), when a broker session did
            local who = if entry.who then `{entry.who} \u{B7} ` else ""
            row.title.Text = `{richEscape(entry.tool)} {richColor(richEscape(who) .. formatDuration(entry.seconds), palette.dim)}`
            local t = os.date("*t", entry.at)
            row.time.TextColor3 = palette.sub
            row.time.Text = `{string.format("%02d:%02d", t.hour, t.min)}{richColor(string.format(":%02d", t.sec), palette.dim)}`
            row.card.Visible = failed
            row.overflows = false
            if entry.err then
                local err = entry.err
                if #err > ERROR_TEXT_LIMIT then err = string.sub(err, 1, ERROR_TEXT_LIMIT) .. "..." end
                local full = textService:GetTextSize(err, 11, Enum.Font.BuilderSans, Vector2.new(textWidthAvailable, 1e5)).Y
                local overflows = full > lineHeight * CLAMP_LINES + 1
                local collapsed = overflows and entry.expanded ~= true
                row.overflows = overflows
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
    ui.railLine.Visible = count > 0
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

-- Redraws only what changed, and only while the panel is open.
function panelLoop()
    local shownStatus, shownActivity = -1, -1
    local shownWidth = 0
    local lastError: string? = nil
    while true do
        if panel.Enabled then
            local ok, err = pcall(function()
                if os.clock() >= sessionsDueAt then
                    sessionsDueAt = os.clock() + SESSIONS_POLL_INTERVAL
                    if running and connected then fetchSessions() else renderSessions(nil) end
                    statusVersion += 1 -- the window label can change (place renamed or published)
                end
                if statusVersion ~= shownStatus then
                    shownStatus = statusVersion
                    renderStatus()
                end
                renderRunning()
                -- error cards measure their text, so a resized panel redraws them;
                -- rows shift on every new command, so wait while an error is selected
                local width = ui.activityList.AbsoluteSize.X
                if (activityVersion ~= shownActivity or width ~= shownWidth) and not ui.errorFocused then
                    shownActivity = activityVersion
                    shownWidth = width
                    renderActivity()
                end
            end)
            if not ok and tostring(err) ~= lastError then
                lastError = tostring(err)
                warn(`[Roblox MCP] panel: {err}`)
            end
        elseif ui.run.Visible then
            ui.run.Visible = false
            ui.runSpin:Cancel()
        end
        task.wait(PANEL_TICK)
    end
end
end -- panel

local function startPolling()
    if running then return end
    running = true
    setStatusVisual("connecting")
    print(`[Roblox MCP] Plugin v{PLUGIN_VERSION} started - polling {SERVER_URL}`)
    -- The loops idle while paused, so each runs once per plugin load; Resume
    -- respawns only a loop that died on an unexpected error.
    local function alive(thread: thread?): boolean
        return thread ~= nil and coroutine.status(thread) ~= "dead"
    end
    if not alive(connectionThread) then connectionThread = task.spawn(loop) end
    if not alive(controlThread) then controlThread = task.spawn(controlLoop) end
    if not alive(panelThread) then panelThread = task.spawn(panelLoop) end
end

local function stopPolling()
    if not running then return end
    running = false
    connected = false
    setStatusVisual("stopped")
    print("[Roblox MCP] Paused")
end

statusButton.Click:Connect(function()
    panel.Enabled = not panel.Enabled
end)
panel:GetPropertyChangedSignal("Enabled"):Connect(function()
    statusButton:SetActive(panel.Enabled)
    sessionsDueAt = 0 -- fresh sessions as soon as the panel opens
end)
statusButton:SetActive(panel.Enabled)

pauseButton.Activated:Connect(function()
    if running then stopPolling() else startPolling() end
end)

-- -- Auto-start polling when the plugin loads --
startPolling()
