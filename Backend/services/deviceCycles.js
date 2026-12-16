import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from '../utils/errors.js';
import { prepareImageUpload } from '../utils/imageUpload.js';
import { emptyCrop, requireDeviceMember, updateDeviceMember } from './deviceAccess.js';
import { LIGHT_SENSOR_MAX } from '../utils/cropTargets.js';
import { estimateStageFields } from '../utils/cropStages.js';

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

function targetRanges(inputTargets, period) {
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
    const { min, max, warningMin, warningMax } = range;
    const hasWarning = warningMin !== undefined || warningMax !== undefined;
    if (hasWarning && (!Number.isFinite(warningMin) || !Number.isFinite(warningMax) ||
        warningMin < bounds[0] || warningMin > min || warningMax < max || warningMax > bounds[1])) {
      throw new HttpError(400, 'The warning limits for ' + key + ' are invalid.');
    }
    if (period && key === 'lightIntensity' && (max > LIGHT_SENSOR_MAX || warningMax > LIGHT_SENSOR_MAX ||
        (period === 'day' ? max !== LIGHT_SENSOR_MAX : min !== 0))) {
      throw new HttpError(400, 'Light targets must use the 0–3,500 lux sensor range and the correct side for day or night.');
    }
    if (period && key === 'waterLevel' && max !== 100) {
      throw new HttpError(400, 'Water level targets can only warn for low water.');
    }
    targets[key] = { min, max, ...(hasWarning && { warningMin, warningMax }) };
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

  const scheduled = input.nightTargets !== undefined;
  const targets = targetRanges(input.targets ?? {}, scheduled ? 'day' : undefined);
  const nightTargets = scheduled ? targetRanges(input.nightTargets, 'night') : null;
  return { crop, plantingDate, timeZone, targets, nightTargets, ...(expectedDays !== undefined && { expectedDays }) };
}

export function registryRef(db, id) {
  return db.collection('deviceRegistry').doc(identifier(id));
}

export function cycleCollection(db, uid) {
  return db.collection('users').doc(uid).collection('deviceCycles');
}

export async function readCurrentCycle(transaction, db, uid, member, epoch) {
  if (!member.activeCycleId) return null;
  const ref = cycleCollection(db, uid).doc(member.activeCycleId);
  const snapshot = await transaction.get(ref);
  const cycle = snapshot.data();
  if (!cycle || cycle.status !== 'active' || cycle.ownershipEpoch !== epoch) return null;
  return { ref, cycle };
}

export function closeCurrentCycle(transaction, current, now, reason) {
  if (!current) return;
  transaction.update(current.ref, { status: 'ended', endedAt: now, endReason: reason });
}

