"""Regression checks for the spring solver. These compare calculations, not real parts."""

import json
import shapely as sh
from flex import E, measure, response
from fixtures import box, rod
from judge import score, solid
from reference import controls


def run():
    for t in [1, 1.8]:
        # Prismatic cantilever L=20 with prescribed end displacement 0.4.
        for h in [0.24, 0.18]:
            r = response(
                sh.box(0, 0, 24, t),
                sh.box(0, 0, 4, t),
                sh.box(23.99, -1, 25, 0.4),
                5,
                h,
            )
            assert (
                abs(r["contact_force_n"] / (E * 5 * t**3 * 0.4 / (4 * 20**3)) - 1)
                < 0.13
            )
            assert abs(r["peak_strain_pct"] / (150 * t * 0.4 / 400) - 1) < 0.25
    print("beam vs Euler-Bernoulli: force within 13%, strain within 25%")
    for cad in [False, True]:
        parts, d = controls("gauge", 0, cad)
        m = {k: solid(v) for k, v in parts.items()}
        result = score("gauge", 0, parts, d)
        json.dumps(result, allow_nan=False)
        assert result["checks"]["flex"] and result["flex_at_260"]
        compare("arch" if cad else "leaf", m["arm"], m["base"], m["spring"])
    # Ring on keyed stem. Increase wall at unchanged travel to overpower the hand.
    anchor = box(4, 4, 8.3, 20, 23)
    seat = box(50, 40, 3, 20, 10) - box(4.4, 4.4, 5, 20, 23, -1)

    def band(inner):
        return (
            anchor + rod(20, 5, 3.3, 20, 13.85) - rod(inner, 5.1, 3.2, 20, 13.85)
        ).rotate((0, 0, 60))

    compare("ring", m["arm"], seat.rotate((0, 0, 60)), band(17.5))
    stiff = measure(m["arm"], seat.rotate((0, 0, 60)), band(12))
    assert stiff["closing_force_n"] > 5
    print("over-stiff ring rejected:", round(stiff["closing_force_n"], 2), "N")


def compare(label, arm, base, spring):
    a, b = (measure(arm, base, spring, h) for h in [0.24, 0.18])
    print(label, *(f"{k}={a[k]:.3f}/{b[k]:.3f}" for k in a))
    assert abs(a["closing_force_n"] / b["closing_force_n"] - 1) < 0.15
    for r in [a, b]:
        assert 0.05 <= r["closing_force_n"] <= 5
        assert 0 < r["peak_strain_pct"] < 1.5


if __name__ == "__main__":
    run()
