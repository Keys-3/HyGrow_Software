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

// Reserve a full touch target for pagination only when all rows cannot fit.
// Never clip a warning or shrink text to squeeze it into a short viewport.
export const DASHBOARD_SENSOR_MIN_HEIGHT = 204;

export function dashboardPageLayout(count: number, height: number, gap: number, fontScale: number, minimumHeight = 98) {
  const minimum = Math.ceil(minimumHeight * Math.max(1, fontScale));
  const rowSpace = (rows: number) => rows * (minimum + gap) - gap;
  const paged = height > 0 && count > 1 && rowSpace(count) > height;
  const available = height - (paged ? 52 : 0);
  const perPage = paged ? Math.max(1, Math.floor((available + gap) / (minimum + gap))) : Math.max(1, count);
  const pageCount = Math.max(1, Math.ceil(count / perPage));
  return { perPage, pageCount, tight: height > 0 && (available + gap) / perPage - gap < 175 * Math.max(1, fontScale) };
}

// Keep the grower's chosen order within each severity group.
export function sensorPriority({ status, health, value }: {
  status: string; health?: string; value: number | null;
}) {
  if (status === 'critical') return 0;
  if (status === 'warning') return 1;
  if (health === 'failing' || health === 'error' || (health !== 'waiting' && !Number.isFinite(value))) return 2;
  return 3;
}
