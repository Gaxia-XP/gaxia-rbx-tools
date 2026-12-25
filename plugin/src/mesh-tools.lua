-- ---------------------------------------------------------------------------
-- Mesh handlers: kit meshes shown through EditableMesh
-- ---------------------------------------------------------------------------
-- A mesh-tool part is a MeshPart tagged McpMesh. Its kit mesh (quads, colors,
-- UVs, smoothing) is the source of truth and is stored in
-- ServerStorage.McpMeshes.<id> as compressed JSON, so it is saved with the
-- place. The part shows a DataModel content baked from it: that survives undo
-- but not a reload (mesh restore rebakes it, mesh publish uploads it for good).
-- Each call is one undo step that changes the mesh, the part's size and
-- placement, its attributes and the stored source together; after Ctrl+Z the
-- part's McpMeshRev no longer matches the cached mesh, so the next call reads
-- the stored source again. The mesh origin (the part's pivot) stays put while
-- the part itself sits at the center of the geometry.

local ServerStorage = game:GetService("ServerStorage")
local DEFAULT_PART_COLOR = Color3.fromRGB(163, 162, 165)
local MESH_TAG = "McpMesh"
local SOURCE_CHUNK = 190000 -- StringValue.Value must stay under 200,000 characters
local meshLive: { [string]: { m: KMesh, rev: number, part: Instance } } = {}

local EncodingService: any = nil
pcall(function()
    EncodingService = game:GetService("EncodingService")
end)

-- Kit mesh <-> stored text: JSON, Zstd-compressed and base64'd when possible.
local function packSource(m: KMesh): (string, string)
    local json = HttpService:JSONEncode(MeshKit.encode(m))
    if EncodingService then
        local ok, packed = pcall(function()
            local z = EncodingService:CompressBuffer(buffer.fromstring(json), Enum.CompressionAlgorithm.Zstd, 3)
            return buffer.tostring(EncodingService:Base64Encode(z))
        end)
        if ok and type(packed) == "string" then
            return packed, "z1"
        end
    end
    return json, "j1"
end

local function unpackSource(text: string, format: any): (KMesh?, string?)
    local json = text
    if format == "z1" then
        local ok, res = pcall(function()
            local raw = EncodingService:Base64Decode(buffer.fromstring(text))
            return buffer.tostring(EncodingService:DecompressBuffer(raw, Enum.CompressionAlgorithm.Zstd))
        end)
        if not ok then
            return nil, "couldn't unpack the stored mesh: " .. tostring(res)
        end
        json = res
    end
    local ok, data = pcall(function()
        return HttpService:JSONDecode(json)
    end)
    if not ok then
        return nil, "the stored mesh is corrupt"
    end
    return MeshKit.decode(data)
end

-- Stored sources live in ServerStorage.McpMeshes (never replicated to players).
local function sourceHolder(id: string): Instance?
    local root = ServerStorage:FindFirstChild("McpMeshes")
    return if root then root:FindFirstChild(id) else nil
end

-- Call inside the edit's recording, so undo restores the previous source.
local function writeSource(id: string, m: KMesh, rev: number): number
    local root = ServerStorage:FindFirstChild("McpMeshes")
    if not root then
        local folder = Instance.new("Folder")
        folder.Name = "McpMeshes"
        folder.Parent = ServerStorage
        root = folder
    end
    local old = (root :: Instance):FindFirstChild(id)
    if old then
        old.Parent = nil -- not Destroy(): undo has to be able to put it back
    end
    local text, format = packSource(m)
    local holder = Instance.new("Folder")
    holder.Name = id
    holder:SetAttribute("Rev", rev)
    holder:SetAttribute("Format", format)
    for i = 1, math.max(1, math.ceil(#text / SOURCE_CHUNK)) do
        local sv = Instance.new("StringValue")
        sv.Name = tostring(i)
        sv.Value = string.sub(text, (i - 1) * SOURCE_CHUNK + 1, i * SOURCE_CHUNK)
        sv.Parent = holder
    end
    holder.Parent = root
    return #text
end

local function readSource(id: string): (KMesh?, number?, string?)
    local holder = sourceHolder(id)
    if not holder then
        return nil, nil, "no stored source"
    end
    local chunks = holder:GetChildren()
    table.sort(chunks, function(a, b)
        return (tonumber(a.Name) or 0) < (tonumber(b.Name) or 0)
    end)
    local parts = table.create(#chunks)
    for i, sv in chunks do
        parts[i] = if sv:IsA("StringValue") then sv.Value else ""
    end
    local m, err = unpackSource(table.concat(parts), holder:GetAttribute("Format"))
    local rev = holder:GetAttribute("Rev")
    return m, if type(rev) == "number" then rev else nil, err
end

-- JSON -> Roblox values for op parameters.
local function numOf(v: any, default: number?): number?
    return if type(v) == "number" then v else default
end

local function vecOf(v: any): Vector3?
    return if v == nil then nil else toVector3(v)
end

-- Points and directions arrive in mesh space, or in world space with
-- space = "world" (converted through the mesh origin).
local function pointOf(ctx: any, v: any): Vector3?
    local p = vecOf(v)
    if p and ctx.world then
        return (ctx.origin :: CFrame):PointToObjectSpace(p)
    end
    return p
end

local function dirOf(ctx: any, v: any): Vector3?
    local d = vecOf(v)
    if d and ctx.world then
        return (ctx.origin :: CFrame):VectorToObjectSpace(d)
    end
    return d
end

-- An axis name ("x", "-z"); in world space, the mesh-space direction of that
-- world axis (MeshKit.axis takes either).
local function axisOf(ctx: any, name: any, default: string): any
    local ax = if ctx.world then MeshKit.axis(name or default) else nil
    return if ax then (ctx.origin :: CFrame):VectorToObjectSpace(ax) else name
end

-- World orientation angles (degrees, applied like Orientation) in mesh space:
-- for a rotation about world axes (`about` true), or of a world-aligned frame.
local function meshOrientation(ctx: any, deg: Vector3, about: boolean): Vector3
    local d = math.pi / 180
    local R = (ctx.origin :: CFrame).Rotation
    local rm = R:Inverse() * CFrame.fromOrientation(deg.X * d, deg.Y * d, deg.Z * d)
    local x, y, z = (if about then rm * R else rm):ToOrientation()
    return Vector3.new(x, y, z) / d
end

-- A `where` selection in JSON -> the kit's form (see MeshKit.weightAt).
local function whereOf(ctx: any, w: any): (any, string?)
    if w == nil then
        return nil, nil
    end
    if type(w) ~= "table" then
        return nil, "where must be an object"
    end
    local out: any = {
        blend = numOf(w.blend), falloff = w.falloff, axis = w.axis, angle = numOf(w.angle), side = w.side,
        invert = w.invert == true, random = numOf(w.random), seed = numOf(w.seed),
        above = numOf(w.above), below = numOf(w.below),
    }
    local origin: CFrame = ctx.origin
    if ctx.world and (out.above or out.below) then
        -- (origin * p):Dot(ax) = origin.Position:Dot(ax) + p:Dot(axisDir)
        local ax = MeshKit.axis(out.axis or "y") or Vector3.yAxis
        local shift = origin.Position:Dot(ax)
        out.axisDir = origin:VectorToObjectSpace(ax)
        out.above = if out.above then out.above - shift else nil
        out.below = if out.below then out.below - shift else nil
    end
    if w.sphere ~= nil then
        local s = w.sphere
        local c = if type(s) == "table" then pointOf(ctx, s.center) else nil
        local r = if type(s) == "table" then numOf(s.radius) else nil
        if not (c and r) then
            return nil, "where.sphere needs center [x,y,z] and radius"
        end
        out.sphere = { center = c, radius = r }
    end
    if w.box ~= nil then
        -- A world box stays in world space and is tested through the origin (a
        -- rotated part would skew it in mesh space).
        local b = w.box
        local lo, hi
        if type(b) == "table" and b.min ~= nil then
            lo, hi = vecOf(b.min), vecOf(b.max)
        elseif type(b) == "table" and b.center ~= nil then
            local c, s = vecOf(b.center), vecOf(b.size)
            if c and s then
                lo, hi = c - s / 2, c + s / 2
            end
        end
        if not (lo and hi) then
            return nil, "where.box needs min and max (or center and size)"
        end
        out.box = { min = lo:Min(hi), max = lo:Max(hi), frame = if ctx.world then origin else nil }
    end
    if w.normal ~= nil then
        local n = dirOf(ctx, w.normal)
        if not n or n.Magnitude < 1e-9 then
            return nil, "where.normal must be a direction [x,y,z]"
        end
        out.normal = n
    end
    if out.side and out.side ~= "sides" and not MeshKit.SIDES[out.side] then
        return nil, "where.side must be top, bottom, front, back, left, right or sides"
    end
    if ctx.world and out.side then
        -- World sides: "top" faces world up, "sides" are walls to world up.
        if out.side == "sides" then
            out.upDir = origin:VectorToObjectSpace(Vector3.yAxis)
        elseif out.normal == nil then
            out.normal = origin:VectorToObjectSpace(MeshKit.SIDES[out.side])
            out.side = nil
        end
    end
    return out, nil
end

-- Primitive options shared by create and the add op.
local function primOpts(o: any): any
    local seg = o.segments
    return {
        size = vecOf(o.size),
        segments = if type(seg) == "number" then Vector3.new(seg, seg, seg) else vecOf(seg),
        bevel = numOf(o.bevel), bevel_segments = numOf(o.bevel_segments), sides = numOf(o.sides),
        rings = numOf(o.rings), detail = numOf(o.detail), kind = o.kind, top_scale = numOf(o.top_scale),
        caps = if o.caps == nil then nil else o.caps == true,
    }
end

-- A Part, a MeshPart or a whole model -> one kit mesh in `origin` space.
local ROBLOX_CYLINDER = CFrame.Angles(0, 0, math.pi / 2) -- kit cylinders stand on Y; Roblox's lie along X

-- An EditableMesh -> kit mesh (vertices welded, quads rebuilt from `faces`).
local function readEditable(em: any, faces: any): KMesh
    local m = MeshKit.new(30)
    local index: { [number]: number } = {}
    for i, v in em:GetVertices() do
        index[v] = i
        m.P[i] = em:GetPosition(v)
    end
    local C: { { Color3 } } = {}
    local U: { { Vector2 } } = {}
    local colored, mapped = false, false
    for _, f in em:GetFaces() do
        local fv = em:GetFaceVertices(f)
        local face = table.create(#fv, 0)
        for k, v in fv do
            face[k] = index[v]
        end
        local cc = table.create(#fv, MeshKit.WHITE)
        for k, id in em:GetFaceColors(f) do
            local c = em:GetColor(id)
            if c then
                cc[k] = c
                colored = colored or c ~= MeshKit.WHITE
            end
        end
        local uu = table.create(#fv, MeshKit.UV0)
        for k, id in em:GetFaceUVs(f) do
            local uv = em:GetUV(id)
            if uv then
                uu[k] = uv
                mapped = mapped or uv ~= MeshKit.UV0
            end
        end
        table.insert(m.F, face)
        table.insert(C, cc)
        table.insert(U, uu)
    end
    m.C = if colored then C else nil
    m.UV = if mapped then U else nil
    if type(faces) == "string" then
        MeshKit.requadify(m, faces)
    end
    MeshKit.weld(m, 1e-4) -- baked meshes split vertices wherever normals or UVs differ
    return m
end

local function engineMesh(content: any, faces: any): (KMesh?, string?)
    local ok, em = pcall(function()
        return AssetService:CreateEditableMeshAsync(content, { FixedSize = false })
    end)
    if not ok or not em then
        return nil, "couldn't read the mesh: " .. tostring(em)
    end
    local okR, m = pcall(readEditable, em, faces)
    em:Destroy()
    if not okR then
        return nil, "couldn't read the mesh: " .. tostring(m)
    end
    return m, nil
end

-- One part -> a kit mesh in `origin` space. Lossy conversions add a line to `warnings`.
local function partMesh(part: BasePart, origin: CFrame, warnings: { string }): (KMesh?, string?)
    local m: KMesh?
    local rel = origin:ToObjectSpace(part.CFrame)
    local special = part:FindFirstChildWhichIsA("DataModelMesh")
    if special then
        table.insert(warnings, `{pathOf(part)}: its {special.ClassName} is ignored; converted by the part's shape`)
    end
    if part:IsA("MeshPart") then
        local id = part:GetAttribute("McpMeshId")
        local c = part:GetAttribute("McpMeshCenter")
        -- The stored source (mesh-origin space, so minus McpMeshCenter) when its
        -- revision matches, else the shown mesh, else a stale source.
        local stored: KMesh?, srcRev: number?, err: string? = nil, nil, nil
        if type(id) == "string" then
            stored, srcRev, err = readSource(id)
        end
        local sub: KMesh? = nil
        if not (stored and srcRev == part:GetAttribute("McpMeshRev")) then
            local shown, serr = engineMesh(part.MeshContent, part:GetAttribute("McpMeshFaces"))
            if shown then
                local lo, hi = MeshKit.bounds(shown)
                local mid = (lo + hi) / 2
                for i, p in shown.P do
                    shown.P[i] = p - mid
                end
                sub = shown
            elseif stored then
                table.insert(warnings, `{pathOf(part)}: used its stored source, which is at another revision than the part`)
            else
                return nil, err or serr
            end
        end
        if not sub then
            local src = stored :: KMesh
            if typeof(c) == "Vector3" then
                for i, p in src.P do
                    src.P[i] = p - c
                end
            end
            sub = src
        end
        local ms = part.MeshSize
        local s = Vector3.new(
            if ms.X > 1e-6 then part.Size.X / ms.X else 1,
            if ms.Y > 1e-6 then part.Size.Y / ms.Y else 1,
            if ms.Z > 1e-6 then part.Size.Z / ms.Z else 1
        )
        m = sub
        for i, p in (sub :: KMesh).P do
            (sub :: KMesh).P[i] = p * s
        end
    elseif part:IsA("Part") and part.Shape ~= Enum.PartType.CornerWedge then
        local shape = part.Shape
        local size = part.Size
        if shape == Enum.PartType.Ball then
            m = MeshKit.sphere(Vector3.one * math.min(size.X, size.Y, size.Z), "quad", 8) -- Roblox draws the inscribed ball
        elseif shape == Enum.PartType.Cylinder then
            local d = math.min(size.Y, size.Z) -- and a round cylinder along X
            m = MeshKit.cylinder(Vector3.new(d, size.X, d), 24, 1, 1, true, 1)
            rel *= ROBLOX_CYLINDER
        elseif shape == Enum.PartType.Wedge then
            m = MeshKit.wedge(size)
        else
            m = MeshKit.box(size, Vector3.one)
        end
    elseif part:IsA("WedgePart") then
        m = MeshKit.wedge(part.Size)
    else
        -- Unions, corner wedges, trusses: their shape isn't readable here.
        table.insert(warnings, `{pathOf(part)}: a {part.ClassName} converts as its bounding box`)
        rel = origin:ToObjectSpace(part.ExtentsCFrame) -- a union's box can lie off its CFrame
        m = MeshKit.box(part.ExtentsSize, Vector3.one)
    end
    if part.Transparency > 0 then
        table.insert(warnings, `{pathOf(part)}: its Transparency ({part.Transparency}) isn't kept; the mesh is opaque`)
    end
    if (part:IsA("MeshPart") and (part :: MeshPart).TextureID ~= "") or part:FindFirstChildWhichIsA("SurfaceAppearance") or part:FindFirstChildWhichIsA("Decal") then
        table.insert(warnings, `{pathOf(part)}: its textures and decals aren't carried; only colors are`)
    end
    local out = m :: KMesh
    if not out.C then
        MeshKit.paintFaces(out, MeshKit.selectFaces(out, nil), part.Color)
    elseif part.Color ~= MeshKit.WHITE then
        -- a MeshPart's Color tints its vertex colors: keep the look
        local t = part.Color
        for _, cc in out.C :: { { Color3 } } do
            for k, c in cc do
                cc[k] = Color3.new(c.R * t.R, c.G * t.G, c.B * t.B)
            end
        end
    end
    local moved = MeshKit.new(out.smooth)
    MeshKit.append(moved, out, function(p)
        return rel:PointToWorldSpace(p)
    end)
    return moved, nil
end

-- The parts to convert: `inst` itself and its visible descendant parts.
local function instanceParts(inst: Instance, warnings: { string }): { BasePart }
    local list: { BasePart } = {}
    if inst:IsA("BasePart") then
        table.insert(list, inst)
    end
    local hidden = 0
    for _, d in inst:GetDescendants() do
        if d:IsA("BasePart") then
            if d.Transparency >= 1 then
                hidden += 1
            else
                table.insert(list, d)
            end
        end
    end
    if hidden > 0 then
        table.insert(warnings, `{pathOf(inst)}: skipped {hidden} invisible part(s) (Transparency 1)`)
    end
    return list
end

-- The frame of a piece spanning a -> b: its Y axis along the span, its X level
-- (perpendicular to up; along xAxis when the span is upright).
local function spanFrame(a: Vector3, b: Vector3, up: Vector3, xAxis: Vector3): CFrame
    local dir = (b - a).Unit
    local right = dir:Cross(up)
    if right.Magnitude < 1e-3 then
        right = xAxis - dir * xAxis:Dot(dir)
    end
    return CFrame.fromMatrix((a + b) / 2, right.Unit, dir)
end

-- floatingNote checks meshes of up to this many separate pieces.
local FLOAT_MAX_PIECES = 2000
-- A move floatingNote plans for one group: its vertices and the world vector
-- that moves them. `own` is its move without that of the group it sinks
-- into, when that one moves too; `main` marks the main body.
type FloatMove = { verts: { number }, by: Vector3, own: Vector3?, main: boolean? }
-- What floatingNote needs of a part around a mesh, kept while its origin
-- stays (settle's rounds and the final check of one call): its bounds in the
-- mesh's frame and in the world (low and high are its lowest and highest
-- world points), whether a point isn't finite (`bad`: the part is left out),
-- and its faces binned in 2-stud cells of its frame (`big` holds the faces
-- that span more than 64 cells; c0 and c1 are the lowest and highest cells
-- in use). A part without faces (a Studio part far from the mesh, as its 8
-- corners) is its box: center, axes, and half sizes. `cols` holds its
-- lowest and highest world point in each 0.5-stud column of the world's x
-- and z (from its faces' bounds); `wide` the faces that span more than 1,024
-- columns, as {x0, x1, z0, z1, low, high}; `rim` its points on open edges
-- (edges of one face only: the rim of an open tube) in each column, whose
-- world places are wx, wy and wz.
type AnchorPrep = {
    at: CFrame,
    mn: Vector3,
    mx: Vector3,
    wmn: Vector3,
    wmx: Vector3,
    cols: { [number]: { number } },
    wide: { { number } },
    rim: { [number]: { number } },
    wx: { number },
    wy: { number },
    wz: { number },
    low: number,
    high: number,
    bad: boolean,
    cells: { [number]: { number } },
    big: { number },
    c0: { number },
    c1: { number },
    box: { c: Vector3, ax: { Vector3 }, h: { number } }?,
}
local anchorPreps: { [any]: AnchorPrep } = setmetatable({}, { __mode = "k" }) :: any
local ANCHOR_CELL = 2
local FOOT_CELL = 0.5
local function anchorCell(x: number, y: number, z: number): number
    return (x + 50000) * 1e10 + (y + 50000) * 1e5 + (z + 50000)
end
local function anchorPrep(a: KMesh, origin: CFrame, fresh: boolean?): AnchorPrep
    local prep = anchorPreps[a]
    if prep and prep.at == origin and not fresh then
        return prep
    end
    local P = a.P
    -- a point's world place, from its place in the part's frame
    local rx = origin:VectorToObjectSpace(Vector3.new(1, 0, 0))
    local up = origin:VectorToObjectSpace(Vector3.new(0, 1, 0))
    local bz = origin:VectorToObjectSpace(Vector3.new(0, 0, 1))
    local o = origin.Position
    local x0, y0, z0, x1, y1, z1 = math.huge, math.huge, math.huge, -math.huge, -math.huge, -math.huge
    local wx0, wy0, wz0, wx1, wy1, wz1 = math.huge, math.huge, math.huge, -math.huge, -math.huge, -math.huge
    local bad = false
    local WX, WY, WZ = table.create(#P, 0), table.create(#P, 0), table.create(#P, 0)
    for i, p in P do
        local px, py, pz = p.X, p.Y, p.Z
        local sum = px + py + pz
        if sum == sum and math.abs(sum) ~= math.huge then
            x0, y0, z0 = math.min(x0, px), math.min(y0, py), math.min(z0, pz)
            x1, y1, z1 = math.max(x1, px), math.max(y1, py), math.max(z1, pz)
            local wx = o.X + px * rx.X + py * rx.Y + pz * rx.Z
            local wy = o.Y + px * up.X + py * up.Y + pz * up.Z
            local wz = o.Z + px * bz.X + py * bz.Y + pz * bz.Z
            wx0, wy0, wz0 = math.min(wx0, wx), math.min(wy0, wy), math.min(wz0, wz)
            wx1, wy1, wz1 = math.max(wx1, wx), math.max(wy1, wy), math.max(wz1, wz)
            WX[i], WY[i], WZ[i] = wx, wy, wz
        else
            bad = true
        end
    end
    local cells: { [number]: { number } } = {}
    local big: { number } = {}
    local c0x, c0y, c0z, c1x, c1y, c1z = math.huge, math.huge, math.huge, -math.huge, -math.huge, -math.huge
    local box: { c: Vector3, ax: { Vector3 }, h: { number } }? = nil
    if bad or #P == 0 then
        bad = true
    elseif #a.F == 0 and #P == 8 then
        -- the corners aroundParts gives, x outermost: 1 (-,-,-), 2 (-,-,+),
        -- 3 (-,+,-), 5 (+,-,-), 8 (+,+,+)
        local ex, ey, ez = P[5] - P[1], P[3] - P[1], P[2] - P[1]
        local function axis(e: Vector3, fallback: Vector3): Vector3
            return if e.Magnitude > 1e-9 then e.Unit else fallback
        end
        box = {
            c = (P[1] + P[8]) / 2,
            ax = { axis(ex, Vector3.new(1, 0, 0)), axis(ey, Vector3.new(0, 1, 0)), axis(ez, Vector3.new(0, 0, 1)) },
            h = { ex.Magnitude / 2, ey.Magnitude / 2, ez.Magnitude / 2 },
        }
    elseif #a.F == 0 then
        box = {
            c = Vector3.new(x0 + x1, y0 + y1, z0 + z1) / 2,
            ax = { Vector3.new(1, 0, 0), Vector3.new(0, 1, 0), Vector3.new(0, 0, 1) },
            h = { (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2 },
        }
    end
    local cols: { [number]: { number } } = {}
    local wide: { { number } } = {}
    local function mark(x0c: number, x1c: number, z0c: number, z1c: number, lo: number, hi: number)
        local ax, bx = math.floor(x0c / FOOT_CELL), math.floor(x1c / FOOT_CELL)
        local az, bz2 = math.floor(z0c / FOOT_CELL), math.floor(z1c / FOOT_CELL)
        if (bx - ax + 1) * (bz2 - az + 1) > 1024 then
            table.insert(wide, { x0c, x1c, z0c, z1c, lo, hi })
            return
        end
        for cx = ax, bx do
            for cz = az, bz2 do
                local key = anchorCell(cx, 0, cz)
                local c = cols[key]
                if c then
                    c[1], c[2] = math.min(c[1], lo), math.max(c[2], hi)
                else
                    cols[key] = { lo, hi }
                end
            end
        end
    end
    local rim: { [number]: { number } } = {}
    if box and not bad then
        mark(wx0, wx1, wz0, wz1, wy0, wy1)
    elseif not bad then
        local edges: { [number]: number } = {}
        local n = #P + 1
        for _, f in a.F do
            for q = 1, #f do
                local i, j = f[q], f[q % #f + 1]
                local key = if i < j then i * n + j else j * n + i
                edges[key] = (edges[key] or 0) + 1
            end
        end
        local onRim: { [number]: boolean } = {}
        for key, count in edges do
            if count == 1 then
                onRim[key // n] = true
                onRim[key % n] = true
            end
        end
        for i in onRim do
            local key = anchorCell(math.floor(WX[i] / FOOT_CELL), 0, math.floor(WZ[i] / FOOT_CELL))
            local list = rim[key]
            if list then
                table.insert(list, i)
            else
                rim[key] = { i }
            end
        end
    end
    local faceList: { { number } } = if bad then {} else a.F
    for fi, f in faceList do
        do
            local v1 = f[1]
            local ax0, ay0, az0, ax1, ay1, az1 = WX[v1], WY[v1], WZ[v1], WX[v1], WY[v1], WZ[v1]
            for q = 2, #f do
                local v = f[q]
                ax0, ay0, az0 = math.min(ax0, WX[v]), math.min(ay0, WY[v]), math.min(az0, WZ[v])
                ax1, ay1, az1 = math.max(ax1, WX[v]), math.max(ay1, WY[v]), math.max(az1, WZ[v])
            end
            mark(ax0, ax1, az0, az1, ay0, ay1)
        end
        local p1 = P[f[1]]
        local fx0, fy0, fz0, fx1, fy1, fz1 = p1.X, p1.Y, p1.Z, p1.X, p1.Y, p1.Z
        for q = 2, #f do
            local pq = P[f[q]]
            fx0, fy0, fz0 = math.min(fx0, pq.X), math.min(fy0, pq.Y), math.min(fz0, pq.Z)
            fx1, fy1, fz1 = math.max(fx1, pq.X), math.max(fy1, pq.Y), math.max(fz1, pq.Z)
        end
        local cx0, cy0, cz0 = math.floor(fx0 / ANCHOR_CELL), math.floor(fy0 / ANCHOR_CELL), math.floor(fz0 / ANCHOR_CELL)
        local cx1, cy1, cz1 = math.floor(fx1 / ANCHOR_CELL), math.floor(fy1 / ANCHOR_CELL), math.floor(fz1 / ANCHOR_CELL)
        if not ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) * (cz1 - cz0 + 1) <= 64) then
            table.insert(big, fi)
        else
            c0x, c0y, c0z = math.min(c0x, cx0), math.min(c0y, cy0), math.min(c0z, cz0)
            c1x, c1y, c1z = math.max(c1x, cx1), math.max(c1y, cy1), math.max(c1z, cz1)
            for x = cx0, cx1 do
                for y = cy0, cy1 do
                    for z = cz0, cz1 do
                        local key = anchorCell(x, y, z)
                        local list = cells[key]
                        if list then
                            table.insert(list, fi)
                        else
                            cells[key] = { fi }
                        end
                    end
                end
            end
        end
    end
    local made: AnchorPrep = {
        at = origin,
        mn = Vector3.new(x0, y0, z0),
        mx = Vector3.new(x1, y1, z1),
        wmn = Vector3.new(wx0, wy0, wz0),
        wmx = Vector3.new(wx1, wy1, wz1),
        cols = cols,
        wide = wide,
        rim = rim,
        wx = WX,
        wy = WY,
        wz = WZ,
        low = wy0,
        high = wy1,
        bad = bad,
        cells = cells,
        big = big,
        c0 = { c0x, c0y, c0z },
        c1 = { c1x, c1y, c1z },
        box = box,
    }
    if not fresh then
        anchorPreps[a] = made
    end
    return made
end
-- Ray directions for the inside test: X, Y and Z, each skewed a little.
local RAY_DIRS = { Vector3.new(1, 0.00053, 0.00071), Vector3.new(0.00061, 1, 0.00047), Vector3.new(0.00043, 0.00067, 1) }

-- p minus the point of the triangle abc nearest to it, so its squared length
-- is the squared distance (Ericson, Real-Time Collision Detection 5.1.5).
local function pointTriangleOffset(p: Vector3, a: Vector3, b: Vector3, c: Vector3): Vector3
    local ab, ac, ap = b - a, c - a, p - a
    local d1, d2 = ab:Dot(ap), ac:Dot(ap)
    if d1 <= 0 and d2 <= 0 then
        return ap
    end
    local bp = p - b
    local d3, d4 = ab:Dot(bp), ac:Dot(bp)
    if d3 >= 0 and d4 <= d3 then
        return bp
    end
    local vc = d1 * d4 - d3 * d2
    if vc <= 0 and d1 >= 0 and d3 <= 0 then
        return ap - ab * (d1 / (d1 - d3))
    end
    local cp = p - c
    local d5, d6 = ab:Dot(cp), ac:Dot(cp)
    if d6 >= 0 and d5 <= d6 then
        return cp
    end
    local vb = d5 * d2 - d1 * d6
    if vb <= 0 and d2 >= 0 and d6 <= 0 then
        return ap - ac * (d2 / (d2 - d6))
    end
    local va = d3 * d6 - d5 * d4
    if va <= 0 and d4 - d3 >= 0 and d5 - d6 >= 0 then
        return bp - (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6)))
    end
    local den = 1 / (va + vb + vc)
    return ap - ab * (vb * den) - ac * (vc * den)
end

-- Where the segment pq crosses the triangle abc, as a fraction of the way
-- from p to q (Moller-Trumbore), or nil.
local function segmentTriangleHit(p: Vector3, q: Vector3, a: Vector3, b: Vector3, c: Vector3): number?
    local d, e1, e2 = q - p, b - a, c - a
    local h = d:Cross(e2)
    local det = e1:Dot(h)
    if math.abs(det) < 1e-12 then
        return nil
    end
    local inv = 1 / det
    local s = p - a
    local u = s:Dot(h) * inv
    if u < 0 or u > 1 then
        return nil
    end
    local qv = s:Cross(e1)
    local v = d:Dot(qv) * inv
    if v < 0 or u + v > 1 then
        return nil
    end
    local t = e2:Dot(qv) * inv
    return if t >= 0 and t <= 1 then t else nil
end

-- Whether the segment pq crosses the triangle abc.
local function segmentCrossesTriangle(p: Vector3, q: Vector3, a: Vector3, b: Vector3, c: Vector3): boolean
    return segmentTriangleHit(p, q, a, b, c) ~= nil
end

-- Pieces (face-connected islands) that, alone or through the pieces they touch,
-- never reach the part's lowest level: something floats. A warning or nil.
-- Overlapping bounds alone don't make two pieces touch (a head beside a neck, a
-- leg beside a body): a vertex of one must lie within reach of the other's
-- surface, an edge of one must cross a face of the other, or one must lie
-- inside the other. When the main body (the biggest group of touching
-- pieces) floats while other pieces of the part stand on the ground (or while
-- it is most of the part and parts around it stand), the warning names what
-- stands and gives the main body's own move. The contact tests are capped; past the
-- cap, overlapping bounds count as touching. Each named piece comes with the
-- move that sinks its group 15% into the nearest piece that can hold it; a
-- group on the part's middle plane (x) moves in that plane, and a main body
-- above what stands on the ground drops straight down onto it. Options:
-- `inPart` gives centers and moves in the part's frame (the numbers its code
-- and ops use) instead of the world; `plan` gets every floating group's
-- vertices and move (a world vector), the way the note says to move them;
-- `anchors` is the other parts around it, each in its frame: what touches one
-- is held (a leg that joins the body part, eyes set in the head) when that
-- part is held up: it reaches the ground, touches a part that does, or
-- touches a grounded piece of this part (parts that float don't hold each
-- other, whatever their size). The ground is the lowest point of what this
-- part belongs to (below); `settled` says a settle op already ran on it.
local function floatingNote(
    m: KMesh,
    origin: CFrame,
    opts: { inPart: boolean?, plan: { FloatMove }?, anchors: { KMesh }?, settled: boolean? }?
): string?
    local inPart = opts ~= nil and opts.inPart == true
    local plan = if opts then opts.plan else nil
    local anchorParts = if opts and opts.anchors and #opts.anchors > 0 then opts.anchors else nil
    type FloatPiece = {
        mn: Vector3,
        mx: Vector3,
        verts: { number },
        tris: { { number } },
        edge: number,
        cell: number?,
        grid: { [number]: { { number } } }?,
        big: { { number } }?,
        closed: boolean?,
        anchor: boolean?,
        part: number?,
        strong: boolean?,
    }
    local nP = #m.P
    local W: { Vector3 } = table.create(nP)
    local omn, omx = Vector3.one * math.huge, -Vector3.one * math.huge
    for i, p in m.P do
        local w = origin * p
        -- a point at inf or nan (a division by zero in run code) has no place
        local sum = w.X + w.Y + w.Z
        if sum ~= sum or math.abs(sum) == math.huge then
            return nil
        end
        W[i] = w
        omn, omx = omn:Min(w), omx:Max(w)
    end
    -- The parts around it, and this part as part 0: each part's bounds and
    -- faces (AnchorPrep). Which parts are held up:
    -- - Two parts meet when a point of one lies within 0.3 studs of the
    --   other's surface or inside it (not by their bounds).
    -- - Parts that meet, and a part with the one it hovers over (straight
    --   above it on a vertical line, closer than half the smaller one's
    --   size, 1.5 to 8 studs: a body over its Legs part), form groups. A
    --   part near another group belongs with it when that group reaches
    --   below its own: well below (0.15 studs and half its group's height,
    --   up to 1.5) for a group beside it (eyes off a head part, a tail part
    --   behind a body), at all for one that lies under it (a Legs part under
    --   a body lifted high, with a Tail part hanging from it). The lowest
    --   point of what this part belongs to is its ground (a creature on its
    --   legs beside a boulder sunk into the ground belongs to nothing of it).
    -- - A part is held up when it reaches that ground (within 0.15 studs,
    --   and 5% of its height up to 0.35 more), meets a part that is, or
    --   (found below) touches a piece of this part that stands on the ground.
    --   So parts that float never hold each other up.
    -- Their faces near the part (its bounds in its frame, padded by a quarter
    -- of its size, 1.5 to 8 studs) are numbered after its own vertices, with
    -- each kept vertex's part (aPart).
    local faces: { { number } } = m.F
    local nAll = nP
    local aPart: { [number]: number } = {}
    local preps: { [number]: AnchorPrep } = {}
    local meshes: { [number]: KMesh } = {}
    local supported: { [number]: boolean } = {}
    -- the parts each part around it meets
    local touching: { [number]: { number } } = {}
    -- {upper, lower, gap}: a part that hovers over another
    local over: { { number } } = {}
    -- the ground: the lowest point of what this part belongs to
    local ground = omn.Y
    -- Whether point q (in the part's frame) lies within `reach` of part u's
    -- surface (or its box).
    local function nearSurface(u: number, q: Vector3, reach: number): boolean
        local b, B = preps[u], meshes[u]
        local box = b.box
        if box then
            local d = q - box.c
            return math.abs(d:Dot(box.ax[1])) <= box.h[1] + reach
                and math.abs(d:Dot(box.ax[2])) <= box.h[2] + reach
                and math.abs(d:Dot(box.ax[3])) <= box.h[3] + reach
        end
        local P = B.P
        local r2 = reach * reach
        local qx, qy, qz = q.X, q.Y, q.Z
        local function face(fi: number): boolean
            local f = B.F[fi]
            local a = P[f[1]]
            local fx0, fy0, fz0, fx1, fy1, fz1 = a.X, a.Y, a.Z, a.X, a.Y, a.Z
            for t = 2, #f do
                local c = P[f[t]]
                fx0, fy0, fz0 = math.min(fx0, c.X), math.min(fy0, c.Y), math.min(fz0, c.Z)
                fx1, fy1, fz1 = math.max(fx1, c.X), math.max(fy1, c.Y), math.max(fz1, c.Z)
            end
            if qx < fx0 - reach or qx > fx1 + reach or qy < fy0 - reach or qy > fy1 + reach or qz < fz0 - reach or qz > fz1 + reach then
                return false
            end
            for t = 2, #f - 1 do
                local off = pointTriangleOffset(q, a, P[f[t]], P[f[t + 1]])
                if off:Dot(off) <= r2 then
                    return true
                end
            end
            return false
        end
        for _, fi in b.big do
            if face(fi) then
                return true
            end
        end
        for x = math.floor((q.X - reach) / ANCHOR_CELL), math.floor((q.X + reach) / ANCHOR_CELL) do
            for y = math.floor((q.Y - reach) / ANCHOR_CELL), math.floor((q.Y + reach) / ANCHOR_CELL) do
                for z = math.floor((q.Z - reach) / ANCHOR_CELL), math.floor((q.Z + reach) / ANCHOR_CELL) do
                    local list = b.cells[anchorCell(x, y, z)]
                    if list then
                        for _, fi in list do
                            if face(fi) then
                                return true
                            end
                        end
                    end
                end
            end
        end
        return false
    end
    -- Whether q lies inside part u: an odd number of its faces crossed on
    -- the way up from q.
    local function insidePart(u: number, q: Vector3): boolean
        local b, B = preps[u], meshes[u]
        if b.box then
            return nearSurface(u, q, 0)
        end
        local P = B.P
        local to = q + RAY_DIRS[2] * (b.mx.Y - q.Y + 1)
        local seenFace: { [number]: boolean } = {}
        local hits = 0
        local function cross(fi: number)
            if seenFace[fi] then
                return
            end
            seenFace[fi] = true
            local f = B.F[fi]
            local a = P[f[1]]
            for t = 2, #f - 1 do
                if segmentTriangleHit(q, to, a, P[f[t]], P[f[t + 1]]) then
                    hits += 1
                end
            end
        end
        for _, fi in b.big do
            cross(fi)
        end
        local cx, cz = math.floor(q.X / ANCHOR_CELL), math.floor(q.Z / ANCHOR_CELL)
        for y = math.floor(q.Y / ANCHOR_CELL), b.c1[2] do
            local list = b.cells[anchorCell(cx, y, cz)]
            if list then
                for _, fi in list do
                    cross(fi)
                end
            end
        end
        return hits % 2 == 1
    end
    -- Whether parts i and j meet: a point of one (up to 1,024 of them)
    -- within 0.3 studs of the other's surface, or inside it.
    local function meets(i: number, j: number): boolean
        for pass = 1, 2 do
            local u, v = if pass == 1 then i else j, if pass == 1 then j else i
            local b = preps[v]
            local lo, hi = b.mn - Vector3.one * 0.3, b.mx + Vector3.one * 0.3
            local P = meshes[u].P
            local insides = 0
            for x = 1, #P, math.max(1, #P // 1024) do
                local q = P[x]
                if q.X >= lo.X and q.X <= hi.X and q.Y >= lo.Y and q.Y <= hi.Y and q.Z >= lo.Z and q.Z <= hi.Z then
                    if nearSurface(v, q, 0.3) then
                        return true
                    end
                    if insides < 4 and q.X > b.mn.X and q.X < b.mx.X and q.Y > b.mn.Y and q.Y < b.mx.Y and q.Z > b.mn.Z and q.Z < b.mx.Z then
                        insides += 1
                        if insidePart(v, q) then
                            return true
                        end
                    end
                end
            end
        end
        return false
    end
    -- every part that meets a part held up is held up too
    local function spread()
        local queue: { number } = {}
        for i in preps do
            if supported[i] then
                table.insert(queue, i)
            end
        end
        local q = 1
        while q <= #queue do
            local j = queue[q]
            q += 1
            local list = touching[j]
            if list then
                for _, i in list do
                    if not supported[i] then
                        supported[i] = true
                        table.insert(queue, i)
                    end
                end
            end
        end
    end
    -- How close part u comes to landing on a part held up: the gap below it
    -- where it hovers over one, else huge.
    local function hover(u: number): number
        local best = math.huge
        for _, e in over do
            if e[1] == u and e[2] ~= 0 and supported[e[2]] then
                best = math.min(best, e[3])
            end
        end
        return best
    end
    -- Where the world's vertical line through (x, z) meets part u between
    -- heights y0 and y1: its lowest and highest points there, or nil.
    local function lineSpan(u: number, x: number, z: number, y0: number, y1: number): (number?, number?)
        local b, B = preps[u], meshes[u]
        local p = origin:PointToObjectSpace(Vector3.new(x, y1, z))
        local q = origin:PointToObjectSpace(Vector3.new(x, y0, z))
        local t0, t1 = math.huge, -math.huge
        local box = b.box
        if box then
            -- the slabs of its box
            local d = q - p
            t0, t1 = 0, 1
            for k = 1, 3 do
                local ax = box.ax[k]
                local at, v = (p - box.c):Dot(ax), d:Dot(ax)
                if math.abs(v) < 1e-9 then
                    if math.abs(at) > box.h[k] then
                        return nil, nil
                    end
                else
                    local ta, tb = (-box.h[k] - at) / v, (box.h[k] - at) / v
                    t0, t1 = math.max(t0, math.min(ta, tb)), math.min(t1, math.max(ta, tb))
                end
            end
        else
            local P = B.P
            local sx0, sy0, sz0 = math.min(p.X, q.X), math.min(p.Y, q.Y), math.min(p.Z, q.Z)
            local sx1, sy1, sz1 = math.max(p.X, q.X), math.max(p.Y, q.Y), math.max(p.Z, q.Z)
            local function cross(fi: number)
                local f = B.F[fi]
                local a = P[f[1]]
                local fx0, fy0, fz0, fx1, fy1, fz1 = a.X, a.Y, a.Z, a.X, a.Y, a.Z
                for t = 2, #f do
                    local c = P[f[t]]
                    fx0, fy0, fz0 = math.min(fx0, c.X), math.min(fy0, c.Y), math.min(fz0, c.Z)
                    fx1, fy1, fz1 = math.max(fx1, c.X), math.max(fy1, c.Y), math.max(fz1, c.Z)
                end
                if fx1 < sx0 or fx0 > sx1 or fy1 < sy0 or fy0 > sy1 or fz1 < sz0 or fz0 > sz1 then
                    return
                end
                for t = 2, #f - 1 do
                    local h = segmentTriangleHit(p, q, a, P[f[t]], P[f[t + 1]])
                    if h then
                        t0, t1 = math.min(t0, h), math.max(t1, h)
                    end
                end
            end
            for _, fi in b.big do
                cross(fi)
            end
            local c0, c1 = b.c0, b.c1
            for cx = math.max(math.floor(sx0 / ANCHOR_CELL), c0[1]), math.min(math.floor(sx1 / ANCHOR_CELL), c1[1]) do
                for cy = math.max(math.floor(sy0 / ANCHOR_CELL), c0[2]), math.min(math.floor(sy1 / ANCHOR_CELL), c1[2]) do
                    for cz = math.max(math.floor(sz0 / ANCHOR_CELL), c0[3]), math.min(math.floor(sz1 / ANCHOR_CELL), c1[3]) do
                        local list = b.cells[anchorCell(cx, cy, cz)]
                        if list then
                            for _, fi in list do
                                cross(fi)
                            end
                        end
                    end
                end
            end
        end
        if t0 > t1 then
            return nil, nil
        end
        -- t runs from y1 (0) down to y0 (1)
        return y1 - t1 * (y1 - y0), y1 - t0 * (y1 - y0)
    end
    -- How far part u hovers over part l: the least drop, within `reach`, from
    -- u's lowest point on a vertical line to l's highest below it (huge when
    -- u lies over l nowhere). The lines run 0.25 studs apart through the
    -- columns where both have faces (up to 48 of them), and through the
    -- points of their open rims there (a line down the middle of an open
    -- tube meets nothing of it).
    local function hoverGap(u: number, l: number, reach: number): number
        local U, L = preps[u], preps[l]
        local best = math.huge
        -- {column, u's lowest there, l's lowest and highest there}
        local found: { { number } } = {}
        local function inside(key: number, r: { number }): boolean
            local cz = key % 1e5 - 50000
            local cx = (key - (key % 1e10)) / 1e10 - 50000
            local x, z = (cx + 0.5) * FOOT_CELL, (cz + 0.5) * FOOT_CELL
            return x >= r[1] and x <= r[2] and z >= r[3] and z <= r[4]
        end
        local function consider(key: number, ulo: number, llo: number, lhi: number)
            if ulo > llo and ulo - lhi <= reach then
                table.insert(found, { key, ulo, llo, lhi })
            end
        end
        for key, c in U.cols do
            local o = L.cols[key]
            if o then
                consider(key, c[1], o[1], o[2])
            end
        end
        -- the faces too wide for columns
        for _, r in L.wide do
            for key, c in U.cols do
                if inside(key, r) then
                    consider(key, c[1], r[5], r[6])
                end
            end
            for _, q in U.wide do
                if q[1] <= r[2] and r[1] <= q[2] and q[3] <= r[4] and r[3] <= q[4] and q[5] >= r[6] - 0.05 then
                    best = math.min(best, math.max(q[5] - r[6], 0))
                end
            end
        end
        for _, q in U.wide do
            for key, c in L.cols do
                if inside(key, q) then
                    consider(key, q[5], c[1], c[2])
                end
            end
        end
        local step = math.max(1, math.ceil(#found / 48))
        for k = 1, #found, step do
            local e = found[k]
            local key = e[1]
            local cz = key % 1e5 - 50000
            local cx = (key - (key % 1e10)) / 1e10 - 50000
            for _, o in { { 0.5, 0.5 }, { 0.25, 0.25 }, { 0.75, 0.25 }, { 0.25, 0.75 }, { 0.75, 0.75 } } do
                local x, z = (cx + o[1]) * FOOT_CELL, (cz + o[2]) * FOOT_CELL
                local ul = lineSpan(u, x, z, e[2] - 0.05, e[2] + 2)
                if ul then
                    local _, lh = lineSpan(l, x, z, math.max(ul - reach - 0.05, e[3] - 0.05), math.min(ul + 0.05, e[4] + 0.05))
                    if lh then
                        best = math.min(best, math.max(ul - lh, 0))
                    end
                end
            end
            -- l's rim near its top here, under u; u's rim near its bottom, over l
            local lr, ur = L.rim[key], U.rim[key]
            if lr then
                for r = 1, #lr, math.max(1, math.ceil(#lr / 4)) do
                    local i = lr[r]
                    local y = L.wy[i]
                    if y >= e[4] - 0.5 then
                        local ul = lineSpan(u, L.wx[i], L.wz[i], y - 0.05, y + reach + 0.05)
                        if ul then
                            best = math.min(best, math.max(ul - y, 0))
                        end
                    end
                end
            end
            if ur then
                for r = 1, #ur, math.max(1, math.ceil(#ur / 4)) do
                    local i = ur[r]
                    local y = U.wy[i]
                    if y <= e[2] + 0.5 then
                        local _, lh = lineSpan(l, U.wx[i], U.wz[i], y - reach - 0.05, y + 0.05)
                        if lh then
                            best = math.min(best, math.max(y - lh, 0))
                        end
                    end
                end
            end
            if best <= 0 then
                break
            end
        end
        return best
    end
    -- A part's weight: the volume of its bounds times its faces (a body, big
    -- and detailed, outweighs the arms, wings, eyes or tail on it).
    local function weight(u: number): number
        local e = preps[u].mx - preps[u].mn + Vector3.one * 0.1
        return e.X * e.Y * e.Z * math.max(#meshes[u].F, 12)
    end
    -- Whether a piece of this part that touches part a (which floats) waits
    -- for it: a outweighs it more than twice (a body, for the wings, arms,
    -- eyes or tail on it), or weighs as much and is nearer to landing on what
    -- holds it up, or as near and lower. So of two parts one waits for the
    -- other, and eyes set in a head never hold the head's part back.
    local function waitsFor(a: number): boolean
        local sa, s0 = weight(a), weight(0)
        if sa > 2 * s0 or s0 > 2 * sa then
            return sa > s0
        end
        local ha, h0 = hover(a), hover(0)
        return ha < h0 or (ha == h0 and preps[a].low < preps[0].low)
    end
    if anchorParts then
        preps[0], meshes[0] = anchorPrep(m, origin, true), m
        local units: { number } = { 0 }
        for i, a in anchorParts do
            local prep = anchorPrep(a, origin)
            if not prep.bad then
                preps[i], meshes[i] = prep, a
                table.insert(units, i)
            end
        end
        local up: { [number]: number } = {}
        local function rootOf(x: number): number
            while up[x] ~= nil and up[x] ~= x do
                x = up[x]
            end
            return x
        end
        local function join(x: number, y: number)
            local rx, ry = rootOf(x), rootOf(y)
            if rx ~= ry then
                up[ry] = rx
            end
        end
        -- a part near another that may belong with it (under: all of the
        -- lower one lies below it, some of it straight below)
        local near: { { upper: number, lower: number, under: boolean } } = {}
        for ii = 1, #units do
            for jj = ii + 1, #units do
                local i, j = units[ii], units[jj]
                local a, b = preps[i], preps[j]
                local ea, eb = a.wmx - a.wmn, b.wmx - b.wmn
                local xa, xb = math.max(ea.X, ea.Y, ea.Z), math.max(eb.X, eb.Y, eb.Z)
                local gap = (b.wmn - a.wmx):Max(a.wmn - b.wmx):Max(Vector3.zero).Magnitude
                if gap <= math.clamp(0.5 * math.max(xa, xb), 1.5, 8) then
                    if gap <= 0.3 and meets(i, j) then
                        join(i, j)
                        if i > 0 then
                            touching[i] = touching[i] or {}
                            touching[j] = touching[j] or {}
                            table.insert(touching[i], j)
                            table.insert(touching[j], i)
                        end
                    else
                        local reach = math.clamp(0.5 * math.min(xa, xb), 1.5, 8)
                        for pass = 1, 2 do
                            local hi, lo = if pass == 1 then i else j, if pass == 1 then j else i
                            local U, L = preps[hi], preps[lo]
                            local g = hoverGap(hi, lo, reach)
                            if g <= reach then
                                -- hovering over it, close
                                join(hi, lo)
                                table.insert(over, { hi, lo, math.max(g, 0) })
                            elseif L.high <= U.low + 0.05 then
                                -- all of it below, not straight under it close by, but
                                -- within its bounds (legs outside a body's width, a head
                                -- far under a horn) or close beside them (a head below eyes
                                -- in front of it)
                                local side = math.max(U.wmn.X - L.wmx.X, L.wmn.X - U.wmx.X, U.wmn.Z - L.wmx.Z, L.wmn.Z - U.wmx.Z)
                                if side < 0 or side <= reach and U.low - L.high <= reach then
                                    -- under it: straight below some point of it (not a ring
                                    -- of stones around it)
                                    local under = side < 0 and hoverGap(hi, lo, U.low - L.low + 1) < math.huge
                                    table.insert(near, { upper = hi, lower = lo, under = under })
                                end
                            else
                                -- beside it
                                table.insert(near, { upper = hi, lower = lo, under = false })
                            end
                        end
                    end
                end
            end
        end
        -- a part near another belongs with it when the other's group reaches
        -- below its own, well below unless it lies under it (eyes off a head
        -- part, a horn above it, a body lifted high over its Legs part with a
        -- Tail part hanging from it; not a creature on its legs beside a
        -- boulder sunk into the ground)
        local groupOf: { [number]: number } = {}
        local gLow: { [number]: number } = {}
        local gHigh: { [number]: number } = {}
        for _, u in units do
            local r = rootOf(u)
            groupOf[u] = r
            gLow[r] = math.min(gLow[r] or math.huge, preps[u].low)
            gHigh[r] = math.max(gHigh[r] or -math.huge, preps[u].high)
        end
        for _, e in near do
            local gu, gl = groupOf[e.upper], groupOf[e.lower]
            local depth = if e.under then 0.15 else 0.15 + math.min(0.5 * (gHigh[gu] - gLow[gu]), 1.5)
            if gu ~= gl and gLow[gl] < gLow[gu] - depth then
                join(e.upper, e.lower)
            end
        end
        local lowOf: { [number]: number } = {}
        for _, u in units do
            local r = rootOf(u)
            lowOf[r] = math.min(lowOf[r] or math.huge, preps[u].low)
        end
        ground = lowOf[rootOf(0)]
        for _, u in units do
            if u ~= 0 then
                local b = preps[u]
                supported[u] = b.low <= lowOf[rootOf(u)] + 0.15 + math.min(0.05 * (b.high - b.low), 0.35)
            end
        end
        spread()
        -- the part's bounds in its frame, padded by a quarter of its size
        local lmn, lmx = preps[0].mn, preps[0].mx
        local ext = lmx - lmn
        local pad = math.clamp(0.25 * math.max(ext.X, ext.Y, ext.Z), 1.5, 8)
        local x0, y0, z0 = lmn.X - pad, lmn.Y - pad, lmn.Z - pad
        local x1, y1, z1 = lmx.X + pad, lmx.Y + pad, lmx.Z + pad
        faces = table.clone(m.F)
        for ai, a in anchorParts do
            local at = nAll
            local P = a.P
            local prep = preps[ai]
            if prep then
                local picked: { [number]: boolean } = {}
                local function take(fi: number)
                    if picked[fi] then
                        return
                    end
                    picked[fi] = true
                    local f = a.F[fi]
                    local p1 = P[f[1]]
                    local fx0, fy0, fz0, fx1, fy1, fz1 = p1.X, p1.Y, p1.Z, p1.X, p1.Y, p1.Z
                    for q = 2, #f do
                        local pq = P[f[q]]
                        fx0, fy0, fz0 = math.min(fx0, pq.X), math.min(fy0, pq.Y), math.min(fz0, pq.Z)
                        fx1, fy1, fz1 = math.max(fx1, pq.X), math.max(fy1, pq.Y), math.max(fz1, pq.Z)
                    end
                    if fx1 >= x0 and fx0 <= x1 and fy1 >= y0 and fy0 <= y1 and fz1 >= z0 and fz0 <= z1 then
                        local g = table.create(#f)
                        for q, v in f do
                            local at_v = at + v
                            g[q] = at_v
                            if aPart[at_v] == nil then
                                W[at_v] = origin * P[v]
                                aPart[at_v] = ai
                            end
                        end
                        table.insert(faces, g)
                    end
                end
                for _, fi in prep.big do
                    take(fi)
                end
                -- the cells of the padded bounds that the part uses; every
                -- face instead when those cells outnumber its faces
                local cx0, cx1 = math.max(math.floor(x0 / ANCHOR_CELL), prep.c0[1]), math.min(math.floor(x1 / ANCHOR_CELL), prep.c1[1])
                local cy0, cy1 = math.max(math.floor(y0 / ANCHOR_CELL), prep.c0[2]), math.min(math.floor(y1 / ANCHOR_CELL), prep.c1[2])
                local cz0, cz1 = math.max(math.floor(z0 / ANCHOR_CELL), prep.c0[3]), math.min(math.floor(z1 / ANCHOR_CELL), prep.c1[3])
                if cx0 <= cx1 and cy0 <= cy1 and cz0 <= cz1 then
                    if (cx1 - cx0 + 1) * (cy1 - cy0 + 1) * (cz1 - cz0 + 1) > #a.F then
                        for fi in a.F do
                            take(fi)
                        end
                    else
                        for x = cx0, cx1 do
                            for y = cy0, cy1 do
                                for z = cz0, cz1 do
                                    local list = prep.cells[anchorCell(x, y, z)]
                                    if list then
                                        for _, fi in list do
                                            take(fi)
                                        end
                                    end
                                end
                            end
                        end
                    end
                end
            end
            nAll += #P
        end
    end
    local parent: { number } = table.create(nAll, 0)
    for i = 1, nAll do
        parent[i] = i
    end
    local function find(x: number): number
        while parent[x] ~= x do
            parent[x] = parent[parent[x]]
            x = parent[x]
        end
        return x
    end
    for _, f in faces do
        local a = find(f[1])
        for k = 2, #f do
            local b = find(f[k])
            if b ~= a then
                parent[b] = a
            end
        end
    end
    local pieces: { [number]: FloatPiece } = {}
    local roots: { number } = {}
    local seen: { [number]: boolean } = {}
    local edgeSum: { [number]: number } = {}
    local edgeCount: { [number]: number } = {}
    local lowest = math.huge
    local base = Vector3.one * math.huge
    local ownPieces = 0
    for _, f in faces do
        local r = find(f[1])
        local pc = pieces[r]
        if not pc then
            local isAnchor = f[1] > nP
            pc = {
                mn = W[f[1]],
                mx = W[f[1]],
                verts = {},
                tris = {},
                edge = 0,
                anchor = isAnchor,
                part = if isAnchor then aPart[f[1]] else nil,
            }
            if not isAnchor then
                ownPieces += 1
            end
            pieces[r] = pc
            table.insert(roots, r)
            edgeSum[r], edgeCount[r] = 0, 0
        end
        local n = #f
        for q, v in f do
            local w = W[v]
            pc.mn, pc.mx = pc.mn:Min(w), pc.mx:Max(w)
            base = base:Min(w)
            if v <= nP then
                lowest = math.min(lowest, w.Y)
            end
            if not seen[v] then
                seen[v] = true
                table.insert(pc.verts, v)
            end
            edgeSum[r] += (W[f[q % n + 1]] - w).Magnitude
        end
        edgeCount[r] += n
        for q = 2, n - 1 do
            table.insert(pc.tris, { f[1], f[q], f[q + 1] })
        end
    end
    -- the ground: the lowest point of what the part belongs to
    if ground < lowest then
        lowest = ground
    end
    local k = #roots
    if ownPieces < (if anchorParts then 1 else 2) then
        return nil
    elseif ownPieces > FLOAT_MAX_PIECES then
        return `float check skipped: {ownPieces} separate pieces (it checks up to {FLOAT_MAX_PIECES}); look for floating pieces in the views`
    end
    for _, r in roots do
        pieces[r].edge = edgeSum[r] / math.max(edgeCount[r], 1)
    end
    local budget = 400000
    -- Cells count from the part's lowest corner, so every index is >= 0.
    local function cellKey(x: number, y: number, z: number): number
        return x * 1e10 + y * 1e5 + z
    end
    -- A piece's triangles, binned in cells of about two edge lengths; the few
    -- that span more than 64 cells stay in one list tested every time.
    local function gridOf(pc: FloatPiece): ({ [number]: { { number } } }, number, { { number } })
        local done = pc.grid
        if done then
            return done, pc.cell :: number, pc.big :: { { number } }
        end
        local size = math.max(0.25, 2 * pc.edge)
        local grid: { [number]: { { number } } } = {}
        local big: { { number } } = {}
        for _, t in pc.tris do
            local a, b, c = W[t[1]], W[t[2]], W[t[3]]
            local lo, hi = (a:Min(b):Min(c) - base) / size, (a:Max(b):Max(c) - base) / size
            local x0, y0, z0 = math.floor(lo.X), math.floor(lo.Y), math.floor(lo.Z)
            local x1, y1, z1 = math.floor(hi.X), math.floor(hi.Y), math.floor(hi.Z)
            if (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 64 then
                table.insert(big, t)
            else
                for x = x0, x1 do
                    for y = y0, y1 do
                        for z = z0, z1 do
                            local key = cellKey(x, y, z)
                            local list = grid[key]
                            if list then
                                table.insert(list, t)
                            else
                                grid[key] = { t }
                            end
                        end
                    end
                end
            end
        end
        pc.grid, pc.cell, pc.big = grid, size, big
        return grid, size, big
    end
    -- b's bounds lie inside a's, give or take t.
    local function holds(a: FloatPiece, b: FloatPiece, t: number): boolean
        return b.mn.X >= a.mn.X - t
            and b.mn.Y >= a.mn.Y - t
            and b.mn.Z >= a.mn.Z - t
            and b.mx.X <= a.mx.X + t
            and b.mx.Y <= a.mx.Y + t
            and b.mx.Z <= a.mx.Z + t
    end
    -- Calls fn on each triangle of b in the grid cells from world point lo to
    -- hi (clamped to b's own cells), once each, until it returns true. Every
    -- cell and triangle visited is charged to the budget.
    local function scan(b: FloatPiece, lo: Vector3, hi: Vector3, fn: ({ number }) -> boolean): boolean
        local grid, size, big = gridOf(b)
        for _, t in big do
            budget -= 1
            if fn(t) then
                return true
            end
        end
        local b0, b1 = (b.mn - base) / size, (b.mx - base) / size
        local g0, g1 = (lo - base) / size, (hi - base) / size
        local x0, y0, z0 = math.max(math.floor(g0.X), math.floor(b0.X)), math.max(math.floor(g0.Y), math.floor(b0.Y)), math.max(math.floor(g0.Z), math.floor(b0.Z))
        local x1, y1, z1 = math.min(math.floor(g1.X), math.floor(b1.X)), math.min(math.floor(g1.Y), math.floor(b1.Y)), math.min(math.floor(g1.Z), math.floor(b1.Z))
        if x1 < x0 or y1 < y0 or z1 < z0 then
            return false
        end
        if (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > #b.tris then
            for _, t in b.tris do -- more cells than triangles: test the triangles
                budget -= 1
                if fn(t) then
                    return true
                end
            end
            return false
        end
        local seenT: { [{ number }]: boolean } = {}
        for x = x0, x1 do
            for y = y0, y1 do
                for z = z0, z1 do
                    budget -= 1
                    local list = grid[cellKey(x, y, z)]
                    if list then
                        for _, t in list do
                            if not seenT[t] then
                                seenT[t] = true
                                budget -= 1
                                if fn(t) then
                                    return true
                                end
                            end
                        end
                    end
                end
            end
        end
        return false
    end
    -- Whether every edge of a piece is shared by two of its triangles.
    local function closedPiece(pc: FloatPiece): boolean
        if pc.closed == nil then
            local uses: { [number]: number } = {}
            for _, t in pc.tris do
                for q = 1, 3 do
                    local i, j = t[q], t[q % 3 + 1]
                    local key = if i < j then i * 1e7 + j else j * 1e7 + i
                    uses[key] = (uses[key] or 0) + 1
                end
            end
            local closed = true
            for _, count in uses do
                if count == 1 then
                    closed = false
                    break
                end
            end
            pc.closed = closed
        end
        return pc.closed :: boolean
    end
    -- b lies inside a: along rays from one of b's vertices (along X, Y and Z,
    -- each skewed a little so it doesn't run along an edge), a's surface is
    -- crossed an odd number of times: on two of the three rays for a closed
    -- piece, on all three for an open one (a ground sheet that rises on two
    -- sides doesn't hold a rock above it).
    local function inside(b: FloatPiece, a: FloatPiece): boolean
        local p = W[b.verts[1]]
        local odd = 0
        for axis, dir in RAY_DIRS do
            local along = if axis == 1 then a.mx.X - p.X elseif axis == 2 then a.mx.Y - p.Y else a.mx.Z - p.Z
            local q = p + dir * (math.max(along, 0) + 1)
            local hits = 0
            scan(a, p:Min(q), p:Max(q), function(t: { number }): boolean
                if segmentCrossesTriangle(p, q, W[t[1]], W[t[2]], W[t[3]]) then
                    hits += 1
                end
                return false
            end)
            if hits % 2 == 1 then
                odd += 1
            end
        end
        return odd >= (if closedPiece(a) then 2 else 3)
    end
    -- A vertex of a within reach of b's surface: 0.6 of a's mean edge plus
    -- 0.05, from 0.15 to 0.3 studs. (A coarse piece sunk into another is caught
    -- by its edges crossing that surface, not by this reach.)
    -- (Only a's triangles in the cells near b are visited, so a small piece
    -- against a big body costs little.)
    local function reaches(a: FloatPiece, b: FloatPiece): boolean
        local reach = math.clamp(0.6 * a.edge + 0.05, 0.15, 0.3)
        local reach2 = reach * reach
        local pad = Vector3.one * reach
        local lo, hi = b.mn - pad, b.mx + pad
        local tested: { [number]: boolean } = {}
        return scan(a, lo, hi, function(t: { number }): boolean
            for q = 1, 3 do
                local v = t[q]
                if not tested[v] then
                    tested[v] = true
                    local p = W[v]
                    if p.X >= lo.X and p.Y >= lo.Y and p.Z >= lo.Z and p.X <= hi.X and p.Y <= hi.Y and p.Z <= hi.Z then
                        if
                            scan(b, p - pad, p + pad, function(u: { number }): boolean
                                local o = pointTriangleOffset(p, W[u[1]], W[u[2]], W[u[3]])
                                return o:Dot(o) < reach2
                            end)
                        then
                            return true
                        end
                        if budget <= 0 then
                            return true
                        end
                    end
                end
            end
            return false
        end)
    end
    -- An edge of a crossing a face of b.
    local function crosses(a: FloatPiece, b: FloatPiece): boolean
        local done: { [number]: boolean } = {}
        return scan(a, b.mn, b.mx, function(t: { number }): boolean
            for q = 1, 3 do
                local i, j = t[q], t[q % 3 + 1]
                local key = if i < j then i * 1e7 + j else j * 1e7 + i
                if not done[key] then
                    done[key] = true
                    local p, r = W[i], W[j]
                    local lo, hi = p:Min(r), p:Max(r)
                    if hi.X >= b.mn.X and hi.Y >= b.mn.Y and hi.Z >= b.mn.Z and lo.X <= b.mx.X and lo.Y <= b.mx.Y and lo.Z <= b.mx.Z then
                        if
                            scan(b, lo, hi, function(u: { number }): boolean
                                return segmentCrossesTriangle(p, r, W[u[1]], W[u[2]], W[u[3]])
                            end)
                        then
                            return true
                        end
                        if budget <= 0 then
                            return true
                        end
                    end
                end
            end
            return false
        end)
    end
    local group: { number } = table.create(k, 0)
    for i = 1, k do
        group[i] = i
    end
    local function top(x: number): number
        while group[x] ~= x do
            group[x] = group[group[x]]
            x = group[x]
        end
        return x
    end
    local tol = Vector3.one * 0.05
    -- pairs whose bounds overlap, swept along x
    local order: { number } = table.create(k, 0)
    for i = 1, k do
        order[i] = i
    end
    table.sort(order, function(x: number, y: number): boolean
        return pieces[roots[x]].mn.X < pieces[roots[y]].mn.X
    end)
    -- "own": its own pieces join; "support": a part around it that touches
    -- a piece of it on the ground is held up; "anchors": each group still
    -- off the ground joins a piece of a part around it that is held up, until
    -- one holds it (they never join each other), and a piece that touches a
    -- part that isn't held up rests on it (`onFloating`)
    local held: { [number]: boolean } = {}
    local onFloating: { [number]: boolean } = {}
    local function joinTouching(mode: string)
        for oi = 1, k do
            local i = order[oi]
            local a = pieces[roots[i]]
            local amn, amx = a.mn - tol, a.mx + tol
            for oj = oi + 1, k do
                local j = order[oj]
                local b = pieces[roots[j]]
                if b.mn.X > amx.X then
                    break
                end
                local ownOf, anchorOf = if a.anchor then j else i, if a.anchor then i else j
                local part = pieces[roots[anchorOf]].part
                local pair = if mode == "own"
                    then not (a.anchor or b.anchor)
                    elseif a.anchor == b.anchor then false
                    elseif mode == "support" then held[top(ownOf)] == true and not supported[part :: number]
                    else not held[top(ownOf)] and (supported[part :: number] == true or not onFloating[ownOf])
                if
                    pair
                    and amn.X <= b.mx.X
                    and amn.Y <= b.mx.Y
                    and b.mn.Y <= amx.Y
                    and amn.Z <= b.mx.Z
                    and b.mn.Z <= amx.Z
                    and top(i) ~= top(j)
                    and (
                        budget <= 0
                        or (holds(a, b, 0.05) and inside(b, a))
                        or (holds(b, a, 0.05) and inside(a, b))
                        or reaches(a, b)
                        or reaches(b, a)
                        or crosses(a, b)
                        or crosses(b, a)
                    )
                then
                    if mode == "own" then
                        group[top(j)] = top(i)
                    elseif mode == "support" then
                        supported[part :: number] = true
                    elseif supported[part :: number] then
                        local g = top(ownOf)
                        group[top(anchorOf)] = g
                        held[g] = true
                    elseif waitsFor(part :: number) then
                        onFloating[ownOf] = true
                    end
                end
            end
        end
    end
    joinTouching("own")
    if anchorParts then
        for i = 1, k do
            local pc = pieces[roots[i]]
            if not pc.anchor and pc.mn.Y <= lowest + 0.15 then
                held[top(i)] = true
            end
        end
        joinTouching("support")
        spread()
        for i = 1, k do
            local pc = pieces[roots[i]]
            if pc.anchor then
                pc.strong = supported[pc.part :: number] == true
            end
        end
        joinTouching("anchors")
    end
    -- grounded: a group that reaches the ground, or touches a part around it
    -- that is held up; a stray: one that reaches the ground on its own;
    -- fixed: pieces of the parts around it that touch nothing of this part
    -- (they never move, and hold only when their part is held up)
    local grounded: { [number]: boolean } = {}
    local stray: { [number]: boolean } = {}
    local fixed: { [number]: boolean } = {}
    local holdsUp: { [number]: boolean } = {}
    local tris: { [number]: number } = {}
    -- each group's own pieces (indices into roots)
    local members: { [number]: { number } } = {}
    local firstOwn: number? = nil
    for i = 1, k do
        local g = top(i)
        local pc = pieces[roots[i]]
        tris[g] = tris[g] or 0
        if pc.anchor then
            if pc.strong then
                holdsUp[g] = true
            end
        else
            firstOwn = firstOwn or g
            tris[g] += #pc.tris
            members[g] = members[g] or {}
            table.insert(members[g], i)
            if pc.mn.Y <= lowest + 0.15 then
                stray[g] = true
            end
        end
    end
    -- a group that rests on a part around it that floats
    local function restsOnFloating(g: number): boolean
        local list = members[g]
        if list then
            for _, i in list do
                if onFloating[i] then
                    return true
                end
            end
        end
        return false
    end
    for g in tris do
        if not members[g] then
            fixed[g] = true
            grounded[g] = holdsUp[g]
        elseif holdsUp[g] then
            grounded[g], stray[g] = true, nil
        elseif stray[g] then
            grounded[g] = true
        end
    end
    -- the main body: the group with the most triangles of its own
    local main = firstOwn :: number
    for g, n in tris do
        if members[g] and n > tris[main] then
            main = g
        end
    end
    local noPieces: { number } = {}
    -- A group's bounds (its own pieces).
    local boundsCache: { [number]: { Vector3 } } = {}
    local function boundsOf(g: number): (Vector3, Vector3)
        local b = boundsCache[g]
        if not b then
            local lo, hi = Vector3.one * math.huge, -Vector3.one * math.huge
            for _, i in members[g] or noPieces do
                lo, hi = lo:Min(pieces[roots[i]].mn), hi:Max(pieces[roots[i]].mx)
            end
            b = { lo, hi }
            boundsCache[g] = b
        end
        return b[1], b[2]
    end
    -- The part's middle plane along its own x (a creature is built around
    -- it), and whether a group's center lies on it.
    local midX = 0
    local function spanX(list: { number }): (number, number)
        local lo, hi = math.huge, -math.huge
        for _, i in list do
            for _, v in pieces[roots[i]].verts do
                local x = m.P[v].X
                lo, hi = math.min(lo, x), math.max(hi, x)
            end
        end
        return lo, hi
    end
    do
        local all: { number } = {}
        for i = 1, k do
            if not pieces[roots[i]].anchor then
                table.insert(all, i)
            end
        end
        local lo, hi = spanX(all)
        midX = (lo + hi) / 2
    end
    local function centered(g: number): boolean
        local lo, hi = spanX(members[g] or noPieces)
        return math.abs((lo + hi) / 2 - midX) < 0.05
    end
    -- Whether grounded groups stand on both sides of the middle plane (the
    -- legs of a body with a tail curled to one side).
    local function heldBothSides(): boolean
        local left, right = false, false
        for i = 1, k do
            if grounded[top(i)] then
                local pc = pieces[roots[i]]
                local x = origin:PointToObjectSpace((pc.mn + pc.mx) / 2).X
                left = left or x < midX - 0.05
                right = right or x > midX + 0.05
            end
        end
        return left and right
    end
    -- How far each group is from what holds it up: the bounds gap to the
    -- nearest grounded piece.
    local groundedPieces: { number } = {}
    for i = 1, k do
        if grounded[top(i)] then
            table.insert(groundedPieces, i)
        end
    end
    -- The gap between two pieces' bounds, or `cap` when it is at least that
    -- along x alone.
    local function boxGap(a: FloatPiece, b: FloatPiece, cap: number): number
        local dx = math.max(b.mn.X - a.mx.X, a.mn.X - b.mx.X, 0)
        if dx >= cap then
            return cap
        end
        local dy = math.max(b.mn.Y - a.mx.Y, a.mn.Y - b.mx.Y, 0)
        local dz = math.max(b.mn.Z - a.mx.Z, a.mn.Z - b.mx.Z, 0)
        return math.sqrt(dx * dx + dy * dy + dz * dz)
    end
    local gapOf: { [number]: number } = {}
    local function groundGap(g: number): number
        local known = gapOf[g]
        if known then
            return known
        end
        local d = if grounded[g] then 0 else math.huge
        if not grounded[g] then
            for _, i in members[g] or noPieces do
                local a = pieces[roots[i]]
                for _, j in groundedPieces do
                    d = math.min(d, boxGap(a, pieces[roots[j]], d))
                end
            end
        end
        gapOf[g] = d
        return d
    end
    -- The gap between two groups' bounds.
    local function groupGap(g: number, t: number): number
        local amn, amx = boundsOf(g)
        local bmn, bmx = boundsOf(t)
        local d = (bmn - amx):Max(amn - bmx):Max(Vector3.zero)
        return d.Magnitude
    end
    -- Whether group t can hold group g: a grounded group, or a floating one
    -- nearer the ground than g that is bigger than g or on its way there
    -- (nearer by more than the gap between them). So no two hold each other,
    -- a head sinks into the neck that leads to the body, and an eye sinks
    -- into the head, not into the other eye.
    local function outranks(t: number, g: number): boolean
        if grounded[t] then
            return true
        elseif fixed[t] then
            return false
        end
        local tg, gg = groundGap(t), groundGap(g)
        return tg < gg and (tris[t] > tris[g] or groupGap(g, t) + tg < gg)
    end
    -- How far the vertices of pieces `list` (indices into roots) reach along u.
    local function extentAlong(list: { number }, u: Vector3): number
        local lo, hi = math.huge, -math.huge
        for _, i in list do
            for _, v in pieces[roots[i]].verts do
                local d = W[v]:Dot(u)
                lo, hi = math.min(lo, d), math.max(hi, d)
            end
        end
        return if hi >= lo then hi - lo else 0
    end
    -- How deep a group sinks into its holder along u: 15% of the thinner of
    -- the two along it, at least 0.02 (so a flat sheet still overlaps).
    local function sinkAlong(list: { number }, holder: { number }, u: Vector3): number
        return math.max(0.15 * math.min(extentAlong(list, u), extentAlong(holder, u)), 0.02)
    end
    -- The move searches share one budget; past it, pieces get no move.
    local moveBudget = 4000000
    -- The point of piece b's surface nearest to p, if one lies within r of it.
    local function nearestOn(b: FloatPiece, p: Vector3, r: number): Vector3?
        local best, at = r * r, nil
        local pad = Vector3.one * r
        scan(b, p - pad, p + pad, function(t: { number }): boolean
            local o = pointTriangleOffset(p, W[t[1]], W[t[2]], W[t[3]])
            local d2 = o:Dot(o)
            if d2 <= best then
                best, at = d2, p - o
            end
            return false
        end)
        return at
    end
    -- The move that sinks group g into the nearest piece of a group `into`
    -- accepts: the gap between the closest points of the pieces with the
    -- nearest bounds (the closest pair of sampled vertices, then each point
    -- moved onto the other's surface in turn), plus the sink (sinkAlong), and
    -- the group it sinks into. It never takes g below the part's lowest
    -- point. Nil when no piece qualifies or the budget is spent.
    local function moveFor(g: number, into: (number) -> boolean): (Vector3?, number?)
        local own: { number }, other: { number } = members[g], {}
        local gmn, gmx = boundsOf(g)
        for i = 1, k do
            local t = top(i)
            if t ~= g and into(t) then
                table.insert(other, i)
            end
        end
        if #other == 0 or #own * #other > 250000 or moveBudget <= 0 then
            return nil
        end
        -- the pairs of pieces with the nearest bounds, up to 12: a big
        -- piece's bounds take in small pieces far from its surface (a hoof
        -- under its leg lies inside the torso's bounds), so they are read
        -- nearest first until their bounds lie farther than the best found
        local cands: { { number } } = {}
        for _, i in own do
            local a = pieces[roots[i]]
            for _, j in other do
                local gap = boxGap(a, pieces[roots[j]], if #cands < 12 then math.huge else cands[12][3])
                if #cands < 12 or gap < cands[12][3] then
                    cands[math.min(#cands + 1, 12)] = { i, j, gap }
                    table.sort(cands, function(x: { number }, y: { number }): boolean
                        return x[3] < y[3]
                    end)
                end
            end
        end
        -- each pair's closest sampled vertices, the one of B moved onto B's
        -- surface, and the sampled vertices of A nearest B's surface (a coarse
        -- holder has few vertices); then the nearest pair's points moved onto
        -- each other's surfaces in turn
        local best, from, to, hold, holdPiece = math.huge, Vector3.zero, Vector3.zero, 0, cands[1][2]
        local A, B = pieces[roots[cands[1][1]]], pieces[roots[cands[1][2]]]
        for _, c in cands do
            if c[3] >= best then
                break
            end
            local a0, b0 = pieces[roots[c[1]]], pieces[roots[c[2]]]
            local sa, sb = math.max(1, #a0.verts // 48), math.max(1, #b0.verts // 256)
            moveBudget -= (#a0.verts // sa + 1) * (#b0.verts // sb + 1) + 1500
            local d2, p, q = math.huge, W[a0.verts[1]], W[b0.verts[1]]
            local samples: { { number } } = {}
            for x = 1, #a0.verts, sa do
                local a = W[a0.verts[x]]
                local near = math.huge
                for y = 1, #b0.verts, sb do
                    local e = W[b0.verts[y]] - a
                    local n = e:Dot(e)
                    near = math.min(near, n)
                    if n < d2 then
                        d2, p, q = n, a, a + e
                    end
                end
                table.insert(samples, { math.sqrt(near), x })
            end
            q = nearestOn(b0, p, (q - p).Magnitude + 1e-3) or q
            local n = (q - p).Magnitude
            table.sort(samples, function(x: { number }, y: { number }): boolean
                return x[1] < y[1]
            end)
            for _, sm in samples do
                if sm[1] - 2 * b0.edge >= n or moveBudget <= 0 then
                    break
                end
                moveBudget -= 200
                local a = W[a0.verts[sm[2]]]
                local on = nearestOn(b0, a, n + 1e-3)
                if on and (on - a).Magnitude < n then
                    n, p, q = (on - a).Magnitude, a, on
                end
            end
            if n < best then
                best, from, to, hold, holdPiece, A, B = n, p, q, top(c[2]), c[2], a0, b0
            end
        end
        if best < math.huge then
            for _ = 1, 2 do
                from = nearestOn(A, to, (to - from).Magnitude + 1e-3) or from
                to = nearestOn(B, from, (to - from).Magnitude + 1e-3) or to
            end
            best = (to - from).Magnitude
        end
        if best == math.huge then
            return nil, nil
        end
        local u: Vector3
        if best > 1e-6 then
            u = (to - from) / best
        else
            -- surfaces that meet without the contact tests seeing it: sink
            -- toward the contact point
            local d = to - (gmn + gmx) / 2
            if d.Magnitude < 1e-6 then
                return nil, nil
            end
            u = d.Unit
        end
        local mv = to - from + u * sinkAlong(own, { holdPiece }, u)
        return Vector3.new(mv.X, math.max(mv.Y, lowest - gmn.Y), mv.Z), hold
    end
    -- How far group g travels along the unit vector dir before it meets a
    -- piece of a group `into` accepts, if that is less than `limit`: rays
    -- along dir from up to 96 vertices of each of g's pieces, and back from as
    -- many of each piece in its way. Also that piece (an index into roots),
    -- and its group.
    local function castFor(g: number, into: (number) -> boolean, dir: Vector3, limit: number): (number?, number, number)
        local best, hitPiece, hit = limit, 0, 0
        local function cast(from: FloatPiece, onto: FloatPiece, d: Vector3, j: number, t: number)
            local step = math.max(1, #from.verts // 96)
            moveBudget -= (#from.verts // step + 1) * 20
            for x = 1, #from.verts, step do
                local p = W[from.verts[x]]
                local len = best
                local q = p + d * len
                scan(onto, p:Min(q), p:Max(q), function(tri: { number }): boolean
                    local at = segmentTriangleHit(p, q, W[tri[1]], W[tri[2]], W[tri[3]])
                    if at and at * len < best then
                        best, hitPiece, hit = at * len, j, t
                    end
                    return false
                end)
            end
        end
        if moveBudget <= 0 then
            return nil, 0, 0
        end
        local targets: { number } = {}
        for j = 1, k do
            local t = top(j)
            if t ~= g and into(t) then
                table.insert(targets, j)
            end
        end
        local sweep = dir * limit
        for _, i in members[g] do
            local a = pieces[roots[i]]
            local lo, hi = a.mn:Min(a.mn + sweep), a.mx:Max(a.mx + sweep)
            for _, j in targets do
                local b = pieces[roots[j]]
                if lo.X <= b.mx.X and b.mn.X <= hi.X and lo.Y <= b.mx.Y and b.mn.Y <= hi.Y and lo.Z <= b.mx.Z and b.mn.Z <= hi.Z then
                    cast(a, b, dir, j, top(j))
                    cast(b, a, -dir, j, top(j))
                end
            end
        end
        if best < limit then
            return best, hitPiece, hit
        end
        return nil, 0, 0
    end
    -- moveFor once per group, for one kind of holder, plus the move `carry`
    -- gives the holder (nil when it stays), so a chain of floating pieces
    -- moves at once; `alone` keeps a carried group's own part of it. A group
    -- on the part's middle plane moves in that plane when it meets a holder
    -- that way, so it stays centered (and no lower than the ground). With
    -- `stop`, it doesn't move at all when it meets none that way (a sideways
    -- move would leave the other side apart), or when it rests on a part
    -- around it that floats itself (that part comes first): `why` says
    -- "outside" or "resting".
    local function cached(
        into: (number, number) -> boolean,
        carry: (number, (number) -> Vector3?) -> Vector3?,
        stop: boolean
    ): ((number) -> Vector3?, { [number]: Vector3 }, { [number]: string })
        local done: { [number]: Vector3 } = {}
        local none: { [number]: boolean } = {}
        local alone: { [number]: Vector3 } = {}
        local why: { [number]: string } = {}
        local function get(g: number): Vector3?
            if done[g] or none[g] then
                return done[g]
            end
            local function intoG(t: number): boolean
                return into(g, t)
            end
            local resting = false
            if stop then
                for _, i in members[g] or noPieces do
                    resting = resting or onFloating[i] == true
                end
            end
            local mv: Vector3?, h: number?, reason: string? = nil, nil, "resting"
            if not resting then
                mv, h = moveFor(g, intoG)
                reason = nil
            end
            if mv then
                local l = origin:VectorToObjectSpace(mv)
                if math.abs(l.X) > 0.005 and centered(g) then
                    local flat = origin:VectorToWorldSpace(Vector3.new(0, l.Y, l.Z))
                    local d: number?, j, t = nil, 0, 0
                    if flat.Magnitude > 1e-3 then
                        d, j, t = castFor(g, intoG, flat.Unit, 2 * mv.Magnitude)
                    end
                    if d then
                        local u = flat.Unit
                        local lo = boundsOf(g)
                        local v = u * (d + sinkAlong(members[g], { j }, u))
                        mv, h = Vector3.new(v.X, math.max(v.Y, lowest - lo.Y), v.Z), t
                    elseif stop then
                        mv, reason = nil, "outside"
                    end
                end
            end
            if mv and h then
                local hm = carry(h, get)
                if hm then
                    -- carried, but no lower than the ground (a tail hanging
                    -- from a body that comes down)
                    local total = mv + hm
                    total = Vector3.new(total.X, math.max(total.Y, lowest - boundsOf(g).Y), total.Z)
                    alone[g] = total - hm
                    mv = total
                end
            end
            if mv then
                done[g] = mv
            else
                none[g] = true
                if reason then
                    why[g] = reason
                end
            end
            return mv
        end
        return get, alone, why
    end
    local function vec(v: Vector3): string
        local s = if inPart then origin:VectorToObjectSpace(v) else v
        local function r(x: number): number
            return if math.abs(x) < 0.005 then 0 else x
        end
        return string.format("[%.2f, %.2f, %.2f]", r(s.X), r(s.Y), r(s.Z))
    end
    -- Bounds of pieces (indices into roots) as the note gives them.
    local function shownBounds(list: { number }): (Vector3, Vector3)
        local lo, hi = Vector3.one * math.huge, -Vector3.one * math.huge
        for _, i in list do
            local pc = pieces[roots[i]]
            if inPart then
                for _, v in pc.verts do
                    lo, hi = lo:Min(m.P[v]), hi:Max(m.P[v])
                end
            else
                lo, hi = lo:Min(pc.mn), hi:Max(pc.mx)
            end
        end
        return lo, hi
    end
    local named = if inPart then "centers in the part's frame" else "world centers"
    local groundTris, ownTris, partsHold = 0, 0, false
    for g, n in tris do
        if stray[g] then
            groundTris += n
        end
        if members[g] then
            ownTris += n
        elseif grounded[g] then
            partsHold = true
        end
    end
    -- the main body floats while what stands on the ground stands apart from
    -- it: pieces of the part, or the parts around it (when it is most of the
    -- part)
    local mainAbove = not grounded[main]
        and (groundTris > 0 or (partsHold and tris[main] > 0.5 * ownTris))
        and not restsOnFloating(main)
    -- the move of a main body that floats, onto what stands on the ground
    local mainMove: Vector3? = nil
    -- into a group that outranks it (which moves too, unless it is grounded
    -- or the main body of such a note)
    local intoHolder, carried, whyNot = cached(function(g: number, t: number): boolean
        return outranks(t, g)
    end, function(h: number, get: (number) -> Vector3?): Vector3?
        if grounded[h] or fixed[h] then
            return nil
        elseif mainAbove and h == main then
            return mainMove
        end
        return get(h)
    end, true)
    -- each group of touching pieces as its center and height range (and how
    -- many pieces it has), the biggest first, so the gap between it and what
    -- it should sit on shows, and the move that closes it
    local bySize: { number } = {}
    for i = 1, k do
        table.insert(bySize, i)
    end
    table.sort(bySize, function(x: number, y: number): boolean
        local nx, ny = #pieces[roots[x]].tris, #pieces[roots[y]].tris
        return if nx ~= ny then nx > ny else x < y
    end)
    -- The pieces `pick` takes, and up to 4 of their groups, with each one's
    -- move when `moveOf` is given (or why it has none, from `why`; `afterMain`
    -- when the main body moves first), whether any has a move, and whether
    -- every one rests on a part that floats.
    local function centers(pick: (number) -> boolean, moveOf: ((number) -> Vector3?)?, why: { [number]: string }?, afterMain: boolean?): (number, string, boolean, boolean)
        local where: { string } = {}
        local listed: { [string]: boolean } = {}
        local taken: { [number]: boolean } = {}
        local count, more, moved, allResting = 0, false, false, moveOf ~= nil
        for _, i in bySize do
            local g = top(i)
            if pick(i) and not pieces[roots[i]].anchor then
                count += 1
                if not taken[g] then
                    taken[g] = true
                    local list = members[g]
                    local lo, hi = shownBounds(list)
                    local c = (lo + hi) / 2
                    local entry = string.format("[%.1f, %.1f, %.1f] y %.1f to %.1f", c.X, c.Y, c.Z, lo.Y, hi.Y)
                        .. (if #list > 1 then ` ({#list} pieces)` else "")
                    if not listed[entry] then
                        -- a piece made twice in one place is listed once
                        listed[entry] = true
                        if #where < 4 then
                            if moveOf then
                                local mv = moveOf(g)
                                local reason = if why then why[g] else nil
                                allResting = allResting and not mv and reason == "resting"
                                if mv then
                                    moved = true
                                    entry ..= " move " .. vec(mv)
                                elseif reason == "outside" and afterMain then
                                    entry ..= " (no move yet: run again after the main body moves)"
                                elseif reason == "outside" then
                                    entry ..= " (no move: what can hold it stands only to its sides, off its middle plane; move them in the code until they meet)"
                                elseif reason == "resting" then
                                    entry ..= " (no move: it rests on another part that floats itself; fix that part first, then run this one again)"
                                else
                                    entry ..= " (no move found: in the code, sink it 15% into what should hold it)"
                                end
                            end
                            table.insert(where, entry)
                        else
                            more = true
                        end
                    end
                end
            end
        end
        return count, table.concat(where, "; ") .. (if more then "; ..." else ""), moved, allResting
    end
    -- every group `pick` takes, the biggest first, with its move (and its
    -- own part of it, from `alone`; `isMain` for the main body's move), into
    -- `plan`
    local function planMoves(pick: (number) -> boolean, moveOf: (number) -> Vector3?, alone: { [number]: Vector3 }?, isMain: boolean?)
        if not plan then
            return
        end
        local taken: { [number]: boolean } = {}
        for _, i in bySize do
            local g = top(i)
            if not taken[g] and members[g] and pick(g) then
                taken[g] = true
                local mv = moveOf(g)
                if mv then
                    local verts: { number } = {}
                    for _, j in members[g] do
                        local own = pieces[roots[j]].verts
                        table.move(own, 1, #own, #verts + 1, verts)
                    end
                    table.insert(plan, { verts = verts, by = mv, own = if alone then alone[g] else nil, main = isMain })
                end
            end
        end
    end
    local function again(moved: boolean, resting: boolean?): string
        if resting then
            return "Edit the part it rests on first (its whole code, with a settle op), then run this one again: you are not done while a piece floats"
        elseif not moved then
            return "Change them in the code, then run again: you are not done while a piece floats"
        elseif opts and opts.settled then
            return "The settle op could not move these: move them by hand, then run again: you are not done while a piece floats"
        end
        return "Then run again: you are not done while a piece floats (a {op: \"settle\"} after your other ops makes these moves for you)"
    end
    if mainAbove then
        -- what stands on the ground (pieces of the part, or the parts around
        -- it) stands apart from the main body: it floats beside or above
        -- them, and comes to them (what stands stays)
        local lo = boundsOf(main)
        local slo, shi = shownBounds(members[main])
        local c = (slo + shi) / 2
        local function isGrounded(t: number): boolean
            return grounded[t] == true
        end
        local downOf = cached(function(_g: number, t: number): boolean
            return isGrounded(t)
        end, function(_h: number, _get: (number) -> Vector3?): Vector3?
            return nil
        end, false)
        local down = downOf(main)
        local drop, landing = nil, 0
        if down then
            drop, landing = castFor(main, isGrounded, Vector3.new(0, -1, 0), math.max(2 * down.Magnitude, lo.Y - lowest + 1))
        end
        local n, low = centers(function(i: number): boolean
            return stray[top(i)] == true
        end, nil)
        local head = string.format(
            "the main body (the biggest group of touching pieces: center [%.1f, %.1f, %.1f], y %.1f to %.1f) floats: ",
            c.X,
            c.Y,
            c.Z,
            slo.Y,
            shi.Y
        ) .. (if n > 0
            then string.format("the part's lowest point is on %d other piece(s) that touch nothing of it (%s %s). ", n, named, low)
            else "it touches nothing that holds it up; what stands on the ground is in the parts around it. ")
        local them = if n > 0 then "them" else "what stands below it"
        local note
        if drop then
            -- it stands over them (a body over its legs): it comes straight
            -- down, but no lower than the ground (a tail hanging below it
            -- stops it); when that stops it before it meets them, it stays
            local sink = sinkAlong(members[main], { landing }, Vector3.new(0, 1, 0))
            local fall, room = drop + sink, lo.Y - lowest
            -- (stopped within 0.05 of them, it touches them)
            if fall <= room or room >= drop - 0.05 then
                fall = math.min(fall, room)
                mainMove = Vector3.new(0, -fall, 0)
                note = `{head}Move the main body by {vec(mainMove :: Vector3)} (straight down onto {them}, sunk `
                    .. (if fall < drop + sink then "less than 15%: its own lowest piece reaches the ground)" else "15%)")
            else
                note = string.format(
                    "%sIt would have to come down %.2f studs to meet %s, but its own lowest piece reaches the ground %.2f studs down: make them meet in the code (what it stands on %.2f studs taller, which reaches 15%% into it; or its lowest piece raised %.2f studs when that piece hangs below the rest, like a tail, and a settle op then brings it down onto %s, sunk 15%%)",
                    head,
                    drop,
                    them,
                    room,
                    math.ceil((drop + sink) * 100) / 100,
                    math.ceil((drop + sink - room) * 100) / 100,
                    them
                )
            end
        elseif down and (centered(main) or heldBothSides()) and math.abs(origin:VectorToObjectSpace(down).X) > 0.005 then
            -- on the middle plane with nothing of them straight below it (legs
            -- outside its width): a sideways move would leave the other side's
            -- apart, so it stays
            note = head
                .. (if n > 0
                    then "Nothing of them lies straight below it: they stand outside it."
                    else "Nothing that stands on the ground lies straight below it: it stands outside it (legs outside its width).")
                .. " Move them in under it (or widen it) until they reach into it"
        elseif down then
            -- beside them (legs beside it, a tail behind it): onto the nearest
            mainMove = down
            note = `{head}Move the main body by {vec(down)} (onto the nearest of {them}, sunk 15%)`
        else
            note = `{head}Move the main body onto what it should stand on, sunk 15%`
        end
        local by = mainMove
        if by then
            planMoves(function(g: number): boolean
                return g == main
            end, function(_g: number): Vector3?
                return by
            end, nil, true)
        end
        local function floatsToo(g: number): boolean
            return g ~= main and not grounded[g]
        end
        planMoves(floatsToo, intoHolder, carried)
        local more, rest, movedToo = centers(function(i: number): boolean
            return floatsToo(top(i))
        end, intoHolder, whyNot, mainMove ~= nil)
        if more > 0 then
            note ..= `. {more} other piece(s) float too ({named} {rest}): move each by the vector after it`
                .. (if mainMove then " (these expect the main body to move as above)" else "")
        end
        return `{note}. {again(mainMove ~= nil or movedToo)}`
    end
    local count, where, moved, resting = centers(function(i: number): boolean
        return not grounded[top(i)]
    end, intoHolder, whyNot)
    if count == 0 then
        return nil
    end
    planMoves(function(g: number): boolean
        return not grounded[g]
    end, intoHolder, carried)
    local how = if moved
        then "Move each by the vector after it: that sinks it 15% into the nearest piece that can hold it (pieces with the same vector move together). "
        else ""
    return `{count} piece(s) float: they touch nothing that reaches the part's bottom ({named} {where}). {how}{again(moved, resting)}`
end

-- Edit operations. Each gets (mesh, op params, ctx) and returns (info, error).
local MESH_OPS: { [string]: (KMesh, any, any) -> (any, string?) } = {}

MESH_OPS.add = function(m, o, ctx)
    if o.from ~= nil then
        local count = 0
        for _, p in listOf(o.from) do
            local inst = resolvePath(p)
            if not inst or inst == game then
                return nil, "not found: " .. tostring(p)
            end
            for _, part in instanceParts(inst :: Instance, ctx.warnings) do
                local sub, err = partMesh(part, ctx.origin, ctx.warnings)
                if not sub then
                    table.insert(ctx.warnings, `{pathOf(part)}: {err}`)
                else
                    MeshKit.append(m, sub)
                    count += 1
                end
            end
        end
        return { parts = count }, nil
    end
    local opts = primOpts(o)
    -- span: the shape's Y axis runs from one point to the other, its X stays level
    local frame: CFrame? = nil
    if o.span ~= nil then
        local a = if type(o.span) == "table" then pointOf(ctx, o.span[1]) else nil
        local b = if type(o.span) == "table" then pointOf(ctx, o.span[2]) else nil
        if not a or not b or (b - a).Magnitude < 1e-4 then
            return nil, "span needs two different points: [[x,y,z], [x,y,z]]"
        end
        if o.position ~= nil or o.rotation ~= nil then
            return nil, "span sets the piece's position and rotation: leave out position and rotation"
        end
        local R = if ctx.world then (ctx.origin :: CFrame).Rotation else CFrame.identity
        local s = opts.size or Vector3.one
        opts.size = Vector3.new(s.X, (b - a).Magnitude, s.Z)
        frame = spanFrame(a, b, R:VectorToObjectSpace(Vector3.yAxis), R:VectorToObjectSpace(Vector3.xAxis))
    end
    local prim, err = MeshKit.primitive(o.shape or "box", opts)
    if not prim then
        return nil, err
    end
    -- uncolored additions to a colored mesh take its base color: the seed color
    -- (see paintsColors), else its most common color
    local color = if o.color ~= nil then toColor3(o.color) else nil
    if not color and m.C then
        color = ctx.baseColor
        if not color then
            local counts: { [string]: number } = {}
            local best = 0
            for _, cc in m.C :: { { Color3 } } do
                for _, c in cc do
                    local key = c:ToHex()
                    counts[key] = (counts[key] or 0) + 1
                    if counts[key] > best then
                        color, best = c, counts[key]
                    end
                end
            end
        end
    end
    if color then
        MeshKit.paintFaces(prim, MeshKit.selectFaces(prim, nil), color)
    end
    if frame then
        local f = frame :: CFrame
        MeshKit.append(m, prim, function(p)
            return f:PointToWorldSpace(p)
        end)
        return { faces = #prim.F }, nil
    end
    local pos = pointOf(ctx, o.position) or Vector3.zero
    local rot = vecOf(o.rotation)
    if ctx.world then
        -- size and rotation along world axes, whatever the part's rotation
        rot = meshOrientation(ctx, rot or Vector3.zero, false)
    end
    MeshKit.append(m, prim, function(p)
        return pos + (if rot then MeshKit.orient(p, rot) else p)
    end)
    return { faces = #prim.F }, nil
end

for _, name in { "move", "rotate", "scale", "twist", "taper", "bend", "noise", "jitter", "inflate", "spherify", "smooth", "flatten", "wave" } do
    MESH_OPS[name] = function(m, o, ctx)
        local where, werr = whereOf(ctx, o.where)
        if werr then
            return nil, werr
        end
        local params = table.clone(o)
        params.offset = dirOf(ctx, o.offset)
        params.about = pointOf(ctx, o.about)
        params.rotation = vecOf(o.rotation)
        if name == "scale" then
            params.factor = vecOf(o.factor or 1)
        end
        if ctx.world then
            local R = (ctx.origin :: CFrame).Rotation
            if params.rotation then
                params.rotation = meshOrientation(ctx, params.rotation, true)
            end
            if name == "scale" then
                params.basis = R
            elseif name == "noise" then
                params.frame = ctx.origin
            elseif name == "wave" then
                -- the phase of the world position, so neighboring parts line up
                local wa = MeshKit.axis(o.along or "x") or Vector3.xAxis
                params.phase = (o.phase or 0) + 360 * (ctx.origin :: CFrame).Position:Dot(wa) / math.max(o.wavelength or 4, 1e-3)
            end
            params.axis = axisOf(ctx, o.axis, "y")
            if name == "bend" then -- the kit's default direction, picked in world axes
                local wax = MeshKit.axis(o.axis or "y") or Vector3.yAxis
                params.toward = axisOf(ctx, o.toward or (if wax.X ~= 0 then "y" else "x"), "x")
            end
            params.along = if o.along ~= nil or name == "wave" then axisOf(ctx, o.along, "x") else nil
            if name == "flatten" and type(o.value) == "number" then
                -- a world height -> a height along the mesh-space axis
                local ax = MeshKit.axis(o.axis or "y") or Vector3.yAxis
                params.value = o.value - (ctx.origin :: CFrame).Position:Dot(ax)
            end
        end
        local w = MeshKit.selectVerts(m, where)
        local err = MeshKit.deform(m, name, params, w)
        if err then
            return nil, err
        end
        local n = 0
        for _ in w do
            n += 1
        end
        return { vertices = n }, nil
    end
end

MESH_OPS.stroke = function(m, o, ctx)
    local points: { Vector3 } = {}
    for _, p in listOf(o.points) do
        local v = pointOf(ctx, p)
        if not v then
            return nil, "stroke points must be [x,y,z] positions"
        end
        table.insert(points, v)
    end
    local params = table.clone(o)
    params.points = points
    params.offset = dirOf(ctx, o.offset)
    params.normal = dirOf(ctx, o.normal)
    local n, err = MeshKit.stroke(m, params)
    if err then
        return nil, err
    end
    return { vertices = n }, nil
end

MESH_OPS.subdivide = function(m, o)
    local err = MeshKit.subdivide(m, math.clamp(math.round(numOf(o.levels, 1) :: number), 1, 4), o.smooth ~= false, numOf(o.crease_angle))
    return nil, err
end

local function facesFor(m: KMesh, o: any, ctx: any): (FaceSet?, number, string?)
    local where, err = whereOf(ctx, o.where)
    if err then
        return nil, 0, err
    end
    local sel = MeshKit.selectFaces(m, where)
    local n = 0
    for _ in sel do
        n += 1
    end
    return sel, n, nil
end

MESH_OPS.extrude = function(m, o, ctx)
    local sel, n, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    if n == 0 then
        return nil, "extrude: `where` selected no faces"
    end
    local along = if type(o.along) == "table" then dirOf(ctx, o.along) else o.along
    local _, xerr = MeshKit.extrude(m, sel, numOf(o.distance, 1) :: number, o.individual == true, along)
    return { faces = n }, xerr
end

MESH_OPS.inset = function(m, o, ctx)
    local sel, n, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    if n == 0 then
        return nil, "inset: `where` selected no faces"
    end
    MeshKit.inset(m, sel, numOf(o.amount, 0.2) :: number, numOf(o.depth))
    return { faces = n }, nil
end

MESH_OPS.flip = function(m, o, ctx)
    local sel, n, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    MeshKit.flip(m, sel)
    return { faces = n }, nil
end

MESH_OPS.delete = function(m, o, ctx)
    if o.where == nil then
        return nil, "delete needs `where` (it removes the selected faces)"
    end
    local sel, n, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    MeshKit.filterFaces(m, function(i)
        return not sel[i]
    end)
    MeshKit.compact(m)
    return { faces = n }, nil
end

MESH_OPS.triangulate = function(m, o, ctx)
    local sel = nil
    if o.where ~= nil then
        local s, _, err = facesFor(m, o, ctx)
        if not s then
            return nil, err
        end
        sel = s
    end
    MeshKit.triangulate(m, sel)
    return nil, nil
end

MESH_OPS.quadify = function(m, o)
    return { quads = MeshKit.quadify(m, numOf(o.angle)) }, nil
end

MESH_OPS.mirror = function(m, o)
    return nil, MeshKit.mirror(m, o.axis, o.side, o.cut ~= false, numOf(o.tolerance))
end

MESH_OPS.solidify = function(m, o)
    return nil, MeshKit.solidify(m, numOf(o.thickness, 0.2) :: number)
end

MESH_OPS.weld = function(m, o)
    return { merged = MeshKit.weld(m, numOf(o.distance, 0.001) :: number) }, nil
end

MESH_OPS.clean = function(m)
    return { removed = MeshKit.clean(m) }, nil
end

MESH_OPS.paint = function(m, o, ctx)
    local color = toColor3(o.color)
    if not color then
        return nil, "paint needs a color"
    end
    if o.mode == "verts" or o.mode == "vertices" then
        local where, err = whereOf(ctx, o.where)
        if err then
            return nil, err
        end
        return { corners = MeshKit.paintVerts(m, MeshKit.selectVerts(m, where), color) }, nil
    end
    local sel, _, err = facesFor(m, o, ctx)
    if not sel then
        return nil, err
    end
    return { faces = MeshKit.paintFaces(m, sel, color) }, nil
end

MESH_OPS.gradient = function(m, o, ctx)
    local stops: { { any } } = {}
    local list = listOf(o.stops)
    for i, s in list do
        local t, c
        if type(s) == "table" and #s == 2 and type(s[1]) == "number" then
            t, c = s[1], toColor3(s[2])
        else
            t, c = if #list > 1 then (i - 1) / (#list - 1) else 0, toColor3(s)
        end
        if not c then
            return nil, "gradient stops are colors or [t, color] pairs"
        end
        table.insert(stops, { t, c })
    end
    if #stops == 0 then
        return nil, "gradient needs stops"
    end
    local where, err = whereOf(ctx, o.where)
    if err then
        return nil, err
    end
    local lo, hi = numOf(o.from), numOf(o.to)
    if ctx.world then
        local shift = (ctx.origin :: CFrame).Position:Dot(MeshKit.axis(o.axis or "y") or Vector3.yAxis)
        lo = if lo then lo - shift else nil
        hi = if hi then hi - shift else nil
    end
    MeshKit.gradient(m, MeshKit.selectVerts(m, where), axisOf(ctx, o.axis, "y"), stops, lo, hi)
    return nil, nil
end

MESH_OPS.color_noise = function(m, o, ctx)
    local sel = nil
    if o.where ~= nil then
        local s, _, err = facesFor(m, o, ctx)
        if not s then
            return nil, err
        end
        sel = s
    end
    MeshKit.colorNoise(m, numOf(o.amount, 0.15) :: number, numOf(o.scale), numOf(o.seed), sel, if ctx.world then ctx.origin else nil)
    return nil, nil
end

MESH_OPS.cavity = function(m, o)
    MeshKit.cavity(m, numOf(o.strength, 0.5) :: number, numOf(o.blur))
    return nil, nil
end

MESH_OPS.uv = function(m, o)
    return nil, MeshKit.uvProject(m, o.mode or "box", numOf(o.scale), o.axis)
end

MESH_OPS.shade = function(m, o)
    local s = o.smooth
    if s == "flat" or s == false then
        m.smooth = 0
    elseif s == "smooth" or s == true then
        m.smooth = 180
    elseif type(s) == "number" then
        m.smooth = math.clamp(s, 0, 180)
    else
        return nil, "shade needs smooth: \"flat\", \"smooth\" or an angle in degrees"
    end
    return nil, nil
end

-- Moves the mesh origin (the part's pivot) without moving the geometry.
MESH_OPS.origin = function(m, o, ctx)
    local lo, hi = MeshKit.bounds(m)
    local mid = (lo + hi) / 2
    local target: Vector3?
    if o.to == "center" or o.to == nil then
        target = mid
    elseif o.to == "bottom" then
        target = Vector3.new(mid.X, lo.Y, mid.Z)
    elseif o.to == "top" then
        target = Vector3.new(mid.X, hi.Y, mid.Z)
    else
        target = pointOf(ctx, o.to)
    end
    if not target then
        return nil, "origin.to must be center, bottom, top or a point [x,y,z]"
    end
    local shift = target :: Vector3
    for i, p in m.P do
        m.P[i] = p - shift
    end
    ctx.origin = (ctx.origin :: CFrame) * CFrame.new(shift)
    return nil, nil
end

-- Moves each floating piece by the move the float check gives it: into the
-- nearest piece that can hold it, sunk 15% (a main body over what stands on
-- the ground comes straight down onto it). Then checks again, up to 3 rounds.
-- Reports what moved, in the frame the float warning uses: a piece that rides
-- on another that moves too gets its own part of the move as well.
MESH_OPS.settle = function(m, _o, ctx)
    local origin: CFrame = ctx.origin
    local inPart = ctx.partFrame ~= false
    local anchors = if ctx.anchorsFor then ctx.anchorsFor(m) else nil
    local function shown(v: Vector3): string
        local l = if inPart then origin:VectorToObjectSpace(v) else v
        local function r(x: number): number
            return if math.abs(x) < 0.005 then 0 else x
        end
        return string.format("[%.2f, %.2f, %.2f]", r(l.X), r(l.Y), r(l.Z))
    end
    local moved: { string } = {}
    local count = 0
    for _ = 1, 3 do
        local plan: { FloatMove } = {}
        floatingNote(m, origin, { inPart = inPart, plan = plan, anchors = anchors })
        if #plan == 0 then
            break
        end
        for _, s in plan do
            local by = origin:VectorToObjectSpace(s.by)
            local lo, hi = Vector3.one * math.huge, -Vector3.one * math.huge
            for _, v in s.verts do
                lo, hi = lo:Min(m.P[v]), hi:Max(m.P[v])
                m.P[v] += by
            end
            count += 1
            if #moved < 8 then
                local c = if inPart then (lo + hi) / 2 else origin * ((lo + hi) / 2)
                local entry = string.format("[%.1f, %.1f, %.1f] by %s", c.X, c.Y, c.Z, shown(s.by))
                if s.main then
                    entry ..= " (the main body)"
                elseif s.own then
                    entry ..= ` (its own move {shown(s.own)}, the rest with what holds it)`
                end
                table.insert(moved, entry)
            end
        end
    end
    return { moved = count, pieces = if #moved > 0 then moved else nil }, nil
end

-- Custom Luau: `mesh` (the kit mesh, edit it in place or return a new one),
-- `kit` (every generator and operation above) and plain Luau libraries.
MESH_OPS.run = function(m, o, ctx)
    if type(o.code) ~= "string" or o.code == "" then
        return nil, "run needs code"
    end
    local fn, cerr = loadstring(o.code, "MeshRun")
    if not fn then
        return nil, "compile error: " .. tostring(cerr)
    end
    local printed: { string } = {}
    local env = {
        mesh = m, kit = MeshKit, Vector3 = Vector3, Vector2 = Vector2, Color3 = Color3, CFrame = CFrame,
        math = math, table = table, string = string, buffer = buffer, ipairs = ipairs, pairs = pairs,
        next = next, select = select, type = type, typeof = typeof, tonumber = tonumber,
        tostring = tostring, error = error, assert = assert, pcall = pcall, unpack = table.unpack,
        print = function(...)
            local out = table.pack(...)
            for i = 1, out.n do
                out[i] = tostring(out[i])
            end
            table.insert(printed, table.concat(out :: any, "\t"))
        end,
    }
    setfenv(fn :: any, env)
    -- Colors that code creates start from the part's color, as ops seed them
    -- (see paintsColors): new color lists and padding use MeshKit.fill.
    -- A create whose later ops paint seeds the part color before the run
    -- (ctx.baseColor): kit builders given no color still take the part color.
    -- An edit of a colored mesh has neither: it takes the fill its create used.
    local seed = if m.C == nil then ctx.partColor else nil
    local base = seed or ctx.baseColor or ctx.fill
    local fill = MeshKit.fill
    MeshKit.fill = base or fill
    -- An error raised inside a kit function names a plugin line: add the line
    -- of the user's code that called it.
    local ok, res = xpcall(fn :: any, function(e: any): string
        local msg = tostring(e)
        if not string.find(msg, "MeshRun", 1, true) then
            local line = string.match(debug.traceback(), 'MeshRun"%]:(%d+)')
            if line then
                msg ..= ` (called from line {line} of your code)`
            end
        end
        return msg
    end)
    MeshKit.fill = fill
    if not ok then
        return nil, "run failed: " .. tostring(res)
    end
    if type(res) == "table" and type(res.P) == "table" and type(res.F) == "table" then
        m.P, m.F, m.C, m.UV = res.P, res.F, res.C, res.UV
        m.smooth = if type(res.smooth) == "number" then res.smooth else m.smooth
    end
    if seed and m.C ~= nil then
        ctx.baseColor = ctx.baseColor or seed
    end
    if #m.P > 0 and typeof(m.P[1]) ~= "Vector3" then
        return nil, "run left mesh.P with values that aren't Vector3s"
    end
    for i, p in m.P do
        if p.X ~= p.X or p.Y ~= p.Y or p.Z ~= p.Z or math.abs(p.X) == math.huge or math.abs(p.Y) == math.huge or math.abs(p.Z) == math.huge then
            return nil, `run left mesh.P[{i}] = ({p.X}, {p.Y}, {p.Z}), which isn't a finite point (a division by zero?)`
        end
    end
    local nP = #m.P
    for i, f in m.F do
        if type(f) ~= "table" or #f < 3 or #f > 4 then
            return nil, `run left mesh.F[{i}] that isn't a list of 3 or 4 vertex indices`
        end
        for _, v in f do
            if type(v) ~= "number" or v < 1 or v > nP or v % 1 ~= 0 then
                return nil, `run left mesh.F[{i}] pointing at vertex {v}, but mesh.P has {nP}`
            end
        end
    end
    -- Colors and UVs are per face corner: they must follow F (short lists are padded).
    for _, key in { "C", "UV" } do
        local list = (m :: any)[key]
        if list ~= nil then
            local bad = type(list) ~= "table" or #list > #m.F
            for i, entry in (if bad then {} else list) do
                if type(entry) ~= "table" or #entry ~= #m.F[i] then
                    bad = true
                    break
                end
            end
            if bad then
                return nil, `run left mesh.{key} out of step with mesh.F (one list per face, one entry per corner); use kit.addFace / kit.filterFaces, or set mesh.{key} = nil`
            end
            if key == "C" then
                MeshKit.ensureColors(m, base)
            else
                MeshKit.ensureUV(m)
            end
        end
    end
    return if #printed > 0 then { output = table.concat(printed, "\n") } else nil, nil
end

-- Runs `ops` in order on `m`; stops at the first failure. Returns per-op info.
local function applyMeshOps(m: KMesh, ops: any, ctx: any): ({ any }, string?)
    local report: { any } = {}
    for i, o in listOf(ops) do
        if type(o) ~= "table" or type(o.op) ~= "string" then
            return report, `ops[{i}]: each op is an object with an "op" name`
        end
        local fn = MESH_OPS[o.op]
        if not fn then
            local names = {}
            for k in MESH_OPS do
                table.insert(names, k)
            end
            table.sort(names)
            return report, `ops[{i}]: unknown op "{o.op}" ({table.concat(names, ", ")})`
        end
        local ok, info, err = pcall(fn, m, o, ctx)
        if not ok then
            return report, `ops[{i}] {o.op} failed: {info}`
        end
        if err then
            return report, `ops[{i}] {o.op}: {err}`
        end
        local tris = MeshKit.triCount(m)
        if tris > MeshKit.MAX_TRIS or #m.P > MeshKit.MAX_VERTS then
            return report, `ops[{i}] {o.op} made {tris} triangles and {#m.P} vertices (limits: {MeshKit.MAX_TRIS} triangles, {MeshKit.MAX_VERTS} vertices)`
        end
        if info ~= nil then
            info.op = o.op
            table.insert(report, info)
        end
        if i % 4 == 0 then
            task.wait() -- keep Studio responsive through long op lists
        end
    end
    return report, nil
end

-- Quads first (stable): baking keeps the engine's face order, which lists
-- quads before triangles, so McpMeshFaces can rebuild the quads later.
local function quadsFirst(m: KMesh)
    local order: { number } = {}
    for i, f in m.F do
        if #f == 4 then
            table.insert(order, i)
        end
    end
    if #order == 0 or #order == #m.F then
        return
    end
    for i, f in m.F do
        if #f ~= 4 then
            table.insert(order, i)
        end
    end
    local F, C, U = table.create(#order), if m.C then table.create(#order) else nil, if m.UV then table.create(#order) else nil
    local mc, mu = m.C, m.UV
    for k, i in order do
        F[k] = m.F[i]
        if C and mc then
            C[k] = mc[i]
        end
        if U and mu then
            U[k] = mu[i]
        end
    end
    m.F, m.C, m.UV = F, C, U
end

local quadsSupported: boolean? = nil

-- Kit mesh -> EditableMesh, positions relative to `center`. Normals are auto
-- normals shared within each smoothing group; colors and UVs are per corner.
local function toEditable(m: KMesh, center: Vector3): (any, string?)
    local em: any = AssetService:CreateEditableMesh()
    if not em then
        return nil, "CreateEditableMesh returned nothing (Studio's EditableMesh memory budget may be used up)"
    end
    local MA = Enum.MeshAttribute
    local P = table.create(#m.P)
    for i, p in m.P do
        P[i] = p - center
    end
    local vids = em:BatchAdd(MA.Vertex, P)
    local faces = m.F
    if quadsSupported == nil and MeshKit.quadCount(m) > 0 then
        local probe = AssetService:CreateEditableMesh()
        local a, b, c, d = probe:AddVertex(Vector3.zero), probe:AddVertex(Vector3.xAxis), probe:AddVertex(Vector3.new(1, 1, 0)), probe:AddVertex(Vector3.yAxis)
        quadsSupported = pcall(function()
            probe:AddFace({ a, b, c, d })
        end)
        probe:Destroy()
    end
    local src = m
    if quadsSupported == false and MeshKit.quadCount(m) > 0 then
        src = MeshKit.copy(m)
        MeshKit.triangulate(src, nil)
        faces = src.F
    end
    local ids = table.create(#faces)
    for i, f in faces do
        local t = table.create(#f, 0)
        for k, v in f do
            t[k] = vids[v]
        end
        ids[i] = t
    end
    local fids = em:BatchAdd(MA.Face, ids)
    -- Smoothing groups -> one auto normal each.
    local groups, count = MeshKit.normalGroups(src)
    local nids = table.create(count, 0)
    for i = 1, count do
        nids[i] = em:AddNormal()
    end
    local per = table.create(#faces)
    for i, g in groups do
        local t = table.create(#g, 0)
        for k, gi in g do
            t[k] = nids[gi]
        end
        per[i] = t
    end
    em:BatchSetFaceAttributes(fids, per)
    local sc, su = src.C, src.UV
    if sc then
        local keys: { [string]: number } = {}
        local list: { Color3 } = {}
        local refs = table.create(#faces)
        for i, cc in sc do
            local t = table.create(#cc, 0)
            for k, c in cc do
                local key = c:ToHex()
                local idx = keys[key]
                if not idx then
                    table.insert(list, c)
                    idx = #list
                    keys[key] = idx
                end
                t[k] = idx
            end
            refs[i] = t
        end
        local cids = em:BatchAdd(MA.Color, list, table.create(#list, 1))
        for _, t in refs do
            for k, idx in t do
                t[k] = cids[idx]
            end
        end
        em:BatchSetFaceAttributes(fids, refs)
    end
    if su then
        local keys: { [string]: number } = {}
        local list: { Vector2 } = {}
        local refs = table.create(#faces)
        for i, uu in su do
            local t = table.create(#uu, 0)
            for k, uv in uu do
                local key = string.format("%.5f,%.5f", uv.X, uv.Y)
                local idx = keys[key]
                if not idx then
                    table.insert(list, uv)
                    idx = #list
                    keys[key] = idx
                end
                t[k] = idx
            end
            refs[i] = t
        end
        local uids = em:BatchAdd(MA.UV, list)
        for _, t in refs do
            for k, idx in t do
                t[k] = uids[idx]
            end
        end
        em:BatchSetFaceAttributes(fids, refs)
    end
    em:RemoveUnused()
    return em, nil
end

local FIDELITY: { [string]: Enum.CollisionFidelity } = {
    box = Enum.CollisionFidelity.Box,
    hull = Enum.CollisionFidelity.Hull,
    default = Enum.CollisionFidelity.Default,
    precise = Enum.CollisionFidelity.PreciseConvexDecomposition,
}

-- The collision and render fidelity of a bake: `collision` when given, else
-- what the part already has (restore and edit keep the user's setting).
local function fidelityOf(part: MeshPart?, collision: any): (Enum.CollisionFidelity, Enum.RenderFidelity)
    local chosen = if collision ~= nil then FIDELITY[string.lower(tostring(collision))] else nil
    local default = if part then part.CollisionFidelity else Enum.CollisionFidelity.Default
    return chosen or default, if part then part.RenderFidelity else Enum.RenderFidelity.Precise
end

-- What gets shown: a cleaned copy of `m` (the editable source keeps its
-- zero-area faces for later ops), checked against the limits, quads first.
local function shownOf(m: KMesh): (KMesh?, string?)
    local shown = MeshKit.copy(m)
    MeshKit.clean(shown)
    if #shown.F == 0 then
        return nil, "the mesh has no faces left"
    end
    local tris = MeshKit.triCount(shown)
    if tris > MeshKit.MAX_TRIS or #shown.P > MeshKit.MAX_VERTS then
        return nil, `the mesh has {tris} triangles and {#shown.P} vertices (limits: {MeshKit.MAX_TRIS} and {MeshKit.MAX_VERTS}); split it into several parts`
    end
    local lo, hi = MeshKit.bounds(shown)
    local ext = hi - lo
    if math.max(ext.X, ext.Y, ext.Z) > 2048 then
        return nil, string.format("the mesh is %.0f x %.0f x %.0f studs; a part is at most 2048 studs on each axis, so scale it down or split it", ext.X, ext.Y, ext.Z)
    end
    quadsFirst(shown)
    return shown, nil
end

-- Everything of a bake that doesn't change the place: the shown mesh as a new
-- MeshPart from DataModel content, with its size, center and face kinds.
local function prepareBake(m: KMesh, fidelity: Enum.CollisionFidelity, render: Enum.RenderFidelity): (any, string?)
    local shown, serr = shownOf(m)
    if not shown then
        return nil, serr
    end
    local lo, hi = MeshKit.bounds(shown)
    local center = (lo + hi) / 2
    local ok, em, err = pcall(toEditable, shown, center)
    if not ok or not em then
        return nil, "couldn't build the EditableMesh: " .. tostring(if ok then err else em)
    end
    local okD, result, content = pcall(function()
        return AssetService:CreateDataModelContentAsync(Content.fromObject(em))
    end)
    em:Destroy()
    if not okD or result ~= Enum.CreateContentResult.Success or not content then
        return nil, "CreateDataModelContentAsync failed: " .. tostring(result)
    end
    local okP, fresh = pcall(function()
        return AssetService:CreateMeshPartAsync(content, { CollisionFidelity = fidelity, RenderFidelity = render })
    end)
    if not okP or typeof(fresh) ~= "Instance" then
        return nil, "CreateMeshPartAsync failed: " .. tostring(fresh)
    end
    return { fresh = fresh, size = (hi - lo):Max(Vector3.one * 0.001), center = center, faces = MeshKit.faceKinds(shown) }, nil
end

-- The joints and weld constraints holding `part`.
local function jointsOf(part: BasePart): { Instance }
    local joints: { Instance } = part:GetJoints()
    if not part:IsDescendantOf(workspace) then
        -- GetJoints finds nothing outside Workspace (a Tool in StarterPack, a
        -- template in storage): search the part's top-level container
        local scope: Instance = part
        while scope.Parent and scope.Parent ~= game and scope.Parent.Parent ~= game do
            scope = scope.Parent :: Instance
        end
        for _, d in scope:GetDescendants() do
            if (d:IsA("JointInstance") or d:IsA("WeldConstraint")) and ((d :: any).Part0 == part or (d :: any).Part1 == part)
                and not table.find(joints, d) then
                table.insert(joints, d)
            end
        end
    end
    return joints
end

-- The place side of a bake; runs inside a recording. When an existing part's
-- frame moves (its center follows the bounds), attachments, joints, welded
-- parts and a Tool grip keep their place in the world.
local function applyBake(part: MeshPart?, prep: any, m: KMesh, o: any): MeshPart
    local target: MeshPart = part or prep.fresh
    local cf = (o.origin :: CFrame) * CFrame.new(prep.center)
    local welds: { WeldConstraint } = {}
    if part then
        local rel = cf:Inverse() * part.CFrame -- old part space -> new part space
        if rel.Position.Magnitude > 1e-6 or rel.XVector:Dot(Vector3.xAxis) < 1 - 1e-9 or rel.YVector:Dot(Vector3.yAxis) < 1 - 1e-9 then
            for _, a in part:GetChildren() do
                if a:IsA("Attachment") then
                    a.CFrame = rel * a.CFrame
                end
            end
            for _, j in jointsOf(part) do
                if j:IsA("JointInstance") then
                    local ji = j :: JointInstance
                    if ji.Part0 == part then
                        ji.C0 = rel * ji.C0
                    end
                    if ji.Part1 == part then
                        ji.C1 = rel * ji.C1
                    end
                elseif j:IsA("WeldConstraint") and (j :: WeldConstraint).Enabled then
                    (j :: WeldConstraint).Enabled = false -- re-enabled below at the new offset
                    table.insert(welds, j :: WeldConstraint)
                end
            end
            local tool = part.Parent
            if part.Name == "Handle" and tool and tool:IsA("Tool") then
                (tool :: Tool).Grip = rel * (tool :: Tool).Grip
            end
        end
        part:ApplyMesh(prep.fresh)
    else
        target.Name = o.name or "Mesh"
        target.Anchored = true
    end
    target.Size = prep.size
    target.CFrame = cf
    for _, j in welds do
        j.Enabled = true
    end
    target.PivotOffset = CFrame.new(-prep.center)
    target:SetAttribute("McpMeshId", o.id)
    target:SetAttribute("McpMeshRev", o.rev)
    target:SetAttribute("McpMeshCenter", prep.center)
    target:SetAttribute("McpMeshSize", target.Size)
    target:SetAttribute("McpMeshFaces", prep.faces)
    target:SetAttribute("McpMeshSmooth", m.smooth)
    target:SetAttribute("McpMeshPublishedRev", nil) -- session content, not the published asset
    CollectionService:AddTag(target, MESH_TAG)
    writeSource(o.id, m, o.rev)
    if o.setup then
        o.setup(target)
    end
    if not part then
        target.Parent = o.parent
    end
    return target
end

-- Bakes `m` into a MeshPart (a new one when `part` is nil) as one undo step.
-- o: origin (CFrame of the mesh origin), id, rev, label, collision, setup
-- (called on the part inside the recording), and for new parts name, parent.
local function bakeMesh(part: MeshPart?, m: KMesh, o: any): (MeshPart?, string?)
    local fidelity, render = fidelityOf(part, o.collision)
    local prep, err = prepareBake(m, fidelity, render)
    if not prep then
        return nil, err
    end
    local target: MeshPart? = nil
    local okR, rerr = pcall(withRecording, o.label, function()
        target = applyBake(part, prep, m, o)
        return true
    end)
    if part or not okR then
        prep.fresh:Destroy()
    end
    if not okR or not target then
        return nil, tostring(rerr)
    end
    meshLive[o.id] = { m = m, rev = o.rev, part = target }
    return target, nil
end

-- Another live part carrying the same id (a Ctrl+D or clone copy).
local function idShared(part: Instance, id: string): boolean
    for _, other in CollectionService:GetTagged(MESH_TAG) do
        if other ~= part and other:GetAttribute("McpMeshId") == id and other:IsDescendantOf(game) then
            return true
        end
    end
    return false
end

-- The editable kit mesh behind a mesh-tool part (a copy), its id, and notes.
local function loadMesh(part: Instance): (KMesh?, string?, string?)
    if not part:IsA("MeshPart") then
        return nil, nil, `{pathOf(part)} is a {part.ClassName}, not a MeshPart made by the mesh tool (mesh create from=... converts parts)`
    end
    local id = part:GetAttribute("McpMeshId")
    if type(id) ~= "string" then
        return nil, nil, `{pathOf(part)} wasn't made by the mesh tool; convert it with mesh create from="{pathOf(part)}"`
    end
    local rev = part:GetAttribute("McpMeshRev")
    local entry = meshLive[id]
    if entry and entry.rev == rev then
        return MeshKit.copy(entry.m), id, nil
    end
    local m, srcRev, err = readSource(id)
    if m and srcRev == rev then
        return m, id, nil
    end
    -- The stored source doesn't match what the part shows: read the part itself.
    local c = part:GetAttribute("McpMeshCenter")
    if part.MeshContent.SourceType ~= Enum.ContentSourceType.None then
        local shown, serr = engineMesh(part.MeshContent, part:GetAttribute("McpMeshFaces"))
        if shown then
            local smooth = part:GetAttribute("McpMeshSmooth")
            shown.smooth = if type(smooth) == "number" then smooth else shown.smooth
            if typeof(c) == "Vector3" then
                for i, p in shown.P do
                    shown.P[i] = p + c
                end
            end
            return shown, id, "the stored source didn't match this part; reloaded the shown mesh (its quads and smoothing may be simplified)"
        end
        err = serr
    end
    if m then
        return m, id, `the part's revision ({rev}) differs from the stored source ({srcRev}); loaded the stored source`
    end
    return nil, id, `no editable source for {pathOf(part)} ({err})`
end

local function newMeshId(): string
    return (string.gsub(HttpService:GenerateGUID(false), "-", ""))
end

local function meshSummary(part: Instance, m: KMesh): any
    local s = MeshKit.stats(m)
    s.path = pathOf(part)
    s.rev = part:GetAttribute("McpMeshRev")
    return s
end

-- If the user resized the part in Studio, bake that scale into the mesh.
local function adoptResize(part: MeshPart, m: KMesh): boolean
    local stored = part:GetAttribute("McpMeshSize")
    if typeof(stored) ~= "Vector3" or (part.Size - stored).Magnitude < 1e-4 then
        return false
    end
    local c = part:GetAttribute("McpMeshCenter")
    local center = if typeof(c) == "Vector3" then c else Vector3.zero
    local s = Vector3.new(
        if stored.X > 1e-6 then part.Size.X / stored.X else 1,
        if stored.Y > 1e-6 then part.Size.Y / stored.Y else 1,
        if stored.Z > 1e-6 then part.Size.Z / stored.Z else 1
    )
    for i, p in m.P do
        m.P[i] = center + (p - center) * s
    end
    return true
end

-- The mesh origin is the part's pivot (bakes set it there).
local function originOf(part: BasePart): CFrame
    return part:GetPivot()
end

-- If the user moved the pivot in Studio (Edit Pivot), re-express the source
-- around it so the pivot stays the mesh origin. Call after adoptResize.
local function adoptPivot(part: MeshPart, m: KMesh): boolean
    local c = part:GetAttribute("McpMeshCenter")
    local center = if typeof(c) == "Vector3" then c else Vector3.zero
    local po = part.PivotOffset
    if (po.Position + center).Magnitude < 1e-4 and po.XVector:Dot(Vector3.xAxis) > 1 - 1e-6 and po.YVector:Dot(Vector3.yAxis) > 1 - 1e-6 then
        return false
    end
    -- source space = part.CFrame * CFrame.new(-center); pivot = part.CFrame * po
    local rel = po:Inverse() * CFrame.new(-center)
    for i, p in m.P do
        m.P[i] = rel * p
    end
    return true
end

-- True when `ops` write vertex colors. A mesh without colors on a default-grey
-- part is then seeded grey first, so the part can turn white (colors show as
-- painted) without the unpainted faces turning white too.
local function paintsColors(ops: any): boolean
    for _, o in listOf(ops) do
        if type(o) == "table" and (o.op == "paint" or o.op == "gradient" or o.op == "color_noise" or o.op == "cavity"
            or (o.op == "add" and (o.color ~= nil or o.from ~= nil))) then
            return true
        end
    end
    return false
end

-- Whether a mesh call's ops include one named `name`.
local function hasMeshOp(payload: any, name: string): boolean
    for _, o in listOf(payload.ops) do
        if type(o) == "table" and o.op == name then
            return true
        end
    end
    return false
end

-- Whether a mesh call's numbers are in the part's frame: local ops, or code
-- (a run op works in the part's frame whatever `space` says).
local function inPartFrame(payload: any): boolean
    return payload.space ~= "world" or hasMeshOp(payload, "run")
end

-- The other parts of a mesh's Model or Folder, each as a mesh in its frame:
-- the float check counts what touches one as held when that part is held up.
-- The ones in reach of the check (the mesh's bounds padded by a quarter of
-- its size, 1.5 to 8 studs; up to 60,000 triangles, nearest first) come
-- with their faces, up to 30 others as their box only, so the check sees
-- what holds those up. Leaves out the parts in `skip` (the part itself, the one it
-- replaces), parts of the same name (an older copy of it would hold
-- everything), and invisible parts (a HumanoidRootPart or hitbox around a
-- creature would hold all of it).
local function aroundParts(parent: Instance?, name: string?, skip: { Instance }, m: KMesh, origin: CFrame): { KMesh }?
    if not parent or parent == workspace or parent.Parent == game then
        return nil
    end
    local lo, hi = Vector3.one * math.huge, -Vector3.one * math.huge
    for _, p in m.P do
        local w = origin * p
        lo, hi = lo:Min(w), hi:Max(w)
    end
    if lo.X > hi.X then
        return nil
    end
    local ext = hi - lo
    local pad = Vector3.one * (math.clamp(0.25 * math.max(ext.X, ext.Y, ext.Z), 1.5, 8) + 0.5)
    lo -= pad
    hi += pad
    local found: { { part: BasePart, d: number, near: boolean } } = {}
    for _, other in parent:GetChildren() do
        if
            other:IsA("BasePart")
            and other.Name ~= name
            and other.Name ~= "HumanoidRootPart"
            and other.Transparency < 1
            and not table.find(skip, other)
        then
            local cf, half = other.ExtentsCFrame, other.ExtentsSize / 2
            local e = Vector3.new(
                math.abs(cf.XVector.X) * half.X + math.abs(cf.YVector.X) * half.Y + math.abs(cf.ZVector.X) * half.Z,
                math.abs(cf.XVector.Y) * half.X + math.abs(cf.YVector.Y) * half.Y + math.abs(cf.ZVector.Y) * half.Z,
                math.abs(cf.XVector.Z) * half.X + math.abs(cf.YVector.Z) * half.Y + math.abs(cf.ZVector.Z) * half.Z
            )
            local omn, omx = cf.Position - e, cf.Position + e
            local near = omn.X <= hi.X and lo.X <= omx.X and omn.Y <= hi.Y and lo.Y <= omx.Y and omn.Z <= hi.Z and lo.Z <= omx.Z
            table.insert(found, { part = other, d = (cf.Position - (lo + hi) / 2).Magnitude, near = near })
        end
    end
    table.sort(found, function(a: { part: BasePart, d: number, near: boolean }, b: { part: BasePart, d: number, near: boolean }): boolean
        return a.d < b.d
    end)
    local out: { KMesh } = {}
    local tris, boxes = 0, 0
    for _, entry in found do
        local sub: KMesh? = nil
        if entry.near and tris < 60000 then
            local ok, got = pcall(function(): KMesh?
                return (partMesh(entry.part, origin, {}))
            end)
            if ok and got then
                local n = MeshKit.triCount(got)
                if tris + n <= 60000 then
                    tris += n
                    sub = got
                end
            end
        end
        if not sub and boxes < 30 then
            boxes += 1
            local box = MeshKit.new()
            local cf, half = entry.part.ExtentsCFrame, entry.part.ExtentsSize / 2
            for _, sx in { -1, 1 } do
                for _, sy in { -1, 1 } do
                    for _, sz in { -1, 1 } do
                        table.insert(box.P, origin:PointToObjectSpace(cf * Vector3.new(sx * half.X, sy * half.Y, sz * half.Z)))
                    end
                end
            end
            sub = box
        end
        if sub then
            table.insert(out, sub)
        end
    end
    return if #out > 0 then out else nil
end

-- The anchors of a mesh call, read again only when the part's origin moves (a
-- create without a placement is set down on the ground after its ops). `skip`
-- is read each time: a create adds the part it made.
local function anchorsOnce(parent: Instance?, name: string?, skip: { Instance }, origin: () -> CFrame): (KMesh) -> { KMesh }?
    local at: CFrame?, anchors = nil, nil
    return function(m: KMesh): { KMesh }?
        local now = origin()
        if at ~= now then
            at = now
            anchors = aroundParts(parent, name, skip, m, now)
        end
        return anchors
    end
end

handlers.mesh_create = function(payload)
    local errors: { string } = {}
    local ctx: any = { world = payload.space == "world", partFrame = inPartFrame(payload), warnings = {} }
    local m: KMesh
    local placed = false
    local src: Instance? = nil
    if payload.span ~= nil and (payload.from ~= nil or payload._editable ~= nil) then
        return { error = "span places a primitive shape; place a converted mesh with position, rotation, or cframe" }
    end
    if payload.from ~= nil then
        src = resolvePath(payload.from)
        if not src or src == game then
            return { error = "from not found: " .. tostring(payload.from) }
        end
    end
    -- A converted model goes next to its source by default (and keeps its name with replace).
    local parent = if payload.parent ~= nil then resolvePath(payload.parent)
        elseif src and src.Parent and src.Parent ~= game then src.Parent
        else workspace
    if not parent or parent == game then
        return { error = "parent not found: " .. tostring(payload.parent) }
    end
    local rot = vecOf(payload.rotation)
    local rotCF = if rot then CFrame.fromOrientation(math.rad(rot.X), math.rad(rot.Y), math.rad(rot.Z)) else CFrame.identity
    local cf = if payload.cframe ~= nil then toCFrame(payload.cframe) else nil
    local pos = vecOf(payload.position)
    local physics: { [string]: any }? = nil
    local srcMaterial: Enum.Material? = nil
    local converted: { BasePart } = {}
    if src then
        local s = src :: Instance
        -- The origin is the source's pivot; a Folder has none, so its bounds center.
        local origin = CFrame.identity
        if s:IsA("PVInstance") then
            origin = (s :: PVInstance):GetPivot()
        else
            local mn, mx = computeBounds(s)
            if mn and mx then
                origin = CFrame.new((mn + mx) / 2)
            end
        end
        local parts = instanceParts(s, ctx.warnings)
        if #parts == 0 then
            return { error = `{pathOf(s)} has no visible parts to convert` }
        end
        converted = parts
        -- The mesh keeps the source's physics: one part's settings, or for a
        -- model anchored if any part is (the merged mesh is one rigid body;
        -- applied with replace), and colliding if any part does.
        local first = parts[1]
        physics = {
            Anchored = false, CanCollide = false, CanQuery = false, CanTouch = false,
            CastShadow = first.CastShadow, Massless = first.Massless, CollisionGroup = first.CollisionGroup,
        }
        local materials: { [Enum.Material]: boolean } = {}
        local nMaterials = 0
        for _, part in parts do
            local ph = physics :: { [string]: any }
            ph.Anchored = ph.Anchored or part.Anchored
            ph.CanCollide = ph.CanCollide or part.CanCollide
            ph.CanQuery = ph.CanQuery or part.CanQuery
            ph.CanTouch = ph.CanTouch or part.CanTouch
            if not materials[part.Material] then
                materials[part.Material] = true
                nMaterials += 1
                srcMaterial = part.Material
            end
        end
        if nMaterials > 1 then
            srcMaterial = first.Material
            if payload.material == nil then
                table.insert(ctx.warnings, `{pathOf(s)}: its parts use {nMaterials} materials; the mesh has one ({first.Material.Name}), set it with material`)
            end
        end
        if payload.replace == true then
            -- what goes away with the source beyond its geometry
            -- (joints to other parts are moved onto the new part, see setup)
            local structural = { "BasePart", "Model", "Folder", "JointInstance", "WeldConstraint", "NoCollisionConstraint",
                "DataModelMesh", "Decal", "SurfaceAppearance", "TouchTransmitter" }
            local others = 0
            for _, d in s:GetDescendants() do
                local plain = false
                for _, class in structural do
                    if d:IsA(class) then
                        plain = true
                        break
                    end
                end
                if not plain then
                    others += 1
                end
            end
            if others > 0 then
                table.insert(ctx.warnings, `{pathOf(s)}: replace removed it with its {others} other descendant(s) (scripts, attachments, ...); move any you need onto the new part, or undo`)
            end
        end
        m = MeshKit.new(30)
        for _, part in parts do
            local sub, err = partMesh(part, origin, ctx.warnings)
            if not sub then
                return { error = `{pathOf(part)}: {err}` }
            end
            MeshKit.append(m, sub)
        end
        MeshKit.weld(m, 1e-4)
        -- It stays where the source is unless placed: cframe, or position and/or rotation.
        if cf then
            origin = cf * rotCF
        elseif pos or rot then
            origin = CFrame.new(pos or origin.Position) * (if rot then rotCF else origin.Rotation)
        end
        ctx.origin = origin
        placed = true
    elseif payload._editable ~= nil then
        -- asset import without Open Cloud hands over the EditableMesh it assembled
        local ok, res = pcall(readEditable, payload._editable, nil)
        if not ok then
            return { error = "couldn't read the imported mesh: " .. tostring(res) }
        end
        m = res
        ctx.origin = CFrame.identity
    else
        local opts = primOpts(payload)
        if payload.span ~= nil then
            -- span (world points) places the part: its Y axis from one point to the other
            local sp = payload.span
            local a = if type(sp) == "table" then vecOf(sp[1]) else nil
            local b = if type(sp) == "table" then vecOf(sp[2]) else nil
            if not a or not b or (b - a).Magnitude < 1e-4 then
                return { error = "span needs two different points: [[x,y,z], [x,y,z]]" }
            end
            if pos or rot or cf then
                return { error = "span sets the part's position and rotation: leave out position, rotation, and cframe" }
            end
            local s = opts.size or Vector3.one
            opts.size = Vector3.new(s.X, (b - a).Magnitude, s.Z)
            cf = spanFrame(a, b, Vector3.yAxis, Vector3.xAxis)
        end
        local prim, err = MeshKit.primitive(payload.shape or "box", opts)
        if not prim then
            return { error = err }
        end
        m = prim
        if cf then
            placed = true
        elseif pos then
            cf = CFrame.new(pos)
            placed = true
        end
        ctx.origin = (cf or CFrame.identity) * rotCF
    end
    if payload.smooth ~= nil then
        local _, serr = MESH_OPS.shade(m, { smooth = payload.smooth }, ctx)
        if serr then
            return { error = serr }
        end
    end
    local color = if payload.color ~= nil then toColor3(payload.color) else nil
    ctx.partColor = color or DEFAULT_PART_COLOR
    if m.C == nil and paintsColors(payload.ops) then
        ctx.baseColor = ctx.partColor
        MeshKit.ensureColors(m, ctx.baseColor)
    end
    -- Without a placement the mesh rests on the ground (its lowest point at y = 0).
    -- World-space ops see it there; after local ops it is set down again.
    local function restOnGround()
        local minY = math.huge
        for _, p in m.P do
            minY = math.min(minY, ((ctx.origin :: CFrame) * p).Y)
        end
        if minY < math.huge then
            ctx.origin = (ctx.origin :: CFrame) + Vector3.new(0, -minY, 0)
        end
    end
    if not placed then
        restOnGround()
    end
    -- what nil kit colors are in a run: the part's color on a mesh without
    -- colors (or seeded from it), white on a converted mesh that has colors
    local fill = if m.C == nil then ctx.partColor else ctx.baseColor or MeshKit.fill
    local name = payload.name
    if name == nil and src then
        name = if payload.replace == true then src.Name else src.Name .. "Mesh"
    end
    local notAnchors: { Instance } = if src then { src } else {}
    ctx.anchorsFor = anchorsOnce(parent, name or "Mesh", notAnchors, function(): CFrame
        return ctx.origin
    end)
    local report, opErr = applyMeshOps(m, payload.ops, ctx)
    if opErr then
        return { error = opErr, done = report }
    end
    local seeded = ctx.baseColor ~= nil -- by paintsColors, or by colors a run made
    if not placed and not ctx.world then
        restOnGround()
    end
    local material = if payload.material ~= nil then enumFrom(Enum.Material, payload.material) else srcMaterial
    if payload.material ~= nil and not material then
        table.insert(errors, "unknown material " .. tostring(payload.material))
    end
    local part, err = bakeMesh(nil, m, {
        origin = ctx.origin, id = newMeshId(), rev = 1, label = "MCP mesh create",
        collision = payload.collision, name = name, parent = parent,
        setup = function(p: MeshPart)
            p:SetAttribute("McpMeshFill", fill) -- what nil kit colors are in later edits
            p.Color = if seeded then MeshKit.WHITE elseif color then color elseif m.C then MeshKit.WHITE else p.Color
            if material then
                p.Material = material :: Enum.Material
            end
            if physics then
                for k, v in physics do
                    -- a copy next to its source stays anchored so the two don't collide
                    if k ~= "Anchored" or payload.replace == true then
                        (p :: any)[k] = v
                    end
                end
            end
            if payload.properties then
                applyProps(p :: Instance, payload.properties, errors, "properties")
            end
            if payload.replace == true and src then
                -- joints between the source and other parts now hold the mesh
                local inSource: { [Instance]: boolean } = {}
                for _, cp in converted do
                    inSource[cp] = true
                end
                local moved = 0
                local inside: { Instance } = {}
                for _, cp in converted do
                    for _, j in jointsOf(cp) do
                        local a, b = (j :: any).Part0, (j :: any).Part1
                        if a and b and not (inSource[a] and inSource[b]) then
                            if j:IsA("JointInstance") then
                                local ji = j :: JointInstance
                                if inSource[a] then
                                    ji.C0 = p.CFrame:Inverse() * (a :: BasePart).CFrame * ji.C0
                                    ji.Part0 = p
                                end
                                if inSource[b] then
                                    ji.C1 = p.CFrame:Inverse() * (b :: BasePart).CFrame * ji.C1
                                    ji.Part1 = p
                                end
                            elseif j:IsA("WeldConstraint") then
                                local wc = j :: WeldConstraint
                                local was = wc.Enabled
                                wc.Enabled = false
                                if inSource[a] then
                                    wc.Part0 = p
                                end
                                if inSource[b] then
                                    wc.Part1 = p
                                end
                                wc.Enabled = was
                            end
                            if j:IsDescendantOf(src :: Instance) then
                                table.insert(inside, j)
                            end
                            moved += 1
                        end
                    end
                end
                -- In the place first: undo loses what was moved into a part that wasn't there yet.
                p.Parent = parent
                for _, j in inside do
                    j.Parent = p
                end
                if moved > 0 then
                    table.insert(ctx.warnings, `moved {moved} joint(s) between {pathOf(src :: Instance)} and other parts onto the new part`)
                end
                src.Parent = nil -- undoable, unlike Destroy()
            end
        end,
    })
    if not part then
        return { error = err }
    end
    table.insert(notAnchors, part)
    local floats = floatingNote(m, ctx.origin, { inPart = ctx.partFrame, anchors = ctx.anchorsFor(m), settled = hasMeshOp(payload, "settle") })
    if floats then
        table.insert(ctx.warnings, floats)
    end
    local out = meshSummary(part, m)
    out.ops = if #report > 0 then report else nil
    out.warnings = if #ctx.warnings > 0 then ctx.warnings else nil
    return withErrors(out, errors)
end

handlers.mesh_edit = function(payload)
    local part = resolvePath(payload.path)
    if not part or part == game then
        return { error = "not found: " .. tostring(payload.path) }
    end
    local m, id, note = loadMesh(part)
    if not m or not id then
        return { error = note }
    end
    local mp = part :: MeshPart
    local warnings: { string } = {}
    if note then
        table.insert(warnings, note)
    end
    local newId = id
    if idShared(mp, id) then
        newId = newMeshId() -- a duplicate: from now on it has its own source
        table.insert(warnings, "this part was a copy of another mesh-tool part; it now has its own mesh id")
    end
    if adoptResize(mp, m) then
        table.insert(warnings, "kept the size you gave the part in Studio")
    end
    if adoptPivot(mp, m) then
        table.insert(warnings, "the pivot you set in Studio is now the mesh origin")
    end
    local fill = mp:GetAttribute("McpMeshFill")
    local ctx: any = { origin = originOf(mp), world = payload.space == "world", partFrame = inPartFrame(payload), warnings = warnings, partColor = mp.Color, fill = if typeof(fill) == "Color3" then fill else nil }
    local hadColors = m.C ~= nil
    if not hadColors and paintsColors(payload.ops) then
        -- first colors: start from the part's color, then the part turns white
        ctx.baseColor = mp.Color
        MeshKit.ensureColors(m, mp.Color)
    end
    ctx.anchorsFor = anchorsOnce(mp.Parent, mp.Name, { mp }, function(): CFrame
        return ctx.origin
    end)
    local report, opErr = applyMeshOps(m, payload.ops, ctx)
    if opErr then
        return { error = opErr, done = report }
    end
    local rev = mp:GetAttribute("McpMeshRev")
    local asset = mp:GetAttribute("McpMeshAsset")
    local wasPublished = asset ~= nil and rev ~= nil and mp:GetAttribute("McpMeshPublishedRev") == rev
    local done, err = bakeMesh(mp, m, {
        origin = ctx.origin, id = newId, rev = (if type(rev) == "number" then rev else 0) + 1,
        label = "MCP mesh edit", collision = payload.collision,
        setup = function(p: MeshPart)
            if m.C and not hadColors then
                p:SetAttribute("McpMeshFill", ctx.partColor) -- what nil kit colors are in later edits
            end
            -- First colors: show them as painted (seeded parts already carry their color).
            if m.C and not hadColors and (ctx.baseColor or p.Color == DEFAULT_PART_COLOR) then
                p.Color = MeshKit.WHITE
            end
        end,
    })
    if not done then
        return { error = err }
    end
    if wasPublished then
        table.insert(warnings, `this part showed its published asset {asset}; the edit shows only in this Studio session (playtests and live games show a box) until mesh publish runs again`)
    end
    if m.C and mp.Color ~= MeshKit.WHITE then
        table.insert(warnings, `vertex colors are multiplied by the part's Color ({mp.Color:ToHex()}); set it to white to see them as painted`)
    end
    local floats = floatingNote(m, ctx.origin, { inPart = ctx.partFrame, anchors = ctx.anchorsFor(m), settled = hasMeshOp(payload, "settle") })
    if floats then
        table.insert(warnings, floats)
    end
    local out = meshSummary(mp, m)
    out.ops = if #report > 0 then report else nil
    out.warnings = if #warnings > 0 then warnings else nil
    return out
end

-- Mesh-tool parts to act on: `paths`, or every tagged part.
local function meshTargets(payload: any): ({ Instance }, { string })
    if payload.paths ~= nil or payload.path ~= nil then
        return resolveMany(payload.paths or payload.path)
    end
    local list: { Instance } = {}
    local coreGui = game:GetService("CoreGui")
    for _, p in CollectionService:GetTagged(MESH_TAG) do
        if p:IsDescendantOf(game) and not p:IsDescendantOf(coreGui) then
            table.insert(list, p)
        end
    end
    return list, {}
end

handlers.mesh_info = function(payload)
    local parts, missing = meshTargets(payload)
    local detail = payload.paths ~= nil or payload.path ~= nil
    local items = {}
    local ids: { [string]: boolean } = {}
    for _, p in parts do
        local id = p:GetAttribute("McpMeshId")
        local item: any = { path = pathOf(p), rev = p:GetAttribute("McpMeshRev") }
        if type(id) ~= "string" or not p:IsA("MeshPart") then
            item.error = "not a mesh-tool part"
        else
            ids[id] = true
            local holder = sourceHolder(id)
            item.source = if holder then (if holder:GetAttribute("Rev") == item.rev then "ok" else "stale") else "missing"
            item.shown = (p :: MeshPart).MeshContent.SourceType ~= Enum.ContentSourceType.None
            local asset = p:GetAttribute("McpMeshAsset")
            if asset then
                item.published = { asset_id = asset, current = p:GetAttribute("McpMeshPublishedRev") == item.rev }
            end
            if detail then
                local m = loadMesh(p)
                if m then
                    -- what the next edit works on: with a Studio resize or pivot move taken in
                    adoptResize(p :: MeshPart, m)
                    adoptPivot(p :: MeshPart, m)
                    local s = MeshKit.stats(m)
                    for k, v in s do
                        item[k] = v
                    end
                end
                item.origin = serializeVec(originOf(p :: BasePart).Position)
            end
        end
        table.insert(items, item)
    end
    local out: any = { items = items, missing = if #missing > 0 then missing else nil }
    local root = ServerStorage:FindFirstChild("McpMeshes")
    if root and not detail then
        local orphans = {}
        for _, h in root:GetChildren() do
            if not ids[h.Name] then
                table.insert(orphans, h.Name)
            end
        end
        out.orphan_sources = if #orphans > 0 then #orphans else nil
    end
    return out
end

-- Rebakes parts whose shown mesh was lost (reopened place) from their source,
-- all in one undo step. Parts showing their published asset are left alone.
handlers.mesh_restore = function(payload)
    local parts, missing = meshTargets(payload)
    local skipped, errors, notes = {}, {}, {}
    local jobs = {}
    for _, p in parts do
        if not p:IsA("MeshPart") or type(p:GetAttribute("McpMeshId")) ~= "string" then
            table.insert(skipped, pathOf(p))
            continue
        end
        local mp = p :: MeshPart
        local shown = mp.MeshContent.SourceType ~= Enum.ContentSourceType.None
        local rev = mp:GetAttribute("McpMeshRev")
        local published = shown and mp:GetAttribute("McpMeshAsset") ~= nil and mp:GetAttribute("McpMeshPublishedRev") == rev
        if shown and (payload.force ~= true or published) then
            table.insert(skipped, pathOf(mp))
            continue
        end
        local id = mp:GetAttribute("McpMeshId") :: string
        local m, srcRev, err = readSource(id)
        if not m then
            table.insert(errors, `{pathOf(mp)}: {err}`)
            continue
        end
        local bakeId, bakeRev = id, if type(rev) == "number" then rev else 0
        if srcRev ~= rev then
            if idShared(mp, id) then
                -- an older copy of a part that was edited since: it gets its own id
                bakeId, bakeRev = newMeshId(), 1
                table.insert(notes, `{pathOf(mp)}: was a copy at revision {rev}; it now shows the latest stored mesh under its own id`)
            else
                bakeRev = srcRev or bakeRev
                table.insert(notes, `{pathOf(mp)}: showed revision {rev}; restored the stored revision {srcRev}`)
            end
        end
        local adopted = adoptResize(mp, m)
        if adopted then
            table.insert(notes, `{pathOf(mp)}: kept the size you gave the part in Studio`)
        end
        adopted = adoptPivot(mp, m) or adopted
        if adopted and bakeId == id and idShared(mp, id) then
            -- this copy's own resize/pivot: the other copies keep the shared source
            bakeId, bakeRev = newMeshId(), 1
            table.insert(notes, `{pathOf(mp)}: was a copy of another mesh-tool part; it now has its own mesh id`)
        end
        local fidelity, render = fidelityOf(mp, nil)
        local prep, berr = prepareBake(m, fidelity, render)
        if not prep then
            table.insert(errors, `{pathOf(mp)}: {berr}`)
            continue
        end
        table.insert(jobs, { part = mp, m = m, prep = prep, adopted = adopted, o = { origin = originOf(mp), id = bakeId, rev = bakeRev } })
    end
    local restored = {}
    if #jobs > 0 then
        local ok, rerr = pcall(withRecording, "MCP mesh restore", function()
            for _, j in jobs do
                applyBake(j.part, j.prep, j.m, j.o)
            end
            return true
        end)
        for _, j in jobs do
            j.prep.fresh:Destroy()
            if ok then
                -- An adopted resize/pivot kept the revision, so after an undo the
                -- cache would match again and adopt twice: read the source instead.
                if j.adopted then
                    meshLive[j.o.id] = nil
                else
                    meshLive[j.o.id] = { m = j.m, rev = j.o.rev, part = j.part }
                end
                table.insert(restored, pathOf(j.part))
            end
        end
        if not ok then
            table.insert(errors, tostring(rerr))
        end
    end
    for _, p in missing do
        table.insert(errors, "not found: " .. p)
    end
    return withErrors({
        restored = restored,
        skipped = if #skipped > 0 then skipped else nil,
        notes = if #notes > 0 then notes else nil,
    }, errors)
end

-- Uploads the mesh as a Mesh asset (moderated, owned by the place's creator)
-- and switches the part to it, so it shows in live games and after reloads.
handlers.mesh_publish = function(payload)
    local part = resolvePath(payload.path)
    if not part or part == game then
        return { error = "not found: " .. tostring(payload.path) }
    end
    local m, id, note = loadMesh(part)
    if not m or not id then
        return { error = note }
    end
    local mp = part :: MeshPart
    local notes: { string } = if note then { note } else {}
    local newId = id
    if idShared(mp, id) then
        newId = newMeshId()
        table.insert(notes, "this part was a copy of another mesh-tool part; it now has its own mesh id")
    end
    local adopted = adoptResize(mp, m)
    if adopted then
        table.insert(notes, "kept the size you gave the part in Studio")
    end
    adopted = adoptPivot(mp, m) or adopted
    local shown, serr = shownOf(m)
    if not shown then
        return { error = serr }
    end
    local lo, hi = MeshKit.bounds(shown)
    local center = (lo + hi) / 2
    local em, err = toEditable(shown, center)
    if not em then
        return { error = err }
    end
    local params: { [string]: any } = {
        Name = string.sub(tostring(payload.name or mp.Name), 1, 50),
        Description = tostring(payload.description or "Made with the Gaxia RBX Tools mesh tool"),
    }
    if game.CreatorType == Enum.CreatorType.Group and game.CreatorId ~= 0 then
        params.CreatorId = game.CreatorId
        params.CreatorType = Enum.AssetCreatorType.Group
    end
    local ok, result, assetId = pcall(function()
        return AssetService:CreateAssetAsync(em, Enum.AssetType.Mesh, params)
    end)
    em:Destroy()
    if not ok then
        return { error = "CreateAssetAsync failed: " .. tostring(result) }
    end
    if result ~= Enum.CreateAssetResult.Success then
        return { error = `upload failed: {result} {assetId}` }
    end
    local fidelity, render = fidelityOf(mp, payload.collision)
    local fresh, lastErr = nil, nil
    for attempt = 1, 6 do
        local okP, res = pcall(function()
            return AssetService:CreateMeshPartAsync(Content.fromAssetId(assetId), { CollisionFidelity = fidelity, RenderFidelity = render })
        end)
        if okP and typeof(res) == "Instance" then
            fresh = res
            break
        end
        lastErr = res
        task.wait(math.min(2 ^ attempt, 16))
    end
    if not fresh then
        return { error = `uploaded as asset {assetId}, but it didn't load yet ({lastErr}); run mesh publish again later or insert rbxassetid://{assetId}`, asset_id = assetId }
    end
    local revAttr = mp:GetAttribute("McpMeshRev")
    local rev: number = if type(revAttr) == "number" then revAttr else 0
    local prep = { fresh = fresh, size = (hi - lo):Max(Vector3.one * 0.001), center = center, faces = MeshKit.faceKinds(shown) }
    local okR, rerr = pcall(withRecording, "MCP mesh publish", function()
        return applyBake(mp, prep, m, {
            origin = originOf(mp), id = newId, rev = rev,
            setup = function(p: MeshPart)
                p:SetAttribute("McpMeshAsset", assetId)
                p:SetAttribute("McpMeshPublishedRev", rev)
            end,
        })
    end)
    fresh:Destroy()
    if not okR then
        return { error = `uploaded as asset {assetId}, but switching the part to it failed: {rerr}`, asset_id = assetId }
    end
    if adopted then -- see mesh_restore
        meshLive[newId] = nil
    else
        meshLive[newId] = { m = m, rev = rev, part = mp }
    end
    return { ok = true, path = pathOf(mp), asset_id = assetId, notes = if #notes > 0 then notes else nil }
end
end -- mesh
