import { json, Router } from 'express';
import { createRateLimit } from '../middleware/rateLimit.js';

export function createPostgresMarketplaceRouter({ marketplace, authenticate, browseLimits, writeLimits }) {
  const router = Router();
  const browse = browseLimits ?? [createRateLimit({ max: 120 })];
  const write = writeLimits ?? [createRateLimit({ max: 60 })];
  router.use(json({ limit: '16kb', strict: true }));
  router.get('/listings', ...browse, async (_req, res) => res.json({ listings: await marketplace.listings() }));
  router.get('/listings/:id', ...browse, async (req, res) => res.json({ listing: await marketplace.listing(req.params.id) }));

  router.use(authenticate, ...write);
  router.get('/inventory', async (req, res) => res.json({ inventory: await marketplace.inventory(req.user) }));
  router.post('/inventory', async (req, res) => res.status(201).json({ item: await marketplace.createInventory(req.user, req.body) }));
  router.patch('/inventory/:id', async (req, res) => res.json({ item: await marketplace.updateInventory(req.user, req.params.id, req.body) }));
  router.delete('/inventory/:id', async (req, res) => {
    await marketplace.archiveInventory(req.user, req.params.id);
    res.json({ success: true });
  });
  router.post('/inventory/:id/listing', async (req, res) => res.json({ listing: await marketplace.publishListing(req.user, req.params.id) }));
  router.delete('/inventory/:id/listing', async (req, res) => {
    await marketplace.unpublishListing(req.user, req.params.id);
    res.json({ success: true });
  });
  router.get('/orders', async (req, res) => res.json({ orders: await marketplace.orders(req.user) }));
  router.get('/orders/:id', async (req, res) => res.json({ order: await marketplace.order(req.user, req.params.id) }));
  router.post('/orders', async (req, res) => res.status(201).json({ order: await marketplace.createOrder(req.user, req.body) }));
  router.patch('/orders/:id/status', async (req, res) => res.json({ order: await marketplace.updateOrderStatus(req.user, req.params.id, req.body) }));
  return router;
}
