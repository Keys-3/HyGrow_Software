import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';
import type { DeviceEnvelope, PairingDevice, PairingInfo } from './deviceTransport';
import { checkAdminPassword, checkClaim, parsePairingInfo, parseWifiNetworks, validHex, wifiCredentials } from './pairingProtocol';

export type { DeviceEnvelope, PairingDevice, PairingInfo } from './deviceTransport';

type NativeTransport = {
  scan(): Promise<PairingDevice[]>;
  scanWithUpdates?(scanId: number): Promise<PairingDevice[]>;
  addListener?(name: 'onPairingDeviceFound', listener: (event: { scanId: number; device: PairingDevice }) => void): { remove(): void };
  read(id: string, characteristic: string): Promise<string>;
  identify(id: string): Promise<void>;
  configure(id: string, key: string, envelope: string, credentials: string): Promise<void>;
  cancel(): void;
  connectedSsid(): Promise<string | null>;
  ownedStatus(deviceId: string, epoch: number, lanKey: string): Promise<string>;
  revealWifiPassword?(deviceId: string, epoch: number, lanKey: string, adminPassword: string): Promise<string>;
  ownedDoctorUrl?(deviceId: string, epoch: number, lanKey: string): Promise<string>;
  ownedDoctorUrlAtAddress?(deviceId: string, epoch: number, lanKey: string, address: string): Promise<string>;
  storeDeviceKey(ownerUid: string, deviceId: string, epoch: number, secret: string | null): Promise<void>;
  loadDeviceKey(ownerUid: string, deviceId: string, epoch: number): Promise<string | null>;
};

const transport = requireOptionalNativeModule<NativeTransport>('HyGrowDevice');
let nextScanId = 0;

export function isDeviceTransportAvailable(): boolean {
  return transport !== null;
}

export function isWebDoctorAvailable(byAddress = false): boolean {
  return typeof (byAddress ? transport?.ownedDoctorUrlAtAddress : transport?.ownedDoctorUrl) === 'function';
}

function nativeTransport(): NativeTransport {
  if (!transport) throw new Error('Install a HyGrow build with Bluetooth setup support.');
  return transport;
}

async function bluetoothPermissions(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const { PERMISSIONS, RESULTS } = PermissionsAndroid;
  const required = Number(Platform.Version) >= 31
    ? [PERMISSIONS.BLUETOOTH_SCAN, PERMISSIONS.BLUETOOTH_CONNECT]
    : [PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(required);
  if (required.some(permission => result[permission] !== RESULTS.GRANTED)) {
    throw new Error('Allow Nearby devices in Android Settings to discover and pair HyGrow devices.');
  }
}

export async function listPairingDevices(signal?: AbortSignal, onFound?: (device: PairingDevice) => void): Promise<PairingDevice[]> {
  const module = nativeTransport();
  await bluetoothPermissions();
  if (signal?.aborted) return [];
  const scanId = ++nextScanId;
  const stop = () => module.cancel();
  const subscription = module.scanWithUpdates && module.addListener?.('onPairingDeviceFound', event => {
    if (!signal?.aborted && event.scanId === scanId) onFound?.(event.device);
  });
  signal?.addEventListener('abort', stop, { once: true });
  try {
    return await (subscription ? module.scanWithUpdates!(scanId) : module.scan());
  } finally {
    subscription?.remove();
    signal?.removeEventListener('abort', stop);
  }
}

export async function readPairingInfo(id: string): Promise<PairingInfo> {
  return parsePairingInfo(await nativeTransport().read(id, 'info'));
}

export async function listWifiNetworks(id: string): Promise<string[]> {
  try {
    return parseWifiNetworks(await nativeTransport().read(id, 'wifi'));
  } catch {
    return [];
  }
}

export function getConnectedWifiSsid(): Promise<string | null> {
  return nativeTransport().connectedSsid();
}

export function identifyPairingDevice(id: string): Promise<void> {
  return nativeTransport().identify(id);
}

export function cancelPairing(): void {
  transport?.cancel();
}

export async function configureWifi(
  id: string,
  pairingKey: string,
  sealed: DeviceEnvelope,
  ssid: string,
  password: string,
  adminPassword: string,
  useSavedWifi = false,
): Promise<void> {
  checkClaim(pairingKey, sealed);
  return nativeTransport().configure(id, pairingKey, JSON.stringify({ sealed }), JSON.stringify(wifiCredentials(ssid, password, adminPassword, useSavedWifi)));
}

function ownerOperation(id: string, lanKey: string, epoch: number, challenge: string, action: string, fields: object) {
  if (!validHex(lanKey, 32) || !Number.isSafeInteger(epoch) || epoch < 1 || !/^[0-9a-f]{32,128}$/.test(challenge)) {
    throw new Error('This phone does not have current access to the board.');
  }
  return nativeTransport().configure(id, lanKey, JSON.stringify({ action }),
    JSON.stringify({ action, ownershipEpoch: epoch, challenge, ...fields }));
}

export async function recoverWifi(id: string, lanKey: string, epoch: number, challenge: string,
  ssid: string, password: string, adminPassword: string, useSavedWifi = false): Promise<void> {
  return ownerOperation(id, lanKey, epoch, challenge, 'recover_wifi', wifiCredentials(ssid, password, adminPassword, useSavedWifi));
}

export async function changeDoctorPassword(id: string, lanKey: string, epoch: number, challenge: string,
  adminPassword: string, newAdminPassword: string): Promise<void> {
  checkAdminPassword(adminPassword);
  checkAdminPassword(newAdminPassword, 8);
  return ownerOperation(id, lanKey, epoch, challenge, 'change_admin', { adminPassword, newAdminPassword });
}
function checkLocalAccess(deviceId: string, ownershipEpoch: number, lanKey: string) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(deviceId) || !Number.isSafeInteger(ownershipEpoch) || ownershipEpoch < 1 || !validHex(lanKey, 32)) {
    throw new Error('This device does not have a valid local access record.');
  }
}

