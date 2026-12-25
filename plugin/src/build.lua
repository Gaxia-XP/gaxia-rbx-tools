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
    -- Resolve primary by its old path first: the move below changes every path.
    local primaryBefore: Instance? = if payload.primary then resolveRef(tostring(payload.primary), nil) else nil
    return withRecording("MCP build group", function()
        local container = Instance.new(className)
        container.Name = tostring(payload.name or className)
        -- In the place first: undo loses what was moved into a container that wasn't there yet.
        container.Parent = parent
        for _, inst in ipairs(found) do
            inst.Parent = container
        end
        local out: any = { path = pathOf(container), count = #found }
        if className == "Model" and payload.primary then
            local primary = primaryBefore
            if not (primary and primary:IsDescendantOf(container)) then
                primary = resolveRef(tostring(payload.primary), container)
            end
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
                if p:IsDescendantOf(game) then -- not one that went with its ancestor
                    p.Parent = nil -- undoable, unlike Destroy()
                end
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
        -- Copies never land on what `parent` holds, unless it is Workspace, which
        -- holds the ground too: then only the templates and this call's copies are left out.
        local exclude: { Instance } = table.clone(templates)
        if parent ~= workspace then
            table.insert(exclude, parent)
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
            if parent == workspace then
                params:AddToFilter(copy)
            end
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
            if skipped.miss == attempts and parent ~= workspace then
                out.note ..= `. Ground inside parent ({pathOf(parent)}) doesn't count: pass a folder that doesn't hold the ground`
            end
        end
        return out
    end)
end

-- -- texture ----------------------------------------------------------------
-- A tiling Texture on the faces of parts: the built-in grid tile (white on
-- transparent, a thin line on the tile seam and a brighter plus at each corner,
-- so the part's Color shows through) or any tiling image the place can load.
-- The tile's pixels and the layout are plain Luau (the unit tests run them).

local TEXTURE = {
    SIZE = 512, -- px of the built-in tile
    HALF_LINE = 3, -- px: the seam line is 6 px wide across two tiles
    LINE_ALPHA = 0.55,
    HALF_PLUS = 7, -- px: the corner plus is 14 px thick
    ARM = 58, -- px: each arm of the plus, from the corner
    MIN_FACE = 1.2, -- studs: a face smaller than this both ways gets no texture [Choice]
    MAX_TEXTURES = 6000, -- per call [Choice]
    NAME = "GridTexture",
}
local TEXTURE_FACES = { "Top", "Bottom", "Front", "Back", "Left", "Right" }

-- Alpha (0..255) of the built-in grid tile at pixel (x, y); the colour is white everywhere.
local function gridTileAlpha(x: number, y: number): number
    local size = TEXTURE.SIZE
    local dx = math.min(x + 0.5, size - (x + 0.5)) -- distance to the nearest tile seam
    local dy = math.min(y + 0.5, size - (y + 0.5))
    local line = TEXTURE.LINE_ALPHA * math.clamp(TEXTURE.HALF_LINE - math.min(dx, dy) + 0.5, 0, 1)
    local plus = math.max(
        math.clamp(TEXTURE.HALF_PLUS - dy + 0.5, 0, 1) * math.clamp(TEXTURE.ARM - dx + 0.5, 0, 1),
        math.clamp(TEXTURE.HALF_PLUS - dx + 0.5, 0, 1) * math.clamp(TEXTURE.ARM - dy + 0.5, 0, 1)
    )
    return math.floor(math.max(line, plus) * 255 + 0.5)
end

-- The part's size along a face's U and V: Top/Bottom X, Z; Front/Back X, Y; Left/Right Z, Y.
local function textureFaceSize(size: Vector3, face: string): (number, number)
    if face == "Top" or face == "Bottom" then
        return size.X, size.Z
    elseif face == "Front" or face == "Back" then
        return size.X, size.Y
    end
    return size.Z, size.Y
end

-- Offset that centres square tiles on a face `s` studs long. A Texture's tile
-- lines sit at k * tile - offset from the face corner. Of "a line on the
-- centre" and "a tile on the centre" it takes the one that leaves the bigger
-- piece at both ends.
local function textureCentre(s: number, tile: number): number
    local onLine = (s / 2) % tile
    local onTile = (s / 2 + tile / 2) % tile
    if onLine < 1e-3 then
        onLine = tile
    end
    if onTile < 1e-3 then
        onTile = tile
    end
    return if onLine >= onTile then (-s / 2) % tile else (-s / 2 + tile / 2) % tile
end

-- StudsPerTileU, OffsetStudsU, StudsPerTileV, OffsetStudsV for a face su x sv studs.
-- "centered": square tiles of `tile` studs, the same piece at both ends.
-- "fit": whole tiles from edge to edge, so tile lines lie on the face's edges;
-- an axis whose tile would be under 0.6 of the other's takes the other's
-- tile, centred on a tile (a thin face gets no squeezed tiles).
local function textureLayout(su: number, sv: number, tile: number, layout: string): (number, number, number, number)
    if layout ~= "fit" then
        return tile, textureCentre(su, tile), tile, textureCentre(sv, tile)
    end
    local tu = su / math.max(1, math.round(su / tile))
    local tv = sv / math.max(1, math.round(sv / tile))
    local ou, ov = 0, 0
    if tu < 0.6 * tv then
        tu = tv
        ou = (-su / 2 + tu / 2) % tu
    elseif tv < 0.6 * tu then
        tv = tu
        ov = (-sv / 2 + tv / 2) % tv
    end
    return tu, ou, tv, ov
end

local gridTile: any = nil -- the built-in tile as an EditableImage, drawn once per plugin session

local function gridTileImage(): (any, string?)
    if gridTile then
        return gridTile, nil
    end
    local size = TEXTURE.SIZE
    local ok, img = pcall(function()
        return (AssetService :: any):CreateEditableImage({ Size = Vector2.new(size, size) })
    end)
    if not ok or not img then
        return nil, "CreateEditableImage failed: " .. tostring(img)
    end
    local pixels = buffer.create(size * size * 4)
    buffer.fill(pixels, 0, 255)
    for y = 0, size - 1 do
        for x = 0, size - 1 do
            buffer.writeu8(pixels, (y * size + x) * 4 + 3, gridTileAlpha(x, y))
        end
    end
    img:WritePixelsBuffer(Vector2.zero, Vector2.new(size, size), pixels)
    gridTile = img
    return img, nil
end

-- Uploads the built-in tile as an Image asset (moderated, owned by the place's
-- creator, so the place can load it). Returns its content id.
local function publishGridTile(name: string): (string?, string?)
    local img, err = gridTileImage()
    if not img then
        return nil, err
    end
    local params: { [string]: any } = {
        Name = string.sub(name, 1, 50),
        Description = "Grid tile made with the Gaxia RBX Tools build texture action",
    }
    if game.CreatorType == Enum.CreatorType.Group and game.CreatorId ~= 0 then
        params.CreatorId = game.CreatorId
        params.CreatorType = Enum.AssetCreatorType.Group
    end
    local ok, result, assetId = pcall(function()
        return AssetService:CreateAssetAsync(img, Enum.AssetType.Image, params)
    end)
    if not ok then
        return nil, "CreateAssetAsync failed: " .. tostring(result)
    end
    if result ~= Enum.CreateAssetResult.Success then
        return nil, `upload failed: {result} {assetId}`
    end
    return "rbxassetid://" .. tostring(assetId), nil
end

handlers.build_texture = function(payload)
    local roots, missing = resolveMany(payload.paths)
    if #missing > 0 then
        return { error = "not found: " .. table.concat(missing, ", ") }
    end
    local name: string = if type(payload.name) == "string" and payload.name ~= "" then payload.name else TEXTURE.NAME
    local tile = math.clamp(tonumber(payload.tile) or 4, 0.5, 64)
    local layout = if payload.layout == "fit" then "fit" else "centered"
    local faces: { string } = {}
    if isList(payload.faces) then
        for _, f in ipairs(payload.faces) do
            local known: string? = nil
            for _, face in ipairs(TEXTURE_FACES) do
                if string.lower(face) == string.lower(tostring(f)) then
                    known = face
                end
            end
            if not known then
                return { error = `unknown face {tostring(f)}: use Top, Bottom, Front, Back, Left, Right` }
            end
            table.insert(faces, known)
        end
    else
        faces = { "Top", "Front", "Back", "Left", "Right" }
    end
    local color: Color3? = nil
    if payload.color ~= nil then
        color = toColor3(payload.color)
        if not color then
            return { error = "color must be a hex string, a color name or [r,g,b]" }
        end
    end
    local transparency = math.clamp(tonumber(payload.transparency) or 0, 0, 1)

    -- every part at or under the paths, once
    local parts: { BasePart } = {}
    local seen: { [Instance]: boolean } = {}
    for _, root in ipairs(roots) do
        local found = root:GetDescendants()
        table.insert(found, 1, root)
        for _, inst in ipairs(found) do
            if inst:IsA("BasePart") and not inst:IsA("Terrain") and not seen[inst] then
                seen[inst] = true
                table.insert(parts, inst)
            end
        end
    end
    if #parts == 0 then
        return { error = "no parts at or under `paths`" }
    end

    if payload.remove == true then
        return withRecording("MCP build texture", function()
            local removed = 0
            for _, part in ipairs(parts) do
                for _, child in ipairs(part:GetChildren()) do
                    if child:IsA("Texture") and child.Name == name then
                        child.Parent = nil -- undoable, unlike Destroy()
                        removed += 1
                    end
                end
            end
            return { ok = true, removed = removed, parts = #parts, name = name }
        end)
    end
    if #parts * #faces > TEXTURE.MAX_TEXTURES then
        return { error = `{#parts} parts x {#faces} faces is over {TEXTURE.MAX_TEXTURES} textures in one call: narrow paths or pass fewer faces` }
    end

    -- the image: an asset the caller names, the built-in tile uploaded now, or
    -- the built-in tile as a session-only preview
    local contentId: string? = nil
    if payload.image ~= nil then
        local v = payload.image
        contentId = assetUrl(if type(v) == "string" then (string.match(v, "^rbxassetid://(%d+)$") or v) else v)
        if not contentId then
            return { error = "image must be an asset id: 123 or rbxassetid://123" }
        end
    end
    local previewImage: any = nil
    local published = false
    if not contentId then
        if payload.publish == true then
            local id, err = publishGridTile(name)
            if not id then
                return { error = err }
            end
            contentId = id
            published = true
        else
            local img, err = gridTileImage()
            if not img then
                return { error = err }
            end
            previewImage = img
        end
    end

    return withRecording("MCP build texture", function()
        local made, textured = 0, 0
        local skipped = { see_through = 0, not_a_block = 0, too_small = 0 }
        for _, part in ipairs(parts) do
            for _, child in ipairs(part:GetChildren()) do
                if child:IsA("Texture") and child.Name == name then
                    child.Parent = nil -- undoable, unlike Destroy()
                end
            end
            if part.Transparency > 0 then
                skipped.see_through += 1
                continue
            end
            if part:IsA("Part") and (part :: Part).Shape ~= Enum.PartType.Block then
                skipped.not_a_block += 1
                continue
            end
            local size = part.Size
            local wedge = part:IsA("WedgePart") -- its slope is the Top face
            local before = made
            for _, face in ipairs(faces) do
                local su, sv = textureFaceSize(size, face)
                if (su < TEXTURE.MIN_FACE and sv < TEXTURE.MIN_FACE) or (wedge and face == "Front") then
                    continue
                end
                local tu, ou, tv, ov = textureLayout(su, sv, tile, layout)
                local texture = Instance.new("Texture")
                texture.Name = name
                texture.Face = (Enum.NormalId :: any)[face]
                texture.StudsPerTileU = tu
                texture.StudsPerTileV = tv
                texture.OffsetStudsU = ou
                texture.OffsetStudsV = ov
                texture.Transparency = transparency
                if color then
                    texture.Color3 = color
                end
                if previewImage then
                    (texture :: any).TextureContent = (Content :: any).fromObject(previewImage)
                    texture.Archivable = false -- an EditableImage is not saved with the place
                else
                    texture.Texture = contentId :: string
                end
                texture.Parent = part
                made += 1
            end
            if made > before then
                textured += 1
            else
                skipped.too_small += 1
            end
        end
        for k, v in pairs(skipped) do
            if v == 0 then
                skipped[k] = nil
            end
        end
        local out: any = { ok = made > 0, textures = made, parts = textured, tile = tile, layout = layout, name = name, skipped = skipped }
        if previewImage then
            out.preview = true
            out.note = "preview only: the tile is drawn in this Studio session and is not saved with the place. To keep it, ask the user, then run again with publish:true (uploads the tile as an Image owned by the place's creator), or with `image`."
        else
            out.image = contentId
            if published then
                out.note = "uploaded. A new image can take a while to show (moderation); pass image:" .. tostring(contentId) .. " in later calls instead of publishing again."
            end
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

-- A part's class plus its shape or mesh. A union's shape isn't readable: where its
-- geometry lies off its Position tells apart some that fill the same box.
local function dupKind(p: BasePart): string
    if p:IsA("Part") then
        return p.ClassName .. ":" .. p.Shape.Name
    elseif p:IsA("MeshPart") then
        return p.ClassName .. ":" .. p.MeshId
    elseif p:IsA("PartOperation") then
        local o = p.CFrame:PointToObjectSpace(p.ExtentsCFrame.Position)
        return string.format("%s:%d,%d,%d", p.ClassName, math.round(o.X * 1000), math.round(o.Y * 1000), math.round(o.Z * 1000))
    end
    return p.ClassName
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
        boxes[i] = lintBox(p.ExtentsCFrame, p.ExtentsSize)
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
        local key = dupKey(dupKind(p), p.ExtentsCFrame, p.ExtentsSize)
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
