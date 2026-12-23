import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createStore } from 'zustand/vanilla';

const source = readFileSync(new URL('../src/store/deviceDirectory.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const board = { deviceId: 'board', ownershipEpoch: 2 };
const other = { deviceId: 'other', ownershipEpoch: 7 };

function fixture(os = 'android') {
  const calls = [];
  const cache = new Map();
  const api = { uid: 'grower', async fetchOwnedDevices() { throw new Error('offline'); } };
  const transport = { async storeDeviceKey(...args) { calls.push(args); } };
  const modules = {
    'react-native': { Platform: { OS: os } },
    zustand: { create: createStore },
    '../services/coolifyAccount': { getCoolifySessionUid: () => api.uid },
    '../services/ownedDevices': api,
    '../services/deviceTransport': transport,
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      async setItem(key, value) { cache.set(key, JSON.parse(value)); },
      async removeItem(key) { cache.delete(key); },
    } },
  };
  const exports = {};
  runInNewContext(outputText, { exports, require: name => modules[name], Error });
  const directory = exports.useDeviceDirectory;
  directory.setState({ uid: api.uid, devices: [board, other], activeDeviceId: board.deviceId });
  return { ...exports, directory, api, transport, calls, cache };
}

test('a late list cannot restore access after removal, even if the fresh list fails', async () => {
  const { directory, api, refreshOwnedDevices, forgetReleasedDevice, calls, cache } = fixture();
  const previous = Promise.withResolvers();
  const offline = api.fetchOwnedDevices;
  api.fetchOwnedDevices = () => previous.promise;
  const pending = refreshOwnedDevices();
  api.fetchOwnedDevices = offline;
  await forgetReleasedDevice('grower', board);
  assert.equal(directory.getState().error, 'offline');
  previous.resolve({ devices: [{ ...board, lanKey: 'stale' }] });
  await pending;
  assert.equal(directory.getState().activeDeviceId, other.deviceId);
  assert.deepEqual(cache.get('hygrow-owned-devices:grower'), { devices: [other], activeDeviceId: other.deviceId });
  assert.deepEqual(calls, [['grower', board.deviceId, board.ownershipEpoch, null]]);
});

test('a key already being written is cleared last and removing the final board clears selection', async () => {
  const { directory, api, transport, refreshOwnedDevices, forgetReleasedDevice, calls, cache } = fixture();
  const writing = Promise.withResolvers();
  const started = Promise.withResolvers();
  directory.setState({ devices: [board] });
  api.fetchOwnedDevices = async () => ({ devices: [{ ...board, lanKey: 'stale' }] });
  transport.storeDeviceKey = async (...args) => {
    if (args[3]) { started.resolve(); await writing.promise; }
    calls.push(args);
  };
  const pending = refreshOwnedDevices();
  await started.promise;
  api.fetchOwnedDevices = async () => ({ devices: [] });
  const removal = forgetReleasedDevice('grower', board);
  assert.equal(directory.getState().activeDeviceId, null);
  writing.resolve();
  await Promise.all([pending, removal]);
  assert.deepEqual(calls.map(call => call[3]), ['stale', null]);
  assert.deepEqual(cache.get('hygrow-owned-devices:grower'), { devices: [], activeDeviceId: null });
});

test('a stale release preserves a later pairing of the same board', async () => {
  const { directory, forgetReleasedDevice, calls } = fixture();
  const newer = { ...board, ownershipEpoch: 3 };
  directory.setState({ devices: [newer, other] });
  await forgetReleasedDevice('grower', board);
  assert.equal(directory.getState().devices[0], newer);
  assert.equal(directory.getState().activeDeviceId, newer.deviceId);
  assert.deepEqual(calls, [['grower', board.deviceId, board.ownershipEpoch, null]]);
});

test('switching accounts during removal leaves the new directory and web key ring alone', async () => {
  for (const os of ['web', 'android']) {
    const { directory, api, forgetReleasedDevice, calls, cache } = fixture(os);
    cache.set('hygrow-owned-devices:grower', { devices: [board] });
    api.uid = 'second';
    directory.setState({ uid: api.uid });
    const before = directory.getState();
    await forgetReleasedDevice('grower', board);
    assert.equal(directory.getState(), before);
    assert.equal(cache.has('hygrow-owned-devices:grower'), false);
    assert.deepEqual(calls, os === 'web' ? [] : [['grower', board.deviceId, board.ownershipEpoch, null]]);
  }
});
