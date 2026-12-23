import { appendHistory, freshness, SENSOR_HEALTH_KEYS, type HistoryPoint, type Telemetry } from './telemetry.ts';
import type { PairingStatus } from '../services/pairingProtocol';
import type { OwnedDevice } from '../services/ownedDevices';
import type { useBluetoothMode } from '../store/bluetoothMode';

type Link = ReturnType<typeof useBluetoothMode.getState>;

// Session-relative history stays separate from the board's persisted boot timeline.
function sample(board: OwnedDevice, start: number, status: PairingStatus, receivedAt: number): Telemetry {
  const [temperature, humidity, waterTemp, tds, lightIntensity, ph, waterLevel, vpd] =
    status.age === null ? Array(8).fill(null) : status.v;
  const values = { temperature, humidity, waterTemp, tds, lightIntensity, ph, waterLevel, vpd };
  const sensorStatus: Telemetry['sensorStatus'] = {};
  for (const [name, value] of Object.entries(values)) {
    const key = SENSOR_HEALTH_KEYS[name];
    const available = Number.isFinite(value) || sensorStatus[key]?.state === 'healthy';
    sensorStatus[key] = { enabled: true, simulated: false, state: available ? 'healthy' : 'waiting' };
  }
  const sampledAt = status.age === null ? null : receivedAt - status.age;
  return {
    ...values, deviceId: board.deviceId, hardwareId: board.hardwareId ?? board.deviceId,
    bootId: 'bluetooth-' + start, source: 'bluetooth', receivedAt, uploadedAt: null,
    bluetoothPreview: !status.measured,
    sampleSequence: status.sample ?? (sampledAt === null ? 0 : 1),
    sampledUptimeMs: sampledAt ?? 0, sampleAgeMs: status.age, readIntervalMs: status.interval ?? 3000,
    lastSensorTimestamp: sampledAt !== null && sampledAt > 0 ? new Date(sampledAt).toISOString() : null,
    sensorStatus, co2: null, pumpStatus: null, autoMode: null, tdsCompensationFallback: false,
  };
}

export function bluetoothDashboard(link: Link, uid: string | undefined | null, board?: OwnedDevice, now = Date.now()) {
  if (link.phase !== 'connected' || !uid || !board || link.uid !== uid || link.deviceId !== board.deviceId ||
      link.ownershipEpoch !== board.ownershipEpoch || !link.status || now - link.receivedAt > 15_000) return null;
  const current = sample(board, link.startedAt, link.status, link.receivedAt);
  const history = link.frames.reduce<HistoryPoint[]>((points, frame) => {
    if (!frame.status.measured || !frame.status.sample || frame.status.age === null) return points;
    return appendHistory(points, sample(board, link.startedAt, frame.status, frame.receivedAt));
  }, []);
  return {
    current, history, source: 'bluetooth' as const, deviceId: board.deviceId,
    loading: false, switchingTo: null, stale: freshness(current, now).stale, isOffline: false,
    isLastKnown: false, error: null, localError: null, cloudError: null,
  };
}
