# Guide: from a drawing to a moving character

## 1. Cut the parts
- Draw the character once, whole, at rest, facing right. Make the character itself, not only the canvas, about as tall as it will ever be in real pixels: 900 for a hero 300 points tall on a phone with 3 pixels a point.
- Cut only where something bends: upper leg, lower leg, each third of a tail, neck, head, jaw. 12 to 25 parts are enough. A part that never moves against its parent stays in it.
- Save every part on the **whole canvas**, in its place. Then the parts line up by themselves, and joints are read off the drawing.
- At every joint the part behind goes on under the part in front, ending in a round cap about as wide as the limb. Leave the outline off where a part disappears into the next one, or a line crosses the joint. At an elbow make the front cap narrower than the limb by the outline's width, or it covers the other part's outline when it bends. Robots, dolls and armour have it easier: a round joint with its own outline never opens a gap. Give the disc to the part that is drawn later, so list the bones that way round.
- Draw the far arm, leg and wing only once: `bone("armF", ..., image="arm", tint=FAR, offset=...)` uses the near one's picture, darker and moved.
- Two wide parts, such as a big head and a big body, limit the size: together they must fit on a page 1024 wide. `pack` prints what is left of the resolution.
- Extra faces are parts too: a closed eyelid over the eye, a flame at the mouth, both `hidden=True`. A whole other head (a shout) takes the place of the first: the same parent and joint, its `a` 1 while the head's is 0.

### Generated pictures: the joint rule
A generated limb comes with a dark outline all round, so its joints are made another way than drawn ones (`source/generated/cutter.py` does it):
- **The part in front ends at the cut, the part behind starts with a round end that has the outline.** Never round both: the two arcs leave a step. Behind is always the outer piece, so `BONES` lists it before the piece it hangs on.
- **The joint is the middle of the largest circle that fits inside the limb there.** The circle touches the outline once on each side, and the cut runs from the middle to those two points, so it can have a bend in the middle. One straight cut is right only where both sides of the limb are parallel: on a tail that widens, its ends slide off the outline and leave steps.
- Put a joint where the limb is smooth, between tufts, spikes and folds, or under another part. At a knee, ankle, elbow or wrist keep the whole circle on one colour: when it crosses the edge of a boot or a glove, crumbs of the other colour show in the bend.
- A thick tail or neck turns at most about 12° per joint: three joints or more, the root counted. An elbow or knee takes about 75° before a dark crease shows in the bend.
- A leg needs an ankle of its own as soon as the character walks: hip, knee, ankle.
- Ask for limbs that are almost straight. A joint in a sharp bend is hard to cut.
- Ask for whole limbs instead of cutting them out of the body along their outline: the first character took about 190 coordinates that way, the second, with whole limbs, 8 points.

**Avoid:** light that comes from one side on a part that turns far, soft shadows across a joint, and thin lines under 3 canvas pixels: they vanish on a phone.

## 2. Place the joints
- The joint is the centre of the round cap, in canvas pixels. For a shoulder or hip it lies inside the body, not at the edge.
- `parent` is what carries the part. Legs hang on `"root"`, not on the torso, so the feet stay down while the body breathes. In a jump they must leave the ground with it: give every bone that hangs on `"root"` the same `x` and `y` keys.
- The order of `BONES` is the drawing order, back to front: far limbs, tail, torso, near limbs, head.
- Turn a joint to both ends of its range and look. If a gap opens, make the caps rounder before you limit the clip.

## 3. Key the clips
- **Idle** (about 2 s): `wave` on the torso (a few pixels up and down), then the neck, head and tail, each about .15 later than its parent. The delay is what makes it look alive. One blink.
- **Walk** (0.7 to 1 s): `gait` solves each leg from the path of its ankle, so the standing foot moves at one steady speed and stays on the ground. Give it the three joints of the leg, the `stride` and the `lift` (short legs: at most .7 and .3 of the length from hip to ankle, less when the knee bends more than 75°); a foot of its own stays flat with the third track; add about -9° where it lands and 20° just after it leaves, as the fox does, and it rolls. When the body moves in a one-shot, `plant` keeps the feet where they are: copy it from the skill's `source/generated/character.py` and scale its keys to your leg's length. The body bobs twice per step cycle (`cycles` = 2), the head goes against it.
- **A one-shot**, with `action`: wind up against the direction (a quarter of the time), strike in 0.15 to 0.2 s, hold so the player can read it, settle. Outer joints get their keys 0.04 to 0.1 s later. The hand with the weapon stays clear of the head and the body in the wind-up and in the hold, or the weapon can't be seen. Start and end at rest, so it fits every loop. A gesture such as a wave is slower: 0.4 s to raise the arm.
- Big and few beats small and many: on a phone a head turn under 3° can't be seen.
- `s` and `sy` stretch only the part itself, not its children: use them for breathing and flames, not for the whole body.

**Avoid:** the same phase on all parts (a puppet on one string), turns less than 0.2 s apart when the character is also shown small (15 poses a second miss the ends), a clip longer than about 3 s when a loop does it.

## 4. Check
- `python make.py pack` reads the whole table. Its first line says how tall the character may be before it gets blurry.
- `out/look.jpg` shows six moments of every clip in the game's poses, drawn from the whole parts: blur shows only in the review place. Look at the joints in the most turned pose.
- In the review place watch the blends too: press a clip while another one is half way.

## How the kit works
`Solver` turns joint angles into label positions: the parent first, then the child's joint is turned by the parent, then the label's centre around its own joint. That is about 0.1 ms for 21 bones, too much for a crowd. So `Rig2D` plays every clip once on a hidden solver and keeps the finished positions; all copies of a character share them (one set per pose rate and direction). A frame is then a table lookup, and only changed properties are written. The 0.2 s after a change of clip (`FADE` in `Solver`) run on the solver again, because only joint angles blend without pulling the parts apart. The old clip stands still during the blend, so a change in the middle of a fast move hesitates for a moment.
