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
-- (server/lib/luau/vet.mjs). Collection fails closed: what a cap or the byte budget
-- cuts is marked, and an error fails the whole command.

local VET_BUDGET = 900 * 1024 -- encoded JSON bytes per collect; Studio refuses to post about 1000 KB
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
-- (server/lib/assets/asset-vet.mjs). An error before anything is placed carries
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
            folder.Parent = nil -- not Destroy(): undo puts the assets back in it
        end
        return { ok = true, roots = paths, released = target ~= nil, verdict = verdict }
    end)
end

-- -- script lint's feed (gameplay-01): asset_collect with scripts_only --
-- Every script under the roots (path, class, where it runs, its text) and every
-- remote, for the server's rules (server/lib/luau/luau-lint.mjs), with a collect's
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

-- The path with each name that holds a dot or a bracket written as ["name"],
-- so the server can split it (GetFullName joins names with dots); nil when no
-- name needs it.
local function bracketPath(inst: Instance): string?
    local parts: { string } = {}
    local needs = false
    local cur: Instance? = inst
    while cur and cur ~= game do
        local name = cur.Name
        -- split, not a pattern: the vetting section holds no patterns (plugin-contract test)
        if #string.split(name, ".") > 1 or #string.split(name, "[") > 1 or #string.split(name, "]") > 1 then
            needs = true
            table.insert(parts, 1, '["' .. name .. '"]')
        else
            table.insert(parts, 1, "." .. name)
        end
        cur = cur.Parent
    end
    if not needs then
        return nil
    end
    local p = table.concat(parts)
    return (vetEscape(if string.sub(p, 1, 1) == "." then string.sub(p, 2) else p))
end

-- One node: {i, class, path} for a remote, plus epath (bracketPath) when a
-- name holds a dot; a script adds run_context, enabled, runs, script_id
-- (MCP_ScriptId), ordinal and source, or source_unreadable; source_truncated
-- and invalid_utf8 mark what the cap cut or escaped.
local function lintNode(inst: Instance, i: number): any
    local node: any = { i = i, class = inst.ClassName, path = vetPath(inst), epath = bracketPath(inst) }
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
