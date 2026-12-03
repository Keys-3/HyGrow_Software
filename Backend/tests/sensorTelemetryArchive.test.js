import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import { MongoClient } from 'mongodb';
import pg from 'pg';
import { createDeviceSetupService } from '../services/deviceSetup.js';
import { createPostgresDeviceStore } from '../services/postgresDeviceStore.js';
import { createSensorTelemetryArchive } from '../services/sensorTelemetryArchive.js';

test('signed telemetry reaches MongoDB once after an outage and a lost acknowledgment', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL || !process.env.HYGROW_TEST_MONGODB_URI,
}, async () => {
  const name = 'archive_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString: process.env.HYGROW_TEST_POSTGRES_URL });
  const pool = new pg.Pool({ connectionString: process.env.HYGROW_TEST_POSTGRES_URL, options: `-c search_path=${name}` });
  const uri = new URL(process.env.HYGROW_TEST_MONGODB_URI);
  uri.pathname = '/' + name;
  const mongo = new MongoClient(uri.href);
  let loseAcknowledgment = true;
  const archive = createSensorTelemetryArchive({
    query(sql, parameters) {
      if (loseAcknowledgment && sql.startsWith('DELETE FROM hygrow_telemetry_outbox')) {
        loseAcknowledgment = false;
        throw new Error('Simulated interrupted outbox acknowledgment');
      }
      return pool.query(sql, parameters);
    },
  }, uri.href);

  try {
    await admin.query(`CREATE SCHEMA ${name}`);
    const db = createPostgresDeviceStore(pool, { archiveTelemetry: true });
    const deviceId = 'archive-board', uid = 'archive-device', ownershipEpoch = 1;
    const clock = Date.now();
    const device = { uid, hygrowDevice: true, deviceId, ownershipEpoch };
    const bootstrapKey = '9a'.repeat(32);
    await db.collection('deviceRegistry').doc(deviceId).create({
      deviceId, firebaseUid: uid, ownershipEpoch, authReadyEpoch: ownershipEpoch, bootstrapKey, lanKey: 'fixture-lan-key',
    });
    const sensorStatus = Object.fromEntries(['dht', 'ph', 'tds', 'water_temp', 'water_level', 'light']
      .map(key => [key, { enabled: true, simulated: false, state: 'healthy' }]));
    const status = { schemaVersion: 1, deviceId, hardwareId: 'archive-esp32', bootId: 'boot-1',
      sampleSequence: 1, sampledUptimeMs: 100, readIntervalMs: 1000, sensorStatus, temp_c: 22 };
    const payload = JSON.stringify({ deviceId, ownershipEpoch, capturedAt: clock, status });
    const proof = createHmac('sha256', Buffer.from(bootstrapKey, 'hex')).update('telemetry-v1\n' + payload).digest('hex');
    const service = createDeviceSetupService(db, { now: () => clock });
    await assert.rejects(service.telemetry(device, { deviceId, payload, proof: '00'.repeat(32) }), { status: 401 });
    assert.equal((await pool.query('SELECT * FROM hygrow_telemetry_outbox')).rowCount, 0);
    await Promise.all(Array.from({ length: 2 }, () => service.telemetry(device, { deviceId, payload, proof })));
    assert.equal((await pool.query('SELECT * FROM hygrow_telemetry_outbox')).rowCount, 1);

    const unavailable = new URL(uri);
    unavailable.port = '1';
    const offlineArchive = createSensorTelemetryArchive(pool, unavailable.href);
    try {
      const unavailableWrite = assert.rejects(offlineArchive.flush());
      assert.equal(await offlineArchive.checkReadiness(), false);
      await unavailableWrite;
      assert.equal((await pool.query('SELECT * FROM hygrow_telemetry_outbox')).rowCount, 1);
    } finally { await offlineArchive.close(); }

    const collection = mongo.db().collection('sensor_samples');
    await assert.rejects(archive.flush(), /Simulated interrupted outbox acknowledgment/);
    assert.equal(await archive.checkReadiness(), false);
    assert.equal((await pool.query('SELECT * FROM hygrow_telemetry_outbox')).rowCount, 1);
    assert.equal(await collection.countDocuments(), 1);
    await archive.flush();
    assert.equal((await pool.query('SELECT * FROM hygrow_telemetry_outbox')).rowCount, 0);
    assert.equal(await archive.checkReadiness(), true);

    const legacy = 'legacy-board';
    await db.runTransaction(async transaction => transaction.set(db.collection('devices').doc(legacy), {
      ...status, deviceId: legacy, ownershipEpoch, lastUpdated: new Date(clock), sampleAgeMs: 1000, device_auth_uid: 'old-secret-id',
    }));
    await archive.seedLatest();
    await archive.flush();
    const [live, imported] = await Promise.all([collection.findOne({ deviceId }), collection.findOne({ deviceId: legacy })]);
    assert.equal(await collection.countDocuments(), 2);
    assert.equal(live.source, 'device-upload');
    assert.deepEqual(live.readings, { temperature: 22 });
    assert.equal(live.capturedAt.getTime(), clock);
    assert.equal(live.expiresAt.getTime(), clock + 7 * 86400000);
    assert.equal(imported.source, 'legacy-snapshot');
    assert.equal(imported.capturedAt.getTime(), clock - 1000);
    assert.equal(imported.status.device_auth_uid, undefined);
    assert.equal((await collection.indexes()).find(index => index.name === 'sensor_retention').expireAfterSeconds, 0);

    const latest = { ...status, ownershipEpoch, sampleSequence: 10, lastUpdated: new Date(clock + 10_000), sampleAgeMs: 0 };
    await collection.insertMany([
      { ...live, _id: 'archive-other-epoch', ownershipEpoch: 2 },
      { ...live, _id: 'archive-other-boot', status: { ...status, bootId: 'other-boot' } },
      { ...live, _id: 'archive-older-sample', capturedAt: new Date(clock - 1000), status: { ...status, sampleSequence: 0 } },
    ]);
    const recent = await archive.recent(latest, clock);
    assert.deepEqual(recent, [{ capturedAt: clock, status: live.status }]);
    assert.deepEqual(await archive.recent(latest, clock + 1), []);
  } finally {
    await archive.close();
    await mongo.db().dropDatabase();
    await mongo.close();
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
    await admin.end();
  }
});
