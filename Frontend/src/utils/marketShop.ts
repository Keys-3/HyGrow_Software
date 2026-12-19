export type Product = {
  online_payment?: boolean;
  id: string; title: string; category: string; farmer_name?: string; farmer_id?: string | null; unit: string;
  exempt_hsn?:string | null; is_demo?: boolean; price: number; stock: number; image_url?: string | null; previous_price?: number; deal_until?: string;
};
export type BasketLine = { id: string; title: string; quantity: number };
export const orderOptions = ['Featured', 'Price low to high', 'Price high to low'] as const;
export const dealLabels = { drops:'Price drops', small:'Under ₹50', medium:'₹50–₹100' };
export const defaultSearch = {
  query: '', category: '', sort: 0,
  deal: '' as keyof typeof dealLabels | '',
};
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const money = (price: number) => rupees.format(price);
export const unitName = (unit: string) => unit?.replace(/^per\s+/i, '') || 'unit';

export function deliveryLocation(city?: string, state?: string, pincode?: string) {
  const last = city?.split(',').at(-1)?.trim().toLowerCase();
  const region = state?.trim().toLowerCase() === last ? undefined : state;
  return [city, region, pincode].filter(Boolean).join(', ');
}

export type CheckoutTerms = {
  tax_added_paise:number; delivery_paise:number; handling_paise:number; minimum_order_paise:number;
  online_payment?: boolean;
};

export function checkoutAmounts(subtotal:number, charges?:CheckoutTerms) {
  // Older servers returned item-only totals without the breakdown.
  const tax = charges?.tax_added_paise ?? 0;
  const delivery = charges?.delivery_paise ?? 0;
  const handling = charges?.handling_paise ?? 0;
  const minimum = charges?.minimum_order_paise ?? 0;
  const items = Math.round(subtotal * 100);
  return {
    tax:tax/100, delivery:delivery/100, handling:handling/100, minimum:minimum/100,
    total:(items+tax+delivery+handling)/100, remaining:Math.max(0, minimum-items)/100,
  };
}

export function cartSummary(items: BasketLine[], catalog: Product[], now = Date.now()) {
  const lines = items.map(item => {
    const product = catalog.find(p => p.id === item.id && p.stock > 0);
    const unitPrice = product ? Math.round(product.price * 100) : 0;
    return { ...item, product, amount: unitPrice * item.quantity / 100 };
  });
  const payable = lines.flatMap(line => line.product && !line.product.is_demo ? [{ ...line, product:line.product }] : []);
  let units = 0, cost = 0, savings = 0;
  for (const { product, quantity } of payable) {
    const price = Math.round(product.price * 100);
    const prior = priorPrice(product, now);
    units += quantity;
    cost += quantity * price;
    if (prior) savings += quantity * (Math.round(prior * 100) - price);
  }
  const blocked = lines.some(({ quantity, product }) => !product || (!product.is_demo && quantity > Math.min(product.stock, 10000)));
  return { lines, payable, units, total:cost / 100, savings:savings / 100, blocked };
}

export function packSize(unit: string) {
  const size = unitName(unit);
  return /^(kg|kilogram|g|litre|l|piece|pc|pack|bunch|box|unit)$/i.test(size) ? '1 ' + size : size;
}

// Keep a single result at the same size as a full row, including at desktop zoom.
export const catalogWidth = 1504;
export const railWidth = 205;

export function marketLayout(width: number) {
  const sidebar = width >= 960;
  const content = Math.min(catalogWidth, width) - (sidebar ? railWidth + 44 : 0);
  const columns = content >= 1070 ? 5 : content >= 850 ? 4 : content >= 640 ? 3 : content >= 480 ? 2 : 1;
  return { sidebar, columns, compact: content / columns < 214 };
}

export function matchesOrderStatus(value: string | undefined, filter: string) {
  const status = (value || 'pending').toLowerCase();
  const current = status === 'shipped' ? 'out_for_delivery' : status;
  if (filter === 'active') return ['pending', 'confirmed', 'processing', 'out_for_delivery'].includes(current);
  return filter === 'all' || filter === current;
}

export function priorPrice(item: Product, now = Date.now()) {
  return item.previous_price && item.previous_price > item.price && item.deal_until && Date.parse(item.deal_until) > now
    ? item.previous_price : undefined;
}

// Suggestions use current stock, never purchase histories or invented popularity.
export function relatedProduce<T extends Product>(catalog: T[], current: Product, limit: number) {
  const rank = (item: T) =>
    (item.is_demo ? 0 : 4) +
    (item.category.toLowerCase() === current.category.toLowerCase() ? 2 : 0) +
    (item.farmer_id && item.farmer_id === current.farmer_id ? 1 : 0);
  return catalog.filter(item => item.id !== current.id && item.stock > 0)
    .sort((a, b) => rank(b) - rank(a)).slice(0, limit);
}

export function searchProducts<T extends Product>(products: T[], filters: typeof defaultSearch, now = Date.now()) {
  const words = filters.query.trim().toLowerCase().split(/\s+/);
  const result = products.filter(item => {
    if (item.stock < 1) return false;
    if (filters.deal === 'small' && item.price >= 50) return false;
    if (filters.deal === 'medium' && (item.price < 50 || item.price > 100)) return false;
    if (filters.category && item.category.toLowerCase() !== filters.category.toLowerCase()) return false;
    if (filters.deal === 'drops' && !priorPrice(item, now)) return false;
    if (!words[0]) return true;
    const text = [item.title, item.category, item.farmer_name, item.unit].join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  });
  if (filters.sort) result.sort((a,b) => filters.sort === 1 ? a.price - b.price : b.price - a.price);
  return result;
}

// Only product references and counts live on the device. The server owns prices and stock.
export function restoreLines(value: string | null): BasketLine[] {
  try {
    const data = JSON.parse(value || '[]');
    if (!Array.isArray(data)) return [];
    const items = new Map<string, BasketLine>();
    for (const item of data) {
      if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]+$/i.test(item.id) ||
          typeof item.title !== 'string' || !Number.isSafeInteger(item.quantity) || item.quantity < 1) continue;
      items.set(item.id, { id: item.id, title: item.title, quantity: item.quantity });
    }
    return Array.from(items.values());
  } catch { return []; }
}

export function mergeLines(account: BasketLine[], guest: BasketLine[]) {
  return [...account, ...guest.filter(line => !account.some(existing => existing.id === line.id))];
}
