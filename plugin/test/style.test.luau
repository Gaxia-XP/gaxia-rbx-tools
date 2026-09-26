-- Style selector helpers (ui style / ui lint). Plain Luau: no Roblox types,
-- so the same chunk also runs inside Studio.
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
local function parse(s)
    return (parseSelector(s))
end

-- compounds, combinators, groups
local g = parse(".Panel")
check("tag", g and #g == 1 and #g[1] == 1 and g[1][1].tags[1] == "Panel")
local p = parse("TextButton.Buy#Buy1:Hover::UICorner")[1][1]
check("compound", p.class == "TextButton" and p.tags[1] == "Buy" and p.names[1] == "Buy1" and p.states[1] == "Hover" and p.pseudo == "UICorner")
g = parse(".Panel > .Row >> TextButton")
check("combinators", #g[1] == 3 and g[1][1].comb == nil and g[1][2].comb == ">" and g[1][3].comb == ">>")
g = parse("Frame, TextLabel ,TextButton")
check("groups", #g == 3 and g[3][1].class == "TextButton")
check("hyphen tag", parse(".Component-Pane")[1][1].tags[1] == "Component-Pane")
check("digit name", parse("#1")[1][1].names[1] == "1")
check("one long tag", parse(".BuyTextButton")[1][1].tags[1] == "BuyTextButton")
check("attr", parse("Frame[Visible = true]")[1][1].attrs[1] == "Visible = true")

-- nested (relative) selectors, as the engine and Roblox's own sheets write them
check("leading child", parse("> .Kid")[1][1].comb == ">")
check("leading desc", parse(">> ImageLabel")[1][1].comb == ">>")
check("state only", parse(":hover")[1][1].states[1] == "hover")
check("query ref", parse("@Roomy > .Panel")[1][1].queries[1] == "Roomy")
local q = parse("::StyleQuery #Roomy")
check("query definition", q and #q[1] == 1 and q[1][1].pseudo == "StyleQuery" and q[1][1].pseudoName == "Roomy")

-- bare spaces: the engine matches nothing and reports nothing
local g1, e1, sp1 = parseSelector(".Panel .Buy")
check("space parsed", g1 ~= nil and e1 == nil and #sp1 == 1 and g1[1][2].comb == " ")
check("space fixed", fixSelectorSpaces(".Panel .Buy", sp1) == ".Panel >> .Buy")
local _, _, sp2 = parseSelector(".A  .B, .C .D")
check("spaces fixed", fixSelectorSpaces(".A  .B, .C .D", sp2) == ".A >> .B, .C >> .D")
local _, _, sp3 = parseSelector(" .A > .B >> .C ")
check("spaces around combinators", #sp3 == 0)
local g4, _, sp4 = parseSelector(">> .Header ::UIPadding")
check("space before pseudo attaches", #sp4 == 0 and g4[1][1].comb == ">>" and g4[1][1].pseudo == "UIPadding")
check("space after ::", parse(":: UIPadding")[1][1].pseudo == "UIPadding")
local _, _, sp5 = parseSelector("::StyleQuery #Roomy")
check("pseudo name is no space", #sp5 == 0)

-- errors
for _, bad in ipairs({ "..Buy", ".Buy >", "Frame >>> X", "#", ".A,", ", .A", "", "   ", ".A > , .B", "Frame::", ".A $", ".A::UICorner::UIStroke", ".A > > .B", "[x", ".A:" }) do
    local ok, e = parseSelector(bad)
    check("rejects " .. bad, ok == nil and type(e) == "string", e)
end

-- specificity: #Name 100, .tag / :State / @Query / [attr] 10, Class 1, capped at 9 each; groups take the max
local function spec(s)
    return selectorSpecificity(parse(s))
end
check("spec class", spec("TextButton") == 1)
check("spec tag", spec(".Buy") == 10)
check("spec name", spec("#Close") == 100)
check("spec state", spec(".Buy:Hover") == 20)
check("spec compound", spec("TextButton.Buy") == 11)
check("spec chain", spec(".Card > TextButton.Buy") == 21)
check("spec pseudo ignored", spec(".Panel::UICorner") == 10)
check("spec group max", spec("Frame, .Card, #Shop") == 100)
check("spec cap", spec(".a.b.c.d.e.f.g.h.i.j.k") == 90)

-- nesting: a leading combinator relates to the parent's elements; no combinator means the same element
local function nest(parent, child)
    return nestSelector(parse(parent), parse(child))
end
check("nest child", querySelectorOf(nest(".Scr", "> .Kid")) == ".Scr > .Kid")
check("nest desc", querySelectorOf(nest(".Scr", ">> .Kid")) == ".Scr >> .Kid")
check("nest same element", querySelectorOf(nest(".Scr", ".Kid")) == ".Scr.Kid")
check("nest pseudo", querySelectorOf(nest("TextButton", "::UIShadow")) == "TextButton")
check("nest state", querySelectorOf(nest(".Component-DragBar", ":hover")) == ".Component-DragBar")
check("nest query", querySelectorOf(nest(".Screen", "@Roomy > .Panel")) == ".Screen > .Panel")
check("nest query spec", selectorSpecificity(nest(".Screen", "@Roomy > .Panel")) == 30)
check("nest class into tag", querySelectorOf(nest(".Buy", "TextButton")) == "TextButton.Buy")
check("nest groups", querySelectorOf(nest(".A, .B", "> .C")) == ".A > .C, .B > .C")
check("nest chain", querySelectorOf(nest(".Checkbox", ".Checked >> ImageLabel")) == ".Checkbox.Checked >> ImageLabel")
local def = nest(".Screen", "::StyleQuery #Roomy")
check("nest query definition", def[1][1].pseudo == "StyleQuery" and def[1][1].pseudoName == "Roomy")

-- querySelectorOf: what QueryDescendants accepts
check("query plain", querySelectorOf(parse(".Panel > .Row")) == ".Panel > .Row")
check("query drops state", querySelectorOf(parse(".Buy:Hover")) == ".Buy")
check("query drops pseudo", querySelectorOf(parse(".Panel::UICorner")) == ".Panel")
check("query keeps attrs", querySelectorOf(parse("Frame[Visible = true]")) == "Frame[Visible = true]")
check("query groups", querySelectorOf(parse("Frame, TextLabel")) == "Frame, TextLabel")
check("query nothing left", querySelectorOf(parse(":Hover")) == nil)
check("query relative", querySelectorOf(parse("> .Kid")) == nil)
check("query bare query", querySelectorOf(parse("@Roomy > .Panel")) == nil)

-- virtual screens for ui lint
local all, allErrors = screenList({ "all" })
check("screens all", #all == 7 and #allErrors == 0)
local some = screenList({ "phone", "1180x820", "Phone" })
check("screens named, custom, deduped", #some == 2 and some[2].name == "1180x820" and some[2].size[1] == 1180 and some[2].size[2] == 820)
local _, bad = screenList({ "watch" })
check("screens unknown", #bad == 1)
check("screens none", #screenList(nil) == 0)

local summary = ("%d passed, %d failed"):format(passed, failed)
print(summary)
if failed > 0 and not STYLE_TESTS_RETURN then
    error("tests failed")
end
return { summary = summary, failures = failures }
