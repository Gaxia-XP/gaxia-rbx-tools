-- The third-party mark (security-03): explore read_script, grep and inspect,
-- and ui inspect, report third_party for an instance whose own or an
-- ancestor's SourceAssetId attribute is set, or that sits in a
-- ServerStorage.Quarantine_<digits> folder. Run with the fakes in
-- third-party.mocks.luau.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end

local workspace = fake("Workspace", "Workspace", game)
local serverStorage = fake("ServerStorage", "ServerStorage", game)
local sss = fake("ServerScriptService", "ServerScriptService", game)

-- the attribute, on the instance or an ancestor
local crate = fake("Model", "Crate", workspace, { SourceAssetId = 1234567 })
check("attribute on the instance", isThirdParty(crate))
local label = fake("TextLabel", "Label", fake("ScreenGui", "Gui", crate))
check("attribute on an ancestor", isThirdParty(label))

-- a Quarantine_<digits> folder in ServerStorage
local quarantine = fake("Folder", "Quarantine_123456", serverStorage)
check("Quarantine_ ancestor", isThirdParty(fake("Script", "Main", fake("Model", "Kit", quarantine))))
check("the quarantine folder itself", isThirdParty(quarantine))

-- neither
check("neither: the user's own script", not isThirdParty(fake("Script", "Main", fake("Folder", "Systems", sss))))
check("neither: a plain part", not isThirdParty(fake("Part", "Floor", workspace)))

-- look-alikes that are not the mark
check("Quarantine_ outside ServerStorage", not isThirdParty(fake("Script", "S", fake("Folder", "Quarantine_123456", workspace))))
check("Quarantine_ deeper in ServerStorage", not isThirdParty(fake("Script", "S", fake("Folder", "Quarantine_123456", fake("Folder", "Old", serverStorage)))))
check("Quarantine_ without digits", not isThirdParty(fake("Script", "S", fake("Folder", "Quarantine_kit", serverStorage))))
check("Quarantine_ with a suffix", not isThirdParty(fake("Script", "S", fake("Folder", "Quarantine_1234567x", serverStorage))))
check("other attributes", not isThirdParty(fake("Model", "M", workspace, { SourceCreator = "Someone", VetVerdict = "clean" })))

-- the hidden native SourceAssetId property is never read
local prop = fake("Model", "Prop", workspace)
prop.SourceAssetId = 1234567
check("the SourceAssetId property is not the mark", not isThirdParty(prop))

-- an instance with no parent (an insert that isn't parented yet)
check("detached, with the attribute", isThirdParty(fake("Model", "Loose", nil, { SourceAssetId = 1234567 })))
check("detached, without it", not isThirdParty(fake("Model", "Loose", nil)))

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then
    error("tests failed")
end
