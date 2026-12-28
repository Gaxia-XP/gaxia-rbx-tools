# Pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| A part turns around its middle instead of its joint | `GuiObject.Rotation` always turns around the centre; `AnchorPoint` doesn't change that | Work out where the turn moves the centre and set `Position` (the kit's `Solver` does) |
| A gap opens at a joint | The two pictures end at the joint | Paint both parts past the joint, with a round end; `pack` checks that both have paint there. Or turn the joint less: the dragon's wing tip turns back at most 7° and forward 26° |
| Generated parts: a step or a crumb in the outline beside a joint | Both parts got a round end, or the cut is one straight line over a limb that widens or bends | Joint = middle of the largest circle inside the limb, cut to the two points where it touches the outline, only the part behind round (`limb` in `cutter.py`) |
| A dark bar or crumbs in the back of a bent knee | The knee bends past about 75°, or its circle crosses the edge of the boot | Less `lift`, a shorter `stride`; move the joint until its circle lies on one colour |
| Generated parts: a layer doesn't fit on the others | The tool drew it anew, or it was edited from another limb | Every limb from `layers/full`, the other faces from `layers/head`, each prompt with the KEEP words at the end. `make.py cut` prints how far a layer moved and says `LOOK` when it is too far: ask for that layer again |
| Generated parts: a dark arc across a joint | The outer piece is drawn in front of the piece it hangs on, so its round end shows | List it first in `BONES`: foot, shin, thigh; tail4 before tail3 |
| Generated parts: a strip without outline, often under the chin | The tool left the line open where the neck was | `whole("head", rim=True)` draws the outline again all round |
| One eye stays open in the blink | The lid was cut out as one oval round the near eye | Take everywhere the closed-eye picture differs from the head (`difference`), small pieces too |
| The weapon disappears in the wind-up | The far hand goes behind the head | Raise it in front of the face; the turn of the weapon does the rest |
| Parts drift apart for a moment when the clip changes | Finished label positions were blended: a point on a circle takes a straight line | Blend the joint angles, then solve (the kit does). A change of clip goes through `Play` |
| Thin specks or lines beside a small character | A small image is drawn from a shrunken picture, and the neighbour in the picture leaks in | Keep 20 clear pixels between pieces (`SPARE` in `pack.py`); 4 were too few at 40 to 90 points |
| A dark edge around every part | Clear pixels are black, and scaling mixes them in | Give clear pixels the colour of the nearest painted one (`straight` in `pack.py`) |
| Parts of two overlapping characters are mixed | Each part had its own `ZIndex` and the ScreenGui uses `Global` | One `ZIndex` for all parts, made in drawing order |
| In a `CanvasGroup` some parts show outside its edges | A `CanvasGroup` doesn't clip rotated labels (seen in Studio, December 2026) | Clip with a `Frame` or `ScrollingFrame` and `ClipsDescendants`: both cut rotated parts correctly |
| Blurry on a phone | The picture is smaller than the character in real pixels; a phone has 2 to 3 pixels a point | `pack` prints up to which height it is sharp. Pack fewer or smaller parts; draw a far limb from the near one's picture with a tint |
| A raised arm covers the face | The near arm is drawn over the head | Move the shoulder forward with `x` and lean the body back, or raise the far arm |
| One step looks closed and the next very wide | The far leg stands too far from the near one | `offset` under a third of the `stride`; or, when the legs stand far apart at rest, bring both hips together in the walk with `x` on the thighs, as the fox does |
| The loop jumps | First and last key differ, or a wave doesn't fit the length | `wave` and `gait` always close; for keys by hand `pack` names the channel |
| Feet slide | The background moves at another speed than the feet, or the legs were keyed by hand | Make the legs with `gait` and move the ground at `stride / (.6 * length)` canvas pixels a second, scaled by the character's height on screen over its height on the canvas |
| A swing stops and starts on its way | Too few keys, or the same value twice in a row | The curve rests only where a value turns round or is held: remove the key that repeats |
| The toes dig into the ground while the leg is back | The foot is one piece with the lower leg, so it tilts with it | Give the foot its own part and use the third track of `gait`; or take a shorter `stride`, as the dragon does; or, when the top of the leg lies hidden on the body, key `y` on the upper leg so the lowest point of the sole stays on the ground |
| The character jumps sideways when it turns round | `CENTER` isn't where it stands | Set `CENTER` to the middle of the feet or the body |
| An eyelid or a flame is half transparent for a moment | It was faded | `a` switches at once. Grow a flame with `s` from .05 |
| The background has bare strips beside the notch, or the title is under the top bar | One ScreenGui for both | Two ScreenGuis: background `None`, content `CoreUISafeInsets` |
| Everything moves in step in a crowd | All started at the same time | `Step(math.random() * 2)` once after `new` |
| The frame rate drops with many characters | 30 poses a second for small ones, or hidden ones are stepped | `fps = 15`; step only what is visible |
| It drops a frame the first time a character appears or turns round | All poses are worked out then, once for each pose rate and direction | Make one of each on the loading screen |
| The picture is missing in the game but fine in Studio | `rbxasset://` exists on this PC only, or a user owns the picture of a group's game | Upload it with the user's OK, to the group, and use the image id |
