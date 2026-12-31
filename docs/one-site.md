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

`lab/web/public.mjs` lists the public fields. A field outside the list stops the sync. Names that look like a path, an address, a contact or a serial number are left out and shown on the Desk. That check is a net, not a proof: a title such as "Gift for Dana" passes it. Hide such a print, or give it another title.

**Hide** works for one print or a whole design. The page removes the live rows at once, also when the PC is off. A record of the archive disappears from the pages, but its story and photos stay in the published files until the next release.

```fields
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
gone.record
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
now.print
now.title
now.state
now.percent
now.layer
now.layers
now.ends
now.at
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
picture.print
picture.width
picture.height
picture.data
```

## Decisions

There is no order for the printer. To change a running print, open Bambu Handy or use the printer panel, and look at the print first.

An order is a small row: kind, subject, and if needed value, note and `base`, the value that the page showed. The PC applies it when the creator is Yarden's ID from `LAB_HOME/site.json`. It records the effect and the receipt in one transaction, then writes the receipt to `desk/order-<id>`.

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
| waiting | written by another account, or edited | refused |
| any | the PC runs under Yarden's own account | nothing is applied, because the creator would prove nothing. The Desk says so |
| done or refused | 7 days later | row and receipt are removed online. The store keeps both |

A visitor request can become an idea or be declined. An idea is a design without a version: nothing can slice or print it.

## The sync

```sh
node lab/web/sync.mjs plan                       # what would go online, without a call
node lab/web/sync.mjs setup --card <card> --owner <Yarden's ID>
node lab/web/sync.mjs once
node lab/web/sync.mjs watch
```

It reads and applies the orders first and changes the site after that, so a hidden print cannot come back. It writes only changed rows, the running print at most once a minute, and a sign of life every five minutes. A kitshn approval or refusal stops it; a lost connection makes it wait longer each time. Two syncs cannot run at once on one PC.

Its account needs exactly `site.rows_list` and `site.rows_mutate` on the archive card. Never give it `site.import`: that call may name any creator, so it could forge Yarden's orders. The account must not be Yarden's own.

## Release

1. Merge to `main` first. A release from an older tree would remove the new collections from the recipe.
2. Run `npm run check`, `npm run test:site`, `npm run test:lab` and `npm run test:offline`.
3. Deploy comments, then archive, as in the [archive guide](archive.md#permissions). Run `node tools/live.mjs`. The site now looks as before, because the new collections are empty.
4. Give the account of the sync the two calls above.
5. Run `plan` and read it. Yarden hides what should not be public with `node lab/cli.mjs hide <job|design>` before anything goes online.
6. Run `setup --card`, then `once`. Look at the site signed out.
7. Yarden signs in, opens `#desk` and copies the ID. Run `setup --owner`.
8. Yarden saves one private note. Run `once`. The Desk must say done, and the signed-out site must not show the note.
9. Start `watch`.

**Back:** stop `watch`. To take the facts offline, delete the rows of `prints` and `pictures`; the site falls back to the archive alone. To undo the pages, deploy the previous release. The store on the PC is not changed by any of this.

## Tests

`npm run test:lab` runs the built site behind the real kitshn rules on this computer as owner, signed out, signed in, and with `view` only. `LAB_COPY=<folder>` uses a copy of a real store and only takes pictures. `lab/web/tests/sync.test.mjs` covers lost replies, restarts and the list of public fields.
