import { readFileSync, realpathSync, lstatSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { build } from 'esbuild';
import { decodePart } from '../site/geometry/codec.js';

export async function viewerBundle(inline = false) {
  const licenses = ['three/LICENSE', 'meshoptimizer/LICENSE.md'].map((p) =>
    readFileSync('node_modules/' + p, 'utf8'),
  );
  const result = await build({
    entryPoints: ['site/geometry/viewer.js'],
    platform: 'browser',
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
    format: inline ? 'iife' : 'esm',
    globalName: inline ? 'PrintLab3D' : undefined,
    banner: { js: '/*!\n' + licenses.join('\n') + '\n*/' },
  });
  return result.outputFiles[0].text;
}

// Only catalog models and the matching source's shared shell may enter the release.
// Even a correctly hashed STL, local Studio pack or unrelated binary must fail.
export async function approvedParts(models, manifest) {
  const parts = new Map();
  const expected = new Set();
  await MeshoptDecoder.ready;
  for (const model of models) {
    const shell = 'shell-' + model.source;
    const keys = model.areas
      ? model.areas.map((_, i) => model.id + '-' + (i + 1))
      : Object.hasOwn(manifest, shell) ? [shell, model.id] : [model.id];
    model.parts = keys.map((key) => {
      if (!/^[a-z0-9-]+$/.test(key)) throw Error('Invalid preview name');
      const digest = manifest[key];
      if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))
        throw Error('Missing preview approval for ' + key);
      if (!expected.has(key)) {
        const path = resolve('media/previews', key + '.bin');
        if (realpathSync(path) !== path || !lstatSync(path).isFile()) throw Error('Invalid preview path');
        const data = readFileSync(path);
        if (createHash('sha256').update(data).digest('hex') !== digest) throw Error('Preview changed ' + key);
        decodePart(gunzipSync(data, { maxOutputLength: 8 * 1024 * 1024 }), MeshoptDecoder);
        parts.set(digest, data);
        expected.add(key);
      }
      return digest;
    });
  }
  if (expected.size !== Object.keys(manifest).length) throw Error('Unexpected preview approval');
  return parts;
}

export async function verifyExport(catalog, models, manifest) {
  const parts = await approvedParts(models, manifest);
  const mapping = (rows) => rows.map(({ id, source, parts, areas }) => [id, source, parts, areas]);
  if (JSON.stringify(mapping(catalog)) !== JSON.stringify(mapping(models)))
    throw Error('Rebuild before exporting previews');
  return parts;
}
