export type InventorySection = 'available' | 'listed';
type StockItem = { is_listed: boolean; quantity: number; name?: string; title?: string; category?: string };
export const inventorySectionHref = (section: InventorySection) => section === 'listed' ? '/inventory/listed' : '/inventory';
export function selectInventorySection<T extends StockItem>(items: T[], section: InventorySection, filter = 'all', search = ''): T[] {
  const term = search.trim().toLowerCase();
  return items.filter(item => {
    if ((item.is_listed === true) !== (section === 'listed')) return false;
    if (filter === 'in-stock' && !(Number.isFinite(item.quantity) && item.quantity > 0)) return false;
    if (filter === 'out-of-stock' && !(Number.isFinite(item.quantity) && item.quantity <= 0)) return false;
    return !term || [item.name, item.title, item.category].some(value => value?.toLowerCase().includes(term));
  });
}
