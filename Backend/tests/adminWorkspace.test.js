import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createAdminWorkspaceAccess } from '../middleware/adminWorkspace.js';
import { createPostgresMarketplaceRouter } from '../routes/postgresMarketplace.js';
import { createDeviceSetupRouter } from '../routes/deviceSetup.js';
import { createPostgresAiRouter } from '../routes/postgresAi.js';
import { HttpError, errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

const farmer = '11111111-1111-4111-8111-111111111111';
const another = '22222222-2222-4222-8222-222222222222';
const buyer = '33333333-3333-4333-8333-333333333333';
const owners = new Map([[farmer, 'farmer'], [another, 'farmer'], [buyer, 'customer']]);

function fixture() {
  const stock = new Map([[farmer, [{ id: 'item-a', quantity: 1 }]], [another, [{ id: 'item-b', quantity: 3 }]]]);
  const order = { id: 'order-a', seller_id: farmer, customer_id: buyer, status: 'pending' };
  const carts = new Map();
  const logs = [];
  const activity = [];
  const pool = { async query(sql, params) {
    if (sql.startsWith('INSERT INTO hygrow_admin_activity')) return activity.push(params);
    const [uid, roles] = params;
    const role = owners.get(uid);
    return { rows: roles.includes(role) ? [{ uid, role }] : [] };
  } };
  function authenticate(req, res, next) {
    const authorization = req.get('Authorization');
    if (!authorization) return res.status(401).json({ message: 'Sign in.' });
    req.user = authorization === 'admin' ? { uid: 'administrator', role: 'admin' }
      : { uid: authorization, role: owners.get(authorization) };
    next();
  }
  const app = express();
  const chats = new Map();
  app.use(createPostgresAiRouter({
    authenticate, workspaceAccess: createAdminWorkspaceAccess(pool, 'chat'),
    getRedis: async () => ({ withAbortSignal: () => ({ eval: async () => 1 }) }),
    providers: { chat: { archive: {
      async list(uid) { return chats.has(uid) ? [{ id: chats.get(uid).conversationId, title: chats.get(uid).title ?? 'Saved chat' }] : []; },
      async turns(uid, id) { return chats.get(uid)?.conversationId === id ? [chats.get(uid)] : []; },
      async findTurn() { return null; },
      async saveTurn(uid, conversationId, id, question, reply) {
        const turn = { id, conversationId, question, reply };
        chats.set(uid, turn);
        return turn;
      },
      async rename(uid, id, title) {
        const thread = chats.get(uid);
        if (thread?.conversationId !== id) throw new HttpError(404, 'Conversation was not found.');
        thread.title = title;
        return { id, title };
      },
      async remove(uid, id) {
        if (chats.get(uid)?.conversationId === id) chats.delete(uid);
      },
    } } },
  }));
  app.use('/market', createPostgresMarketplaceRouter({
    authenticate, writeLimits: [], workspaceAccess: createAdminWorkspaceAccess(pool, 'market'),
    marketplace: {
      async inventory(account) { return stock.get(account.uid) ?? []; },
      async updateInventory(account, id, changes) {
        const item = stock.get(account.uid)?.find(row => row.id === id);
        if (!item) throw new HttpError(404, 'Item not found.');
        Object.assign(item, changes);
        return item;
      },
      async orders(account) { return [farmer, buyer].includes(account.uid) ? [order] : []; },
      async cart(account) { return carts.get(account.uid) ?? []; },
      async mergeCart(account, { items }) { carts.set(account.uid, items); return items; },
      async createOrder(account, body, actor) {
        return { customer_id: account.uid, listing_id: body.listing_id, updated_by: actor };
      },
      async updateOrderStatus(account, id, changes, actor) {
        if ((account.uid !== order.seller_id && !(actor && account.uid === order.customer_id)) || id !== order.id) throw new HttpError(404, 'Order not found.');
        Object.assign(order, changes);
        return order;
      },
    },
  }));
  app.use('/devices', createDeviceSetupRouter({
    database: async () => ({}), authenticate, workspaceAccess: createAdminWorkspaceAccess(pool, 'devices'),
    service: () => ({
      async devices(uid) {
        return uid === farmer ? [{ deviceId: 'b1', name: 'Board', lanKey: 'private', firebaseUid: 'device-identity' }] : [];
      },
      async saveLatestReadings(uid, device, cycle) {
        if (uid !== farmer || device !== 'b1' || cycle !== 'herbs') throw new HttpError(404, 'Crop cycle not found.');
        const dateString = '2026-12-07';
        logs.push({ uid, dateString });
        return { dateString };
      },
      async logs(uid) { return logs.filter(day => day.uid === uid); },
    }),
  }));
  app.use(errorHandler);
  const send = (method, path, { actor = 'admin', target, body } = {}) => request(app, path, body, {
    method, headers: { authorization: actor, ...(target && { 'x-hygrow-account': target }) },
  });
  return { send, activity };
}

test('admin inventory and order changes persist for the selected account only', async () => {
  const { send, activity } = fixture();
  const updated = await send('PATCH', '/market/inventory/item-a', { target: farmer, body: { quantity: 11 } });
  assert.equal(updated.status, 200);
  assert.equal((await send('GET', '/market/inventory', { actor: farmer })).body.inventory[0].quantity, 11);
  assert.equal((await send('GET', '/market/inventory', { actor: another })).body.inventory[0].quantity, 3);
  assert.equal((await send('PATCH', '/market/inventory/item-b', { target: farmer, body: { quantity: 99 } })).status, 404);
  assert.equal((await send('PATCH', '/market/inventory/item-a', { actor: another, target: farmer, body: { quantity: 99 } })).status, 403);
  assert.equal((await send('PATCH', '/market/orders/order-a/status', { target: farmer, body: { status: 'confirmed' } })).status, 200);
  assert.equal((await send('GET', '/market/orders', { actor: buyer })).body.orders[0].status, 'confirmed');
  assert.deepEqual(activity, [['administrator', farmer, 'patch_inventory'], ['administrator', farmer, 'patch_order']]);
});

test('delegated shopping shares the selected customer’s cart and order state', async () => {
  const { send, activity } = fixture();
  const items = [{ id: 'produce', quantity: 2 }];
  assert.equal((await send('POST', '/market/cart', { target: farmer, body: { items } })).status, 404);
  assert.equal((await send('POST', '/market/cart', { actor: farmer, target: buyer, body: { items } })).status, 403);
  assert.equal((await send('POST', '/market/cart', { target: buyer, body: { items } })).status, 200);
  assert.deepEqual((await send('GET', '/market/cart', { actor: buyer })).body.items, items);
  await send('POST', '/market/cart', { actor: buyer, body: { items: [] } });
  assert.deepEqual((await send('GET', '/market/cart', { target: buyer })).body.items, []);
  const placed = await send('POST', '/market/orders', { target: buyer, body: { listing_id: 'produce' } });
  assert.equal(placed.status, 201);
  assert.deepEqual(placed.body.order, { customer_id: buyer, listing_id: 'produce', updated_by: 'administrator' });
  assert.equal((await send('PATCH', '/market/orders/order-a/status', { target: buyer, body: { status: 'confirmed' } })).status, 200);
  assert.equal((await send('GET', '/market/orders', { actor: buyer })).body.orders[0].status, 'confirmed');
  assert.deepEqual(activity, [['administrator', buyer, 'post_cart'], ['administrator', buyer, 'post_order'], ['administrator', buyer, 'patch_order']]);
});

test('admin log writes use the selected device owner and cannot access credentials or pairing', async () => {
  const { send } = fixture();
  const devices = await send('GET', '/devices/devices', { target: farmer });
  assert.deepEqual(devices.body.devices, [{ deviceId: 'b1', name: 'Board' }]);
  assert.equal((await send('POST', '/devices/devices/b1/cycles/herbs/logs/snapshot', { target: another })).status, 404);
  assert.equal((await send('POST', '/devices/devices/b1/cycles/herbs/logs/snapshot', { target: farmer })).status, 200);
  assert.deepEqual((await send('GET', '/devices/devices/b1/cycles/herbs/logs', { actor: farmer })).body.logs,
    [{ uid: farmer, dateString: '2026-12-07' }]);
  assert.equal((await send('POST', '/devices/devices/b1/owners/transfer', { target: farmer })).status, 403);
  assert.equal((await send('POST', '/devices/claim', { target: farmer })).status, 403);
});

test('the admin chatbot opens and saves only the selected farmer’s conversations', async () => {
  const { send } = fixture();
  const body = { message: 'Hello', conversationId: farmer, requestId: another };
  assert.equal((await send('POST', '/api/chat/workspace', { body })).status, 403);
  assert.equal((await send('POST', '/API/CHAT/WORKSPACE', { body })).status, 403);
  assert.equal((await send('POST', '/api/chat/workspace', { actor: another, target: farmer, body })).status, 403);
  assert.equal((await send('POST', '/api/chat/workspace', { target: farmer, body })).status, 200);
  assert.equal((await send('GET', '/api/chat/workspace/conversations/' + farmer, { target: farmer })).body.turns[0].question, 'Hello');
  assert.equal((await send('GET', '/api/chat/workspace/conversations/' + farmer, { target: another })).status, 404);
  assert.equal((await send('GET', '/api/chat/conversations/' + farmer, { actor: farmer })).status, 200);
  assert.deepEqual((await send('GET', '/api/chat/conversations')).body.conversations, []);
  const url = '/api/chat/workspace/conversations/' + farmer;
  assert.equal((await send('PATCH', url, { target: another, body: { title: 'Wrong owner' } })).status, 404);
  assert.equal((await send('PATCH', url, { target: farmer, body: { title: 'Nutrient plan' } })).body.conversation.title, 'Nutrient plan');
  assert.equal((await send('GET', '/api/chat/conversations', { actor: farmer })).body.conversations[0].title, 'Nutrient plan');
  assert.equal((await send('DELETE', url, { target: another })).status, 204);
  assert.equal((await send('GET', url, { target: farmer })).status, 200);
  assert.equal((await send('DELETE', url, { target: farmer })).status, 204);
  assert.equal((await send('GET', url, { target: farmer })).status, 404);
});
