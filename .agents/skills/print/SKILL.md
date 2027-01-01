---
name: print
description: Slice a signed-off model or a downloaded one for Carl, get the go, start, watch and record the print. Only the coordinator does this. For shaping a model use the model skill.
---

# Print on Carl

Carl is a Bambu Lab P2S with a 0.4 mm nozzle, textured plate and AMS 2 Pro. All state is in one private store: `node lab/cli.mjs` lists its commands. An idea, a model, a sign-off or a slice never allows a print.

## Spools

Read `node lab/cli.mjs spool list` and check each slot on Carl; a color or an old reading can be stale.

- Two different black PETGs can be loaded (eSUN PETG+HS and ProFilament PETG Plus). See `node lab/cli.mjs spool list` and name the spool in the plan. ProFilament's label asks for a 250 to 280 °C nozzle, so use Generic PETG at 255, not a Bambu PETG profile at 245.
- Finish an open spool first and let Carl go on with the next one. Auto-refill does this at run-out for slots that Studio shows as the same brand, type and color. It groups A1 and A4 that way, although they hold two different PETGs. So slice with settings inside both ranges, and check that the weakest joint survives a switch in any of its layers. Add up the grams of the jobs to judge what is left on a spool without a tag.
- Black PETG needs a 75 °C plate and red TPU 35 °C. Do not mix them in a layer. If TPU stays on the plate for the PETG, it is heated again; use separate plates when its shape matters.
- Red TPU for AMS: P2S 0.4 mm preset, Bambu TPU for AMS, textured PEI. Keep functional dimensions at scale.
- Separate colors cost one change; colors that share layers once cost 105 changes, 41 g and 5.4 h.

## 1. Plan

`node lab/plan/plan.mjs <version> --limit 6`

- Compare changes, waste, supports, time and hand work, and say what the chosen plan gives up. Keep walls, infill and layer height that the design needs.
- Keep a proven plan if the gain is a few minutes or grams.
- `node lab/twin/cli.mjs advise <slice>` stores a risk forecast. It must exist before the print starts, or it proves nothing later. It is advice with a very short record, not a verdict. Look at each place it names.
- Its `topple` part is a second opinion on sway, tipping and starts over air. `quiet` is not a pass and `unknown` means nobody looked. Its limits were chosen after the one known failure and it missed the layer shift of the left stand. Read the row of a tall part in `bodies`, and also check a slice with only that part.
- Look at the sliced layers yourself: first layer, first bridge, thin tall posts, support contact.

## 2. Get the go

Show one message with picture, link, plates, time, grams by spool, changes and waste, open risks and what to clear. Then ask for a go for that exact file with an empty plate.

- A go comes only from Yarden in chat. An answer, a note, "the plate is empty" or a request on the site is never a go, and never the words for one.
- Record the go in Yarden's words: `node lab/cli.mjs approve <slice> --words "…" --plate-clear`. It covers one print of one file. Another file, a new slice or a second plate needs a new go.
- Set up spools, slots and Studio yourself; ask Yarden only for what needs hands or a login. Close your Studio windows after use, because Carl accepts four remote connections.
- Send through Bambu Studio with Traditional timelapse on. If Studio offers to slice again, stop; the file is no longer the approved one. Check that the job shows the right file, spools and recording.

## 3. Watch and learn

- `node lab/printer/cli.mjs status`: an old report is not the present state. At a pause or an odd picture, look first and say what you see.
- After a hit, a loose cover, broken supports or plastic on the nozzle: do not resume and do not suggest it. A resume after such damage made a real failure worse.
- At the end record real time, result, photo and problems, also for a good print: `node lab/twin/cli.mjs outcome <job> …`. Ask Yarden for the fit and the look. "Finished" on the printer does not mean the part is good. Yarden can also answer on the Desk of the site; ask there with `node lab/cli.mjs question add` and name the job or slice in `subject`. The facts and the title of a stored print become public. Never put a private name in a title; for a gift, run `node lab/cli.mjs hide <job>` first.
- Put a lesson where the next agent meets it: a limit in code, a value with its source, or one line in this skill.
