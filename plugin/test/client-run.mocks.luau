-- Fakes for the client_code tests (client-run.test.luau). They are locals
-- declared before the run section's code is cut in, so that code calls them:
-- instances whose Parent keeps their parent's children, the services the
-- handler reaches, task.spawn/wait, and a StudioTestService whose
-- ExecutePlayModeAsync calls `studio.play()` (what happens during the play
-- test) and returns its result.
local handlers: any = {}

local function fakeInstance(class: string, name: string?): any
    local data: any = { ClassName = class, Name = name or class, Archivable = true, kids = {}, waits = {} }
    local inst = setmetatable({}, {
        __index = data,
        __newindex = function(self: any, key: string, value: any)
            if key == "Parent" then
                local old = data.Parent
                if old then
                    local i = table.find(old.kids, self)
                    if i then
                        table.remove(old.kids, i)
                    end
                end
                if value then
                    table.insert(value.kids, self)
                end
            end
            data[key] = value
        end,
    })
    function data.IsA(_self: any, c: string): boolean
        return c == data.ClassName or (c == "BaseScript" and (data.ClassName == "Script" or data.ClassName == "LocalScript"))
    end
    function data.GetChildren(_self: any): { any }
        return table.clone(data.kids)
    end
    function data.FindFirstChild(_self: any, n: string): any
        for _, c in data.kids do
            if c.Name == n then
                return c
            end
        end
        return nil
    end
    function data.FindFirstChildOfClass(_self: any, cl: string): any
        for _, c in data.kids do
            if c.ClassName == cl then
                return c
            end
        end
        return nil
    end
    -- WaitForChild never waits here: it records the call and looks once.
    function data.WaitForChild(self: any, n: string, timeout: number?): any
        table.insert(data.waits, { name = n, timeout = timeout })
        return self:FindFirstChild(n)
    end
    function data.Destroy(self: any)
        self.Parent = nil
        data.destroyed = true
    end
    function data.GetFullName(_self: any): string
        return data.Name
    end
    return inst
end

-- The open place: the containers the handler uses.
local place: any = {
    sss = fakeInstance("ServerScriptService"),
    starterPlayer = fakeInstance("StarterPlayer"),
    rs = fakeInstance("ReplicatedStorage"),
}
place.sps = fakeInstance("StarterPlayerScripts")
place.sps.Parent = place.starterPlayer

local game: any = {
    GetService = function(_self: any, name: string): any
        if name == "ServerScriptService" then
            return place.sss
        elseif name == "StarterPlayer" then
            return place.starterPlayer
        elseif name == "ReplicatedStorage" then
            return place.rs
        elseif name == "CoreGui" then
            return { SetAttribute = function() end }
        end
        error("no fake service " .. name)
    end,
}

-- Instance.new: unlike Studio's, a new object starts with Archivable = false,
-- so a test sees whether the handler sets it (Play copies only archivable
-- objects into the test). A BindableEvent fires and waits as no-ops.
local Instance = {
    new = function(class: string): any
        local inst = fakeInstance(class)
        inst.Archivable = false
        if class == "BindableEvent" then
            inst.Event = { Wait = function() end }
            inst.Fire = function() end
        end
        return inst
    end,
}

-- task.spawn runs its function at once as a coroutine (it may yield, as a
-- fake play test does); task.wait returns at once.
local task = {
    spawn = function(fn: any)
        local ok, err = coroutine.resume(coroutine.create(fn))
        if not ok then
            error(err, 0)
        end
    end,
    wait = function(_t: number?) end,
}

-- JSONEncode keeps the value and answers a token; JSONDecode gives the value of a token back.
local guids = 0
local jsonValues: { any } = {}
local HttpService = {
    GenerateGUID = function(_self: any, _braces: boolean): string
        guids += 1
        return "GUID-" .. guids
    end,
    JSONEncode = function(_self: any, value: any): string
        table.insert(jsonValues, value)
        return "json:" .. #jsonValues
    end,
    JSONDecode = function(_self: any, text: string): any
        local value = jsonValues[tonumber(string.sub(text, 6)) or 0]
        if value == nil then
            error("not JSON: " .. tostring(text))
        end
        return value
    end,
}

-- plugin settings, shared by the edit and play copies
local studioId = "window-A"
local settings: { [string]: any } = {}
local plugin = {
    SetSetting = function(_self: any, key: string, value: any)
        settings[key] = value
    end,
}

local RunService = {
    running = false,
    IsRunning = function(self: any): boolean
        return self.running
    end,
}

-- `studio.play(mode)` runs while the fake play test runs; its return is the
-- EndTest table. `studio.args` keeps the test args of the last start.
local studio: any = { plays = 0 }
local StudioTestService = {
    ExecutePlayModeAsync = function(_self: any, args: any): any
        studio.plays += 1
        studio.args = args
        return studio.play("play")
    end,
    ExecuteRunModeAsync = function(_self: any, args: any): any
        studio.plays += 1
        studio.args = args
        return studio.play("run")
    end,
}
