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

local summary = ("%d passed, %d failed"):format(passed, failed)
print(summary)
if failed > 0 and not KIT_TESTS_RETURN then
    error("tests failed")
end
return { summary = summary, failures = failures }
