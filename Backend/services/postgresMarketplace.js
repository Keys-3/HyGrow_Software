import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from '../utils/errors.js';
import { identifier, moneyInPaise, quantity, text } from '../utils/validation.js';
import { prepareImageUpload } from '../utils/imageUpload.js';
import { allocateShares, createPaymentSettings, createSplitOrder, paymentSchema, payoutStillApproved, reconcileTransfer } from './marketPayments.js';

export const postgresMarketplaceSchema = `
  CREATE TABLE IF NOT EXISTS hygrow_market_inventory (
    id uuid PRIMARY KEY,
    farmer_id uuid NOT NULL REFERENCES hygrow_accounts(uid),
    name varchar(100) NOT NULL CHECK (length(name) > 0),
    description varchar(2000),
    category varchar(80) NOT NULL CHECK (length(category) > 0),
    quantity integer NOT NULL CHECK (quantity >= 0),
    unit varchar(40) NOT NULL CHECK (length(unit) > 0),
    price_paise integer NOT NULL,
    image_url varchar(2048),
    listing_id uuid UNIQUE,
    listed_at timestamptz,
    archived_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (listed_at IS NULL OR (listing_id IS NOT NULL AND archived_at IS NULL))
  );
  ALTER TABLE hygrow_market_inventory
    ADD COLUMN IF NOT EXISTS previous_price_paise integer,
    ADD COLUMN IF NOT EXISTS price_dropped_at timestamptz,
    ADD COLUMN IF NOT EXISTS harvest_cycle_id text,
    ADD COLUMN IF NOT EXISTS photo_key uuid,
    ADD COLUMN IF NOT EXISTS photo_bytes bytea,
    ADD COLUMN IF NOT EXISTS photo_mime varchar(32);
  -- A private harvest can be weighed and saved before the grower sets a price.
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'hygrow_market_inventory'::regclass
        AND conname = 'hygrow_inventory_listing_price') THEN
      ALTER TABLE hygrow_market_inventory DROP CONSTRAINT IF EXISTS hygrow_market_inventory_price_paise_check,
        ADD CONSTRAINT hygrow_inventory_listing_price CHECK (
          price_paise BETWEEN 0 AND 1000000000 AND (listed_at IS NULL OR price_paise > 0));
    END IF;
  END $$;
  CREATE UNIQUE INDEX IF NOT EXISTS hygrow_inventory_photos ON hygrow_market_inventory (photo_key) WHERE photo_key IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS hygrow_inventory_harvest ON hygrow_market_inventory (farmer_id, harvest_cycle_id)
    WHERE harvest_cycle_id IS NOT NULL AND archived_at IS NULL;
  CREATE INDEX IF NOT EXISTS hygrow_market_inventory_farmer_idx ON hygrow_market_inventory (farmer_id, created_at DESC, id)
    WHERE archived_at IS NULL;
  CREATE INDEX IF NOT EXISTS hygrow_market_inventory_listed_idx ON hygrow_market_inventory (listed_at DESC, listing_id)
    WHERE listed_at IS NOT NULL;
  CREATE TABLE IF NOT EXISTS hygrow_market_previews (
    listing_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(100) UNIQUE NOT NULL,
    description varchar(2000) NOT NULL,
    category varchar(80) NOT NULL,
    unit varchar(40) NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    price_paise integer NOT NULL CHECK (price_paise > 0),
    listed_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE hygrow_market_previews
    ADD COLUMN IF NOT EXISTS grower_name varchar(100) NOT NULL DEFAULT 'HyGrow Gardens';
  CREATE TABLE IF NOT EXISTS hygrow_market_orders (
    id uuid PRIMARY KEY,
    customer_id uuid NOT NULL REFERENCES hygrow_accounts(uid),
    seller_id uuid NOT NULL REFERENCES hygrow_accounts(uid),
    inventory_id uuid NOT NULL REFERENCES hygrow_market_inventory(id),
    listing_id uuid NOT NULL,
    idempotency_key uuid NOT NULL,
    request_hash char(64) NOT NULL,
    product_name varchar(100) NOT NULL,
    product_description varchar(2000),
    unit varchar(40) NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    price_paise integer NOT NULL CHECK (price_paise > 0),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered', 'cancelled')),
    shipping_address varchar(500) NOT NULL,
    shipping_city varchar(100) NOT NULL,
    shipping_state varchar(100) NOT NULL,
    shipping_pincode varchar(20) NOT NULL,
    notes varchar(2000),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (customer_id, idempotency_key),
    CHECK (customer_id <> seller_id)
  );
  CREATE INDEX IF NOT EXISTS hygrow_market_orders_customer_idx ON hygrow_market_orders (customer_id, created_at DESC, id);
  CREATE INDEX IF NOT EXISTS hygrow_market_orders_seller_idx ON hygrow_market_orders (seller_id, created_at DESC, id);
  CREATE TABLE IF NOT EXISTS hygrow_market_order_tracking (
    order_id uuid NOT NULL REFERENCES hygrow_market_orders(id),
    status text NOT NULL,
    updated_by uuid NOT NULL REFERENCES hygrow_accounts(uid),
    notes varchar(2000),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (order_id, status)
  );
  ALTER TABLE hygrow_market_orders ADD COLUMN IF NOT EXISTS exempt_hsn varchar(4);
  ALTER TABLE hygrow_market_orders ALTER COLUMN customer_id DROP NOT NULL,
    ALTER COLUMN seller_id DROP NOT NULL, ALTER COLUMN inventory_id DROP NOT NULL;
  ALTER TABLE hygrow_market_order_tracking ALTER COLUMN updated_by DROP NOT NULL;
  CREATE TABLE IF NOT EXISTS hygrow_market_cart (
    customer_id uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    listing_id uuid NOT NULL,
    title varchar(100) NOT NULL,
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 10000),
    PRIMARY KEY (customer_id, listing_id)
  );
  CREATE TABLE IF NOT EXISTS hygrow_market_payment_checkouts (
    id uuid PRIMARY KEY,
    customer_id uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    actor_id uuid REFERENCES hygrow_accounts(uid) ON DELETE SET NULL,
    request_hash char(64) NOT NULL,
    amount_paise integer NOT NULL CHECK (amount_paise > 0),
    gateway_id text NOT NULL UNIQUE,
    url text NOT NULL,
    expires_at timestamptz NOT NULL,
    lines jsonb NOT NULL,
    from_cart boolean NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','expired')),
    payment_id text UNIQUE,
    order_ids uuid[] NOT NULL DEFAULT '{}'
  );
  CREATE UNIQUE INDEX IF NOT EXISTS hygrow_market_payment_pending_idx
    ON hygrow_market_payment_checkouts(customer_id) WHERE status = 'pending';
  CREATE TABLE IF NOT EXISTS hygrow_market_payment_holds (
    checkout_id uuid NOT NULL REFERENCES hygrow_market_payment_checkouts(id) ON DELETE CASCADE,
    inventory_id uuid NOT NULL REFERENCES hygrow_market_inventory(id),
    PRIMARY KEY (checkout_id, inventory_id)
  );
  ALTER TABLE hygrow_market_orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'COD';
  ${paymentSchema}
`;

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const inventoryColumns = 'id, farmer_id, name, description, category, quantity, unit, price_paise, previous_price_paise, price_dropped_at, image_url, listing_id, listed_at, created_at, updated_at, photo_key, harvest_cycle_id';
const payoutReady = `EXISTS (SELECT 1 FROM hygrow_payment_settings s WHERE s.account_uid = farmer.uid
  AND s.status = 'approved' AND farmer.email_verified_at IS NOT NULL) AS payout_ready`;
