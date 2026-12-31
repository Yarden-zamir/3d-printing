"""Batch collection. Only run on reviewed, trusted source, in a private scratch LAB_HOME."""

import json
import os
import sys
from pathlib import Path

from entry import package
from collect import records
from blind import blind
from choose import choose


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, allow_nan=False, indent=2)
    with path.open("x", encoding="utf8") as f:
        f.write(payload)


def evaluate(root, groups, keys):
    for key in keys:
        row = groups[key]
        for obj, src in row["initial"].items():
            dst = root / "scores" / f"{key}-{obj}.json"
            if dst.exists():
                continue
            paths = [src] + ([row["cold"][obj]] if obj in row["cold"] else [])
            permission = read(root / "audit" / (key + ".json"))[obj]
            if permission.get("void"):
                scores = []
            else:
                scores = list(
                    records(*(p for p in paths if (Path(p) / "events.jsonl").exists()))
                )
            result = []
            for stage in range(3):
                calls = permission["calls"][stage]
                item = next((s for s in scores if s["stage"] == stage), None)
                reason = permission.get("void")
                if not reason and calls is not None and calls > 24:
                    reason = "over call budget"
                if reason or not item or not item.get("frozen"):
                    item = dict(
                        stage=stage,
                        frozen=False,
                        fraction=0,
                        missing=reason or "not frozen",
                    )
                item.update(
                    obj=obj,
                    arm=row["arm"],
                    family=row["family"],
                    run=row["run"],
                    calls=calls,
                )
                head = (
                    Path(item["folder"]) / "head.stl"
                    if obj == "pet" and item.get("folder")
                    else None
                )
                item["present"] = bool(
                    head and head.is_file() and item["checks"]["export"]
                )
                result.append(item)
            save(dst, result)
            print(key, obj, *(round(100 * r["fraction"]) for r in result), flush=True)


def gather(root, groups):
    for key, row in groups.items():
        for obj in row["initial"]:
            file = root / "scores" / f"{key}-{obj}.json"
            yield key, obj, read(file)


def cards(root, groups, keys):
    heads = {
        key: str(Path(r["folder"]) / "head.stl")
        for key, obj, stages in gather(root, groups)
        for r in stages
        if obj == "pet" and r["stage"] == 2 and r["present"]
    }
    blind(heads, root / "blind")
    if root.name == "screen4":
        fits = {
            key: str(Path(r["folder"]) / "head.stl")
            for key, obj, stages in gather(root, groups)
            for r in stages
            if obj == "pet" and r["stage"] == 1 and r["present"]
        }
        blind(fits, root / "fit", seed=5318, prefix="F")
    print(len(heads), "blind cards")


def summarize(root, groups, keys):
    lookup = read(root / "blind" / "key.json")
    judges = [read(root / "blind" / (j + ".json")) for j in ("gpt", "opus")]
    ratings = {key: [j[code] for j in judges] for code, key in lookup.items()}
    rows = []
    for key, obj, stages in gather(root, groups):
        if obj == "pet" and key in ratings:
            assert all(
                len(pair) == 2 and all(isinstance(s, int) and 1 <= s <= 5 for s in pair)
                for pair in ratings[key]
            )
            stages[-1].update(blind=ratings[key], ratings=list(map(sum, ratings[key])))
        rows.extend({k: v for k, v in s.items() if k != "folder"} for s in stages)
    save(root / "rows.json", rows)
    if set(r["obj"] for r in rows) == {"gauge", "pet"}:
        result = choose(rows)
        save(root / "choice.json", result)
        print(result["selected"])
        mapping = read(root / "fit" / "key.json")
        fit = [read(root / "fit" / (j + ".json")) for j in ("gpt", "opus")]
        scores = {key: [j[code] for j in fit] for code, key in mapping.items()}
        shorter = [r.copy() for r in rows if r["stage"] < 2]
        for r in shorter:
            if r["obj"] == "pet" and r["stage"] == 1 and r["present"]:
                pair = scores[f"{r['arm']}-{r['family']}-{r['run']}"]
                assert all(
                    len(p) == 2 and all(isinstance(s, int) and 1 <= s <= 5 for s in p)
                    for p in pair
                )
                r.update(blind=pair, ratings=list(map(sum, pair)))
        sensitivity = choose(shorter, omit_cold=True)
        save(root / "warm-only.json", dict(sensitivity, blind=scores))
        print(sensitivity["selected"])


def pack(root, groups, keys):
    for key in keys or groups:
        row = groups[key]
        for obj in row["initial"]:
            for item in read(root / "scores" / f"{key}-{obj}.json"):
                dest = root / "entries" / f"{key}-{obj}" / str(item["stage"])
                if (dest / "record.data").exists():
                    continue
                record = package(
                    obj, dest, item, row["arm"], row["family"], root.name, row["run"]
                )
                save(dest / "record.data", record)
            print("packaged", key, obj, flush=True)


if __name__ == "__main__":
    action, name, *keys = sys.argv[1:]
    root = Path(os.environ["LAB_HOME"]) / name
    {"score": evaluate, "cards": cards, "report": summarize, "pack": pack}[action](
        root, read(root.with_suffix(".json")), keys
    )
