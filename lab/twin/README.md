# Virtual Carl

Reads a sliced file, lays the lines down one by one, and says where the print is at risk before it starts. It never talks to the printer.

```sh
node lab/slots.mjs uv run lab/twin/predict.py <file.gcode.3mf> … --out <folder>
```

The folder gets `report.md`, `ranking.json`, and per file `<name>.twin.json` and an overlay for `lab/web`. A bare `.gcode` works too.

## Frozen for the blind test: `twin-1`

- A risk is listed from a chance of 10 %. A file is "at risk" when chance × severity of one risk reaches 0.25; otherwise the answer is "no serious risk".
- Severity: 1 = print lost, 0.45 to 0.75 = visible damage, below = cosmetic. Sway and narrow sections weigh more when they last over more height.
- Classes: very low < 5 %, low < 20 %, possible < 45 %, likely < 75 %, very likely.
- Files rank by `p_fail`. It combines the worst risk of each mechanism, and an assumed base rate of 1 % plus 0.3 % for each hour and 0.02 % for each filament change.
- `p_range` recomputes every load at half and at double its value. It is not a confidence interval.
- All material values, forces, spreads and their sources: `materials.py`.

## Tests

`uv run lab/twin/test_twin.py` needs no slicer. `synthetic.py <folder>` slices pairs of sound and weakened parts with Bambu Studio without a window, and `evaluate.py <folder>` compares. On 24 labelled pairs at the freeze: 23 as expected. The miss is a 5 mm foot, 20 mm tall, that stands on support alone. These parts and labels are ours, and the model was corrected on them. They show that the model separates clear cases; they do not measure its accuracy on real prints.
