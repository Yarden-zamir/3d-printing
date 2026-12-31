# Model a print

- **Dimensional part:** start with the [PartUp tab](examples/tab.py) and `--cad` for STEP. [OpenSCAD](examples/tab_scad.py) is a fast mesh alternative for mechanisms. Keep an existing CAD source in its own engine.
- **Sculpted or adjustable:** start with [Pip](examples/pip.py) or the [indicator](examples/indicator.py). Keep the field grid fixed. Blend the skin first; trim the seat and cut the socket afterwards. Use the [tested cutters](PARTS.md) with gaps per side.
- **Edit:** read the parent's source and assembly first. Keep part IDs. Change the few relevant dimensions, not the whole model. Keep loads on printed parts; declare the joint, including a sliding lid. Describe mm, Z up, in assembled coordinates.

```powershell
node lab/model/draft.mjs model.py --design NAME --label b --parent NAME/a --reason "New peg" --changes "Widened socket only"
```

Omit `--parent` only for a new design. Check the four views and `part_changes`. An unchanged mass can hide a move. Check fit through the range and slice the exported parts. Closure, a nice picture and calculated spring force do not establish real fit.
