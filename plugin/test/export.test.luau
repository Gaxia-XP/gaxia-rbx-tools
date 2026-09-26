-- ui export helpers: role tags from names, value keys, and inferring a style
-- sheet from exported elements. Plain Luau, so the same chunk also runs
-- inside Studio.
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
local function ruleOf(sheet, selector)
    for _, r in ipairs(sheet.rules) do
        if r.selector == selector then
            return r
        end
    end
    return nil
end
local function selectors(sheet)
    local out = {}
    for _, r in ipairs(sheet.rules) do
        table.insert(out, r.selector)
    end
    return table.concat(out, " | ")
end
local function has(list, x)
    return list ~= nil and table.find(list, x) ~= nil
end
-- An exported element as exportCollect describes it.
local function node(class, name, parent, look, extra)
    local n = {
        class = class, name = name, parent = parent, style = class ~= "ScreenGui" and class ~= "Folder",
        unique = true, look = look or {}, tags = {}, components = {},
    }
    for k, v in pairs(extra or {}) do
        n[k] = v
    end
    return n
end

-- float32 noise
check("tidy number", tidyValue(0.800000011920929) == 0.8)
check("tidy nested", tidyValue({ 0.30000001192092896, { a = 0.1000000014901 } })[2].a == 0.1)

-- names -> tags
check("pascal", pascal("buy_button 2") == "BuyButton2")
check("pascal keeps caps", pascal("HUD") == "HUD")
check("role from name", roleTag("BuyButton") == "BuyButton")
check("role drops number", roleTag("Slot12") == "Slot")
check("role snake case", roleTag("shop_panel") == "ShopPanel")
check("role generic", roleTag("TextLabel") == nil and roleTag("Frame2") == nil and roleTag("button") == nil)
check("role digit first", roleTag("1st") == nil)
check("role non-ascii", roleTag("ปุ่มซื้อ") == nil and roleTag("ปุ่ม2") == nil)
check("role empty", roleTag("") == nil)

-- value keys
check("key order-free", valueKey({ family = "A", weight = "Bold" }) == valueKey({ weight = "Bold", family = "A" }))
check("key lists", valueKey({ 0, 8 }) == valueKey({ 0, 8 }) and valueKey({ 0, 8 }) ~= valueKey({ 8, 0 }))
check("key types", valueKey(1) ~= valueKey("1") and valueKey(true) ~= valueKey("true"))
check("key nested", valueKey({ { 0, "#FFFFFF" }, { 1, "#000000" } }) ~= valueKey({ { 0, "#FFFFFF" }, { 1, "#000001" } }))

-- class rules take what every element of a class shares, except geometry
local white = "#FFFFFF"
local font = { family = "rbxasset://fonts/families/GothamSSm.json", weight = "Bold", style = "Normal" }
local s = inferSheet({
    node("ScreenGui", "Shop"),
    node("Frame", "Panel", 1, { Size = { 0.5, 0, 0.6, 0 }, BackgroundColor3 = "#1E2433" }),
    node("TextLabel", "Title", 2, { TextColor3 = white, FontFace = font, TextSize = 32, Size = { 1, 0, 0.2, 0 } }),
    node("TextLabel", "Price", 2, { TextColor3 = white, FontFace = font, TextSize = 18, Size = { 1, 0, 0.2, 0 } }),
})
local tl = ruleOf(s, "TextLabel")
check("class rule shares", tl ~= nil and tl.props.TextColor3 == white and tl.props.FontFace ~= nil and tl.props.TextSize == nil, selectors(s))
check("class rule skips geometry", tl ~= nil and tl.props.Size == nil)
check("role rules", ruleOf(s, ".Title") ~= nil and ruleOf(s, ".Title").props.TextSize == 32 and ruleOf(s, ".Price").props.TextSize == 18)
check("role keeps geometry", ruleOf(s, ".Title") ~= nil and ruleOf(s, ".Title").props.Size ~= nil)
check("one element: no class rule", ruleOf(s, "Frame") == nil and ruleOf(s, ".Panel") ~= nil and ruleOf(s, ".Panel").props.BackgroundColor3 == "#1E2433")
check("tags", has(s.tags[3], "Title") and has(s.tags[4], "Price") and s.tags[1] == nil)
check("single uses stay literal", next(s.tokens) == nil)
check("class rules first", s.rules[1].selector == "TextLabel", selectors(s))
check("deterministic", selectors(s) == selectors(inferSheet({
    node("ScreenGui", "Shop"),
    node("Frame", "Panel", 1, { Size = { 0.5, 0, 0.6, 0 }, BackgroundColor3 = "#1E2433" }),
    node("TextLabel", "Title", 2, { TextColor3 = white, FontFace = font, TextSize = 32, Size = { 1, 0, 0.2, 0 } }),
    node("TextLabel", "Price", 2, { TextColor3 = white, FontFace = font, TextSize = 18, Size = { 1, 0, 0.2, 0 } }),
})))

