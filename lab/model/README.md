# Local model kit

Start with the [short guide](GUIDE.md), [measured comparison](RESULTS.md), and [calculated joint library](PARTS.md). Use a trusted standalone Python source with `build() -> Assembly`. Sources execute as the local user. No network service, printer, Studio or public uploads. Requires Node ≥24 and uv. The first run resolves the locked environment; subsequent runs use its cache. Nothing needs a system install.

```powershell
# Optional: set a disposable private store before trying the examples.
$env:LAB_HOME=Join-Path $env:TEMP ("model-demo-"+[guid]::NewGuid())
node lab/model/draft.mjs lab/model/examples/indicator.py --design signal --label first --reason "Check moving fit" --changes "Base, pointer and button" --out "$env:LAB_HOME/pictures"
node lab/model/draft.mjs lab/model/examples/indicator.py --design signal --label repeat --parent signal/first --reason "Check reproducibility" --changes "No geometric change"
node lab/model/draft.mjs lab/model/examples/plate.py --cad --design plate --label first --reason "Mounting trial" --changes "Rounded plate with counterbores"
node lab/model/draft.mjs lab/model/examples/tab.py --cad --design tab --label first --reason "Fit M3 hardware" --changes "R3 tab and two holes"
node lab/model/draft.mjs lab/model/examples/pip.py --design pip --label first --reason "Try independent cheek edits" --changes "Head and swivel"
node lab/cli.mjs version show signal/first
```

The [indicator](examples/indicator.py) is three separate prints plus a purchased M3 screw and washer (not modeled). Mount base first. Tap the Ø2.5 pilot as appropriate, insert the [soft button](PARTS.md) from above the arm, then retain the arm with a washer on the pivot shoulder. ±20° is the intended operating range, not physical stops. No claim of insertability, holding force or real fit. Colors are preview choices, not declarations of loaded spools.

The [PartUp tab](examples/tab.py) and [build123d plate](examples/plate.py) use `--cad` for native B-rep and STEP. PartUp runs STEP readback and audit; the wrapper retains the generated Partdown. Other inputs: CadQuery Shape or one-shape Workplane, manifold3d solids, trimesh meshes. No faceted STEP for mesh sources. [Pip](examples/pip.py) blends negative-inside NumPy fields, cuts a flat seat and precise socket afterwards, and isolates the peg from cheek changes. `PARAMETERS` exposes supported dimensions of standalone Manifold models in Print Lab. The stored rebuild bundle includes the kit and its own pinned Python entry, not an arbitrary import tree.

For [OpenSCAD](examples/tab_scad.py), run `npm ci --prefix lab/model/eval --ignore-scripts --no-audit --no-fund` once. Use the same draft command without `--cad`. The locked local WASM engine sets `part` to the component id and uses the Manifold backend. In a separate OpenSCAD invocation pass e.g. `-D 'part="tab"'`.

The [wrapper](draft.mjs) takes the shared compute slot and registers the source, assembly description, one binary STL per part, named compact GLB, front, angle, side and top PNGs, and native STEP when supported. JSON output includes store paths, content hashes and times. `--out` also keeps a **new** directory, including failures for debugging. STL/assembly: mm and Z up, coordinates already assembled with identity transforms. GLB: metres and Y up via named node transforms. Status remains draft. Mesh validity is checked on exported bytes; fit, production orientation and slicing are separate steps.

A label can only be created once. After the first draft, choose an explicit same-design parent. **Read that version's source before editing.** Keep part IDs stable. Inspect `part_changes` in the result and saved report: added, removed and total changed volume in mm³ for each part. A move can change a lot of geometry while leaving mass unchanged. Compare in world space; ≤0.001 mm³ counts as unchanged. Unsupported parent mesh: unknown. This doesn't test whether a change was intentional.

Geometry and files are compiled before the database transaction; registration serializes writers, rejects repeated labels and rolls back the entire visible version on failure. Orphaned content-addressed bytes can remain after an interrupted copy. If a response is lost, read the exact version back and compare hashes before retrying. The shared low-level store itself permits updates; never use an upsert to edit a draft.

Tests: `node --test lab/model/tests/draft.test.mjs` (temporary LAB_HOME, repeat hashes, GLB names, parent guard, duplicate and interrupted attachment). `node lab/model/tests/templates.mjs` runs five alternating edits of each example after its first draft; install the OpenSCAD lock above. Check [the swivel](tests/pip.py) with `node lab/slots.mjs uv run --project lab/model --locked lab/model/tests/pip.py`. Comparative evaluation has its [own protocol](eval/FREEZE.md), separate from [unscored pilots](pilot/README.md).
