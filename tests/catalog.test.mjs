import { linkedDesigns } from '../tools/linked-designs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { statusFor, result, validate, topicsFor, matches } from '../site/shared/core.js';

const load = (name) => JSON.parse(readFileSync('data/' + name + '.json'));
const models = [...load('cases'), ...load('studies')];
const prints = load('prints');
const sources = load('sources');
const data = { models, prints, sources };
test('a successful copy wins in any order and never changes the plate history', () => {
  for (const states of [
    [],
    ['failed'],
    ['printed'],
    ['printed', 'failed'],
    ['failed', 'printed'],
    ['failed', 'failed'],
  ]) {
    const expected = states.includes('printed')
      ? 'printed'
      : states.includes('failed')
        ? 'failed'
        : 'unprinted';
    assert.equal(result(states), expected);
    assert.equal(
      statusFor(
        'x',
        states.map((v) => ({ outcomes: { x: v } })),
      ),
      expected,
    );
  }
  assert.equal(statusFor('daybreak', prints), 'printed');
  assert.equal(statusFor('daybreak-wave', prints), 'unprinted');
  assert.equal(statusFor('daybreak-v1', prints), 'unprinted');
  const incident = prints.find((p) => p.id === 'upright-pair');
  assert.deepEqual(incident.outcomes, { daybreak: 'failed', superbloom: 'failed' });
  assert.equal(statusFor('superbloom', [incident]), 'failed');
});
test('all model, print and media targets resolve and have distinct comment anchors', () => {
  validate(data);
  const topics = topicsFor(models, prints);
  assert.equal(topics.length, new Set(topics).size);
  assert.ok(topics.every((t) => t.length <= 64));
  for (const m of models) assert.ok(statSync('media/' + m.image).size > 1000);
  for (const p of prints) for (const x of p.media) assert.ok(statSync('media/' + x.file).size > 1000);
  assert.deepEqual(
    Object.keys(load('private-files')).sort(),
    load('cases')
      .map((m) => m.id)
      .sort(),
  );
});
test('published designs keep their own credits, history and discussions outside the generated catalog', () => {
  const topics = topicsFor(models, prints);
  const standalone = Object.keys(sources).filter((id) => sources[id].standalone);
  assert.ok(standalone.length >= 3);
  for (const id of standalone) {
    assert.ok(!models.some((m) => m.id === id));
    assert.ok(!topics.includes('model-' + id));
    const jobs = prints.filter((p) => Object.hasOwn(p.outcomes, id));
    assert.ok(jobs.length);
    for (const p of jobs) {
      assert.ok(topics.includes('print-' + p.id));
      for (const x of p.media) assert.ok(topics.includes('media-' + p.id + '-' + x.id));
    }
  }
  const cube = prints.find((p) => p.id === 'infinity-cube');
  assert.deepEqual(cube.outcomes, { 'makerworld-545133': 'printed' });
  assert.equal(cube.date, '2026-12-13');
  assert.equal(cube.duration, '1h 57m');
  assert.equal(cube.weight, 35.71);
  assert.equal(new URL(sources['makerworld-545133'].url).hash, '#profileId-462901');
  const copy = structuredClone(data);
  copy.prints.find((p) => p.id === cube.id).media = [];
  validate(copy);
});
test('linked designs use reviewed pictures and keep one record across repeated attempts', () => {
  const linked = linkedDesigns(prints, sources);
  assert.equal(linked.length, Object.values(sources).filter((s) => s.standalone).length);
  for (const card of linked) {
    assert.ok(statSync('media/' + card.image).size > 1000);
    assert.ok(load('published')[card.image]);
    assert.ok(card.makerPhoto);
    assert.ok(!card.illustrated);
    assert.equal(card.status, 'printed');
    assert.ok(prints.find((p) => p.id === card.printId).outcomes[card.id]);
  }
  const cat = linked.find((m) => m.printId === 'cat-phone-stand');
  assert.ok(matches(cat, 'cats Liora', 'Phone stand', 'printed'));
  const failed = {
    ...prints.find((p) => p.id === cat.printId),
    id: 'later',
    outcomes: { [cat.id]: 'failed' },
  };
  assert.deepEqual(linkedDesigns([failed, ...prints], sources), linked);
  const source = { ...sources[cat.id] };
  delete source.photo;
  const fallback = linkedDesigns(prints, { [cat.id]: source })[0];
  assert.equal(fallback.image, failed.media[0].file);
  assert.ok(fallback.illustrated && !fallback.makerPhoto);
  for (const invalid of [
    { illustration: '../secret.webp' },
    { photo: '../secret.webp' },
    { photo: 'models/' + cat.id + '.webp', illustration: 'models/' + cat.id + '.webp' },
    { url: 'http://example.org/' },
    { url: 'https://me:password@example.org/' },
  ]) {
    assert.throws(() => linkedDesigns(prints, { [cat.id]: { ...source, ...invalid } }));
  }
});
test('unknown outcomes, duplicate IDs, non-HTTPS sources and private paths prevent a release', () => {
  for (const change of [
    (d) => (d.prints[0].outcomes.missing = 'failed'),
    (d) => (d.prints[0].outcomes.daybreak = 'queued'),
    (d) => d.prints.push(d.prints[0]),
    (d) => d.models.push(d.models[0]),
    (d) => (d.models[0].image = 'private/foo.stl'),
    (d) => (d.prints[0].media[0].file = 'approved/../raw.mp4'),
    (d) => (d.sources.wave.url = 'file:///example'),
    (d) => (d.sources.daybreak = { ...d.sources['makerworld-545133'] }),
    (d) => delete d.sources['makerworld-545133'].url,
    (d) => delete d.sources['makerworld-545133'].creditTitle,
    (d) => (d.prints[0].outcomes.pixel = 'printed'),
  ]) {
    const copy = structuredClone(data);
    change(copy);
    assert.throws(() => validate(copy));
  }
});
test('keywords, device and result filters can be combined', () => {
  const m = { ...models.find((x) => x.id === 'daybreak'), status: 'printed' };
  assert.ok(matches(m, ' 9A   DayBrEak ', 'Pixel 9a', 'printed'));
  assert.ok(!matches(m, 'daybreak', 'OnePlus 12', ''));
  assert.ok(!matches(m, 'daybreak', '', 'failed'));
});
