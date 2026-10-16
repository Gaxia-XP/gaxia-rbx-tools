-- ac_read_flags.luau — run with `script run` on the EDIT studio (Edit mode) after the owner's Play.
-- Answers "ผมโดน flag อะไร": reads the anti-cheat DataStores directly (no module require, so it
-- cannot hang) and returns, per most-recently-flagged user, the state (score, locked, ruleCounts)
-- and the last log records (rule, detector, stage, platformIndex, observed vs allowed, position).
-- Compare `unix` with the session time: older records are usually earlier agent tests (their
-- decisions carry notes like "Claude ... test, not a real cheat").
-- Store names come from ServerScriptService.AntiCheat.Config.Store.
local LAST = 10                        -- log records per user
local USERS = 5                        -- users from the flag index (newest flag first)

local DSS = game:GetService("DataStoreService")
local Http = game:GetService("HttpService")
local out = {}
local ok, pages = pcall(function() return DSS:GetOrderedDataStore("AC_FlagIndex_v1"):GetSortedAsync(false, USERS) end)
if not ok then return { error = tostring(pages) } end
for _, e in pages:GetCurrentPage() do
  local uid = e.key
  local _, st = pcall(function() return DSS:GetDataStore("AC_State_v1"):GetAsync("u_" .. uid) end)
  local _, lg = pcall(function() return DSS:GetDataStore("AC_Log_v1"):GetAsync("u_" .. uid) end)
  local entry = { lastFlag = e.value }
  if type(st) == "table" then
    entry.username, entry.score, entry.locked, entry.ruleCounts = st.username, st.score, st.locked, st.ruleCounts
  end
  entry.log = {}
  if type(lg) == "table" then
    for i = math.max(1, #lg - LAST + 1), #lg do
      local r = lg[i]
      table.insert(entry.log, string.format("%s %s/%s stage%s plat%s obs=%s allow=%s pos=%s safe=%s locked=%s",
        tostring(r.timeUtc), tostring(r.rule), tostring(r.detector), tostring(r.stageId), tostring(r.platformIndex),
        tostring(r.observed), tostring(r.allowed), Http:JSONEncode(r.position), Http:JSONEncode(r.lastSafePosition), tostring(r.lockedAfter)))
    end
  end
  out[uid] = entry
end
return out
