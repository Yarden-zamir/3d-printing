# One site

prints.yarden-zamir.com shows every print to everybody. Yarden signs in at the foot of any page and gets notes, faults, stock and decisions, also on the phone. It works with the PC off. The local app `lab/web` stays the heavy workbench.

| Part | Where | Who reads | Who writes |
| --- | --- | --- | --- |
| Stories, credits, photos, 3D | `data/*.json` and `media/`, in a release | everybody | a reviewed release |
| Facts of each print, the running print | collection `prints` | everybody, through the queries `lab` and `lab_now` | the PC |
| Pictures that Yarden published | `pictures` | everybody, through `lab_pictures` | the PC |
| Notes, faults, stock, questions, receipts | `desk`, `previews` | controllers | the PC |
| Decisions | `orders` | controllers | controllers; nobody can edit one |

A direct read of any of these collections needs `control`, because a list also names the account that wrote each row. The queries leave that out.

A record of the archive names its print of the store in `job`. The two are then one print on the site, and a hide covers both. Nothing is joined by day or weight. A record without `job` shows only its story, and no owner panel. Other rows appear as prints of their own, without a release.

## What is public

Public by itself: what was printed and when, outcome, time, grams per filament, waste, plate, slicer settings, plans, predictions with their false alarms, fit, checks, the failure test and the print running now.

Designs, studies, their pages and everything in a release are public by default, see `AGENTS.md`. Public after Yarden presses **Publish** on the Desk: the words that Yarden wrote about a print, and a picture that is only in the store. A timelapse and a 3D view come with a release and need no choice; the timelapse is a cropped copy that somebody looked at first. Any other film is chosen there and still needs a checked copy and a release.

Never: serial numbers, codes, addresses, file paths, account data, prices, full recordings from the USB drive, original model files, visitor requests and contacts, toolpaths of other makers’ designs. The simplified 3D view of a printed design is public, with its designer and license beside it.

`site/archive/fields.js` lists the public fields and the form of each value. The PC writes through this list and the page reads through it. Materials, plates, patterns and plan modes come from fixed lists. A name that looks like a path, an address, a contact, a price, a code or a serial number is left out and shown on the Desk; the other rows go on. That check is a net, not a proof: a title such as "Gift for Dana" passes it. `plan` lists every name that was never online, so read it. Hide such a print, or give it another title.

The words of the failure test come only from `data/failure-test.json`, which a person reads before the commit. The numbers come from the report in the store.

**Hide** works for one print or a whole design. Each public row carries `needs`: hashes of the prints and designs that it tells about. The page deletes every row with the hash of the hidden one at once, also when the PC is off. Plans and the failure test go too; the PC writes them again without this print.

