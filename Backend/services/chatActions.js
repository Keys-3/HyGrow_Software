import { randomBytes } from 'node:crypto';
import { HttpError } from '../utils/errors.js';
import { LIGHT_SENSOR_MAX } from '../utils/cropTargets.js';
import { sensorBounds } from './deviceCycles.js';

export const actionCommand = /^(confirm|cancel)\s+([a-f\d]{8})[.!]?$/i;
export const asksForChange = /\b(?:set|change|adjust|update|turn (?:on|off)|enable|disable|hide|switch|publish|unlist|delist|rename)\b/i;
export const actionSchema = {
  type: 'object', additionalProperties: false, required: ['action'],
  properties: {
    action: { type: 'string', enum: ['threshold', 'visibility', 'theme', 'inventory', 'publish', 'unpublish', 'none'] },
    target: { type: 'string' }, sensor: { type: 'string', enum: Object.keys(sensorBounds) },
    period: { type: 'string', enum: ['day', 'night', 'both'] },
    min: { type: 'number' }, max: { type: 'number' }, warningMin: { type: 'number' }, warningMax: { type: 'number' },
    enabled: { type: 'boolean' }, name: { type: 'string' }, quantity: { type: 'integer' }, price: { type: 'number' },
    category: { type: 'string' }, description: { type: 'string' }, unit: { type: 'string' },
  },
};

const expectedKeys = {
  theme: ['enabled'],
  visibility: ['sensor', 'enabled'],
  threshold: ['target', 'period', 'sensor', 'min', 'max', 'warningMin', 'warningMax'],
  inventory: ['target', 'name', 'price', 'quantity', 'category', 'description', 'unit'],
  publish: ['target'], unpublish: ['target'],
};
const label = value => String(value ?? '').replace(/[<>\x60\r\n*_\[\]]/g, '').slice(0, 100);
const normalized = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
const finite = value => typeof value === 'number' && Number.isFinite(value);
const keyFor = (uid, conversation, code) => 'hygrow:chat-action:' + uid + ':' + (conversation ?? '-') + ':' + code;

function findItem(items, target, name, id) {
  if (!target && items.length === 1) return items[0];
  if (!target) throw new HttpError(400, 'Which ' + name + ' should I change? Include its name in your request.');
  const matches = items.filter(item => normalized(item.name) === normalized(target) || item[id] === target);
  if (matches.length !== 1) throw new HttpError(400, 'I couldn’t identify one ' + name + ' with that name. Include its exact name or ID.');
  return matches[0];
}

function boundsFor(key) {
  return key === 'lightIntensity' ? [0, LIGHT_SENSOR_MAX] : sensorBounds[key];
}

function fixedEdges(key, period) {
  if (key === 'waterLevel' || key === 'lightIntensity' && period === 'day') return { max: boundsFor(key)[1], warningMax: boundsFor(key)[1] };
  return key === 'lightIntensity' ? { min: 0, warningMin: 0 } : {};
}

function completeRange(sensor, period, range) {
  const [low, high] = boundsFor(sensor);
  const { min, max } = range;
  if (!finite(min) || !finite(max) || min < low || max > high || min > max) {
    throw new HttpError(400, 'Use ordered limits within the sensor range of ' + low + ' to ' + high + '.');
  }
  const margin = Math.max(0.01, max - min) * 0.25;
  const warningMin = range.warningMin ?? Number(Math.max(low, min - margin).toFixed(4));
  const warningMax = range.warningMax ?? Number(Math.min(high, max + margin).toFixed(4));
  if (!finite(warningMin) || !finite(warningMax) || warningMin < low || warningMin > min || warningMax < max || warningMax > high) {
    throw new HttpError(400, 'The warning boundaries must surround the optimal range and stay within the sensor range.');
  }
  const fixed = fixedEdges(sensor, period);
  return { min, max, warningMin, warningMax, ...fixed };
}

function rangesFrom(source, period) {
  return Object.fromEntries(Object.entries(source ?? {}).flatMap(([key, range]) => {
    if (!Object.hasOwn(sensorBounds, key) || key === 'lightIntensity' && range.min > LIGHT_SENSOR_MAX) return [];
    if (key === 'lightIntensity' && range.max > LIGHT_SENSOR_MAX) return [];
    const fixed = fixedEdges(key, period);
    try { return [[key, completeRange(key, period, { ...range, ...fixed })]]; }
    catch { return []; }
  }));
}

