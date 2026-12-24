-- Vetting collector and insert plan (security-01): the byte budget and node
-- cap, string caps that never split a UTF-8 sequence, the visible \xHH escape,
-- NaN/inf as strings, planInsert for strip / quarantine / keep, and ownership.
-- Plain Luau.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end
local function same(a, b)
    if #a ~= #b then
        return false
    end
    for k = 1, #a do
        if a[k] ~= b[k] then
            return false
        end
    end
    return true
end

-- vetCut: at most `cap` bytes, never inside a UTF-8 sequence
local s, cut = vetCut("hello", 10)
check("cut short string untouched", s == "hello" and cut == false)
s, cut = vetCut("hello", 3)
check("cut ascii", s == "hel" and cut == true, s)
local e2 = "ab\xC3\xA9" -- "ab" + 2-byte char
s, cut = vetCut(e2, 3)
check("cut drops a split 2-byte char", s == "ab" and cut, s)
s, cut = vetCut(e2 .. "x", 4)
check("cut keeps a whole 2-byte char", s == e2 and cut, #s)
local e3 = "a\xE2\x82\xAC" -- "a" + 3-byte char
s = vetCut(e3 .. "z", 2)
check("cut drops a split 3-byte char (1 of 3)", s == "a", #s)
s = vetCut(e3 .. "z", 3)
check("cut drops a split 3-byte char (2 of 3)", s == "a", #s)
s = vetCut(e3 .. "z", 4)
check("cut keeps a whole 3-byte char", s == e3, #s)
local e4 = "\xF0\x9F\x98\x80"
s = vetCut(e4 .. e4, 6)
check("cut drops a split 4-byte char", s == e4, #s)
check("cut output is valid utf8", utf8.len((vetCut(string.rep(e4, 50), 101))) ~= nil)

-- vetEscape: invalid bytes as \xHH, newlines kept
local t, bad = vetEscape("plain\ntext")
check("escape leaves valid text", t == "plain\ntext" and bad == false)
t, bad = vetEscape("a\xFFb")
check("escape one byte", t == "a\\xFFb" and bad == true, t)
t = vetEscape("x\n\xFE\ny\xC3")
check("escape keeps newlines", t == "x\n\\xFE\ny\\xC3", t)
local _, lines = string.gsub(t, "\n", "")
check("escape keeps the line count", lines == 2)
t = vetEscape("\x80\x80" .. e2)
check("escape stray continuation bytes", t == "\\x80\\x80" .. e2, t)
t = vetEscape("\xFFrequire(1234567)")
check("escape keeps the code next to the byte", t == "\\xFFrequire(1234567)", t)
check("escaped text is valid utf8", utf8.len((vetEscape(string.rep("\xFF\xFE", 100)))) ~= nil)

-- vetString: cap, then escape
local text, truncated, invalid = vetString(string.rep("a", VET_STRING_CAP + 10), VET_STRING_CAP)
check("string cap", #text == VET_STRING_CAP and truncated and not invalid)
text, truncated, invalid = vetString("ok\xFF", VET_STRING_CAP)
check("string escape flag", text == "ok\\xFF" and not truncated and invalid)
check("source cap is 256 KB", VET_SOURCE_CAP == 262144)

-- vetValue: JSON-safe values
local v = vetValue(0 / 0)
check("NaN as a string", type(v) == "string", v)
check("inf as a string", vetValue(math.huge) == "inf" and vetValue(-math.huge) == "-inf", vetValue(math.huge))
check("numbers stay numbers", vetValue(1234567) == 1234567)
check("booleans stay", vetValue(true) == true and vetValue(false) == false)
check("nil stays nil", vetValue(nil) == nil)
local long, longCut = vetValue(string.rep("b", VET_STRING_CAP + 1))
check("value strings are capped", #long == VET_STRING_CAP and longCut == true)

-- newVetCollect / vetAddNode: the byte budget and the node cap
local function sized(n)
    return function(node)
        return string.rep("x", node.size or n)
    end
end
local c = newVetCollect(sized(30), 100)
check("budget node 1", vetAddNode(c, { size = 30 }))
check("budget node 2", vetAddNode(c, { size = 30 }))
check("budget node 3", vetAddNode(c, { size = 30 }), c.bytes)
check("budget node 4 over", not vetAddNode(c, { size = 30 }) and c.full)
check("budget stays full", not vetAddNode(c, { size = 1 }) and #c.nodes == 3)
check("budget bytes counted", c.bytes == 2 + 3 * 31, c.bytes)
c = newVetCollect(sized(1), 1e9, 2)
vetAddNode(c, {})
vetAddNode(c, {})
check("node cap", not vetAddNode(c, {}) and c.full and #c.nodes == 2)
c = newVetCollect(sized(1))
check("default budget, no node cap (inserts stop at the budget)", c.budget == VET_BUDGET and c.maxNodes == math.huge)
-- measured 2026-12-25: a post of 1,000,500 bytes goes through, one of 1,024,000 is refused
check("a full page fits in one post", VET_BUDGET <= 960 * 1024, VET_BUDGET)
check("scans cap nodes per page", VET_MAX_NODES == 20000)

-- planInsert
local tree = {
    { i = 1, class = "Model", script_part = false },
    { i = 2, parent_i = 1, class = "Script", script_part = true },
    { i = 3, parent_i = 2, class = "Animation", script_part = false },
    { i = 4, parent_i = 2, class = "Sound", script_part = true },
    { i = 5, parent_i = 2, class = "Folder", script_part = false },
    { i = 6, parent_i = 5, class = "LocalScript", script_part = true },
    { i = 7, parent_i = 1, class = "Part", script_part = false },
    { i = 8, parent_i = 7, class = "ModuleScript", script_part = true },
    { i = 9, parent_i = 7, class = "PackageLink", script_part = true },
}
local plan = planInsert(tree, "keep", true)
check("keep owned changes nothing", plan.place == "target" and #plan.destroy == 0 and #plan.disable == 0 and not plan.release)
plan = planInsert(tree, "strip", false)
check("strip destroys script parts", same(plan.destroy, { 2, 4, 6, 8, 9 }), table.concat(plan.destroy, ","))
check("strip moves other children up", #plan.reparent == 2 and plan.reparent[1].i == 3 and plan.reparent[1].to == 1 and plan.reparent[2].i == 5 and plan.reparent[2].to == 1)
check("strip keeps the root", plan.place == "target" and #plan.orphaned == 0 and #plan.disable == 0)
plan = planInsert(tree, "strip", true)
check("strip applies to owned assets too", #plan.destroy == 5)
plan = planInsert(tree, "quarantine", true)
check("quarantine disables scripts", plan.place == "quarantine" and same(plan.disable, { 2, 6 }), table.concat(plan.disable, ","))
check("quarantine lists modules as inert", same(plan.inert, { 8 }))
check("quarantine removes PackageLinks only", same(plan.destroy, { 9 }))
check("quarantine is not released", plan.release == false)
plan = planInsert(tree, "keep", false)
check("keep unowned is quarantined for release", plan.place == "quarantine" and plan.release == true and same(plan.disable, { 2, 6 }))
local sky = {
    { i = 1, class = "Model", script_part = false },
    { i = 2, parent_i = 1, class = "Sky", script_part = false },
    { i = 3, parent_i = 2, class = "Script", script_part = true },
    { i = 4, parent_i = 1, class = "Atmosphere", script_part = false },
    { i = 5, parent_i = 1, class = "Clouds", script_part = false },
    { i = 6, parent_i = 1, class = "SunRaysEffect", script_part = false },
    { i = 7, parent_i = 6, class = "Folder", script_part = false },
    { i = 8, parent_i = 7, class = "Script", script_part = true },
}
plan = planInsert(sky, "strip", false)
check("strip keeps sky and post-effect instances, removing only their scripts", same(plan.destroy, { 3, 8 }) and #plan.reparent == 0 and #plan.orphaned == 0 and plan.place == "target", table.concat(plan.destroy, ","))
local aurora = {
    { i = 1, class = "Model", script_part = false },
    { i = 2, parent_i = 1, class = "AuroraScript", script_part = true, code = true },
    { i = 3, parent_i = 1, class = "Script", script_part = true, code = true },
}
plan = planInsert(aurora, "quarantine", false)
check("quarantine removes code it can't disable", same(plan.destroy, { 2 }) and same(plan.disable, { 3 }), table.concat(plan.destroy, ","))
plan = planInsert(aurora, "keep", false)
check("keep unowned removes code it can't disable", same(plan.destroy, { 2 }) and same(plan.disable, { 3 }))
plan = planInsert(aurora, "keep", true)
check("keep owned keeps it", #plan.destroy == 0)
plan = planInsert(aurora, "strip", false)
check("strip removes it", same(plan.destroy, { 2, 3 }))
local scriptRoot = {
    { i = 1, class = "Script", script_part = true },
    { i = 2, parent_i = 1, class = "Configuration", script_part = false },
    { i = 3, parent_i = 2, class = "IntValue", script_part = false },
    { i = 4, parent_i = 1, class = "Animation", script_part = false },
}
plan = planInsert(scriptRoot, "strip", false)
check("a script root inserts nothing", plan.place == "none" and same(plan.destroy, { 1 }))
check("its children are orphaned (top only)", same(plan.orphaned, { 2, 4 }), table.concat(plan.orphaned, ","))
local twoRoots = {
    { i = 1, class = "Script", script_part = true },
    { i = 2, class = "Model", script_part = false },
    { i = 3, parent_i = 2, class = "Part", script_part = false },
}
plan = planInsert(twoRoots, "strip", false)
check("one root left is inserted", plan.place == "target" and same(plan.destroy, { 1 }) and #plan.orphaned == 0)

-- assetOwned
local function info(id, kind)
    return { Creator = { CreatorTargetId = id, CreatorType = kind, Name = "x" } }
end
check("owned: LoadAsset, the user's", assetOwned(info(55, "User"), "LoadAsset", 55, nil))
check("owned: LoadAsset, the place's group", assetOwned(info(77, "Group"), "LoadAsset", 55, 77))
check("owned: LoadAsset, Roblox", assetOwned(info(1, "User"), "LoadAsset", 55, nil))
check("not owned: GetObjects", not assetOwned(info(55, "User"), "GetObjects", 55, nil))
check("not owned: someone else", not assetOwned(info(56, "User"), "LoadAsset", 55, nil))
check("not owned: another group", not assetOwned(info(78, "Group"), "LoadAsset", 55, 77))
check("not owned: group 1 is not Roblox", not assetOwned(info(1, "Group"), "LoadAsset", 55, nil))
check("not owned: unknown user", not assetOwned(info(55, "User"), "LoadAsset", nil, nil))
check("not owned: no product info", not assetOwned(nil, "LoadAsset", 55, nil))

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then
    error("tests failed")
end
