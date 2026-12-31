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

### Faults that got past the second version

A second independent review found these. `tests/test_review_two.py` repeats them. On commit `23a27d2`, the end of the first repair, 35 of its first 44 tests fail and 9 pass. Those 9 are good cases that must stay clean. Some of the 35 fail because the result has a new field.

| Fault | Now | Nearest other case |
| --- | --- | --- |
| Support for load "1" also held the second load of the list, factor 2.7 in place of 0.36 | a support goes by the id of its load only | the support does hold load "1" |
| Two loads with the same words became one row, and 180 N was lost | every declared load has its own row, worst first | two small loads pass, in two rows |
| Two joints with one id: only the last was tested | a repeated id or mate stops the run, in one place for all kinds | the same two joints with their own ids are both tested |
| Block that only the load keeps on its support | balance without the load, with it, and up to 1.5 times it | support under the centre of mass |
| Two parts at the same place, 960 mm³ in common, depth 0 | a volume that the skin depth does not explain counts with its thickness | faces that touch, a press of 0.10 mm still reads 0.10 |
| Pin with 0.5 mm of play across a slot and 3 mm along it | play per side in each direction with a stop on both sides | the same slot as the way of a slide, a square pin turned by 45° |
| Tab of 10 mm at the side of a good bridge | every place of a roof is judged, not only its middle | a tab of 1 mm |
| Stop that is 0.14 mm early at a radius of 205 mm | the end of a range has a tolerance of 0.03 mm, at most 0.05° | a stop that is just touched |
| Load on a device that floats 2.9 mm above the part | refused, with the nearest part and its distance | the device lies on it, or on a pad |
| Strength without `print_up` | never a pass | the same part with it |
| Part that stands on one edge crashed the strength check | `unknown`: declare supports | |
| Part that bends below the table | the table carries it from there | a small push that stays above |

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

**Keyboard stand `simple-25`**, printed and in daily use. The bench agrees with the report that it holds, does not wobble and its pegs fit.

🧪 Two inputs were wrong until 31 December 2026. All parts counted as printed with Z of the desk pose up, and the click pushed at a slant, so only 6 of its 10 N met the glass. `assume/defy-stand.json` now has the direction of every part, fitted from the plate files that were printed: shape and stored part agree to less than 0.01 mm³. The shelf stood on its end, `[-0.893, -0.157, 0.423]`. The stands and the right board lay upside down.

| Load, full set | Before | Now, low / middle / high | Weakest place |
| --- | --- | --- | --- |
| 10 N click in the middle of the glass, square to it | 3.7 / 6.2 / 8.0, bends 0.80 mm | 2.9 / 4.8 / 6.2, bends 1.25 mm | shelf, layers pull apart |
| 10 N click on the far inner corner | not tested | 17 / 27 / 28, bends 0.25 mm | shelf |
| 30 N on the palm edge | 9.4 / 15.6 / 20.1 | 5.5 / 9.1 / 11.7 | right stand, layers slide |
| 20 N sideways on the highest rear corner | 3.6 / 5.9 / 7.6 | 3.6 / 6.0 / 7.7 | right board |

- The mesh of the shelf moves the click by about 12% to each side. Five of our meshes, from 4.5 to 9.5 mm, gave a low factor of 2.5 to 2.9 and 1.1 to 1.3 mm of bend. The review got 2.3 with its own. So take 2.3 as the low end. It is still above the limit of 2.
- It tips at 3.1 times the click on the corner and at 4.4 times the side push. A hard click can bend the shelf by up to 2.5 mm, because of the infill error above.
- Studs have the designed 0.15 mm. Their chance to be tight is now up to 35%, because the true direction puts a sharp edge on the plate. In the real print they fit.
- **What the stored version covers:** the desk pose with a separate monitor, keyboard and trackpad. It has no loads, no `print_up` and no laptop in it. Without the `--assume` file the strength is never a pass. Loads that last for months are not covered: creep needs a print.

**The same stand with a laptop between the halves**, as the sources draw it for the coffee shop. It is a private assembly made by `assume/stand_laptop.py` from the same printed parts, 438 mm apart in place of 330. The laptop weighs 2.14 kg, the number in `extras.py`. The leaning hand of 100 N is assumed. Each load stands on one spot in the middle of the free span of the right board, the worst place.

