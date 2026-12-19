import { HttpError } from '../utils/errors.js';
import { validateFields } from './postgresAccounts.js';

// Each directory projects only the fields used by the list and the account switcher.
// Keep device payloads, credentials, session hashes and shipping details out of results.
const owner = `json_build_object('uid', a.uid, 'role', a.role, 'name', a.name, 'email', a.email,
  'sensors', a.preferences #> '{farmerFeatures,sensors}') AS account`;
const orderRecords = `SELECT o.id, ${owner}, o.product_name AS title, o.quantity || ' ' || o.unit AS detail,
    buyer.name AS buyer, o.quantity::bigint * o.price_paise AS "pricePaise",
    o.grower_paise AS "growerPaise", o.platform_paise AS "platformPaise", o.payment_method AS "paymentMethod",
    o.payout_status AS "payoutStatus", o.reconciled_at AS "reconciledAt",
    o.route_transfer_id AS "transferId", o.transfer_checked_at AS "transferCheckedAt",
    o.status, o.created_at AS updated FROM hygrow_market_orders o
  LEFT JOIN hygrow_accounts buyer ON buyer.uid = o.customer_id
  JOIN hygrow_accounts a ON a.uid = COALESCE(o.seller_id, o.customer_id) AND a.role IN ('farmer','customer')`;
const cashDue = `status = 'delivered' AND "paymentMethod" = 'COD' AND "payoutStatus" = 'manual' AND "reconciledAt" IS NULL`;
const delayed = `status = 'pending' AND updated < now() - interval '24 hours'`;
const transferIssues = `"payoutStatus" IN ('failed','reversed')`;
const directories = {
  overview: { filters: [], query: orderRecords },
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
    filters: ['open', 'delayed', 'cash_due', 'issues', 'transferring', 'reconciled', 'pending', 'confirmed', 'processing',
      'out_for_delivery', 'delivered', 'cancelled'],
    query: orderRecords,
    extra: `OR ($2 = 'open' AND status NOT IN ('delivered','cancelled'))
      OR ($2 = 'delayed' AND ${delayed}) OR ($2 = 'cash_due' AND ${cashDue})
      OR ($2 = 'issues' AND ${transferIssues}) OR ($2 = 'transferring' AND "payoutStatus" = 'pending')
      OR ($2 = 'reconciled' AND "reconciledAt" IS NOT NULL)`,
    search: 'buyer',
  },
  payouts: {
    filters: ['pending', 'approved', 'rejected'],
    query: `SELECT a.uid AS id, ${owner}, a.name AS title, a.email AS detail,
        a.email_verified_at IS NOT NULL AS verified, a.suspended_at IS NOT NULL AS suspended,
        s.status, s.revision, 'acc_••••' || right(s.account_id, 4) AS hint, s.updated_at AS updated,
        s.reason, s.reviewed_at AS "reviewedAt", reviewer.name AS reviewer
      FROM hygrow_payment_settings s JOIN hygrow_accounts a ON a.uid = s.account_uid AND a.role = 'farmer'
      LEFT JOIN hygrow_accounts reviewer ON reviewer.uid = s.reviewed_by
      WHERE s.status IN ('pending', 'approved', 'rejected')`,
  },
  activity: {
    filters: ['access', 'profile', 'delete', 'workspace', 'payments'],
    query: `SELECT log.id::text AS id, log.action AS title, log.reason AS detail, log.created_at AS updated,
        actor.name AS actor, COALESCE(a.name, 'Deleted account') AS target, log.target_uid AS "targetId",
        CASE WHEN log.action IN ('suspend','restore','revoke') THEN 'access'
          WHEN log.action IN ('payout_approved','payout_rejected','cash_reconciled') THEN 'payments'
          WHEN log.action = 'addresses' THEN 'profile'
          WHEN log.action IN ('profile','delete') THEN log.action ELSE 'workspace' END AS status,
        CASE WHEN a.uid IS NULL THEN NULL ELSE json_build_object('uid', a.uid, 'name', a.name) END AS account
      FROM hygrow_admin_activity log LEFT JOIN hygrow_accounts a ON a.uid = log.target_uid
      LEFT JOIN hygrow_accounts actor ON actor.uid = log.actor_uid`,
    search: 'actor, "targetId"',
  },
};

