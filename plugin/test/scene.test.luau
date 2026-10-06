local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or ""))
    end
end
local function near(a, b, tol) return math.abs(a - b) < (tol or 1e-3) end
local function same(a, b)
    if type(a) ~= type(b) then return false end
    if type(a) ~= "table" then return a == b end
    for k, v in pairs(a) do if not same(v, b[k]) then return false end end
    for k in pairs(b) do if a[k] == nil then return false end end
    return true
end
-- A box at `pos` of `size`, turned by `rot` degrees (CFrame.Angles order).
local function box(pos, size, rot)
    local cf = CFrame.new(pos[1], pos[2], pos[3])
    if rot then cf = cf * CFrame.Angles(math.rad(rot[1]), math.rad(rot[2]), math.rad(rot[3])) end
    return lintBox(cf, Vector3.new(size[1], size[2], size[3]))
end

-- thresholds the docs quote
check("budget numbers", LINT.SMALL_PARTS == 5000 and LINT.LARGE_PARTS == 20000 and LINT.SHADOW_STACK == 4)
check("hover range", LINT.TOUCH == 0.05 and LINT.HOVER_MAX == 0.5)
check("one plane within 0.05", LINT.PLANE_EPS == 0.05)

-- lintBox
local b = box({ 0, 0, 0 }, { 4, 2, 2 })
check("box aabb straight", near(b.mn.X, -2) and near(b.mx.Y, 1) and near(b.mx.Z, 1) and near(b.h[1], 2))
local r = box({ 0, 0, 0 }, { 4, 2, 2 }, { 0, 45, 0 })
check("box aabb turned 45", near(r.mx.X, 3 * math.sqrt(2) / 2) and near(r.mx.Z, 3 * math.sqrt(2) / 2) and near(r.mx.Y, 1), r.mx.X)
check("box axes turned 45", near(r.ax[1].X, math.sqrt(2) / 2) and near(r.ax[1].Z, -math.sqrt(2) / 2), r.ax[1].Z)

