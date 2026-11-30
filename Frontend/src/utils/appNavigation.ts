import type { UserRole } from '../store/slices/authSlice';
import type { SettingsSlice } from '../store/slices/settingsSlice';

type Features = SettingsSlice['farmerFeatures'] | undefined;
const usesCoolifyAccounts = process.env.EXPO_PUBLIC_HYGROW_DATA_BACKEND === 'postgres';

const primaryNavigation = [
  { key: 'dashboard', name: 'Dashboard', href: '/dashboard', description: 'Live sensor readings and device status' },
  { key: 'ai', name: 'AI Tools', href: '/ai', description: 'Crop advice, disease scans and harvest estimates' },
  { key: 'plants', name: 'Plant Logs', href: '/plants', description: 'Crop photos, observations and sensor trends' },
  { key: 'market', name: 'Marketplace', href: '/market', description: 'Browse produce and manage inventory or orders' },
  { key: 'settings', name: 'Settings', href: '/settings', description: 'Preferences and device setup' },
] as const;

type PrimaryDestination = (typeof primaryNavigation)[number];

export function isPrimarySectionRoot(pathname: string) {
  return primaryNavigation.some(destination => destination.href === pathname);
}

export function getPrimaryNavigation(role: UserRole, features?: Features) {
  return primaryNavigation.filter(({ key }) => {
    if (usesCoolifyAccounts) return role === 'farmer' || (role === 'customer' && (key === 'market' || key === 'settings'));
    if (role === 'admin') return true;
    if (role === 'customer') return key === 'market' || key === 'settings';
    return role === 'farmer' && (key !== 'ai' || features?.aiTools?.enabled);
  });
}

export function isPrimaryDestinationActive(destination: PrimaryDestination, pathname: string) {
  const path = pathname.split('/')[1];
  if (destination.key === 'market') return ['market', 'inventory', 'orders'].includes(path);
  if (destination.key === 'plants') return ['plants', 'plant-log', 'plant-start', 'plant-photo', 'analytics'].includes(path);
  if (destination.key === 'settings') return ['settings', 'manage-devices', 'device-thresholds'].includes(path);
  return path === destination.key;
}

export function canOpenMarketInventory(role?: UserRole, features?: Features) {
  if (usesCoolifyAccounts) return role === 'farmer';
  return role === 'admin' || (role === 'farmer' && features?.inventory?.enabled === true);
}

export function canOpenMarketOrders(role?: UserRole) {
  if (usesCoolifyAccounts) return role === 'farmer' || role === 'customer';
  return role === 'customer' || role === 'admin';
}
