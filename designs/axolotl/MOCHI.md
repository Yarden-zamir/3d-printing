# F · Mochi

A print candidate, not a physical fit or strength result. E is the original closed-eye comparison. G (Poppy, the laughing face with black veins) is a visual alternative, not the sliced design. The seven joints come from the same `model.py` as E.

## Files to use

- `out/pictures/petal/compare-phone.png` and `out/pictures/petal/F-portrait.png`. These are renders, including the dim-light comparison.
- **Black PETG:** `out/plates/black/linked.stl`. Keep the eight linked shells in this one file, belly down. No pupils or cores needed.
- **Red TPU:** `out/plates/red-set.stl` contains all six shells in print orientation. The individual meshes in `out/plates/red/` are the same six, not extras. The stamp prints on its back, the gills flat, the four palms socket-down.
- The files in `out/petal/F/` are in **assembly** coordinates, not print poses. The two local slices are `out/mochi/{black,red}/<color>.gcode.3mf`. No supports, glue or filament swaps. Slicer: P2S, textured PEI, 0.4 mm nozzle, 0.2 mm layers, three walls and 10% gyroid.
- At this revision, Bambu Studio reports **35.51 g / 1h 44m 8s** PETG and **7.17 g / 31m 43s** TPU for AMS. Those are estimates, not measured consumption. No hardware state was queried.

## Fit order

1. Seat the red **stamp** from the belly with the marks facing the nose. Start it about 4.65 mm aft of its final position. Push it up into the empty pocket, then towards the nose until both arcs and the grin fill their windows. Don't force the marks past the chin vertically.
2. Slide the one-piece **gill plate** into the remaining slot, ribs toward the face, tilted 26° back from vertical. Press up and toward the tail along the slot, holding the root rather than pulling on the tips. The ridges seat in the cheeks and the plate blocks the stamp. No folding or extra combs.
3. Match each **paw** opening to the wrist stem; press down over the flared peg. The front pair (`paw-1`) angles slightly forward, the back pair (`paw-3`) slightly back. Avoid levering against the links. Check retention before handling as a toy: small parts can detach.

## Rebuild locally

Use this directory, a clean output tree and the installed profiles used by `slice.mjs`. The original `plates.py` rebuilds the same staging directory for older designs; **do not mix its outputs** with Mochi's. Use a new slice folder on a rerun.

```sh
sh run.sh base.py                    # build E for the comparison, plus the camera layout
sh run.sh petal.py FG 0.16           # exported in assembly pose
sh run.sh petal_plates.py            # print poses and the two single-material plates
sh run.sh petal_check.py             # out/petal/check-F.json
node slice.mjs out/mochi black       # local only, sequential to limit CPU
node slice.mjs out/mochi red
sh run.sh petal_slice_check.py out/mochi
B="uv run --no-project --python 3.13 --with bpy --with numpy"
$B petal_render.py out/pictures/petal EFG 880 48 front three whole dim
$B petal_render.py out/pictures/petal F 2304 72 portrait
sh run.sh petal_sheet.py             # Windows Segoe UI; renders use OPTIX
```

## Reading the checks

- `out/petal/check-F.json`: all 14 assembled solids and the plate STLs. Intersections at rest, straight paths for the face and carrier, geometric snap interference and 1 mm pull controls. Joint sweep and capture tests reuse `check.py`; 100 full-body poses include the pictured poses, uniform curls, alternating extremes and randomized turns. A press value estimates geometric squeeze, not force.
- Slice every shell in its print orientation at the layer midpoints. Flag an island over 0.02 mm² with under 0.01 mm² contact. For overhangs, measure the largest inscribed diameter in material more than 0.36 mm beyond the preceding layer (4 mm PETG / 2 mm TPU limits). This is **not** the length of a bridge extrusion. The smile roof crosses about 6.8 mm.
- `out/mochi/verified.json`: check the packaged toolpath against the loose G-code, the input STLs against the staged meshes, the two filament totals, the six red first-layer groups and toolpaths in both eyes and the mouth above the stamp base.
- Test on actual material: PETG bridge sag and joint release, TPU compression and retention (especially when grabbed by a gill), and whether the chosen face still reads warmly at arm's length. E's old slot coupon does not test this stamp or carrier. A thicker TPU carrier is not proof of higher strength.
