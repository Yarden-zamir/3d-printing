# Print Lab status

## Confirmed by Yarden

On 21 December 2026 Yarden confirmed on a call that he opened Print Lab and could access it after a fix. The earlier “Access needed” report predates this confirmation. He did not confirm submitting a request, opening the owner inbox or testing changes made afterward.

## Last verified live

On 1 January 2027 the [Drax timelapse](https://prints.yarden-zamir.com/#print/drax-figure/timelapse) played signed out at 390 and 1366 px. The [release](https://github.com/Yarden-zamir/3d-printing/commit/3b8d0141c55370f18b0961475c9d43fa248836d5) matched all 776 archive files (`20270101060056832-b3acb6beda7c4498b43d01`) and 13 comments files (`20270101055950481-97610f189f5044bab502d7`). Sync resumed after the release with no withheld fields.

On 1 January 2027 [Drax by Cadel](https://github.com/Yarden-zamir/3d-printing/commit/60101ead6b353a320d34ee8490f8ad94163f08ef) brought the catalog to 95 models and 17 print records. Live checks matched all 774 archive files (`20270101054618306-5010a8d190e74797b67f37`) and 13 comments files (`20270101054513121-a159417a35724084998f51`). Signed out at 390 and 1366 px, the camera photo led the card, the 3D view opened in black, and the listing, designer and license matched MakerWorld. Sync passes at 05:44:07 and 05:48:48 UTC reported no withheld fields after the unit update.

On 1 January 2027 at 05:36 UTC, the [three remaining 3D views](https://github.com/Yarden-zamir/3d-printing/commit/7389b9904819c6d899cc33aaed3258753419567f) shipped with the [sync login support](https://github.com/Yarden-zamir/3d-printing/commit/a96119a9a905af264d2031396c04bb03f3c14c8b). All 94 catalog designs now have interactive previews. The live check matched 766 archive files (`20270101053624179-9b3bbe8f4a784d7f8fbf79`) and 13 comments files (`20270101053611328-96cc661a6a694ad6b573d8`). At 390 and 1366 px signed out, Curved Star, Articulated Axolotl and Draks showed print photos on cards, designer and MakerWorld Standard credit with listing links, and 3D views in the printed colors. Each area on the two multicolor models changed independently. The release contains simplified previews, not the original model files.

On 1 January 2027 (Israel time), [per-area filament choices](https://github.com/Yarden-zamir/3d-printing/commit/fe9b05f26d85e0922c66de7f89b2d90c8739b5b4) went live. The live check matched 733 archive files (`20261231222650342-f3d79d8e443c47b7aa1a39`) and 13 comments files (`20261231222544367-cf2d5029c65440e28139ca`) and verified anonymous viewing and login routes. Signed out at 390 and 1366 px, Poppy opened in black and red, the two choices survived reopening a shared link, Original colors reset both, and a one-filament link left the red accents alone. Poppy and Defy showed the corrected dimensions. Daybreak retained one picker. Requests were tested locally only.

On 31 December 2026 the [Poppy photo and Defy drawings](https://github.com/Yarden-zamir/3d-printing/commit/ca19135b262351be220f2712b46d72688df9ad53) went live on [Print Lab](https://prints.yarden-zamir.com/#prints). The second articulated axolotl has no selected photo. The live check matched all 713 archive files (release `20261231213444053-2f4c0653bdb04d96acbe43`) and 13 comments files (release `20261231213338078-5a91faa8e6bd4dda94aefa`) and verified anonymous viewing and login routes. Local browser tests checked the drawing labels and zoom text.

On 27 December 2026 at 18:56 UTC both sites served the [home page that leads with the latest prints](https://github.com/Yarden-zamir/3d-printing/commit/d5b4a32), the [timelapses of nine more prints](https://github.com/Yarden-zamir/3d-printing/commit/c28e93e), beside the [prints of 24 to 26 December](https://github.com/Yarden-zamir/3d-printing/commit/101c4c5), the [picture sections and the color-first filament picker](https://github.com/Yarden-zamir/3d-printing/commit/83bd87d). `tools/live.mjs` compared all 703 and 13 public files, and all matched the build byte for byte. It also checked anonymous viewing and the login route.

Requests from anyone who signs in work since the [release of 22 December](https://github.com/Yarden-zamir/3d-printing/commit/0f465fa).

Print Lab has served the [Flexi Dragon and Flexi Pangolin prints](https://github.com/Yarden-zamir/3d-printing/commit/946a53ce35e3c7a670761113e4d998bae4eb0012) since 11:42 UTC. The [smoother model turning and lighter catalog](https://github.com/Yarden-zamir/3d-printing/commit/64fb1439cb83ecfc8958b66cd1c132e23ace8b06) went live earlier that day. The comments service runs the topics from the same models and photos.

| Site | Active release | Verified content |
| --- | --- | --- |
| [Print Lab](https://prints.yarden-zamir.com) | `20261227185630288-17af5a2ea65d486ab99a5b` | 703 files, 89 interactive models, 91 compressed preview parts, eleven print jobs, filament catalog |
| [Comments](https://print-comments.yarden-zamir.com) | `20261227185623039-b2b9ac83992b4de097f4c6` | 13 files, 148 topics |

Ten of the eleven recorded jobs finished, and the [canceled pair](https://prints.yarden-zamir.com/#print/upright-pair) remains in the history.

## Request access

Yarden wants a login for each request, and any login to be enough. On 22 December 2026 a friend signed in with GitHub and Cloudflare Access refused them, because Kitshn admitted only registered people.

Since 22 December 2026 at 19:42 UTC both sites have a permanent **use** Wire to **Anyone who signs in**, which needs [this Kitshn feature](https://github.com/Yarden-zamir/kitshn/pull/762). The login rule of each site in Cloudflare allows everyone who signs in, beside the named people. Each new person takes one of 50 sign-in seats, and new sign-ins stop at 40. **Everyone** has view, so anonymous visitors can browse. They cannot read or send requests.

A submission by someone without a Kitshn account is not verified live yet.

## Live interaction checks

At 390 and 1380 pixels wide, Chromium showed photos on the four published designs that have one. Choosing blue PLA switched all four to their 3D models. Both Flexi models and print records opened without errors. The [Cat Phone Stand](https://prints.yarden-zamir.com/#model/makerworld-2094802) opened in 3D with the filament in its address. Its [print record](https://prints.yarden-zamir.com/#print/cat-phone-stand) leads with a workshop photo and ends with the drawing. The card holder record says 90.32 g for one all-parts plate, while MakerWorld lists 30 to 32 g for that plate in every version. The version we printed is unconfirmed.

## Earlier verification

On the [19:06 UTC release](https://github.com/Yarden-zamir/3d-printing/commit/74de385e40338c5b46069bfc4e446b982dd14816), the catalog picker offered 669 material and color choices. All 84 cards rendered in blue PLA without fetching geometry while scrolling. At 390 and 1300 pixels wide, cards turned with page scroll. Daybreak carried the selected spool through the 3D viewer, request page and sign-in return link. Dragging a catalog card, featured model or related model turned it without navigating. A separate click opened the same canvas. No live request, upload or comment was submitted.

On the [earlier viewer release](https://github.com/Yarden-zamir/3d-printing/commit/9bb5e1734f93fec728026be55f836c6bec1189c4) at 14:07 UTC, Chromium opened all 84 models in 3D at phone width, checked the designer and license and fetched each of 86 parts once.

The [preview geometry](views.md) is extractable. Permission to redistribute the 39 Pixel derivatives remains unconfirmed. The original projects and printer files stay private.

## Local checks

All 23 unit tests and the local browser suite passed. The [offline archive](views.md) rendered all 89 interactive models at phone width. The lowest silhouette overlap between a cover and its first 3D frame was 96.6%. With hardware rendering, turning ten models at once kept 95% of frames under 18 ms. The private WebGL viewer passed checks on both phone types, a label and a guard.

The 512 MiB shared upload budget and 25 MiB per file are unchanged. An isolated Kitshn test used a reduced budget, accepted two uploads filling the last byte and refused one extra byte with HTTP 413. Local tests covered reduced motion, the unavailable sign-in state, delayed swipes, missing images, WebGL loss, invalid preview data and stale offline exports. Signed-in submissions, file recovery and the owner inbox were tested with local Kitshn identities and a simulated passkey. See the [attachment limits and cross-device caveats](archive.md#private-requests).
