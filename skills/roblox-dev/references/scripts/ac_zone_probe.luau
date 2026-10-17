-- ac_zone_probe.luau — run with `script run` (Edit mode). Builds the anti-cheat World the way the
-- server will on the next Play and prints, per stage: Required count, exitNeed (Required platforms
-- the checkpoint needs), entrySkip and per-ordinal skipAllow. Set STAGE to also list that stage's
-- platforms (index, ordinal, required, top, footprint) to explain a PlatformSkip/CheckpointSkip.
-- `unseen` lists every static platform that standingOn misses with an HRP 3 studs over its world
-- top centre: a Required one there turns a normal climb into a PlatformSkip (2026-10-17: Stage15's
-- Cylinder discs lie with X up, and a local-Y "top" never saw anyone on them). Must be empty.
-- It requires a CLONE of ZoneData, because `require` caches: an edited module would otherwise
-- return its old code for the rest of the Studio session. Point SOURCE at an archived copy to
-- compare the old code.
local STAGE = nil                      -- e.g. 10
local SOURCE = game.ServerScriptService.AntiCheat.ZoneData

local m = SOURCE:Clone()
m.Name = "ZoneData_probe"; m.Parent = game.ServerScriptService.AntiCheat
local ok, ZoneData = pcall(require, m)
m:Destroy()
if not ok then return { error = tostring(ZoneData) } end
local world = ZoneData.build()
local rows, unseen = {}, {}
for _, s in world.stageList do
  local skips = {}
  for _, r in s.required do if r.skipAllow > 0 then table.insert(skips, r.ordinal .. ":" .. r.skipAllow) end end
  table.insert(rows, string.format("S%02d n=%d exitNeed=%d entrySkip=%d skip[%s]", s.id, #s.required, s.exitNeed, s.entrySkip, table.concat(skips, ",")))
  for _, p in s.platforms do
    if not p.moving then
      local c = p.part.Position
      local hit = ZoneData.standingOn(s, Vector3.new(c.X, c.Y + p.aabbHalf.Y + 3, c.Z))
      if hit == nil then
        table.insert(unseen, string.format("S%02d %s req=%s up=%s", s.id, p.part.Name, tostring(p.required), tostring(p.part.CFrame.UpVector)))
      end
    end
  end
end
local detail = {}
local s = STAGE and world.stages[STAGE]
if s then
  if s.checkpoint then table.insert(detail, "checkpoint " .. tostring(s.checkpoint.Position) .. " size " .. tostring(s.checkpoint.Size)) end
  for _, p in s.platforms do
    table.insert(detail, string.format("idx%d ord%d req=%s %s pos(%.1f,%.1f,%.1f) top%.1f half(%.1f,%.1f) skip%d",
      p.index, p.ordinal, tostring(p.required), p.part.Name, p.cf.Position.X, p.cf.Position.Y, p.cf.Position.Z,
      p.cf.Position.Y + p.aabbHalf.Y, p.aabbHalf.X, p.aabbHalf.Z, p.skipAllow))
  end
end
return { stages = rows, unseen = unseen, detail = detail }
