# Bench plate: how to measure

One plate for each filament. It answers two questions: how stiff is this filament as Carl prints it, and how hard does the nozzle push on a thin post. You need a ruler with millimetres, a caliper if you have one, a weight you know, thread, a heavy book and a phone.

| Plate | Time | Filament | Weight for the flat strips | Weight for the upright strips |
| --- | --- | --- | --- | --- |
| Red TPU for AMS | about 1 h 45 min | about 28 g | 20 g | 50 g |
| Black PETG+HS | about 2 h | about 28 g | 100 g | 200 g |

Time and grams are estimates of the slicer. The exact values stand on each slice. For a weight, fill a small bag with water: 1 ml is 1 g. Or weigh coins.

## Pieces

- **flat-1, flat-2**: long strips that lie on the plate. They bend along the layers.
- **upright-1, upright-2**: strips that stand on a thick foot. They bend across the layers, where a print is softer.
- **posts**: four square posts, 1.6, 2.0, 2.6 and 3.2 mm thick. The base has one cut corner beside the 1.6 mm post.

## Before the print

The plate must be empty and the filament dry. Turn on Traditional timelapse and the 1080p recording. **Stay near the printer.** The thin posts are made to reach the point where they wobble. If a post falls over or loose strands build up, stop the print; the two flat strips can still be measured. Do not resume after a hit.

The predictor expects the first wobble at these heights above the base. It may be wrong by half; that is what the plate finds out.

| Post | 1.6 mm | 2.0 mm | 2.6 mm | 3.2 mm |
| --- | --- | --- | --- | --- |
| Red TPU | 21 mm | 28 mm | 42 mm | 51 mm |
| Black PETG | 37 mm | 51 mm | 78 mm, its top | not on this plate |

## Strips: stiffness

1. Let the plate cool and take the parts off without bending them. Wait an hour.
2. Measure the width and thickness of the bending part in the middle. A caliper is better: 0.05 mm of thickness changes the result by 5 to 6 %.
3. Lay the wide or thick end on a table and let the thin part stick out. An upright strip lies on the side where foot and strip are flush. The step where the piece gets thin sits exactly at the table edge. Put the heavy book on the thick end, up to the edge.
4. Stand the ruler upright behind the tip. Hold the phone level with the strip, about half a metre away, and take a photo.
5. Tie the weight to a thread and hang it in the two small notches near the tip. Wait 10 seconds and take a second photo from the same place.
6. The tip movement is the difference between the photos at the notches. Aim for 3 to 8 mm. For less, use more weight. For more than 12 mm (flat) or 9 mm (upright), use less.
7. Take the weight off. If the tip does not come back within 1 mm, note that; the weight was too heavy.
8. Do all four strips.

## Posts: push of the nozzle

1. Do not clean the posts. Photograph them from two sides with the ruler beside them.
2. On each post, find the height above the base where the layers first stop lining up: ripples, a wider or rough zone, a lean. Compare with its clean lower part. With a caliper: the first height where the width is 0.3 mm more than at the foot.
3. Write that height down. If the post is clean to its top, write nothing for it. That is also a result: the push is below a limit.
4. Measure the side of each post near its foot.

## Result

Save the readings and run `uv run lab/twin/bench_plate.py read readings.json`.

```json
{"filament": "red-tpu",
 "strips": [{"piece": "flat-1", "grams": 20, "tip_mm": 5.5, "width_mm": 12.0, "thickness_mm": 2.4},
            {"piece": "upright-1", "grams": 50, "tip_mm": 4.0, "width_mm": 12.0, "thickness_mm": 3.2}],
 "posts": [{"post": 1.6, "side_mm": 1.62, "first_bad_mm": 24}, {"post": 3.2}]}
```

The numbers above are examples, not expectations. `filament` is `red-tpu` or `black-petg`.

## What it can and cannot show

- Stiffness: to about 10 to 20 % for each strip. That is enough, because the values we have for this TPU differ by more than four times. It holds for a short load at room temperature and for this spool, solid.
- Push: the posts give the push divided by the give that a new line forgives. With the assumed 0.3 mm that becomes a force. It is a good number only if all four posts agree; thicker posts must stay clean higher up. If they disagree, a steady push is the wrong idea, and that is worth knowing.
- The slicer prints the upper part of the plate slowly, at about 22 to 26 mm/s, because the layers are small. A faster print pushes harder. The top of a thin post also stays warm and soft, which counts as push here.
- One plate shows one spool on one day. It does not explain the failed print by itself.
