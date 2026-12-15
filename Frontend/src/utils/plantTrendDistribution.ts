type Range = { min: number; max: number };
type Band = 'below' | 'within' | 'above' | 'unclassified';

export function plantTrendDistribution<T extends { value?: number | null }>(
  points: readonly T[], rangeFor: (point: T) => Range | null | undefined,
) {
  const counts: Record<Band, number> = { within: 0, below: 0, above: 0, unclassified: 0 };
  for (const point of points) {
    const { value } = point;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const range = rangeFor(point);
    if (!range || !Number.isFinite(range.min) || !Number.isFinite(range.max) || range.min > range.max) {
      counts.unclassified++;
    } else {
      counts[value < range.min ? 'below' : value > range.max ? 'above' : 'within']++;
    }
  }
  return counts;
}