async function overview(pool) {
  // Delivery time comes from the status history, independent of later payout updates.
  const { rows: [result] } = await pool.query(`
    WITH recent AS (
      ${orderRecords} ORDER BY o.created_at DESC, o.id DESC LIMIT 5
    ), records AS (
      SELECT status, payment_method AS "paymentMethod", payout_status AS "payoutStatus", reconciled_at AS "reconciledAt",
        grower_paise AS "growerPaise", platform_paise AS "platformPaise", created_at AS updated
      FROM hygrow_market_orders
    ), delivered AS (
      SELECT r.grower_paise AS "growerPaise", r.platform_paise AS "platformPaise"
      FROM hygrow_market_orders r JOIN hygrow_market_order_tracking t ON t.order_id = r.id
      WHERE t.status = 'delivered' AND t.created_at >= now() - interval '7 days'
        AND r.status = 'delivered' AND r.grower_paise IS NOT NULL AND r.platform_paise IS NOT NULL
    )
    SELECT count(*)::int AS total, count(*) FILTER (WHERE status NOT IN ('delivered','cancelled'))::int AS open,
      count(*) FILTER (WHERE ${transferIssues})::int AS issues, count(*) FILTER (WHERE ${delayed})::int AS delayed,
      count(*) FILTER (WHERE ${cashDue})::int AS "cashDue",
      COALESCE(sum("growerPaise" + "platformPaise") FILTER (WHERE ${cashDue}), 0) AS "cashPaise",
      (SELECT count(*)::int FROM hygrow_payment_settings WHERE status = 'pending') AS reviews,
      (SELECT json_build_object('count', count(*), 'growerPaise', COALESCE(sum("growerPaise"),0),
        'platformPaise', COALESCE(sum("platformPaise"),0)) FROM delivered) AS delivered,
      COALESCE((SELECT json_agg(recent ORDER BY updated DESC, id DESC) FROM recent), '[]'::json) AS items
    FROM records`);
  return { ...result, page: 1, pageSize: 5 };
}

export async function reconcileCash(pool, actorId, orderId, body) {
  validateFields(body, ['growerPaise', 'platformPaise']);
  if (![body.growerPaise, body.platformPaise].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647)) {
    throw new HttpError(400, 'Confirm both cash amounts.');
  }
  // The conditional update and its audit share one statement. Concurrent or stale confirmations cannot be recorded twice.
  const { rowCount } = await pool.query(`
    WITH settled AS (
      UPDATE hygrow_market_orders SET reconciled_at = now(), reconciled_by = $1
      WHERE id = $2 AND seller_id IS NOT NULL AND status = 'delivered' AND payment_method = 'COD'
        AND payout_status = 'manual' AND reconciled_at IS NULL AND grower_paise = $3 AND platform_paise = $4
      RETURNING seller_id, id
    ) INSERT INTO hygrow_admin_activity (actor_uid, target_uid, action, reason)
      SELECT $1, seller_id, 'cash_reconciled', id::text FROM settled`,
  [actorId, orderId, body.growerPaise, body.platformPaise]);
  if (!rowCount) throw new HttpError(409, 'Cash settlement unavailable or already recorded. Refresh the orders list.');
}

export async function managementPage(pool, section, query) {
  if (!Object.hasOwn(directories, section)) throw new HttpError(404, 'Management section not found.');
  const { filters, query: records, extra = '', search: fields = "account->>'email'" } = directories[section];
  const { search = '', filter = 'all', page = '1' } = query;
  if (typeof search !== 'string' || search.length > 100 || typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)
    || (filter !== 'all' && !filters.includes(filter))) throw new HttpError(400, 'Choose a valid filter and page.');
  if (section === 'overview') return overview(pool);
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
