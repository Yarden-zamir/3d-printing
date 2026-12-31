# Library · calculated, not printed

All gaps in [parts.py](parts.py) are radial or per side; all dimensions mm. Positives add material; pockets/holes are negatives. Translate cutters into assembled coordinates before subtraction. The checks below are geometry regressions, **not** printer clearances or a rating for any plastic. There is no printed, measured or fatigue evidence here.

With `LAB_HOME` explicitly set to the intended private store, `node lab/model/library.mjs` checks the nominal geometry and adds missing [hole](examples/holes.py), [snap](examples/clip.py), [bearing](examples/bearing.py) and [ball](examples/ball.py) cards. It skips existing designs. Only the defaults have these checks; edited versions need fresh evidence. These are assembled sections, not plate layouts.

| Function | Default design and measured geometry | Negative control / physical unknown |
|---|---|---|
| screw_hole(5) | M3 clearance Ø3.4, Ø6.5 × 2 flat seat. Ray diameters 3.4 and 6.5. | Ø3 fits, Ø3.6 collides. Check actual head height/drive and bore shrinkage. |
| insert_pocket(9,4.2,5) | Example only: supplier pilot Ø4.2, length 5, depth 5.5 with 0.4 entry. | Ø4 × 6 bottoms out. Select manufacturer's hole, boss wall, iron temperature and test torque/pull-out. |
| snap_clip() + snap_pocket() | Nominal resting gap 0.30. Positive latch at 1 mm lift, clears with 0.8 lateral displacement through 16 lift samples. | Locked lift collides. Whole-clip displacement isn't a bending solution; check root strain, layer orientation, whitening and cycles. |
| journal() | Ø6 shaft, 0.3 radial and axial gaps. Min mesh gap 0.2984 across 73 poses. | 0.5 shaft shift collides. Account for elephant foot, layer steps and actual radial/axial play. Add retainers. |
| ball_joint() | R5 ball, 0.3 gap, 2 wall, ±20° design. Min mesh gap 0.2925 across 54 poses. Split cup for assembly. | 40° neck collision and 2 mm pull-out obstruction. Secure the cup halves; test wear and torque. |
| soft_rivet() | Ø5 stem through Ø5.4 on a 3 panel. At 1 mm lift the lip intersects by 5.533 mm³. | An oversized Ø7 seat loses retention. Rigid interference proves neither TPU insertability nor holding force. Test separately printed coupons first. |

Reproduce: `node lab/slots.mjs uv run --project lab/model --locked lab/model/tests/geometry.py`. Also exercises field clipping and rejected parameter combinations. The same tests after changing parameters are not a substitute for rechecking the assembled part. Never infer fusion, screw strength, creep resistance or repeated flex life from clean meshes.
