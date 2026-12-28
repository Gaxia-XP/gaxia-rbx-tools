-- Minimal Roblox datatype mocks for running plugin helpers under the luau CLI.
local function class(name, fields)
    local mt = { __type = name }
    mt.__index = mt
    mt.__eq = function(a, b)
        for k, v in pairs(a) do
            if b[k] ~= v then return false end
        end
        return true
    end
    return mt
end

typeof = function(v)
    local mt = getmetatable(v)
    if type(v) == "table" and mt and rawget(mt, "__type") then
        return rawget(mt, "__type")
    end
    return type(v)
end

local V3 = class("Vector3")
V3.__add = function(a, b) return Vector3.new(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
V3.__sub = function(a, b) return Vector3.new(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
V3.__mul = function(a, b)
    if type(a) == "number" then return Vector3.new(a * b.X, a * b.Y, a * b.Z) end
    if type(b) == "number" then return Vector3.new(a.X * b, a.Y * b, a.Z * b) end
    return Vector3.new(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
end
V3.__div = function(a, b)
    if type(b) == "number" then return Vector3.new(a.X / b, a.Y / b, a.Z / b) end
    return Vector3.new(a.X / b.X, a.Y / b.Y, a.Z / b.Z)
end
V3.__unm = function(a) return Vector3.new(-a.X, -a.Y, -a.Z) end
V3.__index = function(v, k)
    if k == "Magnitude" then return math.sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z) end
    if k == "Unit" then
        local m = math.sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z)
        return Vector3.new(v.X / m, v.Y / m, v.Z / m)
    end
    return rawget(V3, k)
end
function V3:Min(o) return Vector3.new(math.min(self.X, o.X), math.min(self.Y, o.Y), math.min(self.Z, o.Z)) end
function V3:Max(o) return Vector3.new(math.max(self.X, o.X), math.max(self.Y, o.Y), math.max(self.Z, o.Z)) end
function V3:Abs() return Vector3.new(math.abs(self.X), math.abs(self.Y), math.abs(self.Z)) end
function V3:Dot(o) return self.X * o.X + self.Y * o.Y + self.Z * o.Z end
function V3:Cross(o) return Vector3.new(self.Y * o.Z - self.Z * o.Y, self.Z * o.X - self.X * o.Z, self.X * o.Y - self.Y * o.X) end
function V3:Lerp(o, t) return self + (o - self) * t end
Vector3 = { new = function(x, y, z) return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0 }, V3) end }
Vector3.zero = Vector3.new(0, 0, 0)
Vector3.one = Vector3.new(1, 1, 1)
Vector3.xAxis = Vector3.new(1, 0, 0)
Vector3.yAxis = Vector3.new(0, 1, 0)
Vector3.zAxis = Vector3.new(0, 0, 1)

local V2 = class("Vector2")
V2.__add = function(a, b) return Vector2.new(a.X + b.X, a.Y + b.Y) end
V2.__sub = function(a, b) return Vector2.new(a.X - b.X, a.Y - b.Y) end
V2.__mul = function(a, b)
    if type(a) == "number" then return Vector2.new(a * b.X, a * b.Y) end
    if type(b) == "number" then return Vector2.new(a.X * b, a.Y * b) end
    return Vector2.new(a.X * b.X, a.Y * b.Y)
end
V2.__div = function(a, b) return Vector2.new(a.X / b, a.Y / b) end
V2.__unm = function(a) return Vector2.new(-a.X, -a.Y) end
function V2:Lerp(o, t) return self + (o - self) * t end
Vector2 = { new = function(x, y) return setmetatable({ X = x or 0, Y = y or 0 }, V2) end }

