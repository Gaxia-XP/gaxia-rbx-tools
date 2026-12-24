-- script lint's feed (gameplay-01): asset_collect with scripts_only on the
-- fake tree in lintfeed.mocks.luau. Every script and remote under the roots
-- comes back once, with where it runs; nothing else does; roots, paging and
-- the cursor check work as in a collect.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end

local legacy, client, server = Enum.RunContext.Legacy, Enum.RunContext.Client, Enum.RunContext.Server
local function script(class: string, name: string, parent: any, props: { [string]: any }?): any
    local p = props or {}
    p.Source = p.Source or `-- {name}`
    if class ~= "ModuleScript" and p.Enabled == nil then
        p.Enabled = true
    end
    if class == "Script" and p.RunContext == nil then
        p.RunContext = legacy
    end
    return new(class, name, parent, p)
end

local workspace = new("Workspace", "Workspace", game)
local rs = new("ReplicatedStorage", "ReplicatedStorage", game)
local sss = new("ServerScriptService", "ServerScriptService", game)
local ss = new("ServerStorage", "ServerStorage", game)
local sp = new("StarterPlayer", "StarterPlayer", game)
local players = new("Players", "Players", game)
new("Lighting", "Lighting", game)

new("Part", "Floor", workspace)
script("Script", "Spawner", workspace)
script("LocalScript", "Loose", workspace)
local tool = new("Tool", "Sword", workspace)
script("LocalScript", "SwordClient", tool)
script("Script", "SwordServer", tool)

local remotes = new("Folder", "Remotes", rs)
new("RemoteEvent", "Buy", remotes)
new("UnreliableRemoteEvent", "Move", remotes)
new("RemoteFunction", "GetData", remotes)
new("BindableEvent", "Local", remotes)
script("ModuleScript", "Util", rs)
script("LocalScript", "Stray", rs)
script("Script", "Shared", rs, { RunContext = client })

local main = script("Script", "Main", sss, { Source = "print('main')\nreturn 1" })
rawget(main, "_attrs").MCP_ScriptId = 7
script("Script", "Dup", sss)
script("Script", "Dup", sss)
script("Script", "Off", sss, { Enabled = false })
script("Script", "ClientInSSS", sss, { RunContext = client })
script("Script", "ForcedServer", rs, { RunContext = server })
local locked = script("Script", "Locked", sss)
rawset(locked, "_unreadable", true)
script("Script", "Template", ss)

local sps = new("StarterPlayerScripts", "StarterPlayerScripts", sp)
script("LocalScript", "Hud", sps)
script("Script", "OldServer", sps)
script("LocalScript", "InPlayers", players) -- Players isn't a root

-- the default roots
local r = handlers.asset_collect({ scripts_only = true })
check("scripts_only answers as the feed", r.ok == true and r.scripts_only == true and r.cursor == nil and r.missing == nil, r.error)
local byPath: { [string]: { any } } = {}
for _, n in r.nodes do
    byPath[n.path] = byPath[n.path] or {}
    table.insert(byPath[n.path], n)
end
local function one(path: string): any
    local list = byPath[path]
    return if list and #list == 1 then list[1] else nil
end
local expected = {
    ["Workspace.Spawner"] = "server", ["Workspace.Loose"] = "inert", ["Workspace.Sword.SwordClient"] = "client", ["Workspace.Sword.SwordServer"] = "server",
    ["ReplicatedStorage.Util"] = "module", ["ReplicatedStorage.Stray"] = "inert", ["ReplicatedStorage.Shared"] = "client", ["ReplicatedStorage.ForcedServer"] = "server",
    ["ServerScriptService.Main"] = "server", ["ServerScriptService.Off"] = "inert", ["ServerScriptService.ClientInSSS"] = "inert", ["ServerScriptService.Locked"] = "server",
    ["ServerStorage.Template"] = "inert", ["StarterPlayer.StarterPlayerScripts.Hud"] = "client", ["StarterPlayer.StarterPlayerScripts.OldServer"] = "inert",
}
for path, runs in expected do
    local n = one(path)
    check(`{path} runs {runs}`, n ~= nil and n.runs == runs, n and n.runs)
end
for _, path in { "ReplicatedStorage.Remotes.Buy", "ReplicatedStorage.Remotes.Move", "ReplicatedStorage.Remotes.GetData" } do
    local n = one(path)
    check(`{path} is a remote node without a source`, n ~= nil and n.source == nil and n.runs == nil and n.source_unreadable == nil)
