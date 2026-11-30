import { createCipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getAuth } from './firebase.js';
import { closeCurrentCycle, createCycleService, identifier, readCurrentCycle, registryRef, requiredText } from './deviceCycles.js';
import { createDeviceTelemetryService } from './deviceTelemetry.js';
import { HttpError } from '../utils/errors.js';

const claimTtl = 120_000;
const authLeaseTtl = 30_000;
const keyPattern = /^[a-f0-9]{64}$/;
const claimPattern = /^[a-f0-9]{32}$/;
const challengePattern = /^[a-f0-9]{32,64}$/;
const secret = bytes => randomBytes(bytes).toString('hex');
export const deviceFirebaseUid = deviceId => 'hygrow-device-' + createHash('sha256').update(deviceId).digest('hex');

export function verifyBootstrapProof(device, proof, message) {
  if (!device || !keyPattern.test(device.bootstrapKey || '') || typeof proof !== 'string' || !keyPattern.test(proof)) {
    throw new HttpError(401, 'Invalid device proof.');
  }
  const expected = createHmac('sha256', Buffer.from(device.bootstrapKey, 'hex')).update(message).digest();
  if (!timingSafeEqual(expected, Buffer.from(proof, 'hex'))) throw new HttpError(401, 'Invalid device proof.');
}

function sealClaim(deviceId, bootstrapKey, claim) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(bootstrapKey, 'hex'), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ deviceId, ...claim }), 'utf8'), cipher.final()]);
  return {
    claimId: claim.claimId,
    pairingKey: claim.pairingKey,
    sealed: { iv: iv.toString('hex'), ciphertext: ciphertext.toString('hex'), tag: cipher.getAuthTag().toString('hex') },
  };
}

function ownerDevice(id, data) {
  return {
    deviceId: id,
    name: data.name || 'HyGrow-' + id.slice(-4).toUpperCase(),
    hardwareId: data.hardwareId || null,
    ownershipEpoch: data.ownershipEpoch,
    firebaseUid: data.firebaseUid,
    lanKey: data.lanKey,
    activeCycleId: data.activeCycleId || null,
    activeCrop: data.activeCrop || null,
    activeTargets: data.activeTargets || null,
    timeZone: data.activeTimeZone || null,
    lastSeenAt: data.lastSeenAt ?? null,
  };
}

function assertOwner(device, uid) {
  if (!device || device.ownerUid !== uid) throw new HttpError(404, 'Device was not found in your account.');
}

function reportTimeRemaining(device, now) {
  if (!Number.isFinite(device.lastCapturedAt) || !(device.lastSampleSequence > 0)) return 0;
  const windowMs = Math.max(30_000, 3 * (device.lastReadIntervalMs ?? 0), 3 * (device.lastUploadIntervalMs ?? 0));
  return Math.min(windowMs, Math.max(0, device.lastCapturedAt + windowMs - now));
}

function currentClaim(device, claimId) {
  if (!device?.ownerUid || device.completedClaimId !== claimId) throw new HttpError(409, 'This setup attempt is no longer current.');
}

async function createAuthDevice(auth, uid) {
  try {
    return await auth.getUser(uid);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    try {
      return await auth.createUser({ uid, disabled: false });
    } catch (createError) {
      if (createError.code !== 'auth/uid-already-exists') throw createError;
      return await auth.getUser(uid);
    }
  }
}

