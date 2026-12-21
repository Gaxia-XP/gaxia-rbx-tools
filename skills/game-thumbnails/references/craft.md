# Craft for icons and thumbnails

## Pick the lane

Walk this once per set. The lane sets the defaults below; a game can honestly fit several lanes, so make
the other lanes for the other thumbnails in a personalization set.

```
How should the game feel to the player it is for?
├── Loud, social, silly → CHAOTIC: lots of small moments, a crowd, stickers and labels as texture
├── Playful with one strong world or character → WORLD: one saturated world, one mascot or hero object
├── Capable, competitive, focused (fighting, racing, tycoon at scale) → CLEAN: one heroic subject,
│     dark or neutral ground, one warm accent
├── Calm, cosy, collect and decorate → SOFT: gentle light, warm tones, rounded shapes, one lovely thing
└── Scary or intense → DARK: heavy contrast and colour balance, a silhouette, a hidden detail
```

| | World | Chaotic | Clean | Soft | Dark |
|---|---|---|---|---|---|
| Subject | A mascot or hero object, big | A crowd, a pile, an absurd scale | One hero, low camera | A creature or a room, close | A silhouette or a face half in shadow |
| Palette | One saturated ground | Many, held together by one outline weight | Near-black plus one accent | Warm, low contrast, one bright spot | Desaturated plus one cold or red accent |
| Text | None, or one to three words | Often a bold shout, never more | None | None | None |
| Light | One bright key from a side | Flat and bright | Rim light on the hero | Soft and warm | Single harsh source |

## Hooks (pick one per thumbnail, a different one for each in a set)

| Technique | Use it when | How |
|---|---|---|
| Scale surprise | Something is much bigger or smaller than it should be | The boss, pet or prize fills the frame while a tiny player stands in front |
| The payoff moment | The loop has a satisfying peak | Freeze it: the rare drop landing, the finish, the tower falling |
| Before / after | A progression is the pitch | Left small and plain, right huge and glowing, with one clear divide |
| The collection | Collecting is the pitch | A neat spread of the best items with one rare one lit differently |
| The face | A character carries the game | A big expressive face looking at the next thing the player does |
| The question | A mystery is the pitch | One object with something wrong or hidden about it, no text |

## Composition

- **One focal point** in the middle third, off the bottom strip. Eyes, a pointing hand or an arrow can aim
  the viewer at it; a face is the first thing the eye finds.
- **Value first.** The subject has the biggest lightness step in its neighbourhood. Check in greyscale.
- **Silhouette.** The subject's outline alone should say what it is. Cut away anything that merges with it.
- **Depth.** Foreground, subject, background, with the background simplest and slightly softened. One light
  direction, and every shadow agrees with it.
- **Crop for the small size.** Zoom until the subject is bigger than feels comfortable at full size; that is
  about right at 150×150.
- **The icon is a different picture.** Do not just shrink the thumbnail. Crop to the one subject, centred,
  with a strong ground. Square, and keep it off the corners because the card rounds them.

## Colour

At most three colours plus one accent; the accent marks one thing. Let the game's own art set the palette so
the click matches what players find. Genre colour from the docs: bright and saturated for fantasy and kids'
games, muted for somber, heavy balance and contrast for horror. Text on a coloured field takes white or a
dark shade of that colour, not black or grey.

## Lettering (only if the design needs it)

One to three words, a heavy rounded or condensed face, at least about 12 % of the frame height so it
survives 320×180, with a solid or outlined contrast, off the bottom strip. Break by meaning and keep to one
emphasis. Banned words: "best", "ultimate", "amazing", "OP" when it is not true of the game, and any claim
Roblox's thumbnail rules forbid (prices, discounts, "free" offers). A logo is the game's own mark and
nothing else.

## Art

Generate only objects, materials, skies, backdrops and lettering, never a real person, and never anything
that shows the game doing something it does not do. Prompt formula:

> [subject, exact], [material and finish], [palette hexes], [light: direction, quality, colour], [camera:
> lens, angle, framing], [background], no text, no people, no logos.

Reject and regenerate any image with melted or extra details, wrong lettering, a light direction that does
not match the set, plastic sheen in a stylised set, or a figure that reads as a real person.

## The tells

Fail an image that shows any of these:

- a purple-to-blue gradient ground with a centred character: the default template
- a subject lost in the middle of a busy scene, with no one thing bigger or brighter than the rest
- text that is tiny, in a thin face, or over a busy part of the picture
- essential content in the bottom strip, or under the corners that overlays cover
- stock-looking floating coins, sparkles or rockets that are not in the game
- glows with no source, neon outlines on everything, glass on everything
- an upscaled low-resolution screenshot, or a visible HUD cropped halfway
- a thumbnail and icon that look like two different games
- a "NEW" or "UPDATE" banner that never goes away, or a claim that is not true
- a character, logo or composition borrowed from another game
- every thumbnail in a set with the same layout and only the colour changed

## Review (write the answers)

1. **The one-second test:** from the card-size view alone, what is the game and what will I do?
2. **The quarter-size test:** shrunk and greyscale, what stands out?
3. **Logo swap:** would another game's logo fit?
4. **The move:** where is it in each image?
5. **Neighbours:** next to the two closest competitors, where is this stronger and where weaker?
6. **Honesty:** can every pixel of it be found in the game?
7. **Set:** do the thumbnails sell different things?
