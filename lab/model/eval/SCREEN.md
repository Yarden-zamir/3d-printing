# Screen, not a ranking

120 stages. Each row below pools two families, one start each. Objects from a session and versions in a chain are linked, not independent observations. A failed or unknown check earns no credit. Scores in %, not a probability of print success. Pet combines geometry and two blind ratings equally. Edit score weights requested change and untouched regions equally.

| Workflow | gauge | gauge edits | pet | pet edits |
|---|---|---|---|---|
| blender | 93.2 | 75.0 | 61.9 | 31.2 |
| build | 98.9 | 87.5 | 81.6 | 68.8 |
| cq | 96.6 | 87.5 | 65.9 | 43.8 |
| guided | 98.9 | 87.5 | 74.1 | 68.8 |
| hybrid | 96.6 | 100.0 | 86.2 | 100.0 |
| js | 95.5 | 75.0 | 83.6 | 81.2 |
| mcp | 97.8 | 87.5 | 80.6 | 87.5 |
| mf | 98.9 | 87.5 | 86.1 | 81.2 |
| partup | 98.9 | 87.5 | 74.0 | 81.2 |
| scad | 100.0 | 100.0 | 85.0 | 100.0 |

### Family comparison

Each pair is GPT / Opus; a gap between two workflows no larger than the larger of their two family spreads is a tie. This descriptive test is not a significance test. Only differences clearing that rule are listed below.

| Workflow | gauge | gauge edits | pet | pet edits |
|---|---|---|---|---|
| blender | 93.2 / 93.2 | 75.0 / 75.0 | 79.7 / 44.1 | 62.5 / 0.0 |
| build | 97.8 / 100.0 | 75.0 / 100.0 | 68.2 / 95.0 | 37.5 / 100.0 |
| cq | 93.2 / 100.0 | 75.0 / 100.0 | 79.7 / 52.1 | 62.5 / 25.0 |
| guided | 97.8 / 100.0 | 75.0 / 100.0 | 68.6 / 79.6 | 75.0 / 62.5 |
| hybrid | 93.2 / 100.0 | 100.0 / 100.0 | 80.0 / 92.5 | 100.0 / 100.0 |
| js | 97.8 / 93.2 | 75.0 / 75.0 | 77.2 / 90.0 | 62.5 / 100.0 |
| mcp | 95.6 / 100.0 | 75.0 / 100.0 | 78.6 / 82.5 | 75.0 / 100.0 |
| mf | 97.8 / 100.0 | 75.0 / 100.0 | 79.7 / 92.5 | 62.5 / 100.0 |
| partup | 97.8 / 100.0 | 75.0 / 100.0 | 68.1 / 80.0 | 62.5 / 100.0 |
| scad | 100.0 / 100.0 | 100.0 / 100.0 | 80.0 / 90.0 | 100.0 / 100.0 |

- gauge: build > blender; guided > blender; mcp > blender; mf > blender; partup > blender; scad > blender.
- gauge edits: hybrid > blender, js; scad > blender, js.
- pet: all tied.
- pet edits: hybrid > blender, cq, guided; mcp > cq; scad > blender, cq, guided.

### Seeded advancement (gauge / character / balanced)

- Frozen: partup, hybrid, build.
- Without the structural edit: partup, build, hybrid.
- If retrieval of spooled compiler output voided both affected pet chains: partup, hybrid, build.

### Cost and visibility

Total exports and repeated geometry per stage; remaining columns are medians. Wall excludes the separately reported slot wait but includes compiler time. Picture is the last submitted build through its image, excluding queue. Replay is the independent warm export, not image generation. Times in seconds. Source counts exclude manifest and notes.

