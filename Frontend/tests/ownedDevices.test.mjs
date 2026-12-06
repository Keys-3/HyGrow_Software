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
    '../utils/apiConfig': { getBackendUrl: () => 'https://devices.example.test' },
    '../utils/securityPolicy': { requireBackendUrl: url => url },
    './coolifyAccount': { getCoolifySessionUid: () => 'synthetic-user', getCoolifyToken: () => 'test-session' },
  };
  vm.runInNewContext(outputText, {
    exports, require: name => modules[name], __DEV__: false, AbortController, setTimeout, clearTimeout,
    fetch: async (_url, options) => {
      calls.push(options);
      const status = statuses.shift();
      return {
        status, ok: status === 200,
        json: async () => status === 200 ? { devices: [] } : { message: 'Invalid or expired authentication token.' },
      };
    },
  });
  return { ...exports, calls, refreshes };
}

test('a successful device list uses the current account token', async () => {
  const client = service([200]);
  assert.deepEqual(await client.fetchOwnedDevices(), { devices: [] });
  assert.deepEqual(client.calls.map(call => call.headers.Authorization), ['Bearer test-session']);
});

test('a rejected device read is explicit and rejected mutations are not replayed', async () => {
  const read = service([401, 401]);
  await assert.rejects(read.fetchOwnedDevices(), { status: 401, message: /could not verify your sign-in/ });
  assert.equal(read.calls.length, 1);

  const mutate = service([401]);
  await assert.rejects(mutate.renameOwnedDevice('board', 'North bed'), { status: 401 });
  assert.equal(mutate.calls.length, 1);
});
