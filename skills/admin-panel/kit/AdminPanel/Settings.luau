--!strict
-- Settings (ModuleScript) — AdminPanel
-- The only file most games edit. Everything works with zero changes: the place creator (and anyone
-- testing in Studio) is Owner.

return {
	-- Title shown on the panel.
	Name = "Admin",
	-- The yellow line under the Cards window: your game or studio name. "" hides it.
	Credit = "Admin Panel",

	-- Keys (Enum.KeyCode names). The on-screen launcher button always works too.
	PanelKey = "F4",
	CommandKey = "Semicolon",

	-- How the staff UI is laid out: "Cards" | "Palette" | "Window" | "Guided". Staff can switch it live.
	Layout = "Cards",
	-- Look of the lists and of the other layouts (a ui/Theme preset): "Studs" | "Cartoon" | "Clean" |
	-- "Neon". Staff can switch it live. The Cards window and the poll always use the block look.
	Theme = "Studs",

	-- Players in a Studio test are Owner. Has no effect in a published server.
	StudioIsOwner = true,

	-- Roles, highest rank wins. A player gets a role when one of its `members` rules matches, or when
	-- staff give it in game with the `role` command (saved in RolesDataStore).
	--   permissions: "*" = everything, "moderation.*" = a whole category, "comms.announce" = one
	--                command, "-roles.role" = never (wins over the others).
	--   members: creator (the place owner) | studio (anyone in a Studio test) | users = { userIds } |
	--            group = { id = groupId, minRank = 1-255 } (id 0 = off)
	Roles = {
		{
			name = "Owner",
			rank = 100,
			color = Color3.fromRGB(200, 150, 30),
			permissions = { "*" },
			members = { creator = true, studio = true, users = {} :: { number }, group = { id = 0, minRank = 255 } },
		},
		{
			name = "Admin",
			rank = 80,
			color = Color3.fromRGB(232, 72, 86),
			permissions = { "*", "-roles.role" },
			members = { creator = false, studio = false, users = {} :: { number }, group = { id = 0, minRank = 255 } },
		},
		{
			name = "Moderator",
			rank = 50,
			color = Color3.fromRGB(64, 118, 255),
			permissions = { "moderation.*", "comms.msg" },
			members = { creator = false, studio = false, users = {} :: { number }, group = { id = 0, minRank = 255 } },
		},
	},

	-- Roles given in game are saved here. Change the name to forget them all.
	RolesDataStore = "AdminPanelRoles_v1",

	-- Bans use Roblox's own Players:BanAsync (nothing is stored by this kit).
	Bans = { ExcludeAltAccounts = false, ApplyToUniverse = true },

	Limits = {
		RequestsPerSecond = 6, -- per staff member
		Burst = 12,
		LogEntries = 200, -- kept per server, in memory
		MaxSpeed = 200,
		MaxJump = 300,
		MaxSize = 5,
		MaxAmount = 1e9, -- give / set
	},

	PollSeconds = 30,

	-- `sound` command. Ids must be audio the experience may play; these ship with Roblox.
	Sounds = {
		{ name = "ping", id = "rbxasset://sounds/electronicpingshort.wav" },
		{ name = "victory", id = "rbxasset://sounds/victory.wav" },
		{ name = "splat", id = "rbxasset://sounds/splat.wav" },
		{ name = "oof", id = "rbxasset://sounds/uuhhh.mp3" },
	},

	-- `item` command of the default Adapter: Tools in ServerStorage.<ToolsFolder>.
	ToolsFolder = "AdminTools",
}
