# Read Carl’s camera and storage

Keep cloud access and Handy. Leave **LAN Only** and **Developer Mode** off. For the camera, check **Settings → LAN Only → LAN Only Liveview** on the printer. That is a separate switch, according to [P2S users and the integration maintainer](https://github.com/greghesp/ha-bambulab/issues/1627). Keep the USB drive connected and the selected 1080p recording setting unchanged. Recording uses USB; a timelapse can be internal or on USB. [P2S manual, §7.2](https://csm.bblcdn.com/hub/9425242c00344b0e801b6179f9a243aa.pdf#page=66)

These are **read-only LAN operations**, not cloud calls or printer commands to change settings. The simulator covers the protocols, not whether this firmware exposes both services in cloud mode. No print is needed for the first check.

## First live check

Use the private lab store, Node 24+ and a trusted `ffmpeg` on PATH (camera only). Supply Carl’s private IPv4 address and the path to a private UTF-8 JSON file outside Git and the store. The shared file has `serial` and `accessCode` fields. Media uses the eight-character alphanumeric `accessCode` to authenticate and filters both values out of paths and metadata. An initial BOM is OK. Never pass the values themselves.

Prefer a trusted, independently verified SHA-256 **leaf fingerprint** for each service, as 64 hex digits with optional byte separators (`:`). Pinning happens before login. Without a pin the link is encrypted but the peer is **not authenticated**: an impostor on the LAN could receive the storage login. Only use unpinned mode on an isolated, trusted network. No certificate files, Studio data, external services or device discovery are involved.

At the module boundary, with an open `store`:

```js
import { snapshot, storage } from './lab/printer/media.mjs';

const options = { host, codeFile, pin };
const { files, sources } = await storage(store, 'list', options);
const photo = await snapshot(store, options);
// Choose a completed clip in files. Pass its exact path, not a local destination.
const copy = await storage(store, 'get', { ...options, path: chosen.path });
```

1. Check each `sources` row, not just `files`. Four indexes are queried: internal and USB, each for timelapses and recordings. A count of zero means no recognized entries; `ignored` counts unsupported or mismatched paths. An error has `count: null`; result 17 means unavailable storage. Internal **recordings** may not exist. Never infer that USB recording is on or that a job was filmed from a listing.
2. Inspect the private JPEG at `store.pathOf(photo.file.sha)`. A photo proves a frame was received, not when it was exposed. `receivedAt` is the local UTC receipt of the last keyframe packet; `age` is null. Compare to the physical printer before relying on it.
3. Copy one finished clip per available source. Confirm the returned `file.bytes`, open `store.pathOf(copy.file.sha)` privately and check its content. Preserve a failure clip before rotation. Match by content, not the printer clock; `printerTime` is the uncorrected numeric timestamp or null. Report any missing footage. Do not change printer modes to work around a refusal.

## Contract and failure handling

- Results include `provenance: 'printer'` and `tlsPinned`. List does not write the store. Snapshot and get return `file`, the private store attachment on an existing `opts.job`, or on `printer/carl` if omitted. No automatic job match, public copy or source deletion.
- A watcher may pass `meta: { layer, observedAt, trigger }` to snapshot. These describe the observation that requested the frame, not the exposure. Only these fields pass through; `receivedAt` and `age` are returned and stored. `maxBytes` caps that JPEG before attachment; the caller owns the total budget.
- One storage login normally serves all four indexes. A broken channel marks just that index unknown, then opens a new session for the remaining ones. Failed login stops the scan. Get accepts only a unique, freshly listed absolute path under `/userdata/media/` or `/media/usb0/`, in `timelapse`, `ipcam` or `video`, with MP4, AVI, MKV or TS extension. No arbitrary file reads, model access, upload or delete.
- Downloads stream to a random private staging file. Allow twice the clip size free. A terminal success, matching byte count, consistent offsets when supplied and matching printer MD5 when supplied precede attachment. `checksumVerified` distinguishes that wire check from the store’s SHA-256. A repeat with identical bytes and name reuses the link; different contents get distinct names. Failures clean up staging; a killed process can leave a private `media-*.part` file. Retry from a fresh list, not a byte offset. A 15 s idle timeout applies to both services; camera sessions are capped at 25 s, storage sessions at 20 minutes.

## Why these transports

- **Storage:** the [P2S file-service measurements](https://github.com/ClusterM/open-bamboo-networking/blob/c32b01039541909ecfa9707e8cb582f1b980a107/research/09.06-commands.md#L36-L89) show that FTPS sees the USB drive but misses internal timelapses. Use [TLS on port 6000](https://github.com/ClusterM/open-bamboo-networking/blob/c32b01039541909ecfa9707e8cb582f1b980a107/research/06.04-port-6000.md#L31-L96), not the P1 camera protocol. After login and setup only LIST_INFO (1) and FILE_DOWNLOAD (4) are sent. The [reference source](https://github.com/ClusterM/open-bamboo-networking/blob/c32b01039541909ecfa9707e8cb582f1b980a107/tools/bambu6000_client.py#L421-L515) documents the request shapes, binary replies, continuation and checksum.
- **Camera:** [OpenBambuAPI](https://github.com/Doridian/OpenBambuAPI/blob/main/video.md#L3-L13) identifies the P2S stream. [P2S measurements](https://github.com/ClusterM/open-bamboo-networking/blob/c32b01039541909ecfa9707e8cb582f1b980a107/research/06.05-rtsp.md#L16-L30) and the [RTSP client](https://github.com/ClusterM/open-bamboo-networking/blob/c32b01039541909ecfa9707e8cb582f1b980a107/stubs/rtsp_client.cpp#L784-L951) show live555 Digest and interleaved H.264 over RTSPS on port 322. Node handles TLS, Digest, session setup and [RTP reassembly](https://www.rfc-editor.org/rfc/rfc6184#section-5). FFmpeg gets only an H.264 keyframe on stdin and writes one JPEG to stdout. It never gets a credentialed URL, code file, network input or printer address. This intentionally supports the observed Digest challenge without qop and a relative track ID, not every RTSP server.

Run `node --test lab/printer/media.test.mjs` offline. It replaces TLS connections with in-memory peers, uses temporary private stores and exercises the installed decoder on a synthetic blue frame when available.
