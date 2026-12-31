# Choosing a slicer for Carl

**Use Bambu Studio CLI for the final slice.** Its existing P2S export preserves the intended material order and a custom bed-temperature wait. Keep OrcaSlicer as a second opinion, not a silent fallback. Both can export without meshes. Neither a successful exit nor the selected profiles prove that the G-code requests the right temperature and waits for it.

Use a rectangle packer only to propose placements. Check every part, the print order and the toolhead clearance before accepting a layout.

## What worked on the P2S

Local evaluation, 2026-12-31. Studio evidence comes from installed resources and two existing CLI exports. Only OrcaSlicer and the packing library were exercised. No GUI, printer or account access. Times and weights are **slicer estimates for different shapes**, not a speed comparison.

### Bambu Studio 02.09.02.65 · installed BBL profiles 02.09.00.89

- The P2S 0.4 mm machine (`GM049`) resolves to 256 × 256 × 256 mm. The 0.20 mm Standard process is `GP155`. Resolve `inherits`, then `include` in order, then the leaf, as in [the single-part example](../../tools/slice.mjs). Includes supply the machine and filament-change scripts.
- The private `one_plate.py` / `one_plate.mjs` example prepositions two STL groups. It passes `--load-filament-ids 1,2`, disables arrange and orient, and sets `print_sequence` to `by object`. Both Poppy exports report textured PEI, 8,092 s, 42.49 g and one change: TPU for AMS (`GFU02`) → Generic PETG (`GFG99`). The tool lines are `T0 T0 T1 T65535`; the last is not another material.
- The G-code requests `M190 S35` for TPU. The **custom** change script adds `M190 S75` and a 90 s dwell before `T1`. This is not proof that stock profiles wait, or that reheating the first part is safe.
- Comparing the saved inputs with the installed resolved presets found 6 changed process fields, 1 TPU, 6 PETG and 1 machine field. Yet `different_settings_to_system` contained four empty strings. Profile names alone cannot reproduce this job.

### OrcaSlicer 2.5.5 · Windows x64 portable

Two 20 × 12 × 2 mm boxes, centred at (128, 48) and (128, 208) mm, Z minimum 0. Same machine, process family, filament order and bed targets. No custom warm-up script.

| Test | Observed in the exported settings and G-code |
| --- | --- |
| Bed in the process JSON and colours in inherited filament JSON only | Exit 0, but **High Temp Plate**, `#F2754E` and `#FFFFFF`. |
| Explicit bed and colours, default `by_highest_temp` | Textured PEI, correct colours, TPU layers 0–9 then PETG 10–19. **Waited at 75 °C from the start**, despite targets of 35/75 °C. |
| Add `--bed-temperature-formula by_first_filament` | Waited at 35 °C, then issued `M140 S75` after `T1` **without** `M190 S75`. Both formulas reported 1,005 s, 1.11 g and `bed_temperature_too_high_than_filament`. |
| Vary the PETG temperature limits | The change command `M620.10 A1` used `T270 P255` with stock limits, `T260 P255` with a 260 °C range cap, and `T255 P255` with an explicit 255 °C flush. Check more than the printing temperature. |
| Reverse IDs to `2,1` under the default formula | PETG first; 1,010 s, 1.22 g. **Byte-identical** `project_settings.config` to the forward case. |
| By layer instead of by object; separately, IDs `1,3` | Rejected incompatible nozzle temperatures; rejected unknown third filament. Neither produced a sliced archive. |

Repeat slices in fresh directories matched on effective settings and G-code after removing only the generated timestamp line. The original bytes differed. Orca labelled inherited overrides, but did not emit Studio's `result.json`. Read `OrcaSlicer-Version` first: this export also claims `X-BBL-Client-Version=02.08.01.55`.

<details>
<summary>Reproduce the Orca probe in empty scratch space</summary>

1. Use [the official release](https://github.com/OrcaSlicer/OrcaSlicer/releases/tag/v2.5.5), `OrcaSlicer_Windows_V2.5.5_x64_portable.zip`. The downloaded SHA-256 matched GitHub: `19c4abb7d29fc779bdd40c5cd3c2e2ec4b9f02dec4ca3f14325f6677e58a4a3e`.
2. Copy the bundled `resources/profiles/{BBL,OrcaFilamentLibrary}.opc` into a fresh `datadir/system/`. Put each preset under `datadir/user/default/<type>/<name>.json`. Loose inherited files outside the bundle failed resolution. Set `type`, `name`, `from: "user"`, `version: "2.5.5.0"` and `inherits` on each.

| Type / name | Inherits | Overrides |
| --- | --- | --- |
| machine / Test P2S | Bambu Lab P2S 0.4 nozzle | None |
| process / Test 0.20 | 0.20mm Standard @BBL P2S | Textured PEI Plate, by object, 3 walls, 10% gyroid, no brim or supports |
| filament / Test TPU | Bambu TPU for AMS @BBL P2S | `GFU02`, `#C12E1F` |
| filament / Test PETG | Generic PETG @BBL P2S | `GFG99`, `#161616`, initial and later textured bed 75 °C, nozzle range capped at 260 °C, flush temperature 255 °C for all three variants |

3. Use absolute paths. Pass machine then process to `--load-settings` and TPU then PETG to `--load-filaments`, each as one semicolon-separated argument. Use `--datadir` and a new `--outputdir`. For the explicit case add `--curr-bed-type "Textured PEI Plate" --filament-colour "#C12E1F;#161616"`.
4. Slice both boxes in order with `--load-filament-ids 1,2 --arrange 0 --orient 0 --enable-timelapse --slice 0 --min-save --export-3mf test.gcode.3mf`. Repeat without `--min-save` as a negative control.

</details>

## Placement test

Tested [rectpack 0.2.2](https://pypi.org/project/rectpack/0.2.2/) with `newPacker(pack_algo=MaxRectsBssf, sort_algo=SORT_AREA, rotation=...)`. For a 4 mm edge margin and gap, use one 252 × 252 bin, add 4 mm to both part dimensions and offset returned origins by (4, 4).

- Input in mm: 160 × 100, 100 × 160, 140 × 80. Without rotation, `validate_packing()` passed **with the middle part missing**. With 90° rotation enabled, all three fit at (4, 4), (4, 108), (168, 4). Independent checks confirmed the margins and gaps. A 248 × 248 square fit; a 249 × 10 strip did not. Compare returned IDs with all requested IDs.
- XY fit is not sequential clearance. In Orca, a 4 mm Y gap passed with two 2 mm boxes. Raising only the first to 40 mm triggered a collision error. At 76 mm gap the tall pair passed. The P2S profile lists 72 mm clearance radius, 36.5 mm distance to rod and 32.5/141.5 mm rod/lid heights. The observed gaps are not universal thresholds.

## What to verify at hand-off

1. Cache by ordered geometry, transforms, filament assignments, engine build, resolved profiles, scripts and overrides. Keep the exact archive hash for approval. Compare intended and exported settings, then check actual tools, flush temperatures and bed waits in the G-code.
2. Both engines left `3D/3dmodel.model` in **both** export modes. Full exports had two meshes in separate object entries. With `--min-save`, the root had empty resources and build, no other 3D entries and one intact plate G-code with matching embedded checksum. Reject build items, geometry or unresolved external parts anywhere in the package. This checks for re-sliceable content, not GUI behaviour.
3. Filament IDs describe slice inputs, not live AMS 2 Pro trays. Verify spool identity and slot mapping separately. Traditional timelapse still needs the send option; conditional camera commands do not enable it.
