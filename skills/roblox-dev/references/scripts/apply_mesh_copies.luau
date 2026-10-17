-- apply_mesh_copies.luau — run with `script run` (Edit mode) AFTER `mesh publish` of each fixed part.
-- Points every copy of an old mesh at the fixed, published one: MeshPart:ApplyMesh(source),
-- restores the copy's own Size/CFrame, and copies the McpMesh* attributes so the mesh tool
-- treats them as sharing one source. One undo step.
-- MAP: old asset id (the copies' McpMeshAsset attribute or MeshId number) -> fixed source part.
-- Copies of a NEVER-published template have no asset id: key them by their McpMeshId string instead.
-- Read that id BEFORE `mesh publish` (or from the unpublished copies after): publishing a template
-- that was itself a clone gives the template a new McpMeshId, and the copies keep the old one.
local MAP = {
  -- [94487593454940] = workspace.Map.Decor.Lobby.ParkBench01,
}
local ROOTS = { workspace, game:GetService("ServerStorage"), game:GetService("ReplicatedStorage") }

local CHS = game:GetService("ChangeHistoryService")
local rec = CHS:TryBeginRecording("ApplyFixedMeshes")
local done, fail, counts, scanned = 0, {}, {}, 0
local function assetIdOf(d)
  local attr = d:GetAttribute("McpMeshAsset")          -- may be a number or "rbxassetid://…"
  local id = attr ~= nil and tonumber(string.match(tostring(attr), "%d+")) or nil
  return id or tonumber(string.match(d.MeshId, "%d+$") or "")
end
for _, root in ROOTS do
  for _, d in root:GetDescendants() do
    if d:IsA("MeshPart") then
      scanned += 1
      local id = assetIdOf(d)
      local src = (id and MAP[id]) or MAP[d:GetAttribute("McpMeshId") or ""]
      if src and src ~= d then
        local size, cf, piv = d.Size, d.CFrame, d.PivotOffset
        local ok, err = pcall(function() d:ApplyMesh(src) end)
        if ok then
          d.Size = size; d.CFrame = cf; d.PivotOffset = piv
          for k, v in src:GetAttributes() do if string.sub(k, 1, 7) == "McpMesh" then d:SetAttribute(k, v) end end
          done += 1; counts[src.Name] = (counts[src.Name] or 0) + 1
        else
          table.insert(fail, d:GetFullName() .. ": " .. tostring(err))
        end
      end
    end
  end
end
if rec then CHS:FinishRecording(rec, Enum.FinishRecordingOperation.Commit) end
-- applied = 0 with sources in MAP means no copy matched: check the ids before assuming success.
-- Size is restored from the copy; if the fixed mesh's proportions changed, re-check bounds.
return { scannedMeshParts = scanned, applied = done, bySource = counts, failed = fail }
