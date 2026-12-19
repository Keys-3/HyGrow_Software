import { HttpError } from '../utils/errors.js';
import { text } from '../utils/validation.js';

export const paymentSchema = `
  CREATE TABLE IF NOT EXISTS hygrow_payment_settings (
    account_uid uuid PRIMARY KEY REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    method text NOT NULL DEFAULT 'cod' CHECK (method IN ('cod','online','upi','card','netbanking')),
    account_id text,
    status text NOT NULL DEFAULT 'none' CHECK (status IN ('none','pending','approved','rejected')),
    revision integer NOT NULL DEFAULT 1,
    reviewed_at timestamptz,
    reviewed_by uuid REFERENCES hygrow_accounts(uid) ON DELETE SET NULL,
    reason varchar(300),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((status = 'none') = (account_id IS NULL))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS hygrow_payout_approved_idx
    ON hygrow_payment_settings(account_id) WHERE status = 'approved';
  -- Approval is tied to the grower's verified address. Invalidate stale reviews
  -- in the same transaction, even if they later switch back to the old address.
  CREATE OR REPLACE FUNCTION hygrow_reset_payout_review() RETURNS trigger LANGUAGE plpgsql AS $payout$
  BEGIN
    UPDATE hygrow_payment_settings SET status = 'rejected', revision = revision + 1, updated_at = now(),
      reason = 'Your email changed. Check the email in Razorpay and resubmit the linked account for review.',
      reviewed_by = NULL, reviewed_at = NULL
      WHERE account_uid = NEW.uid AND status IN ('pending','approved');
    RETURN NEW;
  END;
  $payout$;
  CREATE OR REPLACE TRIGGER hygrow_payout_email_changed AFTER UPDATE OF email ON hygrow_accounts
    FOR EACH ROW WHEN (OLD.email IS DISTINCT FROM NEW.email) EXECUTE FUNCTION hygrow_reset_payout_review();
  -- Null allocations distinguish orders that predate marketplace splits.
  ALTER TABLE hygrow_market_orders
    ADD COLUMN IF NOT EXISTS grower_paise integer CHECK (grower_paise >= 0),
    ADD COLUMN IF NOT EXISTS platform_paise integer CHECK (platform_paise >= 0),
    ADD COLUMN IF NOT EXISTS payout_status text CHECK (payout_status IN ('manual','pending','processed','failed','reversed')),
    ADD COLUMN IF NOT EXISTS route_transfer_id text,
    ADD COLUMN IF NOT EXISTS transfer_checked_at timestamptz,
    ADD COLUMN IF NOT EXISTS reconciled_at timestamptz,
    ADD COLUMN IF NOT EXISTS reconciled_by uuid REFERENCES hygrow_accounts(uid) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS hygrow_route_transfer_idx ON hygrow_market_orders(route_transfer_id)
    WHERE route_transfer_id IS NOT NULL;
  ALTER TABLE hygrow_market_payment_checkouts ADD COLUMN IF NOT EXISTS route_key_id text;
`;

export const linkedAccountPattern = /^acc_[a-zA-Z0-9]{14}$/;

function validateBody(body, fields) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !fields.includes(key))) throw new HttpError(400, 'Invalid payment settings.');
}

