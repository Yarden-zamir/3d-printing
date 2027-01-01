# 3d-printing

[Print Lab](https://prints.yarden-zamir.com) is the public journal for Carl, a Bambu Lab P2S with AMS 2 Pro. This repository holds the site, the print pipeline, our own designs, the modeling experiments and the checks. Private files, recordings and printer codes stay on the workshop PC.

[Current status](docs/status.md) separates user confirmation from live checks and local tests. [Browse filaments](https://prints.yarden-zamir.com/#filaments) or [request a print](https://prints.yarden-zamir.com/#requests).

- [Make a model](.agents/skills/model/SKILL.md), for example with the [short Blender workflow](lab/model/BLENDER.md). The [paired comparison](experiments/modeling/README.md) includes the original sources, measurements and the reasons for choosing it.
- [Print on Carl](.agents/skills/print/SKILL.md) from a checked plate. Requests on the site stay separate from printer controls.
- [Update the archive](docs/archive.md) with a model, a completed print or an incident. [Check Daybreak’s physical fit](https://github.com/Yarden-zamir/3d-printing/issues/1) before treating the shell as proven.
- [Our own designs](designs/README.md) and the [print pipeline](lab/README.md): store, planner, printer tools, checks and the modelling kit.
- [Read the print lessons](docs/printing.md) and [see the Kitshn recipe](kitshn.recipe.ts).
- [How the site, the workshop PC and Yarden's decisions fit together](docs/one-site.md).
- [Update spool availability](docs/materials.md), [regenerate interactive views](docs/views.md) and [handle private model files](docs/archive.md#private-requests).

## Work locally

Use Node 24 or newer, the Kitshn CLI and uv. The site loads its self-hosted Three.js viewer on demand. Local integration tests use Playwright and temporary Kitshn data. They never call a printer.

```sh
npm ci
npm run check
npm run test:site
npm run test:offline
```

The browser suite uses local ports 8911 and 8912. Set `TEST_CHROMIUM` to an existing Chromium executable if the matching Playwright browser is unavailable. The test origin only serves the rehearsed output. The real Kitshn preview handles identity, collections, permissions and receipts.

`node tools/vault.mjs verify` checks the private case files on the workshop Mac. The repository builds without this vault. The normal checkout uses a local `private` link. Never publish the working directory, raw recordings, device identifiers, imported meshes or G-code.

## Rights

Our code and documentation use the [MIT license](LICENSE) except where a file or attribution specifies other terms. The photos, print recordings, model images, display geometry and upstream designs have separate rights. See [credits](data/sources.json), [third-party notices](NOTICE.md) and the source pages before reuse. Public visibility grants no right to redistribute someone else’s models.
