import { HttpError } from '../utils/errors.js';

const detailedTrendDays = 7;
const observationIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export const sensorBounds = Object.freeze({
  temperature: [-80, 150],
  humidity: [0, 100],
  vpd: [0, 100],
  ph: [0, 14],
  tds: [0, 1000000],
  waterTemp: [-80, 150],
  waterLevel: [0, 100],
  lightIntensity: [0, 10000000],
});

export function identifier(value, label = 'Device ID') {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new HttpError(400, label + ' is invalid.');
  }
  return value;
}

export function requiredText(value, label, max = 100) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new HttpError(400, label + ' must be between 1 and ' + max + ' characters.');
  }
  return value.trim();
}

export function dateTimeInZone(time, timeZone) {
  const values = {};
  for (const part of new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(time)) values[part.type] = part.value;
  return { date: values.year + '-' + values.month + '-' + values.day, hour: Number(values.hour) };
}

function targetRanges(inputTargets) {
  if (!inputTargets || typeof inputTargets !== 'object' || Array.isArray(inputTargets)) {
    throw new HttpError(400, 'Crop targets are invalid.');
  }
  const targets = {};
  for (const [key, range] of Object.entries(inputTargets)) {
    const bounds = Object.hasOwn(sensorBounds, key) ? sensorBounds[key] : null;
    if (!bounds || !range || !Number.isFinite(range.min) || !Number.isFinite(range.max) ||
        range.min < bounds[0] || range.max > bounds[1] || range.min > range.max) {
      throw new HttpError(400, 'The target range for ' + key + ' is invalid.');
    }
    targets[key] = { min: range.min, max: range.max };
  }
  return targets;
}

function cropConfig(input, now) {
  const crop = requiredText(input?.crop, 'Crop name');
  const plantingDate = input?.plantingDate;
  const expectedDays = input?.expectedDays;
  if (expectedDays !== undefined && (!Number.isSafeInteger(expectedDays) || expectedDays < 1)) {
    throw new HttpError(400, 'Enter a positive whole number for the expected days to harvest.');
  }
  if (typeof plantingDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(plantingDate)) {
    throw new HttpError(400, 'Enter the planting date as YYYY-MM-DD.');
  }
  const planted = new Date(plantingDate + 'T00:00:00Z');
  if (!Number.isFinite(planted.getTime()) || planted.toISOString().slice(0, 10) !== plantingDate) {
    throw new HttpError(400, 'The planting date is invalid.');
  }

  const timeZone = input.timeZone ?? 'Asia/Kolkata';
  if (typeof timeZone !== 'string' || !timeZone || timeZone.length > 80) throw new HttpError(400, 'The farm time zone is invalid.');
  try {
    if (plantingDate > dateTimeInZone(now, timeZone).date) throw new HttpError(400, 'The planting date cannot be in the future.');
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'The farm time zone is invalid.');
  }

  const targets = targetRanges(input.targets ?? {});
  return { crop, plantingDate, timeZone, targets, ...(expectedDays !== undefined && { expectedDays }) };
}

export function registryRef(db, id) {
  return db.collection('deviceRegistry').doc(identifier(id));
}

function activeOwner(snapshot, uid) {
  const device = snapshot.data();
  if (!device || device.ownerUid !== uid || device.authReadyEpoch !== device.ownershipEpoch) {
    throw new HttpError(404, 'Device was not found in your account.');
  }
  return device;
}

export function cycleCollection(db, uid) {
  return db.collection('users').doc(uid).collection('deviceCycles');
}

export async function readCurrentCycle(transaction, db, device) {
  if (!device.ownerUid || !device.activeCycleId) return null;
  const ref = cycleCollection(db, device.ownerUid).doc(device.activeCycleId);
  const snapshot = await transaction.get(ref);
  const cycle = snapshot.data();
  if (!cycle || cycle.status !== 'active' || cycle.ownershipEpoch !== device.ownershipEpoch) return null;
  return { ref, cycle };
}

export function closeCurrentCycle(transaction, current, now, reason) {
  if (!current) return;
  transaction.update(current.ref, { status: 'ended', endedAt: now, endReason: reason });
}

