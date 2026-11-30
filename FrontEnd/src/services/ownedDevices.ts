import { auth } from '../../firebase';
import { getBackendUrl } from '../utils/apiConfig';
import { requireBackendUrl } from '../utils/securityPolicy';

export interface OwnedDevice {
  deviceId: string;
  name: string;
  firebaseUid?: string;
  hardwareId?: string;
  ownershipEpoch: number;
  activeCycleId?: string | null;
  activeCrop?: string | null;
  lastSeenAt?: string | number | null;
  activeTargets?: Record<string, { min: number; max: number }>;
  timeZone?: string;
}

export interface DeviceCycle {
  id: string;
  deviceId: string;
  ownershipEpoch: number;
  crop: string;
  deviceName?: string;
  plantingDate: string;
  expectedDays?: number;
  timeZone: string;
  status: 'active' | 'harvested' | 'ended';
  startedAt: string | number;
  endedAt?: string | number | null;
  targets?: Record<string, { min: number; max: number }>;
}

export interface PairingProof {
  deviceId: string;
  resetCounter: number;
  challenge: string;
  proof: string;
}

export interface SealedDeviceData {
  iv: string;
  ciphertext: string;
  tag: string;
}

async function request<T>(path: string, method = 'GET', payload?: unknown): Promise<T> {
  const session = auth.currentUser;
  if (!session || session.isAnonymous) throw new Error('Sign in to manage your devices.');
  const token = await session.getIdToken();
  if (auth.currentUser?.uid !== session.uid) throw new Error('Your sign-in session changed.');
  const origin = requireBackendUrl(getBackendUrl(), __DEV__).replace(/\/$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(origin + '/api/device-setup' + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (auth.currentUser?.uid !== session.uid) throw new Error('Your sign-in session changed.');
    if (!response.ok || !data) throw Object.assign(new Error(data?.message || data?.error || 'Connect to the internet and try again.'), { status: response.status });
    return data as T;
  } finally {
    clearTimeout(timeout);
  }
}

export const beginDeviceClaim = (proof: PairingProof) => request<{ claimId: string; pairingKey: string; sealed: SealedDeviceData }>('/claim', 'POST', proof);
export const fetchOwnedDevices = () => request<{ devices: Array<OwnedDevice & { lanKey?: string }> }>('/devices');

const devicePath = (id: string) => '/devices/' + encodeURIComponent(id);
export const renameOwnedDevice = (id: string, name: string) => request<{ device: OwnedDevice }>(devicePath(id), 'PATCH', { name });
export const releaseOwnedDevice = (id: string) => request<{ released: boolean }>(devicePath(id), 'DELETE');
export const listDeviceCycles = (id: string) => request<{ cycles: DeviceCycle[] }>(devicePath(id) + '/cycles');
export const listAllDeviceCycles = () => request<{ cycles: DeviceCycle[] }>('/cycles');
export const startDeviceCycle = (id: string, payload: Pick<DeviceCycle, 'crop' | 'plantingDate' | 'expectedDays' | 'timeZone' | 'targets'>) =>
  request<{ cycle: DeviceCycle }>(devicePath(id) + '/cycles', 'POST', payload);
export const harvestDeviceCycle = (id: string, cycleId: string) =>
  request<{ cycle: DeviceCycle }>(devicePath(id) + '/cycles/' + encodeURIComponent(cycleId) + '/harvest', 'POST');
export const listDeviceCycleLogs = (id: string, cycleId: string) =>
  request<{ logs: Array<{
    id: string;
    dateString: string;
    readings: Record<string, number>;
    sampleCount: number;
    trend?: Array<{ timestamp: number; readings: Record<string, number> }>;
  }> }>(
    devicePath(id) + '/cycles/' + encodeURIComponent(cycleId) + '/logs',
  );
