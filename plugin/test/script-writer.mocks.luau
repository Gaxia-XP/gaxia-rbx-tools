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
        if studio.update then
            studio.update(s, cb)
        else
            storeVia(s, cb)
        end
    end,
}

local function resolvePath(path: any): any
    return scripts[path]
end
-- The plugin's paths for these fakes are their full names; Address gets the
-- real parentOfNew (run.mjs cuts it in after this file).
local function pathOf(inst: any): string?
    return if inst then inst:GetFullName() else nil
end
local Address: any = {}
-- Instance.new for the script a write creates: its full name follows its parent's.
local Instance = {
    new = function(className: string): any
        local s: any = { ClassName = className, Name = className, Source = "", open = false }
        function s:IsA(class: string): boolean
            return class == "LuaSourceContainer" or class == className
        end
        function s:GetFullName(): string
            return (if self.Parent then self.Parent:GetFullName() .. "." else "") .. self.Name
        end
        return s
    end,
}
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
