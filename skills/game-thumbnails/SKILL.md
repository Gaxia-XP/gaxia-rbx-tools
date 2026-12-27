---
name: game-thumbnails
description: Plan, make and check a Roblox experience's icon and thumbnails so they win the click on the Home page and the detail page: a hook that reads at card size, one idea per image, real gameplay at its best moment, a named signature move, a set of 2-5 distinct thumbnails for Roblox's thumbnail personalization, and the platform rules (16:9 at 1920×1080, square icon at least 512×512 that must survive 150×150, honest content, no essential text at the bottom). Use when a game needs an icon, a thumbnail set, an update thumbnail, a redesign of weak ones, or a critique of them (ทำไอคอนเกม, ทำ thumbnail, ปกเกม, ภาพโปรโมต, ไอคอนไม่ดึงดูด). Not for the in-game UI (use `ui-design`) and not for short videos or ads.
user-invocable: true
---

# Game icons and thumbnails

The icon and the first thumbnails are the only things most players see before they decide to play, and they
see them small, next to dozens of others, for about a second. This skill makes them on purpose and checks
them at that size. Today `roblox-dev`'s ugc-store route says there is no dedicated skill for them; this is it.

## The facts (checked against the Creator Hub docs)

| | Icon | Thumbnail |
|---|---|---|
| Shape | Square, at least 512×512; one per locale | 16:9, ideally 1920×1080; anything else is stretched to 16:9 |
| Formats | image | `.jpg`, `.gif`, `.png`, `.tga`, `.bmp` |
| Seen at | Home cards and lists, scaled down to about 150×150 in places | Home page, and the top of the detail page (up to 10 images or videos) |
| Personalization | n/a | Activate 2–5 thumbnails and Roblox shows each player the best performer; uploads for it stay under 3 MB and 1920×1080 |

- Metadata (icon, thumbnails, title, description) must match the real gameplay and suit a broad audience.
  No age-restricted content, heavy bloodshed, violent contact, guns pointed at the viewer or at a
  character, crosshairs, horrifying or disfigured characters, toilets or excretion, gambling in use, or
  weapons near schools, hospitals and other sensitive places.
- **Do not put essential text or elements at the bottom of a thumbnail**: metadata such as the player count
  can cover it.
- Uploaded video must be authentic gameplay (no voice-over, no real-life footage, no ads or claims like
  "50% off"); it counts against a monthly upload quota. This skill does not make videos.
- The docs say a new icon is auto-generated at first publish and the default image does not match the theme.
  A custom one is almost always worth it.

Re-read the docs pages (`create.roblox.com/docs/production/publishing/experience-icons` and `.../thumbnails`)
before a final upload; they change.

## The bar

Every icon and thumbnail set passes all of these. Each exists because breaking it made art that is ignored,
misleading, or rejected.

1. **It says what the game is in one glance.** Show the game's genre and fantasy (a race, a pet, a base, a
   fight), not an abstract logo or a mood. A new player should be able to guess what they will do.
2. **One idea, one focal point.** One subject, big, lit and in focus, with everything else quieter. Two
   competing subjects lose both. Check by shrinking the image to a quarter and viewing it in greyscale: one
   thing still stands out.
3. **Readable at card size.** Test the icon at 150×150 and 96×96, and the thumbnail at about 320×180.
   Anything the player must read stays legible there; if it does not, it is not part of the design. Prefer
   a face, a creature or a single strong object over text. If a word is on it, keep it to one to three
   short words in a bold face, with 4.5:1 contrast against what is behind it.
4. **Real gameplay at its best moment.** The picture shows what is truly in the game: its art, its UI, its
   characters, at the payoff (the rare drop, the finish line, the giant boss, the full base). It may be
   framed, lit and composed like a cinematic shot; it may not show mechanics, items or graphics the game
   does not have.
5. **A named signature move.** Name the move in five words or fewer ("the pet is bigger than the player",
   "camera low on the ramp") and use it in every image of the set. Logo-swap test: if another game's logo
   would fit unchanged, the move is not strong enough.
6. **Theme and colour from the game's world.** Colour carries genre: bright, saturated and rounded for
   playful and kids' games; muted for somber ones; heavy contrast and darkness for horror. One accent for
   the thing that matters. Avoid the default purple-to-blue gradient that reads as generated.
7. **Edges and safe zones.** Keep the subject out of the bottom strip of a thumbnail and clear of the
   corners that UI overlays (a rank badge, the player count). The icon is shown in a rounded square: keep
   the subject off the extreme corners.
8. **No tells.** See the list in [references/craft.md](references/craft.md).
9. **Honest and allowed.** It passes the content list above, and nothing printed (a rating, a count, an
   award, a "NEW" or "UPDATE" label) is untrue or out of date.
10. **A set, not a copy.** For thumbnail personalization the 2–5 thumbnails differ in what they sell
    (the core loop, the collection, the social moment, the newest update), not only in colour. Same
    move, different idea. Keep several active; do not crown one early.

## Make it

1. **Brief** (write it down): the game in one sentence, who it is for, its personality in three words, the
   core loop in one line, what is new this update, the rarest or most exciting thing a player can get, and
   the game's real art assets and fonts. Ask the user for anything you cannot read from the place.
2. **Look at the neighbours.** `design fetch` 3–5 icons and thumbnails of top games in the same genre. Write
   what they all share (that is the price of entry) and the one thing you will do differently. Reference
   art stays for study; never copy another game's character, logo or composition.
3. **Choose** the focal subject, the hook technique, the signature move and the palette (in
   [references/craft.md](references/craft.md)); write them in the plan.
4. **Capture.** The raw material is the game itself:
   - Studio's free camera (Shift+P in a solo playtest) or `view camera` presets for cinematic angles, and
     `view screenshot` for the capture. Set up the scene first (the best-looking spot, time of day,
     lighting) with the builder agent; clear the HUD unless the HUD is the point.
   - A Blender render of a hero model, when the model is the star (`blender-builder`).
   - For characters, use the game's real avatars, creatures or models; never a real person's likeness.
5. **Compose** in HTML rendered to PNG at exact size (as `mocking-up-game-ui` does for UI): 1920×1080 and
   512×512 (render at 1024×1024 and scale down). Put the capture, the title lettering and any badge in
   strip coordinates, then check the safe zones by overlaying them. `design generate` can make backdrops
   and objects (if it fails: orchestrator skill, "Design images"); reject any image with a tell, never work
   around one.
6. **Check** with the bar, in this order: the greyscale-and-quarter-size test, then card size (icon 150 and
   96, thumbnail 320×180), then full size for edges and artefacts, then the content list. Write a short
   review: pass or fail for each bar item and the logo-swap result.
7. **Show it** to the user with the images in the size players see them, side by side with two neighbours
   from step 2. Fix only what failed. Never upload without their yes.
8. **Upload** (their call, after the yes): the Creator Dashboard (Configurations → Places → Icon /
   Thumbnails), or Open Cloud (`asset upload` for the image, then the experience icon and thumbnail
   endpoints documented in "Manage experience icons and thumbnails"; scopes and errors in `rbx-permissions`).
   Moderation can reject an image, so keep the previous one active until the new one passes.

## Report

The images with their sizes and where they are, the plan (subject, hook, move, palette), the pass or fail
per bar item, the three tests' results, which images were captured from the game and which were generated,
anything printed on them with its source, and what you could not check (how they look on a console or in
the Home page's real layout).
