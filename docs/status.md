# Print Lab status

## Confirmed by Yarden

On 21 December 2026 Yarden confirmed on a call that he opened Print Lab and could access it after a fix. The earlier “Access needed” report predates this confirmation. He did not confirm submitting a request, opening the owner inbox or testing changes made afterward.

## Last verified live

On 22 December 2026 at 11:42 UTC Print Lab served the [Flexi Dragon and Flexi Pangolin prints](https://github.com/Yarden-zamir/3d-printing/commit/946a53ce35e3c7a670761113e4d998bae4eb0012). The [smoother model turning and lighter catalog](https://github.com/Yarden-zamir/3d-printing/commit/64fb1439cb83ecfc8958b66cd1c132e23ace8b06) went live earlier that day. The comments service runs the topics from the same models and photos. Two checks compared 44 and 19 public files, with some overlap, and all matched the build byte for byte. The other files were not compared.

| Site | Active release | Verified content |
| --- | --- | --- |
| [Print Lab](https://prints.yarden-zamir.com) | `20261222114154152-5a3b1655f1874b819cb1de` | 671 files, 89 interactive models, 91 compressed preview parts, seven print jobs, filament catalog |
| [Comments](https://print-comments.yarden-zamir.com) | `20261222114149079-4339d4bad2a64f30807fe3` | 13 files, 123 topics |

Six jobs finished. The [Flexi Pangolin](https://prints.yarden-zamir.com/#print/flexi-pangolin) has no photo yet. The time and weight of the [Flexi Dragon](https://prints.yarden-zamir.com/#print/flexi-dragon) are unknown. The [canceled pair](https://prints.yarden-zamir.com/#print/upright-pair) remains in the history. [Daybreak](https://prints.yarden-zamir.com/#model/daybreak) shows its later success. [Superbloom](https://prints.yarden-zamir.com/#model/superbloom) still shows a failed attempt.

## Request access

Kitshn applied both approved changes to Print Lab. **Everyone** has view and **People** has use. This includes current and future registered people without changing group memberships or other sites. The room name **Family and friends (public)** no longer describes the request audience. Anonymous visitors can browse. Kitshn denied anonymous access to private requests, attachments and the owner inbox.

The earlier family-only rule could exclude outsiders at the provider. The exact screen reported by the visitor is unknown. A later temporary grant of use to Everyone disabled the sign-in application. Both login links returned to the unsigned request page. After the approved changes, both reached Cloudflare Access. The app now explains that handoff and shows the selected model and filament. A live submission by a newly eligible member and owner inbox sign-in remain unverified.

## Live interaction checks

At 390 and 1380 pixels wide, Chromium showed photos on the four published designs that have one. Choosing blue PLA switched all four to their 3D models. Both Flexi models and print records opened without errors. The [Cat Phone Stand](https://prints.yarden-zamir.com/#model/makerworld-2094802) opened in 3D with the filament in its address. Its [print record](https://prints.yarden-zamir.com/#print/cat-phone-stand) leads with a workshop photo and ends with the drawing. The card holder record says 90.32 g for one all-parts plate, while MakerWorld lists 30 to 32 g for that plate in every version. The version we printed is unconfirmed.

## Earlier verification

On the [19:06 UTC release](https://github.com/Yarden-zamir/3d-printing/commit/74de385e40338c5b46069bfc4e446b982dd14816), the catalog picker offered 669 material and color choices. All 84 cards rendered in blue PLA without fetching geometry while scrolling. At 390 and 1300 pixels wide, cards turned with page scroll. Daybreak carried the selected spool through the 3D viewer, request page and sign-in return link. Dragging a catalog card, featured model or related model turned it without navigating. A separate click opened the same canvas. No live request, upload or comment was submitted.

On the [earlier viewer release](https://github.com/Yarden-zamir/3d-printing/commit/9bb5e1734f93fec728026be55f836c6bec1189c4) at 14:07 UTC, Chromium opened all 84 models in 3D at phone width, checked the designer and license and fetched each of 86 parts once.

The [preview geometry](views.md) is extractable. Permission to redistribute the 39 Pixel derivatives remains unconfirmed. The original projects and printer files stay private.

## Local checks

All 23 unit tests and the local browser suite passed. The [offline archive](views.md) rendered all 89 interactive models at phone width. The lowest silhouette overlap between a cover and its first 3D frame was 96.8%. With hardware rendering, turning ten models at once kept 95% of frames under 18 ms. The private WebGL viewer passed checks on both phone types, a label and a guard.

The 512 MiB shared upload budget and 25 MiB per file are unchanged. An isolated Kitshn test used a reduced budget, accepted two uploads filling the last byte and refused one extra byte with HTTP 413. Local tests covered reduced motion, the unavailable sign-in state, delayed swipes, missing images, WebGL loss, invalid preview data and stale offline exports. Signed-in submissions, file recovery and the owner inbox were tested with local Kitshn identities and a simulated passkey. See the [attachment limits and cross-device caveats](archive.md#private-requests).
