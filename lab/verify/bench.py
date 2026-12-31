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
    names = o.only.split(",") if o.only else ["mesh", "fit", "motion", "strength"]
    for n in names:
        t = time.perf_counter()
        try:
            __import__(n).run(v, rep, o.full)
        except Exception as e:
            # A check that breaks is unknown. It never counts as a pass.
            rep.check(f"{n}.error", "unknown", method="The check stopped.", limits=f"{type(e).__name__}: {e}", trace=traceback.format_exc()[-1500:])
        rep.timing[n] = round(time.perf_counter() - t, 1)
    out = common.save(rep, o.out or common.HERE.parent.parent / ".local" / "verify" / o.version.replace("/", "_").replace(":", "")[-60:])
    r = rep.result()
    print(json.dumps({**{k: r[k] for k in ("format", "version", "set", "status", "seconds", "timing", "problems", "assumptions")}, "checks": [{k: c[k] for k in ("name", "status", "value", "limit_value", "unit")} for c in r["checks"]], "files": [str(out / "verify.json"), str(out / "verify-overlay.json")]}, indent=1))


if __name__ == "__main__":
    main()
