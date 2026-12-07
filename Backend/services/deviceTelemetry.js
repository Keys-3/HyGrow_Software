import { createHash } from 'node:crypto';
import { cycleCollection, dateTimeInZone, identifier, registryRef, sensorBounds } from './deviceCycles.js';
import { HttpError } from '../utils/errors.js';
import { estimateStageFields } from '../utils/cropStages.js';
import { deviceMembers, firstDeviceOwner } from './deviceAccess.js';

const retentionMs = 7 * 24 * 60 * 60 * 1000;
const clockToleranceMs = 60_000;
const maxBackfill = 16;
const trendWindowHours = 4;
const healthStates = ['disabled', 'waiting', 'healthy', 'error', 'failing'];
const groups = {
  dht: 'dht', ph: 'ph', tds: 'tds', water_temp: 'waterTemperature', water_level: 'waterLevel', light: 'light',
};
const channels = {
  temperature: ['dht', 'temperatureC', 'temp_c'],
  humidity: ['dht', 'humidityPercent', 'humidity'],
  vpd: ['dht', 'vpdKpa', 'vpd_kpa'],
  ph: ['ph', 'value', 'ph_val'],
  tds: ['tds', 'ppm', 'tds_ppm'],
  waterTemp: ['water_temp', 'temperatureC', 'water_temp_c'],
  waterLevel: ['water_level', 'percent', 'wl_percent'],
  lightIntensity: ['light', 'lux', 'lux'],
};

const record = value => value && typeof value === 'object' && !Array.isArray(value);
const bounded = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

function readHealth(input, legacy) {
  if (!record(input) || !healthStates.includes(input.state) || typeof input.simulated !== 'boolean' ||
      ((legacy || input.enabled !== undefined) && typeof input.enabled !== 'boolean')) throw new HttpError(400, 'Invalid sensor status.');
  return { enabled: input.enabled ?? input.state !== 'disabled', simulated: input.simulated, state: input.state };
}

function normalizeStatus(input, id) {
  if (!record(input)) throw new HttpError(400, 'Telemetry is missing.');
  const nested = record(input.device) && record(input.sample);
  const device = nested ? input.device : input;
  if ((!nested && input.schemaVersion !== 1) || (device.deviceId !== undefined && device.deviceId !== id)) {
    throw new HttpError(400, 'Invalid telemetry device or schema.');
  }
  const hardwareId = identifier(device.hardwareId, 'Hardware ID');
  const bootId = identifier(nested ? input.sample.bootId : input.bootId, 'Boot ID');
  const sequence = nested ? input.sample.sequence : input.sampleSequence;
  const uptime = nested ? input.sample.sampledUptimeMs : input.sampledUptimeMs;
  const interval = nested ? input.sample.readIntervalMs : input.readIntervalMs;
  if (!Number.isSafeInteger(sequence) || sequence < 1 || !Number.isSafeInteger(uptime) || uptime < 0 ||
      !Number.isSafeInteger(interval) || !bounded(interval, 100, 86400000)) throw new HttpError(400, 'Invalid telemetry sample.');
  const sensorStatus = {};
  for (const [key, group] of Object.entries(groups)) {
    sensorStatus[key] = readHealth(nested ? input.sensors?.[group] : input.sensorStatus?.[key], !nested);
  }
  const fallback = nested ? input.sensors?.tds?.usesFallbackWaterTemperature : input.tds_comp_using_fake_water_temp;
  const status = {
    schemaVersion: 1, deviceId: id, hardwareId, bootId, firmwareVersion: String(device.firmwareVersion || '').slice(0, 100),
    sampleSequence: sequence, sampledUptimeMs: uptime, readIntervalMs: interval, sensorStatus,
    tds_comp_using_fake_water_temp: fallback === true, status: 'Online',
  };
  if (typeof input.firmwareOtaReady === 'boolean') status.firmwareOtaReady = input.firmwareOtaReady;
  if (Number.isSafeInteger(input.uploadIntervalMs) && bounded(input.uploadIntervalMs, 100, 86400000)) status.uploadIntervalMs = input.uploadIntervalMs;
  const readings = {};
  for (const [key, [healthKey, nestedField, flatField]] of Object.entries(channels)) {
    const value = nested ? input.sensors?.[groups[healthKey]]?.[nestedField] : input[flatField];
    const health = sensorStatus[healthKey];
    status[flatField] = health.enabled && health.state === 'healthy' && bounded(value, ...sensorBounds[key]) ? value : null;
    if (!health.simulated && status[flatField] !== null && !(key === 'tds' && fallback === true)) readings[key] = status[flatField];
  }
  return { status, readings };
}

function readSample(data, id, now) {
  const raw = data.status ?? data.telemetry;
  const { status, readings } = normalizeStatus(raw, id);
  const time = data.capturedAt ?? data.observedAt;
  if (!Number.isSafeInteger(time) || time <= 0 || time > now + clockToleranceMs) {
    throw new HttpError(400, 'Telemetry capture time is invalid.');
  }
  const timestamp = Math.min(time, now);
  return { timestamp, status, readings };
}

