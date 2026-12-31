"""Pack measured trial artifacts for the private Evaluations view. No real store writes here."""

import json
from pathlib import Path
import shutil
import sys

from kit import Assembly, emit

sys.path.insert(0, str(Path(__file__).resolve().parent / "eval"))
from collect import read
from fixtures import ROLES, SOFT, fixture, mesh

NAMES = {
    "case": "Clip case",
    "pet": "Forest spirit",
    "stand": "Bridge stand",
    "gauge": "Angle gauge",
}
LIMITS = "Calculated on submitted meshes at sampled sections and poses, not a print, bond or strength test."


def package(obj, dst, metrics, arm, family, round_name, run=1):
    stage = metrics["stage"]
    dst.mkdir(parents=True)
    prompt = Path(__file__).parent / "eval" / "prompts"

    def request(k):
        return (
            (prompt / (obj + ("-" + str(k) if k else "") + ".md"))
            .read_text(encoding="utf8")
            .strip()
        )

    evaluation = dict(
        id="cad-" + round_name,
        title="Model workflows · " + round_name,
        object=NAMES[obj],
        order=list(NAMES).index(obj),
        brief=request(0),
        stages=[
            dict(label=name, request=request(i))
            for i, name in enumerate(("Design", "New fit", "Structural edit"))
        ],
    )
    a = Assembly(engine=arm)
    a.plan = dict(purpose="general", compare_assembled=True, support="never")
    notes = None
    if metrics.get("folder"):
        src = Path(metrics["folder"])
        for f in src.iterdir():
            if f.is_file() and f.suffix in (
                ".part",
                ".py",
                ".cjs",
                ".scad",
                ".json",
                ".md",
            ):
                shutil.copyfile(f, dst / f.name)
        try:
            manifest = json.loads(
                (src / "manifest.json").read_text(encoding="utf-8-sig")
            )
        except (FileNotFoundError, ValueError):
            manifest = {}
        if not metrics.get("checks", {}).get("declaration"):
            manifest = {}
        if (src / "notes.md").exists():
            notes = (src / "notes.md").read_text(encoding="utf-8-sig")
        meshes = read(src, ROLES[obj])
        if meshes:
            a.add(
                "fixture",
                mesh(fixture(obj, stage)),
                material="existing device",
                color="#8D9AAA",
                context=True,
                explode=(0, 0, -24),
            )
        for i, (name, m) in enumerate(meshes.items()):
            shutil.copyfile(src / (name + ".stl"), dst / (name + ".stl"))
            a.add(name, m, "TPU" if name in SOFT else "PETG", explode=(0, 0, i * 22))
        for row in manifest.get("mates", []):
            try:
                a.mate(*row)
            except (TypeError, ValueError):
                pass
        for row in manifest.get("joints", []):
            try:
                parent, child, kind, limits = row
                a.joint(parent, child, limits, kind=kind)
            except (TypeError, ValueError):
                pass
        for row in manifest.get("loads", []):
            try:
                a.load(*row, "Trial load case")
            except (TypeError, ValueError):
                pass
        for key, part in a.parts.items():
            part[1]["print_angles_deg"] = (
                manifest.get("parts", {}).get(key, {}).get("print")
            )
    emit(a, dst, trial=True, size=256)
    public = {k: v for k, v in metrics.items() if k != "folder"}
    (dst / "measurements.json").write_text(
        json.dumps(public, indent=2), encoding="utf8"
    )
    numbers = {
        **metrics.get("measurements", {}),
        "seconds": metrics.get("wall_s"),
        "build_seconds": metrics.get("compile_s"),
        "builds": metrics.get("builds"),
        "changed_lines": metrics.get("changed_lines"),
        "queue_seconds": metrics.get("wait_s"),
        "picture_seconds": metrics.get("picture_s"),
        "source_bytes": metrics.get("source_bytes"),
        "geometry_pct": 100 * metrics["fraction"],
    }
    checks = [
        dict(
            name="cad-" + k,
            status="unknown" if v is None else "pass" if v else "fail",
            method=f"Functional trial {obj}: {k} (lab/model/eval/judge.py)",
            limitations=LIMITS,
        )
        for k, v in metrics.get("checks", {}).items()
    ]
    numbers["calls"] = metrics.get("calls")
    numbers["replay_seconds"] = metrics.get("replay_s")
    numbers["edit_pct"] = (
        100 * metrics["edit"]["fraction"] if metrics.get("edit") else None
    )
    entry = dict(
        contestant=f"{arm} · {family}",
        run=run,
        stage=stage,
        numbers={k: v for k, v in numbers.items() if v is not None},
        missing=None
        if metrics.get("checks", {}).get("export")
        else metrics.get("missing", "Incomplete export"),
        notes=notes,
    )
    design = evaluation["id"] + "-" + obj
    prefix = f"{arm}-{family}-{run}".lower()
    return dict(
        design=design,
        title=NAMES[obj] + " · " + round_name,
        brief=request(0),
        label=f"{prefix}-{stage}",
        parent=(f"{design}/{prefix}-{stage - 1}" if stage else None),
        reason=request(stage),
        changes=evaluation["stages"][stage]["label"],
        engine=arm,
        meta=dict(evaluation=evaluation),
        entry=entry,
        checks=checks,
    )


if __name__ == "__main__":
    _, folder, file, obj, arm, family, round_name, run = sys.argv
    for result in json.loads(Path(file).read_text(encoding="utf-8-sig")):
        dest = Path(folder) / str(result["stage"])
        record = package(obj, dest, result, arm, family, round_name, int(run))
        (dest / "record.data").write_text(json.dumps(record), encoding="utf8")
