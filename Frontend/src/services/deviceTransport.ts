import { beginVerifiedPairing, checkAdminPassword, checkClaim, parsePairingInfo, parseWifiNetworks, validHex, wifiCredentials } from './pairingProtocol';
import { boardOrigin, browserLanError, defaultBoardAddress, fetchOwnedLanStatus } from './ownedLocalWeb';
export type { PairingSession, PairingStatus, WifiNetwork } from './pairingProtocol';

export interface PairingDevice {
  id: string;
  name: string;
}

export interface PairingInfo {
  deviceId: string;
  resetCounter: number;
  ownershipEpoch: number;
  hasSavedWifi?: boolean;
  bleSession?: number;
  challenge: string;
  proof: string;
}

export interface DeviceEnvelope {
  iv: string;
  ciphertext: string;
  tag: string;
}

const characteristicId = (number: string) => `3cee${number}-4819-4b53-83bd-3ba4284b1fb5`;
const serviceId = characteristicId('0001');
const infoId = characteristicId('0002');
const writeId = characteristicId('0003');
const replyId = characteristicId('0004');
const wifiId = characteristicId('0005');

interface GattCharacteristic {
  readValue(): Promise<DataView>;
  writeValueWithResponse(data: Uint8Array<ArrayBuffer>): Promise<void>;
}
interface GattService { getCharacteristic(uuid: string): Promise<GattCharacteristic> }
interface GattServer {
  readonly connected: boolean;
  connect(): Promise<GattServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<GattService>;
}
interface BluetoothDevice extends PairingDevice { readonly gatt?: GattServer }
interface BluetoothChooser {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<BluetoothDevice>;
}
interface GattSession { id: string; gatt: GattServer; service?: GattService; controller: AbortController; bound?: boolean }

let selected: GattSession | null = null;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

function webBluetooth() {
  return typeof navigator !== 'undefined' && globalThis.isSecureContext && globalThis.crypto?.subtle
    ? (navigator as Navigator & { bluetooth?: BluetoothChooser }).bluetooth : undefined;
}

export function isDeviceTransportAvailable(): boolean {
  return typeof webBluetooth()?.requestDevice === 'function';
}

export function isWebDoctorAvailable(_byAddress = false): boolean {
  return true;
}

function nativeOnly(): never {
  throw new Error('Use the HyGrow mobile app to pair or discover devices.');
}

export async function listPairingDevices(signal?: AbortSignal, _onFound?: (device: PairingDevice) => void): Promise<PairingDevice[]> {
  const bluetooth = webBluetooth();
  if (!bluetooth) return nativeOnly();
  if (signal?.aborted) return [];
  cancelPairing();
  let device: BluetoothDevice;
  try {
    device = await bluetooth.requestDevice({ filters: [{ services: [serviceId] }] });
  } catch (failure) {
    if (signal?.aborted || (failure as { name?: string }).name === 'NotFoundError') return [];
    throw new Error('Bluetooth setup is unavailable. Check Bluetooth and browser permissions, or use the HyGrow mobile app.');
  }
  if (signal?.aborted) return [];
  if (!device.gatt) throw new Error('Could not access the selected board’s Bluetooth service.');
  selected = { id: device.id, gatt: device.gatt, controller: new AbortController() };
  return [{ id: device.id, name: device.name || 'HyGrow board' }];
}

function currentSession(id: string) {
  if (!selected || selected.id !== id) throw new Error('Select the HyGrow board again to continue.');
  return selected;
}

async function bluetoothOperation<T>(session: GattSession, run: () => Promise<T>) {
  const { signal } = session.controller;
  if (signal.aborted) throw new Error('Bluetooth setup was cancelled.');
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  const interruption = new Promise<never>((_resolve, reject) => {
    abort = () => reject(new Error('Bluetooth setup was cancelled.'));
    signal.addEventListener('abort', abort, { once: true });
    timeout = setTimeout(() => reject(new Error('The board did not respond. Keep it nearby and try again.')), 12000);
  });
  try {
    return await Promise.race([run(), interruption]);
  } finally {
    clearTimeout(timeout);
    if (abort) signal.removeEventListener('abort', abort);
  }
}

async function characteristic(session: GattSession, uuid: string) {
  return bluetoothOperation(session, async () => {
    if (!session.gatt.connected) {
      if (session.bound) throw Object.assign(new Error('Bluetooth disconnected. Select the board again.'), { code: 'disconnected' });
      session.service = undefined;
      await session.gatt.connect();
      if (session.controller.signal.aborted) {
        // Browsers can reuse the same GATT server after a fresh chooser selection.
        if (selected?.gatt !== session.gatt) session.gatt.disconnect();
        throw new Error('Bluetooth setup was cancelled.');
      }
    }
    session.service ??= await session.gatt.getPrimaryService(serviceId);
    return session.service.getCharacteristic(uuid);
  });
}

