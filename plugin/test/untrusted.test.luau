-- The untrusted-text wiring (security-03): explore read_script, grep and
-- inspect report third_party for marked instances, and ui inspect sends the
-- full texts (scan_texts) only when the server asks, cut and escaped so a
-- stray byte can't break the result. Run with untrusted.mocks.luau.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end

local serverStorage = fake("ServerStorage", "ServerStorage", game)
local sss = fake("ServerScriptService", "ServerScriptService", game)
local starterGui = fake("StarterGui", "StarterGui", game)
local quarantine = fake("Folder", "Quarantine_123456", serverStorage)
local kit = fake("Model", "Kit", quarantine)
fake("Script", "Loader", kit, { Source = "-- loader\nprint(\"ready\")\n" })
fake("Script", "Main", sss, { Source = "-- main\nprint(\"ready\")\n" })
local stamped = fake("Model", "Crate", fake("Folder", "Props", sss), nil, { SourceAssetId = 1234567 })
fake("ModuleScript", "Config", stamped, { Source = "return { ready = true }\n" })

-- read_script: third_party on a marked script, none on the user's own
local marked = handlers.read_script({ path = "ServerStorage.Quarantine_123456.Kit.Loader" })
check("read_script: a quarantined script is third_party", marked.third_party == true, marked.error)
check("read_script: the source is unchanged", marked.source == "-- loader\nprint(\"ready\")\n")
local own = handlers.read_script({ path = "ServerScriptService.Main" })
check("read_script: the user's own script has no third_party", own.third_party == nil and own.source ~= nil, own.error)
local slice = handlers.read_script({ path = "ServerStorage.Quarantine_123456.Kit.Loader", offset = 2, limit = 1 })
check("read_script: a slice is marked too", slice.third_party == true and slice.from_line == 2)
check("read_script: a stamped ancestor marks it", handlers.read_script({ path = "ServerScriptService.Props.Crate.Config" }).third_party == true)

-- script_grep: each hit carries its script's mark
local grep = handlers.script_grep({ pattern = "ready" })
local byPath = {}
for _, m in grep.matches do
    byPath[m.path] = m
end
check("grep: three hits", grep.count == 3, grep.count)
check("grep: the quarantined hit is third_party", byPath["ServerStorage.Quarantine_123456.Kit.Loader"].third_party == true)
check("grep: the stamped hit is third_party", byPath["ServerScriptService.Props.Crate.Config"].third_party == true)
check("grep: the user's hit has no mark", byPath["ServerScriptService.Main"].third_party == nil)

-- inspect: third_party per instance, the prompt's texts in props
local prompt = fake("ProximityPrompt", "Prompt", kit, { ActionText = "Open", ObjectText = "Crate", HoldDuration = 0 })
local inspected = inspectOne(prompt)
check("inspect: a quarantined prompt is third_party", inspected.third_party == true)
check("inspect: ActionText and ObjectText are shown", inspected.props.ActionText == "Open" and inspected.props.ObjectText == "Crate")
check("inspect: the user's script has no mark", inspectOne(resolvePath("ServerScriptService.Main")).third_party == nil)

-- ui inspect: scan_texts only when asked; the full text, cut at TEXT_SCAN_CAP and escaped
local gui = fake("ScreenGui", "Notice", starterGui)
local long = string.rep("a", 50) .. "\255" .. " tail " .. string.rep("b", 5000)
fake("TextLabel", "Body", gui, { Text = long })
fake("TextBox", "Code", gui, { Text = "", PlaceholderText = "code here" })
local plain = handlers.ui_inspect({ path = "StarterGui.Notice" })
check("ui inspect: no scan_texts unless asked", plain.scan_texts == nil and type(plain.outline) == "string", plain.error)
check("ui inspect: the user's GUI has no mark", plain.third_party == nil)
local scanned = handlers.ui_inspect({ path = "StarterGui.Notice", scan = true })
local texts = scanned.scan_texts or {}
check("ui inspect: Text and PlaceholderText sent", #texts == 2, #texts)
local body = texts[1] or {}
check("ui inspect: the Text's path and field", body.path == "StarterGui.Notice.Body" and body.field == "Text")
check("ui inspect: an invalid byte past byte 40 is escaped", utf8.len(body.text or "\255") ~= nil and string.find(body.text or "", "\\xFF tail", 1, true) == 51, body.text and string.sub(body.text, 1, 70))
check("ui inspect: cut at TEXT_SCAN_CAP before escaping", #(body.text or "") == TEXT_SCAN_CAP + 3, body.text and #body.text)
check("ui inspect: the placeholder", texts[2] and texts[2].field == "PlaceholderText" and texts[2].text == "code here")
local quarantined = fake("ScreenGui", "Gui", kit)
fake("TextLabel", "Label", quarantined, { Text = "hello" })
check("ui inspect: a quarantined GUI is third_party", handlers.ui_inspect({ path = "ServerStorage.Quarantine_123456.Kit.Gui" }).third_party == true)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then
    error("tests failed")
end
