-- The admin-panel kit's rank guard (skills/admin-panel/kit) on a fake server: who may ban whom, above all when the
-- target is offline and only a group or the saved roles know their rank. run.mjs puts the kit's modules in KIT.
warn = function() end -- the kit warns when a place has no DataStores
local passed, failed = 0, 0
local function check(name, ok, detail)
    if ok then passed += 1 else failed += 1; print(`  FAIL {name}{if detail ~= nil then `: {detail}` else ""}`) end
end

local OWNER, ADMIN, MOD, MOD2, NOBODY = 1, 2, 3, 4, 5
local GROUP = 77

-- One server: `online` ids are here; ranks[id] is their rank in GROUP; saved[id] their saved role.
local function server(opts)
    local players, byId = {}, {}
    local calls = { banned = {}, kicked = {}, lookups = 0 }
    local function signal() return { Connect = function() end } end
    for _, id in opts.online do
        local who = if opts.names then opts.names[id] else nil
        local p = { UserId = id, Name = if who then who[1] else `User{id}`, DisplayName = if who then who[2] else `User{id}`, Parent = "Players" }
        function p.Kick() table.insert(calls.kicked, id) end
        function p.SetAttribute() end
        table.insert(players, p)
        byId[id] = p
    end
    local services = {
        Players = {
            GetPlayers = function() return players end,
            GetPlayerByUserId = function(_, id) return byId[id] end,
            GetUserIdFromNameAsync = function(_, name) return tonumber(string.match(name, "^User(%d+)$")) or error("no such user") end,
            BanAsync = function(_, config) table.insert(calls.banned, config.UserIds[1]) end,
            UnbanAsync = function() end,
            PlayerRemoving = signal(), PlayerAdded = signal(),
        },
        GroupService = {
            GetRolesInGroupAsync = function(_, id, group)
                calls.lookups += 1
                if opts.groupsDown or opts.oldEngine then error("HTTP 503") end
                local rank = if group == GROUP then opts.ranks[id] else nil
                return { IsMember = rank ~= nil, Roles = if rank then { { Id = 1, Name = "r", Rank = rank } } else {} }
            end,
            GetGroupsAsync = function(_, id)
                if opts.groupsDown then error("HTTP 503") end
                return if opts.ranks[id] then { { Id = 5, Rank = 255 }, { Id = GROUP, Rank = opts.ranks[id] } } else {}
            end,
        },
        DataStoreService = {
            GetDataStore = function()
                if opts.noStore then error("publish the place first") end
                return {
                    GetAsync = function(_, key)
                        if opts.storeDown then error("502") end
                        return opts.saved[tonumber(string.sub(key, 3))]
                    end,
                    SetAsync = function() end, RemoveAsync = function() end,
                }
            end,
        },
        RunService = { IsStudio = function() return opts.studio == true end },
        TextService = {}, ServerStorage = {},
        ReplicatedStorage = { FindFirstChild = function(_, name) return if name == opts.taken then { ClassName = "Folder" } else nil end },
    }
    local game = {
        CreatorType = if opts.userOwned then "User" else "Group", CreatorId = if opts.userOwned then OWNER else GROUP,
        GetService = function(_, name) return services[name] or error(`no service {name}`) end,
    }
    local kit = KIT(game)
    local Permissions, Registry, Settings = kit("Core.Permissions"), kit("Core.Registry"), kit("Settings")
    if opts.users then Settings.Roles[2].members.users = opts.users end
    if opts.adminRank then Settings.Roles[2].members.group = { id = GROUP, minRank = opts.adminRank } end
    kit("Commands.Moderation")
    -- a command that only names the second user, as morph does
    Registry.register({ name = "copylook", category = "moderation", desc = "", args = { { name = "player", type = "player" }, { name = "user", type = "user", target = false } }, run = function(_, _, user) return `look of {user.userId}` end })
    for _, p in players do
        if not (opts.loading and table.find(opts.loading, p.UserId)) then Permissions.load(p) end
    end
    return {
        kit = kit, calls = calls, Permissions = Permissions, player = byId,
        run = function(id, name, ...) return Registry.execute(byId[id], name, { ... }) end,
    }
