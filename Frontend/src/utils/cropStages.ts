import { findCropPreset } from './plantThresholds.ts';
import catalog from './cropProfiles.json' with { type: 'json' };

export function getExpectedCropDays(crop: string) {
  return findCropPreset(crop)?.expectedDays;
}

export function getCropStageNames(crop: string, previousStage?: string) {
  const profile = findCropPreset(crop);
  const names = (profile?.stages ?? catalog.customStages).map(stage => stage.name);
  return previousStage && !names.includes(previousStage) ? [...names, previousStage] : names;
}

interface StageEstimateInput {
  crop: string | null | undefined;
  plantingDate: string | null | undefined;
  date: string | null | undefined;
  expectedDays?: number;
}

function civilDate(value: string | null | undefined) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
}

/** Dates are the farm’s civil dates. The stage estimates the crop’s progress. */
export function estimateCropStage({ crop, plantingDate, date, expectedDays }: StageEstimateInput) {
  if (typeof crop !== 'string' || !crop.trim()) return null;
  const day = (civilDate(date) - civilDate(plantingDate)) / 86_400_000 + 1;
  if (!Number.isSafeInteger(day) || day < 1) return null;

  const profile = findCropPreset(crop);
  const duration = typeof expectedDays === 'number' && Number.isSafeInteger(expectedDays) && expectedDays > 0 ? expectedDays : profile?.expectedDays;
  if (!duration) return null;
  const reference = profile?.expectedDays ?? 100;
  const stages = profile?.stages ?? catalog.customStages;
  const stage = stages.findLast(item => 1 + Math.round((item.firstDay - 1) * (duration - 1) / (reference - 1)) <= day);
  return stage ? { stage: stage.name, day } : null;
}
