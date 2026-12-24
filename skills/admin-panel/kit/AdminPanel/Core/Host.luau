--!strict
-- Host (ModuleScript, server) — AdminPanel
-- What a command may do to players' screens: notices, banners, sounds. Commands get it as ctx.host.

local TextService = game:GetService("TextService")

export type Kind = "info" | "good" | "bad" | "warn"

local Host = {}

local pushRemote: RemoteEvent? = nil

--- Set by the Loader: the RemoteEvent every client listens to.
function Host.bind(remote: RemoteEvent): ()
	pushRemote = remote
end

--- Sends a payload ({ kind = "announce" | "countdown" | "poll" | "notice" | "sound"..., ... }) to everyone.
function Host.push(payload: { [string]: any }): ()
	if pushRemote then
		pushRemote:FireAllClients(payload)
	end
end

--- Sends a payload to one player.
function Host.pushTo(player: Player, payload: { [string]: any }): ()
	if pushRemote then
		pushRemote:FireClient(player, payload)
	end
end

--- Shows a short message on one player's screen.
function Host.notify(player: Player, text: string, kind: Kind?): ()
	Host.pushTo(player, { kind = "notice", text = text, level = kind or "info" })
end

--- Text written by `author`, filtered so it may be shown to every player. Yields.
--- Returns "" when Roblox can't filter it right now (show nothing rather than unfiltered text).
function Host.filter(author: Player, text: string): string
	local ok, result = pcall(function()
		return TextService:FilterStringAsync(text, author.UserId):GetNonChatStringForBroadcastAsync()
	end)
	return if ok then result else ""
end

return Host
