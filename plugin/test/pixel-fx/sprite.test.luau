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
local noPages = table.clone(oneShot)
noPages.images = {}
ok, err = pcall(PixelSprite.attach, nil :: any, noPages)
H.check("attach refuses a sheet without pages", not ok and string.find(tostring(err), "no pages", 1, true) ~= nil, err)

-- attach() against a mocked engine: getfenv reaches the module's own globals.
local env = getfenv(PixelSprite.attach)
local GAME = {}
local created = {}
local function signal()
	local s = { slots = {} }
	function s.Connect(self, fn)
		local conn = { connected = true }
		function conn.Disconnect(c)
			c.connected = false
		end
		table.insert(self.slots, { fn = fn, conn = conn })
		return conn
	end
	function s.Fire(self)
		for _, slot in self.slots do
			if slot.conn.connected then
				slot.fn()
			end
		end
	end
	return s
end
local value = function(...)
	return { ... }
end
env.game = GAME
env.Enum = { ResamplerMode = { Pixelated = "Pixelated" } }
env.UDim2 = { fromScale = value, fromOffset = value }
env.Vector2 = { new = value }
env.Vector3 = { new = value }
env.Instance = {
	new = function(className: string)
		local inst = { ClassName = className, destroyed = false }
		function inst.Destroy(i)
			i.destroyed = true
		end
		table.insert(created, inst)
		return inst
	end,
}
local function part(inGame: boolean)
	local host = { ClassName = "Part", inGame = inGame, AncestryChanged = signal(), Destroying = signal() }
	function host.IsA(_, className: string)
		return className == "BasePart"
	end
	function host.IsDescendantOf(h, ancestor)
		return ancestor == GAME and h.inGame
	end
	return host
end

-- "parent last": attach to a part built off-tree, move it around off-tree, then into the game
local host = part(false)
local fx = PixelSprite.attach(host :: any, oneShot, { pxStuds = 0.145 })
local billboard = created[#created]
H.check("attach makes a billboard", billboard.ClassName == "BillboardGui", billboard.ClassName)
host.AncestryChanged:Fire()
H.check("an off-tree host moving off-tree keeps its sprite", not billboard.destroyed)
host.inGame = true
host.AncestryChanged:Fire()
H.check("entering the game keeps the sprite", not billboard.destroyed)
host.inGame = false
host.AncestryChanged:Fire()
H.check("leaving the game after being in it destroys the sprite", billboard.destroyed)
H.check("a destroyed sprite disconnects from the host", not host.AncestryChanged.slots[1].conn.connected and not host.Destroying.slots[1].conn.connected)
fx:play() -- a destroyed player ignores play()

-- Destroying settles it even when AncestryChanged never fires (deferred events)
local host2 = part(true)
PixelSprite.attach(host2 :: any, oneShot)
local billboard2 = created[#created]
host2.Destroying:Fire()
H.check("a destroyed host destroys its sprite", billboard2.destroyed)
H.done()
