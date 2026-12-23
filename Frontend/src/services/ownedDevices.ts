import type { AccountWorkspace } from '../components/AccountWorkspace';
import { getCoolifySessionUid, getCoolifyToken } from './coolifyAccount';
import { coolifyAccountUrl, fetchCoolifyAccount } from './coolifyAccountPlatform';
import type { ArchivedTelemetry } from '../utils/telemetry';
import type { TargetRanges } from '../utils/plantThresholds';

export interface OwnedDevice {
  deviceId: string;
  name: string;
  firebaseUid?: string;
  hardwareId?: string;
  ownershipEpoch: number;
  activeCycleId?: string | null;
  activeCrop?: string | null;
  lastSeenAt?: string | number | null;
  activeTargets?: TargetRanges | null;
  activeNightTargets?: TargetRanges | null;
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
  targets?: TargetRanges;
  nightTargets?: TargetRanges | null;
}

export interface DeviceOwner {
  id: string;
  name: string;
  isFirst: boolean;
  isYou: boolean;
  canRemove: boolean;
}

export interface DeviceFirmwareStatus {
  currentVersion: string | null;
  availableVersion: string | null;
  /** Plain text for the offered version, or the installed version if it is the latest. */
  releaseNotes?: string[];
  ready: boolean;
  canUpdate: boolean;
  canRestore?: boolean;
  job: {
    version: string;
    state: 'queued' | 'downloading' | 'installed' | 'failed' | 'rolled_back' | 'expired';
    mode?: 'restore';
    progress?: { stage: 'waiting' | 'downloading' | 'restarting'; bytesSent: number; totalBytes: number };
  } | null;
}

export interface DeviceFirmwareReleases {
  previousVersion: string | null;
  versions: string[];
}

export interface CycleObservation {
  id: string;
  deviceId: string;
  cycleId: string;
  ownershipEpoch: number;
  notes: string;
  stage: string;
  stageSource?: 'estimated';
  stageDay?: number;
  timestamp: string;
  dateString: string;
  readings?: Partial<Record<string, number>>;
  imageUrl?: string;
  photoExpiresAt?: string;
}

