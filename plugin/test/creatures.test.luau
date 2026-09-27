-- Runs the creature examples in skills/mesh-modeling through the plugin's own
-- `run` op (MESH_OPS.run), then the float check that `mesh create` runs on the
-- result (floatingNote). plugin/test/run.mjs puts each .luau file there, and
-- each ```luau block there that ends in `return m`, into `examples` as
-- {name, code}, after mocks.luau, the "Mesh kit" section of the plugin,
-- floatingNote and MESH_OPS.run. Every example must build a mesh the run op
-- accepts, that fits one part and that has no floating piece.

local passed, failed = 0, 0
local failures: { string } = {}
local lines: { string } = {}

local function check(name: string, cond: any, detail: any?)
    if cond then
        passed += 1
    else
        failed += 1
        table.insert(failures, name .. (if detail ~= nil then ": " .. tostring(detail) else ""))
    end
end

local function V(x: number, y: number, z: number): Vector3
    return Vector3.new(x, y, z)
end

local PART = Color3.new(0.2, 0.4, 0.6)

-- A fresh mesh through the run op, as the first op of a `mesh create`.
local function run(code: string, ctx: any?): (any, string?, any)
    local m = MeshKit.new()
    local info, err = MESH_OPS.run(m, { code = code }, ctx or { partColor = PART })
    return m, err, info
end

-- Directed edges used by more than one face: neighbors wound against each other.
local function misWound(m: any): number
    local seen: { [string]: boolean } = {}
    local bad = 0
    for _, f in m.F do
        for k, v in f do
            local key = v .. ">" .. f[k % #f + 1]
            if seen[key] then
                bad += 1
            end
            seen[key] = true
        end
    end
    return bad
end

check("examples found", #examples >= 6, #examples)
for _, ex in examples do
    local fill = MeshKit.fill
    local m, err = run(ex.code)
    check(ex.name .. " runs", err == nil, err)
    check(ex.name .. " leaves MeshKit.fill as it was", MeshKit.fill == fill)
    if err == nil then
        local isMesh = #m.F > 0
        check(ex.name .. " returns a mesh", isMesh)
        if isMesh then
            local st = MeshKit.stats(m)
            check(ex.name .. " has a color per face", m.C ~= nil and #m.C == #m.F)
            local cornersMatch = true
            for i, f in m.F do
                if m.C and #m.C[i] ~= #f then
                    cornersMatch = false
                end
            end
            check(ex.name .. " has a color per corner", cornersMatch)
            check(ex.name .. " fits one part (<= 15,000 triangles)", st.triangles <= 15000, st.triangles)
            check(ex.name .. " has no non-manifold edges", st.non_manifold_edges == 0, st.non_manifold_edges)
            check(ex.name .. " winds neighboring faces the same way", misWound(m) == 0, misWound(m))
            local lowest, finite = math.huge, true
            for _, p in m.P do
                if p.X ~= p.X or p.Y ~= p.Y or p.Z ~= p.Z or math.abs(p.X) + math.abs(p.Y) + math.abs(p.Z) > 1e4 then
                    finite = false
                end
                lowest = math.min(lowest, p.Y)
            end
            check(ex.name .. " has finite points", finite)
            check(ex.name .. " stays above the ground", lowest > -0.02, lowest)
            local t0 = os.clock()
            local note = floatingNote(m, CFrame.new())
            local ms = (os.clock() - t0) * 1000
            check(ex.name .. " has no floating piece", note == nil, note)
            table.insert(lines, string.format("  %s: %d faces, %d triangles, %d open edges, size %s (float check %d ms)", ex.name,
                st.faces, st.triangles, st.open_edges, table.concat(st.size, " x "), ms))
        end
    end
end

-- the run op: builders given no color take the part's color, also when the mesh
-- was seeded before the run (a create whose later ops paint)
do
    local m, err = run("kit.blob(mesh, Vector3.new(0, 1, 0), Vector3.new(2, 2, 2), 4)\nreturn mesh")
    local allPart = err == nil and m.C ~= nil
    for _, cs in m.C or {} do
        for _, c in cs do
            if c ~= PART then
                allPart = false
            end
        end
    end
    check("run: nil colors take the part color", allPart, err)

    local seeded = MeshKit.new()
    seeded.C = {}
    local _, serr = MESH_OPS.run(seeded, { code = "kit.spike(mesh, Vector3.new(0, 0, 0), Vector3.new(0, 2, 0), 0.3)" }, { partColor = PART, baseColor = PART })
    local seededPart = serr == nil and #seeded.F > 0
    for _, cs in seeded.C do
        for _, c in cs do
            if c ~= PART then
                seededPart = false
            end
        end
    end
    check("run: a seeded mesh's nil colors take the part color", seededPart, serr)

    local _, lerr = run("local a = 1\n\nkit.tube(mesh, {{p = Vector3.new(0, 0, 0)}, {p = Vector3.new(0, 0, 1)}}, {color = function() end})")
    check("run: a kit error names the calling line", lerr ~= nil and string.find(lerr, "called from line 3 of your code", 1, true) ~= nil, lerr)
    local _, uerr = run("local a = 1\nerror('boom')")
    check("run: an error in the code names its own line", uerr ~= nil and string.find(uerr, 'MeshRun"]:2', 1, true) ~= nil and string.find(uerr, "called from", 1, true) == nil, uerr)
end

-- floatingNote: pieces touch when a vertex reaches the other's surface, an edge
-- crosses its faces, or its bounds hold them; overlapping bounds alone don't
do
    local function note(build: (any) -> ()): string?
        local m = MeshKit.new()
        build(m)
        return floatingNote(m, CFrame.new())
    end
    local red = Color3.new(1, 0, 0)
    local lifted = note(function(m)
        MeshKit.blob(m, V(0, 1, 0), V(2, 2, 2), 8, red)
        MeshKit.blob(m, V(0, 4, 0), V(1, 1, 1), 8, red)
    end)
    check("float: a piece in the air", lifted ~= nil and string.find(lifted, "1 piece(s) float", 1, true) ~= nil, lifted)
    local diagonal = note(function(m)
        MeshKit.blob(m, V(0, 1, 0), V(2, 2, 2), 8, red)
        MeshKit.blob(m, V(1.8, 2.8, 0), V(2, 2, 2), 8, red)
    end)
    check("float: overlapping bounds but apart", diagonal ~= nil and string.find(diagonal, "[1.8, 2.8, 0.0]", 1, true) ~= nil, diagonal)
    check("float: sunk 15% touches", note(function(m)
        MeshKit.blob(m, V(0, 1, 0), V(2, 2, 2), 8, red)
        MeshKit.blob(m, V(0, 2.35, 0), V(1, 1, 1), 8, red)
    end) == nil)
    check("float: inside the bounds of another", note(function(m)
        MeshKit.blob(m, V(0, 2, 0), V(4, 4, 4), 8, red)
        MeshKit.blob(m, V(0, 2.5, 0), V(0.5, 0.5, 0.5), 6, red)
    end) == nil)
    check("float: a tube started inside a body", note(function(m)
        MeshKit.blob(m, V(0, 1, 0), V(4, 2, 2), 8, red)
        MeshKit.tube(m, { { p = V(0, 1.2, 0), w = 0.3 }, { p = V(0, 3, 1.5), w = 0.3 }, { p = V(0, 4, 3), w = 0.2 } }, { sides = 8, endCap = "point", color = red })
    end) == nil)
    check("float: a chain of touching pieces reaches the ground", note(function(m)
        MeshKit.blob(m, V(0, 1, 0), V(2, 2, 2), 8, red)
        MeshKit.blob(m, V(0, 2.35, 0), V(1, 1, 1), 8, red)
        MeshKit.blob(m, V(0, 3.06, 0), V(0.6, 0.6, 0.6), 6, red)
    end) == nil)
    -- a coarse pole through a thick slab: no vertex of either is near the
    -- other's surface, only the pole's long edges cross the slab's top
    local slab = MeshKit.box(V(10, 4, 10), V(1, 1, 1))
    for i, p in slab.P do
        slab.P[i] = p + V(0, 2, 0)
    end
    MeshKit.tube(slab, { { p = V(0, 2.5, 0), w = 0.05 }, { p = V(0, 7.5, 0), w = 0.05 } }, { sides = 3, step = 10, color = red })
    local pole = floatingNote(slab, CFrame.new())
    check("float: an edge crossing a face touches", pole == nil, pole)
    local placed = MeshKit.new()
    MeshKit.blob(placed, V(0, 1, 0), V(2, 2, 2), 8, red)
    MeshKit.blob(placed, V(0, 4, 0), V(1, 1, 1), 8, red)
    local world = floatingNote(placed, CFrame.new(10, 0, 0))
    check("float: centers are in world space", world ~= nil and string.find(world, "[10.0, 4.0, 0.0]", 1, true) ~= nil, world)
end

print(string.format("creature examples: %d passed, %d failed", passed, failed))
for _, l in lines do
    print(l)
end
for _, f in failures do
    print("  FAIL " .. f)
end
if failed > 0 then
    error(string.format("%d creature example check(s) failed", failed))
end
