import { AppState } from 'react-native';
import { create } from 'zustand';
import { captureAuthSession } from '../services/authHeaders';
import {
  cancelPairing, isDeviceTransportAvailable, listPairingDevices, loadDeviceKey, openPairingSession,
  readPairingInfo, supportsPairingSession, type PairingDevice, type PairingSession, type PairingStatus,
} from '../services/deviceTransport';
import { refreshOwnedDevices, useDeviceDirectory } from './deviceDirectory';
import useAppStore from './useAppStore';

type BluetoothMode = {
  phase: 'idle' | 'scanning' | 'selecting' | 'connecting' | 'connected' | 'stopping' | 'error';
  uid: string | null;
  deviceId: string | null;
  ownershipEpoch: number | null;
  devices: PairingDevice[];
  status: PairingStatus | null;
  startedAt: number;
  receivedAt: number;
  frames: { status: PairingStatus; receivedAt: number }[];
  error: string;
};

const idle: BluetoothMode = {
  phase: 'idle', uid: null, deviceId: null, ownershipEpoch: null, devices: [], status: null,
  startedAt: 0, receivedAt: 0, frames: [], error: '',
};
export const useBluetoothMode = create<BluetoothMode>(() => idle);

// One physical transport is shared with Manage devices. A previous scan, poll or
// stop may complete after handoff, but only the current owner may close the link.
type Link = {
  uid: string;
  deviceId: string;
  ownershipEpoch: number;
  signedIn: () => boolean;
  unsubscribe: (() => void)[];
  scan: AbortController;
  scanning?: Promise<PairingDevice[]>;
  session?: PairingSession;
  closed: AbortController;
  paused?: boolean;
  reading?: boolean;
  wifi?: boolean;
  timer?: ReturnType<typeof setTimeout>;
};
let active: Link | null = null;

const setupHint = 'Stay near the board. If it isn’t blinking green, hold BOOT for 3 seconds and release on steady blue.';
const lost = 'Bluetooth disconnected. ' + setupHint;
const update = 'Update the HyGrow app and use board firmware 3.2.18 or later for measured Bluetooth readings.';

function release(link: Link, error = '') {
  if (active !== link) return;
  active = null;
  for (const unsubscribe of link.unsubscribe) unsubscribe();
  clearTimeout(link.timer);
  link.scan.abort();
  link.closed.abort();
  cancelPairing();
  const { uid, deviceId, ownershipEpoch } = link;
  useBluetoothMode.setState(error ? { ...idle, phase: 'error', uid, deviceId, ownershipEpoch, error } : idle);
}

export function disconnectBluetooth() {
  if (active) release(active);
  else if (useBluetoothMode.getState().phase !== 'idle') useBluetoothMode.setState(idle);
}

function current(link: Link) {
  if (active !== link) return false;
  const user = useAppStore.getState().user;
  const directory = useDeviceDirectory.getState();
  if (user?.id === link.uid && user.role === 'farmer' && link.signedIn() && directory.uid === link.uid &&
      directory.activeDeviceId === link.deviceId && directory.devices.some(device =>
        device.deviceId === link.deviceId && device.ownershipEpoch === link.ownershipEpoch)) return true;
  release(link);
  return false;
}

export async function startBluetoothScan() {
  disconnectBluetooth();
  const { uid, activeDeviceId, devices } = useDeviceDirectory.getState();
  const device = devices.find(item => item.deviceId === activeDeviceId);
  if (!uid || !device || !Number.isSafeInteger(device.ownershipEpoch) || device.ownershipEpoch < 1) {
    useBluetoothMode.setState({ phase: 'error', error: 'Select a paired board in Manage devices first.' });
    return;
  }
  const { deviceId, ownershipEpoch } = device;
  if (!isDeviceTransportAvailable()) {
    useBluetoothMode.setState({ phase: 'error', uid, deviceId, ownershipEpoch,
      error: 'Use the HyGrow mobile app or a browser with Bluetooth support.' });
    return;
  }
  const link: Link = { uid, deviceId, ownershipEpoch, signedIn: captureAuthSession(uid),
    unsubscribe: [], scan: new AbortController(), closed: new AbortController() };
  active = link;
  if (!current(link)) return;
  const check = () => { current(link); };
  link.unsubscribe = [useAppStore.subscribe(check), useDeviceDirectory.subscribe(check)];
  useBluetoothMode.setState({ phase: 'scanning', uid, deviceId, ownershipEpoch });
  const found = new Map<string, PairingDevice>();
  function discover(device: PairingDevice) {
    if (link.scan.signal.aborted || !current(link) || found.has(device.id)) return;
    found.set(device.id, device);
    useBluetoothMode.setState({ devices: [...found.values()] });
  }
  try {
    // Start the web chooser within the original button press, before any await.
    link.scanning = listPairingDevices(link.scan.signal, discover);
    const results = await link.scanning;
    if (link.scan.signal.aborted || !current(link)) return;
    results.forEach(discover);
    if (link.scan.signal.aborted || !current(link)) return;
    if (!found.size) return release(link, 'No board selected. ' + setupHint);
    useBluetoothMode.setState({ phase: 'selecting' });
  } catch (error) {
    if (link.scan.signal.aborted || !current(link)) return;
    release(link, error instanceof Error ? error.message : 'Check Bluetooth and nearby device permissions, then scan again.');
  }
}

