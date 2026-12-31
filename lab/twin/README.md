# Virtual Carl

Reads a sliced file, lays the lines down one by one, and says where the print is at risk before it starts. Later it compares camera frames with what should stand there. It only advises. It never blocks a print and never talks to the printer.

## Before a print

```sh
node lab/twin/cli.mjs advise <slice>      # one slice of the store
node lab/twin/cli.mjs advise new          # every slice without an answer from this version of the code
```

The store writes the time itself, checks that the prediction is about the bytes of that slice, and keeps the first answer of each code version. A row cannot be changed, replaced, backdated or removed. The checks sit in the database, so someone who removes those rules, or sets the clock of the computer wrong, can still defeat them.

For loose files: `node lab/slots.mjs uv run lab/twin/predict.py <file.gcode.3mf> … --out <folder>` writes `report.md`, `ranking.json` and an overlay for `lab/web`. A normal print takes 3 to 15 seconds, the largest file tried (802 layers, 150 changes) under a minute.

## Read the answer

- **at risk**: a part starts in the air, or the head runs into something, or two independent signs agree: the stability rule (less than 20 mm² on the plate, or taller than 8 times its base) and the model.
- **look**: one sign alone. A place to check, not an alarm.
- **chance**: the share of failures among the real prints of Carl with the same answer, as (failed + 1) / (all + 2), with its 95 % interval. Today that is 1 of 1 and 0 of 5, and those outcomes were known when the rule was chosen. So the interval is very wide.
- **model score**: sorts places and files. It is not a chance.

## A second opinion: topple

`advise` also asks [topple](https://github.com/Yarden-zamir/topple), if it is installed, and puts its answer beside the prediction. It takes under 0.2 seconds. The plan, the planned print and the toolpath show it.

- **warn**: topple names a place that may sway, tip or start over air. Its own `fail` is also only a warning here.
- **quiet**: nothing is over its limits. That is not a pass.
- **unknown**: topple is missing or failed, gave an answer that contradicts itself, or read another number of layers than the slice has. `reason` says which. Everything else works without it.

How far to trust it: its limits were chosen after the one known failure, so the warning on that file proves nothing. It missed the layer shift of the left stand. Judge a tall part alone and not only as part of the plate: read its row in `bodies`, and check a slice with only that part, because parts that touch count as one. It warned about 27 of the 54 slices in the store on 31 December 2026, 22 of them only for walls over air. The Poppy print had that warning and finished.

The answer is a report file on the slice, with the commit and hash of topple. It is not a check and has no track record, and it never goes to the public site. It is looked for in `%LOCALAPPDATA%/topple-tools/topple/topple.exe` (elsewhere `~/.local/share/topple-tools/topple/topple`). `LAB_TOPPLE` names another file, or `off`. `topple.json` beside it holds `{"commit", "sha256"}`. Building it on Windows without admin rights: [TOPPLE-WINDOWS.md](TOPPLE-WINDOWS.md).

## After a print

```sh
node lab/twin/cli.mjs outcome <job> failed --layer 412 --note "supports broke" --source user
node lab/twin/cli.mjs record              # predictions beside results
node lab/twin/cli.mjs fact plate_cleaned 2026-12-31 --source user
node lab/twin/cli.mjs state               # plate, nozzle, drying, last results; null when nobody reported it
```

A prediction counts as a test only if it was stored before a start time that is known to the minute. `record` shows a score from ten such prints on. No number in `materials.py` changes by itself. A change is a new version, and it starts with an empty record. The facts are kept but not used: no print has shown yet how they change a risk.

## During or after a print, with pictures

```sh
uv run lab/twin/watch.py <slice> <timelapse.mp4 | frames.json> --color E63237
```

`frames.json` is a list of `{"file", "layer"}` with layers from 1. The recorder of `lab/printer` stores both for each picture; nothing exports that list yet. Its pictures come at any moment, with the head over the print, and the check was only tried on captures with the head parked.

`carl-camera.json` holds the pose of the camera. It comes from one print, 12.4 mm tall. Above that height the answer is "cannot tell". Filament in the colour of the plate cannot be seen.

## What is known about its quality

**Blind test of `twin-1`, six real prints.** It put the one failure (C) first with 0.84 to 0.85 and called a good print (D) almost as risky, 0.81. It took 90 MPa across the layers for Bambu TPU for AMS. That is below the whole range that the sources allow, 131 to 600 MPa (260 to 1190 MPa along the layers). Over that range the same code gives C 0.84 down to 0.72, and D passes C at about 330 MPa across, or 655 MPa along. So the order depends on a value that nobody has measured. It may have been right for a wrong reason; we cannot say that it was. The lead of C was small at every stiffness, and D shows that its constant push of 0.15 N was too strong.

**`twin-2` and `twin-3`, made with the answers known.** `twin-2` brought a weaker steady push of the nozzle and the rule above. `twin-3` reads all filament values from `lab/verify/materials.json`. On the same six both give one alarm, on the failure, and the same answers everywhere in the range of the TPU. This is a description, not a test. No other finished print has a file that is certain, so the next prints are the first real test. `record` counts each version for itself.

| On the six prints | Failure found | False alarms (of 4 good) | Shifted print found |
| --- | --- | --- | --- |
| Bambu Studio warnings saved in the file | no | 0 | no |
| twin-1, blind | yes | 1 | no |
| Stability rule alone | yes | 0 | no |
| Height of plate content over its width | no | 0 | no |
| Soft filament on supports over 30 mm (written after the failure) | yes | 0 | no |
| Model of twin-2 alone | yes | 1 | no |
| twin-2 and twin-3 | yes | 0 | no |

**Synthetic parts**, sliced by us with our own labels: of 22, twin-3 alarms on 3 of the 7 weak ones and on none of the 15 sound ones. It lists the other 4 weak ones as places to look at. The rule alone also alarms on a standing wall, a wall hook and a ball on a tree. Two labels were withdrawn, because they assumed a soft TPU.

**Camera check**, one real timelapse: the loose strand is first visible at layer 105, the warning comes at layer 108, about half an hour later. Before it there are 104 frames, about 2.2 hours, without a warning. The limits were set on this same video. Painted failures: a strand of 1 px, a missing quarter and a shift of 12 px are found at the second frame; a blob of 6 px across is missed, and a shift of 6 px in two of three tries.

## Measure what limits it

The stiffness of our filaments and the push of the nozzle are the two largest unknowns. `BENCH.md` explains a small test plate for each filament that measures both with a ruler, a known weight and a photo. `bench_plate.py` makes the shapes and reads the results. The design is `twin-bench` in the store.

## Tests

`uv run lab/twin/test_twin.py`, `uv run lab/twin/test_watch.py` and `node --test lab/twin/record.test.mjs` need no slicer. `synthetic.py <folder>` slices pairs of sound and weakened parts with Bambu Studio without a window, and `evaluate.py <folder>` compares. `baselines.py` holds the simple rules. Filament values and their sources are in `lab/verify/materials.json`; the forces and spreads are in `materials.py`.
