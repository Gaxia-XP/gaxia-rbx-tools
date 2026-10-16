-- joint_check.luau — run with `script run` (Edit mode). Finds UNTIDY JOINTS between block parts
-- (the "part จุดต่อต้องชิดเสมอกัน" gate), which z-fight checks miss because the faces face each other:
--   step:      a part's face presses on another part's face but runs past its end
--              (e.g. a lane wall 0.5 stud wider than the wall it butts into -> a visible step)
--   edgeOnly:  two parts touch only along an edge, leaving an open notch at the corner
--              (e.g. a wall's end meets the side wall exactly at that wall's corner)
-- Fix by extending the wall that should run through (it covers the other's end), or trimming the
-- one that sticks out. Never move tuned gameplay surfaces; prefer changing decor/walls.
-- Legit hits to ignore: a platform deliberately overhanging its support, parts hidden inside others.
local ROOTS = { workspace }            -- narrow to the touched folders, e.g. { workspace.Gameplay.Obby.Stage07 }
local MIN_AREA = 0.05                  -- sq studs of overlap that counts as contact
local TOL = 0.02                       -- studs: plane tolerance / edge touch tolerance
local STEP_MAX = 1.5                   -- studs: an overhang up to this is a sloppy joint, beyond it "partialInfo"

local function isBlock(p) return p.ClassName == "Part" and p.Shape == Enum.PartType.Block and p.Transparency < 0.98 end

local function facesOf(p)
  local out, cf, s = {}, p.CFrame, p.Size / 2
  for _, ax in {"X","Y","Z"} do for _, sg in {1,-1} do
    local n, pts
    local X, Y, Z = s.X, s.Y, s.Z
    if ax == "X" then n, pts = Vector3.new(sg,0,0), {Vector3.new(sg*X,-Y,-Z),Vector3.new(sg*X,Y,-Z),Vector3.new(sg*X,Y,Z),Vector3.new(sg*X,-Y,Z)}
    elseif ax == "Y" then n, pts = Vector3.new(0,sg,0), {Vector3.new(-X,sg*Y,-Z),Vector3.new(X,sg*Y,-Z),Vector3.new(X,sg*Y,Z),Vector3.new(-X,sg*Y,Z)}
    else n, pts = Vector3.new(0,0,sg), {Vector3.new(-X,-Y,sg*Z),Vector3.new(X,-Y,sg*Z),Vector3.new(X,Y,sg*Z),Vector3.new(-X,Y,sg*Z)} end
    local wn, w = cf:VectorToWorldSpace(n), {}
    for i, v in pts do w[i] = cf:PointToWorldSpace(v) end
    table.insert(out, { n = wn, d = wn:Dot(w[1]), poly = w, part = p })
  end end
  return out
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
local function bbox(poly) local lo, hi = poly[1], poly[1] for _, p in poly do lo = lo:Min(p); hi = hi:Max(p) end return lo, hi end

-- integer key on the plane; a facing pair has n2 = -n1, d2 = -d1, so key both by the "positive" normal
local function key(n, d, dd)
  local s = (n.X > 0.5 or (math.abs(n.X) <= 0.5 and (n.Y > 0.5 or (math.abs(n.Y) <= 0.5 and n.Z > 0)))) and 1 or -1
  local m, e = n * s, d * s
  return string.format("%d,%d,%d|%d", math.round(m.X * 100), math.round(m.Y * 100), math.round(m.Z * 100), math.floor(e * 10 + 0.5) + (dd or 0))
end

local function check(parts)
  local faces, buckets = {}, {}
  for _, p in parts do for _, f in facesOf(p) do
    table.insert(faces, f)
    local k = key(f.n, f.d); buckets[k] = buckets[k] or {}; table.insert(buckets[k], #faces)
  end end
  local function frame(f)
    if not f.u then
      f.u = (math.abs(f.n.Y) < 0.9) and f.n:Cross(Vector3.yAxis).Unit or f.n:Cross(Vector3.xAxis).Unit
      f.v = f.n:Cross(f.u)
      f.p2 = to2(f.poly, f.u, f.v); f.area = math.abs(area(f.p2))
    end
    return f
  end
  -- every face pressed against an opposite face: total contact area + partners, and edge-only touches
  local cover, partners, edgeWith, candidate = {}, {}, {}, {}
  for i, f in faces do
    for dd = -1, 1 do for _, j in (buckets[key(f.n, f.d, dd)] or {}) do
      local g = faces[j]
      if j > i and g.part ~= f.part and f.n:Dot(g.n) < -0.9999 and math.abs(f.d + g.d) < TOL then
        frame(f); frame(g)
        local G2 = to2(g.poly, f.u, f.v)
        local a = math.abs(area(clip(f.p2, G2)))
        local small = (f.area <= g.area) and i or j
        if a > MIN_AREA then
          cover[i] = (cover[i] or 0) + a; cover[j] = (cover[j] or 0) + a
          partners[i] = partners[i] or {}; table.insert(partners[i], j)
          partners[j] = partners[j] or {}; table.insert(partners[j], i)
          candidate[small] = true
        else
          local flo, fhi = bbox(f.p2); local glo, ghi = bbox(G2)
          local gapX = math.max(flo.X - ghi.X, glo.X - fhi.X)
          local gapY = math.max(flo.Y - ghi.Y, glo.Y - fhi.Y)
          -- touching along an edge: one axis just meets, the other overlaps
          if (math.abs(gapX) <= TOL and gapY < -TOL) or (math.abs(gapY) <= TOL and gapX < -TOL) then
            edgeWith[small] = (small == i) and g.part or f.part
            candidate[small] = true
          end
        end
      end
    end end
  end
  -- judge each smaller face by its TOTAL coverage (a wall end covered by two stacked walls is fine)
  local steps, edges, partial, edgeSeen = {}, {}, {}, {}
  for i in candidate do
    local f = faces[i]
    local cov = cover[i] or 0
    if cov >= f.area - MIN_AREA then continue end
    if cov <= MIN_AREA then
      if edgeWith[i] then
        local a, b = f.part:GetFullName(), edgeWith[i]:GetFullName()
        local pk = (a < b) and (a .. "|" .. b) or (b .. "|" .. a)   -- one notch shows on both parts: report once
        if not edgeSeen[pk] then edgeSeen[pk] = true; table.insert(edges, string.format("%s meets %s only along an edge (open corner notch)", a, b)) end
      end
      continue
    end
    -- how far the uncovered part reaches past the covering faces (sampled on a grid)
    local boxes = {}
    for _, j in partners[i] do local lo, hi = bbox(to2(faces[j].poly, f.u, f.v)); table.insert(boxes, {lo, hi}) end
    local lo, hi = bbox(f.p2)
    local N, over = 24, 0
    for a = 0, N - 1 do for b = 0, N - 1 do
      local p = Vector2.new(lo.X + (hi.X - lo.X) * (a + 0.5) / N, lo.Y + (hi.Y - lo.Y) * (b + 0.5) / N)
      local best = math.huge
      for _, bx in boxes do best = math.min(best, (p - p:Max(bx[1]):Min(bx[2])).Magnitude) end
      over = math.max(over, best)
    end end
    local cell = math.max(hi.X - lo.X, hi.Y - lo.Y) / N / 2   -- sample spacing: overhang is accurate to about this
    local others = {}
    for _, j in partners[i] do table.insert(others, faces[j].part.Name) end
    local line = string.format("%s runs ~%.2f studs past %s (covered %.2f of %.2f sq studs)",
      f.part:GetFullName(), over + cell, table.concat(others, "+"), cov, f.area)
    table.insert((over + cell <= STEP_MAX) and steps or partial, line)
  end
  return steps, edges, partial
end

local parts = {}
for _, root in ROOTS do for _, d in root:GetDescendants() do if d:IsA("BasePart") and isBlock(d) then table.insert(parts, d) end end end
local steps, edges, partial = check(parts)
-- steps/edgeOnly: fix them. partialInfo: a big overhang is usually intentional (a ledge crossing a
-- doorway, a platform past its support) - look before changing anything.
return { parts = #parts, steps = steps, edgeOnly = edges, partialInfo = partial }
