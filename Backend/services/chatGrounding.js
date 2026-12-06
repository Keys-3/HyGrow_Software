import { identifier } from '../utils/validation.js';
import { deviceTargetsAt, rangeSeverity } from '../utils/cropTargets.js';
import { retrieveCropEvidence } from './chatCropEvidence.js';
import { growingLocality } from './cropSeasonAdvice.js';

const sensors = {
  temperature: ['Air temperature', '°C', 'temp_c', 'dht'],
  humidity: ['Humidity', '%', 'humidity', 'dht'],
  vpd: ['VPD', 'kPa', 'vpd_kpa', 'dht'],
  ph: ['pH', '', 'ph_val', 'ph'],
  tds: ['TDS', 'ppm', 'tds_ppm', 'tds'],
  waterLevel: ['Water level', '%', 'wl_percent', 'water_level'],
  lightIntensity: ['Light intensity', 'lux', 'lux', 'light'],
  waterTemp: ['Water temperature', '°C', 'water_temp_c', 'water_temp'],
};
const entries = Object.entries(sensors);
const sensorLabels = entries.map(([, [label]]) => label.toLowerCase()).join('|');
const readingQuestion = new RegExp("^(?:(?:can you )?(?:what (?:is|was)|what's|show(?: me)?) )?my (?:(?:latest|current|last) )?(" + sensorLabels + ")(?: reading)?$");
const targetQuestion = new RegExp("^(?:is|was) my (?:(?:latest|current|last) )?(" + sensorLabels + ")(?: reading)? (?:(?:in|within) (?:my |the )?(?:range|target|targets)|too (?:high|low))$");
const number = value => Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
const safeLabel = value => typeof value === 'string' ? value.replace(/[<>\r\n\x60]/g, '').slice(0, 90) : null;
const time = value => { const stamp = Date.parse(value); return Number.isFinite(stamp) ? stamp : null; };
const iso = value => Number.isFinite(value) && value > 0 ? new Date(value).toISOString() : null;

const actions = {
  readings: { label: 'Latest readings', question: 'Show my latest sensor readings' },
  targets: { label: 'Check targets', question: 'Which readings are outside my targets?' },
  crop: { label: 'Current crop', question: 'Summarize my current crop' },
  trend: { label: 'Recent trends', question: 'Summarize my recent sensor trends' },
  logs: { label: 'Recent plant logs', question: 'Summarize my recent plant logs' },
};
export const generalSuggestions = [
  { label: 'Check pH', question: 'How often should I check the pH in my hydroponic system?' },
  { label: 'Plan nutrients', question: 'How should I plan hydroponic nutrients for my crop?' },
  { label: 'Planting season', question: 'Which crops can I plant this month?' },
  { label: 'Check wilting', question: 'What should I check first if my hydroponic plants are wilting?' },
];

export function chatIntent(question) {
  const normalized = question.trim().toLowerCase().replace(/[?.!]+$/, '');
  const action = Object.keys(actions).find(key => actions[key].question.toLowerCase().replace(/[?.!]+$/, '') === normalized);
  if (action) return action;
  if (/^(?:show|draw)(?: me)? a (?:basic )?hydroponic (?:flow )?diagram$/.test(normalized)) return 'diagram';
  const target = normalized.match(targetQuestion)?.[1];
  if (target) return 'target:' + target;
  const metric = normalized.match(readingQuestion)?.[1];
  return metric ? 'metric:' + metric : null;
}

function measured(status, key) {
  const [, , field, group] = sensors[key];
  const health = status?.sensorStatus?.[group];
  return health?.state === 'healthy' && health.enabled && !health.simulated &&
    !(key === 'tds' && status.tds_comp_using_fake_water_temp) ? number(status[field]) : null;
}

