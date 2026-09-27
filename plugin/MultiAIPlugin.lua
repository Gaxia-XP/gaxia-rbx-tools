--!strict
-- MultiAIPlugin.lua
-- Roblox Studio plugin that bridges Studio with the local MCP server.
-- Install path (Windows): %LOCALAPPDATA%\Roblox\Plugins\MultiAIPlugin.lua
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

-- Must match the MCP server's version (server/server.mjs SERVER_VERSION); the
-- server's studio status reports a mismatch as "plugin outdated".
local PLUGIN_VERSION = "7.4.1"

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

-- Header table for every broker request. ALWAYS carries x-studio-id (re-reading
-- the LIVE studioId upvalue on each call - never a load-time capture, so an
-- __assign_studio_id reassignment is reflected on the very next poll). Adds
-- x-mcp-token only when AUTH_TOKEN is configured. Command polls always carry the
-- label, so a restarted broker learns it on its first poll. HttpService refuses a
-- header value with non-ASCII bytes or "%" (and the whole request with it), so a
-- name outside a plain character set travels as hex-encoded UTF-8 instead.
local function requestHeaders(includeLabel: boolean?): { [string]: string }
    local headers: { [string]: string } = { ["x-studio-id"] = studioId }
    if AUTH_TOKEN ~= "" then
        headers["x-mcp-token"] = AUTH_TOKEN
    end
    if includeLabel then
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
-- ---------------------------------------------------------------------------
if RunService:IsRunning() and RunService:IsServer() then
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
-- ---------------------------------------------------------------------------

local function withRecording(name: string, fn: () -> any): any
    local recordingId
    pcall(function()
        recordingId = ChangeHistoryService:TryBeginRecording(name, name)
    end)

    local success, result = pcall(fn)

    if recordingId then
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

handlers.undo = function(payload)
    local count = math.clamp(math.floor(tonumber(payload.count) or 1), 1, 50)
    local done = 0
    for _ = 1, count do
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
    local done = 0
    for _ = 1, count do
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
            local okSrc, src = pcall(function()
                return (inst :: any).Source
            end)
            if okSrc and type(src) == "string" then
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

    local out: any = { path = pathOf(inst), class = inst.ClassName, props = props }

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
        local okSrc, src = readProp(inst, "Source")
        if okSrc and type(src) == "string" then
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
    local source: string = (inst :: any).Source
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
    }
end

-- script_grep: plain-text (default) or Luau-pattern search across every script.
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
                local okSrc, src = readProp(inst, "Source")
                if okSrc and type(src) == "string" then
                    for lineNo, line in ipairs(string.split(src, "\n")) do
                        if string.find(line, pattern, 1, plainText) then
                            table.insert(matches, { path = pathOf(inst), line = lineNo, text = string.sub(line, 1, 200) })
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

-- diff_workspace: snapshot a subtree, then compare on a later call.
local workspaceSnapshots: { [string]: { [string]: string } } = {}

local function snapshotTree(root: Instance): { [string]: string }
    local result: { [string]: string } = {}
    for _, d in ipairs(root:GetDescendants()) do
        result[d:GetFullName()] = d.ClassName
    end
    return result
end

handlers.diff_workspace = function(payload)
    local rootPath = payload.root or "Workspace"
    local root = resolvePath(rootPath)
    if not root then
        return { error = "root not found: " .. tostring(rootPath) }
    end
    local name = tostring(payload.name or "default")
    if payload.action == "snapshot" then
        local snap = snapshotTree(root)
        workspaceSnapshots[name] = snap
        local count = 0
        for _ in pairs(snap) do
            count += 1
        end
        return { ok = true, snapshot = name, count = count }
    end
    local before = workspaceSnapshots[name]
    if not before then
        return { error = `no snapshot "{name}" - take one first (explore snapshot)` }
    end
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

