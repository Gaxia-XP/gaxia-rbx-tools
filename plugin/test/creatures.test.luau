-- Runs the creature examples in skills/mesh-modeling the way a `run` op does:
-- plugin/test/run.mjs puts each .luau file there, and each ```luau block
-- there that ends in `return m`, into `examples` as a function, after the
-- "Mesh kit" section of the plugin (with `kit` = MeshKit) and mocks.luau.
-- Every example must build a mesh the run op accepts and that fits one part.

local passed, failed = 0, 0
local failures: { string } = {}
local lines: { string } = {}

local function check(name: string, cond: any, detail: any?)
    if cond then
        passed += 1
    else
        failed += 1
        table.insert(failures, name .. (if detail ~= nil then ": " .. tostring(detail) else ""))
    end
end

check("examples found", #examples >= 6, #examples)
for _, ex in examples do
    MeshKit.fill = Color3.new(0.5, 0.5, 0.5)
    local ok, m = pcall(ex.fn)
    check(ex.name .. " runs", ok, if ok then nil else m)
    if ok then
        local isMesh = type(m) == "table" and type(m.P) == "table" and type(m.F) == "table" and #m.F > 0
        check(ex.name .. " returns a mesh", isMesh)
        if isMesh then
            local st = MeshKit.stats(m)
            check(ex.name .. " has a color per face", m.C ~= nil and #m.C == #m.F)
            local cornersMatch = true
            for i, f in m.F do
                if m.C and #m.C[i] ~= #f then
                    cornersMatch = false
                end
            end
            check(ex.name .. " has a color per corner", cornersMatch)
            check(ex.name .. " fits one part (<= 15,000 triangles)", st.triangles <= 15000, st.triangles)
            check(ex.name .. " has no non-manifold edges", st.non_manifold_edges == 0, st.non_manifold_edges)
            local lowest, finite = math.huge, true
            for _, p in m.P do
                if p.X ~= p.X or p.Y ~= p.Y or p.Z ~= p.Z or math.abs(p.X) + math.abs(p.Y) + math.abs(p.Z) > 1e4 then
                    finite = false
                end
                lowest = math.min(lowest, p.Y)
            end
            check(ex.name .. " has finite points", finite)
            check(ex.name .. " stays above the ground", lowest > -0.02, lowest)
            table.insert(lines, string.format("  %s: %d faces, %d triangles, %d open edges, size %s", ex.name, st.faces,
                st.triangles, st.open_edges, table.concat(st.size, " x ")))
        end
    end
end

print(string.format("creature examples: %d passed, %d failed", passed, failed))
for _, l in lines do
    print(l)
end
for _, f in failures do
    print("  FAIL " .. f)
end
if failed > 0 then
    error(string.format("%d creature example check(s) failed", failed))
end
