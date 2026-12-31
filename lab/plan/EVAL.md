# Can it recover the hand plan?

**Keep the existing files.** The planner found effectively the same cost for Poppy and the stand starting with the assembly parts, not the staged plates. It did not establish a better physical result. The new hook, on the other hand, was worth turning before adding supports.

All figures below are **estimates** from local Bambu Studio 02.09.02.65, P2S 0.4 mm on textured PEI. Read-only source, private store copy. No printer, send, GUI or physical fit test. See [engine comparison](ENGINES.md) and [counter checks](AUDIT.md).

| Equal part scope | Plates | Seconds | Total g | Changes | Flush / tower / support g |
| --- | ---: | ---: | ---: | ---: | ---: |
| Poppy G, hand | 1 | 8,092 | 42.49 | 1 | 0.25 / 0 / 0 |
| Poppy G, planned | 1 | 8,084 | 42.53 | 1 | 0.25 / 0 / 0 |
| Poppy G, planned separately | 2 | 8,335 | 42.31 | 0 | 0 / 0 / 0 |
| Defy 25° including both fit coupons, hand | 3 | 79,553 | 586.97 | 0 | 0 / 0 / 0 |
| Defy 25° including both fit coupons, planned | 3 | 79,556 | 588.17 | 0 | 0 / 0 / 0 |
| PLA hook as drawn, tree supports | 1 | 1,675 | 7.20 | 0 | 0 / 0 / 1.93 |
| PLA hook on its side | 1 | 1,064 | 5.82 | 0 | 0 / 0 / 0 |

**Poppy.** Three walls, 10% gyroid, 0.20 mm. 73 candidate directions across the six groups, 12 recipes, six shortlisted. The revolute chain stayed linked. Flat contact recovered the angled gills, eyes and veins without importing plate transforms. Grouped by material, TPU first, then PETG. The toolpath gap was 76.01 mm; the first group reached 11.2 mm. Neither metric simulates transit. A bed wait and 90 s dwell precede PETG but **finished TPU sees 75 °C** and AMS nozzle waits are not independently proven. Use two plates if softening matters. The extra plate costs a clearance and a restart. The 105-switch, 40.97 g flush example was a different design, not a like-for-like benchmark.

**Defy.** Four walls, 25% grid, 0.25 mm, reduced wall speeds and accelerations. The stored assembly omits the fit coupons. For equal scope we copied the nine printable parts and added the two individual test meshes. Three shortlisted alternatives: four walls, five walls, and tree support. The chosen layout nested each board with a stand; coupons and studs went beside the first pair. The 146 mm shelf got a plate to itself. No brim was requested; the old automatic brim produced no labelled brim paths. A 3 s difference over 22 hours and 1.20 g extra do **not** justify a switch. Reloading history for the original version surfaces the layer-65 pause and 1–2 mm shift. The file does not establish their cause. Inspect at that height; do not program a pause.

**Hook.** Fresh 40 × 22 × 26 mm L with a 30 mm cantilever. Same three walls, 10% gyroid, 0.20 mm. The side pose eliminated support. Forces were not supplied; check load direction before using that pose. The two-colour tests also exercise height bands and a required, colour-insensitive spacer accepting both tools. On the spacer plate, by-object used one switch, 0.33 g flush, 1,144 s; by-layer still needed 20 switches, 9.15 g flush plus tower and 2,989 s. Purging into an object is not free.

**Feedback.** One usable elapsed-time pair (8,280 s observed to the minute / 8,092 s estimated), zero weighed jobs. No correction yet. After five eligible samples per metric use the median measured-to-sliced ratio. Never reinterpret saved slicer grams as measured. The 3% timing band is a decision rule, not a measured error distribution.

## Reproduce privately

1. Use a scratch copy of the store, including the mesh blobs; set `LAB_HOME` to that copy. Run `node lab/plan/plan.mjs axolotl/poppy-g --limit 6`. Check the manifests of the first by-object and separate plans.
2. For the stand create a scratch child of `defy-stand/simple-25`, retaining assembly, attachments and loads. Add `test-holes.stl` and `test-pegs.stl` from the private `simple25/plates/one` inputs as individual PETG parts matching the black spool. Set `assembly.plan` to `{"purpose":"structural","walls":4,"infill":25,"layer_height":0.25,"pattern":"grid"}`. Run the same command on that version with `--limit 3`. The planner discards old XY placement. No hand layout or toolpath is an input.
3. `node --test lab/plan/*.test.mjs` runs the fast checks. Set `PLAN_E2E=1` for the real installed CLI tests in an isolated temporary store. To inspect the generated cases, use a new empty `LAB_HOME`, run `node lab/plan/fixtures.mjs`, then plan `lab/hook`, `lab/overhang`, `lab/bands` and `lab/sink`.

**Rejections:** Oversize geometry, an unanchored loose shell, PLA–PETG mandatory fusion and an unknown spool fail. The colliding sequential arrangement fails while separate plates remain possible. A model-bearing Poppy archive was refused; a wrong intended sequence, missing override labels, corrupted cache, late bed wait and injected layer-65 pause are all negative controls.

**Search limits:** Major face normals and axes, one alternative pose, greedy projected-footprint packing and shortlists, not a global optimum. Contact, load direction and finish are heuristics. A clean extreme-point sample does not prove thin ribs survived. The planner respects design seams, notches and explicit assemblies; it does not cut solids, infer bond strength or design new joints. Review the support interface, access for removal, real spool identity, moisture and measured stock before any separately approved print.
