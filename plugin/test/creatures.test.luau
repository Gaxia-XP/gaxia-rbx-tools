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

-- Face-connected pieces (what floatingNote checks one against another).
local function islands(m: any): number
    local parent: { number } = {}
    for i = 1, #m.P do
        parent[i] = i
    end
    local function find(x: number): number
        while parent[x] ~= x do
            parent[x] = parent[parent[x]]
            x = parent[x]
        end
        return x
    end
    for _, f in m.F do
        for k = 2, #f do
            local a, b = find(f[1]), find(f[k])
            if a ~= b then
                parent[b] = a
            end
        end
    end
    local roots: { [number]: boolean } = {}
    local n = 0
    for _, f in m.F do
        local r = find(f[1])
        if not roots[r] then
            roots[r] = true
            n += 1
        end
    end
    return n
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
            local pieces = islands(m)
            check(ex.name .. " is checked for floating pieces (2 to FLOAT_MAX_PIECES pieces)", pieces >= 2 and pieces <= FLOAT_MAX_PIECES, pieces)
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

    local padded = MeshKit.new()
    padded.C = {}
    local _, perr = MESH_OPS.run(padded, {
        code = "for _, p in {Vector3.new(0, 0, 0), Vector3.new(1, 0, 0), Vector3.new(0, 1, 0)} do table.insert(mesh.P, p) end\ntable.insert(mesh.F, {1, 2, 3})",
    }, { partColor = PART, baseColor = PART })
    check("run: faces the code adds to a seeded mesh get the part color", perr == nil and padded.C[1] ~= nil and padded.C[1][1] == PART, perr)

    -- an edit of a colored mesh: nil colors are the fill its create used
    local FILL = Color3.new(0.6, 0.5, 0.3)
    local colored = MeshKit.new()
    MeshKit.blob(colored, V(0, 1, 0), V(2, 2, 2), 4, Color3.new(1, 0, 0))
    local _, eerr = MESH_OPS.run(colored, { code = "kit.spike(mesh, Vector3.new(0, 2, 0), Vector3.new(0, 3, 0), 0.2)" }, { partColor = MeshKit.WHITE, fill = FILL })
    check("run: an edit's nil colors take the create's fill", eerr == nil and colored.C[#colored.F][1] == FILL, eerr)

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

    -- each contact rule alone: a vertex over the middle of a face, within reach
    local function slab(size: Vector3, segs: Vector3): any
        local s = MeshKit.box(size, segs)
        for i, p in s.P do
            s.P[i] = p + V(0, size.Y / 2, 0)
        end
        return s
    end
    local rest = slab(V(10, 1, 10), V(1, 1, 1))
    MeshKit.blob(rest, V(1.3, 1.55, 0.7), V(1, 1, 1), 8, red)
    local restNote = floatingNote(rest, CFrame.new())
    check("float: a vertex resting just above a face touches", restNote == nil, restNote)
    check("float: a small piece listed before the one it's inside", note(function(m)
        MeshKit.blob(m, V(0, 2.5, 0), V(0.5, 0.5, 0.5), 6, red)
        MeshKit.blob(m, V(0, 2, 0), V(4, 4, 4), 8, red)
    end) == nil)
    -- a pole above a slab: its edges' lines cross the slab, the edges don't
    local above = slab(V(10, 1, 10), V(2, 1, 2))
    MeshKit.tube(above, { { p = V(0, 3, 0), w = 0.05 }, { p = V(0, 6, 0), w = 0.05 } }, { sides = 3, step = 10, color = red })
    local aboveNote = floatingNote(above, CFrame.new())
    check("float: an edge that stops short of a face doesn't touch it", aboveNote ~= nil and string.find(aboveNote, "1 piece(s) float", 1, true) ~= nil, aboveNote)
    -- three pieces, one in the air
    local three = note(function(m)
        MeshKit.blob(m, V(0, 1, 0), V(2, 2, 2), 8, red)
        MeshKit.blob(m, V(0, 2.35, 0), V(1, 1, 1), 8, red)
        MeshKit.blob(m, V(5, 5, 0), V(1, 1, 1), 8, red)
    end)
    check("float: one of three pieces in the air", three ~= nil and string.find(three, "1 piece(s) float", 1, true) ~= nil and string.find(three, "[5.0, 5.0, 0.0]", 1, true) ~= nil, three)
    -- the main body above small pieces on the ground, and above bigger ones
    local body = note(function(m)
        for i = 1, 3 do
            MeshKit.blob(m, V(i * 1.5 - 3, 0.15, 3), V(0.4, 0.3, 0.4), 4, red)
        end
        MeshKit.blob(m, V(0, 5, 0), V(4, 4, 4), 8, red)
    end)
    check("float: the main body floats", body ~= nil and string.find(body, "the main body (the biggest group of touching pieces: center [0.0, 5.0, 0.0], y 3.0 to 7.0) floats", 1, true) ~= nil and string.find(body, "on 3 other piece(s)", 1, true) ~= nil and string.find(body, "[-1.5, 0.1, 3.0] y 0.0 to 0.3", 1, true) ~= nil and string.find(body, "float too", 1, true) == nil, body)
    -- a head (with two eyes sunk into it) apart from its body, both above what
    -- stands on the ground: the note gives each one's height range and names
    -- the body and a small stray as floating too, the bigger first, and not
    -- the head's own eyes. The stray is made before the body, so only the size
    -- sort puts the body first.
    local apart = note(function(m)
        for i = 1, 3 do
            MeshKit.blob(m, V(i * 1.5 - 3, 0.15, 3), V(0.4, 0.3, 0.4), 4, red)
        end
        MeshKit.blob(m, V(0, 6, 0), V(4, 4, 4), 10, red)
        for _, x in { -0.7, 0.7 } do
            MeshKit.blob(m, V(x, 6.3, -1.85), V(0.5, 0.5, 0.5), 4, red)
        end
        MeshKit.blob(m, V(3, 3, 0), V(0.5, 0.5, 0.5), 4, red)
        MeshKit.blob(m, V(0, 2.4, 0), V(2, 2, 2), 6, red)
    end)
    check(
        "float: the main body note names the other floating pieces, biggest first",
        apart ~= nil
            and string.find(apart, "y 4.0 to 8.0) floats", 1, true) ~= nil
            and string.find(apart, "2 other piece(s) float too (world centers [0.0, 2.4, 0.0] y 1.4 to 3.4 move [0.00, -1.40, 2.12]; [3.0, 3.0, 0.0] y 2.8 to 3.2 move [-1.86, -1.74, 2.12])", 1, true) ~= nil,
        apart
    )
    -- the moves: a piece 1.5 above a body sinks 15% of its own height into it
    check("float: the move closes the gap and sinks 15%", lifted ~= nil and string.find(lifted, "[0.0, 4.0, 0.0] y 3.5 to 4.5 move [0.00, -1.65, 0.00]", 1, true) ~= nil, lifted)
    -- in the part's frame: a part placed at z 1.5 and turned a quarter
    -- round gives the numbers its code used; in the world, where it stands
    local placed = MeshKit.new()
    MeshKit.blob(placed, V(0, 1, 0), V(2, 2, 2), 8, red)
    MeshKit.blob(placed, V(0, 4, 0), V(1, 1, 1), 8, red)
    MeshKit.blob(placed, V(1, 1.5, -2), V(0.5, 0.5, 0.5), 6, red)
    local at = CFrame.new(3, 0, 1.5) * CFrame.Angles(0, math.rad(90), 0)
    local own, there = floatingNote(placed, at, { inPart = true }), floatingNote(placed, at)
    check(
        "float: centers and moves in the part's frame",
        own ~= nil and string.find(own, "(centers in the part's frame [0.0, 4.0, 0.0] y 3.5 to 4.5 move [0.00, -1.65, 0.00]; [1.0, 1.5, -2.0] y 1.2 to 1.8 move [-0.49, -0.27, 0.97])", 1, true) ~= nil,
        own
    )
    check("float: centers in the world", there ~= nil and string.find(there, "(world centers [3.0, 4.0, 1.5] y 3.5 to 4.5 move [0.00, -1.65, 0.00]; [1.0, 1.5, 0.5] y 1.2 to 1.8 move [0.97, -0.27, 0.49])", 1, true) ~= nil, there)
    -- the settle op moves them, and reports what moved in the part's frame
    local settled = MESH_OPS.settle(placed, {}, { origin = at, partFrame = true })
    check(
        "float settle: moves every floating piece",
        settled ~= nil and settled.moved == 2 and floatingNote(placed, at) == nil and string.find(settled.pieces[1], "[0.0, 4.0, 0.0] by [0.00, -1.65, 0.00]", 1, true) ~= nil,
        if settled then table.concat(settled.pieces or {}, "; ") else nil
    )
    local calm = MeshKit.new()
    MeshKit.blob(calm, V(0, 1, 0), V(2, 2, 2), 8, red)
    MeshKit.blob(calm, V(0, 2.35, 0), V(1, 1, 1), 8, red)
    local before = calm.P[#calm.P]
    local nothing = MESH_OPS.settle(calm, {}, { origin = CFrame.new() })
    check("float settle: nothing floats, nothing moves", nothing ~= nil and nothing.moved == 0 and nothing.pieces == nil and calm.P[#calm.P] == before)
    -- The bounds of vertices first..last.
    local function span(m: any, first: number, last: number): (Vector3, Vector3)
        local lo, hi = V(math.huge, math.huge, math.huge), V(-math.huge, -math.huge, -math.huge)
        for i = first, last do
            lo, hi = lo:Min(m.P[i]), hi:Max(m.P[i])
        end
        return lo, hi
    end
    -- same-size segments of a tail keep their chain: each one is held by the
    -- one nearer the body, not piled onto the body
    local tailChain = MeshKit.new()
    MeshKit.blob(tailChain, V(0, 1, 0), V(2, 2, 2), 8, red)
    local x, tip = 1.3, 0
    for _, s in { 1.0, 0.9, 0.8, 0.7 } do
        tip = #tailChain.P + 1
        MeshKit.blob(tailChain, V(x + s / 2, 1.2, 0), V(s, s, s), 8, red)
        x += s + 0.3
    end
    local chainInfo = MESH_OPS.settle(tailChain, {}, { origin = CFrame.new() })
    local tipLo = span(tailChain, tip, #tailChain.P)
    check(
        "float settle: same-size segments stay a chain",
        chainInfo.moved >= 4 and floatingNote(tailChain, CFrame.new()) == nil and tipLo.X > 2.5,
        `tip from x {string.format("%.2f", tipLo.X)}: {table.concat(chainInfo.pieces or {}, "; ")}`
    )
    -- a thin panel over a tilted roof sinks into the roof's top, not through it
    local tilt = CFrame.new(0, 5, 0) * CFrame.Angles(0, 0, math.rad(45))
    local roofed = MeshKit.box(V(8, 0.3, 4), V(1, 1, 1))
    MeshKit.transform(roofed, function(p: Vector3): Vector3
        return tilt * p
    end)
    local panelFirst = #roofed.P + 1
    MeshKit.append(roofed, MeshKit.box(V(6, 0.1, 3), V(1, 1, 1)), function(p: Vector3): Vector3
        return tilt * (p + V(0, 0.5, 0))
    end)
    local panelBefore = floatingNote(roofed, CFrame.new())
    MESH_OPS.settle(roofed, {}, { origin = CFrame.new() })
    local up = tilt:VectorToWorldSpace(V(0, 1, 0))
    local pLo, pHi = math.huge, -math.huge
    for i = panelFirst, #roofed.P do
        local d = (roofed.P[i] - tilt.Position):Dot(up)
        pLo, pHi = math.min(pLo, d), math.max(pHi, d)
    end
    check(
        "float settle: a thin panel sinks into a tilted roof's top",
        panelBefore ~= nil and floatingNote(roofed, CFrame.new()) == nil and pLo < 0.15 and pLo > 0.05 and pHi > 0.15,
        string.format("panel %.3f to %.3f along the roof's normal (its top at 0.15): %s", pLo, pHi, tostring(panelBefore))
    )
    -- a main body with a tail that hangs lower than its feet can't come down
    -- onto them: it stays, and the warning says so
    local hung = MeshKit.new()
    MeshKit.blob(hung, V(0, 3.6, 0), V(2, 2, 4), 10, red)
    for _, at in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0, 1.2) } do
        MeshKit.tube(hung, { { p = at + V(0, 2.2, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
    end
    MeshKit.tube(hung, { { p = V(0, 3.3, 1.5), w = 0.25 }, { p = V(0, 0.32, 3.3), w = 0.12 } }, { sides = 8, endCap = "point", color = red })
    local hungTop = span(hung, 1, #hung.P)
    local hungInfo = MESH_OPS.settle(hung, {}, { origin = CFrame.new() })
    local hungNote = floatingNote(hung, CFrame.new(), { settled = true })
    check(
        "float settle: a body whose hanging tail stops it short of its legs stays, with the warning",
        hungInfo.moved == 0
            and span(hung, 1, #hung.P) == hungTop
            and hungNote ~= nil
            and string.find(hungNote, "It would have to come down 0.66 studs to meet them, but its own lowest piece reaches the ground 0.20 studs down: make them meet in the code (what it stands on 0.99 studs taller, which reaches 15% into it; or its lowest piece raised 0.79 studs when that piece hangs below the rest, like a tail, and a settle op then brings it down onto them, sunk 15%)", 1, true) ~= nil
            and string.find(hungNote, "Change them in the code, then run again", 1, true) ~= nil,
        hungNote
    )
    -- following it (legs 0.99 taller: they reach into the body; or the tail
    -- raised 0.79: settle brings the body down), the check is clean
    for _, raise in { "legs", "tail" } do
        local fixed = MeshKit.new()
        MeshKit.blob(fixed, V(0, 3.6, 0), V(2, 2, 4), 10, red)
        local tall = if raise == "legs" then 0.99 else 0
        for _, at in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0, 1.2) } do
            MeshKit.tube(fixed, { { p = at + V(0, 2.2 + tall, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
        end
        local up = if raise == "tail" then 0.79 else 0
        MeshKit.tube(fixed, { { p = V(0, 3.3, 1.5), w = 0.25 }, { p = V(0, 0.32 + up, 3.3), w = 0.12 } }, { sides = 8, endCap = "point", color = red })
        local fixedInfo = MESH_OPS.settle(fixed, {}, { origin = CFrame.new() })
        local fixedNote = floatingNote(fixed, CFrame.new(), { settled = true })
        check(`float settle: the {raise} changed as the stopped note says, the check is clean`, fixedInfo.moved == (if raise == "tail" then 1 else 0) and fixedNote == nil, fixedNote)
    end
    -- the same body with a shorter tail, which reaches the ground on the way
    -- down: it still meets its legs, sunk less
    local low = MeshKit.new()
    MeshKit.blob(low, V(0, 3.6, 0), V(2, 2, 4), 10, red)
    for _, at in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0, 1.2) } do
        MeshKit.tube(low, { { p = at + V(0, 2.2, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
    end
    MeshKit.tube(low, { { p = V(0, 3.3, 1.5), w = 0.25 }, { p = V(0, 0.85, 3.3), w = 0.12 } }, { sides = 8, endCap = "point", color = red })
    local lowNote = floatingNote(low, CFrame.new())
    MESH_OPS.settle(low, {}, { origin = CFrame.new() })
    local lowLo = span(low, 1, #low.P)
    check(
        "float settle: a tail that reaches the ground first still lets the body meet its legs",
        lowNote ~= nil and string.find(lowNote, "sunk less than 15%: its own lowest piece reaches the ground", 1, true) ~= nil and floatingNote(low, CFrame.new()) == nil and lowLo.Y > -0.01,
        string.format("lowest %.3f: %s", lowLo.Y, tostring(lowNote))
    )
    -- a body over legs that stand outside its width: no sideways move
    local wide = MeshKit.new()
    MeshKit.blob(wide, V(0, 3.5, 0), V(2, 2, 4), 10, red)
    for _, at in { V(-1.3, 0, -1.2), V(1.3, 0, -1.2), V(-1.3, 0, 1.2), V(1.3, 0, 1.2) } do
        MeshKit.tube(wide, { { p = at + V(0, 2.3, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
    end
    local wideNote = floatingNote(wide, CFrame.new())
    local wideInfo = MESH_OPS.settle(wide, {}, { origin = CFrame.new() })
    check(
        "float settle: a body over legs outside its width stays centered, with the warning",
        wideNote ~= nil and string.find(wideNote, "Nothing of them lies straight below it: they stand outside it", 1, true) ~= nil and wideInfo.moved == 0,
        wideNote
    )
    -- a board laid flush across a wall that the contact tests miss: it still
    -- gets a move, toward the contact
    for _, b in { { 1.2260978698730469, 0.31673507690429692, 0.26760482788085938 }, { 1.8156402587890625, 0.2523706436157227, -0.19724273681640625 }, { 0.97688903808593752, 0.25030613839626314, -0.75094723701477051 } } do
        local wall = slab(V(3, b[1], 0.5), V(1, 1, 1))
        MeshKit.append(wall, MeshKit.box(V(0.4, b[2], 2), V(1, 1, 1)), function(p: Vector3): Vector3
            return p + V(b[3], b[1] + b[2] / 2, 0)
        end)
        local flush = floatingNote(wall, CFrame.new())
        local flushInfo = MESH_OPS.settle(wall, {}, { origin = CFrame.new() })
        check(
            `float: a board flush on a wall {b[1]} high gets a move`,
            flush ~= nil and string.find(flush, "move [", 1, true) ~= nil and flushInfo.moved == 1 and floatingNote(wall, CFrame.new()) == nil,
            flush
        )
    end
    -- a floating group of 6 pieces is one entry, and moves as one
    local head6 = MeshKit.new()
    MeshKit.blob(head6, V(0, 1.2, 0), V(2, 2, 3), 24, red)
    MeshKit.blob(head6, V(0, 2.6, -2.2), V(1.2, 1, 1.2), 10, red)
    for _, s in { -1, 1 } do
        MeshKit.blob(head6, V(0.45 * s, 3.1, -2.1), V(0.35, 0.5, 0.2), 6, red)
        MeshKit.blob(head6, V(0.35 * s, 2.75, -2.75), V(0.25, 0.25, 0.25), 6, red)
    end
    MeshKit.blob(head6, V(0, 2.4, -2.9), V(0.5, 0.4, 0.5), 6, red)
    local head6Note = floatingNote(head6, CFrame.new())
    check("float: a floating group is one entry with its piece count", head6Note ~= nil and string.find(head6Note, "6 piece(s) float", 1, true) ~= nil and string.find(head6Note, "(6 pieces) move [", 1, true) ~= nil, head6Note)
    -- the parts around it hold what touches them: a raised paw whose top is in
    -- the body part, eyes set in the head part
    local legsPart = MeshKit.new()
    for _, at in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0.6, 1.2) } do
        MeshKit.tube(legsPart, { { p = V(at.X, 3.0, at.Z), w = 0.3 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
    end
    local bodyPart = MeshKit.new()
    MeshKit.blob(bodyPart, V(0, 3.2, 0), V(2, 1.6, 4), 10, red)
    local paw = floatingNote(legsPart, CFrame.new())
    local pawHeld = floatingNote(legsPart, CFrame.new(), { anchors = { bodyPart } })
    check("float: a raised paw floats in its own part", paw ~= nil and string.find(paw, "1 piece(s) float", 1, true) ~= nil, paw)
    check("float: a raised paw whose top is in the body part is held", pawHeld == nil, pawHeld)
    local pawBefore = legsPart.P[#legsPart.P]
    local pawInfo = MESH_OPS.settle(legsPart, {}, { origin = CFrame.new(), anchorsFor = function(): any
        return { bodyPart }
    end })
    check("float settle: a held paw doesn't move", pawInfo.moved == 0 and legsPart.P[#legsPart.P] == pawBefore)
    -- a head part: eyes set in it are held; eyes at one height off it float
    -- (they are its lowest pieces, but the head's part reaches lower), and
    -- settle sinks each into the head, not into the other eye
    local headPart = MeshKit.new()
    MeshKit.blob(headPart, V(0, 4, -2), V(2, 2, 2), 10, red)
    MeshKit.blob(headPart, V(0, 1.5, 0), V(3, 3, 4), 10, red)
    local eyesIn = MeshKit.new()
    MeshKit.blob(eyesIn, V(0.4, 4.3, -2.9), V(0.3, 0.3, 0.3), 6, red)
    MeshKit.blob(eyesIn, V(-0.4, 4.5, -2.85), V(0.3, 0.3, 0.3), 6, red)
    check("float: eyes set in the head part are held", floatingNote(eyesIn, CFrame.new(), { anchors = { headPart } }) == nil)
    local eyesOff = MeshKit.new()
    MeshKit.blob(eyesOff, V(0.4, 4.3, -3.6), V(0.3, 0.3, 0.3), 6, red)
    MeshKit.blob(eyesOff, V(-0.4, 4.3, -3.6), V(0.3, 0.3, 0.3), 6, red)
    local offNote = floatingNote(eyesOff, CFrame.new(), { anchors = { headPart } })
    MESH_OPS.settle(eyesOff, {}, { origin = CFrame.new(), anchorsFor = function(): any
        return { headPart }
    end })
    local rightLo = span(eyesOff, 1, #eyesOff.P // 2)
    local _, leftHi = span(eyesOff, #eyesOff.P // 2 + 1, #eyesOff.P)
    check(
        "float settle: level eyes off the head part float, and each sinks into the head",
        offNote ~= nil
            and string.find(offNote, "2 piece(s) float", 1, true) ~= nil
            and floatingNote(eyesOff, CFrame.new(), { anchors = { headPart } }) == nil
            and rightLo.X > leftHi.X,
        string.format("eyes %.2f / %.2f apart: %s", rightLo.X, leftHi.X, tostring(offNote))
    )
    -- a part of one piece is checked against the parts around it
    local hornPart = MeshKit.new()
    MeshKit.spike(hornPart, V(0, 6, -2), V(0, 7.5, -2), 0.3, 8, red, red)
    local hornNote = floatingNote(hornPart, CFrame.new(), { anchors = { headPart } })
    check(
        "float: a one-piece part above the head part floats, and comes straight down onto it",
        hornNote ~= nil and string.find(hornNote, "it touches nothing that holds it up; what stands on the ground is in the parts around it. Move the main body by [0.00, -1.10, 0.00] (straight down onto what stands below it", 1, true) ~= nil,
        hornNote
    )
    -- a part much smaller than this one holds nothing of it: a head off its
    -- neck isn't held by the eyes set in it
    local lifted = MeshKit.new()
    MeshKit.blob(lifted, V(0, 1.5, 0), V(3, 3, 4), 12, red)
    MeshKit.tube(lifted, { { p = V(0, 2.5, -1.5), w = 0.4 }, { p = V(0, 4.2, -2.4), w = 0.35 } }, { sides = 8, color = red })
    MeshKit.blob(lifted, V(0, 5.6, -3.0), V(1.4, 1.2, 1.8), 12, red)
    local itsEyes = MeshKit.new()
    MeshKit.blob(itsEyes, V(0.35, 5.8, -3.85), V(0.3, 0.3, 0.3), 6, red)
    MeshKit.blob(itsEyes, V(-0.35, 5.8, -3.85), V(0.3, 0.3, 0.3), 6, red)
    local liftedNote = floatingNote(lifted, CFrame.new(), { anchors = { itsEyes } })
    check("float: a head off its neck isn't held by its eyes part", liftedNote ~= nil and string.find(liftedNote, "[0.0, 5.6, -3.0] y 5.0 to 6.2", 1, true) ~= nil, liftedNote)
    -- a wings part bigger than the body part it grows from is held by it
    local wingBody = MeshKit.new()
    MeshKit.blob(wingBody, V(0, 3, 0), V(3, 2, 5), 10, red)
    local wingsPart = MeshKit.new()
    for _, sx in { 1, -1 } do
        MeshKit.blob(wingsPart, V(2.2 * sx, 4, 0), V(3, 0.3, 3), 16, red)
    end
    check("float: wings bigger than the body part they grow from are held", floatingNote(wingsPart, CFrame.new(), { anchors = { wingBody } }) == nil)
    -- a neighbour of thousands of islands doesn't turn a 3-piece part into a
    -- skip note, and only its faces near the part are checked
    local grass = MeshKit.new()
    for i = 1, 2500 do
        MeshKit.blob(grass, V((i % 50) * 0.3, 0.1, (i // 50) * 0.3), V(0.1, 0.2, 0.1), 3, red)
    end
    local tuft = MeshKit.new()
    MeshKit.blob(tuft, V(7, 1, 7), V(2, 2, 2), 8, red)
    MeshKit.blob(tuft, V(7, 2.4, 7), V(1, 1, 1), 8, red)
    MeshKit.blob(tuft, V(9, 4, 7), V(0.5, 0.5, 0.5), 6, red)
    local busyNote = floatingNote(tuft, CFrame.new(), { anchors = { grass } })
    check("float: a busy neighbour part doesn't skip the check", busyNote ~= nil and string.find(busyNote, "1 piece(s) float: they touch nothing that reaches the part's bottom (world centers [9.0, 4.0, 7.0]", 1, true) ~= nil, busyNote)
    -- a 20,000-triangle part around two small eyes: checked in its cells near them
    local bigPart = MeshKit.new()
    MeshKit.blob(bigPart, V(0, 3, 0), V(6, 4, 12), 48, red)
    MeshKit.tube(bigPart, { { p = V(0, 3, 5), w = 1 }, { p = V(0, 6, 9), w = 0.8 }, { p = V(0, 7, 11), w = 0.8 } }, { sides = 24, color = red })
    local smallEyes = MeshKit.new()
    MeshKit.blob(smallEyes, V(0.5, 7.4, 11.5), V(0.3, 0.3, 0.3), 6, red)
    MeshKit.blob(smallEyes, V(-0.5, 7.4, 11.5), V(0.3, 0.3, 0.3), 6, red)
    local bigAt = CFrame.new()
    floatingNote(smallEyes, bigAt, { anchors = { bigPart } })
    local t0 = os.clock()
    local nearNote = floatingNote(smallEyes, bigAt, { anchors = { bigPart } })
    local nearMs = (os.clock() - t0) * 1000
    check("float: a big part around small eyes costs little once prepared", nearNote ~= nil and nearMs < 150, string.format("%.0f ms: %s", nearMs, tostring(nearNote)))
    do
        -- a head off a neck that is off the body: the neck sinks into the body and
        -- the head into the neck, carried with it; the report gives the head's own
        -- move apart from the neck's
        local chain = MeshKit.new()
        MeshKit.blob(chain, V(0, 1.5, 0), V(3, 3, 4), 10, red)
        MeshKit.tube(chain, { { p = V(0, 2.5, -2.6), w = 0.35 }, { p = V(0, 4.5, -3.6), w = 0.3 } }, { sides = 8, color = red })
        MeshKit.blob(chain, V(0, 5.4, -4.2), V(1.2, 1, 1.6), 10, red)
        local chainInfo = MESH_OPS.settle(chain, {}, { origin = CFrame.new() })
        local chainReport = table.concat(chainInfo.pieces or {}, "; ")
        check(
            "float settle: a head off a neck off the body moves with the neck",
            chainInfo.moved == 2
                and floatingNote(chain, CFrame.new()) == nil
                and string.find(chainReport, "[0.0, 5.4, -4.2] by [0.00, -1.21, 1.20] (its own move [0.00, -0.58, 0.38], the rest with what holds it)", 1, true) ~= nil,
            chainReport
        )
        -- the same moves in the part's frame however the part is turned
        local turnedReports: { string } = {}
        for _, deg in { 0, 30, 90 } do
            local m = MeshKit.new()
            MeshKit.blob(m, V(0, 1.5, 0), V(3, 3, 4), 10, red)
            MeshKit.tube(m, { { p = V(0, 2.8, -2.5), w = 0.35 }, { p = V(0, 4.5, -3.3), w = 0.3 } }, { sides = 8, color = red })
            MeshKit.blob(m, V(0, 5.2, -3.7), V(1.2, 1, 1.6), 10, red)
            local o = CFrame.new(5, 0, 2) * CFrame.Angles(0, math.rad(deg), 0)
            table.insert(turnedReports, table.concat(MESH_OPS.settle(m, {}, { origin = o }).pieces or {}, "; "))
        end
        check(
            "float settle: a turned part gets the same moves",
            turnedReports[1] ~= "" and turnedReports[1] == turnedReports[2] and turnedReports[2] == turnedReports[3] and string.find(turnedReports[1], "[0.0, 5.2, -3.7] by [0.00, -1.18, 0.94]", 1, true) ~= nil,
            table.concat(turnedReports, " | ")
        )
        local turnedPart = MeshKit.new()
        MeshKit.blob(turnedPart, V(0, 1, 0), V(2, 2, 2), 8, red)
        MeshKit.blob(turnedPart, V(0, 4, 0), V(1, 1, 1), 8, red)
        local turnedInfo = MESH_OPS.settle(turnedPart, {}, { origin = CFrame.new(3, 0, 1.5) * CFrame.Angles(0, math.rad(90), 0) })
        check("float settle: the report is in the part's frame", turnedInfo.pieces ~= nil and turnedInfo.pieces[1] == "[0.0, 4.0, 0.0] by [0.00, -1.65, 0.00]", table.concat(turnedInfo.pieces or {}, "; "))
        -- a sloping log over a coarse slab sinks 15% of its own thickness, not
        -- 15% of the slab
        local slabbed = MeshKit.box(V(6, 1, 6), V(1, 1, 1))
        MeshKit.transform(slabbed, function(p: Vector3): Vector3
            return p + V(0, 0.5, 0)
        end)
        MeshKit.blob(slabbed, V(8, 1, 0), V(3, 2, 3), 12, red)
        local logFirst = #slabbed.P + 1
        MeshKit.tube(slabbed, { { p = V(-2.5, 1.55, 0), w = 0.2 }, { p = V(2.7, 2.6, 2.7), w = 0.2 } }, { sides = 8, color = red })
        MESH_OPS.settle(slabbed, {}, { origin = CFrame.new() })
        local logLo = span(slabbed, logFirst, #slabbed.P)
        check("float settle: a log over a coarse slab sinks only a little into it", logLo.Y > 0.8 and logLo.Y < 1 and floatingNote(slabbed, CFrame.new()) == nil, string.format("lowest log y %.3f", logLo.Y))
        -- a ball over two thin pads comes down no lower than the ground
        local padded = MeshKit.new()
        MeshKit.blob(padded, V(6, 1.5, 0), V(4, 3, 4), 12, red)
        for _, x in { -0.8, 0.8 } do
            local pad = MeshKit.box(V(0.6, 0.1, 0.6), V(1, 1, 1))
            MeshKit.transform(pad, function(p: Vector3): Vector3
                return p + V(x, 0.05, 0)
            end)
            MeshKit.append(padded, pad)
        end
        local ballFirst = #padded.P + 1
        MeshKit.blob(padded, V(0, 0.9, 0), V(1, 1, 1), 8, red)
        MESH_OPS.settle(padded, {}, { origin = CFrame.new() })
        local ballLo = span(padded, ballFirst, #padded.P)
        local allLo = span(padded, 1, #padded.P)
        check("float settle: a ball over thin pads stops at the ground", ballLo.Y > -0.01 and allLo.Y > -0.01, string.format("ball bottom %.3f, lowest %.3f", ballLo.Y, allLo.Y))
        -- a point at infinity: no check (nothing to measure), and the run op says
        -- which point it is
        local broken = MeshKit.new()
        MeshKit.blob(broken, V(0, 1, 0), V(2, 2, 2), 8, red)
        MeshKit.blob(broken, V(0, 4, 0), V(1, 1, 1), 8, red)
        broken.P[#broken.P] = V(-1 / 0, 4.5, 0)
        local tInf = os.clock()
        local infNote = floatingNote(broken, CFrame.new())
        check("float: a point at infinity skips the check at once", infNote == nil and os.clock() - tInf < 0.5, infNote)
        local _, infErr = MESH_OPS.run(MeshKit.new(), {
            code = "local m = kit.new(1) kit.blob(m, Vector3.new(0, 1, 0), Vector3.new(2, 2, 2), 8) m.P[1] = Vector3.new(-1 / 0, 0, 0) return m",
        }, { origin = CFrame.new(), warnings = {} })
        check("run: a point at infinity is refused by its index and value", infErr == "run left mesh.P[1] = (-inf, 0, 0), which isn't a finite point (a division by zero?)", infErr)
    end
    do
        -- a creature in parts: a Body part (torso, neck, head), a Legs part
        -- on the ground, a Wings part rooted in the torso
        local function bodyAt(y: number): any
            local b = MeshKit.new()
            MeshKit.blob(b, V(0, y, 0), V(3, 2, 6), 10, red)
            MeshKit.tube(b, { { p = V(0, y + 0.3, -2.6), w = 0.5 }, { p = V(0, y + 2.2, -3.6), w = 0.4 } }, { sides = 10, color = red })
            MeshKit.blob(b, V(0, y + 2.6, -4.0), V(1.4, 1.2, 1.8), 10, red)
            return b
        end
        local legs = MeshKit.new()
        for _, at in { V(-0.9, 0, -1.8), V(0.9, 0, -1.8), V(-0.9, 0, 1.8), V(0.9, 0, 1.8) } do
            MeshKit.tube(legs, { { p = at + V(0, 3.4, 0), w = 0.35 }, { p = at, w = 0.25 } }, { sides = 10, color = red })
        end
        local function wingsAt(y: number, detail: number): any
            local w = MeshKit.new()
            for _, sx in { 1, -1 } do
                MeshKit.blob(w, V(3.2 * sx, y + 0.8, 0), V(5, 0.3, 3), detail, red)
            end
            return w
        end
        local at = CFrame.new()
        -- sunk onto its legs: the body holds wings of any size, and the legs'
        -- part holds nothing it doesn't touch
        local sunk = bodyAt(4.2)
        local bigWings = wingsAt(4.2, 16)
        check("float parts: a body part sunk onto its Legs part is held", floatingNote(sunk, at, { anchors = { legs } }) == nil)
        check("float parts: wings with twice the body's triangles are held by a body that stands on its legs", floatingNote(bigWings, at, { anchors = { sunk, legs } }) == nil)
        -- lifted 1.1 above its legs: the wings (as big as it) don't hold it up,
        -- the body comes straight down, and the wings wait for it
        local lifted = bodyAt(5.5)
        local sameWings = wingsAt(5.5, 12)
        local liftedNote = floatingNote(lifted, at, { anchors = { legs, sameWings } })
        check(
            "float parts: two parts that float don't hold each other up",
            liftedNote ~= nil and string.find(liftedNote, "it touches nothing that holds it up; what stands on the ground is in the parts around it. Move the main body by [0.00, -1.51, 0.00] (straight down onto what stands below it", 1, true) ~= nil,
            liftedNote
        )
        local waitNote = floatingNote(sameWings, at, { anchors = { lifted, legs } })
        check(
            "float parts: wings on a body that floats wait for it",
            waitNote ~= nil and string.find(waitNote, "(no move: it rests on another part that floats itself; fix that part first", 1, true) ~= nil and string.find(waitNote, "Edit the part it rests on first (its whole code, with a settle op)", 1, true) ~= nil,
            waitNote
        )
        -- eyes and a one-piece horn on the head of that body, far from the
        -- legs: they wait for it too (the horn isn't moved onto the legs)
        local perchedEyes = MeshKit.new()
        for _, sx in { 1, -1 } do
            MeshKit.blob(perchedEyes, V(0.35 * sx, 8.3, -5.0), V(0.3, 0.3, 0.3), 6, red)
        end
        local eyesInfo = MESH_OPS.settle(perchedEyes, {}, { origin = at, anchorsFor = function(): any
            return { bodyAt(5.5), legs, sameWings }
        end })
        local eyesNote = floatingNote(perchedEyes, at, { anchors = { bodyAt(5.5), legs, sameWings }, settled = true })
        check(
            "float parts: eyes on the head of a body that floats wait for it",
            eyesInfo.moved == 0 and eyesNote ~= nil and select(2, string.gsub(eyesNote, "it rests on another part that floats itself", "")) == 2,
            eyesNote
        )
        local horn = MeshKit.new()
        MeshKit.spike(horn, V(0, 8.6, -4.0), V(0, 9.8, -3.6), 0.3, 8, red, red)
        local hornNote = floatingNote(horn, at, { anchors = { bodyAt(5.5), legs } })
        check("float parts: a horn part on the head of a body that floats waits for it", hornNote ~= nil and string.find(hornNote, "(no move: it rests on another part that floats itself", 1, true) ~= nil, hornNote)
        local liftedInfo = MESH_OPS.settle(lifted, {}, { origin = at, anchorsFor = function(): any
            return { legs, sameWings }
        end })
        check("float parts: settle brings the body down onto its Legs part", liftedInfo.moved == 1 and floatingNote(lifted, at, { anchors = { legs, sameWings } }) == nil, table.concat(liftedInfo.pieces or {}, "; "))
        -- 2 studs above its legs, out of reach of their faces: it still warns
        local far = bodyAt(6.4)
        local farNote = floatingNote(far, at, { anchors = { legs } })
        check("float parts: a body part far above its Legs part warns", farNote ~= nil and string.find(farNote, "floats", 1, true) ~= nil, farNote)
        -- a body part with its own legs, torso 0.9 above them: a Wings part
        -- (held up only by it) doesn't hold it
        local own = MeshKit.new()
        MeshKit.blob(own, V(0, 4.5, 0), V(3, 2, 6), 10, red)
        for _, x in { V(-0.9, 0, -1.8), V(0.9, 0, -1.8), V(-0.9, 0, 1.8), V(0.9, 0, 1.8) } do
            MeshKit.tube(own, { { p = x + V(0, 2.6, 0), w = 0.35 }, { p = x, w = 0.25 } }, { sides = 10, color = red })
        end
        local ownWings = wingsAt(4.5, 12)
        local ownNote = floatingNote(own, at, { anchors = { ownWings } })
        check("float parts: a wings part doesn't hold up the torso it grows from", ownNote ~= nil and string.find(ownNote, "the main body", 1, true) ~= nil, ownNote)
        check("float parts: that body part holds its wings (its legs stand)", floatingNote(ownWings, at, { anchors = { own } }) == nil)
        -- a Fire part from the mouth never holds the body up
        local fire = MeshKit.new()
        MeshKit.spike(fire, V(0, 8.1, -4.6), V(0, 7.2, -9), 0.9, 24, red, red)
        local fireNote = floatingNote(bodyAt(5.5), at, { anchors = { legs, fire } })
        check("float parts: a fire part doesn't hold the body up", fireNote ~= nil and string.find(fireNote, "the main body", 1, true) ~= nil, fireNote)
        -- a body whose tail rests on the ground beside its Legs part: it can't
        -- come down, and says so
        local tailed = MeshKit.new()
        MeshKit.blob(tailed, V(0, 3.6, 0), V(2, 2, 4), 10, red)
        MeshKit.tube(tailed, { { p = V(0, 3.3, 1.5), w = 0.25 }, { p = V(0, 0.32, 3.3), w = 0.12 } }, { sides = 8, endCap = "point", color = red })
        local shortLegs = MeshKit.new()
        for _, x in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0, 1.2) } do
            MeshKit.tube(shortLegs, { { p = x + V(0, 2.2, 0), w = 0.25 }, { p = x, w = 0.2 } }, { sides = 8, color = red })
        end
        local tailedNote = floatingNote(tailed, at, { anchors = { shortLegs } })
        check("float parts: a tail on the ground beside the Legs part stops the body, with the warning", tailedNote ~= nil and string.find(tailedNote, "make them meet in the code", 1, true) ~= nil, tailedNote)
        -- legs in another part outside the body's width: no sideways move
        local wideLegs = MeshKit.new()
        for _, x in { V(-1.3, 0, -1.2), V(1.3, 0, -1.2), V(-1.3, 0, 1.2), V(1.3, 0, 1.2) } do
            MeshKit.tube(wideLegs, { { p = x + V(0, 2.3, 0), w = 0.25 }, { p = x, w = 0.2 } }, { sides = 8, color = red })
        end
        local narrow = MeshKit.new()
        MeshKit.blob(narrow, V(0, 3.5, 0), V(2, 2, 4), 10, red)
        local narrowNote = floatingNote(narrow, at, { anchors = { wideLegs } })
        local narrowInfo = MESH_OPS.settle(narrow, {}, { origin = at, anchorsFor = function(): any
            return { wideLegs }
        end })
        check(
            "float parts: a body over a Legs part outside its width stays, with the warning",
            narrowNote ~= nil and string.find(narrowNote, "it stands outside it (legs outside its width)", 1, true) ~= nil and narrowInfo.moved == 0,
            narrowNote
        )
        -- a creature beside a sunk rock part stands on its own feet
        local wolf = MeshKit.new()
        MeshKit.blob(wolf, V(0, 2.2, 0), V(1.6, 1.4, 3.4), 10, red)
        for _, x in { V(-0.45, 0, -1.1), V(0.45, 0, -1.1), V(-0.45, 0, 1.1), V(0.45, 0, 1.1) } do
            MeshKit.tube(wolf, { { p = x + V(0, 1.9, 0), w = 0.22 }, { p = x, w = 0.18 } }, { sides = 8, color = red })
        end
        local rock = MeshKit.new()
        MeshKit.blob(rock, V(2.2, 0.4, 0), V(1.6, 1.6, 1.6), 10, red)
        check("float parts: a creature beside a sunk rock part stands", floatingNote(wolf, at) == nil and floatingNote(wolf, at, { anchors = { rock } }) == nil)
        -- a boulder sunk into the ground beside the wolf, or deeper and closer:
        -- the wolf stands on its own feet
        for _, sink in { 0.4, 0.9, 1.2 } do
            local boulder = MeshKit.new()
            MeshKit.blob(boulder, V(2.4, 1.5 - sink, 0), V(3, 3, 3), 10, red)
            check(`float parts: a wolf beside a boulder sunk {sink} stands`, floatingNote(wolf, at, { anchors = { boulder } }) == nil)
        end
        -- logs on the ground inside a ring of stones sunk into it
        local logs = MeshKit.new()
        for i = 0, 2 do
            local d = V(math.cos(i * math.pi / 3), 0, math.sin(i * math.pi / 3)) * 1.1
            MeshKit.tube(logs, { { p = V(0, 0.2 + 0.18 * i, 0) - d, w = 0.2 }, { p = V(0, 0.2 + 0.18 * i, 0) + d, w = 0.2 } }, { sides = 8, color = red })
        end
        for _, sink in { 0, 0.3, 0.45 } do
            local stones = MeshKit.new()
            for i = 0, 7 do
                MeshKit.blob(stones, V(math.cos(i * math.pi / 4) * 1.8, 0.25 - sink, math.sin(i * math.pi / 4) * 1.8), V(0.7, 0.5, 0.7), 8, red)
            end
            check(`float parts: logs inside a stone ring sunk {sink} stand`, floatingNote(logs, at, { anchors = { stones } }) == nil)
        end
        -- a creature in parts with a boulder sunk 1.2 beside its legs: nothing
        -- of it warns
        local nearRock = MeshKit.new()
        MeshKit.blob(nearRock, V(-4.2, 0.3, 3.5), V(3, 3, 3), 10, red)
        local standing, standingWings = bodyAt(4.2), wingsAt(4.2, 12)
        check(
            "float parts: a creature in parts beside a sunk boulder stands",
            floatingNote(legs, at, { anchors = { standing, standingWings, nearRock } }) == nil
                and floatingNote(standing, at, { anchors = { legs, standingWings, nearRock } }) == nil
                and floatingNote(standingWings, at, { anchors = { standing, legs, nearRock } }) == nil
        )
        -- parts that float apart from the creature warn, however far: eyes or
        -- a horn above the head, a tail part behind the body, eyes in front
        -- of the head of a body that came down
        local function eyesAt(y: number, z: number): any
            local e = MeshKit.new()
            for _, sx in { 1, -1 } do
                MeshKit.blob(e, V(0.35 * sx, y, z), V(0.3, 0.3, 0.3), 6, red)
            end
            return e
        end
        for _, d in { 2, 3 } do
            local note = floatingNote(eyesAt(7.55 + d, -4.0), at, { anchors = { standing, legs } })
            check(`float parts: eyes {d} studs above the head warn`, note ~= nil and string.find(note, "piece(s) float", 1, true) ~= nil, note)
        end
        local tail = MeshKit.new()
        MeshKit.tube(tail, { { p = V(0, 4.3, 5), w = 0.4 }, { p = V(0, 3.6, 7.5), w = 0.25 }, { p = V(0, 3.4, 9.5), w = 0.1 } }, { sides = 10, color = red, endCap = "point" })
        local tailNote = floatingNote(tail, at, { anchors = { standing, legs } })
        check("float parts: a tail part 2 studs behind the body warns", tailNote ~= nil and string.find(tailNote, "piece(s) float", 1, true) ~= nil, tailNote)
        local cameDown = bodyAt(5.5)
        MESH_OPS.settle(cameDown, {}, { origin = at, anchorsFor = function(): any
            return { legs }
        end })
        local leftNote = floatingNote(eyesAt(8.3, -5.8), at, { anchors = { cameDown, legs } })
        check("float parts: eyes left in front of where the head was warn", leftNote ~= nil and string.find(leftNote, "piece(s) float", 1, true) ~= nil, leftNote)
        -- a biped: a torso lifted 0.8 over its Legs part, with an Arms part
        -- hanging beside it (both arms in one part): the torso comes down,
        -- the arms wait for it
        local bipedLegs = MeshKit.new()
        for _, sx in { 1, -1 } do
            MeshKit.tube(bipedLegs, { { p = V(0.45 * sx, 3.0, 0), w = 0.35 }, { p = V(0.45 * sx, 1.5, 0.05), w = 0.3 }, { p = V(0.45 * sx, 0, 0), w = 0.28 } }, { sides = 10, color = red })
        end
        local torso = MeshKit.new()
        MeshKit.blob(torso, V(0, 4.9, 0), V(1.8, 2.6, 1.1), 12, red)
        MeshKit.blob(torso, V(0, 6.55, 0), V(1.0, 1.1, 1.0), 10, red)
        local arms = MeshKit.new()
        for _, sx in { 1, -1 } do
            MeshKit.tube(arms, { { p = V(0.8 * sx, 5.8, 0), w = 0.3 }, { p = V(1.15 * sx, 4.6, 0), w = 0.25 }, { p = V(1.2 * sx, 3.3, 0.1), w = 0.22 } }, { sides = 8, color = red })
        end
        local torsoNote = floatingNote(torso, at, { anchors = { bipedLegs, arms } })
        local armsNote = floatingNote(arms, at, { anchors = { torso, bipedLegs } })
        check(
            "float parts: a lifted torso comes down, its Arms part waits for it",
            torsoNote ~= nil
                and string.find(torsoNote, "Move the main body by [0.00, -0.75, 0.00]", 1, true) ~= nil
                and armsNote ~= nil
                and select(2, string.gsub(armsNote, "it rests on another part that floats itself", "")) == 2
                and string.find(armsNote, "Edit the part it rests on first", 1, true) ~= nil,
            `{torsoNote} | {armsNote}`
        )
    end
    do
        -- pieces of the part that outweigh the body (legs with paws): the body
        -- still stops, or stays over legs outside its width
        local function pawed(y: number, x: number, tail: boolean): any
            local m = MeshKit.new()
            MeshKit.blob(m, V(0, y, 0), V(2, 2, 4), 10, red)
            for _, at in { V(-x, 0, -1.2), V(x, 0, -1.2), V(-x, 0, 1.2), V(x, 0, 1.2) } do
                MeshKit.tube(m, { { p = at + V(0, 2.2, 0), w = 0.25 }, { p = at + V(0, 0.2, 0), w = 0.2 } }, { sides = 12, color = red })
                MeshKit.blob(m, at + V(0, 0.2, -0.1), V(0.5, 0.4, 0.6), 8, red)
            end
            if tail then
                MeshKit.tube(m, { { p = V(0, y - 0.3, 1.5), w = 0.25 }, { p = V(0, 0.32, 3.3), w = 0.12 } }, { sides = 8, endCap = "point", color = red })
            end
            return m
        end
        local tailPaws = pawed(3.6, 0.6, true)
        local tailPawsInfo = MESH_OPS.settle(tailPaws, {}, { origin = CFrame.new() })
        local tailPawsNote = floatingNote(tailPaws, CFrame.new(), { settled = true })
        check("float settle: paws that outweigh the body don't let a hanging tail drag it", tailPawsInfo.moved == 0 and tailPawsNote ~= nil and string.find(tailPawsNote, "make them meet in the code", 1, true) ~= nil, tailPawsNote)
        local widePaws = pawed(3.5, 1.3, false)
        local widePawsInfo = MESH_OPS.settle(widePaws, {}, { origin = CFrame.new() })
        local widePawsNote = floatingNote(widePaws, CFrame.new(), { settled = true })
        check("float settle: paws that outweigh the body don't let it slide onto one side", widePawsInfo.moved == 0 and widePawsNote ~= nil and string.find(widePawsNote, "they stand outside it", 1, true) ~= nil, widePawsNote)
        -- a centered piece whose holders stand only to its sides gets no
        -- sideways move
        local between = MeshKit.new()
        MeshKit.blob(between, V(0, 1.5, 6), V(3, 3, 3), 12, red)
        MeshKit.blob(between, V(-1.3, 0.5, 0), V(1, 1, 1), 12, red)
        MeshKit.blob(between, V(1.3, 0.5, 0), V(1, 1, 1), 12, red)
        MeshKit.blob(between, V(0, 1.6, 0), V(1.2, 0.8, 1.2), 8, red)
        local betweenNote = floatingNote(between, CFrame.new())
        check("float: a centered piece with holders only to its sides gets no sideways move", betweenNote ~= nil and string.find(betweenNote, "(no move: what can hold it stands only to its sides", 1, true) ~= nil, betweenNote)
        -- the wide-legged body with a tail curled to one side: still no
        -- sideways move onto one pair of legs
        local curled = MeshKit.new()
        MeshKit.blob(curled, V(0, 3.5, 0), V(2, 2, 4), 10, red)
        for _, at in { V(-1.3, 0, -1.2), V(1.3, 0, -1.2), V(-1.3, 0, 1.2), V(1.3, 0, 1.2) } do
            MeshKit.tube(curled, { { p = at + V(0, 2.3, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
        end
        MeshKit.tube(curled, { { p = V(0, 3.6, 1.8), w = 0.25 }, { p = V(0.9, 3.9, 3.2), w = 0.18 }, { p = V(1.8, 4.2, 3.8), w = 0.1 } }, { sides = 8, endCap = "point", color = red })
        local curledInfo = MESH_OPS.settle(curled, {}, { origin = CFrame.new() })
        local curledNote = floatingNote(curled, CFrame.new(), { settled = true })
        check("float settle: a wide-legged body with a curled tail doesn't slide onto one side", curledInfo.moved == 0 and curledNote ~= nil and string.find(curledNote, "they stand outside it", 1, true) ~= nil, curledNote)
        -- a body 2 studs over its legs with a tail on the ground behind it
        -- comes straight down onto the legs, not back onto the tail
        local overTail = MeshKit.new()
        MeshKit.blob(overTail, V(0, 5, 0), V(2, 2, 4), 10, red)
        local overBody = #overTail.P
        for _, at in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0, 1.2) } do
            MeshKit.tube(overTail, { { p = at + V(0, 2.2, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
        end
        MeshKit.tube(overTail, { { p = V(0, 4.8, 2.6), w = 0.25 }, { p = V(0, 0.12, 4.9), w = 0.12 } }, { sides = 8, endCap = "point", color = red })
        local overInfo = MESH_OPS.settle(overTail, {}, { origin = CFrame.new() })
        local overLo, overHi = span(overTail, 1, overBody)
        check("float settle: a body over its legs comes straight down past a tail behind it", overInfo.moved >= 1 and math.abs(overLo.Z + 2) < 0.01 and overLo.Y < 2.2, `{overLo} {overHi}`)
        -- a separate tail carried with a body that comes down stops at the
        -- ground
        local carried = MeshKit.new()
        MeshKit.blob(carried, V(0, 4.2, 0), V(2, 2, 4), 10, red)
        for _, at in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0, 1.2) } do
            MeshKit.tube(carried, { { p = at + V(0, 2.2, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
        end
        local tail0 = #carried.P + 1
        MeshKit.tube(carried, { { p = V(0, 4.0, 2.75), w = 0.25 }, { p = V(0, 0.45, 5.2), w = 0.12 } }, { sides = 8, endCap = "point", color = red })
        MESH_OPS.settle(carried, {}, { origin = CFrame.new() })
        local tailLo = span(carried, tail0, #carried.P)
        check("float settle: a tail carried with the body stops at the ground", tailLo.Y > -0.01, tostring(tailLo))
        -- a body within 0.05 of its legs when its tail reaches the ground
        -- comes down that far (it then touches them)
        local close = MeshKit.new()
        MeshKit.blob(close, V(0, 3.6, 0), V(2, 2, 4), 10, red)
        for _, at in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0, 1.2) } do
            MeshKit.tube(close, { { p = at + V(0, 2.2, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
        end
        MeshKit.tube(close, { { p = V(0, 3.3, 1.5), w = 0.25 }, { p = V(0, 0.75, 3.3), w = 0.12 } }, { sides = 8, endCap = "point", color = red })
        local closeInfo = MESH_OPS.settle(close, {}, { origin = CFrame.new() })
        check("float settle: a body a hair above its legs at the ground's limit comes down", closeInfo.moved == 1 and floatingNote(close, CFrame.new()) == nil, table.concat(closeInfo.pieces or {}, "; "))
        -- eyes 1.35 studs off the head part still get a move
        local head = MeshKit.new()
        MeshKit.blob(head, V(0, 4, -2), V(2, 2, 2), 10, red)
        MeshKit.blob(head, V(0, 1.5, 0), V(3, 3, 4), 10, red)
        local farEyes = MeshKit.new()
        MeshKit.blob(farEyes, V(0.4, 4.3, -4.5), V(0.3, 0.3, 0.3), 6, red)
        MeshKit.blob(farEyes, V(-0.4, 4.3, -4.5), V(0.3, 0.3, 0.3), 6, red)
        local farEyesNote = floatingNote(farEyes, CFrame.new(), { anchors = { head } })
        check("float parts: eyes 1.35 studs off the head part get moves", farEyesNote ~= nil and select(2, string.gsub(farEyesNote, " move %[", "")) == 2, farEyesNote)
        -- a hoof and its dewclaw under a leg's end, inside the bounds of two
        -- big arches far from it: the move takes them into the leg's end
        local hoofed = MeshKit.new()
        MeshKit.tube(hoofed, { { p = V(1.6, 1.2, 3), w = 0.3 }, { p = V(0, 7.5, 0), w = 0.4 }, { p = V(-1.6, 1.2, -3), w = 0.3 } }, { sides = 10, color = red })
        MeshKit.tube(hoofed, { { p = V(-1.6, 1.2, 3), w = 0.3 }, { p = V(0, 7.5, 0), w = 0.4 }, { p = V(1.6, 1.2, -3.2), w = 0.3 } }, { sides = 10, color = red })
        MeshKit.tube(hoofed, { { p = V(0, 7.4, 0), w = 0.3 }, { p = V(1.0, 2.1, -1.5), w = 0.2 } }, { sides = 10, color = red })
        MeshKit.blob(hoofed, V(1.0, 1.6, -1.5), V(0.4, 0.3, 0.4), 6, red)
        MeshKit.blob(hoofed, V(1.0, 1.6, -1.25), V(0.15, 0.15, 0.15), 4, red)
        local hoofNote = floatingNote(hoofed, CFrame.new())
        check("float: a hoof under its leg's end sinks into the leg, not into a big piece whose bounds take it in", hoofNote ~= nil and string.find(hoofNote, "(2 pieces) move [-0.06, 0.35, 0.10]", 1, true) ~= nil, hoofNote)
        -- a NaN point: no check
        local nan = MeshKit.new()
        MeshKit.blob(nan, V(0, 1, 0), V(2, 2, 2), 8, red)
        MeshKit.blob(nan, V(0, 4, 0), V(1, 1, 1), 8, red)
        nan.P[1] = V(0 / 0, 1, 0)
        check("float: a NaN point skips the check", floatingNote(nan, CFrame.new()) == nil)
        -- a big part with small parts around it: the cells it reads are the
        -- small parts' own
        local ground = MeshKit.box(V(400, 1, 400), V(1, 1, 1))
        MeshKit.blob(ground, V(3, 3, 3), V(1, 1, 1), 8, red)
        local rocks: { any } = {}
        for i = 1, 5 do
            local r = MeshKit.new()
            MeshKit.blob(r, V(i * 20, 0.8, 0), V(1.5, 1.2, 1.5), 12, red)
            table.insert(rocks, r)
        end
        local bigAt = CFrame.new()
        floatingNote(ground, bigAt, { anchors = rocks })
        local t0 = os.clock()
        floatingNote(ground, bigAt, { anchors = rocks })
        local groundMs = (os.clock() - t0) * 1000
        check("float parts: a 400-stud part with 5 small parts around it checks fast", groundMs < 300, string.format("%.0f ms", groundMs))
    end
    -- Builds one piece per function, moves each piece the note names by the
    -- vector after it (or, when `main` is the main body's index, the main body
    -- by its own move and only the pieces that float too), and returns the
    -- note before and after.
    local function afterMoves(build: { (any) -> () }, main: number?): (string?, string?)
        local m = MeshKit.new()
        local ranges: { { number } } = {}
        for _, b in build do
            local first = #m.P + 1
            b(m)
            table.insert(ranges, { first, #m.P })
        end
        local before = floatingNote(m, CFrame.new())
        if not before then
            return nil, nil
        end
        local num = "(%-?[%d%.]+)"
        local moves: { { any } } = {}
        local too = string.find(before, "float too", 1, true) or math.huge
        for at, cx, cy, cz, mid, vx, vy, vz in string.gmatch(before, `()%[{num}, {num}, {num}%] y %-?[%d%.]+ to %-?[%d%.]+([^%[;]-)move %[{num}, {num}, {num}%]`) do
            if not main or (at :: number) > too then
                local count = tonumber(string.match(mid, "%((%d+) pieces%)")) or 1
                table.insert(moves, { V(tonumber(cx), tonumber(cy), tonumber(cz)), V(tonumber(vx), tonumber(vy), tonumber(vz)), count })
            end
        end
        local centersOf: { Vector3 } = {}
        for idx, r in ranges do
            local lo, hi = V(math.huge, math.huge, math.huge), V(-math.huge, -math.huge, -math.huge)
            for i = r[1], r[2] do
                lo, hi = lo:Min(m.P[i]), hi:Max(m.P[i])
            end
            centersOf[idx] = (lo + hi) / 2
        end
        -- the main body by its own move, and each entry's pieces (the ones
        -- nearest its center, as many as it says) by the entry's vector
        local by: { [number]: Vector3 } = {}
        local mx, my, mz = string.match(before, `ove the main body by %[{num}, {num}, {num}%]`)
        if main and mx then
            by[main] = V(tonumber(mx), tonumber(my), tonumber(mz))
        end
        for _, mv in moves do
            local order: { number } = {}
            for idx in ranges do
                if idx ~= main and not by[idx] then
                    table.insert(order, idx)
                end
            end
            table.sort(order, function(a: number, b: number): boolean
                return (centersOf[a] - mv[1]).Magnitude < (centersOf[b] - mv[1]).Magnitude
            end)
            for q = 1, math.min(mv[3], #order) do
                by[order[q]] = mv[2]
            end
        end
        for idx, r in ranges do
            local v = by[idx]
            if v then
                for i = r[1], r[2] do
                    m.P[i] += v
                end
            end
        end
        return before, floatingNote(m, CFrame.new())
    end
    -- The settle op on the same pieces: nothing floats after it.
    local function settles(name: string, build: { (any) -> () })
        local m = MeshKit.new()
        for _, b in build do
            b(m)
        end
        local info = MESH_OPS.settle(m, {}, { origin = CFrame.new() })
        local after = floatingNote(m, CFrame.new())
        check("float settle: " .. name, info ~= nil and info.moved > 0 and after == nil, `{if info then info.moved else "no"} moves; after: {after}`)
    end
    local function fixes(name: string, build: { (any) -> () }, main: number?)
        local before, after = afterMoves(build, main)
        check("float moves: " .. name, before ~= nil and after == nil, `{before}\n  after the moves: {after}`)
        if not main then
            settles(name, build)
        end
    end
    local body = function(m: any)
        MeshKit.blob(m, V(0, 1, 0), V(2, 2, 2), 8, red)
    end
    fixes("a piece above a body", {
        body,
        function(m: any)
            MeshKit.blob(m, V(0, 4, 0), V(1, 1, 1), 8, red)
        end,
    })
    fixes("overlapping bounds but apart", {
        body,
        function(m: any)
            MeshKit.blob(m, V(1.8, 2.8, 0), V(2, 2, 2), 8, red)
        end,
    })
    -- an eye 0.3 in front of a head on a neck
    fixes("an eye in front of a head", {
        body,
        function(m: any)
            MeshKit.tube(m, { { p = V(0, 1.5, -0.5), w = 0.3 }, { p = V(0, 3, -1), w = 0.3 } }, { sides = 8, color = red })
        end,
        function(m: any)
            MeshKit.blob(m, V(0, 3.2, -1.2), V(1.2, 1, 1.2), 10, red)
        end,
        function(m: any)
            MeshKit.blob(m, V(0.3, 3.4, -2.0), V(0.3, 0.3, 0.3), 6, red)
        end,
    })
    -- a head beside its neck and an eye beside the head: both move at once
    fixes("a chain: an eye beside a head beside a neck (the head moves)", {
        body,
        function(m: any)
            MeshKit.tube(m, { { p = V(0, 1.5, -0.5), w = 0.3 }, { p = V(0, 3, -1), w = 0.3 } }, { sides = 8, color = red })
        end,
        function(m: any)
            MeshKit.blob(m, V(0, 3.6, -2.2), V(1.2, 1, 1.2), 10, red)
        end,
        function(m: any)
            MeshKit.blob(m, V(0.3, 3.8, -3.1), V(0.3, 0.3, 0.3), 6, red)
        end,
    }, 3)
    -- a coarse box: the move goes straight down to its top, not to a corner
    local lamp = { function(m: any)
        MeshKit.append(m, slab(V(4, 2, 4), V(1, 1, 1)))
    end, function(m: any)
        MeshKit.blob(m, V(0.4, 3.5, -0.3), V(1, 1, 1), 8, red)
    end }
    local lampNote = afterMoves(lamp)
    check("float moves: straight down onto a coarse box", lampNote ~= nil and string.find(lampNote, "Move the main body by [0.00, -1.15, 0.00] (straight down onto them", 1, true) ~= nil, lampNote)
    fixes("a piece above a coarse box (the piece moves)", lamp, 2)
    settles("a piece above a coarse box", lamp)
    -- a rock over a coarse ramp comes straight down onto it
    local ramp = { function(m: any)
        local r = MeshKit.primitive("plane", { size = V(128, 0, 128) }) :: any
        MeshKit.transform(r, function(p: Vector3): Vector3
            return V(p.X, (p.Z + 64) * 0.3125, p.Z)
        end)
        MeshKit.append(m, r)
    end, function(m: any)
        MeshKit.blob(m, V(0, 25, 0), V(1, 1, 1), 12, red)
    end }
    local rampBefore, rampAfter = afterMoves(ramp, 2)
    check("float moves: straight down onto a coarse ramp", rampBefore ~= nil and string.find(rampBefore, "Move the main body by [0.00, -4.63, 0.00]", 1, true) ~= nil and rampAfter == nil, `{rampBefore}\n  after: {rampAfter}`)
    settles("a rock over a coarse ramp", ramp)
    -- a tail hanging behind a body, apart from it: the lowest point is the
    -- tail's, so the main body floats and moves onto the tail
    local tail = { function(m: any)
        MeshKit.blob(m, V(0, 3, 0), V(2, 3, 2), 10, red)
    end, function(m: any)
        MeshKit.tube(m, { { p = V(0, 2.6, 1.6), w = 0.3 }, { p = V(0, 0.4, 2.6), w = 0.15 } }, { sides = 8, endCap = "point", color = red })
    end }
    local tailBefore = afterMoves(tail)
    check(
        "float moves: the body moves onto a tail behind it, and the tail gets no move",
        tailBefore ~= nil and string.find(tailBefore, "y 0.2 to 2.7). Move the main body by [0.00, -0.16, 0.64] (onto the nearest of them, sunk 15%). Then", 1, true) ~= nil,
        tailBefore
    )
    fixes("a tail behind a body (the body moves)", tail, 1)
    settles("a tail behind a body", tail)
    -- a flat sheet across a coarse box: the sink has a floor, so the printed
    -- (rounded) move still lands it
    for _, gap in { 0.3017, 0.3102 } do
        fixes(`a flat sheet {gap} above a coarse box`, { function(m: any)
            MeshKit.append(m, slab(V(10, 2, 1), V(1, 1, 1)))
        end, function(m: any)
            MeshKit.append(m, MeshKit.plane(V(1, 0, 10), V(1, 1, 1)), function(p: Vector3): Vector3
                return p + V(0, 2 + gap, 0)
            end)
        end })
    end
    -- a neck and head in front of a chest between two shoulders: the nearest
    -- points are on a shoulder, but the move stays on the middle plane
    local neck = { function(m: any)
        MeshKit.blob(m, V(0, 2, 0), V(3, 2, 4), 10, red)
    end, function(m: any)
        MeshKit.blob(m, V(0.8, 2.5, -1.7), V(1.2, 1.2, 1.2), 8, red)
    end, function(m: any)
        MeshKit.blob(m, V(-0.8, 2.5, -1.7), V(1.2, 1.2, 1.2), 8, red)
    end, function(m: any)
        MeshKit.tube(m, { { p = V(0, 2.4, -2.7), w = 0.35 }, { p = V(0, 3.8, -3.4), w = 0.3 } }, { sides = 8, color = red })
    end, function(m: any)
        MeshKit.blob(m, V(0, 4.1, -3.6), V(0.9, 0.9, 1.3), 8, red)
    end }
    local neckBefore = afterMoves(neck)
    local offPlane = 0
    for x in string.gmatch(neckBefore or "", "move %[(%-?[%d%.]+),") do
        if x ~= "0.00" then
            offPlane += 1
        end
    end
    check("float moves: a group on the middle plane moves in it", neckBefore ~= nil and string.find(neckBefore, "move [0.00, ", 1, true) ~= nil and offPlane == 0, neckBefore)
    fixes("a neck in front of a chest", neck)
    -- a piece made twice in one place is listed once
    local twice = note(function(m)
        MeshKit.blob(m, V(0, 1, 0), V(2, 2, 2), 16, red)
        MeshKit.blob(m, V(0, 4, 0), V(1, 1, 1), 6, red)
        MeshKit.blob(m, V(0, 4, 0), V(1, 1, 1), 6, red)
    end)
    local _, entries = string.gsub(twice or "", "y 3.5 to 4.5", "")
    check("float: a piece made twice is listed once", twice ~= nil and string.find(twice, "2 piece(s) float", 1, true) ~= nil and entries == 1, twice)
    -- a body above four legs that stand on the ground
    local legs: { (any) -> () } = { function(m: any)
        MeshKit.blob(m, V(0, 3.6, 0), V(2, 2, 4), 10, red)
    end }
    for _, at in { V(-0.6, 0, -1.2), V(0.6, 0, -1.2), V(-0.6, 0, 1.2), V(0.6, 0, 1.2) } do
        table.insert(legs, function(m: any)
            MeshKit.tube(m, { { p = at + V(0, 2.2, 0), w = 0.25 }, { p = at, w = 0.2 } }, { sides = 8, color = red })
        end)
    end
    local legsBefore = afterMoves(legs, 1)
    check("float moves: a body over its legs comes straight down", legsBefore ~= nil and string.find(legsBefore, "Move the main body by [0.00, -0.9", 1, true) ~= nil, legsBefore)
    fixes("a body above its legs (the body moves)", legs, 1)
    -- and an ear above the body: its move carries the body's move down
    table.insert(legs, function(m: any)
        MeshKit.blob(m, V(0.3, 4.9, -1.2), V(0.4, 0.4, 0.4), 6, red)
    end)
    local earBefore = afterMoves(legs, 1)
    check("float moves: a piece on a body that comes down comes down with it", earBefore ~= nil and string.find(earBefore, "(these expect the main body to move as above)", 1, true) ~= nil, earBefore)
    fixes("a body above its legs with an ear above it (the body and the ear move)", legs, 1)
    local outweighed = note(function(m)
        for i = 1, 3 do
            MeshKit.blob(m, V(i * 3 - 6, 0.5, 4), V(1, 1, 1), 6, red)
        end
        MeshKit.blob(m, V(0, 5, 0), V(4, 4, 4), 8, red)
    end)
    check(
        "float: a big piece beside ground pieces that outweigh it is the main body that floats",
        outweighed ~= nil and string.find(outweighed, "the main body (the biggest group of touching pieces: center [0.0, 5.0, 0.0]", 1, true) ~= nil and string.find(outweighed, "Move the main body by [0.00, -2.85, 2.33]", 1, true) ~= nil,
        outweighed
    )
    -- past FLOAT_MAX_PIECES pieces the check says it skipped
    local many = MeshKit.new()
    for i = 1, FLOAT_MAX_PIECES + 1 do
        local x = i * 0.1
        table.insert(many.P, V(x, 0, 0))
        table.insert(many.P, V(x + 0.05, 0, 0))
        table.insert(many.P, V(x, 0.05, 0))
        table.insert(many.F, { 3 * i - 2, 3 * i - 1, 3 * i })
    end
    local manyNote = floatingNote(many, CFrame.new())
    check("float: too many pieces is a skip note", manyNote ~= nil and string.find(manyNote, "float check skipped", 1, true) ~= nil, manyNote)
    -- coarse faces next to a fine piece stay fast
    local function timed(m: any): (string?, number)
        local t0 = os.clock()
        local r = floatingNote(m, CFrame.new())
        return r, (os.clock() - t0) * 1000
    end
    local plane = MeshKit.primitive("plane", { size = V(64, 0, 64) }) :: any
    MeshKit.blob(plane, V(3, 0.4, 2), V(1, 1, 1), 12, red)
    local planeNote, planeMs = timed(plane)
    check("float: a 64-stud plane with a rock takes under 500 ms", planeNote == nil and planeMs < 500, string.format("%s, %d ms", tostring(planeNote), planeMs))
    local wide = slab(V(128, 1, 128), V(1, 1, 1))
    MeshKit.blob(wide, V(60, 1.1, 60), V(1, 1, 1), 12, red)
    local wideNote, wideMs = timed(wide)
    check("float: a 128-stud slab with a pebble takes under 500 ms", wideNote == nil and wideMs < 500, string.format("%s, %d ms", tostring(wideNote), wideMs))
    -- a rock in the air over a big coarse ramp, inside its bounds: the scan
    -- must not run out of budget (which counts overlapping bounds as touching)
    local ramp = MeshKit.primitive("plane", { size = V(128, 0, 128) }) :: any
    MeshKit.transform(ramp, function(p: Vector3): Vector3
        return V(p.X, (p.Z + 64) * 0.3125, p.Z)
    end)
    MeshKit.blob(ramp, V(0, 25, 0), V(1, 1, 1), 12, red)
    local rampNote, rampMs = timed(ramp)
    check("float: a rock over a big ramp floats, found in under 500 ms", rampNote ~= nil and string.find(rampNote, "[0.0, 25.0, 0.0]", 1, true) ~= nil and rampMs < 500, string.format("%s, %d ms", tostring(rampNote), rampMs))
    -- the reach is capped: a coarse face's corner 9 studs from a rock doesn't touch it
    local corner = MeshKit.primitive("plane", { size = V(128, 0, 128) }) :: any
    MeshKit.transform(corner, function(p: Vector3): Vector3
        return V(p.X, (p.Z + 64) * 0.3125, p.Z)
    end)
    MeshKit.blob(corner, V(60, 39.5, 55), V(1, 1, 1), 8, red)
    local cornerNote = floatingNote(corner, CFrame.new())
    check("float: a rock near a coarse face's corner floats", cornerNote ~= nil and string.find(cornerNote, "[60.0, 39.5, 55.0]", 1, true) ~= nil, cornerNote)
    -- an open ground sheet that rises on two sides doesn't hold a rock above it
    local function ground(height: (number, number) -> number, segs: number): any
        local g = MeshKit.primitive("plane", { size = V(128, 0, 128), segments = V(segs, 1, segs) }) :: any
        MeshKit.transform(g, function(p: Vector3): Vector3
            return V(p.X, height(p.X, p.Z), p.Z)
        end)
        return g
    end
    local valley = ground(function(x: number, z: number): number
        return 0.005 * (x * x + z * z)
    end, 32)
    MeshKit.blob(valley, V(0, 5, 0), V(2, 2, 2), 8, red)
    local valleyNote = floatingNote(valley, CFrame.new())
    check("float: a rock over a valley floats", valleyNote ~= nil and string.find(valleyNote, "[0.0, 5.0, 0.0]", 1, true) ~= nil, valleyNote)
    local slope = ground(function(x: number, z: number): number
        return 0.15 * (x + 64) + 0.15 * (z + 64)
    end, 1)
    MeshKit.blob(slope, V(0, 25, 0), V(2, 2, 2), 8, red)
    local slopeNote = floatingNote(slope, CFrame.new())
    check("float: a rock over a slope rising to a corner floats", slopeNote ~= nil and string.find(slopeNote, "[0.0, 25.0, 0.0]", 1, true) ~= nil, slopeNote)
    -- a closed body still holds a piece inside it that touches nothing
    check("float: a piece inside a closed body", note(function(m)
        MeshKit.blob(m, V(0, 2, 0), V(6, 4, 4), 8, red)
        MeshKit.blob(m, V(1.5, 2.2, 0.5), V(0.5, 0.5, 0.5), 4, red)
    end) == nil)
    -- a big body covered in spikes, one of them off the body, stays fast
    local spiky = MeshKit.new()
    local C, H = V(0, 4, 0), V(6, 4, 4)
    MeshKit.blob(spiky, C, H * 2, 32, red)
    local r01 = MeshKit.rng(7)
    local placed = 0
    while placed < 300 do
        local d = V(r01() * 2 - 1, r01(), r01() * 2 - 1)
        if d.Magnitude > 0.2 then
            d = d.Unit
            local k = 1 / math.sqrt((d.X / H.X) ^ 2 + (d.Y / H.Y) ^ 2 + (d.Z / H.Z) ^ 2)
            MeshKit.spike(spiky, C + d * (k - 0.2), C + d * (k + 0.8), 0.12, 6, red, red)
            placed += 1
        end
    end
    local off = V(1, -0.6, 0).Unit
    local offK = 1 / math.sqrt((off.X / H.X) ^ 2 + (off.Y / H.Y) ^ 2 + (off.Z / H.Z) ^ 2)
    MeshKit.spike(spiky, C + off * (offK + 0.6), C + off * (offK + 1.4), 0.12, 6, red, red)
    local spikyNote, spikyMs = timed(spiky)
    check("float: a spike off a spiky body floats, found in under 1.5 s", spikyNote ~= nil and string.find(spikyNote, "1 piece(s) float", 1, true) ~= nil and spikyMs < 1500, string.format("%s, %d ms", tostring(spikyNote), spikyMs))
    -- FLOAT_MAX_PIECES pieces apart from each other stay fast
    local spread = MeshKit.new()
    for i = 1, FLOAT_MAX_PIECES do
        local x, z = (i % 50) * 2, (i // 50) * 2
        table.insert(spread.P, V(x, 0, z))
        table.insert(spread.P, V(x + 0.5, 0, z))
        table.insert(spread.P, V(x, 0.5, z))
        table.insert(spread.F, { 3 * i - 2, 3 * i - 1, 3 * i })
    end
    local spreadNote, spreadMs = timed(spread)
    check("float: FLOAT_MAX_PIECES separate pieces take under 500 ms", spreadNote == nil and spreadMs < 500, string.format("%s, %d ms", tostring(spreadNote), spreadMs))
end

-- the contact primitives, region by region
do
    local a, b, c = V(0, 0, 0), V(4, 0, 0), V(0, 4, 0)
    local function d2(p: Vector3): number
        local o = pointTriangleOffset(p, a, b, c)
        return o:Dot(o)
    end
    check("dist: corner a", math.abs(d2(V(-1, -1, 0)) - 2) < 1e-9, d2(V(-1, -1, 0)))
    check("dist: corner b", math.abs(d2(V(5, -1, 0)) - 2) < 1e-9, d2(V(5, -1, 0)))
    check("dist: corner c", math.abs(d2(V(-1, 5, 0)) - 2) < 1e-9, d2(V(-1, 5, 0)))
    check("dist: edge ab", math.abs(d2(V(2, -1, 0)) - 1) < 1e-9, d2(V(2, -1, 0)))
    check("dist: edge ac", math.abs(d2(V(-1, 2, 0)) - 1) < 1e-9, d2(V(-1, 2, 0)))
    check("dist: edge bc", math.abs(d2(V(3, 3, 0)) - 2) < 1e-9, d2(V(3, 3, 0)))
    check("dist: over the face", math.abs(d2(V(1, 1, 2)) - 4) < 1e-9, d2(V(1, 1, 2)))
    check("cross: through the face", segmentCrossesTriangle(V(1, 1, -1), V(1, 1, 1), a, b, c))
    check("cross: stops short of the face", not segmentCrossesTriangle(V(1, 1, 1), V(1, 1, 0.5), a, b, c))
    check("cross: starts past the face", not segmentCrossesTriangle(V(1, 1, 1), V(1, 1, 2), a, b, c))
    check("cross: beside edge ac", not segmentCrossesTriangle(V(-1, 1, -1), V(-1, 1, 1), a, b, c))
    check("cross: beside edge ab", not segmentCrossesTriangle(V(1, -1, -1), V(1, -1, 1), a, b, c))
    check("cross: beside edge bc", not segmentCrossesTriangle(V(3, 3, -1), V(3, 3, 1), a, b, c))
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
