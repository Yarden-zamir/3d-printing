# The playground

**Play** in the menu opens the desk with the Flexi Dragon, and **Other model** there changes the print. The home page, the mark on each card and **Play with it** on a model page lead there too. The print lies on the desk in the filaments that the visitor chose. Drag it, lay it on 17 things, pin it and pull, drop it from up to 3 m, let a weight fall on it. Everything also works from the keyboard; `?` on the desk lists the keys. A person of 175 cm stands behind the desk for scale. Nobody needs a login to play. Every model has it. It is a simulation with rough numbers, and the page says so.

`#play` and `#play/<id>/<filament>` are its addresses. While the desk is open, the page shows them as `/?play=<id>#play/<id>`: a login in front of a private copy drops the part after `#`, and the query brings the visitor back. `playful` in `app.js` lists the first models, and the first of them opens from the menu.

Nothing of it loads before somebody goes there. Then come `play.js`, `play.css`, the engine `rapier.wasm` and one small file for the model, about 1 MB together. The shape itself is the public one that the page already has. The offline copy has no playground.

## Make the data of a model

```sh
node tools/play.mjs <id>          # writes media/play/<id>.json; needs uv
node tools/play.mjs --all         # after a change of the tool; raise MAKER in tools/play-data.mjs
node tools/play.mjs --look <id>   # lists the pieces of the mesh, writes nothing
node tools/play-check.mjs <id>    # lays, lifts, shakes and drops it
```

Run it after the interactive previews of a new or changed model. The build stops when the data does not belong to exactly this shape, weight and notes. The tool reads only `media/previews`, so nothing private can get into the data.

A model in one piece needs no notes. It gets up to 28 convex solids, its real weight, and every place where it could break.

## A model that moves

Most models that move need one command and a look:

```sh
node tools/play.mjs --suggest <id>   # finds the parts that can move and writes data/play/<id>.json
```

It knows two kinds: links of a chain, and rings that lie in each other. The ranges come from the shape: the tool turns or slides a part until it runs into its neighbor. Against our own Poppy this gave 24 to 27° where her design stops at 22.5 to 24.5°, so it keeps 15% back. Then run the two commands that it prints, and try the model on the page. A hinge that is fused in the mesh, or parts that we put together only for the picture, still need notes by hand.

`data/play/<id>.json`, in mm and degrees. The frame has z up, the middle of the model at x = y = 0 and its lowest point at z = 0. Use `--look` to read places in it.

| Field | Meaning |
| --- | --- |
| `undo` | Turns that take back the display pose, in order, such as `[["x", -38], ["x", 90]]` |
| `grams` | Real weight. Without it: the slice estimate, else 0.75 g for each cm³ |
| `parts` | Name → the middles of its mesh pieces, `{"head": [[x, y, z]]}`, or the numbers of the pieces from `--look`. Any other piece joins the nearest part |
| `joints` | `{"a": "head", "b": "link-1", "at": [x, y, z], "pitch": [-6, 41], "holds": 42}` |
| `split` | Cuts a piece that holds two blocks: `{"piece": 6, "axis": "x", "at": 0}`. The half above gets the next free number |
| `ghost` | `true` when parts lie in each other. Their filled solids then do not push each other |
| `opener` | For a bottle opener: `bar` lies on the cap, `tab` sits under its skirt, `hand` lifts. Adds a bottle, a cap and **Open it** |
| `thickness` | `{"made": 2.4, "from": 0.6, "to": 4}` adds a slider. Only for a flat model of one part |
| `breaks`, `crack` | From a real calculation: where it breaks, such as `[["x", -19.2]]`, and how much the corner there raises the stress |
| `crease` | Faces that meet at less than this angle look round, 40° unless you say less |
| `solids` | The most convex solids for each part, 3 unless you say more |