export function createDeviceSetupService(db, { now = Date.now, authProvider = getAuth, deviceCredentials } = {}) {
  const cycles = createCycleService(db, { now });
  const telemetry = createDeviceTelemetryService(db, { now, verifyBootstrapProof });
  const latestRef = id => db.collection('devices').doc(id);

  async function reserve(uid, input) {
    const deviceId = identifier(input?.deviceId);
    const { resetCounter, challenge, proof } = input;
    if (!Number.isSafeInteger(resetCounter) || resetCounter < 0 || typeof challenge !== 'string' || !challengePattern.test(challenge)) {
      throw new HttpError(400, 'Invalid device challenge.');
    }
    const ref = registryRef(db, deviceId);
    const { bootstrapKey, claim } = await db.runTransaction(async transaction => {
      const device = (await transaction.get(ref)).data();
      verifyBootstrapProof(device, proof, 'pair-v1\n' + deviceId + '\n' + resetCounter + '\n' + challenge);
      const time = now();
      const previousReset = device.resetCounter ?? -1;
      if (resetCounter < (device.highestResetCounter ?? previousReset)) {
        throw new HttpError(409, 'This device reset challenge is no longer current.');
      }
      const sameOwner = device.ownerUid === uid && resetCounter === previousReset;
      if (!sameOwner && resetCounter <= previousReset) {
        throw new HttpError(409, 'This device already has an owner. Hold BOOT to reset ownership before pairing.');
      }
      if (device.authLease?.expiresAt > time) throw new HttpError(409, 'This device is finishing setup. Try again shortly.');
      const pending = device.pendingClaim;
      if (pending?.expiresAt > time && pending.resetCounter >= resetCounter) {
        if (pending.ownerUid === uid && pending.resetCounter === resetCounter && pending.challenge === challenge) {
          return { bootstrapKey: device.bootstrapKey, claim: pending };
        }
        throw new HttpError(409, 'This device is being set up in another session. Try again shortly.');
      }
      if (challenge === device.completedChallenge) throw new HttpError(409, 'Scan for a fresh device challenge.');

      const claim = {
        claimId: secret(16),
        pairingKey: secret(32),
        lanKey: sameOwner ? device.lanKey : secret(32),
        ownerUid: uid,
        ownershipEpoch: sameOwner ? device.ownershipEpoch : (device.ownershipEpoch || 0) + 1,
        resetCounter,
        challenge,
        expiresAt: time + claimTtl,
      };
      const ownershipWasReset = resetCounter > previousReset && !!device.ownerUid;
      const current = ownershipWasReset ? await readCurrentCycle(transaction, db, device) : null;
      if (ownershipWasReset) {
        closeCurrentCycle(transaction, current, time, 'ownership_reset');
        transaction.set(latestRef(deviceId), {
          deviceId, owner_uid: null, ownershipEpoch: device.ownershipEpoch, status: 'Unpaired',
        });
      }
      transaction.update(ref, {
        pendingClaim: claim,
        highestResetCounter: resetCounter,
        ...(ownershipWasReset && {
          ownerUid: null, lanKey: null, activeCycleId: null, activeCrop: null, activeTargets: null,
          activeTimeZone: null, completedClaimId: null,
        }),
      });
      return { bootstrapKey: device.bootstrapKey, claim };
    });
    return sealClaim(deviceId, bootstrapKey, claim);
  }

  async function finalize(deviceId, claimId, proof) {
    const ref = registryRef(db, deviceId);
    return db.runTransaction(async transaction => {
      const device = (await transaction.get(ref)).data();
      verifyBootstrapProof(device, proof, 'complete-v1\n' + deviceId + '\n' + claimId);
      if (device.completedClaimId === claimId) {
        currentClaim(device, claimId);
        return device;
      }

      const pending = device.pendingClaim;
      const time = now();
      if (!pending || pending.claimId !== claimId || pending.expiresAt <= time) {
        throw new HttpError(409, 'The device setup attempt expired. Scan for the board again.');
      }

      const transfers = pending.ownershipEpoch !== device.ownershipEpoch;
      const current = transfers ? await readCurrentCycle(transaction, db, device) : null;
      if (transfers) {
        closeCurrentCycle(transaction, current, time, 'ownership_reset');
        // Never expose a previous owner's last reading to a new owner.
        transaction.set(latestRef(deviceId), {
          deviceId, owner_uid: pending.ownerUid, ownershipEpoch: pending.ownershipEpoch, status: 'Waiting for readings',
        });
      }

      const fields = {
        firebaseUid: deviceFirebaseUid(deviceId),
        ownerUid: pending.ownerUid,
        ownershipEpoch: pending.ownershipEpoch,
        resetCounter: pending.resetCounter,
        lanKey: pending.lanKey,
        pendingClaim: null,
        completedClaimId: pending.claimId,
        completedChallenge: pending.challenge,
        ...(transfers && {
          activeCycleId: null,
          activeCrop: null,
          activeTargets: null,
          activeTimeZone: null,
          ownerSince: time,
          name: device.defaultName || 'HyGrow-' + deviceId.slice(-4).toUpperCase(),
          lastSeenAt: null,
          lastCapturedAt: null,
          lastReadIntervalMs: null,
          lastUploadIntervalMs: null,
          lastBootId: null,
          lastSampleSequence: null,
          authLease: null,
          authReadyEpoch: null,
          requiresRevocation: Boolean(device.firebaseUid),
        }),
      };
      transaction.update(ref, fields);
      return { ...device, ...fields };
    });
  }

  async function issueCredentials(deviceId, claimId, { firebaseUid, ownershipEpoch }) {
    const auth = await authProvider();
    const ref = registryRef(db, deviceId);
    const leaseId = secret(16);
    const needsPreparation = await db.runTransaction(async transaction => {
      const device = (await transaction.get(ref)).data();
      currentClaim(device, claimId);
      if (device.ownershipEpoch !== ownershipEpoch) throw new HttpError(409, 'This device ownership changed. Start setup again.');
      if (device.authReadyEpoch === ownershipEpoch) return null;
      const time = now();
      if (device.authLease?.expiresAt > time) throw new HttpError(503, 'Device identity setup is in progress.');
      transaction.update(ref, { authLease: { id: leaseId, expiresAt: time + authLeaseTtl } });
      return { requiresRevocation: device.requiresRevocation === true };
    });
    const claims = { hygrowDevice: true, deviceId, ownershipEpoch };

    if (needsPreparation) {
      try {
        await createAuthDevice(auth, firebaseUid);
        if (needsPreparation.requiresRevocation) await auth.revokeRefreshTokens(firebaseUid);
        // Persistent claims also survive Identity Toolkit refresh exchanges.
        await auth.setCustomUserClaims(firebaseUid, claims);
        await db.runTransaction(async transaction => {
          const device = (await transaction.get(ref)).data();
          currentClaim(device, claimId);
          if (device.ownershipEpoch !== ownershipEpoch || device.authLease?.id !== leaseId) {
            throw new HttpError(409, 'This device ownership changed. Start setup again.');
          }
          transaction.update(ref, { authReadyEpoch: ownershipEpoch, requiresRevocation: false, authLease: null });
        });
      } catch (error) {
        await db.runTransaction(async transaction => {
          const device = (await transaction.get(ref)).data();
          if (device?.authLease?.id === leaseId) transaction.update(ref, { authLease: null });
        });
        throw error;
      }
    }
    const device = (await ref.get()).data();
    currentClaim(device, claimId);
    if (device.ownershipEpoch !== ownershipEpoch || device.authReadyEpoch !== ownershipEpoch) {
      throw new HttpError(409, 'This device ownership changed. Start setup again.');
    }
    return { deviceId, ownershipEpoch, firebaseUid, customToken: await auth.createCustomToken(firebaseUid, claims) };
  }

  return {
    claim: reserve,
    async complete(input) {
      const deviceId = identifier(input?.deviceId);
      const { claimId, proof } = input;
      if (typeof claimId !== 'string' || !claimPattern.test(claimId)) throw new HttpError(400, 'Invalid setup attempt.');
      const device = await finalize(deviceId, claimId, proof);
      if (!deviceCredentials) return issueCredentials(deviceId, claimId, device);
      const { firebaseUid, ownershipEpoch } = device;
      await db.runTransaction(async transaction => {
        const ref = registryRef(db, deviceId);
        const current = (await transaction.get(ref)).data();
        currentClaim(current, claimId);
        if (current.ownershipEpoch !== ownershipEpoch) throw new HttpError(409, 'Device ownership changed.');
        transaction.update(ref, { authReadyEpoch: ownershipEpoch, requiresRevocation: false, authLease: null });
      });
      return { deviceId, ownershipEpoch, firebaseUid, ...deviceCredentials.issue(deviceId, ownershipEpoch, firebaseUid) };
    },
    async renew(input) {
      if (!deviceCredentials) throw new HttpError(404, 'Device credential endpoint unavailable.');
      const deviceId = identifier(input?.deviceId);
      const { ownershipEpoch, timestamp, proof } = input;
      if (!Number.isSafeInteger(ownershipEpoch) || ownershipEpoch < 1 || !Number.isSafeInteger(timestamp)
        || Math.abs(now() - timestamp) > 120_000) throw new HttpError(401, 'Invalid device credential request.');
      const device = (await registryRef(db, deviceId).get()).data();
      verifyBootstrapProof(device, proof, 'token-v1\n' + deviceId + '\n' + ownershipEpoch + '\n' + timestamp);
      if (!device.ownerUid || device.ownershipEpoch !== ownershipEpoch || device.authReadyEpoch !== ownershipEpoch) {
        throw new HttpError(403, 'Device ownership is no longer current.');
      }
      return deviceCredentials.issue(deviceId, ownershipEpoch, device.firebaseUid);
    },
    async latest(uid, id) {
      const deviceId = identifier(id);
      return db.runTransaction(async transaction => {
        const device = (await transaction.get(registryRef(db, deviceId))).data();
        assertOwner(device, uid);
        const latest = (await transaction.get(latestRef(deviceId))).data();
        return latest?.ownershipEpoch === device.ownershipEpoch && latest?.owner_uid === uid ? latest : null;
      });
    },
    async devices(uid) {
      const snapshot = await db.collection('deviceRegistry').where('ownerUid', '==', uid).limit(100).get();
      return snapshot.docs.flatMap(doc => {
        const device = doc.data();
        return device.authReadyEpoch === device.ownershipEpoch ? [ownerDevice(doc.id, device)] : [];
      });
    },
    async presence(uid) {
      const snapshot = await db.collection('deviceRegistry').where('ownerUid', '==', uid).limit(100).get();
      const time = now();
      return snapshot.docs.flatMap(doc => {
        const device = doc.data();
        if (device.authReadyEpoch !== device.ownershipEpoch) return [];
        return [{ deviceId: doc.id, ownershipEpoch: device.ownershipEpoch, remainingMs: reportTimeRemaining(device, time) }];
      });
    },
    async rename(uid, id, input) {
      const ref = registryRef(db, id);
      const name = requiredText(input?.name, 'Device name', 60);
      return db.runTransaction(async transaction => {
        const device = (await transaction.get(ref)).data();
        assertOwner(device, uid);
        transaction.update(ref, { name });
        return ownerDevice(ref.id, { ...device, name });
      });
    },
    async release(uid, id) {
      const ref = registryRef(db, id);
      await db.runTransaction(async transaction => {
        const device = (await transaction.get(ref)).data();
        assertOwner(device, uid);
        if (device.authLease?.expiresAt > now()) throw new HttpError(409, 'Finish setting up the device before removing it.');
        const current = await readCurrentCycle(transaction, db, device);
        closeCurrentCycle(transaction, current, now(), 'device_removed');
        transaction.update(ref, {
          ownerUid: null, lanKey: null, activeCycleId: null, activeCrop: null, activeTargets: null,
          activeTimeZone: null, pendingClaim: null, completedClaimId: null,
        });
        transaction.set(latestRef(ref.id), {
          deviceId: ref.id, owner_uid: null, ownershipEpoch: device.ownershipEpoch, status: 'Unpaired',
        });
      });
      return { released: true };
    },
    telemetry,
    listAllCycles: cycles.listAll,
    listCycles: cycles.list,
    startCycle: cycles.start,
    updateCycleTargets: cycles.updateTargets,
    harvestCycle: cycles.harvest,
    logs: cycles.logs,
    listObservations: cycles.listObservations,
    createObservation: cycles.createObservation,
  };
}