-- components become ::pseudo rules; layouts never go class-wide
s = inferSheet({
    node("ScreenGui", "Shop"),
    node("TextButton", "Buy", 1, { BackgroundColor3 = "#22C55E" }, { components = {
        { class = "UICorner", props = {} },
        { class = "UIStroke", props = { Thickness = 2, Color = "#0F172A" } },
        { class = "UIListLayout", props = { Padding = { 0, 4 } } },
    } }),
    node("TextButton", "Sell", 1, { BackgroundColor3 = "#EF4444" }, { components = {
        { class = "UICorner", props = {} },
        { class = "UIStroke", props = { Thickness = 2, Color = "#334155" } },
        { class = "UIListLayout", props = { Padding = { 0, 4 } } },
    } }),
})
local corner = ruleOf(s, "TextButton::UICorner")
check("class pseudo without props", corner ~= nil and corner.props == nil, selectors(s))
check("class pseudo shares", ruleOf(s, "TextButton::UIStroke") ~= nil and ruleOf(s, "TextButton::UIStroke").props.Thickness == 2 and ruleOf(s, "TextButton::UIStroke").props.Color == nil)
check("role pseudo rest", ruleOf(s, ".Buy::UIStroke") ~= nil and ruleOf(s, ".Buy::UIStroke").props.Color == "#0F172A" and ruleOf(s, ".Sell::UIStroke").props.Color == "#334155")
check("no role corner once the class has it", ruleOf(s, ".Buy::UICorner") == nil)
check("layouts stay per role", ruleOf(s, "TextButton::UIListLayout") == nil and ruleOf(s, ".Buy::UIListLayout") ~= nil and ruleOf(s, ".Buy::UIListLayout").props.Padding[2] == 4)

-- a lone component still needs its rule, even with no props
s = inferSheet({ node("ScreenGui", "G"), node("Frame", "Card", 1, {}, { components = { { class = "UICorner", props = {} } } }) })
check("pseudo kept without props", ruleOf(s, ".Card::UICorner") ~= nil and has(s.tags[2], "Card"), selectors(s))

-- repeated names share a role; the rest goes to variant tags
s = inferSheet({
    node("ScreenGui", "Inv"),
    node("Frame", "Grid", 1, { Size = { 1, 0, 1, 0 } }),
    node("Frame", "Card", 2, { Size = { 0.3, 0, 0.3, 0 }, Position = { 0.05, 0, 0, 0 } }, { unique = false }),
    node("Frame", "Card", 2, { Size = { 0.3, 0, 0.3, 0 }, Position = { 0.35, 0, 0, 0 } }, { unique = false }),
    node("Frame", "Card", 2, { Size = { 0.3, 0, 0.3, 0 }, Position = { 0.7, 0, 0, 0 } }, { unique = false }),
})
check("role shares", ruleOf(s, ".Card") ~= nil and valueKey(ruleOf(s, ".Card").props.Size) == valueKey({ 0.3, 0, 0.3, 0 }), selectors(s))
check("variants", ruleOf(s, ".Card.Card1") ~= nil and ruleOf(s, ".Card.Card3") ~= nil and ruleOf(s, ".Card.Card2").props.Position[1] == 0.35, selectors(s))
check("variant tags", has(s.tags[3], "Card") and has(s.tags[3], "Card1") and has(s.tags[5], "Card3"))