| Workflow | Exports | Repeated | Builds | Wall | Queue | Compile | Picture | Replay | Lines | Cold ±lines |
|---|---|---|---|---|---|---|---|---|---|---|
| blender | 12/12 | 12 | 1.00 | 96.84 | 6.03 | 3.60 | 5.36 | 3.10 | 115.50 | 92.00 |
| build | 12/12 | 12 | 2.00 | 104.23 | 12.12 | 3.01 | 4.93 | 2.58 | 62.00 | 58.00 |
| cq | 11/12 | 11 | 2.00 | 87.25 | 11.86 | 3.77 | 5.78 | 3.83 | 60.00 | 48.00 |
| guided | 12/12 | 12 | 2.00 | 88.50 | 19.34 | 3.55 | 5.50 | 3.05 | 98.00 | 63.50 |
| hybrid | 12/12 | 12 | 1.50 | 54.36 | 12.98 | 2.69 | 4.72 | 1.81 | 59.50 | 9.50 |
| js | 12/12 | 12 | 1.50 | 73.17 | 11.45 | 1.32 | 3.36 | 1.23 | 109.00 | 66.50 |
| mcp | 12/12 | 12 | 2.50 | 85.43 | 4.77 | 5.65 | 7.49 | 5.20 | 63.00 | 56.50 |
| mf | 12/12 | 12 | 1.00 | 58.22 | 17.15 | 0.70 | 2.74 | 1.30 | 90.00 | 35.50 |
| partup | 12/12 | 12 | 2.00 | 72.10 | 7.03 | 0.58 | 2.59 | 0.87 | 63.00 | 32.50 |
| scad | 12/12 | 12 | 2.00 | 46.66 | 1.83 | 1.07 | 2.84 | 1.18 | 79.50 | 11.50 |

Total: 243 submitted builds including retries, 800 visible calls. Tokens and currency not metered. Median and maximum queue: 10.68 and 221.31 s.

### Cold handoffs

| Source read first | n | GPT | Preserved (n) | Change % | Edit % |
|---|---|---|---|---|---|
| True | 24 | 4 | 22 | 93.8 | 92.7 |
| False | 16 | 16 | 0 | 81.2 | 40.6 |

Observed reads, not comprehension or a randomized intervention. Separate source and edit evidence per cold object below. G = GPT, O = Opus; character columns also show individual blind ratings as charm/continuity.

| Workflow | Block | gauge | pet | G judge | O judge |
|---|---|---|---|---|---|
| blender | G1 | no read · 50.0 | no read · 25.0 | 3/4 | 3/3 |
| blender | O1 | read · 100.0 | read · 0.0 | 4/2 | 4/4 |
| build | G1 | no read · 50.0 | no read · 25.0 | 3/2 | 2/2 |
| build | O1 | read · 100.0 | read · 100.0 | 4/4 | 5/5 |
| cq | G1 | no read · 50.0 | no read · 25.0 | 3/4 | 3/3 |
| cq | O1 | read · 100.0 | read · 50.0 | 2/1 | 3/2 |
| guided | G1 | no read · 50.0 | no read · 50.0 | 2/2 | 2/2 |
| guided | O1 | read · 100.0 | read · 75.0 | 4/3 | 3/3 |
| hybrid | G1 | read · 100.0 | read · 100.0 | 3/4 | 2/3 |
| hybrid | O1 | read · 100.0 | read · 100.0 | 5/4 | 4/4 |
| js | G1 | no read · 50.0 | no read · 25.0 | 3/3 | 3/3 |
| js | O1 | read · 100.0 | read · 100.0 | 5/2 | 5/4 |
| mcp | G1 | no read · 50.0 | no read · 50.0 | 3/3 | 3/3 |
| mcp | O1 | read · 100.0 | read · 100.0 | 4/3 | 3/3 |
| mf | G1 | no read · 50.0 | no read · 25.0 | 4/3 | 3/3 |
| mf | O1 | read · 100.0 | read · 100.0 | 5/4 | 4/4 |
| partup | G1 | no read · 50.0 | no read · 25.0 | 3/2 | 3/3 |
| partup | O1 | read · 100.0 | read · 100.0 | 3/3 | 3/3 |
| scad | G1 | read · 100.0 | read · 100.0 | 4/3 | 3/2 |
| scad | O1 | read · 100.0 | read · 100.0 | 4/4 | 4/4 |

### Function and edit damage

