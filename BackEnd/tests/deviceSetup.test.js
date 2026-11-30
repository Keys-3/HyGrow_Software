import assert from 'node:assert/strict';
import { createDecipheriv, createHmac } from 'node:crypto';
import test from 'node:test';
import { createDeviceSetupService } from '../services/deviceSetup.js';

const boardId = 'grow-01';
const bootstrapKey = 'c4'.repeat(32);
const registry = 'deviceRegistry/' + boardId;
const latest = 'devices/' + boardId;
const startTime = Date.parse('2026-11-29T12:00:00Z');
const proof = text => createHmac('sha256', Buffer.from(bootstrapKey, 'hex')).update(text).digest('hex');

function store(initial) {
  const data = new Map(Object.entries(initial));
  let queue = Promise.resolve(), nextId = 0;
  const snapshot = ref => ({
    ref, id: ref.id, exists: data.has(ref.path), data: () => structuredClone(data.get(ref.path)),
  });
  const doc = path => ({ path, id: path.split('/').at(-1), get: async () => snapshot(doc(path)), collection: name => collection(path + '/' + name) });
  const collection = (path, filters = [], field = 'id', order = 'asc', max = Infinity) => ({
    doc: id => doc(path + '/' + (id || 'cycle-' + (++nextId))),
    where: (name, op, value) => collection(path, [...filters, [name, op, value]], field, order, max),
    orderBy: (name, direction) => collection(path, filters, name, direction, max),
    limit: count => collection(path, filters, field, order, count),
    async get() {
      const entries = [...data].filter(([key, value]) =>
        key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/') &&
        filters.every(([name, op, expected]) => op === '==' ? value[name] === expected : value[name] <= expected));
      entries.sort((a, b) => (a[1][field] > b[1][field] ? 1 : a[1][field] < b[1][field] ? -1 : 0) * (order === 'desc' ? -1 : 1));
      return { docs: entries.slice(0, max).map(([key]) => snapshot(doc(key))) };
    },
  });
  const runTransaction = callback => {
    const run = queue.then(async () => {
      const writes = [];
      const result = await callback({
        get: async reference => {
          assert.equal(writes.length, 0, 'transaction reads must precede writes');
          return reference.get();
        },
        set: (ref, value) => writes.push(() => data.set(ref.path, structuredClone(value))),
        create: (ref, value) => writes.push(() => {
          assert.equal(data.has(ref.path), false);
          data.set(ref.path, structuredClone(value));
        }),
        update: (ref, value) => writes.push(() => {
          assert.equal(data.has(ref.path), true);
          data.set(ref.path, { ...data.get(ref.path), ...structuredClone(value) });
        }),
      });
      writes.forEach(write => write());
      return result;
    });
    queue = run.catch(() => {});
    return run;
  };
  return { data, collection, runTransaction };
}

function fixture() {
  let time = startTime;
  const db = store({ [registry]: { deviceId: boardId, hardwareId: 'esp32-01', bootstrapKey, ownerUid: null, ownershipEpoch: 0, resetCounter: -1 } });
  const users = new Map(), revocations = [];
  const auth = {
    async getUser(uid) {
      if (!users.has(uid)) throw Object.assign(new Error('not found'), { code: 'auth/user-not-found' });
      return users.get(uid);
    },
    async createUser(profile) { users.set(profile.uid, profile); return profile; },
    async revokeRefreshTokens(uid) { revocations.push(uid); },
    async setCustomUserClaims(uid, claims) { users.get(uid).claims = claims; },
    async createCustomToken(uid, claims) { return JSON.stringify({ uid, ...claims }); },
  };
  const service = createDeviceSetupService(db, { now: () => time, authProvider: async () => auth });
  return { db, users, revocations, service, advance(ms) { time += ms; return time; } };
}

function hello(counter, nonce = 'ab') {
  const challenge = nonce.repeat(16);
  return {
    deviceId: boardId, resetCounter: counter, challenge,
    proof: proof('pair-v1\n' + boardId + '\n' + counter + '\n' + challenge),
  };
}

function complete(claim) {
  return {
    deviceId: boardId, claimId: claim.claimId,
    proof: proof('complete-v1\n' + boardId + '\n' + claim.claimId),
  };
}

