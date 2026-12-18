import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from '../utils/errors.js';
import { text } from '../utils/validation.js';
import { normalizePhone } from './accountPhone.js';

const derive = promisify(scrypt);
const scryptParameters = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export const accountColumns = 'uid, email, email_verified_at, name, phone, phone_region, phone_country_code, phone_national_number, role, created_at, preferences, password_hash, google_subject, profile_details, delivery_addresses, address_revision';
const detailLimits = { address: 500, city: 100, state: 100, pincode: 20, farm_name: 100, farm_location: 200 };
const sensorFlags = new Set(['temperature', 'humidity', 'ph', 'tds', 'waterLevel', 'lightIntensity', 'vpd', 'waterTemp']);
const roles = ['farmer', 'customer', 'admin'];
const sessionTokenPattern = /^[A-Za-z0-9_-]{43}$/;
const passwordPattern = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{128})$/;
const dummyPasswordHash = `scrypt-v1$${randomBytes(16).toString('hex')}$${randomBytes(64).toString('hex')}`;
const sessionLifetime = 30 * 24 * 60 * 60 * 1000;

export const postgresAccountsSchema = `
  CREATE TABLE IF NOT EXISTS hygrow_accounts (
    uid uuid PRIMARY KEY,
    email varchar(254) UNIQUE NOT NULL,
    name varchar(100) NOT NULL CHECK (length(name) > 0),
    phone varchar(30),
    role text NOT NULL CONSTRAINT hygrow_accounts_supported_role CHECK (role IN ('farmer', 'customer', 'admin')),
    password_hash text,
    google_subject varchar(255),
    preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL
  );
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}'::jsonb;
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS delivery_addresses jsonb NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS address_revision integer NOT NULL DEFAULT 0;
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS suspended_at timestamptz;
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS access_revision integer NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS hygrow_admin_activity (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_uid uuid NOT NULL,
    target_uid uuid NOT NULL,
    action text NOT NULL,
    reason text,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS hygrow_admin_activity_target ON hygrow_admin_activity (target_uid, id DESC);
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS profile_details jsonb NOT NULL DEFAULT '{}'::jsonb;
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS google_subject varchar(255);
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS phone_region varchar(2);
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS phone_country_code varchar(4);
  ALTER TABLE hygrow_accounts ADD COLUMN IF NOT EXISTS phone_national_number varchar(15);
  ALTER TABLE hygrow_accounts ALTER COLUMN password_hash DROP NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS hygrow_accounts_google_subject_uidx ON hygrow_accounts (google_subject)
    WHERE google_subject IS NOT NULL;
  DO $migration$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
      WHERE conname = 'hygrow_accounts_supported_role' AND conrelid = 'hygrow_accounts'::regclass) THEN
      ALTER TABLE hygrow_accounts ADD CONSTRAINT hygrow_accounts_supported_role
        CHECK (role IN ('farmer', 'customer', 'admin'));
    END IF;
    ALTER TABLE hygrow_accounts DROP CONSTRAINT IF EXISTS hygrow_accounts_role_check;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
      WHERE conname = 'hygrow_accounts_has_credential' AND conrelid = 'hygrow_accounts'::regclass) THEN
      ALTER TABLE hygrow_accounts ADD CONSTRAINT hygrow_accounts_has_credential
        CHECK (password_hash IS NOT NULL OR google_subject IS NOT NULL);
    END IF;
  END
  $migration$;
  CREATE TABLE IF NOT EXISTS hygrow_account_sessions (
    token_hash varchar(64) PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    account_uid uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at)
  );
  CREATE INDEX IF NOT EXISTS hygrow_account_sessions_account_uid ON hygrow_account_sessions (account_uid);
  CREATE INDEX IF NOT EXISTS hygrow_account_sessions_expires_at ON hygrow_account_sessions (expires_at);
  ALTER TABLE hygrow_account_sessions ADD COLUMN IF NOT EXISTS reauthenticated_at timestamptz;
  CREATE TABLE IF NOT EXISTS hygrow_whatsapp_verifications (
    account_uid uuid PRIMARY KEY REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    address text NOT NULL,
    session_hash varchar(64) REFERENCES hygrow_account_sessions(token_hash) ON DELETE CASCADE,
    code_hash text UNIQUE,
    created_at timestamptz NOT NULL,
    expires_at timestamptz,
    verified_at timestamptz,
    CHECK ((verified_at IS NULL AND session_hash IS NOT NULL AND code_hash IS NOT NULL AND expires_at IS NOT NULL)
        OR (verified_at IS NOT NULL AND session_hash IS NULL AND code_hash IS NULL AND expires_at IS NULL))
  );
  CREATE TABLE IF NOT EXISTS hygrow_account_email_links (
    token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    account_uid uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    purpose text NOT NULL CHECK (purpose IN ('reset', 'verify', 'email-current', 'email-new')),
    current_email varchar(254) NOT NULL,
    new_email varchar(254),
    expires_at timestamptz NOT NULL,
    approved_at timestamptz,
    UNIQUE (account_uid, purpose)
  );
  CREATE INDEX IF NOT EXISTS hygrow_account_email_links_expiry_idx ON hygrow_account_email_links (expires_at);
  CREATE TABLE IF NOT EXISTS hygrow_password_reset_codes (
    account_uid uuid PRIMARY KEY REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    session_hash varchar(64) NOT NULL REFERENCES hygrow_account_sessions(token_hash) ON DELETE CASCADE,
    channel text NOT NULL CHECK (channel IN ('email', 'phone')),
    destination text NOT NULL,
    salt text NOT NULL,
    code_hash text NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL
  );
`;

