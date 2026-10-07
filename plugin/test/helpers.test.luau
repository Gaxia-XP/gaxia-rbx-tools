local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end
local function near(a, b) return math.abs(a - b) < 1e-3 end
local function same(a, b)
    if type(a) ~= type(b) then return false end
    if type(a) ~= "table" then return a == b end
    for k, v in pairs(a) do if not same(v, b[k]) then return false end end
    for k in pairs(b) do if a[k] == nil then return false end end
    return true
end

-- parsePath: the names in a path
local function names(path)
    local out = {}
    for _, seg in ipairs(parsePath(path)) do
        table.insert(out, seg.name)
    end
    return out
end
check("split dotted", same(names("Workspace.Map.Floor"), { "Workspace", "Map", "Floor" }))
check("split bracket dq", same(names('Workspace["a.b"].c'), { "Workspace", "a.b", "c" }))
check("split bracket sq", same(names("Workspace['x.y']"), { "Workspace", "x.y" }))
check("split bracket middle", same(names('A["b.c"]["d"].e'), { "A", "b.c", "d", "e" }))
check("split single", same(names("Workspace"), { "Workspace" }))

-- colors
local c = toColor3("#FF8800")
check("hex", c and near(c.R, 1) and near(c.G, 0x88 / 255) and near(c.B, 0))
local c2 = toColor3("#abc")
check("short hex", c2 and near(c2.R, 0xaa / 255) and near(c2.B, 0xcc / 255))
local c3 = toColor3({ 255, 128, 0 })
check("rgb 255", c3 and near(c3.G, 128 / 255))
local c4 = toColor3({ 1, 0.5, 0 })
check("rgb unit", c4 and near(c4.G, 0.5))
check("named", toColor3("red") ~= nil and toColor3("Red") ~= nil)
check("bad color", toColor3("nope") == nil and toColor3({ 1, 2 }) == nil)
check("hex8", toColor3("#FF880080") ~= nil)

-- vectors / udims
local v = toVector3({ 1, 2, 3 })
check("vec3 list", v and v.X == 1 and v.Z == 3)
check("vec3 obj", toVector3({ x = 1, y = 2, z = 3 }).Y == 2)
check("vec3 num", toVector3(2).Z == 2)
local u = toUDim2({ 0.5, 10, 0.25, 20 })
check("udim2 4", u and u.X.Scale == 0.5 and u.Y.Offset == 20)
local u2 = toUDim2({ scale = { 1, 1 } })
check("udim2 scale", u2 and u2.X.Scale == 1 and u2.Y.Scale == 1 and u2.X.Offset == 0)
local u3 = toUDim2({ offset = { 200, 50 } })
check("udim2 offset", u3 and u3.X.Offset == 200 and u3.Y.Offset == 50)
check("udim2 bad", toUDim2({ 1, 2 }) == nil)
check("udim num", toUDim(8).Offset == 8)

-- cframe
local cf = toCFrame({ position = { 1, 2, 3 }, rotation = { 0, 90, 0 } })
check("cframe pos rot", cf and cf.X == 1 and near(cf.ry, math.rad(90)))
check("cframe list", toCFrame({ 4, 5, 6 }).Y == 5)

