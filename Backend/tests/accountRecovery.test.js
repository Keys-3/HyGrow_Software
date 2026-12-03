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
  let delivered;
  const sendEmail = async (address, subject, text) => { emails.push({ address, subject, text }); delivered?.(); };
  const accounts = createPostgresAccounts(pool, { now });
  const recovery = createAccountRecovery({ pool, sendEmail, now, publicOrigin: 'https://hygrow.example.test' });
  const app = express();
  app.use('/api/account', createPostgresAccountsRouter({ accounts, recovery }));
  app.use(errorHandler);
  const startEmail = 'farmer@example.test';
  const newEmail = 'new-farmer@example.test';
  const oldPassword = 'before-12345';
  const newPassword = 'after-abc12345';
  const account = await accounts.register({ email: startEmail, name: 'Test grower', role: 'farmer', password: oldPassword });
  const bearer = { authorization: 'Bearer ' + account.token };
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
});
