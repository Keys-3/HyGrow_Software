import type { StoreState } from '../store/useAppStore';
import { LEGACY_SENSOR_SET_PRESETS, withoutRetiredSensorFields, type SensorSet } from './sensorSets.ts';
import { resolveMigratedDeviceId } from './telemetry.ts';

type DeviceAssignments = Pick<StoreState, 'user' | 'sensorSets' | 'activeSensorSetId' | 'deviceIds' | 'deviceIdsBySet'>;

const retiredDemoIds = new Set(['esp32-farm-001', 'esp32-farm-01', 'esp32-farm-02', 'esp32-farm-03']);
export const isRetiredDemoDeviceId = (id?: string) => typeof id === 'string' && retiredDemoIds.has(id.trim());

export function resolveSensorDeviceId(store: DeviceAssignments, uid?: string, sensorSetId?: string): string {
  if (!uid) return '';
  const user = store.user?.id === uid ? store.user : undefined;
  const setId = sensorSetId || (user ? store.activeSensorSetId : undefined) || 'set-main';
  const set = user ? store.sensorSets?.find(item => item.id === setId) : undefined;
  if (user && store.sensorSets && !set) return '';
  const main = setId === 'set-main';
  const candidates = [
    store.deviceIdsBySet?.[uid]?.[setId],
    user?.preferences?.deviceIdsBySet?.[setId],
    main ? store.deviceIds?.[uid] : undefined,
    main ? user?.preferences?.deviceId : undefined,
    set?.deviceId,
  ];
  const id = candidates.find(candidate => typeof candidate === 'string' && candidate.trim() && !isRetiredDemoDeviceId(candidate));
  return resolveMigratedDeviceId(id?.trim() || '');
}

const oldPresetNames: Record<string, { name: string; crop: string }> = {
  'set-main': { name: 'Main NFT Bay', crop: 'Butterhead Lettuce' },
  'set-dwc': { name: 'DWC Raft System', crop: 'Genovese Basil' },
  'set-nursery': { name: 'Germination Nursery', crop: 'Microgreens & Seedlings' },
};

function isCustomizedPreset(set: SensorSet, preset: SensorSet): boolean {
  return Boolean((set.name && set.name !== preset.name) || (set.crop && set.crop !== preset.crop) ||
    (set.growingSystem && set.growingSystem !== preset.growingSystem) ||
    set.activePlantId || set.plantCategory || set.thresholdPolicy ||
    Object.entries(set.thresholds).some(([key, range]) =>
      range && (range.min !== preset.thresholds[key]?.min || range.max !== preset.thresholds[key]?.max)) ||
    Object.entries(set.calibrationOffsets ?? {}).some(([key, value]) => value !== preset.calibrationOffsets?.[key]));
}

export function restoreAccountSensorSets(store: Omit<DeviceAssignments, 'sensorSets'>, savedSets: SensorSet[]): SensorSet[] {
  const sensorSets = savedSets.map(withoutRetiredSensorFields);
  if (store.user?.preferences?.sensorSets === undefined) {
    // Earlier accounts could save the hardware assignment without saving its profile.
    for (const preset of LEGACY_SENSOR_SET_PRESETS) {
      if (sensorSets.some(set => set.id === preset.id)) continue;
      const assignments = { ...store, sensorSets: [preset] };
      if (resolveSensorDeviceId(assignments, store.user?.id, preset.id)) sensorSets.push(preset);
    }
  }
  const assignments = { ...store, sensorSets };
  return sensorSets.flatMap(set => {
    const preset = LEGACY_SENSOR_SET_PRESETS.find(item => item.id === set.id);
    if (!preset) return [set];
    const old = oldPresetNames[set.id];
    const normalized = set.name === old.name && set.crop === old.crop
      ? { ...set, name: preset.name, crop: preset.crop, associatedPlantIds: preset.associatedPlantIds }
      : set;
    return resolveSensorDeviceId(assignments, store.user?.id, set.id) || isCustomizedPreset(normalized, preset) ? [normalized] : [];
  });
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
