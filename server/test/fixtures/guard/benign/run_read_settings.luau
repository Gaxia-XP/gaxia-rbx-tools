--! mode run
-- a read-only probe of the security settings
local HttpService = game:GetService("HttpService")
local SSS = game:GetService("ServerScriptService")
local info = {}
local http, ls = HttpService.HttpEnabled, SSS.LoadStringEnabled
info.http = http
info.ls = ls
print(HttpService.HttpEnabled, SSS.LoadStringEnabled)
return info
