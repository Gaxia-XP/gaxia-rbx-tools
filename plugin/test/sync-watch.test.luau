-- Script sync's watch (syncWatch): what counts as a change in Studio while a
-- sync checks or writes a model. A property on syncEngineProps's fixed list
-- (a Sound's IsLoaded once its audio loads, a label's layout) is not an edit;
-- everything else is, including properties reflection calls unsaved and
-- read-only that a person can still set (MeshPart FluidFidelity). Run with the fakes in sync-watch.mocks.luau.
local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end

local function juke(): (any, any, any, any)
    local sound = fakeInstance("Sound")
    local label = fakeInstance("TextLabel")
    local mesh = fakeInstance("MeshPart")
    local model = fakeInstance("Model", { sound, fakeInstance("SurfaceGui", { label }), mesh })
    return model, sound, label, mesh
end

-- A Sound loading its audio, and layout, are not edits.
do
    local model, sound, label = juke()
    local stop = syncWatch(model)
    sound.Changed:Fire("IsLoaded")
    sound.Changed:Fire("TimeLength")
    sound.Changed:Fire("PlaybackLoudness")
    label.Changed:Fire("AbsoluteSize")
    label.Changed:Fire("TextBounds")
    check("engine-set properties are not a change", stop() == false)
end

-- What a person can set counts, saved or not (SoundId is saved as AudioContent).
for _, case in { { "SoundId", 2 }, { "Volume", 2 }, { "Text", 3 }, { "MeshContent", 4 }, { "Size", 4 }, { "FluidFidelity", 4 }, { "CollisionFidelity", 4 }, { "TimePosition", 2 } } do
    local model, sound, label, mesh = juke()
    local inst = ({ model, sound, label, mesh })[case[2]]
    local stop = syncWatch(model)
    inst.Changed:Fire(case[1])
    check("a change to " .. case[1] .. " counts", stop() == true)
end

-- A property the list doesn't name counts (Script.Source).
do
    local script = fakeInstance("Script")
    local model = fakeInstance("Model", { script })
    local stop = syncWatch(model)
    script.Changed:Fire("Source")
    check("an unlisted property counts", stop() == true)
end

-- A value object's Changed passes its new value, never a property name.
do
    local value = fakeInstance("StringValue")
    local model = fakeInstance("Model", { value })
    local stop = syncWatch(model)
    value.Changed:Fire("IsLoaded")
    check("a value object's change counts whatever its value", stop() == true)
end

-- Attributes, children and tags still count.
do
    local model, sound = juke()
    local stop = syncWatch(model)
    sound.AttributeChanged:Fire("Tier")
    check("an attribute counts", stop() == true)
    local model2 = juke()
    stop = syncWatch(model2)
    model2.DescendantAdded:Fire(fakeInstance("Part"))
    check("a new descendant counts", stop() == true)
    local model3, sound3 = juke()
    stop = syncWatch(model3)
    table.insert(sound3.tags, "Loud")
    check("a tag counts", stop() == true)
end

-- After it stops, nothing more is seen.
do
    local model, sound = juke()
    local stop = syncWatch(model)
    check("nothing changed", stop() == false)
    sound.Changed:Fire("Volume")
    check("disconnected once stopped", stop() == false)
end

-- Layout of a list inside a frame is not an edit; the list's padding is.
do
    local layout = fakeInstance("UIListLayout")
    local frame = fakeInstance("Frame", { layout })
    local stop = syncWatch(fakeInstance("Model", { frame }))
    layout.Changed:Fire("AbsoluteContentSize")
    frame.Changed:Fire("AbsolutePosition")
    check("layout is not a change", stop() == false)
    stop = syncWatch(fakeInstance("Model", { frame }))
    layout.Changed:Fire("Padding")
    check("a layout's own property counts", stop() == true)
end

print(`{passed} passed, {failed} failed`)
if failed > 0 then
    error("sync watch tests failed")
end
