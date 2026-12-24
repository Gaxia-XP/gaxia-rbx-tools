-- The script writer (studio-infra-03) against the fakes in
-- script-writer.mocks.luau: writeScriptSource's callback guard, retries,
-- timeouts and .Source fallback; the unsaved-typing check; and the
-- script_write / script_edit / script_revert handlers around them.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end
local function reset()
    studio.update = nil
    studio.calls = 0
    studio.lastCallback = nil
    studio.editing = false -- a call left waiting on the prompt never got to clear it
end
local function has(s: any, part: string): boolean
    return type(s) == "string" and string.find(s, part, 1, true) ~= nil
end

-- readScriptSource / openInEditor ------------------------------------------
local Q = fakeScript("Workspace.Q", "local q = 1\r\nreturn q", true)
Q.editor = "local q = 2\r\nreturn q"
check("read gets the tab's text, as LF", readScriptSource(Q) == "local q = 2\nreturn q" and openInEditor(Q))
Q.noEditorApi = true
check("read falls back to .Source", readScriptSource(Q) == "local q = 1\nreturn q")
Q.open = false
check("closed script isn't open in an editor", not openInEditor(Q))

-- writeScriptSource -------------------------------------------------------
local S = fakeScript("Workspace.S", "local a = 1\nreturn a")
local r = writeScriptSource(S, function()
    return "new", nil
end, fnv1a("local a = 1\nreturn a"), now + 15)
check("write stores and reports both texts", r.before == "local a = 1\nreturn a" and r.after == "new" and S.Source == "new" and r.warning == nil)

r = writeScriptSource(S, function()
    return "newer", nil
end, fnv1a("something else"), now + 15)
check("callback refuses a text with another hash", r.conflict == "new" and S.Source == "new")

reset()
local fails = 2
studio.update = function(s, cb)
    if fails > 0 then
        fails -= 1
        error("editor busy")
    end
    storeVia(s, cb)
end
local t0 = now
r = writeScriptSource(S, function()
    return "v2", nil
end, nil, now + 15)
check("busy editor is retried", studio.calls == 3 and r.after == "v2" and r.warning == nil and now - t0 >= 0.35, studio.calls)

reset()
studio.update = function()
    error("editor busy")
end
r = writeScriptSource(S, function()
    return "v3", nil
end, nil, now + 15)
check("closed script falls back to .Source with a warning", studio.calls == 4 and S.Source == "v3" and has(r.warning, ".Source was set instead"), r.warning)

S.Source = "v3"
r = writeScriptSource(S, function()
    return "v4", nil
end, fnv1a("not v3"), now + 15)
check("the .Source fallback re-checks the hash", r.conflict == "v3" and S.Source == "v3")

S.open, S.editor = true, "v3 -- typed"
r = writeScriptSource(S, function()
    return "v4", nil
end, nil, now + 15)
check("no .Source fallback under an open tab", has(r.error, "open in an editor tab") and S.Source == "v3" and S.editor == "v3 -- typed", r.error)
S.open, S.editor = false, nil

reset()
studio.update = function()
    coroutine.yield() -- the injection prompt is up and nothing answers it
end
r = writeScriptSource(S, function()
    return "late", nil
end, nil, now + 15)
check("a hang before the callback is permission_pending", r.error == "permission_pending" and S.Source == "v3", r.error)
check("a late callback after giving up writes nothing", studio.lastCallback("v3") == nil)

reset()
local intended = nil
studio.update = function(s, cb)
    intended = cb(textOf(s)) -- Studio took the text, then waits on the prompt
    coroutine.yield()
end
r = writeScriptSource(S, function()
    return "taken", nil
end, nil, now + 15)
check("a hang after the callback is write_pending", r.error == "write_pending" and r.intended_hash == fnv1a("taken") and intended == "taken", r.error)

reset()
local n = 0
studio.update = function(s, cb)
    n += 1
    if n == 1 then
        cb(textOf(s))
        error("editor busy")
    end
    coroutine.yield()
