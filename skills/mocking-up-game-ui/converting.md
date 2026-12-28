# From the approved pages to Roblox: `ui convert`

`ui action=convert` builds a ScreenGui from the approved phone page and its desktop twin: same places, letters, colours and
shapes, with every part named after its `data-ui`. It lists what Roblox can't do. It never changes the look by itself, so a
fix is made on the page, and the user sees the page again when its look changed.

It runs on the user's PC, not on the cloud server. It needs Node 22, Chrome, Chromium or Edge, and Roblox Studio installed.
If it can't run, tell the user what is missing and what a hand build with `ui-design` loses (exact places, sizes and letters)
before you build that way.

## Steps
1. **Mark up both pages**: the five `data-*` attributes (`html-recipes.md`, Markup). `example/` is a finished pair.
2. **Plan**: `ui action=convert page="C:/game/mockups/lobby-phone.html" desktop="C:/game/mockups/lobby.html" name="Lobby"`.
   Full paths. Nothing is uploaded, and Studio isn't touched. `name` is the main ScreenGui's: no window (`data-gui`) on the page may have it.
   Without it the page's title is the name, by its letters A to Z: a title in Thai alone gives none, and is refused.
3. **Work the answer off** (table below): fix `errors`, then `screens`, then each `listed` line on the page, and plan again.
   A line you leave is something the user must know. Look at the art sheet yourself: each picture whole, with nothing of its neighbours in it.
4. **The user checks the page on the web**, before anything goes into Studio. Open both pages live in a browser (the gate package in `SKILL.md`), and
   say in the same message what their yes starts: the build in Studio, and the upload of how many new pictures to whose account. The plan doesn't
   know the account: it is the group that owns the open place, else the creator set for Open Cloud, and all pictures go up when that is another one
   than before. Add the lines you left. Ask one thing: does the page pass? Then wait.
5. **After the yes, don't ask again**: the same call with `apply=true upload=true`. A yes to the page is a yes to uploading the pictures it is made of.
   It holds for the page as they saw it, also when nobody spoke of an upload then: tell them the lines you left with your report. Ask again only when:
   - **the page's look changed** after the yes, also by your own fix of a few px: show them the page on the web again. That yes covers its new pictures.
     A change nobody sees (a name, `data-live`) needs none: plan again, and go on.
   - **somebody's work in Studio is in the way**, a picture was sent and never answered, or Roblox refused one: do what `next` says.
6. **Look at both compare pictures**: the page above, Studio below, for the phone and the desktop. Look at each part at full size.
   Studio's half can be softer, and small white text greyer, than in the game: its view isn't at 100 %, so the picture is resized. That is no fault of the GUI.
   No picture means it isn't checked: don't call it a match.
7. **Wire it** from a script outside the GUI, by the `data-ui` names (below). Then test it in play.

## The answer
| Field | Meaning, and what to do |
|---|---|
| `errors` | nothing can be built until these are gone: a font that is missing, a picture that doesn't load, an element without a name. Fix the page |
| `listed` | what is built differently from the page: `element`, `what`, `todo` |
| `screens` | what is wrong on the seven `ui lint` screens: small letters or buttons, off the screen, new overlaps, under Roblox's buttons. `todo` in px of the phone page |
| `more_listed`, `more_screens`, `remarks_file` | the answer shows 10 of each. The file, `remarks.txt`, has all of them: read it |
| `console`, `more_console` | what Chrome logged: a file that didn't load, often only the backdrop. The answer shows 5 lines, and `more_console` is how many more there are |
| `desktop` | "desktop not proven": you gave no desktop page, so big screens are a guess. Tell the user |
| `pictures`, `new_pictures`, `art_sheet` (plan) | how many pictures the GUI has, how many of them nobody has uploaded yet, and the sheet that shows them all, those marked **new**. A picture that another owner has is uploaded again for this one. No sheet: no pictures |
| `made`, `instances`, `art`, `uploaded` (apply) | what was built, from how many pictures, and how many of them went up now |
| `lint`, `more_lint` | `ui lint` on all screens, without the two findings that are normal here. The answer shows 10, and `more_lint` is how many more there are: run `ui lint` for them |
| `lint_problem` | why a GUI wasn't linted. With `lint: null` none was: that is not a clean result. Tell the user, and run `ui lint` yourself |
| `pictures` (apply) | the two compare files. `null` comes with `picture_problem`: why there are none |
| `not_in_pictures` | parts that the page has closed or hidden. Open them in Studio to check them |
| `ok: false` with `error` | it stopped, and `error` says why and whether anything was built. Do what `next` says before you call again. `left`: the pictures that aren't uploaded yet. `uploaded`: how many went up all the same: tell the user |
| `next` | the next step |

