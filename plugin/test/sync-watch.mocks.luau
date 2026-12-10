-- Fakes for script sync's watch (sync-watch.test.luau): instances with the
-- signals syncWatch connects (fired by hand), tags and descendants, and a
-- ReflectionService that knows a few classes the way Studio reports them.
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

local VALUE_CLASSES = { StringValue = true, ObjectValue = true, IntValue = true }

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
        return self.ClassName == class or (class == "ValueBase" and VALUE_CLASSES[self.ClassName] == true)
    end
    return inst
end

-- What ReflectionService:GetPropertiesOfClass returns in Studio: Permits.Write
-- is absent for a property scripts can't set.
local CAN_WRITE = { Read = "Basic", Write = "Basic" }
local READ_ONLY = { Read = "Basic" }
local REFLECTED: { [string]: { any } } = {
    Sound = {
        { Name = "IsLoaded", Serialized = false, Permits = READ_ONLY },
        { Name = "TimeLength", Serialized = false, Permits = READ_ONLY },
        { Name = "PlaybackLoudness", Serialized = false, Permits = READ_ONLY },
        { Name = "SoundId", Serialized = false, Permits = CAN_WRITE },
        { Name = "AudioContent", Serialized = true, Permits = CAN_WRITE },
        { Name = "Volume", Serialized = true, Permits = CAN_WRITE },
    },
    TextLabel = {
        { Name = "AbsoluteSize", Serialized = false, Permits = READ_ONLY },
        { Name = "TextBounds", Serialized = false, Permits = READ_ONLY },
        { Name = "Text", Serialized = true, Permits = CAN_WRITE },
    },
    MeshPart = {
        { Name = "MeshContent", Serialized = true, Permits = READ_ONLY },
        { Name = "Size", Serialized = false, Permits = CAN_WRITE },
    },
    StringValue = {
        { Name = "Value", Serialized = true, Permits = CAN_WRITE },
    },
}
local reflectionCalls = 0
local reflectionBroken = false
local game: any = {
    GetService = function(_self: any, name: string): any
        assert(name == "ReflectionService", "unexpected service " .. name)
        return {
            GetPropertiesOfClass = function(_rs: any, class: string): { any }
                reflectionCalls += 1
                if reflectionBroken then
                    error("ReflectionService is not available")
                end
                return REFLECTED[class] or {}
            end,
        }
    end,
}
