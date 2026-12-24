--!strict
--[[
FxPlayerExample: a client caller for FxPlayer (a LocalScript in StarterPlayerScripts).

It shows the wiring PLAYBOOK 3.3 and 3.8 ask for, with the effect names of the starter cards:
	- preload the templates once at start (R4);
	- the server fires Rolled {owner, tier, source, at}; every client plays the world burst itself,
	  the owner at its own R and spectators at at + REEL_MS[tier];
	- the owner's world layers stay off while CandyDim is up (X4: FxPlayer skips them with dimUp);
	- a loop (the pet aura) runs until its handle is stopped.
Replace the event and anchor names with the game's own; nothing here is required by FxPlayer.
]]

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")

local FxPlayer = require(ReplicatedStorage:WaitForChild("FxPlayer")) :: any

local REEL_MS: { [string]: number } = { Common = 0, Rare = 0, Epic = 0, Legendary = 2600, Mythic = 3200 }
local REWARD_BY_TIER: { [string]: string } = {
	Rare = "burst_pop_candy",
	Epic = "burst_reward_candy",
	Legendary = "burst_explosion_candy",
	Mythic = "burst_explosion_candy",
}
local DICE_CENTRE = CFrame.new(-16, 10.81, -8) -- altar.dice_centre (U9.4)
local REDUCED_MOTION = false -- the game's reduced-motion setting

FxPlayer.reducedMotion = REDUCED_MOTION
FxPlayer.preload({ "burst_pop_candy", "burst_reward_candy", "burst_explosion_candy", "body_pet_aura_candy" })

local localPlayer = Players.LocalPlayer
local dimUp = false -- set by the reveal cinematic while CandyDim is visible

local rolled = ReplicatedStorage:WaitForChild("Rolled") :: RemoteEvent
rolled.OnClientEvent:Connect(function(owner: Player, tier: string, source: string, at: number)
	local effect = REWARD_BY_TIER[tier]
	if effect == nil or source ~= "altar" then
		return
	end
	local isOwner = owner == localPlayer
	local wait = 0
	if not isOwner then
		-- spectators trigger at at + REEL_MS[tier] on the server clock
		wait = math.max(0, at + (REEL_MS[tier] or 0) / 1000 - Workspace:GetServerTimeNow())
	end
	task.delay(wait, function()
		FxPlayer.play(effect, DICE_CENTRE, {
			tier = tier,
			isOwner = isOwner,
			dimUp = dimUp,
		})
	end)
end)

-- a loop on a pet: follows the pet's root part until the pet is removed
local function auraOn(petRoot: BasePart, tier: string)
	local handle = FxPlayer.play("body_pet_aura_candy", petRoot, {
		tier = tier,
		isOwner = true,
		follow = true,
		bind = { PetRoot = petRoot },
	})
	if handle ~= nil then
		petRoot.AncestryChanged:Connect(function(_, parent)
			if parent == nil then
				handle:stop()
			end
		end)
	end
end

local petFolder = Workspace:FindFirstChild("Pets")
if petFolder ~= nil then
	for _, pet in petFolder:GetChildren() do
		local rootPart = pet:FindFirstChild("PetRoot")
		if rootPart ~= nil and rootPart:IsA("BasePart") then
			auraOn(rootPart, (pet:GetAttribute("Tier") :: string?) or "Epic")
		end
	end
end
