import assert from 'node:assert/strict';
import test from 'node:test';
import { permanentlyDeleteAccount } from '../services/adminAccountDeletion.js';

function fixture(links, registry) {
  const calls = [];
  const email = 'grower@example.test';
  const pool = {
    async connect() { return this; },
    release() {},
    async query(sql, values) {
      calls.push(sql);
      if (sql.includes('SELECT email, role FROM hygrow_accounts')) return { rows: [{ email, role: 'farmer' }] };
      if (sql.includes('FROM hygrow_device_records') && sql.includes('deviceRegistry')) {
        assert.deepEqual(values, ['grower']);
        if (registry) return registry.query(sql, values);
        return { rows: links, rowCount: links.length };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  return { calls, remove: () => permanentlyDeleteAccount(pool, 'grower', email, 'admin') };
}

test('an abandoned pairing stops blocking account deletion at its stored expiry', async t => {
  const expiry = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => expiry);
  const { calls, remove } = fixture([{ paired: false, claim_expiry: expiry - 1 }, { paired: false, claim_expiry: expiry }]);
  await remove();
  assert.equal(calls.at(-1), 'COMMIT');
});

test('PostgreSQL checks membership independently of legacy and guided claim expiry', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async t => {
  const { Client } = await import('pg');
  const client = new Client({ connectionString: process.env.HYGROW_TEST_POSTGRES_URL });
  await client.connect();
  t.after(() => client.end());
  await client.query('CREATE TEMP TABLE hygrow_device_records (collection_path text, payload jsonb)');
  const add = payload => client.query("INSERT INTO pg_temp.hygrow_device_records VALUES ('deviceRegistry', $1)", [payload]);
  const expired = { accountUid: 'grower', expiresAt: Date.now() - 1000 };
  const { remove } = fixture([], client);
  await add({ pendingClaim: expired });
  await add({ pendingClaim: { ownerUid: 'grower', expiresAt: expired.expiresAt } });
  await add({ memberUids: ['other'], pendingClaim: { accountUid: 'other', expiresAt: Date.now() + 60_000 } });
  await remove();
  for (const link of [
    { ownerUid: 'grower' }, { firstOwnerUid: 'grower' }, { memberUids: ['grower'] },
    { pendingClaim: { ownerUid: 'grower', expiresAt: Date.now() + 60_000 } },
    { pendingClaim: { accountUid: 'grower', expiresAt: Date.now() + 60_000 } },
  ]) {
    await client.query('TRUNCATE pg_temp.hygrow_device_records');
    await add({ pendingClaim: expired, ...link });
    await assert.rejects(remove(), { status: 409 });
  }
});

test('a paired board or an unexpired or unrecognized claim still blocks account deletion', async () => {
  const past = Date.now() - 1000;
  const abandoned = { paired: false, claim_expiry: past };
  for (const current of [
    { paired: true, claim_expiry: past },
    { paired: false, claim_expiry: Date.now() + 60_000 },
    { paired: false, claim_expiry: String(past) },
    { paired: false, claim_expiry: null },
    { paired: false },
  ]) {
    const { calls, remove } = fixture([abandoned, current]);
    await assert.rejects(remove(), { status: 409, message: /pending pairing/ });
    assert.equal(calls.at(-1), 'ROLLBACK');
    assert.equal(calls.some(sql => /^(DELETE|UPDATE|INSERT)/.test(sql)), false);
  }
});
