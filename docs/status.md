# Print Lab status

## Confirmed by Yarden

On 21 December 2026 Yarden confirmed on a call that he opened Print Lab and could access it after a fix. The earlier “Access needed” report predates this confirmation. He did not confirm submitting a request, opening the owner inbox or testing changes made afterward.

## Last verified live

On 21 December 2026 at 11:05 UTC Print Lab served the [continuous model preview update](https://github.com/Yarden-zamir/3d-printing/commit/3c9e6902dfbb2edc2cd32c7b4a29a127d0465b8e). The one-time archive approval was consumed. The comments service stayed on the [earlier release](https://github.com/Yarden-zamir/3d-printing/commit/3c8ac5e8e98b0a06eba26f8c65cbcc688b8c057a). All 466 public files matched the build.

| Site | Active release | Verified content |
| --- | --- | --- |
| [Print Lab](https://prints.yarden-zamir.com) | `20261221110443313-3aea41d538ba4cca89fa61` | 453 files, 84 models, five print jobs, filament catalog |
| [Comments](https://print-comments.yarden-zamir.com) | `20261221102938370-82660f34e4594dd5873e5b` | 13 files, 105 topics including filaments |

Four jobs finished. The [canceled pair](https://prints.yarden-zamir.com/#print/upright-pair) remains in the history. [Daybreak](https://prints.yarden-zamir.com/#model/daybreak) shows its later success. [Superbloom](https://prints.yarden-zamir.com/#model/superbloom) still shows a failed attempt.

Both sites allowed guest browsing and offered Kitshn sign-in. Anonymous queries for private requests, attachments and the owner inbox were denied. Print Lab remains in **Family and friends (public)**. The comments service remains in its original room. The releases changed no Wires or memberships.

## Interaction checks

A read-only Chromium test used the published responses at 390 and 1380 pixels wide. Daybreak kept its diagonal angle during the first turn and when opened from the home page. Spin preserved the selected blue PLA and light direction. The Artwork preset gave a straight view and Reset restored the opening angle. The request link carried the chosen spool to the guest sign-in page. No live request, upload or comment was submitted.

## Local checks

All 84 models kept their canvas, framing and shadow through the first turn in the read-only archive. The public viewer uses [214 rendered angles per model](views.md). The private WebGL viewer uses the original geometry and passed checks on both phone types, a label and a guard.

The 17 unit tests and local browser suite passed. Local checks covered eight viewport sizes, delayed image loading and fallback when the opening image was unavailable. Signed-in submissions, file recovery and the owner inbox were tested with local Kitshn identities and a simulated passkey. See the [attachment limits and cross-device caveats](archive.md#private-requests).
