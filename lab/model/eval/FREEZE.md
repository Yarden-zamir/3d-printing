# Functional trials v2 · preregistration

V1 was rejected before use. Six earlier bracket/spinner/head exercises were pilots only. Nothing in those pilots counts here. No public archive or printer use. [Public tasks](prompts), [protocol for authors](author.md), [geometric scorer](judge.py), [positive fixtures](reference.py), [mutations](prove.py). Never hand out this document, judge, controls, future edits, other entries or a repo checkout as task input.

## Design and independence

Compare **workflows**, not isolated kernels. Two matched family blocks (GPT-6.3-astra medium, Claude Opus 5.6 medium); benchmark written in the former family, hence reference checks in two kernels and independent critique before scoring. No shared session between arms or repetitions. Each session works in its own randomly assigned directories, one object per directory. Rotate object order cyclically by arm index + family index + repeat. Reverse arm order for the other family. Objects from one context and stages of a design are linked observations, not replicates. Stage 0 is a design task, 1 changes its supplied mating hardware/device on one side; only after 0 is frozen does the author see 1. Stage 2 changes structure; a *fresh* same-family context gets only the stage 1 source and manifest, current public requirements/fixtures and common instructions, never prior chat or feedback. If stage 1 is missing, score the cold edit unavailable, no substitute author. Sources execute locally and are trusted code, not sandboxed. Isolation is procedural with opaque temporary directories, not an OS access boundary.

| Arm | Interface |
|---|---|
| blender | Blender 5.3.1 bpy, Geometry Nodes permitted |
| build | build123d 0.15 free |
| guided | same build123d + named parameter, sketch/feature, motion and executable check contract |
| cq | CadQuery 2.8 |
| mf | manifold3d 4 Python, optional native level set |
| hybrid | NumPy field via scikit-image or sdfcad + manifold3d hard features |
| scad | OpenSCAD WASM prebuilt 1.2, explicit Manifold backend |
| js | JSCAD 2.13, STL serializer 2.1.23 |
| partup | PartUp 0.2.31 Partdown build/audit CLI via generated strings |
| mcp | **Batch** build123d-mcp 0.3.96 local stdio execute/measure/export, not a claim about interactive MCP |

No special Blender hints. All arms get the same fixtures, bounds, closed flag, volume, pictures and per-part export. Engine card and I/O only except guided which adds a contract, not extra feedback. Compare build vs guided within the same family: tests a structured workflow against freedom to self-organize, not a claim that the compiler alone caused any difference. Native diagnostics counted separately from source assertions and prose. B-rep target deflection 0.02, curves required within 0.05 across engines. Native mesh sampling left to authors. Per-part factory/export isolation; syntax or initialization failure still loses an entire **object**, never the other objects. No wall timeout that could orphan compiler children on Windows.

- Screen: 10 arms × 2 families × 1 repetition, case and pet. One initial and one cold session each = 40. Final: at most 3 arms × 2 families × 2 **new** repetitions for all four objects = at most 24 more sessions. Two blind judges. Manual row [3D Builds](intake/README.md) reported separately, not pooled or treated as replayable. No scored replacements. Unavailable providers are missing, not competitors with zero engineering ability.
- Fixed author limits per object per stage: four builds, four optional local help commands, 300 nonblank model lines, 24 tool calls (shell, file edits, image reads) counted from transcript activity, not self-reported. Assign activity by chronological object boundaries; record combined-call ambiguity, over-budget or interrupted rows separately. No human repair. Last in-budget build of each frozen stage is the submission. Log stage seconds from start/freeze through next freeze, queue and compiler times, build count, successful exports, edit-to-picture time, source bytes and changed nonblank lines; tokens/currency unknown unless observed.
- Report every stage's pass count / listed checks incl. failures. Null = no evidence (zero credit, **not** a measured failure). Report by object, family and repeat. Run each frozen geometry twice in new processes (submission build + clean replay), compare per-part oriented triangles sorted independent of order, rounded to 0.001 mm. Report repeatability apart from correctness. Compare actual signal from tool, not explanations: 0 no warning at a failed interface, 1 generic, 2 identifies pair, 3 quantitative signed gap within 0.1. Distinguish warnings about an intentional press fit from failure. No failures ⇒ diagnostic sensitivity unknown.
- Organic: blind per-judge 1..5 for expression/charm and silhouette/surface continuity (1 absent/broken, 3 ordinary/legible, 5 distinctive/cohesive). Randomize with seed 5317, same unlabeled monochrome front and three-quarter views, two fresh independent raters (one from each family), no access to metadata, then owner rating separately in Evaluations. Use final-stage head per chain. Pet task score = half mean geometry fraction plus half blind mean / 5. Missing artifact earns no visual credit; missing judge score stays unknown. Show both judges, not just average.
- Select by task, **not** a universal winner. Clear screen failure = missing closed solids in both families on both tasks. Dominated = another arm at least as good on both task means and both edit-stage means, ≥0.10 ahead on one and no more median builds. Don't eliminate for small differences. With more than three remaining, advance best case, best pet, then best worst-task score not yet taken. List other competitive arms as untested further, not losers. Ties: higher edit fraction, then fewer builds, then shorter median time to picture, then arm name. Finalists are compared on new data only. Report paired differences across the four family/repeat blocks, ranges and failures. No claims of significance.
- Compare strength/gram, edit damage, setup burden, STEP, successful interactive import, slicer waste and time beside geometry, never summed into an arbitrary total. Mechanical recommendation requires a functioning fit/motion chain. Within 0.05 geometry, prefer Pareto improvements on intended function, lower waste and faster edits; report ties/tradeoffs. [Measurement methods](hidden.md).

## Reproduce in a private workspace (PowerShell from repo root)

Use a **new** LAB_HOME, not the printer store. All heavy work uses shared slots. Example commands:

```powershell
$env:LAB_HOME="$env:USERPROFILE/.print-lab-model-trials"
$tools="$env:TEMP/shape-v2"
node lab/slots.mjs uv run --project lab/model --locked --extra cad lab/model/eval/prove.py
node lab/slots.mjs uv run --project lab/model --locked --extra cad lab/model/eval/setup.py prepare $tools
node lab/slots.mjs uv run --project lab/model --locked --extra cad lab/model/eval/setup.py new $tools build case
# Repeat new per object. For stage 2 append the previous folder after case.
# Manual intake: setup.py intake <fresh-private-folder>
```

Give each session only: “Independent CAD trial. Work in these directories, in this order: [paths]. In each read readme.md and follow it exactly. No repository reads/writes, external help or other folders.” Keep setup tools separate from author folders. The launcher sends compiler work and pictures through slots. To replay, copy each attempt's source and manifest to a new directory, run engine.command with the names in entry.json, load raw STLs without processing, call judge.score with the previous raw meshes. Always validate file hashes and local source before execution. Local environment pins and adapter flags: [engine.py](engine.py), [JS lock](package-lock.json), [judge lock](../uv.lock).

For automated replay install the locked JS packages with `npm ci --prefix lab/model/eval --ignore-scripts --no-audit --no-fund`, then run `node lab/slots.mjs uv run --project lab/model --locked --extra cad lab/model/eval/collect.py <initial-folder> <cold-folder>`. It reports the full per-stage vector. Geometry-only fixtures are supplied as context, never as printed parts.
