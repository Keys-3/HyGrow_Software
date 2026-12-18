import { createHash, randomBytes } from 'node:crypto';
import { HttpError } from '../utils/errors.js';

const international = /^\+[1-9]\d{7,14}$/;
const normalize = phone => phone?.replace(/[\s()-]/g, '') ?? null;
const digest = message => createHash('sha256').update(message).digest('hex');
const prefix = 'Verify my HyGrow number: ';
const lifetime = 10 * 60_000;

export function whatsAppConfig(env) {
  const businessPhone = normalize(env.HYGROW_WHATSAPP_BUSINESS_PHONE);
  const phoneNumberId = env.HYGROW_WHATSAPP_PHONE_NUMBER_ID?.trim();
  const appSecret = env.HYGROW_WHATSAPP_APP_SECRET?.trim();
  const verifyToken = env.HYGROW_WHATSAPP_VERIFY_TOKEN?.trim();
  if (!international.test(businessPhone) || !/^\d+$/.test(phoneNumberId) ||
      !appSecret || !verifyToken || verifyToken === appSecret) return undefined;
  return { businessPhone, phoneNumberId, appSecret, verifyToken };
}

export function createWhatsAppVerification({ pool, businessPhone, now = () => new Date() }) {
  const configured = international.test(businessPhone);

  return {
    async status(account, queryable = pool) {
      const address = normalize(account.phone);
      const { rowCount } = await queryable.query(`SELECT 1 FROM hygrow_whatsapp_verifications
        WHERE account_uid = $1 AND address = $2 AND verified_at IS NOT NULL`, [account.uid, address]);
      return { configured, address, verified: rowCount === 1 };
    },

    async start(account, client, sessionHash) {
      if (!configured) throw new HttpError(503, 'WhatsApp verification is unavailable.');
      const address = normalize(account.phone);
      if (!international.test(address)) throw new HttpError(400, 'Save your phone number with its country code first.');
      if (address === businessPhone) throw new HttpError(400, 'Use a different number from the HyGrow WhatsApp number.');
      const message = prefix + randomBytes(16).toString('base64url');
      const issued = now();
      const expiresAt = new Date(issued.getTime() + lifetime);
      // The account is locked by withSignedInAccount. Never replace a successful verification.
      const result = await client.query(`INSERT INTO hygrow_whatsapp_verifications AS current
        (account_uid, address, session_hash, code_hash, created_at, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (account_uid) DO UPDATE SET address = excluded.address, session_hash = excluded.session_hash,
          code_hash = excluded.code_hash, created_at = excluded.created_at, expires_at = excluded.expires_at,
          verified_at = NULL
        WHERE current.address <> excluded.address OR (current.verified_at IS NULL
          AND current.created_at <= excluded.created_at - interval '1 minute')`,
      [account.uid, address, sessionHash, digest(message), issued, expiresAt]);
      if (!result.rowCount) {
        const current = await this.status(account, client);
        if (current.verified) return current;
        throw new HttpError(429, 'Wait a minute before generating a new code.');
      }
      return { configured, address, verified: false, challenge: { businessPhone, message, expiresAt: expiresAt.toISOString() } };
    },

    async receive({ from, text, timestamp }) {
      if (!configured || !international.test(from) || !Number.isSafeInteger(timestamp)) return;
      const message = text.trim();
      if (!message.startsWith(prefix) || !/^[\w-]{22}$/.test(message.slice(prefix.length))) return;
      const received = now();
      if (timestamp > received.getTime() + 30_000 || timestamp < received.getTime() - lifetime - 1000) return;
      // Meta timestamps are whole seconds. Only the signed webhook may consume a challenge.
      await pool.query(`UPDATE hygrow_whatsapp_verifications AS proof
        SET verified_at = $1, code_hash = NULL, expires_at = NULL, session_hash = NULL
        FROM hygrow_accounts AS account, hygrow_account_sessions AS session
        WHERE proof.code_hash = $2 AND proof.address = $3 AND proof.verified_at IS NULL
          AND proof.expires_at > $1 AND $4 >= date_trunc('second', proof.created_at) AND $4 < proof.expires_at
          AND account.uid = proof.account_uid AND account.suspended_at IS NULL
          AND regexp_replace(account.phone, '[[:space:]()-]', '', 'g') = proof.address
          AND session.token_hash = proof.session_hash AND session.account_uid = proof.account_uid
          AND session.expires_at > $1`, [received, digest(message), from, new Date(timestamp)]);
    },

    async forget(uid, client) {
      await client.query('DELETE FROM hygrow_whatsapp_verifications WHERE account_uid = $1', [uid]);
    },
  };
}
