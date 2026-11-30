import { getPlantTargets, type TargetRanges } from './plantThresholds.ts';
import { SENSOR_HEALTH_KEYS, type Telemetry } from './telemetry.ts';

type YieldField = { key: keyof Telemetry; requiredRange?: readonly [number, number] };
type YieldDevice = { deviceId: string; hardwareId?: string; activeTargets?: TargetRanges };
type ReadingSource = 'device' | 'target' | 'crop' | 'category' | 'entered';
type Sample = { current: Telemetry | null; stale: boolean };

export function buildYieldReadings(
  fields: readonly YieldField[],
  device: YieldDevice,
  crop: string,
  { current, stale }: Sample,
  edits: Record<string, string> = {},
) {
  const sample = !stale && current?.deviceId === device.deviceId &&
    (!device.hardwareId || current.hardwareId === device.hardwareId) ? current : null;
  const preset = getPlantTargets({ crop });
  const values: Record<string, number | string> = {};
  const sources: Record<string, ReadingSource> = {};

  for (const { key, requiredRange } of fields) {
    if (edits[key] !== undefined) {
      values[key] = edits[key];
      sources[key] = 'entered';
      continue;
    }
    const health = sample?.sensorStatus[SENSOR_HEALTH_KEYS[key]];
    const measured = sample?.[key];
    if (health?.enabled && health.state === 'healthy' && !health.simulated && !(key === 'tds' && sample?.tdsCompensationFallback) &&
      typeof measured === 'number' && Number.isFinite(measured) &&
      (!requiredRange || (measured >= requiredRange[0] && measured <= requiredRange[1]))) {
      values[key] = measured;
      sources[key] = 'device';
      continue;
    }
    if (!requiredRange) continue;
    const target = device.activeTargets?.[key];
    const validTarget = target && Number.isFinite(target.min) && Number.isFinite(target.max) &&
      target.min <= target.max && target.min >= requiredRange[0] && target.max <= requiredRange[1];
    const range = validTarget ? target : preset.day[key];
    if (!range) continue;
    values[key] = Number(((range.min + range.max) / 2).toFixed(2));
    sources[key] = validTarget ? 'target' : preset.cropKey === 'category' ? 'category' : 'crop';
  }
  return { values, sources };
}
