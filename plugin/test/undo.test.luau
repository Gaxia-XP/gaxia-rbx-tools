-- instance delete, build group, uikit build and retheme, script sync's class change and mesh create
-- replace, each followed by an undo, against the Instance-tree mock in
-- mocks.luau with Studio's history as measured on 2026-12-25: undo puts back an instance
-- whose Parent became nil, but not a destroyed one, and not one that was moved into a
-- container outside the place.
local passed, failed = 0, 0
local function check(name: string, ok: any, detail: any?)
    if ok then
        passed += 1
    else
        failed += 1
        print(`FAIL {name}{if detail ~= nil then ": " .. tostring(detail) else ""}`)
    end
end

local function part(name: string, parent: any): any
    return tree.new("Part", name, parent)
end

do
    local box = part("Box", workspace)
    local lid = part("Lid", box)
    tree.startHistory()
    local r = handlers.instance_delete({ paths = { "Workspace.Box" } })
    check("delete: gone from the place", r.deleted == 1 and box.Parent == nil, r.deleted)
    tree.undo()
    check("delete, undo: back with its child", box.Parent == workspace and lid.Parent == box)
end

do
    local box = part("Crate", workspace)
    local lid = part("Lid", box)
    tree.startHistory()
    local r = handlers.instance_delete({ paths = { "Workspace.Crate", "Workspace.Crate.Lid" } })
    check("delete a parent and its child: both counted", r.deleted == 2 and box.Parent == nil, r.deleted)
    tree.undo()
    check("delete a parent and its child, undo: the child is still in it", box.Parent == workspace and lid.Parent == box)
end

do
    local a, b = part("A", workspace), part("B", workspace)
    tree.startHistory()
    local r = handlers.build_group({ paths = { "Workspace.A", "Workspace.B" }, name = "Pair", primary = "Workspace.A" })
    local pair = workspace:FindFirstChild("Pair")
    check("group: both parts are in it", r.count == 2 and pair ~= nil and a.Parent == pair and b.Parent == pair and pair.PrimaryPart == a, r.error or r.warning)
    tree.undo()
    check("group, undo: the parts are back where they were", a.Parent == workspace and b.Parent == workspace)
    check("group, undo: the group is gone", pair.Parent == nil)
end