export interface PairingProof {
  bleSession?: number;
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

async function request<T>(path: string, method = 'GET', payload?: unknown, signal?: AbortSignal, timeoutMs = 12000, workspace?: AccountWorkspace): Promise<T> {
  const currentUid = () => getCoolifySessionUid();
  const uid = currentUid();
  if (!uid || (workspace && workspace.actorId !== uid)) throw new Error('Sign in to manage your devices.');
  const actorToken = workspace ? getCoolifyToken() : null;
  const url = coolifyAccountUrl('/api/device-setup' + path);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, timeoutMs);
  const send = async () => {
    if (controller.signal.aborted) throw new Error('The device request was cancelled.');
    const token = getCoolifyToken();
    if (controller.signal.aborted) throw new Error('The device request was cancelled.');
    if (!token || currentUid() !== uid || (workspace && getCoolifyToken() !== actorToken)) throw new Error('Your sign-in session changed.');
    return fetchCoolifyAccount(url, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(workspace && { 'X-HyGrow-Account': workspace.account.id }), ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
      signal: controller.signal,
    });
  };
  try {
    const response = await send();

    const data = await response.json().catch(() => null);
    if (currentUid() !== uid || (workspace && getCoolifyToken() !== actorToken)) throw new Error('Your sign-in session changed.');
    if (response.status === 401) throw Object.assign(
      new Error('The device service could not verify your sign-in. Try signing out and back in.'), { status: 401 },
    );
    if (!response.ok || !data) throw Object.assign(new Error(data?.message || data?.error || 'Connect to the internet and try again.'), { status: response.status });
    return data as T;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export const beginDeviceClaim = ({ deviceId, resetCounter, challenge, proof, bleSession }: PairingProof) =>
  request<{ claimId: string; pairingKey: string; sealed: SealedDeviceData }>('/claim', 'POST',
    { deviceId, resetCounter, challenge, proof, ...(bleSession === 1 && { bleSession }) });
export const cancelDeviceClaim = (deviceId: string, claimId: string) =>
  request<{ success: boolean }>('/claim/cancel', 'POST', { deviceId, claimId });
export const fetchOwnedDevices = (workspace?: AccountWorkspace) => request<{ devices: Array<OwnedDevice & { lanKey?: string }> }>('/devices', 'GET', undefined, undefined, undefined, workspace);
export const fetchOwnedDevicePresence = (signal?: AbortSignal) => request<{
  devices: Array<{ deviceId: string; ownershipEpoch: number; remainingMs: number }>;
}>('/devices/presence', 'GET', undefined, signal);

const devicePath = (id: string) => '/devices/' + encodeURIComponent(id);
export const fetchOwnedDeviceLatest = (id: string, signal?: AbortSignal, includeRecent = false, workspace?: AccountWorkspace) =>
  request<{ latest: Record<string, unknown> | null; serverTimeMs?: number; recent?: ArchivedTelemetry[] }>(
    devicePath(id) + '/latest' + (includeRecent ? '?recent=1' : ''), 'GET', undefined, signal, undefined, workspace,
  );
export const renameOwnedDevice = (id: string, name: string, workspace?: AccountWorkspace) => request<{ device: OwnedDevice }>(devicePath(id), 'PATCH', { name }, undefined, undefined, workspace);
export const releaseOwnedDevice = (id: string, ownershipEpoch: number) =>
  request<{ released: boolean }>(devicePath(id) + '?ownershipEpoch=' + ownershipEpoch, 'DELETE');
export const fetchDeviceOwners = (id: string, signal?: AbortSignal) =>
  request<{ owners: DeviceOwner[] }>(devicePath(id) + '/owners', 'GET', undefined, signal);
export const fetchDeviceFirmware = (id: string, signal?: AbortSignal) =>
  request<DeviceFirmwareStatus>(devicePath(id) + '/firmware', 'GET', undefined, signal);
export const fetchDeviceFirmwareReleases = (id: string, signal?: AbortSignal) =>
  request<DeviceFirmwareReleases>(devicePath(id) + '/firmware/releases', 'GET', undefined, signal);
export const installDeviceFirmware = (id: string, version: string, ownershipEpoch: number,
  { signal, mode }: { signal?: AbortSignal; mode?: 'restore' } = {}) =>
  request<DeviceFirmwareStatus>(devicePath(id) + '/firmware', 'POST',
    { version, ownershipEpoch, ...(mode && { mode }) }, signal);
export const removeDeviceOwner = (id: string, accountId: string, ownershipEpoch: number) =>
  request<{ released: boolean }>(devicePath(id) + '/owners/' + encodeURIComponent(accountId) + '?ownershipEpoch=' + ownershipEpoch, 'DELETE');
export const transferDeviceOwnership = (id: string, accountId: string, ownershipEpoch: number) =>
  request<{ transferred: boolean }>(devicePath(id) + '/owners/transfer', 'POST', { accountId, ownershipEpoch });
export const listDeviceCycles = (id: string) => request<{ cycles: DeviceCycle[] }>(devicePath(id) + '/cycles');
export const listAllDeviceCycles = (workspace?: AccountWorkspace, include?: string) =>
  request<{ cycles: DeviceCycle[] }>(include ? '/cycles?include=' + encodeURIComponent(include) : '/cycles',
    'GET', undefined, undefined, undefined, workspace);
export const startDeviceCycle = (id: string, payload: Pick<DeviceCycle, 'crop' | 'plantingDate' | 'expectedDays' | 'timeZone' | 'targets' | 'nightTargets'> & { replaceCycleId?: string }, workspace?: AccountWorkspace) =>
  request<{ cycle: DeviceCycle }>(devicePath(id) + '/cycles', 'POST', payload, undefined, undefined, workspace);
export const harvestDeviceCycle = (id: string, cycleId: string, workspace?: AccountWorkspace) =>
  request<{ cycle: DeviceCycle }>(devicePath(id) + '/cycles/' + encodeURIComponent(cycleId) + '/harvest', 'POST', undefined, undefined, undefined, workspace);
export const updateDeviceCycleTargets = (id: string, cycleId: string, ownershipEpoch: number, targets: TargetRanges, nightTargets?: TargetRanges, workspace?: AccountWorkspace) =>
  request<{ cycle: DeviceCycle }>(devicePath(id) + '/cycles/' + encodeURIComponent(cycleId) + '/targets', 'PATCH', { ownershipEpoch, targets, nightTargets }, undefined, undefined, workspace);
export const listDeviceCycleLogs = (id: string, cycleId: string, workspace?: AccountWorkspace) =>
  request<{ logs: Array<{
    id: string;
    dateString: string;
    readings: Record<string, number>;
    sampleCount: number;
    stage?: string;
    stageSource?: 'estimated';
    stageDay?: number;
    trend?: Array<{ timestamp: number; readings: Record<string, number> }>;
  }> }>(
    devicePath(id) + '/cycles/' + encodeURIComponent(cycleId) + '/logs', 'GET', undefined, undefined, undefined, workspace,
  );
const observationsPath = (id: string, cycleId: string) => devicePath(id) + '/cycles/' + encodeURIComponent(cycleId) + '/observations';
export const listDeviceCycleObservations = (id: string, cycleId: string, workspace?: AccountWorkspace) =>
  request<{ observations: CycleObservation[] }>(observationsPath(id, cycleId), 'GET', undefined, undefined, undefined, workspace);
export const createDeviceCycleObservation = (id: string, cycleId: string,
  observation: Pick<CycleObservation, 'id' | 'notes' | 'stage'> & { imageBase64?: string; permanentPhoto?: boolean; dateString?: string }, workspace?: AccountWorkspace) =>
  request<{ observation: CycleObservation }>(observationsPath(id, cycleId), 'POST', observation, undefined,
    observation.imageBase64 ? 30000 : undefined, workspace);
export const fetchDeviceCyclePhoto = (id: string, cycleId: string, observationId: string, workspace?: AccountWorkspace) =>
  request<{ mimeType: string; imageBase64: string }>(observationsPath(id, cycleId) + '/' + encodeURIComponent(observationId) + '/photo',
    'GET', undefined, undefined, 30000, workspace);
export const updateDeviceCycleObservation = (id: string, cycleId: string, observationId: string,
  observation: Pick<CycleObservation, 'notes' | 'stage'> & { imageBase64?: string | null }, workspace?: AccountWorkspace) =>
  request<{ observation: CycleObservation }>(observationsPath(id, cycleId) + '/' + encodeURIComponent(observationId),
    'PATCH', observation, undefined, observation.imageBase64 ? 30000 : undefined, workspace);
export const deleteDeviceCycleObservation = (id: string, cycleId: string, observationId: string) =>
  request<{ success: boolean }>(observationsPath(id, cycleId) + '/' + encodeURIComponent(observationId), 'DELETE');
const cycleLogsPath = (id: string, cycleId: string) => devicePath(id) + '/cycles/' + encodeURIComponent(cycleId) + '/logs';
export const saveLatestDeviceReadings = (id: string, cycleId: string, workspace?: AccountWorkspace) =>
  request<{ dateString: string }>(cycleLogsPath(id, cycleId) + '/snapshot', 'POST', undefined, undefined, undefined, workspace);
export const deleteDeviceLogDay = (id: string, cycleId: string, date: string, workspace?: AccountWorkspace) =>
  request<{ success: boolean }>(cycleLogsPath(id, cycleId) + '/' + encodeURIComponent(date), 'DELETE', undefined, undefined, undefined, workspace);
