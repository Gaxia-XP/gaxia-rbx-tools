local H = require("../pathfinder/harness")
local PixelSprite = require("../../../skills/pixel-fx/runtime/PixelSprite")

local oneShot = { images = { "a" }, cellW = 216, cellH = 136, cols = 4, rows = 7, frames = 27, framesPerPage = 27, fps = 30, loop = false, pivotX = 84, pivotY = 106 }
local loop = { images = { "a", "b", "c" }, cellW = 100, cellH = 100, cols = 10, rows = 10, frames = 250, framesPerPage = 100, fps = 10, loop = true, pivotX = 50, pivotY = 50 }

H.check("before start", PixelSprite.frameAt(oneShot, -0.1) == 0)
H.check("one-shot mid", PixelSprite.frameAt(oneShot, 0.5) == 15)
H.check("one-shot last", PixelSprite.frameAt(oneShot, 26.5 / 30) == 26)
H.check("one-shot ends", PixelSprite.frameAt(oneShot, 0.9) == nil)
H.check("loop wraps", PixelSprite.frameAt(loop, 25.05) == 0)
local p, x, y, w, h = PixelSprite.rectFor(oneShot, 5)
H.check("rect row-major", p == 1 and x == 216 and y == 136 and w == 216 and h == 136)
p, x, y = PixelSprite.rectFor(loop, 250 - 1)
H.check("rect last page", p == 3 and x == 900 and y == 400)
local empty = table.clone(oneShot)
empty.images = { "" }
local ok, err = pcall(PixelSprite.attach, nil :: any, empty)
H.check("attach refuses empty image", not ok and string.find(tostring(err), "not uploaded", 1, true) ~= nil, err)
H.done()
