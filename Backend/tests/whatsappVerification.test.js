import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { createAccountRecovery } from '../services/accountRecovery.js';
import { createPostgresAccounts, postgresAccountsSchema } from '../services/postgresAccounts.js';
import { createWhatsAppVerification, whatsAppConfig } from '../services/whatsappVerification.js';

const businessPhone = '+12025550199';

test('WhatsApp needs a complete business identity and separate webhook credentials', () => {
  const env = { HYGROW_WHATSAPP_BUSINESS_PHONE: '+1 (202) 555-0199', HYGROW_WHATSAPP_PHONE_NUMBER_ID: '12345',
    HYGROW_WHATSAPP_APP_SECRET: 'test-app-secret', HYGROW_WHATSAPP_VERIFY_TOKEN: 'test-verify-token' };
  assert.deepEqual(whatsAppConfig(env), { businessPhone, phoneNumberId: '12345',
    appSecret: 'test-app-secret', verifyToken: 'test-verify-token' });
  for (const key of Object.keys(env)) assert.equal(whatsAppConfig({ ...env, [key]: ' ' }), undefined);
  assert.equal(whatsAppConfig({ ...env, HYGROW_WHATSAPP_VERIFY_TOKEN: env.HYGROW_WHATSAPP_APP_SECRET }), undefined);
  assert.equal(whatsAppConfig({ ...env, HYGROW_WHATSAPP_BUSINESS_PHONE: '2025550199' }), undefined);
  assert.equal(whatsAppConfig({ ...env, HYGROW_WHATSAPP_PHONE_NUMBER_ID: businessPhone }), undefined);
});

test('WhatsApp needs a valid saved number distinct from the business line', async () => {
  const service = createWhatsAppVerification({ businessPhone });
  for (const phone of [null, '123', businessPhone]) await assert.rejects(service.start({ phone }), { status: 400 });
});

test('WhatsApp verifies only the saved number and the live session that requested the challenge', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async t => {
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = 'whatsapp_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString });
  await admin.query('CREATE SCHEMA ' + schema);
  const pool = new pg.Pool({ connectionString, options: '-c search_path=' + schema });
  t.after(async () => {
    await pool.end();
    try { await admin.query('DROP SCHEMA ' + schema + ' CASCADE'); }
    finally { await admin.end(); }
  });
  await pool.query(postgresAccountsSchema);

  let instant = Date.now();
  const now = () => new Date(instant);
  const accounts = createPostgresAccounts(pool, { now });
  const login = { email: 'grower@example.test', password: 'Fixture-12345' };
  const phone = { phoneRegion: 'US', phoneNumber: '2025550101' };
  const address = '+12025550101';
  const first = await accounts.register({ ...login, ...phone, name: 'Grower', role: 'farmer' });
  const other = await accounts.register({ ...login, ...phone, email: 'customer@example.test', name: 'Buyer', role: 'customer' });
  const channel = { channel: 'whatsapp' };
  const disabled = createAccountRecovery({ pool, now, phoneVerification: createWhatsAppVerification({ pool, now }) });
  assert.equal((await disabled.phoneStatus(first.token)).configured, false);
  await assert.rejects(disabled.phoneStatus(first.token, channel), { status: 503 });

  const phoneVerification = createWhatsAppVerification({ pool, now, businessPhone });
  const recovery = createAccountRecovery({ pool, now, phoneVerification });
  const request = async token => (await recovery.phoneStatus(token, channel)).challenge;
  const receive = (challenge, from = address) => phoneVerification.receive({ from, text: challenge.message, timestamp: instant });
  const pending = { address, configured: true, verified: false };
  assert.deepEqual(await recovery.phoneStatus(first.token), pending);
  await assert.rejects(recovery.phoneStatus(first.token, { ...channel, code: '123456' }), { status: 400 });
  const initial = await request(first.token);
  assert.equal(initial.businessPhone, businessPhone);
  assert.equal(new Date(initial.expiresAt).getTime(), instant + 600_000);
  assert.deepEqual(await recovery.phoneStatus(first.token), pending);
  const storedProof = async () => (await pool.query(
    'SELECT code_hash, session_hash, expires_at, verified_at FROM hygrow_whatsapp_verifications WHERE account_uid = $1',
    [first.user.uid])).rows[0];
  const stored = await storedProof();
  assert.match(stored.code_hash, /^[a-f0-9]{64}$/);
  assert.match(stored.session_hash, /^[a-f0-9]{64}$/);

  instant += 59_000;
  await assert.rejects(request(first.token), { status: 429 });
  instant += 1_000;
  const replacement = await request(first.token);
  assert.notEqual(replacement.message, initial.message);
  await receive(initial);
  await receive(replacement, '+12025550102');
  await phoneVerification.receive({ from: address, text: replacement.message, timestamp: instant - 2_000 });
  await phoneVerification.receive({ from: address, text: replacement.message, timestamp: instant + 60_000 });
  assert.deepEqual(await recovery.phoneStatus(first.token), pending);
  instant += 600_000;
  await receive(replacement);
  assert.deepEqual(await recovery.phoneStatus(first.token), pending);

  const revoked = await request(first.token);
  const second = await accounts.login(login);
  await accounts.logout(first.token);
  await receive(revoked);
  assert.deepEqual(await recovery.phoneStatus(second.token), pending);
  instant += 60_000;
  const valid = await request(second.token);
  await receive(valid);
  assert.deepEqual(await storedProof(), { code_hash: null, session_hash: null, expires_at: null, verified_at: now() });
  assert.deepEqual(await recovery.phoneStatus(second.token), { ...pending, verified: true });
  assert.deepEqual(await recovery.phoneStatus(second.token, channel), { ...pending, verified: true });
  assert.deepEqual(await recovery.phoneStatus(other.token), pending);
  assert.equal((await recovery.resetCodeMethods(second.token)).phone, false);
  await assert.rejects(recovery.requestResetCode(second.token, { channel: 'phone' }), { status: 409 });

  await accounts.logout(second.token);
  const third = await accounts.login(login);
  assert.equal((await recovery.phoneStatus(third.token)).verified, true);
  await recovery.changePhone(third.token, { ...phone, phoneNumber: '2025550102', currentPassword: login.password });
  assert.deepEqual(await recovery.phoneStatus(third.token), { ...pending, address: '+12025550102' });
  await recovery.changePhone(third.token, { ...phone, currentPassword: login.password });
  await receive(valid);
  assert.deepEqual(await recovery.phoneStatus(third.token), pending);
});
