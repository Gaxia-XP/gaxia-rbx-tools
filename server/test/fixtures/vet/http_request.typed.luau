--! expect http_request@4
-- A typed HttpService local is still HttpService.
local Http: HttpService = game:GetService("HttpService")
local body = Http:GetAsync("https://example.com/feed")
print(body)
