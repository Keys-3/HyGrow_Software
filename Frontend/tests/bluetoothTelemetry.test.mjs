import test from 'node:test';
import assert from 'node:assert/strict';
import { bluetoothDashboard } from '../src/utils/bluetoothTelemetry.ts';
import { alertEligible, freshness } from '../src/utils/telemetry.ts';

const board = { deviceId: 'selected', hardwareId: 'fixture-hardware', ownershipEpoch: 4, name: 'Garden' };
const status = {
  state: 'verified', age: 800, v: [20, 54, 18, 322, 0, 6.7, null, 1.05],
  measured: true, wifi: false, sample: 41, interval: 2000,
};
const link = {
  phase: 'connected', uid: 'member', deviceId: board.deviceId, ownershipEpoch: 4,
  status, startedAt: 10000, receivedAt: 20000,
  frames: [{ status: { ...status, sample: 40 }, receivedAt: 18000 }, { status, receivedAt: 20000 }],
};

test('Bluetooth dashboard keeps physical units, missing values, sample age and trends separate from the network', () => {
  const view = bluetoothDashboard(link, 'member', board, 21000);
  assert.equal(view.source, 'bluetooth');
  const { current } = view;
  assert.deepEqual([current.temperature, current.humidity, current.waterTemp, current.tds, current.lightIntensity,
    current.ph, current.waterLevel, current.vpd], status.v);
  assert.equal(current.uploadedAt, null);
  assert.equal(freshness(current, 21000).sampleAgeMs, 1800);
  assert.equal(view.stale, false);
  assert.deepEqual(view.history.map(point => point.sampleSequence), [40, 41]);
  assert.equal(alertEligible(current, 'waterLevel', 21000), false);
  assert.equal(alertEligible(current, 'lightIntensity', 21000), true);
  assert.equal(bluetoothDashboard(link, 'member', board, 31000).stale, true);
});

test('Bluetooth stops contributing when the selected account, board, ownership, link or freshness changes', () => {
  for (const patch of [{ uid: 'another' }, { deviceId: 'other' }, { ownershipEpoch: 5 }, { phase: 'stopping' },
    { phase: 'error' }, { status: null }, { receivedAt: 4000 }]) {
    assert.equal(bluetoothDashboard({ ...link, ...patch }, 'member', board, 21000), null);
  }
  assert.equal(bluetoothDashboard(link, 'member', undefined, 21000), null);
});

test('earlier board previews never produce alerts or trend samples, and an empty first sample has no numeric readings', () => {
  const legacy = { age: 500, v: status.v, state: 'verified' };
  const preview = bluetoothDashboard({ ...link, status: legacy, frames: [{ status: legacy, receivedAt: 20000 }] }, 'member', board, 21000);
  assert.equal(preview.current.bluetoothPreview, true);
  assert.equal(alertEligible(preview.current, 'temperature', 21000), false);
  assert.deepEqual(preview.history, []);
  const waiting = bluetoothDashboard({ ...link, status: { ...status, age: null, sample: 0 } }, 'member', board, 21000);
  assert.equal(waiting.current.temperature, null);
  assert.equal(waiting.stale, true);
});
