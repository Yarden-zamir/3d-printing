# Poppy, a long axolotl

Articulated axolotl: black PETG body, red TPU gills, face, hands and tail fan. Happy closed eyes, feathery gills, arms that hug.

**State: Flame, chosen, as printable parts, reviewed twice. Test piece first.** `shape.py` is the skin of all characters, `real.py` makes Flame printable with the same skin. Nothing was printed yet.

## The printable Flame

```sh
U="uv run --no-project --python 3.13"; G="--with numpy --with scipy --with scikit-image --with trimesh --with networkx"; A="$G --with manifold3d --with rtree --with fast-simplification --with shapely"
$U $G designs/poppy/real.py 0.25       # out/real, all parts in the assembled pose
$U $A designs/poppy/gaps.py            # every hinge through its range
$U $A designs/poppy/fit.py             # can each piece be put in, does a layer start in the air (needs plate.py first)
$U $A designs/poppy/strength.py        # input for lab/verify, one folder per joint
$U $G designs/poppy/plate.py; node designs/poppy/slice.mjs <new name>      # two plates, sliced here, nothing is sent
$U $G designs/poppy/coupon.py             # test piece for the filament locks, after plate.py
$U --with numpy --with opencv-python-headless designs/poppy/paths.py designs/poppy/out/slices/<name>/*.3mf   # does a line start in the air
$U $G designs/poppy/explode.py         # then look.py <out/explode> steps
```

- Black PETG, one plate: head, seven links and four arms print as one moving chain; beside it four flame pins. Red TPU for AMS, second plate: gills with black veins, eyes, mouth, back flames, fan, hands.
- Spine: a ball in an open cup per joint, as in the version before. The pivot lies 1.5 to 2.4 mm before the seam, so no ceiling hangs over the cup. Gap 0.46 mm, wider on the first layers.
- Arms: an eye round an axle in the body.
- Back flames: a foot with a groove in both flanks slides into a rail from the seam behind, while the next link hangs down. The last 3 mm jam, a 0.38 mm ridge in the rail clicks into the foot, and straightened the next link closes the rail. No lock piece.
- Gills: one M3 x 8 each from the belly, beside the root. The seat is a cone along the screw, made for a countersunk head, which ends 1.7 mm above the desk. A flat head of up to 2 mm stays 0.3 mm inside, a taller one sticks out.
- Eyes, mouth, fan: one piece of 1.75 mm filament each from the belly, in holes with three flats. No glue.
- Hand: the red hand comes down over a black middle; the flame pin goes through both and hooks under a ledge.

### Loose pieces

25 in all, 31 before the rails: 19 printed, 4 pieces of filament, 2 screws. The head, seven links and four arms are one piece from the printer.

| Piece | Why it is not one with another |
| --- | --- |
| 5 back flames, fan | red over black in the same layers: a colour change in each, near 80 changes, and red TPU does not bond to black PETG. Each sits on its own link |
| 2 gills | red, lean back 30 degrees, print flat; one piece across the head would need a slot through it |
| 2 eyes, mouth | red, far apart on a curved face. One insert from the belly needs a hollow head with a 30 mm ceiling |
| 4 hands | red, round the black hand |
| 4 flame pins | black on red, and they are the lock of the hands |

### Put together

Filament: eyes 2 x 18.7, mouth 7.4, fan 10.2 mm. Cut a little long, trim flush. Not a toy for small children.

1. Free the chain: bend every joint and swing every arm.
2. Trim the four ears off each pin without touching the hooks. Cut the thin skin under the flame hole of each red hand out completely.
3. Back flames, small to large from front to back: let the next link hang down, slide the flame in from the seam until it clicks.
4. Only then the fan, from behind, and its filament.
5. Gills into the cheeks, one screw each. Stop when the head touches: the thread is plastic.
6. Eyes and mouth, filament from the belly.
7. Red hand down over the black one, then the flame pin until it clicks.

