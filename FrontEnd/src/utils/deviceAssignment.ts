import type { StoreState } from '../store/useAppStore';
import { resolveMigratedDeviceId } from './telemetry.ts';

type DeviceAssignments = Pick<StoreState, 'user' | 'sensorSets' | 'activeSensorSetId' | 'deviceIds' | 'deviceIdsBySet'>;

const retiredDemoIds = new Set(['esp32-farm-001', 'esp32-farm-01', 'esp32-farm-02', 'esp32-farm-03']);
export const isRetiredDemoDeviceId = (id?: string) => typeof id === 'string' && retiredDemoIds.has(id.trim());

export function resolveSensorDeviceId(store: DeviceAssignments, uid?: string, sensorSetId?: string): string {
  const user = uid && store.user?.id === uid ? store.user : undefined;
  if (user && store.sensorSets?.length === 0) return '';
  const setId = sensorSetId || (user ? store.activeSensorSetId : undefined) || 'set-main';
  const main = setId === 'set-main';
  const candidates = [
    uid ? store.deviceIdsBySet?.[uid]?.[setId] : undefined,
    user?.preferences?.deviceIdsBySet?.[setId],
    main && uid ? store.deviceIds?.[uid] : undefined,
    main ? user?.preferences?.deviceId : undefined,
    user ? store.sensorSets?.find(set => set.id === setId)?.deviceId : undefined,
    main ? process.env.EXPO_PUBLIC_DEVICE_ID : undefined,
  ];
  const id = candidates.find(candidate => typeof candidate === 'string' && candidate.trim() && !isRetiredDemoDeviceId(candidate));
  return resolveMigratedDeviceId(id?.trim() || '');
}

export function restoreActiveSensorSet(store: DeviceAssignments): string {
  const { sensorSets, activeSensorSetId, user, deviceIdsBySet } = store;
  const current = sensorSets.find(set => set.id === activeSensorSetId);
  const uid = user?.id;
  if (current) {
    const hasRetiredId = [current.deviceId, uid ? deviceIdsBySet[uid]?.[current.id] : undefined,
      user?.preferences?.deviceIdsBySet?.[current.id]].some(isRetiredDemoDeviceId);
    if (!hasRetiredId || resolveSensorDeviceId(store, uid, current.id)) return current.id;
  }
  return sensorSets.find(set => resolveSensorDeviceId(store, uid, set.id))?.id ?? current?.id ?? sensorSets[0]?.id ?? '';
}
