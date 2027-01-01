# Bottle card

A bottle opener with the size and look of a bank card: 85.6 × 53.98 mm, corners of 3.18 mm, a chip, and the words “In case of emergency, open beer”. Calculated, not printed yet.

**2.0 mm, 10.5 g, in Bambu PLA Basic.** That is as thin as it gets for every cap that we assume. Only the thickness is not that of a card, 0.76 mm: no plastic in the workshop carries the load at that.

| Thinnest card | Weak cap, 34 N | Usual cap, 60 N | Hard cap, 86 N |
| --- | --- | --- | --- |
| Bambu PLA Basic | 1.3 mm | 1.7 mm | 2.0 mm |
| eSUN PETG+HS, good layers | 1.2 mm | 1.6 mm | 1.9 mm |
| eSUN PETG+HS, weak layers | 2.0 mm | 2.6 mm | 3.1 mm |
| Hard stainless strip | 0.3 mm | 0.4 mm | 0.5 mm |

PLA Basic is the choice: the card is bent, and it has the highest bending strength of the spools with a data sheet, 76 ± 3 MPa along and 68 ± 2 MPa across the layers (Bambu, V2.0). PETG+HS has 67 and 46 MPa, and its two sheets disagree by a factor of three on the layers. TPU for AMS bends away. There is no sheet for the ProFilament spools.

## How it works

The straight side of the window lies on top of the cap, the round side sits under its skirt, and the hand lifts the end with about 13 N. The window ends at the middle of the cap: the shorter the way from the press point to the skirt, the less the card bends. The round side follows the cap, so about five teeth share the load. Its edge is 1.1 mm thin, so it gets under the skirt.

- `card.py [thickness] [--plain]`: the shape, `out/card.stl`. It carries no number, name or mark of a real card.
- `check3d.py <thickness> [cell]`: the card in our 3D solver with the loads in balance. Run `card.py --plain` first. At 1.8 mm and 86 N: 59 MPa along the layers and 38 MPa between them, at the edge of the window. Stress falls with the square of the thickness.

The limits above: 73 MPa along the layers, 32 MPa between them, the low ends of the sheet.

Print it flat, chip up, all walls or 100% infill, no supports. Chip and text lie in the side that is pressed together, so they cost no strength.

## Not certain

- **The force of the cap is an assumption.** No measured study was found. The sources that fit a pry-off crown give 0.9 to 2.3 N·m, which is 34 to 86 N at the skirt. A test with a kitchen scale would settle it.
- The sheet values are for annealed and dried samples. A fresh print may hold less.
- Sharp teeth of the cap dig into the edge. That wears it and is not in the calculation.
- PLA gets soft in a warm pocket or car. The values are for one short pull, not for a hundred beers.
