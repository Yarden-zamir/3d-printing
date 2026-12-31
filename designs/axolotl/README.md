# Articulated axolotl

**For the selected G / Poppy, see [POPPY.md](POPPY.md).** Use its own plates and slices, including the two black gill combs. For F / Mochi, see [MOCHI.md](MOCHI.md). The older builds below have different face and gill assemblies.

Original geometry. Nothing was taken or measured from the MakerWorld model we printed before. Our own photo of the broken toy was used to understand the failure.

The body prints linked, belly down, in black PETG. Three parts press in from below, in this order:

1. **Pupils** (black PETG): two pupils on one bar. They slide up into the face block.
2. **Face** (red TPU): one block that carries the red eye rims and shows through the mouth. Its shoulders are wider than the eye openings, so the eyes cannot be pulled out from above.
3. **Gills** (red TPU): one plate with all six gills. It goes in last and closes off both other parts.

The PETG to TPU bond carries no load, because the parts are never printed together.

`v1/` keeps the first version: plain red eyes, flatter head, lower tail fin. The joints are the same in both.

The face follows what research and character designers agree on: big eyes, a high forehead, a round head, a small mouth and short, thick limbs. Two red cheek dots were tried and dropped, because they read as a second pair of eyes. `FACES` in `model.py` holds the options; `faces.py` renders them side by side.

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
B="uv run --no-project --python 3.13 --with bpy --with numpy"
sh facesheet.sh                                  # face options, needs an NVIDIA GPU
$B video.py out/film face,turn,walk,curl,press,end   # film frames
$B --with manifold3d --with trimesh videocheck.py    # clashes and floor contact in the film poses
sh film.sh                                       # captions, fades and the finished film
```

All sizes sit at the top of `model.py`. `gap` in `Joint` is the joint clearance.

## Print order

1. `test-black` (9.7 g) and `test-red` (0.5 g). One, two and three dots mark the 0.30, 0.40 and 0.50 mm joints. Use the smallest gap that frees with a light twist. The block and tab test the gill press fit.
2. `black` (38.4 g PETG, with the pupils) and `red` (6.0 g TPU).
3. Push the pupils up into the face block, push the face block into the head until the eyes stand proud, then slide the gill plate in behind it.

Settings: P2S, 0.4 mm nozzle, textured PEI, 0.2 mm layers, 3 walls, 10 % gyroid, no supports, no brim. PETG stays at 255 C, flushing included.

## New faces, five options

`variants.py` builds faces A to E on the same joints; `model.py` still builds the current one. Red stays separate, with no color change.

```sh
sh run.sh variants.py 0.15       # parts in out/faces-v3/parts, in their assembled position
sh run.sh variants_check.py      # assembly, wall and turning checks
sh run.sh variants_layers.py     # layers that start in the air
sh variants_compare.sh           # out/pictures/faces-v3
```

Order: eye fork from below until the eyes snap out, black gill cores into the red gill plate, fold the plate, slide it in, press the hands on.

