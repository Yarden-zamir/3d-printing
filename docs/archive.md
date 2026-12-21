# Maintain Print Lab

## Record an object once

Use a stable lowercase ID. Keep the same ID when orientation or support settings change. Give a changed button, relief or cavity its own ID. Add new workshop designs in `data/studies.json` and credits in `data/sources.json`. The December case importer owns `data/cases.json` and `data/private-files.json`.

A model needs its name, series, device or object type, variant, source key, brief description, three dimensions in mm and `models/<id>.webp`. Optional slice estimates use minutes and grams. Put private CAD in the local vault. For an original, shareable design, preserve the editable program in the project too.

Render a fixed view from an actual mesh. Use `uv run tools/render.py <model.stl> media/models/<id>.webp --part` for an ordinary part already facing up. The default camera flips X and Z to see the historical phone cases from the back. Inspect the camera opening and button side.

## Record a physical attempt

Add one entry to `data/prints.json`. Use an ISO local start date, printer, material, setup, what happened and a stable ID. Every model on the plate has its own outcome, `printed` or `failed`. Keep an interrupted print in the history. A confirmed success always wins on a model card. A fit test is separate from a completed job. Keep uncertain records out of the public results until there is evidence.

Link photos and clips to the attempt. Assign stable media IDs. Comments use these IDs, so renaming one disconnects its earlier discussion. A print without media can use an empty list.

For a design printed directly from another maker, add a credit to `data/sources.json` with `standalone: true`, the original listing, designer, license and exact profile link. Use its stable key in the print outcomes. This adds it to history and the request form without counting it as a workshop design. Include a `creditTitle` with any `creditUrl` for a remix.

Use Bambu Studio → Print History to check the result of each plate. Record its local start date, elapsed time between the displayed times and Studio’s filament estimate. Exclude account and job identifiers. A canceled plate counts as a failed attempt for each unfinished model. The five December entries match the history visible on 21 December 2026. The first three have original illustrations in `art/`. Label illustrations in the caption and use the media ID `illustration`. Keep designer photos and private Studio screenshots off the site.

## Publish only selected copies

The local workspace keeps originals under `private/archive`. This is an ignored link to storage beside the checkout. Neither the repository nor the site contains an editable copy of the restricted cases. Use `node tools/vault.mjs verify` to check every indexed file, or `node tools/vault.mjs locate daybreak` to locate a case. Set `PRINT_ARCHIVE` for an alternate local copy.

1. Check the license. Crop to the part, strip image metadata, remove audio and review all footage for faces, surroundings and device identifiers. Keep the unedited originals private.
2. Put public media in `media/approved` and list each file in the appropriate print record. Use a WebP poster for video. Short H.264 clips play from a local browser blob so seeking works even on a host that ignores range requests.
3. Record each reviewed derivative with `node tools/vault.mjs approve approved/<filename> models/<id>.webp`. Examine the resulting changes. The build rejects unlisted files, mismatches and unexpected public fields. A digest checks bytes, not the privacy of what they show.
4. Run `npm run check` and `npm run test:site`. Review the two distribution directories. Test a phone viewport, comment login, video seeking and model links. Deploy the comments service first when new discussion targets arrive.

## Permissions

The archive grants public view. Only the group **family and friends (public)** and existing controllers should get write access there. A signed-in member with use access submits requests and sees their own records. Controllers can see the inbox. No printer integration consumes these rows.

The sibling discussion site grants public view and the built-in **People** set use. A person with a Kitshn login can leave comments without joining the request group. The public query omits account identifiers. Nicknames are chosen by visitors. Authors and controllers can remove a comment. Use Kitshn to moderate an invalid row that the public query hides.

Sign-in on each host uses Kitshn. Keep both sites on the same registrable domain. They have separate storage and clients accept only the expected origin. Never use public write access to simplify login.

Both approved card IDs are bound in `kitshn.recipe.ts`. Run `kitshn deploy --app comments --wait-for-approval 1800`, then `kitshn deploy --app archive --wait-for-approval 1800` with the reviewed tree. Confirm the server, site ownership, effective Wires and published paths before a change. A one-time card approval does not cover an upload or a public grant. Check the serving release and verify anonymous access after each deployment. Do not use an ambiguous response as permission to publish again.

To make a read-only, standalone copy, build first and run `npm run test:offline`. Open `.local/Print-Lab.html` in a browser. It includes the reviewed photos, renders, illustrations and timelapse. Request links offer to open the live site. The offline copy cannot send requests or comments.

After publication, `node tools/live.mjs` checks the public files against the current local build, probes the sign-in redirect, and confirms that anonymous visitors can read the public discussion and cannot read requests. A controller must still verify actual group membership and login on Kitshn.
