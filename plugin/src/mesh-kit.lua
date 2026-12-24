-- ---------------------------------------------------------------------------
-- mesh: EditableMesh modeling and sculpting
-- ---------------------------------------------------------------------------
do

-- ---------------------------------------------------------------------------
-- Mesh kit: plain-Luau geometry behind the mesh tool
-- ---------------------------------------------------------------------------
-- A kit mesh is the source of truth while a mesh is edited; the EditableMesh is
-- only how it is shown. P = vertex positions (studs, model space). F = faces of
-- 3 or 4 vertex indices, counter-clockwise seen from the front, so
-- (P[b] - P[a]):Cross(P[c] - P[a]) points out. C and UV hold per-corner colors
-- and UVs parallel to F (nil = none). smooth = auto-smooth angle in degrees
-- (0 = flat shading, 180 = fully smooth). Nothing here touches a service, so
-- plugin/test/run.mjs runs this section under plain Luau.

type KMesh = {
    P: { Vector3 },
    F: { { number } },
    C: { { Color3 } }?,
    UV: { { Vector2 } }?,
    smooth: number,
}
type Weights = { [number]: number }
type FaceSet = { [number]: boolean }

local MeshKit = {}
MeshKit.MAX_TRIS = 20000
MeshKit.MAX_VERTS = 60000
MeshKit.WHITE = Color3.new(1, 1, 1)
-- The color of new color lists and of faces added to a colored mesh.
MeshKit.fill = MeshKit.WHITE
MeshKit.UV0 = Vector2.new(0, 0)

function MeshKit.new(smooth: number?): KMesh
    return { P = {}, F = {}, smooth = smooth or 30 }
end

