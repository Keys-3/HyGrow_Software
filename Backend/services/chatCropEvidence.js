const terms = value => String(value ?? '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
const stop = new Set('about after again also been before can could from give have help how into like logs more plant plants please show some than that the their them then these this those was what when where which while will with would you your'.split(' '));
const aliases = new Map([['methi', 'fenugreek'], ['palak', 'spinach'], ['capsicum', 'pepper'], ['tomatoes', 'tomato'], ['strawberries', 'strawberry']]);
const tokens = value => new Set(terms(value).filter(term => !stop.has(term)).map(term => aliases.get(term) ?? term));
const overlaps = (left, right) => [...left].reduce((score, term) => score + Number(right.has(term)), 0);
const clip = (value, max) => typeof value === 'string' ? value.replace(/[<>\x60\r\n]/g, ' ').trim().slice(0, max) : '';
const cleanDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
const sensors = ['temperature', 'humidity', 'vpd', 'ph', 'tds', 'waterLevel', 'lightIntensity', 'waterTemp'];

function fitDate(date, question) {
  const explicit = question.match(/\b\d{4}-\d{2}-\d{2}\b/g);
  return !explicit || explicit.includes(date);
}

function measuredAverages(readings) {
  return Object.fromEntries(sensors.flatMap(key => Number.isFinite(readings?.[key])
    ? [[key, Number(readings[key].toFixed(2))]] : []));
}

export async function retrieveCropEvidence(devices, uid, question, activeId) {
  if (!devices.listAllCycles || !question) return [];
  const query = tokens(question);
  const historical = /\b(earlier|old|previous|past|archive|archived|harvested|last cycle)\b/i.test(question);
  const scoreCycle = cycle => 12 * overlaps(tokens(cycle.crop + ' ' + cycle.deviceName), query) +
    (historical ? (cycle.status === 'active' ? 0 : 6) : (cycle.id === activeId ? 6 : 0));
  const cycles = (await devices.listAllCycles(uid)).filter(cycle => cycle?.deviceId && cycle?.id)
    .sort((a, b) => scoreCycle(b) - scoreCycle(a) || Number(b.startedAt) - Number(a.startedAt)).slice(0, 5);
  const records = await Promise.all(cycles.map(async cycle => {
    const [days, observations] = await Promise.allSettled([
      devices.logs(uid, cycle.deviceId, cycle.id, 365),
      devices.listObservations ? devices.listObservations(uid, cycle.deviceId, cycle.id) : [],
    ]);
    const common = { crop: clip(cycle.crop, 90), status: cycle.status, cycleId: cycle.id, deviceId: cycle.deviceId };
    const base = scoreCycle(cycle);
    return [
      ...(days.status === 'fulfilled' ? days.value : []).flatMap(day => {
        const date = cleanDay(day.dateString);
        const averages = measuredAverages(day.readings);
        return date && fitDate(date, question) && Object.keys(averages).length
          ? [{ ...common, date, averages, samples: day.sampleCount, kind: 'daily average', score: base + overlaps(tokens(Object.keys(averages).join(' ')), query) }] : [];
      }),
      ...(observations.status === 'fulfilled' ? observations.value : []).flatMap(item => {
        const date = cleanDay(item.dateString);
        const note = clip(item.notes, 360);
        const stage = clip(item.stage, 45);
        return date && fitDate(date, question) && (note || stage) ? [{ ...common, date, note, stage, kind: 'grower observation',
          score: base + 2 + 5 * overlaps(tokens(note + ' ' + stage), query) }] : [];
      }),
    ];
  }));
  return records.flat().sort((a, b) => b.score - a.score || b.date.localeCompare(a.date)).slice(0, 10)
    .map(({ score, ...record }, index) => ({ reference: 'Log ' + (index + 1), ...record }));
}
