# One site

prints.yarden-zamir.com shows every print to everybody. Yarden signs in on the same pages and gets notes, faults, stock and decisions, also on the phone. It works with the PC off. The local app `lab/web` stays the heavy workbench.

| Part | Where | Who reads | Who writes |
| --- | --- | --- | --- |
| Stories, credits, photos, 3D | `data/*.json` and `media/`, in a release | everybody | a reviewed release |
| Facts of each print, the running print | collection `prints` | everybody, through the queries `lab` and `lab_now` | the PC |
| Pictures that Yarden published | `pictures` | everybody, through `lab_pictures` | the PC |
| Notes, faults, stock, questions, receipts | `desk`, `previews` | controllers | the PC |
| Decisions | `orders` | controllers | controllers; nobody can edit one |

A direct read of any of these collections needs `control`, because a list also names the account that wrote each row. The queries leave that out.

A record of the archive and a row of the PC are one print when the row names the record, when the record has `job` with the ID of the row, or when both have the same day and weight and nothing else has. Other rows appear as prints of their own, without a release.

## What is public

Public by itself: what was printed and when, outcome, time, grams per filament, waste, plate, slicer settings, plans, predictions with their false alarms, fit, checks, the failure test and the print running now.

Public after Yarden presses **Publish**: the words of a print, each picture. A film or model is only chosen there; it still needs a checked copy and a release.

Never: serial numbers, codes, addresses, file paths, account data, prices, recordings, originals, visitor requests and contacts, geometry or toolpaths without a clear license.

`site/archive/fields.js` lists the public fields and the form of each value. The PC writes through this list and the page reads through it. Materials, plates, patterns and plan modes come from fixed lists. A name that looks like a path, an address, a contact, a price, a code or a serial number is left out and shown on the Desk; the other rows go on. That check is a net, not a proof: a title such as "Gift for Dana" passes it. `plan` lists every name that was never online, so read it. Hide such a print, or give it another title.

The words of the failure test come only from `data/failure-test.json`, which a person reads before the commit. The numbers come from the report in the store.

**Hide** works for one print or a whole design. Each public row carries `needs`: hashes of the prints and designs that it tells about. The page deletes every row with the hash of the hidden one at once, also when the PC is off. Plans and the failure test go too; the PC writes them again without this print.

A record of the archive disappears from the pages. The public row for it holds only a hash of its ID. The published files still contain the record, so somebody can compare the hash with them until the next release. The Desk says so. The next build leaves the record, its media and its own source out. It reads the store on this PC, else `private/hidden.json`, else it stops. Run `sync.mjs once` before a release, so the store knows the last hides. On another computer, save the output of `node lab/cli.mjs hidden` from the workshop PC as `private/hidden.json` first. `LAB_HIDDEN=none` says that nothing is hidden.

A copy of each hide stays on the owner's side of the site (`desk/hide-…`). An older copy of the store therefore cannot bring a print back.

```fields
print.needs[]
print.record
print.title
print.design
print.version
print.status
print.result
print.started
print.ended
print.seconds.planned
print.seconds.real
print.seconds.paused
print.grams
print.grams_from
print.filaments[].material
print.filaments[].hex
print.filaments[].grams
print.filaments[].metres
print.waste.purge
print.waste.tower
print.waste.support
print.waste.changes
print.layers
print.layer
print.plate
print.settings.layer
print.settings.first_layer
print.settings.walls
print.settings.infill
print.settings.pattern
print.settings.support
print.settings.support_type
print.settings.sequence
print.settings.bed
print.settings.brim
print.settings.nozzle
print.settings.prime_tower
print.defects[]
print.fit
print.checks[].name
print.checks[].status
print.checks[].value
print.checks[].limit
print.checks[].unit
print.checks[].physical
print.predictions[].by
print.predictions[].alarm
print.predictions[].p
print.predictions[].range[]
print.predictions[].basis.failed
print.predictions[].basis.prints
print.predictions[].at
print.predictions[].timing
print.source.title
print.source.by
print.source.url
print.source.license
print.plans
print.words.summary
print.words.story
print.pictures[]
gone.hash
plans.needs[]
plans.design
plans.version
plans.at
plans.recommended
plans.plans[].id
plans.plans[].mode
plans.plans[].variant
plans.plans[].seconds
plans.plans[].grams
plans.plans[].changes
plans.plans[].purge
plans.plans[].tower
plans.plans[].support
plans.plans[].waste
plans.plans[].strength
plans.plans[].finish
plans.plans[].risk
plans.plans[].best
plans.plans[].settings.layer
plans.plans[].settings.walls
plans.plans[].settings.infill
plans.plans[].settings.pattern
plans.plans[].settings.support
plans.rejected
now.needs[]
now.print
now.title
now.state
now.percent
now.layer
now.layers
now.ends
now.at
foresight.needs[]
foresight.title
foresight.at
foresight.not_proven[]
foresight.record[].by
foresight.record[].prints
foresight.record[].failed
foresight.record[].caught
foresight.record[].finished
foresight.record[].false_alarms
foresight.record[].other
foresight.record[].unclear
foresight.methods[].id
foresight.methods[].title
foresight.methods[].kind
foresight.methods[].test
foresight.methods[].limits[]
foresight.methods[].notes[]
foresight.methods[].counts[].test
foresight.methods[].counts[].prints
foresight.methods[].counts[].failed
foresight.methods[].counts[].caught
foresight.methods[].counts[].finished
foresight.methods[].counts[].false_alarms
foresight.methods[].counts[].other
foresight.methods[].counts[].unclear
foresight.cases[].print
foresight.cases[].outcome
foresight.cases[].layers
foresight.cases[].seen
foresight.cases[].seen_as
foresight.cases[].answers[].method
foresight.cases[].answers[].alarm
foresight.cases[].answers[].p
foresight.cases[].answers[].range[]
foresight.cases[].answers[].basis.failed
foresight.cases[].answers[].basis.prints
foresight.cases[].answers[].layers[]
foresight.cases[].answers[].score
foresight.cases[].answers[].test
picture.needs[]
picture.print
picture.width
picture.height
picture.data
```