const activeListings = `SELECT item.${inventoryColumns.split(', ').join(', item.')}, farmer.name AS farmer_name, ${payoutReady}
  FROM hygrow_market_inventory AS item
  JOIN hygrow_accounts AS farmer ON farmer.uid = item.farmer_id AND farmer.role = 'farmer' AND farmer.suspended_at IS NULL
  WHERE item.listed_at IS NOT NULL AND item.archived_at IS NULL AND item.quantity > 0`;

// Only public catalog reads include previews. Checkout locks rows in real grower inventory.
const publicListings = `
  SELECT listing_id, id, farmer_id, name, description, category, quantity, unit, price_paise,
    previous_price_paise, price_dropped_at, image_url, listed_at, updated_at, farmer_name, false AS is_demo, payout_ready
  FROM (${activeListings}) AS inventory
  UNION ALL
  SELECT listing_id, NULL, NULL, name, description, category, quantity, unit, price_paise,
    NULL, NULL, NULL, listed_at, listed_at, grower_name, true, false
  FROM hygrow_market_previews`;

const inventoryFields = {
  name: value => text(value, 'produce name', 100),
  description: value => text(value, 'description', 2000, true) || null,
  category: value => text(value, 'category', 80),
  quantity: value => {
    if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000) throw new HttpError(400, 'Use a stock quantity from 0 to 1,000,000.');
    return value;
  },
  unit: value => text(value, 'unit', 40),
  price_per_unit: value => value === 0 ? 0 : moneyInPaise(value),
  image_url: value => {
    if (value === undefined || value === null || value === '') return null;
    const raw = text(value, 'photo URL', 2048);
    const url = URL.parse(raw);
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || /[\s\\]/u.test(raw)) {
      throw new HttpError(400, 'Use a public HTTP or HTTPS photo URL.');
    }
    return url.href;
  },
};

function uuid(value, label) {
  if (typeof value !== 'string' || !uuidPattern.test(value)) throw new HttpError(400, `Invalid ${label}.`);
  return value;
}

function userId(user, role) {
  if (!user?.uid || user.hygrowDevice === true || (role ? user.role !== role : !['farmer', 'customer'].includes(user.role))) {
    throw new HttpError(403, `${role === 'farmer' ? 'A Farmer' : 'A user'} account is required.`);
  }
  return uuid(user.uid, 'account ID');
}

async function inventoryInput(body, patch = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length ||
      Object.keys(body).some(key => !Object.hasOwn(inventoryFields, key) && key !== 'image_base64' &&
        (patch || key !== 'harvest_cycle_id'))) throw new HttpError(400, 'Unexpected inventory fields.');
  const keys = Object.keys(inventoryFields).filter(key => (!patch || Object.hasOwn(body, key)) &&
    !(key === 'image_url' && Object.hasOwn(body, 'image_base64')));
  const fields = keys.map(field => [field === 'price_per_unit' ? 'price_paise' : field, inventoryFields[field](body[field])]);
  if (Object.hasOwn(body, 'image_base64')) {
    if (body.image_url) throw new HttpError(400, 'Choose one photo or a photo link.');
    const { bytes, mimeType, extension } = await prepareImageUpload(body.image_base64);
    const origin = URL.parse(process.env.HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN);
    if (origin?.protocol !== 'https:') throw new HttpError(503, 'Photo hosting is unavailable. Use a photo link or try again later.');
    const key = randomUUID();
    fields.push(['photo_key', key], ['photo_bytes', bytes], ['photo_mime', mimeType],
      ['image_url', origin.origin + '/api/marketplace/photos/' + key + extension]);
  }
  return fields;
}

function inventoryItem(row) {
  return { id: row.id, farmer_id: row.farmer_id, name: row.name, description: row.description, category: row.category,
    quantity: row.quantity, unit: row.unit, price_per_unit: row.price_paise / 100, currency: 'INR', image_url: row.image_url,
    has_photo: !!row.photo_key, harvest_cycle_id: row.harvest_cycle_id,
    is_listed: row.listed_at !== null, listing_id: row.listing_id, created_at: row.created_at, updated_at: row.updated_at };
}

