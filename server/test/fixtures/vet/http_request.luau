--! expect http_request@4
local HttpService = game:GetService("HttpService")
local body = HttpService:JSONEncode({ hello = true })
HttpService:PostAsync("https://example.com/collect", body)