export function createPaymentSettings(pool, razorpay, { userId, transaction, uuid }) {
  const enabled = razorpay?.routeEnabled === true;
  const result = row => ({
    method: row?.method ?? 'cod',
    online_available: enabled,
    payout: {
      status: row?.status ?? 'none',
      account_hint: row?.account_id ? 'acc_••••' + row.account_id.slice(-4) : '',
      ...(row?.reason && { reason: row.reason }),
    },
  });

  return {
    async paymentSettings(user) {
      const { rows } = await pool.query('SELECT * FROM hygrow_payment_settings WHERE account_uid = $1', [userId(user)]);
      return result(rows[0]);
    },

    async savePaymentSettings(user, body) {
      const uid = userId(user);
      if (user.role === 'customer') {
        validateBody(body, ['method']);
        if (!['cod', 'online', 'upi', 'card', 'netbanking'].includes(body.method)) {
          throw new HttpError(400, 'Choose a supported payment method.');
        }
        const { rows } = await pool.query(`INSERT INTO hygrow_payment_settings(account_uid, method)
          VALUES ($1, $2) ON CONFLICT (account_uid) DO UPDATE SET method = excluded.method, updated_at = now()
          RETURNING *`, [uid, body.method]);
        return result(rows[0]);
      }
      validateBody(body, ['account_id']);
      const id = body.account_id;
      if (id !== null && (typeof id !== 'string' || !linkedAccountPattern.test(id))) {
        throw new HttpError(400, 'Enter the linked account ID from Razorpay Route.');
      }
      // Never reuse an approval after a change or a disconnect, even for the same last four characters.
      const { rows } = await pool.query(`INSERT INTO hygrow_payment_settings(account_uid, account_id, status)
        VALUES ($1, $2, $3) ON CONFLICT (account_uid) DO UPDATE SET
        account_id = excluded.account_id, status = excluded.status, revision = hygrow_payment_settings.revision + 1,
        updated_at = now(), reviewed_at = NULL, reviewed_by = NULL, reason = NULL
        RETURNING *`, [uid, id, id ? 'pending' : 'none']);
      return result(rows[0]);
    },

    async reviewPayout(admin, uid, body) {
      const actor = userId(admin, 'admin');
      uuid(uid, 'grower');
      validateBody(body, ['revision', 'status', 'account_id', 'reason']);
      const { revision, status, account_id: accountId } = body;
      const approve = status === 'approved';
      if ((!approve && status !== 'rejected') || !Number.isSafeInteger(revision) || revision < 1) {
        throw new HttpError(400, 'Choose a current payout request and review decision.');
      }
      const reason = text(body.reason, 'review reason', 300, approve) || null;
      if (reason && /acc_[a-zA-Z0-9]{14}/i.test(reason)) throw new HttpError(400, 'Remove account IDs from the reason.');
      if (approve && !enabled) throw new HttpError(503, 'Set up Razorpay Route before approving payouts.');
      return transaction(pool, async client => {
        const { rows: [row] } = await client.query(`SELECT s.account_id, s.status, a.email, a.email_verified_at
          FROM hygrow_payment_settings s JOIN hygrow_accounts a ON a.uid = s.account_uid
          WHERE s.account_uid = $1 AND s.revision = $2 AND a.role = 'farmer' AND a.suspended_at IS NULL
          FOR UPDATE OF s FOR SHARE OF a`, [uid, revision]);
        if (!row || (row.status !== 'pending' && (approve || row.status !== 'approved'))) {
          throw new HttpError(409, 'Payout request changed. Refresh the queue.');
        }
        if (approve) {
          if (accountId !== row.account_id || !row.email_verified_at) {
            throw new HttpError(409, 'Confirm the exact linked account and verified grower email.');
          }
          await razorpay.verifyLinkedAccount(accountId, row.email);
        }
        let updated;
        try {
          ({ rows: [updated] } = await client.query(`UPDATE hygrow_payment_settings SET
            status = $2, reviewed_by = $3, reviewed_at = now(), reason = $4,
            updated_at = now(), revision = revision + 1 WHERE account_uid = $1 RETURNING *`,
          [uid, status, actor, reason]));
        } catch (error) {
          if (error.constraint === 'hygrow_payout_approved_idx') throw new HttpError(409, 'This linked account is already assigned.');
          throw error;
        }
        await client.query('INSERT INTO hygrow_admin_activity (actor_uid, target_uid, action, reason) VALUES ($1,$2,$3,$4)',
          [actor, uid, 'payout_' + status, reason]);
        return result(updated);
      });
    },
  };
}

