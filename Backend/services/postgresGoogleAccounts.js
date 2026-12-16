import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { HttpError } from '../utils/errors.js';
import { accountColumns, accountSessionResult, checkedNewPassword, createAccountSession, normalizeEmail, publicAccount, requireToken } from './postgresAccounts.js';

const clientIdPattern = /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/;
const noncePattern = /^[A-Za-z0-9_-]{43}$/;
const jwtPattern = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const subjectPattern = /^[A-Za-z0-9_-]{1,255}$/;
const proofKeyChallengePattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const proofKeyVerifierPattern = /^[A-Za-z0-9._~-]{43,128}$/;
const nonceTtlSeconds = 300;
const mobileCodeTtlSeconds = 180;
const nonceKey = nonce => 'hygrow:google:nonce:' + nonce;
const mobileKey = (code, challenge, purpose) => 'hygrow:google:mobile:' +
  createHash('sha256').update(purpose ? `${purpose}\n${code}\n${challenge}` : `${code}\n${challenge}`).digest('hex');

function credentials(body, registerAllowed) {
  const allowed = registerAllowed ? ['credential', 'nonce', 'role'] : ['credential', 'nonce'];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key)) ||
      typeof body.nonce !== 'string' || !noncePattern.test(body.nonce) || typeof body.credential !== 'string' ||
      body.credential.length > 8192 || !jwtPattern.test(body.credential)) {
    throw new HttpError(400, 'Invalid Google sign-in request.');
  }
  if (Object.hasOwn(body, 'role') && !['farmer', 'customer'].includes(body.role)) {
    throw new HttpError(400, 'Choose Farmer or Customer.');
  }
  return body;
}

function accountName(name, email) {
  return (typeof name === 'string' ? name.replace(/[\u0000-\u001F\u007F]/gu, '').trim().slice(0, 100) : '')
    || email.split('@')[0].slice(0, 100);
}

