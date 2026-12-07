const HOUR = 60 * 60 * 1000;

type DailyLog = {
  id: string;
  dateString: string;
  readings?: Record<string, number | null>;
  trend?: Array<{ timestamp: number; readings: Record<string, number | null> }>;
};

export function plantTrendPoints(logs: readonly DailyLog[], metric: string, useWithinDay: boolean, dayStart = Date.parse) {
  const points = logs.flatMap(log => {
    const withinDay = useWithinDay ? (log.trend ?? []).filter(point => Number.isFinite(point.timestamp)) : [];
    if (withinDay.some(point => Number.isFinite(point.readings?.[metric]))) {
      return withinDay.map(point => ({
        key: log.id + ':' + point.timestamp, time: point.timestamp, date: log.dateString,
        value: point.readings?.[metric], withinDay: true,
      }));
    }
    return [{
      key: log.id, time: dayStart(log.dateString), date: log.dateString,
      value: log.readings?.[metric], withinDay: false,
    }];
  }).filter(point => Number.isFinite(point.time)).sort((a, b) => a.time - b.time);

  return points.map((point, index) => {
    const previous = points[index - 1];
    const maximumGap = previous?.withinDay && point.withinDay ? 8 * HOUR : 36 * HOUR;
    return { ...point, breakBefore: Boolean(previous && point.time - previous.time > maximumGap) };
  });
}