local C3 = class("Color3")
function C3:Lerp(o, t) return Color3.new(self.R + (o.R - self.R) * t, self.G + (o.G - self.G) * t, self.B + (o.B - self.B) * t) end
function C3:ToHex() return string.format("%02x%02x%02x", math.round(self.R * 255), math.round(self.G * 255), math.round(self.B * 255)) end
Color3 = {
    new = function(r, g, b) return setmetatable({ R = r, G = g, B = b }, C3) end,
    fromRGB = function(r, g, b) return setmetatable({ R = r / 255, G = g / 255, B = b / 255 }, C3) end,
    fromHex = function(h)
        h = string.gsub(h, "^#", "")
        assert(#h == 6, "Color3.fromHex: bad hex " .. h)
        return Color3.fromRGB(tonumber(string.sub(h, 1, 2), 16), tonumber(string.sub(h, 3, 4), 16), tonumber(string.sub(h, 5, 6), 16))
    end,
}

local UD = class("UDim")
UDim = { new = function(s, o) return setmetatable({ Scale = s, Offset = o }, UD) end }
local UD2 = class("UDim2")
UDim2 = {
    new = function(a, b, c, d) return setmetatable({ X = UDim.new(a, b), Y = UDim.new(c, d) }, UD2) end,
}
UDim2.fromScale = function(x, y) return UDim2.new(x, 0, y, 0) end
UDim2.fromOffset = function(x, y) return UDim2.new(0, x, 0, y) end

local CF = class("CFrame")
CFrame = {
    new = function(x, y, z)
        if type(x) == "table" then x, y, z = x.X, x.Y, x.Z end
        return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0, rx = 0, ry = 0, rz = 0 }, CF)
    end,
    fromOrientation = function(rx, ry, rz) return setmetatable({ X = 0, Y = 0, Z = 0, rx = rx, ry = ry, rz = rz }, CF) end,
    lookAt = function(a, b) return setmetatable({ X = a.X, Y = a.Y, Z = a.Z, rx = 0, ry = 0, rz = 0, look = b }, CF) end,
}
CF.__mul = function(a, b) return setmetatable({ X = a.X + b.X, Y = a.Y + b.Y, Z = a.Z + b.Z, rx = a.rx + b.rx, ry = a.ry + b.ry, rz = a.rz + b.rz }, CF) end
function CF:ToOrientation() return self.rx, self.ry, self.rz end
-- Rotation: a CFrame may carry its rotation matrix in [1]..[9] (row-major; none = identity).
do
    local function mat(c)
        if c[1] == nil then return { 1, 0, 0, 0, 1, 0, 0, 0, 1 } end
        return { c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9] }
    end
    local function make(x, y, z, m, rx, ry, rz)
        local c = setmetatable({ X = x, Y = y, Z = z, rx = rx, ry = ry, rz = rz }, CF)
        for i = 1, 9 do c[i] = m[i] end
        return c
    end
    local function mul(a, b)
        local o = {}
        for r = 0, 2 do
            for k = 1, 3 do
                o[r * 3 + k] = a[r * 3 + 1] * b[k] + a[r * 3 + 2] * b[k + 3] + a[r * 3 + 3] * b[k + 6]
            end
        end
        return o
    end
    local function apply(m, v)
        return Vector3.new(m[1] * v.X + m[2] * v.Y + m[3] * v.Z, m[4] * v.X + m[5] * v.Y + m[6] * v.Z, m[7] * v.X + m[8] * v.Y + m[9] * v.Z)
    end
    local function transpose(m) return { m[1], m[4], m[7], m[2], m[5], m[8], m[3], m[6], m[9] } end
    local function rotX(a) local c, s = math.cos(a), math.sin(a) return { 1, 0, 0, 0, c, -s, 0, s, c } end
    local function rotY(a) local c, s = math.cos(a), math.sin(a) return { c, 0, s, 0, 1, 0, -s, 0, c } end
    local function rotZ(a) local c, s = math.cos(a), math.sin(a) return { c, -s, 0, s, c, 0, 0, 0, 1 } end
    CFrame.identity = CFrame.new()
    CFrame.fromMatrix = function(pos, vx, vy, vz)
        local z = vz or vx:Cross(vy)
        return make(pos.X, pos.Y, pos.Z, { vx.X, vy.X, z.X, vx.Y, vy.Y, z.Y, vx.Z, vy.Z, z.Z }, 0, 0, 0)
    end
    CFrame.lookAt = function(at, target, up)
        local look = (target - at).Unit
        local right = look:Cross(up or Vector3.yAxis).Unit
        return CFrame.fromMatrix(at, right, right:Cross(look), -look)
    end
    CFrame.Angles = function(rx, ry, rz) return make(0, 0, 0, mul(mul(rotX(rx), rotY(ry)), rotZ(rz)), rx, ry, rz) end
    CFrame.fromOrientation = function(rx, ry, rz) return make(0, 0, 0, mul(mul(rotY(ry), rotX(rx)), rotZ(rz)), rx, ry, rz) end
    CF.__mul = function(a, b)
        local pos = Vector3.new(a.X, a.Y, a.Z)
        if typeof(b) == "Vector3" then return pos + apply(mat(a), b) end
        local p = pos + apply(mat(a), Vector3.new(b.X, b.Y, b.Z))
        return make(p.X, p.Y, p.Z, mul(mat(a), mat(b)), a.rx + b.rx, a.ry + b.ry, a.rz + b.rz)
    end
    CF.__index = function(c, k)
        if k == "Position" then return Vector3.new(c.X, c.Y, c.Z) end
        if k == "XVector" then return apply(mat(c), Vector3.xAxis) end
        if k == "YVector" then return apply(mat(c), Vector3.yAxis) end
        if k == "ZVector" then return apply(mat(c), Vector3.zAxis) end
        return rawget(CF, k)
    end
    function CF:PointToWorldSpace(v) return self * v end
    function CF:ToObjectSpace(o)
        local inv = transpose(mat(self))
        local p = apply(inv, o.Position - self.Position)
        return make(p.X, p.Y, p.Z, mul(inv, mat(o)), o.rx - self.rx, o.ry - self.ry, o.rz - self.rz)
    end
    function CF:PointToObjectSpace(v) return apply(transpose(mat(self)), v - self.Position) end
    function CF:VectorToWorldSpace(v) return apply(mat(self), v) end
    function CF:VectorToObjectSpace(v) return apply(transpose(mat(self)), v) end
