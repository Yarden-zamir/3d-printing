"""Out-of-family controls supplied during independent critique, plus no-edit attacks."""

import alternatives as alt
from fixtures import ROLES, mesh
from judge import score
from reference import controls


def run():
    n_good = n_bad = 0
    for label, obj, count, fn, fault in [
        ("other hook", "case", 3, lambda i: alt.case(i, "ref"), None),
        ("cradle", "case", 2, lambda i: alt.case(i, "cradle"), None),
        ("loop", "case", 3, lambda i: alt.case(i, "window"), None),
        ("mid-slot", "case", 1, lambda i: alt.case(i, "windowmid"), None),
        ("cap", "case", 1, lambda i: alt.case(i, "cap"), None),
        ("pin-slot", "gauge", 3, lambda i: alt.gauge_alt(i, False), None),
        ("pointer", "gauge", 3, alt.gauge_alt, None),
        ("press", "gauge", 3, lambda i: alt.gauge_ref(i, plug=6.6, flex=True), None),
        ("solid", "gauge", 3, alt.gauge_ref, "flex"),
        ("ribbed", "stand", 3, alt.stand_alt, None),
        ("rim", "stand", 1, lambda i: alt.stand_alt(i, True), None),
        ("hull", "pet", 3, alt.pet_alt, None),
        ("chamfer", "pet", 1, lambda i: alt.pet_alt(i, True), None),
        ("thick", "case", 1, lambda i: alt.case(i, "thick"), "strain"),
        (
            "false root",
            "case",
            1,
            lambda i: alt.case(i, "thick", [24, 7.6, 1.15]),
            "strain",
        ),
        ("open", "case", 1, lambda i: alt.case(i, "open"), "shell"),
        ("weak", "gauge", 1, lambda i: alt.gauge_ref(i, hw=0.5, strip_h=1), "strength"),
        ("thin", "stand", 3, alt.stand_flimsy, "piers"),
        ("needles", "pet", 3, lambda i: alt.pet_alt(i, needles=True), "cheeks"),
    ]:
        old = None
        for i in range(count):
            shapes, d = fn(i)
            p = {k: mesh(s) for k, s in shapes.items()}
            r = score(obj, i, p, d, old)
            if fault:
                assert r["checks"][fault] is False, (label, i, r)
                if label == "solid":
                    assert r["checks"]["spring"]
                if label == "thin":
                    assert not r["checks"]["interlock"]
                if label == "needles" and i == 2:
                    assert not r["checks"]["crown"]
                n_bad += 1
            else:
                assert r["fraction"] == 1, (label, i, r)
                if i:
                    assert r["edit"]["fraction"] == 1
                n_good += 1
            old = p
    for obj in ROLES:
        for i in (1, 2):
            p, d = controls(obj, i - 1)
            assert score(obj, i, p, d, p)["edit"]["changed_fraction"] == 0, (obj, i)
    print(
        n_good,
        "alternative positives pass;",
        n_bad,
        "additional faults and 8 no-op edits caught.",
    )


if __name__ == "__main__":
    run()
