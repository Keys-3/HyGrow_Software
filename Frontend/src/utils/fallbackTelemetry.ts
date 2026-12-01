import type { Telemetry, HistoryPoint } from './telemetry';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const EMPTY_TELEMETRY: Telemetry = {
  deviceId: '', hardwareId: '', bootId: '', sampleSequence: 0,
  sampledUptimeMs: 0, sampleAgeMs: null, readIntervalMs: 2000, source: 'cloud',
  receivedAt: 0, uploadedAt: null, lastSensorTimestamp: null, sensorStatus: {},
  temperature: null, humidity: null, ph: null, tds: null, waterLevel: null,
  lightIntensity: null, vpd: null, waterTemp: null, co2: null,
  pumpStatus: null, autoMode: null, tdsCompensationFallback: false,
};

type LastKnownTelemetry = { telemetry: Telemetry | null; history: HistoryPoint[] };
const EMPTY_CACHE: LastKnownTelemetry = { telemetry: null, history: [] };
const telemetryCache = new Map<string, LastKnownTelemetry>();
const telemetryLoads = new Map<string, Promise<LastKnownTelemetry>>();

export function lastKnownTelemetryKey(uid: string, deviceId: string) {
  return `@hygrow_last_known:v2:${encodeURIComponent(uid)}:${encodeURIComponent(deviceId)}`;
}

export async function persistLastKnownTelemetry(uid: string, data: Telemetry, history: HistoryPoint[]) {
  const key = lastKnownTelemetryKey(uid, data.deviceId);
  const previous = telemetryCache.get(key)?.telemetry;
  if (previous?.hardwareId === data.hardwareId && previous?.bootId === data.bootId &&
      (previous.sampleSequence > data.sampleSequence ||
       (previous.sampleSequence === data.sampleSequence && previous.source === data.source))) return;
  if (previous && previous.receivedAt > data.receivedAt) return;
  const next = { telemetry: data, history: history.filter(point => point.deviceId === data.deviceId).slice(-50) };
  telemetryCache.set(key, next);
  try {
    await AsyncStorage.setItem(key, JSON.stringify(next));
  } catch { /* Live telemetry remains usable when storage is unavailable. */ }
}

export async function loadLastKnownTelemetry(uid: string, deviceId: string) {
  const key = lastKnownTelemetryKey(uid, deviceId);
  const cached = telemetryCache.get(key);
  if (cached) return cached;
  const inflight = telemetryLoads.get(key);
  if (inflight) return inflight;
  const pending = AsyncStorage.getItem(key).then(raw => {
    const current = telemetryCache.get(key);
    if (current) return current;
    const stored = raw ? JSON.parse(raw) as LastKnownTelemetry : null;
    if (stored?.telemetry?.deviceId !== deviceId || !Array.isArray(stored.history)) return EMPTY_CACHE;
    const loaded = { telemetry: stored.telemetry, history: stored.history.filter(point => point.deviceId === deviceId) };
    telemetryCache.set(key, loaded);
    return loaded;
  }).catch(() => EMPTY_CACHE).finally(() => telemetryLoads.delete(key));
  telemetryLoads.set(key, pending);
  return pending;
}

