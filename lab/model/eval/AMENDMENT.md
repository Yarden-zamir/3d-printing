# Before the finalist round · cold handoff

Round 1 used the [frozen author instructions](author.md). They say to write a model and describe how to edit it **after** an initial freeze. A new author, starting directly on the structural edit, can easily miss that source and manifest already exist. We saw some authors replace the source without reading it. This affects interpretation of preservation scores: it is not evidence that the kernel forced a rewrite.

No replacement trials, score changes or revised prompts for round 1. The main draw still uses all three stages and the original blind cards. Also run the same selection without stage 2: average the two earlier stages, score edits on the fit change alone, count half of eight stages as four lost, retain the same 2/12 band and seed. In this sensitivity only, use separately shuffled stage 1 heads (seed 5318), rated by the same two judges after the main cards, so that the cold edit cannot leak into the appearance score. Disclose both selections before proceeding if they disagree.

## Fourth finalist

**OpenSCAD: added by the coordinator after seeing round 1, before round 2.** No round 2 session had started. The seeded draw selected PartUp (gauge), hybrid (character), build123d (balanced); the sensitivity chose the same set with character and balanced swapped. Keep all three. OpenSCAD was competitive on every screen score but missed the lottery. Include it as a fourth matched comparator, not a fourth draw. Report both with and without this post-selection addition. No more additions. Other viable arms are competitive, not tested further.

Four arms × two families × two repetitions × two sessions = 32 finalist contexts, eight additional. Together with 40 screen contexts and two continuing raters: **74** (six superseded pilots outside the count). Same object rotation, budgets and handoff sentence on all arms. Reuse the two judge contexts, never supply tool identities. Round 1 is a screen, not a ranking. Compare gaps against the larger of the two observed between-family ranges for each metric; call gaps within that spread ties. For day-to-day use prioritize correct edits, readable handoffs, measured build latency, native STEP when required, and Windows installation burden.

For every round 2 cold assignment only, [batch.py](../batch.py) appends one sentence to readme.md:

> This is an edit, not a new design. Read the existing model source and manifest.json before changing them; edit those files in place.

Record whether source was read before the first write per object from activity, and summarize cold edits separately by round and reading behavior. This is a procedural correction in a new sample, not a randomized test of that sentence.

Other implementation notes: workspace provisioning is automatic, not an author call. Count image views, tool invocations and file writes visible in activity; classify a combined call by the first stage. Report calls from the activity feed, not the author's estimate of model turns. A compiler command can be backgrounded by the provider. Record retrieval of that command's own spooled stdout and check that it matches the indicated output file. No reads of outside designs, launcher code or later stages are permitted. The post-freeze cast of the unscored 260 MPa flag from NumPy to native bool fixes JSON serialization only.
