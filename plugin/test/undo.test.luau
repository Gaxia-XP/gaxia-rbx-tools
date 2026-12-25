-- instance delete and build group followed by an undo, against the Instance-tree mock in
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

print(`undo: {passed} passed, {failed} failed`)
if failed > 0 then
    error("undo tests failed", 0)
end
