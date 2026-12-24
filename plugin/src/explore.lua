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
