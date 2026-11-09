-- zfight_parts.luau — run with the roblox `script run` tool (Edit mode).
-- Finds coplanar, same-facing, overlapping faces BETWEEN parts in Workspace, including the
-- shapes `build lint` skips (cylinder caps, wedge faces, mesh/union bounding boxes) and exact
-- duplicates. Returns { solid = {...}, meshCandidates = {...}, duplicates = {...} }.
-- Each instance pair is reported once; same-named parts are separate hits (lines may repeat a name).
-- solid: real flicker unless one face is hidden (e.g. both bottoms resting on an opaque floor).
-- meshCandidates: bounding-box faces of meshes; real only if that mesh has a flat face there
-- (flat-topped rocks, slabs). Bottoms of props resting on the ground are not visible — ignore.
-- Known bounding-box-only candidates in the obby: LaunchPadNN x LaunchPadNNTrim (the trim's top is a
-- ring around the pad), Arch x RuneRing, ShopDeckPlanks x DeckRock. Check a new one by opening the mesh
-- (AssetService:CreateEditableMeshAsync) and testing whether its faces really cover the other's face.
local ROOTS = { workspace }            -- narrow to e.g. { workspace.Map, workspace.Gameplay }
local MIN_AREA = 0.05                  -- sq studs
local PLANE_TOL = 0.03                 -- studs

local Players = game:GetService("Players")
local chars = {}
for _, p in Players:GetPlayers() do if p.Character then chars[p.Character] = true end end

local parts = {}
for _, root in ROOTS do
  for _, d in root:GetDescendants() do
    if d:IsA("BasePart") and not d:IsA("Terrain") and d.Transparency < 0.98 then
      local skip, a = false, d.Parent
      while a and a ~= workspace do if chars[a] then skip = true break end a = a.Parent end
      if not skip and d.Parent ~= workspace.CurrentCamera then table.insert(parts, d) end
    end
  end
end

local function kindOf(p)
  if p:IsA("MeshPart") or p:IsA("UnionOperation") or p:FindFirstChildWhichIsA("SpecialMesh") then return "mesh" end
  if p:IsA("WedgePart") then return "wedge" end
  if p:IsA("CornerWedgePart") or p:IsA("TrussPart") then return nil end
  if p:IsA("Part") then
    if p.Shape == Enum.PartType.Ball or p.Shape == Enum.PartType.CornerWedge then return nil end
    if p.Shape == Enum.PartType.Cylinder then return "cyl" end
    if p.Shape == Enum.PartType.Wedge then return "wedge" end
  end
  return "block"
end

local faces = {}
local function addFace(p, kind, cf, n, pts)
  local wn = cf:VectorToWorldSpace(n)
  local w = {}
  for i, v in pts do w[i] = cf:PointToWorldSpace(v) end
  table.insert(faces, { n = wn, d = wn:Dot(w[1]), poly = w, part = p, kind = kind })
end
for _, p in parts do
  local k = kindOf(p)
  if k then
    local cf, s = p.CFrame, p.Size / 2
    local X, Y, Z = s.X, s.Y, s.Z
    local function rect(axis, sg)
      if axis == "X" then return Vector3.new(sg,0,0), {Vector3.new(sg*X,-Y,-Z),Vector3.new(sg*X,Y,-Z),Vector3.new(sg*X,Y,Z),Vector3.new(sg*X,-Y,Z)} end
      if axis == "Y" then return Vector3.new(0,sg,0), {Vector3.new(-X,sg*Y,-Z),Vector3.new(X,sg*Y,-Z),Vector3.new(X,sg*Y,Z),Vector3.new(-X,sg*Y,Z)} end
      return Vector3.new(0,0,sg), {Vector3.new(-X,-Y,sg*Z),Vector3.new(X,-Y,sg*Z),Vector3.new(X,Y,sg*Z),Vector3.new(-X,Y,sg*Z)}
    end
    if k == "block" or k == "mesh" then
      for _, ax in {"X","Y","Z"} do for _, sg in {1,-1} do local n, pts = rect(ax, sg); addFace(p, k, cf, n, pts) end end
    elseif k == "cyl" then
      for _, sg in {1,-1} do local n, pts = rect("X", sg); addFace(p, k, cf, n, pts) end
    elseif k == "wedge" then
      local n, pts = rect("Y", -1); addFace(p, k, cf, n, pts)
      n, pts = rect("Z", 1); addFace(p, k, cf, n, pts)
      for _, sg in {1,-1} do addFace(p, k, cf, Vector3.new(sg,0,0), {Vector3.new(sg*X,-Y,-Z),Vector3.new(sg*X,-Y,Z),Vector3.new(sg*X,Y,Z)}) end
    end
  end
