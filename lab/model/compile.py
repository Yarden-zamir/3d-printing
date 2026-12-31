"""Run one trusted, standalone model source under uv; the Node wrapper owns registration."""

import runpy
import json
import shutil
import sys
from pathlib import Path

from kit import emit
from changes import compare

if __name__ == "__main__":
    dest = Path(sys.argv[1])
    previous = json.load(sys.stdin)
    source = runpy.run_path(str(dest / "model.py"))
    items = source.get("PARAMETERS", [])
    model = source["build"](**{i["name"]: i["value"] for i in items})
    if items:
        if model.engine != "manifold3d":
            raise ValueError(
                "Print Lab parameter rebuilds currently support manifold3d only"
            )
        (dest / "sizes.json").write_text(
            json.dumps({"entry": "rebuild.py", "items": items}, allow_nan=False),
            encoding="utf8",
        )
        for name in ("rebuild.py", "kit.py", "parts.py"):
            shutil.copyfile(Path(__file__).with_name(name), dest / name)
    assembly = emit(model, dest)
    if previous is not None:
        report = compare(previous, assembly["parts"], dest)
        (dest / "part-changes.json").write_text(
            json.dumps(report, allow_nan=False, indent=2), encoding="utf8"
        )
    (dest / "engine.txt").write_text(model.engine, encoding="utf8")
