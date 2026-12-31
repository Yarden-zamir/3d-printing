"""Compare paired rows, retain ties, and draw limited finalist slots. No cost guesses."""

import json
import random
import sys
from pathlib import Path
from statistics import mean, median

SEED = 5317


def choose(rows, *, omit_cold=False):
    stages = 2 if omit_cold else 3
    if omit_cold:
        rows = [r for r in rows if r["stage"] < stages]
    summary = {}
    for arm in sorted({r["arm"] for r in rows}):
        group = [r for r in rows if r["arm"] == arm]
        assert (
            len(group) == 4 * stages
            and len({(r["family"], r["obj"], r["stage"]) for r in group}) == 4 * stages
        )
        values = {}
        for obj in ("gauge", "pet"):
            block = [r for r in group if r["obj"] == obj]
            geometry = mean(r["fraction"] for r in block)
            values[obj] = geometry
            if obj == "pet":
                heads = [r for r in block if r["stage"] == stages - 1]
                if any(
                    r.get("present") and len(r.get("ratings", [])) != 2 for r in heads
                ):
                    raise ValueError("Missing blind scores")
                visual = mean(
                    mean(r["ratings"]) / 10 if r.get("ratings") else 0 for r in heads
                )
                values[obj] = (geometry + visual) / 2
            values[obj + "_edits"] = mean(
                (r.get("edit") or {}).get("fraction", 0) for r in block if r["stage"]
            )
        values["builds"] = mean(r.get("builds", 4) for r in group)
        warm = [
            r["replay_s"]
            for r in group
            if r.get("checks", {}).get("closed") and r.get("replay_s")
        ]
        values["warm_s"] = median(warm) if warm else None
        values["lost"] = sum(not r.get("frozen") for r in group)
        values["exports"] = sum(bool(r.get("checks", {}).get("export")) for r in group)
        summary[arm] = values

    def dominates(a, b):
        x, y = summary[a], summary[b]
        return (
            all(
                x[k] > y[k] + 2 / 12
                for k in ("gauge", "pet", "gauge_edits", "pet_edits")
            )
            and x["warm_s"] is not None
            and y["warm_s"] is not None
            and x["warm_s"] < y["warm_s"]
            and x["builds"] < y["builds"]
            and x["exports"] > y["exports"]
            and x["lost"] <= y["lost"]
        )

    eliminated = {}
    for arm, row in summary.items():
        if not row["exports"]:
            eliminated[arm] = "repeated export failure"
        elif row["lost"] >= 2 * stages:
            eliminated[arm] = "half or more stages unavailable"
        elif any(dominates(a, arm) for a in summary):
            eliminated[arm] = "dominated"
    available = sorted(set(summary) - set(eliminated))
    draw = random.Random(SEED)
    selected = []
    for category in ("gauge", "pet", "balanced"):
        if not available:
            break

        def value(a):
            r = summary[a]
            return (
                (r[category] + r[category + "_edits"]) / 2
                if category != "balanced"
                else min(r[k] for k in ("gauge", "pet", "gauge_edits", "pet_edits"))
            )

        best = max(map(value, available))
        pool = [a for a in available if value(a) >= best - 2 / 12 - 1e-9]
        winner = draw.choice(pool)
        selected.append(dict(category=category, pool=pool, winner=winner))
        available.remove(winner)
    return dict(
        seed=SEED,
        summary=summary,
        eliminated=eliminated,
        competitive_not_advanced=available,
        selected=selected,
    )


if __name__ == "__main__":
    print(json.dumps(choose(json.loads(Path(sys.argv[1]).read_text())), indent=2))