Print `test-black` and `test-red` first. They are cut out of the real parts and try every joint that is a guess: gill and screw, eye and filament, flame and rail, hand and pin, vein. The small block has filament holes of 1.72, 1.80 and 1.88 mm, one to three dots. The right one takes the filament with a firm push and does not let it slide out. Set `WIRE` in `real.py` if it is not 1.80.

## Build

```sh
U="uv run --no-project --python 3.13"
$U --with numpy --with scipy --with scikit-image --with trimesh designs/poppy/shape.py bloom,night 0.35
$U --with bpy --with numpy designs/poppy/look.py bloom hero,side,face,front,hand 48   # needs an NVIDIA GPU
$U --with pillow designs/poppy/sheet.py      # needs those pictures of all six characters
```

`look.py` also takes a folder with `model.json` and STL files; its pictures are named `now`. The `palm` view needs a hand mesh in `out/palm.stl`. Run several studies at the same time, at most three `look.py`.

## Play with her

```sh
$U --with numpy --with scipy --with networkx --with trimesh --with fast-simplification designs/poppy/sim/pack.py flame   # after shape.py flame 0.35
node designs/poppy/sim/build.mjs flame     # out/sim/flame.html, one file, opens without a network
node designs/poppy/sim/serve.mjs           # the same page on http://127.0.0.1:4177/
node designs/poppy/sim/check.mjs flame 0   # and 1: two halves, side by side. Every thing twice, then lifting and shaking
node designs/poppy/sim/try.mjs             # real mouse in a real browser, with pictures
```

17 things to lay her on are in `sim/world.js`. The hinges are the plan of the version before: the spine bends only down, 41°, and back 6°; arms swing from flat to 104°. Friction 0.45, 78 g, no friction in the hinges. Parts of her own body pass through each other, except head and tail. It shows how she lies and hangs, not strength, fit or grip.

Rapier: limits work on impulse joints only, multibody joints ignore them. Thin walls must be solid pieces, or she gets stuck in them.

## Round 2: characters on shape A

Yarden liked A of round 1 most: 200 mm long, body 38 mm wide, short round snout, open smile. All six keep that body. `V` in `shape.py` holds the sizes, `gill`, `tail`, `extras` and `MARK` the characters.

| | Length | Gills | Tail | Back | Hand |
| --- | --- | --- | --- | --- | --- |
| bloom | 205 mm | poppy petals with a dark foot | opening flower | black crest | poppy flower |
| night | 190 mm | rays with stars | crescent moon | red stars and dots, no crest | star |
| veil | 214 mm | rippled ribbons | long fork | wavy black crest | drop |
| fern | 206 mm | curled fronds | leaf with veins | black crest | curl |
| coral | 209 mm | branches with beads | sea fan | red beads | ring |
| flame | 209 mm | tongues of fire | flame | red flames | flame |

Night sleeps: the eye arcs point down.

## Round 1: proportions

A 200 mm, B 226 mm with a long flat snout and a wide smile line, C as B with flank folds. B and C are in the store as `axolotl/poppy-long-b` and `-c`, and in the first commit of this folder.

## Decisions

- Flame, with its flame mark on the hands. The mark becomes the head of the pin that holds the hand on the arm, if that fits well.
- Shape A. Longer, slimmer, a more elongated face, less extreme toy style and no heart.
- One crest line or one row of pieces runs into the tail fan, cut by the joints, so that the links do not look like equal rings.
- Raised freckles on the skin were tried twice and dropped: they look like warts.
- Curled hooks on the back were dropped: they would catch on things. Tips of flames, ribbons and the moon are rounded.

## Open points

- Calculated strength with the lowest material values: spine 35 N or more, shoulders about 30 N (20 wanted). Runs that did not settle: joint 6 (44 N straight) and the last one of the front shoulder (35 N before). No physical test.
- Not tested in plastic: size of the filament holes, grip of filament, screw and rail, the snap of the pins, peel of the veins, sag of the 9 mm axle bridges.
