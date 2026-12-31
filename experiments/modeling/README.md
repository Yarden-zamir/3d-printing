# Choosing the workshop modeling skill

> Historical comparison (20 December). For new jobs use the [workshop guide](../../lab/model/GUIDE.md). The [larger study](../../lab/model/RESULTS.md) measured assemblies, moving fits, organic surfaces and cold handoffs. The conclusions below apply only to the two original exercises.

**Use [the 133-word Blender workflow](../../.agents/skills/model-for-print/SKILL.md).** The small gear kept one clear hexagonal opening. It was the easiest design to read when reduced and left 0.60 mm between gears in the estimated deposited paths. Its sensor cover kept the specified cavity and exit clear. The 73-word version passed both dimensional tests. Its label added more detail to the pinion and left 0.51 mm between gears. I kept the explicit advice about bevels, flat contact and repeating the slice.

[Compare the designs and the instruction sizes](comparison.html) · [Original brief](brief.md) · [Second brief](holdout.md) · [Editable models](models)

## What people actually reported

I looked for code-driven, locally testable skills that generate custom printable parts. The search covered GitHub, skills.sh and external reports on 20 December 2026. I excluded services needing a remote model generator, CAD software restricted to another OS, game-only geometry and single-purpose part libraries. The four choices cover distinct local modeling engines. Public ratings are sparse. Only OpenSCAD had a verifiable numeric rating with comments in this search. No source establishes a universal top four.

