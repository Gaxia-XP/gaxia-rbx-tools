-- scene_health.luau — run with `script run` in EDIT mode (no Play needed: verified 2026-10-17, Studio 4f087c32).
-- Rendering, instance and memory health in one compact report (method from Roblox's rbx-scene-analysis
-- skill, rewritten for gaxia-rbx-tools). SceneAnalysisService answers in Edit; the triangle/draw-call numbers
-- are what the EDIT CAMERA sees, so SPOTS moves the Edit camera to player-eye views (ground + 5.5, 4
-- compass headings) and keeps the worst. Don't run while the owner is in Play or another agent edits.
-- Budgets (Roblox guidance): ~800k triangles and ~600 draw calls for 60 fps on most devices, Shadows pass
-- left out of both; one draw call costs about as much GPU as 20k triangles, so cut draw calls first.
-- Instances: ~0.5 KB each, ~10k/s replication → 50k+ instances ≈ 25 MB and a ~5 s join.
-- Unparented: < 5 light ones (BindableEvent, values, Animation) is normal; > 50, or Parts/MeshParts/Frames
-- piling up under one script, is a leak (Parent = nil instead of Destroy, captured Touched parts, caches).
-- The batch proxy counts instancing batches without any camera: each unique Material+MaterialVariant+MeshId
-- among visible MeshParts is its own batch; transparent non-Glass parts and Decals/Textures add draw calls.
local SPOTS = {}                        -- e.g. { Vector3.new(0, 0, 0), Vector3.new(260, 40, 0) } (ground points); empty = current camera only
local SETTLE = 0.75                     -- seconds after each camera move before measuring
local TOP = 8

local SA = game:GetService("SceneAnalysisService")
local cam = workspace.CurrentCamera

local function passes()
  local ok, r = pcall(SA.GetTriangleCompositionAsync, SA)
  if not ok then return nil, tostring(r) end
  local tri, dc, rows = 0, 0, {}
  for _, c in r.Children do
    local s = c.Sizes or {}
    if c.Name ~= "Shadows" then tri += s.Triangles or 0; dc += s.Drawcalls or 0 end
    table.insert(rows, string.format("%s %d dc / %d tri", c.Name, s.Drawcalls or 0, s.Triangles or 0))
  end
  return { triangles = tri, drawcalls = dc, passes = rows }
end

local function topChildren(node, n)
  local list = {}
  local function walk(x, depth)
    for _, c in x.Children or {} do
      if c.Children and #c.Children > 0 and depth < 2 then walk(c, depth + 1) else table.insert(list, c) end
    end
  end
  walk(node, 0)
  table.sort(list, function(a, b) return (a.Size or 0) > (b.Size or 0) end)
  local out = {}
  for i = 1, math.min(n, #list) do table.insert(out, string.format("%s %s", tostring(list[i].Name), tostring(list[i].Size))) end
  return out
end

local report = { render = {} }

-- 1. rendering from the camera (current view, then each spot x 4 headings)
local saved = cam.CFrame
local worst
local function measure(label)
  local r, err = passes()
  if not r then report.render.error = err; return end
  r.view = label
  if not worst or r.drawcalls > worst.drawcalls then worst = r end
end
measure("current camera")
for i, p in SPOTS do
  for h = 0, 3 do
    local eye = p + Vector3.new(0, 5.5, 0)
    local dir = CFrame.Angles(0, h * math.pi / 2, 0).LookVector
    cam.CFrame = CFrame.lookAt(eye, eye + dir)
    task.wait(SETTLE)
    measure(string.format("spot %d heading %d", i, h * 90))
  end
end
cam.CFrame = saved
report.render.worst = worst
if worst then
  report.render.verdict = string.format("%s: %d draw calls (budget ~600), %d triangles (budget ~800k), Shadows excluded",
    worst.view, worst.drawcalls, worst.triangles)
end

-- 2. batch proxy (camera-free)
local batches, transparent, decals, materials = {}, 0, 0, {}
for _, d in workspace:GetDescendants() do
  if d:IsA("MeshPart") and d.Transparency < 1 then
    local k = d.Material.Name .. "|" .. d.MaterialVariant .. "|" .. d.MeshId
    batches[k] = (batches[k] or 0) + 1
  end
  if d:IsA("BasePart") and d.Transparency < 1 then
    materials[d.Material.Name] = true
    if d.Transparency > 0 and d.Material ~= Enum.Material.Glass and not d:FindFirstChildWhichIsA("SurfaceAppearance") then transparent += 1 end
  elseif d:IsA("Decal") then -- Texture is a Decal subclass
    if d.Transparency < 1 then decals += 1 end
  end
end
local nb, single = 0, 0
for _, n in batches do nb += 1; if n == 1 then single += 1 end end
local nm = 0; for _ in materials do nm += 1 end
report.batches = { meshBatches = nb, singletons = single, transparentNonGlass = transparent, decalsAndTextures = decals, baseMaterials = nm }

-- 3. instances and memory
local function q(m) local ok, r = pcall(SA[m], SA); return ok and r or nil, (not ok) and tostring(r) or nil end
local comp = q("GetInstanceCompositionAsync")
if comp then
  local total = 0
  local function sum(x) if x.Children and #x.Children > 0 then for _, c in x.Children do sum(c) end else total += x.Size or 0 end end
  sum(comp)
  report.instances = { total = total, approxMB = math.floor(total * 0.5 / 1024 + 0.5), approxJoinSeconds = math.floor(total / 10000 * 10 + 0.5) / 10, top = topChildren(comp, TOP) }
end
local un = q("GetUnparentedInstancesAsync")
if un then report.unparented = { total = un.Size, top = topChildren(un, TOP) } end
local sm = q("GetScriptMemoryAsync")
if sm then report.scriptMemory = { totalBytes = sm.Size, top = topChildren(sm, TOP) } end
local am = q("GetAnimationMemoryAsync")
if am then report.animationMemory = { totalBytes = am.Size, top = topChildren(am, TOP) } end
local au = q("GetAudioMemoryAsync")
if au then report.audioMemory = { totalBytes = au.Size, top = topChildren(au, TOP) } end
return report