end
local function with(extra)
    local opts = { online = { MOD }, ranks = { [OWNER] = 255 }, saved = { [ADMIN] = "Admin", [MOD] = "Moderator", [MOD2] = "Moderator" } }
    for k, v in extra or {} do opts[k] = v end
    return opts
end

-- a Moderator and people who are offline
local s = server(with())
check("the moderator's saved role loaded", s.Permissions.rankOf(s.player[MOD]) == 50, s.Permissions.rankOf(s.player[MOD]))
for name, id in { ["an offline saved Admin"] = ADMIN, ["the offline group owner"] = OWNER, ["an offline fellow Moderator"] = MOD2 } do
    for _, token in { `User{id}`, tostring(id) } do
        local ok, message = s.run(MOD, "ban", token, "0", "x")
        check(`{name} ({token}) can't be banned`, not ok and string.find(message, "same or a higher role", 1, true) ~= nil, message)
    end
end
check("nobody was banned so far", #s.calls.banned == 0)
local ok, message = s.run(MOD, "ban", `User{NOBODY}`, "7")
check("an offline normal user is banned", ok and s.calls.banned[1] == NOBODY, message)
check("unban needs no rank check", (s.run(MOD, "unban", `User{ADMIN}`)))

-- a higher rank may
s = server(with({ online = { OWNER } }))
check("the owner bans an offline Admin", (s.run(OWNER, "ban", tostring(ADMIN), "0")) and s.calls.banned[1] == ADMIN)

-- a user listed in Settings, and a game a user owns
s = server(with({ users = { NOBODY } }))
check("an offline user listed as Admin in Settings can't be banned", not (s.run(MOD, "ban", tostring(NOBODY), "0")))
s = server(with({ userOwned = true, ranks = {} }))
check("the offline creator can't be banned", not (s.run(MOD, "ban", tostring(OWNER), "0")))

-- what can't be read is refused, never guessed
for _, outage in { "storeDown", "groupsDown" } do
    local opts = with()
    s = server(opts)
    opts[outage] = true -- after the moderator's own role loaded
    check(`{outage}: the rank is unknown`, s.Permissions.rankOfUser(NOBODY) == nil)
    ok, message = s.run(MOD, "ban", tostring(NOBODY), "0")
    check(`{outage}: a ban does nothing and says so`, not ok and string.find(message, "Couldn't check", 1, true) ~= nil and #s.calls.banned == 0, message)
end

-- an older engine, a place without DataStores, someone still loading
s = server(with({ oldEngine = true }))
check("GetGroupsAsync stands in for GetRolesInGroupAsync", s.Permissions.rankOfUser(OWNER) == 100 and s.Permissions.rankOfUser(NOBODY) == 0)
s = server(with({ noStore = true, users = { MOD } }))
check("a place without DataStores has no saved roles", s.Permissions.rankOfUser(ADMIN) == 0)
s = server(with({ online = { ADMIN, MOD }, loading = { ADMIN } }))
check("an Admin who is here but still loading can't be banned", not (s.run(MOD, "ban", `User{ADMIN}`, "0")) and #s.calls.banned == 0)

for _, name in { "kick", "freeze", "warn" } do
    ok, message = s.run(MOD, name, `User{ADMIN}`, "1")
    check(`{name} waits until an Admin's role is known`, not ok and string.find(message, "still joining", 1, true) ~= nil, message)
end
check("nobody was kicked", #s.calls.kicked == 0)

-- an outage while they joined: no confident "normal player" later
for _, outage in { "storeDown", "groupsDown" } do
    local opts = with({ online = { MOD }, users = { MOD } })
    local target = if outage == "storeDown" then ADMIN else OWNER
    table.insert(opts.online, target)
    opts[outage] = true
    s = server(opts)
    opts[outage] = false
    check(`{outage} at the join, back now: they can't be banned`, not (s.run(MOD, "ban", tostring(target), "0")) and #s.calls.banned == 0)
end
s = server(with({ online = { MOD, NOBODY }, users = { MOD }, storeDown = true }))
check("an outage doesn't stop a kick", (s.run(MOD, "kick", `User{NOBODY}`)) and s.calls.kicked[1] == NOBODY)

-- a group rule in Settings, for someone offline: at the least rank, below it, and unreadable
s = server(with({ adminRank = 200, ranks = { [NOBODY] = 200, [6] = 199 } }))
check("the least rank of a group rule counts", s.Permissions.rankOfUser(NOBODY) == 80 and s.Permissions.rankOfUser(6) == 0)
local down = with({ userOwned = true, adminRank = 200, ranks = {} })
s = server(down)
down.groupsDown = true
check("a group rule that can't be read leaves the rank unknown", s.Permissions.rankOfUser(NOBODY) == nil)

-- yourself, and a user a command only names
s = server(with({ userOwned = true, ranks = {}, online = { OWNER } }))
check("the creator can't ban themself", not (s.run(OWNER, "ban", "me", "0")) and not (s.run(OWNER, "ban", tostring(OWNER), "0")) and #s.calls.banned == 0)
s = server(with({ online = { MOD, NOBODY } }))
ok, message = s.run(MOD, "copylook", `User{NOBODY}`, `User{OWNER}`)
check("target = false may name a higher role", ok and message == `look of {OWNER}`, message)
check("the player beside it stays guarded", not (server(with({ online = { MOD, ADMIN } })).run(MOD, "copylook", `User{ADMIN}`, `User{NOBODY}`)))

-- the one who is banned is the one who was named
local names = { [12] = { "Bobby", "User5" }, [13] = { "12345", "Digits" }, [14] = { "0xbeef", "Hex" } }
s = server(with({ online = { MOD, 12, 13, 14 }, names = names }))
for token, id in { Bobby = 12, ["12345"] = 13, ["0xbeef"] = 14, ["999"] = 999, User6 = 6 } do
    s.calls.banned = {}
    ok, message = s.run(MOD, "ban", token, "0")
    check(`ban {token} bans {id}`, ok and s.calls.banned[1] == id, `{message}, banned {s.calls.banned[1]}`)
end
s.calls.banned = {}
for _, token in { "Bob", "User5", "0x5", "1e1", "0", "99999999999999999999", "-5" } do
    ok, message = s.run(MOD, "ban", token, "0")
    check(`ban {token} is refused`, not ok and #s.calls.banned == 0, message)
end
ok, message = s.run(MOD, "kick", "Bob")
check("part of a name is fine for someone who is here", ok and s.calls.kicked[1] == 12, message)

-- people who are here cost no lookup; the Studio rule is only about them
s = server(with({ online = { ADMIN, MOD } }))
local before = s.calls.lookups
check("an online Admin can't be banned", not (s.run(MOD, "ban", `User{ADMIN}`, "0")) and s.calls.lookups == before)
s = server(with({ studio = true }))
check("in Studio an offline user is not Owner", s.Permissions.rankOf(s.player[MOD]) == 100 and s.Permissions.rankOfUser(NOBODY) == 0)

-- the Loader stops when its folder name is taken
s = server(with({ taken = "AdminPanel" }))
ok, message = pcall(s.kit, "Loader")
check("a taken ReplicatedStorage.AdminPanel stops the Loader with a reason", not ok and string.find(tostring(message), "already has a Folder called", 1, true) ~= nil, message)

print(`{passed} passed, {failed} failed`)
if failed > 0 then error("admin-panel tests failed") end
