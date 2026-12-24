-- Oriented boxes (Geometry.luau): overlap by separating axes, containment, slab rays, construction.
local H = require("./harness")
local Geometry = require("../../pathfinder/Geometry")
local check, near = H.check, H.near
local v = vector.create

local unit = Geometry.box(v(0, 0, 0), v(1, 1, 1))
check("unit boxes touching at a face overlap", Geometry.overlaps(unit, Geometry.box(v(1, 0, 0), v(1, 1, 1))))
check("unit boxes 0.01 apart don't", not Geometry.overlaps(unit, Geometry.box(v(1.01, 0, 0), v(1, 1, 1))))
check("a box inside another overlaps", Geometry.overlaps(Geometry.box(v(0, 0, 0), v(10, 10, 10)), unit))

-- turned 45 degrees: the axis-aligned bounds overlap, the boxes don't
local diamond = Geometry.box(v(1.2, 0, 1.2), v(1, 1, 1), 45)
check("turned box: bounds overlap but the boxes don't", not Geometry.overlaps(unit, diamond))
-- its near edge is the line x + z = 2c - 0.707: past the corner (x + z = 1) at c = 0.9, over it at c = 0.8
check("turned box: still apart at 0.9", not Geometry.overlaps(unit, Geometry.box(v(0.9, 0, 0.9), v(1, 1, 1), 45)))
check("turned box: moved closer, they do", Geometry.overlaps(unit, Geometry.box(v(0.8, 0, 0.8), v(1, 1, 1), 45)))

-- containment
check("contains the centre", Geometry.contains(unit, v(0, 0, 0)))
check("contains a face point", Geometry.contains(unit, v(0.5, 0, 0)))
check("doesn't contain a point outside", not Geometry.contains(unit, v(0.6, 0, 0)))
check("turned box contains along its own axis", Geometry.contains(diamond, v(1.2 + 0.69, 0, 1.2)))

-- rays: entry fraction and the entry face's normal
local slab = Geometry.box(v(0, 0, 0), v(4, 2, 4))
local t, n = Geometry.ray(v(0.5, 11, 0.5), v(0, -20, 0), slab)
check("ray from above hits the top halfway", near(t, 0.5, 1e-6), t)
check("top normal is up", n ~= nil and near(n.x, 0, 1e-6) and near(n.y, 1, 1e-6) and near(n.z, 0, 1e-6), n)
t, n = Geometry.ray(v(-10, 0, 0), v(20, 0, 0), slab)
check("ray from the side hits the -x face", near(t, 0.4, 1e-6) and n ~= nil and near(n.x, -1, 1e-6), `{t} {n}`)
check("ray from inside gives nil", Geometry.ray(v(0, 0, 0), v(0, -20, 0), slab) == nil)
check("ray that stops short gives nil", Geometry.ray(v(0.5, 11, 0.5), v(0, -5, 0), slab) == nil)
check("ray that passes beside gives nil", Geometry.ray(v(5, 11, 0), v(0, -20, 0), slab) == nil)

-- pitched 30 degrees: the top face tilts
local pitched = Geometry.box(v(0, 0, 0), v(10, 1, 10), 0, 30)
check("pitched 30: up axis", near(pitched.up.x, 0, 1e-3) and near(pitched.up.y, 0.866, 1e-3) and near(math.abs(pitched.up.z), 0.5, 1e-3), pitched.up)
t, n = Geometry.ray(v(0, 10, 0), v(0, -20, 0), pitched)
check("pitched 30: ray from above meets the tilted top", n ~= nil and near(n.y, 0.866, 1e-3) and near(math.abs(n.z), 0.5, 1e-3), n)
local yawed = Geometry.box(v(0, 0, 0), v(1, 1, 1), 90)
check("yaw 90 turns right toward -z", near(yawed.right.x, 0, 1e-6) and near(yawed.right.z, -1, 1e-6), yawed.right)

-- fromAxes and flat
local f = Geometry.fromAxes(v(1, 2, 3), v(2, 2, 2), v(1, 0, 0), v(0, 1, 0), v(0, 0, 1))
check("fromAxes keeps the centre and size", f.center == v(1, 2, 3) and f.size == v(2, 2, 2))
check("flat drops y", Geometry.flat(v(1, 2, 3)) == v(1, 0, 3))

H.done()
