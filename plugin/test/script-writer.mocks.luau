-- Fakes for the script writer tests (script-writer.test.luau). They are
-- locals declared before the plugin code is cut in, so that code calls them:
-- a clock that only moves when the code waits, task.spawn/task.wait over
-- coroutines, script instances, and a ScriptEditorService whose
-- UpdateSourceAsync a test scripts per call (`studio.update`).
local now = 0
local os = {
    clock = function()
        return now
    end,
    time = function()
        return 1
    end,
}
local task = {
    -- Runs `fn` at once; a coroutine that yields (a hung UpdateSourceAsync) just stays suspended.
    spawn = function(fn: (...any) -> ...any, ...: any)
        local co = coroutine.create(fn)
        local ok, err = coroutine.resume(co, ...)
        if not ok then
            error(err)
        end
        return co
    end,
    wait = function(t: number?)
        now += t or 0.03
        return t
    end,
}

-- A script: `Source` is the saved text; `editor` is an open tab's text when it differs.
local scripts: { [string]: any } = {}
local function fakeScript(path: string, source: string, open: boolean?): any
    local s: any = { Name = string.match(path, "[^.]+$"), ClassName = "Script", Source = source, open = open == true, Parent = {} }
    function s:IsA(class: string): boolean
        return class == "LuaSourceContainer" or class == "BaseScript" or class == "Script"
    end
    function s:GetFullName(): string
        return path
    end
    function s:IsDescendantOf(): boolean
        return s.Parent ~= nil
    end
    scripts[path] = s
    return s
end
local function textOf(s: any): string
    return if s.open and s.editor then s.editor else s.Source
end

-- How the fake UpdateSourceAsync behaves: studio.update(s, cb) replaces it
-- for a test; `calls` counts calls and `lastCallback` keeps the last callback.
local studio: any = { calls = 0 }
local function storeVia(s: any, cb: (string) -> string?, give: string?)
    local new = cb(give or textOf(s))
    if new ~= nil then
        if s.open then
            s.editor = new
        else
            s.Source = new
        end
    end
end
local ScriptEditorService = {
    GetEditorSource = function(_, s: any): string
        if s.noEditorApi then
            error("GetEditorSource is not available")
        end
        return textOf(s)
    end,
    FindScriptDocument = function(_, s: any): any
        return if s.open then {} else nil
    end,
    UpdateSourceAsync = function(_, s: any, cb: (string) -> string?)
        studio.calls += 1
        studio.lastCallback = cb
        studio.editing = true
        local ok, err = pcall(function()
            if studio.update then
                studio.update(s, cb)
            else
                storeVia(s, cb)
            end
        end)
        studio.editing = false
        if not ok then
            error(err, 0)
        end
    end,
}

-- Instance.new for the scripts script write creates. As in Studio, a plugin
-- can't set .Source to 200000 characters or more; UpdateSourceAsync can.
-- Parenting one files it under its full name, so resolvePath finds it.
local Instance = {
    new = function(className: string): any
        local raw: any = { ClassName = className, Name = className, Source = "", open = false }
        local proxy: any = nil
        function raw.IsA(_, class: string): boolean
            return class == "LuaSourceContainer" or class == className
        end
        function raw.GetFullName(): string
            return raw.fullName or raw.Name
        end
        function raw.Destroy()
            raw.destroyed = true
        end
        proxy = setmetatable({}, {
            __index = raw,
            __newindex = function(_, k: string, v: any)
                if k == "Source" and #v >= 200000 and not studio.editing then
                    error(`Unable to assign property Source. Provided string length ({#v}) is greater than or equal to max length (200000)`)
                end
                if k == "Parent" then
                    raw.fullName = v:GetFullName() .. "." .. raw.Name
                    scripts[raw.fullName] = proxy
                end
                raw[k] = v
            end,
        })
        return proxy
    end,
}

local function resolvePath(path: any): any
    return scripts[path]
end
local function withRecording(_name: string, fn: () -> any): any
    return fn()
end
local function placementWarning(_inst: any): string?
    return nil
end
-- what lintSource reports for any text: nothing unless a test fills it
local LINT_MOCK: { string } = {}
local function lintSource(_source: string): { string }
    return table.clone(LINT_MOCK)
end
local handlers: { [string]: (any) -> any } = {}
