import { json, Router } from 'express';
import { checkedAddresses, checkedPreferences, checkedProfileDetails, checkedText, validateFields } from '../services/postgresAccounts.js';
import { latestTelemetrySample } from '../services/deviceTelemetry.js';
import { permanentlyDeleteAccount } from '../services/adminAccountDeletion.js';
import { manageAccess, managementPage, reconcileCash } from '../services/adminManagement.js';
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
  router.use(authenticate, (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.user?.role !== 'admin' || req.user.hygrowDevice) throw new HttpError(403, 'Administrator access is required.');
    next();
  });

  router.get('/management/:section', async (req, res) => {
    const page = await managementPage(pool, req.params.section, req.query);
    if (['overview', 'payouts'].includes(req.params.section)) page.onlineAvailable = marketplace?.onlinePayments === true;
    res.json(page);
  });

  router.post('/accounts/:accountId/payout', json({ limit: '2kb', strict: true }), async (req, res) => {
    const uid = req.params.accountId.toLowerCase();
    if (!accountId.test(uid) || uid === req.user.uid.toLowerCase()) throw new HttpError(404, 'Grower not found.');
    await marketplace.reviewPayout(req.user, uid, req.body);
    res.status(204).end();
  });

  router.post('/orders/:orderId/reconcile', json({ limit: '2kb', strict: true }), async (req, res) => {
    if (!accountId.test(req.params.orderId)) throw new HttpError(404, 'Order not found.');
    await reconcileCash(pool, req.user.uid, req.params.orderId, req.body);
    res.status(204).end();
  });

  router.post('/orders/:orderId/refresh-transfer', async (req, res) => {
    if (!accountId.test(req.params.orderId)) throw new HttpError(404, 'Order not found.');
    await marketplace.refreshTransfer(req.user, req.params.orderId);
    res.status(204).end();
  });

  router.post('/accounts/:accountId/access', json({ limit: '2kb', strict: true }), async (req, res) => {
    const uid = req.params.accountId.toLowerCase();
    if (!accountId.test(uid) || uid === req.user.uid.toLowerCase()) throw new HttpError(404, 'Account not found.');
    await manageAccess(pool, req.user.uid, uid, req.body);
    res.status(204).end();
  });

  router.get('/accounts', async (req, res) => {
    const allowedRoles = rolesFor(req.query.section);
    const role = req.query.role;
    if (role !== undefined && !allowedRoles.includes(role)) throw new HttpError(400, 'Choose a valid role for this section.');
    const roles = role === undefined ? allowedRoles : [role];
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase().slice(0, 100) : '';
    const { rows } = await pool.query(
      `SELECT uid, name, email, role, preferences #> '{farmerFeatures,sensors}' AS sensors FROM hygrow_accounts
       WHERE role = ANY($1::text[]) AND ($2 = '' OR strpos(lower(name), $2) > 0 OR strpos(lower(email), $2) > 0)
       ORDER BY lower(name), uid LIMIT 51`, [roles, search]);
    res.json({ accounts: rows.slice(0, 50), hasMore: rows.length > 50 });
  });

  router.get('/accounts/:accountId/addresses', async (req, res) => {
    const uid = req.params.accountId;
    if (!accountId.test(uid)) throw new HttpError(404, 'Customer not found.');
    const { rows: [account] } = await pool.query(
      `SELECT uid, name, address_revision AS "addressBookRevision",
          CASE WHEN address_revision > 0 THEN delivery_addresses END AS "deliveryAddresses",
          CASE WHEN address_revision = 0 AND profile_details ? 'address' THEN phone END AS phone,
          profile_details->>'address' AS address, profile_details->>'city' AS city,
          profile_details->>'state' AS state, profile_details->>'pincode' AS pincode
        FROM hygrow_accounts WHERE uid = $1 AND role = 'customer'`, [uid]);
    if (!account) throw new HttpError(404, 'Customer not found.');
    res.json({ account });
  });

  router.patch('/accounts/:accountId/addresses', json({ limit: '48kb', strict: true }), async (req, res) => {
    const uid = req.params.accountId;
    if (!accountId.test(uid)) throw new HttpError(404, 'Customer not found.');
    validateFields(req.body, ['addresses', 'revision']);
    const addresses = checkedAddresses(req.body.addresses);
    const { revision } = req.body;
    if (!Number.isSafeInteger(revision) || revision < 0 || revision > 2147483646) throw new HttpError(400, 'Invalid address revision.');
    const { rows: [account] } = await pool.query(
      `WITH updated AS (
         UPDATE hygrow_accounts SET delivery_addresses = $2::jsonb, address_revision = address_revision + 1,
           profile_details = profile_details - 'address' - 'city' - 'state' - 'pincode'
         WHERE uid = $1 AND role = 'customer' AND address_revision = $3
         RETURNING uid, name, address_revision AS "addressBookRevision", delivery_addresses AS "deliveryAddresses"
       ), recorded AS (INSERT INTO hygrow_admin_activity (actor_uid, target_uid, action)
         SELECT $4, uid, 'addresses' FROM updated)
       SELECT * FROM updated`, [uid, JSON.stringify(addresses), revision, req.user.uid]);
    if (!account) throw new HttpError(409, 'Delivery addresses changed or are unavailable. Reopen the address book.');
    res.json({ account });
  });

  router.get('/accounts/:accountId/:section', async (req, res) => {
    const { section, accountId: uid } = req.params;
    const roles = rolesFor(section);
    if (!accountId.test(uid)) throw new HttpError(404, 'Account not found for this section.');
    const { rows: [row] } = await pool.query(
      `SELECT uid, name, email, role, created_at, profile_details, preferences, suspended_at, access_revision,
        email_verified_at IS NOT NULL AS verified, password_hash IS NOT NULL AS password_enabled,
        google_subject IS NOT NULL AS google_linked,
        (SELECT count(*)::int FROM hygrow_account_sessions WHERE account_uid = $1 AND expires_at > now()) AS sessions
       FROM hygrow_accounts WHERE uid = $1 AND role = ANY($2::text[])`,
      [uid, roles]);
    if (!row) throw new HttpError(404, 'Account not found for this section.');
    const { profile_details, preferences, suspended_at, access_revision, verified, password_enabled, google_linked, sessions, ...account } = row;
    const result = { account };
    if (section === 'settings') {
      result.access = { suspendedAt: suspended_at, revision: access_revision, verified, passwordEnabled: password_enabled,
        googleLinked: google_linked, sessions };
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
      `WITH updated AS (UPDATE hygrow_accounts
         SET name = COALESCE($2, name), profile_details = jsonb_strip_nulls(profile_details || $3::jsonb),
             preferences = preferences
               || CASE WHEN $4::boolean IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('isDarkMode', $4::boolean) END
               || CASE WHEN $5::jsonb = '{}'::jsonb THEN '{}'::jsonb ELSE jsonb_build_object(
                    'farmerFeatures', COALESCE(preferences->'farmerFeatures', '{}'::jsonb) || jsonb_build_object(
                      'sensors', COALESCE(preferences #> '{farmerFeatures,sensors}', '{}'::jsonb) || $5::jsonb)) END
         WHERE uid = $1 AND role IN ('farmer', 'customer') AND ($5::jsonb = '{}'::jsonb OR role = 'farmer')
         RETURNING uid, name, email, role, created_at, profile_details, preferences),
       recorded AS (INSERT INTO hygrow_admin_activity (actor_uid, target_uid, action)
         SELECT $6, uid, 'profile' FROM updated)
       SELECT * FROM updated`,
      [uid, name, JSON.stringify(details), theme, JSON.stringify(flags), req.user.uid]);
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
    await permanentlyDeleteAccount(pool, uid.toLowerCase(), email, req.user.uid);
    res.status(204).end();
  });
  return router;
}