function unseal(sealed) {
  const cipher = createDecipheriv('aes-256-gcm', Buffer.from(bootstrapKey, 'hex'), Buffer.from(sealed.iv, 'hex'));
  cipher.setAuthTag(Buffer.from(sealed.tag, 'hex'));
  return JSON.parse(Buffer.concat([cipher.update(Buffer.from(sealed.ciphertext, 'hex')), cipher.final()]));
}

async function pair(service, uid, counter = 0, nonce = 'ab') {
  const claim = await service.claim(uid, hello(counter, nonce));
  return service.complete(complete(claim));
}

const cycleInput = { crop: 'Methi', plantingDate: '2026-11-29', timeZone: 'Asia/Kolkata', targets: { ph: { min: 5.5, max: 6.5 } } };
const deviceUser = identity => JSON.parse(identity.customToken);
const rejected = status => error => error.status === status;

test('an enrolled board has one active claim and completes with a scoped Firebase identity', async () => {
  const { service, users } = fixture();
  await assert.rejects(service.claim('alice', { ...hello(0), proof: '42'.repeat(32) }), rejected(401));
  const attempts = await Promise.allSettled([service.claim('alice', hello(0)), service.claim('bob', hello(0))]);
  assert.deepEqual(attempts.map(result => result.status), ['fulfilled', 'rejected']);
  assert.equal(attempts[1].reason.status, 409);

  const claim = attempts[0].value;
  const retry = await service.claim('alice', hello(0));
  assert.equal(retry.pairingKey, claim.pairingKey);
  const board = unseal(claim.sealed);
  assert.equal(board.ownerUid, 'alice');
  assert.equal(board.claimId, claim.claimId);
  assert.equal(board.pairingKey, claim.pairingKey);
  assert.equal(board.deviceId, boardId);
  const result = await service.complete(complete(claim));
  assert.equal(result.ownershipEpoch, 1);
  assert.equal(deviceUser(result).hygrowDevice, true);
  assert.equal(users.get(result.firebaseUid).claims.ownershipEpoch, 1);
  assert.equal((await service.devices('alice'))[0].lanKey, board.lanKey);
  assert.deepEqual(await service.devices('bob'), []);
  assert.deepEqual(await service.complete(complete(claim)), result);
});

test('BOOT reset closes old live access, revokes once, and keeps the stable device UID and prior crop history', async () => {
  const { service, revocations, advance } = fixture();
  const first = await pair(service, 'alice');
  const crop = await service.startCycle('alice', boardId, cycleInput);
  const retained = await pair(service, 'alice', 0, 'ac');
  assert.equal(retained.ownershipEpoch, 1);
  assert.deepEqual(revocations, []);
  await assert.rejects(service.claim('bob', hello(0, 'ad')), rejected(409));

  advance(1000);
  const claim = await service.claim('bob', hello(1, 'be'));
  assert.deepEqual(await service.devices('alice'), []);
  assert.equal((await service.listAllCycles('alice'))[0].status, 'ended');
  const second = await service.complete(complete(claim));
  assert.equal(second.firebaseUid, first.firebaseUid);
  assert.equal(second.ownershipEpoch, 2);
  assert.deepEqual(await service.complete(complete(claim)), second);
  assert.deepEqual(revocations, [first.firebaseUid]);
  assert.equal((await service.listCycles('alice', boardId))[0].id, crop.id);
  assert.deepEqual(await service.listAllCycles('bob'), []);
  await assert.rejects(service.rename('alice', boardId, { name: 'Previous owner' }), rejected(404));
});

test('a released or expired board claim cannot issue credentials for the old owner', async () => {
  const { service, advance, users } = fixture();
  const claim = await service.claim('alice', hello(0));
  advance(121_000);
  await assert.rejects(service.complete(complete(claim)), rejected(409));
  assert.equal(users.size, 0);
  const fresh = await service.claim('alice', hello(0, 'bb'));
  await service.complete(complete(fresh));
  assert.deepEqual(await service.release('alice', boardId), { released: true });
  await assert.rejects(service.complete(complete(fresh)), rejected(409));
  await assert.rejects(service.claim('alice', hello(0, 'cc')), rejected(409));
});

