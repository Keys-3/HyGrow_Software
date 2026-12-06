import { HttpError } from '../utils/errors.js';

export const emptyCrop = {
  activeCycleId: null, activeCrop: null, activeTargets: null, activeNightTargets: null, activeTargetRevision: null, activeTimeZone: null,
};

export function deviceMembers(device) {
  if (device?.members) return device.members;
  if (!device?.ownerUid) return {};
  return { [device.ownerUid]: {
    joinedAt: device.ownerSince ?? 0,
    name: device.name ?? null,
    activeCycleId: device.activeCycleId ?? null,
    activeCrop: device.activeCrop ?? null,
    activeTargets: device.activeTargets ?? null,
    activeNightTargets: device.activeNightTargets ?? null,
    activeTargetRevision: device.activeTargetRevision ?? null,
    activeTimeZone: device.activeTimeZone ?? null,
  } };
}

export function memberFields(members) {
  return { members, memberUids: Object.keys(members) };
}

export function firstDeviceOwner(device) {
  return device.firstOwnerUid ?? device.ownerUid ?? null;
}

export function requireDeviceMember(device, uid) {
  const members = deviceMembers(device);
  if (!Object.hasOwn(members, uid) || device.authReadyEpoch !== device.ownershipEpoch) {
    throw new HttpError(404, 'Device was not found in your account.');
  }
  return members[uid];
}

export function updateDeviceMember(transaction, ref, device, uid, fields) {
  const members = deviceMembers(device);
  transaction.update(ref, memberFields({ ...members, [uid]: { ...members[uid], ...fields } }));
}
