--! expect url@3
--! absent exfil_url
local endpoints = { main = [[
https://example.org/feed
]] }
return endpoints