Full = every listed geometry check passed. Chain = every stage passed all of the object-specific fit/motion gates for slicing, not necessarily all checks. Edits = mean changed requirement score and percentage with protected regions intact. Last column is geometry only, range across family × repetition chains.

| Workflow | Object | Full | Chain | Change % | Intact % | Geometry % |
|---|---|---|---|---|---|---|
| blender | gauge | 0/6 | 0/2 | 75.0 | 75.0 | 93.2–93.2 |
| blender | pet | 2/6 | 1/2 | 37.5 | 25.0 | 18.3–94.4 |
| build | gauge | 5/6 | 2/2 | 100.0 | 75.0 | 97.8–100.0 |
| build | pet | 4/6 | 2/2 | 87.5 | 50.0 | 91.4–100.0 |
| cq | gauge | 3/6 | 1/2 | 100.0 | 75.0 | 93.2–100.0 |
| cq | pet | 2/6 | 1/2 | 62.5 | 25.0 | 64.2–94.4 |
| guided | gauge | 5/6 | 2/2 | 100.0 | 75.0 | 97.8–100.0 |
| guided | pet | 3/6 | 2/2 | 87.5 | 50.0 | 94.2–97.2 |
| hybrid | gauge | 3/6 | 1/2 | 100.0 | 100.0 | 93.2–100.0 |
| hybrid | pet | 6/6 | 2/2 | 100.0 | 100.0 | 100.0–100.0 |
| js | gauge | 2/6 | 1/2 | 75.0 | 75.0 | 93.2–97.8 |
| js | pet | 5/6 | 2/2 | 87.5 | 75.0 | 94.4–100.0 |
| mcp | gauge | 5/6 | 1/2 | 100.0 | 75.0 | 95.6–100.0 |
| mcp | pet | 5/6 | 2/2 | 100.0 | 75.0 | 97.2–100.0 |
| mf | gauge | 5/6 | 2/2 | 100.0 | 75.0 | 97.8–100.0 |
| mf | pet | 5/6 | 2/2 | 87.5 | 75.0 | 94.4–100.0 |
| partup | gauge | 5/6 | 2/2 | 100.0 | 75.0 | 97.8–100.0 |
| partup | pet | 4/6 | 1/2 | 87.5 | 75.0 | 81.1–100.0 |
| scad | gauge | 6/6 | 2/2 | 100.0 | 100.0 | 100.0–100.0 |
| scad | pet | 6/6 | 2/2 | 100.0 | 100.0 | 100.0–100.0 |

### Geometry by submission

Checks passed / listed, in design → fit edit → cold structural edit order. No visual credit in this table. The edit check for protected geometry is in the denominator on revisions. G = GPT, O = Opus, followed by repetition.

| Workflow | Block | gauge | pet |
|---|---|---|---|
| blender | G1 | 13/14 · 14/15 · 14/15 | 10/10 · 11/11 · 10/12 |
| blender | O1 | 13/14 · 14/15 · 14/15 | 2/10 · 2/11 · 2/12 |
| build | G1 | 14/14 · 15/15 · 14/15 | 10/10 · 10/11 · 10/12 |
| build | O1 | 14/14 · 15/15 · 15/15 | 10/10 · 11/11 · 12/12 |
| cq | G1 | 13/14 · 14/15 · 14/15 | 10/10 · 11/11 · 10/12 |
| cq | O1 | 14/14 · 15/15 · 15/15 | 1/10 · 10/11 · 11/12 |
| guided | G1 | 14/14 · 15/15 · 14/15 | 10/10 · 11/11 · 11/12 |
| guided | O1 | 14/14 · 15/15 · 15/15 | 10/10 · 10/11 · 11/12 |
| hybrid | G1 | 13/14 · 14/15 · 14/15 | 10/10 · 11/11 · 12/12 |
| hybrid | O1 | 14/14 · 15/15 · 15/15 | 10/10 · 11/11 · 12/12 |
| js | G1 | 14/14 · 15/15 · 14/15 | 10/10 · 11/11 · 10/12 |
| js | O1 | 13/14 · 14/15 · 14/15 | 10/10 · 11/11 · 12/12 |
| mcp | G1 | 14/14 · 15/15 · 13/15 | 10/10 · 11/11 · 11/12 |
| mcp | O1 | 14/14 · 15/15 · 15/15 | 10/10 · 11/11 · 12/12 |
| mf | G1 | 14/14 · 15/15 · 14/15 | 10/10 · 11/11 · 10/12 |
| mf | O1 | 14/14 · 15/15 · 15/15 | 10/10 · 11/11 · 12/12 |
| partup | G1 | 14/14 · 15/15 · 14/15 | 6/10 · 11/11 · 10/12 |
| partup | O1 | 14/14 · 15/15 · 15/15 | 10/10 · 11/11 · 12/12 |
| scad | G1 | 14/14 · 15/15 · 15/15 | 10/10 · 11/11 · 12/12 |
| scad | O1 | 14/14 · 15/15 · 15/15 | 10/10 · 11/11 · 12/12 |

