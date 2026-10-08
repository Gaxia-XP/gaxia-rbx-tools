-- Fakes for the untrusted-text wiring test (untrusted.test.luau): a small
-- instance tree under a fake `game`, and stand-ins for the helpers that
-- handlers.read_script, script_grep and ui_inspect and inspectOne call. The
-- real isThirdParty, vetCut, vetEscape and the handlers are cut in after.
local handlers: any = {}
local SUPER: { [string]: string } = {
    TextLabel = "GuiObject", TextButton = "GuiObject", TextBox = "GuiObject", Frame = "GuiObject",
    GuiObject = "GuiBase2d", ScreenGui = "LayerCollector", LayerCollector = "GuiBase2d", GuiBase2d = "Instance",
    Script = "BaseScript", LocalScript = "BaseScript", BaseScript = "LuaSourceContainer", ModuleScript = "LuaSourceContainer",
    LuaSourceContainer = "Instance", ProximityPrompt = "Instance", Folder = "Instance", Model = "PVInstance", PVInstance = "Instance",
}
local function isA(className: string, cls: string): boolean
    local c: string? = className
    while c do
        if c == cls then
            return true
        end
        c = SUPER[c]
    end
    return false
end

local function fake(className: string, name: string, parent: any?, props: { [string]: any }?, attributes: { [string]: any }?): any
    local inst: any = { ClassName = className, Name = name, Parent = parent, attributes = attributes or {}, children = {} }
    for k, v in props or {} do
        inst[k] = v
    end
    if isA(className, "GuiBase2d") then
        inst.AbsoluteSize = inst.AbsoluteSize or { X = 100, Y = 20 }
        inst.AbsolutePosition = inst.AbsolutePosition or { X = 0, Y = 0 }
        inst.Visible = if inst.Visible == nil then true else inst.Visible
        inst.BackgroundTransparency = inst.BackgroundTransparency or 1
        inst.TextSize = inst.TextSize or 14
    end
    function inst.IsA(self: any, cls: string): boolean
        return isA(self.ClassName, cls)
    end
    function inst.GetAttribute(self: any, key: string): any
        return self.attributes[key]
    end
    function inst.GetAttributes(self: any): any
        return self.attributes
    end
    function inst.GetTags(_self: any): { string }
        return {}
    end
    function inst.GetChildren(self: any): { any }
        return table.clone(self.children)
    end
    function inst.GetDescendants(self: any): { any }
        local out = {}
        local function walk(n: any)
            for _, c in n.children do
                table.insert(out, c)
                walk(c)
            end
        end
        walk(self)
        return out
    end
    function inst.FindFirstChildOfClass(self: any, cls: string): any
        for _, c in self.children do
            if c.ClassName == cls then
                return c
            end
        end
        return nil
    end
    function inst.GetService(self: any, svc: string): any
        for _, c in self.children do
            if c.Name == svc then
                return c
            end
        end
        error("no service " .. svc)
    end
    if parent then
        table.insert(parent.children, inst)
    end
    return inst
end
local game: any = fake("DataModel", "Game", nil)

local function pathOf(inst: any): string?
    if inst == nil or inst == game then
        return nil
    end
    local parts = {}
    local node = inst
    while node and node ~= game do
        table.insert(parts, 1, node.Name)
        node = node.Parent
    end
    return table.concat(parts, ".")
end
-- The one addressing call the code under test makes: inspectOne's session id.
local Address = { idOf = function(_inst: any): string return "i1-test" end }
local function resolvePath(path: any): any
    if type(path) ~= "string" then
        return nil
    end
    local node = game
    for _, name in string.split(path, ".") do
        local found = nil
        for _, c in node.children do
            if c.Name == name then
                found = c
                break
            end
        end
        if not found then
            return nil
        end
        node = found
    end
    return node
end
local function readScriptSource(inst: any): string?
    return inst.Source
end
local scriptSnapshots = { put = function(_path: string, _hash: string, _source: string) end }
local function openInEditor(_inst: any): boolean
    return false
end
local function readProp(inst: any, name: string): (boolean, any)
    local v = inst[name]
    if v == nil or type(v) == "function" then
        return false, nil
    end
    return true, v
end
local function serializeValue(v: any): any
    return v
end
local EXTRA_PROPS = {}
local function defaultOf(_className: string): any
    return nil
end
local function childSummary(inst: any, _cap: number): ({ any }, number)
    return {}, #inst.children
end
local function lineCount(s: string): number
    return #string.split(s, "\n")
end
local function boundsTable(_inst: any): any
    return {}
end
local function r3(v: number): number
    return v
end
local function styled(inst: any, prop: string): any
    return inst[prop]
end
local function hex(_c: any): string
    return "#000000"
end
local HELPER_PROBE = {}
local function hasHelper(_inst: any, _cls: string): boolean
    return false
end
local function isTextObject(inst: any): boolean
    return inst:IsA("TextLabel") or inst:IsA("TextButton") or inst:IsA("TextBox")
end
