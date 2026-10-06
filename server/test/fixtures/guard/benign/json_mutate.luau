-- a computed key on decoded JSON, not on HttpService
local HttpService = game:GetService("HttpService")
local function setFlag(body: string, key: string): string
	local data = HttpService:JSONDecode(body)
	data[key] = true
	return HttpService:JSONEncode(data)
end
return setFlag