async function read(session: GattSession, uuid: string) {
  const reader = await characteristic(session, uuid);
  return decoder.decode(await bluetoothOperation(session, () => reader.readValue()));
}

async function write(session: GattSession, payload: object) {
  const frame = encoder.encode(JSON.stringify(payload) + '\n');
  if (frame.length > 2500) throw new Error('The Bluetooth setup message is too large.');
  const writer = await characteristic(session, writeId);
  // Web Bluetooth does not expose the negotiated MTU. Twenty payload bytes fit the default ATT MTU.
  for (let offset = 0; offset < frame.length; offset += 20) {
    await bluetoothOperation(session, () => writer.writeValueWithResponse(frame.slice(offset, offset + 20)));
  }
}

export async function readPairingInfo(id: string): Promise<PairingInfo> {
  return parsePairingInfo(await read(currentSession(id), infoId));
}

export async function listWifiNetworks(id: string): Promise<string[]> {
  try { return parseWifiNetworks(await read(currentSession(id), wifiId)); }
  catch { return []; }
}

export async function getConnectedWifiSsid(): Promise<string | null> {
  return null;
}

export async function identifyPairingDevice(id: string): Promise<void> {
  await write(currentSession(id), { action: 'identify' });
}

export function cancelPairing(): void {
  const session = selected;
  selected = null;
  session?.controller.abort();
  session?.gatt.disconnect();
}

function pairingError(code: string) {
  if (code === 'admin_password') return 'The device access password is incorrect.';
  if (code === 'access_cooldown') return 'Too many attempts. Wait 30 seconds before trying the device access password again.';
  if (code === 'saved_wifi_unavailable') return 'This device has no saved Wi-Fi. Choose a new network.';
  if (['invalid_wifi', 'wifi_connection', 'wifi_invalid', 'wifi_auth', 'wifi_failed', 'wifi_join_failed'].includes(code)) {
    return 'The board could not join Wi-Fi. Check the name and password.';
  }
  if (['claim_expired', 'invalid_claim', 'claim_invalid'].includes(code)) return 'This pairing attempt expired. Select the board and try again.';
  if (['cloud_failed', 'claim_failed'].includes(code)) return 'The board joined Wi-Fi but could not finish online setup.';
  return 'The board could not finish setup. Try pairing again.';
}

export async function configureWifi(
  id: string, pairingKey: string, sealed: DeviceEnvelope, ssid: string, password: string, adminPassword: string, useSavedWifi = false,
): Promise<void> {
  checkClaim(pairingKey, sealed);
  return sendWifi(id, pairingKey, { sealed }, wifiCredentials(ssid, password, adminPassword, useSavedWifi));
}

async function sealMessage(pairingKey: string, credentials: object) {
  const keyBytes = Uint8Array.from(pairingKey.match(/../g)!, byte => Number.parseInt(byte, 16));
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key,
    encoder.encode(JSON.stringify(credentials))));
  return { iv: hex(iv), ciphertext: hex(encrypted.slice(0, -16)), tag: hex(encrypted.slice(-16)) };
}

export function supportsPairingSession(info: PairingInfo) { return info.bleSession === 1; }

export async function openPairingSession(id: string, info: PairingInfo, key: string, adminPassword: string, sealed?: DeviceEnvelope) {
  const session = currentSession(id);
  session.bound = true;
  const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!, byte => Number.parseInt(byte, 16));
  return beginVerifiedPairing({
    current: () => selected === session && session.gatt.connected && !session.controller.signal.aborted,
    close: () => { if (selected === session) cancelPairing(); },
    async send(envelope, fields) { await write(session, { ...envelope, wifi: await sealMessage(key, fields) }); },
    async read() {
      const value = JSON.parse(await read(session, replyId));
      if (!value?.iv) return value?.state === 'error' ? { state: 'error', code: value.code } : null;
      if (!validHex(value.iv, 12) || !validHex(value.tag, 16) || !/^(?:[a-f0-9]{2}){1,256}$/.test(value.ciphertext)) {
        throw new Error('The board sent an invalid Bluetooth reply.');
      }
      const decryptor = await crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, ['decrypt']);
      const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(value.iv) }, decryptor, bytes(value.ciphertext + value.tag));
      return JSON.parse(decoder.decode(clear));
    },
  }, info, key, adminPassword, sealed);
}

async function sendWifi(id: string, pairingKey: string, envelope: object, credentials: object) {
  const session = currentSession(id);
  const reply = await characteristic(session, replyId);
  await write(session, { ...envelope, wifi: await sealMessage(pairingKey, credentials) });
  const deadline = Date.now() + 65000;
  while (Date.now() < deadline) {
    if (!session.gatt.connected) throw new Error('Bluetooth disconnected during setup. Check Manage devices before trying again.');
    const value = decoder.decode(await bluetoothOperation(session, () => reply.readValue()));
    let update;
    try { update = JSON.parse(value); } catch { /* A partial board status can be checked again. */ }
    if (update?.state === 'paired') return;
    if (update?.state === 'error') throw new Error(pairingError(update.code));
    await new Promise(resolve => setTimeout(resolve, 650));
  }
  throw new Error('The board did not finish Wi-Fi setup in time. Check Manage devices before trying again.');
}

