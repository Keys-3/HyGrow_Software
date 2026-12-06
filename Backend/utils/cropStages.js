import catalog from './cropProfiles.json' with { type: 'json' };

const crops = Object.values(catalog.crops).map(crop => ({
  ...crop, match: new RegExp('\\b(?:' + crop.aliases + ')\\b', 'i'),
}));

function civilDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
}

export function estimateStageFields({ crop, plantingDate, expectedDays }, dateString) {
  if (typeof crop !== 'string' || !crop.trim()) return null;
  const stageDay = (civilDate(dateString) - civilDate(plantingDate)) / 86_400_000 + 1;
  if (!Number.isSafeInteger(stageDay) || stageDay < 1) return null;
  const profile = crops.find(item => item.match.test(crop));
  const duration = Number.isSafeInteger(expectedDays) && expectedDays > 0 ? expectedDays : profile?.expectedDays;
  if (!duration) return null;
  const reference = profile?.expectedDays ?? 100;
  const stages = profile?.stages ?? catalog.customStages;
  const stage = stages.findLast(item => 1 + Math.round((item.firstDay - 1) * (duration - 1) / (reference - 1)) <= stageDay);
  return stage ? { stage: stage.name, stageDay, stageSource: 'estimated' } : null;
}