export function recentlyAuthenticated(account, now) {
  return Math.max(account.session_created_at?.getTime() ?? 0, account.reauthenticated_at?.getTime() ?? 0)
    > now.getTime() - 5 * 60_000;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64, scryptParameters);
  return `scrypt-v1$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, encoded) {
  const match = passwordPattern.exec(encoded);
  if (!match) return false;
  const key = await derive(password, Buffer.from(match[1], 'hex'), 64, scryptParameters);
  return timingSafeEqual(key, Buffer.from(match[2], 'hex'));
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function publicAccount(row) {
  return { uid: row.uid, email: row.email, name: row.name, phone: row.phone, role: row.role, createdAt: row.created_at.toISOString(),
    hasPassword: row.password_hash != null, googleLinked: row.google_subject != null, emailVerified: row.email_verified_at != null,
    ...(row.phone_region && { phoneRegion: row.phone_region, phoneCountryCode: row.phone_country_code, phoneNationalNumber: row.phone_national_number }),
    ...(Object.keys(row.profile_details ?? {}).length > 0 && { profileDetails: row.profile_details }),
    ...(row.role === 'customer' && row.address_revision > 0 && {
      deliveryAddresses: row.delivery_addresses, addressBookRevision: row.address_revision,
    }),
    ...(row.preferences && { preferences: row.preferences }) };
}

export function validateFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key))) {
    throw new HttpError(400, 'Unexpected account fields.');
  }
}

export function checkedText(value, field, maxLength, optional = false) {
  const result = text(value, field, maxLength, optional);
  if (/[\u0000-\u001F\u007F]/u.test(result)) throw new HttpError(400, `Invalid ${field}.`);
  return result;
}

export function checkedProfileDetails(details) {
  if (details === undefined) return {};
  validateFields(details, Object.keys(detailLimits));
  return Object.fromEntries(Object.entries(details).map(([field, value]) => [
    field, checkedText(typeof value === 'string' ? value.trim() : value, field.replace('_', ' '), detailLimits[field], true) || null,
  ]));
}

export function checkedAddresses(input) {
  if (!Array.isArray(input) || input.length > 10) throw new HttpError(400, 'Save up to 10 delivery addresses.');
  return input.map(item => {
    validateFields(item, ['label', 'recipient', 'phone', 'address', 'city', 'state', 'pincode']);
    const phone = checkedText(item.phone, 'delivery phone', 30, true);
    if (phone && (!/^[+() 0-9-]+$/.test(phone) || phone.replace(/\D/g, '').length < 7)) {
      throw new HttpError(400, 'Enter a valid delivery phone number.');
    }
    const recipient = checkedText(item.recipient, 'recipient', 100);
    const address = checkedText(item.address, 'street address', 500);
    if ([recipient, phone, address].filter(Boolean).join(', ').length > 500) {
      throw new HttpError(400, 'Shorten the address and contact details to 500 characters.');
    }
    return { label: checkedText(item.label, 'address label', 40), recipient, phone, address,
      city: checkedText(item.city, 'city', 100), state: checkedText(item.state, 'state', 100),
      pincode: checkedText(item.pincode, 'postal code', 20) };
  });
}

export function normalizeEmail(value) {
  const email = checkedText(value, 'email', 254).toLowerCase();
  if (email.length > 254 || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/u.test(email)) throw new HttpError(400, 'Invalid email.');
  return email;
}

function isValidRegistrationEmail(address) {
  const [local, domain, extra] = address.split('@');
  return address.length <= 254 && extra === undefined && local.length <= 64 &&
    /^[^\s<>@(),:;\\"\[\]]+$/u.test(local) && !local.startsWith('.') && !local.endsWith('.') && !local.includes('..') &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/iu.test(domain ?? '');
}

export function checkedPreferences(body) {
  validateFields(body, ['isDarkMode', 'sensors']);
  const theme = Object.hasOwn(body, 'isDarkMode') ? body.isDarkMode : null;
  if (Object.hasOwn(body, 'isDarkMode') && typeof theme !== 'boolean') throw new HttpError(400, 'Invalid appearance preference.');
  const flags = body.sensors ?? {};
  validateFields(flags, [...sensorFlags]);
  if (Object.values(flags).some(value => typeof value !== 'boolean')) throw new HttpError(400, 'Invalid sensor visibility preference.');
  return { theme, flags };
}

export function checkedPassword(password, minimum = 1) {
  if (typeof password !== 'string' || password.length < minimum || password.length > 128) {
    throw new HttpError(400, minimum > 1 ? `Use a password between ${minimum} and 128 characters.` : 'Invalid password.');
  }
  return password;
}

export function checkedNewPassword(password) {
  return checkedPassword(password, 8);
}

export function requireToken(token) {
  if (typeof token !== 'string' || !sessionTokenPattern.test(token)) throw new HttpError(401, 'Sign in to continue.');
  return hashToken(token);
}

export function createAccountSession(now = () => new Date(), sessionLifetimeMs = sessionLifetime) {
  const token = randomBytes(32).toString('base64url');
  const createdAt = now();
  return { token, tokenHash: hashToken(token), createdAt, expiresAt: new Date(createdAt.getTime() + sessionLifetimeMs) };
}

export function accountSessionResult(account, session) {
  return { user: publicAccount(account), token: session.token, expiresAt: session.expiresAt.toISOString() };
}

export function createPostgresAccounts(pool, { now = () => new Date(), sessionLifetimeMs = sessionLifetime, onRegistered, adminSignupPasskey } = {}) {
  const newSession = () => createAccountSession(now, sessionLifetimeMs);

  function signedInAccount(row) {
    if (!row) throw new HttpError(401, 'Sign in to continue.');
    return publicAccount(row);
  }

  return {
    async changePassword(token, body, googleSubject) {
      const tokenHash = requireToken(token);
      validateFields(body, googleSubject ? ['password'] : ['currentPassword', 'password']);
      const password = checkedNewPassword(body.password);
      const { rows: [account] } = await pool.query({
        text: `SELECT uid, password_hash, google_subject FROM hygrow_accounts WHERE uid = (
          SELECT account_uid FROM hygrow_account_sessions WHERE token_hash = $1 AND expires_at > $2
        )`,
        values: [tokenHash, now()],
      });
      if (!account) throw new HttpError(401, 'Sign in to continue.');
      if (googleSubject) {
        if (account.google_subject !== googleSubject) throw new HttpError(403, 'Choose the Google account linked to this HyGrow account.');
        if (account.password_hash) throw new HttpError(409, 'A password is already set. Enter your current password to change it.');
      } else {
        if (!account.password_hash) throw new HttpError(409, 'Verify your Google sign-in to set a password.');
        if (!await verifyPassword(checkedPassword(body.currentPassword), account.password_hash)) {
          throw new HttpError(403, 'Your current password is incorrect.');
        }
      }
      const replacementHash = await hashPassword(password);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: [updated] } = await client.query({
          text: `UPDATE hygrow_accounts SET password_hash = $4 WHERE uid = $1
            AND password_hash IS NOT DISTINCT FROM $5::text
            AND ($6::text IS NULL OR google_subject = $6)
            AND EXISTS (SELECT 1 FROM hygrow_account_sessions WHERE account_uid = $1 AND token_hash = $2 AND expires_at > $3)
            RETURNING ${accountColumns}`,
          values: [account.uid, tokenHash, now(), replacementHash, account.password_hash, googleSubject ?? null],
        });
        if (!updated) throw new HttpError(409, 'Your sign-in details changed. Try again.');
        await client.query("DELETE FROM hygrow_account_email_links WHERE account_uid = $1 AND purpose <> 'verify'", [account.uid]);
        await client.query('DELETE FROM hygrow_account_sessions WHERE account_uid = $1 AND token_hash <> $2', [account.uid, tokenHash]);
        await client.query('COMMIT');
        return publicAccount(updated);
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },

    async register(body) {
      validateFields(body, ['name', 'email', 'phone', 'phoneRegion', 'phoneNumber', 'role', 'password', 'profileDetails', 'adminPasskey']);
      const email = normalizeEmail(typeof body.email === 'string' ? body.email.trim() : body.email);
      if (!isValidRegistrationEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
      const name = checkedText(body.name, 'name', 100);
      const splitPhone = Object.hasOwn(body, 'phoneRegion') || Object.hasOwn(body, 'phoneNumber')
        ? normalizePhone(body.phoneRegion, body.phoneNumber) : null;
      const phone = splitPhone ? splitPhone.international : checkedText(body.phone, 'phone', 30, true) || null;
      const details = checkedProfileDetails(body.profileDetails);
      const { role } = body;
      if (!roles.includes(role)) throw new HttpError(400, 'Choose Farmer, Customer, or Admin.');
      if (role === 'admin') {
        if (!adminSignupPasskey) throw new HttpError(403, 'Admin registration is disabled.');
        if (typeof body.adminPasskey !== 'string' || body.adminPasskey.length > 128 ||
          !timingSafeEqual(Buffer.from(hashToken(body.adminPasskey), 'hex'), Buffer.from(hashToken(adminSignupPasskey), 'hex'))) {
          throw new HttpError(403, 'Invalid admin passkey.');
        }
      } else if (Object.hasOwn(body, 'adminPasskey')) {
        throw new HttpError(400, 'An admin passkey is only used for admin registration.');
      }
      const password = checkedNewPassword(body.password);
      if (Array.from(password).length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
        throw new HttpError(400, 'Use at least 8 characters with an uppercase letter, a lowercase letter and a number.');
      }
      const passwordHash = await hashPassword(password);
      const session = newSession();
      const result = await pool.query({
        name: 'hygrow-account-register',
        text: `WITH account AS (
          INSERT INTO hygrow_accounts (uid, email, name, phone, role, password_hash, created_at, profile_details,
            phone_region, phone_country_code, phone_national_number)
          VALUES ($1, $2, $3, $4, $5, $6, $7, jsonb_strip_nulls($10::jsonb), $11, $12, $13) ON CONFLICT (email) DO NOTHING
          RETURNING ${accountColumns}
        ), session AS (
          INSERT INTO hygrow_account_sessions (token_hash, account_uid, created_at, expires_at)
          SELECT $8, uid, created_at, $9 FROM account
          RETURNING account_uid
        )
        SELECT ${accountColumns} FROM account JOIN session ON account.uid = session.account_uid`,
        values: [randomUUID(), email, name, phone, role, passwordHash, session.createdAt, session.tokenHash, session.expiresAt, JSON.stringify(details),
          splitPhone?.region ?? null, splitPhone?.countryCode ?? null, splitPhone?.nationalNumber ?? null],
      });
      if (!result.rows[0]) throw new HttpError(409, 'An account already exists for this email. Sign in to continue.');
      onRegistered?.({ email, name, role });
      return accountSessionResult(result.rows[0], session);
    },

    async login(body) {
      validateFields(body, ['email', 'password']);
      const email = normalizeEmail(body.email);
      const password = checkedPassword(body.password);
      const result = await pool.query({
        name: 'hygrow-account-login-lookup', text: 'SELECT uid, password_hash FROM hygrow_accounts WHERE email = $1', values: [email],
      });
      const account = result.rows[0];
      const verified = await verifyPassword(password, account?.password_hash ?? dummyPasswordHash);
      if (!verified || !account) throw new HttpError(401, 'Email or password is incorrect.');
      const session = newSession();
      const issued = await pool.query({
        name: 'hygrow-account-login-session',
        text: `WITH account AS (
          SELECT ${accountColumns} FROM hygrow_accounts WHERE uid = $1 AND password_hash = $2 AND email = $6
            AND suspended_at IS NULL FOR UPDATE
        ), session AS (
          INSERT INTO hygrow_account_sessions (token_hash, account_uid, created_at, expires_at)
          SELECT $3, uid, $4, $5 FROM account
          RETURNING account_uid
        )
        SELECT ${accountColumns} FROM account JOIN session ON account.uid = session.account_uid`,
        values: [account.uid, account.password_hash, session.tokenHash, session.createdAt, session.expiresAt, email],
      });
      if (!issued.rows[0]) throw new HttpError(401, 'Email or password is incorrect.');
      return accountSessionResult(issued.rows[0], session);
    },

    async verifyToken(token) {
      const result = await pool.query({
        name: 'hygrow-account-verify',
        text: `SELECT ${accountColumns} FROM hygrow_accounts WHERE suspended_at IS NULL AND uid = (
          SELECT account_uid FROM hygrow_account_sessions WHERE token_hash = $1 AND expires_at > $2
        )`,
        values: [requireToken(token), now()],
      });
      return signedInAccount(result.rows[0]);
    },

    async reauthenticateGoogle(token, subject) {
      const { rows: [account] } = await pool.query({
        text: `UPDATE hygrow_account_sessions AS session SET reauthenticated_at = $3
          FROM hygrow_accounts AS account WHERE account.uid = session.account_uid
            AND account.google_subject = $2 AND session.token_hash = $1 AND session.expires_at > $3
          RETURNING account.uid`,
        values: [requireToken(token), subject, now()],
      });
      if (!account) throw new HttpError(403, 'Choose the Google account linked to this HyGrow account.');
    },

    async update(token, body) {
      const tokenHash = requireToken(token);
      validateFields(body, ['name', 'phone', 'profileDetails']);
      const hasName = Object.hasOwn(body, 'name');
      const hasPhone = Object.hasOwn(body, 'phone');
      const details = checkedProfileDetails(body.profileDetails);
      if (!hasName && !hasPhone && !Object.keys(details).length) throw new HttpError(400, 'Provide profile details to update.');
      const name = hasName ? checkedText(body.name, 'name', 100) : null;
      const phone = hasPhone ? checkedText(body.phone, 'phone', 30, true) || null : null;
      const result = await pool.query({
        name: 'hygrow-account-update',
        text: `UPDATE hygrow_accounts AS account
          SET name = CASE WHEN $3 THEN $4 ELSE account.name END,
              profile_details = jsonb_strip_nulls(account.profile_details || $7::jsonb)
          WHERE account.uid = (
            SELECT account_uid FROM hygrow_account_sessions WHERE token_hash = $1 AND expires_at > $2
          ) AND (NOT $5 OR account.phone IS NOT DISTINCT FROM $6) RETURNING ${accountColumns}`,
        values: [tokenHash, now(), hasName, name, hasPhone, phone, JSON.stringify(details)],
      });
      if (!result.rows[0] && hasPhone) {
        const { rows } = await pool.query('SELECT 1 FROM hygrow_account_sessions WHERE token_hash = $1 AND expires_at > $2', [tokenHash, now()]);
        if (rows.length) throw new HttpError(403, 'Change your phone under Settings → Account.');
      }
      return signedInAccount(result.rows[0]);
    },

    async saveAddresses(token, body) {
      const tokenHash = requireToken(token);
      validateFields(body, ['addresses', 'revision']);
      const addresses = checkedAddresses(body.addresses);
      if (!Number.isSafeInteger(body.revision) || body.revision < 0 || body.revision > 2147483646) {
        throw new HttpError(400, 'Invalid address revision.');
      }
      // The first address is the default. Retire the single legacy address on migration.
      const result = await pool.query({
        name: 'hygrow-customer-addresses',
        text: `UPDATE hygrow_accounts SET delivery_addresses = $3::jsonb, address_revision = address_revision + 1,
          profile_details = profile_details - 'address' - 'city' - 'state' - 'pincode'
          WHERE uid = (SELECT account_uid FROM hygrow_account_sessions WHERE token_hash = $1 AND expires_at > $2)
            AND role = 'customer' AND address_revision = $4 RETURNING ${accountColumns}`,
        values: [tokenHash, now(), JSON.stringify(addresses), body.revision],
      });
      if (!result.rows[0]) {
        const account = await this.verifyToken(token);
        if (account.role !== 'customer') throw new HttpError(403, 'Sign in as a customer to save addresses.');
        throw new HttpError(409, 'Your addresses changed on another device. Reload before editing.');
      }
      return signedInAccount(result.rows[0]);
    },

    async logout(token) {
      await pool.query({
        name: 'hygrow-account-logout', text: 'DELETE FROM hygrow_account_sessions WHERE token_hash = $1', values: [requireToken(token)],
      });
    },

    async updatePreferences(token, body) {
      const tokenHash = requireToken(token);
      const { theme, flags } = checkedPreferences(body);
      const result = await pool.query({
        name: 'hygrow-account-preferences',
        text: `UPDATE hygrow_accounts AS account
          SET preferences = account.preferences
            || CASE WHEN $3::boolean IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('isDarkMode', $3::boolean) END
            || jsonb_build_object('farmerFeatures', jsonb_build_object('sensors',
              coalesce(account.preferences #> '{farmerFeatures,sensors}', '{}'::jsonb) || $4::jsonb))
          WHERE account.uid = (
            SELECT account_uid FROM hygrow_account_sessions WHERE token_hash = $1 AND expires_at > $2
          ) RETURNING ${accountColumns}`,
        values: [tokenHash, now(), theme, JSON.stringify(flags)],
      });
      return signedInAccount(result.rows[0]);
    },
  };
}
