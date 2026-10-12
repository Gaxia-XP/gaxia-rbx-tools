-- UI kit helpers (uikit's kit_probe / kit_build / kit_retheme). Plain Luau:
-- no Roblox types, so the same chunk also runs inside Studio.
local passed, failed = 0, 0
local failures = {}
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        local line = "FAIL " .. name .. (detail and (": " .. tostring(detail)) or "")
        table.insert(failures, line)
        print(line)
    end
end

-- names: edit distance ignores case
check("distance same name", kitDistance("Guard", "guard") == 0)
check("distance one insert", kitDistance("Guar", "Guard") == 1)
check("distance swap is two edits", kitDistance("Gaurd", "Guard") == 2)
check("distance from empty", kitDistance("", "abc") == 3 and kitDistance("abc", "") == 3)

-- the closest five, nearest first, ties by name; the input list is left alone
local names = { "Board", "Guard", "Guards", "Lamp", "Card", "Yard", "Shop" }
local near = kitNear("Gard", names)
check("near five", #near == 5, #near)
check("near order", near[1] == "Card" and near[2] == "Guard" and near[3] == "Yard" and near[4] == "Board" and near[5] == "Guards", table.concat(near, ","))
check("near leaves the list", names[1] == "Board" and names[7] == "Shop" and #names == 7)
check("near nothing", #kitNear("Gard", {}) == 0)
check("near fewer than five", #kitNear("Gard", { "Guard", "Yard" }) == 2)

-- serialized values: numbers within 1e-3, lists and keyed tables member by member
check("same number", kitSame(0.30000001, 0.3))
check("different number", not kitSame(1, 1.01))
check("same colour", kitSame("#0C1412", "#0C1412"))
check("different colour", not kitSame("#0C1412", "#202020"))
check("same UDim2", kitSame({ 0.5, 0, 0.25, 12 }, { 0.50000001, 0, 0.25, 12 }))
check("different UDim2", not kitSame({ 0.5, 0, 0.25, 12 }, { 0.5, 0, 0.25, 13 }))
check("longer list", not kitSame({ 1, 2 }, { 1, 2, 3 }) and not kitSame({ 1, 2, 3 }, { 1, 2 }))
check("same ColorSequence", kitSame({ { 0, "#FF0000" }, { 1, "#00FF00" } }, { { 0, "#FF0000" }, { 1, "#00FF00" } }))
check("different ColorSequence", not kitSame({ { 0, "#FF0000" }, { 1, "#00FF00" } }, { { 0, "#FF0000" }, { 1, "#0000FF" } }))
check("same Font", kitSame({ family = "x", weight = "Bold", style = "Normal" }, { family = "x", weight = "Bold", style = "Normal" }))
check("different Font", not kitSame({ family = "x", weight = "Bold", style = "Normal" }, { family = "x", weight = "Regular", style = "Normal" }))
check("types differ", not kitSame("1", 1) and not kitSame(nil, false) and not kitSame({}, "x"))
check("same boolean and nil", kitSame(true, true) and kitSame(nil, nil) and not kitSame(true, false))

-- kit instances gone from a root (deleted, renamed or moved by hand): the topmost of each
-- missing subtree, in the node list's order; "Screen.Barn" isn't inside "Screen.Bar"
local have = { Screen = true, ["Screen.Panel"] = true, ["Screen.Panel.Title"] = true }
local gone = kitMissing({ "Screen", "Screen.Panel", "Screen.Panel.Title", "Screen.Bar", "Screen.Bar.Fill", "Screen.Barn" }, function(rel)
    return have[rel] == true
end)
check("missing topmost", #gone == 2 and gone[1] == "Screen.Bar" and gone[2] == "Screen.Barn", table.concat(gone, ","))
check("missing none", #kitMissing({ "Screen", "Screen.Panel" }, function()
    return true
end) == 0)
check("missing empty list", #kitMissing({}, function()
    return false
end) == 0)

-- paths the kit hands back to Studio: a name with a dot (Blender's "Cube.001") goes in
-- brackets, so resolvePath reads the same names back
check("join plain", kitJoin({ "Workspace", "Shop", "Sign" }) == "Workspace.Shop.Sign")
local dotted = kitJoin({ "Workspace", "Shop", "Cube.001", "Sign" })
check("join dotted", dotted == 'Workspace.Shop["Cube.001"].Sign', dotted)
check("join dotted last", kitJoin({ "Workspace", "v1.2" }) == 'Workspace["v1.2"]')
check("join quote", kitJoin({ "Workspace", 'say "hi".2' }) == "Workspace['say \"hi\".2']")
local back = splitPath(dotted)
check("join reads back", #back == 4 and back[3] == "Cube.001" and back[4] == "Sign", table.concat(back, "|"))

-- a part's face, as server/lib/uikit/components/sign.mjs faceGeometry computes it:
-- pos, CFrame:GetComponents' rotation (row-major), size; height = studs along the canvas's Y
local function near3(a, b)
    return math.abs(a[1] - b[1]) < 1e-6 and math.abs(a[2] - b[2]) < 1e-6 and math.abs(a[3] - b[3]) < 1e-6
end
local function sameFace(f, centre, normal, corners, height)
    if not (f and near3(f.centre, centre) and near3(f.normal, normal) and #f.corners == 4 and f.height == height) then
        return false
    end
    for i = 1, 4 do
        if not near3(f.corners[i], corners[i]) then
            return false
        end
    end
    return true
end
local I = { 1, 0, 0, 0, 1, 0, 0, 0, 1 }
check("face front", sameFace(kitFace({ 12, 2, -10 }, I, { 8, 4, 1 }, "Front"), { 12, 2, -10.5 }, { 0, 0, -1 }, { { 8, 0, -10.5 }, { 16, 0, -10.5 }, { 16, 4, -10.5 }, { 8, 4, -10.5 } }, 4))
check("face top", sameFace(kitFace({ 12, 2, -10 }, I, { 8, 4, 1 }, "Top"), { 12, 4, -10 }, { 0, 1, 0 }, { { 8, 4, -10.5 }, { 16, 4, -10.5 }, { 16, 4, -9.5 }, { 8, 4, -9.5 } }, 8))
local c, s = math.cos(math.pi / 2), math.sin(math.pi / 2)
local turned = { c, 0, s, 0, 1, 0, -s, 0, c } -- 90 degrees about Y
check("face turned front", sameFace(kitFace({ 0, 5, 0 }, turned, { 8, 4, 2 }, "Front"), { -1, 5, 0 }, { -1, 0, 0 }, { { -1, 3, 4 }, { -1, 3, -4 }, { -1, 7, -4 }, { -1, 7, 4 } }, 4))
check("face turned right", sameFace(kitFace({ 0, 5, 0 }, turned, { 8, 4, 2 }, "Right"), { 0, 5, -4 }, { 0, 0, -1 }, { { -1, 3, -4 }, { -1, 7, -4 }, { 1, 7, -4 }, { 1, 3, -4 } }, 4))
check("face unknown", kitFace({ 0, 0, 0 }, I, { 1, 1, 1 }, "Inside") == nil)


-- a sign's text reads at the kit's read distance (GaxiaKit_ReadDistance) when the kit wrote one, never past its range;
-- else at a quarter of its MaxDistance (the kit's old Sign rule); MaxDistance 0 with no read distance: nothing to judge
check("sign far from read distance", kitSignFar(60, 5.5) == 5.5)
check("sign far within range", kitSignFar(40, 64) == 40)
check("sign far without a range limit", kitSignFar(0, 8) == 8)
check("sign far without the attribute", kitSignFar(60, nil) == 15)
check("sign far ignores a bad attribute", kitSignFar(64, "8") == 16 and kitSignFar(64, 0) == 16 and kitSignFar(64, -3) == 16)
check("sign far no limit, no attribute", kitSignFar(0, nil) == nil)

-- scaled text in a billboard sized in studs: its share of the box it scales with, times that box's studs. A kit marker's
-- chip (the billboard's child, Scale 1) stops at its UISizeConstraint up close: the edit camera's distance can't shrink it
local function near1(a, b)
    return math.abs(a - b) < 1e-9
end
-- far camera: the chip isn't held, so chip and billboard agree (30 px of a 60 px chip in a 2-stud billboard: 1 stud)
check("scaled studs uncapped", near1(kitScaledStuds(30, 2, 60, { px = 60, scale = 1, offset = 0, capped = true }), 1))
-- close camera: the billboard is 600 px, the chip held at 180 px with its text 90 px: still 1 stud (was 90 / 600 x 2 = 0.3)
check("scaled studs capped chip", near1(kitScaledStuds(90, 2, 600, { px = 180, scale = 1, offset = 0, capped = true }), 1))
-- a box without a cap, or with an Offset height, is measured against the billboard as before
check("scaled studs no cap", near1(kitScaledStuds(90, 2, 600, { px = 180, scale = 1, offset = 0, capped = false }), 0.3))
check("scaled studs offset box", near1(kitScaledStuds(90, 2, 600, { px = 180, scale = 0, offset = 180, capped = true }), 0.3))
check("scaled studs half-height chip", near1(kitScaledStuds(45, 2, 600, { px = 180, scale = 0.5, offset = 0, capped = true }), 0.25))
check("scaled studs no box", near1(kitScaledStuds(90, 2, 600, nil), 0.3))

local summary = ("%d passed, %d failed"):format(passed, failed)
print(summary)
if failed > 0 and not KIT_TESTS_RETURN then
    error("tests failed")
end
return { summary = summary, failures = failures }
