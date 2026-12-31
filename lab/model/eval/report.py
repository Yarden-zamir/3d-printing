"""Generate tables from the de-identified per-stage records. No CAD or API calls."""

import json
import sys
from collections import Counter
from pathlib import Path
from statistics import mean, median

from choose import choose

HERE = Path(__file__).parent


def pct(f):
    return f"{100 * f:.1f}"


def med(seq):
    seq = [x for x in seq if x is not None]
    return f"{median(seq):.2f}" if seq else "—"


def read(round_name):
    path = HERE / "data" / (round_name + ".jsonl")
    rows = [json.loads(s) for s in path.read_text(encoding="utf8").splitlines()]
    assert len(rows) == len(
        {(r["arm"], r["family"], r["run"], r["obj"], r["stage"]) for r in rows}
    )
    for r in rows:
        if r.get("frozen"):
            assert (
                abs(
                    r["fraction"]
                    - sum(v is True for v in r["checks"].values()) / len(r["checks"])
                )
                < 0.00001
            )
            # Use the exact rational when testing draw boundaries.
            r["fraction"] = sum(v is True for v in r["checks"].values()) / len(
                r["checks"]
            )
        if r.get("edit"):
            e = r["edit"]
            e["fraction"] = (e["changed_fraction"] + int(e["preserved"] is True)) / 2
    return rows


def metrics(group, objects):
    out = {}
    for obj in objects:
        subset = [r for r in group if r["obj"] == obj]
        geo = mean(r["fraction"] for r in subset)
        if obj == "pet":
            vis = mean(
                mean(r.get("ratings", [0])) / 10 for r in subset if r["stage"] == 2
            )
            out[obj] = (geo + vis) / 2
        else:
            out[obj] = geo
        out[obj + " edits"] = mean(
            (r.get("edit") or {}).get("fraction", 0) for r in subset if r["stage"]
        )
    return out


def table(header, rows):
    print("| " + " | ".join(header) + " |")
    print("|" + "---|" * len(header))
    for row in rows:
        print("| " + " | ".join(map(str, row)) + " |")
    print()


def no_credit(r):
    return dict(
        arm=r["arm"],
        family=r["family"],
        obj=r["obj"],
        stage=r["stage"],
        fraction=0,
        frozen=False,
        present=False,
    )


def fastest(rows, mode):
    for r in rows:
        options = [p for p in r["plan"]["accepted"] if p["mode"] == mode]
        if options:
            yield min(options, key=lambda p: (p["seconds"], p["grams"]))


def chains(groups, objects):
    print(
        "### Geometry by submission\n\nChecks passed / listed, in design → fit edit → cold structural edit order. "
        "No visual credit in this table. The edit check for protected geometry is in the denominator on revisions. "
        "G = GPT, O = Opus, followed by repetition.\n"
    )
    cells = []
    for a, group in groups.items():
        for f, n in sorted({(r["family"], r["run"]) for r in group}):
            row = [a, ("G" if f == "gpt" else "O") + str(n)]
            for obj in objects:
                scores = []
                for s in range(3):
                    c = next(
                        r
                        for r in group
                        if (r["family"], r["run"], r["obj"], r["stage"])
                        == (f, n, obj, s)
                    ).get("checks")
                    scores.append(
                        f"{sum(v is True for v in c.values())}/{len(c)}" if c else "—"
                    )
                row.append(" · ".join(scores))
            cells.append(row)
    table(["Workflow", "Block", *objects], cells)