end

local function to2(pts, u, v) local o = {} for i, q in pts do o[i] = Vector2.new(q:Dot(u), q:Dot(v)) end return o end
local function area(poly) local a = 0 for i = 1, #poly do local p1, p2 = poly[i], poly[i % #poly + 1]; a += p1.X*p2.Y - p2.X*p1.Y end return a/2 end
local function clip(subject, clipper)
  if area(clipper) < 0 then local r = {} for i = #clipper, 1, -1 do table.insert(r, clipper[i]) end clipper = r end
  local out = subject
  for i = 1, #clipper do
    local a, b = clipper[i], clipper[i % #clipper + 1]
    local inp = out; out = {}
    if #inp == 0 then break end
    local function side(p) return (b.X-a.X)*(p.Y-a.Y) - (b.Y-a.Y)*(p.X-a.X) end
    for j = 1, #inp do
      local p, q = inp[j], inp[j % #inp + 1]
      local sp, sq = side(p), side(q)
      if sq >= -1e-6 then
        if sp < -1e-6 then table.insert(out, p + (q-p) * (sp/(sp-sq))) end
        table.insert(out, q)
      elseif sp >= -1e-6 then table.insert(out, p + (q-p) * (sp/(sp-sq))) end
    end
  end
  return out
end

-- integer key: "%.2f" would print -0.00 vs 0.00 for float noise and split coplanar faces
local function key(n, d, dd) return string.format("%d,%d,%d|%d", math.round(n.X * 100), math.round(n.Y * 100), math.round(n.Z * 100), math.floor(d * 10 + 0.5) + (dd or 0)) end
local buckets = {}
for i, f in faces do local k = key(f.n, f.d); buckets[k] = buckets[k] or {}; table.insert(buckets[k], i) end
local seen, solid, meshC = {}, {}, {}
for i, f in faces do
  for dd = -1, 1 do
    local b = buckets[key(f.n, f.d, dd)]
    if b then for _, j in b do
      local g = faces[j]
      if j > i and g.part ~= f.part and math.abs(g.d - f.d) < PLANE_TOL and g.n:Dot(f.n) > 0.9999 then
        local u = (math.abs(f.n.Y) < 0.9) and f.n:Cross(Vector3.yAxis).Unit or f.n:Cross(Vector3.xAxis).Unit
        local v = f.n:Cross(u)
        local a = math.abs(area(clip(to2(f.poly, u, v), to2(g.poly, u, v))))
        -- dedupe by the instance pair, never by GetFullName: same-named siblings (110 bands all
        -- named "Ground") collapsed into one reported hit (dragon-city 2026-10-26: 1 shown, 88 real)
        local fs, gs = seen[f.part], seen[g.part]
        if a > MIN_AREA and not (fs and fs[g.part]) and not (gs and gs[f.part]) then
          if not fs then fs = {}; seen[f.part] = fs end
          fs[g.part] = true
          local line = string.format("%s [%s] ~ %s [%s] area=%.2f n=%.0f,%.0f,%.0f", f.part:GetFullName(), f.kind, g.part:GetFullName(), g.kind, a, f.n.X, f.n.Y, f.n.Z)
          table.insert((f.kind == "mesh" or g.kind == "mesh") and meshC or solid, line)
        end
      end
    end end
  end
end
local dup, dmap = {}, {}
for _, p in parts do
  local id = p:IsA("MeshPart") and p.MeshId or p.ClassName
  local k = string.format("%s|%.2f,%.2f,%.2f|%.2f,%.2f,%.2f", id, p.Position.X, p.Position.Y, p.Position.Z, p.Size.X, p.Size.Y, p.Size.Z)
  if dmap[k] then table.insert(dup, dmap[k] .. " == " .. p:GetFullName()) else dmap[k] = p:GetFullName() end
end
return { parts = #parts, solid = solid, meshCandidates = meshC, duplicates = dup }
