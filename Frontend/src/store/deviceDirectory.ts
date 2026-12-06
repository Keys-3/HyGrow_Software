import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { auth } from '../../firebase';
import { getCoolifySessionUid, usesCoolifyAccounts } from '../services/coolifyAccount';
import { fetchOwnedDevices, updateDeviceCycleTargets, type OwnedDevice } from '../services/ownedDevices';
import { clearWebDeviceKeys, storeDeviceKey } from '../services/deviceTransport';
import { flushCycleDrafts } from '../services/deviceCycleDrafts';
import useAppStore from './useAppStore';

const currentDeviceOwner = () => usesCoolifyAccounts ? getCoolifySessionUid() : auth?.currentUser?.uid;

const key = (uid: string) => 'hygrow-owned-devices:' + uid;
const NO_DEVICES: OwnedDevice[] = [];
const MANAGED_PREFIX = 'device:';
export const managedSetId = (deviceId: string) => MANAGED_PREFIX + deviceId;
export const parseManagedSetId = (id?: string) => id?.startsWith(MANAGED_PREFIX) ? id.slice(MANAGED_PREFIX.length) : undefined;

interface DeviceDirectory {
  uid: string | null;
  devices: OwnedDevice[];
  activeDeviceId: string | null;
  loading: boolean;
  confirmed: boolean;
  error: string | null;
}
const empty: DeviceDirectory = { uid: null, devices: NO_DEVICES, activeDeviceId: null, loading: false, confirmed: false, error: null };
export const useDeviceDirectory = create<DeviceDirectory>(() => empty);
let pending: { uid: string; promise: Promise<void> } | undefined;

export function refreshOwnedDevices(uid = currentDeviceOwner()): Promise<void> {
  if (!uid || currentDeviceOwner() !== uid) return Promise.resolve();
  if (pending?.uid === uid) return pending.promise;
  const current = () => currentDeviceOwner() === uid && useDeviceDirectory.getState().uid === uid;
  if (current()) useDeviceDirectory.setState({ loading: true, error: null });
  const promise = (async () => {
    try {
      const { devices } = await fetchOwnedDevices();
      if (!current()) return;
      const previous = useDeviceDirectory.getState().devices;
      const updated = devices.map(({ lanKey, ...device }) => device);
      await Promise.allSettled([
        ...devices.filter(device => device.lanKey || Platform.OS === 'web').map(device =>
          storeDeviceKey(uid, device.deviceId, device.ownershipEpoch, device.lanKey ?? null)),
        ...previous.filter(device => !updated.some(item => item.deviceId === device.deviceId && item.ownershipEpoch === device.ownershipEpoch))
          .map(device => storeDeviceKey(uid, device.deviceId, device.ownershipEpoch, null)),
      ]);
      if (!current()) return;
      const selected = useDeviceDirectory.getState().activeDeviceId;
      const activeDeviceId = updated.some(device => device.deviceId === selected) ? selected : updated[0]?.deviceId ?? null;
      useDeviceDirectory.setState({ devices: updated, activeDeviceId, loading: false, confirmed: true, error: null });
      await AsyncStorage.setItem(key(uid), JSON.stringify({ devices: updated, activeDeviceId })).catch(() => {});
    } catch (error) {
      if (current()) useDeviceDirectory.setState({ loading: false, error: error instanceof Error ? error.message : 'Could not check devices.' });
    }
  })().finally(() => { if (pending?.promise === promise) pending = undefined; });
  pending = { uid, promise };
  return promise;
}

export function DeviceDirectoryBootstrap() {
  const uid = useAppStore(state => state.user?.id);
  useEffect(() => {
    let active = true;
    useDeviceDirectory.setState(uid ? { ...empty, uid, loading: true } : empty);
    if (!uid) return () => { active = false; };
    void AsyncStorage.getItem(key(uid)).then(value => {
      if (!active || !value || useDeviceDirectory.getState().uid !== uid || useDeviceDirectory.getState().confirmed) return;
      const saved = JSON.parse(value);
      const devices = Array.isArray(saved) ? saved : saved?.devices;
      if (Array.isArray(devices)) useDeviceDirectory.setState({
        devices, activeDeviceId: devices.some(device => device.deviceId === saved.activeDeviceId) ? saved.activeDeviceId : devices[0]?.deviceId ?? null,
      });
    }).catch(() => {});
    void refreshOwnedDevices(uid);
    const syncDrafts = () => { if (!usesCoolifyAccounts && (AppState.currentState === 'active' || !AppState.currentState)) void flushCycleDrafts(uid).catch(() => {}); };
    syncDrafts();
    const timer = setInterval(syncDrafts, 30_000);
    const accessTimer = setInterval(() => {
      if (AppState.currentState === 'active' && useDeviceDirectory.getState().devices.length) void refreshOwnedDevices(uid);
    }, 60_000);
    const resume = AppState.addEventListener('change', state => {
      if (state === 'active') { void refreshOwnedDevices(uid); syncDrafts(); }
    });
    return () => {
      active = false;
      clearWebDeviceKeys(uid);
      resume.remove();
      clearInterval(timer);
      clearInterval(accessTimer);
      if (useDeviceDirectory.getState().uid === uid) useDeviceDirectory.setState(empty);
    };
  }, [uid]);
  return null;
}

export function selectManagedDevice(deviceId: string) {
  const { uid, devices } = useDeviceDirectory.getState();
  if (!uid || uid !== currentDeviceOwner() || !devices.some(device => device.deviceId === deviceId)) return;
  useDeviceDirectory.setState({ activeDeviceId: deviceId });
  void AsyncStorage.setItem(key(uid), JSON.stringify({ devices, activeDeviceId: deviceId })).catch(() => {});
}

export async function saveOwnedDeviceTargets(deviceId: string, cycleId: string, ownershipEpoch: number, targets: NonNullable<OwnedDevice['activeTargets']>, nightTargets?: NonNullable<OwnedDevice['activeNightTargets']>) {
  const owner = currentDeviceOwner();
  const { cycle } = await updateDeviceCycleTargets(deviceId, cycleId, ownershipEpoch, targets, nightTargets);
  const inFlight = pending;
  if (inFlight && inFlight.uid === owner) await inFlight.promise;
  const { uid, devices, activeDeviceId } = useDeviceDirectory.getState();
  if (uid && uid === owner && uid === currentDeviceOwner()) {
    const belongsToCycle = (device: OwnedDevice) => device.deviceId === cycle.deviceId &&
      device.ownershipEpoch === cycle.ownershipEpoch && device.activeCycleId === cycle.id;
    if (devices.some(belongsToCycle)) {
      const updated = devices.map(device => belongsToCycle(device)
        ? { ...device, activeTargets: cycle.targets ?? {}, activeNightTargets: cycle.nightTargets ?? null } : device);
      useDeviceDirectory.setState({ devices: updated });
      await AsyncStorage.setItem(key(uid), JSON.stringify({ devices: updated, activeDeviceId })).catch(() => {});
    }
  }
  return cycle;
}
