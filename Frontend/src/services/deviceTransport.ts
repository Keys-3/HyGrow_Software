export interface PairingDevice {
  id: string;
  name: string;
}

export interface PairingInfo {
  deviceId: string;
  resetCounter: number;
  ownershipEpoch: number;
  challenge: string;
  proof: string;
}

export interface DeviceEnvelope {
  iv: string;
  ciphertext: string;
  tag: string;
}

export function isDeviceTransportAvailable(): boolean {
  return false;
}

export function isWebDoctorAvailable(_byAddress = false): boolean {
  return false;
}

function nativeOnly(): never {
  throw new Error('Use the HyGrow mobile app to pair or discover devices.');
}

export async function listPairingDevices(_signal?: AbortSignal, _onFound?: (device: PairingDevice) => void): Promise<PairingDevice[]> {
  return nativeOnly();
}

export async function readPairingInfo(_id: string): Promise<PairingInfo> {
  return nativeOnly();
}

export async function listWifiNetworks(_id: string): Promise<string[]> {
  return nativeOnly();
}

export async function getConnectedWifiSsid(): Promise<string | null> {
  return null;
}

export async function identifyPairingDevice(_id: string): Promise<void> {
  return nativeOnly();
}

export function cancelPairing(): void {}

export async function configureWifi(
  _id: string, _pairingKey: string, _sealed: DeviceEnvelope, _ssid: string, _password: string, _adminPassword: string,
): Promise<void> {
  return nativeOnly();
}

export async function recoverWifi(
  _id: string, _lanKey: string, _epoch: number, _challenge: string, _ssid: string, _password: string, _adminPassword: string,
): Promise<void> {
  return nativeOnly();
}

export async function changeDoctorPassword(
  _id: string, _lanKey: string, _epoch: number, _challenge: string, _adminPassword: string, _newAdminPassword: string,
): Promise<void> {
  return nativeOnly();
}

export async function readOwnedStatus(
  _deviceId: string, _ownershipEpoch: number, _lanKey: string,
): Promise<unknown> {
  return nativeOnly();
}

export async function readWebDoctorUrl(
  _deviceId: string, _ownershipEpoch: number, _lanKey: string, _address?: string,
): Promise<string> {
  return nativeOnly();
}

export async function storeDeviceKey(
  _ownerUid: string, _deviceId: string, _ownershipEpoch: number, _secret: string | null,
): Promise<void> {}

export async function loadDeviceKey(
  _ownerUid: string, _deviceId: string, _ownershipEpoch: number,
): Promise<string | null> {
  return null;
}
