import type { UserRole } from '../store/slices/authSlice';
import type { SettingsSlice } from '../store/slices/settingsSlice';
import type { NavigationState, PartialState } from 'expo-router/react-navigation';

type Features = SettingsSlice['farmerFeatures'] | undefined;
export const settingsHref = '/settings';

export function getDesktopSidebarMetrics(width: number) {
  const railWidth = width >= 1500 ? 78 : width >= 1100 ? 70 : 62;
  const itemSize = width >= 1500 ? 52 : width >= 1100 ? 48 : 44;
  const inset = width >= 1100 ? 20 : 16;
  return { railWidth, itemSize, inset, reservedWidth: railWidth + inset + 10 };
}

export function accountForAdminSection<T extends { role: string }>(section: string, account?: T | null) {
  return account?.role === 'customer' && !['market', 'orders', 'settings'].includes(section) ? undefined : account;
}

const primaryNavigation = [
  { key: 'management', name: 'Management', href: '/management', description: 'Manage accounts, farm records and marketplace activity' },
  { key: 'dashboard', name: 'Dashboard', href: '/dashboard', description: 'Live sensor readings and device status' },
  { key: 'ai', name: 'AI Tools', href: '/ai', description: 'Crop advice, disease scans and harvest estimates' },
  { key: 'plants', name: 'Plant Logs', href: '/plants', description: 'Crop photos, observations and sensor trends' },
  { key: 'inventory', name: 'Inventory', href: '/inventory', description: 'Manage stock, pricing and marketplace listings' },
  { key: 'market', name: 'Marketplace', href: '/market', description: 'Browse published produce' },
  { key: 'cart', name: 'Cart', href: '/market/cart', description: 'Review items and check out' },
  { key: 'orders', name: 'Orders', href: '/orders', description: 'Manage purchases, payments and fulfillment' },
  { key: 'settings', name: 'Settings', href: settingsHref, description: 'Preferences and device setup' },
] as const;

type PrimaryDestination = (typeof primaryNavigation)[number];

export function isPrimarySectionRoot(pathname: string, role?: UserRole) {
  const destination = pathname === '/inventory/listed' ? '/inventory' : pathname;
  return (role ? getPrimaryNavigation(role) : primaryNavigation).some(item => item.href === destination);
}

export function hasStackHistory(state?: NavigationState | PartialState<NavigationState>): boolean {
  if (!state) return false;
  const index = state.index ?? state.routes.length - 1;
  return index > 0 || hasStackHistory(state.routes[index]?.state);
}

export function getPrimaryNavigation(role: UserRole, features?: Features) {
  return primaryNavigation.filter(({ key }) => {
    if (key === 'management') return role === 'admin';
    if (key === 'cart') return role === 'customer';
    if (role === 'admin') return true;
    if (role === 'customer') return key === 'market' || key === 'orders' || key === 'settings';
    return role === 'farmer' && key !== 'market' && key !== 'orders';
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
  return role === 'farmer';
}

export function canOpenMarketOrders(role?: UserRole) {
  return role === 'farmer' || role === 'customer';
}
