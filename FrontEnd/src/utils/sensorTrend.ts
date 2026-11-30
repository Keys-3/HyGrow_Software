type Reading = { timeMs: number; value: number | null; breakBefore?: boolean };
type Point = { x: number; y: number };

export function findTrendPointAtX<T extends Point>(segments: readonly (readonly T[])[], x: number, edgeSlop: number) {
  let closest: T | undefined;
  let distance = Infinity;
  for (const segment of segments) {
    if (!segment.length || x < segment[0].x - edgeSlop || x > segment[segment.length - 1].x + edgeSlop) continue;
    for (const point of segment) {
      const nextDistance = Math.abs(point.x - x);
      if (nextDistance >= distance) continue;
      closest = point;
      distance = nextDistance;
    }
  }
  return closest;
}

export function buildSensorTrend(readings: readonly Reading[]) {
  const values = readings.flatMap(({ value }) =>
    typeof value === 'number' && Number.isFinite(value) ? [value] : [],
  );
  if (values.length === 0) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const start = readings[0].timeMs;
  const durationMs = readings[readings.length - 1].timeMs - start;
  const segments: Point[][] = [];
  let segment: Point[] | undefined;
  for (const { timeMs, value, breakBefore } of readings) {
    if (breakBefore) segment = undefined;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      segment = undefined;
      continue;
    }
    if (!segment) {
      segment = [];
      segments.push(segment);
    }
    segment.push({
      x: durationMs > 0 ? (timeMs - start) / durationMs : 0.5,
      y: max === min ? 0.5 : 1 - (value - min) / (max - min),
    });
  }

  return { segments, durationMs, min, max, count: values.length };
}

export function sensorTrendPath(points: readonly Point[], width: number, height: number, inset: number) {
  return smoothTrendPath(points.map(point => ({
    x: inset + point.x * (width - 2 * inset),
    y: inset + point.y * (height - 2 * inset),
  })));
}

export function smoothTrendPath(points: readonly Point[]) {
  if (!points.length) return '';
  let path = `M${points[0].x},${points[0].y}`;
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1];
    const current = points[index];
    const distance = current.x - previous.x;
    if (points.length === 2 || distance <= 2) {
      path += ` L${current.x},${current.y}`;
    } else {
      // Both handles stay between their measured endpoints, so the curve cannot overshoot.
      const middle = previous.x + distance / 2;
      path += ` C${middle},${previous.y} ${middle},${current.y} ${current.x},${current.y}`;
    }
  }
  return path;
}