function sampleKey(epoch, sample) {
  return createHash('sha256').update(epoch + '\n' + sample.status.bootId + '\n' + sample.status.sampleSequence).digest('hex');
}

function archiveSample(deviceId, epoch, key, sample, receivedAt, source) {
  return {
    sampleId: `${deviceId}:${key}`, deviceId, ownershipEpoch: epoch, capturedAt: sample.timestamp, receivedAt,
    expiresAt: new Date(receivedAt + retentionMs), status: sample.status, readings: sample.readings, source,
  };
}

export function latestTelemetrySample(snapshot, now) {
  const { deviceId, ownershipEpoch, lastUpdated, sampleAgeMs } = snapshot ?? {};
  const receivedAt = Date.parse(lastUpdated);
  const timestamp = receivedAt - sampleAgeMs;
  if (!Number.isSafeInteger(ownershipEpoch) || ownershipEpoch < 1 || !Number.isSafeInteger(sampleAgeMs) || sampleAgeMs < 0 ||
      !Number.isSafeInteger(timestamp) || timestamp <= 0 || receivedAt + retentionMs <= now) return undefined;
  try {
    identifier(deviceId);
    const sample = { ...normalizeStatus(snapshot, deviceId), timestamp };
    return archiveSample(deviceId, ownershipEpoch, sampleKey(ownershipEpoch, sample), sample, receivedAt, 'legacy-snapshot');
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    return undefined;
  }
}

function isNewer(sample, device) {
  if (device.lastBootId === sample.status.bootId && sample.status.sampleSequence <= device.lastSampleSequence) return false;
  return !device.lastCapturedAt || sample.timestamp > device.lastCapturedAt ||
    (sample.timestamp === device.lastCapturedAt && sample.status.bootId === device.lastBootId &&
      sample.status.sampleSequence > device.lastSampleSequence);
}

function addTrendSample(day, sample) {
  const previous = day?.trendBuckets?.[sample.trendSlot];
  const totals = { ...previous?.totals };
  for (const [key, value] of Object.entries(sample.readings)) {
    totals[key] = {
      sum: (totals[key]?.sum ?? 0) + value,
      count: (totals[key]?.count ?? 0) + 1,
    };
  }
  return {
    ...day?.trendBuckets,
    [sample.trendSlot]: {
      lastTimestamp: Math.max(previous?.lastTimestamp ?? 0, sample.timestamp),
      sampleCount: (previous?.sampleCount ?? 0) + 1,
      totals,
    },
  };
}

function appendReading(day, sample, cycle, id, dateString) {
  const totals = { ...day?.totals };
  for (const [key, value] of Object.entries(sample.readings)) {
    const previous = totals[key];
    totals[key] = previous
      ? { sum: previous.sum + value, count: previous.count + 1, min: Math.min(previous.min, value), max: Math.max(previous.max, value) }
      : { sum: value, count: 1, min: value, max: value };
  }
  const readings = {}, minReadings = {}, maxReadings = {};
  for (const [key, value] of Object.entries(totals)) {
    readings[key] = value.sum / value.count;
    minReadings[key] = value.min;
    maxReadings[key] = value.max;
  }
  const { stage, stageDay, stageSource } = day ?? {};
  const stages = stage ? { stage, ...(stageDay != null && { stageDay }), ...(stageSource && { stageSource }) }
    : estimateStageFields(cycle, dateString);
  return {
    dateString, deviceId: id, cycleId: cycle.id, ...stages,
    ownershipEpoch: cycle.ownershipEpoch, sampleCount: (day?.sampleCount || 0) + 1,
    ...(day?.discardBefore && { discardBefore: day.discardBefore }),
    readings, minReadings, maxReadings, totals,
    trendBuckets: addTrendSample(day, sample),
  };
}

