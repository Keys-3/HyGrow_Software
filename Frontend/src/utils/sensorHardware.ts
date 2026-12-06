import { SENSOR_HEALTH_KEYS, type Telemetry } from './telemetry.ts';

type HardwareState = {
  state: 'on' | 'off' | 'unknown';
  label: 'On' | 'Off' | 'Unknown';
  quality: 'fault' | 'simulated' | 'waiting' | null;
  lastReported: boolean;
};

export function readSensorHardware(snapshot: Pick<Telemetry, 'sensorStatus'> | null | undefined, metric: string, stale = false): HardwareState {
  const health = snapshot?.sensorStatus[SENSOR_HEALTH_KEYS[metric]];

  if (health?.enabled === false && health.state === 'disabled') {
    return { state: 'off', label: 'Off', quality: null, lastReported: stale };
  }
  // Missing telemetry groups normalize to enabled=false and state=waiting.
  if (!health?.enabled || health.state === 'disabled') {
    return { state: 'unknown', label: 'Unknown', quality: null, lastReported: false };
  }

  const quality = health.state === 'error' || health.state === 'failing' ? 'fault'
    : health.simulated ? 'simulated' : health.state === 'waiting' ? 'waiting' : null;
  return { state: 'on', label: 'On', quality, lastReported: stale };
}
