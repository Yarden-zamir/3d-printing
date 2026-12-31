"""Copied into an isolated tool directory. Entrants see only the current brief and fixture."""

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from engine import command

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent
LOG = Path("events.jsonl")


def worker(config, target, api=None):
    dst = Path(target).resolve()
    (dst / "began").write_text(str(time.time()))
    cmd = command(config["arm"], dst / config["src"], config["names"], api)
    env = dict(
        os.environ,
        OMP_NUM_THREADS="1",
        OPENBLAS_NUM_THREADS="1",
        MKL_NUM_THREADS="1",
        PYTHONUTF8="1",
        NODE_PATH=str(ROOT / "node_modules"),
    )
    # Use a blocking command, not a timeout that could orphan a mesher on Windows.
    res = subprocess.run(cmd, cwd=dst, env=env)
    (dst / "compiled").write_text(str(time.time()))
    if not api:
        subprocess.run(
            [
                "uv",
                "run",
                "--locked",
                "--project",
                ROOT,
                ROOT / "picture.py",
                dst,
                *config["names"],
            ],
            env=env,
            check=True,
        )
    return res.returncode


def main(action, *args):
    config = json.loads(Path("entry.json").read_text())
    if action == "_worker":
        return worker(config, *args)
    events = (
        [json.loads(s) for s in LOG.read_text().splitlines()] if LOG.exists() else []
    )
    stage = config["first"] + sum(e["action"] == "freeze" for e in events)
    if stage > config["last"] or (not events) != (action == "start"):
        sys.exit("Wrong stage")
    row = dict(action=action, stage=stage, start=time.time())
    attempts = [e for e in events if e["stage"] == stage and e["action"] == "build"]
    source = Path(config["src"])
    manifest = Path("manifest.json")
    if action == "start":
        print(Path("brief.md").read_text(encoding="utf8"))
    elif action == "freeze":
        if not attempts or not Path("notes.md").exists():
            sys.exit("Build first and write notes.md for this stage")
        dst = Path(attempts[-1]["folder"])
        for path in (source, manifest):
            if (dst / path).read_bytes() != path.read_bytes():
                sys.exit("Source/manifest differs from last build. Revert or rebuild.")
        shutil.copyfile("notes.md", dst / "notes.md")
        if stage == 0:
            # No later requests are placed in the contestant directory before freeze.
            later = Path(
                (ROOT / (Path.cwd().name + ".link")).read_text(encoding="utf8")
            )
            for p in later.iterdir():
                shutil.copyfile(p, p.name)
            print(Path("brief.md").read_text(encoding="utf8"))
        else:
            print("Done.")
    elif action in ("build", "api"):
        if (
            action == "api"
            and sum(e["action"] == "api" and e["stage"] == stage for e in events) >= 4
        ):
            sys.exit("No API queries left")
        if action == "build" and len(attempts) >= 4:
            sys.exit("No builds left. Freeze the last attempt.")
        dst = Path(f"{stage}-{len(events):02}")
        if action == "build":
            lines = sum(
                bool(s.strip())
                for s in source.read_text(encoding="utf-8-sig").splitlines()
            )
            if lines > 300 or not manifest.is_file():
                sys.exit("Limit 300 nonblank lines and manifest.json required")
            row.update(
                lines=lines, hash=hashlib.sha256(source.read_bytes()).hexdigest()
            )
        dst.mkdir()
        if action == "build":
            for path in (source, manifest):
                shutil.copyfile(path, dst / path)
        row["folder"] = dst.name
        row["exit"] = subprocess.call(
            [
                "node",
                ROOT / "work.mjs",
                dst / "queue",
                "uv",
                "run",
                "--no-project",
                Path(__file__).resolve(),
                "_worker",
                dst,
                *args,
            ]
        )
        began = float((dst / "began").read_text())
        row["wait"] = float((dst / "queue").read_text())
        row["launch"] = began - row["start"] - row["wait"]
        row["compile"] = float((dst / "compiled").read_text()) - began
        if action == "build":
            row["missing"] = [
                k for k in config["names"] if not (dst / (k + ".stl")).is_file()
            ]
            print("Build:", dst, "missing:", row["missing"], "see picture.png there")
    else:
        sys.exit("Unknown action")
    row["end"] = time.time()
    with LOG.open("a") as f:
        print(json.dumps(row), file=f)
    return row.get("exit", 0)


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
