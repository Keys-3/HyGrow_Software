import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { createStore } from 'zustand/vanilla';

const source = readFileSync(new URL('../src/store/bluetoothMode.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const peripheral = { id: 'radio-1', name: 'HyGrow-3141' };
const board = { deviceId: 'fixture-board', ownershipEpoch: 4 };
const sample = (number, extra = {}) => ({
  state: 'verified', age: 45, measured: true, sample: number, v: [24, 60, 21, 800, 1200, 6, 80, 1.1], ...extra,
});

function fixture() {
  const account = createStore(() => ({ user: { id: 'grower', role: 'farmer' } }));
  const directory = createStore(() => ({ uid: 'grower', devices: [board], activeDeviceId: board.deviceId }));
  const session = { async status() { return sample(1); }, async stop() { calls.push('stop'); } };
  const listeners = new Set();
  const app = {
    currentState: 'active', listeners,
    addEventListener(event, listener) {
      assert.equal(event, 'change');
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
    async move(state) {
      this.currentState = state;
      for (const listener of listeners) listener(state);
      await new Promise(resolve => setImmediate(resolve));
    },
  };
  const calls = [];
  const transport = {
    isDeviceTransportAvailable: () => true,
    cancelPairing() { calls.push('cancel'); },
    async listPairingDevices() { calls.push('scan'); return [peripheral]; },
    async readPairingInfo(id) { assert.equal(id, peripheral.id); return { ...board, bleSession: 1 }; },
    supportsPairingSession: info => info.bleSession === 1,
    async loadDeviceKey(...args) {
      assert.deepEqual(args, ['grower', board.deviceId, board.ownershipEpoch]);
      return 'ab'.repeat(32);
    },
    async openPairingSession(id, info, key, password, sealed) {
      assert.equal(id, peripheral.id);
      assert.equal(info.deviceId, board.deviceId);
      assert.equal(key, 'ab'.repeat(32));
      assert.equal(password, 'fixture input');
      assert.equal(sealed, undefined);
      calls.push('verify');
      return session;
    },
  };
  const modules = {
    'react-native': { AppState: app },
    zustand: { create: createStore },
    './useAppStore': { __esModule: true, default: account },
    './deviceDirectory': { useDeviceDirectory: directory, refreshOwnedDevices: async () => { calls.push('refresh'); } },
    '../services/deviceTransport': transport,
    '../services/authHeaders': { captureAuthSession: uid => () => uid === 'grower' },
  };
  const exports = {};
  let time = 100_000;
  const timers = new Map();
  runInNewContext(outputText, {
    exports, require: name => modules[name], AbortController, Error, Date: { now: () => time },
    setTimeout(fn, ms) { timers.set(fn, time + ms); return fn; },
    clearTimeout: fn => timers.delete(fn),
  });
  return {
    ...exports, account, directory, calls, transport, session, timers, app,
    state: exports.useBluetoothMode.getState,
    async tick(ms = 3000) {
      time += ms;
      for (const [fn, due] of timers) if (due <= time) { timers.delete(fn); fn(); }
      await new Promise(resolve => setImmediate(resolve));
    },
    async connect() {
      await exports.startBluetoothScan();
      await exports.connectBluetooth(peripheral.id, 'fixture input');
    },
  };
}

test('the chooser runs in the click, and a discovered native board can be selected before scanning ends', async () => {
  const h = fixture();
  h.transport.listPairingDevices = (signal, discover) => new Promise((_, reject) => {
    discover(peripheral);
    discover(peripheral);
    signal.addEventListener('abort', () => reject(new Error('Cancelled')));
  });
  const scan = h.startBluetoothScan();
  assert.equal(h.state().phase, 'scanning');
  assert.equal(h.state().devices.length, 1);
  await h.connectBluetooth('other-radio', 'fixture input');
  assert.equal(h.state().phase, 'scanning');
  await h.connectBluetooth(peripheral.id, 'fixture input');
  await scan;
  assert.equal(h.state().phase, 'connected');
  assert.equal(h.state().deviceId, board.deviceId);
  assert.equal(h.state().ownershipEpoch, board.ownershipEpoch);
  assert.equal(h.state().startedAt, 100_000);
  assert.doesNotMatch(JSON.stringify(h.state()), /fixture input|ababababab/);
  await h.stopBluetooth();
  assert.deepEqual(h.calls, ['verify', 'stop', 'cancel']);
  assert.equal(h.state().phase, 'idle');
  assert.equal(h.timers.size, 0);
});

test('chooser and permissions survive inactivity, polling pauses in background and resumes only once', async () => {
  const h = fixture();
  let reads = 0;
  h.session.status = async () => sample(++reads);
  await h.app.move('inactive');
  await h.connect();
  assert.equal(h.state().phase, 'connecting');
  assert.equal(reads, 0);
  await h.app.move('active');
  assert.equal(h.state().phase, 'connected');
  assert.equal(reads, 1);
  await h.app.move('background');
  await h.tick(30_000);
  assert.equal(reads, 1);
  await h.app.move('active');
  await h.app.move('active');
  assert.equal(reads, 2);
  await h.tick();
  assert.equal(reads, 3);
  await h.stopBluetooth();
  assert.equal(h.app.listeners.size, 0);
  assert.equal(h.timers.size, 0);
});

test('a hung status or stop clears the stale session within 15 seconds and late replies stay ignored', async () => {
  for (const operation of ['status', 'stop']) {
    const h = fixture();
    await h.connect();
    const late = Promise.withResolvers();
    h.session[operation] = () => late.promise;
    const stopping = operation === 'stop' ? h.stopBluetooth() : await h.tick();
    await h.tick(15_000);
    await stopping;
    assert.equal(h.state().phase, 'error');
    assert.equal(h.state().status, null);
    assert.equal(h.state().frames.length, 0);
    assert.equal(h.app.listeners.size, 0);
    assert.equal(h.timers.size, 0);
    late.resolve(sample(2));
    await h.tick();
    assert.equal(h.state().phase, 'error');
    assert.equal(h.timers.size, 0);
  }
});

test('only recent, unique, measured samples enter history and a new Wi-Fi connection ends Bluetooth', async () => {
  const h = fixture();
  let next = sample(1, { wifi: true });
  h.session.status = async () => next;
  await h.connect();
  await h.tick();
  assert.equal(h.state().startedAt, 100_000);
  assert.equal(h.state().receivedAt, 103_000);
  assert.equal(h.state().frames.length, 1);
  assert.equal(h.state().frames[0].receivedAt, 100_000);
  for (next of [sample(0), sample(2, { age: null }), sample(2, { measured: false }), sample(2, { measured: undefined })]) await h.tick();
  assert.equal(h.state().frames.length, 1);
  for (let i = 2; i <= 54; i++) {
    next = sample(i, { wifi: false });
    await h.tick();
  }
  assert.equal(h.state().frames.length, 50);
  assert.equal(h.state().frames[0].status.sample, 5);
  next = sample(55, { wifi: true });
  await h.tick();
  assert.equal(h.state().phase, 'idle');
  assert.equal(h.state().frames.length, 0);
  assert.equal(h.state().startedAt, 0);
  assert.equal(h.state().status, null);
  assert.deepEqual(h.calls, ['scan', 'verify', 'stop', 'cancel']);
});

test('wrong board, different ownership and legacy firmware fail before transmitting the password', async () => {
  for (const info of [{ ...board, deviceId: 'other' }, { ...board, ownershipEpoch: 5 }, board]) {
    const h = fixture();
    h.transport.readPairingInfo = async () => info;
    await h.connect();
    assert.equal(h.state().phase, 'error');
    assert.deepEqual(h.calls, ['scan', 'cancel']);
  }
  const h = fixture();
  h.transport.listPairingDevices = async () => [];
  await h.startBluetoothScan();
  assert.match(h.state().error, /BOOT/);
});

test('a missing owner key refreshes only the active account and never starts a new claim', async () => {
  const h = fixture();
  h.transport.loadDeviceKey = async () => null;
  await h.connect();
  assert.match(h.state().error, /internet/);
  assert.deepEqual(h.calls, ['scan', 'refresh', 'cancel']);
});

test('a rejected password leaves only the scoped error and a subsequent scan can retry', async () => {
  const h = fixture();
  const open = h.transport.openPairingSession;
  h.transport.openPairingSession = async () => { throw Object.assign(new Error('fixture input'), { code: 'admin_password' }); };
  await h.connect();
  assert.equal(h.state().phase, 'error');
  assert.equal(h.state().uid, 'grower');
  assert.equal(h.state().deviceId, board.deviceId);
  assert.equal(h.state().ownershipEpoch, board.ownershipEpoch);
  assert.match(h.state().error, /Incorrect device access password/);
  assert.doesNotMatch(JSON.stringify(h.state()), /fixture input|radio-1|ababababab/);
  h.transport.openPairingSession = open;
  await h.connect();
  assert.equal(h.state().phase, 'connected');
  assert.equal(h.state().error, '');
  h.disconnectBluetooth();
});

test('pending scan and authentication results cannot replace a new connection after a handoff', async () => {
  for (const operation of ['listPairingDevices', 'openPairingSession']) {
    const h = fixture();
    const original = h.transport[operation];
    const late = Promise.withResolvers();
    const started = Promise.withResolvers();
    h.transport[operation] = () => { started.resolve(); return late.promise; };
    const pending = operation === 'listPairingDevices' ? h.startBluetoothScan() : h.connect();
    await started.promise;
    h.disconnectBluetooth();
    h.transport[operation] = original;
    await h.connect();
    late.resolve(operation === 'listPairingDevices' ? [] : h.session);
    await pending;
    assert.equal(h.state().phase, 'connected');
    assert.equal(h.timers.size, 1);
    assert.equal(h.calls.filter(name => name === 'cancel').length, 1);
    h.disconnectBluetooth();
  }
});

test('account, board and ownership changes invalidate late results without interrupting the next setup', async () => {
  for (const change of [
    h => h.account.setState({ user: null }),
    h => h.directory.setState({ uid: 'other' }),
    h => h.directory.setState({ activeDeviceId: 'other' }),
    h => h.directory.setState({ devices: [{ ...board, ownershipEpoch: 5 }] }),
  ]) {
    const h = fixture();
    await h.connect();
    const late = Promise.withResolvers();
    h.session.status = () => late.promise;
    await h.tick();
    change(h);
    assert.equal(h.state().phase, 'idle');
    assert.equal(h.state().frames.length, 0);
    late.resolve(sample(2));
    await h.tick();
    assert.equal(h.state().status, null);
    assert.equal(h.timers.size, 0);
    assert.deepEqual(h.calls, ['scan', 'verify', 'cancel']);
  }
});

test('a delayed stop cannot release another BLE connection or change its state', async () => {
  const h = fixture();
  await h.connect();
  const late = Promise.withResolvers();
  h.session.stop = () => late.promise;
  const stopping = h.stopBluetooth();
  assert.equal(h.state().phase, 'stopping');
  h.disconnectBluetooth();
  await h.connect();
  late.reject(new Error('Old response'));
  await stopping;
  assert.equal(h.state().phase, 'connected');
  assert.deepEqual(h.calls, ['scan', 'verify', 'cancel', 'scan', 'verify']);
  h.disconnectBluetooth();
});

test('paired, lost and failed-stop paths clear the last reading and stop polling', async () => {
  for (const outcome of ['paired', 'lost', 'failed-stop']) {
    const h = fixture();
    await h.connect();
    if (outcome === 'failed-stop') {
      h.session.stop = async () => { throw new Error('timeout'); };
      await h.stopBluetooth();
      assert.match(h.state().error, /did not confirm/);
    } else {
      h.session.status = async () => {
        if (outcome === 'lost') throw new Error('disconnected');
        return { state: 'paired', age: null, v: [] };
      };
      await h.tick();
    }
    assert.equal(h.state().phase, outcome === 'paired' ? 'idle' : 'error');
    assert.equal(h.state().status, null);
    assert.equal(h.timers.size, 0);
  }
});
