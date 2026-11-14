--!strict
-- The follower's controller: each frame it takes what the character is doing (Obs) and answers what the
-- controls should do (Cmd), along a plan's track (Route.Track). It reads no Roblox API, so it runs under the
-- luau CLI against a fake body (plugin/test/follower) and in Studio against the real one.
local Follow = {}

-- pos: the point under the root's centre, at the feet. vel: the root's velocity.
export type Obs = { pos: vector, vel: vector, grounded: boolean, health: number }
-- move: flat, magnitude 0 to 1 (Humanoid:Move); jump: jump on this frame.
export type Cmd = { move: vector, jump: boolean }

return Follow
