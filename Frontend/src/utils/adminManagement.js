export const managementSections = {
  overview: ['Overview', '', []],
  orders: ['Orders', 'Search order ID, produce or account', ['open', 'delayed', 'cash_due', 'issues', 'transferring', 'reconciled',
    'pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered', 'cancelled']],
  payouts: ['Payouts', 'Search grower, email or account ID', ['pending', 'approved', 'rejected']],
  accounts: ['Accounts', 'Search name, email or account ID', ['farmer', 'customer', 'active', 'suspended', 'unverified']],
  inventory: ['Inventory', 'Search produce or grower', ['listed', 'unlisted', 'sold_out', 'paused']],
  devices: ['Devices', 'Search device, crop or grower', ['growing', 'idle', 'unreported']],
  crops: ['Crops', 'Search crop, device name or grower', ['active', 'harvested', 'ended']],
  activity: ['Activity', 'Search admin, account or action', ['payments', 'access', 'profile', 'workspace', 'delete']],
};

const labels = {
  all: 'All', farmer: 'Growers', customer: 'Customers', unreported: 'No reports', delete: 'Deletions',
  sold_out: 'Out of stock', out_for_delivery: 'Out for delivery', workspace: 'Operations',
  cash_due: 'Cash due', issues: 'Transfer issues', delayed: 'Pending over 24h', transferring: 'Transfers pending',
};
export const managementLabel = value => labels[value] ?? value.charAt(0).toUpperCase() + value.slice(1);
export const accountRole = role => role === 'farmer' ? 'Grower' : 'Customer';

const activityNames = {
  payout_approved: 'Payout account approved', payout_rejected: 'Payout account declined', cash_reconciled: 'Cash reconciled',
  suspend: 'Access suspended', restore: 'Access restored', revoke: 'Sessions revoked',
  profile: 'Profile updated', addresses: 'Delivery addresses updated', delete: 'Account deleted', patch_device: 'Device renamed',
  patch_order: 'Order status updated', post_listing: 'Listing published', delete_listing: 'Listing removed',
  post_inventory: 'Stock added', patch_inventory: 'Stock updated', delete_inventory: 'Stock archived',
  post_crop: 'Crop activity added', patch_crop: 'Crop details updated', delete_crop: 'Crop record removed',
  post_conversation: 'Chat message added', patch_conversation: 'Chat renamed', delete_conversation: 'Chat deleted',
};

export function cashDue(item) {
  return item.status === 'delivered' && item.payoutStatus === 'manual' && item.paymentMethod === 'COD'
    && !item.reconciledAt && item.account?.role === 'farmer';
}

export const formatPaise = value => '₹' + (Number(value) / 100).toLocaleString('en-IN',
  { minimumFractionDigits: Number(value) % 100 ? 2 : 0, maximumFractionDigits: 2 });

export function orderPaymentLabel(item) {
  if (item.paymentMethod === 'COD') {
    if (item.status === 'cancelled') return 'Cash cancelled';
    if (cashDue(item)) return 'Cash due';
    if (item.reconciledAt) return 'Cash reconciled';
    return 'Cash on delivery';
  }
  return ({ pending: 'Transfer pending', processed: 'Transfer processed', failed: 'Transfer failed', reversed: 'Transfer reversed' })[item.payoutStatus] || 'Online';
}

export function reviewRequest(item, action, input) {
  if (action === 'cash' && cashDue(item)) return { growerPaise: item.growerPaise, platformPaise: item.platformPaise };
  const value = input.trim();
  if (action === 'approved' && item.status === 'pending' && item.verified && !item.suspended &&
      /^acc_[a-zA-Z0-9]{14}$/.test(value) && item.hint?.endsWith(value.slice(-4))) {
    return { status: action, revision: item.revision, account_id: value };
  }
  if (action === 'rejected' && ['pending', 'approved'].includes(item.status) && value && value.length <= 300) {
    return { status: action, revision: item.revision, reason: value };
  }
  return null;
}

export function managementRecord(section, item) {
  const { id, title, detail, account, status, updated, pricePaise } = item;
  const date = updated == null ? '' : new Date(updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const price = pricePaise == null ? '' : formatPaise(pricePaise);
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  switch (section) {
    case 'accounts':
      return { title, subtitle: detail, info: join(accountRole(account.role), !item.verified && 'Unverified email', 'Joined ' + date) };
    case 'payouts':
      return { title, subtitle: detail, info: join(item.hint, date, item.suspended ? 'Suspended' : !item.verified && 'Email unverified') };
    case 'devices':
      return { title, subtitle: join(account.name, id), info: join(detail, date && 'Last seen ' + date), href: '/dashboard' };
    case 'crops':
      return { title, subtitle: join(account.name, detail), info: 'Started ' + date,
        href: { pathname: '/plant-log', params: { deviceId: item.deviceId, cycleId: id, mode: 'paired' } } };
    case 'inventory':
      return { title, subtitle: account.name, info: join(detail, price + ' per unit'),
        href: { pathname: '/inventory/edit', params: { inventoryId: id } } };
    case 'overview':
    case 'orders':
      return { title: '#' + id.slice(0, 8).toUpperCase() + ' · ' + title, subtitle: join(account.name, account.role === 'farmer' && item.buyer),
        info: join(detail, price, date), payment: orderPaymentLabel(item),
        split: item.growerPaise != null && item.platformPaise != null && status !== 'cancelled'
          ? join('Grower ' + formatPaise(item.growerPaise), 'HyGrow ' + formatPaise(item.platformPaise)) : '',
        href: { pathname: '/orders/[orderId]', params: { orderId: id } } };
    case 'activity':
      return { title: activityNames[title] ?? managementLabel(status), subtitle: (item.actor || 'Administrator') + ' → ' + item.target,
        info: join(detail && managementLabel(detail), new Date(updated).toLocaleString()) };
  }
}
