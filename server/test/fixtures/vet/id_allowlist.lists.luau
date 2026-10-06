--! expect id_allowlist@4 id_allowlist@5 id_allowlist@6 id_allowlist@7 id_allowlist@8
-- Account lists under a people word (ids or names) or a list word (user-id-sized
-- numbers only).
local WHITELIST = { 123456789, 234567890 }
local allowedIDs = { [345678901] = true }
local Usernames = { "CoolBuilder99", "AnotherMaker" }
local AdminWL = { ["SomeOwner"] = true }
local bannedUsers = { "SomeGriefer" }
local VIPs = { 1234 }
return { WHITELIST, allowedIDs, Usernames, AdminWL, bannedUsers, VIPs }
