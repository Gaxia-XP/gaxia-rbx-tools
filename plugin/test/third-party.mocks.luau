-- Fakes for the third-party mark test (third-party.test.luau): instances with
-- a ClassName, a Name, a Parent and attributes, under a fake `game`.
local function fake(className: string, name: string, parent: any?, attributes: { [string]: any }?): any
    local inst: any = { ClassName = className, Name = name, Parent = parent, attributes = attributes or {} }
    function inst.GetAttribute(self: any, key: string): any
        return self.attributes[key]
    end
    return inst
end
local game: any = fake("DataModel", "Game", nil)
