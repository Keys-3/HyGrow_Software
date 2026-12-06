export type TargetRange = { min: number; max: number; warningMin?: number; warningMax?: number };
export type TargetRanges = Record<string, TargetRange>;
export const LIGHT_SENSOR_MAX = 3500;
export interface ThresholdPolicy {
  mode: 'automatic' | 'manual'; dayStartHour: number; nightStartHour: number; timeZone: string;
  day?: TargetRanges; night?: TargetRanges; tdsScale?: number;
}
// Nutrient presets: OKState HLA-6722. Fenugreek solution: Agriculture 13(10), 2009 (2023).
// Air, humidity, water and light bands are editable operating presets, not universal crop optima.
const presets = [
  { key: 'fenugreek', label: 'Fenugreek (Methi)', match: /\b(?:methi|fenugreek|trigonella)\b/i, ph: [5.8,6.4], tds: [900,1000], day: [20,26], night: [16,22] },
  { key: 'lettuce', label: 'Lettuce', match: /\b(?:lettuces?|romaine)\b/i, ph: [5.6,6.2], tds: [600,900], day: [22,25], night: [17,20] },
  { key: 'basil', label: 'Basil', match: /\bbasil\b/i, ph: [5.5,6], tds: [500,800], day: [22,28], night: [18,23] },
  { key: 'spinach', label: 'Spinach', match: /\b(?:spinach|palak)\b/i, ph: [6,7], tds: [900,1150], day: [18,24], night: [14,20] },
  { key: 'tomato', label: 'Tomato', match: /\btomato(?:es)?\b/i, ph: [6,6.5], tds: [1000,2000], day: [22,27], night: [16,19] },
  { key: 'pepper', label: 'Pepper', match: /\b(?:peppers?|capsicums?|chill?(?:is?|ies))\b/i, ph: [5.5,6], tds: [400,900], day: [22,28], night: [17,21] },
  { key: 'strawberry', label: 'Strawberry', match: /\bstrawberr(?:y|ies)\b/i, ph: [5.8,6.2], tds: [900,1100], day: [18,25], night: [12,18] },
] as const;

export const cropPresetOptions = presets.map(({ key, label }) => ({ key, name: label }));

function findCropPreset(name: string) {
  return presets.find(preset => preset.match.test(name));
}

export function getCropPresetKey(name: string) {
  return findCropPreset(name)?.key;
}

const range = (values: readonly number[]) => ({ min: values[0], max: values[1] });
const zone = (min: number, max: number, warningMin: number, warningMax: number) => ({ min, max, warningMin, warningMax });
const air = ([min, max]: readonly number[]) => zone(min, max, min - 4, max + 4);
const withoutRetiredTargets = (ranges?: TargetRanges): TargetRanges => Object.fromEntries(Object.entries(ranges ?? {}).filter(([key]) => key !== 'ec'));
export function validateThresholdPolicy(policy: ThresholdPolicy) {
  if (![policy.dayStartHour, policy.nightStartHour].every((hour) => Number.isInteger(hour) && hour >= 0 && hour < 24) || policy.dayStartHour === policy.nightStartHour) throw new Error('Day and night must start at different hours between 0 and 23.');
  try { new Intl.DateTimeFormat('en', { timeZone: policy.timeZone }).format(new Date()); } catch { throw new Error('Enter a valid farm time zone.'); }
  for (const limits of [...Object.values(policy.day || {}), ...Object.values(policy.night || {})]) {
    if (!Number.isFinite(limits.min) || !Number.isFinite(limits.max) || limits.min >= limits.max) throw new Error('Every target needs a numeric minimum lower than its maximum.');
  }
}
export function getPlantTargets(plant: any, date = new Date()) {
  const policy = plant?.thresholdPolicy as ThresholdPolicy | undefined;
  const timeZone = policy?.timeZone || 'Asia/Kolkata';
  const dayStartHour = policy?.dayStartHour ?? 6, nightStartHour = policy?.nightStartHour ?? 18;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(date));
  const isDay = dayStartHour < nightStartHour ? hour >= dayStartHour && hour < nightStartHour : hour >= dayStartHour || hour < nightStartHour;
  const primaryName = String(plant?.crop || plant?.name || '');
  const category = String(plant?.category || plant?.plantCategory || '').toLowerCase();
  const known = findCropPreset(primaryName) || findCropPreset(String(plant?.variety || ''));
  const fallback = /fruit|vegetable/.test(category) && !/leaf/.test(category) ? presets[4] : /herb/.test(category) ? presets[2] : presets[1];
  const preset = known || fallback;
  const tdsFactor = (policy?.tdsScale || 500) / 500;
  const ph = range(!known && preset.key === 'lettuce' ? [6, 7] : preset.ph);
  const tds = range(preset.tds.map(ppm => ppm * tdsFactor));
  // Warning limits are HyGrow operating margins. Lux is a light/dark check, not a crop-light measurement.
  const shared: TargetRanges = {
    ph: zone(ph.min, ph.max, Number((ph.min - 0.5).toFixed(2)), Number((ph.max + 0.5).toFixed(2))),
    tds: zone(tds.min, tds.max, Math.round(tds.min * 0.75), Math.round(tds.max * 1.25)),
    waterTemp: zone(18, 24, 14, 28),
    waterLevel: zone(40, 100, 20, 100),
  };
  const automaticDay: TargetRanges = { ...shared, temperature: air(preset.day), humidity: zone(50, 75, 40, 85),
    vpd: zone(0.6, 1.4, 0.35, 1.8), lightIntensity: zone(1500, LIGHT_SENSOR_MAX, 500, LIGHT_SENSOR_MAX) };
  const automaticNight: TargetRanges = { ...shared, temperature: air(preset.night), humidity: zone(55, 80, 45, 90),
    vpd: zone(0.3, 1.1, 0.15, 1.5), lightIntensity: zone(0, 100, 0, 300) };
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
  const night = plant.nightTargets == null ? day : normalize(plant.nightTargets);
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
