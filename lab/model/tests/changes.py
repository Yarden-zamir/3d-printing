"""A moved part can have exactly zero net volume change."""

import sys
import tempfile
from pathlib import Path

import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from changes import compare

with tempfile.TemporaryDirectory() as d:
    dest = Path(d)
    path = dest / "cube.stl"
    trimesh.creation.box((4, 4, 4)).export(path)
    before = [
        dict(
            id="moved",
            path=path,
            transform=[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1],
        ),
        dict(id="lost", path=path),
        dict(id="no-mesh", path=None),
    ]
    after = [dict(id=k, file=path.name) for k in ["new", "moved", "no-mesh"]]
    data = {r["id"]: r for r in compare(before, after, dest)["parts"]}
    assert data["lost"]["removed_mm3"] == 64 and data["new"]["added_mm3"] == 64
    assert data["moved"]["changed_mm3"] == 32
    assert data["moved"]["added_mm3"] == data["moved"]["removed_mm3"] == 16
    assert data["no-mesh"]["changed_mm3"] is None
    print("Translation, addition, removal and unknown mesh passed.")
