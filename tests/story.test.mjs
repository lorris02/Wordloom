import test from 'node:test';
import assert from 'node:assert/strict';

// The key is read when the server loads, so it is set before importing it.
process.env.OPENAI_API_KEY = 'test-key';
const { createApp } = await import('../server.mjs');

const words = [
  { word: 'lucid', definition: 'Clear and easy to understand.' },
  { word: 'candid', definition: 'Honest and direct.' },
  { word: 'brisk', definition: 'Quick and energetic.' },
];

test('stories come back with only questions the app can mark', async t => {
  const realFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith('https://api.openai.com/')) return realFetch(url, options);
    sent = JSON.parse(options.body);
    const story = {
      title: 'A brisk morning',
      story: 'Mia took a brisk walk and gave a lucid, candid answer.',
      questions: [
        { question: 'What does lucid mean?', options: ['Clear', 'Dark', 'Loud', 'Slow'], answer: 0, word: 'lucid' },
        { question: 'Broken question', options: ['Only two', 'options'], answer: 0, word: 'candid' },
        { question: 'Which word means quick?', options: ['candid', 'brisk', 'lucid', 'calm'], answer: 9, word: 'brisk' },
      ],
    };
    return new Response(JSON.stringify({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(story) }] }] }));
  };
  t.after(() => (globalThis.fetch = realFetch));
  const app = createApp();
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => app.close(resolve)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const ask = body =>
    realFetch(base + '/api/story', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify(body),
    });

  const response = await ask({ words });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.title, 'A brisk morning');
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].word, 'lucid');
  assert.equal(sent.text.format.type, 'json_schema');
  assert.match(sent.input, /candid/);

  assert.equal((await ask({ words: words.slice(0, 2) })).status, 400);
  const other = await realFetch(base + '/api/story', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ words }),
  });
  assert.equal(other.status, 403);
});
