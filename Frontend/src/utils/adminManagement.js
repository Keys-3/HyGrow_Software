export const managementSections = {
  accounts: ['Accounts', 'Search name, email or account ID', ['farmer', 'customer', 'active', 'suspended', 'unverified']],
  devices: ['Devices', 'Search device, crop or grower', ['growing', 'idle', 'unreported']],
  crops: ['Crops', 'Search crop, device name or grower', ['active', 'harvested', 'ended']],
  inventory: ['Inventory', 'Search produce or grower', ['listed', 'unlisted', 'sold_out', 'paused']],
  orders: ['Orders', 'Search order ID, produce or account', ['open', 'pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered', 'cancelled']],
  activity: ['Activity', 'Search admin, account or action', ['access', 'profile', 'workspace', 'delete']],
};

const labels = {
  all: 'All', farmer: 'Growers', customer: 'Customers', unreported: 'No reports', delete: 'Deletions',
  sold_out: 'Out of stock', out_for_delivery: 'Out for delivery', workspace: 'Operations',
};
export const managementLabel = value => labels[value] ?? value.charAt(0).toUpperCase() + value.slice(1);
export const accountRole = role => role === 'farmer' ? 'Grower' : 'Customer';

const activityNames = {
  suspend: 'Access suspended', restore: 'Access restored', revoke: 'Sessions revoked',
  profile: 'Profile updated', addresses: 'Delivery addresses updated', delete: 'Account deleted', patch_device: 'Device renamed',
  patch_order: 'Order status updated', post_listing: 'Listing published', delete_listing: 'Listing removed',
  post_inventory: 'Stock added', patch_inventory: 'Stock updated', delete_inventory: 'Stock archived',
  post_crop: 'Crop activity added', patch_crop: 'Crop details updated', delete_crop: 'Crop record removed',
  post_conversation: 'Chat message added', patch_conversation: 'Chat renamed', delete_conversation: 'Chat deleted',
};

export function managementRecord(section, item) {
  const { id, title, detail, account, status, updated, pricePaise } = item;
  const date = updated == null ? '' : new Date(updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const price = pricePaise == null ? '' : '₹' + (pricePaise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  switch (section) {
    case 'accounts':
      return { title, subtitle: detail, info: join(accountRole(account.role), !item.verified && 'Unverified email', 'Joined ' + date) };
    case 'devices':
      return { title, subtitle: join(account.name, id), info: join(detail, date && 'Last seen ' + date), href: '/dashboard' };
    case 'crops':
      return { title, subtitle: join(account.name, detail), info: 'Started ' + date,
        href: { pathname: '/plant-log', params: { deviceId: item.deviceId, cycleId: id, mode: 'paired' } } };
    case 'inventory':
      return { title, subtitle: account.name, info: join(detail, price + ' per unit'),
        href: { pathname: '/inventory/edit', params: { inventoryId: id } } };
    case 'orders':
      return { title: '#' + id.slice(0, 8).toUpperCase() + ' · ' + title, subtitle: join(account.name, account.role === 'farmer' && item.buyer),
        info: join(detail, price, date), href: { pathname: '/orders/[orderId]', params: { orderId: id } } };
    case 'activity':
      return { title: activityNames[title] ?? managementLabel(status), subtitle: (item.actor || 'Administrator') + ' → ' + item.target,
        info: join(detail && managementLabel(detail), new Date(updated).toLocaleString()) };
  }
}
