# Check a sliced P2S plate

Call `audit(path)` from [audit.mjs](./audit.mjs) **before ranking a plan**. Reject a plate with any `errors`. Review `warnings`; never count unknown waste as zero. A clean report is not authorization to print.

```sh
node --input-type=module -e "import { audit } from './lab/plan/audit.mjs'; console.log(JSON.stringify(audit(process.argv[1]), null, 2))" plate.gcode.3mf
node --test lab/plan/audit.test.mjs
```

The synchronous reader accepts one Studio `Metadata/plate_N.gcode` in a local 3MF. Broken archives and missing or multiple toolpaths throw. The return value is plain JSON. No extraction, slicer, database or printer access. Use trusted local slices, not arbitrary uploaded archives.

## What the numbers mean

- **Time:** `seconds` is Studio's total estimated time in the G-code header, not measured time. `motion_seconds` independently sums commanded distance/feed for body moves, including travel and E-only moves. `dwell_seconds` counts explicit G4 and M400 delays in the body. Neither is an adjustment to `seconds`. They omit startup, shutdown, acceleration, thermal and AMS latency. Conditional machine code is read linearly.
- **Mass:** `grams` = `deposited_g` + `purge_g` before rounding. Positive E on moving print paths counts once, including G2/G3 arcs. Exclude startup lines, wipes with negative E and E-only moves. Use each filament's diameter and density: length in mm × π × (diameter / 2)² × g/cm³ / 1000. `support_g` includes interfaces; `tower_g` counts prime tower paths. Both are subsets of deposition. `purge_g` counts the incoming M620.10 A1 L length once per change at the incoming density. Do not add A0 or virtual flush comments. Missing lengths or densities make affected totals null. This does not measure residue, startup waste or distinguish useful infill printed during a flush.
- **Tools:** `tools` lists distinct zero-based T indices in selection order, not AMS slots. `changes` ignores repeated selections and T255 or higher. `temperatures` gives `{tool, material, bed_c, nozzle_c}` with distinct targets during deposition, or null when unknown. P on the incoming AMS command is the print target, not T (the flush temperature).
- **Heat:** `temperature_changes` reports initial and changed targets at deposition with source `line`, `deposit_line`, `layer` and `wait_line`. `waits` lists explicit M190/M109 commands, including startup. Repeating M140 at the same target preserves a matching wait. A mid-print rise without M190 **before** deposition blocks. `reheats` names previously deposited object IDs on a bed rise, including partly printed objects. Nozzle changes without M109 warn: firmware behavior and actual temperatures are unknown.
- **Objects:** `objects` is an array in first deposition order of `{id, bbox:[xmin,ymin,xmax,ymax], height_mm, tools}`, or null without reliable labels. IDs are Studio's toolpath labels, not model-file IDs. Bounds include nominal half line widths, labelled supports and 0.01 mm extra on fitted arcs. They exclude tower, skirt, brim and travel. Plate `height_mm` uses the highest deposit, not a Z-hop or parking move. Bounds are not head or gantry clearances.
- **Pauses:** `pauses` lists `{layer,line,command}` for M400 U1, PAUSE, M0, M1, M25 and M600. They block. Lines and layers are one-based. Printer-initiated interruptions and shifts are not in a slice.

## Floating starts

`unsupported_starts` lists the first coordinate, layer, line, feature, object and tool of each isolated stroke. A stroke is consecutive extrusion between travels or retractions. It cannot anchor itself. Sample centerlines on a 0.25 mm grid and check the whole stroke against the bed, preceding deposits and earlier strokes on this layer. Allow a wide lower bead and grid rounding. For supports only, allow the configured top or bottom Z gap; `support_gap_starts` counts strokes relying solely on this allowance.

`bridges` counts extruding Bridge feature blocks, not individual strands. A span touching an anchor can pass. A bridge label alone cannot excuse an entirely floating stroke. A gap accepted here does not prove adhesion, two good endpoints, a safe span or removable supports. A single nearby contact can hide partial overhangs or a poor seam start. The scan uses planar P2S paths and Studio's feature, width and layer annotations; it is not a general G-code interpreter or structural simulation.

## Independent checks

Compared raw tool selections, flushes, feature-specific E sums, heights, waits and header durations with the report on Studio 02.09.02.65 slices. Examples:

| Plate | Seconds | Grams | Changes | Purge / tower / support (g) | Bridges | Height (mm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Poppy, sequential min-save | 8092 | 42.49 | 1 | 0.25 / 0 / 0 | 69 | 26 |
| Axolotl, together | 19398 | 95.05 | 105 | 40.97 / 9.66 / 0 | 77 | 25 |
| Defy, generic PETG p1 | 19766 | 199.94 | 0 | 0 / 0 / 0 | 44 | 66.75 |
| PLA cantilever, tree support | 1640 | 7.18 | 0 | 0 / 0 / 1.93 | 2 | 26 |

- Poppy: T0, T0, T1. 2108.608 mm of TPU and 11738.953 mm of PETG deposited; 80.2401 mm of PETG flushed. M190 S75 and a 90 s dwell precede layer 57. The 35 → 75 °C rise still reheats object 47. Commenting out just that wait in scratch blocked the plate.
- Together: 53 × 80.2401 mm at 1.27 g/cm³ and 52 × 177.526 mm at 1.26 g/cm³ give 40.9679 g of purge. M140 S70 has no wait before layer 2. Inserting M190 S70 in scratch removed that blocker, not the reheat warning.
- Defy: 65454.313 mm at 1.27 g/cm³. The available plates contained no programmed pause. Injecting M400 U1 after M73 L65 in a scratch copy blocked layer 65, line 346000. A different plate, the S1 easel, has real isolated wall loops at layers 525 and 549 (lines 358781 and 378742).
- Cantilever: 582.35009 mm of support plus 55.90070 mm of interface at 1.26 g/cm³. The plate includes 9288 extruding arcs. The interface ends at Z19.8 and the next model layer above it prints at Z20.2 with a 0.2 mm layer and a 0.2 mm gap.

Across 137 single-plate axolotl and stand packages, header seconds matched Studio's XML predictions and calculated mass differed by at most 0.01 g. Eleven multi-plate packages were excluded. Three plates failed the bed-wait check and four easels failed the floating-start check. These are file checks, not printer measurements.
