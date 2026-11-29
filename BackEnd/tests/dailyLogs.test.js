import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createDailyLogsRouter } from '../routes/dailyLogs.js';
import { errorHandler } from '../utils/errors.js';
import { authenticated, request } from './helpers.js';

function setup() {
  const data = new Map(Object.entries({
    'plant_daily_logs/mine': { userId: 'buyer', plantId: 'lettuce', dateString: '2026-11-29' },
    'plant_daily_logs/theirs': { userId: 'other', plantId: 'lettuce', dateString: '2026-11-29' },
    'plant_logs/photo-mine': { userId: 'buyer', plantId: 'lettuce' },
    'plant_logs/photo-other': { userId: 'other', plantId: 'lettuce' },
    'logging_history/run-mine': { triggeredBy: 'buyer', date: '2026-11-29' },
    'logging_history/run-other': { triggeredBy: 'other', date: '2026-11-29' },
  }));
  function query(name, conditions = [], count = Infinity) {
    return {
      doc: id => ({ path: `${name}/${id}`, delete: async () => data.delete(`${name}/${id}`) }),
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
    runTransaction: callback => callback({
      get: async ({ path }) => ({ exists: data.has(path), data: () => data.get(path) }),
      delete: ({ path }) => data.delete(path),
    }),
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
  const { app } = setup();
  const logs = await request(app, '/plant-logs?plantId=lettuce', {}, { method: 'GET' });
  assert.equal(logs.status, 200);
  assert.deepEqual(logs.body.logs.map(({ id }) => id), ['mine']);
  const history = await request(app, '/history', {}, { method: 'GET' });
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.history.map(({ id }) => id), ['run-mine']);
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