| Workflow and exact source | Evidence of use | Public feedback |
| --- | --- | --- |
| A · [earthtojake CAD](https://github.com/earthtojake/text-to-cad/blob/5ee29e3b846ac38c213a012f77926c92edc8de8a/skills/cad/SKILL.md) | [16.8k installs](https://skills.sh/earthtojake/text-to-cad/cad) | A [bottle-holder trial](https://news.ycombinator.com/item?id=48005142) worked with an orientation problem. [The author reported a fix](https://news.ycombinator.com/item?id=48055688). |
| B · [Flowful CadQuery](https://github.com/flowful-ai/cad-skill/blob/ebc80490a67b566b30c4a22407acd9f569650958/SKILL.md) | [472 installs](https://skills.sh/flowful-ai/cad-skill/parametric-3d-printing) | [TechDraw AI](https://techdrawai.com/blog/claude-skills-for-mechanical-engineering) measured volume and bounding boxes. It reported 18 of 18 passes with the skill and 17 of 18 without it. Small vendor-run experiment. |
| C · [Mitsuhiko OpenSCAD](https://github.com/mitsuhiko/agent-stuff/blob/0865c849befd2021490679f96a8dee58c84ac857/skills/openscad/SKILL.md) | [1.5k installs](https://skills.sh/mitsuhiko/agent-stuff/openscad) | [LobeHub](https://lobehub.com/skills/mitsuhiko-agent-stuff-openscad) showed 4.67 of 5 from three ratings. The reviewers’ independence is unclear. Two mentioned Windows. |
| D · [mfranzon print3d](https://github.com/mfranzon/print3d/blob/911ba6197a6389f659430f85ae22c98f7c7550cb/skills/print3d/SKILL.md) | [6 installs](https://skills.sh/mfranzon/print3d/print3d), [610 repository stars](https://github.com/mfranzon/print3d) | [A P2S owner contributed support](https://github.com/mfranzon/print3d/pull/25). Independent reports on [dimensions](https://github.com/mfranzon/print3d/issues/31) and [mesh validation](https://github.com/mfranzon/print3d/issues/14) led to fixes. |

Install counters change and measure adoption. GitHub stars apply to entire repositories. The choice of D was driven by the local comparison. Upstream documents were read at the linked versions and kept outside Git. The [short prompts](prompts) are our own rewrites. Respect each source license, including [Flowful’s noncommercial terms](https://github.com/flowful-ai/cad-skill/blob/ebc80490a67b566b30c4a22407acd9f569650958/LICENSE).

## Paired trials

Eight fresh sessions received the same dimensioned brief. Each used one original skill or its condensed version with the same kernel. The comparison used build123d 0.15.0, CadQuery 2.8.0, OpenSCAD WASM prebuilt 1.2.0 and Blender bpy 5.3.1. The modeling engines executed the exported programs. Desktop wrappers, live servers and interactive approvals were simulated. Interim milestones were accepted without changes. All slices ran separately in Bambu Studio 02.09.02.65. Two sessions, A2 and D1, stopped during reporting. Their completed source, STL and previews were recovered and measured the same way.

Counts are whitespace-separated words in the main skill or rewrite, including headings. They exclude attached reference manuals and the local discovery metadata. One independent reviewer scored randomized, unlabeled renders and reconstructed top layers for legibility and composition, each out of five. Small differences are uncertain. D3 was a later check and received no blind score.

| Trial | Words | Visual score | Simulated top-layer overlap | Sliced gap | Smallest rolling gap | 10 N stress, 99th percentile |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A1 · build123d | 2,453 | 8 | 97.38% | 0.490 mm | 0.478 mm | 0.840 MPa |
| A2 · short | 154 | 8 | 97.96% | 0.552 mm | 0.530 mm | 0.835 MPa |
| B1 · CadQuery | 3,873 | 8 | 97.58% | 0.497 mm | 0.464 mm | 0.841 MPa |
| B2 · short | 138 | 8 | 97.92% | 0.497 mm | 0.490 mm | 0.842 MPa |
| C1 · OpenSCAD | 837 | 9 | 98.18% | 0.521 mm | 0.521 mm | 0.836 MPa |
| C2 · short | 125 | 8 | 97.53% | 0.478 mm | 0.482 mm | 0.839 MPa |
| D1 · Blender | 1,292 | 7 | 97.26% | 0.490 mm | 0.486 mm | 0.841 MPa |
| **D2 · short** | **133** | **10** | **97.86%** | **0.600 mm** | **0.433 mm** | **0.835 MPa** |
| D3 · minimal | 73 | — | 97.57% | 0.512 mm | 0.449 mm | 0.838 MPa |

Every label was one watertight solid, measured 64 × 36 × 3.84 mm, cleared a 12 × 2 mm strap gauge by at least 0.433 mm, and kept all 24 and 12 teeth. The geometry check rotates the outlines in opposite directions through one pitch, 151 positions. The gears are fixed illustrations.

The official P2S 0.4 mm profile used red Bambu TPU for AMS and textured PEI. Each label sliced to 24 layers, 0.20 mm first layer and 0.16 mm thereafter. The final toolpath height was 3.88 mm. The top path mask uses reported line widths and round ends at 40 pixels/mm. Overlap is intersection over union against the design at the layer midpoint, sampled at 0.1 mm. Each connected gear is counted separately at its pitch circle. The deposited gaps have at least 0.025 mm raster uncertainty. Some paths show fine gaps at roots or tips. A top view cannot rule out stringing.

All twelve slices had zero support paths. The labels included an internal bridge feature over infill. Studio reported no plate warnings. The log parser flagged `T65535` once per job in the stock end sequence that returns filament to the AMS. We verified its position after the layers and kept the profile unchanged.

## Load and fit checks

A plane-stress calculation pulls the two strap slots apart with 10 N over the central 9 mm of each outside wall. Linear triangles use the actual mid-height outline, a uniform 3.2 mm solid thickness, assumed modulus 100 MPa and Poisson ratio 0.42. The coarse and fine sampling distances were 0.65 and 0.38 mm. All horizontal reactions balanced the applied load. The predicted extension was about 0.33 mm. Differences in stress among designs were smaller than the change with mesh refinement. This comparison omits infill, layer bonding, material nonlinearity, creep and local stress peaks. It cannot certify a physical load or service life.

For the [second test](guard-results.json), the OpenSCAD original (K), 133-word Blender rewrite (V) and 73-word rewrite (R) each generated a distinct sensor guard. All three preserved the 10 mm exit, gave 0.399–0.400 mm sensor clearance and sliced to 50 layers with no supports or bridges. Only the grips varied substantially. Actual material shrinkage, camera alignment and grip need a real sample.

[Label measurements](results.json) · [Load results](load-results.json) · [Sensor measurements](guard-results.json)

## Repeat the checks

Use a fresh local folder for each trial. Inspect the editable source before running it. Blender scripts reset their own scene. Run them in an isolated `bpy` process. Keep actual print software and user scenes separate.

1. Install the matching Python 3.13 packages with uv or use OpenSCAD for C1, C2 and guard-K. Copy each source to its run folder. Python scripts write the STL beside the source. Export OpenSCAD to `model.stl`. Keep the nine labels in `<bench>/runs/<trial>` and the three guards in `<bench>/guard-<letter>`.
2. Set `BAMBU_STUDIO` to a verified macOS app. From the repository root run `node tools/slice.mjs <folder>/model.stl <folder>/official` for each trial. The destination must be new. No printer connection is needed.
3. Use `uv run experiments/modeling/measure.py <bench>/runs`, `uv run experiments/modeling/load.py <bench>/runs` and `uv run experiments/modeling/guard.py <bench>`. These regenerate the measurements. Compare differences to the linked results before changing the baseline.
