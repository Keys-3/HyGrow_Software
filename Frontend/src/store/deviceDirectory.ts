import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { getCoolifySessionUid } from '../services/coolifyAccount';
import { fetchOwnedDevices, updateDeviceCycleTargets, type OwnedDevice } from '../services/ownedDevices';
import { clearWebDeviceKeys, storeDeviceKey } from '../services/deviceTransport';
import useAppStore from './useAppStore';

const currentDeviceOwner = () => getCoolifySessionUid();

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
let pending: { uid: string; promise: Promise<void>; invalidate: () => Promise<unknown> | undefined } | undefined;

function activeSelection(devices: OwnedDevice[], selected: string | null) {
  return devices.some(device => device.deviceId === selected) ? selected : devices[0]?.deviceId ?? null;
}

export function refreshOwnedDevices(uid = currentDeviceOwner()): Promise<void> {
  if (!uid || currentDeviceOwner() !== uid) return Promise.resolve();
  if (pending?.uid === uid) return pending.promise;
  let valid = true;
  let writes: Promise<unknown> | undefined;
  const current = () => valid && currentDeviceOwner() === uid && useDeviceDirectory.getState().uid === uid;
  if (current()) useDeviceDirectory.setState({ loading: true, error: null });
  const promise = (async () => {
    try {
      const { devices } = await fetchOwnedDevices();
      if (!current()) return;
      const previous = useDeviceDirectory.getState().devices;
      const updated = devices.map(({ lanKey, ...device }) => device);
      writes = Promise.allSettled([
        ...devices.filter(device => device.lanKey || Platform.OS === 'web').map(device =>
          storeDeviceKey(uid, device.deviceId, device.ownershipEpoch, device.lanKey ?? null)),
        ...previous.filter(device => !updated.some(item => item.deviceId === device.deviceId && item.ownershipEpoch === device.ownershipEpoch))
          .map(device => storeDeviceKey(uid, device.deviceId, device.ownershipEpoch, null)),
      ]);
      await writes;
      if (!current()) return;
      const activeDeviceId = activeSelection(updated, useDeviceDirectory.getState().activeDeviceId);
      useDeviceDirectory.setState({ devices: updated, activeDeviceId, loading: false, confirmed: true, error: null });
      writes = AsyncStorage.setItem(key(uid), JSON.stringify({ devices: updated, activeDeviceId }));
      await writes.catch(() => {});
    } catch (error) {
      if (current()) useDeviceDirectory.setState({ loading: false, error: error instanceof Error ? error.message : 'Could not check devices.' });
    }
  })().finally(() => { if (pending?.promise === promise) pending = undefined; });
  pending = { uid, promise, invalidate() { valid = false; return writes; } };
  return promise;
}

// Called after a successful DELETE. A list fetched before it must never re-grant
// local access, even if the first post-release refresh goes offline.
export async function forgetReleasedDevice(uid: string, released: OwnedDevice) {
  const stale = pending?.uid === uid ? pending : undefined;
  const writes = stale?.invalidate();
  const directory = useDeviceDirectory.getState();
  if (directory.uid === uid) {
    const devices = directory.devices.filter(device =>
      device.deviceId !== released.deviceId || device.ownershipEpoch !== released.ownershipEpoch);
    useDeviceDirectory.setState({ devices, activeDeviceId: activeSelection(devices, directory.activeDeviceId) });
  }
  // Android may still be storing the key on a worker. Drain local writes only,
  // without waiting for an obsolete network request.
  await writes?.catch(() => {});
  const { uid: account, devices, activeDeviceId } = useDeviceDirectory.getState();
  const cache = account === uid
    ? AsyncStorage.setItem(key(uid), JSON.stringify({ devices, activeDeviceId }))
    : AsyncStorage.removeItem(key(uid));
  const clearKey = async () => {
    // Native key slots are account-scoped. The web key ring belongs to the current session.
    if (Platform.OS !== 'web' || currentDeviceOwner() === uid) {
      await storeDeviceKey(uid, released.deviceId, released.ownershipEpoch, null);
    }
  };
  await Promise.allSettled([cache, clearKey()]);
  if (pending === stale) pending = undefined;
  if (useDeviceDirectory.getState().uid === uid) await refreshOwnedDevices(uid);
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
        devices, activeDeviceId: activeSelection(devices, saved.activeDeviceId),
      });
    }).catch(() => {});
    void refreshOwnedDevices(uid);
    const accessTimer = setInterval(() => {
      if (AppState.currentState === 'active' && useDeviceDirectory.getState().devices.length) void refreshOwnedDevices(uid);
    }, 60_000);
    const resume = AppState.addEventListener('change', state => {
      if (state === 'active') { void refreshOwnedDevices(uid); }
    });
    return () => {
      active = false;
      if (pending?.uid === uid) {
        pending.invalidate();
        pending = undefined;
      }
      clearWebDeviceKeys(uid);
      resume.remove();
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
