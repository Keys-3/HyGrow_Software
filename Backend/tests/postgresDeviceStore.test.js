import sharp from 'sharp';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { createCoolifyApp } from '../coolifyApp.js';
import { createDeviceSetupRouter } from '../routes/deviceSetup.js';
import { createDeviceCredentials } from '../services/deviceCredentials.js';
import { createDeviceSetupService } from '../services/deviceSetup.js';
import { createPostgresDeviceStore, postgresCropPhotoSchema } from '../services/postgresDeviceStore.js';
import { postgresAccountsSchema } from '../services/postgresAccounts.js';

function fixturePool(handle = () => ({ rows: [], rowCount: 0 })) {
  const calls = [];
  let lastClient = 0;
  const query = client => async (sql, parameters) => {
    calls.push({ client, sql, parameters });
    return handle(sql, parameters, client);
  };
  const pool = {
    query: query(0),
    async connect() {
      const client = ++lastClient;
      return { query: query(client), release: error => calls.push({ client, sql: 'RELEASE', error }) };
    },
  };
  return { pool, calls };
}

test('the device store initializes once and binds document fields, values, and query limits', async () => {
  const { pool, calls } = fixturePool(sql => sql.includes('SELECT document_id')
    ? { rows: [{ document_id: 'cycle-a', payload: { crop: 'Methi', startedAt: 20 } }] }
    : { rows: [], rowCount: 0 });
  const db = createPostgresDeviceStore(pool);
  const cycles = db.collection('users').doc('farmer1').collection('deviceCycles');
  await Promise.all([db.initialize(), db.initialize()]);
  const query = cycles.where('deviceId', '==', "grow'quoted").where('startedAt', '<=', 25).orderBy('startedAt', 'desc').limit(1);
  const [cycle] = (await query.get()).docs;
  assert.equal(cycle.ref.path, 'users/farmer1/deviceCycles/cycle-a');
  cycle.data().crop = 'Changed';
  assert.equal(cycle.data().crop, 'Methi');
  assert.equal(calls.filter(({ sql }) => sql.includes('CREATE TABLE')).length, 1);
  const { sql, parameters } = calls.find(call => call.sql.includes('SELECT document_id'));
  assert.ok(!sql.includes("grow'quoted"));
  assert.deepEqual(parameters, ['users/farmer1/deviceCycles', '"grow\'quoted"', '25', 1]);
  const observations = cycles.doc('cycle-a').collection('observations');
  await observations.orderBy('timestamp', 'desc').limit(365).get();
  assert.deepEqual(calls.at(-1).parameters, ['users/farmer1/deviceCycles/cycle-a/observations', 365]);
  assert.match(calls.at(-1).sql, /ORDER BY \(payload -> 'timestamp'\) DESC/i);
  await assert.rejects(db.collection('users').doc('farmer1').get(), /device collection/i);
  assert.throws(() => cycles.where('unknown', '==', 'value'), /field/i);
});

test('a serialization failure retries every transaction operation and releases both clients', async () => {
  let conflict = true;
  const { pool, calls } = fixturePool((sql, _parameters, client) => {
    if (sql === 'COMMIT' && client > 1 && conflict) {
      conflict = false;
      throw Object.assign(new Error('serialization failure'), { code: '40001' });
    }
    if (sql.includes('SELECT payload')) return { rows: [{ payload: { ownershipEpoch: 2 } }] };
    return { rows: [], rowCount: 1 };
  });
  const db = createPostgresDeviceStore(pool);
  const board = db.collection('deviceRegistry').doc('board');
  let attempts = 0;
  const result = await db.runTransaction(async tx => {
    attempts += 1;
    const snapshot = await tx.get(board);
    tx.update(board, { ownershipEpoch: snapshot.data().ownershipEpoch + 1 });
    return snapshot.id;
  });
  assert.equal(result, 'board');
  assert.equal(attempts, 2);
  for (const client of [2, 3]) {
    const transactionCalls = calls.filter(call => call.client === client).map(call => call.sql);
    assert.match(transactionCalls[0], /BEGIN.*SERIALIZABLE/);
    assert.equal(transactionCalls.at(-1), 'RELEASE');
    assert.equal(transactionCalls.includes('ROLLBACK'), client === 2);
  }
});