export function createCycleService(db, { now = Date.now } = {}) {
  const requireDeviceCycle = (cycle, deviceId) => {
    if (!cycle || cycle.deviceId !== deviceId) throw new HttpError(404, 'Crop cycle was not found for this device.');
    return cycle;
  };
  const cycleRef = (uid, cycleId) => cycleCollection(db, uid).doc(identifier(cycleId, 'Crop cycle ID'));

  return {
    async listAll(uid) {
      const snapshot = await cycleCollection(db, uid).orderBy('startedAt', 'desc').limit(100).get();
      return snapshot.docs.map(doc => doc.data());
    },

    async list(uid, id) {
      const deviceId = identifier(id);
      const snapshot = await cycleCollection(db, uid).where('deviceId', '==', deviceId).orderBy('startedAt', 'desc').limit(100).get();
      return snapshot.docs.map(doc => doc.data());
    },

    async start(uid, id, input) {
      const ref = registryRef(db, id);
      const cycleRef = cycleCollection(db, uid).doc();
      const startedAt = now();
      const config = cropConfig(input, startedAt);
      return db.runTransaction(async transaction => {
        const device = activeOwner(await transaction.get(ref), uid);
        if (device.activeCycleId) throw new HttpError(409, 'Harvest or end the current crop cycle first.');
        const cycle = {
          id: cycleRef.id,
          deviceId: ref.id,
          deviceName: device.name || ref.id,
          ownershipEpoch: device.ownershipEpoch,
          ...config,
          status: 'active',
          startedAt,
          endedAt: null,
        };
        transaction.set(cycleRef, cycle);
        transaction.update(ref, { activeCycleId: cycle.id, activeCrop: cycle.crop, activeTargets: cycle.targets, activeTimeZone: cycle.timeZone });
        return cycle;
      });
    },

    async harvest(uid, id, cycleId) {
      const ref = registryRef(db, id);
      const cycleRef = cycleCollection(db, uid).doc(identifier(cycleId, 'Crop cycle ID'));
      const endedAt = now();
      return db.runTransaction(async transaction => {
        const [deviceSnapshot, cycleSnapshot] = await Promise.all([transaction.get(ref), transaction.get(cycleRef)]);
        const device = activeOwner(deviceSnapshot, uid);
        const cycle = cycleSnapshot.data();
        if (!cycle || cycle.deviceId !== ref.id || cycle.ownershipEpoch !== device.ownershipEpoch) {
          throw new HttpError(404, 'Crop cycle was not found for this device.');
        }
        if (cycle.status === 'harvested') return cycle;
        if (device.activeCycleId !== cycleId || cycle.status !== 'active') {
          throw new HttpError(409, 'Only the active crop cycle can be harvested.');
        }
        const fields = { status: 'harvested', endedAt };
        transaction.update(cycleRef, fields);
        transaction.update(ref, { activeCycleId: null, activeCrop: null, activeTargets: null, activeTimeZone: null });
        return { ...cycle, ...fields };
      });
    },

    async updateTargets(uid, id, cycleId, input) {
      const ref = registryRef(db, id);
      const expectedCycleId = identifier(cycleId, 'Crop cycle ID');
      const ownershipEpoch = input?.ownershipEpoch;
      if (!Number.isSafeInteger(ownershipEpoch) || ownershipEpoch < 1) {
        throw new HttpError(400, 'The device ownership record is invalid.');
      }
      const targets = targetRanges(input?.targets);
      return db.runTransaction(async transaction => {
        const device = activeOwner(await transaction.get(ref), uid);
        if (device.ownershipEpoch !== ownershipEpoch || device.activeCycleId !== expectedCycleId) {
          throw new HttpError(409, 'The active crop changed. Reopen the threshold editor to try again.');
        }
        const current = await readCurrentCycle(transaction, db, device);
        if (!current || current.cycle.deviceId !== ref.id) {
          throw new HttpError(409, 'The active crop changed. Reopen the threshold editor to try again.');
        }
        transaction.update(current.ref, { targets });
        transaction.update(ref, { activeTargets: targets });
        return { ...current.cycle, targets };
      });
    },

    async logs(uid, id, cycleId) {
      const deviceId = identifier(id);
      const ref = cycleRef(uid, cycleId);
      requireDeviceCycle((await ref.get()).data(), deviceId);
      const snapshot = await ref.collection('days').orderBy('dateString', 'desc').limit(365).get();
      return snapshot.docs.map((doc, index) => {
        const { totals, trendBuckets, ...log } = doc.data();
        const buckets = index < detailedTrendDays ? Object.values(trendBuckets ?? {}) : [];
        const trend = buckets.map(bucket => ({
          timestamp: bucket.lastTimestamp,
          readings: Object.fromEntries(Object.entries(bucket.totals).map(([key, value]) => [key, value.sum / value.count])),
        })).sort((left, right) => left.timestamp - right.timestamp);
        return { ...log, trend };
      });
    },

    async listObservations(uid, id, cycleId) {
      const deviceId = identifier(id);
      const ref = cycleRef(uid, cycleId);
      requireDeviceCycle((await ref.get()).data(), deviceId);
      const snapshot = await ref.collection('observations').orderBy('timestamp', 'desc').limit(365).get();
      return snapshot.docs.map(doc => doc.data());
    },

    async createObservation(uid, id, cycleId, input) {
      const deviceId = identifier(id);
      const ref = cycleRef(uid, cycleId);
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          Object.keys(input).some(key => !['id', 'notes', 'stage'].includes(key)) ||
          typeof input.id !== 'string' || !observationIdPattern.test(input.id)) {
        throw new HttpError(400, 'Invalid crop observation.');
      }
      const notes = requiredText(input.notes, 'Notes', 2000);
      const stage = input.stage === undefined || input.stage === '' ? '' : requiredText(input.stage, 'Stage', 60);
      const noteRef = ref.collection('observations').doc(input.id.toLowerCase());
      const previous = note => {
        if (!note || note.notes !== notes || note.stage !== stage) throw new HttpError(409, 'A different observation uses this ID.');
        return note;
      };
      try {
        return await db.runTransaction(async transaction => {
          const cycle = requireDeviceCycle((await transaction.get(ref)).data(), deviceId);
          const saved = (await transaction.get(noteRef)).data();
          if (saved) return previous(saved);
          const device = activeOwner(await transaction.get(registryRef(db, deviceId)), uid);
          if (cycle.status !== 'active' || device.activeCycleId !== ref.id || device.ownershipEpoch !== cycle.ownershipEpoch) {
            throw new HttpError(409, 'This crop cycle is no longer active.');
          }
          const time = now();
          const observation = { id: noteRef.id, deviceId, cycleId: ref.id, ownershipEpoch: cycle.ownershipEpoch,
            notes, stage, timestamp: new Date(time).toISOString(), dateString: dateTimeInZone(time, cycle.timeZone).date };
          transaction.create(noteRef, observation);
          return observation;
        });
      } catch (error) {
        if (error?.code !== 'already-exists') throw error;
        return previous((await noteRef.get()).data());
      }
    },
  };
}
