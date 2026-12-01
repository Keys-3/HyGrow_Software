import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { postgresAccountsSchema } from '../services/postgresAccounts.js';
import { createSensorNotifications, sensorAlertsForDelivery, sensorNotificationSchema } from '../services/sensorNotifications.js';

const now = Date.parse('2026-12-01T12:00:00Z');
const device = { deviceId: 'test-board', name: 'Test board', ownershipEpoch: 2, activeCycleId: 'cycle-1',
  activeTargets: { temperature: { min: 20, max: 25 }, ph: { min: 5.5, max: 6.5 } } };
const reading = {
  lastUpdated: new Date(now), sampleAgeMs: 0, readIntervalMs: 2_000, temp_c: 27, ph_val: 4,
  sensorStatus: { dht: { enabled: true, state: 'healthy', simulated: false }, ph: { enabled: true, state: 'healthy', simulated: true } },
};
const preferences = { warning: { app: false, email: true, sms: false }, critical: { app: true, email: true, sms: false } };

test('delivery uses selected severity and measured, fresh readings', () => {
  assert.deepEqual(sensorAlertsForDelivery(device, reading, preferences, 'email', now).map(alert => alert.key), ['temperature:critical:above']);
  assert.deepEqual(sensorAlertsForDelivery(device, reading, { ...preferences, critical: { email: false } }, 'email', now), []);
  assert.deepEqual(sensorAlertsForDelivery(device, reading, preferences, 'email', now, { temperature: false }), []);
  assert.equal(sensorAlertsForDelivery(device, reading, preferences, 'email', now + 30_001), null);
});

test('an OTP request sends the challenge through both email formats', async () => {
  const account = { uid: 'grower', email: 'grower@example.test' };
  const deliveries = [];
  const pool = { async query(sql) {
    assert.match(sql, /SELECT channel|INSERT INTO hygrow_notification_contacts/);
    return { rows: [] };
  } };
  const redis = { withAbortSignal() { return this; }, async set() { return 'OK'; } };
  const service = createSensorNotifications({ pool, getRedis: async () => redis,
    senders: { email: async (...parts) => deliveries.push(parts) },
  });
  await service.verify(account, 'email');
  assert.equal(deliveries.length, 1);
  const [address, subject, text, html] = deliveries[0];
  assert.equal(address, account.email);
  assert.match(subject, /verification/);
  assert.ok(html.includes(text.match(/\b\d{6}\b/)[0]));
});

test('email verification, opt-in and duplicate suppression work in PostgreSQL', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async () => {
  const { Pool } = await import('pg');
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = 'notifications_test_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: '-c search_path=' + schema });
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    await pool.query(postgresAccountsSchema);
    await pool.query(sensorNotificationSchema);
    const account = { uid: randomUUID(), email: 'grower@example.test', phone: '+919999999999', preferences: {} };
    await pool.query(`INSERT INTO hygrow_accounts (uid,email,name,phone,role,password_hash,created_at)
      VALUES ($1,$2,'Grower',$3,'farmer','fixture',now())`, [account.uid, account.email, account.phone]);
    const delivered = [];
    const redis = { withAbortSignal() { return this; }, async set() { return 'OK'; } };
    const service = createSensorNotifications({ pool, getRedis: async () => redis, now: () => now,
      devices: { devices: async uid => { assert.equal(uid, account.uid); return [device]; }, latest: async () => reading },
      senders: { email: async (...parts) => delivered.push(parts) },
    });
    assert.equal((await service.settings(account)).contacts.sms.configured, false);
    await assert.rejects(service.save(account, preferences), { status: 409 });
    await service.verify(account, 'email');
    const code = delivered[0][2].match(/\b\d{6}\b/)[0];
    const wrongCode = code === '123456' ? '654321' : '123456';
    await assert.rejects(service.verify(account, 'email', wrongCode), { status: 400 });
    const verification = await service.verify(account, 'email', code);
    assert.equal(verification.contacts.email.verified, true);
    assert.deepEqual((await service.save(account, preferences)).preferences, preferences);
    await service.deliver();
    await service.deliver();
    assert.equal(delivered.length, 2);
    assert.match(delivered[1][2], /Air temperature above limit/);
    assert.match(delivered[1][3], /Air temperature above limit/);
    assert.doesNotMatch(delivered[1][2], /pH/);
  } finally {
    await pool.end();
    try { await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); }
    finally { await admin.end(); }
  }
});
