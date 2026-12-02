import type { UserRole } from '../store/slices/authSlice';
import type { SettingsSlice } from '../store/slices/settingsSlice';

type Features = SettingsSlice['farmerFeatures'] | undefined;
const usesCoolifyAccounts = process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND !== 'firebase';
export const userProfileHref = '/settings?section=account';

const primaryNavigation = [
  { key: 'dashboard', name: 'Dashboard', href: '/dashboard', description: 'Live sensor readings and device status' },
  { key: 'ai', name: 'AI Tools', href: '/ai', description: 'Crop advice, disease scans and harvest estimates' },
  { key: 'plants', name: 'Plant Logs', href: '/plants', description: 'Crop photos, observations and sensor trends' },
  { key: 'inventory', name: 'Inventory', href: '/inventory', description: 'Manage stock, pricing and marketplace listings' },
  { key: 'market', name: 'Marketplace', href: '/market', description: 'Browse published produce' },
  { key: 'cart', name: 'Cart', href: '/market/cart', description: 'Review items and check out' },
  { key: 'orders', name: 'Orders', href: '/orders', description: 'Manage purchases, payments and fulfillment' },
  { key: 'settings', name: 'Settings', href: '/settings', description: 'Preferences and device setup' },
] as const;

type PrimaryDestination = (typeof primaryNavigation)[number];

export function isPrimarySectionRoot(pathname: string) {
  return pathname === '/inventory/listed' || primaryNavigation.some(destination => destination.href === pathname);
}

export function getPrimaryNavigation(role: UserRole, features?: Features) {
  return primaryNavigation.filter(({ key }) => {
    if (key === 'cart') return role === 'customer';
    if (role === 'admin') return true;
    if (role === 'customer') return key === 'market' || key === 'orders' || key === 'settings';
    return role === 'farmer' && key !== 'market' && key !== 'orders' && (key !== 'ai' || usesCoolifyAccounts || features?.aiTools?.enabled);
  });
}

export function isPrimaryDestinationActive(destination: PrimaryDestination, pathname: string, role?: UserRole) {
  const path = pathname.split('/')[1];
  if (destination.key === 'cart') return pathname === destination.href;
  if (destination.key === 'market') return path === 'market' && (pathname !== '/market/cart' || role !== 'customer');
  if (destination.key === 'inventory') return path === 'inventory' || (path === 'orders' && role === 'farmer');
  if (destination.key === 'orders') return path === 'orders' && (role === 'customer' || role === 'admin');
  if (destination.key === 'plants') return ['plants', 'plant-log', 'plant-start', 'plant-photo', 'analytics'].includes(path);
  if (destination.key === 'settings') return ['settings', 'manage-devices', 'device-thresholds'].includes(path);
  return path === destination.key;
}

export function canOpenMarketInventory(role?: UserRole, features?: Features) {
  if (usesCoolifyAccounts) return role === 'farmer';
  return role === 'admin' || role === 'farmer';
}

export function canOpenMarketOrders(role?: UserRole) {
  if (usesCoolifyAccounts) return role === 'farmer' || role === 'customer';
  return role === 'customer' || role === 'admin';
}