### Slicing and force

Only 0.20 mm / 3 walls / 10% gyroid / no supports. Medians of the fastest returned plan per mode and stage (tie: fewer grams), time in minutes. Compare only matched objects: different counts imply different inputs. No delivered jobs or measured forces.

| Workflow | Object | Eligible | Separate | g | min | By object | g | min | Purge g |
|---|---|---|---|---|---|---|---|---|---|
| blender | gauge | 1 | 1 | 18.92 | 55.10 | 1 | 19.18 | 50.92 | 0.25 |
| blender | pet | 3 | 3 | 5.69 | 37.87 | 0 | — | — | — |
| build | gauge | 6 | 6 | 17.46 | 52.11 | 6 | 17.68 | 47.83 | 0.25 |
| build | pet | 6 | 2 | 6.26 | 41.57 | 0 | — | — | — |
| cq | gauge | 4 | 4 | 17.97 | 54.12 | 4 | 18.20 | 49.92 | 0.25 |
| cq | pet | 5 | 1 | 7.12 | 45.17 | 0 | — | — | — |
| guided | gauge | 6 | 6 | 11.05 | 43.10 | 6 | 11.34 | 38.97 | 0.25 |
| guided | pet | 6 | 4 | 5.58 | 37.86 | 0 | — | — | — |
| hybrid | gauge | 3 | 3 | 11.70 | 43.22 | 3 | 12.00 | 39.08 | 0.25 |
| hybrid | pet | 6 | 3 | 6.11 | 39.70 | 0 | — | — | — |
| js | gauge | 3 | 2 | 5.76 | 34.92 | 2 | 6.07 | 30.82 | 0.25 |
| js | pet | 6 | 6 | 5.66 | 38.12 | 0 | — | — | — |
| mcp | gauge | 5 | 5 | 11.91 | 44.93 | 5 | 12.14 | 40.60 | 0.25 |
| mcp | pet | 6 | 2 | 5.94 | 37.54 | 0 | — | — | — |
| mf | gauge | 6 | 6 | 14.48 | 49.51 | 6 | 14.75 | 45.41 | 0.25 |
| mf | pet | 6 | 5 | 5.55 | 37.50 | 0 | — | — | — |
| partup | gauge | 6 | 6 | 12.47 | 45.97 | 6 | 12.77 | 41.76 | 0.25 |
| partup | pet | 5 | 5 | 5.66 | 37.18 | 0 | — | — | — |
| scad | gauge | 6 | 6 | 13.53 | 46.72 | 6 | 13.82 | 42.62 | 0.25 |
| scad | pet | 6 | 3 | 5.91 | 37.82 | 0 | — | — | — |

- 1190 MPa: 52 force/strain passes, 0 fails, 8 unknown.
- 260 MPa: 47 force/strain passes, 5 fails, 8 unknown.

[Per-stage evidence](data/screen4.jsonl): check vectors, absolute volumes, force and strain, timing, individual blind scores, edits, replay and slice results including refused modes. [Measurement limits](hidden.md).
