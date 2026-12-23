import { parseLocalStatusUrl } from './localIotService';

export function browserLanError() {
  if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) return 'Open HyGrow over HTTPS for Direct and device calibration.';
  const version = chromiumVersion();
  const declaresLocalAddress = typeof Request !== 'undefined' && 'targetAddressSpace' in Request.prototype;
  if (!declaresLocalAddress && version < 142) {
    return 'This browser cannot connect to a HyGrow board from the website. Use an up-to-date desktop Chrome or Edge, or the HyGrow mobile app.';
  }
  return null;
}

export function chromiumVersion() {
  return Number(/\b(?:HeadlessChrome|Chrome|Edg)\/(\d+)/.exec(globalThis.navigator?.userAgent ?? '')?.[1]) || 0;
}

export function defaultBoardAddress(deviceId: string) {
  return /^esp32-[a-f0-9]{12}$/i.test(deviceId) ? `hygrow-${deviceId.slice(-4).toLowerCase()}.local` : '';
}

export function boardOrigin(address: string) { return parseLocalStatusUrl(address).origin; }

export async function localNetworkPermission() {
  for (const name of ['local-network', 'local-network-access']) {
    try { return (await globalThis.navigator?.permissions?.query({ name: name as PermissionName }))?.state; }
    catch { /* Older Chromium releases use the previous permission name. */ }
  }
}

export const localPermissionPrompt = 'Allow Local Network Access to use Direct.';
const localPermissionDenied = 'Local Network Access is blocked. Allow it in this site’s browser settings, then try again.';
type Board = { deviceId: string; ownershipEpoch: number; hardwareId?: string };
const verifiedHostnames = new Map<string, string>();

export async function discoverOwnedLanStatus(board: Board, lanKey: string, signal?: AbortSignal,
  { requestPermission = false, previousAddress }: { requestPermission?: boolean; previousAddress?: string } = {}) {
  const unsupported = browserLanError();
  if (unsupported) throw new Error(unsupported);
  const permission = await localNetworkPermission();
  if (permission === 'denied') throw new Error(localPermissionDenied);
  if (permission === 'prompt' && !requestPermission) throw new Error(localPermissionPrompt);
  const hardwareId = board.hardwareId && defaultBoardAddress(board.hardwareId) ? board.hardwareId : board.deviceId;
  const hostname = defaultBoardAddress(hardwareId);
  const uniqueHostname = hostname ? `${hardwareId.toLowerCase()}.local` : '';
  const boardKey = `${board.deviceId}:${board.ownershipEpoch}`;
  const candidates = [...new Set([verifiedHostnames.get(boardKey), hostname, uniqueHostname, previousAddress]
    .filter((address): address is string => Boolean(address)))];
  for (const address of candidates) {
    if (signal?.aborted) throw new Error('Cancelled.');
    try {
      const status = await fetchOwnedLanStatus(board.deviceId, board.ownershipEpoch, lanKey, address, signal,
        requestPermission && permission !== 'granted' ? 25000 : 2500);
      if (signal?.aborted) throw new Error('Cancelled.');
      if (!board.hardwareId || status.hardwareId === board.hardwareId) {
        if (address === hostname || address === uniqueHostname) {
          const oldest = verifiedHostnames.keys().next().value;
          if (oldest && verifiedHostnames.size >= 100 && !verifiedHostnames.has(boardKey)) verifiedHostnames.delete(oldest);
          verifiedHostnames.set(boardKey, address);
        }
        return { status, address };
      }
    } catch {
      if (signal?.aborted) throw new Error('Cancelled.');
      if (await localNetworkPermission() === 'denied') throw new Error(localPermissionDenied);
    }
  }
  throw new Error('Couldn’t find this device on Wi-Fi. Check that it’s powered on and on the same network.');
}

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');

function fromHex(value: unknown, bytes?: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || !/^(?:[a-f0-9]{2})+$/.test(value) ||
    (bytes !== undefined && value.length !== 2 * bytes) || value.length > 65536) throw new Error('The device response could not be verified.');
  return Uint8Array.from(value.match(/../g)!, byte => Number.parseInt(byte, 16));
}

export async function fetchOwnedLanStatus(deviceId: string, epoch: number, lanKey: string, address: string,
  signal?: AbortSignal, timeoutMs = 5000, adminPassword?: string, pairing?: { enabled: boolean; challenge: string }): Promise<Record<string, unknown>> {
  const unsupported = browserLanError();
  if (unsupported) throw new Error(unsupported);
  if (!/^[a-z0-9_-]{1,128}$/i.test(deviceId) || !Number.isSafeInteger(epoch) || epoch < 1) {
    throw new Error('This board does not have a valid local access record.');
  }
  const endpoint = boardOrigin(address) + '/api/owned-status';
  const key = fromHex(lanKey, 32);
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const encoder = new TextEncoder();
  const signer = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const purpose = pairing ? 'lan-pairing-v1' : adminPassword === undefined ? 'lan-v1' : 'lan-wifi-v1';
  const proof = hex(new Uint8Array(await crypto.subtle.sign('HMAC', signer, encoder.encode(`${purpose}\n${deviceId}\n${epoch}\n${nonce}`))));
  let access;
  if (adminPassword !== undefined) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encryptor = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
    const action = pairing ? pairing.enabled ? 'start_pairing' : 'stop_pairing' : 'reveal_wifi';
    const clear = encoder.encode(JSON.stringify({ action, nonce, adminPassword, challenge: pairing?.challenge }));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, encryptor, clear));
    access = { iv: hex(iv), ciphertext: hex(sealed.subarray(0, -16)), tag: hex(sealed.subarray(-16)) };
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, timeoutMs);
  try {
    const options: RequestInit & { targetAddressSpace: 'local' } = {
      method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error', targetAddressSpace: 'local',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nonce, ownershipEpoch: epoch, proof, [pairing ? 'pairingAccess' : 'wifiAccess']: access }), signal: controller.signal,
    };
    let response;
    try { response = await fetch(endpoint, options); }
    catch {
      if (signal?.aborted) throw new Error('Cancelled.');
      if (await localNetworkPermission() === 'denied') throw new Error(localPermissionDenied);
      throw new Error('Could not reach the board over Wi-Fi.');
    }
    if (response.status === 429) throw new Error('Too many attempts. Wait 30 seconds before trying the device access password again.');
    if (response.status === 403 && pairing) throw new Error('Check the device access password and try again.');
    if (response.status === 403) throw new Error(adminPassword !== undefined
      ? 'Check the device access password and make sure setup mode is open. Password reveal requires firmware 3.2.14 or newer.'
      : 'This address did not verify as the selected board. Check its address or reconnect to your account.');
    if (!response.ok) throw new Error('The board did not return Direct readings. Check its firmware and try again.');
    const sealed = await response.json();
    const cipher = fromHex(sealed.ciphertext);
    const tag = fromHex(sealed.tag, 16);
    const joined = new Uint8Array(cipher.length + tag.length);
    joined.set(cipher);
    joined.set(tag, cipher.length);
    try {
      const decryptor = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
      const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromHex(sealed.iv, 12) }, decryptor, joined);
      const reply = JSON.parse(new TextDecoder().decode(clear));
      if (reply.requestNonce !== nonce || reply.ownershipEpoch !== epoch || reply.status?.deviceId !== deviceId) throw new Error();
      return reply.status;
    } catch { throw new Error('The board could not be verified on this network.'); }
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
