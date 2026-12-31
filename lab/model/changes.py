"""World-space comparison by stable part ID, not by STL byte order or net mass."""

import numpy as np
import manifold3d as md
import trimesh


def solid(path, transform=None):
    if not path:
        raise ValueError("No comparable STL")
    m = trimesh.load_mesh(path, file_type="stl", process=False)
    if transform is not None:
        m.apply_transform(np.array(transform, dtype=float).reshape(4, 4, order="F"))
    v, inv = np.unique(np.asarray(m.vertices, "f4"), axis=0, return_inverse=True)
    s = md.Manifold(md.Mesh(v, np.ascontiguousarray(inv[m.faces], "u4")))
    if s.status() != md.Error.NoError or s.volume() <= 0:
        raise ValueError("Invalid volume")
    return s


def compare(previous, current, folder):
    before = {p["id"]: p for p in previous}
    after = {p["id"]: p for p in current}
    result = []
    for name in sorted(before.keys() | after.keys()):
        try:
            a = (
                solid(before[name]["path"], before[name].get("transform"))
                if name in before
                else md.Manifold()
            )
            b = solid(folder / after[name]["file"]) if name in after else md.Manifold()
            if name not in after:
                state = "removed"
            elif name not in before:
                state = "added"
            else:
                state = "changed"
            added = b - a
            removed = a - b
            if any(x.status() != md.Error.NoError for x in (added, removed)):
                raise ValueError("Unresolved mesh difference")
            plus = max(0.0, added.volume())
            minus = max(0.0, removed.volume())
            if not np.isfinite(plus + minus):
                raise ValueError("Non-finite volume")
            if state == "changed" and plus + minus <= 0.001:
                state = "unchanged"
            result.append(
                dict(
                    id=name,
                    status=state,
                    added_mm3=round(plus, 5),
                    removed_mm3=round(minus, 5),
                    changed_mm3=round(plus + minus, 5),
                )
            )
        except (
            ValueError,
            RuntimeError,
            IndexError,
            OSError,
            TypeError,
            md.ManifoldError,
        ):
            result.append(
                dict(
                    id=name,
                    status="unknown",
                    added_mm3=None,
                    removed_mm3=None,
                    changed_mm3=None,
                )
            )
    return dict(
        method="calculated: world-space STL symmetric difference by part ID; unchanged at ≤0.001 mm³. Includes moves, not material or metadata changes.",
        parts=result,
    )
