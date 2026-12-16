import { HttpError } from '../utils/errors.js';
import { validateFields } from './postgresAccounts.js';

// Each directory projects only the fields used by the list and the account switcher.
// Keep device payloads, credentials, session hashes and shipping details out of results.
const owner = `json_build_object('uid', a.uid, 'role', a.role, 'name', a.name, 'email', a.email,
  'sensors', a.preferences #> '{farmerFeatures,sensors}') AS account`;
const directories = {
  accounts: {
    filters: ['farmer', 'customer', 'suspended', 'active', 'unverified'],
    query: `SELECT a.uid AS id, a.name AS title, a.email AS detail, ${owner},
        CASE WHEN a.suspended_at IS NULL THEN 'active' ELSE 'suspended' END AS status,
        a.email_verified_at IS NOT NULL AS verified, a.created_at AS updated
      FROM hygrow_accounts a WHERE a.role IN ('farmer', 'customer')`,
    extra: "OR $2 = account->>'role' OR ($2 = 'unverified' AND NOT verified)",
  },
  devices: {
    filters: ['growing', 'idle', 'unreported'],
    query: `SELECT d.document_id AS id, ${owner},
        COALESCE(member.info->>'name', d.payload->>'defaultName', d.document_id) AS title,
        COALESCE(member.info->>'activeCrop', '') AS detail,
        CASE WHEN d.payload->>'lastSeenAt' IS NULL THEN 'unreported'
          WHEN member.info->>'activeCycleId' IS NULL THEN 'idle' ELSE 'growing' END AS status,
        d.payload->'lastSeenAt' AS updated
      FROM hygrow_device_records d JOIN hygrow_accounts a ON a.role = 'farmer' AND
        ((d.payload->'memberUids') ? a.uid::text OR d.payload->>'ownerUid' = a.uid::text)
      CROSS JOIN LATERAL (SELECT CASE WHEN d.payload->'members' IS NULL THEN d.payload
        ELSE d.payload->'members'->(a.uid::text) END AS info) member
      WHERE d.collection_path = 'deviceRegistry' AND member.info IS NOT NULL
        AND d.payload->'authReadyEpoch' = d.payload->'ownershipEpoch'`,
  },
  crops: {
    filters: ['active', 'harvested', 'ended'],
    query: `SELECT d.document_id AS id, ${owner}, d.payload->>'crop' AS title,
        d.payload->>'deviceName' AS detail, d.payload->>'deviceId' AS "deviceId",
        d.payload->>'status' AS status, d.payload->'startedAt' AS updated
      FROM hygrow_device_records d JOIN hygrow_accounts a
        ON d.collection_path = 'users/' || a.uid::text || '/deviceCycles' AND a.role = 'farmer'`,
  },
  inventory: {
    filters: ['listed', 'unlisted', 'sold_out', 'paused'],
    query: `SELECT i.id, ${owner}, i.name AS title, i.quantity || ' ' || i.unit AS detail,
        i.price_paise AS "pricePaise", i.updated_at AS updated,
        CASE WHEN i.quantity = 0 THEN 'sold_out' WHEN i.listed_at IS NULL THEN 'unlisted'
          WHEN a.suspended_at IS NOT NULL THEN 'paused' ELSE 'listed' END AS status
      FROM hygrow_market_inventory i JOIN hygrow_accounts a ON a.uid = i.farmer_id AND a.role = 'farmer'
      WHERE i.archived_at IS NULL`,
  },
  orders: {
    filters: ['open', 'pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered', 'cancelled'],
    query: `SELECT o.id, ${owner}, o.product_name AS title, o.quantity || ' ' || o.unit AS detail,
        buyer.name AS buyer, o.quantity::bigint * o.price_paise AS "pricePaise",
        o.status, o.created_at AS updated FROM hygrow_market_orders o
      LEFT JOIN hygrow_accounts buyer ON buyer.uid = o.customer_id
      JOIN hygrow_accounts a ON a.uid = COALESCE(o.seller_id, o.customer_id) AND a.role IN ('farmer','customer')`,
    extra: "OR ($2 = 'open' AND status NOT IN ('delivered','cancelled'))",
    search: "buyer",
  },
  activity: {
    filters: ['access', 'profile', 'delete', 'workspace'],
    query: `SELECT log.id::text AS id, log.action AS title, log.reason AS detail, log.created_at AS updated,
        actor.name AS actor, COALESCE(a.name, 'Deleted account') AS target, log.target_uid AS "targetId",
        CASE WHEN log.action IN ('suspend','restore','revoke') THEN 'access'
          WHEN log.action = 'addresses' THEN 'profile'
          WHEN log.action IN ('profile','delete') THEN log.action ELSE 'workspace' END AS status,
        CASE WHEN a.uid IS NULL THEN NULL ELSE json_build_object('uid', a.uid, 'name', a.name) END AS account
      FROM hygrow_admin_activity log LEFT JOIN hygrow_accounts a ON a.uid = log.target_uid
      LEFT JOIN hygrow_accounts actor ON actor.uid = log.actor_uid`,
    search: 'actor, "targetId"',
  },
};

