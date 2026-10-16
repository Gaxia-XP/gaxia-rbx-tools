-- ac_zone_probe.luau — run with `script run` (Edit mode). Builds the anti-cheat World the way the
-- server will on the next Play and prints, per stage: Required count, exitNeed (Required platforms
-- the checkpoint needs), entrySkip and per-ordinal skipAllow. Set STAGE to also list that stage's
-- platforms (index, ordinal, required, top, footprint) to explain a PlatformSkip/CheckpointSkip.
-- It requires a CLONE of ZoneData, because `require` caches: an edited module would otherwise
-- return its old code for the rest of the Studio session.
local STAGE = nil                      -- e.g. 10

local src = game.ServerScriptService.AntiCheat.ZoneData
local m = src:Clone()
m.Name = "ZoneData_probe"; m.Parent = src.Parent
local ok, ZoneData = pcall(require, m)
m:Destroy()
if not ok then return { error = tostring(ZoneData) } end
local world = ZoneData.build()
local rows = {}
for _, s in world.stageList do
  local skips = {}
  for _, r in s.required do if r.skipAllow > 0 then table.insert(skips, r.ordinal .. ":" .. r.skipAllow) end end
  table.insert(rows, string.format("S%02d n=%d exitNeed=%d entrySkip=%d skip[%s]", s.id, #s.required, s.exitNeed, s.entrySkip, table.concat(skips, ",")))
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
return { stages = rows, detail = detail }