export function createDeviceTelemetryService(db, { now, verifyBootstrapProof }) {
  return async function ingest(user, input) {
    if (user.hygrowDevice !== true) throw new HttpError(403, 'A device identity is required.');
    const { payload, proof } = input || {};
    if (typeof payload !== 'string' || payload.length > 48_000) throw new HttpError(400, 'Invalid telemetry payload.');
    let data;
    try { data = JSON.parse(payload); } catch { throw new HttpError(400, 'Invalid telemetry JSON.'); }
    if (!record(data)) throw new HttpError(400, 'Invalid telemetry payload.');
    const deviceId = identifier(data.deviceId ?? data.status?.deviceId ?? data.telemetry?.deviceId ?? data.telemetry?.device?.deviceId);
    if (input.deviceId !== undefined && input.deviceId !== deviceId) throw new HttpError(400, 'Telemetry device identity is invalid.');
    const epoch = data.ownershipEpoch;
    if (user.deviceId !== deviceId || !Number.isSafeInteger(epoch) || epoch < 1 || user.ownershipEpoch !== epoch) {
      throw new HttpError(403, 'The device identity does not match this ownership.');
    }
    const time = now();
    const backfill = data.backfill ?? [];
    if (!Array.isArray(backfill) || backfill.length > maxBackfill || backfill.some(item => !record(item))) {
      throw new HttpError(400, 'Invalid telemetry backfill.');
    }
    const samples = new Map();
    for (const payloadSample of [data, ...backfill]) {
      const sample = readSample(payloadSample, deviceId, time);
      if (sample.timestamp >= time - retentionMs) {
        const key = sampleKey(epoch, sample);
        if (!samples.has(key)) samples.set(key, sample);
      }
    }

    const ref = registryRef(db, deviceId), latest = db.collection('devices').doc(deviceId);
    return db.runTransaction(async transaction => {
      const device = (await transaction.get(ref)).data();
      verifyBootstrapProof(device, proof, 'telemetry-v1\n' + payload);
      if (!device.lanKey || device.firebaseUid !== user.uid || device.ownershipEpoch !== epoch || device.authReadyEpoch !== epoch) {
        throw new HttpError(403, 'This device pairing is no longer current.');
      }
      for (const sample of samples.values()) {
        if (device.hardwareId && device.hardwareId !== sample.status.hardwareId) {
          throw new HttpError(403, 'Telemetry hardware identity is invalid.');
        }
      }
      const candidates = await Promise.all([...samples].map(async ([key, sample]) => {
        if (sample.timestamp < (device.registeredAt ?? device.ownerSince ?? 0)) return null;
        const dedupe = ref.collection('deviceSamples').doc(key);
        return (await transaction.get(dedupe)).exists ? null : { ...sample, dedupe };
      }));
      const fresh = candidates.filter(Boolean);
      const members = deviceMembers(device);
      const activeCycleId = members[firstDeviceOwner(device)]?.activeCycleId ?? null;
      if (!fresh.length) return { accepted: true, activeCycleId };

      // Look up the cycle that was actually running at capture time, including harvested history.
      const logsByDay = new Map();
      for (const [uid, member] of Object.entries(members)) {
        const memberCycles = cycleCollection(db, uid).where('deviceId', '==', deviceId)
          .where('ownershipEpoch', '==', epoch).orderBy('startedAt', 'desc');
        await Promise.all(fresh.map(async sample => {
          if (sample.timestamp < member.joinedAt || !Object.keys(sample.readings).length) return;
          const cycles = await transaction.get(memberCycles.where('startedAt', '<=', sample.timestamp).limit(1));
          const found = cycles.docs[0];
          const cycle = found?.data();
          if (!cycle || (cycle.endedAt !== null && cycle.endedAt <= sample.timestamp)) return;
          const { date, hour } = dateTimeInZone(sample.timestamp, cycle.timeZone);
          const dayRef = found.ref.collection('days').doc(date);
          const trendSample = { ...sample, trendSlot: Math.floor(hour / trendWindowHours) };
          const group = logsByDay.get(dayRef.path);
          if (group) group.samples.push(trendSample);
          else logsByDay.set(dayRef.path, { ref: dayRef, cycle, samples: [trendSample] });
        }));
      }
      const dailyUpdates = await Promise.all([...logsByDay.values()].map(async group => {
        const previous = (await transaction.get(group.ref)).data();
        const samples = group.samples.filter(sample => sample.timestamp > (previous?.discardBefore ?? 0));
        if (!samples.length) return null;
        return { ref: group.ref, data: samples.reduce((day, sample) => appendReading(day, sample, group.cycle, deviceId, group.ref.id), previous) };
      }));

      for (const sample of fresh) {
        transaction.create(sample.dedupe, { expiresAt: new Date(time + retentionMs) });
        transaction.archiveTelemetry?.(archiveSample(deviceId, epoch, sample.dedupe.id, sample, time, 'device-upload'));
      }
      for (const update of dailyUpdates) if (update) transaction.set(update.ref, update.data);
      const newest = fresh.filter(sample => isNewer(sample, device)).sort((a, b) => b.timestamp - a.timestamp ||
        b.status.sampleSequence - a.status.sampleSequence)[0];
      if (newest) {
        transaction.update(ref, {
          hardwareId: newest.status.hardwareId, lastSeenAt: time, lastCapturedAt: newest.timestamp,
          lastBootId: newest.status.bootId, lastSampleSequence: newest.status.sampleSequence,
          lastReadIntervalMs: newest.status.readIntervalMs, lastUploadIntervalMs: newest.status.uploadIntervalMs ?? null,
        });
        transaction.set(latest, {
          ...newest.status, sampleAgeMs: time - newest.timestamp,
          device_auth_uid: user.uid, ownershipEpoch: epoch, lastUpdated: new Date(time),
        });
      }
      return { accepted: true, activeCycleId };
    });
  };
}