test('raw telemetry enters the outbox inside the transaction that advances device state', async () => {
  const { pool, calls } = fixturePool(() => ({ rows: [], rowCount: 1 }));
  const store = createPostgresDeviceStore(pool, { archiveTelemetry: true });
  const expiresAt = new Date('2026-12-10T12:00:00Z');
  const sample = { sampleId: 'board:sample', deviceId: 'board', capturedAt: 50, expiresAt, readings: { temperature: 22 } };
  await store.runTransaction(async transaction => {
    transaction.archiveTelemetry(sample);
    transaction.set(store.collection('devices').doc('board'), { sampleSequence: 1 });
  });
  const writes = calls.filter(({ sql }) => sql.includes('INSERT INTO'));
  assert.equal(writes.length, 2);
  assert.match(writes[0].sql, /INSERT INTO hygrow_telemetry_outbox/);
  assert.equal(writes[0].client, writes[1].client);
  assert.deepEqual(writes[0].parameters, ['board:sample', JSON.stringify(sample), expiresAt]);
  assert.ok(calls.some(({ sql, client }) => sql === 'COMMIT' && client === writes[0].client));
});

test('PostgreSQL preserves concurrent writes, dedupe expiry, and the enrolled device lifecycle', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async () => {
  const { Pool } = await import('pg');
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = `device_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
  let schemaCreated = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    const db = createPostgresDeviceStore(pool);
    const registry = db.collection('deviceRegistry');
    const board = registry.doc('board-1');
    const now = new Date('2026-11-30T12:00:00Z');
    await board.create({ deviceId: 'board-1', ownerUid: 'farmer1', ownershipEpoch: 0, createdAt: now });
    await assert.rejects(board.create({ deviceId: 'board-1' }), { code: 'already-exists' });
    assert.equal((await registry.where('ownerUid', '==', 'farmer1').limit(100).get()).docs.length, 1);
    assert.deepEqual((await board.get()).data().createdAt, now);
    await Promise.all(Array.from({ length: 3 }, () => db.runTransaction(async tx => {
      const { ownershipEpoch } = (await tx.get(board)).data();
      tx.update(board, { ownershipEpoch: ownershipEpoch + 1 });
    })));
    assert.equal((await board.get()).data().ownershipEpoch, 3);

    const cycles = db.collection('users').doc('farmer1').collection('deviceCycles');
    const oldCycle = cycles.doc('cycle-old');
    const newCycle = cycles.doc('cycle-new');
    await oldCycle.create({ deviceId: 'board-1', ownershipEpoch: 3, startedAt: 15 });
    await newCycle.create({ deviceId: 'board-1', ownershipEpoch: 3, startedAt: 20 });
    const results = await cycles.where('deviceId', '==', 'board-1').where('ownershipEpoch', '==', 3)
      .orderBy('startedAt', 'desc').where('startedAt', '<=', 19).limit(1).get();
    assert.deepEqual(results.docs.map(snapshot => snapshot.id), ['cycle-old']);

    const latest = db.collection('devices').doc('board-1');
    await db.runTransaction(async tx => {
      tx.set(latest, { sampleSequence: 1 });
      tx.create(board.collection('deviceSamples').doc('expired'), { expiresAt: new Date('2026-11-29T12:00:00Z') });
      tx.create(board.collection('deviceSamples').doc('recent'), { expiresAt: new Date('2026-12-01T12:00:00Z') });
    });
    await assert.rejects(db.runTransaction(async tx => {
      tx.set(latest, { sampleSequence: 2 });
      tx.update(registry.doc('missing'), { ownershipEpoch: 1 });
    }), { code: 'not-found' });
    assert.equal((await latest.get()).data().sampleSequence, 1);
    assert.equal(await db.pruneExpiredSamples({ now }), 1);
    assert.equal((await board.collection('deviceSamples').doc('expired').get()).exists, false);
    assert.equal((await board.collection('deviceSamples').doc('recent').get()).exists, true);

    const deviceId = 'physical-board';
    const hardwareId = 'esp32-board';
    const owner = randomUUID();
    const bootstrapKey = 'a1'.repeat(32);
    const sign = message => createHmac('sha256', Buffer.from(bootstrapKey, 'hex')).update(message).digest('hex');
    await registry.doc(deviceId).create({ deviceId, hardwareId, bootstrapKey, ownerUid: null, ownershipEpoch: 0, resetCounter: -1 });
    let clock = now.getTime();
    const service = createDeviceSetupService(db, { now: () => clock, deviceCredentials: createDeviceCredentials('a1'.repeat(32), () => clock) });
    const challenge = 'b1'.repeat(16);
    const { claimId } = await service.claim(owner, { deviceId, resetCounter: 0, challenge, proof: sign(`pair-v1\n${deviceId}\n0\n${challenge}`) });
    const { firebaseUid, ownershipEpoch } = await service.complete({ deviceId, claimId, proof: sign(`complete-v1\n${deviceId}\n${claimId}`) });
    const cycle = await service.startCycle(owner, deviceId, { crop: 'Methi', plantingDate: '2026-11-30' });
    const targets = { temperature: { min: 20, max: 27 } };
    await service.updateCycleTargets(owner, deviceId, cycle.id, { ownershipEpoch, targets });
    assert.deepEqual((await service.devices(owner))[0].activeTargets, targets);
    assert.deepEqual((await service.listCycles(owner, deviceId))[0].targets, targets);
    const sensorStatus = Object.fromEntries(['dht', 'ph', 'tds', 'water_temp', 'water_level', 'light']
      .map(key => [key, { enabled: true, simulated: false, state: 'healthy' }]));
    const payload = JSON.stringify({
      deviceId, ownershipEpoch, capturedAt: now.getTime(), status: {
        schemaVersion: 1, deviceId, hardwareId, bootId: 'boot-1', sampleSequence: 1,
        sampledUptimeMs: 100, readIntervalMs: 1000, sensorStatus, temp_c: 22,
      },
    });
    const principal = { uid: firebaseUid, hygrowDevice: true, deviceId, ownershipEpoch };
    const reading = { deviceId, payload, proof: sign('telemetry-v1\n' + payload) };
    await Promise.all([service.telemetry(principal, reading), service.telemetry(principal, reading)]);
    const [day] = await service.logs(owner, deviceId, cycle.id);
    assert.equal(day.sampleCount, 1);
    assert.equal(day.readings.temperature, 22);
    assert.deepEqual((await db.collection('devices').doc(deviceId).get()).data().lastUpdated, now);

    await pool.query(postgresAccountsSchema);
    await pool.query(postgresCropPhotoSchema);
    await pool.query(`INSERT INTO hygrow_accounts (uid,email,name,role,password_hash,created_at)
      VALUES ($1,'grower@example.test','Grower','farmer','test-account-credential',$2)`, [owner, now]);
    await assert.rejects(service.saveLatestReadings(randomUUID(), deviceId, cycle.id), { status: 404 });
    await service.saveLatestReadings(owner, deviceId, cycle.id);
    await service.saveLatestReadings(owner, deviceId, cycle.id);
    const [snapshot] = await service.listObservations(owner, deviceId, cycle.id);
    assert.equal(snapshot.readings.temperature, 22);
    assert.equal((await service.listObservations(owner, deviceId, cycle.id)).length, 1);
    assert.equal((await service.logs(owner, deviceId, cycle.id))[0].sampleCount, 1);
    await service.changeObservation(owner, deviceId, cycle.id, snapshot.id);
    const tinyPng = await sharp({ create: { width: 10, height: 8, channels: 3, background: 'green' } }).png().toBuffer();
    const photoBytes = Buffer.concat([tinyPng, Buffer.alloc(65_536)]);
    const photoInput = { id: randomUUID(), notes: 'First leaf', stage: 'Seedling', imageBase64: photoBytes.toString('base64') };
    const deviceRouter = createDeviceSetupRouter({ database: async () => db, service: () => service,
      authenticate(req, res, next) {
        if (req.get('Authorization') !== 'Bearer photo-fixture') return res.status(401).json({ error: 'Authentication required' });
        req.user = { uid: owner, role: 'farmer' };
        next();
      },
    });
    const server = createServer(createCoolifyApp({}, { deviceRouter }));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    let note;
    try {
      const url = `http://127.0.0.1:${server.address().port}/api/device-setup/devices/${deviceId}/cycles/${cycle.id}/observations`;
      const upload = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(photoInput) };
      assert.equal((await fetch(url, upload)).status, 401);
      const response = await fetch(url, { ...upload, headers: { ...upload.headers, Authorization: 'Bearer photo-fixture' } });
      assert.equal(response.status, 201);
      note = (await response.json()).observation;
    } finally { await new Promise(resolve => server.close(resolve)); }
    assert.equal(note.photoExpiresAt, '2027-02-28T12:00:00.000Z');
    assert.deepEqual(await service.createObservation(owner, deviceId, cycle.id, photoInput), note);
    const photo = await service.observationPhoto(owner, deviceId, cycle.id, note.id);
    const stored = Buffer.from(photo.imageBase64, 'base64');
    assert.equal(photo.mimeType, 'image/webp');
    assert.equal((await sharp(stored).metadata()).format, 'webp');
    assert.ok(stored.length < photoBytes.length);
    assert.equal((await pool.query('SELECT octet_length(image_bytes) AS bytes FROM hygrow_crop_photos')).rows[0].bytes, stored.length);
    await assert.rejects(service.observationPhoto(randomUUID(), deviceId, cycle.id, note.id), { status: 404 });
    await assert.rejects(service.observationPhoto(owner, deviceId, 'wrong-cycle', note.id), { status: 404 });
    clock = Date.parse(note.photoExpiresAt);
    await assert.rejects(service.observationPhoto(owner, deviceId, cycle.id, note.id), { status: 404 });
    assert.equal(await db.pruneExpiredCropPhotos(new Date(clock)), 1);
    const [retained] = await service.listObservations(owner, deviceId, cycle.id);
    assert.equal(retained.notes, 'First leaf');
    assert.equal(retained.imageUrl, undefined);
    assert.equal((await service.createObservation(owner, deviceId, cycle.id, photoInput)).imageUrl, undefined);
    assert.equal((await pool.query('SELECT count(*)::int AS count FROM hygrow_crop_photos')).rows[0].count, 0);

    assert.equal((await service.harvestCycle(owner, deviceId, cycle.id)).status, 'harvested');
    const edited = await service.changeObservation(owner, deviceId, cycle.id, note.id, {
      notes: 'Updated after harvest', stage: '', imageBase64: tinyPng.toString('base64'),
    });
    assert.equal(edited.dateString, note.dateString);
    assert.equal(edited.notes, 'Updated after harvest');
    assert.equal(edited.photoExpiresAt, undefined);
    assert.notEqual(edited.imageUrl, note.imageUrl);
    assert.equal((await service.observationPhoto(owner, deviceId, cycle.id, note.id)).mimeType, 'image/webp');
    assert.equal(await db.pruneExpiredCropPhotos(new Date(clock + 365 * 86_400_000)), 0);
    const withoutPhoto = await service.changeObservation(owner, deviceId, cycle.id, note.id, {
      notes: edited.notes, stage: '', imageBase64: null,
    });
    assert.equal(withoutPhoto.notes, edited.notes);
    assert.equal(withoutPhoto.imageUrl, undefined);
    await assert.rejects(service.observationPhoto(owner, deviceId, cycle.id, note.id), { status: 404 });
    await assert.rejects(service.updateCycleTargets(owner, deviceId, cycle.id, { ownershipEpoch, targets }), { status: 409 });
    const active = await service.startCycle(owner, deviceId, { crop: 'Lettuce', plantingDate: '2026-11-30' });
    clock += 1000;
    const followOn = { crop: 'Basil', plantingDate: '2026-11-30', targets, replaceCycleId: active.id };
    const [changed, stale] = await Promise.allSettled([
      service.startCycle(owner, deviceId, followOn),
      service.startCycle(owner, deviceId, followOn),
    ]);
    const successful = [changed, stale].find(result => result.status === 'fulfilled').value;
    assert.equal([changed, stale].find(result => result.status === 'rejected').reason.status, 409);
    const afterChange = await service.listCycles(owner, deviceId);
    assert.equal(afterChange.find(item => item.id === active.id).status, 'ended');
    assert.equal(afterChange.find(item => item.id === cycle.id).status, 'harvested');
    assert.equal((await service.devices(owner))[0].activeCycleId, successful.id);
    assert.equal((await service.logs(owner, deviceId, cycle.id))[0].readings.temperature, 22);
    const dayPhoto = await service.createObservation(owner, deviceId, cycle.id, {
      ...photoInput, id: randomUUID(), dateString: day.dateString, permanentPhoto: true,
    });
    assert.equal(dayPhoto.dateString, day.dateString);
    await assert.rejects(service.deleteLogDay(randomUUID(), deviceId, cycle.id, day.dateString), { status: 404 });
    await service.deleteLogDay(owner, deviceId, cycle.id, day.dateString);
    assert.deepEqual(await service.logs(owner, deviceId, cycle.id), []);
    assert.deepEqual(await service.listObservations(owner, deviceId, cycle.id), []);
    await assert.rejects(service.observationPhoto(owner, deviceId, cycle.id, dayPhoto.id), { status: 404 });
  } finally {
    await pool.end();
    try {
      if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await admin.end();
    }
  }
});
