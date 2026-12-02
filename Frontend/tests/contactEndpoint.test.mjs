import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../src/utils/apiConfig.js', import.meta.url), 'utf8');
const factory = source.slice(source.indexOf('export const getContactBackendUrl =')).replace('export const ', '') + '; getContactBackendUrl();';
test('insecure contact overrides cannot redirect native or deployed web traffic', () => {
 const origin = 'https://hygrow-india.duckdns.org';
 for (const platform of ['web', 'android', 'ios']) {
  const result = vm.runInNewContext(factory, {
   URL, __DEV__: false, Platform: { OS: platform },
   process: { env: { EXPO_PUBLIC_CONTACT_BACKEND_URL: 'http://localhost:3000/' } },
   getBackendUrl: () => origin,
  });
  assert.equal(result, origin);
 }
});

test('Postgres web development uses the same-origin API proxy', () => {
 const result = vm.runInNewContext(factory, {
  URL, __DEV__: true, Platform: { OS: 'web' },
  process: { env: { EXPO_PUBLIC_CONTACT_BACKEND_URL: 'http://localhost:3000' } },
  getBackendUrl: () => 'http://localhost:8081',
 });
 assert.equal(result, 'http://localhost:8081');
});

test('dedicated HTTPS contact endpoints work in Android and iOS releases', () => {
 for (const platform of ['android', 'ios', 'web']) {
  const result = vm.runInNewContext(factory, { URL, __DEV__: false, Platform: { OS: platform }, process: { env: { EXPO_PUBLIC_CONTACT_BACKEND_URL: 'https://contact.example.com/' } }, getBackendUrl: () => 'https://hygrow.onrender.com' });
  assert.equal(result, 'https://contact.example.com');
 }
});
