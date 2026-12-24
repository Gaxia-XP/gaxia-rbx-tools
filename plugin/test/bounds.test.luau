-- The box a part fills: a union's geometry can lie far from its Position
-- (numbers from a generated barrel: ExtentsCFrame 20.3 studs along the part's X).
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail ~= nil and (": " .. tostring(detail)) or ""))
    end
end
local function near(a, b) return math.abs(a - b) < 1e-3 end
local function at(v, x, y, z) return near(v.X, x) and near(v.Y, y) and near(v.Z, z) end

local function inst(class, isPart, kids)
    return {
        Name = class, ClassName = class, Color = Color3.new(1, 0, 0), Transparency = 0,
        IsA = function(_, c) return c == class or (isPart and c == "BasePart") end,
        GetDescendants = function() return kids or {} end,
        GetChildren = function() return kids or {} end,
        FindFirstChildWhichIsA = function() return nil end,
    }
end
-- A part whose geometry sits at `offset` in its own frame (zero for all but unions).
local function part(class, cf, size, offset)
    local p = inst(class, true)
    p.CFrame, p.Size, p.Position = cf, size, cf.Position
    p.ExtentsCFrame, p.ExtentsSize = cf * CFrame.new(offset.X, offset.Y, offset.Z), size
    return p
end

local upright = CFrame.new(40, -18.75, 0) * CFrame.Angles(0, 0, math.rad(90)) -- the part's X is the world's Y
local stave = part("UnionOperation", upright, Vector3.new(0.4, 4, 4), Vector3.new(20.325, 0, 0))

-- computeBounds
local mn, mx, n = computeBounds(stave)
check("a union's bounds follow its extents", at(mn, 38, 1.375, -2) and at(mx, 42, 1.775, 2) and n == 1, tostring(mn.Y) .. ".." .. tostring(mx.Y))
local lid = part("Part", CFrame.new(40, 4.9, 0), Vector3.new(4, 0.2, 4), Vector3.zero)
local t = boundsTable(inst("Model", false, { stave, lid }))
check("a model's height is what shows", near(t.size[2], 3.625) and near(t.min[2], 1.375) and t.parts == 2, t.size[2])
local turned = part("Part", CFrame.new(1, 2, 3) * CFrame.Angles(0, math.rad(90), 0), Vector3.new(6, 2, 4), Vector3.zero)
mn, mx = computeBounds(turned)
check("a centred part keeps its box", at(mn, -1, 1, 0) and at(mx, 3, 3, 6))

-- partMesh: a union converts as the box it fills
local m = partMesh(stave, CFrame.new(40, 0, 0), {})
local lo, hi = m.P[1], m.P[1]
for _, p in m.P do
    lo, hi = lo:Min(p), hi:Max(p)
end
check("a converted union stays where it shows", at(lo, -2, 1.375, -2) and at(hi, 2, 1.775, 2), lo.Y)

-- aroundParts: what a mesh rests on
local home = inst("Model", false, { stave })
home.Parent = {}
local probe = { P = { Vector3.new(0, 1.5, 0), Vector3.new(0, 2.5, 0) } }
local got = aroundParts(home, "Other", {}, probe, CFrame.new(40, 0, 0))
check("a union beside a mesh is in reach", got and #got == 1 and got[1].F ~= nil and #got[1].F > 0, got and got[1].F and #got[1].F)
-- too far for its faces: its box only
got = aroundParts(home, "Other", {}, probe, CFrame.new(40, 90, 0))
local y0, y1 = math.huge, -math.huge
for _, p in got[1].P do
    y0, y1 = math.min(y0, p.Y), math.max(y1, p.Y)
end
check("a far union's box is where it shows", near(y0, 1.375 - 90) and near(y1, 1.775 - 90), y0)

-- duplicates: a copy is one; a union that fills the same box off another Position may be another shape
local function union(off: number): any
    local u: any = part("UnionOperation", CFrame.new(40 - off, 0, 0), Vector3.new(6, 6, 1), Vector3.new(off, 0, 0))
    local isA = u.IsA
    u.IsA = function(s, c) return c == "PartOperation" or isA(s, c) end
    return u
end
local function keyOf(p: any): string return dupKey(dupKind(p), p.ExtentsCFrame, p.ExtentsSize) end
check("a copied union is a duplicate", keyOf(union(20)) == keyOf(union(20)))
check("unions with one box and two Positions aren't", keyOf(union(20)) ~= keyOf(union(-20)))

local seat: any = part("Seat", CFrame.new(0, 0, 0), Vector3.one, Vector3.zero)
seat.Shape = { Name = "Block" }
seat.IsA = function(_, c) return c == "Seat" or c == "Part" or c == "BasePart" end
check("a seat in a part isn't a duplicate", dupKind(seat) == "Seat:Block", dupKind(seat))

print(("bounds: %d passed, %d failed"):format(passed, failed))
if failed > 0 then error("tests failed") end