Files are beside the page, in `roblox/<Name>/`: `plan.json` (everything of the plan), `art/`, `art-sheet.png`, `remarks.txt`,
`compare-phone.png`, `compare-desktop.png`. `roblox/images.json` remembers what is uploaded, and for which owner: keep it, or
the next convert uploads all of it again. A picture that was sent and never answered stays in it as `{"sent":true}`, and isn't
sent again: look for it in the user's creations on Roblox, and write what `next` says.

## What becomes what
| | |
|---|---|
| **Native** | colour, transparency, corners (four alike), border and outline, `box-shadow` (hard, soft, inset, several), one linear gradient with up to 20 stops, text with outline, gradient or shadow, `rotate`, clipping, scrolling, opacity |
| **A picture** | `<svg>`, `<img>`, `<canvas>`, `clip-path`, `mask`, `skewX`, CSS filters, `border-image`, a `url()` background, radial and conic gradients, repeating gradients, several gradients on one element, one blended with a colour (`background-blend-mode`), a fill that ends inside its see-through border or its padding (`background-clip`) |
| **Not possible**, listed | `backdrop-filter`, `mix-blend-mode`, 3D transforms, `letter-spacing`, `word-spacing`, small capitals, justified lines, slanted, mirrored or stretched letters, underlines, `::first-letter`, `...` at a cut text, a highlight behind words that wrap (one box around all its lines), corners and borders under a `scale` that differs by side, `column-rule`, the bullets and numbers of a list, `<progress>`, `<meter>` and form fields, a shadow root, animations (built as at rest), letters over 100 px on a large screen (drawn at 100) |

- A drawing with no text, name, button or live part inside becomes **one** picture: a burst with its icon is one. A shape that
  holds text is a picture of the shape alone, with real text on it.
- A picture in one colour is uploaded white and coloured in Studio, so one upload serves every colour. Pictures that look the same are uploaded once.
- **Patterns:** one repeating layer an element becomes a tile, which never stretches. Two on one element become one picture, which
  stretches with its box. Put the second in an element of its own, or one in `::before` and one in `::after`.
- **Icons:** an `<svg>` or `<img>` keeps its shape. An icon as CSS `background-image` stretches with its box.
- **Pixel art:** a PNG file in an `<img>` with `image-rendering:pixelated`, and no border, corners or background on it, stays sharp at any size.
- **Tilted parts:** keep gaps inside them at 2 px or more. Studio draws a tilted frame a little larger, so 1 px closes or thins.

## Two pages, one design
The phone page gives the **look**: border, corners, pattern, words, and the letters' share of their box. The desktop page gives
only **place and size**. So both pages are one design, laid out twice. A desktop page with other borders, words or proportions is
listed ("looks different on the desktop page") and built like the phone's. This is what differs most when it goes wrong.

- **Write each block once** at its phone size. On the desktop page place the same block again and scale it: `.at` and `--k` in `example/style.css`.
- **Only on the desktop** (a key hint): a part that the phone page doesn't have isn't built. Put it on both pages with the same
  `data-ui`, and `visibility:hidden` on the phone page. It is built with `Visible = false`, and a script shows it. See `DashKey` in the example. Not `display:none`: it has no size.
- That works for text and plain CSS only. A hidden picture isn't cut: draw such a part visible on both pages, and hide it from the script.
- **What belongs together goes inside one named element**: the badge on an icon's corner, the tag on a card, the name under a picture.
  Each element is fitted to other screens on its own, so neighbours that only stand together come apart.
- **Buttons or tabs in a row** go inside one named element too when they are about twice as wide on the desktop page, or more. On a smaller phone a part
  stops at 85 % of its phone size, but parts that stand on their own still move closer, and overlap. In one element a gap of 4 px stays open when its parts
  grow about alike. When only one of them gets much wider they need more, and `screens` gives the px.
  On their own they need more room between them on the phone page: `screens` gives the px.
- **Borders in whole px, on both pages.** A bar with a 4.5 px border (3 px at `--k:1.5`) shows one dark px between its fill and the border.
- **A window over the HUD** gets `data-gui`, and is drawn open. The script closes it. Its name differs from `name`, from the other windows' and from every top-level `data-ui`: the same name is an error. If it covers too much, give it a page pair of its own.
- **Roblox's own buttons** take 164x58 px at the top left of the safe area, on every screen. Keeping just that free on the phone page isn't enough:
  on a smaller phone your block moves in and shrinks, and the buttons don't. Start a text or a button at `left` 240 px or more, or at `top` 65 px or more.
  That is enough when it starts in the first 600 px from the left on the desktop page, or the first 360 px from the top. Further right or down there it needs more.
  Closer can work (195 px when it starts at the same share of the width on both pages): `screens` gives the exact px.

