# Playbook

A. [See the stall](#a-see-the-stall-nothing-uploaded) · B. [Put it in a game](#b-put-it-in-a-game) · C. [Make a new object](#c-make-a-new-object)

Read [pitfalls.md](pitfalls.md) once before C. How things work underneath is in [guide.md](guide.md).

## A. See the stall (nothing uploaded)

1. **Install the kit** in Edit mode: `script install kit="procedural-models"`. In a cloud session, where `install` is missing, write each file of `kit/ProceduralKit` to `ReplicatedStorage.ProceduralKit` with `script write` (type ModuleScript).
2. **Bring `Sculpt` and `CodeMesh`** into the place: `script install kit="code-models"` puts them in `ServerStorage.CodeModels`. In a cloud session, write the two files of `skills/mesh-modeling/kit/CodeModels` there the same way.
3. **Make the pieces**, once: run the first three lines of the quick start in [SKILL.md](SKILL.md#quick-start). It takes about half a second and leaves the folder `ProceduralKit.StallKit` with 27 MeshParts.
4. **Create the ProceduralModel**: the rest of the quick start. Drag its faces with the Scale tool, or change its attributes in Properties: `Goods` (Drinks, Fruit, Buns, Mix, None), `Cloth`, `Wood`, `Paint`, `StripeWidth`, `Sign`, `Bulbs`, `Seed`.
5. **Check it** (step C7) and take a picture.

These pieces live in this Studio session only. Tell the user: after the place is opened again they are empty until step A3 runs again or part B is done.

## B. Put it in a game

1. **Ask the user first**, as one list: which files go up, and to which owner (a group's game needs meshes the group owns).
2. **Rehearse for free.** Clone the folder `StallKit` into a Model and use it as `uploaded` in step 4. It must fill the kit again without a message; put the real uploads in its place afterwards.
3. **Upload the pieces**, one of two ways:
   - *Piece by piece*, the way that is proven: turn each shape into a Mesh asset with `AssetService:CreateAssetAsync`, as mesh-modeling and `roblox-dev/references/persistent-meshes.md` describe, and put MeshParts made from those ids in one Model, each named after its piece. Another model built with the same `CodeMesh` went up like this on 2026-12-27: 8 meshes, about 2 seconds each, colours and painted shadows unchanged, and there in Play. The user first ticks **Allow Local Plugins To Create Assets** in Studio's settings; a window that was open for hours may answer "User is not authenticated", and a freshly opened one works.
   - *One file*, not tried yet: `asset upload` of `assets/market-stall-pieces.glb` as a Model, then `asset insert`. You should get a Model with one MeshPart per piece, already named. One upload instead of 27.
4. **Fill the kit from the uploads.** The same pieces module does it, with another `CodeMesh`:
   ```luau
   local kit = game.ReplicatedStorage.ProceduralKit
   local Pieces = require(kit.Pieces)
   local uploaded = workspace.MarketStallPieces -- the Model from step 3
   require(kit.StallPieces).build({ Sculpt = require(game.ServerStorage.CodeModels.Sculpt), CodeMesh = Pieces.uploaded(uploaded) })
   uploaded:Destroy()
   ```
   It stops with a message when a piece is missing or came back in another size. It can't see a wrong **direction**: build one stall and look at the awning (it must fall towards the front, −Z) and at the painted shadows.
5. **Check** (step C7). `pieces are not uploaded` must be gone from the report.
6. **Place them.** A ProceduralModel in the place keeps its finished result: nothing is built when a player joins. `Sculpt`, `CodeMesh`, `Pieces` and the `…Pieces` modules aren't needed in the game any more. Keep `Assembler`, the generator and its `…Kit` folder only if something changes during play.
7. **Change one during play** from a server script. Every player gets the result:
   ```luau
   local stall = workspace.Stall
   stall.Size = Vector3.new(24, stall.Size.Y, stall.Size.Z)
   stall:WaitForGenerationAsync()
   if stall.GenerationError ~= "" then
   	warn(stall.GenerationError)
   end
   ```
   It grows from its middle to both sides. A change of height also moves the floor: see [pitfalls](pitfalls.md).

## C. Make a new object

A fence, a bridge, a staircase, a shelf. The kit has three examples to copy from: the fence is the smallest and is written out below, then the bridge, then the stall.

### C1. Reference and plan
Find a reference picture, show it and get the user's OK ([modeling](../modeling/SKILL.md) §1). Then answer in writing:

- What do **X, Y and Z of the Size** mean? (Bridge: length, height of the end posts, width.) What is the smallest size that makes sense?
- What **repeats** when it gets longer, and how wide is one? (planks, posts, balusters)
- What **stretches** along one axis without looking wrong? (rails, beams, plain posts)
- What **never changes size**? (round ends, knobs, brackets, lamps)
- Which **options** does it need? Colours, a filling, a Seed for variety. Few: each one is a case to test.
- What do players do with it: walk over it, bump into it, only look?

### C2. Cut it into pieces
Ten to thirty is plenty. A piece is the smallest thing that repeats or stretches as a whole. For each, write down its size at the usual size of the model, and its **origin**: the point the generator will place it by (a post: the middle of its foot; a plank: its middle; a roof stripe: the middle of its back edge). Something with ends that must stay round is three pieces, or one plain middle that stretches and two ends that don't.

A colour that should follow an option needs a piece of its own: a lamp whose roof matches the railing is two pieces, the lamp and its roof.

### C3. Sculpt the pieces
Copy `FencePieces.luau` to `<Name>Pieces.luau` and keep its frame. Under its header it reads:

```luau
const Pieces = require(script.Parent.Pieces)

const V3 = Vector3.new
const WHITE = Color3.new(1, 1, 1)

const FencePieces = {}

--- Makes the folder "FenceKit" under `parent` (default: beside this module) and returns it.
function FencePieces.build(tools: Pieces.Tools, parent: Instance?): Folder
	const Sculpt = tools.Sculpt
	const maker = Pieces.new(tools, parent or script.Parent :: Instance, "FenceKit")
	const GROUND = { -40, -40, -4, 40, 40, 0 }

	-- shapes are written with the front at +Y and up at +Z
	maker.piece("Picket", { GROUND }, function(s)
		Sculpt.slab(s, V3(0, 0.07, 1.6), -Vector3.xAxis, Vector3.zAxis, Sculpt.roundRect(0.5, 3.2, 0.24, 4), Vector3.zero, 0.14, 0.05, 4, WHITE)
	end)
	maker.piece("Rail", {}, function(s)
		Sculpt.sweep(s, { V3(-1, 0, 0), V3(1, 0, 0) }, { V3(0.2, 0.3, 0), V3(0.2, 0.3, 0) }, Vector3.yAxis, { n = 2, k = 2, cap = 0.05, round = 0.28, color = WHITE })
	end)
	return maker.finish()
end

return table.freeze(FencePieces)
```

- **The second argument is the shadow.** List what stands around the piece in the finished model as boxes `{ x0, y0, z0, x1, y1, z1 }`: the ground, the plank above, the neighbour. **Measure them from the piece's own origin**: for a post standing on it the ground ends at z = 0, for a beam that hangs 2 studs up it ends at −2. A box that cuts through the piece leaves a black patch. The piece itself is never in its own list.
- **White takes any colour.** Make white what the generator recolours, and give fixed colours to the rest.
- **More points, better shadow.** A long post needs rows along its length (`n = 14`), or its shadow is one smear from end to end. A piece without shadow can have `n = 2`.
- **Pieces that meet end to end** (rail after rail) show a jump of light at every joint unless you leave out their end faces (`Sculpt.rings(list, false, false)`), keep grooves away from the last two rings, and give them no shadow boxes when every second one is turned round.
- **`maker.ground(w, d, fade, boxes, name?)`** makes the soft shadow on the floor, called `Ground`. For something long, sculpt the shadow of one end only and place it at both ends, turned: one shadow stretched to 40 studs smears.
- **Write each piece's size beside it** in a comment. The generator reads the real one with `build.size("Picket")`. It must never `require` the pieces module, which isn't in the finished game.
- **Which shape:** bars, posts and rails `Sculpt.sweep` · round pipes and ropes `tube` · anything turned (knobs, jars, bulbs) `lathe` · boards with rounded edges `slab` · curved plates `panel` · cloth and thin roofs `sheet` · fruit and pebbles `ball`. Their arguments are explained above each function in `Sculpt.luau`.

### C4. Look at the pieces alone
Lay them out in rows and photograph them before you write the generator. A piece that looks wrong alone looks wrong forty times later. White hides mistakes, so tint them:

```luau
local folder = game.ReplicatedStorage.ProceduralKit.FenceKit
local tray = Instance.new("Folder")
tray.Name = "PiecesTray" -- delete it afterwards
local x = 0
for _, piece in folder:GetChildren() do
	local part = piece:Clone()
	part.Color = Color3.fromRGB(196, 150, 104)
	x += part.Size.X / 2
	part.Position = Vector3.new(x, part.Size.Y / 2 + 0.1, 0)
	x += part.Size.X / 2 + 1
	part.Parent = tray
end
tray.Parent = workspace
```

### C5. Write the generator
Copy `FenceGenerator.luau` to `<Name>Generator.luau`. Keep `--!strict`, the header, the `Attributes`, the `Params` type and this frame:

```luau
const Assembler = require(script.Parent.Assembler)

const V3, CF = Vector3.new, CFrame.new

const FenceGenerator = {}

--- The options and their defaults. Changing one on the model builds it again.
FenceGenerator.Attributes = { Paint = Color3.fromRGB(255, 246, 228), Seed = 1 }

type Params = { Size: Vector3, Attributes: typeof(FenceGenerator.Attributes), Pause: (any) -> () }

--- Roblox calls this whenever the size or an option changes.
function FenceGenerator.OnGenerate(params: Params, target: Instance)
	const kit = (script.Parent :: Instance):FindFirstChild("FenceKit")
	if not kit then
		error("no FenceKit beside FenceGenerator: run FencePieces.build first", 0)
	end
	const build = Assembler.new(params, target, kit)
	const size = params.Size:Max(V3(2, 2, 0.5)) -- the smallest size that works
	const W, H = size.X, size.Y

	-- the plan: every number follows from the size
	const count, each = Assembler.fit(W, 0.75, 2)
	const tall = H / build.size("Picket").Y
	const random = Random.new(params.Attributes.Seed) -- the same Seed gives the same fence
	for i = 1, count do
		build.put("Picket", CF(-W / 2 + each * (i - 0.5), 0, 0), V3(1, tall * random:NextNumber(0.96, 1), 1), params.Attributes.Paint)
	end
	for _, y in { H * 0.25, H * 0.7 } do
		build.beam("Rail", V3(-W / 2, y, 0.15), V3(W / 2, y, 0.15), 0.2, params.Attributes.Paint, 0.3)
	end
	build.solid(CF(0, H / 2, 0), V3(W, H, 0.4))
	build.finish()
end

return FenceGenerator
```

- Here the axes are Roblox's: y up, the front at −Z, and 0, 0, 0 is the middle of the floor. A piece written at `V3(x, y, z)` in Sculpt sits at `(x, z, -y)`.
- **Count with `Assembler.fit`**, place in the middle of each share, stretch by `each / width of the piece` only where a gap would show.
- **Along a curve**, put a function `at(t)` in the plan that returns the place and the lean for t = 0 to 1, and hang every piece on it. A chain of straight `beam`s shows its corners, so sculpt the rail slightly bent (`BridgePieces`: 2.4 studs cut from a circle of radius 11.5) and place it with `put`, not `beam`, which measures the bend as thickness. Stretched along its length by s, an arc of radius r becomes one of radius r × s², so one bent piece fits every arch: `run` in `BridgeGenerator` picks the length that gives the right radius.
- **Four corners:** half a turn swaps front and back together with left and right. Keep the shadow boxes of a corner piece the same on both sides, or make two pieces.
- **Variety** comes from `Random.new(params.Attributes.Seed)`, never from `math.random`.
- **Collision** is `build.solid`: a few invisible boxes. The pieces have none. A curved floor is a chain of boxes whose top edges meet at the same points of `at(t)`, each turned by the slope between two of them.
- **Lights:** start at Brightness 0.3 and Range 9. More washes the painted shadows out by day.

### C6. Try it, change it, try again
Edit the generator itself and the model builds again by itself. Everything it requires is another matter: Studio keeps the first version of a module it has required, so an edited pieces module seems to do nothing. Run a copy of it, and set the Generator again so that the model takes the new pieces:

```luau
local kit = game.ReplicatedStorage.ProceduralKit
local models = game.ServerStorage.CodeModels
local copy = kit.FencePieces:Clone()
copy.Parent = kit
require(copy).build({ Sculpt = require(models.Sculpt), CodeMesh = require(models.CodeMesh) }, kit)
copy:Destroy()

local fence = workspace.Fence
local generator = fence.Generator
fence.Generator = nil
fence.Generator = generator -- builds it again; ForceGeneration() does nothing while no value has changed
fence:WaitForGenerationAsync()
print(fence.GenerationError)
```

After an edit of `Assembler`, `Pieces` or `SoftLight`, clone the whole kit under the old name, point the Generator of **every** ProceduralModel in the place at the new copy, and only then destroy the old one. A model whose kit is gone fails at its next change.

### C7. Check it
```luau
local Check = require(game.ReplicatedStorage.ProceduralKit.Check)
print(Check.text(Check.run(workspace.Fence, {
	sizes = { Vector3.new(2, 2, 0.5), Vector3.new(12, 3.2, 0.5), Vector3.new(60, 5, 0.5) }, -- smallest, usual, largest
	options = { Seed = { 2, 3 } },
})))
```
It reports errors, pieces outside the Size (up to 0.6 is fine, and 1 more into the ground: `margin`, `sunk`), loose parts, results that differ without a reason, and how many pieces aren't uploaded. Options are tried at the size the model has when you start, so run it again from the smallest and the largest.

**Something to walk on** needs one more look: rays down every quarter stud along the way. No slope over 45°, no step over 1 stud.

**`Check` can't see ugly.** Photograph the smallest, the usual and the largest size from the player's height and from above, and look for: gaps between repeated pieces, a piece stretched until its round ends are ovals, two pieces fighting in one plane, shadows where nothing stands.

### C8. Hand it over
Show the user the picture beside the reference and say which sizes were checked. Then part B, with their yes. For the single upload file:

```
lune run scripts/dump_pieces.lua <folder of ProceduralKit> <folder of Sculpt.luau> FencePieces pieces.json
python3 scripts/pieces_glb.py pieces.json fence-pieces.glb
```
