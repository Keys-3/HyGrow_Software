import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import express from 'express';
import sharp from 'sharp';
import { createPostgresMarketplaceRouter } from '../routes/postgresMarketplace.js';
import { createPostgresMarketplace, postgresMarketplaceSchema } from '../services/postgresMarketplace.js';
import { postgresAccountsSchema } from '../services/postgresAccounts.js';
import { createPostgresDeviceStore } from '../services/postgresDeviceStore.js';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

const owner = { uid: randomUUID(), role: 'farmer', emailVerified: true };
const harvest = { name: 'Basil', quantity: 12, unit: 'bundle', price_per_unit: 0, category: 'Herbs' };
const photo = async () => (await sharp({ create: { width: 8, height: 8, channels: 3, background: 'green' } })
  .png().toBuffer()).toString('base64');

function hosting(t) {
  const origin = process.env.HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN;
  process.env.HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN = 'https://example.test';
  t.after(() => {
    if (origin === undefined) delete process.env.HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN;
    else process.env.HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN = origin;
  });
}

test('authenticated inventory uploads use the shared WebP converter and reject invalid images before writing', async t => {
  hosting(t);
  const writes = [];
  const marketplace = createPostgresMarketplace({
    async query(sql, values) {
      writes.push(values);
      return { rows: [{ name: harvest.name, price_paise: 0 }] };
    },
  });
  const app = express();
  app.use(createPostgresMarketplaceRouter({
    marketplace, browseLimits: [], writeLimits: [],
    authenticate: (req, res, next) => { req.user = { ...owner, role: req.headers.role || 'farmer' }; next(); },
  }), errorHandler);
  const body = { ...harvest, image_base64: await photo() };
  assert.equal((await request(app, '/inventory', body, { headers: { role: 'customer' } })).status, 403);
  assert.equal((await request(app, '/inventory', { ...body, image_base64: 'not an image' })).status, 400);
  assert.equal((await request(app, '/inventory', { ...body, photo_bytes: 'raw' })).status, 400);
  assert.equal(writes.length, 0);
  assert.equal((await request(app, '/inventory', body)).status, 201);
  assert.equal((await sharp(writes[0].find(Buffer.isBuffer)).metadata()).format, 'webp');
  assert.ok(writes[0].includes('image/webp'));
  assert.match(writes[0].at(-1), /^https:\/\/example\.test\/api\/marketplace\/photos\/[\da-f-]+\.webp$/);
});

test('harvest import is owner-scoped, drafts stay private and price and stock are required to sell', {
  skip: !process.env.HYGROW_TEST_POSTGRES_URL,
}, async t => {
  hosting(t);
  const { Pool } = await import('pg');
  const connectionString = process.env.HYGROW_TEST_POSTGRES_URL;
  const schema = 'harvest_' + randomUUID().replaceAll('-', '');
  const admin = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: '-c search_path=' + schema });
  try {
    await admin.query('CREATE SCHEMA ' + schema);
    await pool.query(postgresAccountsSchema);
    await createPostgresDeviceStore(pool).initialize();
    await pool.query(postgresMarketplaceSchema);
    await pool.query(postgresMarketplaceSchema);
    const other = { ...owner, uid: randomUUID() };
    for (const account of [owner, other]) await pool.query(`INSERT INTO hygrow_accounts(uid,email,name,role,password_hash,created_at)
      VALUES ($1,$2,'Grower','farmer','fixture',now())`, [account.uid, account.uid + '@example.test']);
    const cycleId = randomUUID();
    await pool.query(`INSERT INTO hygrow_device_records(collection_path,document_id,payload)
      VALUES ($1,$2,'{"status":"harvested"}')`, ['users/' + owner.uid + '/deviceCycles', cycleId]);
    const store = createPostgresMarketplace(pool);
    const body = { ...harvest, harvest_cycle_id: cycleId, image_base64: await photo() };
    await assert.rejects(store.createInventory(other, body), { status: 404 });
    const draft = await store.createInventory(owner, body);
    assert.equal(draft.harvest_cycle_id, cycleId);
    assert.equal(draft.has_photo, true);
    await assert.rejects(store.createInventory(owner, body), { status: 409 });
    const key = draft.image_url.split('/').at(-1).split('.')[0];
    await assert.rejects(store.listingPhoto(key), { status: 404 });
    await assert.rejects(store.inventoryPhoto(other, draft.id), { status: 404 });
    const privatePhoto = await store.inventoryPhoto(owner, draft.id);
    await assert.rejects(store.publishListing(owner, draft.id), { status: 409 });
    const saved = await store.updateInventory(owner, draft.id, { price_per_unit: 12.5, image_url: draft.image_url });
    await assert.rejects(store.updateInventory(owner, draft.id, { quantity: 2 }, new Date(0)), { status: 409 });
    await store.publishListing(owner, draft.id, saved.updated_at);
    assert.deepEqual(await store.listingPhoto(key), privatePhoto);
    await assert.rejects(store.updateInventory(owner, draft.id, { price_per_unit: 0 }), { status: 409 });
    await store.unpublishListing(owner, draft.id);
    await assert.rejects(store.listingPhoto(key), { status: 404 });
    const removed = await store.updateInventory(owner, draft.id, { image_url: null });
    assert.equal(removed.has_photo, false);
    await assert.rejects(store.inventoryPhoto(owner, draft.id), { status: 404 });
  } finally {
    await pool.end();
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.end();
  }
});
