"""Exercise the organic template against the same swivel probes as the trials."""

import sys
from pathlib import Path
import tempfile

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE), str(HERE / "eval")]

from examples.pip import build
from kit import emit
from judge import score, solid
from collect import read, fingerprint
from fixtures import rod

MANIFEST = dict(
    parts={"head": dict(material="PETG", print=[0, 0, 0])},
    mates=[["head", "fixture", 0]],
    joints=[["fixture", "head", "revolute", [-60, 60]]],
    loads=[],
)


def check(blush, gap):
    model = build(blush, gap)
    with tempfile.TemporaryDirectory() as out:
        emit(model, Path(out), preview=False)
        meshes = read(Path(out), ["head", "perch"])
    report = score("pet", 0, meshes, MANIFEST)
    assert report["fraction"] == 1, report
    a, b = solid(meshes["head"]), solid(meshes["perch"])
    assert (a ^ b).volume() == 0
    return meshes, report["measurements"]


if __name__ == "__main__":
    meshes, stats = check(0, 0.4)
    print("Default:", stats)
    repeat, _ = check(0, 0.4)
    assert all(fingerprint(v) == fingerprint(repeat[k]) for k, v in meshes.items())
    base = solid(meshes["head"])
    for blush in (0.5, 1, 1.5, 2, 2.5, 3):
        edited, _ = check(blush, 0.4)
        head = solid(edited["head"])
        assert (head - base).volume() > 10
        keep = rod(13, 11)
        assert ((base ^ keep) - (head ^ keep)).volume() < 0.001
        assert ((head ^ keep) - (base ^ keep)).volume() < 0.001
    for gap in (0.25, 0.3, 0.35, 0.45, 0.5, 0.55, 0.6):
        check(3, gap)
    try:
        check(0, 0.1)
    except AssertionError as err:
        assert err.args[0]["checks"]["socket"] is False
    else:
        raise AssertionError("Too little clearance passed")
    print("Replayed; cheeks changed outside socket; tight bore rejected")
