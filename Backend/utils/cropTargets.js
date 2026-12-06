export const LIGHT_SENSOR_MAX = 3500;

export function targetPeriod(time, timeZone = 'Asia/Kolkata') {
  if (!Number.isFinite(time)) return null;
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone || 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23',
  }).format(time));
  return hour >= 6 && hour < 18 ? 'day' : 'night';
}

export function deviceTargetsAt(device, time) {
  const period = targetPeriod(time, device.timeZone);
  const ranges = period === 'night' && device.activeNightTargets != null ? device.activeNightTargets : device.activeTargets;
  if (!ranges) return {};
  const { lightIntensity, waterLevel, ...other } = ranges;
  if (waterLevel) other.waterLevel = { ...waterLevel, max: 100, warningMax: 100 };
  if (lightIntensity?.min <= LIGHT_SENSOR_MAX) other.lightIntensity = {
    ...lightIntensity, max: Math.min(lightIntensity.max, LIGHT_SENSOR_MAX),
    ...(lightIntensity.warningMax !== undefined && { warningMax: Math.min(lightIntensity.warningMax, LIGHT_SENSOR_MAX) }),
  };
  return other;
}

export function rangeSeverity(value, range) {
  if (value >= range.min && value <= range.max) return 'normal';
  const margin = Math.max(0.01, range.max - range.min) * 0.25;
  return value < (range.warningMin ?? range.min - margin) || value > (range.warningMax ?? range.max + margin)
    ? 'critical' : 'warning';
}
