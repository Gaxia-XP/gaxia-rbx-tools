-- Studio's undo history for undo-text.test.luau, after script-writer.mocks.luau, as measured in Studio on
-- 2026-12-28: it holds no script text, a step that changed nothing else is not made, and OnUndo and OnRedo
-- fire at the next yield, not inside Undo().
local history = { undo = {} :: { string }, redo = {} :: { string }, shown = {} :: { string }, events = {} :: { () -> () }, changed = false, recording = nil :: string? }
local function signal(): any
    local handlers: { any } = {}
    return {
        Connect = function(_: any, fn: any)
            table.insert(handlers, fn)
        end,
        later = function(step: string)
            for _, fn in handlers do
                table.insert(history.events, function()
                    fn(step)
                end)
            end
        end,
    }
end
local function step(from: { string }, to: { string }, told: any)
    local name = table.remove(from)
    if name then
        table.insert(to, name)
        told.later(name)
    end
end
local ChangeHistoryService: any = {
    OnUndo = signal(),
    OnRedo = signal(),
    TryBeginRecording = function(_: any, name: string, display: string?): string?
        if history.recording then
            return nil
        end
        history.recording, history.changed = name, false
        table.insert(history.shown, display or name)
        return name
    end,
    FinishRecording = function(_: any, name: string, op: any)
        history.recording = nil
        if op == "Commit" and history.changed then
            table.insert(history.undo, name)
            table.clear(history.redo)
        end
    end,
    GetCanUndo = function(): (boolean, string?)
        return #history.undo > 0, history.undo[#history.undo]
    end,
    GetCanRedo = function(): (boolean, string?)
        return #history.redo > 0, history.redo[#history.redo]
    end,
}
function ChangeHistoryService.Undo()
    step(history.undo, history.redo, ChangeHistoryService.OnUndo)
end
function ChangeHistoryService.Redo()
    step(history.redo, history.undo, ChangeHistoryService.OnRedo)
end
local Enum: any = { FinishRecordingOperation = { Commit = "Commit", Cancel = "Cancel" } }

local serverScripts: any = { attributes = {} }
function serverScripts:SetAttribute(name: string, value: any)
    self.attributes[name] = value
    history.changed = true
end
local game: any = {
    GetService = function(_: any, name: string): any
        assert(name == "ServerScriptService", name)
        return serverScripts
    end,
}

-- What waited for a yield runs at the next one.
local plainWait = task.wait
task.wait = function(t: number?): number?
    local events = history.events
    history.events = {}
    for _, fn in events do
        fn()
    end
    return plainWait(t)
end

local warned: { string } = {}
local function warn(...: any)
    table.insert(warned, table.concat({ ... }, " "))
end
