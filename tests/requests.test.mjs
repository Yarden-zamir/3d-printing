import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { attachmentQueries } from '../tools/attachment-queries.js';
import { fileProblem, storedFilename, parseModelLink } from '../site/archive/request-input.js';

const limits = JSON.parse(readFileSync('data/file-limits.json'));
test('a slow transfer cannot displace an admitted file or cross account boundaries', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE uploads (id TEXT PRIMARY KEY, filename TEXT, size_bytes INTEGER, created_by TEXT, created_at INTEGER);
      CREATE TABLE rows (id TEXT, collection TEXT, created_by TEXT, created_at INTEGER, data_json TEXT);`);
    const sql = attachmentQueries(limits);
    const add = db.prepare('INSERT INTO uploads VALUES(?, ?, 12, ?, ?)');
    const request = db.prepare("INSERT INTO rows VALUES(?, 'requests', ?, ?, ?)");
    for (let i = 1; i <= limits.perPerson; i++) add.run('p' + i, 'p' + i + '.stl', 'a', i + 10);
    add.run('other', 'other.3mf', 'b', 12);
    request.run('first', 'a', 20, JSON.stringify({ file1: 'p4', file2: 'other' }));
    request.run('second', 'b', 21, JSON.stringify({ file1: 'other', file2: 'p4' }));
    const ids = (rows) => rows.map((r) => r.id);
    const check = () => {
      assert.deepEqual(ids(db.prepare(sql.mine).all({ me: 'a' })), ['p4']);
      assert.deepEqual(ids(db.prepare(sql.mine).all({ me: 'b' })), ['other']);
      assert.deepEqual(ids(db.prepare(sql.mine).all({ me: null })), []);
      assert.deepEqual(ids(db.prepare(sql.inbox).all()), ['other', 'p4']);
    };
    check();
    add.run('slow', 'slow.step', 'a', 3);
    request.run('late', 'a', 23, JSON.stringify({ file1: 'slow' }));
    check();
    assert.deepEqual(ids(db.prepare(sql.uploads).all({ me: 'a' })), ['p1', 'p2', 'p3', 'p4', 'slow']);
  } finally {
    db.close();
  }
});
test('only recognized public model links resolve to a third-party frame', () => {
  const uid = '7w7pAfrCfjovwykkEeRFLGw5SXS';
  for (const [input, viewer] of [
    ['https://www.printables.com/model/1482697-case/files?x=1', 'https://www.printables.com/embed/1482697'],
    ['https://www.tinkercad.com/things/1zSgcB31i9w-3dbenchy', 'https://www.tinkercad.com/embed/1zSgcB31i9w'],
    ['https://sketchfab.com/3d-models/bob-' + uid, 'https://sketchfab.com/models/' + uid + '/embed'],
    ['https://www.thingiverse.com/thing:12345', ''],
    ['https://makerworld.com/en/models/2031449-pixel-9a-case-tpu#profileId-2190769', ''],
    ['https://example.org/model/1482697', ''],
    ['https://printables.com.other.example/model/1482697', ''],
  ]) {
    assert.equal(parseModelLink(input).embed, viewer);
    assert.equal(parseModelLink(input).href, input);
  }
  for (const invalid of [
    'javascript:void(0)',
    'http://example.org',
    'file:///bad',
    'text',
    'https://a:b@example.org/',
    'https://example.org/' + 'x'.repeat(1201),
  ])
    assert.equal(parseModelLink(invalid), null);
});
test('model attachment formats and exact limits', () => {
  for (const ext of limits.formats)
    assert.equal(fileProblem({ name: 'part.' + ext.toUpperCase(), size: limits.perFileBytes }, limits), '');
  assert.equal(storedFilename('...part (3).stl'), 'part__3_.stl');
  assert.equal(fileProblem({ name: 'a'.repeat(124) + '.stl', size: 20 }, limits), '');
  for (const name of [
    '.stl',
    '...stl',
    'a'.repeat(125) + '.stl',
    '.gcode.3mf',
    'part.gcode.3mf',
    'print.gcode',
    'file.html',
    'noextension',
    'example.zip',
  ])
    assert.ok(fileProblem({ name, size: 20 }, limits));
  for (const size of [0, limits.perFileBytes + 1]) assert.ok(fileProblem({ name: 'ok.stl', size }, limits));
  assert.equal(limits.perRequest, 3);
  assert.equal(limits.perPerson, 4);
  assert.equal(limits.siteBytes, 512 * 1024 * 1024);
  assert.equal(limits.perFileBytes, 25 * 1024 * 1024);
});