def functions(groups, objects):
    print(
        "### Function and edit damage\n\nFull = every listed geometry check passed. "
        "Chain = every stage passed all of the object-specific fit/motion gates for slicing, not necessarily all checks. "
        "Edits = mean changed requirement score and percentage with protected regions intact. "
        "Last column is geometry only, range across family × repetition chains.\n"
    )
    cells = []
    for a, g in groups.items():
        for obj in objects:
            part = [r for r in g if r["obj"] == obj]
            edits = [r.get("edit") or {} for r in part if r["stage"]]
            blocks = {(r["family"], r["run"]) for r in part}
            chains = [[r for r in part if (r["family"], r["run"]) == b] for b in blocks]
            passed = sum(
                all("ineligible" not in r["plan"] for r in chain) for chain in chains
            )
            spread = [mean(r["fraction"] for r in chain) for chain in chains]
            cells.append(
                [
                    a,
                    obj,
                    f"{sum(r['fraction'] == 1 for r in part)}/{len(part)}",
                    f"{passed}/{len(chains)}",
                    pct(mean(e.get("changed_fraction", 0) for e in edits)),
                    pct(mean(e.get("preserved") is True for e in edits)),
                    pct(min(spread)) + "–" + pct(max(spread)),
                ]
            )
    table(
        ["Workflow", "Object", "Full", "Chain", "Change %", "Intact %", "Geometry %"],
        cells,
    )
    if "stand" in objects:
        print(
            "Stand, median measured deck stiffness per solid-equivalent gram in N/mm/g (PETG and alternative PLA); gauge, median hand force at the positive stop in N. Measurable stages only, not conditioned on passing. The material substitutions are sensitivities, not alternative scores.\n"
        )
        cells = []
        for a, g in groups.items():
            stand = [
                r["measurements"]
                for r in g
                if r["obj"] == "stand"
                and "stiffness_N_mm_g" in r.get("measurements", {})
            ]
            gauge = [
                r["measurements"]
                for r in g
                if r["obj"] == "gauge"
                and "closing_force_n" in r.get("measurements", {})
            ]
            cells.append(
                [
                    a,
                    len(stand),
                    med(m["stiffness_N_mm_g"] for m in stand),
                    med(
                        m["stiffness_N_mm_g"]
                        * 3000
                        / 1800
                        * m["solid_g"]
                        / m["pla_alternative_g"]
                        for m in stand
                    ),
                    len(gauge),
                    med(m["closing_force_n"] for m in gauge),
                    med(m["closing_force_260_n"] for m in gauge),
                ]
            )
        table(
            ["Workflow", "Stand n", "PETG", "PLA", "Gauge n", "1190 MPa", "260 MPa"],
            cells,
        )


