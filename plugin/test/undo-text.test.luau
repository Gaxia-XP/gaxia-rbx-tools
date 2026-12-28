-- instance undo and redo over steps that wrote script text, and the user's own Ctrl+Z over them.
local passed, failed = 0, 0
local function check(name: string, ok: any, detail: any?)
    if ok then
        passed += 1
    else
        failed += 1
        print(`FAIL {name}{if detail ~= nil then ": " .. tostring(detail) else ""}`)
    end
end
local function write(path: string, source: string): any
    return handlers.script_write({ items = { { path = path, source = source } } })
end
-- A step that changes something Studio records itself.
local function otherStep(name: string)
    withRecording(name, function()
        history.changed = true
        return nil
    end)
end
local function reset(path: string, source: string): any
    history.undo, history.redo, history.events = {}, {}, {}
    return fakeScript(path, source)
end
local function plain(list: { string }): string
    local out = {}
    for i, name in list do
        out[i] = string.gsub(name, " ~.*$", "")
    end
    return table.concat(out, "|")
end

do
    local s = reset("ServerScriptService.Main", "print('v1')")
    otherStep("MCP instance create")
    write("ServerScriptService.Main", "print('v2')")
    check("a text-only write is a step of its own", plain(history.undo) == "MCP instance create|MCP script write", plain(history.undo))
    check("the step shows its plain name in Studio", history.shown[#history.shown] == "MCP script write", history.shown[#history.shown])
    check("nothing is left behind on the service", next(serverScripts.attributes) == nil)
    local r = handlers.undo({})
    check("undo: the text is back", s.Source == "print('v1')", s.Source)
    check("undo: the step before it stays", r.ok and r.undone == 1 and plain(history.undo) == "MCP instance create", plain(history.undo))
    local got = r.scripts and r.scripts[1]
    check("undo: names the script and its hashes", got and got.path == "ServerScriptService.Main" and got.hash == fnv1a("print('v1')") and got.previous_hash == fnv1a("print('v2')"), got and got.path)
    check("undo: nothing left out", r.not_restored == nil)
    r = handlers.redo({})
    check("redo: the new text is back", r.ok and r.redone == 1 and s.Source == "print('v2')" and r.scripts[1].hash == fnv1a("print('v2')"), s.Source)
    ChangeHistoryService.Undo()
    task.wait()
    check("the user's Ctrl+Z puts the text back too", s.Source == "print('v1')", s.Source)
    ChangeHistoryService.Redo()
    ChangeHistoryService.Undo()
    ChangeHistoryService.Redo()
    task.wait()
    check("a quick redo, undo, redo ends on the new text", s.Source == "print('v2')", s.Source)
end

do
    local s = reset("ServerScriptService.Main", "a")
    local other = fakeScript("ServerScriptService.Other", "x")
    write("ServerScriptService.Main", "return 1")
    handlers.script_write({ items = {
        { path = "ServerScriptService.Main", source = "return 2" },
        { path = "ServerScriptService.Other", source = "return 9" },
        { path = "ServerScriptService.Main", source = "return 3" },
    } })
    local r = handlers.undo({})
    check("two writes to one script in a step: back to the text before both", s.Source == "return 1" and other.Source == "x", s.Source)
    check("each script is named once", #r.scripts == 2, #r.scripts)
    handlers.redo({})
    r = handlers.undo({ count = 2 })
    check("two steps: back to the first text", r.undone == 2 and s.Source == "a", s.Source)
    local n = 0
    for _, e in r.scripts do
        n += if e.path == "ServerScriptService.Main" then 1 else 0
        check(`two steps: {e.path} has its present hash`, e.hash == fnv1a(textOf(scripts[e.path])), e.hash)
    end
    check("two steps: a script in both is named once", n == 1, n)
end

do
    local s = reset("ServerScriptService.Main", "return 1")
    write("ServerScriptService.Main", "return 2")
    s.Source = "return 'typed by hand'"
    local r = handlers.undo({})
    check("typed over since: left as it is", s.Source == "return 'typed by hand'", s.Source)
    check("typed over since: said so", r.scripts == nil and #r.not_restored == 1 and r.not_restored[1].path == "ServerScriptService.Main" and r.not_restored[1].error == "changed_since", r.not_restored and r.not_restored[1].error)
end

do
    local s = reset("ServerScriptService.Main", "return 1")
    write("ServerScriptService.Main", "return 2")
    studio.update = function()
        error("Studio is busy")
    end
    s.open = true
    s.editor = "return 2"
    local r = handlers.undo({})
    studio.update = nil
    check("a write Studio refuses is reported", textOf(s) == "return 2" and r.not_restored and string.find(r.not_restored[1].error, "couldn't write", 1, true), r.not_restored and r.not_restored[1].error)
    local left = r.not_restored[1]
    check("a refused write doesn't say to call undo again", string.find(left.hint, "already undone", 1, true) and not string.find(left.hint, "^Retry"), left.hint)
    check("a refused write: the text can still be reverted to", left.wanted_hash == fnv1a("return 1") and scriptSnapshots.get("ServerScriptService.Main", left.wanted_hash) == "return 1", left.wanted_hash)
    check("a refused write is told in the Output too", #warned > 0 and string.find(warned[#warned], "ServerScriptService.Main", 1, true), warned[#warned])
end

do
    local s = reset("ServerScriptService.Main", "return 1")
    otherStep("MCP instance set")
    local calls = studio.calls
    local r = handlers.undo({})
    check("no script text: the answer is as before", r.ok and r.undone == 1 and r.scripts == nil and r.not_restored == nil and r.note == nil and studio.calls == calls)
    write("ServerScriptService.Main", "return 2")
    s.Parent = nil -- deleted since
    r = handlers.undo({})
    check("a script that left the place some other way is told", s.Source == "return 2" and r.undone == 1 and r.scripts == nil and r.not_restored[1].error == "not_in_place" and r.not_restored[1].path == "ServerScriptService.Main", s.Source)
end

do
    -- quick Ctrl+Z over an edit and the script's creation: the creation is undone while the text is still on its way
    local s = reset("ServerScriptService.Main", "return 1")
    write("ServerScriptService.Main", "return 2")
    ChangeHistoryService.Undo()
    s.Parent = nil
    task.wait()
    check("a script a later undo took out gets its text too", s.Source == "return 1", s.Source)
end

do
    -- 30 steps undone, then 20 new ones: the 20 left before them must still have their texts
    local s = reset("ServerScriptService.Main", "return 0")
    for i = 1, 50 do
        write("ServerScriptService.Main", `return {i}`)
    end
    handlers.undo({ count = 30 })
    for i = 1, 20 do
        write("ServerScriptService.Main", `return 'n{i}'`)
    end
    local r = handlers.undo({ count = 40 })
    check("steps that redo can't reach take no room", r.undone == 40 and s.Source == "return 0" and r.not_restored == nil, s.Source)
end

do
    -- a write that began outside a step, still waiting when another command opens one
    local s = reset("ServerScriptService.Main", "return 1")
    studio.update = function(inst: any, cb: any)
        undoTexts.open = {}
        inst.Source = cb(inst.Source)
    end
    writeScriptSource(s, function()
        return "return 2", nil
    end, nil, os.clock() + 15)
    studio.update = nil
    check("a write isn't filed under a step opened after it began", undoTexts.open and #undoTexts.open == 0, undoTexts.open and #undoTexts.open)
    undoTexts.open = nil
end

do
    -- a write that ends after the step it began in was kept
    local s = reset("ServerScriptService.Main", "return 1")
    local late = {}
    undoTexts.open = late
    studio.update = function(inst: any, cb: any)
        inst.Source = cb(inst.Source)
        undoTexts.open = nil
    end
    writeScriptSource(s, function()
        return "return 2", nil
    end, nil, os.clock() + 15)
    studio.update = nil
    check("a step that is over takes no more texts", #late == 0, #late)
end

do
    local s = reset("ServerScriptService.Main", "return 0")
    write("ServerScriptService.Main", "return 1")
    write("ServerScriptService.Main", "return 2")
    local r = handlers.undo({ count = 2 })
    check("two steps: previous_hash is the text before the call", #r.scripts == 1 and r.scripts[1].previous_hash == fnv1a("return 2") and r.scripts[1].hash == fnv1a("return 0"), r.scripts[1].previous_hash)
    handlers.redo({ count = 2 })
    s.open = true
    s.editor = "return 2"
    studio.update = function()
        error("Studio is busy")
    end
    r = handlers.undo({ count = 2 })
    check("a refused write ends the call at its step", r.undone == 1 and #r.not_restored == 1 and #history.undo == 1, r.undone)
    studio.update = nil
    handlers.redo({})
    r = handlers.undo({ count = 2 })
    check("redo, then undo, is a retry that works", r.undone == 2 and textOf(s) == "return 0" and r.not_restored == nil, textOf(s))
end

do
    -- more scripts than half the snapshot cache, none of them writable
    local items = {}
    reset("ServerScriptService.S1", "return 'old 1'")
    for i = 1, 20 do
        fakeScript(`ServerScriptService.S{i}`, `return 'old {i}'`)
        items[i] = { path = `ServerScriptService.S{i}`, source = `return 'new {i}'` }
    end
    handlers.script_write({ items = items })
    for i = 1, 20 do
        local s = scripts[`ServerScriptService.S{i}`]
        s.open, s.editor = true, s.Source
    end
    studio.update = function()
        error("Studio is busy")
    end
    local r = handlers.undo({})
    studio.update = nil
    local cached = 0
    for _, e in r.not_restored do
        cached += if scriptSnapshots.get(e.path, e.wanted_hash) then 1 else 0
    end
    check("every script that was missed can be reverted", #r.not_restored == 20 and cached == 20, cached)
end

do
    local s = reset("ServerScriptService.Main", "return 1")
    write("ServerScriptService.Main", "return 2")
    local read = readScriptSource
    readScriptSource = function()
        return nil
    end
    local r = handlers.undo({})
    readScriptSource = read
    check("a script that can't be read is not called restored", r.scripts == nil and r.not_restored[1].error == "unreadable" and s.Source == "return 2", r.not_restored and r.not_restored[1].error)
end

do
    local s = reset("ServerScriptService.Main", "return 0")
    local ok = pcall(withRecording, "MCP failing", function()
        local r = writeScriptSource(s, function()
            return "return 1", nil
        end, nil, os.clock() + 15)
        assert(r.after == "return 1")
        error("stop", 0)
    end)
    check("a step that fails is no step", not ok and #history.undo == 0)
    check("a step that fails leaves no texts open", undoTexts.open == nil)
end

do
    local s = reset("ServerScriptService.Main", "return 0")
    for i = 1, 52 do
        write("ServerScriptService.Main", `return {i}`)
    end
    local r = handlers.undo({ count = 50 })
    check("50 steps can be taken back at once", r.undone == 50 and s.Source == "return 2" and r.not_restored == nil, s.Source)
    r = handlers.undo({})
    check("an older step says its text is no longer kept", r.undone == 1 and s.Source == "return 2" and r.not_restored and r.not_restored[1].error == "not_kept", r.not_restored and r.not_restored[1].error)
    local big = string.rep("-", undoTexts.maxBytes // 2 + 1)
    write("ServerScriptService.Main", big)
    check("texts over the limit are let go", undoTexts.bytes <= undoTexts.maxBytes, undoTexts.bytes)
end

do
    reset("ServerScriptService.Main", "return 0")
    table.insert(history.undo, "[HUD #a1b2c3] MCP script write ~0a0b0c0d-7")
    local r = handlers.undo({})
    check("a step from before a plugin reload is pointed out", r.undone == 1 and r.note ~= nil and r.scripts == nil)
    table.insert(history.undo, "Move")
    r = handlers.undo({})
    check("the user's own step has no note", r.undone == 1 and r.note == nil)
end

-- a shared Studio: only the caller's steps, and what was put back before the refusal is still told
do
    local s = reset("ServerScriptService.Main", "return 1")
    local HUD = { id = "s1", label = "HUD", tag = "a1b2c3", shared = true }
    otherStep("[Map #d4e5f6] MCP build")
    sessionByThread[coroutine.running()] = HUD
    write("ServerScriptService.Main", "return 2")
    local r = handlers.undo({ count = 2 })
    sessionByThread[coroutine.running()] = nil
    check("shared: stops at a foreign step", r.error == "UNDO_NOT_YOURS" and r.undone == 1 and r.ok == nil, r.error)
    check("shared: the foreign step is named without its number", r.newest_step == "[Map #d4e5f6] MCP build", r.newest_step)
    check("shared: the text it did put back is told", s.Source == "return 1" and r.scripts and r.scripts[1].path == "ServerScriptService.Main", s.Source)
end

print(`undotext: {passed} passed, {failed} failed`)
if failed > 0 then
    error("undo text tests failed", 0)
end