// The native transport can lose its outstanding callback when the radio goes
// away. Bound status and stop, even if the latter is queued behind a lost read.
async function bounded<T>(link: Link, task: Promise<T>): Promise<T> {
  const { signal } = link.closed;
  const deadline = Date.now() + 15_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: () => void;
  const interruption = new Promise<never>((_, reject) => {
    cancel = () => reject(new Error(lost));
    timer = setTimeout(cancel, 15_000);
    signal.addEventListener('abort', cancel);
  });
  try {
    const reply = await Promise.race([task, interruption]);
    if (Date.now() >= deadline) throw new Error(lost);
    return reply;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel!);
  }
}

async function read(link: Link) {
  if (!current(link) || !link.session || link.paused || link.reading || useBluetoothMode.getState().phase === 'stopping') return;
  link.reading = true;
  try {
    const status = await bounded(link, link.session.status());
    if (!current(link) || useBluetoothMode.getState().phase === 'stopping') return;
    if (status.state === 'paired') return release(link);
    if (link.paused) return;
    // A user can deliberately open Bluetooth on a board already using Wi-Fi.
    // Only a subsequent offline → online transition should close that session.
    if (link.wifi === false && status.wifi === true) return stopBluetooth();
    if (typeof status.wifi === 'boolean') link.wifi = status.wifi;
    const { startedAt, frames } = useBluetoothMode.getState();
    const receivedAt = Date.now();
    const measured = status.measured === true && (status.sample ?? 0) > 0 && status.age !== null &&
      !frames.some(frame => frame.status.sample === status.sample);
    useBluetoothMode.setState({
      phase: 'connected', status, receivedAt, startedAt: startedAt || receivedAt,
      frames: measured ? [...frames.slice(-49), { status, receivedAt }] : frames,
    });
    if (active === link && !link.paused && useBluetoothMode.getState().phase === 'connected') {
      link.timer = setTimeout(() => { void read(link); }, 3000);
    }
  } catch {
    if (current(link) && useBluetoothMode.getState().phase !== 'stopping') release(link, lost);
  } finally {
    link.reading = false;
  }
}

export async function connectBluetooth(peripheralId: string, password: string) {
  const link = active;
  const { phase, devices } = useBluetoothMode.getState();
  if (!link || !current(link) || (phase !== 'scanning' && phase !== 'selecting') ||
      !devices.some(device => device.id === peripheralId)) return;
  if (!password) return release(link, 'Enter the device access password to use Bluetooth.');
  const { uid, deviceId, ownershipEpoch } = link;
  useBluetoothMode.setState({ phase: 'connecting', devices: [] });
  link.scan.abort();
  try {
    // The native scanner must finish releasing its callback before GATT connects.
    await link.scanning?.catch(() => {});
    if (!current(link)) return;
    const info = await readPairingInfo(peripheralId);
    if (!current(link)) return;
    if (info.deviceId !== deviceId) return release(link, 'That’s a different board. Select the one shown on your dashboard.');
    if (info.ownershipEpoch !== ownershipEpoch) return release(link, 'Ownership changed. Pair this board again in Manage devices.');
    if (!supportsPairingSession(info)) return release(link, update);
    let key = await loadDeviceKey(uid, deviceId, ownershipEpoch);
    if (!current(link)) return;
    if (!key) {
      await refreshOwnedDevices(uid);
      if (!current(link)) return;
      key = await loadDeviceKey(uid, deviceId, ownershipEpoch);
      if (!current(link)) return;
    }
    if (!key) return release(link, 'Connect to the internet once to restore your access to this board.');
    const session = await openPairingSession(peripheralId, info, key, password);
    if (!current(link)) return;
    link.session = session;
    // OS permission prompts and the browser chooser may temporarily hide the
    // app. Only gate authenticated polling, never discovery or verification.
    link.paused = AppState.currentState === 'background' || AppState.currentState === 'inactive';
    const subscription = AppState.addEventListener('change', state => {
      const paused = state !== 'active';
      if (paused === link.paused || !current(link)) return;
      link.paused = paused;
      if (paused) clearTimeout(link.timer);
      else {
        const state = useBluetoothMode.getState();
        if (state.phase === 'connected' && Date.now() - state.receivedAt >= 15_000) {
          useBluetoothMode.setState({ status: null, frames: [] });
        }
        void read(link);
      }
    });
    link.unsubscribe.push(() => subscription.remove());
    await read(link);
  } catch (error) {
    if (!current(link)) return;
    const code = (error as { code?: string } | null)?.code;
    release(link, code === 'access_cooldown' ? 'Too many attempts. Wait 30 seconds before trying the device access password again.'
      : code === 'admin_password' ? 'Incorrect device access password. Scan again and retry.'
      : code === 'invalid_claim' ? 'Check the board’s ownership in Manage devices and try again.'
        : code === 'unsupported_board' ? update : lost);
  }
}

export async function stopBluetooth() {
  const link = active;
  if (!link?.session) return disconnectBluetooth();
  if (!current(link) || useBluetoothMode.getState().phase === 'stopping') return;
  clearTimeout(link.timer);
  useBluetoothMode.setState({ phase: 'stopping', status: null, receivedAt: 0, frames: [] });
  if (!current(link)) return;
  try {
    await bounded(link, link.session.stop());
    release(link);
  } catch {
    release(link, 'Bluetooth disconnected. The board did not confirm that pairing is off. Check its light or Connection settings.');
  }
}
