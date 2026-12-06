import { createCipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getAuth } from './firebase.js';
import { closeCurrentCycle, createCycleService, identifier, readCurrentCycle, registryRef, requiredText } from './deviceCycles.js';
import { createDeviceTelemetryService } from './deviceTelemetry.js';
import { deviceMembers, firstDeviceOwner, memberFields, requireDeviceMember, updateDeviceMember } from './deviceAccess.js';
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

function sealClaim(deviceId, bootstrapKey, pending) {
  const { accountUid, pairingIdentity, ...claim } = pending;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(bootstrapKey, 'hex'), iv);
  // Existing firmware compares this wire field to the identifier saved during its first pairing.
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ deviceId, ...claim, ownerUid: pairingIdentity ?? claim.ownerUid }), 'utf8'), cipher.final()]);
  return {
    claimId: claim.claimId,
    pairingKey: claim.pairingKey,
    sealed: { iv: iv.toString('hex'), ciphertext: ciphertext.toString('hex'), tag: cipher.getAuthTag().toString('hex') },
  };
}

function pairedDevice(id, data, member) {
  return {
    deviceId: id,
    name: member.name || data.defaultName || 'HyGrow-' + id.slice(-4).toUpperCase(),
    hardwareId: data.hardwareId || null,
    ownershipEpoch: data.ownershipEpoch,
    firebaseUid: data.firebaseUid,
    lanKey: data.lanKey,
    activeCycleId: member.activeCycleId || null,
    activeCrop: member.activeCrop || null,
    activeTargets: member.activeTargets || null,
    activeNightTargets: member.activeNightTargets ?? null,
    activeTargetRevision: member.activeTargetRevision ?? 0,
    timeZone: member.activeTimeZone || null,
    lastSeenAt: data.lastSeenAt ?? null,
  };
}

function reportTimeRemaining(device, now) {
  if (!Number.isFinite(device.lastCapturedAt) || !(device.lastSampleSequence > 0)) return 0;
  const windowMs = Math.max(30_000, 3 * (device.lastReadIntervalMs ?? 0), 3 * (device.lastUploadIntervalMs ?? 0));
  return Math.min(windowMs, Math.max(0, device.lastCapturedAt + windowMs - now));
}