// Notification 10/2025-Central Tax (Rate), entries 28 and 31 (fresh or chilled).
// Only label the plain fresh vegetables sold by weight. Never infer an exemption
// from a category alone, e.g. tomato sauce, seedlings or a prepared salad.
function exemptHsn(row) {
  if (row.is_demo || row.category?.toLowerCase() !== 'vegetables' ||
      !/^(?:kg|kilogram|g)$/i.test(row.unit) || row.description?.trim()) return null;
  if (/^(?:fresh )?tomato(?:es)?$/i.test(row.name)) return '0702';
  if (/^(?:fresh )?lettuce$/i.test(row.name)) return '0705';
  return null;
}

function listingDetails(row) {
  const until = row.price_dropped_at && new Date(row.price_dropped_at).getTime() + 7 * 86400000;
  const reduced = until > Date.now() && row.previous_price_paise > row.price_paise;
  return { id: row.listing_id, inventory_id: row.id, farmer_id: row.farmer_id, title: row.name, description: row.description,
    ...(row.is_demo && { is_demo: true }),
    ...(reduced && { previous_price: row.previous_price_paise / 100, deal_until: new Date(until).toISOString() }),
    exempt_hsn: exemptHsn(row), category: row.category, price: row.price_paise / 100, price_per_unit: row.price_paise / 100, currency: 'INR',
    unit: row.unit, stock: row.quantity, image_url: row.image_url, is_active: true, farmer_name: row.farmer_name,
    farmer_rating: 0, created_at: row.listed_at, updated_at: row.updated_at };
}

function requireRow(row, name) {
  if (!row) throw new HttpError(404, `${name} was not found.`);
  return row;
}

function orderInput(body) {
  const fields = ['listing_id', 'quantity', 'shipping_address', 'shipping_city', 'shipping_state', 'shipping_pincode', 'notes', 'idempotency_key', 'expected_unit_price'];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !fields.includes(key))) {
    throw new HttpError(400, 'Unexpected order fields.');
  }
  return {
    listingId: uuid(body.listing_id, 'listing ID'), quantity: quantity(body.quantity),
    address: text(body.shipping_address, 'shipping address', 500), city: text(body.shipping_city, 'shipping city', 100),
    state: text(body.shipping_state, 'shipping state', 100), pincode: text(body.shipping_pincode, 'shipping pincode', 20),
    notes: text(body.notes, 'order notes', 2000, true) || null, key: uuid(body.idempotency_key, 'order retry key'),
    ...(Object.hasOwn(body, 'expected_unit_price') && { expectedUnitPrice: moneyInPaise(body.expected_unit_price) }),
  };
}

// The current COD order stores exactly quantity × unit price. No extra charges are collected.
export const checkoutTerms = Object.freeze({
  tax_added_paise: 0, delivery_paise: 0, handling_paise: 0, minimum_order_paise: 0,
});

const statusTransitions = {
  pending: ['confirmed', 'cancelled'], confirmed: ['processing', 'cancelled'], processing: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered'], delivered: [], cancelled: [],
};

function orderResult(row, tracking = []) {
  const item = { order_id: row.id, seller_id: row.seller_id, listing_id: row.listing_id, inventory_id: row.inventory_id,
    product_name: row.product_name, product_description: row.product_description, unit: row.unit, quantity: row.quantity,
    price_per_unit: row.price_paise / 100, total_price: row.price_paise * row.quantity / 100, created_at: row.created_at };
  return { id: row.id, customer_id: row.customer_id, seller_id: row.seller_id, seller_ids: [row.seller_id], status: row.status,
    grower_paise: row.grower_paise, platform_paise: row.platform_paise, payout_status: row.payout_status, reconciled_at: row.reconciled_at,
    exempt_hsn: row.exempt_hsn, payment_method: row.payment_method ?? 'COD', charges: checkoutTerms, total_amount: item.total_price, currency: 'INR', shipping_address: row.shipping_address,
    shipping_city: row.shipping_city, shipping_state: row.shipping_state, shipping_pincode: row.shipping_pincode,
    notes: row.notes, created_at: row.created_at, updated_at: row.updated_at, items: [item], tracking };
}

async function transaction(pool, work) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { releaseError = rollbackError; }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

async function readOrder(client, row) {
  const { rows } = await client.query(`SELECT order_id, status, updated_by, notes, created_at
    FROM hygrow_market_order_tracking WHERE order_id = $1 ORDER BY created_at, status`, [row.id]);
  return orderResult(row, rows);
}

async function readOrderRetry(client, customer, key, hash) {
  const { rows } = await client.query('SELECT * FROM hygrow_market_orders WHERE customer_id = $1 AND idempotency_key = $2', [customer, key]);
  const order = rows[0];
  if (order && order.request_hash !== hash) throw new HttpError(409, 'This retry key already belongs to another order request.');
  return order;
}

function cartInputs(body) {
  const shipping = ['shipping_address', 'shipping_city', 'shipping_state', 'shipping_pincode'];
  const fields = ['listing_id', 'quantity', 'expected_unit_price', 'idempotency_key'];
  if (!Array.isArray(body?.items) || !body.items.length || body.items.length > 100 ||
      Object.keys(body).some(key => key !== 'items' && !shipping.includes(key))) {
    throw new HttpError(400, 'Supply delivery details and 1 to 100 cart items.');
  }
  const { items, ...delivery } = body;
  const ids = new Set();
  const keys = new Set();
  const inputs = items.map(line => {
    if (!line || typeof line !== 'object' || Array.isArray(line) || Object.keys(line).some(key => !fields.includes(key))
        || !Object.hasOwn(line, 'expected_unit_price')) throw new HttpError(400, 'Invalid cart item.');
    const input = orderInput({ ...delivery, ...line });
    input.listingId = input.listingId.toLowerCase();
    input.key = input.key.toLowerCase();
    if (ids.has(input.listingId) || keys.has(input.key)) throw new HttpError(400, 'Duplicate cart item or retry key.');
    ids.add(input.listingId);
    keys.add(input.key);
    return input;
  });
  // Acquire inventory locks in a consistent order across simultaneous checkouts.
  return inputs.sort((a, b) => a.listingId.localeCompare(b.listingId));
}

