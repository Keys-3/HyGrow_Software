import { assertWebpUpload } from '../utils/imageUpload.js';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { queueTelemetrySql, telemetryOutboxSchema } from './sensorTelemetryArchive.js';

const schema = `
  CREATE TABLE IF NOT EXISTS hygrow_device_records (
    collection_path text NOT NULL,
    document_id text NOT NULL,
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    expires_at timestamptz,
    PRIMARY KEY (collection_path, document_id)
  );
  CREATE INDEX IF NOT EXISTS hygrow_device_records_owner_idx
    ON hygrow_device_records ((payload -> 'ownerUid'), document_id)
    WHERE collection_path = 'deviceRegistry';
  CREATE INDEX IF NOT EXISTS hygrow_device_records_members_idx
    ON hygrow_device_records USING gin ((payload -> 'memberUids'))
    WHERE collection_path = 'deviceRegistry';
  CREATE INDEX IF NOT EXISTS hygrow_device_records_cycle_idx
    ON hygrow_device_records (collection_path, (payload -> 'deviceId'), (payload -> 'ownershipEpoch'), (payload -> 'startedAt') DESC)
    WHERE (payload -> 'startedAt') IS NOT NULL;
  CREATE INDEX IF NOT EXISTS hygrow_device_records_expiry_idx
    ON hygrow_device_records (expires_at) WHERE expires_at IS NOT NULL;
`;

export const postgresCropPhotoSchema = `
  CREATE TABLE IF NOT EXISTS hygrow_crop_photos (
    account_uid uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    device_id text NOT NULL,
    cycle_id text NOT NULL,
    observation_id uuid NOT NULL,
    mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    image_bytes bytea NOT NULL CHECK (octet_length(image_bytes) BETWEEN 1 AND 5242880),
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (account_uid, device_id, cycle_id, observation_id)
  );
  CREATE INDEX IF NOT EXISTS hygrow_crop_photos_expiry_idx ON hygrow_crop_photos (expires_at);
  ALTER TABLE hygrow_crop_photos ALTER COLUMN expires_at DROP NOT NULL;
`;

const deviceCollections = /^(?:devices|deviceRegistry(?:\/[^/]+\/deviceSamples)?|users\/[^/]+\/deviceCycles(?:\/[^/]+\/(?:days|observations))?)$/;
const fields = { ownerUid: 'string', memberUids: 'string', deviceId: 'string', ownershipEpoch: 'number', startedAt: 'number', dateString: 'string', timestamp: 'string' };
const comparison = { '==': '=', '<=': '<=', '<': '<', '>=': '>=', '>': '>' };
const retryable = new Set(['40001', '40P01']);

function segment(value) {
  if (typeof value !== 'string' || !value || value.length > 128 || /[\/\\]/.test(value) || value === '.' || value === '..') {
    throw new TypeError('Invalid device store path segment.');
  }
  return value;
}

function requireDeviceCollection(path) {
  if (typeof path !== 'string' || /[\u0000\r\n]/.test(path) || !deviceCollections.test(path)) {
    throw new TypeError('The path is outside a device collection.');
  }
}

function requireField(field) {
  if (!Object.hasOwn(fields, field)) throw new TypeError('Unsupported device query field.');
}

function snapshot(ref, payload) {
  return {
    ref, id: ref.id, exists: payload !== undefined,
    data() {
      if (payload === undefined) return undefined;
      const value = structuredClone(payload);
      for (const key of ['createdAt', 'lastUpdated', 'expiresAt']) {
        if (typeof value[key] === 'string') value[key] = new Date(value[key]);
      }
      return value;
    },
  };
}

async function withTransaction(pool, begin, callback) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query(begin);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { releaseError = rollbackError; }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

