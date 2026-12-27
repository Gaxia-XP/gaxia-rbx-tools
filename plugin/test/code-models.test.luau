-- The code-models kit (skills/mesh-modeling/kit) on a fake AssetService. An upload can't be taken back, so what
-- Workshop.upload sends, keeps, skips and stops at is checked here. run.mjs puts the two modules in CODEMESH and WORKSHOP.
local passed, failed = 0, 0
local function check(name, ok, detail)
    if ok then passed += 1 else failed += 1; print(`  FAIL {name}{if detail ~= nil then `: {detail}` else ""}`) end
end
local V3 = Vector3.new
local WHITE = Color3.new(1, 1, 1)
local enums = setmetatable({}, { __index = function(_, k) return setmetatable({}, { __index = function(_, v) return `{k}.{v}` end }) end })

-- An instance with the few members the kit calls.
local function node(name, class, kids)
    local attributes = {}
    local n = { Name = name, kids = kids or {} }
    for _, kid in n.kids do kid.Parent = n; n[kid.Name] = kid end
    function n:IsA(c) return c == class end
    function n:FindFirstChild(want) for _, kid in n.kids do if kid.Name == want then return kid end end return nil end
    function n:GetAttribute(k) return attributes[k] end
    function n:SetAttribute(k, v) attributes[k] = v end
    function n:Clone()
        local copy = {}
        for i, kid in n.kids do copy[i] = kid:Clone() end
        local c = node(name, class, copy)
        c.module = n.module
        return c
    end
    return n
end

-- ── CodeMesh ──
local function square(extra)
    -- a unit square facing +Y, and points that no face uses
    local points = { V3(0, 1, 0), V3(0, 1, 1), V3(1, 1, 1), V3(1, 1, 0) }
    for _, p in extra or {} do table.insert(points, p) end
    return { points = points, faces = { { 1, 2, 3, 4 } }, colors = { WHITE }, tints = {}, normals = {} }
end
local made
local function newMesh()
    made = { vertices = {}, colors = {}, normals = {}, triangles = 0 }
    local m = { made = made }
    function m:AddVertex(p) table.insert(made.vertices, p) return #made.vertices end
    function m:AddNormal(n) table.insert(made.normals, n) return #made.normals end
    function m:AddColor(c, a) table.insert(made.colors, { c, a }) return #made.colors end
    function m:AddTriangle(a, b, c) assert(a and b and c, "a triangle on a missing vertex") made.triangles += 1 return made.triangles end
    function m:SetFaceNormals() end
    function m:SetFaceColors() end
    function m:Destroy() m.destroyed = true end
    return m
end
local assets = { CreateEditableMesh = newMesh }
local game = { GetService = function() return assets end }
local CodeMesh = CODEMESH({ Parent = {} }, function() return {} end, game, enums, {}, {}, {})

