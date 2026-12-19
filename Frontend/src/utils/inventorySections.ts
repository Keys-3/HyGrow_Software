export type InventorySection = 'available' | 'listed';
type StockItem = { is_listed: boolean; quantity: number; name?: string; title?: string; category?: string };
export const inventorySectionHref = (section: InventorySection) => section === 'listed' ? '/inventory/listed' : '/inventory';
export function harvestsToRecord<T extends { id: string; status: string; endedAt?: string | number | null }>(
  cycles: T[], inventory: { harvest_cycle_id?: string | null }[],
): T[] {
  const recorded = new Set(inventory.map(item => item.harvest_cycle_id));
  return cycles.filter(cycle => cycle.status === 'harvested' && !recorded.has(cycle.id))
    .sort((a, b) => new Date(b.endedAt ?? 0).getTime() - new Date(a.endedAt ?? 0).getTime());
}

export function inventoryPricePaise(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const paise = Math.round(Number(value) * 100);
  return paise > 0 && paise <= 1_000_000_000 ? paise : null;
}

export function inventoryProceeds(rawPrice: string, count: string) {
  const paise = inventoryPricePaise(rawPrice);
  const quantity = Number(count);
  if (!paise || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1_000_000) return null;
  const value = paise * quantity;
  const grower = Math.round(value * 0.8);
  return { value: value / 100, grower: grower / 100, platform: (value - grower) / 100 };
}

const rupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const rupeesWithPaise = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const inventoryMoney = (value: number) => '₹' + (Number.isInteger(value) ? rupees : rupeesWithPaise).format(value);
export function inventoryQuantity(value: number, unit: string) {
  const plural = value !== 1 && ['piece', 'bundle', 'tray', 'pack', 'set'].includes(unit);
  return value.toLocaleString('en-IN') + ' ' + unit + (plural ? 's' : '');
}
export function inventoryDate(value?: string | number | null) {
  if (value == null || !Number.isFinite(new Date(value).getTime())) return '';
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function selectInventorySection<T extends StockItem>(items: T[], section: InventorySection, filter = 'all', search = ''): T[] {
  const term = search.trim().toLowerCase();
  return items.filter(item => {
    if ((item.is_listed === true) !== (section === 'listed')) return false;
    if (filter === 'in-stock' && !(Number.isFinite(item.quantity) && item.quantity > 0)) return false;
    if (filter === 'out-of-stock' && !(Number.isFinite(item.quantity) && item.quantity <= 0)) return false;
    return !term || [item.name, item.title, item.category].some(value => value?.toLowerCase().includes(term));
  });
}
