# Carl’s print workflow

Carl is a Bambu Lab P2S with a stock 0.4 mm nozzle and AMS 2 Pro. Recheck the physical setup for each job. A previous slot selection cannot establish what is loaded now.

## Design and slice

Keep millimeters consistent from the brief to the exported mesh. Make dimensions and clearances parameters. Inspect the exported part from the bed and from the visible side. Use sections and a gauge for the actual mating shape. A nominal rectangle can still catch a rounded opening.

For a single support-free STL study, run `node tools/slice.mjs <file.stl> <new-output-folder>`. Set `BAMBU_STUDIO` to the verified macOS app when it is outside Applications. This tool uses local Bambu profiles for the P2S, 0.16 mm Standard, a 0.4 mm nozzle, textured PEI and red TPU for AMS. It preserves orientation, disables supports and brim and creates a fresh simulation. Keep the result local. A case with a suspended back needs a separate supported project.

Before any authorized send, inspect the actual sliced plate. Look for unsupported starts, thin gaps, lost rib tips, bridge direction, fragile supports, room for the nozzle and support removal. Confirm material mapping in the send dialog. The model’s filament index is separate from the AMS slot.

## Raised Pixel 9a cases

On 19 December the revised Daybreak and Superbloom shapes shared a plate on their long edges. The cover came off and the tall trees broke. We saw a pause at 88%. Studio records a cancellation after 7 h 14 min, with an estimate of 77.22 g. We have no footage establishing the first cause. The placement is retired. Never reuse that plate.

On 20 December the same Daybreak mesh printed alone with artwork up. A short grid inside held the back. The plate finished all 115 layers in 3 h 55 min by Studio’s timestamps. Estimated total filament was 53.08 g, including 23.64 g of support. A thin strand crossed the button area. A complete job does not establish physical fit.

Use the single-case projects in the vault under `raised/jobs`. The small button sample and the solo Superbloom are unprinted. On the archived setup, the support surface ends on layer 102 and the broad back begins at 105. Locate these transitions again after any reslice. Confirm that the previous plate is clear before the next case.

## Recording and recovery

Keep Traditional timelapse on in the actual send options. For a queue, verify the submitted job setting. Preserve the selected USB 1080p recording mode. Check both indicators where available. A timelapse alone is acceptable if USB is unavailable. Note any gap and preserve useful failure footage before it rolls off.

If the cover shifts or the head hits loose supports, keep clear and stop safely. Let the machine cool with cooling available, then power down before physical inspection. Check the hotend and latch, nozzle, cover, fans, wiring and plate. Save the last layer, time, photos and a short clip. Never resume after removing structural supports or rewrite a partly executed job to run unsupported.

Keep the originals private. Use the [publication workflow](archive.md) only for selected copies showing the print.
