# Model a print

- **Dimensional part:** start with the [PartUp tab](examples/tab.py) and `--cad` for STEP. [OpenSCAD](examples/tab_scad.py) is a fast mesh alternative for mechanisms. Keep an existing CAD source in its own engine.
- **Sculpted or adjustable:** start with [Pip](examples/pip.py) or the [indicator](examples/indicator.py). Keep the field grid fixed. Blend the skin first; trim the seat and cut the socket afterwards. Use the [tested cutters](PARTS.md) with gaps per side.
- **Edit:** read the parent's source and assembly first. Keep part IDs. Change the few relevant dimensions, not the whole model. Keep loads on printed parts; declare the joint, including a sliding lid. Describe mm, Z up, in assembled coordinates.

```powershell
node lab/model/draft.mjs model.py --design NAME --label b --parent NAME/a --reason "New peg" --changes "Widened socket only"
```

Omit `--parent` only for a new design. Check the four views and `part_changes`. An unchanged mass can hide a move. Check fit through the range and slice the exported parts. Closure, a nice picture and calculated spring force do not establish real fit.

## Say how it is printed and used

The [test bench](../verify/README.md) and the planner only know what you declare. All places are in assembled mm.

```python
a.add("body", solid, "PETG", print_up=(0, 0, 1), infill=0.4)      # which side points up on the plate, 0 to 1
a.add("foot", foot, "TPU for AMS", print_up=(0, 0, 1), keep_pose=True)  # the planner must not turn it
a.add("desk", desk, scenery=True)                                 # only for pictures. No check sees it
a.add("phone", phone, context=True)                               # a real object: it has weight and must fit
a.mate("foot", "body", gap=-0.08)                                 # negative: a press, judged by force and strain
a.mate("lid", "body", gap=0.2, clearance=(0.1, 0.35), insert=(0, 0, 1), travel=8)
a.load("body", (0, -50, 15.8), (0, -10, 0), "tug on the plug", id="tug")  # `at` lies on the surface
a.support("body", (-30, -43, 1.2), rest=True)                     # it only leans on the desk there
```

- `gap` is what you drew, per side. `clearance` is the least and most that a real print may have.
- Without `print_up` the bench cannot look for ceilings that hang in the air. Without `support` it puts the part on a table.
- A `support` with `rest=True` only pushes, so tipping is tested. Without it, the support also holds against a pull.
