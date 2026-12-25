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
                -- Not Destroy(): undo has to be able to put it back. What went with an
                -- ancestor stays in it, or undo would bring the ancestor back without it.
                if inst:IsDescendantOf(game) then
                    inst.Parent = nil
                end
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
