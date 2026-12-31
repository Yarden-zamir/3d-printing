"""Score local folders and replay exactly the frozen source once (submission + replay). Run inside slots."""

import difflib
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import trimesh
from engine import command
from judge import score


def read(dst, names):
    meshes = {}
    for name in names:
        try:
            meshes[name] = trimesh.load_mesh(dst / (name + ".stl"), process=False)
        except (OSError, ValueError, IndexError):
            pass
    return meshes


def fingerprint(mesh):
    triangles = np.rint(mesh.triangles * 1000).astype("<i8")
    # Cyclic, not mirrored. Lexicographically least vertex first.
    index = np.lexsort(triangles.transpose(2, 0, 1)[::-1], axis=1)[:, 0]
    rotated = triangles[
        np.arange(len(index))[:, None], (index[:, None] + np.arange(3)) % 3
    ].reshape(-1, 9)
    return hashlib.sha256(rotated[np.lexsort(rotated.T[::-1])].tobytes()).hexdigest()


def records(*dirs):
    old, lines = None, []
    for root in map(Path, dirs):
        config = json.loads((root / "entry.json").read_text())
        events = [
            json.loads(s) for s in (root / "events.jsonl").read_text().splitlines()
        ]
        names = config["names"]
        start_stage = None
        for stage in range(config["first"], config["last"] + 1):
            rows = [e for e in events if e["stage"] == stage]
            builds = [e for e in rows if e["action"] == "build"]
            if not builds or rows[-1]["action"] != "freeze":
                yield {"stage": stage, "frozen": False, "fraction": 0}
                old = None
                continue
            entry = builds[-1]
            dst = root / entry["folder"]
            src = dst / config["src"]
            if hashlib.sha256(src.read_bytes()).hexdigest() != entry["hash"]:
                raise ValueError("Changed frozen source")
            try:
                manifest = json.loads(
                    (dst / "manifest.json").read_text(encoding="utf-8-sig")
                )
            except ValueError:
                manifest = {}
            meshes = read(dst, names)
            result = score(config["object"], stage, meshes, manifest, old)
            old = meshes
            current = [
                s for s in src.read_text(encoding="utf-8-sig").splitlines() if s.strip()
            ]
            changed = sum(
                not s.startswith("  ") and not s.startswith("? ")
                for s in difflib.ndiff(lines, current)
            )
            lines = current
            with tempfile.TemporaryDirectory() as tmp:
                tmp = Path(tmp)
                for file in (src, dst / "manifest.json"):
                    shutil.copyfile(file, tmp / file.name)
                env = dict(
                    os.environ,
                    NODE_PATH=str(Path(__file__).parent / "node_modules"),
                    PYTHONUTF8="1",
                    OMP_NUM_THREADS="1",
                    OPENBLAS_NUM_THREADS="1",
                    MKL_NUM_THREADS="1",
                )
                start = time.perf_counter()
                replay = subprocess.run(
                    command(config["arm"], tmp / src.name, names),
                    cwd=tmp,
                    env=env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                seconds = time.perf_counter() - start
                again = read(tmp, names)
                repeat = {
                    k: fingerprint(m) == fingerprint(again[k]) if k in again else False
                    for k, m in meshes.items()
                }
            yield dict(
                stage=stage,
                folder=str(dst),
                frozen=True,
                source_bytes=src.stat().st_size,
                source_lines=len(lines),
                changed_lines=changed,
                builds=len(builds),
                wall_s=rows[-1]["end"] - (start_stage or rows[0]["start"]),
                wait_s=sum(e.get("wait", 0) for e in rows),
                compile_s=entry["compile"],
                picture_s=entry["end"] - entry["start"] - entry["wait"],
                replay_s=seconds,
                replay_exit=replay.returncode,
                repeat=repeat,
                **result,
            )
            start_stage = rows[-1]["end"]


if __name__ == "__main__":
    print(json.dumps(list(records(*sys.argv[1:]))))
