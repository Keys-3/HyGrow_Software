import { MongoClient } from 'mongodb';
import { probeReadiness } from './coolifyRuntime.js';
import { latestTelemetrySample } from './deviceTelemetry.js';

export const telemetryOutboxSchema = `
  CREATE TABLE IF NOT EXISTS hygrow_telemetry_outbox (
    sample_id text PRIMARY KEY,
    payload jsonb NOT NULL,
    expires_at timestamptz NOT NULL,
    queued_at timestamptz NOT NULL DEFAULT clock_timestamp()
  );
  CREATE INDEX IF NOT EXISTS hygrow_telemetry_outbox_order_idx
    ON hygrow_telemetry_outbox (queued_at, sample_id);
`;

export const queueTelemetrySql = `INSERT INTO hygrow_telemetry_outbox (sample_id, payload, expires_at)
  VALUES ($1, $2::jsonb, $3) ON CONFLICT (sample_id) DO NOTHING`;

export function createSensorTelemetryArchive(pool, uri) {
  const connection = uri?.trim();
  if (!connection) return null;
  const url = URL.parse(connection);
  if (!url?.hostname || !['mongodb:', 'mongodb+srv:'].includes(url.protocol) || url.pathname.length < 2) {
    throw new Error('MONGODB_URI must include the MongoDB telemetry database.');
  }

  const client = new MongoClient(connection, {
    maxPoolSize: 5, connectTimeoutMS: 3000, serverSelectionTimeoutMS: 3000, socketTimeoutMS: 5000,
    writeConcern: { w: 1, journal: true },
  });
  const database = client.db();
  const samples = database.collection('sensor_samples');
  let indexes;
  let flushing;
  let pinging;
  let deliveryFailed = false;

  function initialize() {
    indexes ??= samples.createIndexes([
      { key: { deviceId: 1, ownershipEpoch: 1, capturedAt: -1 }, name: 'device_epoch_capture' },
      { key: { expiresAt: 1 }, name: 'sensor_retention', expireAfterSeconds: 0 },
    ]).catch(error => { indexes = undefined; throw error; });
    return indexes;
  }

  async function seedLatest() {
    const { rows } = await pool.query(`SELECT payload FROM hygrow_device_records WHERE collection_path = 'devices'`);
    const now = Date.now();
    for (const { payload } of rows) {
      const sample = latestTelemetrySample(payload, now);
      if (sample) await pool.query(queueTelemetrySql, [sample.sampleId, JSON.stringify(sample), sample.expiresAt]);
    }
  }

  async function drainBatch() {
    const { rows } = await pool.query(`SELECT sample_id, payload, expires_at FROM hygrow_telemetry_outbox
      ORDER BY queued_at, sample_id LIMIT 250`);
    if (!rows.length) return 0;

    const now = Date.now();
    const writes = rows.filter(row => row.expires_at.getTime() > now).map(({ sample_id, payload, expires_at }) => {
      const { sampleId, capturedAt, receivedAt, expiresAt, ...sample } = payload;
      return { updateOne: {
        filter: { _id: sample_id },
        update: { $setOnInsert: { ...sample, capturedAt: new Date(capturedAt), receivedAt: new Date(receivedAt), expiresAt: expires_at } },
        upsert: true,
      } };
    });
    if (writes.length) {
      await initialize();
      await samples.bulkWrite(writes, { ordered: false });
    }
    // A crash after MongoDB commits only causes an idempotent replay of this batch.
    await pool.query('DELETE FROM hygrow_telemetry_outbox WHERE sample_id = ANY($1::text[])', [rows.map(row => row.sample_id)]);
    return writes.length;
  }

  function flush() {
    flushing ??= drainBatch().then(count => {
      deliveryFailed = false;
      return count;
    }).catch(error => {
      deliveryFailed = true;
      throw error;
    }).finally(() => { flushing = undefined; });
    return flushing;
  }

  function checkReadiness() {
    return probeReadiness(() => {
      pinging ??= initialize().then(() => database.command({ ping: 1 })).then(() => true)
        .finally(() => { pinging = undefined; });
      return pinging;
    }, 1500).then(connected => connected && !deliveryFailed);
  }

  async function recent(latest, joinedAt) {
    const { deviceId, ownershipEpoch, bootId, hardwareId, sampleSequence, sampleAgeMs, lastUpdated } = latest;
    const latestCapture = Date.parse(lastUpdated) - sampleAgeMs;
    if (!bootId || !hardwareId || !Number.isFinite(sampleAgeMs) || !Number.isFinite(latestCapture) || latestCapture <= 0) return [];
    const rows = await samples.find({
      deviceId, ownershipEpoch,
      capturedAt: { $gte: new Date(Math.max(joinedAt, latestCapture - 30 * 60_000)), $lte: new Date(latestCapture) },
      'status.bootId': bootId, 'status.hardwareId': hardwareId,
      'status.sampleSequence': { $lt: sampleSequence },
    }, { projection: { _id: 0, capturedAt: 1, status: 1 }, timeoutMS: 1500 })
      .sort({ capturedAt: -1 }).limit(49).toArray();
    return rows.reverse().map(({ capturedAt, status }) => ({ capturedAt: capturedAt.getTime(), status }));
  }

  async function close() {
    await flushing?.catch(() => {});
    await client.close();
  }

  return { seedLatest, flush, recent, checkReadiness, close };
}