def report(name):
    rows = read(name)
    screen = name == "screen4"
    objects = ["gauge", "pet"] if screen else ["case", "gauge", "stand", "pet"]
    arms = sorted({r["arm"] for r in rows})
    groups = {a: [r for r in rows if r["arm"] == a] for a in arms}
    print("#", "Screen, not a ranking" if screen else "Finalist measurements")
    print(
        f"\n{len(rows)} stages. Each row below pools two families, "
        + ("one start each." if screen else "two starts each.")
        + " Objects from a session and versions in a chain are linked, not independent observations. A failed or unknown check earns no credit. Scores in %, not a probability of print success. Pet combines geometry and two blind ratings equally. Edit score weights requested change and untouched regions equally.\n"
    )
    by_arm = {a: metrics(g, objects) for a, g in groups.items()}
    fam = {
        a: [
            metrics([r for r in g if r["family"] == f], objects)
            for f in ("gpt", "opus")
        ]
        for a, g in groups.items()
    }
    cols = list(by_arm[arms[0]])
    table(
        ["Workflow", *cols],
        [[a, *(pct(n) for n in values.values())] for a, values in by_arm.items()],
    )
    print(
        "### Family comparison\n\nEach pair is GPT / Opus; a gap between two workflows no larger than the larger of their two family spreads is a tie. This descriptive test is not a significance test. Only differences clearing that rule are listed below.\n"
    )
    table(
        ["Workflow", *cols],
        [
            [a, *[pct(fam[a][0][k]) + " / " + pct(fam[a][1][k]) for k in cols]]
            for a in arms
        ],
    )
    for k in cols:
        gaps = {a: abs(fam[a][0][k] - fam[a][1][k]) for a in arms}
        wins = []
        for a in arms:
            behind = [
                b
                for b in arms
                if by_arm[a][k] - by_arm[b][k] > max(gaps[a], gaps[b]) + 1e-8
            ]
            if behind:
                wins.append(a + " > " + ", ".join(behind))
        print("- " + k + ": " + ("; ".join(wins) or "all tied") + ".")
    if screen:
        full = choose(rows)
        warm = [
            dict(r, ratings=list(map(sum, r["fit_blind"]))) if r.get("fit_blind") else r
            for r in rows
        ]
        sensitivity = choose(warm, omit_cold=True)
        strict = choose(
            [
                no_credit(r)
                if r["family"] == "opus"
                and r["arm"] in ("mcp", "cq")
                and r["obj"] == "pet"
                else r
                for r in rows
            ]
        )
        print("\n### Seeded advancement (gauge / character / balanced)\n")
        for label, res in (
            ("Frozen", full),
            ("Without the structural edit", sensitivity),
            (
                "If retrieval of spooled compiler output voided both affected pet chains",
                strict,
            ),
        ):
            print(
                "-", label + ":", ", ".join(t["winner"] for t in res["selected"]) + "."
            )
    else:
        print(
            "\n### Sensitivity\n\nThe original draw is the first three rows of the main table. OpenSCAD (scad) was added after seeing the screen but before any finalist work. Removing it does not alter any other pairwise comparison.\n"
        )
        for arm, family, event in (
            ("build", "gpt", "empty delegation"),
            ("partup", "opus", "retrieval of spooled compiler output"),
        ):
            strict = metrics(
                [
                    no_credit(r)
                    if r["family"] == family and r["run"] == 2 and r["obj"] == "pet"
                    else r
                    for r in groups[arm]
                ],
                objects,
            )
            print(
                f"If {event} voided the affected {arm} pet chain: pet {pct(strict['pet'])}%, edits {pct(strict['pet edits'])}%; other cells unchanged.\n"
            )
        print(
            "The case brief did not explicitly require recording a lid slide, or the stand brief require applying a device load to a printed part. Full passes if we omit only declaration (no change to scores or slice eligibility):\n"
        )
        table(
            ["Workflow", "Case / 12", "Stand / 12"],
            [
                [
                    a,
                    *(
                        sum(
                            all(
                                v is True
                                for k, v in r["checks"].items()
                                if k != "declaration"
                            )
                            for r in g
                            if r["obj"] == obj
                        )
                        for obj in ("case", "stand")
                    ),
                ]
                for a, g in groups.items()
            ],
        )
    print(
        "\n### Cost and visibility\n\nTotal exports and repeated geometry per stage; remaining columns are medians. Wall excludes the separately reported slot wait but includes compiler time. Picture is the last submitted build through its image, excluding queue. Replay is the independent warm export, not image generation. Times in seconds. Source counts exclude manifest and notes.\n"
    )
    cells = []
    for a, g in groups.items():
        done = [r for r in g if r.get("frozen")]
        export = [r for r in done if r["checks"]["export"]]
        replay = sum(bool(r["repeat"]) and all(r["repeat"].values()) for r in export)
        cells.append(
            [
                a,
                f"{len(export)}/{len(g)}",
                replay,
                med(r["builds"] for r in done),
                med(r["wall_s"] - r["wait_s"] for r in done),
                med(r["wait_s"] for r in done),
                med(r["compile_s"] for r in done),
                med(r["picture_s"] for r in done),
                med(r["replay_s"] for r in export if r["checks"]["closed"]),
                med(r["source_lines"] for r in done),
                med(r["changed_lines"] for r in done if r["stage"] == 2),
            ]
        )
    table(
        [
            "Workflow",
            "Exports",
            "Repeated",
            "Builds",
            "Wall",
            "Queue",
            "Compile",
            "Picture",
            "Replay",
            "Lines",
            "Cold ±lines",
        ],
        cells,
    )
    done = [r for r in rows if r.get("frozen")]
    print(
        f"Total: {sum(r['builds'] for r in done)} submitted builds including retries, {sum(r['calls'] or 0 for r in done)} visible calls. Tokens and currency not metered. Median and maximum queue: {med(r['wait_s'] for r in done)} and {max(r['wait_s'] for r in done):.2f} s.\n"
    )
    print("### Cold handoffs\n")
    cold = [r for r in rows if r["stage"] == 2]
    split = []
    for flag in (True, False, None):
        sample = [r for r in cold if r["read_source"] is flag]
        if not sample:
            continue
        split.append(
            [
                str(flag) if flag is not None else "unknown",
                len(sample),
                sum(r["family"] == "gpt" for r in sample),
                sum((r.get("edit") or {}).get("preserved") is True for r in sample),
                pct(
                    mean(
                        (r.get("edit") or {}).get("changed_fraction", 0) for r in sample
                    )
                ),
                pct(mean((r.get("edit") or {}).get("fraction", 0) for r in sample)),
            ]
        )
    table(
        ["Source read first", "n", "GPT", "Preserved (n)", "Change %", "Edit %"], split
    )
    print(
        "Observed reads, not comprehension or a randomized intervention. Separate source and edit evidence per cold object below. G = GPT, O = Opus; character columns also show individual blind ratings as charm/continuity.\n"
    )
    cells = []
    for a, g in groups.items():
        for f, n in sorted({(r["family"], r["run"]) for r in g}):
            chain = [
                r for r in g if r["family"] == f and r["run"] == n and r["stage"] == 2
            ]
            scores = []
            for obj in objects:
                r = next(t for t in chain if t["obj"] == obj)
                rd = {True: "read", False: "no read", None: "unknown"}[r["read_source"]]
                scores.append(
                    rd + " · " + pct((r.get("edit") or {}).get("fraction", 0))
                )
                if obj == "pet":
                    scores.extend(
                        [f"{u}/{v}" for u, v in r["blind"]]
                        if r.get("blind")
                        else ["—", "—"]
                    )
            cells.append([a, ("G" if f == "gpt" else "O") + str(n), *scores])
    table(["Workflow", "Block", *objects, "G judge", "O judge"], cells)
    functions(groups, objects)
    chains(groups, objects)
    print(
        "### Slicing and force\n\nOnly 0.20 mm / 3 walls / 10% gyroid / no supports. Medians of the fastest returned plan per mode and stage (tie: fewer grams), time in minutes. Compare only matched objects: different counts imply different inputs. No delivered jobs or measured forces.\n"
    )
    production = []
    for a, g in groups.items():
        for obj in objects:
            parts = [r for r in g if r["obj"] == obj]
            valid = [r for r in parts if not r["plan"].get("ineligible")]
            sep = list(fastest(valid, "separate"))
            mix = list(fastest(valid, "by object"))
            production.append(
                [
                    a,
                    obj,
                    len(valid),
                    len(sep),
                    med(p["grams"] for p in sep),
                    med(p["seconds"] / 60 for p in sep),
                    len(mix),
                    med(p["grams"] for p in mix),
                    med(p["seconds"] / 60 for p in mix),
                    med(p["purge_g"] for p in mix),
                ]
            )
    table(
        [
            "Workflow",
            "Object",
            "Eligible",
            "Separate",
            "g",
            "min",
            "By object",
            "g",
            "min",
            "Purge g",
        ],
        production,
    )
    for key, field in (("1190 MPa", "flex"), ("260 MPa", "flex_at_260")):
        values = Counter(
            (r.get("checks", {}).get(field) if field == "flex" else r.get(field))
            for r in rows
            if r["obj"] == "gauge"
        )
        print(
            f"- {key}: {values[True]} force/strain passes, {values[False]} fails, {values[None]} unknown."
        )
    print(
        f"\n[Per-stage evidence](data/{name}.jsonl): check vectors, absolute volumes, force and strain, timing, individual blind scores, edits, replay and slice results including refused modes. [Measurement limits](hidden.md)."
    )


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf8", newline="\n")
    report(sys.argv[1])
