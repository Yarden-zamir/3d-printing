# Print Lab

A private page over the store: what Carl does now, every print, every version of a design in 3D, and what the other tools found.

```sh
npm ci
node lab/web/serve.mjs            # http://127.0.0.1:4860, reads LAB_HOME or ~/.print-lab
node lab/web/serve.mjs --port 4861 --simulate paused   # a made-up printer with a banner on every page
```

Scenes for `--simulate`: printing, paused, idle, stale, disconnected, never. Without the option nothing is simulated.

## What it may do

It reads the store. It writes three things: marks (favourite, verdict, comment, selection for the public site), the pick of an evaluation, and a new draft from changed sizes. It cannot start, stop, pause, send or heat. Those stay with `lab/printer`, the printer and Bambu Studio. Opening the store creates missing tables. Converted meshes and toolpaths are kept in `LAB_HOME/cache/web` and can be deleted at any time.

- It listens on 127.0.0.1. A request with another host name, another origin or a cross-site fetch is refused, so another website cannot read or write through the browser.
- Files from the store are served as pictures, plain text or downloads, never as pages.
- An old report is never shown as the present: `stale`, `disconnected` and `never` each have their own words, and old numbers are greyed under "last heard".

## What agents read and write

`node lab/cli.mjs mark list [subject]` lists Yarden's marks. The newest row per subject and kind counts; the older ones stay. A comment holds `{"part","at":[x,y,z]}` in part coordinates.

| Page | Data | Format |
| --- | --- | --- |
| Now, Carl | `lab/printer` `status(store)` and `explain(store, code)` | `live.mjs`, `fromPrinter`. Without the module: `LAB_HOME/live/state.json` |
| Bench | `assembly` of the version | `lab/README.md`. A joint origin and axis are in assembly coordinates at rest, limits in degrees or mm |
| Checks | rows of `checks`; places from `detail.at` + `detail.part`, or `detail.places [{part, at}]`, in assembly coordinates | reports `print-verify/1` and `print-overlay/1` on the version |
| Ways to print | the newest report with `plans` on the version | `lab/plan`; every field may be missing |
| Toolpath risks | reports `virtual-carl/1` and `virtual-carl-overlay/1` on the slice, with the `sha` of exactly that file | `lab/twin` |
| Advice, track record | rows of `predictions` for exactly these bytes; an attached `virtual-carl/1` report is shown, but its time never proves that it came first | `foresight.mjs`. Advice stands beside its false alarms and decides nothing |
| Failure tests | the newest report `print-benchmark/1` on `printer/carl` | see below |
| Library | `designs.meta.library = {"kind":"joint\|snap\|hole\|surface","use":"…"}` | A part is "proven" only with a passed check that has `detail.physical: true` |
| Evaluations | `designs.meta.evaluation = {"id","title","object","order","brief","stages":[{"label","request"}]}`, one design per object | `versions.provenance.entry = {"contestant","stage":0,"run":1,"numbers":{"seconds","cost_usd","builds",…},"missing"}`, one version per entry, an edit with its parent |
| Sizes | `versions.provenance.parameters = {"entry":"model.py","items":[{"name","label","value","min","max","step","unit","why"}]}` | see below |

While a round is blind the server itself leaves out contestant, engine, label, method, part names and ids. The numbers stay visible.

## Failure tests

`#benchmark` shows any number of methods and prints from one report. `methods.<id> = {title, kind, limits, summary, evidence, commit}`, `cases[] = {job, slice, title, file_sha, outcome, truth, results}`, `not_proven`, and `notes[] = {about: <method id>, text}`. A note stands beside each hit of its method, in the words of the report.

- `outcome`: `failed` and `finished` are counted. Anything else, such as `incident`, is shown and not counted.
- `results.<method>`: `null` is "not tested". Without a true or false `alarm` it is "no yes or no"; a score is never read as an alarm. `layers: [from, to]`, `p` with `range`, and `basis: {failed, prints}` for the count behind a chance. Unknown fields are listed by name.
- `truth.first_seen_layer` is the damage, `truth.layer` only an incident.
- `kind` in free words: "before the print", "blind", "known" or "retrospective", "baseline". Other words are shown as they are. `results.<method>.test` may differ for one print; each kind keeps its own count.

## After a fault

No text of the app may suggest a resume. `caution.mjs` removes such sentences from the printer's official texts and puts what to look at first in front.

## Sizes

The page sends values only. `rebuild.mjs` checks each value against the stored limits, copies the stored `source` files of that version into an empty folder, and runs `entry` there. The source reads `parameters.json` and writes `assembly.json` and its meshes. A success becomes a new draft with its parent, a failure leaves nothing. It works only on the PC itself, not through a remote address.

JavaScript runs under Node's permission model: that folder only, no network, no other program. Python runs with `guard.py`, which refuses the same things from inside Python. That stops mistakes; native code can go around it. So only our own source belongs in the store. Python packages must already be in the uv cache.

## From here to the public site

`sync.mjs` sends the facts of each print, and what Yarden publishes on the site. [One site](../../docs/one-site.md) explains the fields, the orders and the release. Nothing is published from the local page itself. Films, models and originals keep this path:

1. Yarden ticks files on a print or a version. The mark holds role, name and SHA-256. A file that changes later is no longer selected.
2. `#public` shows what each selection still needs: rights, a real photo, crops, metadata, sound, and a draft of the record for `data/`.
3. An agent makes the public copies and shows them. Yarden says go for those copies. The existing runbook in `docs/new-prints.md` publishes them.

The public site never reads the store. Only the sync writes to it, and it takes no order for the printer.

## On the phone

| | Local app | Private kitshn port card | Private Site |
| --- | --- | --- | --- |
| Works | on this PC | anywhere, while this PC is on | anywhere, also when the PC is off |
| Private files | stay on the PC | stay on the PC, pass through Cloudflare when opened | copied to Cloudflare storage |
| Live state | yes | yes | only what was uploaded |
| Limits | none | a temporary card ends after at most 7 days; a lasting one needs a machine grant | 100 MB per file; each change needs an upload |
| Who gets in | whoever uses this PC | the people that Access lets into the Room | the people that Access lets into the Room |

🟢 On the phone, use prints.yarden-zamir.com and sign in: notes, results, questions and publishing are there. The local app stays for models, toolpaths and files. A private port card is only needed to open those away from the PC.

To allow the address: `LAB_WEB_HOSTS=<address of the card> node lab/web/serve.mjs`. Through that address the page only reads; `LAB_WEB_REMOTE_MARKS=1` also allows marks. The app relies on the card for the sign-in: it does not check the Access token itself yet. Do that before a lasting card. No card, grant or deployment exists.

## Tests

`node --test lab/web/tests/*.test.mjs` uses made-up shapes and its own store. The browser tests need `npx playwright install chromium`. On Windows they use the graphics card, and they fail when one million triangles take more than 33 ms at the 95th percentile.
