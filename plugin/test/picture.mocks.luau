-- Fakes for ui picture (picture.test.luau): a small instance tree with StarterGui, CoreGui and a camera, a clock that
-- only task.wait moves, and a capture that answers as handlers.capture_viewport does. The plugin's code runs on them.
local place: any = {} -- what a test sets: running, frames (Studio draws), view, notch, scale, broken (image ids), shot (changes an answer)
local now = 0
local starter: any, core: any
local os = { clock = function(): number return now end }
local task = { wait = function(s: number?): number
    now += s or 0.03
    return s or 0.03
end }
local Enum: any = {
    ScreenInsets = { None = "None" }, ZIndexBehavior = { Sibling = "Sibling" },
}
local Vector2 = { new = function(x: number, y: number): any return { X = x, Y = y } end }
local UDim2 = {
    fromOffset = function(x: number, y: number): any return { offset = { x, y } } end,
    fromScale = function(x: number, y: number): any return { scale = { x, y } } end,
}

-- Where something is in the view, by the Offsets of what it is in, and its size.
local function boxOf(inst: any): (number, number, number, number)
    local x, y = 0, 0
    local at = inst
    while at and at.ClassName ~= "ScreenGui" do
        local offset = at.Position and at.Position.offset or { 0, 0 }
        x += offset[1]
        y += offset[2]
        at = at._parent
    end
    return x, y, inst.AbsoluteSize.X, inst.AbsoluteSize.Y
end
-- Whether Studio draws any of it, as it loads only the images it draws: it shows with all it is in, is in the view, and
-- in every box that clips. What lies over it doesn't matter.
local function isDrawn(inst: any): boolean
    local x, y, w, h = boxOf(inst)
    local at = inst
    while at do
        if at.Visible == false or at.Enabled == false then return false end
        if at.ClassName == "ScreenGui" then
            return at._parent == starter and x < at.AbsoluteSize.X and y < at.AbsoluteSize.Y and x + w > 0 and y + h > 0
        end
        if at.ClipsDescendants then
            local cx, cy, cw, ch = boxOf(at)
            if x >= cx + cw or y >= cy + ch or x + w <= cx or y + h <= cy then return false end
        end
        at = at._parent
    end
    return false
end

local METHODS: any = {}
local Instance: any = {}
local META = {
    __index = function(self: any, key: string): any
        if METHODS[key] then return METHODS[key] end
        if key == "Parent" then return self._parent end
        if key == "IsLoaded" then return isDrawn(self) and not place.broken[self.Image] and now >= place.loadsAt end
        if key == "AbsoluteSize" then
            local size = self.Size
            if self.ClassName == "ScreenGui" then return Vector2.new(place.view.X + place.notch, place.view.Y) end
            return if size and size.offset then Vector2.new(size.offset[1], size.offset[2]) else Vector2.new(0, 0)
        end
        if key == "Image" then return "" end
        return nil
    end,
    __newindex = function(self: any, key: string, value: any)
        if key ~= "Parent" then
            rawset(self, key, value)
            return
        end
        if self._parent then
            local kids = self._parent._kids
            table.remove(kids, table.find(kids, self) :: number)
        end
        rawset(self, "_parent", value)
        if value then table.insert(value._kids, self) end
    end,
}
function Instance.new(class: string): any
    return setmetatable({ ClassName = class, Name = class, Archivable = true, _kids = {} }, META)
end
function METHODS.IsA(self: any, class: string): boolean
    return self.ClassName == class or (class == "GuiObject" and self.ClassName ~= "ScreenGui")
end
function METHODS.GetChildren(self: any): { any }
    return table.clone(self._kids)
end
function METHODS.GetDescendants(self: any): { any }
    local out = {}
    for _, kid in self._kids do
        table.insert(out, kid)
        table.move(kid:GetDescendants(), 1, #kid:GetDescendants(), #out + 1, out)
    end
    return out
end
function METHODS.FindFirstChild(self: any, name: string): any
    for _, kid in self._kids do
        if kid.Name == name then return kid end
    end
    return nil
end
function METHODS.SetAttribute(self: any, name: string, value: any)
    rawset(self, "@" .. name, value)
end
function METHODS.GetAttribute(self: any, name: string): any
    return rawget(self, "@" .. name)
end
function METHODS.GetFullName(self: any): string
    return if self._parent and self._parent ~= game then `{self._parent:GetFullName()}.{self.Name}` else self.Name
end
local function duplicate(self: any): any
    local copy = Instance.new(self.ClassName)
    for key, value in self do
        if string.sub(key, 1, 1) ~= "_" then rawset(copy, key, value) end
    end
    for _, kid in self._kids do
        if kid.Archivable then duplicate(kid).Parent = copy end
    end
    return copy
end
function METHODS.Clone(self: any): any
    return if self.Archivable then duplicate(self) else nil
end
function METHODS.Destroy(self: any)
    self.Parent = nil
    place.destroyed += 1
end

-- make("Frame", "Card", { Visible = true }, { kids })
local function make(class: string, name: string, props: any?, kids: { any }?): any
    local inst = Instance.new(class)
    inst.Name = name
    for key, value in props or {} do inst[key] = value end
    for _, kid in kids or {} do kid.Parent = inst end
    return inst
end

local workspace: any = nil
local RunService: any = {
    IsRunning = function(): boolean return place.running end,
    RenderStepped = { Once = function(_, fn: () -> ()): any
        if place.frames then fn() end
        return { Disconnect = function() end }
    end },
}
game = { GetService = function(_, name: string): any return if name == "StarterGui" then starter else core end }

-- An empty place, Studio drawing it at 1000x500 with a picture px a GUI px.
local function newPlace(guis: { any })
    place = { running = false, frames = true, view = Vector2.new(1000, 500), notch = 0, scale = 1, broken = {}, loadsAt = 0, destroyed = 0, shots = {} }
    now = 0
    playTestsStartedHere = 0
    starter = make("StarterGui", "StarterGui", { ShowDevelopmentGui = true }, guis)
    core = make("CoreGui", "CoreGui", nil, { make("ScreenGui", "GaxiaRbxToolsIsland", { Enabled = true }) })
    workspace = { CurrentCamera = { ViewportSize = place.view } }
end

local function resolvePath(path: string): any
    return starter:FindFirstChild(string.match(path, "^StarterGui%.(.+)$") or "")
end
local function toColor3(v: any): any
    return if type(v) == "string" and string.match(v, "^#%x%x%x%x%x%x$") then v else nil
end

local handlers: { [string]: (any) -> any } = {}
handlers.capture_viewport = function(payload)
    local full = { width = math.floor((place.view.X + place.notch) * place.scale + 0.5), height = math.floor(place.view.Y * place.scale + 0.5) }
    local region = payload.region or { x = 0, y = 0, width = full.width, height = full.height }
    local width = math.min(region.width, full.width, payload.max_width)
    local answer = {
        ok = true, format = "rgba-zstd", source_width = full.width, source_height = full.height,
        frames = { { width = width, height = math.min(region.height, full.height), data = "px" } },
    }
    local gui = starter:FindFirstChild("GaxiaRbxPicture")
    table.insert(place.shots, {
        region = payload.region, max_width = payload.max_width, gui = gui and duplicate(gui), guiArchivable = gui and gui.Archivable,
        island = core:FindFirstChild("GaxiaRbxToolsIsland").Enabled, shown = starter.ShowDevelopmentGui, at = now,
    })
    return if place.shot then place.shot(answer, #place.shots) else answer
end