-- lintPairs: three cubes on a 600-stud plate (a "big" box paired directly)
local plate = {
    box({ 0, 0, 0 }, { 2, 2, 2 }), -- 1
    box({ 2, 0, 0 }, { 2, 2, 2 }), -- 2: face to face with 1
    box({ 10, 0, 0 }, { 2, 2, 2 }), -- 3: far from both
    box({ 0, -1.5, 0 }, { 600, 1, 600 }), -- 4: the plate, top at y = -1
}
check("pairs touching and plate", same(lintPairs(plate, 0.05), { { 1, 2 }, { 1, 4 }, { 2, 4 }, { 3, 4 } }), #lintPairs(plate, 0.05))
check("pairs within eps", #lintPairs({ box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 2.04, 0, 0 }, { 2, 2, 2 }) }, 0.05) == 1)
check("no pair past eps", #lintPairs({ box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 2.06, 0, 0 }, { 2, 2, 2 }) }, 0.05) == 0)
check("pairs across cell borders", #lintPairs({ box({ 7.5, 0, 0 }, { 1, 1, 1 }), box({ 8.5, 0, 0 }, { 1, 1, 1 }) }, 0.05) == 1)
-- the left box reaches the next cell only by its eps growth (exact binary values)
check("eps reaches the next cell", #lintPairs({ box({ 7.5, 0.5, 0.5 }, { 1, 1, 1 }), box({ 8.5625, 0.5, 0.5 }, { 1, 1, 1 }) }, 0.0625) == 1)
check("pairs negative cells", #lintPairs({ box({ -8.5, -0.5, -8.5 }, { 1, 1, 1 }), box({ -7.5, -0.5, -8.5 }, { 1, 1, 1 }) }, 0.05) == 1)
check("two big boxes pair once", same(lintPairs({ box({ 0, 0, 0 }, { 600, 1, 600 }), box({ 0, 1, 0 }, { 600, 1, 600 }) }, 0.05), { { 1, 2 } }))
-- every pair whose boxes come within eps, by brute force
local function brutePairs(boxes, eps)
    local out = {}
    for i = 1, #boxes do
        for j = i + 1, #boxes do
            local a, c = boxes[i], boxes[j]
            if a.mn.X - eps <= c.mx.X and c.mn.X - eps <= a.mx.X and a.mn.Y - eps <= c.mx.Y and c.mn.Y - eps <= a.mx.Y
                and a.mn.Z - eps <= c.mx.Z and c.mn.Z - eps <= a.mx.Z then
                table.insert(out, { i, j })
            end
        end
    end
    return out
end
-- a scene of mixed sizes with a dense cluster of tiny parts in one cell
local seed = 7
local function rand()
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
end
local mixed = {}
for _ = 1, 300 do
    table.insert(mixed, box({ rand() * 40, rand() * 40, rand() * 40 }, { 0.2 + rand() * 9, 0.2 + rand() * 9, 0.2 + rand() * 9 }, { 0, rand() * 90, 0 }))
end
for _ = 1, 300 do
    table.insert(mixed, box({ 1 + rand() * 6, 1 + rand() * 6, 1 + rand() * 6 }, { 0.05 + rand() * 0.4, 0.05 + rand() * 0.4, 0.05 + rand() * 0.4 }))
end
table.insert(mixed, box({ 20, -1, 20 }, { 600, 1, 600 }))
check("pairs match brute force", same(lintPairs(mixed, 0.05), brutePairs(mixed, 0.05)), #lintPairs(mixed, 0.05) .. " vs " .. #brutePairs(mixed, 0.05))
-- 4,096 sub-stud parts in one 8-stud cell, none touching: pairing them all
-- with each other took seconds
local lattice = {}
for x = 0, 15 do
    for y = 0, 15 do
        for z = 0, 15 do
            table.insert(lattice, box({ 0.25 + x * 0.5, 0.25 + y * 0.5, 0.25 + z * 0.5 }, { 0.2, 0.2, 0.2 }))
        end
    end
end
local t0 = os.clock()
local latticePairs = lintPairs(lattice, 0.05)
local took = os.clock() - t0
check("a crowded cell pairs fast", #latticePairs == 0 and took < 0.5, `{#latticePairs} pairs in {took} s`)
-- 1,024 parallel rods 100 studs long, 0.25 apart: each crosses 13 crowded
-- cells, and splitting each cell along a rod's whole length repaired them all
-- in every cell
local rods = {}
for y = 0, 31 do
    for z = 0, 31 do
        table.insert(rods, box({ 50, 0.2 + y * 0.25, 0.2 + z * 0.25 }, { 100, 0.1, 0.1 }))
    end
end
t0 = os.clock()
local rodPairs = lintPairs(rods, 0.05)
took = os.clock() - t0
check("long rods through crowded cells pair fast", #rodPairs == 0 and took < 1, `{#rodPairs} pairs in {took} s`)

-- boxesTouch
check("touch face to face", boxesTouch(plate[1], plate[2], 0.05))
check("touch within eps", boxesTouch(box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 2.04, 0, 0 }, { 2, 2, 2 }), 0.05))
check("apart past eps", not boxesTouch(box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 2.06, 0, 0 }, { 2, 2, 2 }), 0.05))
check("overlap touches", boxesTouch(box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 0.5, 0.5, 0 }, { 2, 2, 2 }), 0.05))
-- a 45-degree plank runs along (+x, -z): a cube in its AABB's far corner is off the plank
check("turned plank misses corner cube", not boxesTouch(box({ 0, 0, 0 }, { 10, 1, 1 }, { 0, 45, 0 }), box({ 3.2, 0, 3.2 }, { 0.5, 0.5, 0.5 }), 0.05))
check("turned plank hits cube on its line", boxesTouch(box({ 0, 0, 0 }, { 10, 1, 1 }, { 0, 45, 0 }), box({ 2, 0, -2 }, { 0.5, 0.5, 0.5 }), 0.05))
-- two cubes turned 45 degrees about y, corner to corner along x
local diag = math.sqrt(2)
check("turned cubes corner to corner apart", not boxesTouch(box({ 0, 0, 0 }, { 2, 2, 2 }, { 0, 45, 0 }), box({ 2 * diag + 0.1, 0, 0 }, { 2, 2, 2 }, { 0, 45, 0 }), 0.05))
check("turned cubes corner to corner touch", boxesTouch(box({ 0, 0, 0 }, { 2, 2, 2 }, { 0, 45, 0 }), box({ 2 * diag + 0.02, 0, 0 }, { 2, 2, 2 }, { 0, 45, 0 }), 0.05))
-- two cubes' ridges cross like an X: A's top ridge runs along z, B's bottom
-- ridge along x. Only the cross product of those edges (the y axis) separates
-- them; every face axis still overlaps.
local ridgeA = box({ 0, 0, 0 }, { 2, 2, 2 }, { 0, 0, 45 })
check("crossed ridges 0.3 apart", not boxesTouch(ridgeA, box({ 0, 2 * diag + 0.3, 0 }, { 2, 2, 2 }, { 45, 0, 0 }), 0.05))
check("crossed ridges 0.03 apart touch", boxesTouch(ridgeA, box({ 0, 2 * diag + 0.03, 0 }, { 2, 2, 2 }, { 45, 0, 0 }), 0.05))

-- clipHalf / polyArea
local square = { { -1, -1 }, { 1, -1 }, { 1, 1 }, { -1, 1 } }
check("area of a 2x2 square", near(polyArea(square), 4))
check("clip keeps the left half", near(polyArea(clipHalf(square, 1, 0, 0)), 2))
check("clip on the boundary keeps all", near(polyArea(clipHalf(square, 1, 0, 1)), 4))
check("clip past it keeps none", #clipHalf(square, 1, 0, -1.5) == 0)
check("empty polygon area", polyArea({}) == 0)

-- The largest shared face of two boxes (area, normal), or 0.
local function coplanarOverlap(a, b, eps)
    local faces = coplanarFaces(a, b, eps)
    if #faces == 0 then return 0, nil end
    return faces[1].area, faces[1].normal
end

-- coplanarFaces through coplanarOverlap: a slab and a patch whose tops are flush
local slab = box({ 0, 0.5, 0 }, { 8, 1, 8 }) -- top at y = 1
local area, normal = coplanarOverlap(slab, box({ 0, 0.9, 0 }, { 4, 0.2, 4 }), 0.01)
check("flush tops overlap 16", near(area, 16) and normal ~= nil and near(normal.Y, 1), area)
area = coplanarOverlap(box({ 0, 0.9, 0 }, { 4, 0.2, 4 }), slab, 0.01)
check("order doesn't matter", near(area, 16), area)
area = coplanarOverlap(slab, box({ 0, 0.92, 0 }, { 4, 0.2, 4 }), 0.01)
check("0.02 apart is not one plane", area == 0, area)
area = coplanarOverlap(slab, box({ 0, 0.905, 0 }, { 4, 0.2, 4 }), 0.01)
check("0.005 apart still flickers", near(area, 16), area)
area = coplanarOverlap(slab, box({ 0, 1.5, 0 }, { 4, 1, 4 }), 0.01)
check("stacked faces face away", area == 0, area)
area = coplanarOverlap(slab, box({ 4, 0.9, 0 }, { 4, 0.2, 4 }), 0.01)
check("half off the edge", near(area, 8), area)
area = coplanarOverlap(slab, box({ 0, 0.9, 0 }, { 4, 0.2, 4 }, { 180, 0, 0 }), 0.01)
check("upside-down patch still flush", near(area, 16), area)
area = coplanarOverlap(slab, box({ 0, 0.9, 0 }, { 4, 0.2, 4 }, { 0, 45, 0 }), 0.01)
check("turned patch inside the slab", near(area, 16), area)
area = coplanarOverlap(box({ 0, 0.5, 0 }, { 2, 1, 2 }), box({ 0, 0.5, 0 }, { 2, 1, 2 }, { 0, 45, 0 }), 0.01)
check("octagon overlap", near(area, 8 * (math.sqrt(2) - 1)), area)
area, normal = coplanarOverlap(box({ 0, 2, 0 }, { 4, 4, 1 }), box({ 3, 2, 0 }, { 4, 4, 1 }), 0.01)
check("walls overlap on their side faces", near(area, 4) and normal ~= nil and near(math.abs(normal.Z), 1), area)
area = coplanarOverlap(box({ 0, 2, 0 }, { 4, 4, 1 }), box({ 5, 2, 0 }, { 4, 4, 1 }), 0.01)
check("walls side by side don't overlap", area == 0, area)
area = coplanarOverlap(slab, box({ 0, 0.9, 0 }, { 4, 0.2, 4 }, { 10, 0, 0 }), 0.01)
check("tilted patch is not flush", area == 0, area)
-- a long top face (8 x 2): the patch runs off its -x end, so both clip axes matter
area = coplanarOverlap(box({ 0, 0.5, 0 }, { 8, 1, 2 }), box({ -2, 0.9, 0 }, { 4, 0.2, 2 }), 0.01)
check("rectangle faces clip on both axes", near(area, 8), area)

-- polyCentroid, the overlap's center, and every shared face (coplanarFaces)
local cx, cy = polyCentroid({ { 0, 0 }, { 4, 0 }, { 4, 2 }, { 0, 2 } })
check("centroid of a rectangle", near(cx, 2) and near(cy, 1), cx)
cx, cy = polyCentroid({ { 0, 0 }, { 3, 0 }, { 0, 3 } })
check("centroid of a triangle", near(cx, 1) and near(cy, 1), cx)
local _, center = faceOverlapArea(slab, 2, box({ 4, 0.9, 0 }, { 4, 0.2, 4 }), 2, Vector3.yAxis)
check("overlap center sits in the shared face", center ~= nil and near(center.X, 3) and near(center.Y, 1) and near(center.Z, 0), center and center.X)
local faces = coplanarFaces(box({ 0, 2, 0 }, { 4, 4, 1 }), box({ 3, 2, 0 }, { 4, 4, 1 }), 0.01)
check("corner walls share four faces", #faces == 4, #faces)
check("largest first", faces[1] ~= nil and near(faces[1].area, 4) and near(faces[#faces].area, 1), faces[1] and faces[1].area)
local bottom = nil
for _, f in ipairs(faces) do
    if near(f.normal.Y, -1) then bottom = f end
end
check("bottom face center", bottom ~= nil and near(bottom.center.Y, 0) and near(bottom.center.X, 1.5), bottom and bottom.center.X)
check("faces that face away share nothing", #coplanarFaces(slab, box({ 0, 1.5, 0 }, { 4, 1, 4 }), 0.01) == 0)
check("a face's depth is how far inside both parts stay", bottom ~= nil and bottom.depth ~= nil and near(bottom.depth, 2), bottom and bottom.depth)
local flushTop = coplanarFaces(slab, box({ 2, 0.9, 0 }, { 2, 0.2, 2 }), 0.01)[1]
check("depth follows the thinner part", flushTop ~= nil and flushTop.depth ~= nil and near(flushTop.depth, 0.1), flushTop and flushTop.depth)

-- dupKey
local cf = CFrame.new(1, 2, 3)
local key = dupKey("Part:Block", cf, Vector3.new(4, 1, 2))
check("dup same", key == dupKey("Part:Block", CFrame.new(1, 2, 3), Vector3.new(4, 1, 2)))
check("dup size differs", key ~= dupKey("Part:Block", cf, Vector3.new(4, 1, 2.01)))
check("dup place differs", key ~= dupKey("Part:Block", CFrame.new(1, 2, 3.01), Vector3.new(4, 1, 2)))
check("dup turn differs", key ~= dupKey("Part:Block", cf * CFrame.Angles(0, math.rad(90), 0), Vector3.new(4, 1, 2)))
check("dup tilt differs", key ~= dupKey("Part:Block", cf * CFrame.Angles(math.rad(90), 0, 0), Vector3.new(4, 1, 2)))
check("dup kind differs", key ~= dupKey("Part:Ball", cf, Vector3.new(4, 1, 2)))
check("dup below a millistud", dupKey("Part:Block", CFrame.new(0.0001, 0, 0), Vector3.one) == dupKey("Part:Block", CFrame.new(-0.0001, 0, 0), Vector3.one))

-- lintGroups
local g = lintGroups(5, { { 1, 2 }, { 2, 3 }, { 4, 5 } })
check("groups join chains", g[1] == g[2] and g[2] == g[3] and g[4] == g[5] and g[1] ~= g[4], table.concat(g, ","))
check("groups named by their smallest index", g[3] == 1 and g[5] == 4, table.concat(g, ","))
g = lintGroups(4, { { 3, 4 }, { 1, 4 } })
check("groups join late links", g[1] == 1 and g[3] == 1 and g[4] == 1 and g[2] == 2, table.concat(g, ","))
local solo = lintGroups(3, {})
check("groups alone", solo[1] == 1 and solo[2] == 2 and solo[3] == 3)

-- lintHeld
local held = lintHeld(4, { { 1, 2 }, { 2, 3 } }, { false, false, true, false })
check("held through a chain of constraints", held[1] and held[2] and held[3])
check("an assembly with no link isn't held by the others", not held[4])
held = lintHeld(2, { { 1, 2 } }, { false, false })
check("two loose assemblies on one hinge don't hold each other up", not held[1] and not held[2])
held = lintHeld(3, {}, { true, false, false })
check("an anchored assembly holds only itself", held[1] and not held[2] and not held[3])

-- footPoints
local fp = footPoints(box({ 0, 3, 0 }, { 4, 2, 4 }))
check("flat bottom: 4 corners and the middle", #fp == 5, #fp)
check("flat bottom height", near(fp[1].Y, 2) and near(fp[5].Y, 2), fp[1].Y)
check("flat bottom middle", near(fp[5].X, 0) and near(fp[5].Z, 0))
check("corners pulled 10% in", near(math.abs(fp[1].X), 1.8) and near(math.abs(fp[1].Z), 1.8), fp[1].X)
local tilt = footPoints(box({ 0, 3, 0 }, { 4, 2, 4 }, { 0, 0, 30 }))
check("tilted: its lowest edge only", #tilt == 2, #tilt)
check("tilted: at the lowest height", near(tilt[1].Y, 3 - 1 - math.cos(math.rad(30))), tilt[1].Y)

-- hoverVerdict
local v, d = hoverVerdict({ 0.3, 0.5 })
check("hovers by the nearest", v == "hovers" and near(d, 0.3), tostring(v) .. " " .. tostring(d))
check("0.05 still rests", hoverVerdict({ 0.3, 0.05 }) == "rests")
check("0.06 hovers", hoverVerdict({ 0.06 }) == "hovers")
v, d = hoverVerdict({ 0.5 })
check("hovers at exactly 0.5", v == "hovers" and near(d, 0.5))
check("past 0.5 floats on purpose", hoverVerdict({ 0.51, 2 }) == nil)
check("nothing below", hoverVerdict({}) == nil)
check("slightly inside rests", hoverVerdict({ -0.004 }) == "rests")

-- goalTargets
local tg = goalTargets(true, Vector3.new(-2, 0, -2), Vector3.new(2, 1, 2))
check("a part is reached on its top", #tg == 1 and near(tg[1].X, 0) and near(tg[1].Y, 4) and near(tg[1].Z, 0), #tg)
tg = goalTargets(false, Vector3.new(-10, 0, -10), Vector3.new(10, 11, 10))
check("a model is reached on its top or at its base", #tg == 2 and near(tg[1].Y, 14) and near(tg[2].Y, 3) and near(tg[2].X, 0), #tg)

-- lintPoint
local pt = lintPoint("10, -2.5, 3")
check("a point from x,y,z", pt ~= nil and near(pt.X, 10) and near(pt.Y, -2.5) and near(pt.Z, 3))
pt = lintPoint("[1,2,3]")
check("a point in brackets", pt ~= nil and near(pt.X, 1) and near(pt.Z, 3))
check("a path is not a point", lintPoint("Workspace.Map.Goal") == nil)
check("two numbers are not a point", lintPoint("1,2") == nil)
check("a bad number is not a point", lintPoint("1,2,x") == nil and lintPoint("1.2.3,0,0") == nil and lintPoint("1,2,3.4.5") == nil)
check("only strings are points", lintPoint({ 1, 2, 3 }) == nil and lintPoint(nil) == nil)

-- lightStacks
local st = lightStacks({
    { pos = Vector3.new(0, 0, 0), range = 10 },
    { pos = Vector3.new(10, 0, 0), range = 10 },
    { pos = Vector3.new(30, 0, 0), range = 5 },
})
check("a light counts itself", st[3] == 1, st[3])
check("reaching at exactly its range", st[1] == 2 and st[2] == 2, table.concat(st, ","))
-- the second light stands exactly at the first one's range (and reaches only its own spot)
st = lightStacks({ { pos = Vector3.new(0, 0, 0), range = 10 }, { pos = Vector3.new(10, 0, 0), range = 0 } })
check("a spot exactly at a light's range is reached", st[2] == 2, table.concat(st, ","))
local spots
st, spots = lightStacks({ { pos = Vector3.new(0, 0, 0), range = 20 }, { pos = Vector3.new(15, 0, 0), range = 10 } })
check("a light's worst spot can lie between lights", st[1] == 2 and st[2] == 2, table.concat(st, ","))
check("that spot is lit by both", spots ~= nil and spots[1] ~= nil and (spots[1] - Vector3.new(0, 0, 0)).Magnitude <= 20 and (spots[1] - Vector3.new(15, 0, 0)).Magnitude <= 10)
-- two lights that don't reach each other's spot still light the gap between them together
st = lightStacks({ { pos = Vector3.new(0, 0, 0), range = 10 }, { pos = Vector3.new(15, 0, 0), range = 10 } })
check("two lights stack between them", st[1] == 2 and st[2] == 2, table.concat(st, ","))
-- six lights on a ring of radius 8, each reaching 9: only the middle is lit by all six
local ring = {}
for k = 0, 5 do
    local a = math.rad(k * 60)
    table.insert(ring, { pos = Vector3.new(8 * math.cos(a), 0, 8 * math.sin(a)), range = 9 })
end
st, spots = lightStacks(ring)
check("a ring stacks in its middle", st[1] == 6 and st[4] == 6, table.concat(st, ","))
check("the ring's spot is its middle", spots ~= nil and spots[1] ~= nil and spots[1].Magnitude < 0.01, spots and spots[1])
-- odd rings have no two lamps facing each other across the middle
for _, count in ipairs({ 5, 7 }) do
    local odd = {}
    for k = 0, count - 1 do
        local a = math.rad(k * 360 / count)
        table.insert(odd, { pos = Vector3.new(8 * math.cos(a), 0, 8 * math.sin(a)), range = 9 })
    end
    st = lightStacks(odd)
    check(`a ring of {count} stacks in its middle`, st[1] == count and st[count] == count, table.concat(st, ","))
end

-- lintPick: up to `max` issues, taken in turn from each kind
local many = {}
for k = 1, 70 do
    table.insert(many, { issue = "hover_gap", path = `H{k}` })
end
table.insert(many, { issue = "duplicate", path = "D1" })
table.insert(many, { issue = "z_fighting", path = "Z1" })
table.insert(many, { issue = "duplicate", path = "D2" })
local picked, cut = lintPick(many, 60)
local kinds = {}
for _, it in ipairs(picked) do
    kinds[it.issue] = (kinds[it.issue] or 0) + 1
end
check("every kind gets a turn", #picked == 60 and kinds.duplicate == 2 and kinds.z_fighting == 1 and kinds.hover_gap == 57, `{#picked} {kinds.duplicate} {kinds.z_fighting} {kinds.hover_gap}`)
check("the cut is counted", cut == 13, cut)
check("kinds stay together in first-seen order", picked[1].path == "H1" and picked[57].path == "H57" and picked[58].path == "D1" and picked[59].path == "D2" and picked[60].path == "Z1", picked[58] and picked[58].path)
picked, cut = lintPick({
    { issue = "a", path = "A1" }, { issue = "a", path = "A2" },
    { issue = "b", path = "B1" }, { issue = "b", path = "B2" },
    { issue = "c", path = "C1" }, { issue = "c", path = "C2" },
}, 4)
check("the cap can land mid-turn", #picked == 4 and cut == 2 and picked[2].path == "A2" and picked[4].path == "C1", `{#picked} {cut}`)
picked, cut = lintPick({ { issue = "duplicate", path = "D1" } }, 60)
check("under the cap nothing is cut", #picked == 1 and cut == 0, cut)

-- nameWords: whole lower-case words of a name
check("words split on case and digits", same(nameWords("FloatingIsland2"), { "floating", "island" }), table.concat(nameWords("FloatingIsland2"), ","))
check("words split on an acronym and _", same(nameWords("UFO_Ship"), { "ufo", "ship" }), table.concat(nameWords("UFO_Ship"), ","))
check("an acronym before a word", same(nameWords("UFOShip"), { "ufo", "ship" }), table.concat(nameWords("UFOShip"), ","))
check("one word", same(nameWords("cloud"), { "cloud" }))
check("empty name", same(nameWords(""), {}))
check("SunRoof is two words", same(nameWords("SunRoof"), { "sun", "roof" }), table.concat(nameWords("SunRoof"), ","))

-- floatReason: why a floating structure looks intended, or nil
check("marked comes first", floatReason(true, { "cloud" }) == "FloatsOnPurpose")
check("a name", floatReason(false, { "cloud" }) == 'named "cloud"', floatReason(false, { "cloud" }))
check("a plural name", floatReason(false, { "clouds" }) == 'named "cloud"', floatReason(false, { "clouds" }))
check("obby stages", floatReason(false, nameWords("ObbyStage3")) == 'named "obby"', floatReason(false, nameWords("ObbyStage3")))
check("Start is not star", floatReason(false, nameWords("Start")) == nil, floatReason(false, nameWords("Start")))
check("Stairs is not star", floatReason(false, nameWords("Stairs")) == nil, floatReason(false, nameWords("Stairs")))
-- (decor is non-colliding by the building skill, so that says nothing about intent)
check("non-colliding decor still floats by mistake", floatReason(false, { "banner" }) == nil, floatReason(false, { "banner" }))
check("a plain crate floats by mistake", floatReason(false, { "crate" }) == nil)

-- floatVerdict: the gap under a structure that floats, else nil
check("resting or hovering is not floating", floatVerdict({ 0.3, 9 }) == nil)
check("nothing below is the ground of its area", floatVerdict({}) == nil)
check("just past the hover range floats", near(floatVerdict({ 3, 0.51 }) or 0, 0.51), floatVerdict({ 3, 0.51 }))
check("0.5 still hovers", floatVerdict({ 0.5 }) == nil)

-- terrainProbes: rays from a box's centre past its faces and corners
local probes = terrainProbes(box({ 0, 5, 0 }, { 4, 2, 6 }))
local up, down, far = nil, nil, 0
for _, v in ipairs(probes) do
    if v.Y > 0.99 * v.Magnitude then
        up = v
    elseif v.Y < -0.99 * v.Magnitude then
        down = v
    end
    far = math.max(far, v.Magnitude)
end
check("14 probes", #probes == 14, #probes)
check("a face probe reaches past the face", up ~= nil and near(up.Magnitude, 1 + LINT.TOUCH), up and up.Magnitude)
check("faces are probed both ways", down ~= nil and near(down.Magnitude, 1 + LINT.TOUCH), down and down.Magnitude)
check("a corner probe reaches past the corner", near(far, math.sqrt(4 + 1 + 9) + LINT.TOUCH), far)
local turned = terrainProbes(box({ 0, 0, 0 }, { 4, 2, 6 }, { 0, 0, 90 }))
local sideways = false
for _, v in ipairs(turned) do
    sideways = sideways or (math.abs(v.X) > 0.99 * v.Magnitude and near(v.Magnitude, 1 + LINT.TOUCH))
end
check("probes follow a turned box", sideways)

-- overlap thresholds the docs quote
check("overlap numbers", LINT.SEEN == 0.9 and LINT.HIDE_ALPHA == 0.2 and LINT.HIDDEN_SHARE == 0.9 and LINT.CLIP_MIN == 0.2)

-- penetration: how deep two boxes go into each other, and the way out (a -> b)
local depth, way = penetration(box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 1.5, 0, 0 }, { 2, 2, 2 }))
check("side by side half a stud in", near(depth or 0, 0.5) and way ~= nil and near(way.X, 1), depth)
local depth2, way2 = penetration(box({ 1.5, 0, 0 }, { 2, 2, 2 }), box({ 0, 0, 0 }, { 2, 2, 2 }))
check("the way out points from a to b", near(depth2 or 0, 0.5) and way2 ~= nil and near(way2.X, -1), way2)
check("apart is no overlap", penetration(box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 3, 0, 0 }, { 2, 2, 2 })) == nil)
check("face to face is no overlap", penetration(box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 2, 0, 0 }, { 2, 2, 2 })) == nil)
local depth3, way3 = penetration(box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 1.2, 0, 0 }, { 1, 10, 10 }))
check("the shallowest way out wins", near(depth3 or 0, 0.3) and way3 ~= nil and near(way3.X, 1), depth3)
local depth4 = penetration(box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 2.2, 0, 0 }, { 2, 2, 2 }, { 0, 45, 0 }))
check("a turned box: its corner goes in", near(depth4 or 0, 1 + math.sqrt(2) - 2.2), depth4)
local edgeA, edgeB = box({ 0, 0, 0 }, { 2, 2, 2 }), box({ 2.3, 2, 0 }, { 2, 2, 2 }, { 0, 30, 15 })
check("only an axis across two edges parts them", penetration(edgeA, edgeB) == nil and not boxesTouch(edgeA, edgeB, 0))

-- pokeThrough: a part through a thin slab, sticking out a little on the far side
local top = box({ 0, 3, 0 }, { 6, 0.5, 4 }) -- y 2.75 .. 3.25
local poke = pokeThrough(box({ 1, 1.7, 0 }, { 0.4, 3.6, 0.4 }), top) -- leg y -0.1 .. 3.5
check("a leg out through the top", poke ~= nil and near(poke.far, 0.25) and near(poke.near, 2.85) and near(poke.normal.Y, 1), poke and poke.far)
check("its tip is the middle of what sticks out", poke ~= nil and near(poke.tip.X, 1) and near(poke.tip.Y, 3.375) and near(poke.tip.Z, 0), poke and poke.tip)
local under = pokeThrough(box({ 1, 6.3, 0 }, { 0.4, 7.4, 0.4 }), top) -- y 2.6 .. 10
check("out the bottom", under ~= nil and near(under.far, 0.15) and near(under.normal.Y, -1), under and under.far)
check("an even pass-through (a post through a deck) is meant", pokeThrough(box({ 1, 3, 0 }, { 0.4, 6, 0.4 }), top) == nil)
check("a short even pass-through is meant too", pokeThrough(box({ 1, 2.9, 0 }, { 0.4, 2.3, 0.4 }), top) == nil)
check("ending inside the slab doesn't poke", pokeThrough(box({ 1, 1.5, 0 }, { 0.4, 3.2, 0.4 }), top) == nil)
check("a hair past the face doesn't poke", pokeThrough(box({ 1, 1.585, 0 }, { 0.4, 3.37, 0.4 }), top) == nil)
check("a cube is no slab", pokeThrough(box({ 0, 1.7, 0 }, { 0.4, 3.6, 0.4 }), box({ 0, 3, 0 }, { 2, 2, 2 })) == nil)
check("beside the slab is not through it", pokeThrough(box({ 5, 1.7, 0 }, { 0.4, 3.6, 0.4 }), top) == nil)
check("wider than the slab's face is not through it", pokeThrough(box({ 2.5, 1.7, 0 }, { 2, 3.6, 0.4 }), top) == nil)
check("a block half as thick as wide is no slab", pokeThrough(box({ 0, -0.15, 0 }, { 0.4, 5.7, 0.4 }), box({ 0, 1.5, 0 }, { 4, 2, 4 })) == nil)
local spear = pokeThrough(box({ -2, 5, 0 }, { 5, 0.3, 0.3 }), box({ 0, 5, 0 }, { 0.5, 10, 8 }))
check("a spear through a wall", spear ~= nil and near(spear.far, 0.25) and near(spear.normal.X, 1), spear and spear.far)
local turnedWall = pokeThrough(box({ 0, 5, -2 }, { 0.3, 0.3, 5 }), box({ 0, 5, 0 }, { 0.5, 10, 8 }, { 0, 90, 0 }))
check("a turned wall", turnedWall ~= nil and near(turnedWall.far, 0.25) and near(turnedWall.normal.Z, 1), turnedWall and turnedWall.far)
check("a long way out the far side is meant (a chimney through a roof)", pokeThrough(box({ 0, 1.5, 0 }, { 3, 14, 3 }), box({ 0, 6.65, 0 }, { 12, 1, 12 })) == nil)

-- insideShare: how much of a box lies inside the hiders
local hiderBox = box({ 0, 0, 0 }, { 4, 4, 4 })
check("wholly inside", near(insideShare(box({ 0, 0, 0 }, { 1, 1, 1 }), { hiderBox }), 1))
check("no hiders", insideShare(box({ 0, 0, 0 }, { 1, 1, 1 }), {}) == 0)
check("resting on a hider is not inside it", insideShare(box({ 0, 2.5, 0 }, { 1, 1, 1 }), { hiderBox }) == 0)
check("beside a hider is not inside it", insideShare(box({ 2.5, 0, 0 }, { 1, 1, 1 }), { hiderBox }) == 0)
check("sticking out a hair is not wholly inside", insideShare(box({ 0, 0, 2.08 }, { 2, 2, 2 }), { box({ 0, 0, 0 }, { 6, 6, 6 }) }) < 1)
check("beam ends showing past a wall", insideShare(box({ 0, 0, 0 }, { 20, 0.5, 0.5 }), { box({ 0, 0, 0 }, { 18, 4, 1 }) }) < LINT.HIDDEN_SHARE)
check("out past a thin hider along z", insideShare(box({ 0, 0, 2 }, { 0.5, 0.5, 0.5 }), { box({ 0, 0, 0 }, { 4, 4, 1 }) }) == 0)
check("half in", near(insideShare(box({ 2, 0, 0 }, { 2, 1, 1 }), { hiderBox }), 18 / 27), insideShare(box({ 2, 0, 0 }, { 2, 1, 1 }), { hiderBox }))
check("inside two hiders together", near(insideShare(box({ 2, 0, 0 }, { 2, 1, 1 }), { hiderBox, box({ 4, 0, 0 }, { 4, 4, 4 }) }), 1))
check("inside a turned hider", near(insideShare(box({ 0, 0, 0 }, { 1, 1, 1 }, { 0, 30, 0 }), { box({ 0, 0, 0 }, { 3, 3, 3 }, { 0, 45, 0 }) }), 1))

print(("scene: %d passed, %d failed"):format(passed, failed))
if failed > 0 then error("tests failed") end
