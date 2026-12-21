# Print Lab status

## Confirmed by Yarden

On 21 December 2026 Yarden confirmed on a call that he opened Print Lab and could access it after a fix. The earlier “Access needed” report predates this confirmation. He did not confirm submitting a request, opening the owner inbox or testing changes made afterward.

## Last verified live

On 21 December 2026 at 14:07 UTC Print Lab served the [Three.js viewer](https://github.com/Yarden-zamir/3d-printing/commit/9bb5e1734f93fec728026be55f836c6bec1189c4). The one-time archive approval was consumed. The comments service stayed on the [earlier release](https://github.com/Yarden-zamir/3d-printing/commit/3c8ac5e8e98b0a06eba26f8c65cbcc688b8c057a). All 553 public files matched the build.

| Site | Active release | Verified content |
| --- | --- | --- |
| [Print Lab](https://prints.yarden-zamir.com) | `20261221140005359-16952f7fe75f48e1b2d8a3` | 540 files, 84 models, 86 compressed preview parts, five print jobs, filament catalog |
| [Comments](https://print-comments.yarden-zamir.com) | `20261221102938370-82660f34e4594dd5873e5b` | 13 files, 105 topics including filaments |

Four jobs finished. The [canceled pair](https://prints.yarden-zamir.com/#print/upright-pair) remains in the history. [Daybreak](https://prints.yarden-zamir.com/#model/daybreak) shows its later success. [Superbloom](https://prints.yarden-zamir.com/#model/superbloom) still shows a failed attempt.

Both sites allowed guest browsing and offered Kitshn sign-in. Anonymous queries for private requests, attachments and the owner inbox were denied. Print Lab remains in **Family and friends (public)**. The comments service remains in its original room. The releases changed no Wires or memberships.

## Live interaction checks

Chromium opened every public model at an emulated phone width of 390 pixels. All 84 rendered with Three.js and showed the expected designer and license. The catalog grid fetched no geometry before interaction. Touring the catalog fetched each of the 86 parts once. On Daybreak, choosing blue PLA, viewing the inside and resetting the camera preserved the selected spool through to guest sign-in. No live request, upload or comment was submitted.

A separate Chromium test replayed the published responses at 390 and 1380 pixels wide. Daybreak kept its canvas and diagonal angle on the first turn and when opened from the home page. Six models passed checks for credits, preset views and reset. The test also verified spin, color changes and cache reuse after reload.

The [preview geometry](views.md) is extractable. Permission to redistribute the 39 Pixel derivatives remains unconfirmed. The original projects and printer files stay private.

## Local checks

All 21 unit tests and the local browser suite passed. The [offline archive](views.md) rendered all 84 models at phone width. The lowest silhouette overlap between a cover and its first 3D frame was 97.8%. All 86 parts regenerated identically. The private WebGL viewer passed checks on both phone types, a label and a guard.

Local tests covered delayed swipes, missing images, WebGL loss, invalid preview data and stale offline exports. Signed-in submissions, file recovery and the owner inbox were tested with local Kitshn identities and a simulated passkey. See the [attachment limits and cross-device caveats](archive.md#private-requests).
