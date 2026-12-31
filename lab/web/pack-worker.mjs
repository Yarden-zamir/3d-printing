// Parsing a mesh or a toolpath takes a second or more, so it never runs on the thread that answers the page.
import { parentPort } from 'node:worker_threads';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { packMesh } from './mesh.mjs';
import { packPaths } from './gcode.mjs';

parentPort.on('message', async ({ kind, source, target, name, plate }) => {
  try {
    const packed = kind === 'mesh' ? await packMesh(readFileSync(source), name) : packPaths(source, plate);
    const part = `${target}.${process.pid}-${Math.random().toString(36).slice(2)}`;
    writeFileSync(part, gzipSync(packed, { level: 5 }));
    renameSync(part, target);
    parentPort.postMessage({ ok: true });
  } catch (e) { parentPort.postMessage({ error: e.message }); }
});
