--! clean
-- A session lock in the style of profile libraries: UpdateAsync stamps the
-- server's JobId and a time, and a stale lock is stolen after a timeout.
local DataStoreService = game:GetService("DataStoreService")
local HttpService = game:GetService("HttpService")

local SESSION_TIMEOUT = 1800
local store = DataStoreService:GetDataStore("Profiles")
local session = { game.PlaceId, game.JobId }

local Lock = {}

function Lock.acquire(key)
	local acquired = nil
	store:UpdateAsync(key, function(data)
		data = data or { Data = {}, MetaData = {} }
		local active = data.MetaData.ActiveSession
		local stamp = data.MetaData.LastUpdate or 0
		if active == nil or os.time() - stamp > SESSION_TIMEOUT then
			data.MetaData.ActiveSession = session
			data.MetaData.LastUpdate = os.time()
			data.MetaData.SessionGuid = HttpService:GenerateGUID(false)
			acquired = data
			return data
		end
		return nil
	end)
	return acquired
end

function Lock.release(key)
	store:UpdateAsync(key, function(data)
		if data and data.MetaData.ActiveSession and data.MetaData.ActiveSession[2] == game.JobId then
			data.MetaData.ActiveSession = nil
			return data
		end
		return nil
	end)
end

return Lock
