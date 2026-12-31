import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  checkFilaments,
  customMaterial,
  filamentFields,
  findLines,
  matchingShades,
  pickVariant,
  selectionFor,
  supplyFor,
  supplyMessage,
} from '../site/archive/filaments.js';

const read = (key) => JSON.parse(readFileSync('data/' + key + '.json'));
const data = { ...read('filaments'), shades: read('filament-colors'), spools: read('spools') };
const inventory = checkFilaments(data);
const { choices, lines, stock } = inventory;

test('area choices survive old links, requests and mixed supply without changing single filaments', () => {
  const poppy = read('published-models').find((m) => m.id === 'poppy-axolotl');
  const select = (ref) => selectionFor(inventory, poppy, ref);
  assert.equal(select().id, 'auto');
  assert.deepEqual(select().items.map((s) => s.paints), [['#222425'], ['#ED0000']]);
  assert.equal(filamentFields(select()).filamentRef, 'esun-petg-hs-black+53200');
  assert.equal(select('10601').id, '10601+53200');
  assert.equal(select('10601+not-a-shade').id, 'auto');
  assert.equal(select('10601+53200+10903').id, 'auto');
  assert.deepEqual(filamentFields(select('10601+any-tpu-yellow')), {
    filamentRef: '10601+any-tpu-yellow',
    filament: 'Body, head & gill veins: Bambu Lab PLA Basic · Blue · Gills, face & paws: TPU · Yellow',
    supply: 'supply',
  });
  assert.equal(filamentFields(select('10601+76100')).supply, 'review');
  const single = read('cases').find((m) => m.id === 'daybreak');
  assert.equal(selectionFor(inventory, single, '10601'), choices.get('10601'));
  assert.equal(selectionFor(inventory, single, '10601+53200'), undefined);
});

test('every Studio color and public product name resolves to a Bambu family', () => {
  assert.equal(data.families.length, 51);
  assert.equal(data.families.flatMap((f) => f.products || []).length, 45);
  assert.equal(Object.values(data.shades).flat().length, 342);
  for (const line of lines) {
    assert.ok(findLines(inventory, line.bucket, line.name).includes(line));
    for (const [label] of line.products || []) assert.ok(findLines(inventory, 'bambu', label).includes(line));
    if (line.bucket !== 'bambu') continue;
    for (const variant of line.variants) {
      assert.equal(choices.get(variant.id), variant);
      assert.ok(findLines(inventory, 'bambu', variant.id).includes(line));
      assert.equal(pickVariant(line, variant.id), variant);
      assert.equal(pickVariant(line, variant.label), variant);
      assert.equal(customMaterial(inventory, variant.label), variant);
      assert.equal(supplyFor(variant) === 'stock', stock.includes(variant));
    }
  }
  assert.equal(findLines(inventory, 'bambu', 'TPU 68D')[0].name, 'TPU for AMS');
  assert.ok(findLines(inventory, 'common', 'nylon').length);
  for (const [q, expected] of [
    ['PLA Basic Gradient', 'PLA Basic Gradient'],
    ['PLA Silk Multi-Color', 'PLA Silk Multi-Color'],
  ]) {
    const match = findLines(inventory, 'bambu', q)[0];
    const shades = matchingShades(match, q);
    assert.ok(shades.length > 1 && shades.every((s) => s.name === expected));
    assert.equal(pickVariant(match, q), null);
  }
});
test('a partial color matches a specific shade or waits for a selection', () => {
  const line = lines.find((l) => l.id === 'GFA00');
  assert.equal(pickVariant(line, 'PLA Basic white').color, 'Jade White');
  assert.equal(pickVariant(line, 'PLA Basic Cobalt').id, '10604');
  assert.equal(pickVariant(line, 'PLA Basic green'), null);
  assert.equal(pickVariant(line, 'PLA Basic Bambu Green').color, 'Bambu Green');
  assert.equal(pickVariant(line, 'PLA Basic Blue').id, '10601');
  assert.equal(pickVariant(line, 'PLA Basic Gra'), null);
  assert.equal(pickVariant(line, 'PLA Basic Gradient Blue').id, '10905');
  assert.equal(findLines(inventory, 'bambu', 'PLA Basic Gradient Cobalt').length, 0);
  for (const name of [
    'Bambu Lab PETG HF · White',
    'Bambu Lab PETG HF White',
    'Bambu PETG HF',
    'Bambu Lab PA-CF',
  ])
    assert.equal(supplyFor(customMaterial(inventory, name)), 'review');
  assert.equal(supplyFor(customMaterial(inventory, 'Other PETG HF White')), 'supply');
});
test('a different brand, grade or color needs its own spool', () => {
  assert.deepEqual(
    stock.map((x) => x.id),
    data.spools.map((s) => s.id),
  );
  for (const item of stock) {
    assert.equal(customMaterial(inventory, item.label), item);
    assert.equal(filamentFields(item).supply, 'stock');
    assert.doesNotMatch(supplyMessage(item), /buy/i);
  }
  assert.equal(customMaterial(inventory, 'Bambu TPU for AMS Red'), choices.get('53200'));
  assert.equal(customMaterial(inventory, '10601'), choices.get('10601'));
  assert.equal(pickVariant(findLines(inventory, 'bambu', 'PLA Basic')[0], '').id, '10601');
  assert.equal(supplyFor(customMaterial(inventory, 'PLA Basic Blue אחר')), 'supply');
  assert.equal(customMaterial(inventory, '    '), null);
  assert.equal(customMaterial(inventory, 'a'.repeat(101)), null);
  for (const item of [
    choices.get('53600'),
    choices.get('10604'),
    customMaterial(inventory, 'Other Brand PLA Basic Blue'),
    customMaterial(inventory, 'Lime TPE 45D'),
  ]) {
    assert.equal(supplyFor(item), 'supply');
    assert.match(supplyMessage(item), /buy him the filament after he confirms/);
  }
  assert.equal(supplyFor(inventory.automatic), 'choose');
});
test('never prompt a purchase for known incompatible and support grades', () => {
  for (const f of lines.filter((l) => ['hardware', 'support', 'legacy'].includes(l.issue))) {
    for (const item of f.variants) {
      assert.equal(supplyFor(item), 'review');
      assert.doesNotMatch(supplyMessage(item), /please buy/i);
    }
  }
  for (const name of ['TPU 85A', 'PPS-CF', 'Bambu Lab Support for ABS', 'TPU 2.85 mm'])
    assert.equal(supplyFor(customMaterial(inventory, name)), 'review');
});
test('a shelf entry cannot publish order details or introduce an unreviewed color or store link', () => {
  for (const change of [
    (d) => (d.spools[0].invoice = 'private'),
    (d) => (d.spools[0].id = 'missing'),
    (d) => d.spools.push(d.spools[0]),
    (d) => (d.shades.GFA00[0][2] = 'red" onload="'),
    (d) => (d.families[0].products[0][1] = 'https://notbambulab.com/products/example'),
  ]) {
    const copy = structuredClone(data);
    change(copy);
    assert.throws(() => checkFilaments(copy));
  }
});
