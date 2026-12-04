import { boardOrigin, browserLanError, chromiumVersion } from './ownedLocalWeb';
import { checkAdminPassword } from './pairingProtocol';

export const calibrationSensors = {
  tds: { label: 'Total dissolved solids (TDS)', anchor: 'tds-calibration' },
  water_level: { label: 'Water level', anchor: 'water-level-calibration' },
  ph: { label: 'pH sensor', anchor: 'ph-calibration' },
} as const;
export type CalibrationSensor = keyof typeof calibrationSensors;

export function webCalibrationIssue() {
  const lanIssue = browserLanError();
  if (lanIssue) return lanIssue;
  if (typeof WebSocket === 'undefined' || chromiumVersion() < 147) {
    return 'Calibrating on this page requires a browser with local WebSockets. Use current desktop Chrome or Edge, or open Web Doctor.';
  }
  return null;
}

type DoctorSample = {
  deviceId: string;
  bootId: string;
  sampleSequence: number;
  sampleAgeMs: number | null;
  readIntervalMs: number;
  sensorStatus?: Partial<Record<CalibrationSensor, { state: string; enabled: boolean; simulated: boolean }>>;
  tds?: number | null;
  wl_voltage_mv?: number | null;
  ph_voltage_mv?: number | null;
};
export type CalibrationReading = { value: number; bootId: string; sampleSequence: number };
type CalibrationCommand = { command: 'capture_wl_empty' | 'capture_wl_full' }
  | { command: 'calibrate_tds'; target_ppm: number; tds_k: number }
  | { command: 'calibrate_ph'; offset: number; slope: number };

export function fitPhCalibration(ph7: CalibrationReading, ph4: CalibrationReading) {
  if (ph4.bootId !== ph7.bootId) throw new Error('The board restarted. Capture both buffer readings again.');
  if (ph4.sampleSequence <= ph7.sampleSequence) throw new Error('Wait for a new reading from the pH 4.0 buffer.');
  if (![ph7.value, ph4.value].every(value => Number.isFinite(value) && value > 0 && value <= 3300)) {
    throw new Error('Check the pH probe. A valid raw voltage is required.');
  }
  const difference = (ph7.value - ph4.value) / 1000;
  if (Math.abs(difference) < 0.005) throw new Error('The buffer readings are too close. Rinse the probe and check the pH 4.0 buffer.');
  const slope = 3 / difference;
  const offset = 7 - slope * ph7.value / 1000;
  if (!Number.isFinite(offset) || Math.abs(slope) > 20 || Math.abs(offset) > 100) {
    throw new Error('These buffer readings give an unsupported calibration. Check the buffers and probe.');
  }
  return { slope: Number(slope.toFixed(6)), offset: Number(offset.toFixed(6)) };
}

