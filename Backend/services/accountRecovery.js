import { randomBytes } from 'node:crypto';
import { HttpError } from '../utils/errors.js';
import { normalizePhone } from './accountPhone.js';
import {
  accountColumns, checkedNewPassword, checkedPassword, hashPassword, normalizeEmail, publicAccount,
  recentlyAuthenticated, requireToken, validateFields, verifyPassword,
} from './postgresAccounts.js';
import { accountEmailChange, accountEmailVerification, passwordResetEmail, passwordResetNotice } from './transactionalEmails.js';

const linkLifetime = 20 * 60_000;
const invalidLink = () => new HttpError(400, 'This link is invalid or expired. Request a new one.');

export function createAccountRecovery({ pool, sendEmail, publicOrigin, now = () => new Date() }) {
  const origin = URL.parse(publicOrigin?.trim() || 'https://hygrow-india.duckdns.org');
  const available = Boolean(sendEmail && origin?.protocol === 'https:' && !origin.username && !origin.password);

  async function forAccount(uid, work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [account] } = await client.query(
        `SELECT ${accountColumns} FROM hygrow_accounts WHERE uid = $1 FOR UPDATE`, [uid]);
      const result = await work(client, account);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function signedIn(queryable, tokenHash) {
    const { rows: [session] } = await queryable.query(
      `SELECT account.uid, account.email, account.password_hash, account.google_subject,
        session.created_at AS session_created_at, session.reauthenticated_at
        FROM hygrow_accounts AS account JOIN hygrow_account_sessions AS session ON session.account_uid = account.uid
        WHERE session.token_hash = $1 AND session.expires_at > $2`, [tokenHash, now()]);
    if (!session) throw new HttpError(401, 'Sign in to continue.');
    return session;
  }

  async function reauthenticated(token, currentPassword, work) {
    const tokenHash = requireToken(token);
    const session = await signedIn(pool, tokenHash);
    if (session.password_hash) {
      if (!await verifyPassword(checkedPassword(currentPassword), session.password_hash)) {
        throw new HttpError(403, 'Your current password is incorrect.');
      }
    } else if (!session.google_subject || !recentlyAuthenticated(session, now())) {
      throw new HttpError(403, 'Verify your linked Google account to continue.');
    }
    return forAccount(session.uid, async (client, account) => {
      const current = await signedIn(client, tokenHash);
      if (!account || current.uid !== session.uid || current.email !== session.email ||
        current.password_hash !== session.password_hash || current.google_subject !== session.google_subject ||
        (!current.password_hash && !recentlyAuthenticated(current, now()))) {
        throw new HttpError(409, 'Your sign-in details changed. Try again.');
      }
      return work(client, account);
    });
  }

  async function issueLink(client, account, purpose, newEmail = null) {
    const token = randomBytes(32).toString('base64url');
    await client.query(`INSERT INTO hygrow_account_email_links
      (token_hash, account_uid, purpose, current_email, new_email, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (account_uid, purpose) DO UPDATE SET token_hash = EXCLUDED.token_hash,
        current_email = EXCLUDED.current_email, new_email = EXCLUDED.new_email,
        expires_at = EXCLUDED.expires_at, approved_at = NULL`,
    [requireToken(token), account.uid, purpose, account.email, newEmail, new Date(now().getTime() + linkLifetime)]);
    const url = new URL('/recover-account', origin);
    url.searchParams.set('mode', purpose.startsWith('email-') ? 'email-change' : purpose);
    // Fragments stay in the browser and are never sent to the reverse proxy.
    url.hash = token;
    return url.href;
  }

  function deliver(address, message) {
    return sendEmail(address, message.subject, message.text, message.html);
  }

  function requireMailer() {
    if (!available) throw new HttpError(503, 'Account email is temporarily unavailable.');
  }

  return {
    available,

    async requestReset(input) {
      if (!available) return;
      let email;
      try { email = normalizeEmail(input?.email); } catch { return; }
      const { rows: [match] } = await pool.query(
        'SELECT uid FROM hygrow_accounts WHERE email = $1 AND email_verified_at IS NOT NULL AND password_hash IS NOT NULL', [email]);
      if (!match) return;
      const url = await forAccount(match.uid, (client, account) =>
        account?.email === email && account.email_verified_at && account.password_hash
          ? issueLink(client, account, 'reset') : null);
      if (url) await deliver(email, passwordResetEmail(url));
    },

    async requestVerification(token) {
      requireMailer();
      const tokenHash = requireToken(token);
      const session = await signedIn(pool, tokenHash);
      const result = await forAccount(session.uid, async (client, account) => {
        const current = await signedIn(client, tokenHash);
        if (!account || current.uid !== account.uid) throw new HttpError(401, 'Sign in to continue.');
        if (account.email_verified_at) return { verified: true };
        return { email: account.email, url: await issueLink(client, account, 'verify') };
      });
      if (result.url) await deliver(result.email, accountEmailVerification(result.url));
      return { verified: Boolean(result.verified) };
    },

    async requestEmailChange(token, body) {
      requireMailer();
      validateFields(body, ['email', 'currentPassword']);
      const newEmail = normalizeEmail(body.email);
      const change = await reauthenticated(token, body.currentPassword, async (client, account) => {
        if (account.email === newEmail) throw new HttpError(400, 'Enter a different email address.');
        const { rows } = await client.query('SELECT 1 FROM hygrow_accounts WHERE email = $1', [newEmail]);
        if (rows.length) throw new HttpError(409, 'This email already belongs to a HyGrow account.');
        return {
          currentEmail: account.email,
          currentUrl: await issueLink(client, account, 'email-current', newEmail),
          newUrl: await issueLink(client, account, 'email-new', newEmail),
        };
      });
      await Promise.all([
        deliver(change.currentEmail, accountEmailChange(change.currentUrl, true, newEmail)),
        deliver(newEmail, accountEmailChange(change.newUrl, false, newEmail)),
      ]);
    },

    async changePhone(token, body) {
      validateFields(body, ['phoneRegion', 'phoneNumber', 'currentPassword']);
      const phone = normalizePhone(body.phoneRegion, body.phoneNumber);
      return reauthenticated(token, body.currentPassword, async (client, account) => {
        const { rows: [updated] } = await client.query(`UPDATE hygrow_accounts SET
          phone = $2, phone_region = $3, phone_country_code = $4, phone_national_number = $5
          WHERE uid = $1 RETURNING ${accountColumns}`,
        [account.uid, phone.international, phone.region, phone.countryCode, phone.nationalNumber]);
        return publicAccount(updated);
      });
    },

    async confirm(body) {
      validateFields(body, ['token', 'password']);
      if (typeof body.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.token)) throw invalidLink();
      const tokenHash = requireToken(body.token);
      const linkQuery = 'SELECT * FROM hygrow_account_email_links WHERE token_hash = $1 AND expires_at > $2';
      const { rows: [preview] } = await pool.query(linkQuery, [tokenHash, now()]);
      if (!preview) throw invalidLink();
      const passwordHash = preview.purpose === 'reset' ? await hashPassword(checkedNewPassword(body.password)) : null;
      const result = await forAccount(preview.account_uid, async (client, account) => {
        const { rows: [link] } = await client.query(linkQuery, [tokenHash, now()]);
        if (!link || !account || account.email !== link.current_email) throw invalidLink();
        if (link.purpose === 'reset') {
          if (!account.email_verified_at || !account.password_hash) throw invalidLink();
          await client.query('UPDATE hygrow_accounts SET password_hash = $2 WHERE uid = $1', [account.uid, passwordHash]);
          await client.query('DELETE FROM hygrow_account_sessions WHERE account_uid = $1', [account.uid]);
          await client.query('DELETE FROM hygrow_account_email_links WHERE account_uid = $1', [account.uid]);
          return { status: 'password-reset', notify: account.email };
        }
        if (link.purpose === 'verify') {
          await client.query('UPDATE hygrow_accounts SET email_verified_at = COALESCE(email_verified_at, $2) WHERE uid = $1', [account.uid, now()]);
          await client.query('DELETE FROM hygrow_account_email_links WHERE token_hash = $1', [tokenHash]);
          return { status: 'email-verified' };
        }
        await client.query('UPDATE hygrow_account_email_links SET approved_at = COALESCE(approved_at, $2) WHERE token_hash = $1', [tokenHash, now()]);
        const { rows: approvals } = await client.query(`SELECT purpose FROM hygrow_account_email_links
          WHERE account_uid = $1 AND current_email = $2 AND new_email = $3 AND expires_at > $4 AND approved_at IS NOT NULL
            AND purpose IN ('email-current', 'email-new')`, [account.uid, account.email, link.new_email, now()]);
        if (approvals.length !== 2) return { status: 'email-pending' };
        try {
          await client.query('UPDATE hygrow_accounts SET email = $2, email_verified_at = $3 WHERE uid = $1', [account.uid, link.new_email, now()]);
        } catch (error) {
          if (error.code === '23505') throw new HttpError(409, 'This email already belongs to a HyGrow account.');
          throw error;
        }
        await client.query('DELETE FROM hygrow_account_sessions WHERE account_uid = $1', [account.uid]);
        await client.query('DELETE FROM hygrow_account_email_links WHERE account_uid = $1', [account.uid]);
        return { status: 'email-changed' };
      });
      if (result.notify && available) {
        void Promise.resolve().then(() => deliver(result.notify, passwordResetNotice()))
          .catch(() => console.warn('Could not deliver HyGrow’s password reset notice.'));
      }
      return { status: result.status };
    },
  };
}