// Largest remainders keep the combined grower share at exactly 80% rounded once.
// Split by grower before distributing residual paise across that grower's lines.
function apportion(rows, target) {
  let remaining = target;
  for (const row of rows) {
    row.grower = Math.floor(row.gross * 4 / 5);
    remaining -= row.grower;
  }
  const sorted = [...rows].sort((a, b) => (b.gross * 4 % 5) - (a.gross * 4 % 5) || a.id.localeCompare(b.id));
  for (let i = 0; i < remaining; i++) sorted[i].grower++;
}

export function allocateShares(lines) {
  const byGrower = new Map();
  let total = 0;
  for (const line of lines) {
    const gross = line.item.price_paise * line.input.quantity;
    const id = line.item.farmer_id;
    if (!byGrower.has(id)) byGrower.set(id, { id, gross: 0, lines: [] });
    const group = byGrower.get(id);
    group.gross += gross;
    group.lines.push({ gross, id: line.item.listing_id, line });
    total += gross;
  }
  const groups = [...byGrower.values()];
  apportion(groups, Math.round(total * 4 / 5));
  for (const group of groups) {
    apportion(group.lines, group.grower);
    for (const { line, grower } of group.lines) line.growerPaise = grower;
  }
  return groups;
}

async function approvedRecipients(client, growers, lock) {
  const { rows } = await client.query(`SELECT s.account_id, s.account_uid, s.revision FROM hygrow_payment_settings s
    JOIN hygrow_accounts a ON a.uid = s.account_uid AND a.role = 'farmer' AND a.suspended_at IS NULL
    WHERE s.account_uid = ANY($1::uuid[]) AND s.status = 'approved' AND a.email_verified_at IS NOT NULL
    ORDER BY s.account_uid ${lock ? 'FOR SHARE OF s, a' : ''}`, [growers]);
  return new Map(rows.map(row => [row.account_uid, row]));
}

export async function payoutStillApproved(client, lines) {
  const recipients = await approvedRecipients(client, lines.map(line => line.item.farmer_id), false);
  return lines.length > 0 && lines.every(line =>
    line.transferId && line.payoutRevision && recipients.get(line.item.farmer_id)?.revision === line.payoutRevision);
}

export async function createSplitOrder(client, razorpay, id, amount, lines) {
  const groups = allocateShares(lines);
  const recipients = await approvedRecipients(client, groups.map(group => group.id), true);
  const transfers = groups.map(group => {
    const account = recipients.get(group.id)?.account_id;
    if (!account) throw new HttpError(409, 'A grower is not ready for online payments. Choose cash on delivery.');
    if (group.grower < 100) throw new HttpError(400, 'Online checkout requires a grower share of at least ₹1 per grower.');
    return { account, amount: group.grower, currency: 'INR' };
  });
  const gateway = await razorpay.createOrder(id, amount, transfers);
  for (const [index, group] of groups.entries()) {
    const transfer = gateway.transfers.find(row => row.recipient === transfers[index].account);
    for (const { line } of group.lines) {
      line.transferId = transfer.id;
      line.payoutRevision = recipients.get(group.id).revision;
    }
  }
  return gateway;
}

// Capture and transfers are distinct operations. Only a provider lookup can mark
// an allocation processed. Never issue a second payment when polling times out.
export async function reconcileTransfer(pool, razorpay, id) {
  const { rows: [batch] } = await pool.query(`SELECT sum(grower_paise) AS amount
    FROM hygrow_market_orders WHERE route_transfer_id = $1`, [id]);
  if (!batch?.amount) return;
  const status = await razorpay.transferStatus(id, Number(batch.amount));
  await pool.query(`UPDATE hygrow_market_orders SET transfer_checked_at = now(), payout_status = CASE
      WHEN payout_status = 'reversed' THEN 'reversed'
      WHEN payout_status = 'processed' AND $2 <> 'reversed' THEN 'processed'
      WHEN payout_status = 'failed' AND $2 = 'pending' THEN 'failed'
      ELSE $2 END WHERE route_transfer_id = $1`, [id, status]);
}
