import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/utils/apiConfig.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replaceAll('export const', 'const');
const origin = 'https://hygrow-india.duckdns.org';

function backend(platform, { development = false, base = '', webOrigin } = {}) {
  return vm.runInNewContext(source + '\ngetBackendUrl();', {
    Platform: { OS: platform }, Constants: {}, process: { env: { EXPO_PUBLIC_BACKEND_URL: base } },
    __DEV__: development, window: webOrigin ? { location: { origin: webOrigin } } : undefined,
  });
}

test('Contact uses the same public backend as deployed account and app requests', () => {
  for (const platform of ['web', 'android', 'ios']) assert.equal(backend(platform, { base: origin }), origin);
  assert.equal(backend('ios', { base: 'http://localhost:3000' }), origin);
});

test('Contact uses the same-origin API proxy in browser development', () => {
  assert.equal(backend('web', { development: true, base: origin, webOrigin: 'http://localhost:8081' }), 'http://localhost:8081');
});
