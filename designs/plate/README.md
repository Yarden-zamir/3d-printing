# Drop plate

A plate of 200 mm, 17 mm high, that should survive a fall of 3 m onto stone. For the new ProFilament PLA Plus in Peacock Blue, the turquoise spool. Calculated, not printed yet.

**169 g, all solid.** The floor is 3 mm at its edge and 4 mm in the middle, the wall goes from 4.8 mm at its foot to a round rim of 3.6 mm.

## Does it survive?

Just, if its layers hold together like those of ordinary PLA. Not in every landing, if they are as weak as those of the weakest PLA Plus with a data sheet.

It lands at 7.7 m/s. Highest stress over 19 landings, from flat on the foot over the edge to upside down, each against a rigid floor:

| | Highest | Worst landing | Weakest PLA Plus | Ordinary PLA, low values |
| --- | --- | --- | --- | --- |
| Bending along the layers | 61 MPa | flat on its foot | 108% of its limit | 81% |
| Pull between the layers | 32 MPa | upside down, tilted by 4° | 136% | 103% |

Stress grows with the root of the height. So the weakest PLA Plus is safe in every landing up to 1.6 m, and ordinary PLA up to 2.8 m. From 3 m the weakest one still passes 13 of the 19 landings. The stresses are for a stiffness of 2900 MPa; for the shares they are scaled with its root, as in any elastic hit.

Weakest: [PolyTerra PLA+](https://cdn.shopify.com/s/files/1/0789/2979/files/PolyTerra_PLA_Plus_EN_V5.1.pdf), 49.5 MPa in bending, 20.7 MPa between the layers, stiffness 2232 MPa. Ordinary: 73 MPa in bending (Bambu PLA Basic, low end) and 30.3 MPa between the layers (`lab/verify/materials.json`), 2775 MPa. ProFilament publishes no values that we found.

## Why it looks like this

A thicker plate alone is no stronger in a fall: it is heavier too, and the stress depends on speed, stiffness and density. So the shape has to help.

- A thick middle: upside down, the rim stops and the floor swings on.
- A wide bend inside, and a wall that is thickest at its foot: that is where the layers would open.
- A low wall: 22 mm was a lever that broke the rim, 12 mm let the foot slam down.
- A rim without a bead: a thick one is stiff and cracks where its edge hits.

## Commands

- `uv run designs/plate/plate.py [floor] [wall] [crown] [rim]`: the shape, `out/plate.stl`.
- `node lab/slots.mjs uv run --project lab/verify python designs/plate/drop3d.py 3,4.8,1,3.6,24,17 <tilt> [height]`: one fall in 3D and in time. Tilt 0 is flat on the foot, 90 on the edge, 180 upside down. `--slap`: one edge lies already. `--fine 1.2`: a finer mesh, which changed the results by up to 9%.

Print it as it stands, 100% infill, no supports: the wall leans out by 45°. Hot and with little fan, because the bond between the layers decides.

## Not certain

- The strength of this filament. A small test bar, broken by hand with a scale, would settle it.
- Each number is the mean over a ball of 1 mm. A peak right at the contact grows with every finer mesh and says nothing. A small dent or chip at the rim is possible and not in the table.
- The calculation is linear and the floor is rigid. Wood or a carpet is kinder.
- One fall, new and at room temperature. PLA gets soft above 55 °C: no dishwasher, no hot food. Layers hold food and the filament has no food approval that we know, so it is no plate to eat from without a coating.