export async function readOwnedStatus(deviceId: string, ownershipEpoch: number, lanKey: string,
  _address?: string, _signal?: AbortSignal, _timeoutMs?: number): Promise<unknown> {
  checkLocalAccess(deviceId, ownershipEpoch, lanKey);
  return JSON.parse(await nativeTransport().ownedStatus(deviceId, ownershipEpoch, lanKey));
}

export function clearWebDeviceKeys(_ownerUid: string | null) {}

export function canRevealSavedWifiPassword(): boolean { return typeof transport?.revealWifiPassword === 'function'; }

export async function revealSavedWifiPassword(deviceId: string, epoch: number, lanKey: string, adminPassword: string, _address?: string) {
  checkLocalAccess(deviceId, epoch, lanKey);
  checkAdminPassword(adminPassword);
  const read = transport?.revealWifiPassword;
  if (!read) throw new Error('Install a HyGrow app update to reveal saved Wi-Fi passwords.');
  const status = JSON.parse(await read(deviceId, epoch, lanKey, adminPassword));
  if (typeof status.savedWifiPassword !== 'string') throw new Error('The board did not return a saved Wi-Fi password.');
  return status.savedWifiPassword as string;
}

export async function readWebDoctorUrl(deviceId: string, ownershipEpoch: number, lanKey: string, address?: string): Promise<string> {
  checkLocalAccess(deviceId, ownershipEpoch, lanKey);
  const module = nativeTransport();
  if (address !== undefined) {
    if (!module.ownedDoctorUrlAtAddress) throw new Error('Update the HyGrow app to connect by IP address.');
    return module.ownedDoctorUrlAtAddress(deviceId, ownershipEpoch, lanKey, address);
  }
  if (!module.ownedDoctorUrl) throw new Error('Update the HyGrow app to open Web Doctor.');
  return module.ownedDoctorUrl(deviceId, ownershipEpoch, lanKey);
}

export function storeDeviceKey(ownerUid: string, deviceId: string, ownershipEpoch: number, secret: string | null): Promise<void> {
  return nativeTransport().storeDeviceKey(ownerUid, deviceId, ownershipEpoch, secret);
}

export function loadDeviceKey(ownerUid: string, deviceId: string, ownershipEpoch: number): Promise<string | null> {
  return nativeTransport().loadDeviceKey(ownerUid, deviceId, ownershipEpoch);
}
