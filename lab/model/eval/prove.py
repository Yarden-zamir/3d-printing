"""Run under the shared slot wrapper and locked --extra cad. No network or printer."""

import copy

from fixtures import ROLES, box, mesh, rod
from judge import score
from reference import controls


def prove():
    negatives = 0
    saved = {}
    for cad in (False, True):
        for obj in ROLES:
            old = None
            for stage in range(3):
                p, d = controls(obj, stage, cad)
                r = score(obj, stage, p, d, old)
                assert r["fraction"] == 1, (cad, obj, stage, r)
                if not cad:
                    saved[obj, stage] = (p, d)
                old = p
            print(obj, "B-rep" if cad else "mesh", "3/3", flush=True)

    def reject(obj, check, fault="", mutate=None):
        nonlocal negatives
        p, d = controls(obj, 2, fault=fault) if fault else copy.deepcopy(saved[obj, 2])
        if mutate:
            mutate(p, d)
        r = score(obj, 2, p, d, saved[obj, 1][0])
        assert r["checks"][check] is False, (obj, check, fault, r)
        negatives += 1

    corrupt = {
        "case": dict(
            unlatched="retention", port="access", jam="release", float="cushion"
        ),
        "gauge": dict(bore="shaft", reverse="stop", blocked="sweep", idle="spring"),
        "stand": dict(heavy="mass", tip="tipping", loose="interlock", tunnel="passage"),
        "pet": dict(flat="cheeks", crest="crown", tail="turn", roof="socket"),
    }
    for obj, variants in corrupt.items():
        for fault, check in variants.items():
            reject(obj, check, fault)
    reject("case", "export", mutate=lambda p, d: p.pop("lid"))
    reject(
        "case",
        "closed",
        mutate=lambda p, d: p["lid"].update_faces(range(len(p["lid"].faces) - 1)),
    )
    reject("stand", "closed", mutate=lambda p, d: p["pad"].invert())
    reject(
        "gauge",
        "declaration",
        mutate=lambda p, d: d["parts"]["arm"].update(material="TPU"),
    )
    reject("case", "strain", mutate=lambda p, d: d.update(release=[17, 7.6, 2]))
    reject(
        "stand", "history", mutate=lambda p, d: p["pad"].apply_translation([0.25, 0, 0])
    )
    reject(
        "stand",
        "contacts",
        mutate=lambda p, d: p["pad"].apply_translation([0, 0, -0.4]),
    )
    reject(
        "stand", "envelope", mutate=lambda p, d: p["pad"].apply_translation([0, 0, 5])
    )
    reject(
        "stand",
        "stiffness",
        mutate=lambda p, d: p.update(deck=mesh(box(84, 43, 1, z=29))),
    )
    reject(
        "stand", "span", mutate=lambda p, d: p.update(west=mesh(box(50, 48, 29, -25)))
    )
    reject(
        "gauge",
        "reach",
        mutate=lambda p, d: p.update(dial=mesh(rod(16, 4.8, 8.8) - rod(7.6, 16))),
    )
    reject(
        "case",
        "restraint",
        mutate=lambda p, d: p.update(bumper=mesh(box(16, 10, 2, z=3))),
    )
    reject("pet", "fit", mutate=lambda p, d: p.update(head=mesh(rod(24, 25, 3))))
    reject(
        "pet",
        "silhouette",
        mutate=lambda p, d: p.update(head=mesh(rod(23, 12, 3) - rod(9.6, 11))),
    )
    reject(
        "pet",
        "margin",
        mutate=lambda p, d: p.update(head=mesh(rod(11, 24, 3) - rod(9.6, 10.5))),
    )
    reject(
        "gauge",
        "capture",
        mutate=lambda p, d: p.update(arm=mesh(rod(20, 4, 3.5) - rod(14, 8))),
    )
    reject(
        "stand", "support", mutate=lambda p, d: p.update(pad=mesh(box(20, 10, 2, z=34)))
    )
    print(negatives, "negative controls rejected")


if __name__ == "__main__":
    prove()
