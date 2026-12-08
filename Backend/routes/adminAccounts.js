import { json, Router } from 'express';
import { checkedPreferences, checkedProfileDetails, checkedText, validateFields } from '../services/postgresAccounts.js';
import { latestTelemetrySample } from '../services/deviceTelemetry.js';
import { permanentlyDeleteAccount } from '../services/adminAccountDeletion.js';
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
      `SELECT uid, name, email, role, preferences #> '{farmerFeatures,sensors}' AS sensors FROM hygrow_accounts
       WHERE role = ANY($1::text[]) AND ($2 = '' OR strpos(lower(name), $2) > 0 OR strpos(lower(email), $2) > 0)
       ORDER BY lower(name), uid LIMIT 51`, [roles, search]);
    res.json({ accounts: rows.slice(0, 50), hasMore: rows.length > 50 });
  });

  router.get('/accounts/:accountId/:section', async (req, res) => {
    const { section, accountId: uid } = req.params;
    const roles = rolesFor(section);
    if (!accountId.test(uid)) throw new HttpError(404, 'Account not found for this section.');
    const { rows: [row] } = await pool.query(
      'SELECT uid, name, email, role, created_at, profile_details, preferences FROM hygrow_accounts WHERE uid = $1 AND role = ANY($2::text[])',
      [uid, roles]);
    if (!row) throw new HttpError(404, 'Account not found for this section.');
    const { profile_details, preferences, ...account } = row;
    const result = { account };
    if (section === 'settings') {
      result.profileDetails = profile_details ?? {};
      result.preferences = { isDarkMode: preferences?.isDarkMode, sensors: preferences?.farmerFeatures?.sensors };
    }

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
  router.patch('/accounts/:accountId/settings', json({ limit: '8kb', strict: true }), async (req, res) => {
    const uid = req.params.accountId;
    if (!accountId.test(uid)) throw new HttpError(404, 'Account not found for this section.');
    validateFields(req.body, ['name', 'profileDetails', 'preferences']);
    const name = Object.hasOwn(req.body, 'name') ? checkedText(req.body.name, 'name', 100) : null;
    const details = checkedProfileDetails(req.body.profileDetails);
    const { theme, flags } = checkedPreferences(req.body.preferences ?? {});
    if (name === null && !Object.keys(details).length && theme === null && !Object.keys(flags).length) throw new HttpError(400, 'Provide profile details to update.');
    const { rows: [profile] } = await pool.query(
      `UPDATE hygrow_accounts
         SET name = COALESCE($2, name), profile_details = jsonb_strip_nulls(profile_details || $3::jsonb),
             preferences = preferences
               || CASE WHEN $4::boolean IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('isDarkMode', $4::boolean) END
               || CASE WHEN $5::jsonb = '{}'::jsonb THEN '{}'::jsonb ELSE jsonb_build_object(
                    'farmerFeatures', COALESCE(preferences->'farmerFeatures', '{}'::jsonb) || jsonb_build_object(
                      'sensors', COALESCE(preferences #> '{farmerFeatures,sensors}', '{}'::jsonb) || $5::jsonb)) END
         WHERE uid = $1 AND role IN ('farmer', 'customer') AND ($5::jsonb = '{}'::jsonb OR role = 'farmer')
         RETURNING uid, name, email, role, created_at, profile_details, preferences`,
      [uid, name, JSON.stringify(details), theme, JSON.stringify(flags)]);
    if (!profile) throw new HttpError(404, 'Account not found for this section.');
    const { profile_details: profileDetails, preferences, ...account } = profile;
    res.json({ account, profileDetails, preferences: { isDarkMode: preferences?.isDarkMode, sensors: preferences?.farmerFeatures?.sensors } });
  });
  router.delete('/accounts/:accountId', json({ limit: '2kb', strict: true }), async (req, res) => {
    const uid = req.params.accountId;
    if (!accountId.test(uid) || uid.toLowerCase() === req.user.uid.toLowerCase()) {
      throw new HttpError(404, 'Account not found.');
    }
    validateFields(req.body, ['email']);
    const email = checkedText(req.body.email, 'email', 254).toLowerCase();
    await permanentlyDeleteAccount(pool, uid.toLowerCase(), email);
    res.status(204).end();
  });
  return router;
}
