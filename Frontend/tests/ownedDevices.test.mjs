import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/services/ownedDevices.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function service(statuses) {
  const calls = [];
  const refreshes = [];
  const exports = {};
  const modules = {
    './coolifyAccount': { getCoolifySessionUid: () => 'synthetic-user', getCoolifyToken: () => 'test-session' },
    './coolifyAccountPlatform': {
      coolifyAccountUrl: path => path,
      fetchCoolifyAccount: async (url, options) => {
        calls.push({ url, ...options });
        const status = statuses.shift();
        return {
          status, ok: status === 200,
          json: async () => status === 200 ? { devices: [] } : { message: 'Invalid or expired authentication token.' },
        };
      },
    },
  };
  vm.runInNewContext(outputText, {
    exports, require: name => modules[name], __DEV__: false, AbortController, setTimeout, clearTimeout,
  });
  return { ...exports, calls, refreshes };
}

test('a successful device list uses the current account token', async () => {
  const client = service([200]);
  assert.deepEqual(await client.fetchOwnedDevices(), { devices: [] });
  assert.deepEqual(client.calls.map(call => call.headers.Authorization), ['Bearer test-session']);
});

test('leave and remove owner bind the selected pairing epoch to the DELETE request', async () => {
  const client = service([200, 200]);
  await client.releaseOwnedDevice('board', 7);
  await client.removeDeviceOwner('other', 'partner', 4);
  assert.deepEqual(client.calls.map(({ method, url }) => [method, url]), [
    ['DELETE', '/api/device-setup/devices/board?ownershipEpoch=7'],
    ['DELETE', '/api/device-setup/devices/other/owners/partner?ownershipEpoch=4'],
  ]);
});

test('the scoped device list uses the app API and keeps the admin token separate from the selected account', async () => {
  const client = service([200]);
  await client.fetchOwnedDevices({ actorId: 'synthetic-user', account: { id: 'selected-farmer' } });
  assert.equal(client.calls[0].url, '/api/device-setup/devices');
  assert.equal(client.calls[0].headers.Authorization, 'Bearer test-session');
  assert.equal(client.calls[0].headers['X-HyGrow-Account'], 'selected-farmer');
});

test('a rejected device read is explicit and rejected mutations are not replayed', async () => {
  const read = service([401, 401]);
  await assert.rejects(read.fetchOwnedDevices(), { status: 401, message: /could not verify your sign-in/ });
  assert.equal(read.calls.length, 1);

  const mutate = service([401]);
  await assert.rejects(mutate.renameOwnedDevice('board', 'North bed'), { status: 401 });
  assert.equal(mutate.calls.length, 1);
});
