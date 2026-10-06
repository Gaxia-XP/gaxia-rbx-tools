--! expect http_service@2 http_service@3
local HttpService = game:GetService("HttpService")
print(HttpService:GenerateGUID(false))
