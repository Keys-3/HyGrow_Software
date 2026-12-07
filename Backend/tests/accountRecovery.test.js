import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import pg from 'pg';
import { createPostgresAccountsRouter } from '../routes/postgresAccounts.js';
import { normalizePhone } from '../services/accountPhone.js';
import { createAccountRecovery } from '../services/accountRecovery.js';
import { createPostgresAccounts, postgresAccountsSchema } from '../services/postgresAccounts.js';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

test('phone validation stores national digits and the selected calling code separately', () => {
  assert.deepEqual(normalizePhone('IN', '98765 43210'), {
    international: '+919876543210', region: 'IN', countryCode: '+91', nationalNumber: '9876543210',
  });
  assert.deepEqual(normalizePhone('GB', '07700 900123'), {
    international: '+447700900123', region: 'GB', countryCode: '+44', nationalNumber: '7700900123',
  });
  assert.throws(() => normalizePhone('wrong', '9876543210'), { status: 400 });
  assert.throws(() => normalizePhone('IN', '+919876543210'), { status: 400 });
});

test('reset code routes keep delivery and confirmation separate', async () => {
  const calls = [];
  const recovery = {
    async resetCodeMethods(token) { calls.push(token); return { email: true, phone: false }; },
    async requestResetCode(token, body) { calls.push([token, body]); },
    async confirmResetCode(token, body) { calls.push([token, body]); return { status: 'password-reset' }; },
  };
  const app = express();
  app.use(createPostgresAccountsRouter({ accounts: {}, recovery }));
  app.use(errorHandler);
  const token = 'r'.repeat(43);
  const headers = { authorization: 'Bearer ' + token };
  const send = (path, body) => request(app, path, body, { method: 'POST', headers });
  assert.deepEqual((await request(app, '/password/reset-code', undefined, { method: 'GET', headers })).body,
    { methods: { email: true, phone: false } });
  assert.equal((await send('/password/reset-code', { channel: 'email' })).status, 202);
  const credentials = { code: '000123', password: 'replacement123' };
  assert.deepEqual((await send('/password/reset-code/confirm', credentials)).body, { status: 'password-reset' });
  assert.deepEqual(calls, [token, [token, { channel: 'email' }], [token, credentials]]);
});

