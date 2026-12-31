# Add new prints automatically

A scheduled task in the Print Lab thread follows this runbook. It also works by hand. It reads Studio, never the printer controls. A new record never starts, repeats or queues a print.

## Machine

It needs Bambu Studio signed in and open on Carl’s Device page, a desktop that is signed in and unlocked, T3 Code, Node, Git, the `gh` login, `kitshn` and FFmpeg. ImageMagick is only needed when FFmpeg cannot write WebP. Clone with `core.autocrlf=false` on Windows, because the build compares file hashes. Run `npm ci` and `npx playwright install chromium-headless-shell` once. Publishing needs `release.deploy` and `site.configure` on both cards for the thread that runs it.

## 1. Is there anything new?

Run `swift tools/studio-job.swift` on a Mac, or `powershell -NoProfile -ExecutionPolicy Bypass -File tools/studio-job.ps1` on Windows. It reads the newest job from the Studio window without a click. Compare it with `latest` in [studio-jobs.json](../data/studio-jobs.json).

- Same title and `Finished`: stop. A repeat of the same design looks the same here, so read Print History once a week anyway.
- `Printing` or `Paused`: stop. The next run adds it.
- Another title, or an error: go on.

## 2. Read the facts

Ask an agent with computer use to read Studio → Home → Print History, for every job that started after `until`: title, result, start and end, filaments with grams, plate and number of objects. It also downloads the new timelapses under Device → Storage. Forbid everything else: print controls, settings, deleting, saving or closing the open project, and any security prompt. Put the originals in `private/archive/timelapses` under their own names. Their time runs about six hours ahead of Print History.

## 3. Find the credit

Search for the exact title. Confirm the design by its picture and name the designer, the license and the listing. Never work around a bot check. Never guess. Without a confirmed listing, park the job with `node tools/new-print.mjs hold <job.json>` and ask Yarden for the link. A canceled plate counts as `failed`. Leave out a job that was canceled within its first minutes and say so in the story of the next one.

## 4. Make and check the pictures

Write a job file in `.local/new-prints`:

```json
{
  "id": "curved-star",
  "start": "2026-12-26 09:32",
  "studioTitle": "Curved Star Fidget",
  "title": "Curved Star Fidget",
  "job": "job-curved-star",
  "outcome": "printed",
  "duration": "1h 56m",
  "weight": 88.08,
  "material": "PLA and TPU for AMS",
  "setup": "One star · Textured PEI",
  "summary": "One or two sentences for the card.",
  "story": "What we made it of, how it came out and what is still unknown.",
  "timelapse": "video_2026-12-26_15-42-35.mp4",
  "tall": true,
  "plate": "1300x900+130+100",
  "plateCaption": "Our finished star on the plate, seen by the printer camera.",
  "filmCaption": "The star printing.",
  "listing": { "key": "makerworld-2034355", "title": "…", "by": "…", "url": "https://…", "license": "…", "device": "Fidget toy" }
}
```

`"job": "<ID>"` names the print in the workshop store (`node lab/cli.mjs job list`). The site joins both by this ID only. Write `"none"` when the store has no such print; the record then has no facts and no owner panel.

For a known design give only the `key` of its listing. Set `tall` when the print is higher than about 60 mm. `plate` is a crop of the last frame. Yarden’s own photos go to `media/approved` first and into `photos`, with `id`, `file` and `caption`. They lead the record.

Run `node tools/new-print.mjs prepare <job.json>` and look at the contact sheet and the photo. No person, room, screen, label or serial number may show. Describe only what the pictures and Print History show. Every design gets a 3D view, see [3D views of printed designs](archive.md#3d-views-of-printed-designs). Publish the record first if the model file is still missing, and tell Yarden which file is needed.

## 5. Publish

Run `node tools/new-print.mjs add <job.json>`, `npm run check` and `node tests/site.mjs anonymous`. Commit and push. On the workshop PC run `node tools/release.mjs`: it leaves out what Yarden hid, and a deploy of any other build is refused. Another computer can prepare the record but cannot release it. Deploy comments, then archive, and run `node tools/live.mjs`. Stop at the first failure, publish nothing and tell Yarden. Report what was added, with links, and what waits for a link or a photo. Say nothing when there was nothing new.