A record of the archive disappears from the pages. The public row for it holds only a hash of its ID. The published files still contain the record, so somebody can compare the hash with them until the next release. The Desk says so. The next [release](#release) leaves the record, its media and its own source out.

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
| waiting | the owner is not known yet | it waits. A hide goes into the store as unverified and counts, also after `withdraw`, until Yarden presses **Keep it hidden** or **Show**, or the PC can check the order |
| waiting | **Show** names another print or design than the hidden one | refused: it stays hidden |
| waiting | the PC fails to carry it out | it tries in three passes, then sets the order aside with a receipt. The other orders go on. A hide counts meanwhile |
| any | the PC runs under Yarden's own account | nothing is applied, because the creator would prove nothing. The Desk says so |
| done or refused | 7 days later | row and receipt are removed online. The store keeps both |

An answer on the site is never a go to print. `approve` refuses words that came from the site, and words that contain an answer of the last 24 hours to a question about the same slice or job. Name the slice or job in `subject` when you ask. This is a guard against copying. The rule in the `print` skill is the real protection.

A visitor request can become an idea or be declined. An idea is a design without a version: nothing can slice or print it.

## The sync

```sh
node lab/web/sync.mjs plan                       # what would go online, without a call
node lab/web/sync.mjs setup --card <card> --owner <Yarden's ID>
node lab/web/sync.mjs once
node lab/web/sync.mjs watch
node lab/web/sync.mjs withdraw                   # the way back
```

Each pass lists every row of the site and compares it with the store. A row that somebody else changed, added or removed is written again, and the Desk names it. The pass reads and applies the orders before it changes anything public, and reads them again before each new row, so a hide that lands meanwhile wins. It writes only changed rows, the running print at most once a minute, and a sign of life every five minutes. Listing everything costs reads: with 17 public rows a quiet pass makes 6 of them.

- **IDs.** `publicId` makes every public ID. An ID that the site cannot hold, or that looks private, becomes `row-<hash>`; `plan` lists these. One bad row is reported and the others go on.
- **Many removals.** A pass that would remove more than a quarter of the public rows removes none of them, because an empty or old store looks the same. The Desk says so. Look at the store, then run `once --allow-delete` if it is right. A hide always goes through.
- **One at a time.** A lock on `LAB_HOME/site-lock.db` allows one sync for each store. The system frees it when the process ends, also after a crash.
- **Errors.** A broken `site.json`, a missing card or an unknown command ends with exit code 1. A kitshn approval or refusal stops the sync; a lost connection or rows that keep changing make it wait longer each time and never end `watch`.
- **Another account.** The store remembers which account the sync used. Another one stops with an explanation, because the earlier rows and hides would lose their protection. If the change is meant, run `once --new-account`.

The sync has a login of its own: a device in the kitshn group "Print Lab sync", which may only use `site.rows_list` and `site.rows_mutate` on the archive card, until the end of 2027. Releases run under the thread that makes them, with `release.deploy` and `site.configure`. Never give either one `site.import`: that call may name any creator, so it could forge Yarden's orders. The account must not be Yarden's own.

### Login and automatic start

```sh
node lab/web/login.mjs <group id> [name]          # asks Yarden, saves LAB_HOME/site-login.json for this Windows user only
node lab/web/sync.mjs once --new-account         # once, when the account changed
pwsh lab/web/autostart.ps1                       # starts watch now and at each sign-in to Windows; from the main checkout
pwsh lab/web/autostart.ps1 -Restart              # after every release: watch keeps the old code and records until then
```

The token lasts one year. To renew it, move `site-login.json` away and run `login.mjs` again. Yarden ends the old one in kitshn under **Who** → the device → **Revoke device / token…**. `watch` writes to `LAB_HOME/sync.log`.

## Release

Only `node tools/release.mjs` makes a release, and only on the workshop PC. It syncs once, reads the hidden prints from the store, builds `dist` without them and marks it. If `watch` runs, it waits for the next pass instead. It stops when

- `site.json` in `LAB_HOME` does not name the archive card, or the store does not know the prints of the archive: a scratch store,
- the store never synced, synced last more than a day ago, or is a copy in another folder,
- the store has no table `hidden`,
- its last pass was blocked by many removals,
- `private/hidden.json` exists and says something else.

`kitshn deploy` runs the build step of the recipe first, which is `node tools/release.mjs verify`. It refuses any other build, also `npm run build`, a release older than six hours, changed files, files that still hold a hidden print, and a hide that came after the build. Once a sync exists, it syncs again first, so that a hide from the phone counts. Only one release runs at a time in a checkout. So run the tests first, then the release, then deploy.

**Before the first sync** there is no pass, because the collections come with the first release and the rights of the sync can come later. `node tools/release.mjs --before-sync` leaves the sync out, for the first release and for each one after it until the sync has run. It works only while this store never synced and the live site has no query `lab`, or no row in it. The Desk has nothing to hide then, so the store knows everything.

1. Merge to `main` first. A release from an older tree would remove the new collections from the recipe.
2. Run `npm run check`, `npm run test:site`, `npm run test:play`, `npm run test:lab` and `npm run test:offline`. `check` rebuilds `dist`, which `test:offline` reads: let it finish first, and run `test:offline` with nothing beside it, because it opens one file of 250 MB. The three others may run together, but not while another checkout runs them: they use the same ports.
3. Run `node lab/web/sync.mjs setup --card <archive card>`, then `plan`. Read every name in `read_these_new_names`. Yarden hides what should not be public with `node lab/cli.mjs hide <job|design>`. `node lab/cli.mjs hidden` lists the archive records that the release will leave out.
4. Run `node tools/release.mjs --before-sync`. Deploy comments, then archive, as in the [archive guide](archive.md#permissions). Run `node tools/live.mjs`. The site looks as before, because the new collections are empty.
5. Give the account of the sync its [rights](#the-sync).
6. Run `once`. Look at the site signed out.
7. Yarden signs in, opens `#desk` and copies the ID. Run `setup --owner`, then `once`.
8. Run the [checks on the live site](#checks-on-the-live-site).
9. Set up the [login and the automatic start](#login-and-automatic-start).

Every later release: tests, `node tools/release.mjs`, deploy comments, deploy archive, `node tools/live.mjs`, `pwsh lab/web/autostart.ps1 -Restart`. If the running watch needs new records or sync rules for the release, also restart it after the tests and before `node tools/release.mjs`. Check the new passes in `LAB_HOME/sync.log` for withheld fields; earlier entries remain in the log.

### Checks on the live site

Stop `watch`, then run `node lab/web/live-check.mjs`. It goes through these steps, stops at the first failure and removes its made-up data at the end, also after a failure. A number runs one step. `cleanup` removes what a crash left behind.

1. The site says who wrote a row, and the sync is not Yarden.
2. Nobody holds `site.import`. Read the printed list of rights.
3. A signed-out visitor reads no collection. By hand: sign in without control and open `#desk`.
4. The refusals of the site are understood.
5. A list comes in pages without a gap.
6. A hide from the phone while the PC is off. The script puts a made-up print online, prints its link and waits ten minutes for Yarden to hide it.
7. A hidden record is gone from the published files. It is skipped until a release leaves one out.
8. `withdraw`, then back. The facts are offline for a moment.

**Back:** stop `watch` and run `node lab/web/sync.mjs withdraw`. It applies the orders that wait and keeps every hide that it could not check, then removes every row of `prints`, `pictures`, `previews`, `orders` and `desk`. The site falls back to the archive alone. The next `once` writes everything again. To undo the pages, deploy the previous release. The store on the PC keeps everything.

## Tests

`npm run test:lab` runs the built site behind the real kitshn rules on this computer as owner, signed out, signed in, and with `view` only. `LAB_COPY=<folder>` uses a copy of a real store and only takes pictures. It may run at the same time as `npm run test:site`: each makes its own build folder and uses its own ports. `lab/web/tests/sync.test.mjs` covers lost replies, restarts, foreign changes and the list of public fields. `tests/hidden.test.mjs` covers a build without the hidden records and every reason to refuse a release. `npm run test:lab` also runs the checks for the live site.
