# G · Poppy

[Front and three-quarter views](out/poppy/pictures/poppy.png) · [Black plate](out/poppy/pictures/plate-black.png) · [Red plate](out/poppy/pictures/plate-red.png) · [Assembly](out/poppy/pictures/assembly.png)

This is the laughing face with the wavy red gills and black veins. The pictures use the actual slicer input meshes. The plates are locally sliced and checked, **not physically tested**. Do not mix them with F / Mochi or the earlier slot coupons.

## Two separate plates

| P2S, textured PEI | Plate STL | Packaged toolpath | Estimate | Layers | Bed / nozzle |
| --- | --- | --- | --- | ---: | --- |
| Black PETG | [Linked body + 2 combs](out/poppy/plates/black-set.stl) | [Black](out/poppy/slices/black/black.gcode.3mf) | 35.89 g · 1h 47m 13s | 130 | 75 / 255 °C |
| Red TPU for AMS | [Gills + face + 4 paws](out/poppy/plates/red-set.stl) | [Red](out/poppy/slices/red/red.gcode.3mf) | 6.40 g · 31m 51s | 56 | 35 / 230 °C |

Both use a 0.4 mm nozzle, 0.2 mm layers, three walls and 10% gyroid. No supports, glue or filament changes within either plate. The black estimate includes both combs. An estimated 70 g on the spool gives about 34 g nominal margin, not a measurement.

The individual files in `out/poppy/plates/{black,red}/` are the same objects as the two plate STLs, **not extras**. Keep the eight body shells linked, belly down. Combs, gills and stamp print on flat backs, paws with sockets down. The files in `out/petal/G/` are in assembly coordinates, not print poses.

## Assembly

1. **Face first.** With the belly up, point the red marks toward the nose. Lower the stamp into the pocket about 4.65 mm back from its final position. Slide it toward the nose until the two eyes and mouth fill the windows. Do not force the marks straight through the chin.
2. **Fit the black combs while the gills are loose.** Lay the TPU plate grooves up. Match the mirrored combs, flat backs into the grooves. Seat each common root first, then push each of its three ends in individually, supporting the red underneath. Check that all six ends stay seated.
3. **Slide in the complete gill plate.** Black side toward the nose, follow the belly slot 26° from vertical toward the tail. Press at both roots, not on the tips. The two cheek snaps retain the plate, the head traps the black roots and the plate blocks the face stamp.
4. **Turn upright and fit the paws.** The pair nearest the front of the red print plate goes on the front legs (`paw-1`); the far pair goes on the rear legs (`paw-3`). Match each notch to the wrist stem. Support the wrist and press the paw straight down over its flared peg.

## What changed from the chosen picture

- Kept the 26 mm head, eye arcs, open laugh, wavy gill outline and seven joints. The speck by the right eye was a highlight on a sharp triangulated edge, not a second hole or a dent. A small roundover on the outer window rims removes the isolated glint without changing the stamp.
- The original upper black branch separated from its root in the first-layer cross-section. Each side now has a continuous spine and a 1.80 mm base instead of 1.45 mm. The tips are slightly fuller, and the red scallops have a little more material around the grooves.
- A short concealed flare locks each end under the TPU lip. A continuous flare would have put much more of the groove under load at once. These locks and the captured roots do not depend on a PETG–TPU bond.

## Evidence and limits

- [Geometry checks](out/petal/check-G.json): 16 watertight, consistently wound solids. Zero seated overlap, clear stamp insertion and clear passage of the fitted combs through the cheeks. Intended squeeze: 0.270 mm at the gill snaps, 0.242 mm at the wrists and 0.210–0.211 mm at the six vein locks. No press outside the locks or cheek snaps. Seated minimum gap: 0.117 mm from comb to TPU, 0.138 mm from comb to head.
- Each comb still connects all three ends after a 0.85 mm inward offset on all nine base layers. Minimum measured tip diameter 1.777 mm; TPU wall around the buried locks at least 0.935 mm in sampled sections. Lifting the combs 1 mm would intersect 5.21 mm³ of TPU and about 19.2 mm³ of head per root. This shows capture, **not** the force needed to insert or remove them.
- Seven joints: 0.383–0.390 mm rest gaps, no collisions through ±20° or in 100 assembled poses. Stops at 22.5–24.5°. No unsupported starts in the layer scan (islands over 0.02 mm² with less than 0.01 mm² contact). Largest inscribed unsupported width beyond the previous layer's 0.36 mm allowance: 3.74 mm PETG and 1.50 mm TPU, below the 4 and 2 mm limits.
- **Mouth roof:** the clear gap across the face wall is 4.39–4.74 mm at the Z 9.1 mm layer midpoint and closes at 9.3 mm. The G-code overhang walls span 7.03, 6.23 and 4.05 mm laterally at print heights 9.0, 9.2 and 9.4 mm. These are wall extents, not the length of the bridge.
- [Slice checks](out/poppy/slices/verified.json): Bambu Studio 02.09.02.65, no warnings. The packaged G-code matches the loose toolpaths and the slice inputs match the staged parts. All six vein tips have extrusion on all nine base layers. With the slicer's nominal line widths, the flares are 0.394–0.412 mm wider than the groove entrances. In the seated position, each groove is at least 0.278 mm wider than its insert at the same sampled cross-section. These are total widths, not per-side values.
- Bed targets hold from the first layer onward. The red preparation command uses T240 P230; the red print temperature is 230 °C. Both toolpaths have conditional Traditional timelapse commands at every layer. **Enable Traditional at send time** for any authorized print; the commands alone do not start recording. No hardware status was queried.
- **First print:** check the mouth roof for sag, the windows for clean edges and the links for free motion. Check actual snap effort and retention after repeated flexing, particularly at the six ends and both roots. Do not lift by a gill. Small parts can detach; this has not been tested for child safety.

## Rebuild locally

From this directory with a fresh output tree, the installed P2S profiles, Windows Segoe UI and OPTIX for renders. Keep the G argument and the `--poppy` switches. Run the two local slices separately; existing color directories are intentionally refused.

```sh
sh run.sh petal.py G 0.16
sh run.sh petal_plates.py G
sh run.sh petal_check.py G
node slice.mjs out/poppy/slices --poppy black
node slice.mjs out/poppy/slices --poppy red
sh run.sh petal_slice_check.py G
uv run --no-project --python 3.13 --with bpy --with numpy poppy_art.py 1640 48
sh run.sh poppy_sheet.py
```