async function lockInventoryForOrder(client, input) {
  const { rows: candidates } = await client.query(`${activeListings} AND item.listing_id = $1 FOR UPDATE OF item`, [input.listingId]);
  return candidates[0];
}

function checkOrderInventory(candidate, input) {
  const item = requireRow(candidate, 'Listing');
  if (input.expectedUnitPrice !== undefined && input.expectedUnitPrice !== item.price_paise) {
    throw new HttpError(409, 'The price changed. Review the new price before ordering.');
  }
  if (item.quantity < input.quantity) throw new HttpError(409, 'Insufficient stock.');
  if (item.price_paise * input.quantity > 1_000_000_000) throw new HttpError(400, 'Order total is too large.');
  return item;
}

async function placeOrder(client, customer, line, hash, actor, fromCart, prepaid) {
  const { input, item, growerPaise, transferId } = line;
  const platformPaise = growerPaise == null ? null : item.price_paise * input.quantity - growerPaise;
  const payoutStatus = prepaid ? (transferId ? 'pending' : null) : 'manual';
  const { rows } = await client.query(`INSERT INTO hygrow_market_orders (id, customer_id, seller_id, inventory_id, listing_id,
      idempotency_key, request_hash, product_name, product_description, unit, quantity, price_paise, shipping_address,
      shipping_city, shipping_state, shipping_pincode, notes, exempt_hsn, payment_method,
      grower_paise, platform_paise, payout_status, route_transfer_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
    ON CONFLICT (customer_id, idempotency_key) DO NOTHING RETURNING *`,
  [randomUUID(), customer, item.farmer_id, item.id, item.listing_id, input.key, hash, item.name, item.description,
    item.unit, input.quantity, item.price_paise, input.address, input.city, input.state, input.pincode, input.notes, exemptHsn(item),
    prepaid ? 'Razorpay' : 'COD', growerPaise, platformPaise, payoutStatus, transferId]);
  if (!rows.length) {
    const existing = await readOrderRetry(client, customer, input.key, hash);
    if (!existing) throw new HttpError(409, 'The order could not be resolved. Retry with the same key.');
    return readOrder(client, existing);
  }
  const order = rows[0];
  if (!prepaid) await client.query('UPDATE hygrow_market_inventory SET quantity = quantity - $2, updated_at = now() WHERE id = $1',
    [item.id, input.quantity]);
  if (fromCart) await client.query('DELETE FROM hygrow_market_cart WHERE customer_id = $1 AND listing_id = $2 AND quantity = $3',
    [customer, input.listingId, input.quantity]);
  await addTracking(client, order.id, 'pending', actor ?? customer, prepaid ? 'Razorpay payment captured.' : 'Order placed.');
  return readOrder(client, order);
}

function addTracking(client, id, status, actor, notes) {
  return client.query(`INSERT INTO hygrow_market_order_tracking (order_id, status, updated_by, notes, created_at)
    VALUES ($1, $2, $3, $4, clock_timestamp())`,
    [id, status, actor, notes]);
}