| Load, full set | Low / middle / high | What happens |
| --- | --- | --- |
| Laptop at rest, 21 N | 2.2 / 3.7 / 4.8 | the board bends 2.1 mm. It holds, but it has only 2 mm of air under it and may touch the desk |
| Laptop and 100 N of a hand, middle of the board | 1.3 / 2.1 / 2.7 | the board lies on the desk, which carries 76 N |
| Laptop and 100 N of a hand, front edge | 1.2 / 2.0 / 2.6 | the board lies on the desk, which carries 81 N |

- So a hand does not break it by these numbers, but with weak layers little is left. Do not lean on the laptop when the boards bridge a gap between two tables: then nothing carries them.
- Not known: the rubber between laptop and boards. The sources leave 2 mm for it and do not draw it, and the left board is 5 mm lower for most of its length. So nobody can say yet on which spots the laptop rests, or if it rocks. By hand: its front edge reaches 42 mm past the boards, so about 40 N on that edge lifts the back.
- The laptop riser is not tested. It was never on the printed plates.

**Axolotl `poppy-g`**, quick set in 134 s, full set in 452 s (first version: 114 and 376 s, with a third of the pulls).

- Joints turn 22.1 to 23.3° to each side, the design says 22.5 to 24.5. They need 0.49 to 0.97 mm of press to come apart. All poses are free.
- 🔴 A 30 N pull on joint 1 may split the head across its layers: factor 0.71, 1.19 or 1.53 for weak, middle and strong layers, when the pull slants 45° along the joint axis. The layers slide over each other there. The straight pull of the first version gave 1.75, 2.92 and 3.76 on the same joint, so it missed the worst direction. The review found 0.81, 1.35 and 1.73 for a horizontal pull.
- 🔴 In the full set all seven joints have a lowest factor of 0.72 to 0.92 and a middle one of 1.2 to 1.5. So with weak layers any joint may split under a slanted 30 N pull. The 30 N is assumed. The quick set said 1.7 for joint 3 and the finer mesh 0.92, so only the full set gives the number.
- One paw needs about 63 N at middle friction, with a range of 15 to 164 N over all four. The first version said 76 N per piece, from both paws pushed at once. A thumb gives about 60 N, so it is a risk and not a verdict.
- The veins slide in with under 1 N per piece. The first version said 3 N for both.
- The gills need about 8 to 9 N, with a range of 2 to 24 N. The first version said 1.5 N. That number depended on which mesh nodes it had picked at random: other picks gave 31 to 57 N. The nodes now come from the places that really touch.
- The head has 2 to 3 mm² of wall thinner than one line.
- One print setting was assumed: 10% infill, see `assume/poppy-g.json`. The body shells have no `print_up` there, so a pass is not possible for them.
- 🔴 **Known miss, the first measurement from use.** Yarden finds the four paws "a little too loose": they turn on their pegs and come off. The bench had said 57 to 65 N to push one on, with a range of 15 to 164 N, and nothing about looseness. Face, gills and black lines went in and hold.
  - Supported by the drawn shapes: once a paw is over its ridge nothing presses on it. It has 0.14 mm of space all round and 0.40 mm up and down to each side, and it turns freely by about 3°. A turn of 6 to 8° presses no more than the way in did. The key is a round bulb of 5.9 mm with a stem of 3.2 mm in a soft TPU hole. The bench treated a snap as fine once it was past its ridge.
  - Likely, not measured: the stiffness of this TPU is probably 2 to 4 times too high in the one published sheet, so the true forces are lower. The printed hole and peg may differ from the drawing by as much as the ridge presses. Nobody measured them.
  - Unlikely: creep. In its place the paw is not under load. Only the ridge stretched it once.
  - `fit.seat` now reports the free play and turn, and says `unknown`. One case is no reason to change the model, so no number was tuned. What resolves it: the diameter of a paw's hole and of its peg, and the pull that takes a paw off.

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
- The spread of the first layer, 0 to 0.2 mm, is an assumption. Without `print_up`, Z is taken as up, and then the strength cannot pass.
- `fit.seat` cannot say if a hand finds a part loose or pulls it off.
- The table is flat, hard and without friction where a part bends down to it.
- Side play is tested along faces that look at each other and along the model axes. A long slanted slot with a stop only at its far ends, more than 40 mm away, counts as free.
- A device passes its load to the nearest printed part that it touches, at one place. Real devices spread it.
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
