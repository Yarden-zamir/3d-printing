# Finalist measurements

192 stages. Each row below pools two families, two starts each. Objects from a session and versions in a chain are linked, not independent observations. A failed or unknown check earns no credit. Scores in %, not a probability of print success. Pet combines geometry and two blind ratings equally. Edit score weights requested change and untouched regions equally.

| Workflow | case | case edits | gauge | gauge edits | stand | stand edits | pet | pet edits |
|---|---|---|---|---|---|---|---|---|
| build | 75.0 | 75.0 | 98.8 | 100.0 | 95.8 | 87.5 | 73.2 | 81.2 |
| hybrid | 93.9 | 93.8 | 94.9 | 87.5 | 100.0 | 93.8 | 92.5 | 100.0 |
| partup | 94.6 | 93.8 | 96.6 | 93.8 | 96.4 | 100.0 | 76.7 | 100.0 |
| scad | 91.5 | 93.8 | 98.9 | 100.0 | 96.4 | 93.8 | 82.5 | 100.0 |

### Family comparison

Each pair is GPT / Opus; a gap between two workflows no larger than the larger of their two family spreads is a tie. This descriptive test is not a significance test. Only differences clearing that rule are listed below.

| Workflow | case | case edits | gauge | gauge edits | stand | stand edits | pet | pet edits |
|---|---|---|---|---|---|---|---|---|
| build | 96.3 / 53.7 | 100.0 / 50.0 | 97.7 / 100.0 | 100.0 / 100.0 | 91.6 / 100.0 | 87.5 / 87.5 | 66.7 / 79.7 | 75.0 / 87.5 |
| hybrid | 96.3 / 91.5 | 100.0 / 87.5 | 100.0 / 89.8 | 100.0 / 75.0 | 100.0 / 100.0 | 87.5 / 100.0 | 90.0 / 95.0 | 100.0 / 100.0 |
| partup | 96.3 / 92.8 | 100.0 / 87.5 | 96.6 / 96.6 | 100.0 / 87.5 | 92.8 / 100.0 | 100.0 / 100.0 | 69.7 / 83.8 | 100.0 / 100.0 |
| scad | 90.3 / 92.7 | 87.5 / 100.0 | 97.8 / 100.0 | 100.0 / 100.0 | 92.8 / 100.0 | 87.5 / 100.0 | 80.0 / 85.0 | 100.0 / 100.0 |

- case: all tied.
- case edits: all tied.
- gauge: scad > partup.
- gauge edits: all tied.
- stand: all tied.
- stand edits: partup > build.
- pet: hybrid > build, partup, scad.
- pet edits: hybrid > build; partup > build; scad > build.

### Sensitivity

The original draw is the first three rows of the main table. OpenSCAD (scad) was added after seeing the screen but before any finalist work. Removing it does not alter any other pairwise comparison.

If empty delegation voided the affected build pet chain: pet 53.8%, edits 56.2%; other cells unchanged.

If retrieval of spooled compiler output voided the affected partup pet chain: pet 55.5%, edits 75.0%; other cells unchanged.

The case brief did not explicitly require recording a lid slide, or the stand brief require applying a device load to a printed part. Full passes if we omit only declaration (no change to scores or slice eligibility):

| Workflow | Case / 12 | Stand / 12 |
|---|---|---|
| build | 9 | 9 |
| hybrid | 11 | 12 |
| partup | 11 | 12 |
| scad | 11 | 12 |


### Cost and visibility

Total exports and repeated geometry per stage; remaining columns are medians. Wall excludes the separately reported slot wait but includes compiler time. Picture is the last submitted build through its image, excluding queue. Replay is the independent warm export, not image generation. Times in seconds. Source counts exclude manifest and notes.

| Workflow | Exports | Repeated | Builds | Wall | Queue | Compile | Picture | Replay | Lines | Cold ±lines |
|---|---|---|---|---|---|---|---|---|---|---|
| build | 47/48 | 47 | 1.00 | 36.63 | 1.40 | 2.71 | 4.86 | 2.59 | 39.50 | 6.50 |
| hybrid | 48/48 | 48 | 1.00 | 45.52 | 0.91 | 1.33 | 3.53 | 1.39 | 61.00 | 8.50 |
| partup | 48/48 | 48 | 1.00 | 44.68 | 2.33 | 0.29 | 2.32 | 0.33 | 47.00 | 8.00 |
| scad | 48/48 | 48 | 1.00 | 32.85 | 2.00 | 0.36 | 2.49 | 0.38 | 71.00 | 8.50 |

Total: 292 submitted builds including retries, 953 visible calls. Tokens and currency not metered. Median and maximum queue: 1.76 and 209.15 s.

### Cold handoffs

| Source read first | n | GPT | Preserved (n) | Change % | Edit % |
|---|---|---|---|---|---|
| True | 64 | 32 | 62 | 90.6 | 93.8 |

Observed reads, not comprehension or a randomized intervention. Separate source and edit evidence per cold object below. G = GPT, O = Opus; character columns also show individual blind ratings as charm/continuity.

