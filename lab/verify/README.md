# Test bench

It tests a model for shape, fit, motion and strength before plastic is spent. [PROOF.md](PROOF.md) shows how far each answer can be trusted.

```sh
node lab/verify/run.mjs axolotl/poppy-g                     # quick set of a stored version
node lab/verify/run.mjs axolotl/poppy-g --full              # finer, also other directions, infill, bond, drops
node lab/verify/run.mjs path/assembly.json --only fit       # mesh files next to the JSON, nothing goes to the store
node lab/verify/run.mjs defy-stand/simple-25 --assume lab/verify/assume/defy-stand.json
```

It prints its progress and a time forecast to stderr, and the result as JSON to stdout. Exit code: 0 no check failed (read `status`, it can still be `warn` or `unknown`), 1 a check failed, 2 the bench itself could not run.

The command takes one of the four heavy slots itself. Do not wrap it in `slots.mjs`. It keeps to four processors at low priority and ends its child processes when it ends. It needs Node and uv, nothing else. It never touches a printer.

The bench judges the finished part, not the print. If a tall part or its supports may sway or tip while printing, slice it and read `node lab/twin/cli.mjs advise <slice>`, with the warnings of topple ([lab/twin](../twin/README.md)).

## What you declare

The bench tests what the version declares. Everything it had to assume is listed in the result under `assumptions`, and a check without its input is `unknown`, never a pass. The `input` check comes first: units other than mm, a joint with a zero axis or a name that does not exist is a `fail` that says what to correct.

Results are kept under names, so each name may stand for one thing only. A repeated id of a part, joint, load or support, and a second mate for the same two parts, stop the run. An item without an id is named by its place, like `load 2`. A support names its load by that id and never by a number in the list.

Without `loads` the bench tries its own: 30 N on each joint, straight and at 45° to both sides along the axis, because a slanted pull is often the worst one. Without joints it is 20 N down and 10 N sideways on the highest point. These can fail or warn, but they never pass, because nobody asked for them.

| Field of `assembly` | Extra field | Meaning |
| --- | --- | --- |
| `parts[]` | `infill` 0 to 1, `print_up` [x,y,z] | Default: `plan.infill`, or 0.15 with 3 walls. `print_up` is the direction that points up on the plate, in assembly coordinates, also for a part with a `transform`. Without it Z of the stored part is a guess, and then neither `strength.load` nor `mesh.roof` can pass |
| `parts[]` | `context`, `scenery` | `context` is a real device: it has weight, touches and passes on loads. `scenery` is only for pictures, like a desk or a cable, and no check sees it |
| `mates[]` | `allowed_overlap_mm`, `clearance_mm` [min,max], `insert` [x,y,z], `travel_mm`, `may_turn` | A press or snap, the least and most gap that a real print may have, the way out and how far to follow it. A press is judged by force and strain, not as a peg that must be free. The most gap counts per side in every direction in which the other part stops it, except along `insert` and along a slide. `may_turn: true` allows a pressed part to turn |
| `loads[]` | `id`, `radius` | Force in N on a place on the surface. More than `radius` (5 mm) away from it, the load is refused. `acts_on` in the result says where it really acts. A load on a device goes to the printed part that it touches, also through a pad or a screw. Over a gap of more than 0.6 mm it is refused |
| `supports[]` | `part`, `at`, `radius`, `load`, `rest` | What holds the part. `load` is the id of the one load it is for. `rest: true` only pushes, like the edge of a desk, so the part can still tip off it. It must stay there without the load, with it, and up to 1.5 times the load. Without `supports`: the table and the feet |
| `joints[]` | `limits`, `print_in_place` | The range that the joint must reach. `false` means that you put it together after the print, so it must go on and may come off |

`material` must be a name or filament id from [materials.json](materials.json). Give the exact filament: grades of TPU differ by more than 100 times in stiffness.

`--assume file.json` adds such fields for one run, without changing the version. `assume/defy-stand.json` and `assume/poppy-g.json` hold the loads and settings behind the results in [PROOF.md](PROOF.md). `assume/stand_laptop.py` builds the stand with a laptop on it. The bench names the file when you test one of these versions without it.

## What you get

`verify.json` (`print-verify/1`): `status`, the three worst `problems` with part, place, size and a change to make, `more_problems`, `checks` as rows for the store, `assumptions` and `only_a_print_can_tell`. `verify-overlay.json` (`print-overlay/1`): coloured points, bend vectors and motion frames in assembly millimetres. For a stored version both files and the check rows also go to the store.

| Check | Answers |
| --- | --- |
| `input` | Can the assembly be read in one clear way? |
| `mesh.closed` `size` `wall` `gap` `detail` `roof` | Can a slicer trust the file, can a 0.4 mm nozzle make it, and does a ceiling hang in the air? A bridge may span 10 mm, a ledge may stick out 1.5 mm |
| `fit.overlap` `variation` `seat` `assembly` | Do parts share space, will real prints jam or rattle, does a pressed part sit still, and in which order do they go together? |
| `motion.range` `release` `poses` `tip` | Does each joint reach its range, does it come apart, does it tip over? |
| `strength.load` `snap` `drop` | Safety factor and bend, snap forces, and the weakest part in a fall (rank only) |

Each declared load has its own row, the worst first. `acts_on` is where the push lands, `print_up` the direction of each part in the scene, `contact_settled` whether the parts found their places. `loads_without_a_result` names a declared load without a row. A part that bends down to the table is carried by it from there, and `on_table_n` says how much.

`strength.load` has a factor as `[low, middle, high]` over the published material values. The status uses the low one: fail under 1, warn under 2. `kind` tells whether layers pull apart or slide over each other. `directions` lists the other pulls on the same joint. `mesh` in each load row shows two element sizes and how much the stress changed. The quick set does this for the worst load and for every load that would pass with a factor under 4. The other rows carry a note. `sharp_corner: true` means that the stress still rises there. Round the corner before you believe a number.

An `unknown` has a `reason`: `missing` (declare more), `does_not_apply` (nothing to test, it does not count for the status), `stopped` (the check broke, see `limitations`) or `unsure` (the answer is only a rank). `not_tested` lists every joint, load and snap that was left out, with the reason.

## How it works

- `common.py` loads parts and reports. `materials.json` holds the filament values and `materials.py` works out their range.
- `mesh.py` and `fit.py` use Open3D distances and manifold3d solids. `fit.py` prints the pair 60 times in its equations with random face errors, shrinkage and elephant's foot, and lets the part find its best place each time. It repeats this without the spread first layer, to tell a sharp edge from a joint that is too tight.
- `motion.py` sweeps the joints and balances loads around the base.
- `fe.py` makes quadratic tetrahedra: a lattice for massive parts, fTetWild for thin walls and small notches. `solid.py` adds layers, infill, contact and large strain. `strength.py` and `snap.py` ask the questions.

Tets of thin parts are kept in `.local/verify/tets`, so the second run of the same shape is faster.

A press or snap gives a force as `[low, middle, high]` over friction and stiffness. It tries some ways within 5° and takes the easiest, as a hand does. `push_by_aim_n` shows how much the aim matters. `null` means that no steady force was found, so friction may lock it. Pieces of one part go in one at a time.

Tests: `uv run --project lab/verify pytest lab/verify/tests` inside a slot. Tool trials: `uv run --group trial python trial/<name>.py`.
