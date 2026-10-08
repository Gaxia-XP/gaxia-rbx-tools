-- Fakes for script lint's feed (lintfeed.test.luau): a small instance tree
-- under `game`, with classes, properties that error when a class lacks them
-- (as Roblox's do), attributes, debug ids and full names. The feed's code is
-- cut from the plugin and calls these.
local CLASS_PARENTS: { [string]: string } = {
    Script = "BaseScript", LocalScript = "BaseScript", BaseScript = "LuaSourceContainer", ModuleScript = "LuaSourceContainer",
    RemoteEvent = "BaseRemoteEvent", UnreliableRemoteEvent = "BaseRemoteEvent",
}
local CLASS_PROPS: { [string]: { [string]: boolean } } = {
    Script = { Source = true, Enabled = true, RunContext = true },
    LocalScript = { Source = true, Enabled = true },
    ModuleScript = { Source = true },
}
local ENUM_ITEM = {}
local Enum: any = {
    RunContext = {
        Legacy = setmetatable({ Name = "Legacy" }, ENUM_ITEM),
        Server = setmetatable({ Name = "Server" }, ENUM_ITEM),
        Client = setmetatable({ Name = "Client" }, ENUM_ITEM),
    },
}
local function typeof(v: any): string
    if type(v) == "table" and getmetatable(v) == ENUM_ITEM then
        return "EnumItem"
    end
    return type(v)
end

local nextDebugId = 0
local Instance = {}
local function isA(class: string, wanted: string): boolean
    local c: string? = class
    while c do
        if c == wanted then
            return true
        end
        c = CLASS_PARENTS[c]
    end
    return false
end
local METHODS: { [string]: any } = {}
local META = {
    __index = function(self: any, key: string): any
        local m = METHODS[key]
        if m then
            return m
        end
        local props = CLASS_PROPS[rawget(self, "ClassName")]
        if props and props[key] then
            if key == "Source" and rawget(self, "_unreadable") then
                error("The current thread cannot read 'Source' (lacking capability)")
            end
            return rawget(self, "_props")[key]
        end
        error(`{key} is not a valid member of {rawget(self, "ClassName")} "{rawget(self, "Name")}"`)
    end,
}
local function new(class: string, name: string, parent: any?, props: { [string]: any }?): any
    nextDebugId += 1
    local inst = setmetatable({
        ClassName = class, Name = name, Parent = parent, _children = {}, _attrs = {}, _props = props or {}, _id = `id{nextDebugId}`,
    }, META)
    if parent then
        table.insert(rawget(parent, "_children"), inst)
    end
    return inst
end
METHODS.IsA = function(self: any, class: string): boolean
    return isA(rawget(self, "ClassName"), class)
end
METHODS.GetChildren = function(self: any): { any }
    return table.clone(rawget(self, "_children"))
end
METHODS.GetDescendants = function(self: any): { any }
    local out = {}
    local function walk(node: any)
        for _, child in rawget(node, "_children") do
            table.insert(out, child)
            walk(child)
        end
    end
    walk(self)
    return out
end
METHODS.IsDescendantOf = function(self: any, other: any): boolean
    local p = rawget(self, "Parent")
    while p do
        if p == other then
            return true
        end
        p = rawget(p, "Parent")
    end
    return false
end
METHODS.FindFirstAncestorWhichIsA = function(self: any, class: string): any
    local p = rawget(self, "Parent")
    while p do
        if isA(rawget(p, "ClassName"), class) then
            return p
        end
        p = rawget(p, "Parent")
    end
    return nil
end
METHODS.FindFirstChild = function(self: any, name: string): any
    for _, child in rawget(self, "_children") do
        if rawget(child, "Name") == name then
            return child
        end
    end
    return nil
end
METHODS.GetAttribute = function(self: any, name: string): any
    return rawget(self, "_attrs")[name]
end
METHODS.GetDebugId = function(self: any): string
    return rawget(self, "_id")
end
METHODS.GetFullName = function(self: any): string
    local parts = {}
    local node = self
    while node and rawget(node, "ClassName") ~= "DataModel" do
        table.insert(parts, 1, rawget(node, "Name"))
        node = rawget(node, "Parent")
    end
    return table.concat(parts, ".")
end
METHODS.FindService = function(self: any, name: string): any
    for _, child in rawget(self, "_children") do
        if rawget(child, "ClassName") == name then
            return child
        end
    end
    return nil
end

local game = new("DataModel", "Game")
local function resolvePath(path: any): any
    local node = game
    for part in string.gmatch(tostring(path), "[^%.]+") do
        node = node:FindFirstChild(part)
        if not node then
            return nil
        end
    end
    return node
end
local ScriptEditorService = {
    GetEditorSource = function(_self: any, _s: any): any
        error("no editor in tests")
    end,
}
-- JSONEncode's size is what the budget counts; strings here hold no quotes or escapes.
local function encode(v: any): string
    local t = type(v)
    if t == "string" then
        return '"' .. v .. '"'
    elseif t == "table" then
        local parts = {}
        for k, x in v do
            table.insert(parts, '"' .. tostring(k) .. '":' .. encode(x))
        end
        return "{" .. table.concat(parts, ",") .. "}"
    end
    return tostring(v)
end
local HttpService = {
    JSONEncode = function(_self: any, v: any): string
        return encode(v)
    end,
}
local handlers: any = {}