| Workflow | Block | case | gauge | stand | pet | G judge | O judge |
|---|---|---|---|---|---|---|---|
| build | G1 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 3/2 | 2/2 |
| build | G2 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 3/3 | 2/3 |
| build | O1 | read · 0.0 | read · 100.0 | read · 100.0 | read · 100.0 | 4/3 | 4/4 |
| build | O2 | read · 100.0 | read · 100.0 | read · 50.0 | read · 100.0 | 3/2 | 4/3 |
| hybrid | G1 | read · 100.0 | read · 100.0 | read · 50.0 | read · 100.0 | 4/4 | 3/4 |
| hybrid | G2 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 4/5 | 4/4 |
| hybrid | O1 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 5/4 | 5/4 |
| hybrid | O2 | read · 50.0 | read · 100.0 | read · 100.0 | read · 100.0 | 5/4 | 5/4 |
| partup | G1 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 2/2 | 1/2 |
| partup | G2 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 3/3 | 2/2 |
| partup | O1 | read · 50.0 | read · 100.0 | read · 100.0 | read · 100.0 | 4/3 | 3/3 |
| partup | O2 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 4/3 | 4/3 |
| scad | G1 | read · 100.0 | read · 100.0 | read · 50.0 | read · 100.0 | 3/2 | 3/2 |
| scad | G2 | read · 50.0 | read · 100.0 | read · 100.0 | read · 100.0 | 5/3 | 3/3 |
| scad | O1 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 3/3 | 3/4 |
| scad | O2 | read · 100.0 | read · 100.0 | read · 100.0 | read · 100.0 | 4/3 | 4/4 |

### Function and edit damage

Full = every listed geometry check passed. Chain = every stage passed all of the object-specific fit/motion gates for slicing, not necessarily all checks. Edits = mean changed requirement score and percentage with protected regions intact. Last column is geometry only, range across family × repetition chains.

| Workflow | Object | Full | Chain | Change % | Intact % | Geometry % |
|---|---|---|---|---|---|---|
| build | case | 6/12 | 2/4 | 75.0 | 75.0 | 7.3–100.0 |
| build | gauge | 10/12 | 3/4 | 100.0 | 100.0 | 95.4–100.0 |
| build | stand | 6/12 | 2/4 | 87.5 | 87.5 | 90.5–100.0 |
| build | pet | 8/12 | 2/4 | 87.5 | 75.0 | 67.0–100.0 |
| hybrid | case | 3/12 | 1/4 | 100.0 | 87.5 | 90.3–100.0 |
| hybrid | gauge | 6/12 | 2/4 | 75.0 | 100.0 | 86.3–100.0 |
| hybrid | stand | 12/12 | 4/4 | 87.5 | 100.0 | 100.0–100.0 |
| hybrid | pet | 12/12 | 4/4 | 100.0 | 100.0 | 100.0–100.0 |
| partup | case | 5/12 | 1/4 | 87.5 | 100.0 | 92.7–100.0 |
| partup | gauge | 6/12 | 2/4 | 87.5 | 100.0 | 93.2–100.0 |
| partup | stand | 6/12 | 2/4 | 100.0 | 100.0 | 92.8–100.0 |
| partup | pet | 10/12 | 3/4 | 100.0 | 100.0 | 93.6–100.0 |
| scad | case | 0/12 | 0/4 | 87.5 | 100.0 | 87.9–92.7 |
| scad | gauge | 11/12 | 3/4 | 100.0 | 100.0 | 95.6–100.0 |
| scad | stand | 6/12 | 2/4 | 87.5 | 100.0 | 92.8–100.0 |
| scad | pet | 12/12 | 4/4 | 100.0 | 100.0 | 100.0–100.0 |

Stand, median measured deck stiffness per solid-equivalent gram in N/mm/g (PETG and alternative PLA); gauge, median hand force at the positive stop in N. Measurable stages only, not conditioned on passing. The material substitutions are sensitivities, not alternative scores.

| Workflow | Stand n | PETG | PLA | Gauge n | 1190 MPa | 260 MPa |
|---|---|---|---|---|---|---|
| build | 12 | 30.15 | 51.34 | 12 | 0.64 | 0.14 |
| hybrid | 12 | 14.02 | 23.89 | 9 | 0.40 | 0.09 |
| partup | 12 | 24.78 | 42.15 | 9 | 0.46 | 0.10 |
| scad | 12 | 30.91 | 52.66 | 12 | 0.38 | 0.08 |

### Geometry by submission

Checks passed / listed, in design → fit edit → cold structural edit order. No visual credit in this table. The edit check for protected geometry is in the denominator on revisions. G = GPT, O = Opus, followed by repetition.