export function createPostgresGoogleAccounts({ pool, getRedis, accounts, clientId, verifier = new OAuth2Client(), now = () => new Date(), onRegistered }) {
  if (typeof clientId !== 'string' || !clientIdPattern.test(clientId)) throw new Error('Configure a valid Google web client ID.');

  async function useRedis(action) {
    try { return await action(await getRedis()); }
    catch { throw new HttpError(503, 'Google sign-in is temporarily unavailable.'); }
  }

  async function verify(body) {
    let payload, email;
    try {
      const ticket = await verifier.verifyIdToken({ idToken: body.credential, audience: clientId });
      payload = ticket.getPayload();
      if (!payload || payload.email_verified !== true || payload.nonce !== body.nonce ||
          typeof payload.sub !== 'string' || !subjectPattern.test(payload.sub)) throw new Error('Invalid Google identity.');
      email = normalizeEmail(payload.email);
    } catch {
      throw new HttpError(401, 'Google could not verify this sign-in. Try again.');
    }
    const used = await useRedis(redis => redis.getDel(nonceKey(body.nonce)));
    if (used !== 'pending') throw new HttpError(401, 'Your Google sign-in expired. Start again.');
    const mailboxVerified = email.endsWith('@gmail.com') || (typeof payload.hd === 'string' && payload.hd.length > 0);
    return { subject: payload.sub, email, name: accountName(payload.name, email), mailboxVerified };
  }

  async function consumeMobileProof(input, purpose) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 2 ||
        typeof input.code !== 'string' || input.code.length !== 43 || !noncePattern.test(input.code) ||
        typeof input.verifier !== 'string' || !proofKeyVerifierPattern.test(input.verifier)) {
      throw new HttpError(400, 'Invalid mobile Google verification request.');
    }
    const challenge = createHash('sha256').update(input.verifier).digest('base64url');
    // The intended action and correct verifier address the only key that can consume this handoff.
    const stored = await useRedis(redis => redis.getDel(mobileKey(input.code, challenge, purpose)));
    if (stored === null) throw new HttpError(401, 'This mobile Google verification is invalid or expired. Start again.');
    return JSON.parse(stored);
  }

  async function existingSession(identity) {
    const session = createAccountSession(now);
    const { rows } = await pool.query({
      name: 'hygrow-google-login-session',
      text: `WITH account AS (
          UPDATE hygrow_accounts SET email_verified_at = CASE
            WHEN email = $5 AND $6 THEN COALESCE(email_verified_at, $3) ELSE email_verified_at END
          WHERE google_subject = $1 AND suspended_at IS NULL RETURNING ${accountColumns}
        ), session AS (
          INSERT INTO hygrow_account_sessions (token_hash, account_uid, created_at, expires_at)
          SELECT $2, uid, $3, $4 FROM account RETURNING account_uid
        ) SELECT ${accountColumns} FROM account JOIN session ON account.uid = session.account_uid`,
      values: [identity.subject, session.tokenHash, session.createdAt, session.expiresAt, identity.email, identity.mailboxVerified],
    });
    return rows[0] ? accountSessionResult(rows[0], session) : null;
  }

  async function signInIdentity(identity, role) {
    const existing = await existingSession(identity);
    if (existing) return existing;
    const emailAccount = await pool.query({
      name: 'hygrow-google-email-exists',
      text: 'SELECT suspended_at FROM hygrow_accounts WHERE email = $1 OR google_subject = $2',
      values: [identity.email, identity.subject],
    });
    if (emailAccount.rows.some(row => row.suspended_at)) throw new HttpError(403, 'Account access is suspended. Contact support.');
    if (emailAccount.rows.length) throw new HttpError(409, 'Google is not linked to this email. Sign in with your current method and link Google in Settings.');
    if (!role) throw new HttpError(404, 'No account is linked to this Google account. Create an account first.');

    const session = createAccountSession(now);
    const { rows } = await pool.query({
      name: 'hygrow-google-register-session',
      text: `WITH account AS (
        INSERT INTO hygrow_accounts (uid, email, name, role, google_subject, created_at, email_verified_at)
        VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $9 THEN $6::timestamptz END) ON CONFLICT DO NOTHING RETURNING ${accountColumns}
      ), session AS (
        INSERT INTO hygrow_account_sessions (token_hash, account_uid, created_at, expires_at)
        SELECT $7, uid, $6, $8 FROM account RETURNING account_uid
      ) SELECT ${accountColumns} FROM account JOIN session ON account.uid = session.account_uid`,
      values: [randomUUID(), identity.email, identity.name, role, identity.subject,
        session.createdAt, session.tokenHash, session.expiresAt, identity.mailboxVerified],
    });
    if (rows[0]) {
      onRegistered?.({ email: identity.email, name: identity.name, role });
      return accountSessionResult(rows[0], session);
    }
    const concurrent = await existingSession(identity);
    if (concurrent) return concurrent;
    throw new HttpError(409, 'An account already exists for this email. Sign in with your current method.');
  }

  return {
    async challenge() {
      const nonce = randomBytes(32).toString('base64url');
      const result = await useRedis(redis => redis.set(nonceKey(nonce), 'pending', {
        expiration: { type: 'EX', value: nonceTtlSeconds }, condition: 'NX',
      }));
      if (result !== 'OK') throw new HttpError(503, 'Google sign-in is temporarily unavailable.');
      return { clientId, nonce };
    },

    async signIn(input) {
      const body = credentials(input, true);
      return signInIdentity(await verify(body), body.role);
    },

    async authorizeMobile(input) {
      const { challenge, purpose, ...fields } = input ?? {};
      if (typeof challenge !== 'string' || challenge.length !== 43 || !proofKeyChallengePattern.test(challenge) ||
          (purpose !== undefined && purpose !== 'password' && purpose !== 'account')) {
        throw new HttpError(400, 'Invalid mobile Google sign-in request.');
      }
      const body = credentials(fields, purpose === undefined);
      const identity = await verify(body);
      const code = randomBytes(32).toString('base64url');
      const payload = JSON.stringify({ identity, role: body.role });
      const result = await useRedis(redis => redis.set(mobileKey(code, challenge, purpose), payload, {
        expiration: { type: 'EX', value: mobileCodeTtlSeconds }, condition: 'NX',
      }));
      if (result !== 'OK') throw new HttpError(503, 'Google sign-in is temporarily unavailable.');
      return { code };
    },

    async redeemMobile(input) {
      const { identity, role } = await consumeMobileProof(input);
      return signInIdentity(identity, role);
    },

    async link(token, input) {
      const body = credentials(input, false);
      const account = await accounts.verifyToken(token);
      const identity = await verify(body);
      if (identity.email !== account.email) throw new HttpError(409, 'Choose the Google account with your HyGrow email.');
      let rows;
      try {
        ({ rows } = await pool.query({
          name: 'hygrow-google-link',
          text: `UPDATE hygrow_accounts SET google_subject = $3,
            email_verified_at = CASE WHEN $6 THEN COALESCE(email_verified_at, $5) ELSE email_verified_at END
            WHERE uid = $1 AND email = $2
            AND (google_subject IS NULL OR google_subject = $3)
            AND EXISTS (SELECT 1 FROM hygrow_account_sessions WHERE account_uid = $1 AND token_hash = $4 AND expires_at > $5)
            RETURNING ${accountColumns}`,
          values: [account.uid, identity.email, identity.subject, requireToken(token), now(), identity.mailboxVerified],
        }));
      } catch (error) {
        if (error.code === '23505') throw new HttpError(409, 'This Google account is already linked.');
        throw error;
      }
      if (!rows[0]) throw new HttpError(409, 'Google could not be linked. Verify your sign-in and any existing Google link.');
      return publicAccount(rows[0]);
    },

    async unlink(token) {
      const account = await accounts.verifyToken(token);
      if (!account.hasPassword) throw new HttpError(409, 'Set a password before unlinking Google.');
      const { rows } = await pool.query({
        name: 'hygrow-google-unlink',
        text: `UPDATE hygrow_accounts SET google_subject = NULL WHERE uid = $1 AND password_hash IS NOT NULL
          AND EXISTS (SELECT 1 FROM hygrow_account_sessions WHERE account_uid = $1 AND token_hash = $2 AND expires_at > $3)
          RETURNING ${accountColumns}`,
        values: [account.uid, requireToken(token), now()],
      });
      if (!rows[0]) throw new HttpError(409, 'Google could not be unlinked. Verify your sign-in and password.');
      return publicAccount(rows[0]);
    },

    async setPassword(token, input) {
      await accounts.verifyToken(token);
      const { password, ...proof } = input ?? {};
      checkedNewPassword(password);
      const { subject } = Object.hasOwn(proof, 'code') || Object.hasOwn(proof, 'verifier')
        ? (await consumeMobileProof(proof, 'password')).identity
        : await verify(credentials(proof, false));
      return accounts.changePassword(token, { password }, subject);
    },

    async reauthenticate(token, proof) {
      await accounts.verifyToken(token);
      const identity = proof && Object.hasOwn(proof, 'code')
        ? (await consumeMobileProof(proof, 'account')).identity
        : await verify(credentials(proof, false));
      await accounts.reauthenticateGoogle(token, identity.subject);
    },
  };
}
