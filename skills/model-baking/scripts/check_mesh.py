"""Read-only checks for one closed-mesh package before mesh.create or mesh.edit."""

import argparse
from collections import Counter
import json
from math import isfinite
from pathlib import Path
import re


def check(folder):
    geo = json.loads((folder / "geo.json").read_text(encoding="utf-8-sig"))
    paint = json.loads((folder / "paint.json").read_text(encoding="utf-8-sig"))
    names = [part["name"] for part in geo]
    if not names or len(set(names)) != len(names) or set(names) != set(paint):
        raise ValueError("Empty geometry, duplicate names or mismatched paint keys")
    total = 0
    for part in geo:
        name, origin = part["name"], part["origin"]
        vertices, faces = part["v"], part["t"]
        units = part.get("units", 1000)
        if type(units) is not int or not 0 < units <= 1000000:
            raise ValueError(f"{name} invalid coordinate scale")
        if not isinstance(name, str) or not name or "." in name:
            raise ValueError(f"Expected a single part name, got {name!r}")
        if not 0 < len(vertices) <= 60000:
            raise ValueError(f"{name} vertex count outside mesh tool range")
        if len(origin) != 3 or not all(
            type(x) in (float, int) and isfinite(x) for x in origin
        ):
            raise ValueError(f"{name} invalid origin")
        if not 0 < len(faces) <= 20000:
            raise ValueError(f"{name} {len(faces)} triangles outside mesh tool range")
        if len(paint[name]) != 18 * len(faces) or not re.fullmatch(
            "[0-9a-f]+", paint[name]
        ):
            raise ValueError(
                f"{name} expected three lowercase rrggbb colors per triangle"
            )
        for i, v in enumerate(vertices):
            if (
                len(v) != 6
                or not all(type(n) is int for n in v)
                or not all(0 <= n <= 255 for n in v[3:])
            ):
                raise ValueError(f"{name} invalid vertex {i}")
        edges = Counter()
        collapsed = 0
        for i, face in enumerate(faces):
            if (
                len(face) != 3
                or len(set(face)) != 3
                or not all(type(n) is int and 0 <= n < len(vertices) for n in face)
            ):
                raise ValueError(f"{name} invalid triangle {i}")
            a, b, c = face
            u, v, w = (vertices[j][:3] for j in face)
            ab = [y - x for x, y in zip(u, v)]
            ac = [y - x for x, y in zip(u, w)]
            if all(ab[k] * ac[k - 1] == ab[k - 1] * ac[k] for k in range(3)):
                collapsed += 1
            edges.update([(a, b), (b, c), (c, a)])
        if collapsed:
            raise ValueError(
                f"{name} has {collapsed} collapsed triangles. Check the source and coordinate precision."
            )
        bad = sum(1 for a, b in edges if edges[a, b] != 1 or edges[b, a] != 1)
        if bad:
            raise ValueError(f"{name} {bad} directed edges lack a unique opposite")
        print(name, len(vertices), "vertices", len(faces), "triangles")
        total += len(faces)
    print(
        f"OK {len(names)} parts, {total} triangles. Verify colors and contact visually."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    try:
        check(parser.parse_args().folder)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(str(error))