export function createChatGrounding(devices, now = Date.now, marketplace) {
  async function readBoard(uid, board, loadTrend, loadLogs) {
    const telemetry = loadTrend ? devices.latestWithHistory(uid, board.deviceId)
      : devices.latest(uid, board.deviceId).then(latest => ({ latest }));
    const [data, cycles, logs] = await Promise.all([
      telemetry,
      board.activeCycleId && devices.listCycles ? devices.listCycles(uid, board.deviceId) : [],
      loadLogs && board.activeCycleId ? devices.logs(uid, board.deviceId, board.activeCycleId, 7) : [],
    ]);
    const { latest, recent = [] } = data;
    const cycle = cycles.find(entry => entry.id === board.activeCycleId);
    const uploaded = time(latest?.lastUpdated);
    const captured = uploaded == null || !Number.isFinite(latest?.sampleAgeMs) ? null : uploaded - latest.sampleAgeMs;
    const targets = deviceTargetsAt(board, captured);
    const readings = entries.flatMap(([key, [label, unit]]) => {
      const value = measured(latest, key);
      const target = targets[key];
      const range = Number.isFinite(target?.min) && Number.isFinite(target?.max) ? [target.min, target.max] : null;
      return value === null ? [] : [{ label, unit, value, target: range, ...(range && { severity: rangeSeverity(value, target) }) }];
    });
    const trends = loadTrend ? entries.flatMap(([key, [label, unit]]) => {
      const values = [...recent.map(sample => measured(sample.status, key)), measured(latest, key)].filter(Number.isFinite);
      return values.length < 2 ? [] : [{ label, unit, min: Math.min(...values), max: Math.max(...values), samples: values.length }];
    }) : [];
    return {
      name: safeLabel(board.name) || 'Paired device',
      crop: board.activeCrop ? { name: safeLabel(board.activeCrop), plantedOn: cycle?.plantingDate ?? null } : null,
      firmware: safeLabel(latest?.firmwareVersion),
      capturedAt: iso(captured),
      timeZone: board.timeZone ?? cycle?.timeZone,
      stale: captured == null || now() - captured > Math.max(30_000, 3 * (latest?.readIntervalMs || 0), 3 * (latest?.uploadIntervalMs || 0)),
      readings,
      ...(loadTrend && { trends, trendStartsAt: iso(recent[0]?.capturedAt) }),
      ...(loadLogs && { plantLogs: logs.map(({ dateString, sampleCount, readings, stage, stageSource }) => ({
        date: dateString, samples: sampleCount,
        ...(stage && { stage, stageEstimated: stageSource === 'estimated' }),
        averages: entries.flatMap(([key, [label, unit]]) =>
          Number.isFinite(readings?.[key]) ? [{ label, unit, value: number(readings[key]) }] : []),
      })) }),
    };
  }

  return async function retrieve(uid, selection, question = '', profile, account) {
    const requested = selection == null ? null : identifier(selection, 'device');
    const boards = await devices.devices(uid);
    const named = boards.filter(board => board.name && question.toLowerCase().includes(board.name.toLowerCase()));
    const board = named.length === 1 ? named[0] : boards.find(entry => entry.deviceId === requested) ?? boards[0];
    const loadEvidence = /\b(?:logs?|crops?|plant|plants|grow|growing|leaf|leaves|harvest|old|earlier|history|previous|yesterday|last|stressed|wilting|yellow|compare|notes?|improve|recommend)\b/i.test(question) ||
      /\d{4}-\d{2}-\d{2}/.test(question);
    const loadTrend = /\b(trend|trends|history|change|changed|earlier|compare|week)\b/i.test(question);
    const loadLogs = /\b(log|logs|recorded days|past week|last week)\b/i.test(question);
    const loadInventory = marketplace && account && /\b(?:inventory|stock|listing|listings|produce|marketplace|price|sell)\b/i.test(question);
    const loadOrders = marketplace && account && /\b(?:orders?|sales|fulfillment|dispatch)\b/i.test(question);
    const [evidence, inventory, orders, selected] = await Promise.all([
      loadEvidence ? retrieveCropEvidence(devices, uid, question, board?.activeCycleId).catch(() => []) : [],
      loadInventory ? marketplace.inventory(account).then(items => items.slice(0, 40).map(item => ({
        name: safeLabel(item.name), quantity: item.quantity, unit: item.unit, priceINR: item.price_per_unit,
        listed: item.is_listed, updatedAt: item.updated_at,
      }))).catch(() => null) : undefined,
      loadOrders ? marketplace.orders(account).then(items => items.slice(0, 30).map(({ status, items, created_at }) =>
        ({ status, date: created_at, itemCount: items?.length }))).catch(() => null) : undefined,
      board ? readBoard(uid, board, loadTrend, loadLogs).catch(() => ({
        name: safeLabel(board.name) || 'Paired device', readings: [], stale: true, unavailable: true,
      })) : null,
    ]);
    const growLocation = /\b(?:season|outdoor|weather|climate|local|location|plant|sow|planting)\b/i.test(question) ? growingLocality(profile) : null;
    const settings = /\b(?:settings|visibility|preferences|notifications|theme|appearance)\b/i.test(question) && account
      ? { darkMode: account.preferences?.isDarkMode === true, sensors: account.preferences?.farmerFeatures?.sensors ?? {} } : undefined;
    const context = {
      ...(growLocation && { userContext: { growingLocality: growLocation } }),
      ...(evidence.length && { evidence: evidence.map(({ cycleId, deviceId, ...entry }) => entry) }),
      ...(loadInventory && { inventory }), ...(loadOrders && { orders }), ...(settings && { settings }),
    };
    if (!board) return { ...context, state: 'no-device' };
    const portfolio = [{ ...selected }];
    if (question) {
      const others = boards.filter(item => item !== board);
      for (let offset = 0; offset < others.length; offset += 5) {
        const batch = await Promise.allSettled(others.slice(offset, offset + 5).map(item => readBoard(uid, item, loadTrend, false)));
        portfolio.push(...batch.map((result, index) => result.status === 'fulfilled' ? result.value
          : { name: safeLabel(others[offset + index].name) || 'Paired device', stale: true, readings: [], unavailable: true }));
      }
    }
    return { ...context, ...selected, state: 'selected', ...(portfolio.length > 1 && { portfolio, namedDevice: named.length === 1 }) };
  };
}

