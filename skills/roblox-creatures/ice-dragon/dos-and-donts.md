# Ice dragon template: do, don't, pitfalls

Every line comes from a fault that a review or a measurement found while this dragon was made.

## Do
- **Measure the reference** and build from numbers; rebuild from scripts instead of editing the `.blend`.
- **Choose which picture governs what** before you start, and pose each clip next to its picture from the same camera.
- **Bend the legs and let the paws trail in flight.** Hold the wrists high and the hands out and back at the top of the beat.
- **Move the whole body in an attack:** wind-up, lunge, a short hold at the contact, slow recovery.
- **Lift the wings away** from what the viewer must see: the tail in a tail swing, the hind legs in a run.
- **Set the head's direction in the world** when it lies on something, and roll it so that one eye and the muzzle show.
- **Solve contact with numbers:** the lowest vertex, the head on the floor, the tail tip at the hit marker. Then put the practice post there.
- **Fire effects from markers**, and the hit burst only when something was really touched.
- **Give effects the creature's own style** and leave a gap between them and the face.
- **Show the user the moving creature in Studio** before anything is uploaded, and say what nobody has checked.

## Don't
- Don't fix a pale or badly lit model with brightness before you have checked the normals.
- Don't mirror a pose and trust it: from one camera the far wing may turn into a post.
- Don't let the wings stand upright at the top of the beat ("rabbit ears"), or hang over the hind legs in a run.
- Don't prop up a dead head, or point a sleeping nose into the floor.
- Don't end chest plates on the body's facets, and don't let the last plate ride over the leg.
- Don't hide the strike under its own burst, and don't draw an impact ring with even wedges: it reads as a gear.
- Don't start effects or damage on a timer or at the click.
- Don't judge a clip from one still, or a fix without comparing the whole creature with the version before.
- Don't publish the preview, and don't upload anything without the user's word.
- Don't build inside the skill folder: `make.py new` makes your copy.

## Pitfalls
| Symptom | Cause | Fix |
|---|---|---|
| The model looks pale, and the side that faces the sun is dark | normals converted with the vertex formula although they were in Blender's axes, so front and back were swapped | convert each from its own axes; `export.py` stops when a normal and its triangle disagree |
| Sunlit facets turn white | light pastel colours under Roblox's sun | more saturation and darker grooves in the texture, sun at 15:00, Brightness about 2 |
| Particles are invisible though the emitter runs | an EditableImage doesn't draw on particles and trails | uploaded ids; for the preview, `rbxasset://` files that `open.ps1` copies |
| Shards fly sideways | `VelocityParallel` flies a picture along its width | `Rotation = -90` for pictures drawn pointing up |
| Snow clouds are cut off flat at the floor | the sprite's lower half is under the ground | lift the emitter (`lift`), accelerate upwards, spread only sideways |
| The roar's ring crosses the face | the effect starts at the mouth bone | a second point ahead of the muzzle |
| The mouth glows white | a PointLight right inside it | range 12, brightness 0.45 |
| Steps and landings sound thin on a phone | all their weight is below 200 Hz | overtones and a knock at 160 to 1100 Hz (`knock` and `body` in `sfx.py`) |
| The roar sounds late | silence at the head of the library file | `starts` in the sound cue |
| A clip plays once although it should loop | a track doesn't know that it loops until its asset has loaded | set `track.Looped` from a table |
| The breath or a trail stays on after a stun | the end marker never came, because the clip was stopped | switch off all streams of a clip in `track.Stopped` |
| Jagged chest border | the plates cut through the body's facets | plate skirts, and the body tucked in under them |
| A pale spur over the front leg, dark slits beside the plates | the skirts ride out over the leg, and the tuck is too deep | sink the last corners into the leg, ease the tuck out at the edge |
| The head floats or the claws sink in lying poses | angles set by eye | change them against the numbers from `check.py` |
| Planted feet slide in Walk or Run | the model moves at another speed than the clip | Walk 2.4, Run 15.5 studs per second, or scale the track's speed with it |
| The tail burst seems late | the tip moves almost 4 studs per frame, so one frame after the contact it is already past | put the marker where the tip is fastest, and the burst on the target, not on the tail |
| Clips the server plays have no effects | such a track reaches the client under the name `Animation` | know the clip by `track.Animation.AnimationId`; the controller does |
| The dead dragon stands up again | a clip that ends gives the pose back to the clip below it | stop the other tracks and `AdjustSpeed(0)` just before the end; `play("Death")` does both |
| A sound that starts again soon after it stopped is silent | the old fade is still running on it | keep the fade's tween and cancel it before `Play` |
| Emitters go on after the creature is gone | the effects live beside the model, not in it | clean up on `model.Destroying`, pause when the model leaves the workspace |
| The ice falls through the floor or stops players | a cloned MeshPart is unanchored and collides | anchor the clones; collision, touch and query off |
| Clips look broken after a change in `shape.py` | they were solved on the old skeleton | run `clips` after `mesh`; `look` and `place` stop until you do |
| `lune` refuses to run in the new folder | aftman and rokit only run tools that the folder lists | `make.py` calls the installed file itself; or set `LUNE` (`ROJO` for rojo) |

## Still weak in the approved version
The owner passed it with these. Improve them if the next creature needs the clip.
- **Fly:** from the side the near wing looks shorter than in the picture, and in the middle of the beat it turns into a thin strip.
- **TailSwipe:** the wind-up is hidden behind the body from the front left.
- **Claw:** the raised paw gets lost against the chest, and the burst covers the contact.
- **TakeOff:** the wing tips dip into the floor on the downstroke.
