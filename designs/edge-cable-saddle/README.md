# Edge cable saddle

Keeps a MacBook charging cable and a USB-C cable from sliding down behind the desk. It rests on the back edge, so the desk thickness does not matter. No screws, no glue, not printed yet.

- `saddle.py`: the model. `node lab/model/draft.mjs designs/edge-cable-saddle/saddle.py --design edge-cable-saddle --label <new> --parent edge-cable-saddle/f --reason … --changes …`
- `assume.json`: where the desk holds it, for `node lab/verify/run.mjs <version> --assume …`.
- `picture.py`: the view on a desk with one cable.

Print the body (PETG) and the eight buttons (TPU for AMS) as separate plates. Press the buttons in by hand.

## Still to measure

- Gap between the desk's back edge and the wall: about 12 mm or more is needed.
- Nothing under the top within 14 mm of the back face, such as a panel flush with the edge.
- Radius of the back edge: the lip buttons want a flat face from about 4 to 10 mm below the top.
- Cable thickness (channels are 4.2, 5.0 and 5.6 mm) and the thickness of the MagSafe plug, which must be larger than its channel.
