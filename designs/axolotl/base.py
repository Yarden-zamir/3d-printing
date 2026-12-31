"""Rebuild E and the shared linked body, without copying any generated parts."""

import json
from concurrent.futures import ProcessPoolExecutor

import model as m
import variants as v

if __name__ == "__main__":
    h = 0.18
    with ProcessPoolExecutor(2) as pool:
        for r in pool.map(m.build, [(n, h) for n in ("body-2", "tail-1", "tail-2", "tail-3", "paddle")]):
            print(r)
        for r in pool.map(
            v.build,
            [("E", n, h) for n in ("head", "eyes", "gills", "cores")]
            + [("", n, h) for n in ("arms-1", "arms-3", "hands-1", "hands-3")],
        ):
            print(r)
    (m.O / "layout.json").write_text(json.dumps({"jx": list(m.JX), "turn": [j.turn for j in m.JOINTS]}))
