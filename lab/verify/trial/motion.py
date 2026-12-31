"""Trial: can MuJoCo judge a printed joint? A pin with 0.3 mm of play in an eye, free, and one with a stop at 7.7 degrees.
uv run --group trial python trial/motion.py"""
import sys
import time
from pathlib import Path

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parents[1] / "tests")]
import tempfile

import mujoco
import numpy as np
import parts

import motion

for stop in (False, True):
    with tempfile.TemporaryDirectory() as d:
        J = [{"id": "hinge", "parent": "cheek", "child": "arm", "type": "revolute", "origin": [0, 0, 0], "axis": [0, 1, 0], "limits": [-40, 40]}]
        v = parts.version(d, parts.hinge(stop=stop), joints=J)
        t = time.perf_counter()
        x = f"""<mujoco><compiler meshdir="{d}" balanceinertia="true"/><option gravity="0 0 0"/><asset><mesh name="c" file="cheek.stl" inertia="exact"/><mesh name="a" file="arm.stl" inertia="exact"/></asset>
<worldbody><body><geom type="mesh" mesh="c"/></body><body><joint type="hinge" axis="0 1 0"/><geom type="mesh" mesh="a"/></body></worldbody></mujoco>"""
        m = mujoco.MjModel.from_xml_string(x)
        s = mujoco.MjData(m)
        out = []
        for q in np.arange(-40, 41, 5):
            s.qpos[0] = np.radians(q)
            mujoco.mj_forward(m, s)
            out.append((int(q), round(min([c.dist for c in s.contact[: s.ncon]], default=0), 2)))
        print("stop" if stop else "free", f"MuJoCo {time.perf_counter() - t:.2f} s, deepest overlap in mm per angle:", out)
        t = time.perf_counter()
        r = parts.status(parts.run("motion", v), "motion.range")["detail"]["joints"][0]
        print("stop" if stop else "free", f"own check {time.perf_counter() - t:.2f} s, real range:", r["real"])