## Text, bars and lists that a script changes
- **Text:** `data-live` on the element that itself holds the words. On one around it nothing happens. A headline of two stacked copies
  needs it on both.
- **Its room:** a longer text than the label has room for shrinks. `listed` says how many px there are. Give the element the width of its longest text.
- **Several lines** are one label, `Text`, only when all of this holds: the lines are far enough apart (`line-height:1.5` for Kanit and
  Prompt, 1.2 for Montserrat; `listed` gives the range of any font), the text has no element but `<br>` and no empty line in it, and it
  has as many lines on both pages. Otherwise each line is a label of its own, `Text_1`, `Text_2` and so on, and `listed` says why.
  In one label a text of fewer lines is drawn larger, one of more lines smaller: keep texts about as long.
- **Thai has no spaces**, and Roblox breaks a line only at one. One label for several lines gets a line break where the page has it. In a
  new text the script must write `\n` where the line should end.
- **Bars:** `data-live` on the fill, inside its track. X Scale 1 is full.
- **Lists:** what scrolls on the page (`overflow-y:auto`) is a `ScrollingFrame` named `Scroll`, with no scroll bar, and `listed` says so. Turn it on when a player
  can't see that there is more: `ScrollBarThickness = 6` on it. Do it from the script, so a later convert isn't refused.
- **Many equal cards** (an inventory, a shop): the page shows a few of them, and the script clones one for the rest. With a picture
  in each card, a page of a thousand elements takes about a minute to convert.

## Wire it by name
A `data-ui` element is a Frame, or an ImageButton with `data-button`. Its words are a TextLabel inside it named `Text`. A text of
several lines that isn't one label (above) has no `Text`: its lines are `Text_1`, `Text_2` and so on. A text with a drop-shadow has
a second label, `Text_Shadow` (`Text_1_Shadow` for a line): set both. A converted button has no hover or press look: the script gives it one.

A window with `data-gui` is a ScreenGui of its own beside the main one, by that name. Its parts are **not** under the main one: ask the
window for them. Open and close it with `Enabled`.

```luau
--!strict
-- StarterPlayer.StarterPlayerScripts.LobbyController: outside the GUI, so a new convert doesn't delete it
const Players = game:GetService("Players")
const UserInputService = game:GetService("UserInputService")

const playerGui = Players.LocalPlayer:WaitForChild("PlayerGui")
const lobby = playerGui:WaitForChild("Lobby")
const quests = playerGui:WaitForChild("DailyQuests") :: ScreenGui -- the window: data-gui="DailyQuests"

--- The part of one ScreenGui with this data-ui name. Stops the script with an error if it isn't there after 5 seconds.
local function part(gui: Instance, name: string): any
	for _ = 1, 50 do
		const found = gui:FindFirstChild(name, true)
		if found then
			return found
		end
		task.wait(0.1)
	end
	error(`no part "{name}" in {gui.Name}: a wrong name, or it is in another ScreenGui`, 2)
end

part(lobby, "CoinsText"):WaitForChild("Text").Text = "2,450"
part(lobby, "DashKey").Visible = UserInputService.KeyboardEnabled

quests.Enabled = false -- the page draws it open
part(lobby, "Quests").Activated:Connect(function()
	quests.Enabled = true
end)
part(quests, "CloseQuests").Activated:Connect(function()
	quests.Enabled = false
end)
```

A bar: `fill.Size = UDim2.new(share, 0, fill.Size.Y.Scale, fill.Size.Y.Offset)`.

A picture is an ImageLabel named `Art`: inside `<Name>` when the `<svg>` or `<img>` has the `data-ui` itself, else inside `<Name>_Icon` for an
`<svg>` and `<Name>_Img` for an `<img>` in it (with its class in place of Icon or Img when it has one). An `Art` can be cut to its own
drawing, and then another picture stretches in it. To swap it, copy the picture and its colour from the other icon's `Art`, and give it the whole box:

```luau
--!strict
--- Shows another icon's picture in `art`.
local function swapIcon(art: ImageLabel, from: ImageLabel)
	art.Image = from.Image
	art.ImageColor3 = from.ImageColor3 -- a picture in one colour is uploaded white
	art.ScaleType = Enum.ScaleType.Fit
	art.Size = UDim2.fromScale(1, 1)
	art.AnchorPoint = Vector2.new(0.5, 0.5)
	art.Position = UDim2.fromScale(0.5, 0.5)
	const shape = art:FindFirstChildWhichIsA("UIAspectRatioConstraint")
	if shape then
		shape:Destroy() -- it holds the old drawing's shape
	end
end

const lobby = game:GetService("Players").LocalPlayer:WaitForChild("PlayerGui"):WaitForChild("Lobby")
swapIcon((lobby:FindFirstChild("Skill1", true) :: any).Art, (lobby:FindFirstChild("Skill2", true) :: any).Art)
```

