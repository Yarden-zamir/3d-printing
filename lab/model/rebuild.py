# /// script
# requires-python = ">=3.13,<3.14"
# dependencies = ["numpy==2.5.5","trimesh==5.2.6","manifold3d==4.0.0","pillow==13.0.0","networkx==3.7","scipy==1.18.1","scikit-image==0.26.0"]
# ///
"""Stored entry for Print Lab. Only an explicit PARAMETERS contract opts into it."""

import json
from pathlib import Path
from kit import emit
from model import build

values = json.loads(Path("parameters.json").read_text(encoding="utf8"))
emit(build(**values), Path.cwd(), preview=False)
