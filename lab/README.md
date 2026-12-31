# Workshop pipeline

One path from an idea to a print and back: **brief → drafts → checks → slice plans → go → print → result → lesson**. Every stage writes to one private store, so agents, the site and the printer tools read the same facts.

## What Yarden wants

Speed, quality, control and visibility, together. Yarden can open any draft in 3D, turn, cut, take apart and move it, compare it with another draft and see its checks. Every print keeps its model version, filament, waste, planned and real time, pauses, problems and pictures. An agent finds each step easy to run and hard to get wrong.

## Rules that code must enforce

- The store is `LAB_HOME`, by default `~/.print-lab`. It is private. Tests use their own `LAB_HOME`. Facts of a print go to the public site by themselves, only through the list of fields in `lab/web/public.mjs`. Words and pictures need Yarden's Publish; films and models also need a release. See `docs/one-site.md`.
- An unknown value is null and shown as unknown. `provenance` names the source: `printer`, `slicer estimate`, `studio history`, `user`, `calculated`. An estimate never becomes a real value.
- A check states its method and its limitations. `unknown` is a result. A check counts only after it has failed on a part that we broke on purpose.
- Upload, start, resume, a filament change and heating or movement act on the real printer. A start needs a single-use go for the exact file with an empty plate: `store.consumeApproval`. Resume needs a fresh single-use go for that job, and stays blocked after reported damage, an unknown note or a gap in the watch. An AMS retry is done only at the printer panel, after a look at it. Reading and pause are always allowed. Stop needs the words of Yarden, recorded with the command, because it ends a print.
- Credentials never enter the store, a log, a command line or Git.
- Drafts are versions, never overwritten files. A changed shape is a new version with a parent, a reason and its changes.

## Shared interface

`lab/store.mjs` is the only code that writes the database. `lab/cli.mjs` is its command and prints JSON. Python tools call that command. Read the schema in `store.mjs`; extend it there with a migration-free, additive change.

| Subject | Id | Holds |
| --- | --- | --- |
| design | `axolotl` | title, brief, rights |
| version | `axolotl/poppy-g` | parent, reason, changes, engine, assembly, files, checks |
| slice | `slice-<hash>` | exact file, time, grams, changes, purge, settings, strategy |
| job | `job-…` | slice, version, status, planned and real time, pauses, events, result |

`assembly` in millimetres, Z up: `{"parts":[{"id","name","file","material","color","transform":[16, column-major],"explode":[x,y,z]}],"joints":[{"id","type":"revolute|prismatic|ball|fixed","parent","child","origin":[x,y,z],"axis":[x,y,z],"limits":[min,max],"status":"measured|designed|assumed"}],"mates":[{"a","b","allowed_overlap_mm"}],"loads":[{"part","at","force_n":[x,y,z],"why"}]}`. `file` is the name of a file of role `mesh` (STL or GLB) on the same version.

File roles: source, step, mesh, glb, render, video, report, project, gcode, photo, timelapse, recording, log.

## Heavy work

Run slicers, meshers and simulations through `node lab/slots.mjs <command>` or `withSlot` from the same file. It allows four at once over all agents. A rebuild that Yarden starts in Print Lab has its own fifth slot, so it never waits behind them. Use at most two slots at a time for one long batch, and limit its threads.

## Owners

| Folder | Does |
| --- | --- |
| `lab/printer` | live state, history, problems, camera, storage, guarded control and sending |
| `lab/web` | Print Lab for Yarden: now, jobs, designs, compare, 3D |
| `lab/model` | the chosen modelling kit, its evals and exports |
| `lab/verify` | mesh, fit, collision, motion, strength |
| `lab/plan` | orientation, splitting, colors, supports, packing, slicing |
