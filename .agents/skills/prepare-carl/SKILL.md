---
name: prepare-carl
description: Prepare a model or diagnose print quality on Carl, the Bambu Lab P2S with AMS 2 Pro. Use for orientation, supports, slicing and print handoff.
---

# Prepare a plate

Identify the exact revision, dimensions, material and intended contact surfaces. For an archived case, run `node tools/vault.mjs locate <id>`. Keep the editable source and generated plate separate.

Confirm the nozzle, plate, filament preset and loaded tray independently. A spool color or old tray reading can be stale. For red TPU for AMS, use the P2S 0.4 mm preset, Bambu TPU for AMS and textured PEI unless the actual setup changed. Keep functional dimensions at scale.

Compare orientation by bed contact, visible finish, support height, removal path and the first unsupported layers. For the raised Pixel pair, use the single-case artwork-up projects. Retire the upright pair. Inspect the rim and buttons, then the support interface and first bridge. Evaluate clearance before reslicing. The support-free STL comparison tool only fits designs that stand without supports.

A slice ends at a verified file. Before any separately authorized start, verify a clear plate, physical readiness, the actual send options and one intended job. Enable Traditional timelapse, retain the USB recording setting and check the recording indicator. Never infer that printing began from upload or acceptance.

If the head strikes a support or its cover moves, stay clear, stop the job safely and preserve the evidence. Wait for cooling and power down before physical inspection. Never resume over missing structural supports.
