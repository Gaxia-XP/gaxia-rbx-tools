# Ice dragon template: how each step works

Everything is made by scripts from measured numbers, so a fix is a number and a rebuild, and nothing depends on hand edits in a `.blend`. Axes in `shape.py` and `build.py`: x to the dragon's left, f forward, z up, 1 unit = 1 stud. Blender is (x, −f, z), Roblox (−x, z, −f).

## 1. Measure the picture (`shape.py`)
- **Do:** pick the picture that shows the whole length from the side. Choose the size in studs, work out the pixels per stud (45 here), and read each value off a pixel grid: the spine as stations (forward, height, half width, half height), each limb as a chain of points with radii, each wing finger as four points.
- **Watch:** widths come from the front or three-quarter picture. Pictures drawn by an AI don't agree with each other: decide which one governs what (here: flying = proportions, standing = face and chest, asleep = the curled pose).
- **Avoid:** guessing a proportion and tuning it by eye afterwards. Each guess cost a review round.
- The bind pose has the wings spread flat and the legs straight under the body. It gives clean weights, and every other pose folds from it.

## 2. One body, then pieces (`body.py`, `build.py`)
- The torso, neck, tail and legs are one smooth-blended volume turned into a mesh, then reduced to about 780 facets. That gives joints without seams. Head, horns, plates, claws and wings are separate pieces that sink into it.
- Weights come from the distance to each bone's segment, at most 4 per vertex; left never pulls right.
- **Chest plates** took three tries. What works: the body is tucked in under them, each plate has a skirt that runs into the body, the overlap is darkened at the step, and the lowest plates' corners sink into the front legs.
- **Texture:** each class of surface has its own colours, varied per facet. Light lines follow the ridges, shadow sits in the grooves. Make it more saturated than the reference looks: Roblox's sun washes out light colours.
- **Watch:** `TRIS` in the output. The dragon stays under 5,000.

## 3. Poses as numbers (`anim.py`)
- Every bone rests without rotation, so a pose is `{bone: (up, tilt, turn)}` in degrees and means the same on every bone. A name without L or R sets both sides, mirrored.
- `foot()` places a paw and solves the leg, so planted feet stay planted. `tail_on_floor()` lays the tail along the ground. `wing_to()` points a wing's bones in world directions. `p.w["Head"]` sets the head's direction in the world whatever the neck does.
- Each clip is a function of t from 0 to 1, with markers for everything that happens: steps, flaps, inhale, breath start and end, hit. Effects and sounds listen to the markers, never to timers.
- **Attack recipe:** wind-up about a third of the clip, strike in about 0.15 s, hold the contact for a moment, recover slowly. The whole body takes part. The tail swing turns the rear round the front feet by 17°, the hind feet step after it, and the wings lift out of the way.
- **Flight recipe:** the arm leads and forearm, hand and fingers follow a little later each. At the top of the beat the wrists are high and the hands lie out and back, so the wings read as a V. Bend elbows and knees and let the paws trail.
- **Lying poses:** solve them with numbers. `check.py` skins the mesh and prints the lowest point of each clip and where the head and chest end; change the neck angles until the head is on the floor, then set the head's roll in the world.

## 4. Effects (`fxart.py`, `Cues.luau`, `Effects.luau`)
- The pictures have the creature's own look: facets with a light edge, four different clouds in one 2 × 2 sheet.
- `Cues.luau` is data. An effect is a list of layers; a layer has a point on the rig, a picture, a count or a rate, and curves for size and fade. The breath shows how to stack them: soft mist outside, shards inside, thin fast streaks as the core, flakes last.
- Points are offsets from a bone, −Z being where it aims. The hosts follow the animated bones every frame with one `BulkMoveTo`.
- Everything is built once and reused. Firing an effect creates only tweens.
- The breath asks the world where it lands (a ray every 0.075 s) and leaves crystals and frost there, oldest reused first. Both lie along the slope they land on.
- One `PreSimulation` connection serves every dragon and skips those farther than `Cues.range` from the camera.

## 5. Sounds (`sfx.py`, `Cues.sounds`)
- Library sounds first; made here only what the library lacked: a breath that loops without a seam, a paw in snow, a heavy landing.
- A heavy hit made only of a sub tone and crunch loses its weight on a phone: its speaker plays little below about 450 Hz. `hit()` adds overtones of the sub tone and a short knock at 160 to 1100 Hz.
- To make a hit deeper, turn up the sub and the knock together and take the crunch above 2 kHz down. More sub alone disappears on a phone.
- Library files start with silence or a slow build-up. `starts` skips it per file; without it the roar comes a second after the mouth opens. `length` fades long recordings.
- Slower playback makes a creature bigger (roar 0.8 to 0.86, death 0.55 to 0.6).

## 6. Into Studio without an upload (`export.py`, `Preview.luau`)
- The mesh, bones, texture and clips travel as compressed text in StringValues. `Preview.luau` rebuilds them with EditableMesh, EditableImage and `RegisterKeyframeSequence`, so the user judges the real thing in the real engine before any upload.
- `export.py` drops the keyframes that a straight blend already gives (456 of 1,031 stay) and always keeps those with a marker. It stops if normals and triangles disagree.

## 7. Review
- Judge moving things as bursts: 8 frames of the action from one fixed camera. A single still hides timing, and an effect at its peak hides the pose.
- Keep the stills of every version under the same names. The next reviewer compares them and finds what a fix broke; the spur over the front leg in version 4 was found that way.
- Recording only the Studio window on Windows (ffmpeg 8 or later):
  `ffmpeg -filter_complex "gfxcapture=window_title='IceDragon.rbxl':capture_cursor=0:max_framerate=30,hwdownload,format=bgra,fps=30,format=yuv420p" -t 20 -c:v libx264 -crf 16 out.mkv`
- How it went: version 3 used up three fix rounds and still had five weak poses, version 4 fixed them and broke the chest border, version 5 passed. Look at flight, sleep, death, the tail swing and the run first: they came back most.
