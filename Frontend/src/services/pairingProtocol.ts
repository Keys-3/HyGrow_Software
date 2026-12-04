import type { DeviceEnvelope, PairingInfo } from './deviceTransport';

export function validHex(value: string, bytes: number): boolean {
  return typeof value === 'string' && value.length === bytes * 2 && /^[0-9a-f]+$/.test(value);
}

export function parsePairingInfo(payload: string): PairingInfo {
  const value = JSON.parse(payload) as Partial<PairingInfo> | null;
  if (!value || typeof value.deviceId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value.deviceId)
    || !Number.isSafeInteger(value.resetCounter) || (value.resetCounter ?? -1) < 0
    || !Number.isSafeInteger(value.ownershipEpoch) || (value.ownershipEpoch ?? -1) < 0
    || (value.hasSavedWifi !== undefined && typeof value.hasSavedWifi !== 'boolean')
    || typeof value.challenge !== 'string' || !/^[0-9a-f]{32,128}$/.test(value.challenge)
    || typeof value.proof !== 'string' || !validHex(value.proof, 32)) {
    throw new Error('This board did not provide a valid pairing identity.');
  }
  return value as PairingInfo;
}

export function parseWifiNetworks(payload: string): string[] {
  const value: unknown = JSON.parse(payload);
  return Array.isArray(value)
    ? [...new Set(value.filter((ssid): ssid is string => typeof ssid === 'string' && ssid.length > 0 && ssid.length <= 32))]
    : [];
}

export function checkWifi(ssid: string, password: string) {
  const text = new TextEncoder();
  if (!ssid || text.encode(ssid).length > 32 || text.encode(password).length > 64) {
    throw new Error('Enter a Wi-Fi name up to 32 bytes and a password up to 64 bytes.');
  }
}

export function checkAdminPassword(password: string, minimum = 1) {
  const bytes = new TextEncoder().encode(password).length;
  if (bytes < minimum || bytes > 64 || password.includes('\0')) {
    throw new Error('Enter a valid device access password.');
  }
}

export function wifiCredentials(ssid: string, password: string, adminPassword: string, useSavedWifi: boolean) {
  checkAdminPassword(adminPassword);
  if (useSavedWifi) return { useSavedWifi: true, adminPassword };
  checkWifi(ssid, password);
  return { ssid, password, adminPassword };
}

export function checkClaim(pairingKey: string, sealed: DeviceEnvelope) {
  if (!validHex(pairingKey, 32) || !sealed || !validHex(sealed.iv, 12) || !validHex(sealed.tag, 16)
    || typeof sealed.ciphertext !== 'string' || !sealed.ciphertext || sealed.ciphertext.length > 8192
    || sealed.ciphertext.length % 2 !== 0 || !/^[0-9a-f]+$/.test(sealed.ciphertext)) {
    throw new Error('This pairing attempt is invalid. Scan and select the board again.');
  }
}