`yaw` turns about z, `pitch` about y, `roll` about x. `slide` moves along z, in mm, and `drag` is its friction in N. A range can be `"measure"`. An axis without a range is locked; a joint without any range is a firm connection. `holds` is the force in N at which it comes apart; see [Strength](#strength) for the value without it. `hang` is the angle at which a limb already hangs when the print is laid over something narrow. Dropped with its arms flat, a toy slides off before they open.

Three short forms read the parts from the mesh, for prints in one piece whose parts are separate:

- `"nested": {"slide": "measure"}` takes rings that lie in each other, from the inside out.
- `"links": 36, "find": {"yaw": "measure"}` takes the 36 largest pieces as links and finds the joints where two of them come close. `glue` names pieces that are large and no links, such as horns.
- `"bands": {"along": -43, "width": 11, "yaw": [-9, 9]}` cuts a skin of many loose scales into slices across the body.

| Model | How it moves here |
| --- | --- |
| Flexi Dragon, Articulated Axolotl | Each link of the mesh. Joints and ranges measured from the shape |
| Poppy Flame | The joints of her design: the back curls down 41° and up 6°, the arms hang. Forces from `lab/verify`, lowest estimate. Notes come from `designs/poppy/light.py` |
| Poppy | Side hinges of 22° from her design. Up, down and twist measured |
| Curved Star | 24 rings that slide about 2.6 mm each, so the handle pushes it 6 cm out to either side |
| Infinity Cube | Eight blocks on eight hinges, as in the print. Four of them are fused in the mesh, so `split` cuts there |
| Flexi Pangolin | 15 slices. The print has about 150 loose scales; one body each would be too slow for a phone |
| Bottle card | One part. On the cap only the lever counts: the cap opens at its force, or the card breaks first. The limit is that of the 3D result in `designs/bottle-card` |
| Drop plate | One rigid part. Its strength in a fall comes from `designs/plate/drop3d.py`, not from here |
| Defy stand | Five parts that hold together until the force is too much. The forces are estimated |
| Card Holder | Rigid. We put its parts together only for the picture, so the mesh does not show how they move |

## Bending

A print of one part that gives way more than 5 mm under 1 kg at its end is cut into 8 to 16 slices along its long side, with a spring between each two. The spring follows from the real section and the stiffness in `lab/verify/materials.json`, as in a beam (`flex.js`). A test compares it with the formula. So a card or a phone case bends, in TPU by far, and a thick figure stays stiff. The surface is one skin over the slices. It bends along the long side and twists, not across it.

The links of a toy with joints stay stiff in every material. Only their joints move.

## Strength

The tool measures each flat section through a part. At a hit or a pull the page works out the force and the bending that the section must carry, from the motion of both sides and the contacts. A falling weight counts also when the print itself does not move. It breaks above the **low** strength in `lab/verify/materials.json`: along the layers, or between them for a section across z. Infill carries nothing, but anything up to 3.5 mm counts as solid wall.

A joint comes apart at `holds`. Without a value it holds 2 N for each MPa between the layers: about 25 N in PETG and 60 N in PLA. A bend past its stop counts too, with 1 cm of lever. That is how a toy breaks in the hand.

Yarden compared the first version with real prints on 1 January 2027: the real axolotl broke easily, these hardly. So the numbers changed, and the tests keep both ends: steel from 40 cm breaks a stiff print, and laying one down never does. Still our own guesses, at the top of `physics.js` and in `materials.js`: the share of a knock that loose links pass on (`SLACK`), the size of a dent (`PATCH`), how much a soft plastic takes off a hit (`soft`), how much a sharp corner adds in a stiff one (`crack`), and grip and bounce. Never use a result from here as evidence for strength; that is `lab/verify`.

## Tests

`npm test` checks that all data fits its shape, and lays, shakes and drops every model with joints. It fails when a joint opens by 0.6 mm, passes a limit by 8°, never comes to rest or falls through the floor. It also checks the force at which a bar and a joint break. `npm run test:play` uses the page in a browser: what loads and when, colors, mouse, touch, breaking, every way in and out, reduced motion, a missing engine, and a private copy that refuses each file without the login.