handlers.instance_delete = function(payload)
    local found, missing = resolveMany(payload.paths)
    return withRecording("MCP instance delete", function()
        local errors: { string } = {}
        local deleted = 0
        for _, inst in ipairs(found) do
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
        return withErrors({ deleted = deleted }, errors)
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

handlers.script_write = function(payload)
    local items = payload.items
    if type(items) ~= "table" or #items == 0 then
        return { error = "items must be a non-empty list" }
    end
    return withRecording("MCP script write", function()
        local written = {}
        local errors = {}
        local warnings = {}
        for i, item in ipairs(items) do
            if type(item) ~= "table" or type(item.source) ~= "string" then
                table.insert(errors, { index = i, error = "needs source" })
                continue
            end
            local okSyntax, msg, line = syntaxCheck(item.source, tostring(item.name or item.path or "script"))
            if not okSyntax and not payload.force then
                table.insert(errors, { index = i, path = item.path, error = msg, line = line, context = contextLines(item.source, line) })
                continue
            end
            local inst: Instance? = nil
            local created = false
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
                    ;(s :: any).Source = item.source
                    s.Parent = parent
                    inst = s
                    created = true
                elseif not inst:IsA("LuaSourceContainer") then
                    table.insert(errors, { index = i, path = item.path, error = inst.ClassName .. " is not a script" })
                    continue
                elseif item.type and inst.ClassName ~= item.type then
                    table.insert(errors, { index = i, path = item.path, error = `exists as a {inst.ClassName}, not a {item.type}; delete it first to change its type` })
                    continue
                else
                    (inst :: any).Source = item.source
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
                    (existing :: any).Source = item.source
                    inst = existing
                else
                    local s = Instance.new(className)
                    s.Name = name
                    ;(s :: any).Source = item.source
                    s.Parent = parent
                    inst = s
                    created = true
                end
            end
            if inst then
                local entry: any = { path = pathOf(inst), lines = lineCount(item.source) }
                if created then
                    entry.created = true
                end
                if not okSyntax then
                    entry.syntax_error = msg
                end
                table.insert(written, entry)
                local where = placementWarning(inst)
                if where then
                    table.insert(warnings, `{pathOf(inst)}: {where}`)
                end
                for _, w in ipairs(lintSource(item.source)) do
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

handlers.script_edit = function(payload)
    local inst = resolvePath(payload.path)
    if not inst or not inst:IsA("LuaSourceContainer") then
        return { error = "script not found: " .. tostring(payload.path) }
    end
    local source: string = (inst :: any).Source
    local lastLine = 1
    for i, edit in ipairs(listOf(payload.edits)) do
        if type(edit) ~= "table" then
            return { error = `edits[{i}]: expected an object` }
        end
        if type(edit.find) == "string" then
            if edit.find == "" then
                return { error = `edits[{i}]: find is empty` }
            end
            local n = countPlain(source, edit.find)
            if n == 0 then
                return { error = `edits[{i}]: text not found (nothing was changed): {string.sub(edit.find, 1, 80)}` }
            end
            if n > 1 and not edit.all then
                return { error = `edits[{i}]: text matches {n} times; include more surrounding text or set all:true (nothing was changed)` }
            end
            local at = string.find(source, edit.find, 1, true) :: number
            lastLine = lineCount(string.sub(source, 1, at))
            source = plainReplace(source, edit.find, tostring(edit.replace or ""), edit.all == true)
        elseif edit.start_line ~= nil then
            local lines = string.split(source, "\n")
            local s = math.floor(tonumber(edit.start_line) or 0)
            local e = math.floor(tonumber(edit.end_line) or s)
            if s < 1 or s > #lines + 1 or e < s - 1 or e > #lines then
                return { error = `edits[{i}]: line range {s}-{e} is outside 1-{#lines} (nothing was changed)` }
            end
            local newLines = if edit.text == nil or edit.text == "" then {} else string.split(tostring(edit.text), "\n")
            local out = table.move(lines, 1, s - 1, 1, {})
            for _, l in ipairs(newLines) do
                table.insert(out, l)
            end
            for k = e + 1, #lines do
                table.insert(out, lines[k])
            end
            source = table.concat(out, "\n")
            lastLine = s
        else
            return { error = `edits[{i}]: needs find/replace or start_line/end_line/text` }
        end
    end
    local okSyntax, msg, line = syntaxCheck(source, inst.Name)
    if not okSyntax and not payload.force then
        return { error = `syntax error after the edits, nothing was written: {msg}`, line = line, context = contextLines(source, line) }
    end
    return withRecording("MCP script edit", function()
        (inst :: any).Source = source
        local lines = string.split(source, "\n")
        local snippet = {}
        for k = math.max(1, lastLine - 2), math.min(#lines, lastLine + 6) do
            table.insert(snippet, `{k}: {lines[k]}`)
        end
        return {
            ok = true,
            path = pathOf(inst),
            lines = #lines,
            around_last_edit = table.concat(snippet, "\n"),
            syntax_error = if okSyntax then nil else msg,
        }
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
        source = (inst :: any).Source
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
    PhysicalProperties = PhysicalProperties, Random = Random, Enum = Enum, Font = Font,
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

local SPEC_KEYS: { [string]: boolean } = {
    class = true, className = true, ClassName = true, name = true, props = true, properties = true,
    children = true, attributes = true, tags = true, corner = true, stroke = true, padding = true,
    list = true, grid = true, aspect = true, text_size = true, gradient = true, size_constraint = true,
    scale = true,
}

local function isTextObject(inst: Instance): boolean
    return inst:IsA("TextLabel") or inst:IsA("TextButton") or inst:IsA("TextBox")
end

-- Add a helper child (UICorner, UIStroke, ...) and set its props with tokens.
local function addHelper(parent: Instance, className: string, props: { [string]: any }, tokens: { [string]: any }, errors: { string }, label: string): Instance
    local helper = Instance.new(className)
    applyThemedProps(helper, props, tokens, errors, `{label}.{className}`, nil)
    helper.Parent = parent
    return helper
end

local function applyShorthands(inst: Instance, spec: any, tokens: { [string]: any }, errors: { string }, label: string)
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

local function luminance(c: Color3): number
    local function ch(x: number): number
        return if x <= 0.03928 then x / 12.92 else ((x + 0.055) / 1.055) ^ 2.4
    end
    return 0.2126 * ch(c.R) + 0.7152 * ch(c.G) + 0.0722 * ch(c.B)
end

local function contrastRatio(a: Color3, b: Color3): number
    local la, lb = luminance(a), luminance(b)
    if la < lb then
        la, lb = lb, la
    end
    return (la + 0.05) / (lb + 0.05)
end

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
    local linted = 0
    for _, sg in ipairs(guis) do
        -- Virtual screens lay out enabled clones, so a menu that starts hidden
        -- can be checked by pointing `path` at it.
        local direct = #screens > 0 and sg == roots[1]
        if not (sg :: any).Enabled and not direct then
            table.insert(skipped, pathOf(sg))
            continue
        end
        if not sg:IsA("ScreenGui") then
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
    local function walk(inst: Instance, depth: number)
        if #lines >= 250 then
            truncated = true
            return
        end
        table.insert(lines, string.rep("  ", depth) .. describe(inst))
        for _, c in ipairs(inst:GetChildren()) do
            if not c:IsA("UIComponent") then
                walk(c, depth + 1)
            end
        end
    end
    walk(root, 0)
    return { outline = table.concat(lines, "\n"), truncated = truncated or nil }
end

-- -- export -----------------------------------------------------------------
-- ui export reads a GUI whose look lives on its instances (classic builds,
-- hand-made GUIs) as a style sheet plus a structure tree. Rules come from what
-- every element of a class shares, then what a role shares (a tag from the
-- element's name: "Slot3" -> .Slot), then what one element alone sets (#Name,
-- or a variant tag when the name repeats). apply converts a ScreenGui in place
-- as one undo step, and puts back any value the sheet doesn't reproduce.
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

-- "buy_button 2" -> "BuyButton2": the ASCII words, each capitalised.
local function pascal(s: string): string
    local out = ""
    for word in string.gmatch(s, "%w+") do
        out ..= string.upper(string.sub(word, 1, 1)) .. string.sub(word, 2)
    end
    return out
end

-- The tag an element's name suggests, without a trailing number ("Slot3" ->
-- "Slot"); nil for generic, digit-first, and non-ASCII names.
local function roleTag(name: string): string?
    local tag = string.gsub(pascal(name), "%d+$", "")
    if tag == "" or string.find(tag, "^%d") or GENERIC_NAMES[tag] then
        return nil
    end
    return tag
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

-- Style rules for exported elements. `nodes` come parents first, each {class,
-- name, parent = index, style = a GuiObject, unique = its name is used once,
-- tags = tags it has, look = {Prop = json}, themed = {Prop = classic theme
-- token}, components = {{class, props, themed}}}. Each prop of each element
-- lands in one rule: its class's (what every element of the class shares,
-- geometry aside), its role's (.Role, what same-named elements share), or its
-- own (#Name, or .Role.RoleN). Colors used by two rules become tokens.
-- Returns {tokens, rules, tags = {[index] = {tag, ...}}}.
local function inferSheet(nodes: { any }): any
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

-- Components a rule can supply as a ::pseudo-instance, with a prop that shows the pseudo exists.
local EXPORT_COMPONENTS: { [string]: string } = {
    UICorner = "TopLeftRadius", UIStroke = "Thickness", UIPadding = "PaddingTop", UIListLayout = "FillDirection",
    UIGridLayout = "CellSize", UIAspectRatioConstraint = "AspectRatio", UISizeConstraint = "MinSize",
    UITextSizeConstraint = "MaxTextSize", UIGradient = "Rotation", UIScale = "Scale", UIFlexItem = "FlexMode",
}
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
local exportProps: { [string]: { string } } = {}
local exportDefaults: { [string]: { [string]: string } } = {}

-- A property value as JSON without float noise (a Rect as [minX, minY, maxX, maxY]).
local function exportValue(v: any): any
    if typeof(v) == "Rect" then
        return { v.Min.X, v.Min.Y, v.Max.X, v.Max.Y }
    end
    return tidyValue(serializeValue(v))
end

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
local function ownValues(inst: Instance): { [string]: any }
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
local function exportCollect(root: Instance): any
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
                local okSource, source = pcall(function()
                    return (d :: any).Source
                end)
                if okSource and type(source) == "string" then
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
-- asset: info, insert (with a script scan), image ids, EditableMesh import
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
        description = if type(info.Description) == "string" then string.sub(info.Description, 1, 300) else nil,
        creator = if info.Creator then info.Creator.Name else nil,
        asset_type = typeName or info.AssetTypeId,
        price = info.PriceInRobux,
        is_for_sale = info.IsForSale,
    }
end

-- Patterns that deserve a look in free-model scripts.
local SUSPICIOUS = {
    { pattern = "require%s*%(%s*%d%d%d%d+", flag = "requires a module by asset id (classic backdoor)" },
    { pattern = "getfenv", flag = "getfenv" },
    { pattern = "setfenv", flag = "setfenv" },
    { pattern = "loadstring", flag = "loadstring" },
    { pattern = "string%.reverse", flag = "string.reverse (obfuscation)" },
    { pattern = "\\%d%d%d?\\%d%d%d?\\%d%d%d?", flag = "escaped byte strings (obfuscation)" },
    { pattern = "InsertService", flag = "InsertService (loads more assets at runtime)" },
    { pattern = "TeleportService", flag = "TeleportService" },
    { pattern = "HttpService", flag = "HttpService" },
    { pattern = "MarketplaceService", flag = "MarketplaceService (purchase prompts)" },
}

local function scanScripts(roots: { Instance }): { any }
    local out = {}
    for _, root in ipairs(roots) do
        local all = root:GetDescendants()
        table.insert(all, root)
        for _, d in ipairs(all) do
            if d:IsA("LuaSourceContainer") then
                local okSrc, src = readProp(d, "Source")
                local flags = {}
                if okSrc and type(src) == "string" then
                    for _, rule in ipairs(SUSPICIOUS) do
                        if string.find(src, rule.pattern) then
                            table.insert(flags, rule.flag)
                        end
                    end
                end
                table.insert(out, { path = pathOf(d), class = d.ClassName, flags = if #flags > 0 then flags else nil })
            end
        end
    end
    return out
end

-- An asset's top-level instances, unparented. LoadAsset only loads assets the
-- user or Roblox owns; a free Creator Store asset by anyone else comes through
-- GetObjects, which a plugin may call for any asset the user can take.
local function loadAssetRoots(assetId: number): ({ Instance }?, string?)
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
            return roots, nil
        end
    end
    -- GetObjects would also load a Studio plugin's script into the place.
    local okInfo, info = pcall(function()
        return MarketplaceService:GetProductInfoAsync(assetId)
    end)
    if okInfo and info and info.AssetTypeId == Enum.AssetType.Plugin.Value then
        return nil, "it's a Studio plugin, which the user installs from the Creator Store"
    end
    local okGet, objects = pcall(function()
        return game:GetObjects("rbxassetid://" .. assetId)
    end)
    if okGet and #objects > 0 then
        return objects, nil
    end
    local loadErr = if okLoad then "no instances" else tostring(container)
    local getErr = if okGet then "no instances" else tostring(objects)
    return nil, `LoadAsset: {loadErr}; GetObjects: {getErr}`
end

local function insertAsset(assetId: number, parent: Instance, retries: number, rename: string?): any
    local roots: { Instance }? = nil
    local lastErr: string? = nil
    for attempt = 1, retries do
        roots, lastErr = loadAssetRoots(assetId)
        if roots then
            break
        end
        if attempt < retries then
            task.wait(1.5)
        end
    end
    if not roots then
        return {
            error = `couldn't load asset {assetId} ({lastErr}). It may be paid and not owned (only the user can buy it on the Creator Store), private, still in moderation, or not an instance: use Audio ids with audio create, Video ids in a VideoFrame, fonts in a FontFace.`,
        }
    end
    local loaded = roots :: { Instance }
    return withRecording("MCP asset insert", function()
        local inserted: { Instance } = {}
        for _, child in ipairs(loaded) do
            if rename and child:IsA("BasePart") then
                child.Name = rename
            end
            child.Parent = parent
            table.insert(inserted, child)
        end
        local paths = {}
        local image: string? = nil
        for _, inst in ipairs(inserted) do
            table.insert(paths, pathOf(inst))
            if inst:IsA("Decal") and (inst :: Decal).Texture ~= "" then
                image = (inst :: Decal).Texture
            end
        end
        local scripts = scanScripts(inserted)
        local out: any = { ok = true, inserted = paths, image = image }
        if #scripts > 0 then
            out.scripts = scripts
            for _, s in ipairs(scripts) do
                if s.flags then
                    out.warning = "some inserted scripts look risky; read them (explore read_script) before playtesting, or delete them"
                    break
                end
            end
        end
        return out
    end)
end

handlers.insert_model = function(payload)
    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    local id = tonumber(payload.assetId)
    if not id then
        return { error = "asset id must be numeric" }
    end
    return insertAsset(id, parent, 1, nil)
end

handlers.insert_uploaded_model = function(payload)
    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    local id = tonumber(payload.assetId)
    if not id then
        return { error = "asset id must be numeric" }
    end
    return insertAsset(id, parent, 6, payload.name)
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

    local parent = resolvePath(payload.parent or "Workspace")
    if not parent then
        emSessions[sessionId] = nil
        return { error = "parent not found" }
    end
    -- CreateMeshPartAsync yields: build outside the recording.
    local okBuild, meshPartOrErr = pcall(function()
        return AssetService:CreateMeshPartAsync(Content.fromObject(em))
    end)
    emSessions[sessionId] = nil
    if not okBuild or typeof(meshPartOrErr) ~= "Instance" then
        return { error = "CreateMeshPartAsync/Content.fromObject failed (needs a Studio with EditableMesh + Content support): " .. tostring(meshPartOrErr) }
    end
    local meshPart = meshPartOrErr
    return withRecording("MCP asset import", function()
        meshPart.Name = payload.name or "BlenderMesh"
        meshPart.Parent = parent
        return { ok = true, path = pathOf(meshPart), note = "EditableMesh import: geometry only (no materials); upload through Open Cloud for textures" }
    end)
end
end -- asset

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

handlers.start_stop_play = function(payload)
    local mode = tostring(payload.mode or "")

    if mode == "start_play" then
        -- ExecutePlayModeAsync yields until play ends; we fire-and-check with a
        -- short timeout to distinguish "started" from "already in play mode".
        local _, timedOut = callWithTimeout(function()
            return StudioTestService:ExecutePlayModeAsync({})
        end, 0.15, "Started play mode")
        if not timedOut then
            return { result = "Already in play mode (or failed to start)" }
        end
        return { result = "Play mode started" }

    elseif mode == "run_server" then
        local _, timedOut = callWithTimeout(function()
            return StudioTestService:ExecuteRunModeAsync({})
        end, 0.15, "Started run server mode")
        if not timedOut then
            return { result = "Already in run server mode (or failed to start)" }
        end
        return { result = "Run server mode started" }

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
-- ---------------------------------------------------------------------------
do
local function buildTestRunner(userCode: string, timeout: number): string
    local ts = tostring(timeout)
    return [[
local StudioTestService = game:GetService("StudioTestService")
local LogService       = game:GetService("LogService")
local RunService       = game:GetService("RunService")

if not RunService:IsRunning() then return end

local TYPE_MAP = {
    [Enum.MessageType.MessageOutput]  = "output",
    [Enum.MessageType.MessageInfo]    = "info",
    [Enum.MessageType.MessageWarning] = "warning",
    [Enum.MessageType.MessageError]   = "error",
}

local logs = {}
local conn = LogService.MessageOut:Connect(function(msg, msgType)
    if msg:sub(1, 5) == "[MCP]" then return end
    table.insert(logs, { level = TYPE_MAP[msgType] or "output", message = msg })
end)

local startTime = os.clock()
local isTimeout = false

local function finish(ok, val)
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
    })
end

task.spawn(function()
    task.wait(]] .. ts .. [[)
    isTimeout = true
    finish(false, "timeout after ]] .. ts .. [[ seconds")
end)

local ok, result = pcall(function()
]] .. userCode .. [[
end)
finish(ok, result)
]]
end

local TEST_SCRIPT_NAME = "MCPTestScript"

handlers.run_script_in_play_mode = function(payload)
    if type(payload.code) ~= "string" or payload.code == "" then
        return { error = "Missing 'code' argument" }
    end

    local timeout = (type(payload.timeout) == "number" and payload.timeout > 0)
        and payload.timeout or 30
    local runMode = tostring(payload.mode or "start_play")

    -- Remove any leftover test script from a previous run
    local sss = game:GetService("ServerScriptService")
    local old = sss:FindFirstChild(TEST_SCRIPT_NAME)
    if old then old:Destroy() end

    -- Inject test runner
    local testScript = Instance.new("Script")
    testScript.Name = TEST_SCRIPT_NAME
    testScript.Source = buildTestRunner(payload.code, timeout)
    testScript.Parent = sss

    -- Start play; this yields until EndTest (or natural stop)
    local success, result = pcall(function()
        if runMode == "run_server" then
            return StudioTestService:ExecuteRunModeAsync({})
        else
            return StudioTestService:ExecutePlayModeAsync({})
        end
    end)

    -- Cleanup
    local leftover = sss:FindFirstChild(TEST_SCRIPT_NAME)
    if leftover then leftover:Destroy() end

    if not success then
        return { error = "Play mode failed: " .. tostring(result) }
    end

    -- result is the table passed to EndTest by the test runner
    if type(result) == "table" then
        return result
    end
    return { result = tostring(result) }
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
local activity: { { tool: string, seconds: number, err: string?, at: number } } = {}
local activityVersion = 0

local function noteActivity(tool: string, seconds: number, err: string?)
    table.insert(activity, { tool = tool, seconds = seconds, err = err, at = os.time() })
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

local function executeWithTimeout(handler, payload, timeoutS)
    local done = false
    local result = nil
    local function finish(r)
        if done then return end
        done = true
        result = r
    end
    task.spawn(function()
        local ok, r = pcall(handler, payload)
        if not ok then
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

local function executeCommand(cmd)
    local handler = handlers[cmd.type]
    if not handler then
        return { error = "unknown command: " .. tostring(cmd.type) }
    end
    local payload = cmd.payload or {}
    -- Per-command budget injected by the server (matches the tool's wall-clock
    -- deadline); clamped so a bogus value can neither stall (too long) nor cut
    -- legitimate work (too short).
    local timeoutS = math.clamp(tonumber(payload.timeout_s) or HANDLER_TIMEOUT_S, 10, 3600)
    return executeWithTimeout(handler, payload, timeoutS)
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
                    result = executeCommand(cmd)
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
                noteActivity(tostring(cmd.type), seconds, problem)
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
-- Roblox MCP dock panel
-- Status with Pause/Resume, the AI sessions this window can pair with (click a
-- session to pair via POST /studio/pair; click the paired one to disconnect),
-- and recent commands. Colors follow the Studio theme. While the panel is open
-- and connected, GET /studio/sessions refreshes the list every
-- SESSIONS_POLL_INTERVAL; rows are updated in place, not rebuilt.
-- ---------------------------------------------------------------------------
-- The panel is a do ... end block like the tool sections (Luau's 200-local
-- limit); these are the names the code after it needs.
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
    DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Right, true, false, 300, 440, 240, 320)
)
panel.Title = `Roblox MCP v{PLUGIN_VERSION}`
panel.Name = "RobloxMCPPanel"

-- Theme colors, re-read when the Studio theme changes. Status colors are picked
-- per light/dark background so they stay readable on both.
local function themeColor(name: string, modifier: string?, fallback: Color3): Color3
    local ok, color = pcall(function()
        return (settings() :: any).Studio.Theme:GetColor(
            (Enum.StudioStyleGuideColor :: any)[name],
            (Enum.StudioStyleGuideModifier :: any)[modifier or "Default"]
        )
    end)
    return if ok and typeof(color) == "Color3" then color else fallback
end

local palette: { [string]: Color3 } = {}

local function readPalette()
    local bg = themeColor("MainBackground", nil, Color3.fromRGB(46, 46, 46))
    local dark = bg.R * 0.299 + bg.G * 0.587 + bg.B * 0.114 < 0.5
    palette = {
        bg = bg,
        text = themeColor("MainText", nil, Color3.fromRGB(204, 204, 204)),
        dim = themeColor("DimmedText", nil, Color3.fromRGB(136, 136, 136)),
        border = themeColor("Border", nil, Color3.fromRGB(34, 34, 34)),
        card = themeColor("Button", nil, Color3.fromRGB(60, 60, 60)),
        cardHover = themeColor("Button", "Hover", Color3.fromRGB(70, 70, 70)),
        buttonText = themeColor("ButtonText", nil, Color3.fromRGB(204, 204, 204)),
        accent = themeColor("MainButton", nil, Color3.fromRGB(0, 162, 255)),
        accentText = themeColor("DialogMainButtonText", nil, Color3.fromRGB(255, 255, 255)),
        error = themeColor("ErrorText", nil, Color3.fromRGB(255, 68, 68)),
        ok = if dark then Color3.fromRGB(63, 185, 80) else Color3.fromRGB(26, 127, 55),
        warn = if dark then Color3.fromRGB(210, 153, 34) else Color3.fromRGB(154, 103, 0),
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

local function newLabel(parent: Instance, textSize: number, font: Enum.Font): TextLabel
    local label = Instance.new("TextLabel")
    label.BackgroundTransparency = 1
    label.Font = font
    label.TextSize = textSize
    label.TextXAlignment = Enum.TextXAlignment.Left
    label.TextTruncate = Enum.TextTruncate.AtEnd
    label.Text = ""
    label.Parent = parent
    return label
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

local root = Instance.new("Frame")
root.Size = UDim2.fromScale(1, 1)
root.BorderSizePixel = 0
root.Parent = panel
paint(root, "BackgroundColor3", "bg")

-- Status header: state, Pause/Resume, this window's label, and why it is not connected.
local header = Instance.new("Frame")
header.BackgroundTransparency = 1
header.Size = UDim2.fromScale(1, 0)
header.AutomaticSize = Enum.AutomaticSize.Y
header.Parent = root

local statusDot = Instance.new("Frame")
statusDot.Size = UDim2.fromOffset(10, 10)
statusDot.Position = UDim2.fromOffset(12, 18)
statusDot.BorderSizePixel = 0
statusDot.Parent = header
newCorner(statusDot, 5)

local statusTitle = newLabel(header, 17, Enum.Font.BuilderSansBold)
statusTitle.Position = UDim2.fromOffset(30, 10)
statusTitle.Size = UDim2.new(1, -130, 0, 26)
paint(statusTitle, "TextColor3", "text")

pauseButton = Instance.new("TextButton")
pauseButton.AnchorPoint = Vector2.new(1, 0)
pauseButton.Position = UDim2.new(1, -12, 0, 10)
pauseButton.Size = UDim2.fromOffset(88, 26)
pauseButton.Font = Enum.Font.BuilderSansMedium
pauseButton.TextSize = 14
pauseButton.Text = "Pause"
pauseButton.Parent = header
newCorner(pauseButton, 6)
paint(pauseButton, "BackgroundColor3", "card")
paint(pauseButton, "TextColor3", "buttonText")
paint(newStroke(pauseButton), "Color", "border")

local windowLabel = newLabel(header, 13, Enum.Font.BuilderSans)
windowLabel.Position = UDim2.fromOffset(12, 42)
windowLabel.Size = UDim2.new(1, -24, 0, 18)
paint(windowLabel, "TextColor3", "dim")

local reasonLabel = newLabel(header, 13, Enum.Font.BuilderSans)
reasonLabel.Position = UDim2.fromOffset(12, 64)
reasonLabel.Size = UDim2.new(1, -24, 0, 0)
reasonLabel.AutomaticSize = Enum.AutomaticSize.Y
reasonLabel.TextWrapped = true
reasonLabel.TextTruncate = Enum.TextTruncate.None
reasonLabel.Visible = false

local headerPadding = Instance.new("UIPadding")
headerPadding.PaddingBottom = UDim.new(0, 12)
headerPadding.Parent = header

local divider = Instance.new("Frame")
divider.Size = UDim2.new(1, 0, 0, 1)
divider.BorderSizePixel = 0
divider.Parent = root
paint(divider, "BackgroundColor3", "border")

local content = Instance.new("ScrollingFrame")
content.BackgroundTransparency = 1
content.BorderSizePixel = 0
content.ScrollBarThickness = 6
content.ScrollingDirection = Enum.ScrollingDirection.Y
content.CanvasSize = UDim2.new()
content.AutomaticCanvasSize = Enum.AutomaticSize.Y
content.Parent = root
paint(content, "ScrollBarImageColor3", "dim")

local contentLayout = Instance.new("UIListLayout")
contentLayout.SortOrder = Enum.SortOrder.LayoutOrder
contentLayout.Padding = UDim.new(0, 8)
contentLayout.Parent = content

local contentPadding = Instance.new("UIPadding")
contentPadding.PaddingLeft = UDim.new(0, 12)
contentPadding.PaddingRight = UDim.new(0, 12)
contentPadding.PaddingTop = UDim.new(0, 12)
contentPadding.PaddingBottom = UDim.new(0, 12)
contentPadding.Parent = content

-- Keep the scrolling content right under the header, whose height follows the reason.
local function layoutContent()
    local height = header.AbsoluteSize.Y
    divider.Position = UDim2.fromOffset(0, height)
    content.Position = UDim2.fromOffset(0, height + 1)
    content.Size = UDim2.new(1, 0, 1, -(height + 1))
end
header:GetPropertyChangedSignal("AbsoluteSize"):Connect(layoutContent)
layoutContent()

local function sectionHeading(order: number, text: string)
    local heading = newLabel(content, 12, Enum.Font.BuilderSansBold)
    heading.LayoutOrder = order
    heading.Size = UDim2.new(1, 0, 0, 16)
    heading.Text = text
    paint(heading, "TextColor3", "dim")
end

local function note(order: number): TextLabel
    local label = newLabel(content, 13, Enum.Font.BuilderSans)
    label.LayoutOrder = order
    label.Size = UDim2.fromScale(1, 0)
    label.AutomaticSize = Enum.AutomaticSize.Y
    label.TextWrapped = true
    label.TextTruncate = Enum.TextTruncate.None
    paint(label, "TextColor3", "dim")
    return label
end

local function list(order: number, spacing: number): Frame
    local frame = Instance.new("Frame")
    frame.BackgroundTransparency = 1
    frame.Size = UDim2.fromScale(1, 0)
    frame.AutomaticSize = Enum.AutomaticSize.Y
    frame.LayoutOrder = order
    frame.Parent = content
    local layout = Instance.new("UIListLayout")
    layout.SortOrder = Enum.SortOrder.LayoutOrder
    layout.Padding = UDim.new(0, spacing)
    layout.Parent = frame
    return frame
end

sectionHeading(1, "AI SESSIONS")
local sessionsHint = note(2)
sessionsHint.Text = "Click a session to let it drive this window. Click it again to disconnect."
local sessionsList = list(3, 6)
local sessionsNote = note(4)

local gap = Instance.new("Frame")
gap.BackgroundTransparency = 1
gap.Size = UDim2.new(1, 0, 0, 4)
gap.LayoutOrder = 5
gap.Parent = content

sectionHeading(6, "RECENT COMMANDS")
local activityList = list(7, 2)
local activityNote = note(8)
activityNote.Text = "Commands from your AI client show up here."

-- -- Status --
local STATUS_TITLES = {
    stopped = "Paused",
    connecting = "Connecting...",
    waiting = "Waiting for an AI client",
    connected = "Connected",
    disconnected = "Not connected",
}

local function renderStatus()
    statusDot.BackgroundColor3 = if statusState == "connected" then palette.ok
        elseif statusState == "disconnected" then palette.error
        elseif statusState == "stopped" then palette.dim
        else palette.warn
    statusTitle.Text = STATUS_TITLES[statusState] or statusState
    pauseButton.Text = if running then "Pause" else "Resume"
    windowLabel.Text = `This window: {studioLabel}`
    local reason = if statusState == "stopped" then "AI clients can't use this window until you resume." else statusReason
    reasonLabel.Visible = reason ~= nil
    reasonLabel.Text = reason or ""
    reasonLabel.TextColor3 = if statusState == "disconnected" then palette.error else palette.dim
end

-- -- AI sessions --
type SessionRow = {
    button: TextButton,
    stroke: UIStroke,
    name: TextLabel,
    detail: TextLabel,
    chip: TextLabel,
    chipStroke: UIStroke,
    active: boolean,
    inUse: boolean,
    hovered: boolean,
}

local sessionRows: { [string]: SessionRow } = {}
local pairedSessionId: string? = nil

-- POST /studio/pair binds this window to `sessionId`, or unpairs it when nil.
local function pairTo(sessionId: string?)
    task.spawn(function()
        -- nil = disconnect. In Luau `{ session_id = nil }` drops the key and encodes
        -- to "[]", which the broker reads as a MISSING field (not a disconnect). Send
        -- an explicit JSON null so POST /studio/pair routes to unpairStudio.
        local payload = if sessionId == nil then '{"session_id":null}' else HttpService:JSONEncode({ session_id = sessionId })
        pcall(function()
            HttpService:PostAsync(SERVER_URL .. "/studio/pair", payload, Enum.HttpContentType.ApplicationJson, false, requestHeaders(false))
        end)
        sessionsDueAt = 0 -- show the new pairing on the next panel tick
    end)
end

local function paintSessionRow(row: SessionRow)
    row.button.BackgroundColor3 = if row.hovered then palette.cardHover else palette.card
    row.stroke.Color = if row.active then palette.accent else palette.border
    row.stroke.Thickness = if row.active then 2 else 1
    row.name.TextColor3 = palette.text
    row.detail.TextColor3 = palette.dim
    if row.active then
        row.chip.Text = "Connected"
        row.chip.BackgroundTransparency = 0
        row.chip.BackgroundColor3 = palette.accent
        row.chip.TextColor3 = palette.accentText
        row.chipStroke.Enabled = false
    else
        row.chip.Text = if row.inUse then "Take over" else "Connect"
        row.chip.BackgroundTransparency = 1
        row.chip.TextColor3 = if row.inUse then palette.dim else palette.accent
        row.chipStroke.Enabled = true
        row.chipStroke.Color = if row.inUse then palette.border else palette.accent
    end
end

local function sessionRow(id: string): SessionRow
    local existing = sessionRows[id]
    if existing then return existing end
    local button = Instance.new("TextButton")
    button.Size = UDim2.new(1, 0, 0, 52)
    button.AutoButtonColor = false
    button.BorderSizePixel = 0
    button.Text = ""
    newCorner(button, 8)
    local name = newLabel(button, 15, Enum.Font.BuilderSansMedium)
    name.Position = UDim2.fromOffset(12, 8)
    name.Size = UDim2.new(1, -120, 0, 18)
    local detail = newLabel(button, 12, Enum.Font.BuilderSans)
    detail.Position = UDim2.fromOffset(12, 28)
    detail.Size = UDim2.new(1, -120, 0, 16)
    local chip = newLabel(button, 13, Enum.Font.BuilderSansMedium)
    chip.AnchorPoint = Vector2.new(1, 0.5)
    chip.Position = UDim2.new(1, -12, 0.5, 0)
    chip.Size = UDim2.fromOffset(92, 26)
    chip.TextXAlignment = Enum.TextXAlignment.Center
    newCorner(chip, 13)
    local row: SessionRow = {
        button = button,
        stroke = newStroke(button),
        name = name,
        detail = detail,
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
        pairTo(if pairedSessionId == id then nil else id)
    end)
    button.Parent = sessionsList
    sessionRows[id] = row
    return row
end

-- Session labels default to the MCP server's working directory: show the
-- folder name, with the full path underneath.
local PATH_SEPARATORS = "/" .. string.char(92)

local function sessionName(label: string): (string, string?)
    local base = string.match(label, "([^" .. PATH_SEPARATORS .. "]+)[" .. PATH_SEPARATORS .. "]*$")
    if base and base ~= label then return base, label end
    return label, nil
end

-- `data` is a GET /studio/sessions reply, or nil while not connected.
local function renderSessions(data: any?)
    local sessions = if data then data.sessions or {} else {}
    pairedSessionId = if data and data.you then data.you.paired_session_id else nil
    local seen: { [string]: boolean } = {}
    for i, session in sessions do
        local id = tostring(session.session_id)
        seen[id] = true
        local row = sessionRow(id)
        local name, path = sessionName(tostring(session.label or id))
        row.active = pairedSessionId == id
        row.inUse = not row.active and session.paired_studio_id ~= nil
        row.name.Text = name
        row.detail.Text = if row.inUse then "In use by another Studio window" else path or "AI session"
        row.button.LayoutOrder = i
        paintSessionRow(row)
    end
    for id, row in sessionRows do
        if not seen[id] then
            row.button:Destroy()
            sessionRows[id] = nil
        end
    end
    sessionsHint.Visible = #sessions > 0
    sessionsNote.Visible = #sessions == 0
    sessionsNote.Text = if not running then "Paused. Resume to see AI sessions."
        elseif not connected then "Not connected to an MCP server yet."
        elseif data == nil then "This MCP server runs in single-session (inline) mode, so there are no sessions to pick."
        else "No AI clients yet. Open one that has roblox-mcp and it shows up here."
end

local function fetchSessions()
    local ok, response = pcall(function()
        return HttpService:GetAsync(SERVER_URL .. "/studio/sessions", true, requestHeaders(false))
    end)
    local decoded
    if ok and response and response ~= "" then
        pcall(function() decoded = HttpService:JSONDecode(response) end)
    end
    if type(decoded) == "table" and decoded.ok then
        renderSessions(decoded)
    elseif not ok and string.find(tostring(response), "404", 1, true) then
        renderSessions(nil) -- an inline-mode server has no session list
    end
end

-- -- Recent commands --
type ActivityRow = { frame: Frame, dot: Frame, tool: TextLabel, meta: TextLabel, err: TextLabel }

local activityRows: { ActivityRow } = {}

local function activityRow(index: number): ActivityRow
    local existing = activityRows[index]
    if existing then return existing end
    local frame = Instance.new("Frame")
    frame.BackgroundTransparency = 1
    frame.Size = UDim2.fromScale(1, 0)
    frame.AutomaticSize = Enum.AutomaticSize.Y
    frame.LayoutOrder = index
    local dot = Instance.new("Frame")
    dot.Size = UDim2.fromOffset(6, 6)
    dot.Position = UDim2.fromOffset(2, 8)
    dot.BorderSizePixel = 0
    dot.Parent = frame
    newCorner(dot, 3)
    local tool = newLabel(frame, 14, Enum.Font.BuilderSansMedium)
    tool.Position = UDim2.fromOffset(16, 0)
    tool.Size = UDim2.new(1, -130, 0, 22)
    local meta = newLabel(frame, 12, Enum.Font.BuilderSans)
    meta.AnchorPoint = Vector2.new(1, 0)
    meta.Position = UDim2.fromScale(1, 0)
    meta.Size = UDim2.fromOffset(112, 22)
    meta.TextXAlignment = Enum.TextXAlignment.Right
    local err = newLabel(frame, 12, Enum.Font.BuilderSans)
    err.Position = UDim2.fromOffset(16, 22)
    err.Size = UDim2.new(1, -16, 0, 0)
    err.AutomaticSize = Enum.AutomaticSize.Y
    err.TextWrapped = true
    err.TextTruncate = Enum.TextTruncate.None
    frame.Parent = activityList
    local row = { frame = frame, dot = dot, tool = tool, meta = meta, err = err }
    activityRows[index] = row
    return row
end

local function formatDuration(seconds: number): string
    if seconds < 1 then return `{math.round(seconds * 1000)} ms` end
    if seconds < 10 then return string.format("%.1f s", seconds) end
    if seconds < 60 then return `{math.floor(seconds)} s` end
    return `{math.floor(seconds / 60)}m {math.floor(seconds % 60)}s`
end

local function clockTime(at: number): string
    local t = os.date("*t", at)
    return string.format("%02d:%02d:%02d", t.hour, t.min, t.sec)
end

-- Newest first, in a fixed pool of rows: only text and colors change.
local function renderActivity()
    local count = #activity
    for index = 1, math.max(count, #activityRows) do
        local entry = activity[count - index + 1]
        if entry then
            local row = activityRow(index)
            row.frame.Visible = true
            row.dot.BackgroundColor3 = if entry.err then palette.error else palette.ok
            row.tool.Text = entry.tool
            row.tool.TextColor3 = palette.text
            row.meta.Text = `{formatDuration(entry.seconds)}   {clockTime(entry.at)}`
            row.meta.TextColor3 = palette.dim
            local err = entry.err or ""
            if #err > 200 then err = string.sub(err, 1, 200) .. "..." end
            row.err.Visible = entry.err ~= nil
            row.err.Text = err
            row.err.TextColor3 = palette.error
        else
            activityRows[index].frame.Visible = false
        end
    end
    activityNote.Visible = count == 0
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
                if activityVersion ~= shownActivity then
                    shownActivity = activityVersion
                    renderActivity()
                end
            end)
            if not ok and tostring(err) ~= lastError then
                lastError = tostring(err)
                warn(`[Roblox MCP] panel: {err}`)
            end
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
