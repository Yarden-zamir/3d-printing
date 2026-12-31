import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { topicsFor } from '../site/shared/core.js';
import { conversationSql } from '../tools/conversation.js';

const load = (name) => JSON.parse(readFileSync('data/' + name + '.json'));
const models = ['cases', 'studies', 'published-models'].flatMap(load);
const prints = load('prints');
const topics = topicsFor(models, prints);

function comments(t, allowed) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE rows(id TEXT, collection TEXT, created_by TEXT, created_at INTEGER, data_json TEXT)');
  const insert = db.prepare("INSERT INTO rows VALUES (?, 'comments', 'member', 10, ?)");
  const query = db.prepare(conversationSql(allowed));
  return {
    add(topic, id = topic) {
      insert.run(id, JSON.stringify({ topic, body: 'Hello', alias: 'Reader', email: 'private@example.org' }));
    },
    read(topic, before = 11, tie = 'z') {
      return query.all({ topic, before, tie, me: 'member' }).map((r) => ({ ...r }));
    },
  };
}

test('conversation reads exactly the published topics, including after a hide', (t) => {
  const gone = prints.find((p) => p.media.length);
  const others = prints.filter((p) => p !== gone);
  const wrong = others.find((p) => !p.media.some((m) => m.id === gone.media[0].id));
  const denied = ['print-unknown', 'model-unknown', 'home,models', "home'", 'home\0extra',
    'media-' + gone.id + '-not-real', 'media-' + wrong.id + '-' + gone.media[0].id];
  for (const allowed of [topics, topicsFor(models, others)]) {
    const { add, read } = comments(t, allowed);
    for (const topic of [...topics, ...denied]) add(topic);
    for (const topic of [...topics, ...denied]) {
      const expected = { id: topic, at: 10, alias: 'Reader', body: 'Hello', mine: 1 };
      assert.deepEqual(read(topic), allowed.includes(topic) ? [expected] : [], topic);
    }
  }
});

test('conversation retains the 31-row limit and timestamp tie break', (t) => {
  const { add, read } = comments(t, topics);
  for (let i = 10; i <= 41; i++) add('home', String(i));
  const page = read('home');
  assert.equal(page.length, 31);
  assert.equal(page[0].id, '41');
  const last = page.at(-1);
  assert.deepEqual(read('home', last.at, last.id).map((r) => r.id), ['10']);
});

test('conversation fits the release budget and rejects oversize or unsafe lists', () => {
  conversationSql(topics);
  assert.throws(() => conversationSql([...topics, "quote'"]), /Invalid discussion topic/);
  const more = Array.from({ length: 100 }, (_, i) => ({ id: 'example-print-' + i,
    media: Array.from({ length: 10 }, (_, n) => ({ id: 'picture-' + n })) }));
  assert.throws(() => conversationSql(topicsFor(models, [...prints, ...more])), /budget 3900/);
});