end

local NR = class("NumberRange")
NumberRange = { new = function(a, b) return setmetatable({ Min = a, Max = b or a }, NR) end }

local NSK = class("NumberSequenceKeypoint")
NumberSequenceKeypoint = { new = function(t, v, e) return setmetatable({ Time = t, Value = v, Envelope = e or 0 }, NSK) end }
local NS = class("NumberSequence")
NumberSequence = {
    new = function(a, b)
        if type(a) == "number" then
            return setmetatable({ Keypoints = { NumberSequenceKeypoint.new(0, a), NumberSequenceKeypoint.new(1, b or a) } }, NS)
        end
        assert(a[1].Time == 0 and a[#a].Time == 1, "NumberSequence keypoints must start at 0 and end at 1")
        return setmetatable({ Keypoints = a }, NS)
    end,
}
local CSK = class("ColorSequenceKeypoint")
ColorSequenceKeypoint = { new = function(t, c) return setmetatable({ Time = t, Value = c }, CSK) end }
local CS = class("ColorSequence")
ColorSequence = {
    new = function(a, b)
        if typeof(a) == "Color3" then
            return setmetatable({ Keypoints = { ColorSequenceKeypoint.new(0, a), ColorSequenceKeypoint.new(1, b or a) } }, CS)
        end
        assert(a[1].Time == 0 and a[#a].Time == 1, "ColorSequence keypoints must start at 0 and end at 1")
        return setmetatable({ Keypoints = a }, CS)
    end,
}
local RC = class("Rect")
Rect = { new = function(a, b, c, d) return setmetatable({ a, b, c, d }, RC) end }
local BC = class("BrickColor")
BrickColor = { new = function(v) return setmetatable({ Name = tostring(v) }, BC) end }
local PP = class("PhysicalProperties")
PhysicalProperties = { new = function(...) return setmetatable({ ... }, PP) end }

local EI = class("EnumItem")
local function makeEnum(name, items)
    local e = { _name = name, _items = {} }
    for i, n in ipairs(items) do
        local it = setmetatable({ Name = n, Value = i - 1, EnumType = e }, EI)
        e[n] = it
        table.insert(e._items, it)
    end
    function e:GetEnumItems() return self._items end
    return setmetatable(e, { __index = function(_, k) error(k .. " is not a valid member of " .. name) end, __tostring = function() return name end })
end
Enum = {
    Material = makeEnum("Material", { "Plastic", "SmoothPlastic", "Neon", "Grass", "Water", "Air", "Sand", "Rock" }),
    Font = makeEnum("Font", { "Gotham", "GothamBold", "SourceSans" }),
    FontWeight = makeEnum("FontWeight", { "Regular", "Bold" }),
    FontStyle = makeEnum("FontStyle", { "Normal", "Italic" }),
    PoseEasingStyle = makeEnum("PoseEasingStyle", { "Linear", "Constant", "Elastic", "Cubic", "Bounce", "CubicV2" }),
}
local FT = class("Font")
Font = {
    fromEnum = function(item) return setmetatable({ Family = "rbxasset://fonts/families/" .. item.Name .. ".json", Weight = Enum.FontWeight.Regular, Style = Enum.FontStyle.Normal }, FT) end,
    new = function(f, w, s) return setmetatable({ Family = f, Weight = w or Enum.FontWeight.Regular, Style = s or Enum.FontStyle.Normal }, FT) end,
    fromName = function(n) return setmetatable({ Family = "rbxasset://fonts/families/" .. n .. ".json", Weight = Enum.FontWeight.Regular, Style = Enum.FontStyle.Normal }, FT) end,
}
game = setmetatable({ Name = "game" }, { __index = { GetService = function(_, n) error("no service " .. n) end, FindFirstChild = function() return nil end } })

-- An Instance tree for the checkpoint tests (checkpoint.test.luau). useInstanceTree()
-- builds a fresh DataModel (Workspace with its Camera and Terrain, Lighting,
-- ServerScriptService, ReplicatedStorage, StarterGui) and installs what the plugin code reads
-- as globals: game, Instance, Content, the services and a task library whose wait
-- only counts. It returns `tree`: tree.new(class, name, parent, props), tree.refuse(inst,
-- prop) (writes to that property of that instance fail; "Clone": its Clone fails),
-- tree.state(inst), and the logs (tree.recordings, tree.waits, tree.reads: member reads). As in Studio, a CFrame
-- write moves the parts welded to that part by an enabled WeldConstraint in the place
-- (by the same offset), and a Position write moves only that part. Defined in a do
-- block, so the chunks that only need the datatypes get no extra locals.
do
    local CLASSES: { [string]: any } = {
        Instance = { props = {
            Name = { type = "string", default = "Instance" },
            Archivable = { type = "bool", default = true },
            Sandboxed = { type = "bool", default = false },
        } },
        DataModel = { base = "Instance", service = true },
        PVInstance = { base = "Instance" },
        Model = { base = "PVInstance", props = {
            PrimaryPart = { type = "Instance" },
            -- stored when there is no PrimaryPart, else the PrimaryPart's CFrame
            WorldPivot = { type = "CFrame", derived = true },
        } },
        WorldRoot = { base = "Model" },
        Workspace = { base = "WorldRoot", service = true, props = {
            Gravity = { type = "number", default = 196.2 },
            CurrentCamera = { type = "Instance" },
        } },
        BasePart = { base = "PVInstance", props = {
            Anchored = { type = "bool", default = false },
            CanCollide = { type = "bool", default = true },
            CanQuery = { type = "bool", default = true },
            CanTouch = { type = "bool", default = true },
            CastShadow = { type = "bool", default = true },
            Massless = { type = "bool", default = false },
            CollisionGroup = { type = "string", default = "Default" },
            PivotOffset = { type = "CFrame" },
            CFrame = { type = "CFrame" },
            Size = { type = "Vector3" },
            Color = { type = "Color3" },
            Transparency = { type = "number", default = 0 },
            Material = { type = "EnumItem" },
            -- derived from Color and CFrame, as in Studio: CHECKPOINT_ALIASES drops them
            BrickColor = { type = "BrickColor", derived = true },
            Color3uint8 = { type = "Color3", derived = true },
            Position = { type = "Vector3", derived = true },
            Elasticity = { type = "number", default = 0.5, deprecated = "Use CustomPhysicalProperties" },
            MockProbeFails = { type = "number", default = 0, probeFails = true },
            ResizeableFaces = { type = "string", default = "all", readonly = true },
        } },
        Part = { base = "BasePart" },
        WedgePart = { base = "BasePart" },
        MeshPart = { base = "BasePart", props = { MeshContent = { type = "Content" } } },
        Terrain = { base = "BasePart" },
        Camera = { base = "Instance", props = { CFrame = { type = "CFrame" }, FieldOfView = { type = "number", default = 70 } } },
        Folder = { base = "Instance" },
        ObjectValue = { base = "Instance", props = { Value = { type = "Instance" } } },
        -- joins Part0 and Part1 at their offset when it is enabled (see the CFrame write below)
        WeldConstraint = { base = "Instance", props = {
            Part0 = { type = "Instance" },
            Part1 = { type = "Instance" },
            Enabled = { type = "bool", default = true },
        } },
        StringValue = { base = "Instance", props = { Value = { type = "string", default = "" } } },
        LuaSourceContainer = { base = "Instance", props = { Source = { type = "string", default = "" } } },
        BaseScript = { base = "LuaSourceContainer", props = { Enabled = { type = "bool", default = true } } },
        Script = { base = "BaseScript" },
        ModuleScript = { base = "LuaSourceContainer" },
        Lighting = { base = "Instance", service = true, props = {
            ClockTime = { type = "number", default = 14 },
            Brightness = { type = "number", default = 2 },
            TimeOfDay = { type = "string", derived = true },
        } },
        ServerScriptService = { base = "Instance", service = true, props = { LoadStringEnabled = { type = "bool", default = false } } },
        ReplicatedStorage = { base = "Instance", service = true },
        StarterGui = { base = "Instance", service = true },
        ScreenGui = { base = "Instance", props = { Enabled = { type = "bool", default = true }, DisplayOrder = { type = "number", default = 0 } } },
        ImageButton = { base = "Instance", props = {
            Visible = { type = "bool", default = true },
            Image = { type = "string", default = "" },
            ImageTransparency = { type = "number", default = 0 },
            LayoutOrder = { type = "number", default = 0 },
        } },
    }

    local function defaultOf(def: any): any
        if def.default ~= nil then
            return def.default
        end
        local t = def.type
        if t == "CFrame" then
            return CFrame.new(0, 0, 0)
        elseif t == "Vector3" then
            return Vector3.new(4, 1, 2)
        elseif t == "Color3" then
            return Color3.fromRGB(163, 162, 165)
        elseif t == "EnumItem" then
            return Enum.Material.Plastic
        elseif t == "Content" then
            return Content.none
        end
        return nil
    end

    local function propDef(class: string, name: string): any
        local c = CLASSES[class]
        while c do
            if c.props and c.props[name] then
                return c.props[name]
            end
            c = CLASSES[c.base]
        end
        return nil
    end

    function useInstanceTree(): any
        local S: { [any]: any } = setmetatable({}, { __mode = "k" }) :: any
        local tree: any = { recordings = {}, waits = 0, reads = 0, playing = false }
        local INST: any = { __type = "Instance" }
        local methods: any = {}
        local game_: any

        Enum.ContentSourceType = makeEnum("ContentSourceType", { "None", "Uri", "Object" })
        Enum.FinishRecordingOperation = makeEnum("FinishRecordingOperation", { "Cancel", "Commit", "Append" })
        local CT = class("Content")
        Content = {
            none = setmetatable({ SourceType = Enum.ContentSourceType.None }, CT),
            fromObject = function(o)
                return setmetatable({ SourceType = Enum.ContentSourceType.Object, Object = o }, CT)
            end,
            fromUri = function(u)
                return setmetatable({ SourceType = Enum.ContentSourceType.Uri, Uri = u }, CT)
            end,
        }

        local welds: { [any]: boolean } = setmetatable({}, { __mode = "k" }) :: any
        local function make(class: string): any
            assert(CLASSES[class], "no mock class " .. class)
            local inst = setmetatable({}, INST)
            S[inst] = { class = class, props = { Name = class }, attrs = {}, tags = {}, children = {}, refuse = {} }
            if class == "WeldConstraint" then
                welds[inst] = true
            end
            return inst
        end
        tree.state = function(inst)
            return S[inst]
        end

        local function isA(class: string, base: string): boolean
            local c = class
            while c do
                if c == base then
                    return true
                end
                c = CLASSES[c].base
            end
            return false
        end

        local function inPlace(inst: any): boolean
            local p = S[inst].parent
            while p do
                if p == game_ then
                    return true
                end
                p = S[p].parent
            end
            return false
        end
        -- Studio's undo for Parent writes, from tree.startHistory() to tree.undo(): it sees the writes to and from
        -- the place, can't put back what was destroyed, and loses what was moved into a container outside the place.
        local history: { any }? = nil
        tree.startHistory = function()
            history = {}
        end
        tree.undo = function()
            local steps = history or {}
            history = nil
            for i = #steps, 1, -1 do
                local step = steps[i]
                if not S[step.inst].locked then
                    step.inst.Parent = step.from
                end
            end
        end
        local function setParent(inst: any, parent: any)
            local st = S[inst]
            if st.locked then
                error(`The Parent property of {st.props.Name} is locked`)
            end
            local toPlace = parent ~= nil and (parent == game_ or inPlace(parent))
            if history and (toPlace or (parent == nil and inPlace(inst))) then
                table.insert(history, { inst = inst, from = st.parent })
            end
            local p = parent
            while p do
                if p == inst then
                    error("Attempt to set parent of " .. st.props.Name .. " would result in circular reference")
                end
                p = S[p].parent
            end
            if st.parent then
                local list = S[st.parent].children
                table.remove(list, table.find(list, inst) :: number)
            end
            st.parent = parent
            if parent then
                table.insert(S[parent].children, inst)
            end
        end

        -- Part `part` to `cf`, with the parts welded to it (enabled WeldConstraints in the place) moved by the same offset.
        local function moveAssembly(part: any, cf: any)
            local st = S[part]
            local delta = cf.Position - (st.props.CFrame or CFrame.new(0, 0, 0)).Position
            st.props.CFrame = cf
            local seen, queue = { [part] = true }, { part }
            while #queue > 0 do
                local p = table.remove(queue)
                for w in welds do
                    local ws = S[w]
                    local other = if ws.props.Part0 == p then ws.props.Part1 elseif ws.props.Part1 == p then ws.props.Part0 else nil
                    if other and not seen[other] and not ws.destroyed and ws.props.Enabled ~= false and inPlace(w) then
                        seen[other] = true
                        local os_ = S[other]
                        os_.props.CFrame = CFrame.new((os_.props.CFrame or CFrame.new(0, 0, 0)).Position + delta)
                        table.insert(queue, other)
                    end
                end
            end
        end

        INST.__index = function(inst, key)
            tree.reads += 1
            local m = methods[key]
            if m then
                return m
            end
            local st = S[inst]
            if key == "ClassName" then
                return st.class
            elseif key == "Parent" then
                return st.parent
            end
            local def = propDef(st.class, key)
            if not def then
                error(`{key} is not a valid member of {st.class} "{st.props.Name}"`)
            end
            if key == "BrickColor" then
                return BrickColor.new(inst.Color:ToHex())
            elseif key == "Color3uint8" then
                return inst.Color
            elseif key == "Position" then
                return inst.CFrame.Position
            elseif key == "WorldPivot" then
                local primary = st.props.PrimaryPart
                return if primary then primary.CFrame else st.props.WorldPivot or CFrame.new(0, 0, 0)
            elseif key == "TimeOfDay" then
                return string.format("%02d:00:00", math.floor(inst.ClockTime))
            end
            local v = st.props[key]
            if v == nil then
                return defaultOf(def)
            end
            return v
        end
        INST.__newindex = function(inst, key, value)
            local st = S[inst]
            if key == "Parent" then
                setParent(inst, value)
                return
            end
            local def = propDef(st.class, key)
            if not def then
                error(`{key} is not a valid member of {st.class} "{st.props.Name}"`)
            end
            if def.readonly or key == "ClassName" then
                error(`Unable to assign property {key}. Property is read only`)
            end
            if def.probeFails or st.refuse[key] then
                error(`Unable to assign property {key}`)
            end
            if key == "BrickColor" then
                inst.Color = Color3.fromHex(value.Name)
            elseif key == "Color3uint8" then
                inst.Color = value
            elseif key == "Position" then
                st.props.CFrame = CFrame.new(value) -- only this part: its welds keep the new offset
            elseif key == "CFrame" and isA(st.class, "BasePart") then
                moveAssembly(inst, value)
            elseif key == "WorldPivot" then
                if not st.props.PrimaryPart then
                    st.props.WorldPivot = value
                end
            elseif key == "TimeOfDay" then
                inst.ClockTime = tonumber(string.match(value, "^(%d+)")) or 0
            elseif not def.derived then
                st.props[key] = value
            end
        end
        INST.__tostring = function(inst)
            return S[inst].props.Name
        end

        function methods.IsA(self, base: string): boolean
            return isA(S[self].class, base)
        end
        function methods.IsDescendantOf(self, ancestor: any): boolean
            local p = S[self].parent
            while p do
                if p == ancestor then
                    return true
                end
                p = S[p].parent
            end
            return false
        end
        function methods.GetJoints(self): { any }
            local out = {}
            for w in welds do
                local ws = S[w]
                if not ws.destroyed and (ws.props.Part0 == self or ws.props.Part1 == self) then
                    table.insert(out, w)
                end
            end
            return out
        end
        function methods.GetPivot(self): any
            return self.CFrame
        end
        function methods.GetChildren(self): { any }
            return table.clone(S[self].children)
        end
        function methods.GetDescendants(self): { any }
            local out = {}
            local function walk(i)
                for _, k in S[i].children do
                    table.insert(out, k)
                    walk(k)
                end
            end
            walk(self)
            return out
        end
        function methods.FindFirstChild(self, name: string): any
            for _, k in S[self].children do
                if S[k].props.Name == name then
                    return k
                end
            end
            return nil
        end
        function methods.GetFullName(self): string
            local parts = {}
            local i = self
            while i and i ~= game_ do
                table.insert(parts, 1, S[i].props.Name)
                i = S[i].parent
            end
            return table.concat(parts, ".")
        end
        function methods.GetAttributes(self): { [string]: any }
            return table.clone(S[self].attrs)
        end
        function methods.GetAttribute(self, name: string): any
            return S[self].attrs[name]
        end
        function methods.SetAttribute(self, name: string, value: any)
            S[self].attrs[name] = value
        end
        -- Clone skips non-Archivable instances and points references inside the copy at the copy.
        function methods.Clone(self): any
            if S[self].refuse.Clone then
                error(`{S[self].props.Name} can't be cloned`)
            end
            if self.Archivable == false then
                return nil
            end
            local map = {}
            local function copy(src)
                local s = S[src]
                local new = make(s.class)
                local ns = S[new]
                ns.props, ns.attrs, ns.tags = table.clone(s.props), table.clone(s.attrs), table.clone(s.tags)
                map[src] = new
                for _, kid in s.children do
                    if kid.Archivable ~= false then
                        local kc = copy(kid)
                        S[kc].parent = new
                        table.insert(ns.children, kc)
                    end
                end
                return new
            end
            local root = copy(self)
            for _, new in map do
                for k, v in S[new].props do
                    if typeof(v) == "Instance" and map[v] then
                        S[new].props[k] = map[v]
                    end
                end
            end
            return root
        end
        function methods.Destroy(self)
            local st = S[self]
            if st.parent then
                setParent(self, nil)
            end
            st.locked, st.destroyed = true, true
            for _, k in table.clone(st.children) do
                k:Destroy()
            end
        end

        local ABSTRACT = { Instance = true, PVInstance = true, WorldRoot = true, BasePart = true, LuaSourceContainer = true, BaseScript = true, Terrain = true }
        Instance = {
            new = function(class: string, parent: any?): any
                if not CLASSES[class] or CLASSES[class].service or ABSTRACT[class] then
                    error(`Unable to create an Instance of type "{class}"`)
                end
                local inst = make(class)
                if parent then
                    inst.Parent = parent
                end
                return inst
            end,
        }

        -- services that aren't in the tree
        local function tagsOf(inst)
            return S[inst].tags
        end
        CollectionService = {
            GetTags = function(_, inst)
                return table.clone(tagsOf(inst))
            end,
            HasTag = function(_, inst, tag)
                return table.find(tagsOf(inst), tag) ~= nil
            end,
            AddTag = function(_, inst, tag)
                if not table.find(tagsOf(inst), tag) then
                    table.insert(tagsOf(inst), tag)
                end
            end,
            RemoveTag = function(_, inst, tag)
                local list = tagsOf(inst)
                local at = table.find(list, tag)
                if at then
                    table.remove(list, at)
                end
            end,
        }
        RunService = {
            IsRunning = function()
                return tree.playing
            end,
            IsServer = function()
                return true
            end,
            IsClient = function()
                return tree.playing
            end,
        }
        ChangeHistoryService = {
            TryBeginRecording = function(_, name)
                table.insert(tree.recordings, "begin " .. name)
                return #tree.recordings
            end,
            FinishRecording = function(_, _id, op)
                table.insert(tree.recordings, "finish " .. op.Name)
            end,
            Undo = function()
                table.insert(tree.recordings, "undo")
            end,
            Redo = function()
                table.insert(tree.recordings, "redo")
            end,
        }
        ScriptEditorService = {
            GetEditorSource = function(_, s)
                return s.Source
            end,
            FindScriptDocument = function()
                return nil
            end,
            UpdateSourceAsync = function(_, s, cb)
                local new = cb(s.Source)
                if new ~= nil then
                    s.Source = new
                end
            end,
        }
        local ReflectionService = {
            GetPropertiesOfClass = function(_, class: string)
                local out = {
                    { Name = "Parent", Type = { ScriptType = "Instance", Name = "Instance" }, Permits = { Read = "None", Write = "None" }, Display = {} },
                    { Name = "ClassName", Type = { ScriptType = "string", Name = "string" }, Permits = { Read = "None" }, Display = {} },
                }
                local c = class
                while c do
                    for name, def in CLASSES[c].props or {} do
                        table.insert(out, {
                            Name = name,
                            Type = { ScriptType = def.type, Name = def.type },
                            Permits = { Read = "None", Write = if def.readonly then nil else "None" },
                            Display = { DeprecationMessage = def.deprecated or "" },
                            Serialized = not def.derived,
                        })
                    end
                    c = CLASSES[c].base
                end
                return out
            end,
        }
        task = {
            wait = function(t: number?)
                tree.waits += 1
                return t or 0
            end,
            spawn = function(fn, ...)
                local co = coroutine.create(fn)
                local ok, err = coroutine.resume(co, ...)
                if not ok then
                    error(err)
                end
                return co
            end,
        }

        game_ = make("DataModel")
        S[game_].props.Name = "Game"
        local plain = {
            CollectionService = CollectionService,
            RunService = RunService,
            ChangeHistoryService = ChangeHistoryService,
            ScriptEditorService = ScriptEditorService,
            ReflectionService = ReflectionService,
        }
        function methods.GetService(self, name: string): any
            assert(self == game_, "GetService on " .. tostring(self))
            if plain[name] then
                return plain[name]
            end
            for _, k in S[game_].children do
                if S[k].class == name then
                    return k
                end
            end
            error(`'{name}' is not a valid Service name`)
        end
        local function service(class: string): any
            local s = make(class)
            S[s].props.Name = class
            S[s].parent = game_
            table.insert(S[game_].children, s)
            return s
        end
        local ws = service("Workspace")
        service("Lighting")
        service("ServerScriptService")
        service("ReplicatedStorage")
        service("StarterGui")
        local cam = make("Camera")
        cam.Parent = ws
        ws.CurrentCamera = cam
        local terrain = make("Terrain")
        terrain.Parent = ws
        game = game_
        workspace = ws

        tree.new = function(class: string, name: string, parent: any?, props: { [string]: any }?): any
            local inst = make(class)
            inst.Name = name
            for k, v in props or {} do
                inst[k] = v
            end
            if parent then
                inst.Parent = parent
            end
            return inst
        end
        tree.refuse = function(inst, prop: string)
            S[inst].refuse[prop] = true
        end
        return tree
    end
end
