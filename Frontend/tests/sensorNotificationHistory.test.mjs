import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import * as episodes from '../src/utils/sensorNotificationEpisodes.ts';

const source = readFileSync(new URL('../src/services/sensorNotificationHistory.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

const warning = { sensorKey: 'waterLevel', sensorLabel: 'Reservoir Level', type: 'warning', value: 22,
  threshold: 25, unit: '%', setName: 'North bench' };
const critical = { ...warning, type: 'critical', value: 12 };

function harness() {
  const storage = new Map();
  const notified = [];
  let available = true;
  function launch() {
    const module = { exports: {} };
    const modules = {
      '@react-native-async-storage/async-storage': { __esModule: true, default: {
        getItem: async key => storage.get(key),
        setItem: async (key, value) => storage.set(key, value),
        removeItem: async key => storage.delete(key),
      } },
      '../utils/sensorNotificationEpisodes': episodes,
      './notificationService': { notificationService: {
        async sendLocalNotification(title, body, _data, canSend) {
          if (!available || !canSend()) return false;
          notified.push({ title, body });
          return true;
        },
      } },
    };
    runInNewContext(outputText, { exports: module.exports, require: name => modules[name] });
    return (alerts = [warning], { measured = ['waterLevel'], uid = 'account', device = 'device', crop = 'cycle',
      enabled = true, current = true } = {}) =>
      module.exports.syncSensorNotifications(uid, device, crop, alerts, measured, () => enabled, () => current);
  }
  return { launch, notified, setAvailable: next => { available = next; } };
}

test('continuing alert is sent once across concurrent samples, missing telemetry and app launches', async () => {
  const { launch, notified } = harness();
  let observe = launch();
  await Promise.all([observe(), observe([{ ...warning, value: 20 }])]);
  await observe([], { measured: [] });
  observe = launch();
  await observe([{ ...warning, threshold: 26 }]);
  assert.deepEqual(notified, [{ title: 'Low water level', body: '22% · Min 25%\nNorth bench' }]);
});

test('an ongoing alert can escalate once and measured recovery permits a fresh warning', async () => {
  const { launch, notified } = harness();
  const observe = launch();
  await observe();
  await observe([critical]);
  await observe([warning]);
  await observe([critical]);
  assert.equal(notified.length, 2);
  assert.deepEqual(notified[1], { title: 'Critical · Low water level', body: '12% · Min 25%\nNorth bench' });
  await observe([]);
  await launch()();
  assert.deepEqual(notified[2], notified[0]);
  assert.equal(notified.length, 3);
});

test('retry unsent alerts after opt-in or OS permission and keep device and account history separate', async () => {
  const { launch, notified, setAvailable } = harness();
  const observe = launch();
  await observe([warning], { enabled: false });
  await observe([warning], { current: false });
  setAvailable(false);
  await observe();
  assert.equal(notified.length, 0);
  setAvailable(true);
  await observe();
  await observe([warning], { uid: 'other' });
  await observe([warning], { device: 'other' });
  await observe([warning], { crop: 'other' });
  assert.equal(notified.length, 4);
});