## Fonts
- The font must be on the page (a Google Fonts link or `@font-face`) or on the PC, and Roblox must have it: its built-in families, and
  the ones of its store. A wrong one is an error that names the closest. Change the page, and show it to the user again.
- Fredoka is **Fredoka One** in Roblox, with one weight. `font-family:Fredoka` is an error at any weight. Write `font-family:'Fredoka One'; font-weight:400`, and load
  it with `family=Fredoka+One` in the Google Fonts link.
- Thai: **Kanit** or **Prompt**. In any other font Roblox draws Thai in a stand-in, and `listed` says so.
- "The letters of X are not measured": its size is a guess. Compare the letters in the compare pictures first.

## Converting again
Change the page, plan, show the user the page on the web if its look changed, apply. An untouched GUI is rebuilt, and only new pictures go up. Don't edit the GUI in Studio: change the page.
If somebody did, the call is refused with the list (`edits`, all of them in `edits_file`). Ask the user. `replace=true` drops their edits.
What counts: every property that the converter set, the common ones that it left alone (picture, colours, text, size, place, shown or not),
parts added or gone, attributes and tags. Any other property that it never set isn't seen, and a rebuild drops it unsaid.

## Symptom → cause → fix
| Symptom | Cause | Fix |
|---|---|---|
| A square box behind a picture | its frame has a colour, or the page's background was drawn into the picture | take the background off that element on the page, and convert again. Not `BackgroundTransparency` in Studio: that is an edit, and the next convert is refused |
| A thin pink, dark or light line at a picture's edge | the colour under its clear pixels shows when it is made smaller. The converter fills those pixels, so this is a picture uploaded in another way | upload it through `ui convert` |
| Error: the font isn't on this PC | the page names it, and nothing loads it | add its Google Fonts link or an `@font-face` |
| A tag leans the wrong way, or its letters lean | `skewX` and `rotate` on one element | use one of them. Or put `rotate` on a wrapper, and `skewX` inside it |
| "its slanted letters" | the bar is skewed, and its text isn't skewed back | `skewX(9deg)` on the direct child of a bar with `skewX(-9deg)` |
| Stripes or dots stretch | two repeating layers on one element | one layer an element |
| Letters too small on `phone_small` | under 17 px on the phone page | 17 px or more. Buttons 52 px or more |
| Two parts overlap on the small phone only | they stand too close on the phone page, often a row that is much wider on the desktop page | move them apart by the px that `screens` says, or put both in one named element |
| "off the screen, with no room to move it" | the window, with what sticks out of it, is longer than a small screen | make it narrower (or less high) by the px that `screens` says, half at each side, or larger on the desktop page |
| Parts that belong together drift apart | siblings, each fitted on its own | put them in one element with a `data-ui` |
| A part is missing on the desktop | only the desktop page has it | draw it on both pages, hidden on the phone page |
| "already exists and wasn't made by ui convert" | another GUI has that name | ask the user: `replace=true`, or another `name` |
| "already exists, and a rebuild would lose … edits" | somebody changed the GUI in Studio | show the user the list. `replace=true` only with their OK |
| "already exists and was made from another page" | two pages give their GUIs one name | another `name`. `replace=true` only if the user wants this page in place of the other |
| "there are 2 instances named …" | the GUI was copied in Studio, and the copy kept its name | ask the user which one stays. Rename or delete the other, then the same call again |
| "the page changed since the plan" | the page was edited after the plan | plan again. If its look changed after the user's yes, show them the page again first |
| No compare picture | Studio isn't drawing: minimized, covered, or the PC's screen is off. Or a play test runs | ask the user to bring Studio to the front with the screen on, or stop the test. Then the same call again |
| "Studio couldn't load …" | Roblox can still be checking new pictures | wait a few minutes, then the same call again. The same again: tell the user |
| `ui lint` says `screen_insets` | the GUI uses `DeviceSafeInsets`, as the page's safe area does | expected on a converted GUI. Leave it |

## The example
`example/lobby-phone.html` with `example/lobby.html` gives no `errors`, nothing on the seven `screens`, 19 pictures, and this in `listed`:

<!-- the example's list -->
```text
Seconds: has 60.4 px for its text, and a longer one shrinks: make room beside it on the page, or give it a width that its longest text fits in
Seconds: its shadow is a label of its own, Text_Shadow: set the text of both
```

Both can stay: two digits have room, and the second line is for the script.

`example/roblox/Lobby/` has what the call made: the 19 pictures in `art/`, `art-sheet.png`, and both compare pictures, taken in Studio with the pictures
uploaded. The `E` badge is missing in Studio's desktop half because only a script shows it. There is no `images.json`: an id belongs to the account
that uploaded it, so your own convert uploads the pictures again, once the user has approved the page.
