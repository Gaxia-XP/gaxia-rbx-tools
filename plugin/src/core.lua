--!strict
-- GaxiaRbxTools.lua
-- Roblox Studio plugin that bridges Studio with the local MCP server.
-- Install path (Windows): %LOCALAPPDATA%\Roblox\Plugins\GaxiaRbxTools.lua
--
-- Requires: HTTP requests must be enabled in Studio
--   File > Studio Settings > Security > Allow HTTP Requests = ON
--
-- This plugin polls http://localhost:8765/poll for commands and executes them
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
local PLUGIN_VERSION = "8.22.1"

local SERVER_URL = "http://localhost:8765" -- Studio refuses HttpService requests to private IPs such as 127.0.0.1 ("Request to private/reserved IP addresses is not allowed"); the name localhost still works
local POLL_INTERVAL = 0.5
local STUDIO_ID_KEY = "MultiAI_StudioId"
local CONTROL_POLL_INTERVAL = 1.0
local RETRY_INTERVAL = 2.5 -- after a failed poll
local PAUSED_INTERVAL = 0.25 -- how often a paused loop checks for Resume

-- ---------------------------------------------------------------------------
-- Studio identity: a stable per-Studio-window id the broker uses for routing.
-- Minted via HttpService:GenerateGUID (32 hex, no braces), persisted with
-- plugin:SetSetting (the same cross-session persistence class proven by
-- STOP_SIGNAL). NOT PlaceId (0 for unsaved / identical across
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

-- The servers this plugin polls, both at once: the local one (above), and a cloud
-- server (server/cloud, optional) when the panel paired this PC with it before the
-- companion (new pairings go through the companion, see buildCloudPairing). The
-- cloud's https URL and this device's token are kept in the plugin's settings, so
-- every copy of the plugin (play tests too) connects. Each server has its own
-- token, which goes to that server only (x-mcp-token). `server` is replaced whole,
-- never changed in place: a poll in flight can tell that its server is gone.
type Server = { url: string, token: string }
type Link = {
    name: string,
    server: Server?, -- nil: not set up
    state: string, -- as in statusState below
    reason: string?,
    pollThread: thread?,
    controlThread: thread?,
}
local LINKS: { here: Link, cloud: Link } = {
    here = { name = "Local", server = { url = SERVER_URL, token = AUTH_TOKEN }, state = "connecting" },
    cloud = { name = "Cloud", state = "connecting" },
}
do
    local okUrl, savedUrl = pcall(function() return plugin:GetSetting("GaxiaRbxTools_CloudUrl") end)
    local okToken, savedToken = pcall(function() return plugin:GetSetting("GaxiaRbxTools_CloudToken") end)
    if okUrl and okToken and type(savedUrl) == "string" and type(savedToken) == "string"
        and string.match(savedUrl, "^https?://[%w%.%-:]+$") and string.match(savedToken, "^rbp_[%w_%-]+$") then
        LINKS.cloud.server = { url = savedUrl, token = savedToken }
    end
end

-- Play tests that `playtest start` or `playtest run` started from this copy of the
-- plugin and that still run. This is the Edit copy, whose RunService:IsRunning() stays
-- false during a test, so `playtest run` reads this to refuse a second test.
local playTestsStartedHere = 0

-- Which copy of the plugin this is (edit, play_server, play_client or
-- play_solo) and, in a play copy, the studioId of the edit window that started
-- the test. Every request carries both (x-studio-side, x-studio-parent), so the
-- broker can send play-only commands (input, screenshots in a test) to the
-- copy that runs the game. The parent comes from the test args (gaxia_parent)
-- on the server side, and from a ReplicatedStorage attribute on the client.
local playLink: { side: string, parent: string? } = {
    side = if not RunService:IsRunning() then "edit"
        elseif RunService:IsServer() and RunService:IsClient() then "play_solo"
        elseif RunService:IsServer() then "play_server"
        else "play_client",
    parent = nil,
}

-- Plugin settings that ask a running test to end. Every Studio window shares them, so
-- each says which test it means (see the stop watch below and handlers.__stop_play).
local STOP_SIGNAL = {
    own = "GaxiaRbxTools_StopTest_", -- .. the studioId that started the test
    window = "GaxiaRbxTools_StopWindowTest", -- a stamp of the window, for a test started from Studio's buttons
    -- "<time>|<when this Studio window's process started>". os.clock counts from that start, so
    -- the Edit copy and its test's copies get the same number and another window gets another;
    -- the place can't tell them apart (a local file's place is named "Game" inside its test).
    stamp = function(): string
        return string.format("%d|%.3f", os.time(), DateTime.now().UnixTimestampMillis / 1000 - os.clock())
    end,
    -- The time of a stamp this window wrote (from Edit or a test), else nil. The start times differ by milliseconds.
    stampedHere = function(value: any): number?
        local at, started = string.match(if type(value) == "string" then value else "", "^(%d+)|(%d+%.%d+)$")
        local mine = DateTime.now().UnixTimestampMillis / 1000 - os.clock()
        return if at and math.abs((tonumber(started) or 0) - mine) < 0.05 then tonumber(at) else nil
    end,
    -- Call first thing when starting a test: forgets a stop meant for an earlier one, and
    -- adds this studioId to the ids that started tests in this window. They are kept on
    -- CoreGui, which outlives a reload of the plugin; a test from before the reload may
    -- still run (and refuse this start), so its id stays.
    begin = function()
        if playTestsStartedHere == 0 then
            pcall(function()
                plugin:SetSetting("GaxiaRbxTools_StopTest_" .. studioId, nil)
                local coreGui = game:GetService("CoreGui")
                local ids = tostring(coreGui:GetAttribute("GaxiaRbxToolsTestOwners") or "")
                if not string.find(ids, studioId, 1, true) then
                    coreGui:SetAttribute("GaxiaRbxToolsTestOwners", `{ids} {studioId}`)
                end
            end)
        end
    end,
    -- Call when a counted test is over: a stop it didn't read any more isn't for the next one.
    ended = function()
        playTestsStartedHere -= 1
        if playTestsStartedHere == 0 then
            pcall(function() plugin:SetSetting("GaxiaRbxTools_StopTest_" .. studioId, nil) end)
        end
    end,
}

