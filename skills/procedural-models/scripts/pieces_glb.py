#!/usr/bin/env python3
"""Packs the pieces that dump_pieces.lua wrote into one .glb: one named mesh per piece, with the
smooth normals and the painted soft shadows CodeMesh would give it. Python's standard library only.

    lune run dump_pieces.lua <kit folder> <folder of Sculpt.luau> StallPieces pieces.json
    python3 pieces_glb.py pieces.json market-stall-pieces.glb

Roblox turns an imported model half a turn about the vertical axis, so the file is written turned
the other way. Colours are linear light, as the glTF standard asks.
"""
import json
import math
import struct
import sys

SMOOTH = math.cos(math.radians(38))  # the same edge angle as CodeMesh
DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def unit(a):
    size = math.sqrt(dot(a, a))
    return (a[0] / size, a[1] / size, a[2] / size) if size > 1e-9 else (0.0, 1.0, 0.0)


def linear(c):
    c = min(max(c, 0), 1)
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def corners(piece):
    """Triangles of one piece as (vertices, indices); a vertex is (position, normal, rgba)."""
    points, faces = piece["P"], [[i - 1 for i in f] for f in piece["F"]]
    light = [DIGITS.index(ch) / 63 for ch in piece["S"]]
    normals = []
    for face in faces:
        n = (0.0, 0.0, 0.0)
        for i in range(1, len(face) - 1):
            c = cross(sub(points[face[i]], points[face[0]]), sub(points[face[i + 1]], points[face[0]]))
            n = (n[0] + c[0], n[1] + c[1], n[2] + c[2])
        normals.append(n)
    units = [unit(n) for n in normals]
    touching = [[] for _ in points]
    for f, face in enumerate(faces):
        for v in face:
            touching[v].append(f)
    seen, vertices, indices = {}, [], []
    for f, face in enumerate(faces):
        ids = []
        for v in face:
            n = piece["N"][v]
            if not n:
                near = [normals[g] for g in touching[v] if dot(units[g], units[f]) > SMOOTH]
                n = unit(tuple(sum(axis) for axis in zip(*near))) if near else units[f]
            c, k = piece["T"][v] or piece["C"][f], light[v]
            if piece["shadow"]:
                rgba = (0.0, 0.0, 0.0, 1 - k)
            else:  # pale surfaces throw light at each other, so their shadows are softer (CodeMesh does the same)
                rgba = tuple(linear(x * k ** (1 - 0.5 * x * x)) for x in c) + (1.0,)
            key = (v, tuple(round(x, 3) for x in n), tuple(round(x, 4) for x in rgba))
            if key not in seen:
                seen[key] = len(vertices)
                p = points[v]
                vertices.append(((-p[0], p[1], -p[2]), (-n[0], n[1], -n[2]), rgba))
            ids.append(seen[key])
        for i in range(1, len(ids) - 1):
            indices += [ids[0], ids[i], ids[i + 1]]
    return vertices, indices


def main(source, target):
    with open(source, encoding="utf-8") as file:
        pieces = json.load(file)
    blob, views, accessors, meshes, nodes, total = bytearray(), [], [], [], [], 0

    def store(data, kind, count, component, target_id, **extra):
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target_id})
        blob.extend(data)
        accessors.append({"bufferView": len(views) - 1, "componentType": component, "count": count, "type": kind, **extra})
        return len(accessors) - 1

    for name, piece in sorted(pieces.items(), key=lambda item: item[1]["order"]):
        vertices, indices = corners(piece)
        if len(vertices) > 65535 or len(indices) > 60000:
            sys.exit(f"{name}: too big for one MeshPart ({len(indices) // 3} triangles)")
        spots = [v[0] for v in vertices]
        attributes = {
            "POSITION": store(b"".join(struct.pack("<3f", *p) for p in spots), "VEC3", len(spots), 5126, 34962,
                              min=[min(a) for a in zip(*spots)], max=[max(a) for a in zip(*spots)]),
            "NORMAL": store(b"".join(struct.pack("<3f", *v[1]) for v in vertices), "VEC3", len(vertices), 5126, 34962),
            "COLOR_0": store(b"".join(struct.pack("<4H", *(round(x * 65535) for x in v[2])) for v in vertices),
                             "VEC4", len(vertices), 5123, 34962, normalized=True),
        }
        order = store(struct.pack(f"<{len(indices)}H", *indices), "SCALAR", len(indices), 5123, 34963)
        meshes.append({"name": name, "primitives": [{"attributes": attributes, "indices": order,
                                                     "material": 1 if piece["shadow"] else 0}]})
        nodes.append({"name": name, "mesh": len(meshes) - 1})
        total += len(indices) // 3
    while len(blob) % 4:
        blob.append(0)
    plain = {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0, "roughnessFactor": 0.8}
    header = {
        "asset": {"version": "2.0", "generator": "gaxia-rbx-tools procedural-models"},
        "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
        "materials": [{"name": "Piece", "pbrMetallicRoughness": plain},
                      {"name": "Shadow", "pbrMetallicRoughness": plain, "alphaMode": "BLEND"}],
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
    }
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(target, "wb") as file:
        file.write(struct.pack("<3I", 0x46546C67, 2, 28 + len(text) + len(blob)))
        file.write(struct.pack("<2I", len(text), 0x4E4F534A) + text)
        file.write(struct.pack("<2I", len(blob), 0x004E4942) + bytes(blob))
    print(f"{len(nodes)} pieces, {total} triangles, {28 + len(text) + len(blob)} bytes -> {target}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
