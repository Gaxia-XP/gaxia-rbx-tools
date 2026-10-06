--! expect exfil_url@3
--! absent url
local HOOK = "https://discord.com/api/webhooks/000000/not-a-real-token"
return HOOK
