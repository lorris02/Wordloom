import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudCollection } from '../public/account.js';

const word = text => ({
  id: text,
  word: text,
  definition: 'A test meaning.',
  example: '',
  part: '',
  phonetic: '',
  source: 'personal',
  due: 0,
  added: 0,
  interval: 0,
  reviews: 0,
  lapses: 0,
});
const sample = [word('lucid'), word('candid')];

test('unsaved edits stay pending offline and a conflict needs an explicit choice', async t => {
  let remote = { data: { words: [], history: [] }, revision: 0 },
    offline = true;
  const request = async (path, body) => {
    if (!body) return structuredClone(remote);
    if (offline) throw Error('offline');
    if (body.revision !== remote.revision) {
      const error = Error('conflict');
      error.status = 409;
      throw error;
    }
    remote = { data: structuredClone(body.data), revision: remote.revision + 1 };
    return { revision: remote.revision };
  };
  const cloud = new CloudCollection({ request });
  t.after(() => cloud.stop());
  await cloud.load({ id: 'first' });
  cloud.save({ words: [sample[0]], history: [] });
  await cloud.flush();
  assert.equal(cloud.dirty, true);
  // Another device saved while this one was offline.
  remote = { data: { words: [sample[1]], history: [] }, revision: 1 };
  offline = false;
  await cloud.flush();
  assert.ok(cloud.conflict);
  assert.equal(remote.data.words[0].word, 'candid');
  await cloud.resolve(true);
  assert.equal(remote.data.words[0].word, 'lucid');
  assert.equal(cloud.dirty, false);
  remote = { data: { words: [], history: [] }, revision: 0 };
  assert.equal((await cloud.load({ id: 'other' })).words.length, 0);
});
test('edits made during an in-flight save are written after it finishes', async t => {
  const saved = [];
  let finish;
  const request = async (path, body) => {
    if (!body) return { data: { words: [], history: [] }, revision: 0 };
    saved.push(structuredClone(body));
    if (saved.length === 1) await new Promise(resolve => (finish = resolve));
    return { revision: saved.length };
  };
  const cloud = new CloudCollection({ request });
  t.after(() => cloud.stop());
  await cloud.load({ id: 'one' });
  cloud.save({ words: [sample[0]], history: [] });
  const pending = cloud.flush();
  cloud.save({ words: [sample[0], sample[1]], history: [] });
  finish();
  await pending;
  assert.equal(saved.length, 2);
  assert.equal(saved[1].data.words.length, 2);
  assert.equal(saved[1].revision, 1);
  assert.equal(cloud.dirty, false);
});