function thresholdPreview(device, plan) {
  const { sensor, period } = plan;
  if (!Object.hasOwn(sensorBounds, sensor) || !['day', 'night', 'both'].includes(period) ||
      !['min', 'max', 'warningMin', 'warningMax'].some(key => finite(plan[key]))) {
    throw new HttpError(400, 'Name the sensor, suitable limits, and whether they apply during the day, night, or both.');
  }
  if (!device.activeCycleId) throw new HttpError(400, 'Assign a crop to this device before setting thresholds.');
  const shared = device.activeNightTargets == null && period === 'both' && sensor !== 'lightIntensity';
  const scheduled = { day: rangesFrom(device.activeTargets, 'day'), night: rangesFrom(device.activeNightTargets ?? device.activeTargets, 'night') };
  const selected = period === 'both' ? ['day', 'night'] : [period];
  const descriptions = selected.map(phase => {
    const fixed = fixedEdges(sensor, phase);
    if (Object.keys(fixed).some(boundary => plan[boundary] !== undefined && fixed[boundary] !== plan[boundary]) ||
        (sensor === 'lightIntensity' && period === 'both')) {
      throw new HttpError(400, 'Water level warns only for low water. Light uses a low limit by day and a high limit at night, within 0–3,500 lux.');
    }
    const previous = scheduled[phase][sensor];
    const min = plan.min ?? fixed.min ?? previous?.min;
    const max = plan.max ?? fixed.max ?? previous?.max;
    const next = completeRange(sensor, phase, { min, max,
      warningMin: plan.warningMin ?? fixed.warningMin ?? (min === previous?.min ? previous?.warningMin : undefined),
      warningMax: plan.warningMax ?? fixed.warningMax ?? (max === previous?.max ? previous?.warningMax : undefined),
    });
    scheduled[phase][sensor] = next;
    const before = previous ? previous.min + '–' + previous.max : 'no range';
    return '- ' + phase + ': ' + before + ' → optimal ' + next.min + '–' + next.max +
      ', warning boundaries ' + next.warningMin + ' and ' + next.warningMax;
  });
  const conversion = device.activeNightTargets == null && !shared && device.activeTargets?.lightIntensity?.max > LIGHT_SENSOR_MAX
    ? '\n\nThis also replaces the old all-hours schedule and clears existing light thresholds above 3,500 lux.' : '';
  return { params: { deviceId: device.deviceId, cycleId: device.activeCycleId, ownershipEpoch: device.ownershipEpoch,
    targetRevision: device.activeTargetRevision ?? 0, ...(shared ? {
      targets: { ...device.activeTargets, [sensor]: scheduled.day[sensor] },
    } : { targets: scheduled.day, nightTargets: scheduled.night }) },
    detail: '**' + label(device.name) + ' · ' + label(device.activeCrop) + ' · ' + sensor + '**\n' + descriptions.join('\n') + conversion };
}

export function createChatActions({ getRedis, devices, marketplace, accounts }) {
  return {
    async propose(user, conversation, plan) {
      if (!plan || !Object.hasOwn(expectedKeys, plan.action)) return null;
      const { action } = plan;
      if (Object.keys(plan).some(key => key !== 'action' && !expectedKeys[action].includes(key))) {
        throw new HttpError(400, 'Please request one change at a time.');
      }
      let params, detail;
      if (action === 'theme' || action === 'visibility') {
        if (typeof plan.enabled !== 'boolean' || action === 'visibility' && !Object.hasOwn(sensorBounds, plan.sensor)) {
          throw new HttpError(400, 'Specify which setting to turn on or off.');
        }
        params = action === 'theme' ? { isDarkMode: plan.enabled } : { sensors: { [plan.sensor]: plan.enabled } };
        detail = action === 'theme' ? 'Set appearance to **' + (plan.enabled ? 'Dark' : 'Light') + '**.'
          : (plan.enabled ? 'Show ' : 'Hide ') + '**' + plan.sensor + '** in HyGrow.';
      } else if (action === 'threshold') {
        const device = findItem(await devices.devices(user.uid), plan.target, 'device', 'deviceId');
        ({ params, detail } = thresholdPreview(device, plan));
      } else {
        const item = findItem(await marketplace.inventory(user), plan.target, 'inventory item', 'id');
        params = { itemId: item.id, revision: item.updated_at };
        if (action === 'inventory') {
          const fields = { name: 'name', quantity: 'quantity', price: 'price_per_unit', category: 'category', unit: 'unit', description: 'description' };
          const edits = Object.entries(fields).filter(([key]) => plan[key] !== undefined);
          if (!edits.length) throw new HttpError(400, 'Specify the listing fields you want to change.');
          params.patch = Object.fromEntries(edits.map(([key, field]) => [field, plan[key]]));
          detail = '**' + label(item.name) + '**\n' + edits.map(([key, field]) =>
            '- ' + key + ': ' + label(item[field]) + ' → ' + String(plan[key]).replace(/[<>\x60\r\n*_\[\]]/g, ' ').slice(0, 2000)).join('\n');
        } else {
          detail = (action === 'publish' ? 'Publish **' : 'Remove the public listing for **') + label(item.name) + '**.';
        }
      }
      const code = randomBytes(4).toString('hex');
      const redis = (await getRedis()).withAbortSignal(AbortSignal.timeout(2500));
      const created = await redis.set(keyFor(user.uid, conversation, code), JSON.stringify({ action, params }), { NX: true, EX: 600 });
      if (!created) throw new HttpError(409, 'Please ask for a fresh preview.');
      return detail + '\n\nReply **Confirm ' + code + '** to apply or **Cancel ' + code + '** to discard. The preview expires in 10 minutes.';
    },
    async settle(user, conversation, command, code, bearer) {
      const redis = (await getRedis()).withAbortSignal(AbortSignal.timeout(2500));
      const raw = await redis.getDel(keyFor(user.uid, conversation, code.toLowerCase()));
      if (!raw) return { reply: 'That preview expired or was already used. Ask for a new preview.' };
      if (command.toLowerCase() === 'cancel') return { reply: 'Change cancelled.' };
      const { action, params } = JSON.parse(raw);
      if (action === 'theme' || action === 'visibility') {
        await accounts.updatePreferences(bearer, params);
        return { reply: 'Settings saved.', updated: 'settings' };
      }
      if (action === 'threshold') {
        await devices.updateCycleTargets(user.uid, params.deviceId, params.cycleId, params);
        return { reply: 'Crop thresholds saved on the selected device.', updated: 'thresholds' };
      }
      if (action === 'inventory') await marketplace.updateInventory(user, params.itemId, params.patch, params.revision);
      else if (action === 'publish') await marketplace.publishListing(user, params.itemId, params.revision);
      else if (action === 'unpublish') await marketplace.unpublishListing(user, params.itemId, params.revision);
      return { reply: 'Inventory updated.', updated: 'inventory' };
    },
  };
}
