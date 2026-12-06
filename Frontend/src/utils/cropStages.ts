import { getCropPresetKey } from './plantThresholds.ts';

type Stage = 'Seedling' | 'Vegetative' | 'Flowering' | 'Fruiting' | 'Harvest Ready';
type PresetKey = NonNullable<ReturnType<typeof getCropPresetKey>>;

// Use planting-to-first-harvest estimates. Grower-entered cycle duration and
// observed stages take precedence.
// https://www.pubs.ext.vt.edu/content/pubs_ext_vt_edu/en/SPES/spes-466/spes-466.html
// https://agritech.tnau.ac.in/horticulture/horti_spice%20crops_fenugreek.html
const schedules: Record<PresetKey, { days: number; fruiting: boolean }> = {
  fenugreek: { days: 25, fruiting: false },
  lettuce: { days: 42, fruiting: false },
  basil: { days: 35, fruiting: false },
  spinach: { days: 32, fruiting: false },
  tomato: { days: 85, fruiting: true },
  pepper: { days: 90, fruiting: true },
  strawberry: { days: 70, fruiting: true },
};

export function getExpectedCropDays(crop: string) {
  const key = getCropPresetKey(crop);
  return key ? schedules[key].days : undefined;
}

interface StageEstimateInput {
  crop: string | null | undefined;
  plantingDate: string | null | undefined;
  date: string | null | undefined;
  expectedDays?: number;
}

function civilDateTimestamp(value: string | null | undefined) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const timestamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : NaN;
}

/**
 * Both dates must be civil dates in the same farm time zone. Callers keep a
 * grower's recorded stage when available, and confirm harvest separately.
 */
export function estimateCropStage({ crop, plantingDate, date, expectedDays }: StageEstimateInput): { stage: Stage; day: number } | null {
  if (typeof crop !== 'string' || !crop.trim()) return null;
  const planted = civilDateTimestamp(plantingDate);
  const observed = civilDateTimestamp(date);
  const day = (observed - planted) / 86_400_000 + 1;
  if (!Number.isFinite(day) || day < 1) return null;

  const key = getCropPresetKey(crop);
  const preset = key ? schedules[key] : undefined;
  const days = typeof expectedDays === 'number' && Number.isSafeInteger(expectedDays) && expectedDays > 0
    ? expectedDays : preset?.days;
  if (!days) return null;

  if (day >= days) return { stage: 'Harvest Ready', day };
  if (day <= Math.ceil(days * 0.2)) return { stage: 'Seedling', day };
  if (preset?.fruiting && day >= Math.ceil(days * 0.65)) return { stage: 'Fruiting', day };
  if (preset?.fruiting && day >= Math.ceil(days * 0.45)) return { stage: 'Flowering', day };
  return { stage: 'Vegetative', day };
}
