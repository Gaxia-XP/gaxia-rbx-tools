# R6 clips as code (headless Blender → Rojo)

Load when an R6 character needs whole clips (idle, walk, attack, death) made from scratch and the game keeps its files in a Rojo project. One script holds the motion; it writes `.rbxmx` KeyframeSequences that `script sync` puts in the place. No open Blender, no pasted keyframes, no manual import, and every change is a number in git.

Other rigs: R15 or a custom part rig → `blender-modeling/references/blender-to-roblox-animation.md`. A quick pose or door → `animation create`.

## Steps

1. **Joints.** `animation joints rig=<path>` (or read `C0`/`C1` with `script run`). The script has the standard R6 joints. A custom rig often adds one: a bow or sword jointed to the **torso** instead of the hand must be keyed too, or it floats while the arm moves. Put it in `PROP` with its own C0/C1; `solve()` then keeps it in the hand.
2. **Copy** `skills/animation/scripts/r6_clips.py` into the repo and replace the example clips (guard idle, shambling walk, fall on the face).
3. **Run** it with `--sheets`, read each contact sheet, fix, repeat. A pose that reads in the top-down row reads in the game.
4. **Sync.** `--out` under a Rojo `$path` (for example `src/shared/Anims`), commit, `script sync`. In ReplicatedStorage both sides can read the clips; ServerStorage (`RBX_ANIMSAVES`) is invisible to clients.
5. **Check on the real model** in Edit mode, several copies side by side (below).
6. **Publish** after the user's OK and use the ids. Until then `KeyframeSequenceProvider:RegisterKeyframeSequence(clip)` gives an id that plays in Studio only, and only on the side (server or client) that registered it.

## Posing R6 so it doesn't look stiff

- **Point limbs, don't rotate joints.** `aim(direction)` turns "the arm points forward and a little down" into a rotation. R6 joint frames are turned 90°, so raw angles get the wrong sign easily.
- **Feet have targets.** Each leg points at a spot on the floor and the hips are lowered until the straighter leg reaches it. Sway and twist then never slide a planted foot.
- **A limb may slide into the body** by up to about 0.3 studs. It hides the missing knee or elbow. For a bow draw, slide the arm back along the arrow line (shoulder offset): the shoulder end sticks out behind like an elbow.
- **Head in world angles**, not relative to the torso, so it keeps looking at the target while the chest twists. Lying face down (pitch near −90°), keep yaw under about 12°: more swings the head off the neck.
- **Move the body in one place.** If code also tips or moves the model, the clip must not do it as well; a slumped clip on a tipped model put the head through the floor. Keep the whole fall in the clip and leave only the sinking to code.

## Walk without foot sliding

- A foot is on the floor for a share `STANCE` (0.6) of the loop and moves back at constant speed; the swing starts and ends at that same speed.
- Studs per loop = `2 × STEP / STANCE`. Play at `walkSpeed × loopLength / (stride × modelScale)`.
- Character comes from asymmetry: one foot lifted less (a drag), arms at different heights, the head's roll about 0.1 of a loop behind the body's.
- Start each copy at a different `TimePosition`, or a crowd marches in step.

## Attack that repeats

- First and last pose = the idle's first pose, so repeats and fades have no pop.
- Make the clip as long as the fire interval, or set the speed to `length / interval`; the hit is then at `markerTime / speed`.
- Put markers on a whole frame (the script checks), and drive the server's hit from the same number.

## Playing it

- A finished one-shot track drops back to the rest pose: a dead body stands up. Call `track:AdjustSpeed(0)` shortly before the end to hold the pose, and `Stop(0)` when the model goes back to its pool.
- `track.Length` is 0 until the clip has loaded, so the very first play can start late. Load the tracks when the model is made.
- Pooled models: load each track once per model. Tracks still play after the model left the DataModel and came back.

## Checking in Edit mode

`animation preview` shows one time of one rig. For a whole clip at once, clone the model 4–6 times next to each other and freeze each at its own time:

```luau
--!strict
const KeyframeSequenceProvider = game:GetService("KeyframeSequenceProvider")

--- Freezes `model` (parented, anchored root, joints free) at `at` seconds of `clip`. Edit mode only. Yields until loaded.
local function freezeAt(model: Model, clip: KeyframeSequence, at: number): ()
	const humanoid = model:FindFirstChildOfClass("Humanoid") :: Humanoid
	const animator = humanoid:FindFirstChildOfClass("Animator") :: Animator
	const animation = Instance.new("Animation")
	animation.AnimationId = KeyframeSequenceProvider:RegisterKeyframeSequence(clip)
	const track = animator:LoadAnimation(animation)
	const deadline = os.clock() + 2
	while track.Length == 0 and os.clock() < deadline do
		task.wait()
	end
	track:Play(0)
	animator:StepAnimations(at)
	track:AdjustSpeed(0)
end

return freezeAt
```

Parent the copies to one folder, take a screenshot from the game's camera angle, then destroy the folder.

A game without characters (`Players.CharacterAutoLoads = false`): `playtest run` with `client_code` returns "no report from the client", so check visuals this way and leave the live look to the user.

## Checked

2026-12-22: four clips (archer idle and shot, zombie walk and death) went from the script through `script sync` onto their models, and the poses in Edit mode matched the contact sheets. The script gives the same files in Blender 5.0 and 5.2. Not checked: these clips in a live Play test, and publishing them.