-- uikit retheme: what someone added to the GUI by hand moves into the new tree.
do
    local starter = game:GetService("StarterGui")
    local shop = tree.new("Folder", "Shop", starter)
    shop:SetAttribute("GaxiaKit", "Panel")
    shop:SetAttribute("GaxiaKit_Spec", "{}")
    shop:SetAttribute("GaxiaKit_Nodes", "List\nGone")
    local list = tree.new("Folder", "List", shop)
    list:SetAttribute("GaxiaKit", "Group")
    -- two with one name: each must reach the new tree
    local badge, twin = tree.new("Folder", "Badge", list), tree.new("Folder", "Badge", list)
    local inner = tree.new("Folder", "Inner", badge)
    local kit = { GaxiaKit = "Group" }
    tree.startHistory()
    local r = handlers.kit_retheme({ theme = "candy-night", root = { container = "StarterGui", name = "Shop", nodes = {
        { id = "Shop", class = "Folder", name = "Shop", attrs = { GaxiaKit = "Panel", GaxiaKit_Spec = "{}" } },
        { id = "List", class = "Folder", name = "List", parent = "Shop", attrs = kit },
        { id = "Gone", class = "Folder", name = "Gone", parent = "Shop", attrs = kit },
    } } })
    local new = starter:FindFirstChild("Shop")
    local newList = new and new:FindFirstChild("List")
    check("retheme: the new tree is in, the old one out", r.ok and new ~= shop and shop.Parent == nil and #starter:GetChildren() == 1, r.error)
    check("retheme: both hand-made children moved into it", newList and badge.Parent == newList and twin.Parent == newList and inner.Parent == badge)
    check("retheme: what was deleted by hand stays deleted", new and new:FindFirstChild("Gone") == nil)
    tree.undo()
    check("retheme, undo: the old tree is back alone", shop.Parent == starter and #starter:GetChildren() == 1)
    check("retheme, undo: the hand-made children are back in it", badge.Parent == list and twin.Parent == list and inner.Parent == badge)
end

-- uikit build and ui convert (both kit_build): what counts as a hand edit, and who made the GUI there.
-- `maker` is how its GaxiaKit tags start: "html/" for ui convert's, a component's name for the kit's.
local KIT, HTML = "Panel/", "html/"
local function guiNodes(maker: string): { any }
    local function node(id: string, class: string, props: any?, attrs: any?): any
        local parent, name = string.match(id, "^(.*)%.([^%.]+)$")
        local tags = attrs or {}
        tags.GaxiaKit = maker .. class
        return { id = id, class = class, name = name or id, parent = parent, props = props, attrs = tags }
    end
    return {
        node("Hud", "Folder", nil, { GaxiaKit_Spec = "{}", GaxiaKit_Nodes = "List\nList.Card\nList.Card.Title\nSide" }),
        node("Hud.List", "Folder"),
        node("Hud.List.Card", "Folder"),
        node("Hud.List.Card.Title", "StringValue", { Value = "Sword" }, { GaxiaKit_Value = "Sword" }),
        node("Hud.Side", "Folder"),
    }
end
local function buildGui(maker: string, replace: any): any
    return handlers.kit_build({ theme = "candy-night", roots = { { container = "StarterGui", name = "Hud", replace = replace, nodes = guiNodes(maker) } } })
end
local function takeGui(): any
    local gui = game:GetService("StarterGui"):FindFirstChild("Hud")
    if gui then
        gui.Parent = nil
    end
    return gui
end
local function countGuis(): number
    local n = 0
    for _, gui in game:GetService("StarterGui"):GetChildren() do
        n += if gui.Name == "Hud" then 1 else 0
    end
    return n
end
-- The edits of the one conflict in `r`, "path prop" each and sorted; every key but path, prop, kit and now is named too.
local function editsOf(r: any): string
    if r.ok ~= false or #r.conflicts ~= 1 then
        return `no single conflict ({r.error or r.ok})`
    end
    local out = {}
    for _, e in r.conflicts[1].edits do
        local line = `{string.gsub(e.path, "^StarterGui%.", "")} {e.prop}`
        for key in e do
            if key ~= "path" and key ~= "prop" and key ~= "kit" and key ~= "now" then
                line ..= ` +{key}`
            end
        end
        table.insert(out, line)
    end
    table.sort(out)
    return table.concat(out, ", ")
end

-- An unchanged copy of `part` without its children, under another name.
local function copyAs(part: any, name: string, parent: any): any
    local copy = part:Clone()
    for _, child in copy:GetChildren() do
        child.Parent = nil
    end
    copy.Name = name
    copy.Parent = parent
    return copy
end

-- a copy is an edit
for _, maker in { KIT, HTML } do
    local cases: { { any } } = {
        { "nothing touched", function() end, nil },
        { "a copy beside it", function(list: any, _side: any, card: any)
            card:Clone().Parent = list
        end, "Hud.List.Card (added)" },
        { "a renamed copy", function(list: any, _side: any, card: any)
            local copy = card:Clone()
            copy.Name = "Card2"
            copy.Parent = list
        end, "Hud.List.Card2 (added)" },
        { "a copy moved elsewhere", function(_list: any, side: any, card: any)
            card:Clone().Parent = side
        end, "Hud.Side.Card (added)" },
        { "two copies", function(list: any, _side: any, card: any)
            card:Clone().Parent = list
            card:Clone().Parent = list
        end, "Hud.List.Card (added), Hud.List.Card (added)" },
        { "a copy, with its own title changed", function(list: any, _side: any, card: any)
            local copy = card:Clone()
            copy:FindFirstChild("Title").Value = "Shield"
            copy.Parent = list
        end, "Hud.List.Card (added)" },
        { "the original moved", function(_list: any, side: any, card: any)
            card.Parent = side
        end, "Hud.List.Card (removed), Hud.Side.Card (added)" },
        { "the original renamed", function(_list: any, _side: any, card: any)
            card.Name = "Offer"
        end, "Hud.List.Card (removed), Hud.List.Offer (added)" },
        { "a copy under a deleted part's name", function(list: any, side: any, card: any)
            side.Parent = nil
            copyAs(card, "Side", list.Parent)
        end, "Hud.Side (added), Hud.Side (removed)" },
        { "two names swapped", function(list: any, side: any)
            list.Name, side.Name = "Side", "List"
        end, "Hud.List (added), Hud.List (removed), Hud.Side (added), Hud.Side (removed)" },
        { "a changed value", function(_list: any, _side: any, card: any)
            card:FindFirstChild("Title").Value = "Shield"
        end, "Hud.List.Card.Title Value" },
    }
    for _, case in cases do
        local name, touch, expected = `{maker}: {case[1]}`, case[2], case[3]
        takeGui()
        check(`{name}: built`, buildGui(maker, false).ok)
        local gui = game:GetService("StarterGui"):FindFirstChild("Hud")
        local list, side = gui:FindFirstChild("List"), gui:FindFirstChild("Side")
        touch(list, side, list:FindFirstChild("Card"))
        local r = buildGui(maker, "if-unedited")
        if expected then
            check(`{name}: refused, and named`, editsOf(r) == expected and gui.Parent ~= nil, editsOf(r))
        else
            check(`{name}: rebuilt`, r.ok and gui.Parent == nil, editsOf(r))
        end
    end
    takeGui()
end

-- a GUI built before roots had a node list: only a second child of one name can be told as a copy
do
    buildGui(KIT, false)
    local gui = game:GetService("StarterGui"):FindFirstChild("Hud")
    gui:SetAttribute("GaxiaKit_Nodes", nil)
    local list = gui:FindFirstChild("List")
    list:FindFirstChild("Card"):Clone().Parent = list
    local r = buildGui(KIT, "if-unedited")
    check("no node list: the copy alone is an edit", editsOf(r) == "Hud.List.Card (added)", editsOf(r))
    takeGui()
end

-- a GUI built before parts were marked with their path: untouched, it is still rebuilt
do
    buildGui(KIT, false)
    local gui = game:GetService("StarterGui"):FindFirstChild("Hud")
    local marked = 0
    for _, inst in gui:GetDescendants() do
        marked += if inst:GetAttribute("GaxiaKit_Path") ~= nil then 1 else 0
        inst:SetAttribute("GaxiaKit_Path", nil)
    end
    check("path marks: on every part", marked == 4, marked)
    local r = buildGui(KIT, "if-unedited")
    check("no path marks: an untouched GUI is rebuilt", r.ok and gui.Parent == nil, editsOf(r))
    takeGui()
end

-- two GUIs of one name (Ctrl+D keeps it): a path leads to one of them only, so nothing is built
for _, maker in { KIT, HTML } do
    buildGui(maker, false)
    local starter = game:GetService("StarterGui")
    local gui = starter:FindFirstChild("Hud")
    local copy = gui:Clone()
    copy.Parent = starter
    for _, replace in { false, "if-unedited", true } :: { any } do
        local r = buildGui(maker, replace)
        check(`{maker}: two GUIs of one name, replace {replace}: refused, both stay`,
            r.ok == nil and r.error == "there are 2 instances named StarterGui.Hud: rename or delete the ones you don't want, then build again"
                and gui.Parent == starter and copy.Parent == starter and countGuis() == 2, r.error or editsOf(r))
    end
    copy.Name = "Hud backup"
    check(`{maker}: with the copy renamed, it is built`, buildGui(maker, "if-unedited").ok and countGuis() == 1 and copy.Parent == starter)
    copy.Parent = nil
    takeGui()
end

-- What the converter didn't set is an edit too once somebody did: a common property that isn't its class's
-- default any more, an attribute, a tag. The kit's own GUIs are judged by their marks alone.
do
    local function build(maker: string, replace: any, page: string?): any
        local nodes = {
            { id = "Hud", class = "ScreenGui", name = "Hud", props = { DisplayOrder = 2 }, attrs = { GaxiaKit = maker .. "ScreenGui", GaxiaKit_DisplayOrder = 2, GaxiaKit_Nodes = "Buy", GaxiaKit_Page = page } },
            { id = "Hud.Buy", class = "ImageButton", name = "Buy", parent = "Hud", props = { Visible = false }, attrs = { GaxiaKit = maker .. "ImageButton", GaxiaKit_Visible = false } },
        } :: { any }
        return handlers.kit_build({ theme = "candy-night", roots = { { container = "StarterGui", name = "Hud", replace = replace, nodes = nodes } } })
    end
    local cases: { { any } } = {
        { "nothing touched", function() end, "" },
        { "a picture", function(_gui: any, buy: any) buy.Image = "rbxassetid://5" end, "Hud.Buy Image" },
        { "clearer", function(_gui: any, buy: any) buy.ImageTransparency = 0.5 end, "Hud.Buy ImageTransparency" },
        { "one with a mark, once", function(_gui: any, buy: any) buy.Visible = true end, "Hud.Buy Visible" },
        { "the GUI switched off", function(gui: any) gui.Enabled = false end, "Hud Enabled" },
        { "an attribute", function(_gui: any, buy: any) buy:SetAttribute("Price", 50) end, "Hud.Buy (attribute Price)" },
        { "a tag", function(gui: any) CollectionService:AddTag(gui, "Lobby") end, "Hud (tag Lobby)" },
    }
    for _, case in cases do
        build(HTML, false)
        local gui = game:GetService("StarterGui"):FindFirstChild("Hud")
        case[2](gui, gui:FindFirstChild("Buy"))
        local r = build(HTML, "if-unedited")
        if case[3] == "" then
            check(`ui convert, {case[1]}: rebuilt`, r.ok, editsOf(r))
        else
            check(`ui convert, {case[1]}: refused, and named`, editsOf(r) == case[3] and gui.Parent ~= nil, editsOf(r))
        end
        takeGui()
    end
    build(HTML, false)
    game:GetService("StarterGui"):FindFirstChild("Hud"):FindFirstChild("Buy").Image = "rbxassetid://5"
    local e = build(HTML, "if-unedited").conflicts[1].edits[1]
    check("ui convert, a picture: what it was and is", e.kit == "" and e.now == "rbxassetid://5", `{e.kit} {e.now}`)
    takeGui()

    build(KIT, false)
    local gui = game:GetService("StarterGui"):FindFirstChild("Hud")
    gui.Enabled = false
    gui:SetAttribute("Price", 50)
    CollectionService:AddTag(gui, "Lobby")
    local r = build(KIT, "if-unedited")
    check("uikit: only what has its mark counts", r.ok, editsOf(r))
    takeGui()

    -- made from another page
    build(HTML, false, "shop.html")
    local shop = game:GetService("StarterGui"):FindFirstChild("Hud")
    local other = build(HTML, "if-unedited", "lobby.html")
    check("another page's GUI: refused", editsOf(other) == "Hud (other page)" and shop.Parent ~= nil, editsOf(other))
    local named = other.ok == false and other.conflicts[1].edits[1] or {}
    check("another page's GUI: both pages named", named.kit == "shop.html" and named.now == "lobby.html", `{named.kit} {named.now}`)
    shop.Enabled = false
    check("another page's GUI that was edited: both said", editsOf(build(HTML, "if-unedited", "lobby.html")) == "Hud (other page), Hud Enabled")
    shop.Enabled = true
    check("the same page's: rebuilt", build(HTML, "if-unedited", "shop.html").ok)
    check("another page's with replace true: replaced", build(HTML, true, "lobby.html").ok and countGuis() == 1)
    takeGui()
end

-- a kit GUI is not the converter's, and the reverse
for _, pair in { { KIT, HTML }, { HTML, KIT } } do
    local there, coming = pair[1], pair[2]
    local starter = game:GetService("StarterGui")
    buildGui(there, false)
    local gui = starter:FindFirstChild("Hud")
    local list = gui:FindFirstChild("List")
    list:FindFirstChild("Card"):Clone().Parent = list -- its edits don't matter to the other maker
    for _, replace in { false, "if-unedited" } :: { any } do
        local r = buildGui(coming, replace)
        check(`{coming} over {there}, replace {replace}: refused as the other maker's`, editsOf(r) == "Hud (other maker)" and gui.Parent == starter, editsOf(r))
    end
    tree.startHistory()
    local r = buildGui(coming, true)
    local new = starter:FindFirstChild("Hud")
    check(`{coming} over {there}, replace true: replaced`, r.ok and new ~= gui and gui.Parent == nil and countGuis() == 1, r.error)
    tree.undo()
    check(`{coming} over {there}, undo: the old one is back`, gui.Parent == starter and countGuis() == 1)
    takeGui()
end

do
    local byHand = tree.new("Folder", "Hud", game:GetService("StarterGui"))
    check("a GUI made by hand: refused to both makers", editsOf(buildGui(KIT, "if-unedited")) == "Hud (added)" and editsOf(buildGui(HTML, "if-unedited")) == "Hud (added)")
    byHand.Parent = nil
    check("kit_probe: says that this plugin tells makers apart", handlers.kit_probe({}).makers == true)
end

-- kit_probe with roots: what kit_build would refuse, in the same words, with nothing changed. ui convert asks
-- before it uploads the pictures, and sends the first node of each root alone.
do
    local starter = game:GetService("StarterGui")
    -- An answer's refusal as text: its error, or each conflict with its edits.
    local function refusal(r: any): string
        if r.error then
            return r.error
        end
        local out = {}
        for _, c in r.conflicts or {} do
            for _, e in c.edits do
                table.insert(out, `{c.path}: {e.path} {e.prop} {e.kit} {e.now}`)
            end
        end
        table.sort(out)
        return table.concat(out, ", ")
    end
    -- What is there, by identity, with its attributes and value.
    local function place(): { any }
        local out: { any } = { starter:GetAttribute("GaxiaKit_Theme") }
        for _, inst in starter:GetDescendants() do
            local value = if inst.ClassName == "StringValue" then inst.Value else nil
            table.insert(out, inst)
            table.insert(out, `{inst.Name} {value} {inst:GetAttribute("GaxiaKit")} {inst:GetAttribute("GaxiaKit_Path")} {inst:GetAttribute("GaxiaKit_Page")}`)
        end
        return out
    end
    local function same(a: { any }, b: { any }): boolean
        for i = 1, math.max(#a, #b) do
            if a[i] ~= b[i] then
                return false
            end
        end
        return true
    end
    local function root(replace: any, container: string?): any
        local nodes = guiNodes(HTML)
        nodes[1].attrs.GaxiaKit_Page = "lobby.html"
        return { container = container or "StarterGui", name = "Hud", replace = replace, nodes = nodes }
    end
    local function build(r: any): any
        return handlers.kit_build({ theme = "candy-night", roots = { r } })
    end
    local function probe(r: any): any
        return handlers.kit_probe({ roots = { { container = r.container, name = r.name, replace = r.replace, nodes = { r.nodes[1] } } } })
    end

    local cases: { { any } } = {
        { "nothing there", function(gui: any) gui.Parent = nil end, "if-unedited", "" },
        { "an untouched GUI", function() end, "if-unedited", "" },
        { "an edited one", function(gui: any)
            gui:FindFirstChild("Side").Parent = nil
            gui:FindFirstChild("List"):FindFirstChild("Card"):FindFirstChild("Title").Value = "Shield"
        end, "if-unedited", "StarterGui.Hud: StarterGui.Hud.List.Card.Title Value Sword Shield, StarterGui.Hud: StarterGui.Hud.Side (removed) nil nil" },
        { "an edited one, replace true", function(gui: any) gui:FindFirstChild("Side").Parent = nil end, true, "" },
        { "another page's", function(gui: any) gui:SetAttribute("GaxiaKit_Page", "shop.html") end, "if-unedited", "StarterGui.Hud: StarterGui.Hud (other page) shop.html lobby.html" },
        { "the kit's", function(gui: any) gui:SetAttribute("GaxiaKit", "Panel/Folder") end, "if-unedited", "StarterGui.Hud: StarterGui.Hud (other maker) nil nil" },
        { "one made by hand", function(gui: any)
            gui.Parent = nil
            tree.new("Folder", "Hud", starter)
        end, "if-unedited", "StarterGui.Hud: StarterGui.Hud (added) nil Folder" },
        { "two of one name", function(gui: any) gui:Clone().Parent = starter end, true, "there are 2 instances named StarterGui.Hud: rename or delete the ones you don't want, then build again" },
        { "no such parent", function() end, true, "StarterGui.Menus doesn't exist", "StarterGui.Menus" },
    }
    for _, case in cases do
        local name, touch, replace, wanted = case[1], case[2], case[3], case[4]
        build(root(true))
        touch(starter:FindFirstChild("Hud"))
        local asked = root(replace, case[5])
        local before, recorded = place(), #tree.recordings
        local said = probe(asked)
        check(`kit_probe, {name}: what is in the way`, refusal(said) == wanted, refusal(said))
        check(`kit_probe, {name}: its own answer too`, said.makers == true and (said.error ~= nil) ~= (said.conflicts ~= nil))
        check(`kit_probe, {name}: nothing changed`, same(before, place()) and #tree.recordings == recorded)
        local built = build(asked)
        check(`kit_build, {name}: the same`, refusal(built) == wanted and (built.ok == true) == (wanted == ""), refusal(built))
        while takeGui() do end
    end
    local plain = handlers.kit_probe({})
    check("kit_probe without roots: nothing about them", plain.conflicts == nil and plain.error == nil)
end

-- uikit retheme keeps the copy, not the original: each copy beside the new part, one undo back.
do
    local starter = game:GetService("StarterGui")
    buildGui(KIT, false)
    local gui = starter:FindFirstChild("Hud")
    local list, side = gui:FindFirstChild("List"), gui:FindFirstChild("Side")
    local card = list:FindFirstChild("Card")
    local function copyTo(parent: any, name: string, title: string): any
        local copy = card:Clone()
        copy.Name = name
        copy:FindFirstChild("Title").Value = title
        copy.Parent = parent
        return copy
    end
    local twin, renamed, moved = copyTo(list, "Card", "Twin"), copyTo(list, "Card2", "Renamed"), copyTo(side, "Card", "Moved")
    card:FindFirstChild("Title").Value = "Original"
    tree.startHistory()
    local r = handlers.kit_retheme({ theme = "candy-night", root = { container = "StarterGui", name = "Hud", nodes = guiNodes(KIT) } })
    local new = starter:FindFirstChild("Hud")
    local newList, newSide = new:FindFirstChild("List"), new:FindFirstChild("Side")
    local newCard = newList:FindFirstChild("Card")
    check("retheme with copies: a new tree", r.ok and new ~= gui and gui.Parent == nil, r.error)
    check("retheme with copies: the new part is there, the original isn't", newCard ~= card and newCard ~= twin and card.Parent == list)
    check("retheme with copies: every copy is beside it", twin.Parent == newList and renamed.Parent == newList and moved.Parent == newSide and #newList:GetChildren() == 3 and #newSide:GetChildren() == 1)
    check("retheme with copies: each value is where it was", newCard:FindFirstChild("Title").Value == "Original" and twin:FindFirstChild("Title").Value == "Twin")
    check("retheme with copies: all kept", r.ok and #r.kept == 4 and #r.lost == 0, r.ok and `{#r.kept} kept, {#r.lost} lost`)
    tree.undo()
    check("retheme with copies, undo: the old tree is back alone", gui.Parent == starter and countGuis() == 1)
    check("retheme with copies, undo: with its original and copies", card.Parent == list and twin.Parent == list and renamed.Parent == list and moved.Parent == side and list:FindFirstChild("Card") == card)
    takeGui()
end

-- uikit retheme of a GUI where a copy has a deleted part's name: the copy is there alone, also when
-- the new tree has no such part.
for _, inNew in { true, false } do
    local name = `retheme, a copy under a deleted part's name, {if inNew then "in" else "not in"} the new tree`
    local starter = game:GetService("StarterGui")
    buildGui(KIT, false)
    local gui = starter:FindFirstChild("Hud")
    local side = gui:FindFirstChild("Side")
    side.Parent = nil
    local copy = copyAs(gui:FindFirstChild("List"):FindFirstChild("Card"), "Side", gui)
    local nodes = guiNodes(KIT)
    if not inNew then
        table.remove(nodes) -- Side is the last
    end
    tree.startHistory()
    local r = handlers.kit_retheme({ theme = "candy-night", root = { container = "StarterGui", name = "Hud", nodes = nodes } })
    local new = starter:FindFirstChild("Hud")
    check(`{name}: only the copy`, r.ok and new ~= gui and copy.Parent == new and #new:GetChildren() == 2, r.error)
    tree.undo()
    check(`{name}, undo: back`, gui.Parent == starter and copy.Parent == gui and countGuis() == 1)
    takeGui()
end

-- script sync: a script whose class changed is replaced, and its children move to the new one.
do
    local folder = tree.new("Folder", "Game", workspace)
    local old = tree.new("Script", "Foo", folder)
    local extra = tree.new("Folder", "Extra", old)
    local deep = tree.new("Folder", "Deep", extra)
    local function sync(): any
        return handlers.sync_apply({ token = "t", expect_seq = 0, ops = {
            { op = "replace", path = { "Workspace", "Game", "Foo" }, class = "ModuleScript", source = "return 1", expect = "hash" },
        } })
    end
    tree.startHistory()
    local r = sync()
    local new = folder:FindFirstChild("Foo")
    check("sync replace: the new script took the children", r.ok and not r.failed and new.ClassName == "ModuleScript" and extra.Parent == new and old.Parent == nil, r.failed and r.failed[1])
    tree.undo()
    check("sync replace, undo: the old script is back alone", old.Parent == folder and #folder:GetChildren() == 1)
    check("sync replace, undo: its children are back in it", extra.Parent == old and deep.Parent == extra)

    -- A child that won't move: everything goes back.
    local stuck = tree.new("Folder", "Stuck", old)
    tree.state(stuck).locked = true
    local create, fresh = Instance.new, nil :: any
    Instance.new = function(class: string): any
        fresh = create(class)
        return fresh
    end
    r = sync()
    Instance.new = create
    check("sync replace that fails: said so", r.failed ~= nil and string.find(r.failed[1], "was undone", 1, true) ~= nil, r.failed and r.failed[1])
    check("sync replace that fails: the new script is out, not destroyed", fresh.Parent == nil and not tree.state(fresh).destroyed)
    check("sync replace that fails: the old script is alone, with its children", #folder:GetChildren() == 1 and old.Parent == folder and extra.Parent == old and stuck.Parent == old)
end

-- mesh create replace: a joint inside the source that holds another part moves onto the mesh.
do
    local box, post = part("Src", workspace), part("Post", workspace)
    local weld = tree.new("WeldConstraint", "Weld", box)
    weld.Part0, weld.Part1 = box, post
    tree.startHistory()
    local r = handlers.mesh_create({ from = "Workspace.Src", replace = true })
    local mesh = workspace:FindFirstChild("Src")
    check("mesh replace: the joint moved onto the mesh", not r.error and mesh ~= box and box.Parent == nil and weld.Parent == mesh and weld.Part0 == mesh and weld.Part1 == post, r.error)
    tree.undo()
    check("mesh replace, undo: the source is back, the mesh is gone", box.Parent == workspace and mesh.Parent == nil)
    check("mesh replace, undo: the joint is back in the source", weld.Parent == box)
end

print(`undo: {passed} passed, {failed} failed`)
if failed > 0 then
    error("undo tests failed", 0)
end
