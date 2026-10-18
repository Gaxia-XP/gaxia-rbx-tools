-- mesh_overlap_check.luau — run with `script run` (Edit mode). It yields once per mesh: fill PATHS
-- with the meshes you touched (an empty PATHS scans every distinct mesh and may hit the call timeout).
-- Opens each MeshPart's mesh with AssetService:CreateEditableMeshAsync and counts coplanar,
-- same-facing, overlapping triangle pairs INSIDE the mesh (pieces that z-fight with each other).
-- Works for in-session mesh-tool meshes and for published assets the place's creator owns.
-- Set PATHS to specific parts, or leave empty to scan one copy of every distinct mesh in Workspace.
-- Hidden hits to ignore: down-facing faces on the mesh's bottom plane (they rest on the ground) and
-- overlaps buried inside another piece (plinth/rail ends inside a pillar, beam tops inside a roof slab).
-- Exact duplicates show as the same pair count for every face direction at one spot: a piece built twice.
local PATHS = {}                       -- e.g. { workspace.Map.Decor.Lobby.ParkBench01 }
local MIN_AREA = 1e-3                  -- mesh units²

local AssetService = game:GetService("AssetService")
local list = PATHS
if #list == 0 then
  local seen = {}
  for _, d in workspace:GetDescendants() do
    if d:IsA("MeshPart") and d.Transparency < 0.98 then
      local k = d.MeshId ~= "" and d.MeshId or d:GetAttribute("McpMeshId") or d:GetFullName()
      if not seen[k] then seen[k] = true; table.insert(list, d) end
    end
  end
end

local function area2(a, b, c) return ((b.X-a.X)*(c.Y-a.Y) - (c.X-a.X)*(b.Y-a.Y)) / 2 end
local function clip(subject, clipper)
  if area2(clipper[1], clipper[2], clipper[3]) < 0 then clipper = {clipper[1], clipper[3], clipper[2]} end
  local out = subject
  for i = 1, 3 do
    local a, b = clipper[i], clipper[i % 3 + 1]
    local inp = out; out = {}
    if #inp == 0 then break end
    local function side(p) return (b.X-a.X)*(p.Y-a.Y) - (b.Y-a.Y)*(p.X-a.X) end
    for j = 1, #inp do
      local p, q = inp[j], inp[j % #inp + 1]
      local sp, sq = side(p), side(q)
      if sq >= -1e-7 then
        if sp < -1e-7 then table.insert(out, p + (q-p) * (sp/(sp-sq))) end
        table.insert(out, q)
      elseif sp >= -1e-7 then table.insert(out, p + (q-p) * (sp/(sp-sq))) end
    end
  end
  local a = 0
  for i = 1, #out do local p1, p2 = out[i], out[i % #out + 1]; a += p1.X*p2.Y - p2.X*p1.Y end
  return math.abs(a/2)
end

local results, errs = {}, {}
for _, part in list do
  local ok, em = pcall(function() return AssetService:CreateEditableMeshAsync(part.MeshContent) end)
  if not ok or not em then table.insert(errs, part:GetFullName() .. ": " .. tostring(em)); continue end
  local tris, buckets = {}, {}
  for _, f in em:GetFaces() do
    local vs = em:GetFaceVertices(f)
    local a, b, c = em:GetPosition(vs[1]), em:GetPosition(vs[2]), em:GetPosition(vs[3])
    local cr = (b - a):Cross(c - a)
    if cr.Magnitude > 1e-6 then
      local n = cr.Unit
      local t ={a=a, b=b, c=c, n=n, d=n:Dot(a), mn=a:Min(b):Min(c), mx=a:Max(b):Max(c)}
      t.nk = string.format("%d,%d,%d", math.round(n.X * 100), math.round(n.Y * 100), math.round(n.Z * 100))
      t.dk = math.floor(t.d * 200 + 0.5)
      table.insert(tris, t)
      local k = t.nk .. "|" .. t.dk
      buckets[k] = buckets[k] or {}; table.insert(buckets[k], #tris)
    end
  end
  local cnt, tot, at = 0, 0, nil
  for i1, t1 in tris do
    local u = (math.abs(t1.n.Y) < 0.9) and t1.n:Cross(Vector3.yAxis).Unit or t1.n:Cross(Vector3.xAxis).Unit
    local v = t1.n:Cross(u)
    local P = {Vector2.new(t1.a:Dot(u), t1.a:Dot(v)), Vector2.new(t1.b:Dot(u), t1.b:Dot(v)), Vector2.new(t1.c:Dot(u), t1.c:Dot(v))}
    for dd = -1, 1 do
      local b = buckets[t1.nk .. "|" .. (t1.dk + dd)] or {}
      for _, i2 in b do
        local t2 = tris[i2]
        -- AABB prefilter first: a flat floor puts thousands of tiles in one plane bucket (timeout without it)
        if i2 > i1 and t2.mn.X <= t1.mx.X + 1e-3 and t2.mx.X >= t1.mn.X - 1e-3 and t2.mn.Y <= t1.mx.Y + 1e-3 and t2.mx.Y >= t1.mn.Y - 1e-3
          and t2.mn.Z <= t1.mx.Z + 1e-3 and t2.mx.Z >= t1.mn.Z - 1e-3
          and t1.n:Dot(t2.n) > 0.9999 and math.abs(t1.d - t2.d) < 0.003 then
          local Q = {Vector2.new(t2.a:Dot(u), t2.a:Dot(v)), Vector2.new(t2.b:Dot(u), t2.b:Dot(v)), Vector2.new(t2.c:Dot(u), t2.c:Dot(v))}
          local ar = clip(P, Q)
          if ar > MIN_AREA then cnt += 1; tot += ar; at = at or t1.a end
        end
      end
    end
  end
  if cnt > 0 then
    table.insert(results, string.format("%s pairs=%d area=%.3f near=(%.2f,%.2f,%.2f)", part:GetFullName(), cnt, tot, at.X, at.Y, at.Z))
  end
  em:Destroy()
end
return { checked = #list, withOverlap = results, errors = errs }