-- ranges & sequences
check("range num", toNumberRange(3).Min == 3 and toNumberRange(3).Max == 3)
local r = toNumberRange({ 5, 1 })
check("range sorted", r.Min == 1 and r.Max == 5)
local ns = toNumberSequence(0.5)
check("seq const", ns.Keypoints[1].Value == 0.5)
local ns2 = toNumberSequence({ 0, 1 })
check("seq two", ns2.Keypoints[1].Time == 0 and ns2.Keypoints[#ns2.Keypoints].Time == 1 and ns2.Keypoints[2].Value == 1)
local ns3 = toNumberSequence({ { 0.2, 1 }, { 0.8, 0 } })
check("seq pairs padded", ns3 and ns3.Keypoints[1].Time == 0 and ns3.Keypoints[#ns3.Keypoints].Time == 1 and #ns3.Keypoints == 4)
local ns4 = toNumberSequence({ 0, 0.5, 1 })
check("seq three", ns4 and near(ns4.Keypoints[2].Time, 0.5))
local cs = toColorSequence("#FFFFFF")
check("cseq const", cs and #cs.Keypoints == 2)
local cs2 = toColorSequence({ "#FF0000", "#0000FF" })
check("cseq list", cs2 and near(cs2.Keypoints[2].Value.B, 1))
local cs3 = toColorSequence({ { 0, "#FF0000" }, { 0.5, "#00FF00" }, { 1, "#0000FF" } })
check("cseq pairs", cs3 and #cs3.Keypoints == 3 and near(cs3.Keypoints[2].Time, 0.5))
local cs4 = toColorSequence({ { 0.3, "#FF0000" } })
check("cseq single pair", cs4 ~= nil)
local cs5 = toColorSequence({ 1, 0, 0 })
check("cseq rgb list = one color", cs5 and near(cs5.Keypoints[1].Value.R, 1))

-- enums, fonts, assets
check("enum exact", enumFrom(Enum.Material, "Neon") == Enum.Material.Neon)
check("enum case", enumFrom(Enum.Material, "smoothplastic") == Enum.Material.SmoothPlastic)
check("enum bad", enumFrom(Enum.Material, "Lava") == nil)
check("enum number", enumFrom(Enum.Material, 2) == Enum.Material.Neon)
check("font enum", toFont("GothamBold") ~= nil)
local f = toFont({ family = "Gotham", weight = "Bold" })
check("font table", f and f.Weight == Enum.FontWeight.Bold)
check("asset num", assetUrl(123) == "rbxassetid://123")
check("asset str", assetUrl("456") == "rbxassetid://456")
check("asset url untouched", assetUrl("rbxassetid://1") == nil)

-- attributes
local a, e = coerceAttribute({ type = "Color3", value = "#ff8800" })
check("attr color", e == nil and typeof(a) == "Color3")
local a2, e2 = coerceAttribute({ 1, 2, 3 })
check("attr list needs type", a2 == nil and e2 ~= nil)
check("attr prim", coerceAttribute(5) == 5 and coerceAttribute("x") == "x" and coerceAttribute(true) == true)
local a3 = coerceAttribute({ type = "Vector3", value = { 1, 2, 3 } })
check("attr vec3", typeof(a3) == "Vector3")

-- serializeValue
check("ser color", serializeValue(Color3.fromRGB(255, 136, 0)) == "#FF8800")
check("ser vec", same(serializeValue(Vector3.new(1.23456, 2, 3)), { 1.235, 2, 3 }))
check("ser nan", serializeValue(0 / 0) == tostring(0 / 0))
check("ser inf", serializeValue(math.huge) == tostring(math.huge))

-- instance set can't overwrite an existing script's Source (script write/edit
-- guard that); a script that isn't parented yet (instance create) can get one.
local fakeScript = { Source = "old", Parent = {}, IsA = function(_, c) return c == "LuaSourceContainer" end }
local okSet, setErr = setProperty(fakeScript, "Source", "new")
check("set Source refused on an existing script", okSet == false and string.find(setErr, "script write", 1, true) ~= nil and fakeScript.Source == "old", setErr)
fakeScript.Parent = nil
okSet = setProperty(fakeScript, "Source", "new")
check("set Source allowed before parenting", okSet == true and fakeScript.Source == "new")

-- script text helpers
local s1, n1 = plainReplace("a.b a.b", "a.b", "x", true)
check("replace all", s1 == "x x" and n1 == 2)
local s2, n2 = plainReplace("a.b a.b", "a.b", "x", false)
check("replace first", s2 == "x a.b" and n2 == 1)
local s3 = plainReplace("100%", "%", "%%", true)
check("replace percent", s3 == "100%%")
check("count plain", countPlain("(x)(x)", "(x)") == 2)
local w = lintSource("wait(1)\ntask.wait(1)\nx:connect(f)\nlocal p = Instance.new(\"Part\", workspace)\n-- wait(2)\nspawn(f)")
check("lint count", #w == 4, table.concat(w, " | "))
check("lint no task.wait", not string.find(table.concat(w, "\n"), "line 2"))
local wi = lintSource("local ok = Remote:InvokeClient(player)\nlocal r = Remote:InvokeServer()")
check("lint InvokeClient (R9)", #wi == 1 and string.find(wi[1], "line 1: InvokeClient", 1, true) ~= nil, table.concat(wi, " | "))

-- base64
local function b64(s)
    local b = buffer.fromstring(s)
    return base64(b)
end
check("b64 empty", b64("") == "")
check("b64 f", b64("f") == "Zg==")
check("b64 fo", b64("fo") == "Zm8=")
check("b64 foo", b64("foo") == "Zm9v")
check("b64 foobar", b64("foobar") == "Zm9vYmFy")
check("b64 binary", b64("\0\255\128") == "AP+A")

-- syntax check
local ok1 = syntaxCheck("local x = 1", "t")
local ok2, msg2, line2 = syntaxCheck("local x = \nlocal y = 2\nif then", "t")
check("syntax ok", ok1 == true)
check("syntax bad", ok2 == false and line2 ~= nil, msg2)


-- voxels: planVoxels + voxelBox
local pal = { R = true, G = true }
local boxes, cells, unknown = planVoxels({ { "RR.", "RRG", "..X" } }, pal, true)
check("voxel cells", cells == 5, cells)
check("voxel unknown", unknown.X == true)
check("voxel boxes", #boxes == 2, #boxes)
local rbox
for _, b in ipairs(boxes) do if b.c == "R" then rbox = b end end
check("voxel R merged 2x2", rbox and rbox.w == 2 and rbox.h == 2 and rbox.r0 == 1)
local sz, ctr = voxelBox(rbox, 1, Vector3.new(0, 0, 0), true)
-- rows=3; R covers rows 1-2 (top two) and columns 1-2: centers x = 0 and -1, y = 2 and 1
check("voxel box size", sz.X == 2 and sz.Y == 2 and sz.Z == 1)
check("voxel box center", near(ctr.X, -0.5) and near(ctr.Y, 1.5) and near(ctr.Z, 0), `{ctr.X},{ctr.Y},{ctr.Z}`)
-- 3D layers: identical boxes on consecutive layers merge upward
local b3 = planVoxels({ { "RR", "RR" }, { "RR", "RR" }, { "G." } }, pal, false)
check("voxel layers merged", #b3 == 2, #b3)
local tall
for _, b in ipairs(b3) do if b.c == "R" then tall = b end end
check("voxel layer depth", tall and tall.d == 2)
local s3, c3 = voxelBox(tall, 2, Vector3.new(10, 0, 0), false)
check("voxel layer size", s3.X == 4 and s3.Y == 4 and s3.Z == 4, `{s3.X},{s3.Y},{s3.Z}`)
check("voxel layer center", near(c3.X, 9) and near(c3.Y, 1) and near(c3.Z, 1), `{c3.X},{c3.Y},{c3.Z}`)

-- contrast
check("contrast bw", near(contrastRatio(Color3.new(1, 1, 1), Color3.new(0, 0, 0)), 21))
check("contrast same", near(contrastRatio(Color3.new(0.5, 0.5, 0.5), Color3.new(0.5, 0.5, 0.5)), 1))
-- style tokens: typed by the props that use them
check("token hex", typeof(tokenValue("#FF0000", nil)) == "Color3")
local tu = tokenValue({ 0.05, 0 }, "UDim")
check("token udim from its use", typeof(tu) == "UDim" and tu.Scale == 0.05 and tu.Offset == 0)
local tn, te = tokenValue({ 0.05, 0 }, nil)
check("token list needs a use", tn == nil and type(te) == "string")
check("token alias", tokenValue("$Other", "Color3") == "$Other")
check("token number", tokenValue(12, "number") == 12)
check("token bad number", select(2, tokenValue("x", "number")) ~= nil)
check("token plain string", tokenValue("Hello", nil) == "Hello")
-- pathOf and resolvePath: every node of a tree with duplicate, dotted,
-- bracketed, literal "Item[1]", both-quote, empty and #-prefixed names
-- resolves back from its path (the Instance tree is newMockTree, mocks.luau).
do
    game = newMockTree()
    local ws = game:GetService("Workspace")
    local function make(class, name, parent)
        local inst = Instance.new(class)
        inst.Name = name
        inst.Parent = parent
        return inst
    end
    local kit = make("Model", "Kit", ws)
    local names = { "Part", "Part", "Part", "Part[2]", "Cube.001", "Cube.001", "a[b]", "]", "Item", "Item", "Item[1]", "Item[1]",
        'say "hi" it\'s', 'it\'s "a.b"', 'x"]y.z', "", "", "#tag", "#tag.x", 'a"]b\']c' }
    local made = {}
    for _, name in ipairs(names) do
        local m = make("Model", name, kit)
        table.insert(made, m)
        make("Part", "Part", m)
        make("Part", "Part", m)
        make("Part", name, m)
    end
    make("Model", "Kit", ws) -- a second Kit: the roots get [n] as well
    local all = ws:GetDescendants()
    local bad = {}
    for _, inst in ipairs(all) do
        local p = pathOf(inst)
        if resolvePath(p) ~= inst then
            table.insert(bad, tostring(p))
        end
    end
    check("every path reads back to its instance", #bad == 0 and #all == 82, table.concat(bad, " | "))
    check("path: every same-named sibling gets [n], 1-based", pathOf(kit) == "Workspace.Kit[1]" and pathOf(made[1]) == "Workspace.Kit[1].Part[1]" and pathOf(made[3]) == "Workspace.Kit[1].Part[3]", pathOf(made[3]))
    check("path: [n] beside a sibling literally named Part[2] is quoted", pathOf(made[2]) == 'Workspace.Kit[1]["Part"][2]' and pathOf(made[4]) == 'Workspace.Kit[1]["Part[2]"]', pathOf(made[2]))
    check("path: dotted name", pathOf(made[5]) == 'Workspace.Kit[1]["Cube.001"][1]', pathOf(made[5]))
    check("path: literal Item[1] and Item", pathOf(made[9]) == 'Workspace.Kit[1]["Item"][1]' and pathOf(made[11]) == 'Workspace.Kit[1]["Item[1]"][1]', pathOf(made[11]))
    check("path: a name with both quotes and no dot stays plain", pathOf(made[13]) == 'Workspace.Kit[1].say "hi" it\'s', pathOf(made[13]))
    check("path: the quote the name doesn't use", pathOf(made[15]) == "Workspace.Kit[1]['x\"]y.z']", pathOf(made[15]))
    check("path: empty and # names", pathOf(made[16]) == 'Workspace.Kit[1][""][1]' and pathOf(made[18]) == 'Workspace.Kit[1]["#tag"]', pathOf(made[18]))
    check("path: a name no quote can hold starts its path at its id", string.match(pathOf(made[20]) :: string, "^#i%w+%-%w+$") ~= nil
        and string.match(pathOf(made[20]:GetChildren()[1]) :: string, "^#i%w+%-%w+%.Part%[1%]$") ~= nil, pathOf(made[20]))
    check("path: unique names stay plain", pathOf(made[7].Parent) == "Workspace.Kit[1]" and pathOf(ws) == "Workspace" and pathOf(game) == "game")
    -- literal first: "Item[1]" is the child named so, not the first Item; "Part[1]" has no such child
    check("resolve: a literal name wins over the index", resolvePath('Workspace.Kit[1]["Item[1]"][2]') == made[12] and resolvePath("Workspace.Kit[1].Part[1]") == made[1])
    check("resolve: an index past the end is nothing", resolvePath("Workspace.Kit[1].Part[9]") == nil and resolvePath("Workspace.Kit[3]") == nil)
    check("resolve: game. prefix and services", resolvePath("game.Workspace.Kit[2]") ~= nil and resolvePath("Workspace") == ws and resolvePath("") == game)
end

-- parsePath: [n] after a name or a quoted segment; #id leads a path only
do
    local s = parsePath("Workspace.M.Part[2]")
    check("parse index", #s == 3 and s[3].name == "Part" and s[3].index == 2 and s[3].literal == "Part[2]")
    s = parsePath('Workspace["a.b"][3].c')
    check("parse quoted index", #s == 3 and s[2].name == "a.b" and s[2].index == 3 and s[2].literal == nil and s[3].name == "c")
    s = parsePath("#i3k-3fa9c1.Handle")
    check("parse id", #s == 2 and s[1].id == "i3k-3fa9c1" and s[2].name == "Handle")
    s = parsePath("Workspace.#tag")
    check("parse # later is a name", #s == 2 and s[2].id == nil and s[2].name == "#tag")
    s = parsePath("#Hitbox.Weld")
    check("parse a leading #name that isn't an id is a name", #s == 2 and s[1].id == nil and s[1].name == "#Hitbox")
end

-- distinctTargets (generalised from instance delete): each instance once, a
-- warning naming the paths that reached one instance
do
    local ws = game:GetService("Workspace")
    local a, b = Instance.new("Part"), Instance.new("Part")
    a.Name, b.Name = "A", "B"
    a.Parent, b.Parent = ws, ws
    local u, w = distinctTargets({ a, a, b }, { "Workspace.A", "#i1-3fa9c1", "Workspace.B" })
    check("targets each once", #u == 2 and u[1] == a and u[2] == b, #u)
    check("targets repeat warned", #w == 1 and string.find(w[1], "Workspace.A, #i1-3fa9c1: 2 paths reach one instance (Workspace.A)", 1, true) ~= nil, w[1])
    u, w = distinctTargets({ a, b })
    check("targets distinct quiet", #u == 2 and #w == 0, w[1])
end
-- ui lint spacing: rects {l, t, r, b} as drawn
local function R(l, t, r, b) return { l = l, t = t, r = r, b = b } end
local function grownBy(r, by) return R(r.l - by, r.t - by, r.r + by, r.b + by) end
-- Two buttons 10 px apart as boxes, each with a 6 px outer stroke: they overlap as drawn.
check("crowded strokes overlap", crowdedGap(grownBy(R(0, 0, 100, 60), 6), grownBy(R(110, 0, 210, 60), 6), 12) == -2)
check("crowded apart", crowdedGap(R(0, 0, 100, 60), R(112, 0, 212, 60), 12) == nil)
check("crowded close", crowdedGap(R(0, 0, 100, 60), R(105, 0, 205, 60), 12) == 5)
check("crowded inside", crowdedGap(R(0, 0, 100, 60), R(10, 10, 40, 40), 12) == nil)
-- A badge over a card's corner overlaps half of itself on both axes: deliberate.
check("crowded badge", crowdedGap(R(0, 0, 200, 120), R(190, -10, 210, 10), 12) == nil)
-- Two labels in a row overlapping by 8 px of 100: a collision.
check("crowded labels", crowdedGap(R(0, 0, 100, 20), R(92, 0, 192, 20), 12) == -8)
check("crowded just under", crowdedGap(R(0, 0, 100, 60), R(111, 0, 211, 60), 12) == 11)
check("gap apart", rectGap(R(0, 0, 10, 10), R(20, 0, 30, 10)) == 10)
check("contains", rectContains(R(0, 0, 100, 100), R(0.5, 10, 100.5, 20)) and not rectContains(R(0, 0, 10, 10), R(5, 5, 15, 15)))
-- A 100 px button with a 6 px outer stroke and a 40 px dice icon.
local box, inner, outer = R(0, 0, 100, 100), R(0, 0, 100, 100), R(-6, -6, 106, 106)
local touchMsg = nearEdge(box, inner, outer, R(30, 1, 70, 41), 4, 12)
check("near edge touch", touchMsg ~= nil and string.find(touchMsg, "touches the top edge") ~= nil, touchMsg)
check("near edge break-out ok", nearEdge(box, inner, outer, R(30, -20, 70, 20), 4, 12) == nil)
local grazeMsg = nearEdge(box, inner, outer, R(30, -10, 70, 30), 4, 12)
check("near edge graze", grazeMsg ~= nil and string.find(grazeMsg, "grazes the top edge") ~= nil, grazeMsg)
check("near edge inside", nearEdge(box, inner, outer, R(30, 10, 70, 50), 4, 12) == nil)
check("near edge overlay", nearEdge(box, inner, outer, R(0, 0, 100, 100), 4, 12) == nil)
local besideMsg = nearEdge(box, inner, outer, R(110, 20, 150, 60), 4, 12)
check("near edge beside close", besideMsg ~= nil and string.find(besideMsg, "4 px beside its right edge") ~= nil, besideMsg)
check("near edge beside clear", nearEdge(box, inner, outer, R(130, 20, 170, 60), 4, 12) == nil)
-- Along a scroll axis the sides don't count: scrolled content runs under them (A2 §2).
check("near edge scroll Y top", nearEdge(box, inner, outer, R(30, 1, 70, 41), 4, 12, "Y") == nil)
check("near edge scroll Y graze", nearEdge(box, inner, outer, R(30, -10, 70, 30), 4, 12, "Y") == nil)
check("near edge scroll X top", nearEdge(box, inner, outer, R(30, 1, 70, 41), 4, 12, "X") ~= nil)
check("near edge scroll X beside", nearEdge(box, inner, outer, R(110, 20, 150, 60), 4, 12, "X") == nil)
check("near edge scroll Y beside", nearEdge(box, inner, outer, R(110, 20, 150, 60), 4, 12, "Y") ~= nil)
check("near edge scroll Y left", nearEdge(box, inner, outer, R(1, 30, 41, 70), 4, 12, "Y") ~= nil)
check("near edge scroll XY", nearEdge(box, inner, outer, R(1, 1, 41, 41), 4, 12, "XY") == nil)
-- Inner stroke: content must clear the stroke drawn inside the box.
check("near edge inner stroke", nearEdge(box, R(4, 4, 96, 96), box, R(30, 5, 70, 45), 4, 12) ~= nil)
-- "[E] Roll" squeezed left in a wide prompt pill.
local pill = paddingIssues(R(0, 0, 300, 60), R(10, 15, 120, 45), 12, false)
check("padding lopsided", #pill >= 1 and string.find(pill[1], "180 px on the right") ~= nil, table.concat(pill, " | "))
check("padding centred", #paddingIssues(R(0, 0, 300, 60), R(60, 15, 240, 45), 12, false) == 0)
local uneven = paddingIssues(R(0, 0, 200, 60), R(6, 10, 180, 50), 12, false)
check("padding uneven", #uneven == 1 and string.find(uneven[1], "left/right padding 6 / 20 px") ~= nil, table.concat(uneven, " | "))
local narrow = paddingIssues(R(0, 0, 400, 60), R(140, 15, 260, 45), 12, false)
check("padding half empty", #narrow == 1 and string.find(narrow[1], "fills 30%%") ~= nil, table.concat(narrow, " | "))
check("padding band", #paddingIssues(R(0, 0, 400, 60), R(140, 15, 260, 45), 12, true) == 0)
local third = paddingIssues(R(0, 0, 300, 60), R(10, 15, 200, 45), 12, false)
check("padding a third empty", #third == 1 and string.find(third[1], "10 px empty on the left, 100 px on the right of 300 px") ~= nil, table.concat(third, " | "))
local under = paddingIssues(R(0, 0, 400, 60), R(110, 15, 290, 45), 12, false)
check("padding under half", #under == 1 and string.find(under[1], "fills 45%%") ~= nil, table.concat(under, " | "))
check("spacing numbers", SPACING.gap == 12 and SPACING.floor == 4 and SPACING.touch == 4 and SPACING.breakOut == 0.25)
-- A1: every UIStroke on an element counts. Entries are {th, mode, where, text}.
local so, si, sa = strokeSpan({ { th = 2, mode = "Contextual", where = "Outer", text = true }, { th = 6, mode = "Border", where = "Outer", text = true } })
check("strokes text and box", so == 6 and si == 0 and sa == 2, `{so} {si} {sa}`)
so, si, sa = strokeSpan({ { th = 2, mode = "Border", where = "Inner" }, { th = 3, mode = "Border", where = "Outer" }, { th = 5, mode = "Border", where = "Outer" } })
check("strokes stacked", so == 5 and si == 2 and sa == 0, `{so} {si} {sa}`)
so, si, sa = strokeSpan({ { th = 5, mode = "Border", where = "Outer" }, { th = 3, mode = "Border", where = "Outer" } })
check("strokes widest first", so == 5 and si == 0 and sa == 0, `{so} {si} {sa}`)
so, si, sa = strokeSpan({ { th = 4, mode = "Border", where = "Center" } })
check("strokes centre", so == 2 and si == 2 and sa == 0, `{so} {si} {sa}`)
so, si, sa = strokeSpan({ { th = 3, mode = "Contextual", where = "Outer", text = false } })
check("strokes contextual on a frame", so == 3 and si == 0 and sa == 0, `{so} {si} {sa}`)
so, si, sa = strokeSpan({})
check("strokes none", so == 0 and si == 0 and sa == 0, `{so} {si} {sa}`)
-- A1: siblings of one list or grid that each draw their own fill or stroke may sit 6 px apart at 1080p, 2 px at 640x360.
check("sibling gap list 1080p", siblingGap(1080, true, true, true) == 6)
check("sibling gap list phone", siblingGap(360, true, true, true) == 2)
check("sibling gap list bare row", siblingGap(1080, true, true, false) == 12)
check("sibling gap outside a list", siblingGap(1080, false, true, true) == 12)
check("sibling gap phone floor", siblingGap(360, false, true, true) == 4)
check("list rows 6 px apart", crowdedGap(R(0, 0, 300, 50), R(0, 56, 300, 106), siblingGap(1080, true, true, true)) == nil)
check("list rows 5 px apart", crowdedGap(R(0, 0, 300, 50), R(0, 55, 300, 105), siblingGap(1080, true, true, true)) == 5)
check("list spacing numbers", SPACING.listGap == 6 and SPACING.listFloor == 2)
print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then error("tests failed") end
