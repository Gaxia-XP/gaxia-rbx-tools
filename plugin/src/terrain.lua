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
