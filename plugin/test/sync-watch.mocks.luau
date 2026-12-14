-- Fakes for script sync's watch and apply checks (sync-watch.test.luau,
-- sync-apply.test.luau): instances with the
-- signals syncWatch connects (fired by hand), tags, descendants, and IsA over
-- a few real Roblox class chains.
local function signal(): any
    local s: any = { handlers = {} }
    function s.Connect(self: any, fn: (...any) -> ()): any
        local entry = { fn = fn, live = true }
        table.insert(self.handlers, entry)
        return {
            Disconnect = function()
                entry.live = false
            end,
        }
    end
    function s.Fire(self: any, ...: any)
        for _, h in self.handlers do
            if h.live then
                h.fn(...)
            end
        end
    end
    return s
end

local SUPER: { [string]: { string } } = {
    StringValue = { "ValueBase" },
    ObjectValue = { "ValueBase" },
    IntValue = { "ValueBase" },
    TextLabel = { "GuiLabel", "GuiObject", "GuiBase2d" },
    Frame = { "GuiObject", "GuiBase2d" },
    UIListLayout = { "UIGridStyleLayout", "UILayout" },
    MeshPart = { "TriangleMeshPart", "BasePart" },
    Part = { "FormFactorPart", "BasePart" },
    Weld = { "JointInstance" },
    Beam = {},
    Script = { "BaseScript", "LuaSourceContainer" },
    ModuleScript = { "LuaSourceContainer" },
}

local function fakeInstance(className: string, children: { any }?): any
    local inst: any = {
        ClassName = className,
        children = children or {},
        tags = {},
        Changed = signal(),
        AttributeChanged = signal(),
        DescendantAdded = signal(),
        DescendantRemoving = signal(),
    }
    function inst.GetDescendants(self: any): { any }
        local out = {}
        local function walk(node: any)
            for _, c in node.children do
                table.insert(out, c)
                walk(c)
            end
        end
        walk(self)
        return out
    end
    function inst.GetTags(self: any): { string }
        return table.clone(self.tags)
    end
    function inst.IsA(self: any, class: string): boolean
        return class == "Instance" or self.ClassName == class or table.find(SUPER[self.ClassName] or {}, class) ~= nil
    end
    return inst
end

