# Interactive previews

Drag, swipe or scroll sideways over a preview to rotate it. Click or tap the preview to open the model at that angle. Vertical swipes still scroll the page. Opening a model shows six views, spin, lighting, zoom and reset directly on the page. The expand button widens the viewer in place. Use **Free orbit** on touchscreens to tilt, pinch and pan. A keyboard user can focus the model and use arrows, plus, minus and zero. As cards cross the viewport, they turn gently with the scroll on browsers that support scroll timelines. Reduced motion disables both this effect and the idle movement. Scrolling alone never downloads a 3D model.

## What goes online

The featured model, catalog cards, filament sampler and detail page share one viewer. Opening a card preserves its angle. The six preset buttons straighten the part for inspection. **Reset** returns to the angled preview.

Cards near the viewport load a single WebP at half the size of the detail cover. Hovering a card with a mouse loads the renderer without any model. Turning a card or opening a model loads Three.js and that model’s compressed geometry in parallel. The renderer uses the same canvas and starts at the cover angle of 11.25° around and 5° down. A card carries its current angle into the detail page. The page address follows the chosen filament, so a copied link opens the same color. Color and finish are approximate.

All designs use the same WebGL2 renderer. The OnePlus and wave families each share a shell across designs. The browser verifies each part against its SHA-256 digest before caching it. If WebGL2, decompression or a download fails, three WebP sheets provide 64 horizontal angles, 144 tilted views and six inspection views. The read-only offline archive embeds both modes.

**Visitors can extract preview geometry.** The release excludes source meshes, slicing projects, G-code and private uploads. Read [the source terms](../NOTICE.md) and check each license before adding a new design. Simplification and attribution do not confer redistribution rights.

## Regenerate after a geometry change

Run from the workshop checkout with its private archive and study sources.

1. Generate review copies with `uv run tools/orbit.py --replace daybreak`. The default folder is `.local/proofs`. Verify orientation, silhouette, front and inside, openings, button side and fine relief. Check credits before releasing any additional view.
2. Copy the five reviewed WebPs into `media/orbit`. Run `node tools/vault.mjs approve-views daybreak`. When the original illustrations change, run `uv run tools/orbit.py --palette` after approving them. Review `.local/proofs/view-colors.json` and copy it to `data/view-colors.json`. Check the changed image digests, then generate the 3D previews.
3. Generate the private packs with `uv run tools/orbit.py --private-viewer` and run `node tools/prepare-previews.mjs`. To export only new standalone models, pass their IDs to both. Merge the partial digest list into `data/previews.json`. This writes display parts and their digest list to `.local/preview-proofs`. Shared faces must match exactly. The simplifier uses a 0.04 mm target with locked boundaries, or 0.15 mm when more than 120,000 triangles remain, and keeps separate relief faces intact. Meshopt and gzip compress the result. A display copy cannot establish print tolerances.
4. Stage the affected parts in `media/previews` and their reviewed digests in `data/previews.json`. Check the entire family when a shell changes. Run `npm run check`, `npm run test:offline` and `npm run test:site` and inspect `test-results/preview-grid.png` against the designs. The offline test also compares every opening pose to its cover.
5. Run `node tools/play.mjs <id>` for the [playground](play.md). The build asks for it. A model with joints also needs its notes file.
6. Keep the same model ID only when the shape has not changed. Check the [archive guide](archive.md) before publishing.

## Private mesh viewer

On the workshop Mac, `uv run tools/orbit.py --private-viewer` also creates one compressed geometry pack per model. After a normal build, run `node tools/offline.mjs --studio` and open `.local/Studio/index.html`. Keep this folder and its contents private. Run `node tests/orbit.mjs` to test offline WebGL with the same Chromium executable as the site tests.

This companion uses the original triangles. It supports continuous camera movement and reads only the currently selected model from the adjacent `models` folder. The photographic viewer remains available if WebGL is unavailable. Neither viewer edits models, loads requests into a slicer or controls the printer.
