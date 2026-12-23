import { HttpError } from '../utils/errors.js';

export async function permanentlyDeleteAccount(pool, uid, email, actorId) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');
    const { rows: [account] } = await client.query(
      "SELECT email, role FROM hygrow_accounts WHERE uid = $1 AND role IN ('farmer', 'customer') FOR UPDATE", [uid]);
    if (!account) throw new HttpError(404, 'Account not found.');
    if (account.email.toLowerCase() !== email) throw new HttpError(400, 'Enter the selected account’s email to confirm deletion.');

    if (account.role === 'farmer') {
      const { rows } = await client.query(
        `SELECT paired, claim_expiry FROM (
           SELECT (payload->>'ownerUid' = $1 OR payload->>'firstOwnerUid' = $1 OR (payload->'memberUids') ? $1) IS TRUE AS paired,
             COALESCE(payload #>> '{pendingClaim,accountUid}', payload #>> '{pendingClaim,ownerUid}') = $1 AS claimant,
             payload #> '{pendingClaim,expiresAt}' AS claim_expiry
           FROM hygrow_device_records WHERE collection_path = 'deviceRegistry'
         ) AS links WHERE paired OR claimant FOR UPDATE`, [uid]);
      // Setup stores the exact expiry in milliseconds for both legacy and guided claims.
      // Only a known expired reservation can be ignored. Membership always blocks deletion.
      const now = Date.now();
      if (rows.some(({ paired, claim_expiry }) => paired !== false || !Number.isSafeInteger(claim_expiry)
          || claim_expiry < 1 || claim_expiry > now)) {
        throw new HttpError(409, 'Transfer or release this account’s devices and resolve pending pairing before deleting it.');
      }
    }

    const { rowCount: openOrders } = await client.query(
      `SELECT 1 FROM hygrow_market_orders WHERE (customer_id = $1 OR seller_id = $1)
        AND status NOT IN ('delivered', 'cancelled') LIMIT 1`, [uid]);
    if (openOrders) throw new HttpError(409, 'Complete or cancel this account’s open orders before deleting it.');
    // A customer deletion cascades to the checkout used for transfer reconciliation.
    const { rowCount: unresolved } = await client.query(
      `SELECT 1 FROM hygrow_market_orders WHERE
        ((customer_id = $1 OR seller_id = $1) AND payout_status IN ('pending', 'failed'))
        OR (seller_id = $1 AND status = 'delivered' AND payout_status = 'manual' AND reconciled_at IS NULL)
        LIMIT 1`, [uid]);
    if (unresolved) throw new HttpError(409, 'Resolve outstanding transfers or cash collections before deleting this account.');
    const { rowCount: pendingPayments } = await client.query(
      `SELECT 1 FROM hygrow_market_payment_checkouts AS checkout
       LEFT JOIN hygrow_market_payment_holds AS hold ON hold.checkout_id = checkout.id
       LEFT JOIN hygrow_market_inventory AS item ON item.id = hold.inventory_id
       WHERE checkout.status = 'pending' AND (checkout.customer_id = $1 OR item.farmer_id = $1) LIMIT 1`, [uid]);
    if (pendingPayments) throw new HttpError(409, 'Resolve this account’s pending checkout before deleting it.');

    // Keep completed transactions available to the other participant.
    await client.query(`UPDATE hygrow_market_order_tracking SET updated_by = NULL, notes = NULL WHERE updated_by = $1`, [uid]);
    await client.query(`UPDATE hygrow_market_orders SET customer_id = NULL, shipping_address = '',
      shipping_city = '', shipping_state = '', shipping_pincode = '', notes = NULL WHERE customer_id = $1`, [uid]);
    await client.query(`UPDATE hygrow_market_orders SET seller_id = NULL, inventory_id = NULL WHERE seller_id = $1`, [uid]);
    await client.query('DELETE FROM hygrow_market_inventory WHERE farmer_id = $1', [uid]);
    await client.query(`DELETE FROM hygrow_market_order_tracking WHERE order_id IN
      (SELECT id FROM hygrow_market_orders WHERE customer_id IS NULL AND seller_id IS NULL)`);
    await client.query('DELETE FROM hygrow_market_orders WHERE customer_id IS NULL AND seller_id IS NULL');
    await client.query(`DELETE FROM hygrow_device_records
      WHERE collection_path = $1 OR starts_with(collection_path, $1 || '/')`, ['users/' + uid + '/deviceCycles']);
    await client.query('DELETE FROM hygrow_accounts WHERE uid = $1', [uid]);
    await client.query("INSERT INTO hygrow_admin_activity (actor_uid, target_uid, action) VALUES ($1, $2, 'delete')", [actorId, uid]);
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { releaseError = rollbackError; }
    throw error;
  } finally {
    client.release(releaseError);
  }
}