export function recommendations(context) {
  if (context?.state !== 'selected') return generalSuggestions;
  const data = context.readings.length ? [actions.readings] : [];
  const outlier = !context.stale && context.readings.find(({ value, target }) => target && (value < target[0] || value > target[1]));
  if (outlier) data.push({ label: 'Troubleshoot ' + outlier.label,
    question: 'How should I check why my ' + outlier.label + ' is outside its target?' });
  if (context.readings.some(reading => reading.target)) data.push(actions.targets);
  else if (context.readings.length) data.push(actions.trend);
  if (context.crop) data.push(actions.crop);
  return [...data.slice(0, 2), generalSuggestions.find(item => item.label === 'Planting season'), ...generalSuggestions].slice(0, 3);
}

export function groundedReply(intent, context) {
  if (!intent) return null;
  if (intent === 'diagram') return 'A basic recirculating hydroponic setup moves nutrient solution through the root zone and back to the reservoir.\n\n' +
    '```mermaid\nflowchart TD\nR[Reservoir] --> P[Pump]\nP --> G[Grow tray and roots]\nG --> D[Return drain]\nD --> R\n```';
  if (!context || context.state === 'unavailable') return 'I couldn’t load your growing data. Check your connection and try again.';
  if (intent === 'logs' && context.evidence?.length) {
    return 'Relevant Plant Logs\n\n' + context.evidence.slice(0, 5).map(entry =>
      '- **' + entry.crop + ' · ' + entry.date + '** (' + entry.status + ', ' + entry.kind + ') ' +
      (entry.note ? entry.note : entry.averages ? Object.entries(entry.averages).map(([key, value]) =>
        reading({ label: sensors[key][0], unit: sensors[key][1], value })).join(', ') : entry.stage)).join('\n');
  }
  if (context.portfolio?.length > 1 && !context.namedDevice) {
    return context.portfolio.map(device => '**' + device.name + '**\n\n' +
      (device.unavailable ? 'Readings are temporarily unavailable.' : groundedReply(intent, { ...device, state: 'selected' })))
      .join('\n\n');
  }
  if (context.state === 'choose-device') return 'Select a paired device on the Dashboard, then ask again.';
  if (context.state !== 'selected') return 'Pair a HyGrow device to see its saved readings and crop details here.';
  function reading({ label, value, unit }) { return label + ' ' + value + (unit ? ' ' + unit : ''); }
  const stamp = context.capturedAt ? context.capturedAt.replace('T', ' ').slice(0, 16) + ' UTC' : null;
  const source = stamp ? (context.stale ? 'Last saved reading at ' : 'Latest saved reading at ') + stamp + '.' : 'Capture time is unavailable.';
  if (intent === 'crop') {
    if (!context.crop) return 'There’s no active crop for the selected device. Start a crop from Plant Logs.';
    return 'Your active crop is **' + context.crop.name + '**.' +
      (context.crop.plantedOn ? ' Planting date ' + context.crop.plantedOn + '.' : ' No planting date is available.');
  }
  if (intent === 'logs') {
    const days = context.plantLogs ?? [];
    if (!days.length) return 'There are no saved daily readings in the active crop’s Plant Logs yet.';
    return 'Most recent recorded days for the active crop\n\n' + days.map(day =>
      '- ' + day.date + ' (' + (day.samples ?? 0) + ' samples) ' + day.averages.map(reading).join(', ')).join('\n');
  }
  const [command, label] = intent.split(':');
  if (command === 'metric' || command === 'target') {
    const match = context.readings.find(entry => entry.label.toLowerCase() === label);
    if (!match) return 'There is no measured ' + label + ' reading for the selected device.';
    const measured = source + '\n\n' + reading(match) + '.';
    if (command === 'metric') return measured;
    if (!match.target) return measured + ' There is no target configured for this sensor.';
    const [min, max] = match.target;
    const comparison = match.value < min ? 'below' : match.value > max ? 'above' : 'within';
    return measured + ' This reading was ' + comparison + ' the configured ' + min + '–' + max + (match.unit ? ' ' + match.unit : '') + ' range.';
  }
  if (!context.readings.length) return 'I couldn’t find measured readings for the selected device. Check the device connection and sensor status in the Dashboard.';
  if (intent === 'readings') return source + '\n\n| Sensor | Reading |\n| --- | --- |\n' +
    context.readings.map(({ label, value, unit }) => '| ' + label + ' | ' + value + (unit ? ' ' + unit : '') + ' |').join('\n');
  if (intent === 'targets') {
    const tracked = context.readings.filter(entry => entry.target);
    if (!tracked.length) return 'No target ranges are configured for the sensors with measured readings.';
    const outliers = tracked.filter(({ value, target }) => value < target[0] || value > target[1]);
    return source + '\n\n' + (outliers.length
      ? outliers.map(entry => '- ' + reading(entry) + ' is outside its target of ' + entry.target.join('–') + (entry.unit ? ' ' + entry.unit : '') +
        (entry.severity ? ' (' + entry.severity + ')' : '') + '.').join('\n')
      : 'All measured readings with configured targets were within range.');
  }
  if (!context.trends?.length) return 'There aren’t enough recent saved samples to compare yet.';
  return source + '\n\n' + context.trends.map(entry => '- ' + entry.label + ' ' + entry.min + '–' + entry.max +
    (entry.unit ? ' ' + entry.unit : '') + ' across ' + entry.samples + ' samples.').join('\n');
}