export async function managementPage(pool, section, query) {
  if (!Object.hasOwn(directories, section)) throw new HttpError(404, 'Management section not found.');
  const { filters, query: records, extra = '', search: fields = "account->>'email'" } = directories[section];
  const { search = '', filter = 'all', page = '1' } = query;
  if (typeof search !== 'string' || search.length > 100 || typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)
    || (filter !== 'all' && !filters.includes(filter))) throw new HttpError(400, 'Choose a valid filter and page.');
  const pageSize = 20;
  const { rows } = await pool.query(`
    WITH records AS (${records}), matches AS (
      SELECT * FROM records WHERE ($2 = 'all' OR status = $2 ${extra})
        AND ($1 = '' OR strpos(lower(concat_ws(' ', title, detail, id, account->>'name', ${fields})), lower($1)) > 0)
    ), results AS (
      SELECT * FROM matches ORDER BY updated DESC NULLS LAST, id DESC, account->>'uid' LIMIT $3 OFFSET $4
    )
    SELECT (SELECT count(*)::int FROM matches) AS total,
      COALESCE(json_agg(results), '[]'::json) AS items FROM results`,
  [search.trim(), filter, pageSize, (Number(page) - 1) * pageSize]);
  return { ...rows[0], page: Number(page), pageSize };
}

export async function manageAccess(pool, actorId, uid, body) {
  validateFields(body, ['action', 'revision', 'reason']);
  const { action, revision, reason } = body;
  if (!['suspend', 'restore', 'revoke'].includes(action) || !Number.isSafeInteger(revision) || revision < 0 ||
      !['security', 'support', 'policy'].includes(reason)) throw new HttpError(400, 'Choose an action and reason.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Password and Google sign-in lock the same account row before issuing a session.
    const { rows: [target] } = await client.query(
      `SELECT suspended_at, access_revision FROM hygrow_accounts
        WHERE uid = $1 AND uid <> $2 AND role IN ('farmer','customer') FOR UPDATE`, [uid, actorId]);
    if (!target) throw new HttpError(404, 'Account not found.');
    if (target.access_revision !== revision || (action === 'restore') !== Boolean(target.suspended_at)) {
      throw new HttpError(409, 'Account access changed. Refresh and review it before trying again.');
    }
    await client.query(`UPDATE hygrow_accounts SET access_revision = access_revision + 1,
      suspended_at = CASE WHEN $2 = 'suspend' THEN now() ELSE NULL END WHERE uid = $1`, [uid, action]);
    if (action !== 'restore') await client.query('DELETE FROM hygrow_account_sessions WHERE account_uid = $1', [uid]);
    await client.query('INSERT INTO hygrow_admin_activity (actor_uid, target_uid, action, reason) VALUES ($1,$2,$3,$4)',
      [actorId, uid, action, reason]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
