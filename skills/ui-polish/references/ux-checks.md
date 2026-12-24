# Usability checks for a game screen

Walk these in order. Each step works on what the one before it left: decide what is on the screen before
arranging it, arrange it before choosing what stands out, make the screen work before the flow, polish
last. A polished screen nobody can finish is still a screen nobody can finish.

Judge layout on the phone render. Judge behaviour (what a button does, what is saved) in the code and a
playtest.

## 1. Name the job

Write down: the job of the screen in one sentence; the tasks people come to do, most-used first (from the
game's own numbers when there are any, otherwise from the core loop, and mark guesses "(assumed)"); and the
inventory of every element and every question the screen asks. Then walk each task from start to end and
list what it needs that is missing (a way back, a price, a way to see what you own). A missing piece is
**broken** and comes first.

## 2. Cut what does not help

```
Does a task need it?
├── No → delete it.
└── Yes → does most of the audience need it on most visits?
    ├── Yes → keep it in view, sized by its rank.
    └── No → put it one tap away, opening in place (never more than two levels).
```

Always in view, whatever the tree says: what people need before they commit (a price, what a sale removes),
a way back, and the game's own goals for the screen (kept below what players came to do, and never the one
thing that stands out).

- **Rank.** The few actions that most players use get the size, the spot the thumb reaches, and the
  default; rarely used ones shrink or move down a level.
- **Decoding.** Name things instead of showing codes, put the unit beside the value, label a chart on the
  chart, and give every icon a text label unless everyone reads it the same way (close, back, settings).
- **One task per screen.** A second task gets its own screen or region.
- **Simple forms.** Flat charts, one edge per card, one icon set, equal gaps, aligned edges.

## 3. Take work off players

- **Know it, derive it, preselect it, or ask.** If the game can know the answer (the equipped item, the last
  choice), fill it in, shown and editable. If it can work it out from one thing the player gives, ask for
  only that. If most players pick the same and a wrong guess costs nothing, preselect it. Only then ask,
  with a control that holds the format (a stepper, a list), never free text for a number.
- **Defaults.** Preselect the best option for most players. Never preselect anything that costs Robux or
  currency, shares data, or signs people up; a costly default gets accepted unseen and feels like a trick.
  Where a wrong guess costs the player (which item to sell), preselect nothing.
- **Recognition over recall.** Show recent items first, show up to five choices as visible options rather
  than a blank field, show the value where it is needed instead of asking players to carry it from another
  screen (the price and item on the confirm step).
- **Teach at the point of use.** No tour before the first action. A one-line hint beside the control it
  explains, shown until the first use and then gone; an empty state that says what to do first and offers
  it as a button.
- **Short tasks.** A multi-step task says how long it takes before it starts and finishes inside that; the
  common answer is one tap.

## 4. Group what belongs together

Mark the groups from the tasks, then give each the lightest signal that shows it:

```
Can space alone show the group?
├── Yes → proximity. No box, no line.
└── No (dense toolbar, a group acted on as one, like a card)
    ├── Members sit together → one shared background or border.
    └── A sequence or far apart (steps, a timeline) → join with a line.
Across the screen: same job, same look.
```

- The gap between groups is at least twice the largest gap inside one; a label sits nearer its own field.
- One region holds one group, never two; never a region in a region in a region.
- A line joins only related things, because a decorative line reads as a relationship.
- Each role has exactly one look (primary action, secondary, link, destructive, tag, each card type), and
  things that work differently look different (a tag never looks like a button).

## 5. Point the eye at one thing

- Exactly one element per view breaks the pattern: the top-ranked action, in the one accent. Pair colour
  with a second difference (size, weight, fill, position) so it also works for colour-blind players. Check
  each layer on its own (the screen, and any popup over it).
- In lists you order by hand (menu rail, tabs), put the most important first and last and the least used
  in the middle. A list sorted by data (price, date, rarity) keeps its sort.
- Check: shrink a phone screenshot to a quarter and view it in greyscale. One thing stands out and it is the
  primary action.

## 6. Carry players to the end

For anything with more than one step or one visit (onboarding, quests, a battle pass, a daily reward):

- **Goal gradient.** Show how far along the player is and what is left ("2 of 5", a bar). Count what is
  already done, so progress never reads zero once started, and never goes backward.
- **Open loops.** Show parts of a task as open items (a quest log with ticks and gaps), save progress, and
  reopen where the player stopped. Remove a checklist once everything is done.
- **Peak and end.** End every flow on a result that says what happened, with specifics ("+120 coins,
  Bronze Sword"), what comes next, and one action to move on. Never end on a bare close or a toast that
  fades over the page the player started from. Give the peak (the reveal, the payoff) the most care, and
  fix the worst moment (an error, a long wait, a confusing step) before polishing an average one. Celebrate
  only real milestones; if everything celebrates, nothing does.

## 7. Polish last

Only once 2–6 hold: no engine default reaches the screen (default grey button, default font), every size,
colour and radius comes from the sheet's tokens, and every control has its hover, press, selected,
disabled and loading states.

## 8. Verify

- **Five seconds.** Look for five seconds, look away: can you name the job and the one primary action?
- **New player.** Finish each task as someone who has never seen it, counting what they tap, type, and have
  to remember. Each one is a finding unless a rule above says it must stay.
- **Leave and return.** Close the screen halfway and reopen it: you land where you stopped.

Severity for reports: **broken** (a task fails, or ends wrong: something it needs is missing, the primary
action cannot be found, a costly default is preselected), **friction** (slower or more confusing than it
needs to be, including anything that pulls attention off the task), **polish** (looks only).