| Workflow | Block | case | gauge | stand | pet |
|---|---|---|---|---|---|
| build | G1 | 13/13 · 14/14 · 14/14 | 14/14 · 15/15 · 15/15 | 12/13 · 12/14 · 14/15 | 1/10 · 10/11 · 12/12 |
| build | G2 | 12/13 · 13/14 · 13/14 | 13/14 · 14/15 · 15/15 | 12/13 · 13/14 · 14/15 | 10/10 · 11/11 · 12/12 |
| build | O1 | 1/13 · 1/14 · 1/14 | 14/14 · 15/15 · 15/15 | 13/13 · 14/14 · 15/15 | 6/10 · 10/11 · 12/12 |
| build | O2 | 13/13 · 14/14 · 14/14 | 14/14 · 15/15 · 15/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |
| hybrid | G1 | 13/13 · 14/14 · 14/14 | 14/14 · 15/15 · 15/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |
| hybrid | G2 | 12/13 · 13/14 · 13/14 | 14/14 · 15/15 · 15/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |
| hybrid | O1 | 12/13 · 13/14 · 13/14 | 12/14 · 13/15 · 13/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |
| hybrid | O2 | 12/13 · 13/14 · 12/14 | 13/14 · 14/15 · 14/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |
| partup | G1 | 12/13 · 13/14 · 13/14 | 13/14 · 14/15 · 14/15 | 12/13 · 13/14 · 14/15 | 10/10 · 11/11 · 12/12 |
| partup | G2 | 13/13 · 14/14 · 14/14 | 14/14 · 15/15 · 15/15 | 12/13 · 13/14 · 14/15 | 9/10 · 10/11 · 12/12 |
| partup | O1 | 13/13 · 14/14 · 11/14 | 14/14 · 15/15 · 15/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |
| partup | O2 | 12/13 · 13/14 · 13/14 | 13/14 · 14/15 · 14/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |
| scad | G1 | 12/13 · 13/14 · 13/14 | 14/14 · 15/15 · 13/15 | 12/13 · 13/14 · 14/15 | 10/10 · 11/11 · 12/12 |
| scad | G2 | 12/13 · 13/14 · 11/14 | 14/14 · 15/15 · 15/15 | 12/13 · 13/14 · 14/15 | 10/10 · 11/11 · 12/12 |
| scad | O1 | 12/13 · 13/14 · 13/14 | 14/14 · 15/15 · 15/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |
| scad | O2 | 12/13 · 13/14 · 13/14 | 14/14 · 15/15 · 15/15 | 13/13 · 14/14 · 15/15 | 10/10 · 11/11 · 12/12 |

### Slicing and force

Only 0.20 mm / 3 walls / 10% gyroid / no supports. Medians of the fastest returned plan per mode and stage (tie: fewer grams), time in minutes. Compare only matched objects: different counts imply different inputs. No delivered jobs or measured forces.

| Workflow | Object | Eligible | Separate | g | min | By object | g | min | Purge g |
|---|---|---|---|---|---|---|---|---|---|
| build | case | 6 | 6 | 17.57 | 53.06 | 6 | 17.80 | 48.80 | 0.25 |
| build | gauge | 10 | 7 | 12.69 | 43.98 | 7 | 12.92 | 39.65 | 0.25 |
| build | stand | 6 | 6 | 27.42 | 74.95 | 6 | 27.61 | 70.88 | 0.25 |
| build | pet | 10 | 5 | 6.13 | 39.87 | 0 | — | — | — |
| hybrid | case | 3 | 3 | 16.52 | 48.18 | 3 | 16.75 | 43.98 | 0.25 |
| hybrid | gauge | 6 | 6 | 8.85 | 38.58 | 6 | 9.12 | 34.46 | 0.25 |
| hybrid | stand | 12 | 12 | 29.62 | 98.65 | 11 | 29.75 | 90.57 | 0.25 |
| hybrid | pet | 12 | 12 | 5.87 | 39.72 | 0 | — | — | — |
| partup | case | 5 | 5 | 14.76 | 46.90 | 5 | 14.99 | 42.60 | 0.25 |
| partup | gauge | 6 | 6 | 10.27 | 41.57 | 6 | 10.50 | 37.34 | 0.25 |
| partup | stand | 6 | 3 | 29.77 | 77.93 | 3 | 30.02 | 73.70 | 0.25 |
| partup | pet | 10 | 9 | 6.09 | 38.05 | 0 | — | — | — |
| scad | case | 0 | 0 | — | — | 0 | — | — | — |
| scad | gauge | 11 | 11 | 13.98 | 48.22 | 11 | 14.19 | 43.87 | 0.25 |
| scad | stand | 6 | 6 | 31.52 | 99.78 | 3 | 29.99 | 85.65 | 0.25 |
| scad | pet | 12 | 12 | 5.84 | 38.78 | 0 | — | — | — |

- 1190 MPa: 42 force/strain passes, 0 fails, 6 unknown.
- 260 MPa: 39 force/strain passes, 3 fails, 6 unknown.

[Per-stage evidence](data/finals4.jsonl): check vectors, absolute volumes, force and strain, timing, individual blind scores, edits, replay and slice results including refused modes. [Measurement limits](hidden.md).
