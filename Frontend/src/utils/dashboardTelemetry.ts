import { alertEligible, shouldBreakTelemetryTrend, type HistoryPoint } from './telemetry.ts';

const TREND_SAMPLE_LIMIT = 50;
const TREND_WINDOW_MS = 30 * 60_000;

export function recentDashboardHistory(history: readonly HistoryPoint[]) {
  const latest = history.at(-1);
  if (!latest) return [];

  // Use the board clock within one boot so network and browser delays do not move points.
  const start = Math.max(0, history.length - TREND_SAMPLE_LIMIT);
  const cutoff = latest.sampledUptimeMs - TREND_WINDOW_MS;
  let index = history.length - 1;
  while (index > start) {
    const previous = history[index - 1];
    if (previous.deviceId !== latest.deviceId || previous.hardwareId !== latest.hardwareId ||
        previous.bootId !== latest.bootId || previous.sampledUptimeMs < cutoff) break;
    index--;
  }
  const recent = history.slice(index);
  return recent.map((point, i) => ({
    point,
    breakBefore: i > 0 && shouldBreakTelemetryTrend(recent[i - 1], point),
  }));
}

export function dashboardTrendPoints(history: ReturnType<typeof recentDashboardHistory>, key: string) {
  return history.map(({ point, breakBefore }) => ({
    timeMs: point.sampledUptimeMs,
    breakBefore,
    value: alertEligible(point, key, point.observedAt) ? point[key as keyof HistoryPoint] as number : null,
  }));
}
