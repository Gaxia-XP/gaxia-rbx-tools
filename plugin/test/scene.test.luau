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
check("hover range", LINT.TOUCH == 0.05 and LINT.HOVER_MAX == 2)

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

print(("scene: %d passed, %d failed"):format(passed, failed))
if failed > 0 then error("tests failed") end
