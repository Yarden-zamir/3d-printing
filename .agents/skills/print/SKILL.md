---
name: print
description: Start here for any physical part or print on Carl, from an idea, a photo or a model file to a finished, recorded print. Covers design choices, colors and waste, checks, slicing, the go, watching and the result. Not for the public site alone; use archive-print there.
---

# From idea to print

Carl is a Bambu Lab P2S with a 0.4 mm nozzle, textured plate and AMS 2 Pro. All state is in one private store: `node lab/cli.mjs` lists its commands. Yarden sees every draft at http://127.0.0.1:4860. `lab/README.md` holds the shared formats.

A request for an idea, a design or a slice never allows a print.

## 1. Look before you design

- `node lab/cli.mjs design list` and `job list`: is there an earlier version, a result or a failure to learn from?
- `node lab/cli.mjs spool list`: what is loaded. An unknown amount stays unknown; ask for the weight only when the plan could run out.
- Settle use, load, contact with other objects, size and the look that matters. Ask only for what would change the shape. Measure a supplied object; never guess a mating size.

## 2. Decide shape and printing together

Choose orientation, split and colors before you add detail. They fix strength, waste and support, and a later slicer setting cannot repair them.

**Colors.** The default is no color change inside a layer.
1. One material, or each color as its own part that locks in mechanically. Print it on its own plate, or group after group on one plate.
2. Colors in flat height bands: one change for each band.
3. Colors that share layers: only if Yarden wants that look after seeing the changes, grams and time. Mixed layers once cost 105 changes, 41 g and 5.4 h; separate parts of a similar toy cost 1 change, 0.25 g and 2.2 h.

**Materials.** Read values by exact filament name, never by family.
- "TPU for AMS" (loaded, red) is a tough plastic, not rubber. Its data sheet says 1190 MPa for dried, annealed bars; comparable moulded grades suggest as little as 260. Design a flexing part for that whole range, or measure a printed strip first. Values with sources: `lab/verify/materials.json`. For grip, a soft hinge or a bumper use a soft TPU such as 95A HF. It feeds from the outside spool, so it cannot alternate with PETG in one job.
- Two different black PETGs can be loaded (eSUN PETG+HS and ProFilament PETG Plus). See `node lab/cli.mjs spool list` and name the spool in the plan. ProFilament's label asks for a 250 to 280 °C nozzle, so use Generic PETG at 255, not a Bambu PETG profile at 245.
- Finish an open spool first and let Carl go on with the next one. Auto-refill does this at run-out for slots that Studio shows as the same brand, type and color. It groups A1 and A4 that way, although they hold two different PETGs. So slice with settings inside both ranges, and check that the weakest joint survives a switch in any of its layers. Add up the grams of the jobs to judge what is left on a spool without a tag.
- PETG and TPU are not proven to bond. Hold them together with an undercut, a pin or a screw.
- Black PETG needs a 75 °C plate and red TPU 35 °C. Do not mix them in a layer. If TPU stays on the plate for the PETG, it is heated again; use separate plates when its shape matters.

**Shape.** Lay the part so that the load runs along the layers. Prefer a broad base over a tall edge: two TPU cases on edge, on tall tree supports, are the one clear failure so far. Turn or split a part before you accept supports. Keep moving parts and snaps out of thin vertical pins.

## 3. Draft, check, show

