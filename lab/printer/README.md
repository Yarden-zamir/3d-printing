# Carl · Windows P2S recorder

**Keep Bambu Cloud and Handy.** Enable **Settings → LAN Only → LAN Only Liveview** for the camera. Leave **LAN Only itself and Developer Mode off**. Keep the USB drive inserted and the 1080p print-recording setting on. No site action starts a print. No command changes those settings. There is no verified autonomous signed control route for this configuration. See [the source comparison](DECISION.md), [media protocol](MEDIA.md) and [Studio safety boundary](STUDIO.md).

## First live test — reads only

Use PowerShell from the repo, Node 24+ and FFmpeg on PATH. The recorder uses the normal private `LAB_HOME`. Put a UTF-8 file containing a JSON object with string keys `serial` (full P2S serial) and `accessCode` (eight alphanumeric characters) **outside** Git and the store, readable only by the operator. A BOM is OK. Do not put either value in arguments, environment variables or shell history. No Studio configuration, cloud token, certificate file or network scan is needed.

```powershell
npm ci --prefix lab/printer --ignore-scripts
$cli = (Resolve-Path lab/printer/cli.mjs).Path
$lan = @('--host', '<private IPv4>', '--code-file', '<private JSON path>')
node $cli watch --once @lan
node $cli status
node $cli materials
node $cli storage list @lan
node $cli snapshot @lan
```

Use an independently verified SHA-256 leaf fingerprint with `--pin` where available. **Without a pin use only a trusted isolated LAN**: TLS encrypts but cannot authenticate the device; an impostor could receive the login. The first MQTT result includes its fingerprint. Verify before pinning future calls; ports may have different peers. MQTT, storage and camera are independent tests. A failure on one is not evidence about the others.

1. Compare the state, AMS slots, nozzle, bed, camera flags, capacity and `signaturesRequired` to the panel. The command waits for push_status, not a command echo. If the report is stale or values are null, they are not confirmed. Do not issue a control as a test.
2. Check every storage source, including **internal timelapses and USB**. Zero recognized entries is not the same as an unavailable index. If a finished clip is listed: `node $cli storage get --path '<exact listed remote path>' @lan`. Inspect the private copy and JPEG at `store.pathOf(result.file.sha)`. Attach only a known match with `--job <id>`; otherwise the subject is `printer/carl`. A timelapse flag does not prove a saved file. Preserve a useful failure clip before rotation. Report absent or unverified footage.
3. Run `node $cli watch --frames 60 --budget-mb 512 @lan` during an independently authorized print. Compare layers, a naturally occurring pause if any and the end state to the printer. Afterward check both indexes again. Do not manufacture a pause. Do not switch modes or assume the plate is clear.

## Reading and recording

```powershell
node $cli history
node $cli problems --job job-2026-12-29-defy-left
node $cli diagnose --job job-2026-12-29-defy-left
node $cli explain HMS_0500_0500_0001_0007
node $cli explain 0C00-C004
node $cli materials --slice <slice-id>
node $cli simulate
node --test lab/printer/*.test.mjs lab/tests/store.test.mjs
```

Each command prints JSON; watch streams one object per line. Failures exit nonzero, except that continuous watch reports transient failures and reconnects. `status` reads the last checkpoint, **not** a fresh network query. `connected` means a report was observed in the last 90 seconds without a known disconnect, not proof that the process is still alive. `watch --once` writes the observation and exits without capturing frames. History includes imported jobs. No missed cloud history is silently fabricated.

Use **one continuous watcher** per store. It checkpoints after each delta in the same SQLite transaction as the job and events. Events include layer and temperature at the time of the change, further temperature samples every minute, AMS, recording, code appearances/clears and pause edges. Unknown values remain null. Snapshot and history reads never send control requests. The recorder asks only for pushall on connection. It uses clean MQTT sessions and backs off from 10 to 120 seconds after failures.

