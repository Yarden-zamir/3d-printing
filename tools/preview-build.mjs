import { readFileSync, realpathSync, lstatSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { build } from 'esbuild';
import { decodePart } from '../site/geometry/codec.js';
import { stampOf, strengths } from './play-data.mjs';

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

// The playground is a bundle of its own, so a page without it stays as light as before. The engine is a
// separate file: inside the script it would be text and a third larger.
export async function playBundle() {
  const engine = 'node_modules/@dimforge/rapier3d-simd-compat/';
  const license = ['three/LICENSE', 'meshoptimizer/LICENSE.md'].map((p) => readFileSync('node_modules/' + p, 'utf8'));
  const inline = /module_or_path:\w+\.toByteArray\("[A-Za-z0-9+/=]+"\)\.buffer/;
  const result = await build({
    entryPoints: ['site/geometry/play/index.js'],
    platform: 'browser',
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
    format: 'esm',
    banner: { js: '/*!\n' + license.join('\n') + '\nRapier, Dimforge, Apache-2.0, https://rapier.rs\n*/' },
    plugins: [
      {
        name: 'play',
        setup(b) {
          b.onResolve({ filter: /^play-materials$/ }, () => ({ path: 'materials', namespace: 'play' }));
          b.onLoad({ filter: /.*/, namespace: 'play' }, () => ({ contents: JSON.stringify(strengths()), loader: 'json' }));
          b.onLoad({ filter: /rapier\.mjs$/ }, ({ path }) => {
            const text = readFileSync(path, 'utf8');
            if (!inline.test(text)) throw Error('Rapier changed how it loads its engine');
            return { contents: text.replace(inline, 'module_or_path:"/rapier.wasm"'), loader: 'js' };
          });
        },
      },
    ],
  });
  return { script: result.outputFiles[0].text, engine: readFileSync(engine + 'dist/rapier_wasm3d_bg.wasm') };
}
// Play data is made from the public shape alone. It must belong to exactly the shape that the release holds.
export function playData(models, previews) {
  return models.map((m) => {
    const text = readFileSync(`media/play/${m.id}.json`, 'utf8'),
      data = JSON.parse(text);
    if (data.stamp !== stampOf(m, previews) || data.shapes.join() !== m.parts.join())
      throw Error(`Make the play data again: node tools/play.mjs ${m.id}`);
    return [m.id, text];
  });
}