end
r = writeScriptSource(S, function()
    return "x", nil
end, nil, now + 15)
check("an earlier attempt's callback doesn't make a later hang write_pending", r.error == "permission_pending", r.error)

reset()
r = writeScriptSource(S, function()
    return "x", nil
end, nil, now + 0.5)
check("no time left: out_of_time, not tried", r.error == "out_of_time" and studio.calls == 0 and S.Source == "v3", r.error)

studio.update = function(s, cb)
    s.Source = cb(textOf(s)) .. "\n"
end
r = writeScriptSource(S, function()
    return "exact", nil
end, nil, now + 15)
check("a stored text that differs is write_mismatch", r.error == "write_mismatch" and r.intended_hash == fnv1a("exact") and r.stored_hash == fnv1a("exact\n"), r.error)
reset()

-- unsavedConflict ---------------------------------------------------------
local U = fakeScript("Workspace.U", "local b = 1\nreturn b", true)
check("open tab without typing is no conflict", unsavedConflict(U, "Workspace.U") == nil)
U.editor = "local b = 1 -- typed\nreturn b"
local c = unsavedConflict(U, "Workspace.U")
check("unsaved typing is a conflict", c and c.error == "source_conflict" and c.current_hash == fnv1a(U.editor) and c.differing[1].now == "local b = 1 -- typed" and c.differing[1].was == "local b = 1")
check("its hint names expected_hash, not force", c and has(c.hint, "current_hash as expected_hash") and not has(c.hint, "force"))
U.open = false
check("closed script is no unsaved conflict", unsavedConflict(U, "Workspace.U") == nil)

-- script_edit -------------------------------------------------------------
-- The user types two lines at the top while the write waits on Studio.
local E = fakeScript("Workspace.E", "a = 1\nb = 2\nc = 3\nd = 4\n")
local typed = false
local function typeOnce(s: any, cb: (string) -> string?)
    if not typed then
        typed = true
        s.Source = "t1 = 1\nt2 = 2\n" .. s.Source
    end
    storeVia(s, cb)
end
studio.update = typeOnce
local res = handlers.script_edit({ path = "Workspace.E", edits = { { start_line = 2, end_line = 3, text = "b = 20\nc = 30" } } })
check("line edits aren't moved onto a changed text", res.error == "source_conflict" and res.expected_hash_source == "read" and E.Source == "t1 = 1\nt2 = 2\na = 1\nb = 2\nc = 3\nd = 4\n", res.error or E.Source)
check("that conflict shows what changed", res.expected_hash == fnv1a("a = 1\nb = 2\nc = 3\nd = 4\n") and res.differing ~= nil and res.differing[1].now == "t1 = 1")

E.Source, typed = "a = 1\nb = 2\nc = 3\nd = 4\n", false
res = handlers.script_edit({ path = "Workspace.E", edits = { { find = "b = 2", replace = "b = 20" } } })
check("find/replace edits are redone on the newer text", res.ok and res.note ~= nil and E.Source == "t1 = 1\nt2 = 2\na = 1\nb = 20\nc = 3\nd = 4\n" and res.hash == fnv1a(E.Source), res.error or E.Source)

E.Source, typed = "a = 1\nb = 2\nc = 3\nd = 4\n", false
res = handlers.script_edit({ path = "Workspace.E", edits = { { find = "b = 2", replace = "b = 20" } }, expected_hash = fnv1a("a = 1\nb = 2\nc = 3\nd = 4\n") })
check("with a hash the change is a conflict, not a merge", res.error == "source_conflict" and res.expected_hash_source == "argument" and E.Source == "t1 = 1\nt2 = 2\na = 1\nb = 2\nc = 3\nd = 4\n")

