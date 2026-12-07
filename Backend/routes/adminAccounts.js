import { Router } from 'express';
import { latestTelemetrySample } from '../services/deviceTelemetry.js';
import { HttpError } from '../utils/errors.js';

const sectionRoles = {
  dashboard: ['farmer'],
  devices: ['farmer'],
  plants: ['farmer'],
  inventory: ['farmer'],
  ai: ['farmer'],
  market: ['farmer', 'customer'],
  orders: ['farmer', 'customer'],
  settings: ['farmer', 'customer'],
};
const accountId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function rolesFor(section) {
  if (typeof section !== 'string' || !Object.hasOwn(sectionRoles, section)) {
    throw new HttpError(400, 'Choose a valid admin section.');
  }
  return sectionRoles[section];
}

function safeOrder({ id, status, total_amount, currency, created_at, items }) {
  return { id, status, total_amount, currency, created_at, items: items.map(({ product_name, quantity, unit }) => ({
    product_name, quantity, unit,
  })) };
}

export function createAdminAccountsRouter({ pool, authenticate, devices, marketplace, chatArchive }) {
  const router = Router();
  router.use(authenticate, (req, _res, next) => {
    if (req.user?.role !== 'admin' || req.user.hygrowDevice) throw new HttpError(403, 'Administrator access is required.');
    next();
  });

  router.get('/accounts', async (req, res) => {
    const roles = rolesFor(req.query.section);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase().slice(0, 100) : '';
    const { rows } = await pool.query(
      `SELECT uid, name, email, role FROM hygrow_accounts
       WHERE role = ANY($1::text[]) AND ($2 = '' OR strpos(lower(name), $2) > 0 OR strpos(lower(email), $2) > 0)
       ORDER BY lower(name), uid LIMIT 51`, [roles, search]);
    res.json({ accounts: rows.slice(0, 50), hasMore: rows.length > 50 });
  });

  router.get('/accounts/:accountId/:section', async (req, res) => {
    const { section, accountId: uid } = req.params;
    const roles = rolesFor(section);
    if (!accountId.test(uid)) throw new HttpError(404, 'Account not found for this section.');
    const { rows: [account] } = await pool.query(
      'SELECT uid, name, email, role, created_at FROM hygrow_accounts WHERE uid = $1 AND role = ANY($2::text[])',
      [uid, roles]);
    if (!account) throw new HttpError(404, 'Account not found for this section.');
    const result = { account };

    switch (section) {
      case 'dashboard':
      case 'devices': {
        const registered = await devices.devices(uid);
        result.devices = registered.map(({ deviceId, name, activeCrop, lastSeenAt }) => ({ deviceId, name, activeCrop, lastSeenAt }));
        if (section === 'dashboard') {
          const selected = req.query.device === undefined ? result.devices[0] : result.devices.find(device => device.deviceId === req.query.device);
          if (req.query.device !== undefined && !selected) throw new HttpError(404, 'Device not found for this account.');
          if (selected) {
            const latest = await devices.latest(uid, selected.deviceId);
            const sample = latestTelemetrySample(latest, Date.parse(latest?.lastUpdated));
            result.deviceId = selected.deviceId;
            result.reading = sample ? { timestamp: sample.capturedAt, readings: sample.readings } : null;
          }
        }
        break;
      }
      case 'plants': {
        result.cycles = await devices.listAllCycles(uid);
        if (req.query.cycle !== undefined) {
          const cycle = result.cycles.find(item => item.id === req.query.cycle);
          if (!cycle) throw new HttpError(404, 'Crop cycle not found for this account.');
          const [logs, observations] = await Promise.all([
            devices.logs(uid, cycle.deviceId, cycle.id),
            devices.listObservations(uid, cycle.deviceId, cycle.id),
          ]);
          result.logs = logs.map(({ dateString, readings, sampleCount, stage }) => ({ dateString, readings, sampleCount, stage }));
          result.observations = observations.map(({ id, dateString, notes, stage, imageUrl }) => ({ id, dateString, notes, stage, hasPhoto: Boolean(imageUrl) }));
        }
        break;
      }
      case 'inventory':
        result.inventory = await marketplace.inventory(account);
        break;
      case 'market':
        if (account.role === 'farmer') result.inventory = (await marketplace.inventory(account)).filter(item => item.is_listed);
        else result.orders = (await marketplace.orders(account)).map(safeOrder);
        break;
      case 'orders':
        result.orders = (await marketplace.orders(account)).map(safeOrder);
        break;
      case 'ai':
        result.conversations = await chatArchive.list(uid);
        break;
    }
    res.json(result);
  });
  return router;
}
