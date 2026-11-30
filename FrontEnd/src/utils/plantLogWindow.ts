export function plantLogsInWindow<T extends { dateString: string }>(records: readonly T[], period: string, lastDay: string) {
  if (period === '365d') return records;

  const days = period === 'live' ? 7 : Number.parseInt(period, 10);
  const end = Date.parse(lastDay);
  if (!Number.isInteger(days) || days < 1 || !Number.isFinite(end)) return [];
  const firstDay = new Date(end - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  return records.filter(record => record.dateString >= firstDay && record.dateString <= lastDay);
}
