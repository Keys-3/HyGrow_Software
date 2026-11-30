export function getSeasonForDate(date: Date): 'Winter' | 'Spring' | 'Summer' | 'Autumn' {
  const month = date.getMonth();
  if (month === 11 || month < 2) return 'Winter';
  if (month < 5) return 'Spring';
  if (month < 8) return 'Summer';
  return 'Autumn';
}
