const DAY_MS = 86_400_000;

export function plantLogWindow(period: string, lastDay: string, firstAvailableDay?: string) {
  const days = period === 'live' ? 7 : Number.parseInt(period, 10);
  const end = Date.parse(lastDay);
  if (!Number.isInteger(days) || days < 1 || !Number.isFinite(end)) return null;
  const rangeStart = period === '365d' ? firstAvailableDay ?? lastDay
    : new Date(end - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  const start = firstAvailableDay && firstAvailableDay > rangeStart ? firstAvailableDay : rangeStart;
  return { from: start > lastDay ? lastDay : start, to: lastDay };
}

export function nextCalendarDay(day: string) {
  return new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10);
}

export function createFarmDayStart(timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (day: string) => {
    const minuteMs = 60_000;
    const midnight = Date.parse(day) / minuteMs;
    if (!Number.isFinite(midnight)) return NaN;

    // Find the first minute of the farm's date, including on daylight saving changes.
    let first = midnight - DAY_MS / minuteMs;
    let last = midnight + DAY_MS / minuteMs;
    while (first < last) {
      const minute = Math.floor((first + last) / 2);
      const parts = formatter.formatToParts(minute * minuteMs);
      const date = ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-');
      if (date < day) first = minute + 1;
      else last = minute;
    }
    return first * minuteMs;
  };
}
