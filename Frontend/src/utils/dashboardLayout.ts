export function dashboardSensorRows(count: number, width: number, gap: number, fontScale: number, fitDesktop = false) {
  if (!count) return [];
  const scale = Math.max(1, fontScale);
  // Phones keep one readable graph per row, even on wider iPhones.
  if (!fitDesktop && width < 768) return Array(count).fill(1) as number[];
  const minimum = fitDesktop ? [208, 196, 168] : [320, 245, 180];
  const columns = [4, 3, 2].find((columns, i) =>
    width >= columns * minimum[i] * scale + (columns - 1) * gap,
  ) ?? 1;
  const rows = Math.ceil(count / columns);
  return Array.from({ length: rows }, (_, i) =>
    Math.floor(count / rows) + Number(i < count % rows),
  );
}

export const DASHBOARD_SENSOR_MIN_HEIGHT = 244;
const PHONE_ROWS = 3;
const PAGER_HEIGHT = 44 + 8; // Button height and the readings section gap.

// A lone reading occupies two normal slots, including the gap between them.
// Two and three readings divide the page equally. Leave room for large text.
export function mobileReadingHeight(rows: number, height: number, gap: number, paged: boolean) {
  const space = height - (paged ? PAGER_HEIGHT : 0);
  const slots = rows === 1 ? PHONE_ROWS : rows;
  const span = rows === 1 ? 2 : 1;
  return rows && space > 0 ? Math.max(0, Math.floor((space + gap) * span / slots - gap)) : 0;
}

// Reserve a full touch target for pagination only when all rows cannot fit.
// Never clip a warning or shrink text to squeeze it into a short viewport.
export function dashboardPageLayout(count: number, height: number, gap: number, fontScale: number) {
  const minimum = Math.ceil(98 * Math.max(1, fontScale));
  const rowSpace = (rows: number) => rows * (minimum + gap) - gap;
  const paged = height > 0 && count > 1 && (count > PHONE_ROWS || rowSpace(count) > height);
  const available = height - (paged ? PAGER_HEIGHT : 0);
  const perPage = paged ? Math.min(PHONE_ROWS, Math.max(1, Math.floor((available + gap) / (minimum + gap)))) : Math.max(1, count);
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
