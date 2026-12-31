# How far to trust the test bench

Each check first had to catch a part that was broken on purpose, and had to leave the good part alone. `tests/` repeats all of this.

## Error against known answers

| Case | Known answer | Bench | Error |
| --- | --- | --- | --- |
| Peg gap and press | 0.150 and 0.100 mm | 0.150 and 0.100 mm | under 0.02 mm |
| Overlap of two boxes | exact depth and volume | | 0.02 mm, 2% |
| Hinge that a block stops | 7.70° from geometry | 7.78° | 0.1° |
| Tipping load | balance by hand | | 2% |
| Loaded cantilever | beam formula | | 2%, thin wall with one element 3.2% |
| Plate with a hole | published stress concentration | | within 8% |
| Large stretch of rubber | exact neo-Hookean answer | | 1% |
| Snap arm | beam formula | | within 30% |
| Three pulls on one joint, one factorisation for all | the full equations, solved per pull | factors equal to 0.4%, contact force to 0.02% | under 1% |
| Shelf of the keyboard stand, 4 loads | `stiff.py`, separate voxel program | bend 0.075, 0.767, 0.085, 0.017 mm against 0.083, 0.768, 0.134, 0.020 | 0 to 37% |

## Error against printed plastic

| Print test | Measured | Bench | Verdict |
| --- | --- | --- | --- |
| Bending stiffness at 15% infill, PETG and PLA bars 84 × 10 × 4 mm (Stanciu 2025) | 858 and 1269 MPa | 1350 to 1739, 1968 to 2535 MPa | 🔴 1.6 to 2 times too stiff. The paper does not give its walls, so this covers thin and thick skins |
| Push 16 ABS snap hooks in (Manan and Zahid 2025) | 3.2 to 32 N | 0.5 to 1.1 times measured | 12 of 16 inside the stated range, hooks 3, 4, 7 and 8 are not. One undercut of 1.0 mm was fitted, because the paper does not give it |
| Pull the same 16 hooks out | 1.7 to 41 N | 0.5 to 2.8 times measured | Only good to rank designs |

Replay the hooks with [trial/hooks.py](trial/hooks.py). It holds the size and both measured forces of all 16. They were ABS and thin arms, so they say little about a TPU press.

So read a bend in millimetres as "up to twice this" for thin parts with little infill. No published test of our exact filaments was found, and nothing here was measured on Carl.

## Faults made on purpose

| Fault | Caught by | Good part stays clean |
| --- | --- | --- |
| Missing wall, inverted face, crossing surface, metres for millimetres | `mesh.closed`, `mesh.size` | yes |
| Wall of 0.3 mm | `mesh.wall` | 0.9 mm passes |
| Overlapping parts, tight pegs, two flat boards | `fit.overlap`, `fit.variation` | yes |
| Head on a seat, printed apart, with a peg that is too big | `fit.variation` or `fit.overlap`, marked at the peg | the flat seat and the lift-off are fine |
| Bore with a sharp edge at the first layer | advice for a 0.6 mm chamfer, still a pass | no advice with the chamfer |
| Peg with two heads | `fit.assembly` | yes |
| Blocked hinge, open eye, falling post | `motion.range`, `motion.release`, `motion.tip` | yes |
| Notch in a bar | `strength.load`: factor 5.27 becomes 2.05, at the notch | yes |
| Bar printed upright | `strength.load`: factor 5.27 becomes 2.07 | yes |
| Mesh too coarse | volume error is reported | yes |
| Thin neck in a bar | `strength.drop` ranks it first | plain bar is second |
| Pad of PETG on TPU, pulled up | lifts off, unless a bond is asked for | yes |

### Faults that got past the first version

An independent review and a first real design found these. The first version called them good, or broke. `tests/test_review_fit.py` and `tests/test_review_strength.py` repeat them. On the first version, commit `12645e9`, 55 of the 70 tests written until then fail. Two came later. The other 15 are mostly the good cases that must stay clean. Some of the 55 fail because the result has a new field, not because of the fault itself.

