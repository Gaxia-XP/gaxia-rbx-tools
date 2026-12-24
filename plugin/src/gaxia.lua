-- ---------------------------------------------------------------------------
-- Gaxia packages (script install_gaxia): the server sends the bundled
-- payload.rbxm (tools/gaxia-payload/build.mjs) as base64; it is deserialized
-- and its four roots replace the place's copies in one undo step. Each root is
-- stamped with the bundle id (attribute GaxiaBundle) so the next call can tell
-- an up-to-date install from an older or hand-made one.
-- ---------------------------------------------------------------------------
do
    -- Root name -> the service (and child) it lives in.
    local GAXIA_ROOTS = {
        { name = "__GaxPkgs", class = "ModuleScript", parent = { "ReplicatedStorage" } },
        { name = "__GaxPkgs_Server", class = "ModuleScript", parent = { "ServerStorage" } },
        { name = "Gaxia_ServerBootstrap", class = "Script", parent = { "ServerScriptService" } },
        { name = "Gaxia_ClientBootstrap", class = "LocalScript", parent = { "StarterPlayer", "StarterPlayerScripts" } },
    }
    -- Roots of Gaxia builds from before the rename to __GaxPkgs: still found, and removed by a forced install.
    local GAXIA_LEGACY = {
        { name = "Gaxia_Packages", parent = { "ReplicatedStorage" } },
        { name = "Gaxia_Packages_Server", parent = { "ServerStorage" } },
    }

    -- The container a root lives in, or nil. Never creates one: StarterPlayerScripts
    -- can't be made with Instance.new, so a place without it is reported instead.
    local function gaxiaParent(spec: { string }): Instance?
        local inst: Instance? = game:GetService(spec[1] :: any)
        for i = 2, #spec do
            if not inst then
                return nil
            end
            inst = inst:FindFirstChild(spec[i])
        end
        return inst
    end

    local function gaxiaStatus()
        local roots: { [string]: any } = {}
        local found = false
        local present = 0
        for _, root in GAXIA_ROOTS do
            local parent = gaxiaParent(root.parent)
            local inst = parent and parent:FindFirstChild(root.name)
            if inst then
                found = true
                present += 1
            end
            roots[root.name] = if inst then { path = pathOf(inst), bundle = inst:GetAttribute("GaxiaBundle") } else false
        end
        local main = roots.__GaxPkgs
        local mainBundle = if main then main.bundle else nil
        -- Complete: every root is there and carries the same bundle stamp as __GaxPkgs.
        local complete = present == #GAXIA_ROOTS and mainBundle ~= nil
        if complete then
            for _, root in GAXIA_ROOTS do
                if roots[root.name].bundle ~= mainBundle then
                    complete = false
                end
            end
        end
        local legacy = {}
        for _, root in GAXIA_LEGACY do
            local parent = gaxiaParent(root.parent)
            local inst = parent and parent:FindFirstChild(root.name)
            if inst then
                found = true
                table.insert(legacy, pathOf(inst))
            end
        end
        return {
            ok = true,
            installed = found,
            bundle = mainBundle,
            complete = complete,
            roots = roots,
            legacy = if #legacy > 0 then legacy else nil,
        }
    end

    handlers.gaxia_status = function(_payload)
        return gaxiaStatus()
    end

    handlers.gaxia_install = function(payload)
        local bundle = payload.bundle
        if type(payload.data) ~= "string" or type(bundle) ~= "string" then
            return { error = "gaxia_install: needs `data` (base64 .rbxm) and `bundle`" }
        end
        local status = gaxiaStatus()
        -- This bundle with a root missing or unstamped is repaired without force: it's the same version.
        local repair = status.bundle == bundle and not status.legacy and not status.complete
        if status.installed and payload.force ~= true and not repair then
            if status.bundle == bundle and not status.legacy then
                return { ok = true, status = "up_to_date", bundle = bundle }
            end
            return {
                error = "GAXIA_PRESENT: this place already has Gaxia packages ("
                    .. tostring(status.bundle or "unknown bundle")
                    .. "). Nothing was changed; pass force to replace them with " .. bundle .. ".",
                installed = status.roots,
                legacy = status.legacy,
            }
        end

        local EncodingService = game:GetService("EncodingService")
        local okDecode, raw = pcall(function()
            return EncodingService:Base64Decode(buffer.fromstring(payload.data))
        end)
        if not okDecode then
            return { error = "gaxia_install: base64 decode failed: " .. tostring(raw) }
        end
        local okLoad, loaded = pcall(function()
            return SerializationService:DeserializeInstancesAsync(raw)
        end)
        if not okLoad or type(loaded) ~= "table" then
            return { error = "gaxia_install: DeserializeInstancesAsync failed: " .. tostring(loaded) }
        end
        -- Rojo writes the project's root Folder ("Payload"); its children are the roots.
        local items: { Instance } = loaded
        if #items == 1 and items[1]:IsA("Folder") then
            items = items[1]:GetChildren()
        end
        local byName: { [string]: Instance } = {}
        for _, inst in items do
            byName[inst.Name] = inst
        end
        local parents: { [string]: Instance } = {}
        for _, root in GAXIA_ROOTS do
            local inst = byName[root.name]
            if not inst or not inst:IsA(root.class) then
                return { error = "gaxia_install: the payload has no " .. root.class .. " " .. root.name .. " (rebuild it with tools/gaxia-payload/build.mjs)" }
            end
            local parent = gaxiaParent(root.parent)
            if not parent then
                return {
                    error = "gaxia_install: the place has no " .. table.concat(root.parent, ".")
                        .. " for " .. root.name .. ". Nothing was changed; restore it (Studio's StarterPlayer always has one), then retry.",
                }
            end
            parents[root.name] = parent
        end

        return withRecording("MCP install Gaxia " .. bundle, function()
            local installed = {}
            local replaced = {}
            for _, root in GAXIA_LEGACY do
                local parent = gaxiaParent(root.parent)
                local old = parent and parent:FindFirstChild(root.name)
                if old then
                    table.insert(replaced, pathOf(old))
                    old.Parent = nil -- undoable, unlike Destroy()
                end
            end
            for _, root in GAXIA_ROOTS do
                local parent = parents[root.name]
                for _, old in parent:GetChildren() do
                    if old.Name == root.name then
                        table.insert(replaced, pathOf(old))
                        old.Parent = nil -- undoable, unlike Destroy()
                    end
                end
                local inst = byName[root.name]
                local scripts = if inst:IsA("LuaSourceContainer") then 1 else 0
                for _, d in inst:GetDescendants() do
                    if d:IsA("LuaSourceContainer") then
                        scripts += 1
                    end
                end
                inst:SetAttribute("GaxiaBundle", bundle)
                inst.Parent = parent
                table.insert(installed, { path = pathOf(inst), scripts = scripts })
            end
            return {
                ok = true,
                status = if #replaced > 0 then "replaced" else "installed",
                bundle = bundle,
                installed = installed,
                replaced = if #replaced > 0 then replaced else nil,
            }
        end)
    end
end