export function openCalibrationSession(address: string, deviceId: string, verifiedBootId: string, passphrase: string,
  signal: AbortSignal, onChange: () => void) {
  checkAdminPassword(passphrase);
  const socket = new WebSocket(boardOrigin(address).replace(/^http:/, 'ws:') + '/ws');
  let password = passphrase;
  let ready = false;
  let authenticated = false;
  let reading: DoctorSample | undefined;
  let receivedAt = 0;
  let tdsFactor: number | undefined;
  let failure = '';
  let readyResolve: () => void;
  let readyReject: (error: Error) => void;
  const connected = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  let awaiting: { name: CalibrationCommand['command']; timer: ReturnType<typeof setTimeout>;
    resolve: (millivolts?: number) => void; reject: (error: Error) => void } | undefined;
  const handshake = setTimeout(() => stop('Web Doctor did not respond. Check its address and browser Local Network Access.'), 12000);
  const abort = () => stop('Calibration was cancelled.');
  signal.addEventListener('abort', abort, { once: true });

  function stop(message: string) {
    if (failure) return;
    failure = message;
    password = passphrase = '';
    signal.removeEventListener('abort', abort);
    clearTimeout(handshake);
    readyReject(new Error(message));
    if (awaiting) {
      clearTimeout(awaiting.timer);
      awaiting.reject(new Error(message));
      awaiting = undefined;
    }
    socket.close();
    onChange();
  }

  socket.addEventListener('error', () => stop('The browser could not reach Web Doctor. Check Local Network Access or open Web Doctor directly.'));
  socket.addEventListener('close', () => stop('Web Doctor disconnected. Reconnect and start the calibration again.'));
  socket.addEventListener('message', event => {
    if (failure || typeof event.data !== 'string') return;
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message?.type === 'auth_status') {
      if (authenticated) return stop('Web Doctor locked this session. Reconnect before calibrating.');
      if (typeof message.telemetry_boot_id !== 'string') return stop('Update this device to calibrate here, or open Web Doctor.');
      if (message.telemetry_boot_id !== verifiedBootId) return stop('The board restarted or the connection changed. Reconnect before calibrating.');
      if (message.setup_required) return stop('Set a device access password on this board before calibrating here.');
      if (!password) return;
      socket.send(JSON.stringify({ command: 'auth', password, session_only: true }));
      password = passphrase = '';
    } else if (message?.type === 'auth_result') {
      if (!message.ok) return stop(message.error || 'Web Doctor could not unlock calibration.');
      authenticated = true;
    } else if (authenticated && message?.type === 'config') {
      tdsFactor = Number.isFinite(message.tds_k) && message.tds_k > 0 ? message.tds_k : undefined;
    } else if (authenticated && message?.type === 'data') {
      if (message.deviceId !== deviceId || message.bootId !== verifiedBootId) return stop('The board session changed. Reconnect before calibrating.');
      if (!Number.isSafeInteger(message.sampleSequence) || (reading && message.sampleSequence < reading.sampleSequence)) return;
      reading = message;
      receivedAt = Date.now();
      if (!ready) { ready = true; clearTimeout(handshake); readyResolve(); }
      onChange();
    } else if (authenticated && message?.type === 'command_result' && awaiting && message.command === awaiting.name) {
      const command = awaiting;
      awaiting = undefined;
      clearTimeout(command.timer);
      if (message.ok) command.resolve(Number.isFinite(message.millivolts) ? message.millivolts : undefined);
      else command.reject(new Error(message.error || 'The board could not save this calibration.'));
    }
  });
  if (signal.aborted) abort();

  function getReading(sensor: CalibrationSensor): CalibrationReading {
    if (failure) throw new Error(failure);
    const field = sensor === 'ph' ? 'ph_voltage_mv' : sensor === 'tds' ? 'tds' : 'wl_voltage_mv';
    const value = reading?.[field];
    const age = reading?.sampleAgeMs;
    const health = reading?.sensorStatus?.[sensor];
    const available = health?.enabled && !health.simulated &&
      (health.state === 'healthy' || (sensor === 'water_level' && health.state === 'waiting'));
    if (!reading?.sampleSequence || !available || typeof value !== 'number' || !Number.isFinite(value) ||
      typeof age !== 'number' || age + Date.now() - receivedAt > Math.max(10000, 3 * reading.readIntervalMs)) {
      throw new Error('Wait for a fresh reading from the enabled physical sensor. Demo, stale, and failed readings cannot be used.');
    }
    if (sensor === 'ph' && (value <= 0 || value > 3300)) throw new Error('Check the pH probe. A valid raw voltage is required.');
    return { value, bootId: reading.bootId, sampleSequence: reading.sampleSequence };
  }

  function command(payload: CalibrationCommand) {
    if (!ready || failure || awaiting || socket.readyState !== WebSocket.OPEN) throw new Error(failure || 'Reconnect to Web Doctor to calibrate.');
    return new Promise<number | undefined>((resolve, reject) => {
      awaiting = { name: payload.command, resolve, reject, timer: setTimeout(() => {
        stop('The board did not confirm the command. Check the calibration in Web Doctor before trying again.');
      }, 12000) };
      try { socket.send(JSON.stringify(payload)); }
      catch { stop('Web Doctor disconnected before the command could be sent.'); }
    });
  }

  return {
    connected, getReading,
    get error() { return failure; },
    close: abort,
    async captureWater(full: boolean) {
      getReading('water_level');
      return command({ command: full ? 'capture_wl_full' : 'capture_wl_empty' });
    },
    async saveTds(input: string) {
      const target = Number(input.trim());
      if (!input.trim() || !Number.isFinite(target) || target <= 0 || target > 10000) throw new Error('Enter the reference solution’s value, above 0 and up to 10,000 ppm.');
      const { value } = getReading('tds');
      if (!tdsFactor || value <= 0) throw new Error('Wait for a positive TDS reading and the board’s calibration settings.');
      const factor = Number((tdsFactor * target / value).toFixed(2));
      if (factor <= 0 || factor > 100) throw new Error('This reference and reading give an unsupported scale factor.');
      await command({ command: 'calibrate_tds', target_ppm: target, tds_k: factor });
    },
    async savePh(ph7: CalibrationReading, ph4: CalibrationReading) {
      getReading('ph');
      await command({ command: 'calibrate_ph', ...fitPhCalibration(ph7, ph4) });
    },
  };
}
