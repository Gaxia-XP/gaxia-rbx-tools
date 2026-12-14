-- Just enough Studio for `playtest debug`: two play copies of the plugin
-- (server, client) that share plugin settings, a fake debugger per copy, and a
-- task scheduler the test steps by hand. Concatenated with the plugin's code.
local failed, passed = 0, 0
local function check(name: string, ok: boolean, detail: any?)
    if ok then
        passed += 1
    else
        failed += 1
        print(`FAIL {name}{if detail ~= nil then ": " .. tostring(detail) else ""}`)
    end
end

local function enumItem(name: string): any
    return { Name = name }
end
local Enum: any = {
    DebuggerResumeType = { Resume = enumItem("Resume"), StepOver = enumItem("StepOver") },
    DebugBreakModeType = { Always = enumItem("Always"), Unhandled = enumItem("Unhandled"), Never = enumItem("Never") },
}
local function typeof(v: any): string
    return if type(v) == "table" and v.ClassName then "Instance" elseif type(v) == "table" and v.Name then "EnumItem" else type(v)
end

local Inst = {}
Inst.__index = Inst
local function new(class: string, name: string, parent: any?): any
    local i = setmetatable({ ClassName = class, Name = name, Parent = parent, kids = {}, attrs = {} }, Inst)
    if parent then
        table.insert(parent.kids, i)
    end
    return i
end
function Inst.FindFirstChild(self: any, name: string): any
    for _, k in self.kids do
        if k.Name == name then
            return k
        end
    end
    return nil
end
function Inst.IsA(self: any, class: string): boolean
    return self.ClassName == class or (class == "LuaSourceContainer" and (self.ClassName == "Script" or self.ClassName == "LocalScript"))
end
function Inst.GetFullName(self: any): string
    return if self.Parent and self.Parent.ClassName ~= "DataModel" then self.Parent:GetFullName() .. "." .. self.Name else self.Name
end
function Inst.SetAttribute(self: any, k: string, v: any)
    self.attrs[k] = v
end
function Inst.GetAttribute(self: any, k: string): any
    return self.attrs[k]
end
local game: any = new("DataModel", "Game")
function game.GetService(_, name: string): any
    local s = Inst.FindFirstChild(game, name)
    if not s then
        error("no service " .. name)
    end
    return s
end
for _, s in { "ServerScriptService", "ReplicatedStorage", "StarterGui", "StarterPlayer", "Players" } do
    new(s, s, game)
end

local settings: { [string]: any } = {}
local function copy(v: any): any
    if type(v) ~= "table" then
        return v
    end
    local t = {}
    for k, x in v do
        t[k] = copy(x)
    end
    return t
end
local plugin: any = {
    SetSetting = function(_, k: string, v: any)
        settings[k] = copy(v)
    end,
    GetSetting = function(_, k: string): any
        return copy(settings[k])
    end,
}
local HttpService: any = {
    JSONEncode = function(_, v: any): any
        return "json"
    end,
    GenerateGUID = function(): string
        return "nonce-1"
    end,
}

-- Which copy of the plugin is running, and its debugger.
local side = "server"
local debuggers: { [string]: any } = {}
local testArgs: any = nil
local StudioTestService: any = {
    GetTestArgs = function(): any
        return testArgs
    end,
}
local function studioMode(): string
    return if side == "client" then "play_client" else "play_server"
end
local function scriptDebugger(): any
    return debuggers[side]
end
local function listOf(v: any): { any }
    return if type(v) == "table" then v else {}
end

-- Tasks run when `tick` says so, each as the copy that spawned it.
local threads: { { co: thread, side: string } } = {}
local task: any = {
    wait = function()
        coroutine.yield()
    end,
    spawn = function(f: () -> ())
        table.insert(threads, { co = coroutine.create(f), side = side })
    end,
}
local function tick(only: string?)
    for _, t in table.clone(threads) do
        if coroutine.status(t.co) ~= "dead" and (only == nil or t.side == only) then
            side = t.side
            local ok, err = coroutine.resume(t.co)
            if not ok then
                error(err)
            end
        end
    end
end
local function newDebugger(): any
    local d: any = { added = {}, removed = {} }
    function d.AddBreakpoint(_, target: any, spec: any): any
        table.insert(d.added, target)
        return { Verified = true, Line = spec.Line }
    end
    function d.RemoveBreakpoint(_, target: any, _line: number)
        table.insert(d.removed, target)
    end
    function d.GetStackTrace(): any
        return { Frames = { { Name = "f", ScriptPath = "S", Line = 1, Id = 1 } } }
    end
    function d.GetRootVariables(): any
        return {}
    end
    return d
end
