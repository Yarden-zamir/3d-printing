# Maintain Print Lab

## Record an object once

Use a stable lowercase ID. Keep the same ID when orientation or support settings change. Give a changed button, relief or cavity its own ID. Add new workshop designs in `data/studies.json` and credits in `data/sources.json`. The December case importer owns `data/cases.json` and `data/private-files.json`.

A model needs its name, series, device or object type, variant, source key, brief description, three dimensions in mm and `models/<id>.webp`. Optional slice estimates use minutes and grams. Put private CAD in the local vault. For an original, shareable design, preserve the editable program in the project too.

Render a fixed view from an actual mesh. Use `uv run tools/render.py <model.stl> media/models/<id>.webp --part` for an ordinary part already facing up. The default camera flips X and Z to see the historical phone cases from the back. Inspect the camera opening and button side.

Generate and check [interactive views](views.md) for the new model before building, then its [play data](play.md).

## Record a physical attempt

Add one entry to `data/prints.json`. Use an ISO local start date, printer, material, setup, what happened and a stable ID. Every model on the plate has its own outcome, `printed` or `failed`. Keep an interrupted print in the history. A confirmed success always wins on a model card. A fit test is separate from a completed job. Keep uncertain records out of the public results until there is evidence.

Link photos and clips to the attempt. Assign stable media IDs. Comments use these IDs, so renaming one disconnects its earlier discussion. The page of each object shows the pictures of all its prints. When a picture shows only one object of a shared plate, set `of` to that object so that the others leave it out. A print without media can use an empty list.

For a design printed directly from another maker, add a credit to `data/sources.json` with `standalone: true`, the original listing, designer, license and exact profile link. Link the listing itself when the printed profile is unknown. Use its stable key in the print outcomes. Then add its 3D model to `data/published-models.json`. Use the source key as both `id` and `source`. The card opens the model page, credits the designer and links to the original in a new tab. Include a `creditTitle` with any `creditUrl` for a remix.

Set `photo` on the model to a still from one of its print records to lead with a photo on the card. The card shows the 3D model once a visitor picks a filament or turns it. Original colors brings the photo back. Prefer our own photo of the print. Use the designer’s listing photo when we have none.