-- Header table for every request to a server. ALWAYS carries x-studio-id (re-reading
-- the LIVE studioId upvalue on each call - never a load-time capture, so an
-- __assign_studio_id reassignment is reflected on the very next poll). Adds
-- x-mcp-token only when `token` is set. Command polls always carry the
-- label, so a restarted broker learns it on its first poll, and x-studio-play
-- ("1" while a test runs), so the broker knows when play ends. A test the user
-- started is seen through the "MultiAI_PlayRunning" stamp the play-mode
-- Server copy keeps fresh (see the play-mode server context below); older than 10 s means the
-- test is over. HttpService refuses a
-- header value with non-ASCII bytes or "%" (and the whole request with it), so a
-- name outside a plain character set travels as hex-encoded UTF-8 instead.
local function requestHeaders(token: string, includeLabel: boolean?): { [string]: string }
    local headers: { [string]: string } = { ["x-studio-id"] = studioId, ["x-studio-side"] = playLink.side }
    if playLink.parent then
        headers["x-studio-parent"] = playLink.parent :: string
    end
    if token ~= "" then
        headers["x-mcp-token"] = token
    end
    if includeLabel then
        local playing = playTestsStartedHere > 0 or RunService:IsRunning()
        if not playing then
            -- the setting is shared by every Studio window: only this window's stamp counts
            local ok, val = pcall(function() return plugin:GetSetting("MultiAI_PlayRunning") end)
            local at = if ok then STOP_SIGNAL.stampedHere(val) else nil
            playing = at ~= nil and os.time() - at <= 10
        end
        headers["x-studio-play"] = if playing then "1" else "0"
        -- read live: a place saved to the cloud after this window registered gets its id
        headers["x-studio-place-id"] = string.format("%d", game.PlaceId)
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
-- its window's stamp (refreshed every 3 s, cleared when the test closes), so the Edit copy's
-- x-studio-play also reports a test the user started from Studio's own buttons.
-- ---------------------------------------------------------------------------
if RunService:IsRunning() and RunService:IsServer() then
    task.spawn(function()
        while true do
            pcall(function() plugin:SetSetting("MultiAI_PlayRunning", STOP_SIGNAL.stamp()) end)
            task.wait(3)
        end
    end)
    plugin.Unloading:Connect(function()
        pcall(function() plugin:SetSetting("MultiAI_PlayRunning", false) end)
    end)
    -- the edit window that started this test, for the client copy too
    task.spawn(function()
        local ok, args = pcall(function() return StudioTestService:GetTestArgs() end)
        local parent = if ok and type(args) == "table" then args.gaxia_parent else nil
        if type(parent) == "string" and string.find(parent, "^[%w%-]+$") and #parent <= 64 then
            playLink.parent = parent
            pcall(function() game:GetService("ReplicatedStorage"):SetAttribute("GaxiaParentStudio", parent) end)
        end
    end)
