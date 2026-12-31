import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { approvedParts, verifyExport } from '../tools/preview-build.mjs';
import { decodePart } from '../site/geometry/codec.js';
import { viewFiles } from '../tools/view-files.mjs';

const read = (name) => JSON.parse(readFileSync('data/' + name + '.json'));
test('every catalog entry uses only reviewed preview parts from its family', async () => {
  const models = ['cases', 'studies', 'published-models'].flatMap(read),
    manifest = read('previews');
  const parts = await approvedParts(models, manifest);
  assert.equal(parts.size, new Set(Object.values(manifest)).size);
  for (const model of models) {
    const keys = model.areas
      ? model.areas.map((_, i) => model.id + '-' + (i + 1))
      : ['shell-' + model.source, model.id];
    assert.deepEqual(model.parts, keys.map((key) => manifest[key]).filter(Boolean));
    assert.ok(model.parts.every((hash) => parts.has(hash)));
  }
});
test('a color area is a complete aligned part, not a shared single-color shell', async () => {
  const poppy = read('published-models').find((m) => m.id === 'poppy-axolotl');
  const daybreak = read('cases').find((m) => m.id === 'daybreak');
  assert.equal(viewFiles(poppy).filter((f) => f.endsWith('-mask.webp')).length, 5);
  assert.deepEqual(viewFiles(daybreak), ['cover', 'card', 'spin', 'orbit', 'inspect'].map((k) => 'orbit/daybreak-' + k + '.webp'));
  const manifest = read('previews');
  delete manifest['poppy-axolotl-2'];
  await assert.rejects(approvedParts([poppy], manifest), /Missing preview approval for poppy-axolotl-2/);
});
test('unapproved, changed and unrelated preview data stop publication', async () => {
  const [model] = read('cases');
  const key = model.id,
    digest = read('previews')[key];
  await assert.rejects(approvedParts([model], {}), /Missing preview approval/);
  await assert.rejects(approvedParts([model], { [key]: '0'.repeat(64) }), /Preview changed/);
  await assert.rejects(
    approvedParts([model], { [key]: digest, private: digest }),
    /Unexpected preview approval/,
  );
});
test('reject unrelated formats, excessive counts, nonfinite positions and indices outside the mesh', () => {
  const data = Buffer.alloc(18);
  assert.throws(() => decodePart(data), /header/);
  data.write('PLV1');
  data.writeUInt32LE(250001, 4);
  data.writeUInt32LE(3, 8);
  data.writeUInt32LE(1, 12);
  assert.throws(() => decodePart(data), /header/);
  data.writeUInt32LE(3, 4);
  const decoder = {
    decodeVertexBuffer: (b) => (new Float32Array(b.buffer)[0] = NaN),
    decodeIndexBuffer: (ix) => (ix[1] = 3),
  };
  assert.throws(() => decodePart(data, decoder), /position/);
  assert.throws(() => decodePart(data, { ...decoder, decodeVertexBuffer: () => {} }), /index/);
});

test('an offline export refuses a stale catalog after a preview changes', async () => {
  const models = ['cases', 'studies', 'published-models'].flatMap(read),
    manifest = read('previews');
  await approvedParts(models, manifest);
  const stale = structuredClone(models);
  stale[0].parts = ['0'.repeat(64)];
  await assert.rejects(verifyExport(stale, models, manifest), /Rebuild/);
  const reordered = structuredClone(models);
  reordered.find((m) => m.id === 'poppy-axolotl').areas.reverse();
  await assert.rejects(verifyExport(reordered, models, manifest), /Rebuild/);
  await assert.rejects(verifyExport(models.slice(1), models, manifest), /Rebuild/);
});
