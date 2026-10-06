local HttpService = game:GetService("HttpService")
local enabled, count = HttpService.HttpEnabled, 0
count = count + 1
return enabled, count
