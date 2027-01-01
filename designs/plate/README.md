# Drop plate

A plate of 200 mm, 17 mm high, drawn for a fall of 3 m onto stone. If it survives one is not proven. For the new ProFilament PLA Plus in Peacock Blue, the turquoise spool. Calculated, not printed yet.

**169 g, all solid.** The floor is 3 mm at its edge and 4 mm in the middle, the wall goes from 4.8 mm at its foot to a round rim of 3.6 mm.

## Does it survive?

**The calculation cannot say.** In bending yes, between the layers it is a toss-up.

It lands at 7.7 m/s on a rigid floor. 25 landings were calculated, from flat on the foot over the edge to upside down:

| | Highest stress | Weakest PLA Plus | Ordinary PLA, low values |
| --- | --- | --- | --- |
| Bending along the layers | 61 MPa, flat on its foot | limit 56 | limit 75 |
| Pull between the layers | about 22 to 41 MPa in the worst landings, almost flat or almost upside down | limit 24 | limit 31 |

The range is the uncertainty of the method, not of the plastic: the same fall gives other peaks with another mesh or time step. At 174° it was 48 MPa with steps of 0.03 ms, and 22 to 31 with smaller ones or a finer mesh. At 178° 41 MPa stayed, on one mesh. An earlier version of this page said that ordinary PLA survives up to 2.8 m. That was wrong: it came from too few landings.

Six other shapes, a few mm thicker, thinner or lower and 166 to 189 g, were each above 90% of the limit of ordinary PLA in at least one landing. They were only compared in their worst landings and with the coarser steps, so a better shape is not ruled out.

The limits are for a stiffness of 2900 MPa, as in the calculation, scaled with the root of the stiffness. Weakest: [PolyTerra PLA+](https://cdn.shopify.com/s/files/1/0789/2979/files/PolyTerra_PLA_Plus_EN_V5.1.pdf), 49.5 MPa in bending, 20.7 between the layers, 2232 MPa stiff. Ordinary: 73 MPa in bending (Bambu PLA Basic, low end) and 30.3 between the layers (`lab/verify/materials.json`), 2775 MPa stiff. ProFilament publishes no values that we found.

**Thin layers are the best chance.** PLA pulled across its layers, in bending, held 38.7 to 67.8 MPa with layers of 0.3 to 0.06 mm ([Kuznetsov and others, 2018](https://europepmc.org/article/PMC/PMC6414919)). Going from 0.3 to 0.1 mm made four of five parts 15 to 45% stronger, and one weaker. 250 °C without a fan helped the same four ([2019](https://europepmc.org/article/PMC/PMC6650798)), but the box of this spool says 195 to 225 °C. Both used other PLA and another printer.

## Why it looks like this

A thicker plate alone is no stronger in a fall: it is heavier too, and the stress depends on speed, stiffness and density. So the shape has to help.

- A thick middle: upside down, the rim stops and the floor swings on.
- A wide bend inside, and a wall that is thickest at its foot: that is where the layers would open.
- A low wall: 22 mm was a lever that broke the rim, 12 mm let the foot slam down.
- A rim without a bead: a thick one is stiff and cracks where its edge hits.

## Commands

- `uv run designs/plate/plate.py [floor] [wall] [crown] [rim]`: the shape, `out/plate.stl`.
- `node lab/slots.mjs uv run --project lab/verify python designs/plate/drop3d.py 3,4.8,1,3.6,24,17 <tilt> [height]`: one fall in 3D and in time. Tilt 0 is flat on the foot, 90 on the edge, 180 upside down. `--slap`: one edge lies already. `--fine 1.2`: a finer mesh. Use `--dt 0.015` or less: larger steps invent peaks at the contact.

Print it as it stands, 100% infill, no supports: the wall leans out by 45°. Layers of 0.12 mm or less, at the hot end of the box, 225 °C, with as little fan as the wall allows: the bond between the layers decides.

## Not certain

- The strength of this filament. A small test bar, broken by hand with a scale, would give it. Only a real fall proves the plate.
- Each number is the mean over a ball of 1 mm. A peak right at the contact grows with every finer mesh and says nothing. A small dent or chip at the rim is possible and not in the table.
- The calculation is linear and the floor is rigid. Wood or a carpet is kinder.
- One fall, new and at room temperature. PLA gets soft above 55 °C: no dishwasher, no hot food. Layers hold food and the filament has no food approval that we know, so it is no plate to eat from without a coating.
