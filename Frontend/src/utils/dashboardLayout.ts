export function dashboardSensorRows(count: number, width: number, gap: number, fontScale: number) {
  if (!count) return [];
  const scale = Math.max(1, fontScale);
  const columns = [4, 3, 2].find((columns, i) =>
    width >= columns * [238, 186, 142][i] * scale + (columns - 1) * gap,
  ) ?? 1;
  const rows = Math.ceil(count / columns);
  return Array.from({ length: rows }, (_, i) =>
    Math.floor(count / rows) + Number(i < count % rows),
  );
}