end
if RunService:IsRunning() and not RunService:IsServer() then
    task.spawn(function()
        -- up to 60 tries, 0.5 s apart (about 30 s)
        for _ = 1, 60 do
            local ok, raw = pcall(function() return game:GetService("ReplicatedStorage"):GetAttribute("GaxiaParentStudio") end)
            if ok and type(raw) == "string" and string.find(raw, "^[%w%-]+$") and #raw <= 64 then
                playLink.parent = raw
                return
            end
            task.wait(0.5)
        end
    end)
end
-- Every running test reads the stop signals (handlers.__stop_play writes them) and
-- ends only on its own: a test an edit window started, on that window's key; a test
-- started from Studio's buttons (no parent), on a stop from its own window sent since it began.
if RunService:IsRunning() and RunService:IsServer() then
    task.spawn(function()
        local began = os.time()
        while task.wait(0.5) do
            local parent = playLink.parent
            local key = if parent then STOP_SIGNAL.own .. parent else STOP_SIGNAL.window
            local ok, val = pcall(function() return plugin:GetSetting(key) end)
            local mine = ok and val == true
            if not parent then
                mine = ok and (STOP_SIGNAL.stampedHere(val) or 0) >= began
            end
            if mine then
                pcall(function() plugin:SetSetting(key, nil) end)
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
-- If `fn` throws, the recording is cancelled, which reverts its changes, but
-- not the text of scripts: Studio's history holds none.
-- A command from a broker session names its steps "[label #tag] name", so a
-- shared Studio's undo can tell whose step is whose.
-- ---------------------------------------------------------------------------

-- The broker `session` ({ id, label, tag, shared }) of the command each thread
-- runs; executeWithTimeout sets it for command-loop commands only.
local sessionByThread: { [thread]: any } = setmetatable({}, { __mode = "k" }) :: any

-- The undo steps this plugin has open (recording id -> true).
local openRecordings: { [any]: boolean } = {}

-- Studio's history holds no script text (measured 2026-12-28): Undo leaves a
-- script as it is, and a step that changed nothing else isn't even made, so an
-- undo took back the step before it instead. So each step keeps the texts its
-- scripts had before and after it, and gets a change Studio does record. The
-- section "Undoing script text" writes them back when Studio undoes or redoes
-- the step, whoever asked for it. Steps are told apart by the number in their
-- name, which Studio's own menus don't show.
local undoTexts: any = {
    load = string.format("%08x", os.time()), -- in every step's name: a plugin reload loses the texts kept so far
    made = 0,
    open = nil, -- the step being recorded: { { inst, before, after } }, one per script
    putting = false, -- the next write puts a text back: no step's change
    steps = {}, -- step name -> { texts, job, undone }
    order = {}, -- their names, oldest first
    bytes = 0,
    maxSteps = 50, -- as many as one undo call takes back
    maxBytes = 16 * 1024 * 1024,
    name = function(self: any, name: string): string
        self.made += 1
        return `{name} ~{self.load}-{self.made}`
    end,
    -- writeScriptSource wrote `after` over `before` for the step that was recording into `open` when it began.
    -- Once that step is over it takes nothing more.
    note = function(self: any, open: any, inst: Instance, before: string, after: string)
        if not open or open ~= self.open or before == after then
            return
        end
        for _, t in open do
            if t.inst == inst then
                t.after = after
                return
            end
        end
        table.insert(open, { inst = inst, path = pathOf(inst), before = before, after = after })
    end,
    -- Called while the step is still recording.
    keep = function(self: any, step: string, texts: { any })
        pcall(function()
            -- set and cleared: Studio makes the step, and nothing stays in the place
            local service = game:GetService("ServerScriptService")
            service:SetAttribute("GaxiaUndoStep", true)
            service:SetAttribute("GaxiaUndoStep", nil)
        end)
        -- a new step ends redo: the steps undone so far can't come back
        for i = #self.order, 1, -1 do
            local old = self.steps[self.order[i]]
            if old.undone then
                for _, t in old.texts do
                    self.bytes -= if t.before then #t.before + #t.after else 0
                end
                self.steps[table.remove(self.order, i)] = nil
            end
        end
        self.steps[step] = { texts = texts }
        table.insert(self.order, step)
        for _, t in texts do
            self.bytes += #t.before + #t.after
        end
        while #self.order > self.maxSteps or self.bytes > self.maxBytes do
            for _, t in self.steps[table.remove(self.order, 1)].texts do
                self.bytes -= #t.before + #t.after
                t.before, t.after = nil, nil
            end
        end
    end,
    -- Before Undo or Redo of `step`.
    ready = function(self: any, step: string?)
        local kept = if step then self.steps[step] else nil
        if kept then
            kept.job = nil
            for _, t in kept.texts do
                t.gone = not t.inst:IsDescendantOf(game) -- not this step's doing
            end
        end
    end,
    -- After Undo or Redo of `step`: waits until its texts are back and adds them to the result `out`.
    -- False when `callEnd` came first or a script couldn't be written: the call stops there.
    await = function(self: any, step: string?, callEnd: number, out: any): boolean
        local kept = if step then self.steps[step] else nil
        if not kept then
            local load = string.match(step or "", " ~(%x+)%-%d+$")
            if load and load ~= self.load then
                out.note = "A step was made before the Studio plugin reloaded: script text it changed isn't back. explore read_script shows what a script holds."
            end
            return true
        end
        while not (kept.job and kept.job.done) and os.clock() < callEnd do
            task.wait()
        end
        local done = kept.job ~= nil and kept.job.done
        local job = if done then kept.job else { scripts = {}, not_restored = { { error = "out_of_time", hint = "Script text may still be on its way back: explore read_script before you change it." } } }
        for _, key in { "scripts", "not_restored" } do
            for _, entry in job[key] do
                local list = out[key] or {}
                for i, old in list do
                    if key == "scripts" and old.path == entry.path and not table.find(job.scripts, old) then
                        entry.previous_hash = old.previous_hash -- what the script held before the call
                        table.remove(list, i) -- an earlier step's: the script holds this one's text now
                        break
                    end
                end
                table.insert(list, entry)
                out[key] = list
            end
        end
        return done and not kept.job.refused
    end,
}

local function withRecording(name: string, fn: () -> any): any
    local session = sessionByThread[coroutine.running()]
    if session then
        name = "[" .. tostring(session.label) .. " #" .. tostring(session.tag) .. "] " .. name
    end
    local step = undoTexts:name(name)
    local recordingId
    pcall(function()
        recordingId = ChangeHistoryService:TryBeginRecording(step, name)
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
        undoTexts.open = {}
    end

    local success, result = pcall(fn)

    if own then
        session.recording = nil
    end
    if recordingId then
        openRecordings[recordingId] = nil
        local texts = undoTexts.open
        undoTexts.open = nil
        if success and #texts > 0 then
            undoTexts:keep(step, texts)
        end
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

-- Signal the Server-context stop watcher (the RunService:IsServer block near the
-- top of this file) so a second session can stop a play test even while THIS
-- plugin's command loop is yielded inside ExecutePlayModeAsync. Only SetSetting -
-- returns immediately, never blocks the control loop.
handlers.__stop_play = function(_payload)
    if RunService:IsRunning() and RunService:IsServer() then
        pcall(function() StudioTestService:EndTest({}) end) -- sent to the test's own copy
        return { ok = true }
    end
    local okIds, ids = pcall(function() return game:GetService("CoreGui"):GetAttribute("GaxiaRbxToolsTestOwners") end)
    pcall(function()
        for id in string.gmatch(if okIds and type(ids) == "string" then ids else studioId, "%S+") do
            plugin:SetSetting(STOP_SIGNAL.own .. id, true)
        end
        if playTestsStartedHere == 0 then
            plugin:SetSetting(STOP_SIGNAL.window, STOP_SIGNAL.stamp())
        end
    end)
    return { ok = true }
end

-- -- Undo / redo (Studio's history is shared by every agent and the user) --
-- In a shared Studio a session steps back only over its own "[label #tag]"
-- steps: it stops at the first step that is someone else's. Script text comes
-- back with its step (undoTexts): `scripts` lists it, `not_restored` what didn't.

handlers.undo = function(payload)
    local count = math.clamp(math.floor(tonumber(payload.count) or 1), 1, 50)
    local session = sessionByThread[coroutine.running()]
    local mine = if session and session.shared then " #" .. tostring(session.tag) .. "] " else nil
    local done = 0
    local out: any = {}
    local callEnd = os.clock() + 25 -- inside the server's 30 s budget
    for _ = 1, count do
        local ok, can, step = pcall(function()
            return ChangeHistoryService:GetCanUndo()
        end)
        if mine then
            if not ok or not can then
                break
            end
            if not string.find(tostring(step), mine, 1, true) then
                out.undone, out.error, out.code = done, "UNDO_NOT_YOURS", "UNDO_NOT_YOURS"
                out.newest_step = string.gsub(tostring(step), " ~%x+%-%d+$", "")
                return out
            end
        end
        undoTexts:ready(if ok and can then step else nil)
        if not pcall(function()
            ChangeHistoryService:Undo()
        end) then
            break
        end
        done += 1
        if not undoTexts:await(if ok and can then step else nil, callEnd, out) then
            break
        end
    end
    out.ok, out.undone = true, done
    return out
end

handlers.redo = function(payload)
    local count = math.clamp(math.floor(tonumber(payload.count) or 1), 1, 50)
    local session = sessionByThread[coroutine.running()]
    local mine = if session and session.shared then " #" .. tostring(session.tag) .. "] " else nil
    local done = 0
    local out: any = {}
    local callEnd = os.clock() + 25 -- inside the server's 30 s budget
    for _ = 1, count do
        local ok, can, step = pcall(function()
            return ChangeHistoryService:GetCanRedo()
        end)
        if mine then
            if not ok or not can then
                break
            end
            if not string.find(tostring(step), mine, 1, true) then
                out.redone, out.error, out.code = done, "REDO_NOT_YOURS", "REDO_NOT_YOURS"
                out.newest_step = string.gsub(tostring(step), " ~%x+%-%d+$", "")
                return out
            end
        end
        undoTexts:ready(if ok and can then step else nil)
        if not pcall(function()
            ChangeHistoryService:Redo()
        end) then
            break
        end
        done += 1
        if not undoTexts:await(if ok and can then step else nil, callEnd, out) then
            break
        end
    end
    out.ok, out.redone = true, done
    return out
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
-- Rotated parts contribute their true extent, and unions their geometry's:
-- it can lie far from their Position. Returns (min, max, partCount).
local function computeBounds(inst: Instance): (Vector3?, Vector3?, number)
    local minV: Vector3? = nil
    local maxV: Vector3? = nil
    local count = 0
    local function addPart(p: BasePart)
        if p:IsA("Terrain") then
            return
        end
        count += 1
        local cf, size = p.ExtentsCFrame, p.ExtentsSize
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
    local open = if undoTexts.putting then nil else undoTexts.open -- before anything yields: another command may open its own
    undoTexts.putting = false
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
    if s.Parent then -- a script not placed yet comes and goes with its own step
        undoTexts:note(open, s, before, after)
    end
    return { before = before, after = after, warning = warning }
end

-- Give `s`, a script not yet in the place, its text: .Source while Studio
-- takes it, else writeScriptSource (UpdateSourceAsync accepts a script with
-- no parent; that yields). Studio refuses a plugin's .Source of 200000
-- characters or more ("Provided string length ... max length (200000)").
-- Returns nil, or an error result.
local function setNewSource(s: Instance, text: string, deadline: number): any
    if #text < 200000 then
        (s :: any).Source = text
        return nil
    end
    local r = writeScriptSource(s, function()
        return text, nil
    end, nil, deadline)
    return if r.error then r else nil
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
            -- __MCP_Pkg_: a followed run's package (walkPackage)
            if
                string.sub(name, 1, #CLIENT_PREFIX) == CLIENT_PREFIX
                or string.sub(name, 1, #CHAN_PREFIX) == CHAN_PREFIX
                or (container == containers[1] and string.sub(name, 1, 10) == "__MCP_Pkg_")
            then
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
-- Undoing script text
-- OnUndo and OnRedo fire for the undo and redo commands and for the user's own
-- Ctrl+Z, at the next yield. The texts go back one step at a time, in the order
-- Studio took the steps, each only over the text that step left in the script.
-- ---------------------------------------------------------------------------

do
    local queue: { any } = {}
    local working = false

    local function putBack(job: any)
        local deadline = os.clock() + 100 -- as long as the longest writer (script sync) has
        local verb = if job.undo then "undone" else "redone"
        local pending: string? = nil
        for _, t in job.texts do
            local inst: Instance = t.inst
            local gone = t.gone and not inst:IsDescendantOf(game)
            t.gone = nil
            local from, to = t.before, t.after
            if job.undo then
                from, to = to, from
            end
            local function missed(err: string, hint: string)
                if not gone and not inst:IsDescendantOf(game) then
                    return -- the script went with this step
                end
                table.insert(job.not_restored, { path = t.path, error = err, wanted_hash = if to then fnv1a(to) else nil, hint = hint })
            end
            if not to then
                missed("not_kept", `The plugin keeps the script texts of the last {undoTexts.maxSteps} such steps (16 MB). Write the text again.`)
                continue
            end
            scriptSnapshots.put(t.path, fnv1a(from), from)
            scriptSnapshots.put(t.path, fnv1a(to), to)
            if gone then
                missed("not_in_place", "The script left the place outside this undo history, so its text couldn't come back.")
                continue
            end
            local later = `This step is already {verb}: the same call again would take another step. Once the script can be written (its tab closed, Script Injection allowed), {if job.undo then "redo, then undo" else "undo, then redo"} while nothing else has changed, or script revert to_hash=wanted_hash.`
            if pending then
                missed(pending, later)
                continue
            end
            -- a script outside the place too: a later step may already have taken it out, and redo brings it back
            local now = readScriptSource(inst)
            local r: any = nil
            if now == nil then
                r = { error = "unreadable" }
            elseif now == from then
                undoTexts.putting = true
                r = writeScriptSource(inst, function()
                    return to, nil
                end, fnv1a(from), math.min(os.clock() + WRITE_SECONDS, deadline))
            elseif now ~= to then
                r = { conflict = now }
            end
            if r and r.conflict then
                missed("changed_since", "The script was changed after this step, so its text was left as it was.")
            elseif r and r.error then
                if r.error == "permission_pending" or r.error == "write_pending" then
                    pending = "permission_pending"
                end
                job.refused = true
                missed(r.error, later)
            elseif inst:IsDescendantOf(game) then
                table.insert(job.scripts, { path = pathOf(inst), hash = fnv1a(to), previous_hash = fnv1a(from) })
            end
        end
        for _, t in job.texts do -- the cache holds few texts: these are the ones a revert asks for
            local to = if job.undo then t.before else t.after
            for _, e in job.not_restored do
                if to and e.path == t.path then
                    scriptSnapshots.put(t.path, fnv1a(to), to)
                end
            end
        end
    end

    local function follow(signal: RBXScriptSignal, undo: boolean)
        signal:Connect(function(step: any)
            local kept = undoTexts.steps[step]
            if not kept then
                return
            end
            kept.undone = undo
            kept.job = { texts = kept.texts, undo = undo, scripts = {}, not_restored = {}, done = false }
            table.insert(queue, kept.job)
            if working then
                return -- the step before it is still being put back
            end
            working = true
            while #queue > 0 do
                local job = table.remove(queue, 1) :: any
                local ok, err = (pcall :: any)(putBack, job)
                if not ok then
                    undoTexts.putting = false
                    table.insert(job.not_restored, { error = tostring(err) })
                end
                for _, e in job.not_restored do -- after Ctrl+Z nobody else says so
                    warn(`[Gaxia RBX Tools] {if job.undo then "Undo" else "Redo"} left the script text of {e.path or "a script"} as it is: {e.error}`)
                end
                job.done = true
            end
            working = false
        end)
    end
    follow(ChangeHistoryService.OnUndo, true)
    follow(ChangeHistoryService.OnRedo, false)
end
