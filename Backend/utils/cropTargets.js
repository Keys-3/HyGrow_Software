import catalog from './cropProfiles.json' with { type: 'json' };

export const LIGHT_SENSOR_MAX = 3500;
const nightPresetSensors = new Set(['temperature', 'humidity', 'vpd', 'lightIntensity']);
const cropProfiles = Object.values(catalog.crops).map(profile => ({
  ...profile, match: new RegExp('\\b(?:' + profile.aliases + ')\\b', 'i'),
}));

export function usesNightPreset(sensor) {
  return nightPresetSensors.has(sensor);
}

export function targetPeriod(time, timeZone = 'Asia/Kolkata') {
  if (!Number.isFinite(time)) return null;
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: timeZone || 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23',
  }).format(time));
  return hour >= 6 && hour < 18 ? 'day' : 'night';
}

function normalize(ranges) {
  const { lightIntensity, waterLevel, ...other } = ranges ?? {};
  if (waterLevel) other.waterLevel = { ...waterLevel, max: 100, warningMax: 100 };
  if (lightIntensity?.min <= LIGHT_SENSOR_MAX) other.lightIntensity = {
    ...lightIntensity, max: Math.min(lightIntensity.max, LIGHT_SENSOR_MAX),
    ...(lightIntensity.warningMax !== undefined && { warningMax: Math.min(lightIntensity.warningMax, LIGHT_SENSOR_MAX) }),
  };
  return other;
}

export function deviceTargetsForPeriod(device, period) {
  if (period === 'night' && device.activeNightTargets != null) return normalize(device.activeNightTargets);
  const day = normalize(device.activeTargets);
  if (period !== 'night') return day;
  const preset = cropProfiles.find(profile => profile.match.test(device.activeCrop ?? '')) ?? catalog.crops.lettuce;
  return Object.fromEntries(Object.entries(day).map(([key, range]) => [key, usesNightPreset(key) ? preset.sensorTargets[key].night : range]));
}

export function deviceTargetsAt(device, time) {
  return deviceTargetsForPeriod(device, targetPeriod(time, device.timeZone));
}

export function rangeSeverity(value, range) {
  if (value >= range.min && value <= range.max) return 'normal';
  const margin = Math.max(0.01, range.max - range.min) * 0.25;
  return value < (range.warningMin ?? range.min - margin) || value > (range.warningMax ?? range.max + margin)
    ? 'critical' : 'warning';
}
