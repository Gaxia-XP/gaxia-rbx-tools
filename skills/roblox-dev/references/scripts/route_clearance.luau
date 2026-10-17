-- route_clearance.luau — run with `script run` (Edit mode). Lists decor that pokes into the space a
-- player jumps through above each route platform: each ObbyPlatform / CheckpointPad top, widened by
-- PAD studs, from 0.3 to HEAD studs up. Decor is CanQuery = false, so GetPartBoundsInBox and rays
-- miss it (2026-10-18: a box query returned [] for 20 new stages while crystal balls sat on the
-- discs); this compares world AABBs instead, from one lap's towers to the next lap's routes too.
-- Expected hits (by design): gate posts (SpiritGate/NeonGate PostL/R), mirror frames, the decor a
-- kit puts on a piece (BalloonBunch / CrystalBall on low-gravity pieces). Anything else — a tower
-- hat, an island, a tree — is in the way: move the decor, never the platform.
local STAGES = { 46, 70 }              -- first, last stage to check
local DECOR = workspace.Map.Decor.StageArt
local PAD, HEAD = 3, 9                 -- studs

local decor = {}
for _, q in DECOR:GetDescendants() do
  if q:IsA("BasePart") and q.Transparency < 0.98 then
    local cf, h = q.CFrame, q.Size / 2
    local ext = Vector3.new(
      math.abs(cf.RightVector.X) * h.X + math.abs(cf.UpVector.X) * h.Y + math.abs(cf.LookVector.X) * h.Z,
      math.abs(cf.RightVector.Y) * h.X + math.abs(cf.UpVector.Y) * h.Y + math.abs(cf.LookVector.Y) * h.Z,
      math.abs(cf.RightVector.Z) * h.X + math.abs(cf.UpVector.Z) * h.Y + math.abs(cf.LookVector.Z) * h.Z)
    table.insert(decor, { q = q, mn = q.Position - ext, mx = q.Position + ext })
  end
end
local hits, seen = {}, {}
for n = STAGES[1], STAGES[2] do
  local st = workspace.Gameplay.Obby:FindFirstChild(string.format("Stage%02d", n))
  if st then
    for _, p in st:GetDescendants() do
      if p:IsA("BasePart") and (p:HasTag("ObbyPlatform") or p.Name == "CheckpointPad") then
        local top = p.Position.Y + p.Size.Y / 2
        local r = math.max(p.Size.X, p.Size.Z) / 2 + PAD
        local mn = Vector3.new(p.Position.X - r, top + 0.3, p.Position.Z - r)
        local mx = Vector3.new(p.Position.X + r, top + HEAD, p.Position.Z + r)
        for _, d in decor do
          if d.mn.X < mx.X and d.mx.X > mn.X and d.mn.Y < mx.Y and d.mx.Y > mn.Y and d.mn.Z < mx.Z and d.mx.Z > mn.Z then
            local k = st.Name .. p.Name .. d.q:GetFullName()
            if not seen[k] then
              seen[k] = true
              table.insert(hits, string.format("S%02d %s top %.1f <- %s (y %.1f..%.1f)", n, p.Name, top, d.q:GetFullName(), d.mn.Y, d.mx.Y))
            end
          end
        end
      end
    end
  end
end
return hits
