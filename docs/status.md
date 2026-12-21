# Print Lab status

## Confirmed by Yarden

On 21 December 2026 Yarden confirmed on a call that he opened Print Lab and could access it after a fix. The earlier “Access needed” report predates this confirmation. He did not confirm submitting a request, opening the owner inbox or testing changes made afterward.

## Last verified live

On 21 December 2026 at 10:31 UTC both Kitshn sites served the [reviewed inline explorer update](https://github.com/Yarden-zamir/3d-printing/commit/3c8ac5e8e98b0a06eba26f8c65cbcc688b8c057a). Both one-time approvals were consumed. All 382 public files matched the build.

| Site | Active release | Verified content |
| --- | --- | --- |
| [Print Lab](https://prints.yarden-zamir.com) | `20261221102959205-fcac690dca9a4cbcb9982b` | 369 files, 84 models, five print jobs, filament catalog |
| [Comments](https://print-comments.yarden-zamir.com) | `20261221102938370-82660f34e4594dd5873e5b` | 13 files, 105 topics including filaments |

Four jobs finished. The [canceled pair](https://prints.yarden-zamir.com/#print/upright-pair) remains in the history. [Daybreak](https://prints.yarden-zamir.com/#model/daybreak) shows its later success. [Superbloom](https://prints.yarden-zamir.com/#model/superbloom) still shows a failed attempt.

Both sites allowed guest browsing and offered Kitshn sign-in. Anonymous queries for private requests, attachments and the owner inbox were denied. Print Lab remains in **Family and friends (public)**. The comments service remains in its original room. The releases changed no Wires or memberships.

## Interaction checks

A read-only Chromium test used the published responses at phone and desktop widths. Daybreak expanded in place, rotated and tilted. The first interaction loaded the requested views on demand. The red TPU selection carried through to the guest sign-in page. No live request, upload or comment was submitted.

All 84 models opened inline offline in both the read-only archive and the private WebGL viewer. The public site uses 198 rendered angles per model. Original geometry stays private. The 17 unit tests and local browser suite passed. Signed-in submissions, file recovery and the owner inbox were tested with local Kitshn identities and a simulated passkey. See the [attachment limits and cross-device caveats](archive.md#private-requests).
