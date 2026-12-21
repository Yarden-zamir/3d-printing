# Print Lab status

## Confirmed by Yarden

On 21 December 2026 Yarden confirmed on a call that he opened Print Lab and could access it after a fix. The earlier “Access needed” report predates this confirmation. He did not confirm submitting a request, opening the owner inbox or testing changes made afterward.

## Last verified live

On 21 December 2026 at 23:50 UTC Print Lab served the [makers’ photos on the catalog cards](https://github.com/Yarden-zamir/3d-printing/commit/ec2953ed2b72d143f7eb406020f432b7811dd13f). The one-time archive approval was consumed. The comments service stayed on the [earlier release](https://github.com/Yarden-zamir/3d-printing/commit/3c8ac5e8e98b0a06eba26f8c65cbcc688b8c057a). The three new photos matched the build byte for byte. The other files were not compared again.

| Site | Active release | Verified content |
| --- | --- | --- |
| [Print Lab](https://prints.yarden-zamir.com) | `20261221235017796-b8c5ee09b804405fa08d13` | 543 files, 84 interactive models, three designs with maker photos, 86 compressed preview parts, five print jobs, filament catalog |
| [Comments](https://print-comments.yarden-zamir.com) | `20261221102938370-82660f34e4594dd5873e5b` | 13 files, 105 topics including filaments |

Four jobs finished. The [canceled pair](https://prints.yarden-zamir.com/#print/upright-pair) remains in the history. [Daybreak](https://prints.yarden-zamir.com/#model/daybreak) shows its later success. [Superbloom](https://prints.yarden-zamir.com/#model/superbloom) still shows a failed attempt.

## Request access

Kitshn applied both approved changes to Print Lab. **Everyone** has view and **People** has use. This includes current and future registered people without changing group memberships or other sites. The room name **Family and friends (public)** no longer describes the request audience. Anonymous visitors can browse. Kitshn denied anonymous access to private requests, attachments and the owner inbox.

The earlier family-only rule could exclude outsiders at the provider. The exact screen reported by the visitor is unknown. A later temporary grant of use to Everyone disabled the sign-in application. Both login links returned to the unsigned request page. After the approved changes, both reached Cloudflare Access. The app now explains that handoff and shows the selected model and filament. A live submission by a newly eligible member and owner inbox sign-in remain unverified.

## Live interaction checks

At 390 and 1380 pixels wide, Chromium showed all 87 designs and four under **Printed**. The pictures for [Cat Phone Stand](https://prints.yarden-zamir.com/#print/cat-phone-stand), [Slim Pop Up Card Holder](https://prints.yarden-zamir.com/#print/pop-up-card-holder) and [Infinity Cube](https://prints.yarden-zamir.com/#print/infinity-cube) opened the corresponding print and guest request screens. Each card credits the maker’s photo. Each **Original model** URL matched the credited MakerWorld profile including its fragment. All three listings opened in the browser without signing in, showed the credited designer and offered the linked profile. The card holder record says 90.32 g for one all-parts plate, while MakerWorld lists 30 to 32 g for that plate in every version. The version we printed is unconfirmed. The Daybreak **Base model** link matched its source. At 390 and 1300 pixels wide, the scroll turn spanned 16 degrees, reversed cleanly and respected reduced motion.

## Earlier verification

On the [19:06 UTC release](https://github.com/Yarden-zamir/3d-printing/commit/74de385e40338c5b46069bfc4e446b982dd14816), the catalog picker offered 669 material and color choices. All 84 cards rendered in blue PLA without fetching geometry while scrolling. At 390 and 1300 pixels wide, cards turned with page scroll. Daybreak carried the selected spool through the 3D viewer, request page and sign-in return link. Dragging a catalog card, featured model or related model turned it without navigating. A separate click opened the same canvas. No live request, upload or comment was submitted.

On the [earlier viewer release](https://github.com/Yarden-zamir/3d-printing/commit/9bb5e1734f93fec728026be55f836c6bec1189c4) at 14:07 UTC, Chromium opened all 84 models in 3D at phone width, checked the designer and license and fetched each of 86 parts once.

The [preview geometry](views.md) is extractable. Permission to redistribute the 39 Pixel derivatives remains unconfirmed. The original projects and printer files stay private.

## Local checks

All 22 unit tests and the local browser suite passed. The [offline archive](views.md) rendered all 84 interactive models and decoded all three static covers at phone width. The lowest silhouette overlap between a cover and its first 3D frame was 97.8%. All 86 parts regenerated identically. The private WebGL viewer passed checks on both phone types, a label and a guard.

The 512 MiB shared upload budget and 25 MiB per file are unchanged. An isolated Kitshn test used a reduced budget, accepted two uploads filling the last byte and refused one extra byte with HTTP 413. Local tests covered reduced motion, the unavailable sign-in state, delayed swipes, missing images, WebGL loss, invalid preview data and stale offline exports. Signed-in submissions, file recovery and the owner inbox were tested with local Kitshn identities and a simulated passkey. See the [attachment limits and cross-device caveats](archive.md#private-requests).