| Fault | Now caught by | Nearest other case |
| --- | --- | --- |
| Two bars that cross, a part inside another | `fit.overlap`, from the common solid | bars that pass each other |
| Declared gap far too wide, or parts of a mate that do not meet | `fit.variation` | a gap inside its range |
| Stop at 72 mm along a slide, small stop at a large radius | `motion.range` | the same without the stop |
| Load or support beside the part, unknown part, load on the held place | `unknown` with the reason and the nearest place | the same load on the part |
| Inches, repeated part id, zero axis, missing limits | `input`, `motion.range` | a clear assembly |
| Thin fin at any angle, parts that touch only on an edge | `mesh.wall`, `mesh.gap` | thicker fin, one-layer label lying flat |
| Slanted pull that is worse than a straight one | `strength.load` tries three directions per joint | |
| Two plugs of one part counted as one push | each piece goes in alone | |
| Ribs that press on purpose, called too tight | `strength.snap` judges force and strain | the same ribs in PETG, where no one declared a press, still fail |
| Ceiling of a groove, 78 mm long, that hangs in the air | `mesh.roof` | groove with a sloped roof |
| Part that hangs on a desk edge | `rest` supports in `motion.tip` | |

## Tools, tried on our own parts

| Job | Chosen | Why | Others |
| --- | --- | --- | --- |
| Distance and gap | Open3D | 0.150 of 0.150 mm in 11 ms, 30 ms on the axolotl head | fcl 4.7 and 31 ms but reads a press of 0.100 as 0.1075, libigl 97 and 151 ms, trimesh 242 and 1406 ms |
| Solids | manifold3d | overlap 13.1934 of 13.19 mm³ | too slow for distances, 2326 ms on the head |
| Tetrahedra | own lattice for massive parts, fTetWild for thin ones | fTetWild meshed all three test parts in 16 to 46 s | TetGen failed on 2 of 3 and gave slivers on the third, Gmsh failed on head and gills |
| Strength | own elements on SciPy and Pardiso | contact, layers and infill in one model, half a second per solve | no Windows wheel on PyPI for CalculiX, FEniCSx or SfePy |
| Motion | own sweep on the distances | MuJoCo 3 in 0.02 s reads the pin in its eye as a constant 6 mm overlap, because it closes every mesh to its convex hull. Our sweep finds the stop at 7.78° in 0.5 s | no Windows wheel for PyBullet, Drake or Coal, and `pychrono` on PyPI is another project |

scikit-fem was not tried.

## Results on real designs

**Keyboard stand `simple-25`**, printed. The bench agrees with the report that it holds, does not wobble and its pegs fit.

- Quick set in 59 s, full set in 584 s (first version: 90 and 559 s). Weakest is the shelf: factor 3.7 to 8.0 for a 10 N click, bend 0.80 mm, or up to twice that because of the infill error above. This is the same answer as in the first version.
- 30 N on the palm edge: factor 9.4 to 20. 20 N sideways on the highest rear corner: 3.6 to 7.6. Both from the full set. It tips at 4.4 times the declared loads.
- 🧪 In the first version the palm and side loads of `assume/defy-stand.json` lay 10 and 18 mm beside the part, and the bench moved them without a word. Both now lie on the surface, so these two factors replace the old 12 to 26 and 4.2 to 9.1.
- Pegs have the designed 0.15 mm. The chance of a tight board is 7%, so a good print is the likely one.
- The loads are assumed. Without `--assume assume/defy-stand.json` the strength is never a pass.

**Axolotl `poppy-g`**, quick set in 134 s, full set in 452 s (first version: 114 and 376 s, with a third of the pulls).

