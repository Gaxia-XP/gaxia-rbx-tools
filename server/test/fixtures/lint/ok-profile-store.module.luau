-- A ProfileStore-style session library, written for these tests: one server at a time
-- holds a player's data (a session lock written through UpdateAsync), and it saves itself.
local DataStoreService = game:GetService("DataStoreService")

local ProfileLite = {}

local LOCK_TIMEOUT = 1800
local RETRIES = 3

local store = DataStoreService:GetDataStore("PlayerData_v1")

local Profile = {}
Profile.__index = Profile

-- UpdateAsync with retries: the transform's result, or nil after the last failure.
local function update(key, transform)
	for attempt = 1, RETRIES do
		local ok, result = pcall(function()
			return store:UpdateAsync(key, transform)
		end)
		if ok then
			return result
		end
		task.wait(attempt)
	end
	return nil
end

function ProfileLite.StartSessionAsync(key, template)
	local record = update(key, function(old)
		local data = old or { Data = table.clone(template) }
		if data.SessionLock and data.SessionLock ~= game.JobId and os.time() - data.LockTime < LOCK_TIMEOUT then
			return nil
		end
		data.SessionLock = game.JobId
		data.LockTime = os.time()
		return data
	end)
	if not record or record.SessionLock ~= game.JobId then
		return nil
	end
	return setmetatable({ Key = key, Data = record.Data, Active = true }, Profile)
end

function Profile:Save()
	if not self.Active then
		return
	end
	local data = self.Data
	update(self.Key, function(old)
		if not old or old.SessionLock ~= game.JobId then
			return nil
		end
		old.Data = data
		old.LockTime = os.time()
		return old
	end)
end

function Profile:EndSession()
	if not self.Active then
		return
	end
	self:Save()
	self.Active = false
	update(self.Key, function(old)
		if old and old.SessionLock == game.JobId then
			old.SessionLock = nil
		end
		return old
	end)
end

return ProfileLite