export function createCycleService(db, { now = Date.now, latestTelemetrySample } = {}) {
  const requireDeviceCycle = (cycle, deviceId) => {
    if (!cycle || cycle.deviceId !== deviceId) throw new HttpError(404, 'Crop cycle was not found for this device.');
    return cycle;
  };
  const cycleRef = (uid, cycleId) => cycleCollection(db, uid).doc(identifier(cycleId, 'Crop cycle ID'));
  async function recordsWithStages(cycle, query) {
    const missingStage = record => typeof record.stage === 'string' && record.stage.trim()
      ? null : estimateStageFields(cycle, record.dateString);
    const snapshot = await query.get();
    const existing = snapshot.docs.map(doc => doc.data());
    if (!existing.some(missingStage)) return existing;

    // Re-read inside the transaction to keep edits made after the initial read.
    return db.runTransaction(async transaction => {
      const fresh = await transaction.get(query);
      return fresh.docs.map(doc => {
        const record = doc.data();
        const estimate = missingStage(record);
        if (estimate) transaction.update(doc.ref, estimate);
        return estimate ? { ...record, ...estimate } : record;
      });
    });
  }

  function publicObservation(uid, note, expiresAt) {
    const { photoHash, photoVersion, ...observation } = note;
    return expiresAt !== undefined ? {
      ...observation,
      imageUrl: 'hygrow-crop-photo:' + [uid, note.deviceId, note.cycleId, note.id, ...(photoVersion ? [photoVersion] : [])].join('/'),
      ...(expiresAt && { photoExpiresAt: expiresAt }),
    } : observation;
  }

  return {
    async listAll(uid, include) {
      const requestedId = include === undefined ? null : identifier(include, 'Crop cycle ID');
      const snapshot = await cycleCollection(db, uid).orderBy('startedAt', 'desc').limit(100).get();
      const cycles = snapshot.docs.map(doc => doc.data());
      if (requestedId && !cycles.some(cycle => cycle.id === requestedId)) {
        const older = await cycleCollection(db, uid).doc(requestedId).get();
        if (older.exists) cycles.push(older.data());
      }
      return cycles;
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
      const replacing = input?.replaceCycleId === undefined ? null : identifier(input.replaceCycleId, 'Crop cycle ID');
      return db.runTransaction(async transaction => {
        const device = (await transaction.get(ref)).data();
        const member = requireDeviceMember(device, uid);
        if (replacing) {
          const current = member.activeCycleId === replacing
            ? await readCurrentCycle(transaction, db, uid, member, device.ownershipEpoch) : null;
          if (!current || current.cycle.deviceId !== ref.id) {
            throw new HttpError(409, 'The active crop changed. Reopen Manage devices and try again.');
          }
          closeCurrentCycle(transaction, current, startedAt, 'crop-replaced');
        } else if (member.activeCycleId) {
          throw new HttpError(409, 'Harvest or end the current crop cycle first.');
        }
        const cycle = {
          id: cycleRef.id,
          deviceId: ref.id,
          deviceName: member.name || ref.id,
          ownershipEpoch: device.ownershipEpoch,
          ...config,
          status: 'active',
          startedAt,
          endedAt: null,
        };
        transaction.set(cycleRef, cycle);
        updateDeviceMember(transaction, ref, device, uid, {
          activeCycleId: cycle.id, activeCrop: cycle.crop, activeTargets: cycle.targets, activeNightTargets: cycle.nightTargets,
          activeTargetRevision: 0, activeTimeZone: cycle.timeZone,
        });
        return cycle;
      });
    },

    async harvest(uid, id, cycleId) {
      const ref = registryRef(db, id);
      const cycleRef = cycleCollection(db, uid).doc(identifier(cycleId, 'Crop cycle ID'));
      const endedAt = now();
      return db.runTransaction(async transaction => {
        const [deviceSnapshot, cycleSnapshot] = await Promise.all([transaction.get(ref), transaction.get(cycleRef)]);
        const device = deviceSnapshot.data();
        const member = requireDeviceMember(device, uid);
        const cycle = cycleSnapshot.data();
        if (!cycle || cycle.deviceId !== ref.id || cycle.ownershipEpoch !== device.ownershipEpoch) {
          throw new HttpError(404, 'Crop cycle was not found for this device.');
        }
        if (cycle.status === 'harvested') return cycle;
        if (member.activeCycleId !== cycleId || cycle.status !== 'active') {
          throw new HttpError(409, 'Only the active crop cycle can be harvested.');
        }
        const fields = { status: 'harvested', endedAt };
        transaction.update(cycleRef, fields);
        updateDeviceMember(transaction, ref, device, uid, emptyCrop);
        return { ...cycle, ...fields };
      });
    },

    async updateTargets(uid, id, cycleId, input) {
      const ref = registryRef(db, id);
      const expectedCycleId = identifier(cycleId, 'Crop cycle ID');
      const ownershipEpoch = input?.ownershipEpoch;
      if (!Number.isSafeInteger(ownershipEpoch) || ownershipEpoch < 1) {
        throw new HttpError(400, 'The device pairing record is invalid.');
      }
      const scheduled = input?.nightTargets !== undefined;
      const targets = targetRanges(input?.targets, scheduled ? 'day' : undefined);
      const nightTargets = scheduled ? targetRanges(input.nightTargets, 'night') : null;
      return db.runTransaction(async transaction => {
        const device = (await transaction.get(ref)).data();
        const member = requireDeviceMember(device, uid);
        if (device.ownershipEpoch !== ownershipEpoch || member.activeCycleId !== expectedCycleId) {
          throw new HttpError(409, 'The active crop changed. Reopen the threshold editor to try again.');
        }
        const current = await readCurrentCycle(transaction, db, uid, member, device.ownershipEpoch);
        if (!current || current.cycle.deviceId !== ref.id) {
          throw new HttpError(409, 'The active crop changed. Reopen the threshold editor to try again.');
        }
        const previous = current.cycle.targetRevision ?? 0;
        if (input.targetRevision !== undefined && input.targetRevision !== previous) {
          throw new HttpError(409, 'The crop thresholds changed. Review a new preview before applying changes.');
        }
        const targetRevision = previous + 1;
        transaction.update(current.ref, { targets, nightTargets, targetRevision });
        updateDeviceMember(transaction, ref, device, uid, { activeTargets: targets, activeNightTargets: nightTargets, activeTargetRevision: targetRevision });
        return { ...current.cycle, targets, nightTargets, targetRevision };
      });
    },

    async logs(uid, id, cycleId, limit = 365) {
      const deviceId = identifier(id);
      const ref = cycleRef(uid, cycleId);
      const cycle = requireDeviceCycle((await ref.get()).data(), deviceId);
      const logs = await recordsWithStages(cycle, ref.collection('days').orderBy('dateString', 'desc').limit(limit));
      return logs.map(({ totals, trendBuckets, discardBefore, ...log }, index) => {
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
      const cycle = requireDeviceCycle((await ref.get()).data(), deviceId);
      const notes = await recordsWithStages(cycle, ref.collection('observations').orderBy('timestamp', 'desc').limit(365));
      const ids = notes.filter(note => note.photoHash).map(note => note.id);
      const photoDates = ids.length ? await db.cropPhotoDates(uid, deviceId, ref.id, ids, new Date(now())) : new Map();
      return notes.map(note => publicObservation(uid, note, photoDates.get(note.id)));
    },

    async observationPhoto(uid, id, cycleId, observationId) {
      if (typeof observationId !== 'string' || !observationIdPattern.test(observationId)) throw new HttpError(404, 'Photo unavailable.');
      const photo = await db.cropPhoto(uid, identifier(id), identifier(cycleId, 'Crop cycle ID'), observationId, new Date(now()));
      if (!photo) throw new HttpError(404, 'This photo is unavailable or has expired.');
      return { mimeType: photo.mime_type, imageBase64: photo.image_bytes.toString('base64') };
    },

    async createObservation(uid, id, cycleId, input) {
      const deviceId = identifier(id);
      const ref = cycleRef(uid, cycleId);
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          Object.keys(input).some(key => !['id', 'notes', 'stage', 'imageBase64', 'permanentPhoto', 'dateString'].includes(key)) ||
          (input.permanentPhoto !== undefined && typeof input.permanentPhoto !== 'boolean') ||
          (input.dateString !== undefined && (typeof input.dateString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.dateString))) ||
          typeof input.id !== 'string' || !observationIdPattern.test(input.id)) {
        throw new HttpError(400, 'Invalid crop observation.');
      }
      const hasImage = Object.hasOwn(input, 'imageBase64');
      if (hasImage && !db.cropPhoto) throw new HttpError(400, 'Photo uploads are unavailable.');
      const photo = hasImage ? await prepareImageUpload(input.imageBase64) : null;
      const bytes = photo?.bytes;
      const photoHash = photo?.sourceHash;
      const notes = bytes && (input.notes === undefined || (typeof input.notes === 'string' && !input.notes.trim()))
        ? '' : requiredText(input.notes, 'Notes', 2000);
      const stage = input.stage === undefined || input.stage === '' ? '' : requiredText(input.stage, 'Stage', 60);
      const noteRef = ref.collection('observations').doc(input.id.toLowerCase());
      const previous = note => {
        const submittedStage = note?.stageSource === 'estimated' ? '' : note?.stage ?? '';
        if (!note || note.notes !== notes || submittedStage !== stage || note.photoHash !== photoHash ||
            (input.dateString !== undefined && input.dateString !== note.dateString)) {
          throw new HttpError(409, 'A different observation uses this ID.');
        }
        return note;
      };
      try {
        const note = await db.runTransaction(async transaction => {
          const cycle = requireDeviceCycle((await transaction.get(ref)).data(), deviceId);
          const saved = (await transaction.get(noteRef)).data();
          if (saved) return previous(saved);
          const time = now();
          const dateString = input.dateString ?? dateTimeInZone(time, cycle.timeZone).date;
          if (input.dateString !== undefined) {
            const day = (await transaction.get(ref.collection('days').doc(dateString))).data();
            const existing = await transaction.get(ref.collection('observations').where('dateString', '==', dateString).limit(1));
            if (!day?.dateString && !existing.docs.length) throw new HttpError(404, 'This log day is unavailable.');
          } else {
            const device = (await transaction.get(registryRef(db, deviceId))).data();
            const member = requireDeviceMember(device, uid);
            if (cycle.status !== 'active' || member.activeCycleId !== ref.id || device.ownershipEpoch !== cycle.ownershipEpoch) {
              throw new HttpError(409, 'This crop cycle is no longer active.');
            }
          }
          const estimated = stage ? null : estimateStageFields(cycle, dateString);
          const observation = { id: noteRef.id, deviceId, cycleId: ref.id, ownershipEpoch: cycle.ownershipEpoch,
            ...(photoHash && { photoHash }), notes, stage, ...estimated, timestamp: new Date(time).toISOString(), dateString };
          transaction.create(noteRef, observation);
          if (bytes) transaction.createCropPhoto({
            uid, deviceId, cycleId: ref.id, observationId: observation.id, mimeType: photo.mimeType,
            bytes, createdAt: new Date(time), permanent: input.permanentPhoto === true,
          });
          return observation;
        });
        const dates = bytes ? await db.cropPhotoDates(uid, deviceId, ref.id, [note.id], new Date(now())) : new Map();
        return publicObservation(uid, note, dates.get(note.id));
      } catch (error) {
        if (error?.code !== 'already-exists') throw error;
        const note = previous((await noteRef.get()).data());
        const dates = bytes ? await db.cropPhotoDates(uid, deviceId, ref.id, [note.id], new Date(now())) : new Map();
        return publicObservation(uid, note, dates.get(note.id));
      }
    },

    async changeObservation(uid, id, cycleId, observationId, input) {
      const deviceId = identifier(id);
      const ref = cycleRef(uid, cycleId);
      if (typeof observationId !== 'string' || !observationIdPattern.test(observationId)) throw new HttpError(404, 'Log not found.');
      const noteRef = ref.collection('observations').doc(observationId.toLowerCase());
      const deleting = input === undefined;
      if (!deleting && (!input || Array.isArray(input) || typeof input !== 'object' ||
        Object.keys(input).some(key => !['notes', 'stage', 'imageBase64'].includes(key)))) throw new HttpError(400, 'Invalid crop observation.');
      const removePhoto = !deleting && input.imageBase64 === null;
      const photo = !deleting && !removePhoto && Object.hasOwn(input, 'imageBase64') ? await prepareImageUpload(input.imageBase64) : null;
      const bytes = photo?.bytes;
      const note = await db.runTransaction(async transaction => {
        const cycle = requireDeviceCycle((await transaction.get(ref)).data(), deviceId);
        const saved = (await transaction.get(noteRef)).data();
        if (!saved) {
          if (deleting) return null;
          throw new HttpError(404, 'Log not found.');
        }
        if (deleting) {
          transaction.delete(noteRef);
          transaction.deleteCropPhoto(uid, deviceId, ref.id, noteRef.id);
          return null;
        }
        const notes = input.notes === '' ? '' : requiredText(input.notes, 'Notes', 2000);
        const stage = input.stage === '' ? '' : requiredText(input.stage, 'Stage', 60);
        if (!notes && !bytes && (!saved.photoHash || removePhoto) && !saved.readings) {
          if (!removePhoto) throw new HttpError(400, 'Add notes or a photo.');
          transaction.delete(noteRef);
          transaction.deleteCropPhoto(uid, deviceId, ref.id, noteRef.id);
          return null;
        }
        const { stageSource, stageDay, ...record } = saved;
        const updated = { ...record, notes, stage, ...(stage ? {} : estimateStageFields(cycle, saved.dateString)),
          ...(bytes && { photoHash: photo.sourceHash, photoVersion: randomUUID() }) };
        if (bytes) transaction.createCropPhoto({ uid, deviceId, cycleId: ref.id, observationId: noteRef.id,
          bytes, mimeType: photo.mimeType, createdAt: new Date(now()), permanent: true });
        if (removePhoto) {
          delete updated.photoHash;
          delete updated.photoVersion;
          transaction.deleteCropPhoto(uid, deviceId, ref.id, noteRef.id);
        }
        transaction.set(noteRef, updated);
        return updated;
      });
      if (!note) return null;
      const dates = note.photoHash ? await db.cropPhotoDates(uid, deviceId, ref.id, [note.id], new Date(now())) : new Map();
      return publicObservation(uid, note, dates.get(note.id));
    },

    async saveLatestReadings(uid, id, cycleId) {
      const deviceId = identifier(id);
      const ref = cycleRef(uid, cycleId);
      return db.runTransaction(async transaction => {
        const cycle = requireDeviceCycle((await transaction.get(ref)).data(), deviceId);
        const device = (await transaction.get(registryRef(db, deviceId))).data();
        const member = requireDeviceMember(device, uid);
        if (cycle.status !== 'active' || member.activeCycleId !== ref.id || device.ownershipEpoch !== cycle.ownershipEpoch) {
          throw new HttpError(409, 'Open your active crop to save current readings.');
        }
        const time = now();
        const sample = latestTelemetrySample?.((await transaction.get(db.collection('devices').doc(deviceId))).data(), time);
        if (!sample || sample.deviceId !== deviceId || sample.ownershipEpoch !== cycle.ownershipEpoch ||
            sample.capturedAt < cycle.startedAt || time - sample.capturedAt > 15 * 60_000 || !Object.keys(sample.readings).length) {
          throw new HttpError(409, 'No recent device readings are available to save.');
        }
        const dateString = dateTimeInZone(sample.capturedAt, cycle.timeZone).date;
        const day = (await transaction.get(ref.collection('days').doc(dateString))).data();
        if (sample.capturedAt <= (day?.discardBefore ?? 0)) throw new HttpError(409, 'Wait for a new reading after deleting this day.');
        const hash = createHash('sha256').update(JSON.stringify([uid, ref.id, sample.sampleId])).digest('hex');
        const key = hash.slice(0, 8) + '-' + hash.slice(8, 12) + '-4' + hash.slice(13, 16) + '-8' + hash.slice(17, 20) + '-' + hash.slice(20, 32);
        const observation = ref.collection('observations').doc(key);
        if (!(await transaction.get(observation)).data()) transaction.create(observation, {
          id: key, deviceId, cycleId: ref.id, ownershipEpoch: cycle.ownershipEpoch, dateString,
          timestamp: new Date(sample.capturedAt).toISOString(), notes: '', stage: '', readings: sample.readings,
        });
        return { dateString };
      });
    },

    async deleteLogDay(uid, id, cycleId, dateString) {
      const deviceId = identifier(id);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) throw new HttpError(400, 'Invalid log date.');
      const ref = cycleRef(uid, cycleId);
      await db.runTransaction(async transaction => {
        requireDeviceCycle((await transaction.get(ref)).data(), deviceId);
        const dayRef = ref.collection('days').doc(dateString);
        const day = (await transaction.get(dayRef)).data();
        const { docs } = await transaction.get(ref.collection('observations').where('dateString', '==', dateString));
        if (!day?.dateString && !docs.length) return;
        transaction.set(dayRef, { discardBefore: now() });
        for (const document of docs) {
          transaction.delete(document.ref);
          if (document.data().photoHash) transaction.deleteCropPhoto(uid, deviceId, ref.id, document.ref.id);
        }
      });
    },
  };
}
