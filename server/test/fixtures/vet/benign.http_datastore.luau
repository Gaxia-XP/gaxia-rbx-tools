--! clean
--! absent http_request
-- HttpService for JSON next to a DataStore read: the GetAsync is the DataStore's.
local HttpService = game:GetService("HttpService")
local store = game:GetService("DataStoreService"):GetDataStore("Config")
local saved = store:GetAsync("config")
return saved and HttpService:JSONDecode(saved)
