--!strict
-- The shape of a character module (RedDragon.luau is one). pack.py writes these files; lengths are canvas pixels,
-- angles are degrees, + turns clockwise, and bones are listed back to front.

export type Key = { number } -- { seconds, value }
export type Track = { r: { Key }?, x: { Key }?, y: { Key }?, s: { Key }?, sy: { Key }?, a: { Key }? }
export type Clip = { length: number, loop: boolean, tracks: { [string]: Track } }
export type Bone = {
	name: string,
	parent: string, -- another bone, or "root"
	joint: { number }, -- where it turns
	image: { offset: { number }, size: { number } }, -- its place in the picture
	box: { number }, -- left, top, right, bottom on the canvas
	tint: { number },
	offset: { number },
	angle: number,
	hidden: boolean, -- shown only while a clip's `a` track is above 0
}
export type Data = { view: { number }, bones: { Bone }, clips: { [string]: Clip } }

return nil
