# Motion for Roblox GUIs

Most "feels off" comes from motion that is default, too slow, or fighting the layout. Decide whether it
should move at all, then which curve, then how long, then check it.

Tool facts first: the sheet's `transition` (on the base rule) animates style changes between states (see
`ui-design` §4 and §7); the `Motion` component (`ui-handbook`) animates `UIScale` for pops, press squash,
bumps and counters; anything else is a `TweenService` tween you write in the controller. Never tween
`Position` or `Size` of an element a layout or sheet also controls.

## Should it move?

```
How often will a player trigger it?
├── Constantly (every tap, a hotbar, repeated purchases) → no animation, or a press squash under 100 ms.
│   Speed beats smoothness.
├── Occasionally (a window, a menu, a toast) → standard, under about 300 ms.
└── Rarely (a reward, a level-up, a first-time reveal) → may be choreographed, up to about 2.5 s.
Then: does it answer a question (where did this come from? did that register? what changed)?
├── No → cut it.
└── Yes → continue.
```

## Which curve?

| Situation | Curve |
|---|---|
| Entering the screen | ease-out (`Enum.EasingStyle.Quint` or `Exponential`, `Direction.Out`): the fast start reads as an instant response |
| Leaving the screen | ease-in-out or ease-in, faster than the enter |
| Already on screen, moving or resizing | `Quad`/`Sine` in-out |
| Hover or colour change | a short ease, about 150 ms, through the sheet's `transition` |
| Constant (a spinner, a marquee) | `Linear` |
| Playful physical thing (a pet, a coin, a pop) | a small overshoot (`Back`) at most; never on plain menus |
| Follows a finger or can be interrupted | retarget from where it is now; never restart from the start value |

A slow-start curve alone never belongs on an entrance: the slow start reads as lag.

## How long?

| What | Duration |
|---|---|
| Hover, press, colour | 0.10–0.15 s |
| Tooltip, dropdown | 0.15–0.25 s |
| Window, drawer, toast | 0.20–0.30 s |
| Screen change | 0.30–0.40 s |
| A choreographed one-off | up to about 2.5 s of motion, with no dead stretch |
| Holding on words to be read | about 0.25 s per word, at least 1.5 s |

Exits run 20–30 % faster and quieter than enters. If it feels slow, cut duration before anything else.

## Rules

- Move `UIScale`, `Rotation` and transparency; avoid animating layout.
- **Interruptible by default.** Never lock input during a motion. Start the next motion from where the
  element is on screen. A reversal aims at the current selection, with no long tail. Only something that
  cannot physically undo (a chest opening) may run to its end, and then briefly.
- **Enter from a shape, not from nothing.** Pop in from scale 0.9–0.95 with transparency, never from 0.
- **Scale from the trigger.** A card's detail view grows from the card; a toast comes from its edge. Paired
  elements share duration and easing.
- **Animate the change only.** Count one number up, or change one digit; do not re-run the whole counter on
  every update.
- **No hand-offs mid-morph.** Swapping one element for another halfway through a slide twitches. One shape
  continuously becomes the next.
- **Loading is worth watching or invisible.** No bouncing dots; a calm shimmer, timed steps, or an
  optimistic state.
- **Do not replay entrances for things already at rest** when the screen opens.
- **Reduced motion.** Where the player has asked for less motion, give the same information with no
  movement (a fade or an instant change).
- **Clicks assist, drags are direct.** A tap may snap or spring; something following a finger has no easing
  under the finger.

## Physical motion and choreography (rare moments only)

Honour the object you borrow: paper does not fade or pass through things. Then layer:

- **Anticipation:** a small counter-move before the big one.
- **Arcs:** travel along a curve, because nothing real moves in a straight line (a coin flying to the
  counter).
- **Squash, follow-through, overlap:** parts arrive at different times; small parts react to big ones.
- **Clear before coming forward:** an object leaves its container before it scales past it.
- **Always a target:** the eye has somewhere to go at every moment. A bare stretch between two beats is
  dead; cut it or give it a destination.
- **Land success as the peak.** The end of a flow is what players remember, so the thing the screen has
  been holding back happens now. Pointer, touch and gamepad paths all reach the same ending.

Write a multi-stage motion as a storyboard with named timing constants at the top of the controller (a
comment line listing the beats, then one table of start times in seconds), tune live, then hard-code.

## Sound and haptics

Add them only to rare or physical moments. A sound has a visible cause on that same frame. Nothing on
resets or passive state changes. Choose it from the game's own world by naming the real object that makes
it; if it could be any game's pickup chime, replace it. Verify sound ids with the `audio` tool (see
`audio-vfx`) and hand the hookup to the FX agent when it is theirs.

## Check it

You cannot scrub frames in Studio the way a video editor can, so check what you can and say what you
could not:

- **Start and end states.** `view screenshot` before the trigger and after it settles; the end state must
  be the same however it was reached (tap, click, gamepad, interrupted).
- **The numbers.** Read each `TweenInfo` or `transition`: duration against the table above, easing
  direction, and that exit is shorter than enter.
- **Reversal.** Trigger it, then undo it halfway in a playtest (`playtest run`): it returns smoothly to the
  right place.
- **Origin.** Anything that comes from a trigger starts at the trigger's centre: print both positions.
- **Collisions.** Nothing overlaps or clips by accident mid-motion, including on `phone_small`.
- **Not seen.** List motion you could not watch (hover on touch, a reveal that needs real server data).
