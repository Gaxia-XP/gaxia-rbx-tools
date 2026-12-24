# Capture tools: slow-motion look-dev of an effect in Studio

From the Candy Night VFX work. They film an effect that `FxPlayer` (`../../runtime/FxPlayer.luau`) plays in
Studio and turn the frames into strips, grids and GIFs at effect time. Use them for step 9 (Studio) or to
show the user a timed strip. Python 3 with Pillow; `grab.py` is Windows-only (Win32 PrintWindow, the same
call gaxia-rbx-tools's `view` uses, so a covered Studio window still captures; a minimized window or a
sleeping display gives blank frames).

1. `python harness.py play --items items.json --ts 0.1 --preroll 1.5 --length-ms 1600 > play.luau`
   (each item: template name under `ReplicatedStorage.VFX`, tier, `at_ms`, anchor path or `[x, y, z]`).
   The default camera is the Candy Night roll view: pass `--keep-camera` in any other place.
2. `python grab.py --title "<Studio window title>" --seconds 12 --fps 12 --out CAP`, then run `play.luau`
   with gaxia-rbx-tools `script run` (Edit mode, a DEV place).
3. `python board.py frames CAP --ts 0.1` finds effect time 0 from the green marker.
4. Look: `board.py strip`, `grid.py`, `gif.py` (effect time); `sheet.py`, `wallgif.py` (wall time, for
   real-speed play tests with no marker).
5. `python harness.py cleanup > cleanup.luau` and run it: it restores the camera and removes the marker GUI.

Not brought over: `uploads.py` and `make_phone_scripts.py`, which only fit the Candy Night project's folders.
