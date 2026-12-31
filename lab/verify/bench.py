"""The virtual test bench. Run it through `node lab/verify/run.mjs <version>`."""

import argparse
import json
import time
import traceback
from pathlib import Path

import common  # first: it limits the threads


def main():
    a = argparse.ArgumentParser(description="Test a stored version, or an assembly.json with its mesh files next to it.")
    a.add_argument("version")
    a.add_argument("--full", action="store_true", help="finer and slower")
    a.add_argument("--only", help="mesh,fit,motion,strength")
    a.add_argument("--assume", help="a JSON file with mates, loads, supports or part fields to add for this run")
    a.add_argument("--out", help="folder for verify.json and verify-overlay.json")
    o = a.parse_args()
    v = common.load(o.version, o.assume)
    rep = common.Report(v, "full" if o.full else "quick")
    if o.assume:
        rep.assume(f"Extra input for this run, not from the version: {json.dumps({k: x for k, x in json.loads(Path(o.assume).read_text(encoding='utf8')).items()})[:1500]}")
    for k, p in v.parts.items():
        if p.material is None:
            rep.assume(f"{k}: material '{p.material_name}' is not known here. Strength is not tested.")
        elif p.material.warning:
            rep.assume(f"{p.material_name}: {p.material.warning}")
    if any(not p.up_known for p in v.printed.values()):
        rep.assume("print_up is not given for: " + ", ".join(k for k, p in v.printed.items() if not p.up_known) + ". Z of the stored position is used as the print direction.")
    for part, what, change in v.stop:
        rep.problem(100, "input", part, what, change)
    for name, what, change in v.faults:
        rep.problem(99, "input", name, what, change)
    rep.check("input", "fail" if v.stop or v.faults else "pass", len(v.stop) + len(v.faults), 0, "faults", "Units, part ids, references, joints, loads, supports and mates of the assembly." + (" No other check ran, because the parts cannot be read in one clear way." if v.stop else ""))
    rep.talk = True
    rep.say(forecast(v, o.version, rep.kind, o.only))
    names = [] if v.stop else o.only.split(",") if o.only else ["mesh", "fit", "motion", "strength"]
    for n in names:
        t = time.perf_counter()
        rep.say(n)
        try:
            __import__(n).run(v, rep, o.full)
        except Exception as e:
            # A check that breaks is unknown. It never counts as a pass.
            rep.check(f"{n}.error", "unknown", method="The check stopped.", limits=f"{type(e).__name__}: {e}", reason="stopped", trace=traceback.format_exc()[-1500:])
        rep.timing[n] = round(time.perf_counter() - t, 1)
    for f in sorted((common.HERE / "assume").glob("*.json")):
        if not o.assume and v.id in json.loads(f.read_text(encoding="utf8")).get("_for", []):
            rep.assume(f"The loads and mates known for this version were not used. Add: --assume lab/verify/assume/{f.name}")
    out = common.save(rep, o.out or common.HERE.parent.parent / ".local" / "verify" / o.version.replace("/", "_").replace(":", "")[-60:])
    r = rep.result()
    if names and not o.only:
        TIMES.parent.mkdir(parents=True, exist_ok=True)
        TIMES.write_text(json.dumps({**seen(), f"{o.version} {rep.kind}": r["seconds"]}), encoding="utf8")
    print(json.dumps({**{k: r[k] for k in ("format", "version", "set", "status", "seconds", "timing", "problems")}, "more_problems": len(r["more_problems"]), **brief(r, [x["id"] for x in v.assembly.get("loads", [])]), "assumptions": r["assumptions"], "files": [str(out / "verify.json"), str(out / "verify-overlay.json")]}, indent=1))
    return 1 if r["status"] == "fail" else 0


TIMES = common.HERE.parent.parent / ".local" / "verify" / "times.json"


def seen():
    try:
        return json.loads(TIMES.read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {}


def forecast(v, name, kind, only):
    if only:
        return f"{kind} set, only {only}"
    last = seen().get(f"{name} {kind}")
    if last:
        return f"{kind} set: the last run of this version took {last:.0f} s"
    given = len(v.assembly.get("loads", []))
    joints = sum(j.get("type") in ("revolute", "prismatic", "ball") and j.get("print_in_place") is not False for j in v.assembly.get("joints", [])) or 1
    n, loads = len(v.printed), given or 3 * (joints if kind == "full" else min(3, joints))
    guess = 10 + 3 * n + 8 * loads if kind == "quick" else 60 + 15 * n + (130 * given or 40 * joints)
    return f"{kind} set: about {guess:.0f} s, a rough guess from {n} printed parts and {loads} loads. Thin parts take longer the first time"


def told(x):
    """One load: what came out, where the push really acts, which way up each part was taken, and how far to trust the number."""
    row = {k: x[k] for k in ("id", "load", "status", "reason", "why", "note", "force_n", "part", "factor_low_mid_high", "kind", "bend_mm", "on_table_n", "at") if k in x}
    if "acts_on" in x:
        p = x["acts_on"]
        row["acts_on"] = {"middle": [round(c, 1) for c in p["middle"]], "radius_mm": round(p["radius_mm"], 1), "area_mm2": round(p["area_mm2"])}
        row["print_up"] = {k: [round(c, 3) for c in u["up"]] if u["declared"] else "not declared, Z assumed" for k, u in x["print_up"].items()}
        corner = x["mesh"].get("sharp_corner")
        row["sharp_corner"] = "not tested, use --full" if corner is None else corner
        row["contact_settled"] = x["contact_settled"]
    return row


def brief(r, declared=()):
    """The checks for a reader without the file: every load and snap with its own result, and what was not tested and why."""
    rows, loads, snaps, gone = [], [], [], []
    for c in r["checks"]:
        d = c["detail"]
        rows.append({k: x for k, x in {**{k: c[k] for k in ("name", "status", "value", "limit_value", "unit")}, "reason": d.get("reason"), "why": c["limitations"] if c["name"].endswith(".error") else c["method"] if c["status"] == "unknown" else None}.items() if x is not None})
        gone += [f"{c['name']}: {x if isinstance(x, str) else ', '.join(str(y) for y in x.values())}" for x in d.get("not_tested", [])]
        if c["name"] == "strength.load":
            loads = [told(x) for x in d.get("loads", [])]
        if c["name"] == "strength.snap":
            snaps = [{**{k: x[k] for k in ("a", "b", "piece", "note") if k in x}, **{w: [round(x[w][q], 1) if q in x[w] else None for q in ("low", "nominal", "high")] for w in ("push_in", "pull_out") if w in x}} for x in d.get("snaps", [])]
    ran = any(c["name"].startswith("strength") for c in r["checks"])
    lost = [k for k in declared if k not in {x["id"] for x in loads}] if ran else []
    return {"checks": rows, "loads": loads, "loads_without_a_result": lost, "snap_force_n_low_mid_high": snaps, "not_tested": gone}


if __name__ == "__main__":
    try:
        code = main()
    except Exception:
        traceback.print_exc()
        code = 2
    raise SystemExit(code)
