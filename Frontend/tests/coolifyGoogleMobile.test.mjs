import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const code = await Promise.all(['.native', ''].map(async suffix => {
  const source = await readFile(new URL(`../src/services/coolifyGoogleMobile${suffix}.ts`, import.meta.url), 'utf8');
  return ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
}));

const origin = 'https://hygrow.example.test';
const redirect = 'hygrow-auth://google-mobile';
const codeValue = 'Z'.repeat(43);

function fixture({ platform = 'ios', open, web = false } = {}) {
  let salt = 0;
  const launches = [];
  const exports = {};
  const imports = {
    'react-native': { Platform: { OS: platform } },
    'expo-crypto': {
      getRandomBytesAsync: async size => new Uint8Array(size).fill(++salt),
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { BASE64: 'base64' },
      digestStringAsync: async (algorithm, text, format) => {
        assert.equal(algorithm, 'SHA-256');
        assert.equal(format.encoding, 'base64');
        return createHash('sha256').update(text).digest('base64');
      },
    },
    'expo-web-browser': {
      async openAuthSessionAsync(url, callback) {
        const launch = { url: new URL(url), callback };
        launches.push(launch);
        return open ? open(launch) : { type: 'success', url: `${callback}?code=${codeValue}&state=${launch.url.searchParams.get('state')}` };
      },
    },
    './coolifyAccountPlatform': { coolifyAccountUrl: path => `${origin}${path}` },
  };
  vm.runInNewContext(code[web ? 1 : 0], { exports, require: name => imports[name], URL, btoa });
  return { api: exports, launches };
}

test('iOS and Android start HTTPS with PKCE and release only a matched callback code and verifier', async () => {
  for (const platform of ['ios', 'android']) {
    const { api, launches } = fixture({ platform });
    assert.equal(api.coolifyGoogleMobileAvailable, true);
    const result = await api.openCoolifyGoogleMobile('farmer');
    const { url, callback } = launches[0];
    assert.equal(callback, redirect);
    assert.equal(`${url.origin}${url.pathname}`, `${origin}/google-mobile`);
    assert.equal(url.searchParams.get('role'), 'farmer');
    assert.match(url.searchParams.get('state'), /^[A-Za-z0-9_-]{43}$/);
    assert.equal(url.searchParams.get('challenge'), createHash('sha256').update(result.verifier).digest('base64url'));
    assert.deepEqual([...url.searchParams.keys()].sort(), ['challenge', 'role', 'state']);
    assert.equal(result.code, codeValue);
  }
});

test('cancel is harmless and normal sign-in omits the signup role', async () => {
  const { api, launches } = fixture({ open: () => ({ type: 'cancel' }) });
  assert.equal(await api.openCoolifyGoogleMobile(), null);
  assert.equal(launches[0].url.searchParams.has('role'), false);
  assert.equal(await api.openCoolifyGoogleMobile('customer'), null);
  assert.notEqual(launches[0].url.searchParams.get('state'), launches[1].url.searchParams.get('state'));
});

test('password verification sends only the purpose and PKCE metadata to the browser on both native platforms', async () => {
  for (const platform of ['ios', 'android']) {
    const { api, launches } = fixture({ platform });
    await assert.rejects(api.openCoolifyGoogleMobile('farmer', 'password'), /invalid/);
    const proof = await api.openCoolifyGoogleMobile(undefined, 'password');
    assert.equal(launches.length, 1);
    assert.deepEqual([...launches[0].url.searchParams.keys()].sort(), ['challenge', 'purpose', 'state']);
    assert.equal(launches[0].url.searchParams.get('purpose'), 'password');
    assert.ok(!launches[0].url.href.includes(proof.verifier));
  }
});

test('native browser callbacks leave the current route in place', async () => {
  const file = await readFile(new URL('../app/+native-intent.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(file, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports });
  assert.equal(exports.redirectSystemPath({ path: `${redirect}?code=${codeValue}` }), null);
  assert.equal(exports.redirectSystemPath({ path: redirect }), null);
  assert.equal(exports.redirectSystemPath({ path: 'farmhelp://settings?section=security' }), 'farmhelp://settings?section=security');
});

test('callbacks with lookalike URLs, wrong state or duplicate codes cannot redeem', async () => {
  for (const callback of [
    state => `${redirect}-invalid?code=${codeValue}&state=${state}`,
    state => `${redirect}/other?code=${codeValue}&state=${state}`,
    state => `${redirect}?code=${codeValue}&code=${codeValue}&state=${state}`,
    state => `${redirect}?code=${codeValue}&state=${state}&state=${state}`,
    () => `${redirect}?code=${codeValue}&state=wrong`,
    state => `${redirect}?code=${codeValue}&state=${state}#fragment`,
  ]) {
    const { api } = fixture({ open: ({ url }) => ({ type: 'success', url: callback(url.searchParams.get('state')) }) });
    await assert.rejects(api.openCoolifyGoogleMobile(), /Google sign-in/);
  }
});

test('only one browser session opens, and the web guard does not open it', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const { api, launches } = fixture({ open: () => pending });
  const first = api.openCoolifyGoogleMobile();
  await assert.rejects(api.openCoolifyGoogleMobile(), /already open/);
  finish({ type: 'dismiss' });
  assert.equal(await first, null);
  assert.equal(launches.length, 1);

  const web = fixture({ web: true });
  assert.equal(web.api.coolifyGoogleMobileAvailable, false);
  await assert.rejects(web.api.openCoolifyGoogleMobile(), /unavailable/i);
  assert.equal(web.launches.length, 0);
});