local size, centre = CodeMesh.bounds(square({ V3(9, 9, 9) }))
check("bounds: a point no face uses doesn't count", size == V3(1, 0.05, 1) and centre == V3(0.5, 1, 0.5), `{size.X} {size.Y} {size.Z}`)
CodeMesh.mesh(square({ V3(9, 9, 9) }), "////A")
check("mesh: that point is no vertex either", #made.vertices == 4 and made.triangles == 2, #made.vertices)
check("mesh: a lit white point stays white", made.colors[1][1] == WHITE and made.colors[1][2] == 1)
check("mesh: faces point where the shape says", made.normals[1].Y > 0.99, made.normals[1].Y)
CodeMesh.mesh(square(), "AAAA")
check("mesh: a dark point is black", made.colors[1][1].R == 0)
local floor = square()
floor.shadow = true
CodeMesh.mesh(floor, "A///")
check("mesh: on the floor shadow, light means see-through", made.colors[1][2] == 1 and made.colors[2][2] == 0)
local ok, why = pcall(CodeMesh.mesh, square(), "///", "Lid")
check("mesh: shadows of another version are refused by name", not ok and string.find(why, "Lid: 4 points but 3 shadow values", 1, true) ~= nil, why)

-- ── Workshop ──
-- A place with the model "Box" in parts A, B, C; `answer(name)` is what an upload of that part gives back.
local function place(answer, broken)
    local calls, clock = {}, { now = 0 }
    local shapes = { A = square(), B = square(), C = square() }
    local source = { shapes = {}, looks = { "Plain", "Gold" } }
    for part in shapes do source.shapes[part] = function() return shapes[part] end end
    local shade = node("Shade", "ModuleScript")
    local box = node("Box", "ModuleScript", { shade })
    local codeMesh, kitScript = node("CodeMesh", "ModuleScript"), node("Workshop", "ModuleScript")
    box.module, shade.module = source, { A = "////", B = "////", C = "////" }
    codeMesh.module = {
        mesh = newMesh, bounds = CodeMesh.bounds,
        assemble = function(from, name, look, make)
            local model = node(name, "Model")
            for part, maker in from.shapes do make(part, maker(look)) end
            function model:PivotTo() end
            function model:GetFullName() return `Workspace.{name}` end
            return model
        end,
    }
    node("CodeModels", "Folder", { box, codeMesh, kitScript, node("Sculpt", "ModuleScript") })
    local service = {
        CreateAssetAsync = function(_, mesh, kind, o)
            clock.now += 3
            table.insert(calls, { name = o.Name, owner = `{o.CreatorType} {o.CreatorId}`, kind = kind })
            return answer(o.Name)
        end,
        CreateMeshPartAsync = function(_, content) return { from = content } end,
    }
    local function require(m)
        if broken and m.Name == "Box" then error("oops", 0) end
        return m.module or {}
    end
    local realOs = os
    os = { clock = function() return clock.now end } -- a slow upload, without the wait
    local folder = node("CodeModelsPreview", "Folder")
    local workshop = WORKSHOP(kitScript, require, { GetService = function() return service end }, enums, { fromAssetId = function(id) return id end }, {},
        { new = function(p) return p end }, node("Workspace", "Workspace", { folder }))
    return { workshop = workshop, calls = calls, box = box, shapes = shapes, restore = function() os = realOs end }
end
local OWNER = { type = "User", id = 7 }
local nextId = 100
local function success() nextId += 1 return "CreateAssetResult.Success", nextId end
local function count(t) local n = 0 for _ in t do n += 1 end return n end

local p = place(success)
local sent, said = pcall(p.workshop.upload, "Box")
check("upload: nothing goes up without an owner", not sent and #p.calls == 0 and string.find(said, "say who owns the meshes", 1, true) ~= nil, said)
check("finished: refuses while nothing is uploaded", count(p.workshop.finished("Box").parts) == 3)
local r = p.workshop.upload("Box", OWNER)
check("upload: one Mesh per part, for the owner that was named", #p.calls == 3 and p.calls[1].owner == "AssetCreatorType.User 7" and p.calls[1].kind == "AssetType.Mesh", p.calls[1].owner)
check("upload: reports the ids", count(r.uploaded) == 3 and r.left == 0 and r.error == nil)
r = p.workshop.upload("Box", OWNER)
check("upload: a second call sends nothing", #p.calls == 3 and count(r.kept) == 3 and count(r.uploaded) == 0, #p.calls)
local f = p.workshop.finished("Box")
check("finished: builds from the kept ids", f.error == nil and count(f.ids) == 3 and f.ids.A ~= f.ids.B, f.error)
p.shapes.B.colors[1] = Color3.new(1, 0, 0)
f = p.workshop.finished("Box")
check("finished: a part that changed is out of date", f.error ~= nil and f.parts.B == "changed since its upload" and count(f.parts) == 1)
r = p.workshop.upload("Box", OWNER)
check("upload: only the changed part goes up again", #p.calls == 4 and count(r.uploaded) == 1 and r.uploaded.B ~= nil, #p.calls)
r = p.workshop.upload("Box", OWNER, "Gold")
check("upload: another look keeps its own ids", #p.calls == 7 and p.box:GetAttribute("Mesh_A_Gold") ~= p.box:GetAttribute("Mesh_A"), #p.calls)
local GROUP = { type = "Group", id = 9 }
local moved = place(success)
moved.workshop.upload("Box", OWNER)
moved.box:SetAttribute("Mesh_B", (string.gsub(moved.box:GetAttribute("Mesh_B"), "User 7", "Group 9")))
f = moved.workshop.finished("Box")
check("finished: parts of two owners don't make one model", f.error ~= nil and f.parts.A == "User 7" and f.parts.B == "Group 9", f.error)
r = moved.workshop.upload("Box", GROUP)
check("upload: another owner gets every part it doesn't have", count(r.uploaded) == 2 and count(r.kept) == 1 and r.kept.B ~= nil
    and moved.calls[5].owner == "AssetCreatorType.Group 9" and moved.workshop.finished("Box").error == nil, count(r.uploaded))
local seen = place(success)
seen.workshop.upload("Box", OWNER)
local function noticed(name, change, undo)
    change(seen.shapes.A)
    check(`finished: notices {name}`, seen.workshop.finished("Box").error ~= nil)
    undo(seen.shapes.A)
    check(`finished: {name} undone is the upload again`, seen.workshop.finished("Box").error == nil)
end
local RED, GREEN = Color3.new(1, 0, 0), Color3.new(0, 0.5, 0)
seen.shapes.A.colors[1] = RED
seen.workshop.upload("Box", OWNER)
noticed("red made dark green", function(s) s.colors[1] = GREEN end, function(s) s.colors[1] = RED end)
noticed("a face turned around", function(s) s.faces[1] = { 1, 4, 3, 2 } end, function(s) s.faces[1] = { 1, 2, 3, 4 } end)
noticed("an exact normal", function(s) s.normals[2] = V3(0, 1, 0) end, function(s) s.normals[2] = nil end)
noticed("a tint on another point", function(s) s.tints[3] = RED end, function(s) s.tints[3] = nil end)
local broken = place(success, true)
sent, said = pcall(broken.workshop.preview, "Box")
check("preview: names the model that doesn't run", not sent and string.find(said, "Box doesn't run: oops", 1, true) ~= nil, said)
check("upload: a look the model doesn't have", not pcall(p.workshop.upload, "Box", OWNER, "Silver") and #p.calls == 7)
p.restore()

p = place(function() return "CreateAssetResult.PermissionDenied", nil end)
r = p.workshop.upload("Box", OWNER)
check("upload: stops at the first refusal", #p.calls == 1 and string.find(r.error, "PermissionDenied", 1, true) ~= nil and r.stopped_at ~= nil, #p.calls)
check("upload: a refused part keeps no id", count(p.workshop.finished("Box").parts) == 3)
p.restore()

p = place(function() error("not enabled") end)
r = p.workshop.upload("Box", OWNER)
check("upload: an error is reported, not thrown", #p.calls == 1 and string.find(r.error, "not enabled", 1, true) ~= nil)
p.restore()

-- 8 parts at 3 s each: the call ends in time and says how many are left
p = place(success)
for i = 1, 5 do
    local shape = square()
    p.box.module.shapes[`D{i}`] = function() return shape end
end
r = p.workshop.upload("Box", OWNER)
check("upload: a long one stops in time", #p.calls == 7 and r.left == 1, `{#p.calls} {r.left}`)
r = p.workshop.upload("Box", OWNER)
check("upload: and the next call goes on", #p.calls == 8 and r.left == 0 and count(r.kept) == 7, #p.calls)
p.restore()

-- ── the models that ship ──
-- A change in Sculpt or in a model that adds, drops or reorders points needs a new bake (code-models/bake.py).
local luauType = type
type = function(v) -- a Color3 or Vector3 of the mocks is no list
    local mt = if luauType(v) == "table" then getmetatable(v) else nil
    return if mt and rawget(mt, "__type") then "userdata" else luauType(v)
end
local kit = KIT({ GetService = function() return assets end })
for _, name in { "Cactus", "FatCat", "TukTuk" } do
    local model, shades = kit(name), kit(`{name}.Shade`)
    for part, make in model.shapes do
        local s = make()
        local triangles = 0
        for _, face in s.faces do triangles += #face - 2 end
        check(`{name}.{part}: a colour per face, inside Studio's limits`, #s.colors == #s.faces and triangles <= 20000 and #s.points <= 60000, triangles)
        if shades[part] then check(`{name}.{part}: baked for this shape`, #shades[part] == #s.points, `{#s.points} points, {#shades[part]} shadow values`) end
    end
    for part in shades do check(`{name}: Shade has a part {part} that exists`, model.shapes[part] ~= nil) end
    for _, group in model.bake do
        for _, part in group.parts do check(`{name}: {part} is baked`, shades[part] ~= nil) end
    end
end

print(`{passed} passed, {failed} failed`)
if failed > 0 then error("code-models tests failed") end
