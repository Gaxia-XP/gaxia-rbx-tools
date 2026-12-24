# Third-party notices

Parts of the skills in `skills/` are adapted from the MIT-licensed projects below. Every file that carries
their material says so in its first lines. Their licences are reproduced here as the MIT licence requires.

The Gaxia packages bundled in `server/assets/gaxia/` (installed into a place by `script install_gaxia`) include
open-source libraries under the MIT and Apache-2.0 licences; their notices and licence texts ship next to the
payload in `server/assets/gaxia/THIRD_PARTY_NOTICES.md` and `server/assets/gaxia/THIRD_PARTY_LICENSES/`.

Other sources, for the record:
- Roblox Studio Assistant's built-in skills: facts about the Roblox API were learned from them; the text in
  this repo is our own writing, not theirs.
- lef's anime VFX guide (github.com/Wongsakorn-krub/SKILL_AI_VFXROBLOX): principles learned from it; the text
  of `skills/audio-vfx/references/style-anime.md` is our own writing. The texture ids it lists belong to
  other creators and are marked preview-only there.
- luau-lsp (MIT, github.com/JohnnyMorganz/luau-lsp): its Windows release binary, Roblox API type definitions and
  API docs are in `luau-lsp/`, unmodified, with its licence in `luau-lsp/LICENSE.md`. The API docs' text comes from
  Roblox's creator docs (CC BY 4.0, github.com/Roblox/creator-docs). On macOS and Linux `script typecheck` downloads
  the binary from that repo when the user agrees (`install: true`).
- `skills/ui-polish` and `skills/game-thumbnails`: distilled from the Charles Liu skill set (charles-unslop,
  charles-polish, charles-ux-animation, charles-design-laws, charles-design-tips, charles-color-analysis,
  charles-store-screenshots, charles-create-posters). The text here is our own writing, rewritten for Roblox
  GUIs and game art; the ideas and checklists come from them and from the works they credit: Emil Kowalski's
  UI polish and animation rules, Josh Puckett's Interface Craft, Jon Yablonski's Laws of UX, Dan Liu's text
  and colour threads. The AI-tells list in `skills/ui-polish/references/tells.md` is adapted from "unslop" by
  Damir Sokolovsky (github.com/heydamir/unslop), licensed CC BY 4.0
  (creativecommons.org/licenses/by/4.0/); we changed it for game UI, added Roblox-specific signs and
  dropped web-only ones. Roblox's icon and thumbnail specs and content rules in `skills/game-thumbnails`
  come from the Creator Hub docs (CC BY 4.0, github.com/Roblox/creator-docs), summarised in our words.

---

## roblox-dev

https://github.com/ivar-anon/roblox-dev

```
MIT License

Copyright (c) 2026 Ivar

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## game-trend-skills

https://github.com/malicaki/game-trend-skills

```
MIT License

Copyright (c) 2026 malicaki

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## pixelfx

https://github.com/patch-gg/pixelfx (pinned to commit 5294518ce7c72e48b6100a744596e0acf57f2826)

Used by `skills/pixel-fx`:
- The pixelfx library is **fetched at runtime** at the pinned commit by `pixelfx-rbx setup` into the user's data folder. It is not vendored in this repo, and its code is not copied here.
- `skills/pixel-fx/references/authoring.md` is adapted from pixelfx's `skills/pixelfx/SKILL.md` and `docs/AUTHORING.md`, and says so on its first line.
- The gallery font `gallery/fonts/PatchPixel-Regular.woff2` is Patch's own and is not covered by the MIT licence. Nothing here uses it.

pixelfx's own NOTICE credits two more MIT-licensed sources inside it: Sprite Fusion's open-source pixel art VFX (https://www.spritefusion.com/pixel-art-vfx), Copyright (c) 2026 Hugo Duprez, which `src/core/sim.js` and the effects that say so adapt; and Hollow Crown (https://github.com/rehan-remade/hollow-crown), Copyright (c) 2026 rehan-remade, which `src/core/act.js` adapts.

```
MIT License

Copyright (c) 2026 Patch
Copyright (c) 2026 Hugo Duprez

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
