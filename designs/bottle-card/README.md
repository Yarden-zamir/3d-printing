# Bottle card

The least plastic in the outline of a credit card (85.6 × 54 mm) that opens a beer bottle. Calculated, not printed yet.

**2.4 mm of PLA, 8.6 g.** It carries the hardest cap that we assume exactly at the low strength of PLA, and a usual one with 40% in reserve.

| Thinnest card | Weak cap, 34 N | Usual cap, 60 N | Hard cap, 86 N |
| --- | --- | --- | --- |
| PLA | 1.6 mm | 2.1 mm | 2.4 mm, at its limit |
| PETG | 2.4 mm | 3.2 mm | 3.8 mm, its layers hold less |
| Hard stainless strip | 0.4 mm | 0.5 mm | 0.6 mm |

So a card as thin as a real one (0.76 mm) opens bottles in hard steel, and in no plastic that we print. The values come from the 3D stress at 2.4 mm, and bending stress falls with the square of the thickness. The playground is a little kinder to PETG (2.8 mm for a usual cap), because it looks at the bending only.

## How it works

The far edge of the window lies on top of the cap, the near edge sits under its skirt, and the hand lifts the end with about 14 N. The window ends at the middle of the cap: the shorter the way from press point to tab, the less the card bends. `solve.py` then takes away what carries nothing. What stays is two arms around the window and a grip.

- `solve.py`: bending plate on 1 mm cells, scan of the window, carving. Writes `out/stress.png`.
- `card.py [thickness]`: the clean shape, `out/card.stl`. The tab is 1.2 mm thin at its edge, so it gets under the skirt.
- `check3d.py <thickness> [cell]`: the same card in our 3D solver with loads in balance. At 2.4 mm and 86 N: 45 MPa along the layers (PLA 48) on two meshes, and 28 to 32 MPa across them (PLA 30 to 33).

Print it flat, ramp up, all walls or 100% infill. No supports.

## Not certain

- **The force of the cap is an assumption.** No measured study was found. The sources that fit a pry-off crown give 0.9 to 2.3 N·m, which is 34 to 86 N at the skirt. A test with a kitchen scale would settle it.
- Sharp teeth of the cap dig into the tab. That wears it and is not in the calculation.
- PLA gets soft in a warm pocket or car, and a card that is bent often tires. The values are for one short pull.
