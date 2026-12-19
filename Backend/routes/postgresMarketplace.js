import { checkoutTerms } from '../services/postgresMarketplace.js';
import { postalAreas } from '../services/postalAreas.js';
import { json, raw, Router } from 'express';
import { workspaceAccount } from '../middleware/adminWorkspace.js';
import { createRateLimit } from '../middleware/rateLimit.js';
import { HttpError } from '../utils/errors.js';

function inventoryVersion(body) {
  const value = body?.expected_updated_at;
  if (value === undefined) return null;
  if (typeof value !== 'string' || value.length > 32 || !Number.isFinite(Date.parse(value))) {
    throw new HttpError(400, 'Invalid inventory revision.');
  }
  return new Date(value);
}

export function createPostgresMarketplaceRouter({ marketplace, authenticate, browseLimits, writeLimits, workspaceAccess = (_req, _res, next) => next() }) {
  const router = Router();
  const browse = browseLimits ?? [createRateLimit({ max: 120 })];
  const write = writeLimits ?? [createRateLimit({ max: 60 })];
  const charges = marketplace.onlinePayments ? { ...checkoutTerms, online_payment: true } : checkoutTerms;
  router.post('/payments/razorpay/webhook', raw({ type: 'application/json', limit: '64kb' }), async (req, res) => {
    await marketplace.paymentWebhook(req.body, req.get('X-Razorpay-Signature'));
    res.sendStatus(204);
  });
  // Authenticate before accepting an embedded photo. Keep checkout and other requests small.
  const stockWrite = [authenticate, ...write, workspaceAccess, json({ limit: '7mb', strict: true })];
  router.post('/inventory', ...stockWrite, async (req, res) =>
    res.status(201).json({ item: await marketplace.createInventory(workspaceAccount(req), req.body) }));
  router.patch('/inventory/:id', ...stockWrite, async (req, res) => {
    const expected = inventoryVersion(req.body);
    if (expected) delete req.body.expected_updated_at;
    res.json({ item: await marketplace.updateInventory(workspaceAccount(req), req.params.id, req.body, expected) });
  });
  router.get('/photos/:key.webp', ...browse, async (req, res) => {
    const photo = await marketplace.listingPhoto(req.params.key);
    res.set('Cache-Control', 'no-store').type(photo.photo_mime).send(photo.photo_bytes);
  });
  router.use(json({ limit: '16kb', strict: true }));
  router.get('/postal-codes/:pin', ...browse, (req, res) => {
    const location = postalAreas(req.params.pin);
    if (!location) return res.status(404).json({ message: 'Postal code not found.' });
    res.set('Cache-Control', 'public, max-age=86400').json(location);
  });
  router.get('/listings', ...browse, async (_req, res) => res.json({ listings: await marketplace.listings(), charges }));
  router.get('/listings/:id', ...browse, async (req, res) => res.json({ listing: await marketplace.listing(req.params.id), charges }));

  router.use(authenticate, ...write, workspaceAccess);
  router.use(['/payment-settings', '/payments'], (req, res, next) => {
    if (req.workspaceAccount || req.get('X-HyGrow-Account') !== undefined || req.user?.role === 'admin') {
      throw new HttpError(403, 'Payments are available only to the account owner.');
    }
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get('/payment-settings', async (req, res) => res.json(await marketplace.paymentSettings(req.user)));
  router.patch('/payment-settings', async (req, res) => res.json(await marketplace.savePaymentSettings(req.user, req.body)));
  router.get('/inventory/listings', async (req, res) => res.json({ listings: await marketplace.listingsForFarmer(workspaceAccount(req)) }));
  router.get('/inventory', async (req, res) => res.json({ inventory: await marketplace.inventory(workspaceAccount(req)) }));
  router.get('/inventory/:id', async (req, res) =>
    res.json({ inventory: await marketplace.inventory(workspaceAccount(req), req.params.id) }));
  router.get('/inventory/:id/photo', async (req, res) => {
    const photo = await marketplace.inventoryPhoto(workspaceAccount(req), req.params.id);
    res.set('Cache-Control', 'private, no-store').json({ imageBase64: photo.photo_bytes.toString('base64') });
  });
  router.delete('/inventory/:id', async (req, res) => {
    await marketplace.archiveInventory(workspaceAccount(req), req.params.id);
    res.json({ success: true });
  });
  router.post('/inventory/:id/listing', async (req, res) => res.json({
    listing: await marketplace.publishListing(workspaceAccount(req), req.params.id, inventoryVersion(req.body)),
  }));
  router.delete('/inventory/:id/listing', async (req, res) => {
    await marketplace.unpublishListing(workspaceAccount(req), req.params.id);
    res.json({ success: true });
  });
  router.get('/orders', async (req, res) => res.json({ orders: await marketplace.orders(workspaceAccount(req)) }));
  router.get('/orders/:id', async (req, res) => res.json({ order: await marketplace.order(workspaceAccount(req), req.params.id) }));
  router.get('/cart', async (req, res) => res.json({ items: await marketplace.cart(workspaceAccount(req)) }));
  router.post('/cart', async (req, res) => res.json({ items: await marketplace.mergeCart(workspaceAccount(req), req.body) }));
  router.patch('/cart/:id', async (req, res) => res.json({ items: await marketplace.setCartLine(workspaceAccount(req), req.params.id, req.body?.quantity) }));
  router.delete('/cart/:id', async (req, res) => res.json({ items: await marketplace.setCartLine(workspaceAccount(req), req.params.id, 0) }));
  router.post('/payments', () => { throw new HttpError(409, 'Use HyGrow web checkout for split payments.'); });
  router.post('/payments/create-order', async (req, res) => res.json(await marketplace.createPayment(req.user, req.body)));
  router.post('/payments/:id/verify', async (req, res) => {
    const result = await marketplace.verifyPayment(req.user, req.params.id, req.body);
    res.status(result.status === 'paid' ? 200 : 202).json({ ...result, success: result.status === 'paid' });
  });
  router.get('/payments/current', async (req, res) => res.json({ payment: await marketplace.pendingPayment(req.user) }));
  router.post('/payments/:id/check', async (req, res) => res.json(await marketplace.checkPayment(req.user, req.params.id)));
  router.post('/orders/cart', async (req, res) => res.status(201).json({ orders: await marketplace.createCartOrders(workspaceAccount(req), req.body, req.workspaceAccount && req.user.uid) }));
  router.post('/orders', async (req, res) => res.status(201).json({ order: await marketplace.createOrder(workspaceAccount(req), req.body, req.workspaceAccount && req.user.uid) }));
  router.patch('/orders/:id/status', async (req, res) => res.json({ order: await marketplace.updateOrderStatus(workspaceAccount(req), req.params.id, req.body, req.workspaceAccount && req.user.uid) }));
  return router;
}
