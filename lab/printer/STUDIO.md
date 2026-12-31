# Bambu Studio control boundary (Windows)

**No stock build is known to meet the binding requirements. Expect a refusal.**
Only synthetic UI Automation (UIA) trees have been tested. Neither a matching
Studio installation nor printer acceptance of a command has been verified.

The caller explicitly selects `--route studio`, checks authority and fresh
printer state, and calls `await studio(action, { value, title, job, printer = 'Carl' })`
once. Do not fall back to this route after a lost MQTT reply. Use the exact
printer name, full current task title and **fresh MQTT `subtask_id` as a nonzero
decimal string**, not the store key, profile ID, file name or a title match.
The caller records the attempt and checks the same job on fresh MQTT afterward.
The same [operator interlocks](README.md#operator-only-control) apply here:
pause needs no approval, stop requires the owner's words and resume claims a
single-use approval for that pause **before** invoking the helper.

- `pause`, `resume`, `stop`: no value. They can invoke only a dedicated, job-bound
  button. No selecting tabs or rows, opening Studio, bringing it to the front,
  accepting dialogs, keystrokes, coordinates or bulk actions.
- `light` (on/off), `speed` (1–4), `ams` (retry), send, start, upload and every
  other action are refused before opening PowerShell.
- `{ invoked: true }` means **UIA returned**, not that Studio sent, signed or
  delivered anything. `STUDIO_REFUSED` means no invocation. `STUDIO_UNKNOWN`
  means possible delivery (including timeout, broken pipe or provider error).
  Never retry automatically or switch transports. Reconcile with the printer.

## What must be true

Windows PowerShell 5.1 must be able to run the local helper under existing policy.
Set `LAB_STUDIO_PUBLISHER` to an independently trusted exact Authenticode signer
subject, not one learned from an unknown running process. If unavailable, leave
it unset. Both the [launcher and loaded UI DLL](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/BambuStudio_app_msvc.cpp#L269-L285)
must validate against this subject. This is a local publisher check, not proof of
printer authorization. Do not supply any access code, credentials or key files.

The helper requires one Studio process in the current session with one visible,
ready main window and no modal. It expects this **minimum accessibility contract**,
not a claim about Studio's actual UIA tree:

1. An English `Task Sent` data grid with direct data-item rows and independently
   labelled text cells. Exactly one row has the requested `subtask_id`, exact
   `Device Name` and `Task Name`, and `Task Status` = `Printing` (the
   [cloud row's active state](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/MultiMachine.cpp#L188-L197)).
2. The row has only `Stop` and one of `Pause` or `Resume` as direct buttons.
   The requested button is enabled, visible and supports Invoke, not Toggle.
3. Two reads agree on the binding, direction and UIA runtime identities. There
   is no atomic compare-and-send: [Studio's current-task commands](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/DeviceManager.cpp#L1470-L1511)
   do not carry the subtask ID. Do not use this route concurrently with another
   operator. A changed job or uncertain effect requires fresh observation.

## Why the normal UI does not qualify

- [Device → Status](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/StatusPanel.cpp#L4119-L4157)
  chooses pause **or resume at click time**. Stop asks a generic Yes/No question
  about the currently selected device. The [printer name is drawn and may be shortened](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/Widgets/SideTools.cpp#L200-L216).
- [Multi-device → Task Sent](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/MultiTaskManagerPage.cpp#L120-L215)
  has separate per-row handlers but [paints the names](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/MultiTaskManagerPage.cpp#L355-L369)
  and [uses the profile ID](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/TaskManager.hpp#L54)
  rather than exposing the subtask ID. Identically named [bulk controls](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/MultiTaskManagerPage.cpp#L1162-L1176)
  are not substitutes.
- [Lamp flips a state and speed opens a popup](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/DeviceWeb/device_page/src/features/device-page/control-panel/ControlPanelPage.tsx#L525-L557).
  The [speed widget uses pointer positions](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/Widgets/StepCtrl.cpp#L141-L165).
  A bare Retry cannot distinguish [AMS filament change](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/DeviceWeb/ViewModels/DevicePage/AmsFilamentHotend/PageFilament.cpp#L465-L469)
  from e.g. a [failed model request](https://github.com/bambulab/BambuStudio/blob/613ba466542f049150998e17ebfb76cb03311863/src/slic3r/GUI/StatusPanel.cpp#L4082-L4088).

Run `node --test lab/printer/studio.test.mjs`. The Windows-only fixture loads
the selector functions without the live entry point or desktop query and mocks
processes, signatures, UIA nodes and invocation. No printer or Studio is needed.