export function createPostgresDeviceStore(pool, { archiveTelemetry = false } = {}) {
  const references = new WeakMap();
  let initialized;

  function initialize() {
    if (!initialized) {
      initialized = withTransaction(pool, 'BEGIN', async client => {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('hygrow_device_records.schema', 0))");
        await client.query(schema);
        if (archiveTelemetry) await client.query(telemetryOutboxSchema);
      }).catch(error => {
        initialized = undefined;
        throw error;
      });
    }
    return initialized;
  }

  function checkedReference(reference) {
    const spec = references.get(reference);
    if (!spec) throw new TypeError('Expected a reference from this device store.');
    requireDeviceCollection(spec.path);
    return spec;
  }

  async function read(client, reference) {
    const spec = checkedReference(reference);
    if (spec.id !== undefined) {
      const { rows } = await client.query(
        'SELECT payload FROM hygrow_device_records WHERE collection_path = $1 AND document_id = $2',
        [spec.path, spec.id],
      );
      return snapshot(reference, rows[0]?.payload);
    }

    const parameters = [spec.path];
    const conditions = ['collection_path = $1'];
    for (const { field, operator, value } of spec.filters) {
      parameters.push(operator === 'array-contains' ? value : JSON.stringify(value));
      conditions.push(operator === 'array-contains' ? `(payload -> '${field}') ? $${parameters.length}::text`
        : `(payload -> '${field}') ${comparison[operator]} $${parameters.length}::jsonb`);
    }
    const sort = spec.order ? `(payload -> '${spec.order.field}') ${spec.order.direction}, ` : '';
    if (spec.order) conditions.push(`(payload -> '${spec.order.field}') IS NOT NULL`);
    let sql = 'SELECT document_id, payload FROM hygrow_device_records WHERE ' + conditions.join(' AND ') + ` ORDER BY ${sort}document_id`;
    if (spec.max !== undefined) {
      parameters.push(spec.max);
      sql += ` LIMIT $${parameters.length}`;
    }
    const { rows } = await client.query(sql, parameters);
    return { docs: rows.map(row => snapshot(document(spec.path, row.document_id), row.payload)) };
  }

  function prepareWrite(operation, reference, value) {
    const { path, id } = checkedReference(reference);
    if (id === undefined || !value || typeof value !== 'object' || Array.isArray(value) || value instanceof Date) {
      throw new TypeError('Expected an object and a device document reference.');
    }
    let expiry = null;
    if (path.endsWith('/deviceSamples') && (operation !== 'update' || Object.hasOwn(value, 'expiresAt'))) {
      expiry = value.expiresAt;
      if (!(expiry instanceof Date) || !Number.isFinite(expiry.getTime())) throw new TypeError('A device sample expiry is required.');
      expiry = expiry.toISOString();
    }
    return { operation, parameters: [path, id, JSON.stringify(value), expiry] };
  }

  async function write(client, { operation, parameters }) {
    if (operation === 'archiveTelemetry') {
      await client.query(queueTelemetrySql, parameters);
      return;
    }
    if (operation === 'delete') {
      await client.query('DELETE FROM hygrow_device_records WHERE collection_path=$1 AND document_id=$2', parameters);
      return;
    }
    if (operation === 'deleteCropPhoto') {
      await client.query('DELETE FROM hygrow_crop_photos WHERE account_uid=$1 AND device_id=$2 AND cycle_id=$3 AND observation_id=$4', parameters);
      return;
    }
    if (operation === 'createCropPhoto') {
      await client.query(`INSERT INTO hygrow_crop_photos
        (account_uid, device_id, cycle_id, observation_id, mime_type, image_bytes, created_at, expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,
          CASE WHEN $8 THEN NULL ELSE (($7::timestamptz AT TIME ZONE 'UTC') + interval '3 months') AT TIME ZONE 'UTC' END)
        ON CONFLICT (account_uid, device_id, cycle_id, observation_id) DO UPDATE SET
          mime_type=EXCLUDED.mime_type, image_bytes=EXCLUDED.image_bytes, created_at=EXCLUDED.created_at, expires_at=EXCLUDED.expires_at`, parameters);
      return;
    }
    if (operation === 'update') {
      const result = await client.query(`UPDATE hygrow_device_records
        SET payload = payload || $3::jsonb, expires_at = COALESCE($4::timestamptz, expires_at)
        WHERE collection_path = $1 AND document_id = $2`, parameters);
      if (!result.rowCount) throw Object.assign(new Error('The device document does not exist.'), { code: 'not-found' });
      return;
    }
    const conflict = operation === 'create' ? 'DO NOTHING' : 'DO UPDATE SET payload = EXCLUDED.payload, expires_at = EXCLUDED.expires_at';
    const result = await client.query(`INSERT INTO hygrow_device_records (collection_path, document_id, payload, expires_at)
      VALUES ($1, $2, $3::jsonb, $4::timestamptz)
      ON CONFLICT (collection_path, document_id) ${conflict}`, parameters);
    if (!result.rowCount) throw Object.assign(new Error('The device document already exists.'), { code: 'already-exists' });
  }

  function document(path, id) {
    segment(id);
    const ref = {
      id, path: `${path}/${id}`,
      collection(name) { return collection(`${ref.path}/${segment(name)}`); },
      async get() { await initialize(); return read(pool, ref); },
      async create(value) { await initialize(); return write(pool, prepareWrite('create', ref, value)); },
    };
    references.set(ref, { path, id });
    return ref;
  }

  function collection(path, filters = [], order, max) {
    if (path !== 'users') requireDeviceCollection(path);
    const query = {
      doc(id = randomUUID()) { return document(path, id); },
      where(field, operator, value) {
        requireField(field);
        const validOperator = field === 'memberUids' ? operator === 'array-contains' : Object.hasOwn(comparison, operator);
        if (!validOperator || (fields[field] !== typeof value && !(operator === '==' && value === null)) ||
            (typeof value === 'number' && !Number.isFinite(value))) throw new TypeError('Unsupported device query comparison.');
        return collection(path, [...filters, { field, operator, value }], order, max);
      },
      orderBy(field, direction = 'asc') {
        requireField(field);
        if (!['asc', 'desc'].includes(direction)) throw new TypeError('Unsupported device query order.');
        return collection(path, filters, { field, direction }, max);
      },
      limit(count) {
        if (!Number.isSafeInteger(count) || count < 1) throw new TypeError('Invalid device query limit.');
        return collection(path, filters, order, count);
      },
      async get() { await initialize(); return read(pool, query); },
    };
    references.set(query, { path, filters, order, max });
    return query;
  }

  async function runTransaction(callback) {
    await initialize();
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await withTransaction(pool, 'BEGIN ISOLATION LEVEL SERIALIZABLE', async client => {
          const writes = [];
          const transaction = {
            async get(reference) {
              if (writes.length) throw new Error('Transaction reads must precede writes.');
              return read(client, reference);
            },
            create(ref, value) { writes.push(prepareWrite('create', ref, value)); },
            set(ref, value) { writes.push(prepareWrite('set', ref, value)); },
            update(ref, value) { writes.push(prepareWrite('update', ref, value)); },
            delete(ref) {
              const { path, id } = checkedReference(ref);
              writes.push({ operation: 'delete', parameters: [path, id] });
            },
            deleteCropPhoto(uid, deviceId, cycleId, observationId) {
              writes.push({ operation: 'deleteCropPhoto', parameters: [uid, deviceId, cycleId, observationId] });
            },
            ...(archiveTelemetry && {
              archiveTelemetry(sample) {
                writes.push({ operation: 'archiveTelemetry', parameters: [sample.sampleId, JSON.stringify(sample), sample.expiresAt] });
              },
            }),
            createCropPhoto({ uid, deviceId, cycleId, observationId, mimeType, bytes, createdAt, permanent = false }) {
              assertWebpUpload(bytes, mimeType);
              writes.push({ operation: 'createCropPhoto', parameters: [uid, deviceId, cycleId, observationId, mimeType, bytes, createdAt, permanent] });
            },
          };
          const result = await callback(transaction);
          for (const pending of writes) await write(client, pending);
          return result;
        });
      } catch (error) {
        if (attempt >= 4 || !retryable.has(error?.code)) throw error;
        await delay((1 + Math.random()) * (10 << attempt));
      }
    }
  }

  async function pruneExpiredSamples({ limit = 1000, now = new Date() } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000 || !(now instanceof Date) || !Number.isFinite(now.getTime())) {
      throw new TypeError('Invalid device sample cleanup bounds.');
    }
    await initialize();
    const result = await pool.query(`WITH expired AS (
      SELECT collection_path, document_id FROM hygrow_device_records
      WHERE expires_at <= $1 ORDER BY expires_at LIMIT $2 FOR UPDATE SKIP LOCKED
    ) DELETE FROM hygrow_device_records AS records USING expired
    WHERE records.collection_path = expired.collection_path AND records.document_id = expired.document_id`, [now, limit]);
    return result.rowCount;
  }

  async function cropPhotoDates(uid, deviceId, cycleId, ids, now) {
    await initialize();
    const { rows } = await pool.query(`SELECT observation_id, expires_at FROM hygrow_crop_photos
      WHERE account_uid=$1 AND device_id=$2 AND cycle_id=$3 AND observation_id=ANY($4::uuid[]) AND (expires_at IS NULL OR expires_at>$5)`,
    [uid, deviceId, cycleId, ids, now]);
    return new Map(rows.map(row => [row.observation_id, row.expires_at?.toISOString() ?? null]));
  }

  async function cropPhoto(uid, deviceId, cycleId, observationId, now) {
    await initialize();
    const { rows } = await pool.query(`SELECT mime_type, image_bytes FROM hygrow_crop_photos
      WHERE account_uid=$1 AND device_id=$2 AND cycle_id=$3 AND observation_id=$4 AND (expires_at IS NULL OR expires_at>$5)`,
    [uid, deviceId, cycleId, observationId, now]);
    return rows[0];
  }

  async function pruneExpiredCropPhotos(now = new Date()) {
    await initialize();
    const result = await pool.query(`WITH expired AS (
      SELECT account_uid, device_id, cycle_id, observation_id
      FROM hygrow_crop_photos WHERE expires_at<=$1 ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED
    ) DELETE FROM hygrow_crop_photos AS photos USING expired
    WHERE (photos.account_uid, photos.device_id, photos.cycle_id, photos.observation_id) =
      (expired.account_uid, expired.device_id, expired.cycle_id, expired.observation_id)`, [now]);
    return result.rowCount;
  }

  return { collection, initialize, runTransaction, pruneExpiredSamples, cropPhotoDates, cropPhoto, pruneExpiredCropPhotos };
}