test('a second crop cannot start before harvest and historical log records remain available to the owner', async () => {
  const { service, advance } = fixture();
  await pair(service, 'alice');
  const results = await Promise.allSettled([
    service.startCycle('alice', boardId, cycleInput),
    service.startCycle('alice', boardId, { ...cycleInput, crop: 'Lettuce' }),
  ]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected']);
  assert.equal(results[1].reason.status, 409);
  const harvestAt = advance(1000);
  const crop = results[0].value;
  await assert.rejects(service.harvestCycle('bob', boardId, crop.id), rejected(404));
  const harvested = await service.harvestCycle('alice', boardId, crop.id);
  assert.equal(harvested.status, 'harvested');
  assert.equal(harvested.endedAt, harvestAt);
  assert.deepEqual(await service.harvestCycle('alice', boardId, crop.id), harvested);
  advance(500);
  await service.startCycle('alice', boardId, { ...cycleInput, crop: 'Lettuce' });
  assert.deepEqual((await service.listAllCycles('alice')).map(item => item.crop), ['Lettuce', 'Methi']);
});

function sensorStatus(sequence, reading, simulated = false) {
  const status = { enabled: true, simulated: false, state: 'healthy' };
  return {
    schemaVersion: 1, deviceId: boardId, hardwareId: 'esp32-01', bootId: 'boot-01', sampleSequence: sequence,
    sampledUptimeMs: sequence * 2000, readIntervalMs: 2000, firmwareVersion: 'test',
    temp_c: reading, humidity: 70, tds_ppm: 500, tds_comp_using_fake_water_temp: true, lux: 0,
    sensorStatus: {
      dht: { ...status, simulated }, ph: status, tds: status, water_temp: status, water_level: status, light: status,
    },
  };
}

function upload(epoch, capturedAt, status, backfill) {
  const payload = JSON.stringify({ ownershipEpoch: epoch, capturedAt, status, backfill });
  return { deviceId: boardId, payload, proof: proof('telemetry-v1\n' + payload) };
}

test('signed telemetry de-duplicates and routes late readings to the original cycle without rewinding the dashboard', async () => {
  const { service, db, advance } = fixture();
  const identity = await pair(service, 'alice');
  const token = deviceUser(identity);
  const first = await service.startCycle('alice', boardId, cycleInput);
  const firstCapture = advance(2000);
  await service.telemetry(token, upload(1, firstCapture, sensorStatus(1, 20)));
  advance(500);
  await service.harvestCycle('alice', boardId, first.id);
  advance(2000);
  const second = await service.startCycle('alice', boardId, { ...cycleInput, crop: 'Lettuce' });
  const secondCapture = advance(2000);
  const input = upload(1, secondCapture, sensorStatus(3, 27, true), [
    { capturedAt: firstCapture + 250, status: sensorStatus(2, 22) },
    { capturedAt: firstCapture, status: sensorStatus(1, 20) },
  ]);
  await service.telemetry(token, input);
  await service.telemetry(token, input);
  assert.equal(db.data.get(latest).sampleSequence, 3);
  const firstLog = (await service.logs('alice', boardId, first.id))[0];
  const secondLog = (await service.logs('alice', boardId, second.id))[0];
  assert.equal(firstLog.sampleCount, 2);
  assert.equal(firstLog.readings.temperature, 21);
  assert.equal(firstLog.readings.lightIntensity, 0);
  assert.equal(firstLog.readings.tds, undefined);
  assert.equal(secondLog.sampleCount, 1);
  assert.equal(secondLog.readings.temperature, undefined);
  assert.equal(secondLog.cycleId, second.id);
  await assert.rejects(service.logs('bob', boardId, first.id), rejected(404));
  await assert.rejects(service.telemetry({ uid: 'alice' }, input), rejected(403));
  await assert.rejects(service.telemetry(token, { ...input, proof: 'ff'.repeat(32) }), rejected(401));
  await pair(service, 'bob', 1, 'cc');
  await assert.rejects(service.telemetry(token, input), rejected(403));
  assert.equal(db.data.get(latest).owner_uid, 'bob');
  assert.equal(db.data.get(latest).sampleSequence, undefined);
});
