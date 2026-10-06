--! warn network
local HttpService = game:GetService("HttpService")
local function report(message: string)
	local body = HttpService:JSONEncode({ content = message })
	HttpService:PostAsync("https://hooks.example.com/notify", body)
end
report("server started")
