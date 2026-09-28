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
            and string.find(apart, "2 other piece(s) float too (world centers [0.0, 2.4, 0.0] y 1.4 to 3.4 move [0.00, 0.90, 0.00]; [3.0, 3.0, 0.0] y 2.8 to 3.2 move [-1.87, 0.56, 0.00])", 1, true) ~= nil,
        apart
    )
    -- the moves: a piece 1.5 above a body sinks 15% of its own height into it
    check("float: the move closes the gap and sinks 15%", lifted ~= nil and string.find(lifted, "[0.0, 4.0, 0.0] y 3.5 to 4.5 move [0.00, -1.65, 0.00]", 1, true) ~= nil, lifted)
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
        local moves: { { Vector3 } } = {}
        local too = string.find(before, "float too", 1, true) or math.huge
        for at, cx, cy, cz, vx, vy, vz in string.gmatch(before, `()%[{num}, {num}, {num}%] y %-?[%d%.]+ to %-?[%d%.]+ move %[{num}, {num}, {num}%]`) do
            if not main or (at :: number) > too then
                table.insert(moves, { V(tonumber(cx), tonumber(cy), tonumber(cz)), V(tonumber(vx), tonumber(vy), tonumber(vz)) })
            end
        end
        local mainMove: Vector3? = nil
        local mx, my, mz = string.match(before, `ove the main body by %[{num}, {num}, {num}%]`)
        if main and mx then
            mainMove = V(tonumber(mx), tonumber(my), tonumber(mz))
        end
        for idx, r in ranges do
            local lo, hi = V(math.huge, math.huge, math.huge), V(-math.huge, -math.huge, -math.huge)
            for i = r[1], r[2] do
                lo, hi = lo:Min(m.P[i]), hi:Max(m.P[i])
            end
            local c = (lo + hi) / 2
            local by: Vector3? = if idx == main then mainMove else nil
            for _, mv in moves do
                if idx ~= main and (mv[1] - c).Magnitude < 0.09 then
                    by = mv[2]
                    break
                end
            end
            if by then
                for i = r[1], r[2] do
                    m.P[i] += by
                end
            end
        end
        return before, floatingNote(m, CFrame.new())
    end
    local function fixes(name: string, build: { (any) -> () }, main: number?)
        local before, after = afterMoves(build, main)
        check("float moves: " .. name, before ~= nil and after == nil, `{before}\n  after the moves: {after}`)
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
    fixes("a chain: an eye beside a head beside a neck", {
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
    })
    -- a coarse box: the move goes straight down to its top, not to a corner
    local lamp = { function(m: any)
        MeshKit.append(m, slab(V(4, 2, 4), V(1, 1, 1)))
    end, function(m: any)
        MeshKit.blob(m, V(0.4, 3.5, -0.3), V(1, 1, 1), 8, red)
    end }
    local lampNote = afterMoves(lamp)
    check("float moves: straight down onto a coarse box", lampNote ~= nil and string.find(lampNote, "Move the main body by [0.00, -1.15, 0.00] (straight down onto them", 1, true) ~= nil, lampNote)
    fixes("a piece above a coarse box (the box moves)", lamp)
    fixes("a piece above a coarse box (the piece moves)", lamp, 2)
    -- a rock over a coarse ramp moves square to the slope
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
    fixes("a coarse ramp under a rock (the ramp moves)", ramp)
    -- a tail hanging behind a body, apart from it: the lowest point is the
    -- tail's, so the main body floats; either move fixes it
    local tail = { function(m: any)
        MeshKit.blob(m, V(0, 3, 0), V(2, 3, 2), 10, red)
    end, function(m: any)
        MeshKit.tube(m, { { p = V(0, 2.6, 1.6), w = 0.3 }, { p = V(0, 0.4, 2.6), w = 0.15 } }, { sides = 8, endCap = "point", color = red })
    end }
    local tailBefore = afterMoves(tail)
    check("float moves: a tail behind a body isn't under it", tailBefore ~= nil and string.find(tailBefore, "otherwise move the main body by [0.00, -0.17, 0.66]", 1, true) ~= nil, tailBefore)
    fixes("a tail behind a body (the tail moves)", tail)
    fixes("a tail behind a body (the body moves)", tail, 1)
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
    fixes("a body above its legs (the legs move)", legs)
    -- and an ear above the body: its move carries the body's move down
    table.insert(legs, function(m: any)
        MeshKit.blob(m, V(0.3, 4.9, -1.2), V(0.4, 0.4, 0.4), 6, red)
    end)
    local earBefore = afterMoves(legs, 1)
    check("float moves: a piece on a body that comes down comes down with it", earBefore ~= nil and string.find(earBefore, "(these expect the main body to come down as above)", 1, true) ~= nil, earBefore)
    fixes("a body above its legs with an ear above it (the body and the ear move)", legs, 1)
    fixes("a body above its legs with an ear above it (the legs and the ear move)", legs)
    local outweighed = note(function(m)
        for i = 1, 3 do
            MeshKit.blob(m, V(i * 3 - 6, 0.5, 4), V(1, 1, 1), 6, red)
        end
        MeshKit.blob(m, V(0, 5, 0), V(4, 4, 4), 8, red)
    end)
    check("float: a big piece over bigger ground pieces is one that floats", outweighed ~= nil and string.find(outweighed, "1 piece(s) float", 1, true) ~= nil and string.find(outweighed, "[0.0, 5.0, 0.0]", 1, true) ~= nil, outweighed)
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
