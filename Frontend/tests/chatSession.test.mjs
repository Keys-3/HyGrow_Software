import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../src/utils/chatSession.js', import.meta.url), 'utf8');
const { readLegacyChat, chatRequestHistory, chatTitle } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('the in-progress conversation title summarizes the first message', () => {
  assert.equal(chatTitle('Show my latest sensor readings'), 'Latest sensor readings');
  assert.equal(chatTitle('Summarize my current crop.'), 'Current crop');
});

test('older conversations are read for the current account and malformed entries are discarded', async () => {
  const keys = [];
  const storage = {
    getItem: async key => {
      keys.push(key);
      return key === 'chat_history_alice' ? JSON.stringify([
        { id: '1', role: 'user', text: 'Old question' },
        { id: '2', role: 'assistant', text: 'Old reply' },
        { id: '3', role: 'system', text: 'Invalid history' },
      ]) : '[broken';
    },
  };
  const alice = await readLegacyChat(storage, 'alice');
  assert.deepEqual(alice.map(entry => entry.text), ['Old question', 'Old reply']);
  assert.deepEqual(await readLegacyChat(storage, 'bob'), []);
  assert.deepEqual(keys, ['chat_history_alice', 'chat_history_bob']);
});

// Legacy greetings and interrupted requests must not violate the server history contract.
test('request history contains complete alternating pairs with bounded text', () => {
 const history = chatRequestHistory([
  { role: 'assistant', text: 'Legacy greeting' },
  { role: 'user', text: 'First question' }, { role: 'assistant', text: 'x'.repeat(5000) },
  { role: 'user', text: 'Interrupted question' }
 ]);
 assert.equal(history.length, 2);
 assert.equal(history[0].role, 'user');
 assert.equal(history[1].role, 'model');
 assert.equal(history[1].text.length, 4000);
});

test('previous unavailable messages and their failed requests are omitted from model history', () => {
  const nutrients = { role: 'user', text: 'How should I plan nutrients?' };
  const hello = { role: 'user', text: 'hello' };
  assert.deepEqual(chatRequestHistory([
    nutrients, { id: '1-assistant', role: 'assistant', text: 'Start with the crop and growth stage.' },
    { role: 'user', text: 'generate me python code' },
    { id: '2-error', role: 'assistant', text: 'The assistant is unavailable. Please try again later.' },
    hello, { id: '3-assistant', role: 'assistant', text: 'Hello! What are you growing?' },
  ]), [nutrients, { role: 'model', text: 'Start with the crop and growth stage.' },
    hello, { role: 'model', text: 'Hello! What are you growing?' }]);
});
