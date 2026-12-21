# Tells of a generated or template Roblox UI

Nobody can point at the one element that makes a screen look generated. A model (or a tired human) picks
the most common option for every decision at once, and fifty median choices add up to a watermark. So walk
the whole screen: list each sign you find and where it lives, then fix them together, in the sheet.

Removing tells is half the job. A clean screen that could belong to any game is just the next template, so
finish with the check at the bottom.

## Surfaces and colour

- A purple-to-blue or pink gradient on panels, buttons or the active tab, picked because nothing else was
  chosen → one neutral surface set, and an accent derived from the game's world.
- Gradient text on titles, numbers or the logo → solid text colour.
- Coloured glows, glow outlines on every pill, drop shadows on every label → remove. Depth comes from
  surface steps, a hairline `UIStroke`, and one `UIShadow`.
- Neon or very high-contrast borders on every container → a quiet stroke, about 6–10 % visible.
- Many near-identical tints for text (five lavenders) → three text roles from one ramp.
- Everything highlighted, so nothing leads → one accent, used once or twice per screen.
- A frosted-glass look over a flat background → a plain raised surface, unless the 3D world behind it
  really shows through and is worth showing.
- Cream paper with muted earth tones, or the Roblox default dark grey with white Gotham, left unchosen →
  fine only when the game's world calls for it.

## Type

- Every label bold or heavy, so weight carries no information → regular body, bold for titles and one value.
- Uppercase with wide tracking on every label → sentence case, unless the real object you borrowed is
  uppercase (a stamped tag, a ticket).
- A different size for every text → a short scale of at most five sizes.
- Numbers in mixed formats (`1,200` beside `1200.00`) → one format.
- The default font on everything, or six fonts → one interface face plus at most one partner used for one
  decision (a title, a number).
- A thick black outline on every text (the "kids" default) → only where it is needed for contrast over a
  busy scene, and then in the sheet as one rule.

## Icons

- Emoji as menu icons, status or decoration → one icon set at one size and stroke, coloured by a text role.
  Third-party brand marks keep their real colours.
- Icons nudged off their column, or in many sizes → one icon box width per list.
- A sparkle for "special" or "new" on everything → one quiet badge where it is true.

## Spacing and structure

- Arbitrary values everywhere → steps on one scale; one row height, one gap, one card padding per set.
- Groups closer to their neighbours than to their own items → smaller gaps inside a group than between
  groups, so no lines are needed.
- A divider where spacing would do → delete it.
- A subtitle that restates the title → delete it.
- A container inside a container inside a card → run the content to the edge of its parent; delete wrappers
  until each surface has a job.
- Two mechanisms for one job (a progress bar and a step counter, a toast and a visible change) → keep the
  better one.
- A control floating beside the thing it acts on (a clear button next to a search box) → inside the field.
- Three equal cards in a row, every card the same, because it was easy → size by importance and let the
  content break symmetry.
- Everything a full pill or the same corner radius → radius by size, with nesting maths.
- Border + shadow + stroke + gradient on one surface → one depth cue.

## Copy

- Greeting headlines ("Welcome back, Player! 👋"), exclamation marks, hype words → the screen's real title.
- "OK", "Submit", "Confirm" on a button → what it does, verb first, with the amount when currency moves.
- Placeholder names and numbers (Player1, 1234, Lorem) → specific plausible content from the game's world.
- Claims nobody can check ("Best game ever!", fake player counts, fake ratings) → delete or make true and
  specific. Never invent a number, an award or a review.

## Motion

- Looping pulses and glows on things that are not live → static.
- Everything popping in from a different direction on open → one short pop and a small stagger.
- Bouncy overshoot on every button → one ease-out curve; bounce only for playful physical things.
- Animating Position or Size of things a layout or sheet also controls → animate `UIScale` or the sheet's
  `transition` instead (`ui-design` §4, `ui-handbook` Motion).

## Visuals

- A glossy abstract orb, a purple nebula or stock-looking floating coins and sparkles as decoration, with
  no relation to the game → the game's own art, or nothing.
- Text, fake buttons or a fake logo baked into an image → real text in the GUI over a clean image.
- An image that does not blend into the UI (a hard edge, a different black) → match its background and
  soften its edge.
- A picture on every panel → a picture only where it helps, usually the hero or reward.

## Final check

1. Swap in another game's name. If the screen still fits, push the copy, the art and the one signature
   detail until it does not.
2. Name the one choice another game could not paste. No answer means the moment is not done.
3. Delete one more thing. If something breaks, put it back and stop.
