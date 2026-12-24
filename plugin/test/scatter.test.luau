-- build scatter against a fake place: flat ground at y = 0 and parts that are 2 studs
-- high wherever a copy stands. A ray hits the highest thing its filter doesn't leave out.
local passed, failed = 0, 0
local function check(name: string, ok: any, detail: any?)
    if ok then
        passed += 1
    else
        failed += 1
        print(`FAIL {name}{if detail ~= nil then ": " .. tostring(detail) else ""}`)
    end
end

local function under(inst: any, list: { any }): boolean
    while inst do
        if table.find(list, inst) then
            return true
        end
        inst = inst.Parent
    end
    return false
end

-- Fresh place; `groundIn` "map" puts the ground inside the folder Map.
local copies: { any } = {}
local names: { [string]: any } = {}
local function reset(groundIn: string?)
    table.clear(copies)
    workspace = { Name = "Workspace" }
    local map = { Name = "Map", Parent = workspace }
    local ground = { Name = "Ground", Parent = if groundIn == "map" then map else workspace }
    names = {
        Workspace = workspace, Map = map,
        Tree = { Name = "Tree", Parent = workspace, IsA = function(_: any, c: string): boolean return c == "PVInstance" end },
    }
    workspace.Raycast = function(_: any, origin: any, _dir: any, params: any): any
        for _, c in copies do
            if c.Parent and not under(c, params.FilterDescendantsInstances) then
                return { Position = Vector3.new(origin.X, 2, origin.Z), Normal = Vector3.new(0, 1, 0), Material = Enum.Material.Plastic }
            end
        end
        if under(ground, params.FilterDescendantsInstances) then
            return nil
        end
        return { Position = Vector3.new(origin.X, 0, origin.Z), Normal = Vector3.new(0, 1, 0), Material = Enum.Material.Plastic }
    end
end
RaycastParams = { new = function(): any
    return { AddToFilter = function(self: any, inst: any) table.insert(self.FilterDescendantsInstances, inst) end }
end }
Random = { new = function(seed: number): any
    math.randomseed(seed)
    return {
        NextNumber = function(_: any, a: number, b: number): number return a + (b - a) * math.random() end,
        NextInteger = function(_: any, a: number, b: number): number return math.random(a, b) end,
    }
end }
Enum.RaycastFilterType = { Exclude = "Exclude" }

function resolveMany(paths: { string }): ({ any }, { string })
    local out = {}
    for _, p in paths do table.insert(out, names[p]) end
    return out, {}
end
function resolvePath(p: string): any return names[p] end
function pathOf(i: any): string return i.Name end
function withRecording(_: string, fn: () -> any): any return fn() end
function computeBounds(_: any): any return nil end
function cloneOf(_: any): any
    local copy: any = { Name = "Tree", at = nil }
    copy.IsA = function() return false end
    copy.GetPivot = function() return CFrame.new(0, 0, 0) end
    copy.PivotTo = function(self: any, cf: any) self.at = cf.Position end
    table.insert(copies, copy)
    return copy
end

local function scatter(parent: string?): any
    return handlers.build_scatter({ templates = { "Tree" }, min = { 0, -5, 0 }, max = { 50, 20, 50 }, count = 8, seed = 1, random_rotation = false, parent = parent })
end

reset()
local r = scatter("Workspace")
check("parent Workspace: every copy placed", r.placed == 8 and r.note == nil, r.placed)
local high = 0
for _, c in copies do high = math.max(high, c.at.Y) end
check("parent Workspace: none stands on another copy", high == 0, high)

reset()
r = scatter("Map")
check("a folder: every copy placed", r.placed == 8, r.placed)

reset("map")
r = scatter("Map")
check("ground inside the parent: nothing placed, and the note says why", r.placed == 0 and string.find(r.note, "Ground inside parent (Map)", 1, true) ~= nil, r.note)

print(`scatter: {passed} passed, {failed} failed`)
if failed > 0 then
    error("scatter tests failed", 0)
end
