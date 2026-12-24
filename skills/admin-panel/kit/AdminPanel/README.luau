--[[
ADMIN PANEL: quick start

1. Keep this whole "AdminPanel" folder in ServerScriptService. Nothing else to place.
2. Press Play. The place creator (and anyone testing in Studio) is Owner.
3. In game: click the square on the right edge or press F2 for the panel, ; for the command bar.
4. Give your team access in Settings > Roles (user ids, or a group rank), or in game: role <player> <role>.

Make it yours (one file each)
- Settings            keys, default layout ("Cards" | "Palette" | "Window" | "Guided"), theme ("Studs" | "Cartoon" |
                      "Clean" | "Neon"), roles and permissions, limits, sounds.
- Adapter             how give / set / item / data / resetdata reach YOUR save system. The default uses
                      leaderstats and Tools in ServerStorage.AdminTools. Replace only what you need:
                          local Admin = require(game.ServerScriptService.AdminPanel.Api)
                          Admin.setAdapter({
                              currencies = function() return { "Coins", "Gems" } end,
                              get = function(player, currency) return MyData.get(player, currency) end,
                              set = function(player, currency, value) return MyData.set(player, currency, value) end,
                          })
- CustomCommands      your own commands: copy Example, change it. Every ModuleScript there is loaded.
- Commands            the built-in ones (Moderation, Comms, Data, Fun). Delete a file to drop its commands,
                      or register a command with the same name to replace one.
- Client/ui/Theme     the four looks. Copy a preset, change its colours and font, name it in Settings.Theme.
- Client/ui/Icons     the pictures: an image id or an emoji per command, and the stud tile.
- Client/ui/Blocks    the block look (window, coloured block, heavy outlined text) of Cards and the poll.
- Client/Staff        the staff UI. Cards, Palette, Window and Guided are four layouts over the same parts
                      (Entry = the command line logic, Pages = lists and cards, State = server data).
                      Add your own layout: a module with build(stage, rebuild) that returns
                      { destroy, isOpen, togglePanel, openBar }, listed in Staff's LAYOUTS.
- Client/Player       what every player sees: announcement, countdown, poll, notices.

From your own code
- Server:  local Admin = require(game.ServerScriptService.AdminPanel.Api)
           Admin.isStaff(player), Admin.roleOf(player), Admin.can(player, "moderation.kick"),
           Admin.run(player, "announce", { "Hello" }), Admin.notify(player, "Saved", "good"),
           Admin.openPanel(player, { open = true }), Admin.onLog(function(entry) ... end),
           Admin.registerEvent("meteor", function() ... return function() ... end end).
- Client:  PlayerGui.AdminPanelStaff.Control:Fire({ open = true })      (staff only)
           PlayerGui.AdminPanelPlayer.Notice:Fire("Hello", "info")

How it stays safe
- The client only sends a command name and text. The server checks the role, parses every argument,
  refuses a target with the same or a higher role, limits the request rate, and logs the action.
- Players who are not staff never receive the staff UI code.
- Text shown to other players goes through Roblox's text filter first.
- Bans are Roblox's own (Players:BanAsync). Given roles are saved in the DataStore named in Settings.
  In a Studio test without DataStore access a given role lasts for that session and the command says so.
- The kit loads no remote code and makes no web requests.

Nothing to upload: the icons are the kit's own images (Client/ui/Icons), avatars are Roblox thumbnails and
sounds ship with Roblox.
]]

return {}