function currentClaim(device, claimId) {
  if (!device?.lanKey || device.completedClaimId !== claimId) throw new HttpError(409, 'This setup attempt is no longer current.');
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

export function createDeviceSetupService(db, { now = Date.now, authProvider = getAuth, deviceCredentials, lookupAccountNames, readRecentTelemetry } = {}) {
  const cycles = createCycleService(db, { now });
  const telemetry = createDeviceTelemetryService(db, { now, verifyBootstrapProof });
  const latestRef = id => db.collection('devices').doc(id);
  async function loadLatest(uid, id) {
    const deviceId = identifier(id);
    return db.runTransaction(async transaction => {
      const device = (await transaction.get(registryRef(db, deviceId))).data();
      const member = requireDeviceMember(device, uid);
      const snapshot = (await transaction.get(latestRef(deviceId))).data();
      const latest = snapshot?.ownershipEpoch === device.ownershipEpoch && snapshot?.device_auth_uid === device.firebaseUid
        ? { ...snapshot, owner_uid: uid } : null;
      return { latest, joinedAt: member.joinedAt ?? 0 };
    });
  }
  const devicesFor = async uid => {
    const [paired, legacy] = await Promise.all([
      db.collection('deviceRegistry').where('memberUids', 'array-contains', uid).limit(100).get(),
      db.collection('deviceRegistry').where('ownerUid', '==', uid).limit(100).get(),
    ]);
    return [...new Map([...legacy.docs, ...paired.docs].map(doc => [doc.id, doc])).values()].flatMap(doc => {
      const device = doc.data();
      const members = deviceMembers(device);
      return Object.hasOwn(members, uid) && device.authReadyEpoch === device.ownershipEpoch
        ? [{ id: doc.id, device, member: members[uid] }] : [];
    }).slice(0, 100);
  };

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
      const sameRegistration = resetCounter === previousReset && Boolean(device.lanKey);
      if (!sameRegistration && resetCounter <= previousReset) {
        throw new HttpError(409, 'This board’s pairing record is missing. Reset the board before pairing again.');
      }
      if (device.authLease?.expiresAt > time) throw new HttpError(409, 'This device is finishing setup. Try again shortly.');
      const pending = device.pendingClaim;
      if (pending?.expiresAt > time && pending.resetCounter >= resetCounter) {
        if ((pending.accountUid ?? pending.ownerUid) === uid && pending.resetCounter === resetCounter && pending.challenge === challenge) {
          return { bootstrapKey: device.bootstrapKey, claim: pending };
        }
        throw new HttpError(409, 'This device is being set up in another session. Try again shortly.');
      }
      if (challenge === device.completedChallenge) throw new HttpError(409, 'Scan for a fresh device challenge.');
      const members = deviceMembers(device);
      if (sameRegistration && !Object.hasOwn(members, uid) && Object.keys(members).length >= 25) {
        throw new HttpError(409, 'This board has reached its limit of 25 paired accounts.');
      }

      const claim = {
        claimId: secret(16),
        pairingKey: secret(32),
        lanKey: sameRegistration ? device.lanKey : secret(32),
        accountUid: uid,
        pairingIdentity: sameRegistration ? device.pairingIdentity ?? device.ownerUid ?? deviceFirebaseUid(deviceId) : deviceFirebaseUid(deviceId),
        ownershipEpoch: sameRegistration ? device.ownershipEpoch : (device.ownershipEpoch || 0) + 1,
        resetCounter,
        challenge,
        expiresAt: time + claimTtl,
      };
      const boardWasReset = resetCounter > previousReset && Boolean(device.lanKey);
      if (boardWasReset) {
        const active = await Promise.all(Object.entries(members).map(([accountUid, member]) =>
          readCurrentCycle(transaction, db, accountUid, member, device.ownershipEpoch)));
        for (const current of active) closeCurrentCycle(transaction, current, time, 'ownership_reset');
        transaction.set(latestRef(deviceId), {
          deviceId, ownershipEpoch: device.ownershipEpoch, status: 'Unpaired',
        });
      }
      transaction.update(ref, {
        pendingClaim: claim,
        highestResetCounter: resetCounter,
        ...(boardWasReset && {
          ...memberFields({}), firstOwnerUid: null,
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

      const newRegistration = pending.ownershipEpoch !== device.ownershipEpoch;
      const uid = pending.accountUid ?? pending.ownerUid;
      const members = newRegistration ? {} : deviceMembers(device);
      if (newRegistration) {
        transaction.set(latestRef(deviceId), {
          deviceId, ownershipEpoch: pending.ownershipEpoch, status: 'Waiting for readings',
        });
      }

      const fields = {
        firebaseUid: deviceFirebaseUid(deviceId),
        ...memberFields(Object.hasOwn(members, uid) ? members : { ...members, [uid]: { joinedAt: time } }),
        firstOwnerUid: (newRegistration ? null : firstDeviceOwner(device)) ?? uid,
        ownerUid: null,
        pairingIdentity: pending.pairingIdentity ?? pending.ownerUid,
        ownershipEpoch: pending.ownershipEpoch,
        resetCounter: pending.resetCounter,
        lanKey: pending.lanKey,
        pendingClaim: null,
        completedClaimId: pending.claimId,
        completedAccountUid: uid,
        completedChallenge: pending.challenge,
        ...(newRegistration && {
          activeCycleId: null,
          activeCrop: null,
          activeTargets: null,
          activeTimeZone: null,
          registeredAt: time,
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

  function releaseMember(uid, id, removedUid = uid) {
    const ref = registryRef(db, id);
    return db.runTransaction(async transaction => {
      const device = (await transaction.get(ref)).data();
      requireDeviceMember(device, uid);
      const first = firstDeviceOwner(device);
      if (removedUid !== uid && first !== uid) throw new HttpError(403, 'Only the first owner can remove another owner.');
      const member = requireDeviceMember(device, removedUid);
      const current = await readCurrentCycle(transaction, db, removedUid, member, device.ownershipEpoch);
      const { [removedUid]: removed, ...members } = deviceMembers(device);
      const successor = Object.entries(members).sort(([, left], [, right]) => left.joinedAt - right.joinedAt)[0]?.[0] ?? null;
      closeCurrentCycle(transaction, current, now(), 'device_removed');
      transaction.update(ref, {
        ...memberFields(members),
        firstOwnerUid: first === removedUid ? successor : first,
        pairingIdentity: device.pairingIdentity ?? device.ownerUid ?? deviceFirebaseUid(ref.id),
        ownerUid: null,
        ...(device.completedAccountUid === removedUid && { completedClaimId: null, completedAccountUid: null }),
        ...((device.pendingClaim?.accountUid ?? device.pendingClaim?.ownerUid) === removedUid && { pendingClaim: null }),
      });
      return { released: true };
    });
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
      if (!device.lanKey || device.ownershipEpoch !== ownershipEpoch || device.authReadyEpoch !== ownershipEpoch) {
        throw new HttpError(403, 'Device pairing is no longer current.');
      }
      return deviceCredentials.issue(deviceId, ownershipEpoch, device.firebaseUid);
    },
    async latest(uid, id) {
      return (await loadLatest(uid, id)).latest;
    },
    async latestWithHistory(uid, id) {
      const { latest, joinedAt } = await loadLatest(uid, id);
      // The live reading can still be served while the archive is unavailable.
      const recent = latest && readRecentTelemetry ? await readRecentTelemetry(latest, joinedAt).catch(() => []) : [];
      return { latest, recent };
    },
    async devices(uid) {
      return (await devicesFor(uid)).map(({ id, device, member }) => pairedDevice(id, device, member));
    },
    async presence(uid) {
      const time = now();
      return (await devicesFor(uid)).map(({ id, device }) => ({
        deviceId: id, ownershipEpoch: device.ownershipEpoch, remainingMs: reportTimeRemaining(device, time),
      }));
    },
    async rename(uid, id, input) {
      const ref = registryRef(db, id);
      const name = requiredText(input?.name, 'Device name', 60);
      return db.runTransaction(async transaction => {
        const device = (await transaction.get(ref)).data();
        const member = requireDeviceMember(device, uid);
        updateDeviceMember(transaction, ref, device, uid, { name });
        return pairedDevice(ref.id, device, { ...member, name });
      });
    },
    release: releaseMember,
    async transferOwnership(uid, id, input) {
      const ref = registryRef(db, id);
      const recipient = identifier(input?.accountId, 'Account ID');
      const epoch = input?.ownershipEpoch;
      if (!Number.isSafeInteger(epoch) || epoch < 1) throw new HttpError(400, 'The device pairing record is invalid.');
      return db.runTransaction(async transaction => {
        const device = (await transaction.get(ref)).data();
        requireDeviceMember(device, uid);
        requireDeviceMember(device, recipient);
        if (device.ownershipEpoch !== epoch) throw new HttpError(409, 'The device ownership changed. Reopen the owners list.');
        if (recipient === uid) throw new HttpError(400, 'Choose another device owner.');
        if (firstDeviceOwner(device) !== uid) throw new HttpError(403, 'Only the first owner can transfer ownership.');
        transaction.update(ref, { firstOwnerUid: recipient });
        return { transferred: true };
      });
    },
    async owners(uid, id) {
      const device = (await registryRef(db, id).get()).data();
      requireDeviceMember(device, uid);
      const first = firstDeviceOwner(device);
      const uids = Object.keys(deviceMembers(device)).sort((a, b) => (a === first ? -1 : b === first ? 1 : 0));
      const names = lookupAccountNames ? await lookupAccountNames(uids) : new Map((await Promise.all(uids.map(async accountUid => {
        const profile = (await db.collection('users').doc(accountUid).get()).data();
        return [accountUid, profile?.displayName ?? profile?.name];
      }))));
      return uids.map(accountUid => ({
        id: accountUid, name: names.get(accountUid) || (accountUid === uid ? 'You' : 'Paired account'),
        isFirst: accountUid === first, isYou: accountUid === uid, canRemove: uid === first && accountUid !== uid,
      }));
    },
    telemetry,
    listAllCycles: cycles.listAll,
    listCycles: cycles.list,
    startCycle: cycles.start,
    updateCycleTargets: cycles.updateTargets,
    harvestCycle: cycles.harvest,
    logs: cycles.logs,
    listObservations: cycles.listObservations,
    observationPhoto: cycles.observationPhoto,
    createObservation: cycles.createObservation,
  };
}
