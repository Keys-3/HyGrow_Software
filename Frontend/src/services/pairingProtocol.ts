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
  if (!ssid || ssid.includes('\0') || password.includes('\0') || text.encode(ssid).length > 32 || text.encode(password).length > 64) {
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

export interface WifiNetwork {
  ssid: string;
  rssi: number;
  secure: boolean;
}

export interface PairingStatus {
  state: 'verified' | 'joining' | 'pending' | 'error' | 'paired';
  code?: string;
  /** Optional dashboard metadata. Older boards only supply a setup preview. */
  measured?: boolean;
  wifi?: boolean;
  interval?: number;
  sample?: number;
  /** Age of the sample on the board, in milliseconds. */
  age: number | null;
  /** Air °C, humidity %, water °C, TDS ppm, lux, pH, water level %, VPD kPa. */
  v: (number | null)[];
}

export interface PairingSession {
  scan(): Promise<WifiNetwork[]>;
  status(): Promise<PairingStatus>;
  join(ssid: string, password: string, useSavedWifi?: boolean): Promise<void>;
  identify(): Promise<void>;
  stop(): Promise<void>;
}

interface PairingChannel {
  send(envelope: object, fields: object): Promise<void>;
  /** Authenticated payload, or a pre-verification rejection without a sequence number. */
  read(): Promise<Record<string, unknown> | null>;
  current(): boolean;
  close(): void;
}

const setupErrors: Record<string, string> = {
  access_cooldown: 'Too many attempts. Wait 30 seconds before trying the device access password again.',
  admin_password: 'The device access password is incorrect.',
  saved_wifi_unavailable: 'This board has no saved Wi-Fi. Choose a network.',
  invalid_wifi: 'Check the Wi-Fi name and password length.',
  wifi_connection: 'The board could not connect. Move it closer to your router or try another network.',
  wifi_not_found: 'The board lost sight of this Wi-Fi network. Refresh the list and try again.',
  wifi_auth: 'Wi-Fi rejected the password. Check it and try again.',
  cloud_unavailable: 'The board joined Wi-Fi but could not reach HyGrow. Check internet access or try another network.',
  claim_expired: 'This pairing request expired. Select the board again.',
  invalid_claim: 'Pairing could not be verified. Select the board again.',
  storage: 'The board could not save the network. Try again.',
  scan_failed: 'The board could not scan for networks. Refresh the list.',
  busy: 'The board is busy. Wait a moment and try again.',
  disconnected: 'Bluetooth disconnected. Stay near the board and select it again.',
  timeout: 'The board did not respond in time. Keep it nearby and try again.',
  invalid_response: 'The Bluetooth reply could not be verified. Select the board again.',
};

function setupError(value: unknown) {
  const code = typeof value === 'string' && Object.prototype.hasOwnProperty.call(setupErrors, value) ? value : 'invalid_response';
  return Object.assign(new Error(setupErrors[code]), { code });
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function readings(reply: Record<string, unknown>): PairingStatus {
  const { age, v, code, state } = reply;
  if (state === 'paired') return { state, age: null, v: [] };
  if ((state !== 'verified' && state !== 'joining' && state !== 'pending' && state !== 'error')
    || !(age === null || (typeof age === 'number' && Number.isSafeInteger(age) && age >= 0))
    || !Array.isArray(v) || v.length !== 8 || !v.every(value => value === null || Number.isFinite(value))) {
    throw setupError('invalid_response');
  }
  return {
    age, v, state, ...(typeof code === 'string' && { code }),
    ...(reply.m === true && { measured: true }),
    ...(typeof reply.w === 'boolean' && { wifi: reply.w }),
    ...(typeof reply.i === 'number' && Number.isSafeInteger(reply.i) && reply.i > 0 && reply.i <= 2147483647 && { interval: reply.i }),
    ...(typeof reply.s === 'number' && Number.isSafeInteger(reply.s) && reply.s >= 0 && { sample: reply.s }),
  };
}

function network(value: unknown): WifiNetwork {
  const row = value as Partial<WifiNetwork> | null;
  if (!row || typeof row.ssid !== 'string' || !row.ssid || row.ssid.includes('\0') || new TextEncoder().encode(row.ssid).length > 32
    || typeof row.rssi !== 'number' || !Number.isInteger(row.rssi) || row.rssi < -127 || row.rssi > 0 || typeof row.secure !== 'boolean') {
    throw setupError('invalid_response');
  }
  return { ssid: row.ssid, rssi: row.rssi, secure: row.secure };
}

// All three platforms share the same request queue. Release the queue between Wi-Fi
// polls so live samples, identify and stop continue to work while joining a router.
export async function beginVerifiedPairing(channel: PairingChannel, info: PairingInfo, key: string,
  adminPassword: string, sealed?: DeviceEnvelope): Promise<PairingSession> {
  checkAdminPassword(adminPassword);
  const { challenge, ownershipEpoch } = info;
  if (sealed) checkClaim(key, sealed);
  if (info.bleSession !== 1 || !validHex(key, 32) || !validHex(challenge, 16) ||
    !Number.isSafeInteger(ownershipEpoch) || ownershipEpoch < (sealed ? 0 : 1)) throw setupError('invalid_claim');
  let seq = 0;
  let joined = false;
  let joining = false;
  let joinSequence = 0;
  let queue = Promise.resolve();

  function confirmed(reply: Record<string, unknown> | null) {
    if (!joining || !joinSequence || reply?.challenge !== challenge || reply.state !== 'paired' ||
      typeof reply.seq !== 'number' || !Number.isSafeInteger(reply.seq) || reply.seq < joinSequence || reply.seq > seq) return false;
    joined = true;
    channel.close();
    return true;
  }

  async function exchange(command: string, fields: object) {
    if (joined) return { state: 'paired' };
    if (!channel.current()) throw setupError('disconnected');
    // On success the board leaves a final encrypted acknowledgement readable for
    // a short grace period. Read it before sending a multi-chunk browser status request.
    if (joining && joinSequence && command === 'status') {
      const final = await channel.read();
      if (!channel.current()) throw setupError('disconnected');
      if (confirmed(final)) return { state: 'paired' };
    }
    const verify = command === 'verify';
    const request = verify ? 0 : ++seq;
    if (command === 'join') joinSequence = request;
    await channel.send(verify ? { action: 'verify', sealed } : { action: 'session' }, verify
      ? { action: 'verify', challenge, ownershipEpoch, ...fields } : { challenge, seq: request, command, ...fields });
    const started = Date.now();
    while (Date.now() - started < 12000) {
      if (!channel.current()) throw setupError('disconnected');
      const reply = await channel.read();
      if (!channel.current()) throw setupError('disconnected');
      // The characteristic can still contain the previous request's reply.
      if (reply && reply.challenge === challenge && Number.isSafeInteger(reply.seq)) {
        if (confirmed(reply)) return reply;
        if (reply.seq === request) {
          if (reply.state === 'error' && (command !== 'status' || !Array.isArray(reply.v))) throw setupError(reply.code);
          return reply;
        }
      }
      // Before the board has accepted a key it can only send a generic failure.
      if (verify && reply?.state === 'error' && reply.seq === undefined && Date.now() - started > 750) {
        throw setupError(reply.code);
      }
      await wait(140);
    }
    throw setupError('timeout');
  }
  function command(name: string, fields: object = {}): Promise<Record<string, unknown>> {
    const task = queue.then(() => exchange(name, fields));
    queue = task.then(() => {}, () => {});
    return task;
  }
  const verified = await command('verify', { adminPassword });
  if (verified.state !== 'verified') throw setupError('invalid_response');

  return {
    async status() { return readings(await command('status')); },
    async identify() {
      const reply = await command('identify');
      if (reply.state !== 'verified' && reply.state !== 'joining' && reply.state !== 'pending') throw setupError('invalid_response');
    },
    async stop() {
      const reply = await command('stop');
      if (reply.state !== 'stopped') throw setupError('invalid_response');
      channel.close();
    },
    async scan() {
      if (joining) throw setupError('busy');
      await command('rescan');
      const found = new Map<string, WifiNetwork>();
      let offset = 0;
      const deadline = Date.now() + 20000;
      while (true) {
        const page = await command('networks', { offset });
        if (page.scanning === true) {
          if (Date.now() >= deadline) throw setupError('scan_failed');
          await wait(550);
          continue;
        }
        if (!Array.isArray(page.networks)) throw setupError('invalid_response');
        for (const value of page.networks) {
          const row = network(value);
          const prior = found.get(row.ssid);
          if (!prior || (row.secure && !prior.secure) || (row.secure === prior.secure && prior.rssi < row.rssi)) found.set(row.ssid, row);
        }
        if (page.next == null) return [...found.values()].sort((a, b) => b.rssi - a.rssi || a.ssid.localeCompare(b.ssid));
        if (typeof page.next !== 'number' || !Number.isInteger(page.next) || page.next <= offset || page.next > 255) {
          throw setupError('invalid_response');
        }
        offset = page.next;
      }
    },
    async join(ssid, password, useSavedWifi = false) {
      if (joining || joined) throw setupError('busy');
      if (!useSavedWifi) checkWifi(ssid, password);
      joining = true;
      try {
        let reply = await command('join', useSavedWifi ? { useSavedWifi } : { ssid, password });
        const deadline = Date.now() + 80000;
        while (reply.state !== 'paired') {
          if (reply.state === 'error') throw setupError(reply.code);
          if (reply.state !== 'joining' && reply.state !== 'pending') throw setupError('invalid_response');
          if (Date.now() >= deadline) throw setupError('timeout');
          await wait(1100);
          reply = await command('status');
        }
      } finally { joining = false; joinSequence = 0; }
    },
  };
}
