import { SENSOR_HEALTH_KEYS, type Telemetry } from './telemetry';

const metricKeys = Object.keys(SENSOR_HEALTH_KEYS) as Array<keyof Telemetry>;

export function realMeasuredTelemetry<T extends Telemetry>(reading: T): T {
  const simulated = metricKeys.filter(metric => reading.sensorStatus[SENSOR_HEALTH_KEYS[metric]]?.simulated);
  if (!simulated.length) return reading;
  return { ...reading, ...Object.fromEntries(simulated.map(metric => [metric, null])) };
}

export function hasMeasuredTelemetry(reading: Telemetry): boolean {
  return metricKeys.some(metric => typeof reading[metric] === 'number' && Number.isFinite(reading[metric]) &&
    !reading.sensorStatus[SENSOR_HEALTH_KEYS[metric]]?.simulated);
}