end
check("remote classes as they are", one("ReplicatedStorage.Remotes.Move").class == "UnreliableRemoteEvent" and one("ReplicatedStorage.Remotes.GetData").class == "RemoteFunction")
local dups = byPath["ServerScriptService.Dup"]
check("equal paths stay distinct by ordinal", dups ~= nil and #dups == 2 and dups[1].ordinal == 1 and dups[2].ordinal == 2)
check("a unique name has no ordinal", one("ServerScriptService.Main").ordinal == nil)
-- 15 scripts with one runs each, 2 Dup scripts, 3 remotes; no Part, Folder, Tool, BindableEvent or Players script
check("every script and remote, nothing else", #r.nodes == 20 and r.total == 20, #r.nodes)
for _, path in { "Workspace.Floor", "ReplicatedStorage.Remotes", "Workspace.Sword", "ReplicatedStorage.Remotes.Local", "Players.InPlayers" } do
    check(`{path} isn't collected`, byPath[path] == nil)
end
local m = one("ServerScriptService.Main")
check("a script carries its source, class, run context and id", m.source == "print('main')\nreturn 1" and m.class == "Script" and m.run_context == "Legacy" and m.enabled == true and m.script_id == 7)
check("a LocalScript has no run context", one("StarterPlayer.StarterPlayerScripts.Hud").run_context == nil)
check("a disabled script says so", one("ServerScriptService.Off").enabled == false)
check("a module has neither", one("ReplicatedStorage.Util").enabled == nil and one("ReplicatedStorage.Util").run_context == nil)
check("a script that can't be read is marked", one("ServerScriptService.Locked").source == nil and one("ServerScriptService.Locked").source_unreadable == true)

-- named roots: each once, and the ones that don't resolve
r = handlers.asset_collect({ scripts_only = true, roots = { "ReplicatedStorage", "ReplicatedStorage.Remotes", "Nowhere.Else" } })
check("overlapping roots collect each instance once", r.ok and #r.nodes == 7 and r.total == 7, #r.nodes)
check("a root that doesn't resolve is listed", r.missing ~= nil and #r.missing == 1 and r.missing[1] == "Nowhere.Else")

-- paging: big sources fill the budget; the next page starts where it stopped
local big = new("Folder", "Big", sss)
for k = 1, 30 do
    script("ModuleScript", `M{k}`, big, { Source = string.rep("x", VET_SOURCE_CAP + 10) })
end
local first = handlers.asset_collect({ scripts_only = true, roots = { "ServerScriptService.Big" } })
check("a page stops at the budget", first.ok and first.cursor ~= nil and type(first.mark) == "string" and #first.nodes < 30 and first.total == 30, first.cursor)
check("a capped source is marked", first.nodes[1].source_truncated == true and #first.nodes[1].source == VET_SOURCE_CAP)
local seen = #first.nodes
local page = first
local pages = 1
while page.cursor and pages < 20 do
    page = handlers.asset_collect({ scripts_only = true, roots = { "ServerScriptService.Big" }, cursor = page.cursor, mark = page.mark })
    check(`page {pages + 1} answers`, page.ok == true, page.error)
    seen += #page.nodes
    pages += 1
end
check("the pages hold every script once", seen == 30 and page.cursor == nil, seen)
local stale = handlers.asset_collect({ scripts_only = true, roots = { "ServerScriptService.Big" }, cursor = first.cursor, mark = "id0" })
check("a cursor whose mark doesn't match is refused", stale.error ~= nil and string.find(stale.error, "cursor", 1, true) ~= nil)

-- A name with a dot: epath keeps it one segment (GetFullName can't); other nodes have none.
local dotted = new("Folder", "My.Lib", rs)
script("ModuleScript", "Mod", dotted)
local all = handlers.asset_collect({ scripts_only = true, roots = { "ReplicatedStorage" } })
local mod, plain = nil, nil
for _, n in all.nodes do
    if n.path == "ReplicatedStorage.My.Lib.Mod" then
        mod = n
    elseif n.class == "ModuleScript" and n.epath == nil then
        plain = n
    end
end
check("a dotted name gets an epath", mod ~= nil and mod.epath == 'ReplicatedStorage["My.Lib"].Mod', mod and mod.epath)
check("names without dots get no epath", plain ~= nil)

print(`{passed} passed, {failed} failed`)
if failed > 0 then
    error("lintfeed tests failed")
end
