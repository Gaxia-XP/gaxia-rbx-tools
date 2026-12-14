-- Script sync's apply-time checks, against the fakes in sync-watch.mocks.luau:
-- which reference a rebuild may point at its new copy (syncRefFits: a Weld's
-- Part1 can't hold a Folder, so the rebuild is refused before any swap), and
-- which script in a model holds editor text not yet in its Source
-- (syncUnsavedScript: a rebuild would take that text away with the old copy).
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end

-- What each reference property can hold.
do
    local weld = fakeInstance("Weld")
    check("a Weld's Part1 can point at a Part", syncRefFits(weld, "Part1", fakeInstance("Part")))
    check("a Weld's Part1 can point at a MeshPart", syncRefFits(weld, "Part0", fakeInstance("MeshPart")))
    check("a Weld's Part1 can't point at a Folder", not syncRefFits(weld, "Part1", fakeInstance("Folder")))
    check("an ObjectValue's Value takes any instance", syncRefFits(fakeInstance("ObjectValue"), "Value", fakeInstance("Folder")))
    check("a Beam's Attachment0 needs an Attachment", syncRefFits(fakeInstance("Beam"), "Attachment0", fakeInstance("Attachment")) and not syncRefFits(fakeInstance("Beam"), "Attachment0", fakeInstance("Part")))
    check("a property the list doesn't name never fits", not syncRefFits(weld, "C0", fakeInstance("Part")))
end

-- Editor text against Source. The fake editor answers with the text set for a
-- script, else its Source; `broken` makes GetEditorSource throw (no editor).
local editorText: { [any]: string } = {}
local broken: { [any]: boolean } = {}
ScriptEditorService = {
    GetEditorSource = function(_, s: any): string
        if broken[s] then
            error("no document")
        end
        return editorText[s] or s.Source
    end,
}
local function script(class: string, source: string, children: { any }?): any
    local s = fakeInstance(class, children)
    s.Source = source
    return s
end

do
    local inner = script("ModuleScript", "return 1\n")
    local model = fakeInstance("Model", { fakeInstance("Part"), fakeInstance("Folder", { inner }) })
    check("no script with unsaved text", syncUnsavedScript(model) == nil)
    editorText[inner] = "return 2\n"
    check("a script deep in the model with unsaved text is found", syncUnsavedScript(model) == inner)
    editorText[inner] = "return 1\r\n"
    check("line ends alone are not unsaved text", syncUnsavedScript(model) == nil)
    editorText[inner] = nil
    broken[inner] = true
    check("a script with no editor has nothing unsaved", syncUnsavedScript(model) == nil)
end

do
    local root = script("Script", "print(1)\n")
    editorText[root] = "print(2)\n"
    check("the root itself counts", syncUnsavedScript(root) == root)
end

print(`{passed} passed, {failed} failed`)
if failed > 0 then
    error("sync apply tests failed")
end
