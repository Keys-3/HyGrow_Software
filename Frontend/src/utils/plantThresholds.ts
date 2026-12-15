import catalog from './cropProfiles.json' with { type: 'json' };

export type TargetRange = { min: number; max: number; warningMin?: number; warningMax?: number };
export type TargetRanges = Record<string, TargetRange>;
export const LIGHT_SENSOR_MAX = 3500;
export interface ThresholdPolicy {
  mode: 'automatic' | 'manual'; dayStartHour: number; nightStartHour: number; timeZone: string;
  day?: TargetRanges; night?: TargetRanges; tdsScale?: number;
}
// Nutrient presets: OKState HLA-6722. Fenugreek solution: Agriculture 13(10), 2009 (2023).
// Air, humidity, water and light bands are editable operating presets, not universal crop optima.
export type CropProfileKey = keyof typeof catalog.crops;
const presets = Object.entries(catalog.crops).map(([key, profile]) => ({
  ...profile, key: key as CropProfileKey, match: new RegExp('\\b(?:' + profile.aliases + ')\\b', 'i'),
}));

export const cropPresetOptions = presets.map(({ key, label, category }) => ({ key, name: label, category }));

export function findCropPreset(name: string) {
  return presets.find(preset => preset.match.test(name));
}

export function getCropPresetKey(name: string) {
  return findCropPreset(name)?.key;
}

const zone = (min: number, max: number, warningMin: number, warningMax: number) => ({ min, max, warningMin, warningMax });
const withoutRetiredTargets = (ranges?: TargetRanges): TargetRanges => Object.fromEntries(Object.entries(ranges ?? {}).filter(([key]) => key !== 'ec'));
export function validateThresholdPolicy(policy: ThresholdPolicy) {
  if (![policy.dayStartHour, policy.nightStartHour].every((hour) => Number.isInteger(hour) && hour >= 0 && hour < 24) || policy.dayStartHour === policy.nightStartHour) throw new Error('Day and night must start at different hours between 0 and 23.');
  try { new Intl.DateTimeFormat('en', { timeZone: policy.timeZone }).format(new Date()); } catch { throw new Error('Enter a valid farm time zone.'); }
  for (const limits of [...Object.values(policy.day || {}), ...Object.values(policy.night || {})]) {
    if (!Number.isFinite(limits.min) || !Number.isFinite(limits.max) || limits.min >= limits.max) throw new Error('Every target needs a numeric minimum lower than its maximum.');
  }
}
export function isPlantDay(date: Date, hours: Intl.DateTimeFormat, dayStartHour: number, nightStartHour: number) {
  const hour = Number(hours.format(date));
  return dayStartHour < nightStartHour ? hour >= dayStartHour && hour < nightStartHour : hour >= dayStartHour || hour < nightStartHour;
}
export function getPlantTargets(plant: any, date = new Date()) {
  const policy = plant?.thresholdPolicy as ThresholdPolicy | undefined;
  const timeZone = policy?.timeZone || 'Asia/Kolkata';
  const dayStartHour = policy?.dayStartHour ?? 6, nightStartHour = policy?.nightStartHour ?? 18;
  const hours = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone });
  const isDay = isPlantDay(date, hours, dayStartHour, nightStartHour);
  const primaryName = String(plant?.crop || plant?.name || '');
  const category = String(plant?.category || plant?.plantCategory || '').toLowerCase();
  const known = findCropPreset(primaryName) || findCropPreset(String(plant?.variety || ''));
  const fallbackKey = /fruit|vegetable/.test(category) && !/leaf/.test(category) ? 'tomato' : /herb/.test(category) ? 'basil' : 'lettuce';
  const fallback = { ...catalog.crops[fallbackKey], key: fallbackKey };
  const preset = known || fallback;
  const tdsFactor = (policy?.tdsScale || 500) / 500;
  const { temperature, humidity, vpd, lightIntensity, ph, tds, ...reservoir } = preset.sensorTargets;
  const shared: TargetRanges = {
    ...reservoir,
    ph: !known && preset.key === 'lettuce' ? zone(6, 7, 5.5, 7.5) : ph,
    tds: zone(tds.min * tdsFactor, tds.max * tdsFactor,
      Math.round(tds.warningMin * tdsFactor), Math.round(tds.warningMax * tdsFactor)),
  };
  const automaticDay: TargetRanges = { ...shared, temperature: temperature.day, humidity: humidity.day,
    vpd: vpd.day, lightIntensity: lightIntensity.day };
  const automaticNight: TargetRanges = { ...shared, temperature: temperature.night, humidity: humidity.night,
    vpd: vpd.night, lightIntensity: lightIntensity.night };
  const manual = policy?.mode === 'manual';
  const day = manual ? { ...automaticDay, ...withoutRetiredTargets(policy.day || plant?.optimalThresholds || plant?.thresholds) } : automaticDay;
  const night = manual ? { ...automaticNight, ...withoutRetiredTargets(policy.night) } : automaticNight;
  return { cropKey: known?.key || 'category', plantName: plant?.crop || plant?.name || preset.label,
    presetLabel: known ? preset.label : (category || 'Leafy greens') + ' category preset',
    period: isDay ? 'day' as const : 'night' as const, timeZone, dayStartHour, nightStartHour,
    mode: manual ? 'manual' as const : 'automatic' as const, day, night, thresholds: isDay ? day : night };
}
export function deviceCropTargetsAt(plant: { crop?: string; timeZone?: string | null; targets?: TargetRanges | null; nightTargets?: TargetRanges | null }, date = new Date()) {
  const context = getPlantTargets({ crop: plant.crop, thresholdPolicy: { timeZone: plant.timeZone } }, date);
  const normalize = (targets?: TargetRanges | null) => {
    const { lightIntensity, waterLevel, ...other } = targets ?? {};
    if (waterLevel) other.waterLevel = { ...waterLevel, max: 100, warningMax: 100 };
    if (lightIntensity?.min <= LIGHT_SENSOR_MAX) other.lightIntensity = {
      ...lightIntensity, max: Math.min(lightIntensity.max, LIGHT_SENSOR_MAX),
      ...(lightIntensity.warningMax !== undefined && { warningMax: Math.min(lightIntensity.warningMax, LIGHT_SENSOR_MAX) }),
    };
    return other;
  };
  const day = normalize(plant.targets);
  const night = plant.nightTargets == null
    ? Object.fromEntries(Object.entries(day).map(([key, range]) => [
      key, key === 'temperature' || key === 'humidity' || key === 'vpd' || key === 'lightIntensity' ? context.night[key] : range,
    ]))
    : normalize(plant.nightTargets);
  return { ...context, day, night, thresholds: context.period === 'day' ? day : night };
}

export function targetStatus(value: unknown, limits?: TargetRange) {
  if (typeof value !== 'number' || !Number.isFinite(value) || !limits) return 'unknown';
  if (value >= limits.min && value <= limits.max) return 'normal';
  const margin = Math.max(0.01, limits.max - limits.min) * 0.25;
  return value < (limits.warningMin ?? limits.min - margin) || value > (limits.warningMax ?? limits.max + margin)
    ? 'critical' : 'warning';
}

export function getFarmDateString(date = new Date(), timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return get('year') + '-' + get('month') + '-' + get('day');
}
