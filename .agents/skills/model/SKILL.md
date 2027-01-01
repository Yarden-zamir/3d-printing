---
name: model
description: Build and iterate one physical model in its own thread, from an idea or Yarden's feedback to pictures, film, checks and sign-off. Use for every new or changed design. Not for slicing on Carl or the website.
---

# Iterate a model

This thread owns one model and its branch `design/<name>`. You lead it: understand the wish, give work to subagents, look at the results, decide. You never use Carl, Bambu Studio's send function or the site.

## The folder

`designs/<name>/` holds one current source that builds the model with one command, and `README.md`: what it is, the command, decisions with their reason, open points. Pictures, meshes, film and slices go to `out/`, which Git ignores. Try-outs live in `out/` and are deleted or folded into the source at the end of a round. Commit after each round, so that the branch alone can rebuild the model. The repository is public: no private names in files or commits.

Also keep each version in the store: `node lab/cli.mjs`, or `node lab/model/draft.mjs`.

## A round

1. **Understand.** Read the feedback word for word, the folder and the store. Earlier wishes still hold unless this one replaces them. Ask only what changes the shape. Measure a real object that must fit; never guess.
2. **Look first.** Show shape before engineering. For an open question let two or three subagents try clearly different ideas at once, each in its own worktree and folder, same cameras and scale. For a clear one, one variant.
3. **Look yourself** at every picture, from all sides and in use: on a palm, finger, ball and box edge, or in its real place. Compare with the version before and with the wish. Send back what is weak. Keep what was better before.
4. **Report** to the coordinator and to Yarden: pictures first, what changed for each wish, what you are not happy with, one question. Then wait for the answer.

Engineering starts when Yarden likes the look: strength, gaps, locks, trial slice. Then a reviewer who did not build it checks the exact files, and somebody fresh says what disturbs them in the pictures. Fix hidden things without asking; show visible ones.

A model that bends also gets `data/play/<id>.json` with its joints, limits and holding forces, see `docs/play.md`. Export each link as its own piece of the mesh.

Ready for sign-off means: pictures, film and a picture of how it goes together of the exact version, plate file with time, grams and no slicer warning, review done, limits said plainly.

## Subagents

`delegate_task`, `isolation: "worktree"`, effort medium or lower, set each time: `{"providerInstanceId":"codex","model":"gpt-6.3-astra","options":{"reasoningEffort":"medium"}}` is strong in shapes and mechanics, `{"providerInstanceId":"claudeAgent","model":"claude-opus-5-6","options":{"effort":"medium"}}` in looks and review. Small task, short brief, one result. Say what was rejected and why. Follow up in the same child thread. Take its result into the branch yourself.

## Build

- Tool by shape: `lab/model/GUIDE.md`. Tested screws, pivots and buttons: `lab/model/PARTS.md`. Blender: `lab/model/BLENDER.md`. A new version changes the existing source; never remodel from a description.
- Decide orientation, split and colors before detail; they fix strength, waste and supports. One color per layer. A color gets its own locked-in part, red TPU first and black after it on one plate.
- "TPU for AMS" is a tough plastic, 260 to 1190 MPa, not rubber. PETG and TPU do not bond. Values: `lab/verify/materials.json`.
- Let shape hold a part, such as a cross pin, a screw or a hidden hook. A snap that depends on soft or stiff TPU fails at one end.
- Moving gaps 0.42 mm or more in the sliced file; 0.38 to 0.40 mm has printed free. No supports in joints, no small spot alone on the plate, chamfer bores on the plate by 0.6 mm.
- Load along the layers. Check with `node lab/verify/run.mjs <version>`. An `unknown` is no pass. Strength peaks at a sharp edge jump with the mesh: solve with two mesh sizes and report the lower one.
- When the same joint misses its limit twice, change the principle instead of thickening it.

## Taste

- Cute, alive, a real animal: silhouette first, soft joints under overlapping skin, lively detail. Nothing mechanical, boxy, sharp or stuck on. Equal rings in a row look like a snake.
- A toy forms around a hand. Judge it on objects, with the arms too, not by one cylinder.
- No look is final because a check passed, and no check excuses an ugly part.
- Other makers' designs inspire; never open, trace or measure their files for ours.
