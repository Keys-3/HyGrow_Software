import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/services/diseaseApi.js', import.meta.url), 'utf8');
const standalone = source.replace(/^import .* from ['"].*['"];?$/gm, '');
const fixture = `
  let handler;
  export function handleRequest(callback) { handler = callback; }
  const fetchWithAuth = (...args) => handler(...args);
  const Platform = { OS: 'web' };
`;
const { uploadDiseaseImage, handleRequest } = await import(`data:text/javascript;base64,${Buffer.from(fixture + standalone).toString('base64')}`);
const image = { base64: 'Zml4dHVyZQ==', fileName: 'healthy_leaf.jpg', mimeType: 'image/jpeg' };

test('an unavailable model returns no diagnosis and uses only the configured backend', async () => {
  const targets = [];
  handleRequest(async url => {
    targets.push(url);
    return { ok: false, status: 503 };
  });
  const response = await uploadDiseaseImage(image);
  assert.equal(response.success, false);
  assert.equal(response.result, undefined);
  assert.deepEqual(targets, ['/api/disease-detect']);
});

test('a successful image diagnosis comes from the configured model', async () => {
  const result = { disease: 'Leaf spot', confidence: 0.64 };
  handleRequest(async (_url, options) => {
    assert.equal(JSON.parse(options.body).imageBase64, image.base64);
    return { ok: true, json: async () => ({ success: true, result }) };
  });
  assert.deepEqual(await uploadDiseaseImage(image), { success: true, result });
});

test('a missing image does not start an inference request', async () => {
  let requested = false;
  handleRequest(async () => { requested = true; });
  assert.equal((await uploadDiseaseImage(null)).success, false);
  assert.equal(requested, false);
});

test('a photo selected by the previous session never starts a new inference request', async () => {
  let requested = false;
  handleRequest(async () => { requested = true; });
  assert.match((await uploadDiseaseImage(image, () => false)).message, /session changed/);
  assert.equal(requested, false);
});
