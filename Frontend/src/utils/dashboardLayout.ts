export function dashboardSensorRows(count: number, width: number, gap: number, fontScale: number, fitDesktop = false) {
  if (!count) return [];
  const scale = Math.max(1, fontScale);
  const minimum = fitDesktop ? [242, 196, 168] : [320, 245, 180];
  const columns = [4, 3, 2].find((columns, i) =>
    width >= columns * minimum[i] * scale + (columns - 1) * gap,
  ) ?? 1;
  const rows = Math.ceil(count / columns);
  return Array.from({ length: rows }, (_, i) =>
    Math.floor(count / rows) + Number(i < count % rows),
  );
}

export const DASHBOARD_SENSOR_MIN_HEIGHT = 244;

// Keep the grower's chosen order within each severity group.
export function sensorPriority({ status, health, value }: {
  status: string; health?: string; value: number | null;
}) {
  if (status === 'critical') return 0;
  if (status === 'warning') return 1;
  if (health === 'failing' || health === 'error' || (health !== 'waiting' && !Number.isFinite(value))) return 2;
  return 3;
}