export function createPostgresMarketplace(pool, razorpay) {
  const onlinePayments = razorpay?.routeEnabled === true;
  const marketListing = row => ({ ...listingDetails(row), online_payment: onlinePayments && row.payout_ready === true });
  const ownedInventory = 'WHERE id = $1 AND farmer_id = $2 AND archived_at IS NULL';
  const cartItems = async (client, owner) => (await client.query(
    'SELECT listing_id AS id, title, quantity FROM hygrow_market_cart WHERE customer_id = $1 ORDER BY listing_id', [owner],
  )).rows;
  const putCartLine = (client, owner, listingId, count, merge) => client.query(
    `INSERT INTO hygrow_market_cart (customer_id, listing_id, title, quantity)
     SELECT $1, catalog.listing_id, catalog.name, $3 FROM (${publicListings}) AS catalog
     WHERE catalog.listing_id = $2 AND catalog.quantity >= $3
     ON CONFLICT (customer_id, listing_id) ${merge ? 'DO NOTHING' : 'DO UPDATE SET quantity = EXCLUDED.quantity'}
     RETURNING listing_id`, [owner, listingId, count]);
  async function paymentResult(checkout, client = pool) {
    const payable = checkout.status === 'pending' && onlinePayments && checkout.route_key_id === razorpay.keyId &&
      checkout.gateway_id.startsWith('order_') && await payoutStillApproved(client, checkout.lines);
    return {
      id: checkout.id, status: checkout.status, amount: checkout.amount_paise,
      ...(payable && { order_id: checkout.gateway_id, currency: 'INR', keyId: razorpay.keyId }),
      ...(checkout.status === 'paid' && { orderIds: checkout.order_ids }),
    };
  }
  function requireRazorpay() {
    if (!razorpay) throw new HttpError(503, 'Online payment is unavailable.');
  }
  async function ensureNoPendingPayment(client, owner) {
    await client.query('SELECT uid FROM hygrow_accounts WHERE uid = $1 FOR NO KEY UPDATE', [owner]);
    const { rowCount } = await client.query(
      "SELECT 1 FROM hygrow_market_payment_checkouts WHERE customer_id = $1 AND status = 'pending'", [owner]);
    if (rowCount) throw new HttpError(409, 'Finish or wait for the existing Razorpay checkout before placing another order.');
  }
  async function placeCashOrders(customer, inputs, hash, actor, fromCart) {
    return transaction(pool, async client => {
      // Lock this buyer before retry checks so concurrent requests cannot reuse a key.
      await ensureNoPendingPayment(client, customer);
      const orders = [];
      for (const input of inputs) {
        const prior = await readOrderRetry(client, customer, input.key, hash);
        if (prior) orders.push(await readOrder(client, prior));
      }
      if (orders.length === inputs.length) return orders;
      if (orders.length) throw new HttpError(409, 'Some items were already ordered. Check your orders.');
      const lines = [];
      for (const input of inputs) {
        lines.push({ input, item: checkOrderInventory(await lockInventoryForOrder(client, input), input) });
      }
      allocateShares(lines);
      for (const line of lines) orders.push(await placeOrder(client, customer, line, hash, actor, fromCart, false));
      return orders;
    });
  }
  async function reconcilePayment(checkout, verifiedPaymentId) {
    if (checkout.status !== 'pending') return paymentResult(checkout);
    const outcome = await razorpay.inspect(checkout, verifiedPaymentId);
    if (outcome.status === 'pending') return paymentResult(checkout);
    return transaction(pool, async client => {
      const { rows: [locked] } = await client.query('SELECT * FROM hygrow_market_payment_checkouts WHERE id = $1 FOR UPDATE', [checkout.id]);
      if (!locked) throw new HttpError(404, 'Checkout was not found.');
      if (locked.status !== 'pending') return paymentResult(locked);
      const orderIds = [];
      for (const line of locked.lines) {
        const { input, item } = line;
        if (outcome.status === 'paid') {
          const order = await placeOrder(client, locked.customer_id, line, locked.request_hash, locked.actor_id, locked.from_cart, true);
          orderIds.push(order.id);
        } else {
          await client.query('UPDATE hygrow_market_inventory SET quantity = quantity + $2, updated_at = now() WHERE id = $1',
            [item.id, input.quantity]);
        }
      }
      await client.query('DELETE FROM hygrow_market_payment_holds WHERE checkout_id = $1', [locked.id]);
      const { rows: [updated] } = await client.query(`UPDATE hygrow_market_payment_checkouts SET
        status = $2, payment_id = $3, order_ids = $4, lines = '[]' WHERE id = $1 RETURNING *`,
      [locked.id, outcome.status, outcome.paymentId ?? null, orderIds]);
      return paymentResult(updated);
    });
  }

  return {
    onlinePayments,
    ...createPaymentSettings(pool, razorpay, { userId, transaction, uuid }),
    async refreshTransfer(admin, orderId) {
      userId(admin, 'admin');
      requireRazorpay();
      const { rows: [order] } = await pool.query(
        'SELECT route_transfer_id FROM hygrow_market_orders WHERE id = $1', [uuid(orderId, 'order ID')]);
      if (!order?.route_transfer_id) throw new HttpError(404, 'Order transfer was not found.');
      await reconcileTransfer(pool, razorpay, order.route_transfer_id);
    },
    async createPayment(user, body) {
      const owner = userId(user, 'customer');
      if (!onlinePayments) throw new HttpError(503, 'Online payment is unavailable. Choose cash on delivery.');
      const fromCart = Object.hasOwn(body ?? {}, 'items');
      const inputs = fromCart ? cartInputs(body) : [orderInput(body)];
      const hash = createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
      const { rows: [pending] } = await pool.query(
        "SELECT * FROM hygrow_market_payment_checkouts WHERE customer_id = $1 AND status = 'pending'", [owner]);
      if (pending) {
        const result = await reconcilePayment(pending);
        if (result.status !== 'expired') return { ...result, existing: pending.request_hash !== hash };
      }
      return transaction(pool, async client => {
        const { rows: [account] } = await client.query(
          "SELECT uid FROM hygrow_accounts WHERE uid = $1 AND role = 'customer' AND suspended_at IS NULL FOR UPDATE", [owner]);
        requireRow(account, 'Customer');
        const { rows: [existing] } = await client.query(
          "SELECT * FROM hygrow_market_payment_checkouts WHERE customer_id = $1 AND (status = 'pending' OR (status = 'paid' AND request_hash = $2)) ORDER BY (request_hash = $2) DESC LIMIT 1",
          [owner, hash]);
        if (existing) return { ...await paymentResult(existing, client), existing: existing.request_hash !== hash };
        const { rowCount: usedKeys } = await client.query(
          'SELECT 1 FROM hygrow_market_orders WHERE customer_id = $1 AND idempotency_key = ANY($2::uuid[]) LIMIT 1',
          [owner, inputs.map(input => input.key)]);
        if (usedKeys) throw new HttpError(409, 'This checkout was already used for an order. Check Orders before paying.');
        const lines = [];
        let amount = 0;
        for (const input of inputs) {
          if (input.expectedUnitPrice === undefined) throw new HttpError(400, 'Review the latest item price before paying.');
          const item = checkOrderInventory(await lockInventoryForOrder(client, input), input);
          amount += item.price_paise * input.quantity;
          lines.push({ input, item });
          await client.query('UPDATE hygrow_market_inventory SET quantity = quantity - $2, updated_at = now() WHERE id = $1',
            [item.id, input.quantity]);
        }
        if (amount < 100) throw new HttpError(400, 'Online checkout requires at least ₹1.');
        if (amount > 1_000_000_000) throw new HttpError(400, 'Order total is too large.');
        const id = randomUUID();
        const expiresAt = Date.now() + 30 * 60_000;
        const gateway = await createSplitOrder(client, razorpay, id, amount, lines);
        const { rows: [created] } = await client.query(`INSERT INTO hygrow_market_payment_checkouts
          (id, customer_id, actor_id, request_hash, amount_paise, gateway_id, url, expires_at, lines, from_cart, route_key_id)
          VALUES ($1,$2,$2,$3,$4,$5,'',$6,$7,$8,$9) RETURNING *`,
        [id, owner, hash, amount, gateway.id, new Date(expiresAt), JSON.stringify(lines), fromCart, razorpay.keyId]);
        for (const { item } of lines) await client.query(
          'INSERT INTO hygrow_market_payment_holds (checkout_id, inventory_id) VALUES ($1,$2)', [id, item.id]);
        return paymentResult(created, client);
      });
    },
    async checkPayment(user, id) {
      const owner = userId(user, 'customer');
      requireRazorpay();
      const { rows: [checkout] } = await pool.query('SELECT * FROM hygrow_market_payment_checkouts WHERE id = $1 AND customer_id = $2',
        [uuid(id, 'checkout ID'), owner]);
      return reconcilePayment(requireRow(checkout, 'Checkout'));
    },
    async verifyPayment(user, id, body) {
      const owner = userId(user, 'customer');
      requireRazorpay();
      const { rows: [row] } = await pool.query('SELECT * FROM hygrow_market_payment_checkouts WHERE id = $1 AND customer_id = $2',
        [uuid(id, 'checkout ID'), owner]);
      const checkout = requireRow(row, 'Checkout');
      const paymentId = razorpay.verifyOrderSignature(checkout.gateway_id, body);
      if (checkout.status === 'paid' && checkout.payment_id !== paymentId) throw new HttpError(400, 'Payment does not match the captured order.');
      return reconcilePayment(checkout, paymentId);
    },
    async pendingPayment(user) {
      const owner = userId(user, 'customer');
      if (!razorpay) return null;
      const { rows: [pending] } = await pool.query(
        "SELECT * FROM hygrow_market_payment_checkouts WHERE customer_id = $1 AND status = 'pending'", [owner]);
      return pending ? paymentResult(pending) : null;
    },
    async paymentWebhook(body, signature) {
      requireRazorpay();
      const gatewayId = razorpay.webhookId(body, signature);
      if (!gatewayId) return;
      if (/^trf_[a-z0-9]+$/i.test(gatewayId)) return reconcileTransfer(pool, razorpay, gatewayId);
      const { rows: [checkout] } = await pool.query('SELECT * FROM hygrow_market_payment_checkouts WHERE gateway_id = $1', [gatewayId]);
      if (checkout) await reconcilePayment(checkout);
    },
    async reconcileExpiredPayments() {
      if (!razorpay) return;
      // A transfer webhook may arrive before order capture. Recheck unresolved
      // transfers on the existing timer and rotate failures out of the first page.
      const { rows: transfers } = await pool.query(`SELECT route_transfer_id AS id FROM hygrow_market_orders
        WHERE payout_status = 'pending' AND route_transfer_id IS NOT NULL GROUP BY route_transfer_id
        ORDER BY min(transfer_checked_at) NULLS FIRST, route_transfer_id LIMIT 20`);
      await Promise.allSettled(transfers.map(async ({ id }) => {
        await pool.query('UPDATE hygrow_market_orders SET transfer_checked_at = now() WHERE route_transfer_id = $1', [id]);
        await reconcileTransfer(pool, razorpay, id);
      }));
      const { rows } = await pool.query(`SELECT * FROM hygrow_market_payment_checkouts
        WHERE status = 'pending' AND expires_at <= now() ORDER BY expires_at LIMIT 20`);
      await Promise.allSettled(rows.map(async checkout => {
        try {
          await reconcilePayment(checkout);
        } finally {
          // Razorpay Orders can still be paid after the modal closes. Keep their
          // reservation and move their next check behind other due checkouts.
          if (checkout.gateway_id.startsWith('order_')) await pool.query(
            "UPDATE hygrow_market_payment_checkouts SET expires_at = now() + interval '15 minutes' WHERE id = $1 AND status = 'pending'",
            [checkout.id]);
        }
      }));
    },
    cart(user) { return cartItems(pool, userId(user, 'customer')); },
    async mergeCart(user, body) {
      const owner = userId(user, 'customer');
      if (!Array.isArray(body?.items) || body.items.length > 100) throw new HttpError(400, 'Invalid saved cart.');
      const lines = body.items.map(line => [uuid(line?.id, 'listing ID'), quantity(line?.quantity)]);
      return transaction(pool, async client => {
        for (const [id, count] of lines.sort(([a], [b]) => a.localeCompare(b))) await putCartLine(client, owner, id, count, true);
        return cartItems(client, owner);
      });
    },
    async setCartLine(user, id, count) {
      const owner = userId(user, 'customer');
      const listingId = uuid(id, 'listing ID');
      return transaction(pool, async client => {
        if (count === 0) await client.query('DELETE FROM hygrow_market_cart WHERE customer_id = $1 AND listing_id = $2', [owner, listingId]);
        else {
          const result = await putCartLine(client, owner, listingId, quantity(count), false);
          if (!result.rows.length) throw new HttpError(409, 'This quantity is no longer available.');
        }
        return cartItems(client, owner);
      });
    },
    async listings() {
      const { rows } = await pool.query(`${publicListings} ORDER BY is_demo, listed_at DESC, listing_id LIMIT 100`);
      return rows.map(marketListing);
    },

    async listingsForFarmer(user) {
      const { rows } = await pool.query(
        activeListings + ' AND item.farmer_id = $1 ORDER BY listed_at DESC, listing_id LIMIT 100',
        [userId(user, 'farmer')]);
      return rows.map(marketListing);
    },

    async listing(id) {
      const { rows } = await pool.query(`SELECT * FROM (${publicListings}) AS catalog WHERE listing_id = $1 ORDER BY is_demo LIMIT 1`, [uuid(id, 'listing ID')]);
      return marketListing(requireRow(rows[0], 'Listing'));
    },

    async inventory(user, itemId) {
      const farmerId = userId(user, 'farmer');
      if (itemId !== undefined) {
        const { rows } = await pool.query(`SELECT ${inventoryColumns} FROM hygrow_market_inventory ${ownedInventory}`,
          [uuid(itemId, 'inventory ID'), farmerId]);
        return [inventoryItem(requireRow(rows[0], 'Inventory item'))];
      }
      const { rows } = await pool.query(`SELECT ${inventoryColumns} FROM hygrow_market_inventory
        WHERE farmer_id = $1 AND archived_at IS NULL ORDER BY created_at DESC, id LIMIT 200`, [farmerId]);
      return rows.map(inventoryItem);
    },

    async inventoryPhoto(user, id) {
      const { rows } = await pool.query(`SELECT photo_bytes, photo_mime FROM hygrow_market_inventory
        ${ownedInventory} AND photo_key IS NOT NULL`, [uuid(id, 'inventory ID'), userId(user, 'farmer')]);
      return requireRow(rows[0], 'Photo');
    },

    async listingPhoto(key) {
      const { rows } = await pool.query(`SELECT photo_bytes, photo_mime FROM hygrow_market_inventory item
        JOIN hygrow_accounts farmer ON farmer.uid = item.farmer_id AND farmer.role = 'farmer' AND farmer.suspended_at IS NULL
        WHERE item.photo_key = $1 AND item.listed_at IS NOT NULL AND item.archived_at IS NULL AND item.quantity > 0`,
      [uuid(key, 'photo ID')]);
      return requireRow(rows[0], 'Photo');
    },

    async createInventory(user, body) {
      const farmerId = userId(user, 'farmer');
      const fields = await inventoryInput(body);
      if (body.harvest_cycle_id !== undefined) {
        const cycleId = identifier(body.harvest_cycle_id, 'crop cycle ID');
        const { rows } = await pool.query(`SELECT 1 FROM hygrow_device_records
          WHERE collection_path = $1 AND document_id = $2 AND payload ->> 'status' = 'harvested'`,
        ['users/' + farmerId + '/deviceCycles', cycleId]);
        requireRow(rows[0], 'Harvested crop');
        fields.push(['harvest_cycle_id', cycleId]);
      }
      const { rows } = await pool.query(`INSERT INTO hygrow_market_inventory (id, farmer_id, ${fields.map(([name]) => name).join(', ')})
        VALUES ($1, $2, ${fields.map((_, index) => `$${index + 3}`).join(', ')})
        ON CONFLICT (farmer_id, harvest_cycle_id) WHERE harvest_cycle_id IS NOT NULL AND archived_at IS NULL
        DO NOTHING RETURNING ${inventoryColumns}`,
      [randomUUID(), farmerId, ...fields.map(([, value]) => value)]);
      if (!rows[0]) throw new HttpError(409, 'This harvest is already in inventory. Open its batch to update it.');
      return inventoryItem(rows[0]);
    },

    async updateInventory(user, id, body, expectedUpdatedAt = null) {
      const farmerId = userId(user, 'farmer');
      const fields = await inventoryInput(body, true);
      const assignments = fields.map(([name], index) => `${name} = $${index + 3}`).join(', ');
      // Compare against the published row in the same atomic update as the new price.
      // A different product or unit must never inherit another item's comparison price.
      const param = key => {
        const index = fields.findIndex(([field]) => field === key);
        return index < 0 ? key : '$' + (index + 3);
      };
      const price = param('price_paise');
      // Without an explicit cast PostgreSQL infers text for the comparison but varchar for SET.
      const reset = ['name', 'category', 'unit']
        .filter(key => fields.some(([field]) => field === key))
        .map(key => key + ' IS DISTINCT FROM ' + param(key) + '::varchar')
        .join(' OR ') || 'FALSE';
      const history = (prior, value) => `CASE
        WHEN listed_at IS NULL OR quantity = 0 OR ${param('quantity')} = 0 OR ${reset} THEN NULL
        WHEN ${price} < price_paise THEN ${value}
        WHEN ${price} = price_paise THEN ${prior}
        ELSE NULL END`;
      const values = [uuid(id, 'inventory ID'), farmerId, ...fields.map(([, value]) => value)];
      const expected = expectedUpdatedAt ? ` AND date_trunc('milliseconds', updated_at) = $${values.push(expectedUpdatedAt)}::timestamptz` : '';
      const clearPhoto = Object.hasOwn(body, 'image_url') && !Object.hasOwn(body, 'image_base64')
        ? ['photo_key', 'photo_bytes', 'photo_mime'].map(key =>
          `${key} = CASE WHEN image_url IS NOT DISTINCT FROM ${param('image_url')}::varchar THEN ${key} ELSE NULL END,`).join(' ') : '';
      const priceGuard = body.price_per_unit === 0 ? ' AND listed_at IS NULL' : '';
      const { rows } = await pool.query(`UPDATE hygrow_market_inventory SET ${assignments}, ${clearPhoto} updated_at = now(),
        previous_price_paise = ${history('previous_price_paise', 'price_paise')},
        price_dropped_at = ${history('price_dropped_at', 'now()')}
        ${ownedInventory}${expected}${priceGuard} RETURNING ${inventoryColumns}`, values);
      if (!rows[0] && priceGuard) throw new HttpError(409, 'Refresh your inventory. Listed items need a selling price.');
      if (!rows[0] && expectedUpdatedAt) throw new HttpError(409, 'This inventory item changed. Review a new preview.');
      return inventoryItem(requireRow(rows[0], 'Inventory item'));
    },

    async archiveInventory(user, id) {
      const { rows } = await pool.query(`UPDATE hygrow_market_inventory SET listed_at = NULL, archived_at = now(), updated_at = now()
        ${ownedInventory} RETURNING id`, [uuid(id, 'inventory ID'), userId(user, 'farmer')]);
      requireRow(rows[0], 'Inventory item');
    },

    async publishListing(user, id, expectedUpdatedAt = null) {
      const farmerId = userId(user, 'farmer');
      const inventoryId = uuid(id, 'inventory ID');
      const available = await pool.query(`SELECT quantity, price_paise FROM hygrow_market_inventory ${ownedInventory}`, [inventoryId, farmerId]);
      if (requireRow(available.rows[0], 'Inventory item').quantity <= 0) throw new HttpError(409, 'Add stock before listing this item.');
      if (available.rows[0].price_paise <= 0) throw new HttpError(409, 'Set a selling price before listing this item.');
      const values = [inventoryId, farmerId, randomUUID()];
      const expected = expectedUpdatedAt ? ` AND date_trunc('milliseconds', updated_at) = $${values.push(expectedUpdatedAt)}::timestamptz` : '';
      const { rows } = await pool.query(`WITH item AS (
          UPDATE hygrow_market_inventory SET listing_id = coalesce(listing_id, $3), listed_at = coalesce(listed_at, now()), updated_at = now()
          ${ownedInventory} AND quantity > 0 AND price_paise > 0${expected} RETURNING ${inventoryColumns}
        ) SELECT item.*, farmer.name AS farmer_name, ${payoutReady} FROM item JOIN hygrow_accounts AS farmer ON farmer.uid = item.farmer_id
          AND farmer.role = 'farmer'`, values);
      if (!rows[0] && expectedUpdatedAt) throw new HttpError(409, 'This inventory item changed. Review a new preview.');
      return marketListing(requireRow(rows[0], 'Inventory item'));
    },

    async unpublishListing(user, id, expectedUpdatedAt = null) {
      const values = [uuid(id, 'inventory ID'), userId(user, 'farmer')];
      const expected = expectedUpdatedAt ? ` AND date_trunc('milliseconds', updated_at) = $${values.push(expectedUpdatedAt)}::timestamptz` : '';
      const { rows } = await pool.query(`UPDATE hygrow_market_inventory SET listed_at = NULL, previous_price_paise = NULL, price_dropped_at = NULL, updated_at = now()
        ${ownedInventory}${expected} RETURNING id`, values);
      if (!rows[0] && expectedUpdatedAt) throw new HttpError(409, 'This inventory item changed. Review a new preview.');
      requireRow(rows[0], 'Inventory item');
    },

    async orders(user) {
      const owner = userId(user);
      const participant = user.role === 'farmer' ? 'seller_id' : 'customer_id';
      const { rows } = await pool.query(`SELECT * FROM hygrow_market_orders WHERE ${participant} = $1
        ORDER BY created_at DESC, id LIMIT 100`, [owner]);
      return rows.map(order => orderResult(order));
    },

    async order(user, id) {
      const owner = userId(user);
      const participant = user.role === 'farmer' ? 'seller_id' : 'customer_id';
      const { rows } = await pool.query(`SELECT * FROM hygrow_market_orders WHERE id = $1 AND ${participant} = $2`,
        [uuid(id, 'order ID'), owner]);
      return readOrder(pool, requireRow(rows[0], 'Order'));
    },

    async createOrder(user, body, actor) {
      const customer = userId(user, 'customer');
      const input = orderInput(body);
      const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
      const [order] = await placeCashOrders(customer, [input], hash, actor, false);
      return order;
    },

    async createCartOrders(user, body, actor) {
      const customer = userId(user, 'customer');
      const inputs = cartInputs(body);
      // Bind every retry key to the complete basket. No retry can silently add or remove a line.
      const hash = createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
      return placeCashOrders(customer, inputs, hash, actor, true);
    },

    async updateOrderStatus(user, id, body, adminActor) {
      const actor = userId(user);
      const orderId = uuid(id, 'order ID');
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['status', 'notes'].includes(key)) ||
          typeof body.status !== 'string' || !Object.hasOwn(statusTransitions, body.status)) throw new HttpError(400, 'Invalid order status.');
      const notes = text(body.notes, 'tracking notes', 2000, true) || null;
      const participant = user.role === 'farmer' ? 'seller_id' : 'customer_id';
      return transaction(pool, async client => {
        const { rows: existing } = await client.query(`SELECT * FROM hygrow_market_orders
          WHERE id = $1 AND ${participant} = $2 FOR UPDATE`, [orderId, actor]);
        const order = requireRow(existing[0], 'Order');
        if (!adminActor && user.role === 'customer' && body.status !== 'cancelled') throw new HttpError(403, 'A customer can only cancel a pending order.');
        if (order.status === body.status) return readOrder(client, order);
        if (order.payment_method === 'Razorpay' && body.status === 'cancelled') {
          throw new HttpError(409, 'Contact support to cancel and refund this prepaid order.');
        }
        if (!adminActor && user.role === 'customer' && order.status !== 'pending') throw new HttpError(403, 'A customer can only cancel a pending order.');
        if (!statusTransitions[order.status].includes(body.status)) throw new HttpError(409, 'Invalid order status transition.');
        if (body.status === 'cancelled') {
          await client.query('UPDATE hygrow_market_inventory SET quantity = quantity + $2, updated_at = now() WHERE id = $1',
            [order.inventory_id, order.quantity]);
        }
        const { rows } = await client.query('UPDATE hygrow_market_orders SET status = $2, updated_at = clock_timestamp() WHERE id = $1 RETURNING *',
          [orderId, body.status]);
        await addTracking(client, orderId, body.status, adminActor ?? actor, notes);
        return readOrder(client, rows[0]);
      });
    },
  };
}