| Transition | Durable result |
|---|---|
| Idle → active | New job. Link a verified dispatch by its unique task and filename. Filename and layer count alone can populate `meta.sliceCandidate`, never the slice, version, time or filament estimates. |
| First contact mid-print | Record the current job; unknown start unless a usable firmware time exists. Do not claim complete pause coverage. |
| Pause → pause → active or terminal | One pause and one closing event. `observedSeconds` excludes unobserved gaps. Actual durations remain null if continuity was lost. |
| Disconnect, process restart, repeated frame | Resume from the checkpoint. Ignore older offline replays and duplicate transitions. The same nonzero task stays bound across a temporary zero without a gap. A new watcher breaks coverage. The control connection adds evidence but cannot replace the watcher. |
| Live clock moves backwards | Treat future-dated observations as stale. Record a gap, invalidate clearance and continue from the corrected clock. The order in which approvals were stored matters even after the clock catches up. |
| Changed task, file or layer count after a gap, rollback in layer and percent across a gap, or unexplained idle | Mark the prior outcome unknown. Require a fresh matching nonzero task or filename to carry identity across a gap. The same layer count alone proves nothing. |
| Matching terminal report | Close the observed job once. After a gap keep `ended_at` and `actual_s` null; the report time is only `meta.endedAtUpperBound`. First contact with an old FINISH does not create a phantom job. |

Continuous watch requests a JPEG at each pause or newly reported problem (one request for simultaneous alerts), plus the first active report at or after every `--frames N` seconds; default interval 0 means alarms only. `--budget-mb` is a **store-wide limit for watcher photos**, including prior sessions. Zero disables them. No auto-deletion. Frames carry the triggering job, layer, observation time, trigger and receipt time, never guessed exposure time (`age: null`). A failed capture becomes a frame-gap event. Sparse reports, camera latency, outages or budget exhaustion can leave gaps. There is no external push notification service.

For login, **do not install until the live pilot passes**. In Task Scheduler create an opt-in *At log on* task for the operator, no elevation, one instance only, no run-time cutoff, restart on failure. Program: absolute `node.exe` from `(Get-Command node).Source`. Start in the permanent repo. Arguments (substitute stable absolute paths, IP and verified pin):

```text
"C:\path\to\lab\printer\cli.mjs" watch --host <IP> --code-file "C:\private\carl.json" --pin <fingerprint> --frames 60 --budget-mb 512
```

Keep the PC awake. Use the same user's LAB_HOME. Check the status timestamp after login. Stop a foreground watcher with Ctrl+C.

## Site and diagnosis

```js
import { status, history, problems, materials, diagnose, explain } from './lab/printer/index.mjs';
const now = status(store);
const jobs = history(store);
const alerts = problems(store, { job: now.job });
const stock = materials(store, { slice: sliceId });
const report = diagnose(store, { job: jobId });
const details = await explain(store, '0C00C004');
```

Keep these calls on the private server. Never accept arbitrary filesystem paths from the site. Only `explain` may go online: on first use it downloads a fixed public [P2S catalog](DECISION.md), verifies its SHA-256 and caches it privately. It sends no local codes. Not every official entry has text or a fix. Distinguish vendor text from workshop advice. Diagnosis ranks hypotheses, not verdicts; photos are evidence links and annotations, not pixel analysis. Use `--layer 65 --shift-mm 16 --symptom "spaghetti pause" --path '<slice.gcode.3mf>'` for a direct check. A supplied path must match a linked slice.

On the imported left Defy stand the actual slice places layer 65 at **16.25 mm**, one layer above the reported shift height. No explicit pause, tool selection or heater change at layers 64–66. XY position loss around pause/resume is plausible, as is a shift which *triggered* the alert. No contemporaneous photos or temperatures were attached to that job. Its approximate pause time is not a measured duration.

## Operator-only control

Do **not** connect a public request handler to these commands. Control requires the normal connection options plus a verified `--pin`. The read-only import above does not export control. Under signed firmware the default LAN route refuses; **use Handy or Studio directly**. The separate opt-in `--route studio` has strict [UI Automation preconditions](STUDIO.md) and is expected to refuse stock windows. There is no automatic fallback. LAN Only + Developer Mode would disconnect Handy and cloud; the program never enables it.