function MeshKit.copy(m: KMesh): KMesh
    local F = table.create(#m.F)
    for i, f in m.F do
        F[i] = table.clone(f)
    end
    local out: KMesh = { P = table.clone(m.P), F = F, smooth = m.smooth }
    local mc, muv = m.C, m.UV
    if mc then
        local C = table.create(#mc)
        for i, c in mc do
            C[i] = table.clone(c)
        end
        out.C = C
    end
    if muv then
        local U = table.create(#muv)
        for i, u in muv do
            U[i] = table.clone(u)
        end
        out.UV = U
    end
    return out
end

function MeshKit.triCount(m: KMesh): number
    local n = 0
    for _, f in m.F do
        n += #f - 2
    end
    return n
end

function MeshKit.quadCount(m: KMesh): number
    local n = 0
    for _, f in m.F do
        if #f == 4 then
            n += 1
        end
    end
    return n
end

-- Axis-aligned bounds of all vertices (or of the weighted ones).
function MeshKit.bounds(m: KMesh, w: Weights?): (Vector3, Vector3)
    local lo = Vector3.new(math.huge, math.huge, math.huge)
    local hi = -lo
    for i, p in m.P do
        if not w or w[i] then
            lo = lo:Min(p)
            hi = hi:Max(p)
        end
    end
    if lo.X > hi.X then
        return Vector3.zero, Vector3.zero
    end
    return lo, hi
end

-- Twice the area vector of a face; for a quad (p3 - p1) x (p4 - p2), the Newell normal.
function MeshKit.faceNormal(P: { Vector3 }, f: { number }): Vector3
    if #f == 4 then
        return (P[f[3]] - P[f[1]]):Cross(P[f[4]] - P[f[2]])
    end
    local a = P[f[1]]
    return (P[f[2]] - a):Cross(P[f[3]] - a)
end

function MeshKit.faceCenter(P: { Vector3 }, f: { number }): Vector3
    local s = Vector3.zero
    for _, v in f do
        s += P[v]
    end
    return s / #f
end

function MeshKit.unit(v: Vector3, fallback: Vector3?): Vector3
    local len = v.Magnitude
    if len < 1e-12 then
        return fallback or Vector3.new(0, 1, 0)
    end
    return v / len
end

-- Area-weighted vertex normals.
function MeshKit.vertexNormals(m: KMesh): { Vector3 }
    local P = m.P
    local N = table.create(#P, Vector3.zero)
    local faceNormal = MeshKit.faceNormal
    for _, f in m.F do
        local n = faceNormal(P, f)
        for _, v in f do
            N[v] += n
        end
    end
    local unit = MeshKit.unit
    for i, n in N do
        N[i] = unit(n)
    end
    return N
end

-- Unique neighbors of every vertex along face edges.
function MeshKit.neighbors(m: KMesh): { { number } }
    local count = #m.P
    local nb: { { number } } = table.create(count)
    local seen: { { [number]: boolean } } = table.create(count)
    for i = 1, count do
        nb[i] = {}
        seen[i] = {}
    end
    for _, f in m.F do
        local n = #f
        for k = 1, n do
            local a, b = f[k], f[k % n + 1]
            if not seen[a][b] then
                seen[a][b] = true
                table.insert(nb[a], b)
            end
            if not seen[b][a] then
                seen[b][a] = true
                table.insert(nb[b], a)
            end
        end
    end
    return nb
end

-- Undirected edge key; exact because a mesh has fewer than 65536 vertices.
function MeshKit.edgeKey(a: number, b: number): number
    return if a < b then a * 65536 + b else b * 65536 + a
end

-- Edge key -> the faces using that edge.
function MeshKit.edgeFaces(m: KMesh): { [number]: { number } }
    local E: { [number]: { number } } = {}
    local edgeKey = MeshKit.edgeKey
    for fi, f in m.F do
        local n = #f
        for k = 1, n do
            local key = edgeKey(f[k], f[k % n + 1])
            local list = E[key]
            if list then
                table.insert(list, fi)
            else
                E[key] = { fi }
            end
        end
    end
    return E
end

-- Vertices on an open edge (an edge with one face).
function MeshKit.boundaryVerts(m: KMesh): { [number]: boolean }
    local out: { [number]: boolean } = {}
    for key, faces in MeshKit.edgeFaces(m) do
        if #faces == 1 then
            out[key // 65536] = true
            out[key % 65536] = true
        end
    end
    return out
end

-- Fills per-corner colors (white) or UVs (0, 0) for faces that have none yet.
function MeshKit.ensureColors(m: KMesh, fill: Color3?): { { Color3 } }
    local C: { { Color3 } } = m.C or table.create(#m.F)
    m.C = C
    local c = fill or MeshKit.fill
    for i = #C + 1, #m.F do
        C[i] = table.create(#m.F[i], c)
    end
    return C
end

function MeshKit.ensureUV(m: KMesh): { { Vector2 } }
    local U: { { Vector2 } } = m.UV or table.create(#m.F)
    m.UV = U
    for i = #U + 1, #m.F do
        U[i] = table.create(#m.F[i], MeshKit.UV0)
    end
    return U
end

-- Adds a face, dropping repeated corners (collapsed poles and rows). Returns the
-- face index, or nil when fewer than 3 distinct corners remain.
function MeshKit.addFace(m: KMesh, vs: { number }, uvs: { Vector2 }?, colors: { Color3 }?): number?
    local keepV: { number } = {}
    local keepU: { Vector2 } = {}
    local keepC: { Color3 } = {}
    for k, v in vs do
        if not table.find(keepV, v) then
            table.insert(keepV, v)
            if uvs then
                table.insert(keepU, uvs[k])
            end
            if colors then
                table.insert(keepC, colors[k])
            end
        end
    end
    if #keepV < 3 or #keepV > 4 then
        return nil
    end
    if uvs and not m.UV then
        MeshKit.ensureUV(m)
    end
    if colors and not m.C then
        MeshKit.ensureColors(m)
    end
    table.insert(m.F, keepV)
    local mu, mc = m.UV, m.C
    if mu then
        table.insert(mu, if uvs then keepU else table.create(#keepV, MeshKit.UV0))
    end
    if mc then
        table.insert(mc, if colors then keepC else table.create(#keepV, MeshKit.fill))
    end
    return #m.F
end

-- Keeps only the faces for which keep(faceIndex) is true (attributes follow).
function MeshKit.filterFaces(m: KMesh, keep: (number) -> boolean)
    local F: { { number } } = {}
    local C: { { Color3 } }? = if m.C then {} else nil
    local U: { { Vector2 } }? = if m.UV then {} else nil
    local mc, mu = m.C, m.UV
    for i, f in m.F do
        if keep(i) then
            table.insert(F, f)
            if C and mc then
                table.insert(C, mc[i])
            end
            if U and mu then
                table.insert(U, mu[i])
            end
        end
    end
    m.F, m.C, m.UV = F, C, U
end

-- Drops unused vertices and renumbers faces.
function MeshKit.compact(m: KMesh)
    local used = table.create(#m.P, false)
    for _, f in m.F do
        for _, v in f do
            used[v] = true
        end
    end
    local remap = table.create(#m.P, 0)
    local P: { Vector3 } = {}
    for i, p in m.P do
        if used[i] then
            table.insert(P, p)
            remap[i] = #P
        end
    end
    for _, f in m.F do
        for k, v in f do
            f[k] = remap[v]
        end
    end
    m.P = P
end

-- Removes repeated corners and faces without area. Studio crashed on
-- AddTriangle(v, v, v) in 2024, so nothing degenerate reaches EditableMesh.
-- Returns how many faces were dropped.
function MeshKit.clean(m: KMesh): number
    local P = m.P
    local mc, mu = m.C, m.UV
    local before = #m.F
    for i, f in m.F do
        local n = #f
        local k = 1
        while k <= n and n >= 3 do
            if f[k] == f[k % n + 1] then
                table.remove(f, k)
                if mc then
                    table.remove(mc[i], k)
                end
                if mu then
                    table.remove(mu[i], k)
                end
                n -= 1
            else
                k += 1
            end
        end
    end
    local faceNormal = MeshKit.faceNormal
    local lo, hi = MeshKit.bounds(m)
    local scale = math.max((hi - lo).Magnitude, 1e-3)
    local minArea = (scale * 1e-7) ^ 2
    MeshKit.filterFaces(m, function(i)
        local f = m.F[i]
        if #f < 3 or #f > 4 then
            return false
        end
        if #f == 4 and (f[1] == f[3] or f[2] == f[4]) then
            return false
        end
        return faceNormal(P, f).Magnitude > minArea
    end)
    return before - #m.F
end

-- Appends another kit mesh (positions mapped through xf when given).
function MeshKit.append(m: KMesh, other: KMesh, xf: ((Vector3) -> Vector3)?)
    local base = #m.P
    for _, p in other.P do
        table.insert(m.P, if xf then xf(p) else p)
    end
    local oc, ou = other.C, other.UV
    if oc and not m.C then
        MeshKit.ensureColors(m)
    end
    if ou and not m.UV then
        MeshKit.ensureUV(m)
    end
    local mc, mu = m.C, m.UV
    for i, f in other.F do
        local g = table.create(#f)
        for k, v in f do
            g[k] = v + base
        end
        table.insert(m.F, g)
        if mc then
            table.insert(mc, if oc then table.clone(oc[i]) else table.create(#f, MeshKit.fill))
        end
        if mu then
            table.insert(mu, if ou then table.clone(ou[i]) else table.create(#f, MeshKit.UV0))
        end
    end
end

-- Deterministic random numbers in [0, 1) (Park-Miller), same in Studio and tests.
function MeshKit.rng(seed: number?): () -> number
    local s = math.floor(math.abs(seed or 1)) % 2147483646 + 1
    return function()
        s = (s * 48271) % 2147483647
        return (s - 1) / 2147483646
    end
end

-- Fractal noise in about [-0.5, 0.5]; feature size = 1 / freq studs.
function MeshKit.fbm(p: Vector3, freq: number, octaves: number, seed: number): number
    local ox, oy, oz = seed * 0.1234 + 0.5, seed * 0.3217 + 0.25, seed * 0.7131 + 0.75
    local x, y, z = p.X * freq + ox, p.Y * freq + oy, p.Z * freq + oz
    local sum, amp, norm = 0, 1, 0
    for _ = 1, octaves do
        sum += amp * math.noise(x, y, z)
        norm += amp
        amp *= 0.5
        x, y, z = x * 2 + 19.19, y * 2 + 7.31, z * 2 + 3.77
    end
    return sum / norm
end

-- Rotates v about a unit axis through the origin (Rodrigues).
function MeshKit.rotate(v: Vector3, axis: Vector3, angle: number): Vector3
    local c, s = math.cos(angle), math.sin(angle)
    return v * c + axis:Cross(v) * s + axis * (axis:Dot(v) * (1 - c))
end

-- Degrees [rx, ry, rz] applied like Roblox Orientation (Z, then X, then Y).
function MeshKit.orient(v: Vector3, r: Vector3): Vector3
    local rot = MeshKit.rotate
    local d = math.pi / 180
    if r.Z ~= 0 then
        v = rot(v, Vector3.new(0, 0, 1), r.Z * d)
    end
    if r.X ~= 0 then
        v = rot(v, Vector3.new(1, 0, 0), r.X * d)
    end
    if r.Y ~= 0 then
        v = rot(v, Vector3.new(0, 1, 0), r.Y * d)
    end
    return v
end

MeshKit.AXES = {
    x = Vector3.new(1, 0, 0),
    y = Vector3.new(0, 1, 0),
    z = Vector3.new(0, 0, 1),
} :: { [string]: Vector3 }

-- "x" | "-y" | "+z" (or a direction Vector3) -> unit vector, or nil.
function MeshKit.axis(name: any): Vector3?
    if typeof(name) == "Vector3" then -- world-space axes arrive as mesh-space directions
        return if name.Magnitude > 1e-9 then name.Unit else nil
    end
    if type(name) ~= "string" then
        return nil
    end
    local sign, letter = string.match(string.lower(name), "^([+-]?)([xyz])$")
    if not letter then
        return nil
    end
    local v = MeshKit.AXES[letter]
    return if sign == "-" then -v else v
end

-- Falloff curves over p = 1 - d / r (Blender's brush presets).
MeshKit.FALLOFF = {
    smooth = function(p: number): number
        return p * p * (3 - 2 * p)
    end,
    sphere = function(p: number): number
        return math.sqrt(math.max(p * (2 - p), 0))
    end,
    root = function(p: number): number
        return math.sqrt(p)
    end,
    sharp = function(p: number): number
        return p * p
    end,
    linear = function(p: number): number
        return p
    end,
    constant = function(_p: number): number
        return 1
    end,
} :: { [string]: (number) -> number }

-- Weight of distance d inside radius r (0 outside).
function MeshKit.falloff(kind: string?, d: number, r: number): number
    if d >= r then
        return 0
    end
    local curve = MeshKit.FALLOFF[kind or "smooth"] or MeshKit.FALLOFF.smooth
    return curve(1 - d / r)
end

-- Spatial hash for radius queries: cells of `size` studs.
function MeshKit.grid(P: { Vector3 }, size: number)
    local cells: { [number]: { number } } = {}
    local inv = 1 / math.max(size, 1e-6)
    local function key(ix: number, iy: number, iz: number): number
        return ((ix % 131072) * 131072 + (iy % 131072)) * 131072 + (iz % 131072)
    end
    for i, p in P do
        local k = key(math.floor(p.X * inv), math.floor(p.Y * inv), math.floor(p.Z * inv))
        local list = cells[k]
        if list then
            table.insert(list, i)
        else
            cells[k] = { i }
        end
    end
    -- Calls fn(i, distance) for every point within r of c.
    local function query(c: Vector3, r: number, fn: (number, number) -> ())
        local x0, x1 = math.floor((c.X - r) * inv), math.floor((c.X + r) * inv)
        local y0, y1 = math.floor((c.Y - r) * inv), math.floor((c.Y + r) * inv)
        local z0, z1 = math.floor((c.Z - r) * inv), math.floor((c.Z + r) * inv)
        for ix = x0, x1 do
            for iy = y0, y1 do
                for iz = z0, z1 do
                    local list = cells[key(ix, iy, iz)]
                    if list then
                        for _, i in list do
                            local d = (P[i] - c).Magnitude
                            if d <= r then
                                fn(i, d)
                            end
                        end
                    end
                end
            end
        end
    end
    return query
end

-- Merges vertices closer than dist. Returns how many were merged.
function MeshKit.weld(m: KMesh, dist: number): number
    local P = m.P
    local target = table.create(#P, 0)
    local kept: { Vector3 } = {}
    local merged = 0
    -- Greedy: each vertex joins the first kept vertex within dist.
    local cells: { [string]: { number } } = {}
    local inv = 1 / math.max(dist, 1e-9)
    for i, p in P do
        -- + 0 turns -0 into 0, so stored keys match the (ix + dx) lookups
        local ix, iy, iz = math.floor(p.X * inv) + 0, math.floor(p.Y * inv) + 0, math.floor(p.Z * inv) + 0
        local found = 0
        for dx = -1, 1 do
            for dy = -1, 1 do
                for dz = -1, 1 do
                    local list = cells[(ix + dx) .. "," .. (iy + dy) .. "," .. (iz + dz)]
                    if list and found == 0 then
                        for _, j in list do
                            if (kept[j] - p).Magnitude <= dist then
                                found = j
                                break
                            end
                        end
                    end
                end
            end
        end
        if found > 0 then
            target[i] = found
            merged += 1
        else
            table.insert(kept, p)
            local j = #kept
            target[i] = j
            local key = ix .. "," .. iy .. "," .. iz
            local list = cells[key]
            if list then
                table.insert(list, j)
            else
                cells[key] = { j }
            end
        end
    end
    if merged == 0 then
        return 0
    end
    for _, f in m.F do
        for k, v in f do
            f[k] = target[v]
        end
    end
    m.P = kept
    MeshKit.clean(m)
    return merged
end

-- Welding vertex factory for generators: equal positions share one vertex, so
-- seams, poles and box edges come out connected.
function MeshKit.welder(m: KMesh, eps: number): (Vector3) -> number
    local index: { [string]: number } = {}
    local P = m.P
    local inv = 1 / eps
    return function(p: Vector3): number
        local key = string.format("%d,%d,%d", math.floor(p.X * inv + 0.5), math.floor(p.Y * inv + 0.5), math.floor(p.Z * inv + 0.5))
        local i = index[key]
        if not i then
            table.insert(P, p)
            i = #P
            index[key] = i
        end
        return i
    end
end

-- Adds an ns x nt grid patch G(s, t) as quads. s runs to the viewer's right and
-- t downward, seen from the front, which makes every quad face the viewer.
function MeshKit.patch(m: KMesh, vert: (Vector3) -> number, G: (number, number) -> Vector3, ns: number, nt: number)
    local row = ns + 1
    local ids = table.create(row * (nt + 1), 0)
    for j = 0, nt do
        for i = 0, ns do
            ids[j * row + i + 1] = vert(G(i / ns, j / nt))
        end
    end
    for j = 0, nt - 1 do
        for i = 0, ns - 1 do
            local s0, s1, t0, t1 = i / ns, (i + 1) / ns, j / nt, (j + 1) / nt
            MeshKit.addFace(m, {
                ids[j * row + i + 1],
                ids[(j + 1) * row + i + 1],
                ids[(j + 1) * row + i + 2],
                ids[j * row + i + 2],
            }, { Vector2.new(s0, t0), Vector2.new(s0, t1), Vector2.new(s1, t1), Vector2.new(s1, t0) })
        end
    end
end

-- The six box sides as {normal, right, down}, each seen from outside.
MeshKit.BOX_SIDES = {
    { Vector3.new(1, 0, 0), Vector3.new(0, 0, -1), Vector3.new(0, -1, 0) },
    { Vector3.new(-1, 0, 0), Vector3.new(0, 0, 1), Vector3.new(0, -1, 0) },
    { Vector3.new(0, 1, 0), Vector3.new(1, 0, 0), Vector3.new(0, 0, 1) },
    { Vector3.new(0, -1, 0), Vector3.new(1, 0, 0), Vector3.new(0, 0, -1) },
    { Vector3.new(0, 0, 1), Vector3.new(1, 0, 0), Vector3.new(0, -1, 0) },
    { Vector3.new(0, 0, -1), Vector3.new(-1, 0, 0), Vector3.new(0, -1, 0) },
} :: { { Vector3 } }

local function comp(v: Vector3, axis: Vector3): number
    return math.abs(v.X * axis.X + v.Y * axis.Y + v.Z * axis.Z)
end

-- Grid coordinates from -half to half: `seg` even steps in the flat middle and
-- `bseg` steps in each rounded band (angle-uniform once rounded).
local function boxCoords(half: number, seg: number, r: number, bseg: number): { number }
    local out: { number } = {}
    if r <= 0 or bseg <= 0 then
        for k = 0, seg do
            table.insert(out, -half + 2 * half * k / seg)
        end
        return out
    end
    local inner = half - r
    for k = bseg, 1, -1 do
        table.insert(out, -(inner + r * math.tan(math.pi / 4 * k / bseg)))
    end
    if inner > 1e-6 then
        for k = 0, seg do
            table.insert(out, -inner + 2 * inner * k / seg)
        end
    else
        table.insert(out, 0)
    end
    for k = 1, bseg do
        table.insert(out, inner + r * math.tan(math.pi / 4 * k / bseg))
    end
    return out
end

-- Box of `size`, `seg` = segments per axis, optional rounded edges (`bevel`
-- radius in studs, `bseg` segments per 45 degrees of the round).
function MeshKit.box(size: Vector3, seg: Vector3, bevel: number?, bseg: number?): KMesh
    local m = MeshKit.new(30)
    local half = size / 2
    local r = math.clamp(bevel or 0, 0, math.min(half.X, half.Y, half.Z))
    local b = if r > 0 then math.clamp(math.round(bseg or 2), 1, 16) else 0
    local coords = {
        x = boxCoords(half.X, math.clamp(math.round(seg.X), 1, 140), r, b),
        y = boxCoords(half.Y, math.clamp(math.round(seg.Y), 1, 140), r, b),
        z = boxCoords(half.Z, math.clamp(math.round(seg.Z), 1, 140), r, b),
    }
    local function axisName(v: Vector3): string
        return if v.X ~= 0 then "x" elseif v.Y ~= 0 then "y" else "z"
    end
    local vert = MeshKit.welder(m, math.max(size.X, size.Y, size.Z) * 1e-6)
    for _, side in MeshKit.BOX_SIDES do
        local n, right, down = side[1], side[2], side[3]
        local cr, cd = coords[axisName(right)], coords[axisName(down)]
        local offset = n * comp(half, n)
        local ns, nt = #cr - 1, #cd - 1
        MeshKit.patch(m, vert, function(s, t)
            return offset + right * cr[math.round(s * ns) + 1] + down * cd[math.round(t * nt) + 1]
        end, ns, nt)
    end
    if r > 0 then
        local inner = Vector3.new(half.X - r, half.Y - r, half.Z - r):Max(Vector3.zero)
        for i, p in m.P do
            local q = p:Max(-inner):Min(inner)
            local d = p - q
            if d.Magnitude > 1e-9 then
                m.P[i] = q + d.Unit * r
            end
        end
        m.smooth = 50
    end
    return m
end

-- Sphere (ellipsoid) fitting `size`. kind "quad" (spherified cube, even quads,
-- best for sculpting), "uv" (latitude/longitude) or "ico" (triangles).
function MeshKit.sphere(size: Vector3, kind: string?, detail: number?): KMesh
    local half = size / 2
    local m: KMesh
    if kind == "ico" then
        m = MeshKit.new(180)
        local t = (1 + math.sqrt(5)) / 2
        local base = {
            { -1, t, 0 }, { 1, t, 0 }, { -1, -t, 0 }, { 1, -t, 0 }, { 0, -1, t }, { 0, 1, t },
            { 0, -1, -t }, { 0, 1, -t }, { t, 0, -1 }, { t, 0, 1 }, { -t, 0, -1 }, { -t, 0, 1 },
        }
        for _, c in base do
            table.insert(m.P, Vector3.new(c[1], c[2], c[3]).Unit)
        end
        local faces = {
            { 0, 11, 5 }, { 0, 5, 1 }, { 0, 1, 7 }, { 0, 7, 10 }, { 0, 10, 11 }, { 1, 5, 9 }, { 5, 11, 4 },
            { 11, 10, 2 }, { 10, 7, 6 }, { 7, 1, 8 }, { 3, 9, 4 }, { 3, 4, 2 }, { 3, 2, 6 }, { 3, 6, 8 },
            { 3, 8, 9 }, { 4, 9, 5 }, { 2, 4, 11 }, { 6, 2, 10 }, { 8, 6, 7 }, { 9, 8, 1 },
        }
        for _, f in faces do
            table.insert(m.F, { f[1] + 1, f[2] + 1, f[3] + 1 })
        end
        for _ = 1, math.clamp(math.round(detail or 2), 0, 4) do
            local mid: { [number]: number } = {}
            local function midpoint(a: number, b: number): number
                local key = MeshKit.edgeKey(a, b)
                local i = mid[key]
                if not i then
                    table.insert(m.P, ((m.P[a] + m.P[b]) / 2).Unit)
                    i = #m.P
                    mid[key] = i
                end
                return i
            end
            local F: { { number } } = {}
            for _, f in m.F do
                local a, b, c = f[1], f[2], f[3]
                local ab, bc, ca = midpoint(a, b), midpoint(b, c), midpoint(c, a)
                table.insert(F, { a, ab, ca })
                table.insert(F, { ab, b, bc })
                table.insert(F, { ca, bc, c })
                table.insert(F, { ab, bc, ca })
            end
            m.F = F
        end
        for i, p in m.P do
            m.P[i] = p * half
        end
        MeshKit.uvProject(m, "sphere")
        return m
    end
    m = MeshKit.new(180)
    if kind == "uv" then
        local rings = math.clamp(math.round(detail or 12), 3, 64)
        local vert = MeshKit.welder(m, 1e-6)
        MeshKit.patch(m, vert, function(s, t)
            local phi, theta = 2 * math.pi * s, math.pi * t
            return Vector3.new(math.sin(theta) * math.cos(phi), math.cos(theta), -math.sin(theta) * math.sin(phi))
        end, rings * 2, rings)
    else
        local n = math.clamp(math.round(detail or 8), 1, 40)
        local cube = MeshKit.box(Vector3.new(2, 2, 2), Vector3.new(n, n, n))
        m.P, m.F, m.UV = cube.P, cube.F, cube.UV
        for i, p in m.P do
            local x2, y2, z2 = p.X * p.X, p.Y * p.Y, p.Z * p.Z
            m.P[i] = Vector3.new(
                p.X * math.sqrt(math.max(1 - y2 / 2 - z2 / 2 + y2 * z2 / 3, 0)),
                p.Y * math.sqrt(math.max(1 - z2 / 2 - x2 / 2 + z2 * x2 / 3, 0)),
                p.Z * math.sqrt(math.max(1 - x2 / 2 - y2 / 2 + x2 * y2 / 3, 0))
            )
        end
    end
    for i, p in m.P do
        m.P[i] = p * half
    end
    return m
end

-- Cylinder along Y fitting `size` (X/Z = diameters, Y = height). topScale 0
-- makes a cone; caps close the ends with `capRings` rings.
function MeshKit.cylinder(size: Vector3, sides: number?, segs: number?, topScale: number?, caps: boolean?, capRings: number?): KMesh
    local m = MeshKit.new(30)
    local ns = math.clamp(math.round(sides or 16), 3, 128)
    local nh = math.clamp(math.round(segs or 1), 1, 128)
    local rings = math.clamp(math.round(capRings or 1), 1, 32)
    local rx, rz, h = size.X / 2, size.Z / 2, size.Y
    local top = math.max(topScale or 1, 0)
    local vert = MeshKit.welder(m, math.max(size.X, size.Y, size.Z) * 1e-6)
    local function ring(scale: number, phi: number, y: number): Vector3
        return Vector3.new(rx * scale * math.cos(phi), y, -rz * scale * math.sin(phi))
    end
    MeshKit.patch(m, vert, function(s, t)
        return ring(top + (1 - top) * t, 2 * math.pi * s, h / 2 - t * h)
    end, ns, nh)
    if caps ~= false then
        for _, cap in { { top, h / 2, 1 }, { 1, -h / 2, -1 } } do
            local scale, y, dir = cap[1], cap[2], cap[3]
            if scale > 1e-6 then
                local center = vert(Vector3.new(0, y, 0))
                for i = 0, ns - 1 do
                    local p0, p1 = 2 * math.pi * i / ns, 2 * math.pi * (i + 1) / ns
                    for k = 1, rings do
                        local a0, a1 = scale * (k - 1) / rings, scale * k / rings
                        local in0, in1 = if k == 1 then center else vert(ring(a0, p0, y)), if k == 1 then center else vert(ring(a0, p1, y))
                        local out0, out1 = vert(ring(a1, p0, y)), vert(ring(a1, p1, y))
                        local function uv(v: number): Vector2
                            local p = m.P[v]
                            return Vector2.new(0.5 + p.X / (2 * rx), 0.5 + dir * p.Z / (2 * rz))
                        end
                        local face = if dir > 0 then { in0, out0, out1, in1 } else { in0, in1, out1, out0 }
                        MeshKit.addFace(m, face, { uv(face[1]), uv(face[2]), uv(face[3]), uv(face[4]) })
                    end
                end
            end
        end
    end
    return m
end

-- Torus in the XZ plane: size.X = outer diameter, size.Y = tube thickness.
function MeshKit.torus(size: Vector3, sides: number?, rings: number?): KMesh
    local m = MeshKit.new(180)
    local r = size.Y / 2
    local R = math.max(size.X / 2 - r, r * 0.05)
    local zs = size.Z / math.max(size.X, 1e-6)
    local vert = MeshKit.welder(m, math.max(size.X, size.Y, size.Z) * 1e-6)
    MeshKit.patch(m, vert, function(s, t)
        local phi, psi = 2 * math.pi * s, 2 * math.pi * t
        local d = R + r * math.cos(psi)
        return Vector3.new(d * math.cos(phi), -r * math.sin(psi), -d * math.sin(phi) * zs)
    end, math.clamp(math.round(sides or 24), 3, 128), math.clamp(math.round(rings or 12), 3, 64))
    return m
end

-- Flat grid facing +Y: size.X by size.Z.
function MeshKit.plane(size: Vector3, seg: Vector3): KMesh
    local m = MeshKit.new(180)
    local vert = MeshKit.welder(m, math.max(size.X, size.Z) * 1e-6)
    MeshKit.patch(m, vert, function(s, t)
        return Vector3.new(-size.X / 2 + s * size.X, 0, -size.Z / 2 + t * size.Z)
    end, math.clamp(math.round(seg.X), 1, 140), math.clamp(math.round(seg.Z), 1, 140))
    return m
end

-- Capsule along Y: size.X/Z = diameters, size.Y = total height.
function MeshKit.capsule(size: Vector3, sides: number?, rings: number?): KMesh
    local m = MeshKit.new(180)
    local rx, rz = size.X / 2, size.Z / 2
    local r = math.min(rx, size.Y / 2)
    local hc = math.max(size.Y - 2 * r, 0)
    local hem = math.clamp(math.round(rings or 6), 2, 32)
    local nt = 2 * hem + 1
    local vert = MeshKit.welder(m, math.max(size.X, size.Y, size.Z) * 1e-6)
    MeshKit.patch(m, vert, function(s, t)
        local j = math.round(t * nt)
        local theta, y
        if j <= hem then
            theta = math.pi / 2 * j / hem
            y = hc / 2 + r * math.cos(theta)
        else
            theta = math.pi / 2 + math.pi / 2 * (j - hem - 1) / hem
            y = -hc / 2 + r * math.cos(theta)
        end
        local phi = 2 * math.pi * s
        local rho = math.sin(theta)
        return Vector3.new(rx * rho * math.cos(phi), y, -rz * rho * math.sin(phi))
    end, math.clamp(math.round(sides or 16), 3, 128), nt)
    return m
end

-- Roblox-style wedge: the slope faces front (-Z) and up; the tall side is +Z.
function MeshKit.wedge(size: Vector3): KMesh
    local m = MeshKit.new(0)
    local x, y, z = size.X / 2, size.Y / 2, size.Z / 2
    m.P = {
        Vector3.new(-x, -y, -z), Vector3.new(x, -y, -z), Vector3.new(x, -y, z), Vector3.new(-x, -y, z),
        Vector3.new(x, y, z), Vector3.new(-x, y, z),
    }
    local q = { Vector2.new(0, 0), Vector2.new(0, 1), Vector2.new(1, 1), Vector2.new(1, 0) }
    local tri = { Vector2.new(0, 0), Vector2.new(0, 1), Vector2.new(1, 1) }
    MeshKit.addFace(m, { 1, 2, 3, 4 }, q)
    MeshKit.addFace(m, { 3, 5, 6, 4 }, q)
    MeshKit.addFace(m, { 1, 6, 5, 2 }, q)
    MeshKit.addFace(m, { 2, 5, 3 }, tri)
    MeshKit.addFace(m, { 1, 4, 6 }, tri)
    return m
end

-- One entry point for the mesh tool. opts: size (Vector3), segments (Vector3),
-- bevel, bevel_segments, sides, rings, detail, kind, top_scale, caps.
function MeshKit.primitive(shape: string, opts: any): (KMesh?, string?)
    local size: Vector3 = opts.size or Vector3.new(4, 4, 4)
    -- (the cast stops the type checker from narrowing shape to "plane" below)
    if size.X <= 0 or size.Y < 0 or size.Z <= 0 or (size.Y == 0 and (shape :: string) ~= "plane") then
        return nil, "size must be positive (only a plane may have size.Y = 0)"
    end
    local seg: Vector3 = opts.segments or Vector3.new(1, 1, 1)
    if shape == "box" or shape == "block" then
        return MeshKit.box(size, seg, opts.bevel, opts.bevel_segments)
    elseif shape == "sphere" or shape == "ball" then
        return MeshKit.sphere(size, opts.kind, opts.detail)
    elseif shape == "cylinder" then
        return MeshKit.cylinder(size, opts.sides, seg.Y, opts.top_scale, opts.caps, opts.rings)
    elseif shape == "cone" then
        return MeshKit.cylinder(size, opts.sides, seg.Y, opts.top_scale or 0, opts.caps, opts.rings)
    elseif shape == "torus" then
        return MeshKit.torus(size, opts.sides, opts.rings)
    elseif shape == "plane" then
        return MeshKit.plane(size, seg)
    elseif shape == "capsule" then
        return MeshKit.capsule(size, opts.sides, opts.rings)
    elseif shape == "wedge" then
        return MeshKit.wedge(size)
    end
    return nil, "unknown shape " .. tostring(shape) .. " (box, sphere, cylinder, cone, torus, plane, capsule, wedge)"
end

-- Named directions for `where.side` (models face -Z in Roblox).
MeshKit.SIDES = {
    top = Vector3.new(0, 1, 0),
    bottom = Vector3.new(0, -1, 0),
    front = Vector3.new(0, 0, -1),
    back = Vector3.new(0, 0, 1),
    right = Vector3.new(1, 0, 0),
    left = Vector3.new(-1, 0, 0),
} :: { [string]: Vector3 }

-- Weight of one point against a `where` spec (already converted to Roblox
-- types by the handler): sphere {center, radius}, box {min, max}, above/below
-- (number, along `axis`, default y), normal {dir, angle} or side (top, bottom,
-- front, back, left, right, sides), with `blend` studs of soft edge for
-- box/above/below and `falloff` (curve name) for sphere. Returns 0..1.
-- Optional (mesh space): axisDir replaces the named axis for above/below,
-- upDir replaces +Y for sides, and box.frame maps p into the box's space.
function MeshKit.weightAt(where: any, p: Vector3, n: Vector3?): number
    local w = 1
    local blend = where.blend or 0
    local function edge(inside: number): number -- inside = signed distance into the region
        if inside >= 0 then
            return 1
        elseif blend > 0 and inside > -blend then
            return MeshKit.FALLOFF.smooth(1 + inside / blend)
        end
        return 0
    end
    local sphere = where.sphere
    if sphere then
        local d = (p - sphere.center).Magnitude
        if where.falloff then
            w *= MeshKit.falloff(where.falloff, d, sphere.radius)
        elseif d > sphere.radius then
            w = 0
        end
    end
    local box = where.box
    if box then
        local lo, hi = box.min, box.max
        local q: Vector3 = if box.frame then box.frame * p else p
        w *= edge(math.min(q.X - lo.X, hi.X - q.X, q.Y - lo.Y, hi.Y - q.Y, q.Z - lo.Z, hi.Z - q.Z))
    end
    local ax: Vector3 = where.axisDir or MeshKit.axis(where.axis or "y") or Vector3.new(0, 1, 0)
    local h = p:Dot(ax)
    if where.above then
        w *= edge(h - where.above)
    end
    if where.below then
        w *= edge(where.below - h)
    end
    if n and (where.normal or where.side) then
        local dir: Vector3?, angle = nil, where.angle or 45
        if where.normal then
            dir = where.normal.Unit
        elseif where.side == "sides" then
            local up = if where.upDir then n:Dot(where.upDir) else n.Y
            if math.abs(up) > math.cos(math.rad(90 - angle)) then
                w = 0
            end
        else
            dir = MeshKit.SIDES[where.side]
        end
        if dir and n:Dot(dir) < math.cos(math.rad(angle)) then
            w = 0
        end
    end
    if where.invert then
        w = 1 - w
    end
    return w
end

-- Vertex weights for `where` (nil = every vertex at weight 1).
function MeshKit.selectVerts(m: KMesh, where: any?): Weights
    local out: Weights = {}
    if not where then
        for i in m.P do
            out[i] = 1
        end
        return out
    end
    local N = if where.normal or where.side then MeshKit.vertexNormals(m) else nil
    local rand = if where.random then MeshKit.rng(where.seed or 1) else nil
    for i, p in m.P do
        local w = MeshKit.weightAt(where, p, if N then N[i] else nil)
        if rand and rand() >= where.random then
            w = if where.invert then 1 else 0 -- dropped before invert
        end
        if w > 1e-4 then
            out[i] = w
        end
    end
    return out
end

-- Faces whose center (and normal) pass `where` (nil = all faces).
function MeshKit.selectFaces(m: KMesh, where: any?): FaceSet
    local out: FaceSet = {}
    local P = m.P
    local rand = if where and where.random then MeshKit.rng(where.seed or 1) else nil
    for i, f in m.F do
        if not where then
            out[i] = true
        else
            local w = MeshKit.weightAt(where, MeshKit.faceCenter(P, f), MeshKit.unit(MeshKit.faceNormal(P, f)))
            if rand and rand() >= where.random then
                w = if where.invert then 1 else 0 -- dropped before invert
            end
            if w >= 0.5 then
                out[i] = true
            end
        end
    end
    return out
end

-- Weighted center of the selection.
function MeshKit.center(m: KMesh, w: Weights): Vector3
    local s, t = Vector3.zero, 0
    for i, wi in w do
        s += m.P[i] * wi
        t += wi
    end
    return if t > 0 then s / t else Vector3.zero
end

local function axisRange(m: KMesh, w: Weights, ax: Vector3): (number, number)
    local lo, hi = math.huge, -math.huge
    for i in w do
        local h = m.P[i]:Dot(ax)
        lo = math.min(lo, h)
        hi = math.max(hi, h)
    end
    if lo > hi then
        return 0, 0
    end
    return lo, hi
end

-- Moves each weighted vertex toward fn(p) by its weight.
local function blendMap(m: KMesh, w: Weights, fn: (Vector3, number) -> Vector3)
    local P = m.P
    for i, wi in w do
        local p = P[i]
        local q = fn(p, i)
        P[i] = if wi >= 1 then q else p:Lerp(q, wi)
    end
end

-- Laplacian smoothing of the weighted vertices. Taubin's lambda/mu pairs keep
-- the volume when keepVolume is set; open-edge vertices stay put unless
-- moveBoundary is set.
function MeshKit.smooth(m: KMesh, w: Weights, iterations: number, factor: number, keepVolume: boolean?, moveBoundary: boolean?)
    local nb = MeshKit.neighbors(m)
    local fixed = if moveBoundary then {} else MeshKit.boundaryVerts(m)
    local P = m.P
    local function pass(lambda: number)
        local next: { [number]: Vector3 } = {}
        for i, wi in w do
            local list = nb[i]
            if #list > 0 and not fixed[i] then
                local s = Vector3.zero
                for _, j in list do
                    s += P[j]
                end
                next[i] = P[i] + (s / #list - P[i]) * (lambda * wi)
            end
        end
        for i, p in next do
            P[i] = p
        end
    end
    for _ = 1, math.clamp(math.round(iterations), 1, 200) do
        if keepVolume then
            -- a lambda/mu pair diverges above lambda ~0.7: cap it at 0.6 and blend the
            -- rest toward a second 0.6 pair (factor 1 = two full pairs)
            local lambda = math.min(factor, 0.6)
            pass(lambda)
            pass(-lambda * 1.06)
            if factor > 0.6 then
                local t = math.min((factor - 0.6) / 0.4, 1)
                local before: { [number]: Vector3 } = {}
                for i in w do
                    before[i] = P[i]
                end
                pass(0.6)
                pass(-0.6 * 1.06)
                for i, p in before do
                    P[i] = p + (P[i] - p) * t
                end
            end
        else
            pass(factor)
        end
    end
end

-- Global and regional deformers. `op` names the deformer; `o` holds its
-- parameters (Roblox types); `w` = vertex weights from `where`.
function MeshKit.deform(m: KMesh, op: string, o: any, w: Weights): string?
    local P = m.P
    if next(w) == nil then
        return nil
    end
    local d2r = math.pi / 180
    if op == "move" then
        local off: Vector3 = o.offset or Vector3.zero
        blendMap(m, w, function(p)
            return p + off
        end)
    elseif op == "rotate" then
        local c: Vector3 = o.about or MeshKit.center(m, w)
        local r: Vector3 = o.rotation or Vector3.zero
        blendMap(m, w, function(p)
            return c + MeshKit.orient(p - c, r)
        end)
    elseif op == "scale" then
        local c: Vector3 = o.about or MeshKit.center(m, w)
        local s: Vector3 = o.factor or Vector3.one
        local B: CFrame? = o.basis -- the factor's axes (a rotation), else the mesh's own
        blendMap(m, w, function(p)
            if B then
                return c + B:VectorToObjectSpace(B:VectorToWorldSpace(p - c) * s)
            end
            return c + (p - c) * s
        end)
        if s.X * s.Y * s.Z < 0 then
            -- a mirror turns the fully moved faces inside out: restore their winding
            local sel: FaceSet = {}
            for fi, f in m.F do
                local all = true
                for _, v in f do
                    if (w[v] or 0) < 1 then
                        all = false
                        break
                    end
                end
                if all then
                    sel[fi] = true
                end
            end
            MeshKit.flip(m, sel)
        end
    elseif op == "twist" or op == "taper" or op == "bend" then
        local ax: Vector3 = MeshKit.axis(o.axis or "y") or Vector3.new(0, 1, 0)
        local lo, hi = axisRange(m, w, ax)
        local len = math.max(hi - lo, 1e-6)
        local c: Vector3 = o.about or MeshKit.center(m, w)
        local base = c - ax * c:Dot(ax) + ax * lo -- the axis line at the low end
        if op == "twist" then
            local angle = (o.angle or 90) * d2r
            blendMap(m, w, function(p)
                local t = (p:Dot(ax) - lo) / len
                return base + MeshKit.rotate(p - base, ax, angle * t)
            end)
        elseif op == "taper" then
            local f = o.factor or 0.5
            blendMap(m, w, function(p)
                local rel = p - base
                local h = rel:Dot(ax)
                local t = h / len
                return base + ax * h + (rel - ax * h) * (1 + (f - 1) * t)
            end)
        else
            local toward: Vector3 = MeshKit.axis(o.toward or (if ax.X ~= 0 then "y" else "x")) or Vector3.new(1, 0, 0)
            toward = MeshKit.unit(toward - ax * toward:Dot(ax), Vector3.new(1, 0, 0))
            local theta = (o.angle or 45) * d2r
            if math.abs(theta) < 1e-6 then
                return nil
            end
            local R = len / theta
            blendMap(m, w, function(p)
                local rel = p - base
                local h = rel:Dot(ax)
                local y = rel:Dot(toward)
                local rest = rel - ax * h - toward * y
                local hc = math.clamp(h, 0, len)
                local th = theta * hc / len
                local nh = (R - y) * math.sin(th)
                local ny = R - (R - y) * math.cos(th)
                local extra = h - hc
                nh += extra * math.cos(th)
                ny += extra * math.sin(th)
                return base + ax * nh + toward * ny + rest
            end)
        end
    elseif op == "noise" or op == "jitter" then
        local amount = o.amount or 0.2
        local seed = o.seed or 1
        if op == "jitter" then
            local rand = MeshKit.rng(seed)
            blendMap(m, w, function(p)
                local v = Vector3.new(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1)
                return p + v * amount
            end)
        else
            local freq = 1 / math.max(o.scale or 2, 1e-3)
            local oct = math.clamp(math.round(o.octaves or 3), 1, 6)
            local N = if o.along == "xyz" then nil else MeshKit.vertexNormals(m)
            local F: CFrame? = o.frame -- samples the noise field at F * p (world space)
            blendMap(m, w, function(p, i)
                local q = if F then F * p else p
                if N then
                    return p + N[i] * (amount * 2 * MeshKit.fbm(q, freq, oct, seed))
                end
                local v = Vector3.new(
                    MeshKit.fbm(q, freq, oct, seed),
                    MeshKit.fbm(q, freq, oct, seed + 17.3),
                    MeshKit.fbm(q, freq, oct, seed + 41.7)
                ) * (amount * 2)
                return p + (if F then F:VectorToObjectSpace(v) else v)
            end)
        end
    elseif op == "inflate" then
        local N = MeshKit.vertexNormals(m)
        local amount = o.amount or 0.2
        blendMap(m, w, function(p, i)
            return p + N[i] * amount
        end)
    elseif op == "spherify" then
        local c: Vector3 = o.about or MeshKit.center(m, w)
        local total, count = 0, 0
        for i in w do
            total += (P[i] - c).Magnitude
            count += 1
        end
        local radius = o.radius or total / math.max(count, 1)
        local f = math.clamp(o.factor or 1, 0, 1)
        blendMap(m, w, function(p)
            return p:Lerp(c + MeshKit.unit(p - c) * radius, f)
        end)
    elseif op == "smooth" then
        MeshKit.smooth(m, w, o.iterations or 5, math.clamp(o.factor or 0.5, 0, 1), o.keep_volume ~= false, o.move_boundary)
    elseif op == "flatten" then
        local ax: Vector3 = MeshKit.axis(o.axis or "y") or Vector3.new(0, 1, 0)
        local value = o.value
        if value == nil then
            value = MeshKit.center(m, w):Dot(ax)
        end
        local f = math.clamp(o.factor or 1, 0, 1)
        blendMap(m, w, function(p)
            return p + ax * ((value - p:Dot(ax)) * f)
        end)
    elseif op == "wave" then
        local disp: Vector3 = MeshKit.axis(o.axis or "y") or Vector3.new(0, 1, 0)
        local along: Vector3 = MeshKit.axis(o.along or "x") or Vector3.new(1, 0, 0)
        local amp, wl, phase = o.amplitude or 0.5, math.max(o.wavelength or 4, 1e-3), (o.phase or 0) * d2r
        blendMap(m, w, function(p)
            return p + disp * (amp * math.sin(2 * math.pi * p:Dot(along) / wl + phase))
        end)
    else
        return "unknown deformer " .. op
    end
    return nil
end

-- Closest point to p on triangle abc (Ericson, Real-Time Collision Detection 5.1.5).
function MeshKit.closestOnTri(p: Vector3, a: Vector3, b: Vector3, c: Vector3): Vector3
    local ab, ac, ap = b - a, c - a, p - a
    local d1, d2 = ab:Dot(ap), ac:Dot(ap)
    if d1 <= 0 and d2 <= 0 then
        return a
    end
    local bp = p - b
    local d3, d4 = ab:Dot(bp), ac:Dot(bp)
    if d3 >= 0 and d4 <= d3 then
        return b
    end
    local vc = d1 * d4 - d3 * d2
    if vc <= 0 and d1 >= 0 and d3 <= 0 then
        return a + ab * (d1 / (d1 - d3))
    end
    local cp = p - c
    local d5, d6 = ab:Dot(cp), ac:Dot(cp)
    if d6 >= 0 and d5 <= d6 then
        return c
    end
    local vb = d5 * d2 - d1 * d6
    if vb <= 0 and d2 >= 0 and d6 <= 0 then
        return a + ac * (d2 / (d2 - d6))
    end
    local va = d3 * d6 - d5 * d4
    if va <= 0 and (d4 - d3) >= 0 and (d5 - d6) >= 0 then
        return b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6)))
    end
    local denom = 1 / (va + vb + vc)
    return a + ab * (vb * denom) + ac * (vc * denom)
end

-- Closest point on the surface to each of `points`: returns the snapped points.
function MeshKit.project(m: KMesh, points: { Vector3 }): { Vector3 }
    local P = m.P
    if #P == 0 or #m.F == 0 then
        return points
    end
    local vf: { { number } } = table.create(#P)
    for i = 1, #P do
        vf[i] = {}
    end
    local maxEdge = 0
    for fi, f in m.F do
        local n = #f
        for k = 1, n do
            table.insert(vf[f[k]], fi)
            maxEdge = math.max(maxEdge, (P[f[k]] - P[f[k % n + 1]]).Magnitude)
        end
    end
    local closestOnTri = MeshKit.closestOnTri
    local out = table.create(#points)
    for pi, p in points do
        local best, bestD = 1, math.huge
        for i, q in P do
            local d = (q - p).Magnitude
            if d < bestD then
                best, bestD = i, d
            end
        end
        local reach = bestD + maxEdge
        local checked: { [number]: boolean } = {}
        local hit, hitD = P[best], bestD
        for i, q in P do
            if (q - p).Magnitude <= reach then
                for _, fi in vf[i] do
                    if not checked[fi] then
                        checked[fi] = true
                        local f = m.F[fi]
                        for k = 2, #f - 1 do
                            local c = closestOnTri(p, P[f[1]], P[f[k]], P[f[k + 1]])
                            local d = (c - p).Magnitude
                            if d < hitD then
                                hit, hitD = c, d
                            end
                        end
                    end
                end
            end
        end
        out[pi] = hit
    end
    return out
end

-- Points every `step` studs along a polyline (the dabs of a stroke).
function MeshKit.resample(path: { Vector3 }, step: number): { Vector3 }
    local out = { path[1] }
    local carry = 0
    for k = 2, #path do
        local a, b = path[k - 1], path[k]
        local seg = (b - a).Magnitude
        local t = step - carry
        while t <= seg do
            table.insert(out, a:Lerp(b, t / seg))
            t += step
        end
        carry = seg - (t - step)
    end
    if #path > 1 and (out[#out] - path[#path]).Magnitude > step * 0.25 then
        table.insert(out, path[#path])
    end
    return out
end

-- Mirror functions for a symmetry spec such as "x" or "xz" (identity first).
function MeshKit.mirrors(sym: any): { (Vector3) -> Vector3 }
    local list: { (Vector3) -> Vector3 } = {
        function(v: Vector3): Vector3
            return v
        end,
    }
    if type(sym) ~= "string" then
        return list
    end
    for _, letter in { "x", "y", "z" } do
        if string.find(string.lower(sym), letter, 1, true) then
            local s = Vector3.new(if letter == "x" then -1 else 1, if letter == "y" then -1 else 1, if letter == "z" then -1 else 1)
            local count = #list
            for k = 1, count do
                local f = list[k]
                table.insert(list, function(v: Vector3): Vector3
                    return f(v) * s
                end)
            end
        end
    end
    return list
end

MeshKit.BRUSHES = {
    draw = "union", layer = "union", inflate = "union", crease = "union", blob = "union", clay = "union",
    smooth = "step", flatten = "step", scrape = "step", fill = "step", pinch = "step", nudge = "step", grab = "grab",
} :: { [string]: string }

-- One sculpt stroke. o: brush, points {Vector3} (model space), radius,
-- strength 0..1, amount (studs, raise height for draw/layer/inflate/crease/
-- blob/clay), falloff, spacing (fraction of radius between dabs), symmetry
-- ("x", "xz", ...), invert, project (snap points to the surface, default
-- true), offset (grab), normal (fixed push direction), backfaces (also move
-- vertices facing away). Raise-type brushes take the strongest dab per vertex,
-- so a stroke never piles up past `amount`. Returns the number of vertices moved.
function MeshKit.stroke(m: KMesh, o: any): (number, string?)
    local brush = o.brush or "draw"
    local family = MeshKit.BRUSHES[brush]
    if not family then
        return 0, "unknown brush " .. tostring(brush)
    end
    local P = m.P
    local points: { Vector3 } = o.points or {}
    if #points == 0 or #P == 0 then
        return 0, "stroke needs points and a mesh"
    end
    local r = math.max(o.radius or 1, 1e-3)
    local s = math.clamp(o.strength or (if family == "grab" then 1 else 0.5), 0, 1)
    local sign = if o.invert then -1 else 1
    local amount = (o.amount or r * 0.5 * s) * sign
    local curve = o.falloff or "smooth"
    local raw = points -- grab drags by the unprojected points
    if o.project ~= false then
        points = MeshKit.project(m, points)
    end
    local N = MeshKit.vertexNormals(m)
    local query = MeshKit.grid(P, r)
    local mirrors = MeshKit.mirrors(o.symmetry)
    local moved: { [number]: boolean } = {}
    local fixedNormal: Vector3? = if o.normal then MeshKit.unit(o.normal) else nil
    local nbCache: { { number } }? = nil

    -- Area normal and center around c from the current positions.
    local function area(c: Vector3): (Vector3, Vector3)
        local n, sum, tw = Vector3.zero, Vector3.zero, 0
        query(c, r * 1.25, function(i)
            local d = (P[i] - c).Magnitude
            local wf = MeshKit.falloff(curve, d, r)
            if wf > 0 then
                n += N[i] * wf
                sum += P[i] * wf
                tw += wf
            end
        end)
        return fixedNormal or MeshKit.unit(n), if tw > 0 then sum / tw else c
    end

    if family == "grab" then
        local origin = points[1]
        local offset: Vector3 = o.offset or (if #raw > 1 then raw[#raw] - raw[1] else Vector3.zero)
        local shift: { [number]: Vector3 } = {}
        for _, mf in mirrors do
            local c = mf(origin)
            local off = mf(offset)
            query(c, r, function(i, d)
                local wf = MeshKit.falloff(curve, d, r) * s
                if wf > 0 then
                    shift[i] = (shift[i] or Vector3.zero) + off * wf
                end
            end)
        end
        for i, v in shift do
            P[i] += v
            moved[i] = true
        end
    else
        local dabs = MeshKit.resample(points, math.max((o.spacing or 0.25) * r, r * 0.05))
        if family == "union" then
            local W: { [number]: number } = {}
            local D: { [number]: Vector3 } = {} -- push direction per vertex
            local Cn: { [number]: Vector3 } = {} -- center of the dab that won
            for _, dab in dabs do
                local n0 = area(dab)
                for _, mf in mirrors do
                    local c, n = mf(dab), mf(n0)
                    query(c, r, function(i, d)
                        if o.backfaces or N[i]:Dot(n) > -0.2 then
                            local wf = MeshKit.falloff(curve, d, r)
                            if wf > (W[i] or 0) then
                                W[i], D[i], Cn[i] = wf, n, c
                            end
                        end
                    end)
                end
            end
            for i, wf in W do
                local p, n, c = P[i], D[i], Cn[i]
                local delta: Vector3
                if brush == "inflate" then
                    delta = N[i] * (amount * wf)
                elseif brush == "clay" then
                    -- fills up to the dab's plane; inverted, carves down to it
                    local rise = (c + n * amount - p):Dot(n)
                    delta = n * ((if amount < 0 then math.min(rise, 0) else math.max(rise, 0)) * wf)
                elseif brush == "crease" or brush == "blob" then
                    local toward = c - p
                    toward -= n * toward:Dot(n)
                    local pinch = if brush == "crease" then 0.5 * s else -0.25 * s
                    local depth = if brush == "crease" then -amount else amount
                    delta = n * (depth * wf) + toward * (pinch * wf)
                else -- draw, layer
                    delta = n * (amount * wf)
                end
                if delta.Magnitude > 0 then
                    P[i] = p + delta
                    moved[i] = true
                end
            end
        else
            for k, dab in dabs do
                local tangent = if k < #dabs then dabs[k + 1] - dab elseif k > 1 then dab - dabs[k - 1] else Vector3.zero
                for _, mf in mirrors do
                    local c = mf(dab)
                    local n, ca = area(c)
                    local t = mf(tangent)
                    local hits: { number } = {}
                    local wts: { number } = {}
                    query(c, r * 1.25, function(i)
                        local d = (P[i] - c).Magnitude
                        if d <= r and (o.backfaces or N[i]:Dot(n) > -0.2) then
                            table.insert(hits, i)
                            table.insert(wts, MeshKit.falloff(curve, d, r))
                        end
                    end)
                    if brush == "smooth" then
                        local nb = nbCache or MeshKit.neighbors(m)
                        nbCache = nb
                        local snap = table.create(#hits)
                        for h, i in hits do
                            local list = (nb :: { { number } })[i]
                            if #list > 0 then
                                local sum = Vector3.zero
                                for _, j in list do
                                    sum += P[j]
                                end
                                snap[h] = P[i] + (sum / #list - P[i]) * (s * wts[h])
                            else
                                snap[h] = P[i]
                            end
                        end
                        for h, i in hits do
                            P[i] = snap[h]
                            moved[i] = true
                        end
                    else
                        for h, i in hits do
                            local p, wf = P[i], wts[h] * s
                            if brush == "pinch" then
                                local v = c - p
                                v -= n * v:Dot(n)
                                P[i] = p + v * (0.5 * wf * sign)
                            elseif brush == "nudge" then
                                local tv = t - n * t:Dot(n)
                                P[i] = p + tv * wf
                            else
                                local z = (p - ca):Dot(n)
                                if brush == "flatten" or (brush == "scrape" and z > 0) or (brush == "fill" and z < 0) then
                                    P[i] = p - n * (z * wf)
                                end
                            end
                            moved[i] = true
                        end
                    end
                end
            end
        end
    end
    local count = 0
    for _ in moved do
        count += 1
    end
    return count, nil
end

-- Averages of per-corner attributes used when faces are split.
local function mixColor(a: Color3, b: Color3): Color3
    return a:Lerp(b, 0.5)
end
local function avgColor(list: { Color3 }): Color3
    local r, g, b = 0, 0, 0
    for _, c in list do
        r += c.R
        g += c.G
        b += c.B
    end
    return Color3.new(r / #list, g / #list, b / #list)
end
local function avgUV(list: { Vector2 }): Vector2
    local s = Vector2.new(0, 0)
    for _, u in list do
        s += u
    end
    return s / #list
end

-- Catmull-Clark (smooth) or linear (smooth = false) subdivision, `levels`
-- times. Every face becomes quads. Edges between faces bent more than
-- creaseAngle degrees stay sharp, like open edges. Refuses to pass the
-- triangle budget.
function MeshKit.subdivide(m: KMesh, levels: number, smooth: boolean, creaseAngle: number?): string?
    local creaseCos = if creaseAngle then math.cos(math.rad(creaseAngle)) else nil
    for _ = 1, math.clamp(math.round(levels), 1, 4) do
        local P, F = m.P, m.F
        local corners = 0
        for _, f in F do
            corners += #f
        end
        if 2 * corners > MeshKit.MAX_TRIS then
            return string.format("subdivide would make %d triangles (max %d)", 2 * corners, MeshKit.MAX_TRIS)
        end
        local V = #P
        local FP = table.create(#F)
        local FN = table.create(#F)
        for i, f in F do
            FP[i] = MeshKit.faceCenter(P, f)
            FN[i] = MeshKit.unit(MeshKit.faceNormal(P, f))
        end
        local edges: { [number]: { a: number, b: number, faces: { number }, index: number, sharp: boolean } } = {}
        local order: { number } = {}
        for fi, f in F do
            local n = #f
            for k = 1, n do
                local a, b = f[k], f[k % n + 1]
                local key = MeshKit.edgeKey(a, b)
                local e = edges[key]
                if e then
                    table.insert(e.faces, fi)
                else
                    edges[key] = { a = a, b = b, faces = { fi }, index = 0, sharp = false }
                    table.insert(order, key)
                end
            end
        end
        if V + #order + #F > MeshKit.MAX_VERTS then
            return string.format("subdivide would make %d vertices (max %d)", V + #order + #F, MeshKit.MAX_VERTS)
        end
        local newP = table.create(V + #order + #F)
        for idx, key in order do
            local e = edges[key]
            e.index = V + idx
            local mid = (P[e.a] + P[e.b]) / 2
            local sharp = #e.faces ~= 2
            if not sharp and creaseCos and FN[e.faces[1]]:Dot(FN[e.faces[2]]) < creaseCos then
                sharp = true
            end
            e.sharp = sharp
            newP[V + idx] = if smooth and not sharp then (P[e.a] + P[e.b] + FP[e.faces[1]] + FP[e.faces[2]]) / 4 else mid
        end
        for i, c in FP do
            newP[V + #order + i] = c
        end
        if smooth then
            local fsum = table.create(V, Vector3.zero)
            local fcount = table.create(V, 0)
            local esum = table.create(V, Vector3.zero)
            local ecount = table.create(V, 0)
            local ssum = table.create(V, Vector3.zero)
            local scount = table.create(V, 0)
            for i, f in F do
                for _, v in f do
                    fsum[v] += FP[i]
                    fcount[v] += 1
                end
            end
            for _, key in order do
                local e = edges[key]
                local mid = (P[e.a] + P[e.b]) / 2
                esum[e.a] += mid
                esum[e.b] += mid
                ecount[e.a] += 1
                ecount[e.b] += 1
                if e.sharp then
                    ssum[e.a] += P[e.b]
                    ssum[e.b] += P[e.a]
                    scount[e.a] += 1
                    scount[e.b] += 1
                end
            end
            for v = 1, V do
                local p = P[v]
                local ks = scount[v]
                if ks >= 3 or fcount[v] == 0 then
                    newP[v] = p
                elseif ks == 2 then
                    newP[v] = (ssum[v] + p * 6) / 8
                else
                    local n = fcount[v]
                    local Q = fsum[v] / n
                    local R = esum[v] / math.max(ecount[v], 1)
                    newP[v] = (Q + R * 2 + p * (n - 3)) / n
                end
            end
        else
            for v = 1, V do
                newP[v] = P[v]
            end
        end
        local mc, mu = m.C, m.UV
        local newF: { { number } } = {}
        local newC: { { Color3 } }? = if mc then {} else nil
        local newU: { { Vector2 } }? = if mu then {} else nil
        for fi, f in F do
            local n = #f
            local fp = V + #order + fi
            for k = 1, n do
                local prev, nxt = f[(k - 2) % n + 1], f[k % n + 1]
                table.insert(newF, {
                    f[k],
                    edges[MeshKit.edgeKey(f[k], nxt)].index,
                    fp,
                    edges[MeshKit.edgeKey(prev, f[k])].index,
                })
                if newC and mc then
                    local cc = mc[fi]
                    table.insert(newC, { cc[k], mixColor(cc[k], cc[k % n + 1]), avgColor(cc), mixColor(cc[(k - 2) % n + 1], cc[k]) })
                end
                if newU and mu then
                    local uu = mu[fi]
                    table.insert(newU, { uu[k], (uu[k] + uu[k % n + 1]) / 2, avgUV(uu), (uu[(k - 2) % n + 1] + uu[k]) / 2 })
                end
            end
        end
        m.P, m.F, m.C, m.UV = newP, newF, newC, newU
    end
    return nil
end

local function reverseFace(m: KMesh, i: number)
    local f = m.F[i]
    local n = #f
    local function rev(t: { any })
        -- keep the first corner, reverse the rest: {1, 2, 3, 4} -> {1, 4, 3, 2}
        for k = 2, math.floor((n + 1) / 2) do
            t[k], t[n - k + 2] = t[n - k + 2], t[k]
        end
    end
    rev(f)
    local mc, mu = m.C, m.UV
    if mc then
        rev(mc[i])
    end
    if mu then
        rev(mu[i])
    end
end

function MeshKit.flip(m: KMesh, sel: FaceSet)
    for i in sel do
        reverseFace(m, i)
    end
end

-- Extrudes the selected faces `distance` studs. Connected faces move as one
-- region (along their average normal, or each vertex along its own averaged
-- normal with along = "normal", or along a vector); individual = true
-- extrudes each face on its own. New side walls join the old rim.
function MeshKit.extrude(m: KMesh, sel: FaceSet, distance: number, individual: boolean?, along: any): (number, string?)
    local P, F = m.P, m.F
    local groups: { { number } } = {}
    if individual then
        for i in sel do
            table.insert(groups, { i })
        end
    else
        local list: { number } = {}
        for i in sel do
            table.insert(list, i)
        end
        table.sort(list)
        -- one group per edge-connected island of the selection
        local byEdge: { [number]: { number } } = {}
        for _, fi in list do
            local f = F[fi]
            for k = 1, #f do
                local key = MeshKit.edgeKey(f[k], f[k % #f + 1])
                local faces = byEdge[key]
                if faces then
                    table.insert(faces, fi)
                else
                    byEdge[key] = { fi }
                end
            end
        end
        local seen: { [number]: boolean } = {}
        for _, start in list do
            if not seen[start] then
                seen[start] = true
                local group = { start }
                local q = 1
                while q <= #group do
                    local f = F[group[q]]
                    for k = 1, #f do
                        for _, fi in byEdge[MeshKit.edgeKey(f[k], f[k % #f + 1])] do
                            if not seen[fi] then
                                seen[fi] = true
                                table.insert(group, fi)
                            end
                        end
                    end
                    q += 1
                end
                table.sort(group)
                table.insert(groups, group)
            end
        end
    end
    local added = 0
    for _, group in groups do
        local directed: { [number]: boolean } = {}
        local areaN = Vector3.zero
        local areaSum = 0
        local vnorm: { [number]: Vector3 } = {}
        for _, fi in group do
            local f = F[fi]
            local fn = MeshKit.faceNormal(P, f)
            areaN += fn
            areaSum += fn.Magnitude
            for k = 1, #f do
                directed[f[k] * 65536 + f[k % #f + 1]] = true
                vnorm[f[k]] = (vnorm[f[k]] or Vector3.zero) + MeshKit.unit(fn)
            end
        end
        local dirFor: (number) -> Vector3
        if typeof(along) == "Vector3" then
            local d = MeshKit.unit(along)
            dirFor = function(_v)
                return d
            end
        elseif along == "normal" or areaN.Magnitude < 1e-3 * areaSum then
            -- also when the region's normals cancel out (a ring, a closed shell)
            dirFor = function(v)
                return MeshKit.unit(vnorm[v])
            end
        else
            local d = MeshKit.unit(areaN)
            dirFor = function(_v)
                return d
            end
        end
        local dup: { [number]: number } = {}
        for v in vnorm do
            table.insert(P, P[v] + dirFor(v) * distance)
            dup[v] = #P
        end
        if #P > MeshKit.MAX_VERTS then
            return added, "extrude would pass the vertex limit"
        end
        local mc, mu = m.C, m.UV
        for _, fi in group do
            local f = F[fi]
            local n = #f
            for k = 1, n do
                local a, b = f[k], f[k % n + 1]
                if not directed[b * 65536 + a] then
                    local len = (P[b] - P[a]).Magnitude
                    local cols = if mc then { mc[fi][k], mc[fi][k % n + 1], mc[fi][k % n + 1], mc[fi][k] } else nil
                    local uvs = if mu then { Vector2.new(0, 0), Vector2.new(len / 4, 0), Vector2.new(len / 4, math.abs(distance) / 4), Vector2.new(0, math.abs(distance) / 4) } else nil
                    -- faces out for both signs: the wall's normal follows the extrusion
                    MeshKit.addFace(m, { a, b, dup[b], dup[a] }, uvs, cols)
                    added += 1
                end
            end
            for k, v in f do
                f[k] = dup[v]
            end
        end
    end
    MeshKit.compact(m)
    if MeshKit.triCount(m) > MeshKit.MAX_TRIS then
        return added, "extrude passed the triangle limit"
    end
    return added, nil
end

-- Insets each selected face by `amount` studs (optionally raised `depth`),
-- leaving a ring of quads around a smaller copy of the face.
function MeshKit.inset(m: KMesh, sel: FaceSet, amount: number, depth: number?): number
    local P = m.P
    local count = 0
    local ids: { number } = {}
    for i in sel do
        table.insert(ids, i)
    end
    table.sort(ids)
    local mc, mu = m.C, m.UV
    for _, fi in ids do
        local f = m.F[fi]
        local n = #f
        local nrm = MeshKit.unit(MeshKit.faceNormal(P, f))
        -- lim = distance from the center to the nearest edge line; for a
        -- triangle that is below the inradius, where the inset would flip
        local c = MeshKit.faceCenter(P, f)
        local minEdge, lim = math.huge, math.huge
        for k = 1, n do
            local a = P[f[k]]
            local e = P[f[k % n + 1]] - a
            minEdge = math.min(minEdge, e.Magnitude)
            lim = math.min(lim, (c - a):Cross(MeshKit.unit(e)).Magnitude)
        end
        local t = math.min(amount, minEdge * 0.45, lim * 0.9)
        local inner: { number } = table.create(n, 0)
        for k = 1, n do
            local p = P[f[k]]
            local dp = MeshKit.unit(p - P[f[(k - 2) % n + 1]])
            local dn = MeshKit.unit(P[f[k % n + 1]] - p)
            local mp, mn = nrm:Cross(dp), nrm:Cross(dn)
            local denom = math.max(1 + mp:Dot(mn), 0.2)
            table.insert(P, p + (mp + mn) * (t / denom) + nrm * (depth or 0))
            inner[k] = #P
        end
        local cc = if mc then mc[fi] else nil
        local uu = if mu then mu[fi] else nil
        for k = 1, n do
            local k2 = k % n + 1
            MeshKit.addFace(m, { f[k], f[k2], inner[k2], inner[k] },
                if uu then { uu[k], uu[k2], uu[k2], uu[k] } else nil,
                if cc then { cc[k], cc[k2], cc[k2], cc[k] } else nil)
        end
        for k = 1, n do
            f[k] = inner[k]
        end
        count += 1
    end
    return count
end

-- Splits quads into triangles along the shorter diagonal.
function MeshKit.triangulate(m: KMesh, sel: FaceSet?)
    local P = m.P
    local F: { { number } } = {}
    local mc, mu = m.C, m.UV
    local C: { { Color3 } }? = if mc then {} else nil
    local U: { { Vector2 } }? = if mu then {} else nil
    for i, f in m.F do
        if #f == 4 and (not sel or sel[i]) then
            local a, b, c, d = 1, 2, 3, 4
            if (P[f[2]] - P[f[4]]).Magnitude < (P[f[1]] - P[f[3]]).Magnitude then
                a, b, c, d = 2, 3, 4, 1
            end
            table.insert(F, { f[a], f[b], f[c] })
            table.insert(F, { f[c], f[d], f[a] })
            if C and mc then
                local cc = mc[i]
                table.insert(C, { cc[a], cc[b], cc[c] })
                table.insert(C, { cc[c], cc[d], cc[a] })
            end
            if U and mu then
                local uu = mu[i]
                table.insert(U, { uu[a], uu[b], uu[c] })
                table.insert(U, { uu[c], uu[d], uu[a] })
            end
        else
            table.insert(F, f)
            if C and mc then
                table.insert(C, mc[i])
            end
            if U and mu then
                table.insert(U, mu[i])
            end
        end
    end
    m.F, m.C, m.UV = F, C, U
end

-- Merges triangle t2 into t1 when they share an edge: returns the quad corner
-- order as {i1, i2, i3} indices into t1 plus the index of t2's extra corner.
local function quadFromPair(t1: { number }, t2: { number }): ({ number }?, number?)
    local extra2 = 0
    for k, v in t2 do
        if not table.find(t1, v) then
            if extra2 ~= 0 then
                return nil, nil
            end
            extra2 = k
        end
    end
    local lone = 0
    for k, v in t1 do
        if not table.find(t2, v) then
            lone = k
        end
    end
    if extra2 == 0 or lone == 0 then
        return nil, nil
    end
    -- rotate t1 so its lone corner is second: (a, b, c), shared edge c -> a
    local a = (lone - 2) % 3 + 1
    local c = lone % 3 + 1
    -- t2 must run a -> c for consistent winding
    local ia, ic = table.find(t2, t1[a]), table.find(t2, t1[c])
    if not ia or not ic or ic ~= ia % 3 + 1 then
        return nil, nil
    end
    return { a, lone, c }, extra2
end

-- Pairs neighbouring triangles into quads when they are nearly coplanar
-- (within `angle` degrees) and form a reasonably square quad.
function MeshKit.quadify(m: KMesh, angle: number?): number
    local P, F = m.P, m.F
    local cosLimit = math.cos(math.rad(angle or 40))
    local E = MeshKit.edgeFaces(m)
    local cand: { { number } } = {}
    for _, faces in E do
        if #faces == 2 then
            local f1, f2 = faces[1], faces[2]
            if #F[f1] == 3 and #F[f2] == 3 then
                local n1 = MeshKit.unit(MeshKit.faceNormal(P, F[f1]))
                local n2 = MeshKit.unit(MeshKit.faceNormal(P, F[f2]))
                local dot = n1:Dot(n2)
                if dot >= cosLimit then
                    local order, extra = quadFromPair(F[f1], F[f2])
                    if order and extra then
                        local q = { F[f1][order[1]], F[f1][order[2]], F[f1][order[3]], F[f2][extra] }
                        -- squareness: corners near 90 degrees; every corner must
                        -- be convex (a dart puts its face point on a corner)
                        local score = dot
                        local nq = MeshKit.unit(MeshKit.faceNormal(P, q))
                        local convex = true
                        for k = 1, 4 do
                            local p = P[q[k]]
                            local u = MeshKit.unit(P[q[k % 4 + 1]] - p)
                            local v = MeshKit.unit(P[q[(k - 2) % 4 + 1]] - p)
                            score -= math.abs(u:Dot(v)) * 0.5
                            if u:Cross(v):Dot(nq) <= 1e-6 then
                                convex = false
                            end
                        end
                        if convex then
                            table.insert(cand, { score, f1, f2 })
                        end
                    end
                end
            end
        end
    end
    table.sort(cand, function(x, y)
        return x[1] > y[1]
    end)
    local used: { [number]: boolean } = {}
    local drop: { [number]: boolean } = {}
    local mc, mu = m.C, m.UV
    local merged = 0
    for _, c in cand do
        local f1, f2 = c[2], c[3]
        if not used[f1] and not used[f2] then
            local order, extra = quadFromPair(F[f1], F[f2])
            if order and extra then
                used[f1], used[f2] = true, true
                local t1, t2 = F[f1], F[f2]
                F[f1] = { t1[order[1]], t1[order[2]], t1[order[3]], t2[extra] }
                if mc then
                    mc[f1] = { mc[f1][order[1]], mc[f1][order[2]], mc[f1][order[3]], mc[f2][extra] }
                end
                if mu then
                    mu[f1] = { mu[f1][order[1]], mu[f1][order[2]], mu[f1][order[3]], mu[f2][extra] }
                end
                drop[f2] = true
                merged += 1
            end
        end
    end
    if merged > 0 then
        MeshKit.filterFaces(m, function(i)
            return not drop[i]
        end)
    end
    return merged
end

-- Makes the mesh symmetric across the plane axis = 0: keeps the `side` half
-- ("+" or "-") and mirrors it over (cut = true), or adds a mirrored copy
-- (cut = false). Vertices within `tolerance` of the plane are snapped and shared.
function MeshKit.mirror(m: KMesh, axisName: string?, side: string?, cut: boolean?, tolerance: number?): string?
    local ax = MeshKit.axis(axisName or "x")
    if not ax then
        return "axis must be x, y or z"
    end
    if side ~= nil and side ~= "+" and side ~= "-" then
        return 'mirror side must be "+" or "-"'
    end
    ax = Vector3.new(math.abs(ax.X), math.abs(ax.Y), math.abs(ax.Z))
    local lo, hi = MeshKit.bounds(m)
    local tol = tolerance or math.max((hi - lo).Magnitude * 1e-4, 1e-4)
    local P = m.P
    for i, p in P do
        if math.abs(p:Dot(ax)) <= tol then
            P[i] = p - ax * p:Dot(ax)
        end
    end
    local keepSign = if side == "-" then -1 else 1
    if cut ~= false then
        -- Cut faces that cross the plane (snapped vertices are exactly on it),
        -- so the kept half ends on the plane. Cut points are shared per edge.
        local cutAt: { [number]: number } = {}
        local mc, mu = m.C, m.UV
        for fi = 1, #m.F do
            local f = m.F[fi]
            local n = #f
            local d = table.create(n, 0)
            local pos, neg = false, false
            for k, v in f do
                d[k] = P[v]:Dot(ax) * keepSign
                pos = pos or d[k] > 0
                neg = neg or d[k] < 0
            end
            if pos and neg then
                local vs: { number } = {}
                local us: { Vector2 } = {}
                local cs: { Color3 } = {}
                for k = 1, n do
                    local k2 = k % n + 1
                    if d[k] >= 0 then
                        table.insert(vs, f[k])
                        if mu then
                            table.insert(us, mu[fi][k])
                        end
                        if mc then
                            table.insert(cs, mc[fi][k])
                        end
                    end
                    if (d[k] > 0 and d[k2] < 0) or (d[k] < 0 and d[k2] > 0) then
                        local t = d[k] / (d[k] - d[k2])
                        local key = MeshKit.edgeKey(f[k], f[k2])
                        local v = cutAt[key]
                        if not v then
                            local p = P[f[k]]:Lerp(P[f[k2]], t)
                            table.insert(P, p - ax * p:Dot(ax))
                            v = #P
                            cutAt[key] = v
                        end
                        table.insert(vs, v)
                        if mu then
                            table.insert(us, mu[fi][k]:Lerp(mu[fi][k2], t))
                        end
                        if mc then
                            table.insert(cs, mc[fi][k]:Lerp(mc[fi][k2], t))
                        end
                    end
                end
                -- the kept part (3 to 5 corners) as a fan of quads from corner 1
                local a = 2
                while a < #vs do
                    local b = math.min(a + 2, #vs)
                    local g, gu, gc = { vs[1] }, { us[1] }, { cs[1] }
                    for j = a, b do
                        table.insert(g, vs[j])
                        if mu then
                            table.insert(gu, us[j])
                        end
                        if mc then
                            table.insert(gc, cs[j])
                        end
                    end
                    if a == 2 then
                        m.F[fi] = g
                        if mu then
                            mu[fi] = gu
                        end
                        if mc then
                            mc[fi] = gc
                        end
                    else
                        MeshKit.addFace(m, g, if mu then gu else nil, if mc then gc else nil)
                    end
                    a = b
                end
            end
        end
        MeshKit.filterFaces(m, function(i)
            for _, v in m.F[i] do
                if P[v]:Dot(ax) * keepSign < 0 then
                    return false
                end
            end
            return true
        end)
        MeshKit.compact(m)
        P = m.P
    end
    local s = Vector3.one - ax * 2
    local map: { [number]: number } = {}
    local count = #P
    for i = 1, count do
        local p = P[i]
        if math.abs(p:Dot(ax)) <= tol then
            map[i] = i
        else
            table.insert(P, p * s)
            map[i] = #P
        end
    end
    local faces = #m.F
    local mc, mu = m.C, m.UV
    for i = 1, faces do
        local f = m.F[i]
        local g = table.create(#f, 0)
        for k, v in f do
            g[k] = map[v]
        end
        local fi = MeshKit.addFace(m, g, if mu then table.clone(mu[i]) else nil, if mc then table.clone(mc[i]) else nil)
        if fi then
            reverseFace(m, fi)
        end
    end
    MeshKit.clean(m)
    if MeshKit.triCount(m) > MeshKit.MAX_TRIS then
        return "mirror passed the triangle limit"
    end
    return nil
end

-- Gives an open surface thickness: an inner copy (reversed) `thickness`
-- studs behind it and walls along the open edges.
function MeshKit.solidify(m: KMesh, thickness: number): string?
    local P = m.P
    local N = MeshKit.vertexNormals(m)
    local count, faces = #P, #m.F
    for i = 1, count do
        table.insert(P, P[i] - N[i] * thickness)
    end
    local E = MeshKit.edgeFaces(m)
    local mc, mu = m.C, m.UV
    for i = 1, faces do
        local f = m.F[i]
        local g = table.create(#f, 0)
        for k, v in f do
            g[k] = v + count
        end
        local fi = MeshKit.addFace(m, g, if mu then table.clone(mu[i]) else nil, if mc then table.clone(mc[i]) else nil)
        if fi then
            reverseFace(m, fi)
        end
        local n = #f
        for k = 1, n do
            local a, b = f[k], f[k % n + 1]
            if #E[MeshKit.edgeKey(a, b)] == 1 then
                MeshKit.addFace(m, { b, a, a + count, b + count }, nil, if mc then { mc[i][k % n + 1], mc[i][k], mc[i][k], mc[i][k % n + 1] } else nil)
            end
        end
    end
    if thickness < 0 then
        -- the copy lies in front, so the whole slab is inside out
        for fi = 1, #m.F do
            reverseFace(m, fi)
        end
    end
    if MeshKit.triCount(m) > MeshKit.MAX_TRIS then
        return "solidify passed the triangle limit"
    end
    return nil
end

-- Paints flat face colors on the selected faces.
function MeshKit.paintFaces(m: KMesh, sel: FaceSet, color: Color3): number
    local C = MeshKit.ensureColors(m)
    local count = 0
    for i in sel do
        C[i] = table.create(#m.F[i], color)
        count += 1
    end
    return count
end

-- Blends vertex colors toward `color` by each vertex's weight (smooth paint).
function MeshKit.paintVerts(m: KMesh, w: Weights, color: Color3): number
    local C = MeshKit.ensureColors(m)
    local count = 0
    for fi, f in m.F do
        local cc = C[fi]
        for k, v in f do
            local wi = w[v]
            if wi then
                cc[k] = cc[k]:Lerp(color, math.clamp(wi, 0, 1))
                count += 1
            end
        end
    end
    return count
end

-- Color ramp along an axis: stops = {{t, Color3}} with t in 0..1 across
-- [lo, hi] (default: the mesh bounds along the axis).
function MeshKit.gradient(m: KMesh, w: Weights, axisName: string?, stops: { { any } }, lo: number?, hi: number?)
    local ax = MeshKit.axis(axisName or "y") or Vector3.new(0, 1, 0)
    local blo, bhi = math.huge, -math.huge
    for _, p in m.P do
        local h = p:Dot(ax)
        blo, bhi = math.min(blo, h), math.max(bhi, h)
    end
    local a, b = lo or blo, hi or bhi
    local span = math.max(b - a, 1e-6)
    -- ties keep their given order (table.sort isn't stable): equal t = a hard edge
    for i, s in stops do
        s[3] = i
    end
    table.sort(stops, function(x, y)
        return x[1] < y[1] or (x[1] == y[1] and x[3] < y[3])
    end)
    local function sample(t: number): Color3
        if t <= stops[1][1] then
            return stops[1][2]
        end
        for k = 2, #stops do
            if t <= stops[k][1] then
                local t0, t1 = stops[k - 1][1], stops[k][1]
                return (stops[k - 1][2] :: Color3):Lerp(stops[k][2], (t - t0) / math.max(t1 - t0, 1e-6))
            end
        end
        return stops[#stops][2]
    end
    local C = MeshKit.ensureColors(m)
    for fi, f in m.F do
        for k, v in f do
            local wi = w[v]
            if wi then
                local c = sample(math.clamp((m.P[v]:Dot(ax) - a) / span, 0, 1))
                C[fi][k] = if wi >= 1 then c else C[fi][k]:Lerp(c, wi)
            end
        end
    end
end

-- Random brightness variation: per face (scale = nil or 0) or smooth noise
-- with features `scale` studs across, sampled at frame * p when given.
function MeshKit.colorNoise(m: KMesh, amount: number, scale: number?, seed: number?, sel: FaceSet?, frame: CFrame?)
    local C = MeshKit.ensureColors(m)
    local rand = MeshKit.rng(seed or 1)
    local freq = if scale and scale > 0 then 1 / scale else nil
    for fi, f in m.F do
        if not sel or sel[fi] then
            local cc = C[fi]
            local faceShift = rand() * 2 - 1
            for k, v in f do
                local q = if frame then frame * m.P[v] else m.P[v]
                local shift = if freq then MeshKit.fbm(q, freq, 2, seed or 1) * 2 else faceShift
                local c = cc[k]
                local f2 = 1 + shift * amount
                cc[k] = Color3.new(math.clamp(c.R * f2, 0, 1), math.clamp(c.G * f2, 0, 1), math.clamp(c.B * f2, 0, 1))
            end
        end
    end
end

-- Darkens creases (Blender's "dirty vertex colors"); flat and convex areas
-- keep their color.
function MeshKit.cavity(m: KMesh, strength: number, blur: number?)
    local P = m.P
    local N = MeshKit.vertexNormals(m)
    local nb = MeshKit.neighbors(m)
    local tone = table.create(#P, 0)
    for i, p in P do
        local list = nb[i]
        if #list > 0 then
            local v = Vector3.zero
            for _, j in list do
                v += MeshKit.unit(P[j] - p)
            end
            -- > 0 when neighbors rise above the tangent plane (a crease)
            tone[i] = N[i]:Dot(v / #list)
        end
    end
    for _ = 1, math.clamp(math.round(blur or 1), 0, 10) do
        local nextTone = table.create(#P, 0)
        for i in P do
            local list = nb[i]
            local s = tone[i]
            for _, j in list do
                s += tone[j]
            end
            nextTone[i] = s / (#list + 1)
        end
        tone = nextTone
    end
    -- the deepest crease gets the full strength; the floor keeps shallow dents light
    local peak = 0.1
    for _, t in tone do
        peak = math.max(peak, t)
    end
    local C = MeshKit.ensureColors(m)
    for fi, f in m.F do
        for k, v in f do
            local shade = 1 - strength * (math.max(tone[v], 0) / peak)
            local c = C[fi][k]
            C[fi][k] = Color3.new(math.clamp(c.R * shade, 0, 1), math.clamp(c.G * shade, 0, 1), math.clamp(c.B * shade, 0, 1))
        end
    end
end

-- UV projection per face corner: box (by each face's main axis), planar
-- (along `axis`), cylinder or sphere (around `axis` through the center).
-- `scale` = studs per UV unit (default: the mesh size, so UVs span 0..1).
function MeshKit.uvProject(m: KMesh, mode: string, scale: number?, axisName: string?): string?
    local P = m.P
    local lo, hi = MeshKit.bounds(m)
    local c = (lo + hi) / 2
    local size = math.max(hi.X - lo.X, hi.Y - lo.Y, hi.Z - lo.Z, 1e-6)
    local s = scale or size
    local U = MeshKit.ensureUV(m)
    local ax = MeshKit.axis(axisName or "y") or Vector3.new(0, 1, 0)
    ax = Vector3.new(math.abs(ax.X), math.abs(ax.Y), math.abs(ax.Z))
    local function frame(n: Vector3): (Vector3, Vector3)
        local best, bestDot = MeshKit.BOX_SIDES[1], -math.huge
        for _, side in MeshKit.BOX_SIDES do
            local d = n:Dot(side[1])
            if d > bestDot then
                best, bestDot = side, d
            end
        end
        return best[2], best[3]
    end
    for fi, f in m.F do
        local uv = table.create(#f, MeshKit.UV0)
        if mode == "box" or mode == "planar" then
            local right, down = frame(if mode == "box" then MeshKit.faceNormal(P, f) else ax)
            for k, v in f do
                local d = P[v] - c
                uv[k] = Vector2.new(d:Dot(right) / s + 0.5, d:Dot(down) / s + 0.5)
            end
        elseif mode == "cylinder" or mode == "sphere" then
            local right = if ax.Y > 0.5 then Vector3.new(1, 0, 0) else Vector3.new(0, 1, 0)
            local back = ax:Cross(right)
            local onAxis: { [number]: boolean } = {}
            local umin, umax = math.huge, -math.huge
            for k, v in f do
                local d = P[v] - c
                local h = d:Dot(ax)
                -- a corner on the axis (pole, cap center) has no angle: it gets its face's mean u below
                local u = 0.5
                if (d - ax * h).Magnitude < 1e-6 * size then
                    onAxis[k] = true
                else
                    u = (math.atan2(-d:Dot(back), d:Dot(right)) / (2 * math.pi)) % 1
                    umin, umax = math.min(umin, u), math.max(umax, u)
                end
                local vv = if mode == "sphere"
                    then math.acos(math.clamp(h / math.max(d.Magnitude, 1e-9), -1, 1)) / math.pi
                    else 0.5 - h / s
                uv[k] = Vector2.new(u, vv)
            end
            -- seam: keep a face from wrapping across u = 0/1
            local sum, n = 0, 0
            for k, q in uv do
                if not onAxis[k] then
                    local x = if umax - umin > 0.5 and q.X < 0.5 then q.X + 1 else q.X
                    uv[k] = Vector2.new(x, q.Y)
                    sum += x
                    n += 1
                end
            end
            if n > 0 then
                for k in onAxis do
                    uv[k] = Vector2.new(sum / n, uv[k].Y)
                end
            end
        else
            return "uv mode must be box, planar, cylinder or sphere"
        end
        U[fi] = uv
    end
    return nil
end

-- Normal groups for auto-smooth: corners of faces that meet across an edge
-- bent less than m.smooth degrees share one (engine-computed) normal.
-- Returns group ids parallel to F, and the group count.
function MeshKit.normalGroups(m: KMesh): ({ { number } }, number)
    local F = m.F
    local offset = table.create(#F, 0)
    local total = 0
    for i, f in F do
        offset[i] = total
        total += #f
    end
    local parent = table.create(total, 0)
    for i = 1, total do
        parent[i] = i
    end
    local function find(x: number): number
        while parent[x] ~= x do
            parent[x] = parent[parent[x]]
            x = parent[x]
        end
        return x
    end
    local angle = m.smooth
    if angle > 0 then
        local P = m.P
        local cosLimit = math.cos(math.rad(math.min(angle, 180)))
        local FN = table.create(#F)
        for i, f in F do
            FN[i] = MeshKit.unit(MeshKit.faceNormal(P, f))
        end
        for _, faces in MeshKit.edgeFaces(m) do
            if #faces == 2 then
                local f1, f2 = faces[1], faces[2]
                if angle >= 180 or FN[f1]:Dot(FN[f2]) >= cosLimit then
                    local a, b = F[f1], F[f2]
                    for k1, v in a do
                        local k2 = table.find(b, v)
                        if k2 then
                            local r1, r2 = find(offset[f1] + k1), find(offset[f2] + k2)
                            if r1 ~= r2 then
                                parent[r1] = r2
                            end
                        end
                    end
                end
            end
        end
    end
    local ids: { [number]: number } = {}
    local count = 0
    local out: { { number } } = table.create(#F)
    for i, f in F do
        local g = table.create(#f, 0)
        for k = 1, #f do
            local root = find(offset[i] + k)
            local id = ids[root]
            if not id then
                count += 1
                id = count
                ids[root] = id
            end
            g[k] = id
        end
        out[i] = g
    end
    return out, count
end

-- Face kinds in order as a run-length string ("q96", "t20q4"): baked and
-- published meshes turn each quad into two triangles in face order, so this
-- is enough to rebuild the quads after loading.
function MeshKit.faceKinds(m: KMesh): string
    local parts: { string } = {}
    local last, run = "", 0
    for _, f in m.F do
        local kind = if #f == 4 then "q" else "t"
        if kind == last then
            run += 1
        else
            if run > 0 then
                table.insert(parts, last .. run)
            end
            last, run = kind, 1
        end
    end
    if run > 0 then
        table.insert(parts, last .. run)
    end
    return table.concat(parts)
end

-- Rebuilds quads in a triangulated mesh from faceKinds(). Returns false (and
-- leaves the mesh alone) when the triangles don't match the record.
function MeshKit.requadify(m: KMesh, kinds: string): boolean
    local F = m.F
    local plan: { string } = {}
    for kind, n in string.gmatch(kinds, "([qt])(%d+)") do
        for _ = 1, tonumber(n) or 0 do
            table.insert(plan, kind)
        end
    end
    local need = 0
    for _, kind in plan do
        need += if kind == "q" then 2 else 1
    end
    if need ~= #F then
        return false
    end
    local newF: { { number } } = {}
    local mc, mu = m.C, m.UV
    if (mc and #mc ~= #F) or (mu and #mu ~= #F) then
        return false
    end
    local newC: { { Color3 } }? = if mc then {} else nil
    local newU: { { Vector2 } }? = if mu then {} else nil
    local i = 1
    for _, kind in plan do
        if kind == "q" then
            local t1, t2 = F[i], F[i + 1]
            if #t1 ~= 3 or #t2 ~= 3 then
                return false
            end
            local order, extra = quadFromPair(t1, t2)
            if not order or not extra then
                return false
            end
            table.insert(newF, { t1[order[1]], t1[order[2]], t1[order[3]], t2[extra] })
            if newC and mc then
                table.insert(newC, { mc[i][order[1]], mc[i][order[2]], mc[i][order[3]], mc[i + 1][extra] })
            end
            if newU and mu then
                table.insert(newU, { mu[i][order[1]], mu[i][order[2]], mu[i][order[3]], mu[i + 1][extra] })
            end
            i += 2
        else
            table.insert(newF, F[i])
            if newC and mc then
                table.insert(newC, mc[i])
            end
            if newU and mu then
                table.insert(newU, mu[i])
            end
            i += 1
        end
    end
    m.F, m.C, m.UV = newF, newC, newU
    return true
end

-- Compact JSON-ready form (sidecar backups): positions rounded to 0.1 mm.
function MeshKit.encode(m: KMesh): any
    local v = table.create(#m.P * 3, 0)
    for i, p in m.P do
        v[i * 3 - 2] = math.round(p.X * 10000) / 10000
        v[i * 3 - 1] = math.round(p.Y * 10000) / 10000
        v[i * 3] = math.round(p.Z * 10000) / 10000
    end
    local f: { number } = {}
    for _, face in m.F do
        table.insert(f, #face)
        for _, i in face do
            table.insert(f, i)
        end
    end
    local out: any = { v = v, f = f, smooth = m.smooth }
    local mc, mu = m.C, m.UV
    -- C/UV are written per corner of F: missing entries become white / (0, 0), extras are dropped
    if mc then
        local function byte(x: number): number
            return math.clamp(math.round(x * 255), 0, 255)
        end
        local c: { string } = {}
        for fi, face in m.F do
            local cc = mc[fi]
            for k = 1, #face do
                local col = if cc and cc[k] then cc[k] else MeshKit.WHITE
                table.insert(c, string.format("%02x%02x%02x", byte(col.R), byte(col.G), byte(col.B)))
            end
        end
        out.c = c
    end
    if mu then
        local u: { number } = {}
        for fi, face in m.F do
            local uu = mu[fi]
            for k = 1, #face do
                local q = if uu and uu[k] then uu[k] else MeshKit.UV0
                table.insert(u, math.round(q.X * 10000) / 10000)
                table.insert(u, math.round(q.Y * 10000) / 10000)
            end
        end
        out.uv = u
    end
    return out
end

function MeshKit.decode(t: any): (KMesh?, string?)
    if type(t) ~= "table" or type(t.v) ~= "table" or type(t.f) ~= "table" then
        return nil, "not an encoded mesh"
    end
    local m = MeshKit.new(tonumber(t.smooth) or 30)
    local v = t.v
    for i = 1, #v // 3 do
        m.P[i] = Vector3.new(v[i * 3 - 2], v[i * 3 - 1], v[i * 3])
    end
    local f = t.f
    local k = 1
    while k <= #f do
        local n = f[k]
        if n ~= 3 and n ~= 4 then
            return nil, "bad face size in encoded mesh"
        end
        local face = table.create(n, 0)
        for j = 1, n do
            face[j] = f[k + j]
        end
        table.insert(m.F, face)
        k += n + 1
    end
    -- C/UV are read per corner of F: a short list (older sources) ends in white / (0, 0), extras are ignored
    if type(t.c) == "table" then
        local C: { { Color3 } } = {}
        local idx = 1
        for _, face in m.F do
            local cc = table.create(#face)
            for j = 1, #face do
                local hex = t.c[idx]
                cc[j] = if type(hex) == "string"
                    then Color3.fromRGB(tonumber(string.sub(hex, 1, 2), 16) or 255, tonumber(string.sub(hex, 3, 4), 16) or 255, tonumber(string.sub(hex, 5, 6), 16) or 255)
                    else MeshKit.WHITE
                idx += 1
            end
            table.insert(C, cc)
        end
        m.C = C
    end
    if type(t.uv) == "table" then
        local U: { { Vector2 } } = {}
        local idx = 1
        for _, face in m.F do
            local uu = table.create(#face)
            for j = 1, #face do
                uu[j] = Vector2.new(tonumber(t.uv[idx]) or 0, tonumber(t.uv[idx + 1]) or 0)
                idx += 2
            end
            table.insert(U, uu)
        end
        m.UV = U
    end
    return m, nil
end

-- Counts for results: vertices, faces, quads, triangles (quads count 2),
-- open edges and non-manifold edges.
function MeshKit.stats(m: KMesh): any
    local open, nonManifold = 0, 0
    for _, faces in MeshKit.edgeFaces(m) do
        if #faces == 1 then
            open += 1
        elseif #faces > 2 then
            nonManifold += 1
        end
    end
    local lo, hi = MeshKit.bounds(m)
    return {
        vertices = #m.P,
        faces = #m.F,
        quads = MeshKit.quadCount(m),
        triangles = MeshKit.triCount(m),
        open_edges = open,
        non_manifold_edges = nonManifold,
        size = { math.round((hi.X - lo.X) * 1000) / 1000, math.round((hi.Y - lo.Y) * 1000) / 1000, math.round((hi.Z - lo.Z) * 1000) / 1000 },
        colors = m.C ~= nil,
        uvs = m.UV ~= nil,
        smooth = m.smooth,
    }
end

-- Creature kit: tubes swept along curves, blobs, spikes, membranes, posing and
-- mirroring, for `run` code that builds creatures and other organic models
-- (skills/mesh-modeling/creatures.md). Builders append faces with a color per
-- corner. A color argument is a Color3, a function (its arguments depend on the
-- builder), or nil for MeshKit.fill, which is the part's color inside `run`.

local function kitColor(c: any, ...: any): Color3
    local col = if c == nil then MeshKit.fill elseif type(c) == "function" then c(...) else c
    if typeof(col) ~= "Color3" then
        error(`a kit color must be a Color3 or a function that returns one, got {typeof(col)}`, 0)
    end
    if col.R ~= col.R or col.G ~= col.G or col.B ~= col.B then
        error("a kit color came out NaN: check its math for 0/0 (a Lerp or smoothstep fed nan or math.huge)", 0)
    end
    return col
end

local function catmullRom(a: any, b: any, c: any, d: any, t: number): any
    local t2, t3 = t * t, t * t * t
    return (b * 2 + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t2 + (b * 3 - a - c * 3 + d) * t3) * 0.5
end

-- 0 below e0, 1 above e1, a smooth ramp between (e0 > e1 ramps downward;
-- e0 = e1 is a step).
function MeshKit.smoothstep(e0: number, e1: number, x: number): number
    if e0 == e1 then
        return if x < e0 then 0 else 1
    end
    local t = math.clamp((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)
end

-- Samples a Catmull-Rom curve through knots {p = Vector3, w = half width,
-- h = half height} (w defaults to 0.5, h to w) about every `step` studs, at
-- least twice per span. Returns the samples {p, w, h, s = arc length,
-- u = s / length} and the length.
function MeshKit.curve(knots: { any }, step: number?): ({ any }, number)
    local n = #knots
    assert(n >= 2, "a curve needs at least 2 knots")
    local st = math.max(step or 0.3, 0.01)
    local S: { any } = {}
    for i = 1, n - 1 do
        local k0, k1, k2, k3 = knots[math.max(i - 1, 1)], knots[i], knots[i + 1], knots[math.min(i + 2, n)]
        local w0, w1, w2, w3 = k0.w or 0.5, k1.w or 0.5, k2.w or 0.5, k3.w or 0.5
        local h0, h1, h2, h3 = k0.h or w0, k1.h or w1, k2.h or w2, k3.h or w3
        local count = math.max(2, math.ceil((k2.p - k1.p).Magnitude / st))
        for j = 0, count - 1 do
            local t = j / count
            table.insert(S, {
                p = catmullRom(k0.p, k1.p, k2.p, k3.p, t),
                w = math.max(catmullRom(w0, w1, w2, w3, t), 0.02),
                h = math.max(catmullRom(h0, h1, h2, h3, t), 0.02),
            })
        end
    end
    local last = knots[n]
    local lastW = last.w or 0.5
    table.insert(S, { p = last.p, w = math.max(lastW, 0.02), h = math.max(last.h or lastW, 0.02) })
    local s = 0
    S[1].s = 0
    for i = 2, #S do
        s += (S[i].p - S[i - 1].p).Magnitude
        S[i].s = s
    end
    for _, smp in S do
        smp.u = if s > 0 then smp.s / s else 0
    end
    return S, s
end

-- Frames along curve samples: t = tangent, x = side, n = t x x (the section's
-- up). The side is carried from sample to sample, so the frames don't twist.
-- Carried frames roll on a curve that bends in 3D (a neck that drops, then a
-- tail that curls): with lockUp, n stays on the `up` side wherever the curve is
-- more than ~12 degrees from vertical, so a spine's top stays on top. A curve
-- that starts upright takes its side from the first sample within ~45 degrees
-- of level (not from the first that leans: a Catmull-Rom curve overshoots the
-- other way before it bends). The side turns to the locked one by at most 30
-- degrees a sample, and not at all where the curve has turned back over itself
-- (more than 120 degrees: a tail curled up and over keeps its top on the
-- inside of the curl), so the tube never twists shut.
function MeshKit.frames(S: { any }, up: Vector3?, lockUp: boolean?)
    local n = #S
    local upDir = up or Vector3.yAxis
    for i = 1, n do
        S[i].t = MeshKit.unit(S[math.min(i + 1, n)].p - S[math.max(i - 1, 1)].p, Vector3.zAxis)
    end
    local side = upDir:Cross(S[1].t)
    if lockUp then
        for i = 1, n do
            local locked = upDir:Cross(S[i].t)
            if locked.Magnitude > 0.7 then
                side = locked
                break
            end
        end
    end
    if side.Magnitude < 1e-3 then
        side = Vector3.xAxis
    end
    for i = 1, n do
        local T: Vector3 = S[i].t
        if lockUp then
            local locked = upDir:Cross(T)
            if locked.Magnitude > 0.2 then
                locked = locked.Unit
                local carried = side - T * side:Dot(T)
                local c = if carried.Magnitude > 1e-6 then carried.Unit:Dot(locked) else 1
                if c >= 0.866 then
                    side = locked
                elseif c > -0.5 then
                    local s0 = carried.Unit
                    side = s0 * 0.866 + s0:Cross(locked).Unit:Cross(s0) * 0.5
                end
            end
        end
        side -= T * side:Dot(T)
        if side.Magnitude < 1e-6 then
            side = T:Cross(if math.abs(T.Y) < 0.9 then Vector3.yAxis else Vector3.xAxis)
        end
        side = side.Unit
        S[i].x = side
        S[i].n = T:Cross(side)
    end
end

-- The point at u (0..1 of the length) along samples from MeshKit.curve.
function MeshKit.curveAt(S: { any }, u: number): Vector3
    local n = #S
    if u <= 0 then
        return S[1].p
    elseif u >= 1 then
        return S[n].p
    end
    local lo, hi = 1, n
    while hi - lo > 1 do
        local mid = (lo + hi) // 2
        if S[mid].u < u then
            lo = mid
        else
            hi = mid
        end
    end
    local a, b = S[lo], S[hi]
    return a.p:Lerp(b.p, (u - a.u) / math.max(b.u - a.u, 1e-9))
end

-- A curve from a to b, pushed by `offset` at its middle (offset * sin(pi * s)):
-- scalloped membrane edges, arches.
function MeshKit.bow(a: Vector3, b: Vector3, offset: Vector3): (number) -> Vector3
    return function(s: number): Vector3
        return a:Lerp(b, s) + offset * math.sin(math.pi * s)
    end
end

local function flipRange(m: KMesh, first: number, last: number)
    for i = first, last do
        reverseFace(m, i)
    end
end

-- Sweeps an ellipse (half width w along the side x, half height h along n)
-- along a Catmull-Rom curve through knots {p, w, h}. opts: sides (12), step
-- (0.3 studs between rings), up, lockUp (see MeshKit.frames), color (Color3,
-- or function(sample, cos, sin) with sin = +1 on the section's top and -1
-- underneath), startCap and endCap ("flat" or "point"), tipColor (the color of
-- a pointed end: a Color3, or function(end sample)). The wall faces out by
-- construction: (x, n, t) is right-handed. Returns the framed samples (for
-- placing things along the tube) and the length.
function MeshKit.tube(m: KMesh, knots: { any }, opts: any?): ({ any }, number)
    local o = if type(opts) == "table" then opts else {}
    local S, len = MeshKit.curve(knots, o.step)
    MeshKit.frames(S, o.up, o.lockUp)
    local sides = math.max(3, math.floor(o.sides or 12))
    local P = m.P
    local rings: { { any } } = table.create(#S)
    for i, smp in S do
        local ring: { any } = table.create(sides)
        for j = 0, sides - 1 do
            local th = j / sides * 2 * math.pi
            local c, s = math.cos(th), math.sin(th)
            table.insert(P, smp.p + smp.x * (smp.w * c) + smp.n * (smp.h * s))
            ring[j + 1] = { id = #P, col = kitColor(o.color, smp, c, s) }
        end
        rings[i] = ring
    end
    for i = 1, #S - 1 do
        local r0, r1 = rings[i], rings[i + 1]
        for j = 1, sides do
            local j2 = j % sides + 1
            local a, b, c, d = r0[j], r0[j2], r1[j2], r1[j]
            MeshKit.addFace(m, { a.id, b.id, c.id, d.id }, nil, { a.col, b.col, c.col, d.col })
        end
    end
    local function cap(ring: { any }, center: Vector3, outward: Vector3, col: Color3)
        local c0 = #m.F + 1
        table.insert(P, center)
        local cid = #P
        for j = 1, sides do
            local j2 = j % sides + 1
            MeshKit.addFace(m, { ring[j].id, ring[j2].id, cid }, nil, { ring[j].col, ring[j2].col, col })
        end
        if c0 <= #m.F and MeshKit.faceNormal(P, m.F[c0]):Dot(outward) < 0 then
            flipRange(m, c0, #m.F)
        end
    end
    if o.startCap then
        local s1 = S[1]
        local tip = if o.startCap == "point" then s1.p - s1.t * math.min(s1.w, s1.h) * 1.2 else s1.p
        cap(rings[1], tip, -s1.t, if o.tipColor ~= nil and o.startCap == "point" then kitColor(o.tipColor, s1) else rings[1][1].col)
    end
    if o.endCap then
        local sn = S[#S]
        local tip = if o.endCap == "point" then sn.p + sn.t * math.min(sn.w, sn.h) * 1.2 else sn.p
        cap(rings[#S], tip, sn.t, if o.tipColor ~= nil and o.endCap == "point" then kitColor(o.tipColor, sn) else rings[#S][1].col)
    end
    return S, len
end

-- An ellipsoid of full `size` at `at` (a CFrame, or a Vector3 for no turn),
-- from MeshKit.sphere with `detail` (8). color: Color3, or function(point,
-- normal) in the part's space.
function MeshKit.blob(m: KMesh, at: any, size: Vector3, detail: number?, color: any?)
    local cf: CFrame = if typeof(at) == "Vector3" then CFrame.new(at) else at
    local s = MeshKit.sphere(size, "quad", detail or 8)
    local base = #m.P
    for _, p in s.P do
        table.insert(m.P, cf * p)
    end
    local inv = Vector3.new(1 / (size.X * size.X), 1 / (size.Y * size.Y), 1 / (size.Z * size.Z))
    local flat = if type(color) == "function" then nil else kitColor(color)
    for _, f in s.F do
        local vs: { number }, cs: { Color3 } = table.create(#f), table.create(#f)
        for k, v in f do
            vs[k] = v + base
            local lp = s.P[v]
            cs[k] = flat or kitColor(color, cf * lp, cf:VectorToWorldSpace(MeshKit.unit(lp * inv)))
        end
        MeshKit.addFace(m, vs, nil, cs)
    end
end

-- A cone from the base center `base` to `tip` (spikes, horns, teeth, claws),
-- `sides` (6) around, colored from baseColor to tipColor (Color3s; nil is the
-- part's color at the base, the base color at the tip).
function MeshKit.spike(m: KMesh, base: Vector3, tip: Vector3, radius: number, sides: number?, baseColor: any?, tipColor: any?)
    local len = (tip - base).Magnitude
    if len < 1e-6 then
        return
    end
    local c = MeshKit.cylinder(Vector3.new(radius * 2, len, radius * 2), sides or 6, 1, 0, true)
    local dir = (tip - base) / len
    local right = dir:Cross(Vector3.yAxis)
    if right.Magnitude < 1e-3 then
        right = Vector3.xAxis - dir * dir.X
    end
    local cf = CFrame.fromMatrix((base + tip) / 2, right.Unit, dir)
    local b0 = #m.P
    for _, p in c.P do
        table.insert(m.P, cf * p)
    end
    local c0 = kitColor(baseColor)
    local c1 = if tipColor ~= nil then kitColor(tipColor) else c0
    for _, f in c.F do
        local vs: { number }, cs: { Color3 } = table.create(#f), table.create(#f)
        for k, v in f do
            vs[k] = v + b0
            cs[k] = c0:Lerp(c1, math.clamp((c.P[v].Y + len / 2) / len, 0, 1) ^ 1.6)
        end
        MeshKit.addFace(m, vs, nil, cs)
    end
end

local function boundary(c: any, name: string): (number) -> Vector3
    if typeof(c) == "Vector3" then
        return function(_: number): Vector3
            return c
        end
    elseif type(c) == "table" and #c >= 2 and type(c[1]) == "table" and typeof(c[1].p) == "Vector3" then
        local u0, u1 = c[1].u, c[#c].u
        if type(u0) ~= "number" or type(u1) ~= "number" then
            error(`kit.membrane: {name} is a list of knots; pass kit.curve(knots) (or the samples kit.tube returns) instead`, 0)
        end
        local S = c
        if u1 < u0 then -- a list turned around: search it in rising u
            S = table.clone(c)
            for i = 1, #S // 2 do
                S[i], S[#S + 1 - i] = S[#S + 1 - i], S[i]
            end
        end
        return function(u: number): Vector3 -- a slice of samples runs 0..1 over its own length
            return MeshKit.curveAt(S, u0 + u * (u1 - u0))
        end
    elseif type(c) == "function" then
        return c
    end
    error(`kit.membrane: {name} must be samples from kit.curve or kit.tube, a function of 0..1, or a Vector3; got {typeof(c)}`, 0)
end

-- A sheet between four boundaries (a Coons patch): left(u) at s = 0, right(u)
-- at s = 1, bottom(s) at u = 0, top(s) at u = 1. A boundary is a function of
-- 0..1, samples from MeshKit.curve or MeshKit.tube, or a Vector3 (a corner the
-- sheet fans out from). opts: ns and nu (8 x 8 cells), sag (studs of billow at
-- the middle), toward (the side the billow and the front face point to),
-- thickness (0.07: two sheets that far apart facing opposite ways, so it shows
-- from both sides; 0 = one sheet), color (Color3, or function(s, u, back)).
-- Left and right run from bottom to top, bottom and top from left to right, and
-- the four meet at the corners; boundaries that don't meet raise an error.
function MeshKit.membrane(m: KMesh, left: any, right: any, bottom: any, top: any, opts: any?)
    local o = if type(opts) == "table" then opts else {}
    local L, R, B, T = boundary(left, "left"), boundary(right, "right"), boundary(bottom, "bottom"), boundary(top, "top")
    local ns, nu = math.max(1, math.floor(o.ns or 8)), math.max(1, math.floor(o.nu or 8))
    local P00, P10, P01, P11 = B(0), B(1), T(0), T(1)
    -- each corner may miss by a quarter of the shorter boundary meeting there
    -- (a point boundary doesn't count), so a short side listed the wrong way fails
    local cL, cR, cB, cT = (L(1) - L(0)).Magnitude, (R(1) - R(0)).Magnitude, (P10 - P00).Magnitude, (P11 - P01).Magnitude
    local worst = 0
    local function corner(p: Vector3, q: Vector3, a: number, b: number)
        local short = if a > 1e-6 and b > 1e-6 then math.min(a, b) elseif a > 1e-6 then a else b
        local miss = (p - q).Magnitude
        if miss > 0.25 * short + 1e-3 then
            worst = math.max(worst, miss)
        end
    end
    corner(L(0), P00, cL, cB)
    corner(R(0), P10, cR, cB)
    corner(L(1), P01, cL, cT)
    corner(R(1), P11, cR, cT)
    if worst > 0 then
        error(`kit.membrane: the boundaries don't meet at the corners ({math.round(worst * 100) / 100} studs apart). left and right run from bottom to top, bottom and top from left to right: left starts where bottom starts, right where bottom ends; list a curve's knots in reverse to turn it`, 0)
    end
    -- The normal from the corners, or from the sides' middles where the two
    -- disagree by more than 45 degrees: where two corners (nearly) meet (a lens
    -- or a leaf), the corners' normal lies in the sheet.
    local cn = ((P10 - P00) + (P11 - P01)):Cross((P01 - P00) + (P11 - P10))
    local mn = (R(0.5) - L(0.5)):Cross(T(0.5) - B(0.5))
    if mn.Magnitude > 1e-9 and (cn.Magnitude < 1e-9 or math.abs(cn:Dot(mn)) < 0.707 * cn.Magnitude * mn.Magnitude) then
        cn = mn
    end
    local nrm = MeshKit.unit(cn, Vector3.zAxis)
    if o.toward and nrm:Dot(o.toward) < 0 then
        nrm = -nrm
    end
    local sag = o.sag or 0
    local row = ns + 1
    local grid: { Vector3 } = table.create(row * (nu + 1))
    for j = 0, nu do
        local u = j / nu
        for i = 0, ns do
            local s = i / ns
            local p = L(u) * (1 - s) + R(u) * s + B(s) * (1 - u) + T(s) * u
                - (P00 * ((1 - s) * (1 - u)) + P10 * (s * (1 - u)) + P01 * ((1 - s) * u) + P11 * (s * u))
            grid[j * row + i + 1] = p + nrm * (sag * math.sin(math.pi * s) * math.sin(math.pi * u))
        end
    end
    -- which way the grid's corner order faces, from a middle cell's diagonals
    -- (they stay apart when a row collapses to a fan corner)
    local mi, mj = ns // 2, nu // 2
    local g0 = grid[mj * row + mi + 1]
    local natural = (grid[(mj + 1) * row + mi + 2] - g0):Cross(grid[(mj + 1) * row + mi + 1] - grid[mj * row + mi + 2]):Dot(nrm) >= 0
    local thick = if o.thickness == nil then 0.07 else o.thickness
    for side = 1, if thick > 0 then 2 else 1 do
        local back = side == 2
        local off = nrm * (if back then -thick / 2 else thick / 2)
        local reversed = if back then natural else not natural
        local vert = MeshKit.welder(m, 1e-4)
        local ids: { number } = table.create(#grid)
        for k, p in grid do
            ids[k] = vert(p + off)
        end
        for j = 0, nu - 1 do
            for i = 0, ns - 1 do
                local ks = { j * row + i + 1, j * row + i + 2, (j + 1) * row + i + 2, (j + 1) * row + i + 1 }
                if reversed then
                    ks = { ks[4], ks[3], ks[2], ks[1] }
                end
                local vs: { number }, cs: { Color3 } = table.create(4), table.create(4)
                for q, k in ks do
                    vs[q] = ids[k]
                    cs[q] = kitColor(o.color, ((k - 1) % row) / ns, ((k - 1) // row) / nu, back)
                end
                MeshKit.addFace(m, vs, nil, cs)
            end
        end
    end
end

-- A rigid move for MeshKit.transform: scales by `scale` about `pivot`, turns
-- by `rot` and puts the pivot at `to`. Build a head or a wing at rest, then
-- pose it; pass the knots that must follow it (a neck's top) through it too.
function MeshKit.pose(pivot: Vector3, to: Vector3, rot: CFrame, scale: number?): (Vector3) -> Vector3
    local k = scale or 1
    return function(p: Vector3): Vector3
        return to + rot:VectorToWorldSpace((p - pivot) * k)
    end
end

-- Moves vertices first..last (default: 1 .. the last vertex) through fn.
function MeshKit.transform(m: KMesh, fn: (Vector3) -> Vector3, first: number?, last: number?)
    local P = m.P
    for i = first or 1, last or #P do
        P[i] = fn(P[i])
    end
end

-- Adds mirrored copies of faces first..last (default: to the last face) across
-- x = 0, wound to face out, with their colors and UVs. Build the right side
-- (+X), then mirror it for the left.
function MeshKit.mirrorFaces(m: KMesh, first: number, last: number?)
    local P, C, U = m.P, m.C, m.UV
    local map: { [number]: number } = {}
    local f0 = #m.F + 1
    for i = first, last or #m.F do
        local f = m.F[i]
        local vs: { number } = table.create(#f)
        for k, v in f do
            local nv = map[v]
            if not nv then
                local p = P[v]
                table.insert(P, Vector3.new(-p.X, p.Y, p.Z))
                nv = #P
                map[v] = nv
            end
            vs[k] = nv
        end
        MeshKit.addFace(m, vs, if U and U[i] then table.clone(U[i]) else nil, if C and C[i] then table.clone(C[i]) else nil)
    end
    flipRange(m, f0, #m.F)
end
