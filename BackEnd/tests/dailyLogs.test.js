import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createDailyLogsRouter } from '../routes/dailyLogs.js';
import { errorHandler } from '../utils/errors.js';
import { authenticated, request } from './helpers.js';

function setup() {
  const data = new Map(Object.entries({
    'plant_daily_logs/mine': {
      userId: 'buyer', plantId: 'lettuce', dateString: '2026-11-29',
      readings: { ec: 1.5, ph: 6, tds: null },
      periodAverages: { day: { readings: { ec: 1.5, ph: 6 } } },
      thresholdContext: { thresholds: { ec: { min: 1.2, max: 1.8 }, ph: { min: 5.8, max: 6.2 } } },
    },
    'plant_daily_logs/theirs': { userId: 'other', plantId: 'lettuce', dateString: '2026-11-29' },
    'plant_logs/photo-mine': { userId: 'buyer', plantId: 'lettuce' },
    'plant_logs/photo-other': { userId: 'other', plantId: 'lettuce' },
    'logging_history/run-mine': { triggeredBy: 'buyer', date: '2026-11-29' },
    'logging_history/run-other': { triggeredBy: 'other', date: '2026-11-29' },
  }));
  function query(name, conditions = [], count = Infinity) {
    return {
      doc: id => ({ path: `${name}/${id}`, delete: async () => data.delete(`${name}/${id}`),
        set: async val => data.set(`${name}/${id}`, structuredClone(val)) }),
      where: (field, operator, value) => {
        assert.equal(operator, '==');
        return query(name, [...conditions, [field, value]], count);
      },
      limit: limit => query(name, conditions, limit),
      get: async () => {
        const docs = [...data].filter(([path, row]) => path.startsWith(`${name}/`) && conditions.every(([field, value]) => row[field] === value))
          .slice(0, count).map(([path, row]) => ({ id: path.split('/')[1], ref: { path }, data: () => row }));
        return { docs, forEach: callback => docs.forEach(callback) };
      },
    };
  }
  const db = {
    collection: query,
    async runTransaction(callback) {
      const writes = [];
      const result = await callback({
        get: async ({ path }) => ({ exists: data.has(path), data: () => data.get(path) }),
        set: ({ path }, value, { merge = false } = {}) => writes.push(() => {
          const saved = structuredClone(value);
          data.set(path, merge ? { ...data.get(path), ...saved } : saved);
        }),
        delete: ({ path }) => writes.push(() => data.delete(path)),
      });
      for (const write of writes) write();
      return result;
    },
    batch() {
      const paths = [];
      return { delete: ({ path }) => paths.push(path), commit: async () => paths.forEach(path => data.delete(path)) };
    },
  };
  const app = express();
  app.use(authenticated, createDailyLogsRouter({ database: async () => db }));
  app.use(errorHandler);
  return { app, data };
}

test('daily log lists return only the signed-in account’s records', async () => {
  const { app, data } = setup();
  const logs = await request(app, '/plant-logs?plantId=lettuce', {}, { method: 'GET' });
  assert.equal(logs.status, 200);
  assert.deepEqual(logs.body.logs.map(({ id }) => id), ['mine']);
  assert.deepEqual(logs.body.logs[0].readings, { ph: 6, tds: null });
  assert.deepEqual(logs.body.logs[0].periodAverages.day.readings, { ph: 6 });
  assert.deepEqual(Object.keys(logs.body.logs[0].thresholdContext.thresholds), ['ph']);
  assert.equal(data.get('plant_daily_logs/mine').readings.ec, 1.5);
  const history = await request(app, '/history', {}, { method: 'GET' });
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.history.map(({ id }) => id), ['run-mine']);
});

test('daily log writes require a real channel and never make TDS from EC', async () => {
  const { app, data } = setup();
  const body = { date: '2026-11-29', plantId: 'lettuce' };
  const rejected = await request(app, '/', { ...body, readings: { ec: 1.5, tds: null } });
  assert.equal(rejected.status, 400);
  const saved = await request(app, '/', { ...body, readings: { ec: 1.5, waterLevel: 0 } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.record.readings.tds, null);
  assert.equal(saved.body.record.readings.waterLevel, 0);
  assert.equal(Object.hasOwn(saved.body.record.readings, 'ec'), false);
  assert.deepEqual(data.get('plant_logs/daily-avg-buyer_lettuce_2026-11-29').readings, saved.body.record.readings);
});

test('a daily log fills its missing device ID and preserves it in both documents', async () => {
  const { app, data } = setup();
  const body = { date: '2026-11-29', plantId: 'lettuce', readings: { ph: 6 } };
  const first = await request(app, '/', body);
  assert.equal(first.status, 200);
  const linked = await request(app, '/', { ...body, deviceId: 'original-device' });
  assert.equal(linked.status, 200);
  assert.equal(linked.body.record.deviceId, 'original-device');
  const updated = await request(app, '/', { ...body, readings: { ph: 6.2 }, deviceId: 'current-device' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.record.deviceId, 'original-device');
  for (const path of [`daily_sensor_logs/${first.body.id}`, `plant_logs/daily-avg-${first.body.id}`]) {
    assert.equal(data.get(path).deviceId, 'original-device');
    assert.equal(data.get(path).readings.ph, 6.2);
  }
});

test('daily log deletion only changes documents owned by the signed-in account', async () => {
  const { app, data } = setup();
  const deleted = await request(app, '/log/mine', {}, { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  assert.equal(data.has('plant_daily_logs/mine'), false);
  const all = await request(app, '/plant/lettuce', {}, { method: 'DELETE' });
  assert.equal(all.status, 200);
  assert.equal(all.body.deletedCount, 1);
  assert.equal(data.has('plant_daily_logs/theirs'), true);
  assert.equal(data.has('plant_logs/photo-other'), true);
});
