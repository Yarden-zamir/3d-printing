# Test bench

It tests a model for shape, fit, motion and strength before plastic is spent. [PROOF.md](PROOF.md) shows how far each answer can be trusted.

```sh
node lab/verify/run.mjs axolotl/poppy-g                     # quick set of a stored version
node lab/verify/run.mjs axolotl/poppy-g --full              # finer, also other directions, infill, bond, drops
node lab/verify/run.mjs path/assembly.json --only fit       # mesh files next to the JSON, nothing goes to the store
node lab/verify/run.mjs defy-stand/simple-25 --assume lab/verify/assume/defy-stand.json
```

The command takes one of the four heavy slots itself. Do not wrap it in `slots.mjs`. It keeps to four processors at low priority and ends its child processes when it ends. It needs Node and uv, nothing else. It never touches a printer.

## What you declare

The bench tests what the version declares. Everything it had to assume is listed in the result under `assumptions`, and a check without its input is `unknown`, never a pass.

| Field of `assembly` | Extra field | Meaning |
| --- | --- | --- |
| `parts[]` | `infill` 0 to 1, `print_up` [x,y,z] | Default 0.15 with 3 walls. Default direction is Z of the part as stored |
| `mates[]` | `allowed_overlap_mm`, `clearance_mm` [min,max], `insert` [x,y,z], `travel_mm` | A press or snap, the gap you want, the way out and how far to follow it |
| `loads[]` | `id`, `radius` | Force in N on a place. A load on a device goes to the printed part next to it |
| `supports[]` | `part`, `at`, `radius`, `load` | What holds the part. Without it: the table and the feet |
| `joints[]` | `limits`, `print_in_place` | The range that the joint must reach. `false` means that you put it together after the print, so it must go on and may come off |

`material` must be a name or filament id from [materials.json](materials.json). Give the exact filament: grades of TPU differ by more than 100 times in stiffness.

## What you get

`verify.json` (`print-verify/1`): `status`, the three worst `problems` with part, place, size and a change to make, `more_problems`, `checks` as rows for the store, `assumptions` and `only_a_print_can_tell`. `verify-overlay.json` (`print-overlay/1`): coloured points, bend vectors and motion frames in assembly millimetres. For a stored version both files and the check rows also go to the store.

| Check | Answers |
| --- | --- |
| `mesh.closed` `size` `wall` `gap` `detail` | Can a slicer trust the file, and can a 0.4 mm nozzle make it? |
| `fit.overlap` `variation` `assembly` | Do parts share space, will real prints jam, and in which order do they go together? |
| `motion.range` `release` `poses` `tip` | Does each joint reach its range, does it come apart, does it tip over? |
| `strength.load` `snap` `drop` | Safety factor and bend, snap forces, and the weakest part in a fall (rank only) |

`strength.load` has a factor as `[low, middle, high]` over the published material values. The status uses the low one: fail under 1, warn under 2. `mesh` in each load row shows two element sizes and how much the stress changed. `sharp_corner: true` means that the stress still rises there. Round the corner before you believe a number.

## How it works

- `common.py` loads parts and reports. `materials.json` holds the filament values and `materials.py` works out their range.
- `mesh.py` and `fit.py` use Open3D distances and manifold3d solids. `fit.py` prints the pair 60 times in its equations with random face errors, shrinkage and elephant's foot, and lets the part find its best place each time. It repeats this without the spread first layer, to tell a sharp edge from a joint that is too tight.
- `motion.py` sweeps the joints and balances loads around the base.
- `fe.py` makes quadratic tetrahedra: a lattice for massive parts, fTetWild for thin walls and small notches. `solid.py` adds layers, infill, contact and large strain. `strength.py` and `snap.py` ask the questions.

Tets of thin parts are kept in `.local/verify/tets`, so the second run of the same shape is faster.

A snap without a `high` force locks when the friction is high.

Tests: `uv run --project lab/verify pytest lab/verify/tests` inside a slot. Tool trials: `uv run --group trial python trial/<name>.py`.
