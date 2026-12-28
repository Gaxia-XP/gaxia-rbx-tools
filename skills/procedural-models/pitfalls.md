# Pitfalls

Most of these happened, or were provoked on purpose, while the stall and the bridge were made (Studio, 2026-12-27). "Docs" marks what only Roblox's pages say.

| Symptom | Cause | Fix |
|---|---|---|
| The place is opened again and the model is there, but empty or with holes | The pieces were sculpted in this session and never uploaded. The saved result keeps the parts and loses their meshes, and opening a place does **not** build again | Upload the pieces ([playbook](playbook.md#b-put-it-in-a-game) B). `Check` counts the pieces that would be lost |
| Fine in Studio, and in Play the players see small grey cubes | Same cause: a mesh that exists only on the server reaches a client as a 1 × 1 × 1 stand-in | Same fix. To test by numbers, count triangles on the client: `MeshContent.SourceType` says Object for the stand-in as well |
| You edit `Assembler`, `Pieces` or a pieces module and nothing changes | `require` keeps the first version, and Roblox watches only the Generator's own source | Work on a fresh clone of the kit ([playbook](playbook.md#c6-try-it-change-it-try-again) C6) |
| You made the pieces again and the model still shows the old ones, and `ForceGeneration()` doesn't help | It does nothing while the Size and the options are the same | Set `Generator` to nil and back |
| `attempt to index nil with 'FindFirstChild'` in a model you didn't touch | Its kit was replaced and the old copy destroyed | Point its `Generator` at the new kit first ([playbook](playbook.md#c6-try-it-change-it-try-again) C6) |
| A red box with "OOF!" where the model was | The generator raised an error | Read `model.GenerationError` |
| `WaitForGenerationAsync()` returns true, and the model is still wrong | It means "nothing is being built now", not "it worked" | Read `GenerationError` after every wait |
| "Script timeout: exhausted allowed execution time" | A long loop never paused | `Assembler` pauses every 120 pieces. A loop of your own that runs long calls `params:Pause()`. Not too often: each one waits for the next frame |
| Attributes you set on `target` are gone | Roblox throws them away | Set them on a child, as `build.finish()` does with `Log` |
| Taller or lower, and it hangs in the air or sinks into the ground | The Size grows from its middle, so the floor moves by half the change | Move the pivot with it: `model:PivotTo(CFrame.new(x, floor + newHeight / 2, z))` |
| Moving or `ScaleTo` doesn't build again | Only Size, a listed attribute, the Generator's source or another Generator do | For more pieces change `Size`. `ScaleTo` enlarges what is there |
| Setting an attribute does nothing | It isn't in the generator's `Attributes` table, or its name is spelled another way | Add it there with a default |
| A part you moved or recoloured by hand is back where it was | Everything in `Generated` is made again at the next build | Make it an option. To keep one result for good, set `Generator` to nil |
| Two identical models look different, or one changes when nothing did | `math.random` in the generator | `Random.new(Seed)` with `Seed` as an option |
| Round ends turn into ovals, a rail gets thin | One piece is stretched as a whole | Cut it in three: two ends that keep their size, one plain middle that stretches |
| A dark band ends in the middle of a stretched piece | The painted shadow is stretched along with the piece | Keep the stretch under about 1.3 for pieces with shadow, or paint none on it |
| The repeated pieces show a hairline gap at some sizes | They are placed with `each` but keep their own width | Stretch them by `each / width`, or let them overlap by a few hundredths |
| A black patch on a piece, or half of it dark | One of its shadow boxes cuts through it: the box was measured from the floor of the model, not from the piece's own origin | Measure from the origin the piece is placed by |
| A chain of rails shows a stripe of light at each joint | The light of the last ring includes the end face, which nobody sees | Leave the end faces out ([playbook](playbook.md#c3-sculpt-the-pieces) C3) |
| Painted shadows look washed out near a lamp | The light is too strong by day | Brightness 0.3, Range 9 |
| A recoloured piece looks muddy | It was sculpted in a colour, and the two multiply | Sculpt it white |
| A Neon piece glows in the wrong tint | Neon multiplies the part's colour with the painted colour too | Leave the part white and paint the piece |
| "Triangle count above limit" | One MeshPart holds 20,000 triangles | Cut the shape in two. `Pieces` stops with the name of the piece |
| The checker says a piece sticks out by a stud or more | The plan has a fixed length that doesn't fit the small size, or the model is smaller than the generator's minimum | Clamp it to the Size, or raise the minimum and write it in the header |
| Nothing is built inside an Actor or a Package (docs) | Roblox doesn't support it yet | Put the model outside |
