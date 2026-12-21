# Interactive previews

Swipe sideways or scroll horizontally over a catalog image. Vertical swipes still scroll the page. Opening a model shows six views, spin, lighting, zoom and reset directly on the page. The expand button widens the viewer in place. Use **Free orbit** on touchscreens to tilt, pinch and pan. A keyboard user can focus the model and use arrows, plus, minus and zero. The subtle idle movement follows reduced-motion preferences.

## What goes online

The featured model, catalog cards, filament sampler and detail page share one viewer. Opening a card preserves its angle. The six preset buttons straighten the part for inspection. **Reset** returns to the angled preview.

The public viewer draws 64 horizontal angles, 144 tilted views and six inspection views from three WebP sheets. A fourth WebP holds a larger copy of the opening angle, 11.25° around and 5° down. The same canvas, lighting, framing and shadow stay in place during the first turn. Red and blue channels encode opposite lighting directions. Color and finish are approximations. Printable geometry and depth maps stay private.

Cards near the viewport load the opening image first. Turning a model loads the corresponding sheet. The viewer caches two decoded images and pauses automatic spin off-screen. The offline export embeds all the images.

## Regenerate after a geometry change

Run from the workshop checkout with its private archive and study sources.

1. Generate review copies with `uv run tools/orbit.py --replace daybreak`. The default folder is `.local/proofs`. Verify orientation, silhouette, front and inside, openings, button side and fine relief. Check credits before releasing any additional view.
2. Copy the four reviewed WebPs into `media/orbit`. Run `node tools/vault.mjs approve-views daybreak`. When the original illustrations change, run `uv run tools/orbit.py --palette` after approving them. Review `.local/proofs/view-colors.json` and copy it to `data/view-colors.json`. Check the changed image digests, then run `npm run check`, `npm run test:offline` and `npm run test:site`.
3. Keep the same model ID only when the shape has not changed. Check the [archive guide](archive.md) before publishing.

## Private mesh viewer

On the workshop Mac, `uv run tools/orbit.py --private-viewer` also creates one compressed geometry pack per model. After a normal build, run `node tools/offline.mjs --studio` and open `.local/Studio/index.html`. Keep this folder and its contents private. Run `node tests/orbit.mjs` to test offline WebGL with the same Chromium executable as the site tests.

This companion uses the original triangles. It supports continuous camera movement and reads only the currently selected model from the adjacent `models` folder. The photographic viewer remains available if WebGL is unavailable. Neither viewer edits models, loads requests into a slicer or controls the printer.
