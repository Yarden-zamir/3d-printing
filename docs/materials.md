# Workshop filaments

[Filaments](https://prints.yarden-zamir.com/#filaments) applies swatches to generated models and carries the chosen model and material into a private request. Photos of past prints stay unchanged. The original slice time and mass stay with that slice. Changing material can change fit, support behavior and strength.

## Stock

Update [spools.json](../data/spools.json) when a spool arrives or runs out. Use the exact Bambu color code for a Bambu product. A different brand needs a stable ID, brand, material name, group, color name, illustrative hex color and short use note. Keep receipts, addresses, quantities and AMS slots out of this file. The initial shelf reflects the three purchased grades and recorded print history. It cannot establish remaining mass, dryness or what is loaded.

A named grade and color match stock exactly. Generic PLA, PETG or TPU can suggest a matching spool from the shelf. Check the displayed grade before submitting. Outside stock, the visitor is asked to buy Yarden a spool only after confirmation. Hardware conflicts, discontinued grades and support-only materials prompt a review. No request places an order.

## Choose a filament

Every picker asks for a color first and then a filament type. The model shows the color at once. A request needs both, or **Let Yarden choose** as it stands before any choice. A type says **On hand** when the shelf has it in that color. **Exact shade or product** opens the full Bambu Lab list and a field for a filament by name.

## Catalog

In the [model catalog](https://prints.yarden-zamir.com/#models), **Preview filament** recolors every 3D preview. Published designs with a still picture keep their original artwork. Choose a color, then a type. On-hand spools appear first. A search covers every exact shade by color, material or code. Opening a model carries that choice through to the request form. **Original colors** restores the individual previews. Only filaments with a known color appear in this picker.

Search by material, shade or color code. A partial shade like “PLA Basic cobalt” finds Cobalt Blue. If multiple shades fit, choose one by name. On the request form, typing an exact catalog label under **By name** shows the same availability and compatibility advice.

The 21 December 2026 snapshot covers 51 Bambu Studio families, 342 color codes, 45 retail labels and 33 common or generic options. The [family data](../data/filaments.json) retain exact Bambu product links and aliases. The nine regional storefronts checked were US, EU, UK, Australia, Canada, Asia, Mexico, Japan and Korea. Some grades are legacy or region-specific. For other materials choose **By name** on the private form.

Color names, codes and swatches come from Bambu Studio 02.09.02.65. Set `BAMBU_STUDIO` to a verified macOS app and run `node tools/filament-colors.mjs` to refresh [color data](../data/filament-colors.json). Inspect changes against the family list. Before changing the compatibility notes, consult the [Bambu filament guide](https://wiki.bambulab.com/en/general/filament-guide-material-table), [P2S](https://us.store.bambulab.com/products/p2s), [AMS 2 Pro](https://us.store.bambulab.com/products/ams-2-pro) and [TPU guidance](https://wiki.bambulab.com/en/knowledge-sharing/tpu-printing-guide).

The printer has a stock 0.4 mm nozzle and takes 1.75 mm filament. A matching Studio preset alone cannot establish that a spool fits the automatic feeder. Check the exact product, printer, feed route and model before buying or printing.
