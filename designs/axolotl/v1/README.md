# Articulated axolotl

Original geometry. Nothing was taken or measured from the MakerWorld model we printed before. Our own photo of the broken toy was used to understand the failure.

The body prints linked, belly down, in black PETG. Two red TPU parts press in from below:

- **Face**: one block that carries both eyes and shows through the mouth. Its shoulders are wider than the eye holes, so the eyes cannot be pulled out from above.
- **Gills**: one plate with all six gills. It goes in last and closes off the face block.

The PETG to TPU bond carries no load, because the parts are never printed together.

## Build

```sh
sh run.sh model.py 0.2     # parts, about 15 s
sh run.sh check.py         # meshes, gaps, motion, capture, press fit, overhangs; exits 1 on a problem
sh run.sh plates.py        # plate layouts
node slice.mjs out/slices  # local slices, new folder each time
python tally.py            # grams, changes and time per candidate
sh run.sh joints.py 0.6    # joint strength comparison, several minutes
sh run.sh figures.py
uv run --no-project --python 3.13 --with bpy --with numpy render.py pressed out/pictures 40
```

All sizes sit at the top of `model.py`. `gap` in `Joint` is the joint clearance.

## Print order

1. `test-black` (10.4 g) and `test-red` (0.5 g). One, two and three dots mark the 0.30, 0.40 and 0.50 mm joints. Use the smallest gap that frees with a light twist. The block and tab test the gill press fit.
2. `black` (36.5 g PETG) and `red` (6.6 g TPU).
3. Push the face block in from below until the eyes stand proud, then slide the gill plate in behind it.

Settings: P2S, 0.4 mm nozzle, textured PEI, 0.2 mm layers, 3 walls, 15 % gyroid, no supports, no brim. PETG stays at 255 C, flushing included.
