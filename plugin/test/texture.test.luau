local passed, failed = 0, 0
local function check(name, cond, detail)
    if cond then
        passed += 1
    else
        failed += 1
        print("FAIL " .. name .. (detail and (": " .. tostring(detail)) or ""))
    end
end
local function near(a, b) return math.abs(a - b) < 1e-6 end

-- the built-in tile: solid plus at each corner, a 55 % line on the seam, clear inside
local LINE = math.floor(0.55 * 255 + 0.5)
check("corner is solid", gridTileAlpha(0, 0) == 255)
check("far corner is solid", gridTileAlpha(511, 511) == 255)
check("tile centre is clear", gridTileAlpha(256, 256) == 0)
check("seam line on the left edge", gridTileAlpha(0, 256) == LINE, gridTileAlpha(0, 256))
check("seam line on the bottom edge", gridTileAlpha(256, 511) == LINE, gridTileAlpha(256, 511))
check("the line is 3 px wide on this side of the seam", gridTileAlpha(2, 256) == LINE and gridTileAlpha(3, 256) == 0)
check("a plus arm is 58 px long", gridTileAlpha(57, 5) == 255 and gridTileAlpha(58, 5) == 0)
check("a plus arm is 7 px thick on this side of the seam", gridTileAlpha(30, 6) == 255 and gridTileAlpha(30, 7) == 0)
check("past the arm the seam is only the line", gridTileAlpha(58, 0) == LINE, gridTileAlpha(58, 0))
do
    local ok = true
    for _, p in { { 0, 0 }, { 5, 40 }, { 57, 5 }, { 100, 2 }, { 200, 300 }, { 3, 256 } } do
        local a = gridTileAlpha(p[1], p[2])
        if gridTileAlpha(511 - p[1], p[2]) ~= a or gridTileAlpha(p[1], 511 - p[2]) ~= a or gridTileAlpha(p[2], p[1]) ~= a then
            ok = false
        end
    end
    check("the tile mirrors left-right, top-bottom and across the diagonal, so it tiles without a seam", ok)
end

-- face sizes
do
    local size = Vector3.new(2, 3, 5)
    local function is(face, u, v)
        local su, sv = textureFaceSize(size, face)
        return su == u and sv == v
    end
    check("Top and Bottom are X by Z", is("Top", 2, 5) and is("Bottom", 2, 5))
    check("Front and Back are X by Y", is("Front", 2, 3) and is("Back", 2, 3))
    check("Left and Right are Z by Y", is("Left", 5, 3) and is("Right", 5, 3))
end

-- centred tiles: a Texture's lines sit at k * tile - offset from the face corner
local function linesInside(s, tile, offset)
    local out = {}
    for k = -2, math.ceil(s / tile) + 2 do
        local p = k * tile - offset
        if p > 1e-6 and p < s - 1e-6 then
            table.insert(out, p)
        end
    end
    return out
end
check("6 studs, tile 4: one line on the centre", near(textureCentre(6, 4), 1) and near(linesInside(6, 4, textureCentre(6, 4))[1], 3))
check("10 studs, tile 4: a tile on the centre, 3-stud pieces at both ends", near(textureCentre(10, 4), 1))
check("12 studs, tile 4: lines on both edges", near(textureCentre(12, 4), 0))
check("400 studs, tile 8: lines on both edges", near(textureCentre(400, 8), 0))
check("5.58 studs, tile 4: one line on the centre", near(textureCentre(5.58, 4), 4 - 2.79), textureCentre(5.58, 4))
check("2 studs, tile 4: no line on the face", #linesInside(2, 4, textureCentre(2, 4)) == 0)
do
    local symmetric, noSliver = true, true
    for _, tile in { 4, 8 } do
        for _, s in { 1, 2.5, 5.58, 6, 7.9, 10, 12, 16.36, 22.6, 28, 50, 400 } do
            local lines = linesInside(s, tile, textureCentre(s, tile))
            for i, p in lines do
                if not near(p, s - lines[#lines + 1 - i]) then
                    symmetric = false
                end
            end
            if lines[1] and lines[1] < tile / 2 - 1e-6 then
                noSliver = false
            end
        end
    end
    check("centred lines mirror about the face centre", symmetric)
    check("no end piece is under half a tile", noSliver)
end

-- layouts
local function layoutIs(su, sv, tile, layout, tu, ou, tv, ov)
    local a, b, c, d = textureLayout(su, sv, tile, layout)
    return near(a, tu) and near(b, ou) and near(c, tv) and near(d, ov)
end
check("centered keeps the tile size on both axes", layoutIs(6, 10, 4, "centered", 4, 1, 4, 1))
check("an unknown layout is centered", layoutIs(6, 10, 4, "other", 4, 1, 4, 1))
check("fit: whole tiles edge to edge", layoutIs(12, 8, 4, "fit", 4, 0, 4, 0))
check("fit: each axis rounds to its own count", layoutIs(5.58, 8, 4, "fit", 5.58, 0, 4, 0))
check("fit: at least one tile on a short face", layoutIs(2.4, 2.4, 4, "fit", 2.4, 0, 2.4, 0))
check("fit: a thin face takes the long axis's tile, centred on a tile", layoutIs(20, 1, 4, "fit", 4, 0, 4, 1.5))
do
    local ok = true
    for _, su in { 1, 2, 5.58, 9, 20, 50 } do
        for _, sv in { 1, 2, 5.58, 9, 20, 50 } do
            local tu, _, tv = textureLayout(su, sv, 4, "fit")
            if tu < 0.6 * tv - 1e-6 or tv < 0.6 * tu - 1e-6 then
                ok = false
            end
        end
    end
    check("fit never squeezes a tile under 0.6 of the other axis", ok)
end

print(("texture: %d passed, %d failed"):format(passed, failed))
if failed > 0 then error("tests failed") end
