---
name: model-for-print
description: Design or revise printable models in Blender with bpy, then check the exported geometry, fit, load path and sliced detail. Use for original physical parts and printable reliefs.
---

# Model a part for printing in Blender

If looks matter, first follow “Draft, check, show” in the `print` skill: outlines and pictures from all sides, then Yarden’s choice, then this detail work.

Use one Blender unit per millimeter. Set named dimensions from the brief. Decide how it sits on the bed and where force passes through it. Keep those sections thick and the silhouette simple.

Build the actual mesh. Apply scale, give joined solids a small overlap and use exact booleans. Bevel edges selectively. Preserve flat contact and room for mating parts. Apply modifiers in order and check normals.

Inspect the exported STL. Measure the tightest opening with its mating shape, check connected volume and view the face and sides. Slice with the target profile. Look for missing details, bridges and new islands. Fix failures in the source and repeat.

Deliver the source, mesh and preview with measurements, assumptions and the next physical check. Stop before sending.
