# Strict typing patterns

Load when writing `--!strict` Luau beyond the basics in the scripting skill §3.1, or when a strict script shows type errors you need to fix.

> Adapted from [roblox-dev](https://github.com/ivar-anon/roblox-dev) by ivar-anon (MIT); see THIRD_PARTY_NOTICES.md.

The scripting skill already sets the rules: `--!strict` everywhere, typed parameters and returns, `export type` for what callers use, no `any` in public signatures. This file holds the patterns that make those rules work in practice.

**Where type errors show up.** `script check` and `script write` catch syntax errors only, not `--!strict` type errors (studio-tools). Type errors appear in Studio's Script Analysis window. So write types you can confirm by reading: narrow with `IsA` / `typeof`, avoid casts, and keep shapes declared in one place.

## 1. Narrowing optional instances

`FindFirstChild`, `FindFirstChildWhichIsA`, `player.Character`, and `WaitForChild` with a timeout all return an optional. Pick the narrowing by what a missing value means:

| Missing value means | Use |
|---|---|
| Normal at runtime (no character yet, a streamed-out part) | an `if` guard with an early return |
| A setup bug (the Remotes folder must exist) | `assert(x, "why it must exist")` |
| Impossible, and you know the class for a fact | `x :: ClassName`, sparingly |

- `x:IsA("BasePart")` checks at runtime **and** narrows the type. Prefer it to a `::` cast, which checks nothing.
- `WaitForChild(name)` without a timeout returns `Instance`; with a timeout it returns `Instance?`. Handle the nil.
- A double cast (`x :: any :: T`) means a type somewhere is wrong. Fix that type instead.

```luau
--!strict
const Players = game:GetService("Players")

--- Returns the player's root part, or nil while the character is missing or loading.
local function rootOf(player: Player): BasePart?
	const character = player.Character
	if not character then
		return nil
	end
	const root = character:FindFirstChild("HumanoidRootPart")
	if root and root:IsA("BasePart") then
		return root -- IsA narrowed Instance to BasePart
	end
	return nil
end

for _, player in Players:GetPlayers() do
	const root = rootOf(player)
	if root then
		print(player.Name, root.Position)
	end
end
```

## 2. Untrusted values: type them `unknown`, then narrow

Types exist only at compile time. A remote handler's arguments are whatever the client sent, whatever the annotation says. Type them `unknown` so the checker forces a `typeof` check before use; the checks are the security (see `security.md`). Do the narrowing in one parser function per payload, so the handler gets a typed value or nothing.

```luau
--!strict
--- A parsed, trusted equip request.
export type EquipRequest = { slot: number, itemId: string }

const MAX_SLOT = 6
const MAX_ID_LENGTH = 32

--- Turns an untrusted remote payload into an EquipRequest, or nil when any field is wrong.
local function parseEquip(payload: unknown): EquipRequest?
	if typeof(payload) ~= "table" then
		return nil
	end
	const fields = payload :: { [string]: unknown }
	const slot = fields.slot
	if typeof(slot) ~= "number" then
		return nil
	end
	-- NaN fails n == n; the modulo rejects fractions and infinities
	if slot ~= slot or slot % 1 ~= 0 or slot < 1 or slot > MAX_SLOT then
		return nil
	end
	const itemId = fields.itemId
	if typeof(itemId) ~= "string" or #itemId == 0 or #itemId > MAX_ID_LENGTH then
		return nil
	end
	return { slot = slot, itemId = itemId }
end

print(parseEquip({ slot = 2, itemId = "sword" }), parseEquip({ slot = 0 / 0 }))
```

Put payload types that both sides use in one shared module (`ReplicatedStorage.Shared.Types`) so client and server agree on the shape. The server still parses every payload.

## 3. Functions that call each other

A `local function` can't see a local function declared below it. Declare both names with their types first, then assign them with `name = function`. Writing `local function name` for the assignment creates a second, shadowing local, and the declared one stays nil.

```luau
--!strict
local openMenu: (menuId: string) -> ()
local closeMenu: () -> ()

local current: string? = nil

closeMenu = function(): ()
	print(`closed {current or "nothing"}`)
	current = nil
end

openMenu = function(menuId: string): ()
	if current then
		closeMenu()
	end
	current = menuId
end

openMenu("Shop")
openMenu("Settings")
```

## 4. Classes with metatables

Derive the object type from `setmetatable` so methods come along. Give `self` an explicit type in dot-syntax methods: it produces clearer errors than colon syntax.

```luau
--!strict
const Clip = {}
Clip.__index = Clip

type ClipFields = { size: number, rounds: number }
export type Clip = typeof(setmetatable({} :: ClipFields, Clip))

--- A full clip of `size` rounds.
function Clip.new(size: number): Clip
	return setmetatable({ size = size, rounds = size }, Clip)
end

--- Uses one round. Returns false when the clip is empty.
function Clip.fire(self: Clip): boolean
	if self.rounds <= 0 then
		return false
	end
	self.rounds -= 1
	return true
end

--- Refills the clip.
function Clip.reload(self: Clip): ()
	self.rounds = self.size
end

const clip = Clip.new(2)
print(clip:fire(), clip:fire(), clip:fire())
clip:reload()
```

## 5. Generics, literal unions, recursive types

- A generic function keeps the caller's types: `filter<T>(items: { T }, keep: (T) -> boolean): { T }`.
- A set of fixed strings is a literal union: `type Rarity = "Common" | "Rare" | "Epic"`. A typo is then a type error, not a silent miss.
- A type that refers to itself is named first: `type Node = { value: number, next: Node? }`.
- Reach for unions, indexers (`{ [string]: number }`) and generics before `any`.

```luau
--!strict
type Rarity = "Common" | "Rare" | "Epic"
type Drop = { id: string, rarity: Rarity }

--- The items `keep` returns true for, in order. Allocates the result array only.
local function filter<T>(items: { T }, keep: (T) -> boolean): { T }
	const out: { T } = table.create(#items)
	for _, item in items do
		if keep(item) then
			out[#out + 1] = item
		end
	end
	return out
end

const drops: { Drop } = {
	{ id = "coin", rarity = "Common" },
	{ id = "crown", rarity = "Epic" },
}
print(#filter(drops, function(drop: Drop): boolean
	return drop.rarity ~= "Common"
end))
```

## 6. Common errors and their fixes

- **"Key 'Humanoid' not found in class 'Instance'"**: you indexed a plain `Instance`. Narrow with `FindFirstChildOfClass("Humanoid")` or `IsA`, then return early if nil.
- **"Value of type 'X?' could be nil"**: guard, `assert`, or change the code so the value can't be nil. Don't scatter `::` casts.
- **A forward-declared function is nil at runtime**: it was assigned with `local function`, which shadowed the declaration. Use `name = function`.
- **"Key not found" while building a table field by field**: annotate the variable with its full type up front, or build the record in one literal (also the scripting skill's sized-table rule).
- **A value narrows to `never`**: two checks contradict each other, which is a real logic bug the checker found. Re-read the branch.

## 7. Bringing an untyped place up to strict

1. New scripts start `--!strict`. Don't flip a whole existing place at once.
2. Convert shared modules first; their types then flow into every script that requires them.
3. When a converted script shows errors, fix the real bugs they reveal before silencing anything.
4. `--!nonstrict` is the in-between step for a script you're converting. `--!nocheck` only for generated code.
5. Converting the user's existing scripts is a change they approve first (scripting skill §3.4): propose it, don't do it unasked.