- Joints turn 22.1 to 23.3° to each side, the design says 22.5 to 24.5. They need 0.49 to 0.97 mm of press to come apart. All poses are free.
- 🔴 A 30 N pull on joint 1 may split the head across its layers: factor 0.71, 1.19 or 1.53 for weak, middle and strong layers, when the pull slants 45° along the joint axis. The layers slide over each other there. The straight pull of the first version gave 1.75, 2.92 and 3.76 on the same joint, so it missed the worst direction. The review found 0.81, 1.35 and 1.73 for a horizontal pull.
- 🔴 In the full set all seven joints have a lowest factor of 0.72 to 0.92 and a middle one of 1.2 to 1.5. So with weak layers any joint may split under a slanted 30 N pull. The 30 N is assumed. The quick set said 1.7 for joint 3 and the finer mesh 0.92, so only the full set gives the number.
- One paw needs about 63 N at middle friction, with a range of 15 to 164 N over all four. The first version said 76 N per piece, from both paws pushed at once. A thumb gives about 60 N, so it is a risk and not a verdict.
- The veins slide in with under 1 N per piece. The first version said 3 N for both.
- The gills need about 8 to 9 N, with a range of 2 to 24 N. The first version said 1.5 N. That number depended on which mesh nodes it had picked at random: other picks gave 31 to 57 N. The nodes now come from the places that really touch.
- The head has 2 to 3 mm² of wall thinner than one line.
- One print setting was assumed: 10% infill, see `assume/poppy-g.json`.

**Axolotl `face-e`**, a known fault in a real design. The bench finds the hand overlap of 10.8 mm³ in both bodies, 0.94 mm deep, and says that the hands cannot go in without 0.75 mm of press.

**Seedling `pip/seedling`**, reported as a false alarm, and it was one: a flat seat counted as a tight gap, and a joint printed apart counted as printed in place. Both are repaired. Its fit now passes with the advice for a chamfer, `pip/lead-in` passes without it, and the same head on a peg with 0.05 mm of play fails with 80%. With a chamfer on its first layer the tight peg still jams in 30% of prints, so the bench tells the peg and the edge apart.

**Cable saddle `edge-cable-saddle`**, the first real part of a fresh agent.

- `/f`: its soft ribs with 0.075 mm of overlap count as a press of about 24 N, with a range of 6 to 186 N, and no longer as a peg that is 97% too tight. A factor of 31 passes. Its declared supports hold it from both sides, so tipping does not apply. Declare them with `rest` to test how it leans on the desk.
- `/c`: the roof of the dovetail groove hangs 1.6 mm in the air over a length of 78 mm. The first version saw nothing.
- `/a`: its mates declare a press of 0.10 mm, but four bumps go 0.28 mm deep. The first version stopped here with an error.


## Limits

- Layers and infill are averaged. Real infill walls, seams and bad layers are not in the model.
- Stress at a sharp inner corner has no end. `sharp_corner: true` marks it. At the axolotl joints a finer mesh changed the stress by up to 49%.
- TPU for AMS has one published sheet, 1190 MPa, and it is probably 2 to 4 times too high. eSUN gives no tensile modulus for PETG+HS, only two bending values.
- A bond between PETG and TPU counts as zero. The full set also shows the answer for a perfect bond, so you see how much depends on it.
- The spread of the first layer, 0 to 0.2 mm, is an assumption. Without `print_up`, Z is taken as up.
- A joint without `print_in_place: false` counts as printed in place.
- A finer mesh can halve a factor at a joint, and it raised the one of Pip's head from 1.2 to 2.3. Contact on a small peg is the least certain place.
- The force of a press falls by about 10 to 20% when fewer mesh nodes carry it. The quick set uses 400 per part, the full set 900. That is small next to the range from friction.
- A press moves along a straight line. A part that turns on its way in may need less.
- `mesh.roof` accepts a wall that leans up to 66° and knows no bridge settings of the slicer. Read the slicer preview too.
- A drop is only an order of parts, never a pass.

## Only a print can tell

- How well PETG and TPU stick, and how that ages
- Real layer strength on Carl with this spool, dryness and temperature
- Snap force within less than a factor of two, and wear after many cycles
- Creep of a loaded shelf, warping, stringing, seams that rub
- How a grip feels