- Model with `model-for-print`. Choose the tool by the shape, from `lab/model/GUIDE.md`: PartUp for a dimensional part, Python with Manifold for a sculpted or adjustable one. Default: a Python source built by `node lab/model/draft.mjs <source> --design … --label … --reason … --changes …`. It makes named parts, four pictures and a stored version in one step; `lab/model/README.md` has examples, `lab/model/PARTS.md` the tested screw, pivot and button shapes with their limits. PartUp and build123d sources always need `--cad`, which also writes the STEP file.
- To change an existing design, read its stored source and parts first and edit that source. Do not model it again from the description: fresh agents who did so changed parts that had to stay. Compare the parts that should be unchanged with the parent version.
- Every draft is a new version with parent, reason, changes, parts, joints, mates and loads. For a model from another tool use `node lab/cli.mjs version put`. Never overwrite one. Then give Yarden its link: `http://127.0.0.1:4860/#bench/<version, / as %2F>`.
- Check every version that may be printed: `node lab/verify/run.mjs <version>`. Add `--full` when a break could hurt someone or drop a device. Declare what it tests first: loads in N on the surface and square to it, supports, mates, `print_up` of every part as it lies on the plate, and `print_in_place` true or false on every joint. `lab/model/GUIDE.md` shows each call. Without `print_in_place` a joint counts as printed in place.
- Exit code 1 means a `fail`: fix it, or tell Yarden why you accept it. 0 only means that nothing failed, so read `status`, `checks`, `loads` and `not_tested`. An `unknown` is never a pass. Its `reason` says what to do: `missing` needs your input, `stopped` is a check that broke, `unsure` is only a rank, `does_not_apply` needs nothing. Name the open ones to Yarden, together with the forces you assumed.
- In each row of `loads` read `acts_on` (does the push land where a hand pushes?), `print_up` (did the part lie on the plate that way?), `sharp_corner` and `contact_settled`. `loads_without_a_result` must be empty. Without `print_up` the strength is never a pass: the layers decide it, so take the direction from the plate and not from how the part stands in use. A repeated id or mate is refused, and `input` says which one.
- `fit.seat` tells if a pressed part sits free after its ridge or can turn. It cannot say if a hand finds that loose. Yarden's printed axolotl lost its paws this way, so name an `unknown` there, and add a real press or a flat edge when the part must sit still.
- A snap or press force is a range, so call it a risk and give the range. The bench prints its progress and a forecast; some answers for known designs need the `--assume` file that it names.
- These are calculations, not tests on Carl. Thin parts with little infill can bend twice as far as it says, and snap forces only rank designs. `lab/verify/PROOF.md` has the errors. A part that must fit a known object is checked against its measured size. Give a bore on the plate a 0.6 mm chamfer, because the first layer spreads. Print a fit sample only when a wrong size would waste a long print and no earlier print answers it.
- When the same joint misses its limit a second time, stop thickening it and change the principle: remove the part, let it give way instead of resist, or move the load into a stronger part. Yarden asked for this on 1 January 2027 (“Be more creative and bold here”), after three rounds on Poppy’s wrist pin had made it stronger and uglier.
- When looks decide, settle the shape before the engineering. Show two or three clearly different bodies at one scale and wait for the choice; strength runs, slices and fit samples come after it. Stout, a finished axolotl version, was dropped because it looked like a snake.
- Show each body from all sides and in use, without being asked: face, both front corners, side, back, top, belly, close-up of the weak or fine part, and how it lies on a palm, across a hand and over a box edge. Same camera and scale for all, light that makes black parts readable, and “computed, not printed” on the picture. Put the pictures in the message itself.
- An animal is recognized by its outline. Look at photos of the real one first, for proportions only. Equal rings in a row look like a snake: give it a belly, a waist and a tail of its own shape, and hide small joints under a wider skin.
- A toy to hold should drape: many small joints, paws that lock and cannot turn. Check it over an edge and a hand, not only around a cylinder. Never trade it for strength, or the reverse, without telling Yarden the price.

## 4. Plan the print

`node lab/plan/plan.mjs <version> --limit 6`

- Compare changes, waste, supports, time and hand work, and say what the chosen plan gives up. Keep walls, infill and layer height that the design needs.
- Keep a proven plan if the gain is a few minutes or grams.
- `node lab/twin/cli.mjs advise <slice>` stores a risk forecast. It must exist before the print starts, or it proves nothing later. It is advice with a very short record, not a verdict. Look at each place it names.
- Its `topple` part is a second opinion on sway, tipping and starts over air. `quiet` is not a pass and `unknown` means nobody looked. Its limits were chosen after the one known failure and it missed the layer shift of the left stand. Read the row of a tall part in `bodies`, and also check a slice with only that part.
- Look at the sliced layers yourself: first layer, first bridge, thin tall posts, support contact. Read `prepare-carl` for presets.

## 5. Get the go

Show one message with picture, link, plates, time, grams by spool, changes and waste, open risks and what to clear. Then ask for a go for that exact file with an empty plate.

- A go comes only from Yarden in chat. An answer, a note, "the plate is empty" or a request on the site is never a go, and never the words for one.
- Record the go in Yarden's words: `node lab/cli.mjs approve <slice> --words "…" --plate-clear`. It covers one print of one file. Another file, a new slice or a second plate needs a new go.
- Set up spools, slots and Studio yourself; ask Yarden only for what needs hands or a login. Close your Studio windows after use, because Carl accepts four remote connections.
- Send through Bambu Studio with Traditional timelapse on. If Studio offers to slice again, stop; the file is no longer the approved one. Check that the job shows the right file, spools and recording.

## 6. Watch and learn

- `node lab/printer/cli.mjs status`: an old report is not the present state. At a pause or an odd picture, look first and say what you see.
- After a hit, a loose cover, broken supports or plastic on the nozzle: do not resume and do not suggest it. A resume after such damage made a real failure worse.
- At the end record real time, result, photo and problems, also for a good print: `node lab/twin/cli.mjs outcome <job> …`. Ask Yarden for the fit and the look. "Finished" on the printer does not mean the part is good. Yarden can also answer on the Desk of the site; ask there with `node lab/cli.mjs question add` and name the job or slice in `subject`. The facts and the title of a stored print become public. Never put a private name in a title; for a gift, run `node lab/cli.mjs hide <job>` first.
- Put a lesson where the next agent meets it: a limit in code, a value with its source, or one line in this skill.
