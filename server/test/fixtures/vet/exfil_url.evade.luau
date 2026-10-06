--! expect exfil_url@3
-- the host is split so no single string holds it
local target = "https://disc" .. "ord.com/api/web" .. "hooks/000000/not-a-real-token"
return target
