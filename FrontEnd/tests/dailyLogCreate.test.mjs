import test from 'node:test';
import assert from 'node:assert/strict';
import { createDailyLogDocuments } from '../src/services/createDailyLogDocuments.ts';

test('new daily log mirrors are created atomically with an absent-document precondition', async context => {
  const fetchCall = context.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  const data = { userId: 'farmer', readings: { pH: 6.4, temperature: null }, sampleCount: 1 };
  await createDailyLogDocuments('demo-hygrow', 'mock-id-token', [
    { path: 'daily_sensor_logs/farmer_plant_2026-11-29', data, serverTimestampField: 'updatedAt' },
    { path: 'plant_daily_logs/farmer_plant_2026-11-29', data, serverTimestampField: 'updatedAt' },
  ]);
  const [url, request] = fetchCall.mock.calls[0].arguments;
  assert.equal(url, 'https://firestore.googleapis.com/v1/projects/demo-hygrow/databases/(default)/documents:commit');
  assert.equal(request.headers.Authorization, 'Bearer mock-id-token');
  const { writes } = JSON.parse(request.body);
  assert.deepEqual(writes.map(write => write.currentDocument), [{ exists: false }, { exists: false }]);
  assert.deepEqual(writes[0].update.fields.readings.mapValue.fields, { pH: { doubleValue: 6.4 }, temperature: { nullValue: null } });
});