- **Pause**: `pause` needs no approval or readiness flag. If emergency control fails, act at the printer, Studio or Handy. **Stop**: `stop --words "owner quote"` destroys a print. Quote the owner's explicit instruction; no slice go or readiness flag is needed. Each request, even a refusal, is recorded. Never put credentials in a quote.
- **Light and speed**: `light on|off` and `speed 1..4 --job ID` require explicit authority and `--confirm-ready` after physical inspection. There are no free-form G-code, heating, load/unload or drying commands.

### Continuing a paused job

Never resume over damage or missing supports. Record damage as an event of kind `damage` or `meta.damage: true`. A prior fault (even if cleared), repeated pause, damage, manual note, story or outcome blocks continuation. Unknown event sources block it too; only `printer`, `operator` and `calculated` are recognized. This includes reports without a job ID since the job began and notes inserted after the pause, even if backdated. Stop safely and inspect. **AMS retry is panel-only** after inspection. There is no remote retry or approval for it.

Require uninterrupted, pinned continuous watch from before the start through the current pause. A first sighting already paused, incomplete start, gap or watcher restart rules out remote resume. After inspecting a safe, fault-free first pause and obtaining explicit authority, run `node $cli approve resume --job ID --words "owner quote"` offline. Pass the returned `approval` to `resume --job ID --approval ID --confirm-ready` with the same pinned connection options. Another watcher report must overlap the live status check. This is **not** a start approval. It expires in five minutes and is bound to the job, nonzero subtask, pause, action and linked slice bytes if known. One attempt per pause, even across separate approvals or a lost reply. It is claimed before publishing or invoking Studio.

### Sending a slice

1. Run a continuous `watch` with the same verified `--pin` and store **before** the go. Keep it running. Require explicit fault-free **IDLE** or **FINISH**. A persistent FINISH is fine only if the watcher saw it **before** approval and the task did not change. Neither an unpinned read nor `watch --once` establishes continuity. A gap, watcher restart, stale report, state change, start or new finish invalidates plate clearance. A fresh watcher report must overlap the sender's live observation.
2. Check empty plate, correct printer, nozzle, color, material, sufficient filament and safe surroundings. Only after explicit authorization use `node lab/cli.mjs approve SLICE --words "owner quote" --plate-clear`. Never use a site submission. Use its `id` with `send --slice SLICE --approval ID --map A1,A2 --confirm-ready` (alias `start`) and the pinned connection. Map used filaments in slice order to distinct slots on AMS A. Unknown remaining weight is not assurance of sufficiency.
3. LAN send requires explicit unsigned firmware status, matching P2S preset/nozzle, one Traditional sliced plate, healthy USB and no reported faults. It consumes the exact-file go before FTPS, checks the uploaded bytes by readback, requests another full report and rechecks expiry and intervening activity. A transaction claims the start before publishing. The request sets timelapse true, then waits for a matching **RUNNING** task and a positive current timelapse report. Recording indicators are checked separately. No proof of saved video until the file is retrieved.
4. **Never resend blindly.** `status.pendingStart` shows a claim until an active report matches both task and unique remote title or filename. A crash or lost reply does not free it, even for another approval. No local transaction can lock out an operator using the panel or Handy.

### Reconciling a pending start

Wait for the original sender to exit. Inspect the printer and its job list. If the owner confirms that this specific start should be released, use `node $cli release-start --claim ID --words "owner quote" --pin PIN @lan` with the `claim` from `status.pendingStart`. The claim must be at least four minutes old, because the printer can still act on a late command before then. This reads fresh status from the originally pinned peer and clears just that claim in the store. It requires IDLE or FINISH with a different or explicitly empty task. An unknown task or a match to the pending task, title or filename blocks release. It does not cancel, retry, send or restore an approval. Recheck the plate, wait for a new pinned watcher observation and obtain a new go before any future send.

All device support is provisional until exercised on the actual firmware. The simulator and packet fixtures use temporary stores and no hardware. `simulate` leaves its new scratch store for inspection; it cannot target the live store.
