import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/services/coolifyMarketplace.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function setup(age = 0, response = { json: async () => 'initial', ok: true }) {
  const window = { __hgCatalog: { request: Promise.resolve(response), started: Date.now() - age } };
  const exports = {};
  const require = name => name === './coolifyAccount' ? { getCoolifyToken: () => 'test-session' } : {
    coolifyAccountUrl: path => path,
    fetchCoolifyAccount: async () => ({ json: async () => 'network', ok: true }),
  };
  runInNewContext(outputText, { exports, require, window, AbortController, setTimeout, clearTimeout });
  return exports.requestCoolifyMarketplace;
}

test('the first public shop request consumes the preload once and refreshes get fresh stock', async () => {
  const request = setup();
  assert.equal(await request('/orders', { authenticated: true }), 'network');
  assert.equal(await request('/listings', { authenticated: true }), 'network');
  assert.equal(await request('/listings/other-product'), 'network');
  assert.equal(await request('/listings'), 'initial');
  assert.equal(await request('/listings'), 'network');
});

test('expired or interrupted preloads fall back to the public API and cancellation is respected', async () => {
  assert.equal(await setup(6500)('/listings'), 'network');
  assert.equal(await setup(0, null)('/listings'), 'network');
  await assert.rejects(setup()('/listings', { signal: AbortSignal.abort() }), /cancelled/);
});
