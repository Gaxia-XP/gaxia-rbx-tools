-- instance delete, build group, uikit retheme, script sync's class change and mesh create
-- replace, each followed by an undo, against the Instance-tree mock in
-- mocks.luau with Studio's history as measured on 2026-12-25: undo puts back an instance
-- whose Parent became nil, but not a destroyed one, and not one that was moved into a
-- container outside the place.
local passed, failed = 0, 0
local function check(name: string, ok: any, detail: any?)
    if ok then
        passed += 1
    else
        failed += 1
        print(`FAIL {name}{if detail ~= nil then ": " .. tostring(detail) else ""}`)
    end
end

local function part(name: string, parent: any): any
    return tree.new("Part", name, parent)
end

do
    local box = part("Box", workspace)
    local lid = part("Lid", box)
    tree.startHistory()
    local r = handlers.instance_delete({ paths = { "Workspace.Box" } })
    check("delete: gone from the place", r.deleted == 1 and box.Parent == nil, r.deleted)
    tree.undo()
    check("delete, undo: back with its child", box.Parent == workspace and lid.Parent == box)
end

do
    local box = part("Crate", workspace)
    local lid = part("Lid", box)
    tree.startHistory()
    local r = handlers.instance_delete({ paths = { "Workspace.Crate", "Workspace.Crate.Lid" } })
    check("delete a parent and its child: both counted", r.deleted == 2 and box.Parent == nil, r.deleted)
    tree.undo()
    check("delete a parent and its child, undo: the child is still in it", box.Parent == workspace and lid.Parent == box)
end

do
    local a, b = part("A", workspace), part("B", workspace)
    tree.startHistory()
    local r = handlers.build_group({ paths = { "Workspace.A", "Workspace.B" }, name = "Pair", primary = "Workspace.A" })
    local pair = workspace:FindFirstChild("Pair")
    check("group: both parts are in it", r.count == 2 and pair ~= nil and a.Parent == pair and b.Parent == pair and pair.PrimaryPart == a, r.error or r.warning)
    tree.undo()
    check("group, undo: the parts are back where they were", a.Parent == workspace and b.Parent == workspace)
    check("group, undo: the group is gone", pair.Parent == nil)
end

-- uikit retheme: what someone added to the GUI by hand moves into the new tree.
do
    local starter = game:GetService("StarterGui")
    local shop = tree.new("Folder", "Shop", starter)
    shop:SetAttribute("GaxiaKit", "Panel")
    shop:SetAttribute("GaxiaKit_Spec", "{}")
    shop:SetAttribute("GaxiaKit_Nodes", "List\nGone")
    local list = tree.new("Folder", "List", shop)
    list:SetAttribute("GaxiaKit", "Group")
    -- two with one name: each must reach the new tree
    local badge, twin = tree.new("Folder", "Badge", list), tree.new("Folder", "Badge", list)
    local inner = tree.new("Folder", "Inner", badge)
    local kit = { GaxiaKit = "Group" }
    tree.startHistory()
    local r = handlers.kit_retheme({ theme = "candy-night", root = { container = "StarterGui", name = "Shop", nodes = {
        { id = "Shop", class = "Folder", name = "Shop", attrs = { GaxiaKit = "Panel", GaxiaKit_Spec = "{}" } },
        { id = "List", class = "Folder", name = "List", parent = "Shop", attrs = kit },
        { id = "Gone", class = "Folder", name = "Gone", parent = "Shop", attrs = kit },
    } } })
    local new = starter:FindFirstChild("Shop")
    local newList = new and new:FindFirstChild("List")
    check("retheme: the new tree is in, the old one out", r.ok and new ~= shop and shop.Parent == nil and #starter:GetChildren() == 1, r.error)
    check("retheme: both hand-made children moved into it", newList and badge.Parent == newList and twin.Parent == newList and inner.Parent == badge)
    check("retheme: what was deleted by hand stays deleted", new and new:FindFirstChild("Gone") == nil)
    tree.undo()
    check("retheme, undo: the old tree is back alone", shop.Parent == starter and #starter:GetChildren() == 1)
    check("retheme, undo: the hand-made children are back in it", badge.Parent == list and twin.Parent == list and inner.Parent == badge)
end

-- script sync: a script whose class changed is replaced, and its children move to the new one.
do
    local folder = tree.new("Folder", "Game", workspace)
    local old = tree.new("Script", "Foo", folder)
    local extra = tree.new("Folder", "Extra", old)
    local deep = tree.new("Folder", "Deep", extra)
    local function sync(): any
        return handlers.sync_apply({ token = "t", expect_seq = 0, ops = {
            { op = "replace", path = { "Workspace", "Game", "Foo" }, class = "ModuleScript", source = "return 1", expect = "hash" },
        } })
    end
    tree.startHistory()
    local r = sync()
    local new = folder:FindFirstChild("Foo")
    check("sync replace: the new script took the children", r.ok and not r.failed and new.ClassName == "ModuleScript" and extra.Parent == new and old.Parent == nil, r.failed and r.failed[1])
    tree.undo()
    check("sync replace, undo: the old script is back alone", old.Parent == folder and #folder:GetChildren() == 1)
    check("sync replace, undo: its children are back in it", extra.Parent == old and deep.Parent == extra)

    -- A child that won't move: everything goes back.
    local stuck = tree.new("Folder", "Stuck", old)
    tree.state(stuck).locked = true
    local create, fresh = Instance.new, nil :: any
    Instance.new = function(class: string): any
        fresh = create(class)
        return fresh
    end
    r = sync()
    Instance.new = create
    check("sync replace that fails: said so", r.failed ~= nil and string.find(r.failed[1], "was undone", 1, true) ~= nil, r.failed and r.failed[1])
    check("sync replace that fails: the new script is out, not destroyed", fresh.Parent == nil and not tree.state(fresh).destroyed)
    check("sync replace that fails: the old script is alone, with its children", #folder:GetChildren() == 1 and old.Parent == folder and extra.Parent == old and stuck.Parent == old)
end

-- mesh create replace: a joint inside the source that holds another part moves onto the mesh.
do
    local box, post = part("Src", workspace), part("Post", workspace)
    local weld = tree.new("WeldConstraint", "Weld", box)
    weld.Part0, weld.Part1 = box, post
    tree.startHistory()
    local r = handlers.mesh_create({ from = "Workspace.Src", replace = true })
    local mesh = workspace:FindFirstChild("Src")
    check("mesh replace: the joint moved onto the mesh", not r.error and mesh ~= box and box.Parent == nil and weld.Parent == mesh and weld.Part0 == mesh and weld.Part1 == post, r.error)
    tree.undo()
    check("mesh replace, undo: the source is back, the mesh is gone", box.Parent == workspace and mesh.Parent == nil)
    check("mesh replace, undo: the joint is back in the source", weld.Parent == box)
end

print(`undo: {passed} passed, {failed} failed`)
if failed > 0 then
    error("undo tests failed", 0)
end
