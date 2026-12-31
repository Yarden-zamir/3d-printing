import { linkedDesigns } from '../tools/linked-designs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { isDrawing, statusFor, result, validate, topicsFor, matches } from '../site/shared/core.js';

const load = (name) => JSON.parse(readFileSync('data/' + name + '.json'));
const models = ['cases', 'studies', 'published-models'].flatMap(load);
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
test('published designs have one card, their own credits, history and discussions', () => {
  const topics = topicsFor(models, prints);
  const standalone = Object.keys(sources).filter((id) => sources[id].standalone);
  assert.ok(standalone.length >= 3);
  for (const id of standalone) {
    const owned = models.filter((m) => m.source === id);
    const jobs = prints.filter((p) => Object.hasOwn(p.outcomes, id));
    if (owned.length) {
      assert.deepEqual(owned.map((m) => m.id), [id]);
      assert.ok(topics.includes('model-' + id));
      const digest = load('published-geometry')[id];
      const geometry = owned[0].areas ? digest : [digest];
      assert.equal(geometry.length, owned[0].areas?.length || 1);
      for (const hash of geometry) assert.match(hash, /^[0-9a-f]{64}$/);
    } else {
      // A facts-only print must not borrow another print's picture.
      assert.ok(!load('published-geometry')[id]);
      const card = linkedDesigns(prints, sources, models).find((m) => m.id === id);
      const record = jobs.find((p) => p.id === card.printId);
      if (record.media.length) assert.ok(!record.media[0].by, id);
      else assert.equal(card.image, undefined, id);
    }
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
  delete copy.models.find((m) => m.id === 'makerworld-545133').photo;
  validate(copy);
});
test('the physical size is searchable and validated separately from the posed geometry', () => {
  const copy = structuredClone(data);
  const stand = copy.models.find((m) => m.id === 'defy-stand');
  assert.ok(matches(stand, '347.1 141.9 mm'));
  assert.ok(!matches(stand, '309.43'));
  for (const size of [null, '1 2 3', [1, 2], [1, 2, 0], [-1, 1, 1], [1, 1, Infinity]]) {
    stand.size = size;
    assert.throws(() => validate(copy), /Incomplete model/);
  }
});
test('color areas are named, distinct and limited to the available mask channels', () => {
  const copy = structuredClone(data);
  const poppy = copy.models.find((m) => m.id === 'poppy-axolotl');
  const [body, trim] = poppy.areas;
  for (const invalid of [[], [trim], [body, body], [body, { ...trim, name: '' }],
    [body, { ...trim, filament: 'red+blue' }], Array.from('abcde', (name) => ({ ...body, name }))]) {
    poppy.areas = invalid;
    assert.throws(() => validate(copy), /Invalid color areas/);
  }
});
test('photos lead mixed galleries; drawings can lead only without photos', () => {
  const media = prints.flatMap((p) => p.media);
  for (const p of prints) if (p.media.some((x) => !isDrawing(x))) assert.ok(!isDrawing(p.media[0]), p.id);
  const copy = structuredClone(data);
  const record = copy.prints.find((p) => p.id === 'defy-board-right');
  const photo = copy.prints.find((p) => p.id === 'poppy-one-plate').media[0];
  assert.equal(record.media.filter(isDrawing).length, 2);
  validate(copy);
  record.media.push(photo);
  assert.throws(() => validate(copy), /after the photos/);
  record.media.unshift(record.media.pop());
  validate(copy);
  const drawing = record.media[1];
  record.media[1] = { ...drawing, caption: photo.caption };
  assert.throws(() => validate(copy), /caption must agree/);
  record.media[1] = drawing;
  record.media[0] = { ...photo, caption: drawing.caption };
  assert.throws(() => validate(copy), /caption must agree/);
  for (const id of ['cat-phone-stand', 'pop-up-card-holder', 'infinity-cube'])
    assert.equal(prints.find((p) => p.id === id).media.at(-1).id, 'illustration');
  for (const m of models.filter((x) => sources[x.source].standalone)) {
    // Without a photo in its print records, the 3D model leads. A drawing never covers it.
    if (!m.photo) {
      assert.ok(!prints.some((p) => Object.hasOwn(p.outcomes, m.id) && p.media.some((x) => !isDrawing(x))), m.id);
      continue;
    }
    const item = media.find((x) => x.file === m.photo);
    assert.ok(item);
    // A designer's photo names the designer, in the field and the caption.
    if (item.by) {
      assert.equal(item.by, sources[m.source].by);
      assert.match(item.caption, /designer/);
    }
  }
  assert.deepEqual(
    linkedDesigns(prints, sources, models).map((m) => m.id),
    Object.keys(sources).filter((id) => sources[id].standalone && !models.some((m) => m.id === id)),
  );
});
test('linked designs without geometry use reviewed pictures and keep one record across repeated attempts', () => {
  const linked = linkedDesigns(prints, sources);
  assert.equal(linked.length, new Set(prints.flatMap((p) => Object.keys(p.outcomes)).filter((id) => sources[id]?.standalone)).size);
  for (const card of linked.filter((x) => prints.find((p) => p.id === x.printId).media.length)) {
    assert.ok(statSync('media/' + card.image).size > 1000);
    assert.ok(load('published')[card.image]);
    const first = prints.find((p) => p.id === card.printId).media[0];
    assert.equal(card.illustrated, isDrawing(first));
    if (card.illustrated) assert.equal(card.drawingAlt, first.caption);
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
  const listing = { ...source, photo: 'models/' + cat.id + '.webp' };
  assert.ok(linkedDesigns(prints, { [cat.id]: listing })[0].makerPhoto);
  const fallback = linkedDesigns(prints, { [cat.id]: source })[0];
  assert.equal(fallback.image, failed.media[0].file);
  assert.ok(!fallback.illustrated && !fallback.makerPhoto);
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
    (d) => (d.models.at(-1).photo = 'approved/upright.jpg'),
    (d) => (d.models.at(-1).source = 'guard'),
    (d) => d.prints.find((p) => p.id === 'cat-phone-stand').media.reverse(),
    (d) => (d.prints.find((p) => p.media.length).media[0].file = 'approved/../raw.mp4'),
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

test('the job list for new prints covers every recorded print', () => {
  const jobs = load('studio-jobs');
  assert.match(jobs.until, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.ok(prints.every((p) => p.date <= jobs.until.slice(0, 10)));
  for (const job of jobs.held) assert.ok(job.start <= jobs.until && job.title && job.why);
});
