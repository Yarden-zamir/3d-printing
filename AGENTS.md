# Carl, Bambu Lab P2S

## Who does what

| Task | Skill in `.agents/skills` |
| --- | --- |
| Coordinate: start model threads, pass on feedback, print, release, pipeline | `coordinate` |
| Build or change one model, in its own thread and branch | `model` |
| Slice, start, watch and record a print on Carl | `print`, the coordinator alone |
| Put a print or a model on the site | `archive-print` |

Read the `SKILL.md` of your task first, also if your tool cannot call it. Subagents follow the skill of the thread that started them and run at medium effort or lower. A sign-off on a design is not a go to print.

## Carl

For each authorized print on Carl, enable Traditional timelapse in the send options. For a queue integration, set timelapse explicitly and verify it on the queued job. Conditional camera commands in a slice alone cannot enable recording.

Keep the user's 1080p print recording on the printer's USB drive enabled. The user selected 1080p on 20 December 2026. Verify storage and recording status when available. If USB video is unavailable, the user accepts timelapse alone. Report any recording gap. Preserve a useful failure clip before it rolls off the drive. Keep these recordings private; timelapses are public by default, see below.

Run the raised Pixel 9a cases as separate jobs. Confirm the plate was cleared before the next case. A request for preparation, research or a slice alone does not authorize printing.

## Save what you learn

When Yarden corrects you or decides something, or a step fails in a way that can come back, write the rule down in the same turn, in the file where the next agent meets it:

- a fact about a print, spool or part: the store (`node lab/cli.mjs`)
- a way to work: the skill of that task, replacing the rule it changes
- the public site: `.agents/skills/archive-print` and `docs/archive.md`
- what holds for the whole project, such as what may be public: this file
- something a program can check: code or a test, and no prose

Remove or correct the rule it replaces, in every file that repeats it. Agent memory is private to one machine, so it is never the only place. Tell Yarden in one line what you saved and where.

## Workshop and archive

Treat a site request as an idea for review. Never turn it into an automatic queue entry or printer command. **Everything we make is public by default, without asking**: designs and studies, also ones that nobody printed, their pages, text, sources, pictures, 3D views, playground, print facts, timelapses and failures. Yarden decided this on 1 January 2027. Release it when it is ready and say afterwards what went out. Mark what is only calculated or not printed yet, and claim nothing that is not proven. Private stays: what Yarden calls private, gifts (hide them before the sync runs), people, location data, papers, screens, account data and codes, full recordings from the USB drive, original media and model files, visitor requests, and notes that Yarden writes on the Desk until they press Publish. So look at each picture and text first; publish timelapses in the cropped copy of `tools/new-print.mjs`. Every design we printed gets a 3D view, also one by another maker, with the designer and the license beside it; their original files are never offered for download. Download the model of a design we printed from its own listing without asking. Public is never a go to print. The public site has no control of the printer. See `docs/one-site.md`. Keep source licenses, print outcomes and fit checks separate.
