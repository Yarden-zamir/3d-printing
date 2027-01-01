# The playground

**Play** in the menu opens the desk with the Flexi Dragon, and **Other model** there changes the print. The home page, the mark on each card and **Play with it** on a model page lead there too. The print lies on the desk in the filaments that the visitor chose. Drag it, lay it on 17 things, let it float, drop a brick on it, pull it apart with two hands. A person of 175 cm stands behind the desk for scale. Nobody needs a login to play. Every model has it. It is a simulation with rough numbers, and the page says so.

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

## Notes for a model that bends

`data/play/<id>.json`, in mm and degrees. The frame has z up, the middle of the model at x = y = 0 and its lowest point at z = 0. Use `--look` to read places in it.

| Field | Meaning |
| --- | --- |
| `undo` | Turns that take back the display pose, in order, such as `[["x", -38], ["x", 90]]` |
| `grams` | Real weight. Without it: the slice estimate, else 0.75 g for each cm³ |
| `parts` | Name → the middles of its mesh pieces, `{"head": [[x, y, z]]}`. Any other piece joins the nearest part |
| `joints` | `{"a": "head", "b": "link-1", "at": [x, y, z], "pitch": [-6, 41], "holds": 42}` |
| `solids` | The most convex solids for each part, 3 unless you say more |

`yaw` turns about z, `pitch` about y, `roll` about x. An axis without a range is locked; a joint without any range is a firm connection. `holds` is the force in N at which it comes apart; without it, that of a printed pin of 4 mm. `hang` is the angle at which a limb already hangs when the print is laid over something narrow. Dropped with its arms flat, a toy slides off before they open.

Two short forms read the links from the mesh, for prints in one piece whose links are separate:

- `"links": 36, "find": {"yaw": [-28, 28]}` takes the 36 largest pieces as links and finds the joints where two of them come close. `glue` names pieces that are large and no links, such as horns.
- `"bands": {"along": -43, "width": 11, "yaw": [-9, 9]}` cuts a skin of many loose scales into slices across the body.

| Model | How it moves here |
| --- | --- |
| Flexi Dragon, Articulated Axolotl | Each link of the mesh. Joints found, limits estimated from the look |
| Poppy | Seven side hinges of 22°, as measured on her design. She does not bend over a finger, like the print |
| Flexi Pangolin | 15 slices. The print has about 150 loose scales; one body each would be too slow for a phone |
| Infinity Cube | Four blocks and four links, folding one way. The halves of a block do not turn here |
| Defy stand | Five parts that hold together until the force is too much. The forces are estimated |
| Curved Star | Rigid. Its rings slide in the print, which needs exact hollow surfaces |

## Strength

The tool measures each flat section through a part. At a hit or a pull the page works out the force and the bending that the section must carry, from the motion of both sides and the contacts. It breaks above the strength in `lab/verify/materials.json`: along the layers, or between them for a section across z. A joint breaks at `holds`.

These are our own guesses, without a test behind them: a short hit may reach 2.5 times the slow strength (`TOUGH` in `physics.js`), soft plastics take off a part of it, and grip and bounce (`materials.js`). Walls count as solid as the mesh shows them, without infill. Never use a result from here as evidence for strength; that is `lab/verify`.

## Tests

`npm test` checks that all data fits its shape, and lays, shakes and drops every model with joints. It fails when a joint opens by 0.6 mm, passes a limit by 8°, never comes to rest or falls through the floor. It also checks the force at which a bar and a joint break. `npm run test:play` uses the page in a browser: what loads and when, colors, mouse, touch, breaking, every way in and out, reduced motion, a missing engine, and a private copy that refuses each file without the login.
