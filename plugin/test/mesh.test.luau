-- Unit tests for the mesh kit. plugin/test/run.mjs prepends the "Mesh kit"
-- section of the plugin (and mocks.luau under plain Luau); the same chunk
-- also runs inside Studio.

local passed, failed = 0, 0
local failures: { string } = {}

local function check(name: string, cond: any, detail: any?)
    if cond then
        passed += 1
    else
        failed += 1
        table.insert(failures, name .. (if detail ~= nil then ": " .. tostring(detail) else ""))
    end
end

local function near(a: number, b: number, eps: number?): boolean
    return math.abs(a - b) <= (eps or 1e-6)
end

-- Signed volume: positive for a closed mesh whose faces point out.
local function volume(m: any): number
    local vol = 0
    for _, f in m.F do
        for k = 2, #f - 1 do
            local a, b, c = m.P[f[1]], m.P[f[k]], m.P[f[k + 1]]
            vol += a:Dot(b:Cross(c)) / 6
        end
    end
    return vol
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

local function closed(m: any): boolean
    local s = MeshKit.stats(m)
    return s.open_edges == 0 and s.non_manifold_edges == 0 and misWound(m) == 0
end

local function V(x: number, y: number, z: number): Vector3
    return Vector3.new(x, y, z)
end

-- primitives -----------------------------------------------------------------
do
    local box = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    check("box verts", #box.P == 8, #box.P)
    check("box faces", #box.F == 6 and MeshKit.quadCount(box) == 6)
    check("box closed", closed(box))
    check("box volume", near(volume(box), 8, 1e-6), volume(box))
    local box2 = MeshKit.box(V(2, 4, 6), V(2, 2, 2))
    check("box seg verts", #box2.P == 26, #box2.P)
    check("box seg volume", near(volume(box2), 48, 1e-6), volume(box2))
    local round = MeshKit.box(V(2, 2, 2), V(1, 1, 1), 0.4, 3)
    check("bevel closed", closed(round))
    local rv = volume(round)
    check("bevel volume below box", rv < 8 and rv > 7, rv)
    for _, kind in { "quad", "uv", "ico" } do
        local s = MeshKit.sphere(V(2, 2, 2), kind)
        check("sphere " .. kind .. " closed", closed(s))
        local sv = volume(s)
        check("sphere " .. kind .. " volume", sv > 3.6 and sv < 4.2, sv)
        local _, hi = MeshKit.bounds(s)
        check("sphere " .. kind .. " radius", near(hi.Y, 1, 1e-3), hi.Y)
    end
    check("quad sphere all quads", MeshKit.quadCount(MeshKit.sphere(V(2, 2, 2), "quad", 4)) == 96)
    local cyl = MeshKit.cylinder(V(2, 2, 2), 24, 2)
    check("cylinder closed", closed(cyl))
    local cv = volume(cyl)
    check("cylinder volume", cv > 6.0 and cv < 6.3, cv)
    local cone = MeshKit.cylinder(V(2, 3, 2), 24, 1, 0)
    check("cone closed", closed(cone))
    check("cone volume", near(volume(cone), math.pi * 3 / 3, 0.15), volume(cone))
    local torus = MeshKit.torus(V(4, 1, 4))
    check("torus closed", closed(torus))
    check("torus volume", volume(torus) > 0, volume(torus))
    local cap = MeshKit.capsule(V(2, 4, 2))
    check("capsule closed", closed(cap))
    check("capsule volume", volume(cap) > 9 and volume(cap) < 10.5, volume(cap))
    local wedge = MeshKit.wedge(V(2, 2, 2))
    check("wedge closed", closed(wedge))
    check("wedge volume", near(volume(wedge), 4, 1e-6), volume(wedge))
    local plane = MeshKit.plane(V(4, 0, 4), V(4, 1, 4))
    check("plane faces up", MeshKit.faceNormal(plane.P, plane.F[1]).Y > 0)
    check("plane quads", #plane.F == 16)
    local bad, err = MeshKit.primitive("teapot", {})
    check("unknown shape", bad == nil and err ~= nil)
end

-- topology -------------------------------------------------------------------
do
    local cube = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    local cc = MeshKit.copy(cube)
    check("subdivide ok", MeshKit.subdivide(cc, 1, true) == nil)
    check("cc faces", #cc.F == 24 and #cc.P == 26, #cc.F)
    check("cc closed", closed(cc))
    check("cc shrinks", volume(cc) < 8 and volume(cc) > 3, volume(cc))
    local lin = MeshKit.copy(cube)
    MeshKit.subdivide(lin, 2, false)
    check("linear keeps volume", near(volume(lin), 8, 1e-6), volume(lin))
    check("linear faces", #lin.F == 96)
    local crease = MeshKit.copy(cube)
    MeshKit.subdivide(crease, 1, true, 30)
    check("crease keeps the box", near(volume(crease), 8, 1e-6), volume(crease))
    local big = MeshKit.sphere(V(2, 2, 2), "quad", 40)
    check("subdivide budget", MeshKit.subdivide(big, 1, true) ~= nil)

    local ex = MeshKit.copy(cube)
    local top = MeshKit.selectFaces(ex, { side = "top" })
    local n = 0
    for _ in top do
        n += 1
    end
    check("select top face", n == 1, n)
    local walls = MeshKit.extrude(ex, top, 1)
    check("extrude walls", walls == 4, walls)
    check("extrude closed", closed(ex))
    check("extrude volume", near(volume(ex), 12, 1e-6), volume(ex))
    -- a 3 x 3 top: push the middle face down into a pocket, then pull it up
    local pocket = MeshKit.box(V(3, 2, 3), V(3, 1, 3))
    local middle = MeshKit.selectFaces(pocket, { side = "top", sphere = { center = V(0, 1, 0), radius = 0.2 } })
    check("pocket walls", MeshKit.extrude(pocket, middle, -0.5) == 4)
    check("pocket closed", closed(pocket))
    check("pocket volume", near(volume(pocket), 18 - 0.5, 1e-6), volume(pocket))
    local boss = MeshKit.box(V(3, 2, 3), V(3, 1, 3))
    MeshKit.extrude(boss, MeshKit.selectFaces(boss, { side = "top", sphere = { center = V(0, 1, 0), radius = 0.2 } }), 0.5)
    check("boss closed", closed(boss))
    check("boss volume", near(volume(boss), 18 + 0.5, 1e-6), volume(boss))
    local ind = MeshKit.copy(cube)
    MeshKit.extrude(ind, MeshKit.selectFaces(ind, nil), 0.5, true)
    check("individual extrude faces", #ind.F == 30, #ind.F)

    local ins = MeshKit.copy(cube)
    check("inset count", MeshKit.inset(ins, MeshKit.selectFaces(ins, { side = "top" }), 0.5) == 1)
    check("inset faces", #ins.F == 10, #ins.F)
    check("inset closed", closed(ins))
    check("inset volume", near(volume(ins), 8, 1e-6), volume(ins))

    local tri = MeshKit.copy(cube)
    MeshKit.triangulate(tri)
    check("triangulate", #tri.F == 12 and MeshKit.quadCount(tri) == 0)
    check("triangulate volume", near(volume(tri), 8, 1e-6))
    check("quadify merges", MeshKit.quadify(tri) == 6)
    check("quadify closed", closed(tri) and near(volume(tri), 8, 1e-6))

    -- engine-style bake: quads split (a, b, c) + (c, d, a) in face order
    local baked = MeshKit.copy(cc)
    local kinds = MeshKit.faceKinds(baked)
    check("face kinds", kinds == "q24", kinds)
    local F, U = {}, {}
    for i, f in baked.F do
        local u = (baked.UV :: any)[i]
        table.insert(F, { f[1], f[2], f[3] })
        table.insert(F, { f[3], f[4], f[1] })
        table.insert(U, { u[1], u[2], u[3] })
        table.insert(U, { u[3], u[4], u[1] })
    end
    baked.F, baked.UV = F, U
    check("requadify", MeshKit.requadify(baked, kinds))
    check("requadify faces", #baked.F == 24 and closed(baked))
    check("requadify mismatch", not MeshKit.requadify(MeshKit.copy(baked), "q3"))

    local w = MeshKit.copy(cube)
    MeshKit.append(w, MeshKit.copy(cube))
    check("append", #w.P == 16 and #w.F == 12)
    check("weld merged", MeshKit.weld(w, 1e-4) == 8)
    check("weld dedups faces kept", #w.P == 8)

    local half = MeshKit.sphere(V(2, 2, 2), "uv", 8)
    for i, p in half.P do
        if p.X > 0.01 then
            half.P[i] = V(p.X * 1.5, p.Y, p.Z)
        end
    end
    check("mirror ok", MeshKit.mirror(half, "x", "+") == nil)
    local lo, hi = MeshKit.bounds(half)
    check("mirror symmetric", near(lo.X, -hi.X, 1e-6), lo.X .. " " .. hi.X)
    check("mirror closed", closed(half))

    local sheet = MeshKit.plane(V(2, 0, 2), V(2, 1, 2))
    check("solidify ok", MeshKit.solidify(sheet, 0.25) == nil)
    check("solidify closed", closed(sheet))
    check("solidify volume", near(volume(sheet), 1, 1e-6), volume(sheet))

    local dirty = MeshKit.new()
    dirty.P = { V(0, 0, 0), V(1, 0, 0), V(0, 1, 0), V(2, 0, 0) }
    dirty.F = { { 1, 2, 3 }, { 1, 1, 2 }, { 1, 2, 4 }, { 1, 2, 3, 3 } }
    check("clean drops degenerates", MeshKit.clean(dirty) == 2, #dirty.F)
end

-- deformers ------------------------------------------------------------------
do
    local col = MeshKit.box(V(1, 4, 1), V(1, 4, 1))
    local all = MeshKit.selectVerts(col, nil)
    MeshKit.deform(col, "twist", { axis = "y", angle = 45 }, all)
    local topCorner = nil
    for _, p in col.P do
        if near(p.Y, 2) and p.X > 0.49 and p.Z > 0.49 then
            topCorner = p
        end
    end
    check("twist moves the top", topCorner == nil)
    local tp = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    MeshKit.deform(tp, "taper", { axis = "y", factor = 0 }, MeshKit.selectVerts(tp, nil))
    local _, hi = MeshKit.bounds(tp, MeshKit.selectVerts(tp, { above = 0.9 }))
    check("taper to a point", near(hi.X, 0, 1e-6), hi.X)
    local bend = MeshKit.box(V(1, 10, 1), V(1, 10, 1))
    MeshKit.deform(bend, "bend", { axis = "y", toward = "x", angle = 90 }, MeshKit.selectVerts(bend, nil))
    local blo, bhi = MeshKit.bounds(bend)
    check("bend curls toward +x", bhi.X > 4 and (bhi.Y - blo.Y) < 8, tostring(bhi))
    local fl = MeshKit.sphere(V(2, 2, 2), "quad", 6)
    MeshKit.deform(fl, "flatten", { axis = "y", value = 0.5 }, MeshKit.selectVerts(fl, { above = 0.5 }))
    local _, fhi = MeshKit.bounds(fl)
    check("flatten caps the top", near(fhi.Y, 0.5, 1e-6), fhi.Y)
    local nz = MeshKit.sphere(V(2, 2, 2), "quad", 6)
    local nz2 = MeshKit.copy(nz)
    MeshKit.deform(nz, "noise", { amount = 0.2, scale = 1, seed = 7 }, MeshKit.selectVerts(nz, nil))
    MeshKit.deform(nz2, "noise", { amount = 0.2, scale = 1, seed = 7 }, MeshKit.selectVerts(nz2, nil))
    check("noise is deterministic", nz.P[5] == nz2.P[5])
    local spike = MeshKit.plane(V(4, 0, 4), V(4, 1, 4))
    local centerIndex = 0
    for i, p in spike.P do
        if p.Magnitude < 1e-6 then
            centerIndex = i
        end
    end
    spike.P[centerIndex] = V(0, 2, 0)
    MeshKit.deform(spike, "smooth", { iterations = 10, factor = 0.5, keep_volume = false }, MeshKit.selectVerts(spike, nil))
    check("smooth lowers the spike", spike.P[centerIndex].Y < 1, spike.P[centerIndex].Y)
    check("unknown deformer", MeshKit.deform(spike, "melt", {}, MeshKit.selectVerts(spike, nil)) ~= nil)
    local soft = MeshKit.selectVerts(spike, { sphere = { center = V(0, 0, 0), radius = 2 }, falloff = "linear" })
    check("soft select", soft[centerIndex] ~= nil and soft[centerIndex] > 0.5)
end

-- sculpt ---------------------------------------------------------------------
do
    local function grid(): any
        return MeshKit.plane(V(8, 0, 8), V(16, 1, 16))
    end
    local g = grid()
    local count = MeshKit.stroke(g, { brush = "draw", points = { V(0, 0, 0) }, radius = 2, amount = 1 })
    check("draw moved", count > 5, count)
    local _, hi = MeshKit.bounds(g)
    check("draw peak = amount", near(hi.Y, 1, 1e-3), hi.Y)
    local ridge = grid()
    MeshKit.stroke(ridge, { brush = "draw", points = { V(-3, 0, 0), V(3, 0, 0) }, radius = 1, amount = 0.5, spacing = 0.1 })
    local _, rhi = MeshKit.bounds(ridge)
    check("stroke never piles up", rhi.Y <= 0.5 + 1e-6, rhi.Y)
    local sym = grid()
    MeshKit.stroke(sym, { brush = "draw", points = { V(2, 0, 0) }, radius = 1, amount = 1, symmetry = "x" })
    local left, right = 0, 0
    for _, p in sym.P do
        if p.Y > 0.5 then
            if p.X < 0 then
                left += 1
            else
                right += 1
            end
        end
    end
    check("symmetry mirrors", left == right and left > 0, left .. "/" .. right)
    local grab = grid()
    MeshKit.stroke(grab, { brush = "grab", points = { V(0, 0, 0) }, radius = 2, offset = V(0, 3, 0) })
    local _, ghi = MeshKit.bounds(grab)
    check("grab lifts by offset", near(ghi.Y, 3, 1e-3), ghi.Y)
    local sm = grid()
    MeshKit.stroke(sm, { brush = "draw", points = { V(0, 0, 0) }, radius = 1, amount = 1 })
    MeshKit.stroke(sm, { brush = "smooth", points = { V(0, 0, 0) }, radius = 2, strength = 1 })
    local _, shi = MeshKit.bounds(sm)
    check("smooth brush lowers", shi.Y < 0.9, shi.Y)
    local clay = grid()
    MeshKit.stroke(clay, { brush = "clay", points = { V(0, 0, 0) }, radius = 2, amount = 0.5 })
    local _, chi = MeshKit.bounds(clay)
    check("clay caps at amount", chi.Y <= 0.5 + 1e-6 and chi.Y > 0.3, chi.Y)
    local inv = grid()
    MeshKit.stroke(inv, { brush = "draw", points = { V(0, 0, 0) }, radius = 2, amount = 1, invert = true })
    local ilo = MeshKit.bounds(inv)
    check("invert digs", near(ilo.Y, -1, 1e-3), ilo.Y)
    local proj = MeshKit.project(MeshKit.sphere(V(2, 2, 2), "quad", 6), { V(0, 5, 0) })
    check("project snaps to surface", near(proj[1].Y, 1, 0.02), proj[1].Y)
    local _, bad = MeshKit.stroke(grid(), { brush = "melt", points = { V(0, 0, 0) } })
    check("unknown brush", bad ~= nil)
end

-- color, uv, io --------------------------------------------------------------
do
    local cube = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    MeshKit.paintFaces(cube, MeshKit.selectFaces(cube, { side = "top" }), Color3.new(1, 0, 0))
    local reds = 0
    for _, cc in (cube.C :: any) do
        if cc[1] == Color3.new(1, 0, 0) then
            reds += 1
        end
    end
    check("paint top face", reds == 1, reds)
    MeshKit.gradient(cube, MeshKit.selectVerts(cube, nil), "y", { { 0, Color3.new(0, 0, 0) }, { 1, Color3.new(1, 1, 1) } })
    local seenDark, seenLight = false, false
    for fi, f in cube.F do
        for k, v in f do
            local c = (cube.C :: any)[fi][k]
            if cube.P[v].Y < 0 and c.R < 0.01 then
                seenDark = true
            elseif cube.P[v].Y > 0 and c.R > 0.99 then
                seenLight = true
            end
        end
    end
    check("gradient ends", seenDark and seenLight)
    check("uv box ok", MeshKit.uvProject(cube, "box") == nil)
    check("uv bad mode", MeshKit.uvProject(cube, "melt") ~= nil)
    local groups, count = MeshKit.normalGroups(cube)
    check("flat cube groups", count == 24 and #groups == 6, count)
    cube.smooth = 180
    local _, smoothCount = MeshKit.normalGroups(cube)
    check("smooth cube groups", smoothCount == 8, smoothCount)
    local enc = MeshKit.encode(cube)
    local dec = MeshKit.decode(enc)
    check("decode", dec ~= nil and #(dec :: any).P == 8 and #(dec :: any).F == 6)
    check("decode colors", dec ~= nil and (dec :: any).C ~= nil and (dec :: any).UV ~= nil)
    check("decode rejects junk", MeshKit.decode({ v = {}, f = { 5, 1, 2, 3, 4, 5 } }) == nil)
    local st = MeshKit.stats(cube)
    check("stats", st.vertices == 8 and st.triangles == 12 and st.open_edges == 0)
    local rng1, rng2 = MeshKit.rng(3), MeshKit.rng(3)
    check("rng repeatable", rng1() == rng2())
    check("axis parse", MeshKit.axis("-z") == V(0, 0, -1) and MeshKit.axis("w") == nil)
end

-- geometry regressions (review findings, geo group) ---------------------------

-- 12/22: box segments and bevel_segments are clamped (no multi-second builds)
do
    local long = MeshKit.box(V(4, 1, 1), V(1000, 1, 1))
    check("geo box segments clamp", #long.F == 2 * (140 + 1 + 140), #long.F)
    local round = MeshKit.box(V(2, 2, 2), V(1, 1, 1), 0.4, 40)
    check("geo box bevel_segments clamp", #round.F == 6 * 33 * 33, #round.F)
    check("geo box bevel clamp closed", closed(round))
end

-- 23: fractional bevel_segments are rounded, so the rounded edges stay welded
do
    for _, bseg in { 1.5, 2.5 } do
        local frac = MeshKit.box(V(2, 2, 2), V(1, 1, 1), 0.4, bseg)
        check("geo fractional bevel " .. bseg .. " closed", closed(frac), MeshKit.stats(frac).open_edges)
    end
end

-- 26/33: weld merges vertices with a -0 coordinate
do
    local w = MeshKit.new()
    w.P = { V(1, 2, -0), V(2, 2, 0), V(1, 3, 0), V(1, 2, 0), V(1, 3, 0), V(0, 2, 0) }
    w.F = { { 1, 2, 3 }, { 4, 5, 6 } }
    check("geo weld -0 merges", MeshKit.weld(w, 1e-4) == 2 and #w.P == 4, #w.P)
    local two = MeshKit.cylinder(V(4, 4, 4), 12)
    local nv = #two.P
    MeshKit.append(two, MeshKit.cylinder(V(4, 4, 4), 12))
    check("geo weld cylinder copies", MeshKit.weld(two, 1e-4) == nv and #two.P == nv, #two.P)
    -- the `add` op's transform (pos + p) turns the seam's -0 into 0
    local stack = MeshKit.cylinder(V(2, 2, 2))
    MeshKit.append(stack, MeshKit.cylinder(V(2, 2, 2), nil, nil, nil, false), function(p)
        return V(0, 2, 0) + p
    end)
    local joined = MeshKit.weld(stack, 1e-4)
    check("geo weld stacked ring", joined == 16 and MeshKit.stats(stack).open_edges == 16, joined)
end

-- 54: mirror side must be "+" or "-"
do
    local m = MeshKit.box(V(2, 2, 2), V(2, 2, 2))
    for i, p in m.P do
        if p.X > 0 then
            m.P[i] = V(p.X * 1.5, p.Y, p.Z)
        end
    end
    local err = MeshKit.mirror(m, "x", "left")
    check("geo mirror bad side", err == 'mirror side must be "+" or "-"', err)
    local lo, hi = MeshKit.bounds(m)
    check("geo mirror bad side keeps mesh", #m.P == 26 and near(lo.X, -1) and near(hi.X, 1.5), lo.X .. " " .. hi.X)
    check("geo mirror side -", MeshKit.mirror(MeshKit.box(V(2, 2, 2), V(2, 2, 2)), "x", "-") == nil)
    check("geo mirror side default", MeshKit.mirror(MeshKit.box(V(2, 2, 2), V(2, 2, 2)), "x") == nil)
end

-- 18: mirror (cut) splits faces that cross the plane
do
    local function stretched(): any
        local m = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
        for i, p in m.P do
            if p.X > 0 then
                m.P[i] = V(p.X * 1.5, p.Y, p.Z)
            end
        end
        return m
    end
    local plus = stretched()
    check("geo mirror cut ok", MeshKit.mirror(plus, "x", "+") == nil)
    check("geo mirror cut closed", closed(plus), MeshKit.stats(plus).open_edges)
    check("geo mirror cut volume", near(volume(plus), 12, 1e-6), volume(plus))
    check("geo mirror cut uvs", plus.UV ~= nil and #(plus.UV :: any) == #plus.F)
    local minus = stretched()
    check("geo mirror cut - ok", MeshKit.mirror(minus, "x", "-") == nil)
    local lo, hi = MeshKit.bounds(minus)
    check("geo mirror cut - keeps - half", near(lo.X, -1) and near(hi.X, 1) and closed(minus), lo.X .. " " .. hi.X)
    check("geo mirror cut - volume", near(volume(minus), 8, 1e-6), volume(minus))
    local odd = MeshKit.sphere(V(2, 2, 2), "quad", 7)
    local v0 = volume(odd)
    check("geo mirror odd sphere ok", MeshKit.mirror(odd, "x", "+") == nil)
    check("geo mirror odd sphere closed", closed(odd), MeshKit.stats(odd).open_edges)
    check("geo mirror odd sphere volume", near(volume(odd), v0, 0.02), volume(odd))
    local cap = MeshKit.capsule(V(2, 4, 2))
    MeshKit.paintFaces(cap, MeshKit.selectFaces(cap, nil), Color3.new(1, 0, 0))
    check("geo mirror capsule y ok", MeshKit.mirror(cap, "y", "-") == nil)
    check("geo mirror capsule y closed", closed(cap), MeshKit.stats(cap).open_edges)
    check("geo mirror capsule colors", cap.C ~= nil and #(cap.C :: any) == #cap.F)
end

-- 19: a region whose normals cancel (a ring) extrudes along vertex normals
do
    local cyl = MeshKit.cylinder(V(2, 2, 2))
    MeshKit.extrude(cyl, MeshKit.selectFaces(cyl, { side = "sides" }), 0.5)
    local _, hi = MeshKit.bounds(cyl)
    check("geo extrude ring goes out", near(hi.X, 1.5, 1e-3) and near(hi.Y, 1, 1e-6), hi.X .. " " .. hi.Y)
    check("geo extrude ring closed", closed(cyl))
end

-- 20: disconnected selections extrude as separate regions
do
    local box = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    local sel = MeshKit.selectFaces(box, { side = "top" })
    for i in MeshKit.selectFaces(box, { side = "bottom" }) do
        sel[i] = true
    end
    local walls = MeshKit.extrude(box, sel, 1)
    local lo, hi = MeshKit.bounds(box)
    check("geo extrude islands", walls == 8 and near(lo.Y, -2) and near(hi.Y, 2), walls .. " " .. lo.Y .. " " .. hi.Y)
    check("geo extrude islands closed", closed(box))
    check("geo extrude islands volume", near(volume(box), 16, 1e-6), volume(box))
end

-- 21: inset never folds or flips faces (triangles are limited by their inradius)
do
    -- every triangle of both diagonal splits must face `out(center)`
    local function folded(m: any, out: (Vector3) -> Vector3): number
        local bad = 0
        for _, f in m.F do
            local c = MeshKit.faceCenter(m.P, f)
            local dir = out(c)
            if dir.Magnitude > 0 then
                local tris = if #f == 4 then { { 1, 2, 3 }, { 3, 4, 1 }, { 2, 3, 4 }, { 4, 1, 2 } } else { { 1, 2, 3 } }
                for _, t in tris do
                    local a, b, cc = m.P[f[t[1]]], m.P[f[t[2]]], m.P[f[t[3]]]
                    if (b - a):Cross(cc - a):Dot(dir) <= 0 then
                        bad += 1
                    end
                end
            end
        end
        return bad
    end
    local cyl = MeshKit.cylinder(V(2, 2, 2))
    MeshKit.inset(cyl, MeshKit.selectFaces(cyl, { side = "top" }), 0.2)
    local bad = folded(cyl, function(c)
        return if c.Y > 0.99 then V(0, 1, 0) else Vector3.zero
    end)
    check("geo inset cylinder cap", bad == 0, bad)
    check("geo inset cylinder closed", closed(cyl))
    local ico = MeshKit.sphere(V(2, 2, 2), "ico", 0)
    MeshKit.inset(ico, MeshKit.selectFaces(ico, nil), 0.4)
    bad = folded(ico, function(c)
        return c
    end)
    check("geo inset ico", bad == 0, bad)
    local box = MeshKit.box(V(4, 4, 4), V(1, 1, 1))
    MeshKit.inset(box, MeshKit.selectFaces(box, { side = "top" }), 0.5)
    local inner = false -- the inset top face's corner sits the full 0.5 in
    for _, q in box.P do
        inner = inner or (near(q.X, 1.5, 1e-6) and near(q.Y, 2, 1e-6) and near(q.Z, 1.5, 1e-6))
    end
    check("geo inset quad amount kept", inner)
end

-- 24: inverted clay carves, and only vertices that moved are counted
do
    local g = MeshKit.plane(V(8, 0, 8), V(16, 1, 16))
    local n = MeshKit.stroke(g, { brush = "clay", points = { V(0, 0, 0) }, radius = 2, invert = true })
    local lo = MeshKit.bounds(g)
    local below = 0
    for _, p in g.P do
        if p.Y < 0 then
            below += 1
        end
    end
    check("geo clay invert digs", lo.Y < -0.4 and lo.Y >= -0.5 - 1e-6, lo.Y)
    check("geo clay invert count", n == below and n > 0, n .. "/" .. below)
    -- clay over a bump: vertices already above the clay plane stay put and are not counted
    local bump = MeshKit.plane(V(8, 0, 8), V(16, 1, 16))
    MeshKit.stroke(bump, { brush = "draw", points = { V(0, 0, 0) }, radius = 2, amount = 1 })
    local before = table.clone(bump.P)
    local cn = MeshKit.stroke(bump, { brush = "clay", points = { V(0, 1, 0) }, radius = 2, amount = 0 })
    local changed = 0
    for i, p in bump.P do
        if p ~= before[i] then
            changed += 1
        end
    end
    check("geo clay count = changed", cn == changed and changed > 0, cn .. "/" .. changed)
end

-- 25: grab with points drags by the raw point offset (not the projected one)
do
    local sp = MeshKit.sphere(V(4, 4, 4), "quad", 10)
    local n = MeshKit.stroke(sp, { brush = "grab", points = { V(0, 2, 0), V(0, 3, 0) }, radius = 1 })
    local _, hi = MeshKit.bounds(sp)
    check("geo grab points drag", n > 0 and near(hi.Y, 3, 1e-3), hi.Y)
end

-- 27: negative solidify thickness grows outward and stays right side out
do
    local sheet = MeshKit.plane(V(2, 0, 2), V(2, 1, 2))
    check("geo solidify negative ok", MeshKit.solidify(sheet, -0.25) == nil)
    check("geo solidify negative closed", closed(sheet))
    check("geo solidify negative volume", near(volume(sheet), 1, 1e-6), volume(sheet))
    local lo, hi = MeshKit.bounds(sheet)
    check("geo solidify negative grows up", near(lo.Y, 0) and near(hi.Y, 0.25), lo.Y .. " " .. hi.Y)
end

-- 29: quadify never makes concave quads (subdivide stays closed)
do
    local c3 = MeshKit.cylinder(V(2, 2, 2), 3, 1)
    MeshKit.quadify(c3)
    local reflex = 0
    for _, f in c3.F do
        if #f == 4 then
            local n = MeshKit.faceNormal(c3.P, f)
            for k = 1, 4 do
                local p = c3.P[f[k]]
                if (c3.P[f[k % 4 + 1]] - p):Cross(c3.P[f[(k - 2) % 4 + 1]] - p):Dot(n) <= 0 then
                    reflex += 1
                end
            end
        end
    end
    check("geo quadify convex", reflex == 0, reflex)
    MeshKit.subdivide(c3, 1, false)
    MeshKit.clean(c3)
    check("geo quadify subdivide closed", closed(c3), MeshKit.stats(c3).open_edges)
    local tri = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    MeshKit.triangulate(tri)
    check("geo quadify still merges squares", MeshKit.quadify(tri) == 6)
end

-- 32: only a plane may have size.Y = 0
do
    for _, shape in { "box", "sphere", "cylinder", "cone", "torus", "capsule", "wedge" } do
        local m, err = MeshKit.primitive(shape, { size = V(2, 0, 2) })
        check("geo zero height " .. shape, m == nil and err ~= nil, err)
    end
    local plane, perr = MeshKit.primitive("plane", { size = V(2, 0, 2) })
    check("geo zero height plane", plane ~= nil and perr == nil, perr)
end

-- deform / where regressions -------------------------------------------------

-- CFrame mock rotation (used by the where contract tests below)
do
    local r = CFrame.Angles(0, 0, math.pi / 2)
    local q = r * V(1, 0, 0)
    check("mock cframe rotates", near(q.X, 0) and near(q.Y, 1) and near(q.Z, 0), tostring(q.X) .. "," .. tostring(q.Y))
    local cf = CFrame.new(1, 2, 3) * CFrame.fromOrientation(0.3, 1.1, -0.4)
    local p = V(0.5, -2, 4)
    local back = cf:PointToObjectSpace(cf * p)
    check("mock cframe round trip", (back - p).Magnitude < 1e-9, (back - p).Magnitude)
    check("mock cframe vector", (cf:VectorToObjectSpace(cf:VectorToWorldSpace(p)) - p).Magnitude < 1e-9)
    check("mock cframe position", cf.Position == V(1, 2, 3) and cf:PointToWorldSpace(Vector3.zero) == V(1, 2, 3))
end

-- smooth keeps volume without blowing up at factor > 0.7 (Taubin stability)
do
    local function size(m: any): Vector3
        local lo, hi = MeshKit.bounds(m)
        return hi - lo
    end
    local s = MeshKit.sphere(V(4, 4, 4), "quad", 12)
    MeshKit.deform(s, "smooth", { factor = 1, iterations = 30 }, MeshKit.selectVerts(s, nil))
    local sz = size(s)
    check("smooth factor 1 stays bounded", math.abs(sz.X - 4) < 0.2 and math.abs(sz.Y - 4) < 0.2, tostring(sz.X))
    local s8 = MeshKit.sphere(V(4, 4, 4), "quad", 12)
    MeshKit.deform(s8, "smooth", { factor = 0.8, iterations = 30 }, MeshKit.selectVerts(s8, nil))
    check("smooth factor 0.8 stays bounded", math.abs(size(s8).X - 4) < 0.2, size(s8).X)

    local rock = MeshKit.sphere(V(7, 4.5, 6), "quad", 10)
    MeshKit.deform(rock, "noise", { amount = 0.7, scale = 3.5, octaves = 4 }, MeshKit.selectVerts(rock, nil))
    local before = size(rock)
    -- mean distance of a vertex from its neighbors' average
    local function rough(m: any): number
        local nb = MeshKit.neighbors(m)
        local t = 0
        for i, p in m.P do
            local a = Vector3.zero
            for _, j in nb[i] do
                a += m.P[j]
            end
            t += ((a / #nb[i]) - p).Magnitude
        end
        return t / #m.P
    end
    local r0 = rough(rock)
    local r5 = MeshKit.copy(rock)
    MeshKit.deform(r5, "smooth", { factor = 1 }, MeshKit.selectVerts(r5, nil))
    local r10 = MeshKit.copy(rock)
    MeshKit.deform(r10, "smooth", { factor = 1, iterations = 10 }, MeshKit.selectVerts(r10, nil))
    local a5, a10 = size(r5), size(r10)
    check("boulder smooth factor 1 x5 bounded", a5.X < before.X * 1.05 and a5.Y < before.Y * 1.05 and a5.Z < before.Z * 1.05, tostring(a5.X) .. " vs " .. tostring(before.X))
    check("boulder smooth factor 1 x10 bounded", a10.X < before.X * 1.05 and a10.Y < before.Y * 1.05, tostring(a10.X))
    check("smooth factor 1 still smooths", rough(r5) < r0, tostring(rough(r5)) .. " vs " .. tostring(r0))
    local half = MeshKit.copy(rock)
    MeshKit.deform(half, "smooth", { factor = 0.5 }, MeshKit.selectVerts(half, nil))
    check("smooth factor 1 stronger than 0.5", rough(r5) < rough(half), tostring(rough(r5)) .. " vs " .. tostring(rough(half)))
    -- strength grows with factor across the 0.6 lambda cap (no dip just above it)
    for _, it in { 1, 5, 30 } do
        local prev, mono, trace = math.huge, true, ""
        local r: { [number]: number } = {}
        for _, f in { 0.4, 0.5, 0.6, 0.61, 0.7, 0.8, 0.9, 1 } do
            local c = MeshKit.copy(rock)
            MeshKit.deform(c, "smooth", { factor = f, iterations = it }, MeshKit.selectVerts(c, nil))
            r[f] = rough(c)
            trace ..= string.format(" %.2f:%.5f", f, r[f])
            if r[f] > prev then
                mono = false
            end
            prev = r[f]
        end
        check("smooth monotone in factor x" .. it, mono, trace)
        check("smooth factor 0.7 at least 0.6 x" .. it, r[0.7] <= r[0.6], trace)
        check("smooth factor 1 clearly stronger than 0.6 x" .. it, r[1] < r[0.6] * 0.985, trace)
    end
    local plain = MeshKit.copy(rock)
    MeshKit.deform(plain, "smooth", { factor = 1, iterations = 30, keep_volume = false }, MeshKit.selectVerts(plain, nil))
    check("plain smooth factor 1 shrinks", size(plain).X < before.X, size(plain).X)
end

-- where.invert works with every key (sphere, side, sides, normal, random)
do
    local function count(t: any): number
        local n = 0
        for _ in t do
            n += 1
        end
        return n
    end
    -- sel and its inverse split the full set exactly
    local function complement(a: any, b: any, total: number): boolean
        for k in a do
            if b[k] then
                return false
            end
        end
        return count(a) + count(b) == total
    end
    local box = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    check("invert side top", count(MeshKit.selectFaces(box, { side = "top", invert = true })) == 5, count(MeshKit.selectFaces(box, { side = "top", invert = true })))
    check("invert sides", count(MeshKit.selectFaces(box, { side = "sides", invert = true })) == 2, count(MeshKit.selectFaces(box, { side = "sides", invert = true })))
    check("invert normal", count(MeshKit.selectFaces(box, { normal = V(0, 1, 0), invert = true })) == 5)
    check("invert hard sphere", count(MeshKit.selectFaces(box, { sphere = { center = V(0, 1, 0), radius = 0.5 }, invert = true })) == 5)
    check("invert box still works", count(MeshKit.selectFaces(box, { box = { min = V(-2, 0.5, -2), max = V(2, 2, 2) }, invert = true })) == 5)
    check("weightAt invert miss", MeshKit.weightAt({ side = "top", invert = true }, Vector3.zero, V(0, -1, 0)) == 1)
    check("weightAt invert hit", MeshKit.weightAt({ side = "top", invert = true }, Vector3.zero, V(0, 1, 0)) == 0)
    check("weightAt sphere invert far", MeshKit.weightAt({ sphere = { center = Vector3.zero, radius = 1 }, invert = true }, V(5, 0, 0)) == 1)

    local seg = MeshKit.box(V(4, 4, 4), V(4, 4, 4))
    local nv, nf = #seg.P, #seg.F
    for _, spec in { { side = "top" }, { side = "sides" }, { normal = V(1, 0, 0) }, { sphere = { center = V(0, 2, 0), radius = 1.5 } } } do
        local inv = table.clone(spec) :: any
        inv.invert = true
        local name = spec.side or (if spec.normal then "normal" else "sphere")
        local vs, vi = MeshKit.selectVerts(seg, spec), MeshKit.selectVerts(seg, inv)
        check("invert verts complement " .. name, count(vs) > 0 and count(vi) > 0 and complement(vs, vi, nv), count(vs) .. "+" .. count(vi))
        local fs, fi = MeshKit.selectFaces(seg, spec), MeshKit.selectFaces(seg, inv)
        check("invert faces complement " .. name, count(fs) > 0 and count(fi) > 0 and complement(fs, fi, nf), count(fs) .. "+" .. count(fi))
    end

    local ball = MeshKit.sphere(V(4, 4, 4), "quad", 8)
    local rf, ri = MeshKit.selectFaces(ball, { random = 0.3, seed = 5 }), MeshKit.selectFaces(ball, { random = 0.3, seed = 5, invert = true })
    check("invert random faces", count(rf) > 0 and complement(rf, ri, #ball.F), count(rf) .. "+" .. count(ri))
    local rv, rvi = MeshKit.selectVerts(ball, { random = 0.3, seed = 5 }), MeshKit.selectVerts(ball, { random = 0.3, seed = 5, invert = true })
    check("invert random verts", count(rv) > 0 and complement(rv, rvi, #ball.P), count(rv) .. "+" .. count(rvi))
    local tf = MeshKit.selectFaces(ball, { side = "top", random = 0.5, seed = 2 })
    local tfi = MeshKit.selectFaces(ball, { side = "top", random = 0.5, seed = 2, invert = true })
    check("invert side + random", count(tf) > 0 and complement(tf, tfi, #ball.F), count(tf) .. "+" .. count(tfi))
end

-- a negative scale mirrors the mesh and keeps faces pointing out
do
    local box = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    MeshKit.deform(box, "scale", { factor = V(-1, 1, 1) }, MeshKit.selectVerts(box, nil))
    check("mirror scale keeps volume sign", near(volume(box), 8, 1e-6), volume(box))
    check("mirror scale closed", closed(box))
    local wedge = MeshKit.wedge(V(2, 2, 2))
    local wlo = MeshKit.bounds(wedge)
    MeshKit.deform(wedge, "scale", { factor = V(1, 1, -2), about = Vector3.zero }, MeshKit.selectVerts(wedge, nil))
    local _, whi = MeshKit.bounds(wedge)
    check("mirror wedge volume", near(volume(wedge), 8, 1e-6), volume(wedge))
    check("mirror wedge mirrored", near(whi.Z, -wlo.Z * 2, 1e-6), whi.Z)
    local two = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    MeshKit.deform(two, "scale", { factor = V(-1, -1, 1) }, MeshKit.selectVerts(two, nil))
    check("double negative scale no flip", near(volume(two), 8, 1e-6), volume(two))
    local part = MeshKit.box(V(2, 2, 2), V(2, 2, 2))
    local err = MeshKit.deform(part, "scale", { factor = V(-1, 1, 1) }, MeshKit.selectVerts(part, { above = 0.5 }))
    check("mirror partial selection runs", err == nil and #part.F == 24)
end

-- where contract for space = "world" on a rotated origin: axisDir, box.frame, upDir
do
    -- origin: mesh +X points world up, mesh +Y points world -X, then moved
    local frame = CFrame.new(10, 5, -3) * CFrame.Angles(0, 0, math.pi / 2)
    local up = V(0, 1, 0)
    local axisDir = frame:VectorToObjectSpace(up)
    check("contract frame", (axisDir - V(1, 0, 0)).Magnitude < 1e-9, tostring(axisDir.X))
    local seg = MeshKit.box(V(4, 4, 4), V(4, 4, 4))

    -- above (world y > 5.5) = above 0.5 along the mesh axis that points up
    local aboveW = 5.5
    local where = { above = aboveW - frame.Position:Dot(up), axisDir = axisDir }
    local w = MeshKit.selectVerts(seg, where)
    local ok, n = true, 0
    for i, p in seg.P do
        local inside = (frame * p).Y >= aboveW
        if inside ~= (w[i] ~= nil) then
            ok = false
        end
        if inside then
            n += 1
        end
    end
    check("axisDir above matches world", ok and n > 0, n)
    local belowW = MeshKit.selectVerts(seg, { below = aboveW - frame.Position:Dot(up), axisDir = axisDir })
    local okB = true
    for i, p in seg.P do
        if ((frame * p).Y <= aboveW) ~= (belowW[i] ~= nil) then
            okB = false
        end
    end
    check("axisDir below matches world", okB)
    check("no axisDir keeps y", MeshKit.weightAt({ above = 0.5 }, V(0, 1, 0)) == 1 and MeshKit.weightAt({ above = 0.5 }, V(1, 0, 0)) == 0)

    -- box in world space: mesh +X side lands at world y 5..7
    local box = { min = V(7, 6, -6), max = V(13, 8, 0), frame = frame }
    check("box.frame inside", MeshKit.weightAt({ box = box }, V(2, 0, 0)) == 1)
    check("box.frame outside", MeshKit.weightAt({ box = box }, V(0, 2, 0)) == 0)
    check("box.frame blend in studs", near(MeshKit.weightAt({ box = box, blend = 1 }, V(0.5, 0, 0)), 0.5, 1e-6), MeshKit.weightAt({ box = box, blend = 1 }, V(0.5, 0, 0)))
    local wb = MeshKit.selectVerts(seg, { box = box })
    local okBox, nb = true, 0
    for i, p in seg.P do
        local q = frame * p
        local inside = q.X >= 7 and q.X <= 13 and q.Y >= 6 and q.Y <= 8 and q.Z >= -6 and q.Z <= 0
        if inside ~= (wb[i] ~= nil) then
            okBox = false
        end
        if inside then
            nb += 1
        end
    end
    check("box.frame matches world", okBox and nb > 0, nb)
    check("box.frame invert", MeshKit.weightAt({ box = box, invert = true }, V(0, 2, 0)) == 1)
    check("box without frame unchanged", MeshKit.weightAt({ box = { min = V(-1, -1, -1), max = V(1, 1, 1) } }, V(0.5, 0, 0)) == 1)

    -- sides relative to world up: mesh +-X faces are world top/bottom
    local cube = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    local sides = MeshKit.selectFaces(cube, { side = "sides", upDir = axisDir })
    local okS, ns = true, 0
    for fi, f in cube.F do
        local nrm = MeshKit.unit(MeshKit.faceNormal(cube.P, f))
        local wall = math.abs(frame:VectorToWorldSpace(nrm).Y) < 0.5
        if wall ~= (sides[fi] == true) then
            okS = false
        end
        if sides[fi] then
            ns += 1
        end
    end
    check("upDir sides are world walls", okS and ns == 4, ns)
    local okT, nt = true, 0
    for fi in MeshKit.selectFaces(cube, { side = "sides", upDir = axisDir, invert = true }) do
        local nrm = MeshKit.unit(MeshKit.faceNormal(cube.P, cube.F[fi]))
        if math.abs(nrm.X) < 0.99 then
            okT = false
        end
        nt += 1
    end
    check("upDir sides invert = world top and bottom", okT and nt == 2, nt)
end

-- color group regressions (review findings 34, 39, 40, 41, 42)

-- gradient: equal-t stops make a hard band edge and keep their order
do
    local g, b = Color3.new(0, 1, 0), Color3.new(0.5, 0.25, 0)
    local box = MeshKit.box(V(4, 4, 4), V(1, 4, 1))
    MeshKit.gradient(box, MeshKit.selectVerts(box, nil), "y", { { 0, g }, { 0.5, g }, { 0.5, b }, { 1, b } })
    local function same(x: Color3, y: Color3): boolean
        return near(x.R, y.R, 1e-3) and near(x.G, y.G, 1e-3) and near(x.B, y.B, 1e-3)
    end
    local low, high, seen = true, true, 0
    for fi, f in box.F do
        for k, v in f do
            local y, c = box.P[v].Y, (box.C :: any)[fi][k]
            if y < -0.5 then
                low = low and same(c, g)
                seen += 1
            elseif y > 0.5 then
                high = high and same(c, b)
                seen += 1
            end
        end
    end
    check("gradient hard stop below", low and seen > 0)
    check("gradient hard stop above", high)
    local stops = {}
    for i = 1, 8 do
        table.insert(stops, { i // 2 / 4, Color3.new(i / 8, 0, 0) }) -- t = 0 .25 .25 .5 .5 .75 .75 1
    end
    MeshKit.gradient(box, MeshKit.selectVerts(box, nil), "y", stops)
    local order = true
    for i = 1, 8 do
        order = order and near(stops[i][2].R, i / 8)
    end
    check("gradient keeps equal-t stop order", order)
end

-- encode clamps colors outside 0..1, so decode reads them back
do
    local m = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
    local C = MeshKit.ensureColors(m)
    C[1] = table.create(4, Color3.new(1.2, 0.5, 0))
    C[2] = table.create(4, Color3.new(-0.1, 0.5, 0.2))
    C[3] = table.create(4, Color3.fromRGB(300, 0, 0))
    local enc = MeshKit.encode(m)
    local sixDigits = true
    for _, hex in enc.c do
        sixDigits = sixDigits and #hex == 6
    end
    check("encode hex is 6 digits", sixDigits)
    local dec = MeshKit.decode(enc) :: any
    local function is(c: Color3, r: number, g: number, b: number): boolean
        return near(c.R, r, 0.003) and near(c.G, g, 0.003) and near(c.B, b, 0.003)
    end
    check("encode clamps above 1", dec and is(dec.C[1][1], 1, 0.5, 0), dec and dec.C[1][1].R)
    check("encode clamps below 0", dec and is(dec.C[2][1], 0, 0.5, 0.2), dec and dec.C[2][1].R)
    check("encode clamps fromRGB 300", dec and is(dec.C[3][1], 1, 0, 0), dec and dec.C[3][1].G)
end

-- C/UV out of step with F: encode/decode keep the colors that line up
do
    local red = Color3.new(1, 0, 0)
    local function colored(): any
        local m = MeshKit.box(V(2, 2, 2), V(1, 1, 1))
        MeshKit.paintFaces(m, MeshKit.selectFaces(m, nil), red)
        MeshKit.uvProject(m, "box")
        return m
    end
    -- a face appended to F without touching C/UV (run code)
    local m = colored()
    table.insert(m.F, { 1, 2, 3 })
    local enc = MeshKit.encode(m)
    check("encode short C pads", #enc.c == 27 and #enc.uv == 54, #enc.c)
    local dec = MeshKit.decode(enc) :: any
    check("decode keeps colors of short C", dec and dec.C and #dec.C == 7 and dec.C[1][1] == red and dec.C[7][1] == MeshKit.WHITE)
    check("decode keeps UVs of short UV", dec and dec.UV and #dec.UV == 7 and dec.UV[1][1] == m.UV[1][1] and dec.UV[7][1] == MeshKit.UV0)
    -- a face whose corner list is short, and C longer than F
    local m2 = colored()
    m2.C[2] = { red, red, red }
    table.insert(m2.C, { red, red, red })
    local dec2 = MeshKit.decode(MeshKit.encode(m2)) :: any
    check("decode pads a short corner list", dec2 and dec2.C and #dec2.C == 6 and dec2.C[2][3] == red and dec2.C[2][4] == MeshKit.WHITE)
    -- stored data from before the fix: flat lists shorter or longer than the corners
    local enc3 = MeshKit.encode(colored())
    for _ = 1, 4 do
        table.remove(enc3.c)
        table.remove(enc3.uv)
        table.remove(enc3.uv)
    end
    local dec3 = MeshKit.decode(enc3) :: any
    check("decode short stored colors", dec3 and dec3.C and dec3.C[5][4] == red and dec3.C[6][1] == MeshKit.WHITE)
    check("decode short stored uvs", dec3 and dec3.UV and #dec3.UV == 6 and dec3.UV[6][1] == MeshKit.UV0)
    local enc4 = MeshKit.encode(colored())
    table.insert(enc4.c, "00ff00")
    table.insert(enc4.uv, 0.5)
    local dec4 = MeshKit.decode(enc4) :: any
    check("decode long stored lists", dec4 and dec4.C and dec4.UV and #dec4.C == 6 and dec4.C[6][4] == red and #dec4.UV == 6)
end

-- cavity darkens crevices and leaves convex surfaces alone
do
    local grey = Color3.new(0.5, 0.5, 0.5)
    local function shades(m: any): (number, number, number)
        local sum, n, lo, hi = 0, 0, math.huge, -math.huge
        for _, cc in m.C do
            for _, c in cc do
                sum += c.R
                n += 1
                lo, hi = math.min(lo, c.R), math.max(hi, c.R)
            end
        end
        return sum / n, lo, hi
    end
    for _, kind in { "quad", "uv", "ico" } do
        local s = MeshKit.sphere(V(4, 4, 4), kind, if kind == "ico" then 2 else 10)
        MeshKit.ensureColors(s, grey)
        MeshKit.cavity(s, 0.7)
        local avg, lo, hi = shades(s)
        check("cavity keeps a " .. kind .. " sphere", near(avg, 0.5, 0.01) and lo > 0.49 and hi < 0.51, string.format("%.3f %.3f %.3f", avg, lo, hi))
    end
    local box = MeshKit.box(V(2, 2, 2), V(4, 4, 4))
    MeshKit.ensureColors(box, grey)
    MeshKit.cavity(box, 0.7)
    local _, blo, bhi = shades(box)
    check("cavity keeps a box", blo > 0.49 and bhi < 0.51, string.format("%.3f %.3f", blo, bhi))
    local pocket = MeshKit.box(V(3, 2, 3), V(3, 1, 3))
    MeshKit.extrude(pocket, MeshKit.selectFaces(pocket, { side = "top", sphere = { center = V(0, 1, 0), radius = 0.2 } }), -0.5)
    MeshKit.ensureColors(pocket, grey)
    MeshKit.cavity(pocket, 0.7)
    local _, plo, phi = shades(pocket)
    check("cavity darkens a pocket", plo < 0.3 and phi < 0.51, string.format("%.3f %.3f", plo, phi))
end

-- uv sphere/cylinder: a corner on the axis takes its face's u, not 0 or 1
do
    local function poleFaces(m: any): (number, number, number)
        local faces, bad, worst = 0, 0, 0
        for fi, f in m.F do
            local pole, umin, umax = nil, math.huge, -math.huge
            for k, v in f do
                local p = m.P[v]
                if math.abs(p.X) < 1e-6 and math.abs(p.Z) < 1e-6 then
                    pole = k
                else
                    umin, umax = math.min(umin, m.UV[fi][k].X), math.max(umax, m.UV[fi][k].X)
                end
            end
            if pole then
                faces += 1
                local u = m.UV[fi][pole].X
                if u < umin - 1e-9 or u > umax + 1e-9 then
                    bad += 1
                end
                worst = math.max(worst, math.max(umax, u) - math.min(umin, u))
            end
        end
        return faces, bad, worst
    end
    local ico = MeshKit.sphere(V(2, 2, 2), "ico")
    local f1, b1, w1 = poleFaces(ico)
    check("uv ico poles", f1 > 0 and b1 == 0 and w1 < 0.35, string.format("%d %d %.3f", f1, b1, w1))
    local uvs = MeshKit.sphere(V(2, 2, 2), "uv", 8)
    MeshKit.uvProject(uvs, "sphere")
    local f2, b2, w2 = poleFaces(uvs)
    check("uv sphere poles", f2 > 0 and b2 == 0 and w2 < 0.35, string.format("%d %d %.3f", f2, b2, w2))
    local cyl = MeshKit.cylinder(V(2, 2, 2), 16)
    MeshKit.uvProject(cyl, "cylinder")
    local f3, b3, w3 = poleFaces(cyl)
    check("uv cylinder cap centers", f3 > 0 and b3 == 0 and w3 < 0.35, string.format("%d %d %.3f", f3, b3, w3))
end

-- MeshKit.axis takes a direction too (space = "world" hands deformers converted axes)
do
    check("axis vector", (MeshKit.axis(V(0, 2, 0)) :: Vector3) == V(0, 1, 0) and MeshKit.axis(V(0, 0, 0)) == nil)
end

-- World-space deformers: a scale factor along a basis, noise sampled in a frame
do
    -- the mesh is turned 90 degrees about Y, so world X is mesh -Z: a world
    -- stretch along X lengthens the mesh along Z and leaves its X alone
    local box = MeshKit.box(V(2, 2, 2), Vector3.one)
    local basis = CFrame.fromOrientation(0, math.pi / 2, 0)
    MeshKit.deform(box, "scale", { factor = V(3, 1, 1), about = Vector3.zero, basis = basis }, MeshKit.selectVerts(box, nil))
    local lo, hi = MeshKit.bounds(box)
    local ext = hi - lo
    check("scale basis", near(ext.X, 2, 1e-6) and near(ext.Y, 2, 1e-6) and near(ext.Z, 6, 1e-6), tostring(ext))
    local flat = MeshKit.box(V(2, 2, 2), Vector3.one)
    MeshKit.deform(flat, "scale", { factor = V(1, 1, -1), about = Vector3.zero, basis = basis }, MeshKit.selectVerts(flat, nil))
    check("scale basis mirror keeps winding", near(volume(flat), 8, 1e-6), volume(flat))

    -- a vertex displaced in frame F moves like the same world point without one
    local frame = CFrame.new(5, 0, 0)
    local a = MeshKit.box(V(2, 2, 2), Vector3.one)
    local b = MeshKit.box(V(2, 2, 2), Vector3.one)
    for i, p in b.P do
        b.P[i] = p + V(5, 0, 0)
    end
    local o = { amount = 0.3, scale = 1.5, seed = 4, along = "xyz" }
    MeshKit.deform(a, "noise", table.clone(o) :: any, MeshKit.selectVerts(a, nil))
    local fo: any = table.clone(o)
    fo.frame = frame
    local a2 = MeshKit.box(V(2, 2, 2), Vector3.one)
    MeshKit.deform(a2, "noise", fo, MeshKit.selectVerts(a2, nil))
    MeshKit.deform(b, "noise", table.clone(o) :: any, MeshKit.selectVerts(b, nil))
    local same, differs = true, false
    for i, p in a2.P do
        if ((p + V(5, 0, 0)) - b.P[i]).Magnitude > 1e-9 then
            same = false
        end
        if (p - a.P[i]).Magnitude > 1e-6 then
            differs = true
        end
    end
    check("noise frame samples world points", same and differs)

    local c1 = MeshKit.box(V(2, 2, 2), Vector3.one)
    local c2 = MeshKit.box(V(2, 2, 2), Vector3.one)
    for i, p in c2.P do
        c2.P[i] = p + V(5, 0, 0)
    end
    MeshKit.colorNoise(c1, 0.4, 1.5, 2, nil, frame)
    MeshKit.colorNoise(c2, 0.4, 1.5, 2, nil)
    local sameC = true
    for fi, cc in c1.C :: { { Color3 } } do
        for k, c in cc do
            local d = (c2.C :: { { Color3 } })[fi][k]
            if math.abs(c.R - d.R) > 1e-9 or math.abs(c.G - d.G) > 1e-9 then
                sameC = false
            end
        end
    end
    check("color noise frame samples world points", sameC)
end

-- MeshKit.fill colors new color lists and faces added to a colored mesh
do
    local red = Color3.new(1, 0, 0)
    local saved = MeshKit.fill
    MeshKit.fill = red
    local a = MeshKit.box(V(2, 2, 2), Vector3.one)
    MeshKit.ensureColors(a)
    MeshKit.append(a, MeshKit.box(V(1, 1, 1), Vector3.one))
    local nf = #a.F
    MeshKit.addFace(a, { 1, 2, 3 })
    MeshKit.fill = saved
    local allRed = true
    for _, cc in a.C :: { { Color3 } } do
        for _, c in cc do
            if c ~= red then
                allRed = false
            end
        end
    end
    check("fill seeds, pads append and addFace", allRed and #a.F == nf + 1)
    local b = MeshKit.box(V(2, 2, 2), Vector3.one)
    MeshKit.ensureColors(b)
    check("fill restored to white", (b.C :: { { Color3 } })[1][1] == MeshKit.WHITE)
end

-- creature kit -----------------------------------------------------------------
do
    check("smoothstep ends", MeshKit.smoothstep(0, 1, -1) == 0 and MeshKit.smoothstep(0, 1, 2) == 1)
    check("smoothstep middle", near(MeshKit.smoothstep(0, 1, 0.5), 0.5))
    check("smoothstep downward", MeshKit.smoothstep(1, 0, 0) == 1)
    check("smoothstep with equal edges is a step", MeshKit.smoothstep(2, 2, 1) == 0 and MeshKit.smoothstep(2, 2, 3) == 1 and MeshKit.smoothstep(math.huge, math.huge, 5) == 0)

    -- a straight curve: length, even u, frames with the side on +X and up on +Y
    local S, len = MeshKit.curve({ { p = V(0, 1, 0), w = 0.4 }, { p = V(0, 1, 10), w = 0.2, h = 0.1 } }, 0.5)
    check("curve length", near(len, 10, 1e-6), len)
    check("curve ends", S[1].p == V(0, 1, 0) and S[#S].p == V(0, 1, 10) and S[1].u == 0 and S[#S].u == 1)
    check("curve widths", near(S[1].w, 0.4) and near(S[#S].w, 0.2) and near(S[1].h, 0.4) and near(S[#S].h, 0.1))
    check("curveAt middle", (MeshKit.curveAt(S, 0.5) - V(0, 1, 5)).Magnitude < 1e-6)
    MeshKit.frames(S)
    check("frames straight", (S[3].x - V(1, 0, 0)).Magnitude < 1e-6 and (S[3].n - V(0, 1, 0)).Magnitude < 1e-6)
    check("bow middle", (MeshKit.bow(V(0, 0, 0), V(2, 0, 0), V(0, 1, 0))(0.5) - V(1, 1, 0)).Magnitude < 1e-9)

    -- a spine that drops, then curls on the ground: carried frames roll, lockUp doesn't
    local spine = {
        { p = V(0, 15, -10), w = 1 }, { p = V(0, 12, -8), w = 1 }, { p = V(0, 8, -5), w = 2 },
        { p = V(0, 7, 2), w = 2 }, { p = V(0, 4, 8), w = 1 }, { p = V(2, 1, 13), w = 0.6 },
        { p = V(7, 0.4, 16), w = 0.4 }, { p = V(11, 0.3, 13), w = 0.1 },
    }
    local function worstRoll(lock: boolean): number
        local T = MeshKit.curve(spine, 0.4)
        MeshKit.frames(T, nil, lock)
        local worst = 0
        for _, smp in T do
            local level = V(0, 1, 0) - smp.t * smp.t.Y
            if level.Magnitude > 0.2 then
                worst = math.max(worst, math.deg(math.acos(math.clamp(smp.n:Dot(level.Unit), -1, 1))))
            end
        end
        return worst
    end
    local carried, locked = worstRoll(false), worstRoll(true)
    check("carried frames roll on a 3D curve", carried > 10, carried)
    check("lockUp keeps the top up", locked < 1, locked)

    -- tube: closed with a flat start and a pointed end, faces out, colors by section angle
    local red, blue = Color3.new(1, 0, 0), Color3.new(0, 0, 1)
    local t = MeshKit.new(55)
    MeshKit.tube(t, { { p = V(0, 1, 1), w = 0.5 }, { p = V(0, 1, 5), w = 0.5 } }, {
        sides = 8, step = 0.5, startCap = "flat", endCap = "point",
        color = function(_, _, s: number): Color3
            return if s > 0.5 then red else blue
        end,
    })
    check("tube closed", closed(t))
    local tv = volume(t)
    check("tube faces out", tv > 2.5 and tv < 3.3, tv)
    local topRed = false
    for fi, f in t.F do
        for k, v in f do
            if t.P[v].Y > 1.45 and (t.C :: { { Color3 } })[fi][k] == red then
                topRed = true
            end
        end
    end
    check("tube colors by section angle", topRed)
    local tipped = false
    for _, p in t.P do
        if near(p.Z, 5.6, 1e-6) then
            tipped = true
        end
    end
    check("tube pointed tip", tipped)
    local open = MeshKit.new()
    MeshKit.tube(open, { { p = V(0, 0, 0), w = 1 }, { p = V(3, 0, 0), w = 1 } }, { sides = 6, color = red })
    check("tube without caps is open at both ends", MeshKit.stats(open).open_edges == 12, MeshKit.stats(open).open_edges)
    check("tube constant color", (open.C :: { { Color3 } })[1][1] == red)

    -- blob: an ellipsoid facing out, colored by normal; nil color = MeshKit.fill
    local b = MeshKit.new()
    MeshKit.blob(b, V(0, 2, 0), V(2, 1, 3), 8, function(_, n: Vector3): Color3
        return if n.Y > 0.9 then red else blue
    end)
    check("blob closed", closed(b))
    local bv = volume(b)
    check("blob volume", bv > 0.9 * math.pi and bv < 1.05 * math.pi, bv)
    local highest, highestRed = -math.huge, false
    for fi, f in b.F do
        for k, v in f do
            if b.P[v].Y > highest then
                highest = b.P[v].Y
                highestRed = (b.C :: { { Color3 } })[fi][k] == red
            end
        end
    end
    check("blob colors by normal", highestRed and near(highest, 2.5, 1e-6), highest)
    local plain = MeshKit.new()
    MeshKit.blob(plain, CFrame.new(1, 1, 1), V(1, 1, 1), 4)
    check("blob default color is fill", (plain.C :: { { Color3 } })[1][1] == MeshKit.fill)

    -- spike: a cone from base to tip, facing out, base color to tip color
    local sp = MeshKit.new()
    MeshKit.spike(sp, V(0, 0, 0), V(3, 4, 0), 0.5, 8, blue, red)
    local sv = volume(sp)
    check("spike faces out", sv > 0.8 and sv < 1.4, sv)
    local tipColor = nil
    for fi, f in sp.F do
        for k, v in f do
            if (sp.P[v] - V(3, 4, 0)).Magnitude < 1e-6 then
                tipColor = (sp.C :: { { Color3 } })[fi][k]
            end
        end
    end
    check("spike tip at b in the tip color", tipColor == red)

    -- membrane: a fan from a point, two sheets facing opposite ways; toward picks the front
    local mem = MeshKit.new()
    local toward = V(0, 0, 1)
    MeshKit.membrane(mem, MeshKit.bow(V(0, 0, 0), V(0, 4, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(4, 4, 0), V(0, 0, 0)), V(0, 0, 0), MeshKit.bow(V(0, 4, 0), V(4, 4, 0), V(0, -0.5, 0)), {
        ns = 4, nu = 6, sag = 0.3, toward = toward,
        color = function(_, _, back: boolean): Color3
            return if back then blue else red
        end,
    })
    check("membrane faces", #mem.F == 2 * 4 * 6, #mem.F)
    local front, backSide = V(0, 0, 0), V(0, 0, 0)
    for fi, f in mem.F do
        local nrm = MeshKit.faceNormal(mem.P, f)
        if (mem.C :: { { Color3 } })[fi][1] == red then
            front += nrm
        else
            backSide += nrm
        end
    end
    check("membrane front faces toward", front:Dot(toward) > 0 and backSide:Dot(toward) < 0)
    local fanTris = 0
    for _, f in mem.F do
        if #f == 3 then
            fanTris += 1
        end
    end
    check("membrane fan corner collapses to triangles", fanTris == 2 * 4, fanTris)
    local single = MeshKit.new()
    MeshKit.membrane(single, MeshKit.bow(V(0, 0, 0), V(0, 1, 0), V(0, 0, 0)), MeshKit.bow(V(1, 0, 0), V(1, 1, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(1, 0, 0), V(0, 0, 0)), MeshKit.bow(V(0, 1, 0), V(1, 1, 0), V(0, 0, 0)), { ns = 2, nu = 2, thickness = 0, toward = V(0, 0, -1) })
    local singleNormal = V(0, 0, 0)
    for _, f in single.F do
        singleNormal += MeshKit.faceNormal(single.P, f)
    end
    check("membrane single sheet", #single.F == 4 and singleNormal:Dot(V(0, 0, -1)) > 0, #single.F)

    -- pose and transform: rigid move about a pivot, only the given range
    local xf = MeshKit.pose(V(1, 0, 0), V(0, 5, 0), CFrame.fromOrientation(0, math.rad(90), 0), 2)
    check("pose pivot to target", (xf(V(1, 0, 0)) - V(0, 5, 0)).Magnitude < 1e-9)
    check("pose turns and scales", (xf(V(2, 0, 0)) - V(0, 5, -2)).Magnitude < 1e-6, xf(V(2, 0, 0)))
    local pm = { P = { V(1, 0, 0), V(2, 0, 0), V(3, 0, 0) }, F = {}, smooth = 30 }
    MeshKit.transform(pm, function(p: Vector3): Vector3
        return p + V(0, 1, 0)
    end, 2)
    check("transform range", pm.P[1] == V(1, 0, 0) and pm.P[2] == V(2, 1, 0) and pm.P[3] == V(3, 1, 0))

    -- mirrorFaces: a closed right-side piece mirrored across x = 0 stays closed and faces out
    local mm = MeshKit.new()
    MeshKit.blob(mm, V(2, 1, 0), V(1, 1, 2), 6, red)
    local nf, oneSide = #mm.F, volume(mm)
    MeshKit.mirrorFaces(mm, 1)
    check("mirror doubles the faces", #mm.F == 2 * nf, #mm.F)
    check("mirror stays closed", closed(mm))
    local mv = volume(mm)
    check("mirror faces out", oneSide > 0 and near(mv, 2 * oneSide, 1e-6), mv)
    local mirrored = true
    for i = nf + 1, #mm.F do
        if (mm.C :: { { Color3 } })[i][1] ~= red then
            mirrored = false
        end
        if MeshKit.faceCenter(mm.P, mm.F[i]).X > 0 then
            mirrored = false
        end
    end
    check("mirror copies colors to the left side", mirrored)

    -- review regressions ---------------------------------------------------------

    -- a tube that bends in the plane (+X, then +Z) faces out, and so does its mirror
    local bent = MeshKit.new()
    MeshKit.tube(bent, { { p = V(1, 1, 0), w = 0.4 }, { p = V(4, 1, 0), w = 0.4 }, { p = V(4, 1, 3), w = 0.4 } }, {
        sides = 8, step = 0.4, startCap = "flat", endCap = "flat", color = red,
    })
    local bentVol, bentFaces = volume(bent), #bent.F
    check("bent tube closed", closed(bent))
    check("bent tube faces out", bentVol > 0, bentVol)
    MeshKit.mirrorFaces(bent, 1)
    check("bent tube mirror faces out", near(volume(bent), 2 * bentVol, 1e-6) and #bent.F == 2 * bentFaces, volume(bent))

    -- curveAt between samples
    check("curveAt between samples", (MeshKit.curveAt(S, 0.47) - V(0, 1, 4.7)).Magnitude < 1e-6, MeshKit.curveAt(S, 0.47))

    -- a pointed start cap, in the tip color
    local sc = MeshKit.new()
    MeshKit.tube(sc, { { p = V(0, 1, 1), w = 0.5 }, { p = V(0, 1, 4), w = 0.5 } }, {
        sides = 8, step = 0.5, startCap = "point", endCap = "flat", color = blue, tipColor = red,
    })
    local startTip = nil
    for fi, f in sc.F do
        for k, v in f do
            if (sc.P[v] - V(0, 1, 0.4)).Magnitude < 1e-6 then
                startTip = (sc.C :: { { Color3 } })[fi][k]
            end
        end
    end
    check("tube pointed start cap", closed(sc) and volume(sc) > 0 and startTip == red, startTip)

    -- nil colors take MeshKit.fill in every builder
    local saved = MeshKit.fill
    local fill = Color3.new(0.2, 0.4, 0.6)
    MeshKit.fill = fill
    local nm = MeshKit.new()
    MeshKit.blob(nm, V(0, 1, 0), V(1, 1, 1), 4)
    MeshKit.tube(nm, { { p = V(0, 1, 0) }, { p = V(0, 1, 2) } }, { sides = 4, startCap = "point", endCap = "point" })
    MeshKit.spike(nm, V(0, 0, 0), V(0, 1, 0), 0.2)
    MeshKit.membrane(nm, V(0, 0, 0), MeshKit.bow(V(1, 0, 0), V(1, 1, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(1, 0, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(1, 1, 0), V(0, 0, 0)), { ns = 2, nu = 2 })
    local allFill = #nm.F > 0
    for _, cs in nm.C :: { { Color3 } } do
        for _, c in cs do
            if c ~= fill then
                allFill = false
            end
        end
    end
    check("nil colors are MeshKit.fill (blob, tube, spike, membrane)", allFill)
    MeshKit.fill = saved

    -- a color function that returns nothing is an error that says so
    local okNil, errNil = pcall(MeshKit.tube, MeshKit.new(), { { p = V(0, 0, 0) }, { p = V(0, 0, 1) } }, {
        color = function(): any
            return nil
        end,
    })
    check("a nil kit color raises", not okNil and string.find(tostring(errNil), "must be a Color3", 1, true) ~= nil, errNil)
    local okNan, errNan = pcall(MeshKit.blob, MeshKit.new(), V(0, 0, 0), V(1, 1, 1), 3, function(): Color3
        return Color3.new(0 / 0, 0, 0)
    end)
    check("a NaN kit color raises", not okNan and string.find(tostring(errNan), "NaN", 1, true) ~= nil, errNan)

    -- blob normals are in the part's space on a turned blob
    local rb = MeshKit.new()
    MeshKit.blob(rb, CFrame.new(0, 2, 0) * CFrame.fromOrientation(0, 0, math.rad(90)), V(4, 1, 1), 8, function(_, n: Vector3): Color3
        return if n.Y > 0.9 then red else blue
    end)
    local rTop, rTopRed = -math.huge, false
    for fi, f in rb.F do
        for k, v in f do
            if rb.P[v].Y > rTop then
                rTop = rb.P[v].Y
                rTopRed = (rb.C :: { { Color3 } })[fi][k] == red
            end
        end
    end
    check("blob normals turn with the blob", near(rTop, 4, 1e-6) and rTopRed, rTop)

    -- membrane between four sampled curves: the patch spans them
    local cm = MeshKit.new()
    local cL = MeshKit.curve({ { p = V(0, 0, 0) }, { p = V(0, 4, 0) } })
    local cR = MeshKit.curve({ { p = V(4, 0, 0) }, { p = V(4, 4, 0) } })
    local cB = MeshKit.curve({ { p = V(0, 0, 0) }, { p = V(4, 0, 0) } })
    local cT = MeshKit.curve({ { p = V(0, 4, 0) }, { p = V(4, 4, 0) } })
    MeshKit.membrane(cm, cL, cR, cB, cT, { ns = 4, nu = 4, thickness = 0 })
    local cmn, cmx = V(math.huge, math.huge, math.huge), V(-math.huge, -math.huge, -math.huge)
    for _, p in cm.P do
        cmn, cmx = cmn:Min(p), cmx:Max(p)
    end
    check("membrane from curves spans them", #cm.F == 16 and (cmn - V(0, 0, 0)).Magnitude < 1e-6 and (cmx - V(4, 4, 0)).Magnitude < 1e-6, #cm.F)

    -- sag billows toward `toward`, and the front faces that way
    local bm = MeshKit.new()
    MeshKit.membrane(bm, cL, cR, cB, cT, { ns = 4, nu = 4, thickness = 0, sag = 0.5, toward = V(0, 0, -1) })
    local lowZ, bmFront = math.huge, true
    for _, p in bm.P do
        lowZ = math.min(lowZ, p.Z)
    end
    for _, f in bm.F do
        if MeshKit.faceNormal(bm.P, f):Dot(V(0, 0, -1)) <= 0 then
            bmFront = false
        end
    end
    check("membrane billows toward", near(lowZ, -0.5, 1e-6) and bmFront, lowZ)

    -- a lens (both side boundaries are points) still finds its normal
    local function lens(toward: Vector3?): Vector3
        local lm = MeshKit.new()
        MeshKit.membrane(lm, V(0, 0, 0), V(4, 0, 0), MeshKit.bow(V(0, 0, 0), V(4, 0, 0), V(0, -1, 0)), MeshKit.bow(V(0, 0, 0), V(4, 0, 0), V(0, 1, 0)), { ns = 4, nu = 4, thickness = 0, toward = toward })
        local sum = V(0, 0, 0)
        for _, f in lm.F do
            sum += MeshKit.faceNormal(lm.P, f)
        end
        return sum
    end
    check("membrane lens faces +Z by default", lens().Z > 0, lens())
    check("membrane lens faces toward", lens(V(0, 0, -1)).Z < 0, lens(V(0, 0, -1)))
    -- a level lens (normal on Y, not on the fallback Z) billows and faces up
    local hl = MeshKit.new()
    MeshKit.membrane(hl, V(0, 0, 0), V(4, 0, 0), MeshKit.bow(V(0, 0, 0), V(4, 0, 0), V(0, 0, -1)), MeshKit.bow(V(0, 0, 0), V(4, 0, 0), V(0, 0, 1)), { ns = 4, nu = 4, thickness = 0, sag = 0.3, toward = V(0, 1, 0) })
    local hlTop, hlUp = -math.huge, true
    for _, p in hl.P do
        hlTop = math.max(hlTop, p.Y)
    end
    for _, f in hl.F do
        if MeshKit.faceNormal(hl.P, f).Y <= 0 then
            hlUp = false
        end
    end
    check("membrane level lens billows and faces toward", near(hlTop, 0.3, 1e-6) and hlUp, hlTop)

    -- one row of cells fanning from a point faces toward, every face
    local fm = MeshKit.new()
    MeshKit.membrane(fm, V(0, 0, 0), MeshKit.bow(V(4, 0, 0), V(4, 4, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(4, 0, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(4, 4, 0), V(0, 0, 0)), { ns = 4, nu = 1, thickness = 0, toward = V(0, 0, 1) })
    local fanOk = #fm.F == 4
    for _, f in fm.F do
        if MeshKit.faceNormal(fm.P, f).Z <= 0 then
            fanOk = false
        end
    end
    check("membrane nu = 1 fan faces toward", fanOk, #fm.F)

    -- boundaries that don't meet at the corners (bottom listed right to left) raise
    local okMiss, errMiss = pcall(MeshKit.membrane, MeshKit.new(), cL, cR, MeshKit.curve({ { p = V(4, 0, 0) }, { p = V(0, 0, 0) } }), cT, {})
    check("membrane corner mismatch raises", not okMiss and string.find(tostring(errMiss), "don't meet at the corners", 1, true) ~= nil, errMiss)
    local okBad, errBad = pcall(MeshKit.membrane, MeshKit.new(), cL, cR, cB, "top", {})
    check("membrane bad boundary raises", not okBad and string.find(tostring(errBad), "top must be", 1, true) ~= nil, errBad)

    -- mirrorFaces copies UVs with the corners they belong to
    local um = MeshKit.new()
    table.insert(um.P, V(1, 0, 0))
    table.insert(um.P, V(2, 0, 0))
    table.insert(um.P, V(1, 1, 0))
    local uvs = { Vector2.new(0, 0), Vector2.new(1, 0), Vector2.new(0, 1) }
    MeshKit.addFace(um, { 1, 2, 3 }, uvs, { red, red, red })
    MeshKit.mirrorFaces(um, 1)
    local uvOk = um.UV ~= nil and #um.F == 2
    if uvOk then
        for k, v in um.F[2] do
            local p = um.P[v]
            local want: Vector2? = nil
            for q, ov in um.F[1] do
                if (um.P[ov] - V(-p.X, p.Y, p.Z)).Magnitude < 1e-9 then
                    want = uvs[q]
                end
            end
            local got = (um.UV :: { { Vector2 } })[2][k]
            if want == nil or got.X ~= want.X or got.Y ~= want.Y then
                uvOk = false
            end
        end
    end
    check("mirror copies UVs", uvOk)

    -- review round 2 -------------------------------------------------------------

    -- a tube that bends tightly in 3D faces out (its winding comes from its frames)
    local tight = MeshKit.new()
    MeshKit.tube(tight, { { p = V(0, 0, 3), w = 0.64 }, { p = V(1, 2, 1), w = 0.33 }, { p = V(2, 3, -2), w = 0.29 }, { p = V(-1, 3, 1), w = 0.35 }, { p = V(-3, 3, 0), w = 0.6 } }, {
        sides = 8, step = 0.4, startCap = "flat", endCap = "flat", color = red,
    })
    check("tight 3D-bend tube closed and faces out", closed(tight) and volume(tight) > 0, volume(tight))

    -- lockUp: neighboring sides never turn more than 60 degrees (a flip pinches the tube)
    local function lockFrames(knots: { any }): ({ any }, number)
        local LS = MeshKit.curve(knots, 0.25)
        MeshKit.frames(LS, nil, true)
        local worst = 1
        for i = 2, #LS do
            worst = math.min(worst, LS[i].x:Dot(LS[i - 1].x))
        end
        return LS, worst
    end
    local curl, curlDot = lockFrames({ { p = V(0, 1, -4) }, { p = V(0, 1, 0) }, { p = V(0, 2.5, 2) }, { p = V(0, 4.5, 2.2) }, { p = V(0, 5.3, 1) }, { p = V(0, 5, -0.5) } })
    check("lockUp tail curled up and over doesn't pinch", curlDot > 0.5, curlDot)
    check("lockUp curled tail starts top up", curl[1].n.Y > 0.99, curl[1].n)
    local neck, neckDot = lockFrames({ { p = V(0, 0, 0) }, { p = V(0, 2, 0) }, { p = V(0, 4, -2) }, { p = V(0, 4.5, -5) } })
    check("lockUp upright start doesn't flip", neckDot > 0.5, neckDot)
    check("lockUp upright start ends top up", neck[#neck].n.Y > 0.9, neck[#neck].n)
    -- a short rise into a long reach: the curve first overshoots backward
    local reach = lockFrames({ { p = V(0, 0, 0) }, { p = V(0, 1, 0) }, { p = V(0, 1.5, -2) }, { p = V(0, 1.7, -6) } })
    local reachDown = 0
    for _, smp in reach do
        if math.abs(smp.t.Y) < 0.7 and smp.n.Y <= 0 then
            reachDown += 1
        end
    end
    check("lockUp upright start past an overshoot keeps the top up", reachDown == 0 and reach[#reach].n.Y > 0.9, reachDown)
    local turn, turnDot = lockFrames({ { p = V(0, 1, 0) }, { p = V(0, 1, 3) }, { p = V(0, 3, 4) }, { p = V(0, 5, 4) }, { p = V(2, 6, 4) }, { p = V(5, 6, 4) } })
    check("lockUp rise then sideways turn rolls a bit at a time", turnDot > 0.5, turnDot)
    check("lockUp rise then sideways turn ends top up", turn[#turn].n.Y > 0.9, turn[#turn].n)

    -- fans from a bottom point (nu = 1) and from a left point (ns = 1) face toward
    local function allToward(build: (any) -> (), dir: Vector3): (boolean, number)
        local fm2 = MeshKit.new()
        build(fm2)
        local ok = #fm2.F > 0
        for _, f in fm2.F do
            if MeshKit.faceNormal(fm2.P, f):Dot(dir) <= 0 then
                ok = false
            end
        end
        return ok, #fm2.F
    end
    check("membrane fan from a bottom point faces toward", allToward(function(mm2)
        MeshKit.membrane(mm2, MeshKit.bow(V(0, 0, 0), V(-2, 4, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(2, 4, 0), V(0, 0, 0)), V(0, 0, 0), MeshKit.bow(V(-2, 4, 0), V(2, 4, 0), V(0, 0, 0)), { ns = 4, nu = 1, thickness = 0, toward = V(0, 0, -1) })
    end, V(0, 0, -1)))
    check("membrane fan from a left point faces toward", allToward(function(mm2)
        MeshKit.membrane(mm2, V(0, 0, 0), MeshKit.bow(V(4, 0, 0), V(4, 4, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(4, 0, 0), V(0, 0, 0)), MeshKit.bow(V(0, 0, 0), V(4, 4, 0), V(0, 0, 0)), { ns = 1, nu = 4, thickness = 0, toward = V(0, 0, -1) })
    end, V(0, 0, -1)))

    -- a lens whose tips nearly meet (or are some way apart) billows off its
    -- plane, not along it: the sag moves the middle 0.5 toward +Z
    for _, gap in { 0.02, 0.51, 1 } do
        local tipA, tipB = V(4, 0, 0), V(4, 0, gap)
        local function lensMesh(sag: number): any
            local lm = MeshKit.new()
            MeshKit.membrane(lm, MeshKit.bow(V(0, 0, 0), tipA, V(0, 1, 0)), MeshKit.bow(V(0, 0, 0), tipB, V(0, -1, 0)), V(0, 0, 0), MeshKit.bow(tipA, tipB, V(0, 0, 0)), { ns = 4, nu = 4, thickness = 0, sag = sag, toward = V(0, 0, 1) })
            return lm
        end
        local flat, billowed = lensMesh(0), lensMesh(0.5)
        local most = V(0, 0, 0)
        for i, p in billowed.P do
            local d = p - flat.P[i]
            if d.Magnitude > most.Magnitude then
                most = d
            end
        end
        check(`membrane lens with tips {gap} apart billows toward`, #flat.P == #billowed.P and most.Z > 0.45, most)
    end

    -- a short side listed the wrong way round raises; listed right, it doesn't
    local finBottom = MeshKit.curve({ { p = V(0, 0, 0) }, { p = V(4, 0, 0) } })
    local finRight, finTop = MeshKit.bow(V(4, 0, 0), V(4, 0.4, 0), V(0, 0, 0)), MeshKit.bow(V(0, 1, 0), V(4, 0.4, 0), V(0, 0, 0))
    local okFin, errFin = pcall(MeshKit.membrane, MeshKit.new(), MeshKit.bow(V(0, 1, 0), V(0, 0, 0), V(0, 0, 0)), finRight, finBottom, finTop, {})
    check("membrane reversed short side raises", not okFin and string.find(tostring(errFin), "don't meet at the corners", 1, true) ~= nil, errFin)
    local okFin2, errFin2 = pcall(MeshKit.membrane, MeshKit.new(), MeshKit.bow(V(0, 0, 0), V(0, 1, 0), V(0, 0, 0)), finRight, finBottom, finTop, {})
    check("membrane short side listed right", okFin2, errFin2)

    -- a slice of samples as a boundary runs 0..1 over its own length
    local long = MeshKit.curve({ { p = V(0, 0, 0) }, { p = V(0, 8, 0) } }, 0.5)
    local halfLen = table.move(long, 1, 9, 1, {})
    local sm = MeshKit.new()
    MeshKit.membrane(sm, halfLen, MeshKit.curve({ { p = V(4, 0, 0) }, { p = V(4, 4, 0) } }), finBottom, MeshKit.curve({ { p = V(0, 4, 0) }, { p = V(4, 4, 0) } }), { ns = 4, nu = 4, thickness = 0 })
    local quarter = false
    for _, p in sm.P do
        if (p - V(0, 1, 0)).Magnitude < 1e-6 then
            quarter = true
        end
    end
    check("membrane slice boundary spans its own length", near(halfLen[9].u, 0.5, 1e-9) and quarter, halfLen[9].u)

    -- a sample list turned around (bottom to top, u falling) works as a boundary
    local down = MeshKit.curve({ { p = V(0, 4, 0) }, { p = V(0, 0, 0) } }, 0.5)
    local up = table.create(#down)
    for i = #down, 1, -1 do
        table.insert(up, down[i])
    end
    local rm = MeshKit.new()
    local okRev, errRev = pcall(MeshKit.membrane, rm, up, cR, cB, cT, { ns = 4, nu = 4, thickness = 0 })
    local revQuarter = false
    for _, p in rm.P do
        if (p - V(0, 1, 0)).Magnitude < 1e-6 then
            revQuarter = true
        end
    end
    check("membrane boundary from a reversed sample list", okRev and revQuarter, errRev)

    -- knots straight from a tube's knot list raise an error that says what to do
    local okKnots, errKnots = pcall(MeshKit.membrane, MeshKit.new(), { { p = V(0, 0, 0) }, { p = V(0, 4, 0) } }, cR, cB, cT, {})
    check("membrane knot list raises", not okKnots and string.find(tostring(errKnots), "list of knots", 1, true) ~= nil, errKnots)

    -- tipColor: a function of the end sample; a flat end keeps the tube's color
    local function colorAt(mesh: any, at: Vector3): Color3?
        for fi, f in mesh.F do
            for k, v in f do
                if (mesh.P[v] - at).Magnitude < 1e-6 then
                    return (mesh.C :: { { Color3 } })[fi][k]
                end
            end
        end
        return nil
    end
    local ft = MeshKit.new()
    MeshKit.tube(ft, { { p = V(0, 1, 0), w = 0.5 }, { p = V(0, 1, 3), w = 0.5 } }, {
        sides = 6, endCap = "point", color = blue,
        tipColor = function(smp: any): Color3
            return if smp.u == 1 then red else blue
        end,
    })
    check("tube tipColor function", colorAt(ft, V(0, 1, 3.6)) == red, colorAt(ft, V(0, 1, 3.6)))
    local fc = MeshKit.new()
    MeshKit.tube(fc, { { p = V(0, 1, 0), w = 0.5 }, { p = V(0, 1, 3), w = 0.5 } }, { sides = 6, startCap = "point", endCap = "flat", color = blue, tipColor = red })
    check("tube flat end cap keeps the tube color", colorAt(fc, V(0, 1, 3)) == blue and colorAt(fc, V(0, 1, -0.6)) == red, colorAt(fc, V(0, 1, 3)))

    -- spike: a nil tip color is the base color
    local bs = MeshKit.new()
    MeshKit.spike(bs, V(0, 0, 0), V(0, 2, 0), 0.3, 6, blue)
    check("spike nil tip color is the base color", colorAt(bs, V(0, 2, 0)) == blue, colorAt(bs, V(0, 2, 0)))
end

print(string.format("mesh kit: %d passed, %d failed", passed, failed))
for _, f in failures do
    print("  FAIL " .. f)
end
-- Under plain Luau a failure fails the run; inside Studio the result is returned.
if failed > 0 and typeof(game) ~= "Instance" then
    error(string.format("%d mesh kit test(s) failed", failed))
end
return { passed = passed, failed = failed, failures = failures }
