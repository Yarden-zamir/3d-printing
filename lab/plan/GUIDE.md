# Ask how to print before freezing the design

Run from the repo with Node 24+, uv and the installed Bambu Studio CLI. Set `BAMBU_STUDIO` to its folder if needed. Use a private `LAB_HOME` (default `~/.print-lab`), **a copy for experiments**.

```sh
node lab/cli.mjs spool list
node lab/plan/plan.mjs axolotl/poppy-g --limit 6
```

This creates private slices and reports only. Exit 1 means bad input or setup; 2 means no feasible plan. The limit counts candidate **plans**, not plates (1–16, default 6). Meshing and slicing share four machine-wide slots. Repeats validate cached file hashes.

## Give the planner choices

- Follow the [assembly contract](../README.md). Attach one watertight STL per part in mm or an embedded GLB with explicit `part.mesh_units: "m" | "mm"`. Rigid transforms are column-major. Supply each part’s material and colour name or hex matching a uniquely loaded spool, or its exact `spool` ID. Spools need brand, grade, hex and AMS slot A1–A4. Unloaded and ambiguous grades fail. Mark purchased hardware `print:false` or context; check the exclusions.
- Set `assembly.plan` e.g. `{"purpose":"structural","layer_height":0.2,"walls":4,"infill":25,"pattern":"gyroid","support":"auto"}`. Layer height is a maximum, walls and infill are minima. Finished recipes also constrain search. Other purposes: general, display. Support: auto, never, required. Supply `assembly.loads` and optional `part.visible_normals` (unit XYZ vectors in assembly space). `keep_pose:true` keeps the bed normal, not XY placement.
- Separate inserts by default. Moving joints stay linked unless `joint.print_in_place:false`. Single-spool `plan.groups` and mandatory `plan.bonds` are lists of part-ID lists. Never count on dissimilar plastics sticking. Model a real fastener or interlock and verify the fit separately.
- Where **both** assembly and co-printing are valid, set `plan.compare_assembled:true` for a same-grade merged candidate. Split colours at horizontal interfaces for height bands. Mark a useful, noncritical, colour-insensitive extra `purge_sink:true` to test flushing into it. No automatic cutting, invented mating features or recolouring. Change the shape in a new version.

## Read the result

Read `recommended`, `explanation`, `advice` and `rejected`. Compare `plans` marked `pareto`. `changes` counts in-print switches; `transitions` includes different spools between plates. Strength, finish, risk and hand actions are planning proxies, not physical measurements. Keep a proven process when differences are negligible. See [evaluation](EVAL.md), [counters](AUDIT.md) and [engine choice](ENGINES.md).

For each plate use `node lab/cli.mjs slice show <slice>`. Its attached `manifest.json` (SHA in `plate.manifest`) records inputs, poses, overrides and full audit. Review waits, reheat, support access, thin tips, bridges, tall posts, grip and previous failures. The `--min-save` package has no editable model; the checks are static. **Stop if Studio offers to re-slice or changes order.** A plan is not a go: independently check the exact bytes, dry spools, mapping, plate and authorization. Enable Traditional timelapse at send and keep USB recording enabled.