test('PostgreSQL recovery requires verified mail, consumes reset links, and confirms email changes from both inboxes', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async t => {
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = `recovery_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Pool({ connectionString });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString, options: `-c search_path=${schema}` });
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  });
  await pool.query(postgresAccountsSchema);

  let instant = new Date();
  const now = () => instant;
  const emails = [];
  const messages = [];
  let verifiedPhone;
  let delivered;
  const sendEmail = async (address, subject, text) => { emails.push({ address, subject, text }); delivered?.(); };
  const accounts = createPostgresAccounts(pool, { now });
  const recovery = createAccountRecovery({ pool, sendEmail, now, publicOrigin: 'https://hygrow.example.test',
    sendSms: async (address, subject, text) => messages.push({ address, subject, text }),
    phoneVerification: {
      status: account => ({ address: account.phone, configured: true, verified: !!account.phone && verifiedPhone === account.phone }),
      forget: () => { verifiedPhone = undefined; },
    },
  });
  const app = express();
  app.use('/api/account', createPostgresAccountsRouter({ accounts, recovery }));
  app.use(errorHandler);
  const startEmail = 'farmer@example.test';
  const newEmail = 'new-farmer@example.test';
  const oldPassword = 'before-12345';
  const newPassword = 'after-abc12345';
  const account = await accounts.register({ email: startEmail, name: 'Test grower', role: 'farmer', password: oldPassword });
  const bearer = { authorization: 'Bearer ' + account.token };
  assert.deepEqual(await recovery.resetCodeMethods(account.token), { email: false, phone: false });
  await assert.rejects(recovery.requestResetCode(account.token, { channel: 'email' }), { status: 409 });
  const tokenFrom = email => {
    const url = new URL(email.text.match(/https:\/\/[^\s]+/)[0]);
    assert.equal(url.origin, 'https://hygrow.example.test');
    assert.equal(url.pathname, '/recover-account');
    assert.equal(url.searchParams.has('token'), false);
    return url.hash.slice(1);
  };

  await recovery.requestReset({ email: startEmail });
  assert.deepEqual(emails, []);
  await recovery.requestVerification(account.token);
  assert.deepEqual(await recovery.confirm({ token: tokenFrom(emails.pop()) }), { status: 'email-verified' });
  assert.equal((await accounts.verifyToken(account.token)).emailVerified, true);
  const secondSession = await accounts.login({ email: startEmail, password: oldPassword });

  const missing = await request(app, '/api/account/recovery/request', { email: 'nobody@example.test' }, { method: 'POST' });
  const delivery = new Promise(resolve => { delivered = resolve; });
  const known = await request(app, '/api/account/recovery/request', { email: startEmail }, { method: 'POST' });
  assert.equal(missing.status, 202);
  assert.equal(known.status, 202);
  assert.deepEqual(missing.body, known.body);

  await delivery;
  delivered = undefined;
  const expired = tokenFrom(emails.pop());
  instant = new Date(instant.getTime() + 20 * 60_000);
  await assert.rejects(recovery.confirm({ token: expired, password: newPassword }), { status: 400 });
  await recovery.requestReset({ email: startEmail });
  const reset = tokenFrom(emails.at(-1));
  const resetResults = await Promise.allSettled([
    recovery.confirm({ token: reset, password: newPassword }),
    recovery.confirm({ token: reset, password: newPassword }),
  ]);
  assert.equal(resetResults.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(resetResults.find(result => result.status === 'rejected').reason.status, 400);
  await assert.rejects(accounts.verifyToken(account.token), { status: 401 });
  await assert.rejects(accounts.verifyToken(secondSession.token), { status: 401 });
  await assert.rejects(accounts.login({ email: startEmail, password: oldPassword }), { status: 401 });
  const current = await accounts.login({ email: startEmail, password: newPassword });
  assert.equal(current.user.uid, account.user.uid);
  assert.equal((await request(app, '/api/account/phone', { phoneRegion: 'IN', phoneNumber: '9876543210',
    currentPassword: oldPassword }, { method: 'PATCH', headers: bearer })).status, 401);
  await assert.rejects(recovery.changePhone(current.token, { phoneRegion: 'IN', phoneNumber: '9876543210',
    currentPassword: oldPassword }), { status: 403 });
  const phone = await recovery.changePhone(current.token, { phoneRegion: 'IN', phoneNumber: '9876543210', currentPassword: newPassword });
  assert.equal(phone.phone, '+919876543210');
  assert.equal(phone.phoneCountryCode, '+91');
  assert.equal(phone.phoneNationalNumber, '9876543210');

  await recovery.requestEmailChange(current.token, { email: newEmail, currentPassword: newPassword });
  const oldApproval = tokenFrom(emails.find(email => email.address === startEmail && email.subject.includes('email change')));
  const newApproval = tokenFrom(emails.find(email => email.address === newEmail));
  assert.deepEqual(await recovery.confirm({ token: newApproval }), { status: 'email-pending' });
  assert.equal((await accounts.verifyToken(current.token)).email, startEmail);
  assert.deepEqual(await recovery.confirm({ token: oldApproval }), { status: 'email-changed' });
  await assert.rejects(accounts.verifyToken(current.token), { status: 401 });
  await assert.rejects(accounts.login({ email: startEmail, password: newPassword }), { status: 401 });
  const updated = await accounts.login({ email: newEmail, password: newPassword });
  assert.equal(updated.user.uid, account.user.uid);
  assert.equal(updated.user.emailVerified, true);
  assert.equal(updated.user.phoneRegion, 'IN');
  await assert.rejects(recovery.confirm({ token: newApproval }), { status: 400 });

  assert.deepEqual(await recovery.resetCodeMethods(updated.token), { email: true, phone: false });
  verifiedPhone = phone.phone;
  assert.deepEqual(await recovery.resetCodeMethods(updated.token), { email: true, phone: true });
  const nextSession = await accounts.login({ email: newEmail, password: newPassword });
  await recovery.requestResetCode(updated.token, { channel: 'email' });
  const emailCode = emails.at(-1).text.match(/\b\d{6}\b/)[0];
  const resetPassword = 'after-code-98765';
  await assert.rejects(recovery.confirmResetCode(nextSession.token, { code: emailCode, password: resetPassword }), { status: 400 });
  await assert.rejects(recovery.requestResetCode(updated.token, { channel: 'phone' }), { status: 429 });
  const wrongCode = String((Number(emailCode) + 1) % 1_000_000).padStart(6, '0');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await assert.rejects(recovery.confirmResetCode(updated.token, { code: wrongCode, password: resetPassword }), { status: 400 });
  }
  await assert.rejects(recovery.confirmResetCode(updated.token, { code: emailCode, password: resetPassword }), { status: 400 });
  instant = new Date(instant.getTime() + 10 * 60_000);
  await recovery.requestResetCode(updated.token, { channel: 'phone' });
  assert.equal(messages.at(-1).address, phone.phone);
  const phoneCode = messages.at(-1).text.match(/\b\d{6}\b/)[0];
  assert.deepEqual(await recovery.confirmResetCode(updated.token, { code: phoneCode, password: resetPassword }), { status: 'password-reset' });
  await assert.rejects(recovery.confirmResetCode(updated.token, { code: phoneCode, password: resetPassword }), { status: 401 });
  await assert.rejects(accounts.verifyToken(nextSession.token), { status: 401 });
  assert.equal((await accounts.login({ email: newEmail, password: resetPassword })).user.uid, updated.user.uid);
});
