# Interactive previews

Swipe sideways or scroll horizontally over a catalog image. Vertical swipes still scroll the page. Opening a model shows six views, spin, lighting, zoom and reset directly on the page. The expand button widens the viewer in place. Use **Free orbit** on touchscreens to tilt, pinch and pan. A keyboard user can focus the model and use arrows, plus, minus and zero. The subtle idle movement follows reduced-motion preferences.

## What goes online

The public viewer selects images rendered from the actual part. It uses 48 horizontal views, 144 tilted views and six larger inspection views. Each model has three WebP sheets. Their red and blue channels hold two lighting directions. The viewer mixes them with the chosen filament color. The lighting and finish are approximations. Camera angles are sampled. No actual geometry, depth maps or printable derivatives go online.

Catalog cards load only a still until turned. The viewer keeps two decoded sheets and stops spinning off-screen. An offline HTML export embeds all the sheets, so it is considerably larger than a webpage visit.

## Regenerate after a geometry change

Run from the workshop checkout with its private archive and study sources.

1. Generate review copies with `uv run tools/orbit.py --replace daybreak`. The default folder is `.local/proofs`. Verify orientation, silhouette, front and inside, openings, button side and fine relief. Check credits before releasing any additional view.
2. Copy the three reviewed WebPs into `media/orbit`. Run `node tools/vault.mjs approve-views daybreak`. Check the changed image digests, then run `npm run check`, `npm run test:offline` and `npm run test:site`.
3. Keep the same model ID only when the shape has not changed. Check the [archive guide](archive.md) before publishing.

## Private mesh viewer

On the workshop Mac, `uv run tools/orbit.py --private-viewer` also creates one compressed geometry pack per model. After a normal build, run `node tools/offline.mjs --studio` and open `.local/Studio/index.html`. Keep this folder and its contents private. Run `node tests/orbit.mjs` to test offline WebGL with the same Chromium executable as the site tests.

This companion uses the original triangles. It supports continuous camera movement and reads only the currently selected model from the adjacent `models` folder. The photographic viewer remains available if WebGL is unavailable. Neither viewer edits models, loads requests into a slicer or controls the printer.