-- unique names take #Name
s = inferSheet({
    node("ScreenGui", "Bar"),
    node("ImageButton", "Slot1", 1, { Size = { 0, 64, 0, 64 }, Position = { 0, 4, 0, 0 } }),
    node("ImageButton", "Slot2", 1, { Size = { 0, 64, 0, 64 }, Position = { 0, 74, 0, 0 } }),
})
check("role from numbered names", ruleOf(s, ".Slot") ~= nil, selectors(s))
check("#Name when unique", ruleOf(s, "#Slot2") ~= nil and ruleOf(s, "#Slot2").props.Position[2] == 74)
check("no variant tag for #Name", has(s.tags[2], "Slot") and not has(s.tags[2], "Slot1"))

-- generic names take their parent's role
s = inferSheet({
    node("ScreenGui", "Shop"),
    node("TextButton", "Buy", 1, { BackgroundColor3 = "#22C55E" }),
    node("TextLabel", "TextLabel", 2, { TextSize = 20 }),
})
check("generic name", ruleOf(s, ".BuyLabel") ~= nil and ruleOf(s, ".BuyLabel").props.TextSize == 20, selectors(s))

-- classic theme tokens, and colors used by two rules
s = inferSheet({
    node("ScreenGui", "Hud"),
    node("Frame", "Top", 1, { BackgroundColor3 = "#1E2433" }, { themed = { BackgroundColor3 = "surface" } }),
    node("Frame", "Bottom", 1, { BackgroundColor3 = "#1E2433", BorderColor3 = "#FF0000" }, { themed = { BackgroundColor3 = "surface" } }),
    node("TextLabel", "Score", 2, { TextColor3 = "#FF0000" }),
})
check("theme token", s.tokens.Surface == "#1E2433" and ruleOf(s, "Frame") ~= nil and ruleOf(s, "Frame").props.BackgroundColor3 == "$Surface", selectors(s))
check("repeated color token", s.tokens.BottomBorder == "#FF0000" and ruleOf(s, ".Bottom").props.BorderColor3 == "$BottomBorder" and ruleOf(s, ".Score").props.TextColor3 == "$BottomBorder")
s = inferSheet({
    node("ScreenGui", "G"),
    node("Frame", "Card", 1, {}, { components = { { class = "UICorner", props = { CornerRadius = { 0, 12 } }, themed = { CornerRadius = "radius" } } } }),
})
check("component theme token", valueKey(s.tokens.Radius) == valueKey({ 0, 12 }) and ruleOf(s, ".Card::UICorner").props.CornerRadius == "$Radius")
s = inferSheet({
    node("ScreenGui", "G"),
    node("Frame", "A", 1, { BackgroundColor3 = "#111111" }, { themed = { BackgroundColor3 = "bg" } }),
    node("TextLabel", "B", 1, { TextColor3 = "#111111" }),
    node("TextLabel", "C", 1, { TextColor3 = "#111111" }),
})
check("a themed value stays apart from the same literal", ruleOf(s, ".A").props.BackgroundColor3 == "$Bg" and ruleOf(s, "TextLabel").props.TextColor3 == "#111111", selectors(s))

-- tags already on elements stay theirs
s = inferSheet({
    node("ScreenGui", "Menu"),
    node("TextLabel", "Title", 1, { TextSize = 40 }),
    node("TextLabel", "Subtitle", 1, { TextSize = 20 }, { tags = { "Title" } }),
})
check("role renamed past an existing tag", ruleOf(s, ".Title") == nil and ruleOf(s, ".TitleStyle") ~= nil and has(s.tags[2], "TitleStyle"), selectors(s))
s = inferSheet({ node("ScreenGui", "Menu"), node("TextButton", "Buy", 1, { TextSize = 40 }, { tags = { "Buy" } }) })
check("the element's own tag is reused", ruleOf(s, ".Buy") ~= nil, selectors(s))

-- containers and the root are structure only
s = inferSheet({ node("ScreenGui", "G", nil, { DisplayOrder = 5 }), node("Folder", "F", 1) })
check("unstyled nodes", #s.rules == 0 and next(s.tags) == nil)

local summary = ("%d passed, %d failed"):format(passed, failed)
print(summary)
if failed > 0 and not STYLE_TESTS_RETURN then
    error("tests failed")
end
return { summary = summary, failures = failures }
