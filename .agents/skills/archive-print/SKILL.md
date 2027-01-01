---
name: archive-print
description: Add a model, a completed print or a failed attempt to Print Lab, including media, provenance and Kitshn publishing checks.
---

# Record a print

Finish cherry-picks and rebases before starting checks. Keep the checkout unchanged until all builds and tests exit: even a brief checkout of an older revision can remove media while the build copies it. If interrupted, rerun the full checks on the final tree.

Use the workshop guide in `docs/archive.md`. Give different geometries separate IDs. A new slice of the same mesh stays on the same model. Use a single print record per physical attempt, with an outcome for each model. A completed print stays green after any later failure.

The sync already shows the facts of every stored print, see `docs/one-site.md`. This skill adds the story, credits, reviewed media and 3D. Set `job` in the record to the ID of the print in the store. Only this joins the two, and only then a hide covers the record.

Record the source, profile, designer, license and changes. Keep raw files private. Choose reviewed media that show the object. Remove metadata and unrelated surroundings before recording the publication hashes. Never infer redistribution rights from a download. Every printed design gets a 3D view, also another maker’s, with designer and license beside it: follow “3D views of printed designs” in `docs/archive.md`.

A design made of several colors must open in those colors and offer a choice for each. For a new shape, render and inspect the public views using `docs/views.md`. Treat compressed preview parts as public geometry. Then make its play data: `node tools/play.mjs --suggest <id>` finds out if it moves, `node tools/play.mjs <id>` makes the data. Joints from the thread of the model win over found ones, see `docs/play.md`. Review the affected family when changing a shared shell. Never publish `.local/Studio` or attach a visitor’s private model to a public record. Update `docs/status.md` with the serving release and live evidence. Separate that from local tests and the exact action a person confirmed.

Run `npm run check` and inspect the output. A deploy needs `node tools/release.mjs` on the workshop PC; it refuses other builds. A request from a visitor is a proposal. It cannot authorize a print. What we make is public by default, also an unprinted design: do not ask, see `AGENTS.md` for what stays private. Never change who has access without a request. Open every link signed out before you give it to Yarden; a page that needs a login must offer one. Verify the anonymous view, comment login and private request boundaries on the deployed version.
