-- What uikit retheme, script sync and mesh create call besides moving instances, for
-- undo.test.luau: no property coercion, no hashes, no EditableMesh.

-- uikit
function serializeValue(v: any): any
    return v
end
function coerceAttribute(v: any): any
    return v
end
function setProperty(inst: any, prop: string, value: any): boolean
    inst[prop] = value
    return true
end

-- script sync: Studio still holds what the server planned against, and nothing outside points in
SYNC_LOCK_SECONDS = 300
function syncRecord(): any
    return nil
end
function setNewSource(inst: any, source: string)
    inst.Source = source
end
function syncCurrentScriptHash(): string
    return "hash"
end
function syncSameDesc(): boolean
    return true
end
function syncOutsideRefs(roots: { any }): { [any]: any }
    return { [roots[1]] = {} }
end
function syncCarry() end

-- mesh create: any source becomes an empty mesh
MESH_TAG = "McpMesh"
DEFAULT_PART_COLOR = Color3.fromRGB(163, 162, 165)
meshLive = {}
MeshKit = {
    fill = Color3.new(1, 1, 1),
    WHITE = Color3.new(1, 1, 1),
    new = function(smooth: number): any
        return { P = {}, F = {}, smooth = smooth }
    end,
    append = function() end,
    weld = function() end,
}
function vecOf(): any
    return nil
end
inPartFrame, paintsColors, hasMeshOp, floatingNote, writeSource = vecOf, vecOf, vecOf, vecOf, vecOf
function applyMeshOps(): { any }
    return {}
end
function instanceParts(inst: any): { any }
    return { inst }
end
function partMesh(): any
    return {}
end
function anchorsOnce(): any
    return vecOf
end
function newMeshId(): string
    return "m1"
end
function fidelityOf(): any
    return nil
end
function prepareBake(): any
    return { fresh = Instance.new("MeshPart"), size = Vector3.new(1, 1, 1), center = Vector3.zero, faces = 0 }
end
function meshSummary(): any
    return {}
end
