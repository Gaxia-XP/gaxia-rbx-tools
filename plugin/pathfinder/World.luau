--!strict
-- The World interface: everything the core asks about the place. RobloxWorld answers it in Studio
-- (Roblox queries); FakeWorld (plugin/test/pathfinder) answers it in the CLI tests. Types only.

export type Ref = any -- a part (BasePart, Terrain, or a FakeWorld part)
export type Hit = { position: vector, normal: vector, ref: Ref, water: boolean }
export type Info = { path: string, name: string, ancestry: { string } }

export type World = {
	-- the first solid (or water) surface straight down from origin within depth; skips parts origin is inside
	castDown: (self: World, origin: vector, depth: number) -> Hit?,
	-- the first solid an axis-aligned box hits moving from center along travel (not counting what it starts in)
	sweep: (self: World, center: vector, size: vector, travel: vector, ignore: { Ref }?) -> Hit?,
	-- the first solid overlapping the axis-aligned box; nil = clear
	clear: (self: World, center: vector, size: vector, ignore: { Ref }?) -> Ref?,
	-- the first hazard (kill part) overlapping the box, solid or not
	hazardAt: (self: World, center: vector, size: vector) -> Ref?,
	info: (self: World, ref: Ref) -> Info,
	-- things in the area the planner can't judge yet (climbing, prompts, moving parts)
	unjudged: (self: World, min: vector, max: vector) -> { string },
	now: (self: World) -> number,
	yield: (self: World) -> (),
}

return {}