function ownerOperation(id: string, lanKey: string, epoch: number, challenge: string, action: string, fields: object) {
  if (!validHex(lanKey, 32) || !Number.isSafeInteger(epoch) || epoch < 1 || !/^[0-9a-f]{32,128}$/.test(challenge)) {
    throw new Error('This browser does not have current access to the device.');
  }
  return sendWifi(id, lanKey, { action }, { action, ownershipEpoch: epoch, challenge, ...fields });
}

export async function recoverWifi(
  id: string, lanKey: string, epoch: number, challenge: string, ssid: string, password: string, adminPassword: string, useSavedWifi = false,
): Promise<void> {
  return ownerOperation(id, lanKey, epoch, challenge, 'recover_wifi', wifiCredentials(ssid, password, adminPassword, useSavedWifi));
}

export async function changeDoctorPassword(
  id: string, lanKey: string, epoch: number, challenge: string, adminPassword: string, newAdminPassword: string,
): Promise<void> {
  checkAdminPassword(adminPassword);
  checkAdminPassword(newAdminPassword, 8);
  return ownerOperation(id, lanKey, epoch, challenge, 'change_admin', { adminPassword, newAdminPassword });
}

export async function readOwnedStatus(
  deviceId: string, ownershipEpoch: number, lanKey: string, address = defaultBoardAddress(deviceId), signal?: AbortSignal, timeoutMs?: number,
): Promise<unknown> {
  if (!address) throw new Error('Enter the board’s IP address in connection settings.');
  return fetchOwnedLanStatus(deviceId, ownershipEpoch, lanKey, address, signal, timeoutMs);
}

export async function setPairingMode(deviceId: string, epoch: number, lanKey: string, adminPassword: string, enabled: boolean,
  address = defaultBoardAddress(deviceId)): Promise<void> {
  checkAdminPassword(adminPassword);
  if (!address) throw new Error('Enter the board’s IP address in connection settings.');
  const status = await fetchOwnedLanStatus(deviceId, epoch, lanKey, address, undefined, 25000);
  const challenge = status.pairingChallenge;
  if (typeof challenge !== 'string' || !validHex(challenge, 16)) throw new Error('Update the board firmware to control pairing from the app.');
  const updated = await fetchOwnedLanStatus(deviceId, epoch, lanKey, address, undefined, 8000, adminPassword, { enabled, challenge });
  if (updated.pairingMode !== enabled) throw new Error('The board did not confirm pairing mode. Check the device light.');
}

export async function readWebDoctorUrl(
  deviceId: string, ownershipEpoch: number, lanKey: string, address = defaultBoardAddress(deviceId),
): Promise<string> {
  await readOwnedStatus(deviceId, ownershipEpoch, lanKey, address, undefined, 25000);
  return boardOrigin(address) + '/';
}

export function canRevealSavedWifiPassword(): boolean { return !browserLanError(); }

export async function revealSavedWifiPassword(deviceId: string, epoch: number, lanKey: string, adminPassword: string, address?: string) {
  checkAdminPassword(adminPassword);
  if (!address) throw new Error('Connect to the same Wi-Fi as this device.');
  const status = await fetchOwnedLanStatus(deviceId, epoch, lanKey, address, undefined, 5000, adminPassword);
  if (typeof status.savedWifiPassword !== 'string') throw new Error('The board did not return a saved Wi-Fi password.');
  return status.savedWifiPassword;
}

const webKeys = new Map<string, string>();
let webKeyOwner: string | null = null;
const keySlot = (deviceId: string, ownershipEpoch: number) => `${deviceId}:${ownershipEpoch}`;

export function clearWebDeviceKeys(ownerUid: string | null) {
  if (ownerUid === webKeyOwner) { webKeys.clear(); webKeyOwner = null; }
}

export async function storeDeviceKey(
  ownerUid: string, deviceId: string, ownershipEpoch: number, secret: string | null,
): Promise<void> {
  if (ownerUid !== webKeyOwner) { webKeys.clear(); webKeyOwner = ownerUid; }
  const slot = keySlot(deviceId, ownershipEpoch);
  if (secret && validHex(secret, 32)) webKeys.set(slot, secret);
  else webKeys.delete(slot);
}

export async function loadDeviceKey(
  ownerUid: string, deviceId: string, ownershipEpoch: number,
): Promise<string | null> {
  return webKeyOwner === ownerUid ? webKeys.get(keySlot(deviceId, ownershipEpoch)) ?? null : null;
}
