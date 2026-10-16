-- mesh_recess_runop.luau — the `code` of a `mesh edit` run op (NOT script run): it sees `mesh`.
-- Usage: JSON-encode the file as ops, e.g.
--   py -c "import json;print(json.dumps([{'op':'run','code':open('mesh_recess_runop.luau',encoding='utf-8').read()}]))"
-- then `mesh edit path=<part> ops=<that JSON>`. Re-check with mesh_overlap_check.luau; repeat at most
-- once (a second pass catches chains), then `mesh publish` and apply_mesh_copies.luau.
-- Triangle-accurate detection; recess the face of the smaller piece (crack-free:
-- moves that piece's vertices at the face's corner positions, dragging its neighbours along).
-- Same-piece overlaps detach the face (own vertex copies) before moving it.
local P, F = mesh.P, mesh.F
local EPS = 0.03
local nP = #P
local parent = table.create(nP)
for i = 1, nP do parent[i] = i end
local function find(x) while parent[x] ~= x do parent[x] = parent[parent[x]]; x = parent[x] end return x end
for _, f in F do for k = 2, #f do local a, b = find(f[1]), find(f[k]); if a ~= b then parent[a] = b end end end
local pieceSize = {}
for i = 1, nP do local r = find(i); pieceSize[r] = (pieceSize[r] or 0) + 1 end
local tris = {}
for fi, f in F do for k = 2, #f - 1 do table.insert(tris, {fi = fi, a = P[f[1]], b = P[f[k]], c = P[f[k + 1]]}) end end
local buckets = {}
for i, t in tris do
  local cr = (t.b - t.a):Cross(t.c - t.a)
  if cr.Magnitude > 1e-6 then
    t.n = cr.Unit; t.d = t.n:Dot(t.a); t.ar = cr.Magnitude / 2
    t.nk = string.format("%d,%d,%d", math.round(t.n.X * 100), math.round(t.n.Y * 100), math.round(t.n.Z * 100))
    t.dk = math.floor(t.d * 200 + 0.5)
    local k = t.nk .. "|" .. t.dk
    buckets[k] = buckets[k] or {}; table.insert(buckets[k], i)
  end
end
local function area(poly) local a = 0 for i = 1, #poly do local p1, p2 = poly[i], poly[i % #poly + 1]; a += p1.X * p2.Y - p2.X * p1.Y end return a / 2 end
local function clip(sub, cl)
  if area(cl) < 0 then cl = {cl[1], cl[3], cl[2]} end
  local out = sub
  for i = 1, 3 do
    local a, b = cl[i], cl[i % 3 + 1]
    local inp = out; out = {}
    if #inp == 0 then return 0 end
    local function s(p) return (b.X - a.X) * (p.Y - a.Y) - (b.Y - a.Y) * (p.X - a.X) end
    for j = 1, #inp do
      local p, q = inp[j], inp[j % #inp + 1]
      local sp, sq = s(p), s(q)
      if sq >= -1e-7 then
        if sp < -1e-7 then table.insert(out, p + (q - p) * (sp / (sp - sq))) end
        table.insert(out, q)
      elseif sp >= -1e-7 then table.insert(out, p + (q - p) * (sp / (sp - sq))) end
    end
  end
  return math.abs(area(out))
end
local recessCross, recessSame, normalOf = {}, {}, {}
local nCross, nSame = 0, 0
for i1, t1 in tris do
  if t1.n then
    local u = (math.abs(t1.n.Y) < 0.9) and t1.n:Cross(Vector3.yAxis).Unit or t1.n:Cross(Vector3.xAxis).Unit
    local v = t1.n:Cross(u)
    local A = {Vector2.new(t1.a:Dot(u), t1.a:Dot(v)), Vector2.new(t1.b:Dot(u), t1.b:Dot(v)), Vector2.new(t1.c:Dot(u), t1.c:Dot(v))}
    for dd = -1, 1 do for _, i2 in (buckets[t1.nk .. "|" .. (t1.dk + dd)] or {}) do
      local t2 = tris[i2]
      if i2 > i1 and t2.fi ~= t1.fi and t1.n:Dot(t2.n) > 0.9999 and math.abs(t1.d - t2.d) < 0.003 then
        local B = {Vector2.new(t2.a:Dot(u), t2.a:Dot(v)), Vector2.new(t2.b:Dot(u), t2.b:Dot(v)), Vector2.new(t2.c:Dot(u), t2.c:Dot(v))}
        if clip(A, B) > 1e-3 then
          local r1, r2 = find(F[t1.fi][1]), find(F[t2.fi][1])
          if r1 ~= r2 then
            nCross += 1
            local pick = (pieceSize[r1] < pieceSize[r2] or (pieceSize[r1] == pieceSize[r2] and r1 < r2)) and t1 or t2
            recessCross[pick.fi] = true; normalOf[pick.fi] = pick.n
          else
            nSame += 1
            local pick = (t1.ar <= t2.ar) and t1 or t2
            recessSame[pick.fi] = true; normalOf[pick.fi] = pick.n
          end
        end
      end
    end end
  end
end
local posKey = {}
for i = 1, nP do
  local p = P[i]
  local k = find(i) .. string.format("|%.3f,%.3f,%.3f", p.X, p.Y, p.Z)
  posKey[k] = posKey[k] or {}; table.insert(posKey[k], i)
end
local disp = {}
for fi in recessCross do
  local n = normalOf[fi]
  for _, vi in F[fi] do
    local p = P[vi]
    for _, w in posKey[find(vi) .. string.format("|%.3f,%.3f,%.3f", p.X, p.Y, p.Z)] do
      disp[w] = disp[w] or {}
      disp[w][string.format("%.2f,%.2f,%.2f", n.X, n.Y, n.Z)] = n
    end
  end
end
for w, ns in disp do local s = Vector3.zero for _, n in ns do s += n end P[w] = P[w] - s * EPS end
local nDet = 0
for fi in recessSame do
  if not recessCross[fi] then
    nDet += 1
    local n = normalOf[fi]
    local f = F[fi]
    for k, vi in f do table.insert(P, P[vi] - n * EPS); f[k] = #P end
  end
end
print(string.format("crossPairs=%d samePairs=%d recessedCross=%d detachedSame=%d", nCross, nSame, (function() local c = 0 for _ in recessCross do c += 1 end return c end)(), nDet))