For published geometry, orient the mesh with X right, Y up and Z toward the viewer, and store it as `private/published/<id>.stl` for a single color, or [one file per color](#3d-views-of-printed-designs). Record its SHA-256 in `data/published-geometry.json`. Until the geometry is here, a design can go without a model entry. Its card then opens the print record. Set `device` on the source for the object filter.

Use Bambu Studio → Print History to check the result of each plate. Record its local start date, elapsed time between the displayed times and Studio’s filament estimate. Exclude account and job identifiers. A canceled plate counts as a failed attempt for each unfinished model. Leave out the duration and weight when Print History was not checked. All entries match the history visible on 27 December 2026, which shows the Flexi Pangolin with a rounded duration only. MakerWorld may ask for a bot check. Do not work around it. Search engines often show the designer and license of a listing. The first three have original illustrations in `art/`. Label illustrations in the caption, use the media ID `illustration` or `illustration-<view>` and list them last. Start each caption with “Drawing” or “Illustration”. A gallery can consist entirely of drawings. A drawing never leads a record that has a photo. When we have no photo of our print, the designer’s listing photo can lead. Set `by` to the designer and say in the caption that it is not our print. State its license position in `NOTICE.md`. Keep private Studio screenshots off the site.

New jobs follow [the runbook for new prints](new-prints.md), which does all of this with one tool.

## 3D views of printed designs

Every printed design gets a 3D view, our own and those of other makers. A visitor can extract this simplified geometry. Yarden knows this and decided on 1 January 2027 to show other makers’ designs too, with their license.

**Our own design.** Add it to `tools/own-models.py` with the parts we printed, in the pose people should see first. Leave out hardware and the things it holds. Group the names by color, not by moving part. The tool writes the private meshes and prints their digests and the assembled size.

**Several colors.** Use the actual parts or an explicit material assignment. A relief or a recess alone is not evidence for a second color. A single gradient spool still counts as one filament.

1. In `data/published-models.json`, give the design two to four `areas` in a stable order. Each `name` describes the parts that change together. Each `filament` is a catalog ID with a swatch, which supplies both color and material. Poppy has `{"name":"Body, head & gill veins","filament":"esun-petg-hs-black"}` followed by `{"name":"Gills, face & paws","filament":"53200"}`. The catalog preview and older one-filament links change just the first area, so put the main color first.
2. Keep the meshes in one coordinate system. Save `private/published/<id>-1.stl`, `<id>-2.stl`, etc. in area order, **without centering them separately**. Record an array of SHA-256 digests in the same order under the model ID. For a single color leave out `areas` and keep one unnumbered file and one digest string.
3. For the fixed illustration use the same colors, e.g. `uv run tools/render.py private/published/poppy-axolotl-1.stl .local/proofs/poppy-axolotl.webp --part --color 222425 --area private/published/poppy-axolotl-2.stl ED0000`. Repeat `--area` for any further colors. Review it before copying to `media/models` and approving.
4. Follow the interactive preview steps below. Include each matching `-mask.webp` alongside the five lighting images and one numbered `.bin` per area. Check the face assignments on both the still image and the rotating model. Keep the area order: links and private requests store the filament IDs in that order, joined by `+`. Requests also keep the names and material labels as displayed at the time.

**Another maker’s design.**

1. Get the model from its own listing, through Yarden’s account in Bambu Studio. MakerWorld answers automated reads with 403; do not work around it. Yarden gave a standing yes on 1 January 2027: download the model of any design we printed, from its own listing, without asking again. Say afterwards what you downloaded. Ask before any other download. Never take a copy from another site. In Studio open Print History → the print → **Open Model**. **Download and Open** takes the first print profile of the listing, not the one we printed. Compare hours and colors under **Print Files** and select ours first. Cancel the question about adapting the printer. The file lands in Downloads, and it names its designer and license. For the listing’s number read `modelid` in the address of the page in Studio with UI Automation.
2. Keep the original private in `private/originals/<id>/`. Add it to `tools/maker-models.py` with the color slots we printed together, then run it. It splits the mesh along the painted colors. When the paint changes at one height, use `CUT`: painted edges can make a mesh fifty times larger. Publish only the simplified view.
3. Show the designer, the exact license name and the link to the listing on the card and the model page. State the license position in `NOTICE.md`. Never write that we have permission when we do not.
4. If the maker objects, remove the model entry and its files and make a release at once. The print record stays.

Record digest and size in `data/published-geometry.json` and `data/published-models.json`, then follow [Interactive previews](views.md#regenerate-after-a-geometry-change). A tilted pose shows flat things better: the stand and Poppy lean 38° toward the viewer. Keep `mm` as the bounding box of the posed mesh for the viewer. For a tilted model also record `size` as the length, width and height in mm of the assembled part before tilting it. The catalog, model and request show those measurements instead. A design printed in several colors opens in those colors. A drawing never covers the 3D view; a photo of our print does.

## Add the timelapse of a print

Publish the timelapse of every print by default, unless Yarden says otherwise or the print is hidden. Studio lists the timelapses of Carl under Device → Storage and downloads them. Originals stay in `private/archive/timelapses`. The time in a file name runs about six hours ahead of the local start in Print History, so match a video by its content too. Give each clip the media ID `timelapse` and put it after our photos. Its last frame can serve as our photo of the finished part.

Two things must never show. The right edge of the frame shows the room, so keep the left 1560 of 1920 pixels. A QR label on the front of the bed shows below row 890 while the bed is high, so keep the top 870 rows. For a tall print move that window down only after the label has left the frame. Look at frames from the whole clip before you publish it.

## Publish only selected copies

This covers photos, films, stories and geometry. The facts of a print, such as time, filament and waste, reach the site [by themselves](one-site.md).

The local workspace keeps originals under `private/archive`. This is an ignored link to storage beside the checkout. The original case projects stay in private storage. The [interactive previews](views.md) include compressed geometry that visitors can extract and edit. Use `node tools/vault.mjs verify` to check every indexed file, or `node tools/vault.mjs locate daybreak` to locate a case. Set `PRINT_ARCHIVE` for an alternate local copy.

1. Check the license. Crop to the part, strip image metadata, remove audio and review all footage for faces, surroundings and device identifiers. Keep the unedited originals private.
2. Put public media in `media/approved` and list each file in the appropriate print record. Use a WebP poster for video. Short H.264 clips play from a local browser blob so seeking works even on a host that ignores range requests.
3. Record each reviewed derivative with `node tools/vault.mjs approve approved/<filename> models/<id>.webp`. Examine the resulting changes. The build rejects unlisted files, mismatches and unexpected public fields. A digest checks bytes, not the privacy of what they show.
4. Run `npm run check` and `npm run test:site`. Review the two distribution directories. Test a phone viewport, comment login, video seeking and model links. Deploy the comments service first when new discussion targets arrive.

## Private requests

Requesters can choose a model, describe an idea, paste an HTTPS link or add files. The [file limits](../data/file-limits.json) allow three attachments per request and four stored files per account. The file limit is 25 MiB and the shared storage budget is 512 MiB. Kitshn enforces per-file and total storage limits. Print Lab checks availability before upload. The server queries admit only the first four stored files for the uploader and require matching authors on the request and file. A concurrent or direct transfer may still consume storage outside that allowance. The account can attach or delete its unreferenced files. A linked file must be released by removing its request first.

Slots follow the order in which transfers finish. Print Lab checks the stored name, size and slot before sending, including on retry. The filename limit is 128 characters including the extension. Kitshn replaces spaces and unsupported characters with underscores. If an upload receipt expires, check the stored files and prior requests before sending another copy. While a request has an unresolved receipt, this tab blocks file deletion. Another device can still remove a loose file between verification and saving the request. Kitshn handles those operations separately.

Only controllers can download a file. Treat every model as untrusted. Inspect it in isolation and keep it private. Re-slice approved geometry separately. Never run embedded instructions. The named queries share no file metadata with anonymous visitors. No attachment or request can initiate a print.

Link cards preserve the original URL. Sketchfab, Tinkercad and Printables load in a restricted frame only when the visitor chooses **Load preview**. External sites may block embeds. Use the original link in that case. MakerWorld, Thingiverse and other providers open externally.

## Permissions

Print Lab is in the **Family and friends (public)** Room. The **Everyone** grant allows public viewing. A request needs a login, and any login works. On each of the two sites, a **use** Wire to **Anyone who signs in** gives that access, with or without a Kitshn account. The Wires live in Kitshn, not in the recipe. Kitshn closes the login to new people at 40 of the 50 sign-in seats of the Cloudflare account. They can submit private requests and see their own records. Kitshn hides the email of a person without an account, so the form asks them how to reach them. Controllers can see the inbox. If Kitshn signals a passkey upgrade, the request page offers it without fetching protected rows before authorization.

The sibling discussion site also grants public view and accepts comments from any login. The public query omits account identifiers. Nicknames are chosen by visitors. Authors and controllers can remove a comment. Use Kitshn to moderate an invalid row that the public query hides.

Sign-in on each host uses Kitshn. Keep both sites on the same registrable domain. They have separate storage and clients accept only the expected origin. Giving **Everyone** use disables Kitshn login, including the owner sign-in. Keep **Everyone** at view so the sign-in link reaches Cloudflare Access.

Both approved card IDs are bound in `kitshn.recipe.ts`. Run `node tools/release.mjs` on the workshop PC, see [One site](one-site.md#release). Then run `kitshn deploy --app comments --wait-for-approval 1800`, then `kitshn deploy --app archive --wait-for-approval 1800` with the reviewed tree. Confirm the server, site ownership, effective Wires and published paths before a change. A one-time card approval does not cover an upload or a public grant. A permanent grant to publish without an approval needs both `release.deploy` and `site.configure` on the card, because each version also carries the forms and access rules of its Site. Check the serving release and verify anonymous access after each deployment. Do not use an ambiguous response as permission to publish again.

To make a read-only, standalone copy to share, start from a release, so hidden prints are not in it, and run `npm run test:offline`. Open `.local/Print-Lab.html` in a browser. It includes the reviewed photos, renders, illustrations and timelapse. Request links offer to open the live site. The offline copy cannot send requests or comments.

After publication, `node tools/live.mjs` checks the public files against the current local build, probes the sign-in redirect, and confirms that anonymous visitors can read the public discussion and cannot read requests. A controller must still verify actual group membership and login on Kitshn.
