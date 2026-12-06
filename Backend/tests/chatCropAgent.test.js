import assert from 'node:assert/strict';
import test from 'node:test';
import { createChatActions } from '../services/chatActions.js';
import { createChatGrounding, groundedReply } from '../services/chatGrounding.js';
import { createCropSeasonAdvice } from '../services/cropSeasonAdvice.js';
import { deviceTargetsAt, rangeSeverity } from '../utils/cropTargets.js';

test('scheduled measured ranges distinguish optimal, warning, and critical for the sample period', () => {
  const device = { timeZone: 'Asia/Kolkata', activeTargets: {
    temperature: { min: 22, max: 26, warningMin: 18, warningMax: 29 },
    waterLevel: { min: 40, max: 100, warningMin: 20, warningMax: 100 },
  }, activeNightTargets: { temperature: { min: 16, max: 20, warningMin: 12, warningMax: 24 } } };
  const day = deviceTargetsAt(device, Date.parse('2026-12-06T06:15Z'));
  const night = deviceTargetsAt(device, Date.parse('2026-12-06T15:15Z'));
  assert.equal(rangeSeverity(21, day.temperature), 'warning');
  assert.equal(rangeSeverity(16, day.temperature), 'critical');
  assert.equal(rangeSeverity(20, night.temperature), 'normal');
  assert.equal(rangeSeverity(100, day.waterLevel), 'normal');
});

test('chat previews are private to one account and chat, and a confirmation can write once', async () => {
  const store = new Map();
  const settings = [];
  const service = createChatActions({
    getRedis: async () => ({ withAbortSignal: () => ({ set: async (key, value) => { store.set(key, value); return 'OK'; },
      getDel: async key => { const value = store.get(key); store.delete(key); return value; } }) }),
    accounts: { updatePreferences: async (...args) => { settings.push(args); } },
  });
  const account = { uid: 'farmer-a' };
  const preview = await service.propose(account, 'chat-a', { action: 'visibility', sensor: 'ph', enabled: false });
  const code = preview.match(/Confirm ([\da-f]{8})/)[1];
  assert.match(preview, /Hide/);
  assert.deepEqual(settings, []);
  assert.match((await service.settle({ uid: 'farmer-b' }, 'chat-a', 'confirm', code, 'session-b')).reply, /expired/);
  assert.match((await service.settle(account, 'chat-b', 'confirm', code, 'session-a')).reply, /expired/);
  assert.equal((await service.settle(account, 'chat-a', 'confirm', code, 'session-a')).updated, 'settings');
  assert.deepEqual(settings, [['session-a', { sensors: { ph: false } }]]);
  assert.match((await service.settle(account, 'chat-a', 'confirm', code, 'session-a')).reply, /expired/);
  assert.equal(settings.length, 1);
});

test('chat previews use crop-based legacy night defaults and honor explicit edits for both periods', async () => {
  const drafts = new Map();
  const saved = [];
  const board = { deviceId: 'garden', name: 'Garden', activeCrop: 'Methi', activeCycleId: 'cycle', ownershipEpoch: 1,
    activeTargets: { temperature: { min: 24, max: 29 }, ph: { min: 5.3, max: 6.9 } } };
  const service = createChatActions({
    getRedis: async () => ({ withAbortSignal: () => ({ set: async (key, value) => { drafts.set(key, value); return 'OK'; },
      getDel: async key => drafts.get(key) }) }),
    devices: { devices: async () => [board], updateCycleTargets: async (...args) => saved.push(args.at(-1)) },
  });
  const user = { uid: 'farmer-a' };
  const apply = async plan => {
    const preview = await service.propose(user, 'chat-a', { action: 'threshold', period: 'both', ...plan });
    await service.settle(user, 'chat-a', 'confirm', preview.match(/Confirm ([\da-f]{8})/)[1]);
    return preview;
  };
  assert.match(await apply({ sensor: 'temperature', min: 19, max: 26 }), /night: 16–22/);
  assert.deepEqual(saved[0].targets.temperature, saved[0].nightTargets.temperature);
  assert.equal(saved[0].nightTargets.ph.min, 5.3);
  assert.doesNotMatch(JSON.stringify(saved[0]), /humidity/);
  await apply({ sensor: 'ph', min: 5.6, max: 6.6 });
  assert.equal(saved[1].nightTargets, undefined);
  assert.deepEqual(saved[1].targets.temperature, board.activeTargets.temperature);
});

test('RAG compares owned boards and retrieves relevant archived observations without shipping IDs or secrets', async () => {
  const date = '2026-12-06T07:30:00Z';
  const reference = Date.parse(date);
  const boards = [
    { deviceId: 'one', name: 'Nursery', activeCrop: 'Lettuce', lanKey: 'never-send-this' },
    { deviceId: 'two', name: 'Greenhouse', activeCrop: 'Basil' },
  ];
  const scoped = uid => assert.equal(uid, 'owner');
  const getEvidence = createChatGrounding({
    devices: async uid => { scoped(uid); return boards; },
    latest: async (uid, id) => {
      scoped(uid);
      return { lastUpdated: date, sampleAgeMs: 100, temp_c: id === 'one' ? 20 : 26,
        sensorStatus: { dht: { state: 'healthy', enabled: true } } };
    },
    latestWithHistory: async () => ({ latest: null, recent: [] }),
    listAllCycles: async uid => {
      scoped(uid);
      return [{ id: 'old-basil', deviceId: 'removed-device', crop: 'Basil', status: 'harvested', startedAt: 1 }];
    },
    logs: async uid => { scoped(uid); return [{ dateString: '2026-11-04', readings: { temperature: 23 }, sampleCount: 17 }]; },
    listObservations: async uid => { scoped(uid); return [{ dateString: '2026-11-04', stage: 'Vegetative', notes: 'Basil had yellow leaves.' }]; },
  }, () => reference);
  const context = await getEvidence('owner', 'one', 'Show my Basil plant logs for 2026-11-04');
  assert.equal(context.portfolio.length, 2);
  assert.deepEqual(context.portfolio.map(board => board.readings[0].value), [20, 26]);
  assert.match(groundedReply('logs', context), /Basil.*2026-11-04/);
  assert.equal(context.evidence[0].status, 'harvested');
  assert.doesNotMatch(JSON.stringify(context), /never-send-this|removed-device|old-basil/);
});

test('seasonal advice uses farm locality, date and fresh devices without sending the street address', async () => {
  const requests = [];
  const ask = createCropSeasonAdvice(async url => {
    requests.push(url.href);
    if (url.hostname === 'geocoding-api.open-meteo.com') {
      return Response.json({ results: [{ name: 'Bengaluru', admin1: 'Karnataka', latitude: 12.97, longitude: 77.59, timezone: 'Asia/Kolkata' }] });
    }
    return Response.json({ properties: { parameter: { T2M: { DEC: 19.4 } } } });
  }, () => Date.parse('2026-12-06T07:30:00Z'));
  const answer = await ask({ farm_location: 'Bengaluru, Karnataka', address: 'Do not disclose this address' }, 'Can I plant methi now?', null, [
    { name: 'Nursery', stale: false, capturedAt: '2026-12-06T07:21:00Z', readings: [{ label: 'Air temperature', value: 21 }] },
    { name: 'Inactive', stale: true, capturedAt: '2026-11-06T07:21:00Z', readings: [{ label: 'Air temperature', value: 30 }] },
  ]);
  assert.match(answer, /December/);
  assert.match(answer, /Fenugreek.*suitable/);
  assert.match(answer, /Nursery.*21 °C/);
  assert.doesNotMatch(answer + requests.join(' '), /Inactive|Do not disclose/);
});
