"""Coordinator convenience for randomized public folders. No agent/tool invocation here."""

from pathlib import Path
import io
import contextlib
import json
import sys

sys.path.insert(0, str(Path(__file__).parent / "eval"))
from setup import new, ARMS


def make(path, arm, obj, previous=None):
    log = io.StringIO()
    with contextlib.redirect_stdout(log):
        new(path, arm, obj, previous)
    return log.getvalue().strip()


def batch(target, tools, arms):
    objects = ["case", "gauge", "stand", "pet"] if arms else ["gauge", "pet"]
    groups = {}
    for run in [1, 2] if arms else [1]:
        for i in range(len(arms or ARMS)):
            for j, family in enumerate(["gpt", "opus"]):
                roster = list(arms or ARMS)
                arm = roster[i if j == 0 else len(roster) - 1 - i]
                start = (roster.index(arm) + j + run - 1) % len(objects)
                order = objects[start:] + objects[:start]
                key = f"{arm}-{family}-{run}"
                groups[key] = dict(
                    arm=arm,
                    family=family,
                    run=run,
                    initial={obj: make(tools, arm, obj) for obj in order},
                    cold={},
                )
    with target.open("x") as f:
        json.dump(groups, f, indent=2)


def cold(target, tools, keys):
    groups = json.loads(target.read_text())
    for key in keys:
        row = groups[key]
        for obj, prev in row["initial"].items():
            if obj not in row["cold"]:
                events = Path(prev) / "events.jsonl"
                if not events.exists() or not any(
                    e["action"] == "freeze" and e["stage"] == 1
                    for e in map(json.loads, events.read_text().splitlines())
                ):
                    print(key, obj, "missing frozen fit; no cold edit")
                    continue
                row["cold"][obj] = make(tools, row["arm"], obj, prev)
                if len(row["initial"]) == 4:
                    with (Path(row["cold"][obj]) / "readme.md").open(
                        "a", encoding="utf8"
                    ) as f:
                        f.write(
                            "\n\nThis is an edit, not a new design. Read the existing model source and manifest.json before changing them; edit those files in place.\n"
                        )
        print(key, *row["cold"].values())
    target.write_text(json.dumps(groups, indent=2))


if __name__ == "__main__":
    action, index, tools, *keys = sys.argv[1:]
    {"new": batch, "cold": cold}[action](Path(index), Path(tools).resolve(), keys)