## Decisions

There is no order for the printer. To change a running print, open Bambu Handy or use the printer panel, and look at the print first.

An order is a small row: kind, subject, and if needed value, note and `base`. For a result or a fit, `base` is the value that the page showed. For an answer and for published words it is a hash of the text on the screen, and a picture is named by the hash of the bytes on the screen. The PC refuses the order when its own copy differs, so nobody can lead Yarden to agree to something else. The PC applies it when the creator is Yarden's ID from `LAB_HOME/site.json`. It records the effect and the receipt in one transaction, then writes the receipt to `desk/order-<id>`.

| State | Event | Result |
| --- | --- | --- |
| not sent | press | the page picks the ID, then sends |
| sending | the reply is lost | "Not confirmed". **Send again** uses the same ID; a second copy is refused as existing and counts as sent |
| sending | the page closes | the next visit looks for the ID: there, or "Not sent" |
| waiting | the PC is off | "PC offline since …". It is applied when the PC returns |
| waiting | the PC reads it | done or refused, with the reason |
| applied | the PC stops before the receipt is online | the next pass finds the receipt in the store and only writes it |
| applied | the PC restarts or reads it again | nothing, the ID is known |
| waiting | another tab decided first | refused: `base` is no longer the present value |
| waiting | "The plate is empty" is older than 15 minutes | refused: look again |
| waiting | the question, the words or the picture differ from what the page showed | refused: read it again |
| waiting | an answer is older than 24 hours | refused: look at the question again |
| waiting | written by another account, or edited | refused. Rows that a foreign hide removed come back, and the Desk names it |
| waiting | the ID was used before with other content | refused |
| waiting | the owner is not known yet | it waits. A hide keeps its print offline meanwhile |
| any | the PC runs under Yarden's own account | nothing is applied, because the creator would prove nothing. The Desk says so |
| done or refused | 7 days later | row and receipt are removed online. The store keeps both |

An answer on the site is never a go to print. `approve` refuses words that came from the site.

A visitor request can become an idea or be declined. An idea is a design without a version: nothing can slice or print it.

## The sync

```sh
node lab/web/sync.mjs plan                       # what would go online, without a call
node lab/web/sync.mjs setup --card <card> --owner <Yarden's ID>
node lab/web/sync.mjs once
node lab/web/sync.mjs watch
node lab/web/sync.mjs withdraw                   # the way back
```

Each pass lists every row of the site and compares it with the store. A row that somebody else changed, added or removed is written again, and the Desk names it. The pass reads and applies the orders before it changes anything public, and reads them again before each new row, so a hide that lands meanwhile wins. It writes only changed rows, the running print at most once a minute, and a sign of life every five minutes. Listing everything costs reads: with 11 prints a quiet pass makes about 7 of them.

- **IDs.** `publicId` makes every public ID. An ID that the site cannot hold, or that looks private, becomes `row-<hash>`; `plan` lists these. One bad row is reported and the others go on.
- **Many removals.** A pass that would remove more than a quarter of the public rows removes none of them, because an empty or old store looks the same. The Desk says so. Look at the store, then run `once --allow-delete` if it is right. A hide always goes through.
- **One at a time.** A lock on `LAB_HOME/site-lock.db` allows one sync for each store. The system frees it when the process ends, also after a crash.
- **Errors.** A broken `site.json`, a missing card or an unknown command ends with exit code 1. A kitshn approval or refusal stops the sync; a lost connection makes it wait longer each time.

Its account needs exactly `site.rows_list` and `site.rows_mutate` on the archive card. Never give it `site.import`: that call may name any creator, so it could forge Yarden's orders. The account must not be Yarden's own.

## Release

1. Merge to `main` first. A release from an older tree would remove the new collections from the recipe.
2. Run `npm run check`, `npm run test:site`, `npm run test:lab` and `npm run test:offline`.
3. Deploy comments, then archive, as in the [archive guide](archive.md#permissions). Run `node tools/live.mjs`. The site now looks as before, because the new collections are empty.
4. Give the account of the sync the two calls above.
5. Run `plan` and read every name in `read_these_new_names`. Yarden hides what should not be public with `node lab/cli.mjs hide <job|design>` before anything goes online.
6. Run `setup --card`, then `once`. Look at the site signed out.
7. Yarden signs in, opens `#desk` and copies the ID. Run `setup --owner`.
8. Yarden saves one private note. Run `once`. The Desk must say done, and the signed-out site must not show the note.
9. Start `watch`.

**Back:** stop `watch` and run `node lab/web/sync.mjs withdraw`. It applies the orders that wait, then removes every row of `prints`, `pictures`, `previews`, `orders` and `desk`. The site falls back to the archive alone. The next `once` writes everything again. To undo the pages, deploy the previous release. The store on the PC keeps everything.

## Tests

`npm run test:lab` runs the built site behind the real kitshn rules on this computer as owner, signed out, signed in, and with `view` only. `LAB_COPY=<folder>` uses a copy of a real store and only takes pictures. It and `npm run test:site` may run at the same time; each makes its own build folder. Give the second one another `SITE_PORT` and its own temporary folder. `lab/web/tests/sync.test.mjs` covers lost replies, restarts, foreign changes and the list of public fields. `tests/hidden.test.mjs` covers a build without the hidden records.