-- edit warns like write: lintSource's lines on the written text, after the path
reset()
local L = fakeScript("Workspace.L", "local a = 1\nreturn a")
table.insert(LINT_MOCK, "line 1: wait() is deprecated; use task.wait()")
res = handlers.script_edit({ path = "Workspace.L", edits = { { find = "local a = 1", replace = "wait(1)\nlocal a = 1" } } })
table.clear(LINT_MOCK)
check("edit warns like write", res.ok and res.warnings ~= nil and #res.warnings == 1 and res.warnings[1] == "Workspace.L line 1: wait() is deprecated; use task.wait()", res.error or (res.warnings and res.warnings[1]))
res = handlers.script_edit({ path = "Workspace.L", edits = { { find = "return a", replace = "return a + 1" } } })
check("an edit with nothing to warn has no warnings", res.ok and res.warnings == nil, res.error)

-- The callback gets .Source while the tab holds unsaved typing.
reset()
local O = fakeScript("Workspace.O", "local a = 1\nreturn a", true)
O.editor = "local a = 2\nreturn a"
studio.update = function(s, cb)
    storeVia(s, cb, s.Source)
end
res = handlers.script_edit({ path = "Workspace.O", edits = { { find = "return a", replace = "return a * 10" } } })
check("a callback that sees .Source can't drop the tab's typing", res.error == "source_conflict" and O.editor == "local a = 2\nreturn a" and O.Source == "local a = 1\nreturn a" and studio.calls == 3, res.error)

-- force skips the syntax check and the session's hash, never the agent's own.
reset()
local F = fakeScript("Workspace.F", "x = 1")
res = handlers.script_edit({ path = "Workspace.F", force = true, expected_hash = "deadbeef", edits = { { find = "1", replace = "2" } } })
check("force keeps an explicit expected_hash", res.error == "source_conflict" and res.expected_hash_source == "argument" and F.Source == "x = 1", res.error)
res = handlers.script_edit({ path = "Workspace.F", force = true, expected_hash = "deadbeef", expected_hash_source = "session", edits = { { find = "1", replace = "2" } } })
check("force skips the session's hash", res.ok and F.Source == "x = 2", res.error)
res = handlers.script_edit({ path = "Workspace.F", force = true, expected_hash = fnv1a("x = 2"), edits = { { find = "2", replace = "(" } } })
check("force still writes past a syntax error", res.ok and F.Source == "x = (" and res.syntax_error ~= nil, res.error)

-- A miss computes `near` outside UpdateSourceAsync: nothing is called.
reset()
res = handlers.script_edit({ path = "Workspace.F", edits = { { find = "retrun", replace = "x" } } })
check("a missed find never reaches the writer", has(res.error, "text not found") and res.near ~= nil and studio.calls == 0)

-- script_edit_preview (security-04): the edited text, the text it edited
-- and that text's hash; nothing written, nothing recorded.
reset()
local D = fakeScript("Workspace.D", "local m = script.Parent.Util\nreturn m")
res = handlers.script_edit_preview({ path = "Workspace.D", edits = { { find = "script.Parent.Util", replace = "script.Parent.Other" } } })
check("dry run returns the edited text, the text it edited and base_hash", res.dry_run == true and res.path == "Workspace.D" and res.source == "local m = script.Parent.Other\nreturn m"
    and res.base == "local m = script.Parent.Util\nreturn m" and res.base_hash == fnv1a("local m = script.Parent.Util\nreturn m") and res.hash == nil, res.error)
check("dry run names the script's class, and no run_context for a script without one", res.class == "Script" and res.run_context == nil, res.class)
check("dry run writes and records nothing", studio.calls == 0 and D.Source == "local m = script.Parent.Util\nreturn m" and #scriptSnapshots.hashes("Workspace.D") == 0)
res = handlers.script_edit_preview({ path = "Workspace.D", expected_hash = "deadbeef", edits = { { find = "Util", replace = "Other" } } })
check("dry run refuses a stale hash like the real edit", res.error == "source_conflict" and res.expected_hash == "deadbeef" and res.expected_hash_source == "argument" and studio.calls == 0, res.error)
res = handlers.script_edit_preview({ path = "Workspace.D", edits = { { find = "Utill", replace = "Other" } } })
check("dry run refuses a missed find like the real edit", has(res.error, "text not found") and res.near ~= nil and studio.calls == 0, res.error)
res = handlers.script_edit_preview({ path = "Workspace.D", edits = { { find = "return m", replace = "return (" } } })
check("dry run refuses a syntax error like the real edit", has(res.error, "syntax error after the edits") and studio.calls == 0, res.error)
local dry = handlers.script_edit_preview({ path = "Workspace.D", edits = { { find = "Util", replace = "Other" } } })
res = handlers.script_edit({ path = "Workspace.D", expected_hash = dry.base_hash, force = false, edits = { { find = "Util", replace = "Other" } } })
check("the real edit with base_hash stores exactly the judged text", res.ok and D.Source == dry.source and res.hash == fnv1a(dry.source), res.error)
-- The script changes between the dry run and the real edit: a conflict, not a merge.
dry = handlers.script_edit_preview({ path = "Workspace.D", edits = { { find = "return m", replace = "return m, 1" } } })
D.Source = "local m = 123456\nreturn m"
res = handlers.script_edit({ path = "Workspace.D", expected_hash = dry.base_hash, edits = { { find = "return m", replace = "return m, 1" } } })
check("a change after the dry run is a source_conflict", res.error == "source_conflict" and D.Source == "local m = 123456\nreturn m", res.error)
-- force: the dry run writes past a syntax error; the real edit holds base_hash and still does.
D.Source = "x = 1"
dry = handlers.script_edit_preview({ path = "Workspace.D", force = true, edits = { { find = "1", replace = "(" } } })
check("a forced dry run gives the text with the syntax error", dry.dry_run == true and dry.source == "x = (", dry.error)
res = handlers.script_edit({ path = "Workspace.D", expected_hash = dry.base_hash, force = true, edits = { { find = "1", replace = "(" } } })
check("the forced real edit stores it under the same hash", res.ok and D.Source == "x = (", res.error)
-- Only the separate command previews: a dry_run field on script_edit is ignored (an old plugin
-- answers script_edit_preview with "unknown command" and edits nothing).
res = handlers.script_edit({ path = "Workspace.D", dry_run = true, force = true, edits = { { find = "(", replace = "2" } } })
check("script_edit has no dry_run flag", res.ok and res.dry_run == nil and D.Source == "x = 2", res.error)

-- script_revert -----------------------------------------------------------
reset()
local R = fakeScript("Workspace.R", "v = 1")
res = handlers.script_revert({ path = "Workspace.R", to_hash = fnv1a("v = 0") })
check("not_cached lists nothing for a new path", res.error == "not_cached" and #res.cached_hashes == 0 and has(res.hint, "plugin reloads"))
res = handlers.script_edit({ path = "Workspace.R", edits = { { find = "1", replace = "2" } } })
check("an edit caches both texts", res.ok and res.previous_hash == fnv1a("v = 1") and res.hash == fnv1a("v = 2"), res.error)
res = handlers.script_revert({ path = "Workspace.R", to_hash = "00000000" })
check("not_cached lists the cached hashes, newest first", res.error == "not_cached" and res.cached_hashes[1] == fnv1a("v = 2") and res.cached_hashes[2] == fnv1a("v = 1"))
-- The user edits by hand; a new server process (no session hash) asks to revert.
R.Source = "v = 2 -- the user's change"
res = handlers.script_revert({ path = "Workspace.R", to_hash = fnv1a("v = 1") })
check("revert with no hash refuses a text the plugin never saw", res.error == "source_conflict" and res.expected_hash_source == "snapshot" and res.expected_hash == fnv1a("v = 2") and R.Source == "v = 2 -- the user's change", res.error)
check("that conflict diffs against the newest cached text", res.differing ~= nil and res.differing[1].was == "v = 2" and res.differing[1].now == "v = 2 -- the user's change")
check("revert's conflict hint works without force", has(res.hint, "current_hash as expected_hash") and not has(res.hint, "force"))
res = handlers.script_revert({ path = "Workspace.R", to_hash = fnv1a("v = 1"), expected_hash = fnv1a(R.Source) })
check("passing current_hash reverts over it", res.ok and R.Source == "v = 1" and res.hash == fnv1a("v = 1") and res.previous_hash == fnv1a("v = 2 -- the user's change"), res.error)
res = handlers.script_revert({ path = "Workspace.R", to_hash = fnv1a("v = 1") })
check("revert to the text it holds is unchanged", res.ok and res.unchanged == true)
res = handlers.script_revert({ path = "Workspace.R", to_hash = fnv1a("v = 2") })
check("revert with no hash runs over a text the plugin saw", res.ok and R.Source == "v = 2", res.error)
res = handlers.script_revert({ path = "Workspace.R", to_hash = fnv1a("v = 1"), expected_hash = fnv1a("v = 1") })
check("revert with a stale expected_hash is refused", res.error == "source_conflict" and res.expected_hash_source == "argument" and R.Source == "v = 2")

-- script_write ------------------------------------------------------------
reset()
local W = fakeScript("Workspace.W", "old = 1")
typed = false
studio.update = function(s, cb)
    if not typed then
        typed = true
        s.Source = "old = 1 -- typed"
    end
    storeVia(s, cb)
end
res = handlers.script_write({ items = { { path = "Workspace.W", source = "new = 1" } } })
check("a write with no hash keeps typing that lands while it waits", res.ok == false and res.errors[1].error == "source_conflict" and res.errors[1].expected_hash_source == "read" and W.Source == "old = 1 -- typed", res.errors and res.errors[1].error)

reset()
local A = fakeScript("Workspace.A", "a = 1")
local B = fakeScript("Workspace.B", "b = 1")
res = handlers.script_write({
    force = true,
    items = { { path = "Workspace.A", source = "a = 2", expected_hash = fnv1a("a = 0") }, { path = "Workspace.B", source = "b = (" } },
})
check("force on the call keeps each item's own expected_hash", A.Source == "a = 1" and res.errors[1].error == "source_conflict" and res.errors[1].index == 1)
check("force still writes the item with a syntax error", B.Source == "b = (" and res.written[1].path == "Workspace.B" and res.written[1].syntax_error ~= nil)

reset()
local T1, T2, T3 = fakeScript("Workspace.T1", "t = 1"), fakeScript("Workspace.T2", "t = 2"), fakeScript("Workspace.T3", "t = 3")
studio.update = function(s, cb)
    if s == T1 then
        now += 24.5 -- the first item takes nearly all of the call's 25 s
    end
    storeVia(s, cb)
end
res = handlers.script_write({ items = { { path = "Workspace.T1", source = "t = 10" }, { path = "Workspace.T2", source = "t = 20" }, { path = "Workspace.T3", source = "t = 30" } } })
check("items past the call's time are out_of_time, not permission_pending",
    T1.Source == "t = 10" and res.errors[1].index == 2 and res.errors[1].error == "out_of_time" and res.errors[2].error == "out_of_time" and T2.Source == "t = 2" and studio.calls == 1,
    res.errors and res.errors[1].error)

reset()
local P1, P2 = fakeScript("Workspace.P1", "p = 1"), fakeScript("Workspace.P2", "p = 2")
studio.update = function(s, cb)
    if s == P1 then
        coroutine.yield()
    end
    storeVia(s, cb)
end
res = handlers.script_write({ items = { { path = "Workspace.P1", source = "p = 10" }, { path = "Workspace.P2", source = "p = 20" } } })
check("one item on the prompt: the rest aren't tried", res.errors[1].error == "permission_pending" and res.errors[2].error == "permission_pending" and P2.Source == "p = 2" and studio.calls == 1)

reset()
studio.update = function(s, cb)
    if s == P1 then
        cb(textOf(s))
        coroutine.yield()
    end
    storeVia(s, cb)
end
res = handlers.script_write({ items = { { path = "Workspace.P1", source = "p = 10" }, { path = "Workspace.P2", source = "p = 20" } } })
check("write_pending names the text that may still land",
    res.errors[1].error == "write_pending" and res.errors[1].intended_hash == fnv1a("p = 10") and res.errors[2].error == "permission_pending" and P2.Source == "p = 2")

-- Long scripts: Studio refuses a plugin's .Source of 200000 characters or more ----
reset()
local BIG = string.rep("x = 1\n", 40000) -- 240000 characters
local SMALL = string.rep("x = 1\n", 33333) -- 199998 characters
scripts["Workspace"] = {
    Name = "Workspace",
    GetFullName = function()
        return "Workspace"
    end,
    FindFirstChild = function(_, name: string)
        return scripts["Workspace." .. name]
    end,
}
res = handlers.script_write({ items = { { path = "Workspace.Big", type = "ModuleScript", source = BIG } } })
local Big = scripts["Workspace.Big"]
check("a new script over 200k characters is written whole, through the editor",
    res.ok and Big ~= nil and #Big.Source == 240000 and Big.Source == BIG and studio.calls == 1 and res.written[1].hash == fnv1a(BIG),
    res.errors and res.errors[1] and res.errors[1].error)
reset()
res = handlers.script_write({ items = { { parent = "Workspace", name = "Small", type = "ModuleScript", source = SMALL } } })
check("a new script under the limit still takes .Source", res.ok and scripts["Workspace.Small"].Source == SMALL and studio.calls == 0)
reset()
res = handlers.script_write({ items = { { path = "Workspace.Big", source = BIG .. "y = 2\n" } } })
check("an existing script over 200k characters is overwritten whole", res.ok and Big.Source == BIG .. "y = 2\n", res.errors and res.errors[1].error)
reset()
studio.update = function()
    coroutine.yield()
end
res = handlers.script_write({ items = { { path = "Workspace.Hung", source = BIG } } })
check("a long new script waiting on the prompt isn't placed", res.errors[1].error == "permission_pending" and scripts["Workspace.Hung"] == nil, res.errors[1].error)
-- A long text yields while it is written: what changed at the path meanwhile is seen before placing.
reset()
local other: any = nil
studio.update = function(s, cb)
    other = other or fakeScript("Workspace.Taken", "theirs = 1")
    storeVia(s, cb)
end
res = handlers.script_write({ items = { { path = "Workspace.Taken", source = BIG } } })
check("a long new script isn't placed beside one that appeared at its path meanwhile",
    not res.ok and has(res.errors[1].error, "changed in Studio") and scripts["Workspace.Taken"] == other and other.Source == "theirs = 1")
reset()
local parentName = "Workspace.Folder"
scripts["Workspace.Folder"] = {
    Name = "Folder",
    GetFullName = function()
        return parentName
    end,
    FindFirstChild = function()
        return nil
    end,
}
studio.update = function(s, cb)
    parentName = "Folder" -- deleted: its full name no longer starts at a service
    storeVia(s, cb)
end
res = handlers.script_write({ items = { { parent = "Workspace.Folder", name = "Lost", source = BIG } } })
check("a long new script isn't placed in a parent that was moved or deleted meanwhile",
    not res.ok and has(res.errors[1].error, "changed in Studio") and scripts["Folder.Lost"] == nil)
reset()
studio.update = function()
    error("busy")
end
local lone = Instance.new("ModuleScript")
local bad = setNewSource(lone, BIG, now + WRITE_SECONDS)
check("a long text the editor refuses is an error, never cut short", bad ~= nil and has(bad.error, "max length (200000)") and lone.Source == "", bad and bad.error)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then
    error("tests failed")
end
